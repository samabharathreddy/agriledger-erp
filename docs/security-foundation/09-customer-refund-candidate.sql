-- STAGING ONLY. Record a refund that was actually made, never initiate a bank
-- transfer. A dedicated customer refund register avoids abusing the existing
-- hosted agri_payments CUSTOMER-IN / SUPPLIER-OUT constraint.
begin;
create table private.agri_customer_credit_refunds(
 id uuid primary key default gen_random_uuid(),
 shop_id uuid not null references public.agri_shops(id),
 customer_id uuid not null,
 credit_id uuid not null,
 branch_id uuid not null,
 request_id uuid not null,
 auth_actor_id uuid not null,
 refund_number text,
 refund_date date not null,
 amount numeric not null check(amount>0 and amount=round(amount,2)),
 method text not null check(method in('CASH','UPI','BANK_TRANSFER','CARD','CHEQUE')),
 reference_no text,
 reason text not null check(length(reason) between 1 and 240),
 status text not null default 'POSTED' check(status in('POSTED','VOID')),
 result jsonb,
 created_at timestamptz not null default now(),
 unique(shop_id,id),unique(shop_id,request_id),unique(shop_id,refund_number),
 foreign key(shop_id,customer_id) references public.agri_customers(shop_id,id),
 foreign key(shop_id,credit_id) references private.agri_customer_credit_events(shop_id,id),
 foreign key(shop_id,branch_id) references public.agri_branches(shop_id,id),
 check(method='CASH' or nullif(btrim(reference_no),'') is not null)
);
create unique index agri_refund_reference_once on private.agri_customer_credit_refunds(shop_id,lower(btrim(reference_no))) where status='POSTED' and method<>'CASH' and nullif(btrim(reference_no),'') is not null;
create table private.agri_customer_refund_reversals(
 id uuid primary key default gen_random_uuid(),
 shop_id uuid not null references public.agri_shops(id),
 refund_id uuid not null,
 request_id uuid not null,
 auth_actor_id uuid not null,
 reversal_date date not null,
 reason text not null check(length(reason) between 1 and 240),
 result jsonb,
 unique(shop_id,request_id),unique(shop_id,refund_id),
 foreign key(shop_id,refund_id) references private.agri_customer_credit_refunds(shop_id,id)
);
alter table private.agri_customer_credit_refunds enable row level security;
alter table private.agri_customer_credit_refunds force row level security;
alter table private.agri_customer_refund_reversals enable row level security;
alter table private.agri_customer_refund_reversals force row level security;
revoke all on private.agri_customer_credit_refunds,private.agri_customer_refund_reversals from public,anon,authenticated;
create trigger agri_audit_customer_refund after insert or update or delete on private.agri_customer_credit_refunds for each row execute function private.agri_write_audit_log();
create trigger agri_audit_customer_refund_reversal after insert or update or delete on private.agri_customer_refund_reversals for each row execute function private.agri_write_audit_log();

create function private.agri_record_customer_refund_v1(
 p_shop uuid,p_customer uuid,p_credit uuid,p_request uuid,p_date date,p_amount numeric,p_method text,p_reference text,p_reason text
) returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); ref text:=nullif(btrim(p_reference),''); why text:=nullif(btrim(p_reason),'');
 prior private.agri_customer_credit_refunds%rowtype; credit private.agri_customer_credit_events%rowtype;
 inv public.agri_sales_invoices%rowtype; cfg private.agri_payment_account_map%rowtype;
 seq public.agri_document_sequences%rowtype; journal_id uuid; refund_id uuid; refund_no text; v_result jsonb;
