-- STAGING ONLY. Single-category new credit sale for a named farmer, using
-- confirmed current stock and master price/tax evidence. Mixed-category
-- multi-document checkout, cash-at-billing and cancellation are separate work.
begin;
create table private.agri_sale_account_map(
 shop_id uuid primary key references public.agri_shops(id),
 receivable_account_id uuid not null,
 revenue_account_id uuid not null,
 tax_account_id uuid not null,
 inventory_account_id uuid not null,
 cogs_account_id uuid not null,
 foreign key(shop_id,receivable_account_id) references public.agri_accounts(shop_id,id),
 foreign key(shop_id,revenue_account_id) references public.agri_accounts(shop_id,id),
 foreign key(shop_id,tax_account_id) references public.agri_accounts(shop_id,id),
 foreign key(shop_id,inventory_account_id) references public.agri_accounts(shop_id,id),
 foreign key(shop_id,cogs_account_id) references public.agri_accounts(shop_id,id),
 check(receivable_account_id<>inventory_account_id)
);
create table private.agri_sale_requests(
 shop_id uuid not null references public.agri_shops(id),
 request_id uuid not null,
 auth_actor_id uuid not null,
 payload jsonb not null,
 invoice_id uuid,
 result jsonb,
 created_at timestamptz not null default now(),
 primary key(shop_id,request_id),
 foreign key(shop_id,invoice_id) references public.agri_sales_invoices(shop_id,id)
);
alter table private.agri_sale_account_map enable row level security;
alter table private.agri_sale_account_map force row level security;
alter table private.agri_sale_requests enable row level security;
alter table private.agri_sale_requests force row level security;
revoke all on private.agri_sale_account_map,private.agri_sale_requests from public,anon,authenticated;

create function private.agri_post_credit_sale_v1(
 p_shop uuid,p_branch uuid,p_warehouse uuid,p_customer uuid,p_request uuid,
 p_date date,p_category text,p_invoice_type text,p_lines jsonb,p_notes text default null
) returns jsonb language plpgsql security definer set search_path='' as $$
declare
 actor uuid:=auth.uid(); prior private.agri_sale_requests%rowtype; request_payload jsonb;
 seq public.agri_document_sequences%rowtype; cfg private.agri_sale_account_map%rowtype;
 product public.agri_products%rowtype; batch public.agri_stock_batches%rowtype;
 line record; qty_places integer; rate numeric; line_net numeric; line_tax numeric;
 subtotal numeric:=0; tax numeric:=0; cogs numeric:=0; total numeric;
 prepared jsonb:='[]'::jsonb; v_invoice_number text; v_invoice_id uuid; journal_id uuid; v_result jsonb;
