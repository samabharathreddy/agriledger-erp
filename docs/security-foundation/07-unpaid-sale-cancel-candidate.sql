-- STAGING ONLY. Correct an unpaid, newly posted credit sale after verifying all
-- exact original goods are physically available to return to saleable stock.
-- Does not perform a refund, GST filing, write-off, or an imported-bill rewrite.
begin;
create table private.agri_sale_cancellations(
 shop_id uuid not null references public.agri_shops(id),
 request_id uuid not null,
 auth_actor_id uuid not null,
 invoice_id uuid not null,
 cancellation_date date not null,
 reason text not null check(length(reason) between 1 and 240),
 settlement_mode text not null default 'UNPAID' check(settlement_mode in ('UNPAID','CREDIT')),
 restock boolean not null default true,
 result jsonb,
 created_at timestamptz not null default now(),
 primary key(shop_id,request_id),
 unique(shop_id,invoice_id),
 foreign key(shop_id,invoice_id) references public.agri_sales_invoices(shop_id,id)
);
alter table private.agri_sale_cancellations enable row level security;
alter table private.agri_sale_cancellations force row level security;
revoke all on private.agri_sale_cancellations from public,anon,authenticated;

create function private.agri_cancel_unpaid_sale_v1(
 p_shop uuid,p_invoice uuid,p_request uuid,p_date date,p_reason text
) returns jsonb language plpgsql security definer set search_path='' as $$
declare
 actor uuid:=auth.uid(); reason text:=nullif(btrim(p_reason),'');
 prior private.agri_sale_cancellations%rowtype;
 sale private.agri_sale_requests%rowtype;
 inv public.agri_sales_invoices%rowtype;
 batch public.agri_stock_batches%rowtype;
 original_journal public.agri_journal_entries%rowtype;
 movement record; item record; journal_count integer; item_count integer; move_count integer;
 original_cost numeric; debit_total numeric; credit_total numeric; journal_id uuid; v_result jsonb;