begin
 if not private.agri_has_shop_permission(p_shop,'FARMER_CREDIT_REFUND') then raise exception 'Not authorized'; end if;
 if p_shop is null or p_customer is null or p_credit is null or p_request is null or p_date is null or p_date>(now() at time zone 'Asia/Kolkata')::date or why is null or length(why)>240 or length(ref)>100
 or p_amount is null or p_amount::text in('NaN','Infinity','-Infinity') or p_amount<=0 or p_amount<>round(p_amount,2) or p_method is null or p_method not in('CASH','UPI','BANK_TRANSFER','CARD','CHEQUE') or (p_method<>'CASH' and ref is null) then raise exception 'Valid refund amount, method, date, reference and reason required'; end if;
 perform 1 from public.agri_customers where shop_id=p_shop and id=p_customer for update;
 if not found then raise exception 'Customer not found'; end if;
 select * into prior from private.agri_customer_credit_refunds where shop_id=p_shop and request_id=p_request for update;
 if found then
  if prior.auth_actor_id<>actor or prior.customer_id<>p_customer or prior.credit_id<>p_credit or prior.refund_date<>p_date or prior.amount<>p_amount or prior.method<>p_method or prior.reference_no is distinct from ref or prior.reason<>why then raise exception 'Request already used for another refund'; end if;
  if prior.result is not null then return prior.result; end if;
 end if;
 select * into credit from private.agri_customer_credit_events where shop_id=p_shop and customer_id=p_customer and id=p_credit for update;
 if not found or credit.credit_date>p_date or p_amount>credit.remaining_amount or p_amount>credit.refundable_remaining then raise exception 'Verified refundable money is insufficient'; end if;
 select * into inv from public.agri_sales_invoices where shop_id=p_shop and customer_id=p_customer and id=credit.invoice_id;
 if not found or inv.status<>'CANCELLED' then raise exception 'Original cancellation not found'; end if;
 select * into cfg from private.agri_payment_account_map where shop_id=p_shop and method=p_method;
 if not found or cfg.receipt_account_id=cfg.receivable_account_id or (select count(*) from public.agri_accounts where shop_id=p_shop and is_active and account_type='ASSET' and id in(cfg.receipt_account_id,cfg.receivable_account_id))<>2 then raise exception 'Refund accounts not configured'; end if;
 -- The same receivable account must have been used in the original sale.
 if not exists(select 1 from public.agri_journal_entries j join public.agri_journal_lines l on l.journal_entry_id=j.id and l.shop_id=j.shop_id where j.shop_id=p_shop and j.source_type='SALE' and j.source_id=inv.id and j.status='POSTED' and l.description='Farmer receivable' and l.account_id=cfg.receivable_account_id) then raise exception 'Refund receivable does not match original sale'; end if;
 perform set_config('agri.request_id','CUSTOMER-REFUND:'||p_request::text,true);
 perform set_config('agri.change_reason',why,true);
 update public.agri_document_sequences set next_number=next_number+1 where shop_id=p_shop and branch_id=inv.branch_id and document_type='CUSTOMER_REFUND' returning * into seq;
 if not found or btrim(seq.prefix)='' or length((seq.next_number-1)::text)>seq.padding then raise exception 'Refund number series not configured or exhausted'; end if;
 refund_no:=seq.prefix||lpad((seq.next_number-1)::text,seq.padding,'0');
 insert into private.agri_customer_credit_refunds(shop_id,customer_id,credit_id,branch_id,request_id,auth_actor_id,refund_number,refund_date,amount,method,reference_no,reason)
 values(p_shop,p_customer,p_credit,inv.branch_id,p_request,actor,refund_no,p_date,p_amount,p_method,ref,why) returning id into refund_id;
 update private.agri_customer_credit_events set remaining_amount=remaining_amount-p_amount,refundable_remaining=refundable_remaining-p_amount where shop_id=p_shop and id=p_credit;
 insert into public.agri_journal_entries(shop_id,branch_id,journal_number,journal_date,source_type,source_id,narration,status)
 values(p_shop,inv.branch_id,'REFUND-'||refund_id::text,p_date,'CUSTOMER_REFUND',refund_id,'Record confirmed customer refund','POSTED') returning id into journal_id;
 insert into public.agri_journal_lines(shop_id,journal_entry_id,account_id,debit,credit,description) values
 (p_shop,journal_id,cfg.receivable_account_id,p_amount,0,'Clear farmer credit by refund'),(p_shop,journal_id,cfg.receipt_account_id,0,p_amount,'Recorded refund money out');
 v_result:=jsonb_build_object('refund_id',refund_id,'refund_number',refund_no,'credit_id',p_credit,'amount',p_amount,'credit_remaining',credit.remaining_amount-p_amount,'refundable_remaining',credit.refundable_remaining-p_amount,'journal_id',journal_id,'cash_movement_recorded',true,'transfer_initiated',false);
 update private.agri_customer_credit_refunds set result=v_result where shop_id=p_shop and id=refund_id;
 return v_result;
