-- First protected write workflow. Only for explicitly activated workspaces and
-- properly configured accounts/sequences. Current source-import workspaces are
-- STAGING and cannot post. No guessed interest, balance or firm.
begin;
create function agri_core.post_principal_receipt(
 p_workspace uuid,p_firm uuid,p_party uuid,p_season uuid,p_request uuid,
 p_on date,p_amount bigint,p_method text,p_reference text,p_allocations jsonb,p_confirm_repeat boolean default false
) returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); ws agri_core.workspaces%rowtype; op agri_core.operations%rowtype;
 req_hash text; ref text:=nullif(regexp_replace(upper(coalesce(p_reference,'')),'\s+','','g'),'');
 norm_method text:=upper(trim(p_method)); normalized jsonb; alloc_count int; unique_count int; alloc_total numeric;
 cash_account uuid; ar_account uuid; seq agri_core.document_sequences%rowtype; receipt_id uuid; journal_id uuid; v_result jsonb; invoice_count int;
begin
 if actor is null then raise exception 'Authentication required'; end if;
 select * into ws from agri_core.workspaces where id=p_workspace and status='ACTIVE' for share;
 if ws.id is null then raise exception 'Workspace is not active for financial posting'; end if;
 if not exists(select 1 from agri_core.shops s join agri_core.memberships m on m.shop_id=s.id
  join agri_core.member_roles mr on mr.shop_id=m.shop_id and mr.user_id=m.user_id
  join agri_core.role_permissions rp on rp.shop_id=mr.shop_id and rp.role_id=mr.role_id
  where s.id=ws.shop_id and s.status='ACTIVE' and m.user_id=actor and m.active and rp.permission_code='PAYMENT_POST') then
  raise exception 'Missing receipt posting permission'; end if;
 if p_request is null or p_on is null or p_on>(now() at time zone 'Asia/Kolkata')::date or p_amount is null or p_amount<=0 or norm_method not in ('CASH','UPI','BANK','CHEQUE','CARD') or p_confirm_repeat is null then raise exception 'Invalid receipt details'; end if;
 if p_allocations is null or jsonb_typeof(p_allocations)<>'array' then raise exception 'Explicit bill allocations required'; end if;
 if jsonb_array_length(p_allocations)=0 or jsonb_array_length(p_allocations)>1000 then raise exception 'Select between 1 and 1000 bills'; end if;
 if exists(select 1 from jsonb_array_elements(p_allocations) a where jsonb_typeof(a)<>'object' or jsonb_typeof(a->'amount_paise') is distinct from 'number' or (a->>'amount_paise')!~'^[0-9]+$' or not pg_input_is_valid(a->>'invoice_id','uuid')) then raise exception 'Invalid allocation identity or amount'; end if;
 select count(*),count(distinct invoice_id),sum(amount_paise),jsonb_agg(jsonb_build_object('invoice_id',invoice_id,'amount_paise',amount_paise) order by invoice_id)
 into alloc_count,unique_count,alloc_total,normalized
 from jsonb_to_recordset(p_allocations) as a(invoice_id uuid,amount_paise bigint);
 if alloc_count<>unique_count or alloc_total is distinct from p_amount or exists(select 1 from jsonb_to_recordset(normalized) as a(invoice_id uuid,amount_paise bigint) where amount_paise is null or amount_paise<=0) then raise exception 'Receipt must equal explicit positive principal allocations without duplicates'; end if;
 req_hash:=encode(sha256(convert_to(jsonb_build_object('type','PRINCIPAL_RECEIPT','firm',p_firm,'party',p_party,'season',p_season,'date',p_on,'amount',p_amount,'method',norm_method,'reference',ref,'allocations',normalized)::text,'UTF8')),'hex');
 insert into agri_core.operations(workspace_id,request_id,operation,request_hash,actor_id,state) values(p_workspace,p_request,'PRINCIPAL_RECEIPT',req_hash,actor,'PENDING') on conflict do nothing;
 select * into op from agri_core.operations where workspace_id=p_workspace and request_id=p_request for update;
 if op.request_hash<>req_hash or op.actor_id<>actor or op.operation<>'PRINCIPAL_RECEIPT' then raise exception 'Request identity is already used for different details'; end if;
 if op.state='POSTED' then return op.result; end if;
 if op.state<>'PENDING' then raise exception 'Request cannot be posted'; end if;
 if not exists(select 1 from agri_core.firms where workspace_id=p_workspace and id=p_firm and active) or not exists(select 1 from agri_core.parties where workspace_id=p_workspace and id=p_party and active) or not exists(select 1 from agri_core.seasons where workspace_id=p_workspace and id=p_season and p_on between start_on and end_on) then raise exception 'Invalid firm, farmer or season'; end if;
 -- Serialize independently selected invoices for the same farmer before the duplicate check.
 perform 1 from agri_core.parties where workspace_id=p_workspace and id=p_party and active for update;
 if not found then raise exception 'Invalid farmer'; end if;
 -- Ordered bill locks make multi-invoice payment serialization deterministic.
 perform 1 from agri_core.sales_invoices b join jsonb_to_recordset(normalized) a(invoice_id uuid,amount_paise bigint) on b.id=a.invoice_id
 where b.workspace_id=p_workspace order by b.id for update of b;
 select count(*) into invoice_count from agri_core.sales_invoices b join jsonb_to_recordset(normalized) a(invoice_id uuid,amount_paise bigint) on b.id=a.invoice_id where b.workspace_id=p_workspace and b.firm_id=p_firm and b.party_id=p_party and b.status='POSTED' and b.invoice_on<=p_on;
 if invoice_count<>alloc_count then raise exception 'One or more bills are not eligible for this receipt'; end if;
 if exists(select 1 from agri_core.invoice_interest h join jsonb_to_recordset(normalized) a(invoice_id uuid,amount_paise bigint) on a.invoice_id=h.invoice_id
 where h.workspace_id=p_workspace and h.status='ACTIVE' and h.assessed_paise>(
  select coalesce(sum(x.amount_paise),0) from agri_core.payment_allocations x join agri_core.payments z on z.workspace_id=x.workspace_id and z.id=x.payment_id
  where x.workspace_id=h.workspace_id and x.interest_id=h.id and z.status='POSTED' and not exists(select 1 from agri_core.payment_reversals r where r.workspace_id=z.workspace_id and r.payment_id=z.id))) then
  raise exception 'Interest is due; use the separate interest-first collection workflow'; end if;
 if exists(select 1 from agri_core.payment_allocations a join agri_core.payments r on r.workspace_id=a.workspace_id and r.id=a.payment_id join jsonb_to_recordset(normalized) x(invoice_id uuid,amount_paise bigint) on x.invoice_id=a.invoice_id where a.workspace_id=p_workspace and r.payment_on>p_on and r.status='POSTED') then raise exception 'Backdated receipt would change later allocation history; use audited backdate workflow'; end if;
 if ref is null and not p_confirm_repeat and exists(select 1 from agri_core.payments z where z.workspace_id=p_workspace and z.firm_id=p_firm and z.party_id=p_party and z.direction='IN' and z.payment_on=p_on and z.method=norm_method and z.amount_paise=p_amount and z.status='POSTED' and not exists(select 1 from agri_core.payment_reversals x where x.workspace_id=z.workspace_id and x.payment_id=z.id)) then raise exception 'Possible duplicate payment; confirmation required'; end if;
 select m.account_id into cash_account from agri_core.firm_payment_accounts m join agri_core.accounts a on a.workspace_id=m.workspace_id and a.id=m.account_id and a.firm_id=m.firm_id where m.workspace_id=p_workspace and m.firm_id=p_firm and m.method=norm_method and a.active and a.account_type='ASSET';
 select m.account_id into ar_account from agri_core.firm_payment_accounts m join agri_core.accounts a on a.workspace_id=m.workspace_id and a.id=m.account_id and a.firm_id=m.firm_id where m.workspace_id=p_workspace and m.firm_id=p_firm and m.method='RECEIVABLE' and a.active and a.account_type='ASSET';
 if cash_account is null or ar_account is null or cash_account=ar_account then raise exception 'Configure separate receipt and receivable accounts first'; end if;
 select * into seq from agri_core.document_sequences where workspace_id=p_workspace and firm_id=p_firm and season_id=p_season and document_type='PAYMENT_RECEIPT' for update;
 if seq.workspace_id is null then raise exception 'Configure receipt numbering first'; end if;
 update agri_core.document_sequences set next_number=next_number+1 where workspace_id=p_workspace and firm_id=p_firm and season_id=p_season and document_type='PAYMENT_RECEIPT';
 insert into agri_core.payments(workspace_id,firm_id,party_id,request_id,number,payment_on,direction,method,amount_paise,reference_norm,status,account_id)
 values(p_workspace,p_firm,p_party,p_request,seq.prefix||lpad(seq.next_number::text,greatest(6,length(seq.next_number::text)),'0'),p_on,'IN',norm_method,p_amount,ref,'DRAFT',cash_account)
 returning id into receipt_id;
 insert into agri_core.payment_allocations(workspace_id,firm_id,payment_id,invoice_id,component,amount_paise)
 select p_workspace,p_firm,receipt_id,a.invoice_id,'PRINCIPAL',a.amount_paise from jsonb_to_recordset(normalized) a(invoice_id uuid,amount_paise bigint) order by a.invoice_id;
 insert into agri_core.journal_entries(workspace_id,firm_id,journal_on,source_type,source_id,event_type)
 values(p_workspace,p_firm,p_on,'PAYMENT',receipt_id,'PRINCIPAL_RECEIPT') returning id into journal_id;
 insert into agri_core.journal_lines(workspace_id,firm_id,journal_id,line_no,account_id,party_id,debit_paise,credit_paise) values
 (p_workspace,p_firm,journal_id,1,cash_account,p_party,p_amount,0),(p_workspace,p_firm,journal_id,2,ar_account,p_party,0,p_amount);
 update agri_core.journal_entries set status='POSTED' where workspace_id=p_workspace and id=journal_id;
 update agri_core.payments set status='POSTED' where workspace_id=p_workspace and id=receipt_id;
 v_result:=jsonb_build_object('payment_id',receipt_id,'journal_id',journal_id,'amount_paise',p_amount,'receipt_number',seq.prefix||lpad(seq.next_number::text,greatest(6,length(seq.next_number::text)),'0'),'allocations',normalized);
 insert into agri_core.audit_events(workspace_id,actor_id,request_id,action,entity,record_id,after_state) values(p_workspace,actor,p_request,'POST','PAYMENT',receipt_id,v_result);
 update agri_core.operations set state='POSTED',result=v_result where workspace_id=p_workspace and request_id=p_request;
 return v_result;
end $$;
-- Kept private and ungranted until staging and client integration are verified.
revoke all on function agri_core.post_principal_receipt(uuid,uuid,uuid,uuid,uuid,date,bigint,text,text,jsonb,boolean) from public,anon,authenticated,service_role;
commit;
