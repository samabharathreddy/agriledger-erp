-- STAGING CANDIDATE ONLY. Do not apply to the hosted database or auto-deploy.
-- Principal-only farmer receipt; interest, crop settlement, returns and reversals
-- require separate atomic operations before browser-local storage may be retired.
begin;

create table if not exists private.agri_payment_account_map (
  shop_id uuid not null references public.agri_shops(id),
  method text not null check(method in ('CASH','UPI','CARD','BANK_TRANSFER','CHEQUE')),
  receipt_account_id uuid not null,
  receivable_account_id uuid not null,
  primary key(shop_id,method),
  foreign key(shop_id,receipt_account_id) references public.agri_accounts(shop_id,id),
  foreign key(shop_id,receivable_account_id) references public.agri_accounts(shop_id,id),
  check(receipt_account_id<>receivable_account_id)
);
alter table private.agri_payment_account_map enable row level security;
alter table private.agri_payment_account_map force row level security;
revoke all on private.agri_payment_account_map from public, anon, authenticated;

create table if not exists private.agri_payment_requests (
  shop_id uuid not null references public.agri_shops(id),
  request_id uuid not null,
  auth_actor_id uuid not null,
  request_payload jsonb not null,
  payment_id uuid,
  result jsonb,
  created_at timestamptz not null default now(),
  primary key(shop_id,request_id),
  foreign key(shop_id,payment_id) references public.agri_payments(shop_id,id)
);
alter table private.agri_payment_requests enable row level security;
alter table private.agri_payment_requests force row level security;
revoke all on private.agri_payment_requests from public, anon, authenticated;

-- Retain the actual login identity separately from the employee relationship.
alter table public.agri_audit_logs add column if not exists auth_actor_id uuid;
alter table public.agri_audit_logs add column if not exists change_reason text;
create or replace function private.agri_write_audit_log()
returns trigger language plpgsql security definer set search_path='' as $$
declare o jsonb; n jsonb; tenant uuid; row_id uuid; employee uuid;
begin
  if tg_op <> 'INSERT' then o := to_jsonb(old); end if;
  if tg_op <> 'DELETE' then n := to_jsonb(new); end if;
  tenant := coalesce(n->>'shop_id',o->>'shop_id')::uuid;
  if tenant is not null then
    select u.id into employee from public.agri_users u
      where u.shop_id=tenant and u.auth_user_id=auth.uid();
    begin row_id:=coalesce(n->>'id',o->>'id')::uuid;
    exception when invalid_text_representation then row_id:=null; end;
    insert into public.agri_audit_logs
      (shop_id,actor_user_id,auth_actor_id,action,entity_table,entity_id,old_data,new_data,request_id,change_reason)
    values(tenant,employee,auth.uid(),tg_op,tg_table_name,row_id,o,n,
      nullif(current_setting('agri.request_id',true),''),
      nullif(current_setting('agri.change_reason',true),''));
  end if;
  if tg_op='DELETE' then return old; end if;
  return new;
end $$;
revoke all on function private.agri_write_audit_log() from public,anon,authenticated;

-- Live membership AND permission lookup, not user-editable JWT metadata.
create or replace function private.agri_has_shop_permission(p_shop uuid,p_permission text)
returns boolean language sql stable security definer set search_path='' as $$
select auth.uid() is not null and exists(
  select 1 from public.agri_shops s
  where s.id=p_shop and s.is_active and
  (s.owner_user_id=auth.uid() or exists(
    select 1 from public.agri_users u
    join public.agri_user_roles ur on ur.user_id=u.id
    join public.agri_roles r on r.id=ur.role_id and r.shop_id=u.shop_id
    join public.agri_role_permissions rp on rp.role_id=r.id
    join public.agri_permissions p on p.id=rp.permission_id
    where u.shop_id=s.id and u.is_active and u.auth_user_id=auth.uid()
      and p.permission_code=p_permission
  ))
);
$$;
revoke all on function private.agri_has_shop_permission(uuid,text) from public,anon,authenticated;

create or replace function private.agri_collect_principal_v1(
  p_shop uuid,p_branch uuid,p_customer uuid,p_request uuid,p_date date,
  p_amount numeric,p_method text,p_reference text,p_allocations jsonb,p_confirm_repeat boolean default false
) returns jsonb language plpgsql security definer set search_path='' as $$
declare
  actor uuid:=auth.uid(); ref text:=nullif(btrim(p_reference),'');
  payload jsonb; prior private.agri_payment_requests%rowtype;
  customer public.agri_customers%rowtype;
  inv public.agri_sales_invoices%rowtype;
  cfg private.agri_payment_account_map%rowtype;
  allocation record; amount_sum numeric; receipt_id uuid; journal_id uuid;
  receipt_number text; seq public.agri_document_sequences%rowtype; v_result jsonb;