end $$;
revoke all on function private.agri_record_customer_refund_v1(uuid,uuid,uuid,uuid,date,numeric,text,text,text) from public,anon,authenticated;
grant execute on function private.agri_record_customer_refund_v1(uuid,uuid,uuid,uuid,date,numeric,text,text,text) to authenticated;
create function public.agri_record_customer_refund_v1(p_shop uuid,p_customer uuid,p_credit uuid,p_request uuid,p_date date,p_amount numeric,p_method text,p_reference text,p_reason text)
returns jsonb language sql security invoker set search_path='' as $$select private.agri_record_customer_refund_v1(p_shop,p_customer,p_credit,p_request,p_date,p_amount,p_method,p_reference,p_reason)$$;
revoke all on function public.agri_record_customer_refund_v1(uuid,uuid,uuid,uuid,date,numeric,text,text,text) from public,anon,authenticated;
grant execute on function public.agri_record_customer_refund_v1(uuid,uuid,uuid,uuid,date,numeric,text,text,text) to authenticated;

-- A single staged call cancels the sale and records the confirmed refund.
-- Any previously applied non-cash credit stays as credit; no duplicate money.
create function public.agri_cancel_paid_sale_refund_v1(p_shop uuid,p_customer uuid,p_invoice uuid,p_cancel_request uuid,p_refund_request uuid,p_date date,p_reason text,p_restock boolean,p_amount numeric,p_method text,p_reference text)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare sale_result jsonb; refund_result jsonb;
begin
 sale_result:=private.agri_cancel_paid_sale_credit_v1(p_shop,p_invoice,p_cancel_request,p_date,p_reason,p_restock);
 refund_result:=private.agri_record_customer_refund_v1(p_shop,p_customer,(sale_result->>'credit_id')::uuid,p_refund_request,p_date,p_amount,p_method,p_reference,p_reason);
 return jsonb_build_object('sale',sale_result,'refund',refund_result);
end $$;
revoke all on function public.agri_cancel_paid_sale_refund_v1(uuid,uuid,uuid,uuid,uuid,date,text,boolean,numeric,text,text) from public,anon,authenticated;
grant execute on function public.agri_cancel_paid_sale_refund_v1(uuid,uuid,uuid,uuid,uuid,date,text,boolean,numeric,text,text) to authenticated;

-- Only correct a mistaken entry: never send or recover actual money here.
create function private.agri_reverse_customer_refund_v1(p_shop uuid,p_refund uuid,p_request uuid,p_date date,p_reason text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); why text:=nullif(btrim(p_reason),''); r private.agri_customer_credit_refunds%rowtype;
 prior private.agri_customer_refund_reversals%rowtype; c private.agri_customer_credit_events%rowtype;
 j public.agri_journal_entries%rowtype; journal_id uuid; v_result jsonb; d numeric; cr numeric; count_lines integer;