begin
 if not private.agri_has_shop_permission(p_shop,'SALE_CANCEL') then raise exception 'Not authorized'; end if;
 if p_shop is null or p_invoice is null or p_request is null or p_date is null or p_date>(now() at time zone 'Asia/Kolkata')::date or reason is null or length(reason)>240 then raise exception 'Valid cancellation reason and date required'; end if;
 select * into sale from private.agri_sale_requests where shop_id=p_shop and invoice_id=p_invoice and result is not null;
 if not found then raise exception 'Original atomic credit sale not found'; end if;
 select * into inv from public.agri_sales_invoices where shop_id=p_shop and id=p_invoice;
 if not found or p_date<(inv.invoice_date at time zone 'Asia/Kolkata')::date then raise exception 'Cancellation predates or cannot find original invoice'; end if;
 insert into private.agri_sale_cancellations(shop_id,request_id,auth_actor_id,invoice_id,cancellation_date,reason) values(p_shop,p_request,actor,p_invoice,p_date,reason) on conflict do nothing;
 select * into prior from private.agri_sale_cancellations where shop_id=p_shop and request_id=p_request for update;
 if not found then raise exception 'Invoice already cancelled'; end if;
 if prior.auth_actor_id<>actor or prior.invoice_id<>p_invoice or prior.cancellation_date<>p_date or prior.reason<>reason or prior.settlement_mode<>'UNPAID' or prior.restock is distinct from true then raise exception 'Request already used for another cancellation'; end if;
 if prior.result is not null then return prior.result; end if;

 perform 1 from public.agri_customers where shop_id=p_shop and id=inv.customer_id for update;
 if not found then raise exception 'Original customer not found'; end if;
 select * into inv from public.agri_sales_invoices where shop_id=p_shop and id=p_invoice for update;
 if not found or inv.status<>'POSTED' or inv.source_type<>'LIVE' or inv.amount_paid<>0 or inv.balance_due<>inv.grand_total or inv.grand_total<>(sale.result->>'grand_total')::numeric then raise exception 'Only an unchanged unpaid credit sale can be cancelled here'; end if;
 if exists(select 1 from public.agri_payment_allocations a join public.agri_payments p on p.shop_id=a.shop_id and p.id=a.payment_id where a.shop_id=p_shop and a.sales_invoice_id=p_invoice and p.status='POSTED')
 or exists(select 1 from private.agri_bill_interest_charges c where c.shop_id=p_shop and c.invoice_id=p_invoice and not c.voided) then raise exception 'Active payment or interest needs correction before cancellation'; end if;

 select count(*) into item_count from public.agri_sales_invoice_items where shop_id=p_shop and invoice_id=p_invoice;
 select count(*) into move_count from public.agri_stock_movements where shop_id=p_shop and reference_id=p_invoice and reference_type='SALE' and movement_type='SALE';
 if item_count=0 or move_count<>item_count or item_count<>jsonb_array_length(sale.payload->'lines') or exists(select 1 from public.agri_sales_invoice_items where shop_id=p_shop and invoice_id=p_invoice group by batch_id having count(*)>1) then raise exception 'Original stock movements need review'; end if;
 for item in select * from public.agri_sales_invoice_items where shop_id=p_shop and invoice_id=p_invoice order by batch_id loop
  select * into batch from public.agri_stock_batches where shop_id=p_shop and id=item.batch_id and warehouse_id=inv.warehouse_id for update;
  if not found or batch.status is distinct from 'AVAILABLE' or batch.product_id is distinct from item.product_id or batch.qty_on_hand is null or batch.qty_on_hand::text in('NaN','Infinity','-Infinity') or batch.qty_on_hand<0 or batch.expiry_date is not null and batch.expiry_date<=(now() at time zone 'Asia/Kolkata')::date then raise exception 'Exact saleable batch cannot be restored'; end if;
  if exists(select 1 from public.agri_stock_movements where shop_id=p_shop and warehouse_id=inv.warehouse_id and batch_id=batch.id and (movement_date at time zone 'Asia/Kolkata')::date>p_date) then raise exception 'Later stock movement affects this cancellation'; end if;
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
 if debit_total<>inv.grand_total+original_cost or debit_total<>credit_total or exists(select 1 from public.agri_journal_lines where shop_id=p_shop and journal_entry_id=original_journal.id and not((debit>0 and credit=0) or (credit>0 and debit=0))) then raise exception 'Original sale journal amounts need review'; end if;

 perform set_config('agri.request_id','SALE-CANCEL:'||p_request::text,true);
 perform set_config('agri.change_reason',reason,true);
 for movement in select * from public.agri_stock_movements where shop_id=p_shop and reference_id=p_invoice and reference_type='SALE' and movement_type='SALE' order by batch_id loop
  update public.agri_stock_batches set qty_on_hand=qty_on_hand+movement.qty_out where shop_id=p_shop and warehouse_id=inv.warehouse_id and id=movement.batch_id;
  if not found then raise exception 'Original batch missing during cancellation'; end if;
  insert into public.agri_stock_movements(shop_id,warehouse_id,product_id,batch_id,movement_type,reference_type,reference_id,movement_date,qty_in,qty_out,unit_cost)
  values(p_shop,inv.warehouse_id,movement.product_id,movement.batch_id,'SALE_RETURN','SALE_CANCEL',p_invoice,p_date::timestamp at time zone 'Asia/Kolkata',movement.qty_out,0,movement.unit_cost);
 end loop;
 -- Retain all original invoice and item values; only active due becomes zero.
 update public.agri_sales_invoices set status='CANCELLED',balance_due=0 where shop_id=p_shop and id=p_invoice;
 insert into public.agri_journal_entries(shop_id,branch_id,journal_number,journal_date,source_type,source_id,narration,status)
 values(p_shop,inv.branch_id,'SALE-CANCEL-'||p_invoice::text,p_date,'SALE_CANCEL',p_invoice,'Correction of unpaid credit sale','POSTED') returning id into journal_id;
 insert into public.agri_journal_lines(shop_id,journal_entry_id,account_id,debit,credit,description)
 select p_shop,journal_id,account_id,credit,debit,'Reverse original sale' from public.agri_journal_lines where shop_id=p_shop and journal_entry_id=original_journal.id;
 v_result:=jsonb_build_object('invoice_id',p_invoice,'invoice_number',inv.invoice_number,'status','CANCELLED','balance_due',0,'original_amount',inv.grand_total,'stock_cost_reversed',original_cost,'journal_id',journal_id,'refund',false);
 update private.agri_sale_cancellations set result=v_result where shop_id=p_shop and request_id=p_request;
 return v_result;
end $$;
revoke all on function private.agri_cancel_unpaid_sale_v1(uuid,uuid,uuid,date,text) from public,anon,authenticated;
grant execute on function private.agri_cancel_unpaid_sale_v1(uuid,uuid,uuid,date,text) to authenticated;
create function public.agri_cancel_unpaid_sale_v1(p_shop uuid,p_invoice uuid,p_request uuid,p_date date,p_reason text)
returns jsonb language sql security invoker set search_path='' as $$select private.agri_cancel_unpaid_sale_v1(p_shop,p_invoice,p_request,p_date,p_reason)$$;
revoke all on function public.agri_cancel_unpaid_sale_v1(uuid,uuid,uuid,date,text) from public,anon,authenticated;
grant execute on function public.agri_cancel_unpaid_sale_v1(uuid,uuid,uuid,date,text) to authenticated;
commit;