begin
  if not private.agri_has_shop_permission(p_shop,'FARMER_PAYMENT_POST') then raise exception 'Not authorized'; end if;
  if p_shop is null or p_branch is null or p_customer is null or p_request is null then
    raise exception 'Shop, branch, customer and request are required';
  end if;
  if p_date is null or p_date > (now() at time zone 'Asia/Kolkata')::date then raise exception 'Invalid payment date'; end if;
  if p_amount is null or p_amount::text in ('NaN','Infinity','-Infinity') or p_amount<=0 or p_amount<>round(p_amount,2) then
    raise exception 'Invalid payment amount';
  end if;
  if p_method is null or p_method not in ('CASH','UPI','CARD','BANK_TRANSFER','CHEQUE') then raise exception 'Invalid payment method'; end if;
  if ref is not null and length(ref)>100 then raise exception 'Reference too long'; end if;
  if jsonb_typeof(p_allocations) is distinct from 'array' or jsonb_array_length(p_allocations)=0 or jsonb_array_length(p_allocations)>1000 then
    raise exception 'Select unpaid invoices';
  end if;
  select sum(x.amount) into amount_sum from jsonb_to_recordset(p_allocations) x(invoice_id uuid,amount numeric);
  if amount_sum is distinct from p_amount or exists(
    select 1 from jsonb_to_recordset(p_allocations) x(invoice_id uuid,amount numeric)
    where x.invoice_id is null or x.amount is null or x.amount::text in ('NaN','Infinity','-Infinity')
      or x.amount<=0 or x.amount<>round(x.amount,2)
  ) or exists(
    select 1 from jsonb_to_recordset(p_allocations) x(invoice_id uuid,amount numeric)
    group by x.invoice_id having count(*)>1
  ) then raise exception 'Invalid invoice allocation'; end if;
  -- Canonical bill ordering makes retry insensitive to row ordering.
  select jsonb_build_object('branch',p_branch,'customer',p_customer,'date',p_date,'amount',p_amount,
      'method',p_method,'reference',ref,'allocations',jsonb_agg(to_jsonb(x) order by x.invoice_id))
  into payload from jsonb_to_recordset(p_allocations) x(invoice_id uuid,amount numeric);
  insert into private.agri_payment_requests(shop_id,request_id,auth_actor_id,request_payload)
    values(p_shop,p_request,actor,payload) on conflict do nothing;
  select * into prior from private.agri_payment_requests
    where shop_id=p_shop and request_id=p_request for update;
  if prior.auth_actor_id<>actor or prior.request_payload<>payload then raise exception 'Request already used for another payment'; end if;
  if prior.result is not null then return prior.result; end if;

  -- Serialize all collections for this farmer and re-check current balance.
  select * into customer from public.agri_customers
    where shop_id=p_shop and id=p_customer and is_active for update;
  if not found then raise exception 'Customer not found'; end if;
  if not exists(select 1 from public.agri_branches where shop_id=p_shop and id=p_branch and is_active) then
    raise exception 'Branch not found';
  end if;
  -- Secure posting cannot proceed until the shop has explicitly configured accounts.
  select * into cfg from private.agri_payment_account_map where shop_id=p_shop and method=p_method;
  if not found then raise exception 'Receipt accounts not configured'; end if;
  if (select count(*) from public.agri_accounts where shop_id=p_shop and is_active
    and id in (cfg.receipt_account_id,cfg.receivable_account_id) and account_type='ASSET')<>2
    then raise exception 'Receipt accounts invalid'; end if;

  if ref is not null and p_method<>'CASH' then
    -- Enforce same external reference across all farmers in this shop concurrently.
    perform pg_advisory_xact_lock(hashtextextended(p_shop::text||':'||lower(ref),0));
    if exists(select 1 from public.agri_payments where shop_id=p_shop and method<>'CASH'
      and lower(btrim(reference_no))=lower(ref) and status='POSTED') then
      raise exception 'Payment reference already recorded';
    end if;
  end if;
  if p_method<>'CASH' and not coalesce(p_confirm_repeat,false) and exists(
    select 1 from public.agri_payments where shop_id=p_shop and customer_id=p_customer
      and status='POSTED' and method=p_method and direction='IN' and amount=p_amount
      and (payment_date at time zone 'Asia/Kolkata')::date=p_date
      and (ref is null or nullif(btrim(reference_no),'') is null)
  ) then raise exception 'Confirm separate genuine payment'; end if;

  -- Stable locking order; no stale preview can overpay a bill.
  for allocation in select * from jsonb_to_recordset(p_allocations) x(invoice_id uuid,amount numeric) order by x.invoice_id loop
    select * into inv from public.agri_sales_invoices
      where shop_id=p_shop and branch_id=p_branch and customer_id=p_customer
      and id=allocation.invoice_id for update;
    if not found or inv.status not in ('POSTED','PART_PAID') or inv.balance_due<allocation.amount
      or inv.balance_due<>inv.grand_total-inv.amount_paid
      or (inv.invoice_date at time zone 'Asia/Kolkata')::date>p_date then
      raise exception 'Invoice no longer eligible or amount changed';
    end if;
  end loop;

  -- The same transaction reserves a receipt number, posts all updates and records audit.
  perform set_config('agri.request_id',p_request::text,true);
  perform set_config('agri.change_reason','Farmer principal receipt',true);
  update public.agri_document_sequences set next_number=next_number+1
   where shop_id=p_shop and branch_id=p_branch and document_type='PAYMENT_RECEIPT'
   returning * into seq;
  if not found or btrim(seq.prefix)='' or length((seq.next_number-1)::text)>seq.padding then
    raise exception 'Receipt numbering not configured or exhausted';
  end if;
  receipt_number:=seq.prefix||lpad((seq.next_number-1)::text,seq.padding,'0');
  insert into public.agri_payments(shop_id,branch_id,payment_number,payment_date,party_type,customer_id,direction,method,amount,reference_no,status)
    values(p_shop,p_branch,receipt_number,p_date::timestamp at time zone 'Asia/Kolkata','CUSTOMER',p_customer,'IN',p_method,p_amount,ref,'POSTED')
    returning id into receipt_id;
  for allocation in select * from jsonb_to_recordset(p_allocations) x(invoice_id uuid,amount numeric) order by x.invoice_id loop
    update public.agri_sales_invoices set amount_paid=amount_paid+allocation.amount,
      balance_due=balance_due-allocation.amount,
      status=case when balance_due=allocation.amount then 'PAID' else 'PART_PAID' end
      where shop_id=p_shop and id=allocation.invoice_id;
    insert into public.agri_payment_allocations(shop_id,payment_id,sales_invoice_id,allocated_amount)
      values(p_shop,receipt_id,allocation.invoice_id,allocation.amount);
  end loop;
  insert into public.agri_journal_entries(shop_id,branch_id,journal_number,journal_date,source_type,source_id,narration,status)
    values(p_shop,p_branch,'RECEIPT-'||receipt_id::text,p_date,'PAYMENT',receipt_id,'Farmer collection','POSTED')
    returning id into journal_id;
  insert into public.agri_journal_lines(shop_id,journal_entry_id,account_id,debit,credit,description) values
    (p_shop,journal_id,cfg.receipt_account_id,p_amount,0,'Receipt'),
    (p_shop,journal_id,cfg.receivable_account_id,0,p_amount,'Farmer receivable');
  v_result:=jsonb_build_object('payment_id',receipt_id,'payment_number',receipt_number,'amount',p_amount,'journal_id',journal_id);
  update private.agri_payment_requests set payment_id=receipt_id,result=v_result
    where shop_id=p_shop and request_id=p_request;
  return v_result;
