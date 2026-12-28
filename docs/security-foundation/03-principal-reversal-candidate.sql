-- STAGING CANDIDATE ONLY. Apply after 01 and 02 in isolated QA.
-- Reverse an incorrect principal-only receipt, not a refund or bank transfer.
begin;
create table if not exists private.agri_receipt_reversals (
  shop_id uuid not null references public.agri_shops(id),
  request_id uuid not null,
  auth_actor_id uuid not null,
  payment_id uuid not null,
  reversal_date date not null,
  reason text not null check (length(reason) between 1 and 240),
  result jsonb,
  created_at timestamptz not null default now(),
  primary key(shop_id,request_id),
  unique(shop_id,payment_id),
  foreign key(shop_id,payment_id) references public.agri_payments(shop_id,id)
);
alter table private.agri_receipt_reversals enable row level security;
alter table private.agri_receipt_reversals force row level security;
revoke all on private.agri_receipt_reversals from public,anon,authenticated;

create or replace function private.agri_reverse_principal_v1(
  p_shop uuid,p_payment uuid,p_request uuid,p_date date,p_reason text
) returns jsonb language plpgsql security definer set search_path='' as $$
declare
 actor uuid:=auth.uid(); reason text:=nullif(btrim(p_reason),'');
 req private.agri_receipt_reversals%rowtype;
 receipt public.agri_payments%rowtype;
 inv public.agri_sales_invoices%rowtype;
 original_journal public.agri_journal_entries%rowtype;
 alloc record; total numeric; debit_total numeric; credit_total numeric; line_count bigint;
 original_count bigint; reverse_journal_id uuid; v_result jsonb;
begin
 if not private.agri_has_shop_permission(p_shop,'FARMER_PAYMENT_REVERSE') then raise exception 'Not authorized'; end if;
 if p_shop is null or p_payment is null or p_request is null or p_date is null
    or p_date>(now() at time zone 'Asia/Kolkata')::date or reason is null or length(reason)>240 then
    raise exception 'Valid reversal date and reason required';
 end if;
 -- A genuine original principal receipt must have been posted through the atomic endpoint.
 select * into receipt from public.agri_payments where shop_id=p_shop and id=p_payment and party_type='CUSTOMER' and direction='IN';
 if not found or not exists(select 1 from private.agri_payment_requests where shop_id=p_shop and payment_id=p_payment and result is not null) then
   raise exception 'Original principal receipt not found';
 end if;
 if p_date<(receipt.payment_date at time zone 'Asia/Kolkata')::date then raise exception 'Reversal predates original receipt'; end if;

 insert into private.agri_receipt_reversals(shop_id,request_id,auth_actor_id,payment_id,reversal_date,reason)
 values(p_shop,p_request,actor,p_payment,p_date,reason) on conflict do nothing;
 select * into req from private.agri_receipt_reversals where shop_id=p_shop and request_id=p_request for update;
 if not found then raise exception 'Receipt reversal already recorded'; end if;
 if req.auth_actor_id<>actor or req.payment_id<>p_payment or req.reversal_date<>p_date or req.reason<>reason then
   raise exception 'Request already used for another reversal';
 end if;
 if req.result is not null then return req.result; end if;

 -- Same lock order as posting: customer first, then linked invoices ordered by ID.
 perform 1 from public.agri_customers where shop_id=p_shop and id=receipt.customer_id for update;
 if not found then raise exception 'Original customer not found'; end if;
 select * into receipt from public.agri_payments where shop_id=p_shop and id=p_payment for update;
 if not found or receipt.status<>'POSTED' then raise exception 'Receipt is no longer posted'; end if;

 select coalesce(sum(allocated_amount),0) into total from public.agri_payment_allocations where shop_id=p_shop and payment_id=p_payment;
 if total<>receipt.amount or exists(select 1 from public.agri_payment_allocations where shop_id=p_shop and payment_id=p_payment
   and (sales_invoice_id is null or purchase_order_id is not null or allocated_amount<=0))
   or exists(select 1 from public.agri_payment_allocations where shop_id=p_shop and payment_id=p_payment group by sales_invoice_id having count(*)>1)
 then raise exception 'Original allocation needs review'; end if;
 for alloc in select sales_invoice_id,allocated_amount from public.agri_payment_allocations where shop_id=p_shop and payment_id=p_payment order by sales_invoice_id loop
   select * into inv from public.agri_sales_invoices where shop_id=p_shop and branch_id=receipt.branch_id
     and customer_id=receipt.customer_id and id=alloc.sales_invoice_id for update;
   if not found or inv.status not in ('POSTED','PART_PAID','PAID') or inv.amount_paid<alloc.allocated_amount
     or inv.balance_due<>inv.grand_total-inv.amount_paid then
     raise exception 'Linked invoice changed; review before reversal';
   end if;
 end loop;

 select count(*) into original_count from public.agri_journal_entries where shop_id=p_shop and source_type='PAYMENT' and source_id=p_payment and branch_id=receipt.branch_id and status='POSTED';
 if original_count<>1 then raise exception 'Original journal needs review'; end if;
 select * into original_journal from public.agri_journal_entries where shop_id=p_shop and source_type='PAYMENT' and source_id=p_payment and branch_id=receipt.branch_id and status='POSTED' for update;
 select count(*),coalesce(sum(debit),0),coalesce(sum(credit),0) into line_count,debit_total,credit_total
 from public.agri_journal_lines where shop_id=p_shop and journal_entry_id=original_journal.id;
 if line_count<>2 or debit_total<>receipt.amount or credit_total<>receipt.amount
   or (select count(distinct account_id) from public.agri_journal_lines where shop_id=p_shop and journal_entry_id=original_journal.id)<>2
   or exists(select 1 from public.agri_journal_lines where shop_id=p_shop and journal_entry_id=original_journal.id
      and not ((debit>0 and credit=0) or (credit>0 and debit=0)))
 then raise exception 'Original journal amounts need review'; end if;

 perform set_config('agri.request_id','REVERSAL:'||p_request::text,true);
 perform set_config('agri.change_reason',reason,true);
 for alloc in select sales_invoice_id,allocated_amount from public.agri_payment_allocations where shop_id=p_shop and payment_id=p_payment order by sales_invoice_id loop
   update public.agri_sales_invoices set amount_paid=amount_paid-alloc.allocated_amount,
     balance_due=balance_due+alloc.allocated_amount,
     status=case when amount_paid=alloc.allocated_amount then 'POSTED' else 'PART_PAID' end
   where shop_id=p_shop and id=alloc.sales_invoice_id;
 end loop;
 -- Retain original allocations and receipt. VOID is the hosted table's existing status.
 update public.agri_payments set status='VOID' where shop_id=p_shop and id=p_payment;
 -- Keep the original journal posted and add the opposite journal, so net accounting is zero.
 insert into public.agri_journal_entries(shop_id,branch_id,journal_number,journal_date,source_type,source_id,narration,status)
 values(p_shop,receipt.branch_id,'RECEIPT-REVERSAL-'||p_payment::text,p_date,'PAYMENT_REVERSAL',p_payment,'Correct erroneous farmer receipt','POSTED')
 returning id into reverse_journal_id;
 insert into public.agri_journal_lines(shop_id,journal_entry_id,account_id,debit,credit,description)
 select p_shop,reverse_journal_id,account_id,credit,debit,'Reverse original receipt' from public.agri_journal_lines where shop_id=p_shop and journal_entry_id=original_journal.id;
 v_result:=jsonb_build_object('payment_id',p_payment,'payment_number',receipt.payment_number,'status','VOID','reversal_date',p_date,'amount',receipt.amount,'journal_id',reverse_journal_id,'original_journal_id',original_journal.id,'cash_refund',false);
 update private.agri_receipt_reversals set result=v_result where shop_id=p_shop and request_id=p_request;
 return v_result;