begin
 if not private.agri_has_shop_permission(p_shop,'SALE_POST') then raise exception 'Not authorized'; end if;
 if p_shop is null or p_branch is null or p_warehouse is null or p_customer is null or p_request is null
  or p_date is null or p_date>(now() at time zone 'Asia/Kolkata')::date then raise exception 'Invalid sale account or date'; end if;
 if p_category not in('FERTILIZER','PESTICIDE','SEED') or p_category is null or p_invoice_type not in('TAX','BILL_OF_SUPPLY') or p_invoice_type is null then raise exception 'Invalid invoice series/type'; end if;
 if length(p_notes)>500 then raise exception 'Notes too long'; end if;
 if jsonb_typeof(p_lines) is distinct from 'array' or jsonb_array_length(p_lines)=0 or jsonb_array_length(p_lines)>200 then raise exception 'Select invoice lines'; end if;
 if exists(select 1 from jsonb_to_recordset(p_lines) x(batch_id uuid,unit_id uuid,qty numeric,unit_price numeric)
  where x.batch_id is null or x.unit_id is null or x.qty is null or x.qty::text in('NaN','Infinity','-Infinity') or x.qty<=0 or x.unit_price is null or x.unit_price::text in('NaN','Infinity','-Infinity') or x.unit_price<=0 or x.unit_price<>round(x.unit_price,2))
  or exists(select 1 from jsonb_to_recordset(p_lines) x(batch_id uuid,unit_id uuid,qty numeric,unit_price numeric) group by x.batch_id having count(*)>1) then raise exception 'Invalid invoice lines'; end if;
 select jsonb_build_object('branch',p_branch,'warehouse',p_warehouse,'customer',p_customer,'date',p_date,'category',p_category,'invoice_type',p_invoice_type,'lines',jsonb_agg(to_jsonb(x) order by x.batch_id),'notes',p_notes)
 into request_payload from jsonb_to_recordset(p_lines) x(batch_id uuid,unit_id uuid,qty numeric,unit_price numeric);
 insert into private.agri_sale_requests(shop_id,request_id,auth_actor_id,payload) values(p_shop,p_request,actor,request_payload) on conflict do nothing;
 select * into prior from private.agri_sale_requests where shop_id=p_shop and request_id=p_request for update;
 if prior.auth_actor_id<>actor or prior.payload<>request_payload then raise exception 'Request already used for another sale'; end if;
 if prior.result is not null then return prior.result; end if;
 -- The same customer lock as payment posting and deterministic exact batch locks.
 perform 1 from public.agri_customers where shop_id=p_shop and id=p_customer and is_active for update;
 if not found then raise exception 'Customer not found'; end if;
 if not exists(select 1 from public.agri_branches where shop_id=p_shop and id=p_branch and is_active)
   or not exists(select 1 from public.agri_warehouses where shop_id=p_shop and branch_id=p_branch and id=p_warehouse and is_active) then raise exception 'Warehouse/branch mismatch'; end if;
 select * into cfg from private.agri_sale_account_map where shop_id=p_shop;
 if not found or (select count(*) from public.agri_accounts where shop_id=p_shop and is_active and ((id in(cfg.receivable_account_id,cfg.inventory_account_id) and account_type='ASSET') or(id=cfg.revenue_account_id and account_type='INCOME') or(id=cfg.tax_account_id and account_type='LIABILITY') or(id=cfg.cogs_account_id and account_type='EXPENSE')))<>5 then raise exception 'Sale accounting mapping not configured'; end if;
 for line in select * from jsonb_to_recordset(p_lines) x(batch_id uuid,unit_id uuid,qty numeric,unit_price numeric) order by x.batch_id loop
  select * into batch from public.agri_stock_batches where shop_id=p_shop and warehouse_id=p_warehouse and id=line.batch_id for update;
  if not found or batch.status is distinct from 'AVAILABLE' or batch.qty_on_hand is null or batch.qty_on_hand::text in('NaN','Infinity','-Infinity') or batch.qty_on_hand<line.qty then raise exception 'Selected batch unavailable or insufficient stock'; end if;
  if batch.expiry_date is not null and batch.expiry_date<=(now() at time zone 'Asia/Kolkata')::date then raise exception 'Expired batch cannot be sold'; end if;
  if batch.manufacture_date is not null and batch.manufacture_date>p_date then raise exception 'Batch manufactured after sale date'; end if;
  if exists(select 1 from public.agri_stock_movements where shop_id=p_shop and warehouse_id=p_warehouse and batch_id=batch.id and (movement_date at time zone 'Asia/Kolkata')::date>p_date) then raise exception 'Later stock movement affects this batch'; end if;
  select * into product from public.agri_products where shop_id=p_shop and id=batch.product_id and is_active for share;
  if not found or product.product_type<>p_category or product.base_unit_id is distinct from line.unit_id then raise exception 'Product/series/unit mismatch'; end if;
  if product.track_expiry and batch.expiry_date is null then raise exception 'Required expiry not recorded'; end if;
  select decimal_places into qty_places from public.agri_units where shop_id=p_shop and id=line.unit_id;
  if qty_places is null or qty_places<0 or qty_places>6 or line.qty<>round(line.qty,qty_places) then raise exception 'Invalid quantity precision'; end if;
  select t.rate into rate from public.agri_tax_rates t where t.shop_id=p_shop and t.id=product.tax_rate_id and t.is_active;
  if rate is null or rate::text in('NaN','Infinity','-Infinity') or rate<0 or rate>100 or (p_invoice_type='BILL_OF_SUPPLY' and rate<>0) then raise exception 'Verify product GST mapping'; end if;
  if batch.mrp is null or batch.mrp::text in('NaN','Infinity','-Infinity') or batch.mrp<=0 or line.unit_price*(1+rate/100)>batch.mrp+.000001 then raise exception 'Tax-inclusive unit price exceeds batch MRP or MRP missing'; end if;
  if batch.unit_cost is null or batch.unit_cost::text in('NaN','Infinity','-Infinity') or batch.unit_cost<0 then raise exception 'Batch cost not verified'; end if;
  line_net:=round(line.qty*line.unit_price,2);line_tax:=round(line_net*rate/100,2);
  subtotal:=subtotal+line_net;tax:=tax+line_tax;cogs:=cogs+round(line.qty*batch.unit_cost,2);
  prepared:=prepared||jsonb_build_array(jsonb_build_object('batch_id',batch.id,'product_id',product.id,'unit_id',line.unit_id,'qty',line.qty,'price',line.unit_price,'tax_rate',rate,'tax_amount',line_tax,'line_total',line_net+line_tax,'unit_cost',batch.unit_cost));
 end loop;
 total:=subtotal+tax;if total<=0 then raise exception 'Invalid sale total'; end if;
 perform set_config('agri.request_id','SALE:'||p_request::text,true);
 perform set_config('agri.change_reason','Credit sale with exact stock posting',true);
 update public.agri_document_sequences set next_number=next_number+1 where shop_id=p_shop and branch_id=p_branch and document_type='SALE_'||p_category returning * into seq;
 if not found or btrim(seq.prefix)='' or length((seq.next_number-1)::text)>seq.padding then raise exception 'Invoice series not configured or exhausted'; end if;
 v_invoice_number:=seq.prefix||lpad((seq.next_number-1)::text,seq.padding,'0');
 if exists(select 1 from public.agri_sales_invoices i where i.shop_id=p_shop and upper(i.invoice_number)=upper(v_invoice_number)) then raise exception 'Generated invoice number already exists'; end if;
 insert into public.agri_sales_invoices(shop_id,branch_id,warehouse_id,customer_id,invoice_number,invoice_date,invoice_type,status,subtotal,discount_total,tax_total,grand_total,amount_paid,balance_due,source_type,notes)
 values(p_shop,p_branch,p_warehouse,p_customer,v_invoice_number,p_date::timestamp at time zone 'Asia/Kolkata',p_invoice_type,'POSTED',subtotal,0,tax,total,0,total,'LIVE',p_notes) returning id into v_invoice_id;
 for line in select * from jsonb_to_recordset(prepared) x(batch_id uuid,product_id uuid,unit_id uuid,qty numeric,price numeric,tax_rate numeric,tax_amount numeric,line_total numeric,unit_cost numeric) order by x.batch_id loop
  insert into public.agri_sales_invoice_items(shop_id,invoice_id,product_id,batch_id,unit_id,qty,unit_price,discount_amount,tax_rate,tax_amount,line_total)
  values(p_shop,v_invoice_id,line.product_id,line.batch_id,line.unit_id,line.qty,line.price,0,line.tax_rate,line.tax_amount,line.line_total);
  update public.agri_stock_batches set qty_on_hand=qty_on_hand-line.qty where shop_id=p_shop and warehouse_id=p_warehouse and id=line.batch_id and qty_on_hand>=line.qty;
  if not found then raise exception 'Stock changed before posting'; end if;
  insert into public.agri_stock_movements(shop_id,warehouse_id,product_id,batch_id,movement_type,reference_type,reference_id,movement_date,qty_in,qty_out,unit_cost)
   values(p_shop,p_warehouse,line.product_id,line.batch_id,'SALE','SALE',v_invoice_id,p_date::timestamp at time zone 'Asia/Kolkata',0,line.qty,line.unit_cost);
 end loop;
 insert into public.agri_journal_entries(shop_id,branch_id,journal_number,journal_date,source_type,source_id,narration,status)
 values(p_shop,p_branch,'SALE-'||v_invoice_id::text,p_date,'SALE',v_invoice_id,'Credit sale with stock and cost','POSTED') returning id into journal_id;
 insert into public.agri_journal_lines(shop_id,journal_entry_id,account_id,debit,credit,description) values
 (p_shop,journal_id,cfg.receivable_account_id,total,0,'Farmer receivable'),
 (p_shop,journal_id,cfg.revenue_account_id,0,subtotal,'Product sale');
 if tax>0 then insert into public.agri_journal_lines(shop_id,journal_entry_id,account_id,debit,credit,description) values(p_shop,journal_id,cfg.tax_account_id,0,tax,'Tax liability'); end if;
 if cogs>0 then insert into public.agri_journal_lines(shop_id,journal_entry_id,account_id,debit,credit,description) values(p_shop,journal_id,cfg.cogs_account_id,cogs,0,'Cost of goods sold'),(p_shop,journal_id,cfg.inventory_account_id,0,cogs,'Inventory cost'); end if;
 v_result:=jsonb_build_object('invoice_id',v_invoice_id,'invoice_number',v_invoice_number,'subtotal',subtotal,'tax',tax,'grand_total',total,'due',total,'cogs',cogs,'journal_id',journal_id);
 update private.agri_sale_requests set invoice_id=v_invoice_id,result=v_result where shop_id=p_shop and request_id=p_request;
 return v_result;
