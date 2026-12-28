-- STAGING ONLY. Separate lending from product revenue and trade receivables.
-- Record confirmed money movement; this is not a bank transfer integration.
begin;
create table private.agri_loan_account_map (
 shop_id uuid primary key references public.agri_shops(id),
 loan_asset_id uuid not null,interest_income_id uuid not null,
 foreign key(shop_id,loan_asset_id) references public.agri_accounts(shop_id,id),
 foreign key(shop_id,interest_income_id) references public.agri_accounts(shop_id,id),
 check(loan_asset_id<>interest_income_id)
);
create table private.agri_farmer_loans (
 id uuid primary key default gen_random_uuid(),shop_id uuid not null references public.agri_shops(id),
 branch_id uuid not null,customer_id uuid not null,loan_number text not null,
 issue_date date not null,original_principal numeric not null check(original_principal>0 and original_principal=round(original_principal,2)),
 principal_due numeric not null check(principal_due>=0 and principal_due=round(principal_due,2)),
 interest_due numeric not null default 0 check(interest_due>=0 and interest_due=round(interest_due,2)),
 agreed_rate numeric not null check(agreed_rate between 0 and 100 and agreed_rate=round(agreed_rate,4)),
 period text not null check(period in('MONTHLY','ANNUAL')),
 last_calculated_date date not null,
 loan_asset_id uuid not null,interest_income_id uuid not null,
 status text not null check(status in('OPEN','PAID','VOID')),
 unique(shop_id,id),unique(shop_id,loan_number),
 foreign key(shop_id,branch_id) references public.agri_branches(shop_id,id),
 foreign key(shop_id,customer_id) references public.agri_customers(shop_id,id),
 foreign key(shop_id,loan_asset_id) references public.agri_accounts(shop_id,id),
 foreign key(shop_id,interest_income_id) references public.agri_accounts(shop_id,id),
 check(principal_due<=original_principal and last_calculated_date>=issue_date),
 check((status='OPEN' and principal_due+interest_due>0) or (status in('PAID','VOID') and principal_due+interest_due=0))
);
create table private.agri_loan_events(
 id uuid primary key default gen_random_uuid(),shop_id uuid not null references public.agri_shops(id),
 branch_id uuid not null,customer_id uuid not null,loan_id uuid not null,
 request_id uuid not null,auth_actor_id uuid not null,request_payload jsonb not null,
 event_type text not null check(event_type in('DISBURSE','COLLECT','REVERSE')),
 event_date date not null,event_number text not null,
 amount numeric not null check(amount>0 and amount=round(amount,2)),
 method text not null check(method in('CASH','UPI','CARD','BANK_TRANSFER','CHEQUE')),
 reference_no text,reason text not null check(length(reason) between 1 and 240),
 principal_before numeric not null,interest_before numeric not null,calculation_before date not null,
 new_interest numeric not null default 0,principal_paid numeric not null default 0,interest_paid numeric not null default 0,
 principal_after numeric not null,interest_after numeric not null,calculation_after date not null,
 original_event_id uuid,journal_id uuid,status text not null default 'POSTED' check(status in('POSTED','VOID')),
 result jsonb,created_at timestamptz not null default now(),posting_order bigint generated always as identity,
 unique(shop_id,id),unique(shop_id,request_id),unique(shop_id,event_number),
 foreign key(shop_id,branch_id) references public.agri_branches(shop_id,id),
 foreign key(shop_id,customer_id) references public.agri_customers(shop_id,id),
 foreign key(shop_id,loan_id) references private.agri_farmer_loans(shop_id,id),
 foreign key(shop_id,original_event_id) references private.agri_loan_events(shop_id,id),
 check((event_type='REVERSE')=(original_event_id is not null)),
 check(principal_before>=0 and principal_after>=0 and interest_before>=0 and interest_after>=0 and new_interest>=0 and principal_paid>=0 and interest_paid>=0),
 check(event_type<>'DISBURSE' or (principal_before=0 and interest_before=0 and principal_after=amount and interest_after=0 and principal_paid=0 and interest_paid=0 and new_interest=0)),
 check(event_type<>'COLLECT' or (principal_paid+interest_paid=amount and principal_after=principal_before-principal_paid and interest_after=interest_before+new_interest-interest_paid))
);
create unique index agri_loan_ref_once on private.agri_loan_events(shop_id,event_type,lower(btrim(reference_no))) where status='POSTED' and event_type<>'REVERSE' and method<>'CASH' and nullif(btrim(reference_no),'') is not null;
create unique index agri_loan_one_reverse on private.agri_loan_events(shop_id,original_event_id) where event_type='REVERSE';
alter table private.agri_loan_account_map enable row level security;
alter table private.agri_loan_account_map force row level security;
alter table private.agri_farmer_loans enable row level security;
alter table private.agri_farmer_loans force row level security;
alter table private.agri_loan_events enable row level security;
alter table private.agri_loan_events force row level security;
revoke all on private.agri_loan_account_map,private.agri_farmer_loans,private.agri_loan_events from public,anon,authenticated;
create trigger agri_audit_farmer_loan after insert or update or delete on private.agri_farmer_loans for each row execute function private.agri_write_audit_log();
create trigger agri_audit_loan_event after insert or update or delete on private.agri_loan_events for each row execute function private.agri_write_audit_log();

