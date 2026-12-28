-- STAGING ONLY: cancel verified paid/part-paid credit sale into a named
-- customer's shop-specific credit, and apply a specific credit to a later bill.
-- No cash refund: hosted agri_payments currently restricts CUSTOMER to IN.
-- A customer OUT refund requires a separate compatible migration and endpoint.
begin;
create table private.agri_customer_credit_events(
 id uuid primary key default gen_random_uuid(),
 shop_id uuid not null references public.agri_shops(id),
 customer_id uuid not null,
 invoice_id uuid not null,
 cancellation_request_id uuid not null,
 credit_date date not null,
 original_amount numeric not null check(original_amount>0 and original_amount=round(original_amount,2)),
 remaining_amount numeric not null check(remaining_amount>=0 and remaining_amount<=original_amount and remaining_amount=round(remaining_amount,2)),
 refundable_original numeric not null check(refundable_original>=0 and refundable_original<=original_amount and refundable_original=round(refundable_original,2)),
 refundable_remaining numeric not null check(refundable_remaining>=0 and refundable_remaining<=refundable_original and refundable_remaining<=remaining_amount and refundable_remaining=round(refundable_remaining,2)),
 unique(shop_id,id),unique(shop_id,invoice_id),
 foreign key(shop_id,customer_id) references public.agri_customers(shop_id,id),
 foreign key(shop_id,invoice_id) references public.agri_sales_invoices(shop_id,id),
 foreign key(shop_id,cancellation_request_id) references private.agri_sale_cancellations(shop_id,request_id)
);
create table private.agri_customer_credit_allocations(
 id uuid primary key default gen_random_uuid(),
 shop_id uuid not null references public.agri_shops(id),
 customer_id uuid not null,
 request_id uuid not null,
 auth_actor_id uuid not null,
 credit_id uuid not null,
 invoice_id uuid not null,
 allocation_date date not null,
 amount numeric not null check(amount>0 and amount=round(amount,2)),
 refundable_consumed numeric not null check(refundable_consumed>=0 and refundable_consumed<=amount),
 result jsonb,
 unique(shop_id,request_id),
 foreign key(shop_id,customer_id) references public.agri_customers(shop_id,id),
 foreign key(shop_id,credit_id) references private.agri_customer_credit_events(shop_id,id),
 foreign key(shop_id,invoice_id) references public.agri_sales_invoices(shop_id,id)
);
alter table private.agri_customer_credit_events enable row level security;
alter table private.agri_customer_credit_events force row level security;
alter table private.agri_customer_credit_allocations enable row level security;
alter table private.agri_customer_credit_allocations force row level security;
revoke all on private.agri_customer_credit_events,private.agri_customer_credit_allocations from public,anon,authenticated;
create trigger agri_audit_customer_credit after insert or update or delete on private.agri_customer_credit_events for each row execute function private.agri_write_audit_log();
create trigger agri_audit_customer_credit_link after insert or update or delete on private.agri_customer_credit_allocations for each row execute function private.agri_write_audit_log();

create function private.agri_cancel_paid_sale_credit_v1(
 p_shop uuid,p_invoice uuid,p_request uuid,p_date date,p_reason text,p_restock boolean
) returns jsonb language plpgsql security definer set search_path='' as $$
declare
 actor uuid:=auth.uid(); reason text:=nullif(btrim(p_reason),'');
 prior private.agri_sale_cancellations%rowtype;
 sale private.agri_sale_requests%rowtype;
 inv public.agri_sales_invoices%rowtype;
 batch public.agri_stock_batches%rowtype;
 original_journal public.agri_journal_entries%rowtype;
 movement record; item record; journal_count integer; item_count integer; move_count integer;
 original_cost numeric; debit_total numeric; credit_total numeric; journal_id uuid; v_result jsonb; credit_id uuid; monetary_paid numeric; credit_paid numeric;
