-- ISOLATED STAGING ONLY. A payment may repay agreed bill interest first, then
-- oldest selected bill principal. An interest assessment is an independent
-- subledger charge (income is recognized on collection in this candidate).
-- Confirm accounting policy before integrating; fixed agreed charges only.
begin;

create table private.agri_interest_account_map (
 shop_id uuid primary key references public.agri_shops(id),
 income_account_id uuid not null,
 foreign key(shop_id,income_account_id) references public.agri_accounts(shop_id,id)
);
create table private.agri_bill_interest_charges (
 id uuid primary key default gen_random_uuid(),
 shop_id uuid not null references public.agri_shops(id),
 invoice_id uuid not null,
 request_id uuid not null,
 assessed_date date not null,
 assessment_year integer not null check(assessment_year=extract(year from assessed_date)),
 reason text not null check(length(reason) between 1 and 240),
 assessed numeric not null check(assessed>0 and assessed=round(assessed,2)),
 paid numeric not null default 0 check(paid>=0 and paid=round(paid,2) and paid<=assessed),
 voided boolean not null default false,
 unique(shop_id,id),
 foreign key(shop_id,invoice_id) references public.agri_sales_invoices(shop_id,id),
 foreign key(shop_id,request_id) references private.agri_payment_requests(shop_id,request_id)
);
create unique index agri_one_active_interest_charge_per_year
 on private.agri_bill_interest_charges(shop_id,invoice_id,assessment_year) where not voided;
create index agri_interest_invoice_date on private.agri_bill_interest_charges(shop_id,invoice_id,assessed_date,id);
create table private.agri_interest_receipt_links (
 id uuid primary key default gen_random_uuid(),
 shop_id uuid not null,
 payment_id uuid not null,
 charge_id uuid not null,
 amount numeric not null check(amount>0 and amount=round(amount,2)),
 foreign key(shop_id,payment_id) references public.agri_payments(shop_id,id),
 foreign key(shop_id,charge_id) references private.agri_bill_interest_charges(shop_id,id),
 unique(shop_id,payment_id,charge_id)
);
alter table private.agri_interest_account_map enable row level security;
alter table private.agri_interest_account_map force row level security;
alter table private.agri_bill_interest_charges enable row level security;
alter table private.agri_bill_interest_charges force row level security;
alter table private.agri_interest_receipt_links enable row level security;
alter table private.agri_interest_receipt_links force row level security;
revoke all on private.agri_interest_account_map,private.agri_bill_interest_charges,private.agri_interest_receipt_links from public,anon,authenticated;
create trigger agri_audit_interest_charge after insert or update or delete on private.agri_bill_interest_charges for each row execute function private.agri_write_audit_log();
create trigger agri_audit_interest_link after insert or update or delete on private.agri_interest_receipt_links for each row execute function private.agri_write_audit_log();

-- Even the principal-only endpoint cannot pay down a bill ahead of already
-- assessed unpaid interest on that bill. Interest collection updates charge
-- allocations before setting amount_paid; corrections only decrease it.
create function private.agri_guard_interest_first() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if new.amount_paid>old.amount_paid and exists(
  select 1 from private.agri_bill_interest_charges c
  where c.shop_id=old.shop_id and c.invoice_id=old.id and not c.voided and c.paid<c.assessed
 ) then raise exception 'Outstanding bill interest must be paid first'; end if;
 return new;
end $$;
revoke all on function private.agri_guard_interest_first() from public,anon,authenticated;
create trigger agri_invoice_interest_first before update of amount_paid on public.agri_sales_invoices for each row execute function private.agri_guard_interest_first();

create function private.agri_collect_interest_v2(
 p_shop uuid,p_branch uuid,p_customer uuid,p_request uuid,p_date date,p_amount numeric,
 p_method text,p_reference text,p_bill_ids uuid[],p_assessments jsonb default '[]'::jsonb,p_confirm_repeat boolean default false
) returns jsonb language plpgsql security definer set search_path='' as $$
declare
 actor uuid:=auth.uid(); ref text:=nullif(btrim(p_reference),'');
 payload jsonb; prior private.agri_payment_requests%rowtype;
 inv public.agri_sales_invoices%rowtype; cfg private.agri_payment_account_map%rowtype;
 seq public.agri_document_sequences%rowtype; charge private.agri_bill_interest_charges%rowtype;
 assessment record; bill_id uuid; selected_count integer; due_principal numeric:=0; due_interest numeric:=0;
 left_amount numeric; take numeric; principal_paid numeric:=0; interest_paid numeric:=0;
 receipt_id uuid; journal_id uuid; income_account uuid; receipt_number text; v_result jsonb;