-- Single transaction and common customer lock also serialize these requests with
-- the staged sale/payment paths. A per-shop request UUID locks retries.
create function private.agri_post_loan_event_v1(
 p_shop uuid,p_branch uuid,p_customer uuid,p_loan uuid,p_request uuid,p_date date,
 p_event text,p_amount numeric,p_method text,p_reference text,p_reason text,
 p_rate numeric,p_period text,p_add_interest boolean,p_confirm_repeat boolean
) returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); ref text:=nullif(btrim(p_reference),''); why text:=nullif(btrim(p_reason),'');
 payload jsonb; prior private.agri_loan_events%rowtype; loan private.agri_farmer_loans%rowtype;
 cfg private.agri_loan_account_map%rowtype; cashcfg private.agri_payment_account_map%rowtype;
 seq public.agri_document_sequences%rowtype; eid uuid:=gen_random_uuid(); jid uuid; enumber text;
 principal_before numeric:=0; interest_before numeric:=0; calc_before date:=p_date;
 principal_after numeric; interest_after numeric; interest_new numeric:=0; principal_paid numeric:=0; interest_paid numeric:=0; days integer:=0;
 v_result jsonb;
begin
 if p_event is null or p_event not in('DISBURSE','COLLECT') then raise exception 'Invalid loan operation'; end if;
 if not private.agri_has_shop_permission(p_shop,case when p_event='DISBURSE' then 'FARMER_LOAN_DISBURSE' else 'FARMER_LOAN_COLLECT' end) then raise exception 'Not authorized'; end if;
 if p_shop is null or p_branch is null or p_customer is null or p_request is null or p_date is null or p_date>(now() at time zone 'Asia/Kolkata')::date
 or p_amount is null or p_amount::text in('NaN','Infinity','-Infinity') or p_amount<=0 or p_amount<>round(p_amount,2)
 or p_method is null or p_method not in('CASH','UPI','CARD','BANK_TRANSFER','CHEQUE') or length(ref)>100 or why is null or length(why)>240 then raise exception 'Valid loan amount, date, method and reason required'; end if;
 if p_event='DISBURSE' and (p_loan is not null or p_rate is null or p_rate::text in('NaN','Infinity','-Infinity') or p_rate<0 or p_rate>100 or p_rate<>round(p_rate,4) or p_period is null or p_period not in('MONTHLY','ANNUAL')) then raise exception 'Valid agreed loan interest terms required'; end if;
 if p_event='COLLECT' and (p_loan is null or p_rate is not null or p_period is not null or p_add_interest is null) then raise exception 'Select the loan and its agreed interest option'; end if;
 perform 1 from public.agri_customers where shop_id=p_shop and id=p_customer and is_active for update;
 if not found then raise exception 'Customer not found'; end if;
 perform 1 from public.agri_branches where shop_id=p_shop and id=p_branch and is_active;
 if not found then raise exception 'Branch not found'; end if;
 payload:=jsonb_build_object('branch',p_branch,'customer',p_customer,'loan',p_loan,'date',p_date,'event',p_event,'amount',p_amount,'method',p_method,'reference',ref,'reason',why,'rate',p_rate,'period',p_period,'add_interest',p_add_interest,'confirm_repeat',coalesce(p_confirm_repeat,false));
 select * into prior from private.agri_loan_events where shop_id=p_shop and request_id=p_request for update;
 if found then
  if prior.auth_actor_id<>actor or prior.request_payload<>payload then raise exception 'Request already used for another loan operation'; end if;
  if prior.result is not null then return prior.result; end if;
  raise exception 'Incomplete loan request needs review';
 end if;
 if p_method<>'CASH' and ref is not null and (exists(select 1 from private.agri_loan_events where shop_id=p_shop and event_type=p_event and status='POSTED' and method<>'CASH' and lower(btrim(reference_no))=lower(ref))
 or (p_event='COLLECT' and exists(select 1 from public.agri_payments where shop_id=p_shop and direction='IN' and status='POSTED' and method<>'CASH' and lower(btrim(reference_no))=lower(ref)))) then raise exception 'Duplicate payment reference'; end if;
 if p_method<>'CASH' and not coalesce(p_confirm_repeat,false) and exists(select 1 from private.agri_loan_events where shop_id=p_shop and customer_id=p_customer and event_type=p_event and event_date=p_date and amount=p_amount and method=p_method and status='POSTED' and (reference_no is null or ref is null)) then raise exception 'Similar payment; confirm separate genuine payment'; end if;
 select * into cashcfg from private.agri_payment_account_map where shop_id=p_shop and method=p_method;
 if not found then raise exception 'Payment accounts not configured'; end if;
 perform set_config('agri.request_id','LOAN:'||p_request::text,true);perform set_config('agri.change_reason',why,true);
 update public.agri_document_sequences set next_number=next_number+1 where shop_id=p_shop and branch_id=p_branch and document_type=case when p_event='DISBURSE' then 'LOAN_DISBURSEMENT' else 'LOAN_RECEIPT' end returning * into seq;
 if not found or btrim(seq.prefix)='' or length((seq.next_number-1)::text)>seq.padding then raise exception 'Loan number series not configured or exhausted'; end if;
 enumber:=seq.prefix||lpad((seq.next_number-1)::text,seq.padding,'0');
 if p_event='DISBURSE' then
  select * into cfg from private.agri_loan_account_map where shop_id=p_shop;
  if not found then raise exception 'Loan accounts not configured'; end if;
  if cfg.loan_asset_id in(cashcfg.receipt_account_id,cashcfg.receivable_account_id) then raise exception 'Loan asset must be separate from cash and trade receivables'; end if;
  insert into private.agri_farmer_loans(shop_id,branch_id,customer_id,loan_number,issue_date,original_principal,principal_due,interest_due,agreed_rate,period,last_calculated_date,loan_asset_id,interest_income_id,status)
  values(p_shop,p_branch,p_customer,enumber,p_date,p_amount,p_amount,0,p_rate,p_period,p_date,cfg.loan_asset_id,cfg.interest_income_id,'OPEN') returning * into loan;
  principal_after:=p_amount;interest_after:=0;
 else
  select * into loan from private.agri_farmer_loans where shop_id=p_shop and id=p_loan and branch_id=p_branch and customer_id=p_customer for update;
  if not found or loan.status<>'OPEN' or p_date<loan.last_calculated_date then raise exception 'Loan unavailable, closed, or payment date precedes latest allocation'; end if;
  if not p_add_interest and loan.agreed_rate>0 and p_date>loan.last_calculated_date and not private.agri_has_shop_permission(p_shop,'FARMER_LOAN_INTEREST_WAIVE') then raise exception 'Not authorized to waive loan interest'; end if;
  principal_before:=loan.principal_due;interest_before:=loan.interest_due;calc_before:=loan.last_calculated_date;days:=p_date-calc_before;
  if p_add_interest then interest_new:=round(principal_before*loan.agreed_rate*days/(100*case when loan.period='MONTHLY' then 30 else 365 end),2); end if;
  if p_amount>principal_before+interest_before+interest_new then raise exception 'Payment exceeds exact loan due'; end if;
  interest_paid:=least(p_amount,interest_before+interest_new);principal_paid:=p_amount-interest_paid;
  principal_after:=principal_before-principal_paid;interest_after:=interest_before+interest_new-interest_paid;
  update private.agri_farmer_loans set principal_due=principal_after,interest_due=interest_after,last_calculated_date=p_date,status=case when principal_after+interest_after=0 then 'PAID' else 'OPEN' end where shop_id=p_shop and id=loan.id;
 end if;
 if loan.loan_asset_id in(cashcfg.receipt_account_id,cashcfg.receivable_account_id) or (select count(*) from public.agri_accounts where shop_id=p_shop and is_active and account_type='ASSET' and id in(cashcfg.receipt_account_id,loan.loan_asset_id))<>2 or not exists(select 1 from public.agri_accounts where shop_id=p_shop and is_active and account_type='INCOME' and id=loan.interest_income_id) then raise exception 'Loan / interest / money accounts invalid'; end if;
 insert into private.agri_loan_events(id,shop_id,branch_id,customer_id,loan_id,request_id,auth_actor_id,request_payload,event_type,event_date,event_number,amount,method,reference_no,reason,principal_before,interest_before,calculation_before,new_interest,principal_paid,interest_paid,principal_after,interest_after,calculation_after)
 values(eid,p_shop,p_branch,p_customer,loan.id,p_request,actor,payload,p_event,p_date,enumber,p_amount,p_method,ref,why,principal_before,interest_before,calc_before,interest_new,principal_paid,interest_paid,principal_after,interest_after,p_date);
 insert into public.agri_journal_entries(shop_id,branch_id,journal_number,journal_date,source_type,source_id,narration,status)
 values(p_shop,p_branch,'LOAN-'||eid::text,p_date,'FARMER_LOAN',eid,case when p_event='DISBURSE' then 'Confirmed farmer loan disbursement' else 'Confirmed farmer loan repayment' end,'POSTED') returning id into jid;
 if p_event='DISBURSE' then
  insert into public.agri_journal_lines(shop_id,journal_entry_id,account_id,debit,credit,description) values(p_shop,jid,loan.loan_asset_id,p_amount,0,'Loan principal lent'),(p_shop,jid,cashcfg.receipt_account_id,0,p_amount,'Loan money out');
 else
  insert into public.agri_journal_lines(shop_id,journal_entry_id,account_id,debit,credit,description) values(p_shop,jid,cashcfg.receipt_account_id,p_amount,0,'Loan money received');
  if principal_paid>0 then insert into public.agri_journal_lines(shop_id,journal_entry_id,account_id,debit,credit,description) values(p_shop,jid,loan.loan_asset_id,0,principal_paid,'Principal collected'); end if;
  if interest_paid>0 then insert into public.agri_journal_lines(shop_id,journal_entry_id,account_id,debit,credit,description) values(p_shop,jid,loan.interest_income_id,0,interest_paid,'Interest received'); end if;
 end if;
 v_result:=jsonb_build_object('loan_id',loan.id,'event_id',eid,'event_number',enumber,'event',p_event,'amount',p_amount,'new_interest',interest_new,'days',days,'interest_paid',interest_paid,'principal_paid',principal_paid,'principal_due',principal_after,'interest_due',interest_after,'total_due',principal_after+interest_after,'journal_id',jid,'transfer_initiated',false);
 update private.agri_loan_events set journal_id=jid,result=v_result where shop_id=p_shop and id=eid;
 return v_result;