begin
 if not (private.agri_has_shop_permission(p_shop,'SALE_CANCEL') and private.agri_has_shop_permission(p_shop,'SALE_CANCEL_PAID')) then raise exception 'Not authorized'; end if;
 if p_shop is null or p_invoice is null or p_request is null or p_date is null or p_date>(now() at time zone 'Asia/Kolkata')::date or p_restock is null or reason is null or length(reason)>240 then raise exception 'Valid cancellation reason and date required'; end if;
 select * into sale from private.agri_sale_requests where shop_id=p_shop and invoice_id=p_invoice and result is not null;
 if not found then raise exception 'Original atomic credit sale not found'; end if;
 select * into inv from public.agri_sales_invoices where shop_id=p_shop and id=p_invoice;
 if not found or p_date<(inv.invoice_date at time zone 'Asia/Kolkata')::date then raise exception 'Cancellation predates or cannot find original invoice'; end if;
 insert into private.agri_sale_cancellations(shop_id,request_id,auth_actor_id,invoice_id,cancellation_date,reason,settlement_mode,restock) values(p_shop,p_request,actor,p_invoice,p_date,reason,'CREDIT',p_restock) on conflict do nothing;
 select * into prior from private.agri_sale_cancellations where shop_id=p_shop and request_id=p_request for update;
 if not found then raise exception 'Invoice already cancelled'; end if;
 if prior.auth_actor_id<>actor or prior.invoice_id<>p_invoice or prior.cancellation_date<>p_date or prior.reason<>reason or prior.settlement_mode<>'CREDIT' or prior.restock is distinct from p_restock then raise exception 'Request already used for another cancellation'; end if;
 if prior.result is not null then return prior.result; end if;

 perform 1 from public.agri_customers where shop_id=p_shop and id=inv.customer_id for update;
 if not found then raise exception 'Original customer not found'; end if;
 select * into inv from public.agri_sales_invoices where shop_id=p_shop and id=p_invoice for update;
 if not found or inv.status not in('PART_PAID','PAID') or inv.source_type<>'LIVE' or inv.amount_paid<=0 or inv.balance_due<>inv.grand_total-inv.amount_paid or inv.grand_total<>(sale.result->>'grand_total')::numeric then raise exception 'Only an unchanged paid or part-paid sale can be cancelled to credit here'; end if;
 if exists(select 1 from private.agri_bill_interest_charges c where c.shop_id=p_shop and c.invoice_id=p_invoice and not c.voided) then raise exception 'Active interest needs correction before cancellation'; end if;
 select coalesce(sum(a.allocated_amount),0) into monetary_paid from public.agri_payment_allocations a join public.agri_payments p on p.shop_id=a.shop_id and p.id=a.payment_id where a.shop_id=p_shop and a.sales_invoice_id=p_invoice and p.status='POSTED' and p.direction='IN' and p.party_type='CUSTOMER' and p.customer_id=inv.customer_id;
 select coalesce(sum(a.amount),0) into credit_paid from private.agri_customer_credit_allocations a where a.shop_id=p_shop and a.invoice_id=p_invoice;
 if monetary_paid+credit_paid<>inv.amount_paid or exists(select 1 from public.agri_payment_allocations a join public.agri_payments p on p.shop_id=a.shop_id and p.id=a.payment_id where a.shop_id=p_shop and a.sales_invoice_id=p_invoice and p.status='POSTED' and not exists(select 1 from private.agri_payment_requests q where q.shop_id=p_shop and q.payment_id=p.id and q.result is not null)) then raise exception 'Original principal settlement needs review'; end if;

 select count(*) into item_count from public.agri_sales_invoice_items where shop_id=p_shop and invoice_id=p_invoice;
 select count(*) into move_count from public.agri_stock_movements where shop_id=p_shop and reference_id=p_invoice and reference_type='SALE' and movement_type='SALE';
 if item_count=0 or move_count<>item_count or item_count<>jsonb_array_length(sale.payload->'lines') or exists(select 1 from public.agri_sales_invoice_items where shop_id=p_shop and invoice_id=p_invoice group by batch_id having count(*)>1) then raise exception 'Original stock movements need review'; end if;
 for item in select * from public.agri_sales_invoice_items where shop_id=p_shop and invoice_id=p_invoice order by batch_id loop
  select * into batch from public.agri_stock_batches where shop_id=p_shop and id=item.batch_id and warehouse_id=inv.warehouse_id for update;
  if not found or batch.product_id is distinct from item.product_id or (p_restock and (batch.status is distinct from 'AVAILABLE' or batch.qty_on_hand is null or batch.qty_on_hand::text in('NaN','Infinity','-Infinity') or batch.qty_on_hand<0 or batch.expiry_date is not null and batch.expiry_date<=(now() at time zone 'Asia/Kolkata')::date)) then raise exception 'Exact saleable batch cannot be restored'; end if;
  if p_restock and exists(select 1 from public.agri_stock_movements where shop_id=p_shop and warehouse_id=inv.warehouse_id and batch_id=batch.id and (movement_date at time zone 'Asia/Kolkata')::date>p_date) then raise exception 'Later stock movement affects this cancellation'; end if;
  if (select count(*) from public.agri_stock_movements m where m.shop_id=p_shop and m.warehouse_id=inv.warehouse_id and m.reference_type='SALE' and m.reference_id=p_invoice and m.movement_type='SALE' and m.batch_id=item.batch_id and m.product_id=item.product_id and m.qty_out=item.qty and m.qty_in=0)=0 then raise exception 'Original quantity no longer matches invoice'; end if;
  if not exists(select 1 from jsonb_to_recordset(sale.payload->'lines') x(batch_id uuid,unit_id uuid,qty numeric,unit_price numeric) where x.batch_id=item.batch_id and x.unit_id=item.unit_id and x.qty=item.qty and x.unit_price=item.unit_price) then raise exception 'Invoice items changed after posting'; end if;
 end loop;
 select coalesce(sum(round(qty_out*unit_cost,2)),0) into original_cost from public.agri_stock_movements where shop_id=p_shop and reference_id=p_invoice and reference_type='SALE' and movement_type='SALE';
 if original_cost<>(sale.result->>'cogs')::numeric then raise exception 'Original stock cost needs review'; end if;
 select count(*) into journal_count from public.agri_journal_entries where shop_id=p_shop and branch_id=inv.branch_id and source_id=p_invoice and source_type='SALE' and status='POSTED';
 if journal_count<>1 then raise exception 'Original sale journal not found'; end if;
 select * into original_journal from public.agri_journal_entries where shop_id=p_shop and branch_id=inv.branch_id and source_id=p_invoice and source_type='SALE' and status='POSTED' for update;
 if original_journal.id<>(sale.result->>'journal_id')::uuid then raise exception 'Original journal identity changed'; end if;
 select coalesce(sum(debit),0),coalesce(sum(credit),0) into debit_total,credit_total from public.agri_journal_lines where shop_id=p_shop and journal_entry_id=original_journal.id;
 if debit_total<>inv.grand_total+original_cost or debit_total<>credit_total or
 (select count(*) from public.agri_journal_lines where shop_id=p_shop and journal_entry_id=original_journal.id and description='Farmer receivable' and debit=inv.grand_total and credit=0)<>1 or
 (select coalesce(sum(credit),0) from public.agri_journal_lines where shop_id=p_shop and journal_entry_id=original_journal.id and description in('Product sale','Tax liability'))<>inv.grand_total or
 (select coalesce(sum(debit),0) from public.agri_journal_lines where shop_id=p_shop and journal_entry_id=original_journal.id and description='Cost of goods sold')<>original_cost or
 (select coalesce(sum(credit),0) from public.agri_journal_lines where shop_id=p_shop and journal_entry_id=original_journal.id and description='Inventory cost')<>original_cost or
 exists(select 1 from public.agri_journal_lines where shop_id=p_shop and journal_entry_id=original_journal.id and not((debit>0 and credit=0) or (credit>0 and debit=0))) then raise exception 'Original sale journal amounts need review'; end if;

 perform set_config('agri.request_id','SALE-CANCEL:'||p_request::text,true);
 perform set_config('agri.change_reason',reason,true);
 if p_restock then
 for movement in select * from public.agri_stock_movements where shop_id=p_shop and reference_id=p_invoice and reference_type='SALE' and movement_type='SALE' order by batch_id loop
  update public.agri_stock_batches set qty_on_hand=qty_on_hand+movement.qty_out where shop_id=p_shop and warehouse_id=inv.warehouse_id and id=movement.batch_id;
  if not found then raise exception 'Original batch missing during cancellation'; end if;
  insert into public.agri_stock_movements(shop_id,warehouse_id,product_id,batch_id,movement_type,reference_type,reference_id,movement_date,qty_in,qty_out,unit_cost)
  values(p_shop,inv.warehouse_id,movement.product_id,movement.batch_id,'SALE_RETURN','SALE_CANCEL',p_invoice,p_date::timestamp at time zone 'Asia/Kolkata',movement.qty_out,0,movement.unit_cost);
 end loop;
 end if;
 -- Retain all original invoice and item values; only active due becomes zero.
 update public.agri_sales_invoices set status='CANCELLED',balance_due=0 where shop_id=p_shop and id=p_invoice;
 insert into public.agri_journal_entries(shop_id,branch_id,journal_number,journal_date,source_type,source_id,narration,status)
 values(p_shop,inv.branch_id,'SALE-CANCEL-'||p_invoice::text,p_date,'SALE_CANCEL',p_invoice,'Paid sale cancelled to farmer credit','POSTED') returning id into journal_id;
 insert into public.agri_journal_lines(shop_id,journal_entry_id,account_id,debit,credit,description)
 select p_shop,journal_id,account_id,credit,debit,'Reverse original sale' from public.agri_journal_lines where shop_id=p_shop and journal_entry_id=original_journal.id and (p_restock or description not in ('Cost of goods sold','Inventory cost'));
 insert into private.agri_customer_credit_events(shop_id,customer_id,invoice_id,cancellation_request_id,credit_date,original_amount,remaining_amount,refundable_original,refundable_remaining) values(p_shop,inv.customer_id,p_invoice,p_request,p_date,inv.amount_paid,inv.amount_paid,monetary_paid,monetary_paid) returning id into credit_id;
 v_result:=jsonb_build_object('invoice_id',p_invoice,'invoice_number',inv.invoice_number,'status','CANCELLED','balance_due',0,'original_amount',inv.grand_total,'stock_cost_reversed',case when p_restock then original_cost else 0 end,'journal_id',journal_id,'refund',false,'credit_id',credit_id,'credit_amount',inv.amount_paid,'refundable_money',monetary_paid);
 update private.agri_sale_cancellations set result=v_result where shop_id=p_shop and request_id=p_request;
 return v_result;