end $$;
revoke all on function private.agri_collect_principal_v1(uuid,uuid,uuid,uuid,date,numeric,text,text,jsonb,boolean) from public,anon,authenticated;
grant usage on schema private to authenticated;
grant execute on function private.agri_collect_principal_v1(uuid,uuid,uuid,uuid,date,numeric,text,text,jsonb,boolean) to authenticated;

-- Public wrapper executes as caller; privileged implementation is not a public endpoint.
create or replace function public.agri_collect_principal_v1(
  p_shop uuid,p_branch uuid,p_customer uuid,p_request uuid,p_date date,p_amount numeric,
  p_method text,p_reference text,p_allocations jsonb,p_confirm_repeat boolean default false
) returns jsonb language sql security invoker set search_path='' as $$
select private.agri_collect_principal_v1(p_shop,p_branch,p_customer,p_request,p_date,p_amount,p_method,p_reference,p_allocations,p_confirm_repeat);
$$;
revoke all on function public.agri_collect_principal_v1(uuid,uuid,uuid,uuid,date,numeric,text,text,jsonb,boolean) from public,anon,authenticated;
grant execute on function public.agri_collect_principal_v1(uuid,uuid,uuid,uuid,date,numeric,text,text,jsonb,boolean) to authenticated;

-- No client direct mutation of audit records. Existing SELECT policy remains.
revoke insert,update,delete,truncate on public.agri_audit_logs from public,anon,authenticated;
commit;