end $$;
revoke all on function private.agri_reverse_principal_v1(uuid,uuid,uuid,date,text) from public,anon,authenticated;
grant execute on function private.agri_reverse_principal_v1(uuid,uuid,uuid,date,text) to authenticated;
create or replace function public.agri_reverse_principal_v1(p_shop uuid,p_payment uuid,p_request uuid,p_date date,p_reason text)
returns jsonb language sql security invoker set search_path='' as $$
 select private.agri_reverse_principal_v1(p_shop,p_payment,p_request,p_date,p_reason);
$$;
revoke all on function public.agri_reverse_principal_v1(uuid,uuid,uuid,date,text) from public,anon,authenticated;
grant execute on function public.agri_reverse_principal_v1(uuid,uuid,uuid,date,text) to authenticated;
-- Keep read access scoped and separate from posting privileges.
create or replace function private.agri_read_reversal_audit_v1(p_shop uuid,p_request uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare history jsonb;
begin
 if not private.agri_has_shop_permission(p_shop,'FARMER_PAYMENT_AUDIT_READ') then raise exception 'Not authorized'; end if;
 if not exists(select 1 from private.agri_receipt_reversals where shop_id=p_shop and request_id=p_request and result is not null) then
   raise exception 'Reversal request not found';
 end if;
 select coalesce(jsonb_agg(jsonb_build_object('id',id,'employee_id',actor_user_id,'auth_actor_id',auth_actor_id,'action',action,
  'table',entity_table,'entity_id',entity_id,'before',old_data,'after',new_data,'reason',change_reason,'created_at',created_at) order by id),'[]'::jsonb)
 into history from public.agri_audit_logs where shop_id=p_shop and request_id='REVERSAL:'||p_request::text;
 return history;
end $$;
revoke all on function private.agri_read_reversal_audit_v1(uuid,uuid) from public,anon,authenticated;
grant execute on function private.agri_read_reversal_audit_v1(uuid,uuid) to authenticated;
create or replace function public.agri_read_reversal_audit_v1(p_shop uuid,p_request uuid)
returns jsonb language sql stable security invoker set search_path='' as $$
 select private.agri_read_reversal_audit_v1(p_shop,p_request);
$$;
revoke all on function public.agri_read_reversal_audit_v1(uuid,uuid) from public,anon,authenticated;
grant execute on function public.agri_read_reversal_audit_v1(uuid,uuid) to authenticated;
commit;