end $$;

revoke all on function private.agri_cancel_paid_sale_credit_v1(uuid,uuid,uuid,date,text,boolean) from public,anon,authenticated;
grant execute on function private.agri_cancel_paid_sale_credit_v1(uuid,uuid,uuid,date,text,boolean) to authenticated;
create function public.agri_cancel_paid_sale_credit_v1(p_shop uuid,p_invoice uuid,p_request uuid,p_date date,p_reason text,p_restock boolean)
returns jsonb language sql security invoker set search_path='' as $$select private.agri_cancel_paid_sale_credit_v1(p_shop,p_invoice,p_request,p_date,p_reason,p_restock)$$;
revoke all on function public.agri_cancel_paid_sale_credit_v1(uuid,uuid,uuid,date,text,boolean) from public,anon,authenticated;
grant execute on function public.agri_cancel_paid_sale_credit_v1(uuid,uuid,uuid,date,text,boolean) to authenticated;

create function private.agri_apply_customer_credit_v1(p_shop uuid,p_customer uuid,p_credit uuid,p_invoice uuid,p_request uuid,p_date date,p_amount numeric)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); prior private.agri_customer_credit_allocations%rowtype;
 credit private.agri_customer_credit_events%rowtype; inv public.agri_sales_invoices%rowtype; v_result jsonb; cash_portion numeric;