begin
 if not private.agri_has_shop_permission(p_shop,'FARMER_CREDIT_REFUND_REVERSE') then raise exception 'Not authorized'; end if;
 if p_shop is null or p_refund is null or p_request is null or p_date is null or p_date>(now() at time zone 'Asia/Kolkata')::date or why is null or length(why)>240 then raise exception 'Valid correction reason/date required'; end if;
 select * into r from private.agri_customer_credit_refunds where shop_id=p_shop and id=p_refund;
 if not found or p_date<r.refund_date then raise exception 'Refund not found or invalid date'; end if;
 perform 1 from public.agri_customers where shop_id=p_shop and id=r.customer_id for update;
 if not found then raise exception 'Customer not found'; end if;
 select * into prior from private.agri_customer_refund_reversals where shop_id=p_shop and request_id=p_request for update;
 if found then
  if prior.auth_actor_id<>actor or prior.refund_id<>p_refund or prior.reversal_date<>p_date or prior.reason<>why then raise exception 'Request already used for another refund correction'; end if;
  if prior.result is not null then return prior.result; end if;
 end if;
 select * into r from private.agri_customer_credit_refunds where shop_id=p_shop and id=p_refund for update;
 if not found or r.status<>'POSTED' then raise exception 'Refund is not active'; end if;
 select * into c from private.agri_customer_credit_events where shop_id=p_shop and id=r.credit_id and customer_id=r.customer_id for update;
 if not found or c.remaining_amount+r.amount>c.original_amount or c.refundable_remaining+r.amount>c.refundable_original then raise exception 'Original credit needs review'; end if;
 select * into j from public.agri_journal_entries where shop_id=p_shop and id=(r.result->>'journal_id')::uuid and source_id=p_refund and source_type='CUSTOMER_REFUND' and status='POSTED' for update;
 if not found then raise exception 'Original refund journal not found'; end if;
 select count(*),coalesce(sum(debit),0),coalesce(sum(credit),0) into count_lines,d,cr from public.agri_journal_lines where shop_id=p_shop and journal_entry_id=j.id;
 if count_lines<>2 or d<>r.amount or cr<>r.amount then raise exception 'Refund journal needs review'; end if;
 perform set_config('agri.request_id','REFUND-REVERSAL:'||p_request::text,true);perform set_config('agri.change_reason',why,true);
 insert into private.agri_customer_refund_reversals(shop_id,refund_id,request_id,auth_actor_id,reversal_date,reason) values(p_shop,p_refund,p_request,actor,p_date,why);
 update private.agri_customer_credit_events set remaining_amount=remaining_amount+r.amount,refundable_remaining=refundable_remaining+r.amount where shop_id=p_shop and id=c.id;
 update private.agri_customer_credit_refunds set status='VOID' where shop_id=p_shop and id=p_refund;
 insert into public.agri_journal_entries(shop_id,branch_id,journal_number,journal_date,source_type,source_id,narration,status) values
 (p_shop,r.branch_id,'REFUND-REVERSAL-'||p_refund::text,p_date,'CUSTOMER_REFUND_REVERSAL',p_refund,'Correct erroneous recorded customer refund','POSTED') returning id into journal_id;
 insert into public.agri_journal_lines(shop_id,journal_entry_id,account_id,debit,credit,description) select p_shop,journal_id,account_id,credit,debit,'Reverse recorded refund' from public.agri_journal_lines where shop_id=p_shop and journal_entry_id=j.id;
 v_result:=jsonb_build_object('refund_id',p_refund,'status','VOID','credit_id',c.id,'restored_credit',r.amount,'journal_id',journal_id,'transfer_initiated',false);
 update private.agri_customer_refund_reversals set result=v_result where shop_id=p_shop and request_id=p_request;
 return v_result;
end $$;
revoke all on function private.agri_reverse_customer_refund_v1(uuid,uuid,uuid,date,text) from public,anon,authenticated;
grant execute on function private.agri_reverse_customer_refund_v1(uuid,uuid,uuid,date,text) to authenticated;
create function public.agri_reverse_customer_refund_v1(p_shop uuid,p_refund uuid,p_request uuid,p_date date,p_reason text)
returns jsonb language sql security invoker set search_path='' as $$select private.agri_reverse_customer_refund_v1(p_shop,p_refund,p_request,p_date,p_reason)$$;
revoke all on function public.agri_reverse_customer_refund_v1(uuid,uuid,uuid,date,text) from public,anon,authenticated;
grant execute on function public.agri_reverse_customer_refund_v1(uuid,uuid,uuid,date,text) to authenticated;
commit;
