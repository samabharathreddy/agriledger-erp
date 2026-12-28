-- STAGING ONLY after 04. Correct a receipt: restore principal, restore paid
-- interest, void charges created by that receipt when no other receipt depends
-- on them, retain the original receipt/links and add a compensating journal.
begin;
create function private.agri_reverse_interest_v2(p_shop uuid,p_payment uuid,p_request uuid,p_date date,p_reason text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 actor uuid:=auth.uid(); reason text:=nullif(btrim(p_reason),'');
 req private.agri_receipt_reversals%rowtype; original_request private.agri_payment_requests%rowtype;
 receipt public.agri_payments%rowtype; inv public.agri_sales_invoices%rowtype;
 original_journal public.agri_journal_entries%rowtype; item record; bill_id uuid;
 bill_ids uuid[]; principal numeric; interest numeric; line_count bigint; debit_total numeric; credit_total numeric;
 reverse_journal_id uuid; v_result jsonb;
begin
 if not private.agri_has_shop_permission(p_shop,'FARMER_PAYMENT_REVERSE') then raise exception 'Not authorized'; end if;
 if p_shop is null or p_payment is null or p_request is null or p_date is null or p_date>(now() at time zone 'Asia/Kolkata')::date or reason is null or length(reason)>240 then raise exception 'Valid reversal date and reason required'; end if;
 select * into original_request from private.agri_payment_requests where shop_id=p_shop and payment_id=p_payment and request_payload->>'type'='INTEREST_V2' and result is not null;
 if not found then raise exception 'Original interest receipt not found'; end if;
 select * into receipt from public.agri_payments where shop_id=p_shop and id=p_payment and direction='IN' and party_type='CUSTOMER';
 if not found or p_date<(receipt.payment_date at time zone 'Asia/Kolkata')::date then raise exception 'Original receipt or reversal date invalid'; end if;
 insert into private.agri_receipt_reversals(shop_id,request_id,auth_actor_id,payment_id,reversal_date,reason) values(p_shop,p_request,actor,p_payment,p_date,reason) on conflict do nothing;
 select * into req from private.agri_receipt_reversals where shop_id=p_shop and request_id=p_request for update;
 if not found then raise exception 'Receipt reversal already recorded'; end if;
 if req.auth_actor_id<>actor or req.payment_id<>p_payment or req.reversal_date<>p_date or req.reason<>reason then raise exception 'Request already used for another reversal'; end if;
 if req.result is not null then return req.result; end if;
 perform 1 from public.agri_customers where shop_id=p_shop and id=receipt.customer_id for update;
 if not found then raise exception 'Original customer not found'; end if;
 select * into receipt from public.agri_payments where shop_id=p_shop and id=p_payment for update;
 if receipt.status<>'POSTED' then raise exception 'Receipt is no longer posted'; end if;
 -- Lock every affected bill, including unpaid charges created on selected bills.
 select array_agg(distinct x) into bill_ids from (
  select sales_invoice_id x from public.agri_payment_allocations where shop_id=p_shop and payment_id=p_payment
  union select c.invoice_id from private.agri_bill_interest_charges c join private.agri_interest_receipt_links l on l.shop_id=c.shop_id and l.charge_id=c.id where l.shop_id=p_shop and l.payment_id=p_payment
  union select invoice_id from private.agri_bill_interest_charges where shop_id=p_shop and request_id=original_request.request_id
 ) z;
 if coalesce(cardinality(bill_ids),0)=0 or exists(select 1 from unnest(bill_ids) x where x is null) then raise exception 'Original allocations need review'; end if;
 for bill_id in select x from unnest(bill_ids) x order by x loop
  select * into inv from public.agri_sales_invoices where shop_id=p_shop and branch_id=receipt.branch_id and customer_id=receipt.customer_id and id=bill_id for update;
  if not found or inv.status not in('POSTED','PART_PAID','PAID') or inv.balance_due<>inv.grand_total-inv.amount_paid then raise exception 'Linked invoice changed; review before reversal'; end if;
  if exists(select 1 from public.agri_payment_allocations a join public.agri_payments p on p.shop_id=a.shop_id and p.id=a.payment_id join private.agri_payment_requests rq on rq.shop_id=p.shop_id and rq.payment_id=p.id where a.shop_id=p_shop and a.sales_invoice_id=bill_id and p.status='POSTED' and p.id<>p_payment and (p.payment_date>receipt.payment_date or rq.created_at>original_request.created_at))
   or exists(select 1 from private.agri_interest_receipt_links l join private.agri_bill_interest_charges c on c.shop_id=l.shop_id and c.id=l.charge_id join public.agri_payments p on p.shop_id=l.shop_id and p.id=l.payment_id join private.agri_payment_requests rq on rq.shop_id=p.shop_id and rq.payment_id=p.id where c.shop_id=p_shop and c.invoice_id=bill_id and p.status='POSTED' and p.id<>p_payment and (p.payment_date>receipt.payment_date or rq.created_at>original_request.created_at))
  then raise exception 'Reverse later linked receipt first'; end if;
 end loop;
 select coalesce(sum(allocated_amount),0) into principal from public.agri_payment_allocations where shop_id=p_shop and payment_id=p_payment;
 select coalesce(sum(amount),0) into interest from private.agri_interest_receipt_links where shop_id=p_shop and payment_id=p_payment;
 if interest<=0 or principal+interest<>receipt.amount or principal<>(original_request.result->>'principal_paid')::numeric or interest<>(original_request.result->>'interest_paid')::numeric then raise exception 'Original receipt allocation mismatch'; end if;
 if exists(select 1 from public.agri_payment_allocations a join public.agri_sales_invoices i on i.shop_id=a.shop_id and i.id=a.sales_invoice_id where a.shop_id=p_shop and a.payment_id=p_payment and (a.allocated_amount<=0 or i.amount_paid<a.allocated_amount or a.purchase_order_id is not null)) then raise exception 'Original principal allocation no longer valid'; end if;
 -- Only reverse an assessment created by this receipt if no other active receipt paid it.
 if exists(select 1 from private.agri_bill_interest_charges c where c.shop_id=p_shop and c.request_id=original_request.request_id and (c.voided or c.paid<>coalesce((select sum(l.amount) from private.agri_interest_receipt_links l where l.shop_id=c.shop_id and l.charge_id=c.id and l.payment_id=p_payment),0))) then raise exception 'Reverse later linked receipt first'; end if;
 if exists(select 1 from private.agri_interest_receipt_links l join private.agri_bill_interest_charges c on c.shop_id=l.shop_id and c.id=l.charge_id where l.shop_id=p_shop and l.payment_id=p_payment and (c.voided or c.paid<l.amount)) then raise exception 'Original interest allocation no longer valid'; end if;
 if (select count(*) from public.agri_journal_entries where shop_id=p_shop and source_type='PAYMENT' and source_id=p_payment and branch_id=receipt.branch_id and status='POSTED')<>1 then raise exception 'Original journal needs review'; end if;
 select * into original_journal from public.agri_journal_entries where shop_id=p_shop and source_type='PAYMENT' and source_id=p_payment and branch_id=receipt.branch_id and status='POSTED' for update;
 select count(*),coalesce(sum(debit),0),coalesce(sum(credit),0) into line_count,debit_total,credit_total from public.agri_journal_lines where shop_id=p_shop and journal_entry_id=original_journal.id;
 if line_count<>(case when principal>0 then 3 else 2 end) or debit_total<>receipt.amount or credit_total<>receipt.amount
  or exists(select 1 from public.agri_journal_lines where shop_id=p_shop and journal_entry_id=original_journal.id and not ((debit>0 and credit=0) or (credit>0 and debit=0))) then raise exception 'Original journal amounts need review'; end if;
 perform set_config('agri.request_id','REVERSAL:'||p_request::text,true);
 perform set_config('agri.change_reason',reason,true);
 for item in select sales_invoice_id,allocated_amount from public.agri_payment_allocations where shop_id=p_shop and payment_id=p_payment order by sales_invoice_id loop
  update public.agri_sales_invoices set amount_paid=amount_paid-item.allocated_amount,balance_due=balance_due+item.allocated_amount,status=case when amount_paid=item.allocated_amount then 'POSTED' else 'PART_PAID' end where shop_id=p_shop and id=item.sales_invoice_id;
 end loop;
 for item in select charge_id,amount from private.agri_interest_receipt_links where shop_id=p_shop and payment_id=p_payment order by charge_id loop
  update private.agri_bill_interest_charges set paid=paid-item.amount where shop_id=p_shop and id=item.charge_id;
 end loop;
 update private.agri_bill_interest_charges set voided=true where shop_id=p_shop and request_id=original_request.request_id and paid=0 and not voided;
 update public.agri_payments set status='VOID' where shop_id=p_shop and id=p_payment;
 insert into public.agri_journal_entries(shop_id,branch_id,journal_number,journal_date,source_type,source_id,narration,status)
 values(p_shop,receipt.branch_id,'RECEIPT-REVERSAL-'||p_payment::text,p_date,'PAYMENT_REVERSAL',p_payment,'Correct erroneous farmer interest receipt','POSTED') returning id into reverse_journal_id;
 insert into public.agri_journal_lines(shop_id,journal_entry_id,account_id,debit,credit,description)
 select p_shop,reverse_journal_id,account_id,credit,debit,'Reverse original receipt' from public.agri_journal_lines where shop_id=p_shop and journal_entry_id=original_journal.id;
 v_result:=jsonb_build_object('payment_id',p_payment,'payment_number',receipt.payment_number,'status','VOID','reversal_date',p_date,'amount',receipt.amount,'principal_restored',principal,'interest_restored',interest,'journal_id',reverse_journal_id,'original_journal_id',original_journal.id,'cash_refund',false);
 update private.agri_receipt_reversals set result=v_result where shop_id=p_shop and request_id=p_request;
 return v_result;
end $$;
revoke all on function private.agri_reverse_interest_v2(uuid,uuid,uuid,date,text) from public,anon,authenticated;
grant execute on function private.agri_reverse_interest_v2(uuid,uuid,uuid,date,text) to authenticated;
create function public.agri_reverse_interest_v2(p_shop uuid,p_payment uuid,p_request uuid,p_date date,p_reason text)
returns jsonb language sql security invoker set search_path='' as $$select private.agri_reverse_interest_v2(p_shop,p_payment,p_request,p_date,p_reason)$$;
revoke all on function public.agri_reverse_interest_v2(uuid,uuid,uuid,date,text) from public,anon,authenticated;
grant execute on function public.agri_reverse_interest_v2(uuid,uuid,uuid,date,text) to authenticated;

-- Extend the existing authorized receipt read without changing its principal
-- allocations field. The additional amounts identify every interest link.
create or replace function private.agri_read_receipt_v1(p_shop uuid,p_payment uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare v_receipt public.agri_payments%rowtype; v_allocations jsonb; v_interest jsonb; v_journal jsonb; v_principal numeric; v_interest_paid numeric;
begin
 if not (private.agri_has_shop_permission(p_shop,'FARMER_PAYMENT_READ') or private.agri_has_shop_permission(p_shop,'FARMER_PAYMENT_POST')) then raise exception 'Not authorized'; end if;
 select * into v_receipt from public.agri_payments where shop_id=p_shop and id=p_payment and party_type='CUSTOMER' and direction='IN';
 if not found then raise exception 'Receipt not found'; end if;
 select coalesce(jsonb_agg(jsonb_build_object('invoice_id',a.sales_invoice_id,'invoice_number',i.invoice_number,'amount',a.allocated_amount) order by a.id),'[]'::jsonb),coalesce(sum(a.allocated_amount),0)
 into v_allocations,v_principal from public.agri_payment_allocations a join public.agri_sales_invoices i on i.shop_id=a.shop_id and i.id=a.sales_invoice_id where a.shop_id=p_shop and a.payment_id=p_payment;
 select coalesce(jsonb_agg(jsonb_build_object('invoice_id',c.invoice_id,'invoice_number',i.invoice_number,'charge_id',c.id,'assessed_date',c.assessed_date,'amount',l.amount) order by i.invoice_number,c.assessed_date,c.id),'[]'::jsonb),coalesce(sum(l.amount),0)
 into v_interest,v_interest_paid from private.agri_interest_receipt_links l join private.agri_bill_interest_charges c on c.shop_id=l.shop_id and c.id=l.charge_id join public.agri_sales_invoices i on i.shop_id=c.shop_id and i.id=c.invoice_id where l.shop_id=p_shop and l.payment_id=p_payment;
 select coalesce(jsonb_agg(jsonb_build_object('journal_id',j.id,'debit',totals.debit,'credit',totals.credit,'source_type',j.source_type) order by j.id),'[]'::jsonb)
 into v_journal from public.agri_journal_entries j cross join lateral(select coalesce(sum(l.debit),0) debit,coalesce(sum(l.credit),0) credit from public.agri_journal_lines l where l.shop_id=j.shop_id and l.journal_entry_id=j.id) totals where j.shop_id=p_shop and j.source_type in('PAYMENT','PAYMENT_REVERSAL') and j.source_id=p_payment;
 return jsonb_build_object('payment_id',v_receipt.id,'payment_number',v_receipt.payment_number,'payment_date',v_receipt.payment_date,'customer_id',v_receipt.customer_id,'amount',v_receipt.amount,'method',v_receipt.method,'status',v_receipt.status,'allocations',v_allocations,'interest_allocations',v_interest,'principal_paid',v_principal,'interest_paid',v_interest_paid,'journals',v_journal);
end $$;
commit;