begin
 if not private.agri_has_shop_permission(p_shop,'FARMER_CREDIT_APPLY') then raise exception 'Not authorized'; end if;
 if p_shop is null or p_customer is null or p_credit is null or p_invoice is null or p_request is null or p_date is null or p_date>(now() at time zone 'Asia/Kolkata')::date
 or p_amount is null or p_amount::text in ('NaN','Infinity','-Infinity') or p_amount<=0 or p_amount<>round(p_amount,2) then raise exception 'Invalid credit application'; end if;
 perform 1 from public.agri_customers where shop_id=p_shop and id=p_customer and is_active for update;
 if not found then raise exception 'Customer not found'; end if;
 -- Check replay before looking at balances, allowing identical retries after settlement.
 select * into prior from private.agri_customer_credit_allocations where shop_id=p_shop and request_id=p_request for update;
 if found then
  if prior.auth_actor_id<>actor or prior.customer_id<>p_customer or prior.credit_id<>p_credit or prior.invoice_id<>p_invoice or prior.allocation_date<>p_date or prior.amount<>p_amount then raise exception 'Request already used for another credit application'; end if;
  if prior.result is not null then return prior.result; end if;
 end if;
 select * into credit from private.agri_customer_credit_events where shop_id=p_shop and customer_id=p_customer and id=p_credit for update;
 if not found or credit.credit_date>p_date or p_amount>credit.remaining_amount then raise exception 'Credit not available for this customer, date or amount'; end if;
 select * into inv from public.agri_sales_invoices where shop_id=p_shop and customer_id=p_customer and id=p_invoice for update;
 if not found or inv.status not in('POSTED','PART_PAID') or p_amount>inv.balance_due or inv.balance_due<>inv.grand_total-inv.amount_paid or (inv.invoice_date at time zone 'Asia/Kolkata')::date>p_date then raise exception 'Invoice not available for this customer, date or amount'; end if;
 if exists(select 1 from private.agri_bill_interest_charges c where c.shop_id=p_shop and c.invoice_id=p_invoice and not c.voided and c.paid<c.assessed) then raise exception 'Outstanding interest must be settled first'; end if;
 perform set_config('agri.request_id','CREDIT-APPLY:'||p_request::text,true);
 perform set_config('agri.change_reason','Apply exact pre-existing shop credit; no new cash',true);
 cash_portion:=least(p_amount,credit.refundable_remaining);
 insert into private.agri_customer_credit_allocations(shop_id,customer_id,request_id,auth_actor_id,credit_id,invoice_id,allocation_date,amount,refundable_consumed)
 values(p_shop,p_customer,p_request,actor,p_credit,p_invoice,p_date,p_amount,cash_portion);
 update private.agri_customer_credit_events set remaining_amount=remaining_amount-p_amount,refundable_remaining=refundable_remaining-cash_portion where shop_id=p_shop and id=p_credit;
 update public.agri_sales_invoices set amount_paid=amount_paid+p_amount,balance_due=balance_due-p_amount,status=case when balance_due=p_amount then 'PAID' else 'PART_PAID' end where shop_id=p_shop and id=p_invoice;
 -- Receivable was credited by the original payment and debited by the new
 -- invoice. This matches the two subledger entries: no second cash/GL entry.
 v_result:=jsonb_build_object('credit_id',p_credit,'invoice_id',p_invoice,'invoice_number',inv.invoice_number,'applied',p_amount,'credit_remaining',credit.remaining_amount-p_amount,'invoice_due',inv.balance_due-p_amount,'cash_received',0);
 update private.agri_customer_credit_allocations set result=v_result where shop_id=p_shop and request_id=p_request;
 return v_result;
end $$;
revoke all on function private.agri_apply_customer_credit_v1(uuid,uuid,uuid,uuid,uuid,date,numeric) from public,anon,authenticated;
grant execute on function private.agri_apply_customer_credit_v1(uuid,uuid,uuid,uuid,uuid,date,numeric) to authenticated;
create function public.agri_apply_customer_credit_v1(p_shop uuid,p_customer uuid,p_credit uuid,p_invoice uuid,p_request uuid,p_date date,p_amount numeric)
returns jsonb language sql security invoker set search_path='' as $$select private.agri_apply_customer_credit_v1(p_shop,p_customer,p_credit,p_invoice,p_request,p_date,p_amount)$$;
revoke all on function public.agri_apply_customer_credit_v1(uuid,uuid,uuid,uuid,uuid,date,numeric) from public,anon,authenticated;
grant execute on function public.agri_apply_customer_credit_v1(uuid,uuid,uuid,uuid,uuid,date,numeric) to authenticated;
commit;