end $$;
revoke all on function private.agri_post_loan_event_v1(uuid,uuid,uuid,uuid,uuid,date,text,numeric,text,text,text,numeric,text,boolean,boolean) from public,anon,authenticated;
grant execute on function private.agri_post_loan_event_v1(uuid,uuid,uuid,uuid,uuid,date,text,numeric,text,text,text,numeric,text,boolean,boolean) to authenticated;
create function public.agri_post_loan_event_v1(p_shop uuid,p_branch uuid,p_customer uuid,p_loan uuid,p_request uuid,p_date date,p_event text,p_amount numeric,p_method text,p_reference text,p_reason text,p_rate numeric,p_period text,p_add_interest boolean,p_confirm_repeat boolean)
returns jsonb language sql security invoker set search_path='' as $$select private.agri_post_loan_event_v1(p_shop,p_branch,p_customer,p_loan,p_request,p_date,p_event,p_amount,p_method,p_reference,p_reason,p_rate,p_period,p_add_interest,p_confirm_repeat)$$;
revoke all on function public.agri_post_loan_event_v1(uuid,uuid,uuid,uuid,uuid,date,text,numeric,text,text,text,numeric,text,boolean,boolean) from public,anon,authenticated;
grant execute on function public.agri_post_loan_event_v1(uuid,uuid,uuid,uuid,uuid,date,text,numeric,text,text,text,numeric,text,boolean,boolean) to authenticated;