begin
 if not private.agri_has_shop_permission(p_shop,'FARMER_PAYMENT_POST') then raise exception 'Not authorized'; end if;
 if p_shop is null or p_branch is null or p_customer is null or p_request is null
   or p_date is null or p_date>(now() at time zone 'Asia/Kolkata')::date then raise exception 'Invalid payment date or account'; end if;
 if p_amount is null or p_amount::text in ('NaN','Infinity','-Infinity') or p_amount<=0 or p_amount<>round(p_amount,2) then raise exception 'Invalid payment amount'; end if;
 if p_method is null or p_method not in ('CASH','UPI','CARD','BANK_TRANSFER','CHEQUE') or length(ref)>100 then raise exception 'Invalid payment method or reference'; end if;
 if cardinality(p_bill_ids) is null or cardinality(p_bill_ids)=0 or cardinality(p_bill_ids)>1000
   or exists(select 1 from unnest(p_bill_ids) x where x is null)
   or cardinality(p_bill_ids)<>(select count(distinct x) from unnest(p_bill_ids) x) then raise exception 'Select unique bills'; end if;
 if jsonb_typeof(p_assessments) is distinct from 'array' or jsonb_array_length(p_assessments)>cardinality(p_bill_ids) then raise exception 'Invalid assessments'; end if;
 if jsonb_array_length(p_assessments)>0 and not private.agri_has_shop_permission(p_shop,'FARMER_INTEREST_ASSESS') then raise exception 'Not authorized to assess interest'; end if;
 if exists(select 1 from jsonb_to_recordset(p_assessments) x(invoice_id uuid,amount numeric,reason text)
  where x.invoice_id is null or not x.invoice_id=any(p_bill_ids) or x.amount is null or x.amount::text in ('NaN','Infinity','-Infinity') or x.amount<=0 or x.amount<>round(x.amount,2) or nullif(btrim(x.reason),'') is null or length(btrim(x.reason))>240)
  or exists(select 1 from jsonb_to_recordset(p_assessments) x(invoice_id uuid,amount numeric,reason text) group by x.invoice_id having count(*)>1) then raise exception 'Invalid interest assessment'; end if;
 -- Canonical payload protects one receipt from duplicate taps, retries and
 -- reordered bill selection. Shares request namespace with principal v1.
 select jsonb_build_object('type','INTEREST_V2','branch',p_branch,'customer',p_customer,'date',p_date,'amount',p_amount,'method',p_method,'reference',ref,
  'bill_ids',(select jsonb_agg(x order by x) from unnest(p_bill_ids) x),
  'assessments',coalesce((select jsonb_agg(jsonb_build_object('invoice_id',x.invoice_id,'amount',x.amount,'reason',btrim(x.reason)) order by x.invoice_id) from jsonb_to_recordset(p_assessments) x(invoice_id uuid,amount numeric,reason text)),'[]'::jsonb)) into payload;
 insert into private.agri_payment_requests(shop_id,request_id,auth_actor_id,request_payload) values(p_shop,p_request,actor,payload) on conflict do nothing;
 select * into prior from private.agri_payment_requests where shop_id=p_shop and request_id=p_request for update;
 if prior.auth_actor_id<>actor or prior.request_payload<>payload then raise exception 'Request already used for another payment'; end if;
 if prior.result is not null then return prior.result; end if;
 perform 1 from public.agri_customers where shop_id=p_shop and id=p_customer and is_active for update;
 if not found then raise exception 'Customer not found'; end if;
 if not exists(select 1 from public.agri_branches where shop_id=p_shop and id=p_branch and is_active) then raise exception 'Branch not found'; end if;
 select * into cfg from private.agri_payment_account_map where shop_id=p_shop and method=p_method;
 if not found or (select count(*) from public.agri_accounts where shop_id=p_shop and is_active and account_type='ASSET' and id in(cfg.receipt_account_id,cfg.receivable_account_id))<>2 then raise exception 'Receipt accounts not configured'; end if;
 select m.income_account_id into income_account from private.agri_interest_account_map m join public.agri_accounts a on a.shop_id=m.shop_id and a.id=m.income_account_id and a.is_active and a.account_type='INCOME' where m.shop_id=p_shop;
 if income_account is null then raise exception 'Interest income account not configured'; end if;
 if ref is not null and p_method<>'CASH' then
  perform pg_advisory_xact_lock(hashtextextended(p_shop::text||':'||lower(ref),0));
  if exists(select 1 from public.agri_payments where shop_id=p_shop and method<>'CASH' and lower(btrim(reference_no))=lower(ref) and status='POSTED') then raise exception 'Payment reference already recorded'; end if;
 end if;
 if p_method<>'CASH' and not coalesce(p_confirm_repeat,false) and exists(select 1 from public.agri_payments where shop_id=p_shop and customer_id=p_customer and status='POSTED' and method=p_method and direction='IN' and amount=p_amount and (payment_date at time zone 'Asia/Kolkata')::date=p_date and (ref is null or nullif(btrim(reference_no),'') is null)) then raise exception 'Confirm separate genuine payment'; end if;
 -- Serialize customer and all selected invoices, then charges. Refuse only
 -- overlapping later allocations; an unrelated invoice may still be paid.
 for bill_id in select x from unnest(p_bill_ids) x order by x loop
  select * into inv from public.agri_sales_invoices where shop_id=p_shop and branch_id=p_branch and customer_id=p_customer and id=bill_id for update;
  if not found or inv.status not in('POSTED','PART_PAID','PAID') or inv.balance_due<>inv.grand_total-inv.amount_paid or inv.balance_due<0 or (inv.invoice_date at time zone 'Asia/Kolkata')::date>p_date then raise exception 'Invoice no longer eligible'; end if;
  if exists(select 1 from public.agri_payment_allocations a join public.agri_payments p on p.shop_id=a.shop_id and p.id=a.payment_id where a.shop_id=p_shop and a.sales_invoice_id=bill_id and p.status='POSTED' and (p.payment_date at time zone 'Asia/Kolkata')::date>p_date)
   or exists(select 1 from private.agri_bill_interest_charges c where c.shop_id=p_shop and c.invoice_id=bill_id and not c.voided and c.assessed_date>p_date)
   or exists(select 1 from private.agri_bill_interest_charges c join private.agri_interest_receipt_links l on l.shop_id=c.shop_id and l.charge_id=c.id join public.agri_payments p on p.shop_id=l.shop_id and p.id=l.payment_id where c.shop_id=p_shop and c.invoice_id=bill_id and not c.voided and p.status='POSTED' and (p.payment_date at time zone 'Asia/Kolkata')::date>p_date)
   then raise exception 'Later transaction affects selected invoice'; end if;
  due_principal:=due_principal+inv.balance_due;
 end loop;
 perform set_config('agri.request_id',p_request::text,true);
 perform set_config('agri.change_reason','Agreed fixed bill interest and farmer receipt',true);
 for assessment in select x.invoice_id,x.amount,btrim(x.reason) reason from jsonb_to_recordset(p_assessments) x(invoice_id uuid,amount numeric,reason text) order by x.invoice_id loop
  if not exists(select 1 from public.agri_sales_invoices where shop_id=p_shop and id=assessment.invoice_id and balance_due>0) then raise exception 'New interest requires unpaid principal'; end if;
  if exists(select 1 from private.agri_bill_interest_charges where shop_id=p_shop and invoice_id=assessment.invoice_id and assessment_year=extract(year from p_date) and not voided) then raise exception 'Interest already assessed for this bill in this year'; end if;
  insert into private.agri_bill_interest_charges(shop_id,invoice_id,request_id,assessed_date,assessment_year,reason,assessed) values(p_shop,assessment.invoice_id,p_request,p_date,extract(year from p_date),assessment.reason,assessment.amount);
 end loop;
 select coalesce(sum(assessed-paid),0) into due_interest from private.agri_bill_interest_charges where shop_id=p_shop and invoice_id=any(p_bill_ids) and not voided and assessed_date<=p_date;
 if due_interest<=0 then raise exception 'No outstanding interest: use ordinary principal receipt'; end if;
 if p_amount>due_principal+due_interest then raise exception 'Payment exceeds selected balance'; end if;
 update public.agri_document_sequences set next_number=next_number+1 where shop_id=p_shop and branch_id=p_branch and document_type='PAYMENT_RECEIPT' returning * into seq;
 if not found or btrim(seq.prefix)='' or length((seq.next_number-1)::text)>seq.padding then raise exception 'Receipt numbering not configured or exhausted'; end if;
 receipt_number:=seq.prefix||lpad((seq.next_number-1)::text,seq.padding,'0');
 insert into public.agri_payments(shop_id,branch_id,payment_number,payment_date,party_type,customer_id,direction,method,amount,reference_no,status)
 values(p_shop,p_branch,receipt_number,p_date::timestamp at time zone 'Asia/Kolkata','CUSTOMER',p_customer,'IN',p_method,p_amount,ref,'POSTED') returning id into receipt_id;
 left_amount:=p_amount;
 for charge in select * from private.agri_bill_interest_charges where shop_id=p_shop and invoice_id=any(p_bill_ids) and not voided and paid<assessed and assessed_date<=p_date order by assessed_date,invoice_id,id for update loop
  exit when left_amount<=0; take:=least(left_amount,charge.assessed-charge.paid);
  update private.agri_bill_interest_charges set paid=paid+take where id=charge.id and shop_id=p_shop;
  insert into private.agri_interest_receipt_links(shop_id,payment_id,charge_id,amount) values(p_shop,receipt_id,charge.id,take);
  left_amount:=left_amount-take;interest_paid:=interest_paid+take;
 end loop;
 for inv in select * from public.agri_sales_invoices where shop_id=p_shop and id=any(p_bill_ids) and balance_due>0 order by invoice_date,invoice_number,id loop
  exit when left_amount<=0;take:=least(left_amount,inv.balance_due);
  update public.agri_sales_invoices set amount_paid=amount_paid+take,balance_due=balance_due-take,status=case when balance_due=take then 'PAID' else 'PART_PAID' end where shop_id=p_shop and id=inv.id;
  insert into public.agri_payment_allocations(shop_id,payment_id,sales_invoice_id,allocated_amount) values(p_shop,receipt_id,inv.id,take);
  left_amount:=left_amount-take;principal_paid:=principal_paid+take;
 end loop;
 if left_amount<>0 or principal_paid+interest_paid<>p_amount then raise exception 'Receipt allocation mismatch'; end if;
 insert into public.agri_journal_entries(shop_id,branch_id,journal_number,journal_date,source_type,source_id,narration,status)
 values(p_shop,p_branch,'RECEIPT-'||receipt_id::text,p_date,'PAYMENT',receipt_id,'Farmer collection including interest','POSTED') returning id into journal_id;
 insert into public.agri_journal_lines(shop_id,journal_entry_id,account_id,debit,credit,description) values(p_shop,journal_id,cfg.receipt_account_id,p_amount,0,'Receipt');
 if principal_paid>0 then insert into public.agri_journal_lines(shop_id,journal_entry_id,account_id,debit,credit,description) values(p_shop,journal_id,cfg.receivable_account_id,0,principal_paid,'Farmer receivable'); end if;
 insert into public.agri_journal_lines(shop_id,journal_entry_id,account_id,debit,credit,description) values(p_shop,journal_id,income_account,0,interest_paid,'Collected bill interest');
 v_result:=jsonb_build_object('payment_id',receipt_id,'payment_number',receipt_number,'amount',p_amount,'principal_paid',principal_paid,'interest_paid',interest_paid,'principal_remaining',due_principal-principal_paid,'interest_remaining',due_interest-interest_paid,'journal_id',journal_id);
 update private.agri_payment_requests set payment_id=receipt_id,result=v_result where shop_id=p_shop and request_id=p_request;
 return v_result;