end $$;
revoke all on function private.agri_post_credit_sale_v1(uuid,uuid,uuid,uuid,uuid,date,text,text,jsonb,text) from public,anon,authenticated;
grant execute on function private.agri_post_credit_sale_v1(uuid,uuid,uuid,uuid,uuid,date,text,text,jsonb,text) to authenticated;
create function public.agri_post_credit_sale_v1(p_shop uuid,p_branch uuid,p_warehouse uuid,p_customer uuid,p_request uuid,p_date date,p_category text,p_invoice_type text,p_lines jsonb,p_notes text default null)
 returns jsonb language sql security invoker set search_path='' as $$select private.agri_post_credit_sale_v1(p_shop,p_branch,p_warehouse,p_customer,p_request,p_date,p_category,p_invoice_type,p_lines,p_notes)$$;
revoke all on function public.agri_post_credit_sale_v1(uuid,uuid,uuid,uuid,uuid,date,text,text,jsonb,text) from public,anon,authenticated;
grant execute on function public.agri_post_credit_sale_v1(uuid,uuid,uuid,uuid,uuid,date,text,text,jsonb,text) to authenticated;
-- Server-side posting is the only write path in this staging candidate.
revoke insert,update,delete,truncate on public.agri_sales_invoices,public.agri_sales_invoice_items,public.agri_stock_batches,public.agri_stock_movements,public.agri_document_sequences from public,anon,authenticated;
commit;