-- A correction reverses an erroneous accounting record; no actual cash is
-- refunded/recovered. Undo later live allocations on this exact loan first.
create function private.agri_reverse_loan_event_v1(p_shop uuid,p_event uuid,p_request uuid,p_date date,p_reason text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); why text:=nullif(btrim(p_reason),''); payload jsonb;
 orig private.agri_loan_events%rowtype; prior private.agri_loan_events%rowtype;
 loan private.agri_farmer_loans%rowtype; seq public.agri_document_sequences%rowtype;
 eid uuid:=gen_random_uuid(); jid uuid; enumber text; v_result jsonb;
begin
 if not private.agri_has_shop_permission(p_shop,'FARMER_LOAN_REVERSE') then raise exception 'Not authorized'; end if;
 if p_event is null or p_request is null or p_date is null or p_date>(now() at time zone 'Asia/Kolkata')::date or why is null or length(why)>240 then raise exception 'Valid reversal date and reason required'; end if;
 select * into orig from private.agri_loan_events where shop_id=p_shop and id=p_event and event_type in('DISBURSE','COLLECT');
 if not found then raise exception 'Original loan event not found'; end if;
 perform 1 from public.agri_customers where shop_id=p_shop and id=orig.customer_id for update;
 if not found then raise exception 'Customer not found'; end if;
 payload:=jsonb_build_object('event',p_event,'date',p_date,'reason',why);
 select * into prior from private.agri_loan_events where shop_id=p_shop and request_id=p_request for update;
 if found then
  if prior.auth_actor_id<>actor or prior.event_type<>'REVERSE' or prior.request_payload<>payload then raise exception 'Request already used for another loan operation'; end if;
  if prior.result is not null then return prior.result; end if;
  raise exception 'Incomplete loan reversal needs review';
 end if;
 select * into orig from private.agri_loan_events where shop_id=p_shop and id=p_event for update;
 select * into loan from private.agri_farmer_loans where shop_id=p_shop and id=orig.loan_id and customer_id=orig.customer_id and branch_id=orig.branch_id for update;
 if not found or orig.status<>'POSTED' or p_date<orig.event_date or loan.status='VOID' then raise exception 'Original loan event unavailable for reversal'; end if;
 if exists(select 1 from private.agri_loan_events where shop_id=p_shop and loan_id=orig.loan_id and status='POSTED' and event_type in('DISBURSE','COLLECT') and posting_order>orig.posting_order) then raise exception 'Reverse later loan collections first'; end if;
 if loan.principal_due<>orig.principal_after or loan.interest_due<>orig.interest_after or loan.last_calculated_date<>orig.calculation_after then raise exception 'Loan balances changed; reconcile before reversal'; end if;
 if not exists(select 1 from public.agri_journal_entries where shop_id=p_shop and branch_id=orig.branch_id and id=orig.journal_id and source_type='FARMER_LOAN' and source_id=orig.id and status='POSTED') or not exists(select 1 from public.agri_journal_lines where shop_id=p_shop and journal_entry_id=orig.journal_id having sum(debit)=orig.amount and sum(credit)=orig.amount) then raise exception 'Original loan journal missing or unbalanced'; end if;
 perform set_config('agri.request_id','LOAN-REVERSE:'||p_request::text,true);perform set_config('agri.change_reason',why,true);
 update public.agri_document_sequences set next_number=next_number+1 where shop_id=p_shop and branch_id=orig.branch_id and document_type='LOAN_REVERSAL' returning * into seq;
 if not found or btrim(seq.prefix)='' or length((seq.next_number-1)::text)>seq.padding then raise exception 'Loan reversal number series not configured or exhausted'; end if;
 enumber:=seq.prefix||lpad((seq.next_number-1)::text,seq.padding,'0');
 update private.agri_farmer_loans set principal_due=orig.principal_before,interest_due=orig.interest_before,last_calculated_date=orig.calculation_before,status=case when orig.event_type='DISBURSE' then 'VOID' else 'OPEN' end where shop_id=p_shop and id=loan.id;
 insert into private.agri_loan_events(id,shop_id,branch_id,customer_id,loan_id,request_id,auth_actor_id,request_payload,event_type,event_date,event_number,amount,method,reason,principal_before,interest_before,calculation_before,principal_after,interest_after,calculation_after,original_event_id)
 values(eid,p_shop,orig.branch_id,orig.customer_id,orig.loan_id,p_request,actor,payload,'REVERSE',p_date,enumber,orig.amount,orig.method,why,orig.principal_after,orig.interest_after,orig.calculation_after,orig.principal_before,orig.interest_before,orig.calculation_before,orig.id);
 insert into public.agri_journal_entries(shop_id,branch_id,journal_number,journal_date,source_type,source_id,narration,status)
 values(p_shop,orig.branch_id,'LOAN-REVERSE-'||eid::text,p_date,'FARMER_LOAN_REVERSE',eid,'Correction of original loan accounting event','POSTED') returning id into jid;
 insert into public.agri_journal_lines(shop_id,journal_entry_id,account_id,debit,credit,description)
 select p_shop,jid,account_id,credit,debit,'Reversal: '||coalesce(description,'Loan') from public.agri_journal_lines where shop_id=p_shop and journal_entry_id=orig.journal_id;
 update private.agri_loan_events set status='VOID' where shop_id=p_shop and id=orig.id;
 v_result:=jsonb_build_object('loan_id',orig.loan_id,'reversal_id',eid,'reversal_number',enumber,'original_event_id',orig.id,'principal_due',orig.principal_before,'interest_due',orig.interest_before,'total_due',orig.principal_before+orig.interest_before,'journal_id',jid,'transfer_initiated',false);
 update private.agri_loan_events set journal_id=jid,result=v_result where shop_id=p_shop and id=eid;
 return v_result;