end $$;
revoke all on function private.agri_collect_interest_v2(uuid,uuid,uuid,uuid,date,numeric,text,text,uuid[],jsonb,boolean) from public,anon,authenticated;
grant execute on function private.agri_collect_interest_v2(uuid,uuid,uuid,uuid,date,numeric,text,text,uuid[],jsonb,boolean) to authenticated;
create function public.agri_collect_interest_v2(p_shop uuid,p_branch uuid,p_customer uuid,p_request uuid,p_date date,p_amount numeric,p_method text,p_reference text,p_bill_ids uuid[],p_assessments jsonb default '[]'::jsonb,p_confirm_repeat boolean default false)
 returns jsonb language sql security invoker set search_path='' as $$
 select private.agri_collect_interest_v2(p_shop,p_branch,p_customer,p_request,p_date,p_amount,p_method,p_reference,p_bill_ids,p_assessments,p_confirm_repeat);
 $$;
revoke all on function public.agri_collect_interest_v2(uuid,uuid,uuid,uuid,date,numeric,text,text,uuid[],jsonb,boolean) from public,anon,authenticated;
grant execute on function public.agri_collect_interest_v2(uuid,uuid,uuid,uuid,date,numeric,text,text,uuid[],jsonb,boolean) to authenticated;
commit;