end $$;
revoke all on function private.agri_reverse_loan_event_v1(uuid,uuid,uuid,date,text) from public,anon,authenticated;
grant execute on function private.agri_reverse_loan_event_v1(uuid,uuid,uuid,date,text) to authenticated;
create function public.agri_reverse_loan_event_v1(p_shop uuid,p_event uuid,p_request uuid,p_date date,p_reason text)
returns jsonb language sql security invoker set search_path='' as $$select private.agri_reverse_loan_event_v1(p_shop,p_event,p_request,p_date,p_reason)$$;
revoke all on function public.agri_reverse_loan_event_v1(uuid,uuid,uuid,date,text) from public,anon,authenticated;
grant execute on function public.agri_reverse_loan_event_v1(uuid,uuid,uuid,date,text) to authenticated;

create function private.agri_read_farmer_loan_v1(p_shop uuid,p_loan uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare l private.agri_farmer_loans%rowtype; events jsonb;
begin
 if not private.agri_has_shop_permission(p_shop,'FARMER_LOAN_READ') then raise exception 'Not authorized'; end if;
 select * into l from private.agri_farmer_loans where shop_id=p_shop and id=p_loan;
 if not found then raise exception 'Loan not found'; end if;
 select coalesce(jsonb_agg(jsonb_build_object('event_id',id,'number',event_number,'type',event_type,'date',event_date,'amount',amount,'method',method,'status',status,'interest_assessed',new_interest,'interest_paid',interest_paid,'principal_paid',principal_paid,'principal_after',principal_after,'interest_after',interest_after,'reference',reference_no,'reason',reason,'original_event_id',original_event_id) order by posting_order),'[]'::jsonb) into events from private.agri_loan_events where shop_id=p_shop and loan_id=p_loan;
 return jsonb_build_object('loan_id',l.id,'number',l.loan_number,'customer_id',l.customer_id,'branch_id',l.branch_id,'issue_date',l.issue_date,'original_principal',l.original_principal,'principal_due',l.principal_due,'interest_due',l.interest_due,'rate',l.agreed_rate,'period',l.period,'last_calculated_date',l.last_calculated_date,'status',l.status,'events',events);
end $$;
revoke all on function private.agri_read_farmer_loan_v1(uuid,uuid) from public,anon,authenticated;
grant execute on function private.agri_read_farmer_loan_v1(uuid,uuid) to authenticated;
create function public.agri_read_farmer_loan_v1(p_shop uuid,p_loan uuid)
returns jsonb language sql stable security invoker set search_path='' as $$select private.agri_read_farmer_loan_v1(p_shop,p_loan)$$;
revoke all on function public.agri_read_farmer_loan_v1(uuid,uuid) from public,anon,authenticated;
grant execute on function public.agri_read_farmer_loan_v1(uuid,uuid) to authenticated;
-- Shared known-reference guard across trade payments, loan money and customer
-- refunds. Reuses the same transaction advisory lock as ordinary receipts.
-- References remain optional when the business genuinely has no reference.
create function private.agri_cross_money_reference_guard()
returns trigger language plpgsql security definer set search_path='' as $$
declare j jsonb:=to_jsonb(new); tenant uuid:=(j->>'shop_id')::uuid; eid uuid:=(j->>'id')::uuid;
 ref text:=nullif(lower(btrim(j->>'reference_no')),'');
begin
 if j->>'status'<>'POSTED' or j->>'method'='CASH' or ref is null or (tg_table_name='agri_loan_events' and j->>'event_type'='REVERSE') then return new; end if;
 perform pg_advisory_xact_lock(hashtextextended(tenant::text||':'||ref,0));
 if exists(select 1 from public.agri_payments where shop_id=tenant and status='POSTED' and method<>'CASH' and lower(btrim(reference_no))=ref and (tg_table_name<>'agri_payments' or id<>eid))
 or exists(select 1 from private.agri_loan_events where shop_id=tenant and status='POSTED' and event_type<>'REVERSE' and method<>'CASH' and lower(btrim(reference_no))=ref and (tg_table_name<>'agri_loan_events' or id<>eid))
 or exists(select 1 from private.agri_customer_credit_refunds where shop_id=tenant and status='POSTED' and method<>'CASH' and lower(btrim(reference_no))=ref and (tg_table_name<>'agri_customer_credit_refunds' or id<>eid)) then raise exception 'Payment reference already recorded in another money transaction'; end if;
 return new;
end $$;
revoke all on function private.agri_cross_money_reference_guard() from public,anon,authenticated;
create trigger agri_shared_payment_ref before insert or update of method,reference_no,status on public.agri_payments for each row execute function private.agri_cross_money_reference_guard();
create trigger agri_shared_loan_ref before insert or update of method,reference_no,status on private.agri_loan_events for each row execute function private.agri_cross_money_reference_guard();
create trigger agri_shared_customer_refund_ref before insert or update of method,reference_no,status on private.agri_customer_credit_refunds for each row execute function private.agri_cross_money_reference_guard();
-- Only active confirmed loan movements belong in money-in/out; corrections
-- keep the original posting in the audit but do not invent a refund or transfer.
create function private.agri_read_loan_cashbook_v1(p_shop uuid,p_branch uuid,p_from date,p_to date)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare entries jsonb; totals jsonb;
begin
 if not private.agri_has_shop_permission(p_shop,'FARMER_LOAN_READ') then raise exception 'Not authorized'; end if;
 if p_from is null or p_to is null or p_to<p_from or p_to-p_from>3660 or (p_branch is not null and not exists(select 1 from public.agri_branches where shop_id=p_shop and id=p_branch)) then raise exception 'Valid loan cashbook dates and branch required'; end if;
 select coalesce(jsonb_agg(jsonb_build_object('event_id',id,'event_number',event_number,'loan_id',loan_id,'customer_id',customer_id,'branch_id',branch_id,'date',event_date,'method',method,'money_in',case when event_type='COLLECT' then amount else 0 end,'money_out',case when event_type='DISBURSE' then amount else 0 end,'principal_collected',principal_paid,'interest_collected',interest_paid) order by event_date,posting_order),'[]'::jsonb),
 jsonb_build_object('money_in',coalesce(sum(amount) filter(where event_type='COLLECT'),0),'money_out',coalesce(sum(amount) filter(where event_type='DISBURSE'),0),'principal_collected',coalesce(sum(principal_paid),0),'interest_collected',coalesce(sum(interest_paid),0))
 into entries,totals from private.agri_loan_events where shop_id=p_shop and (p_branch is null or branch_id=p_branch) and status='POSTED' and event_type in('COLLECT','DISBURSE') and event_date between p_from and p_to;
 return jsonb_build_object('entries',entries,'totals',totals);
end $$;
revoke all on function private.agri_read_loan_cashbook_v1(uuid,uuid,date,date) from public,anon,authenticated;
grant execute on function private.agri_read_loan_cashbook_v1(uuid,uuid,date,date) to authenticated;
create function public.agri_read_loan_cashbook_v1(p_shop uuid,p_branch uuid,p_from date,p_to date)
returns jsonb language sql stable security invoker set search_path='' as $$select private.agri_read_loan_cashbook_v1(p_shop,p_branch,p_from,p_to)$$;
revoke all on function public.agri_read_loan_cashbook_v1(uuid,uuid,date,date) from public,anon,authenticated;
grant execute on function public.agri_read_loan_cashbook_v1(uuid,uuid,date,date) to authenticated;

create function private.agri_read_loan_audit_v1(p_shop uuid,p_request uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare events jsonb; request_key text;
begin
 if not private.agri_has_shop_permission(p_shop,'FARMER_LOAN_AUDIT_READ') then raise exception 'Not authorized'; end if;
 select case when event_type='REVERSE' then 'LOAN-REVERSE:' else 'LOAN:' end||request_id::text into request_key from private.agri_loan_events where shop_id=p_shop and request_id=p_request;
 if not found then raise exception 'Loan request not found'; end if;
 select coalesce(jsonb_agg(jsonb_build_object('table',entity_table,'entity_id',entity_id,'action',action,'before',old_data,'after',new_data,'reason',change_reason,'actor',auth_actor_id,'employee_id',actor_user_id,'created_at',created_at) order by id),'[]'::jsonb) into events from public.agri_audit_logs where shop_id=p_shop and request_id=request_key;
 return events;
end $$;
revoke all on function private.agri_read_loan_audit_v1(uuid,uuid) from public,anon,authenticated;
grant execute on function private.agri_read_loan_audit_v1(uuid,uuid) to authenticated;
create function public.agri_read_loan_audit_v1(p_shop uuid,p_request uuid)
returns jsonb language sql stable security invoker set search_path='' as $$select private.agri_read_loan_audit_v1(p_shop,p_request)$$;
revoke all on function public.agri_read_loan_audit_v1(uuid,uuid) from public,anon,authenticated;
grant execute on function public.agri_read_loan_audit_v1(uuid,uuid) to authenticated;
commit;
