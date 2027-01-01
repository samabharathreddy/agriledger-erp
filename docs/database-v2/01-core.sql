-- AgriLedger v2: NEW isolated relational core. No existing public table is read,
-- changed, dropped or used for posting by this migration. Supabase auth only.
begin;
create schema agri_core;
revoke all on schema agri_core from public,anon,authenticated,service_role;
create domain agri_core.money_paise as bigint check(value between 0 and 9000000000000000);
create domain agri_core.signed_paise as bigint check(value between -9000000000000000 and 9000000000000000);
create domain agri_core.quantity as numeric(20,6) check(value>=0);
-- Tenancy and identities (shop users may share a login across authorized shops).
create table agri_core.shops(
 id uuid primary key default gen_random_uuid(), code text not null unique,
 name text not null check(length(trim(name))>0), currency char(3) not null default 'INR',
 timezone text not null default 'Asia/Kolkata', status text not null default 'ACTIVE' check(status in ('ACTIVE','SUSPENDED')),
 created_at timestamptz not null default now()
);
create table agri_core.memberships(
 shop_id uuid not null references agri_core.shops(id), user_id uuid not null references auth.users(id),
 display_name text not null, active boolean not null default true, created_at timestamptz not null default now(),
 primary key(shop_id,user_id)
);
create table agri_core.roles(
 shop_id uuid not null references agri_core.shops(id), id uuid not null default gen_random_uuid(),
 code text not null, label text not null, primary key(shop_id,id),unique(shop_id,code)
);
create table agri_core.permissions(code text primary key, description text not null);
create table agri_core.role_permissions(
 shop_id uuid not null, role_id uuid not null, permission_code text not null references agri_core.permissions(code),
 primary key(shop_id,role_id,permission_code), foreign key(shop_id,role_id) references agri_core.roles(shop_id,id)
);
create table agri_core.member_roles(
 shop_id uuid not null, user_id uuid not null,role_id uuid not null,
 primary key(shop_id,user_id,role_id),foreign key(shop_id,user_id) references agri_core.memberships(shop_id,user_id),
 foreign key(shop_id,role_id) references agri_core.roles(shop_id,id)
);
create table agri_core.workspaces(
 id uuid primary key default gen_random_uuid(),shop_id uuid not null references agri_core.shops(id),
 code text not null, label text not null, status text not null default 'STAGING' check(status in ('STAGING','PILOT','ACTIVE','ARCHIVED')),
 unique(shop_id,code),unique(shop_id,id),created_at timestamptz not null default now()
);
create table agri_core.firms(
 workspace_id uuid not null references agri_core.workspaces(id), id uuid not null default gen_random_uuid(),
 code text not null, name text not null, gstin text, address jsonb not null default '{}' check(jsonb_typeof(address)='object'),
 active boolean not null default true,primary key(workspace_id,id),unique(workspace_id,code)
);
-- Physical stock is workspace/warehouse scoped, not duplicated per billing firm.
create table agri_core.warehouses(
 workspace_id uuid not null references agri_core.workspaces(id), id uuid not null default gen_random_uuid(),
 code text not null,name text not null,active boolean not null default true,
 primary key(workspace_id,id),unique(workspace_id,code)
);
create table agri_core.seasons(
 workspace_id uuid not null references agri_core.workspaces(id), id uuid not null default gen_random_uuid(),
 code text not null,name text not null,start_on date not null,end_on date not null check(end_on>=start_on),
 primary key(workspace_id,id),unique(workspace_id,code)
);
create table agri_core.villages(
 workspace_id uuid not null references agri_core.workspaces(id),id uuid not null default gen_random_uuid(),
 name text not null,mandal text not null default '',district text not null default '',
 primary key(workspace_id,id),unique(workspace_id,name,mandal,district)
);
create table agri_core.parties(
 workspace_id uuid not null references agri_core.workspaces(id),id uuid not null default gen_random_uuid(),
 party_type text not null check(party_type in ('FARMER','SUPPLIER','CUSTOMER','BOTH')),
 name text not null check(length(trim(name))>0), phone text, email text, father_name text, village_id uuid,
 address jsonb not null default '{}', gstin text, credit_limit agri_core.money_paise, credit_days integer check(credit_days>=0),
 active boolean not null default true,created_at timestamptz not null default now(),
 primary key(workspace_id,id),foreign key(workspace_id,village_id) references agri_core.villages(workspace_id,id)
);
-- Names are NOT unique: same name/same village/different phones remain distinct.
create index parties_name_idx on agri_core.parties(workspace_id,lower(name));
create index parties_phone_idx on agri_core.parties(workspace_id,phone) where phone is not null;
create table agri_core.party_profiles(
 workspace_id uuid not null,party_id uuid not null,land_acres numeric(16,4) check(land_acres>=0),
 preferred_language text not null default 'Telugu',aadhaar_last4 text check(aadhaar_last4 ~ '^[0-9]{4}$'),
 profile_json jsonb not null default '{}',primary key(workspace_id,party_id),
 foreign key(workspace_id,party_id) references agri_core.parties(workspace_id,id)
);
-- No full Aadhaar or government ID image in these tables. Verification is a
-- separately consented identity-service workflow, not a checkbox.
create table agri_core.categories(
 workspace_id uuid not null references agri_core.workspaces(id),id uuid not null default gen_random_uuid(),
 code text not null,name text not null,primary key(workspace_id,id),unique(workspace_id,code)
);
create table agri_core.units(
 workspace_id uuid not null references agri_core.workspaces(id),id uuid not null default gen_random_uuid(),
 code text not null,label text not null,primary key(workspace_id,id),unique(workspace_id,code)
);
create table agri_core.products(
 workspace_id uuid not null,id uuid not null default gen_random_uuid(),sku text not null,
 name text not null check(length(trim(name))>0),category_id uuid,base_unit_id uuid not null,brand text,hsn text,
 active boolean not null default true,primary key(workspace_id,id),unique(workspace_id,sku),
 foreign key(workspace_id,category_id) references agri_core.categories(workspace_id,id),
 foreign key(workspace_id,base_unit_id) references agri_core.units(workspace_id,id)
);
create table agri_core.product_units(
 workspace_id uuid not null,product_id uuid not null,unit_id uuid not null,
 conversion_to_base numeric(20,6) not null check(conversion_to_base>0),
 primary key(workspace_id,product_id,unit_id),foreign key(workspace_id,product_id) references agri_core.products(workspace_id,id),
 foreign key(workspace_id,unit_id) references agri_core.units(workspace_id,id)
);
create table agri_core.stock_batches(
 workspace_id uuid not null,id uuid not null default gen_random_uuid(),product_id uuid not null,
 warehouse_id uuid not null,batch_number text not null,lot_number text not null default '',
 manufacture_on date,expiry_on date,unit_cost_paise agri_core.money_paise,mrp_paise agri_core.money_paise,
 primary key(workspace_id,id),unique(workspace_id,warehouse_id,product_id,batch_number,lot_number),
 unique(workspace_id,product_id,id),
 foreign key(workspace_id,product_id) references agri_core.products(workspace_id,id),
 foreign key(workspace_id,warehouse_id) references agri_core.warehouses(workspace_id,id),
 check(expiry_on is null or manufacture_on is null or expiry_on>=manufacture_on)
);
create table agri_core.stock_balances(
 workspace_id uuid not null,batch_id uuid not null,on_hand agri_core.quantity not null default 0,
 reserved agri_core.quantity not null default 0,version bigint not null default 0 check(version>=0),
 primary key(workspace_id,batch_id),foreign key(workspace_id,batch_id) references agri_core.stock_batches(workspace_id,id),
 check(reserved<=on_hand)
);
create table agri_core.stock_movements(
 workspace_id uuid not null,id uuid not null default gen_random_uuid(),batch_id uuid not null,
 movement_on date not null, quantity_delta numeric(20,6) not null check(quantity_delta<>0),
 event_type text not null check(event_type in ('OPENING','PURCHASE','SALE','RETURN','CANCEL','ADJUSTMENT','TRANSFER')),
 source_id uuid not null,source_line integer not null default 1 check(source_line>0),
 created_at timestamptz not null default now(), primary key(workspace_id,id),
 unique(workspace_id,batch_id,event_type,source_id,source_line),
 foreign key(workspace_id,batch_id) references agri_core.stock_batches(workspace_id,id)
);
create index stock_movements_history_idx on agri_core.stock_movements(workspace_id,batch_id,movement_on,id);
create table agri_core.operations(
 workspace_id uuid not null references agri_core.workspaces(id),request_id uuid not null,
 operation text not null,request_hash text not null check(request_hash ~ '^[a-f0-9]{64}$'),
 actor_id uuid not null references auth.users(id),state text not null check(state in ('PENDING','POSTED','FAILED')),
 result jsonb,created_at timestamptz not null default now(),primary key(workspace_id,request_id)
);
create table agri_core.document_sequences(
 workspace_id uuid not null,firm_id uuid not null,season_id uuid not null,document_type text not null,
 prefix text not null,next_number bigint not null check(next_number>0),
 primary key(workspace_id,firm_id,season_id,document_type),
 foreign key(workspace_id,firm_id) references agri_core.firms(workspace_id,id),
 foreign key(workspace_id,season_id) references agri_core.seasons(workspace_id,id)
);
-- Core transaction headers/lines: money integer paise, quantities fixed-point,
-- explicit firm. New financial writes will use atomic server functions only.
create table agri_core.sales_invoices(
 workspace_id uuid not null,id uuid not null default gen_random_uuid(),firm_id uuid not null,party_id uuid not null,
 season_id uuid,number text not null,invoice_on date not null,invoice_time time,series_type text not null,
 status text not null check(status in ('DRAFT','POSTED','CANCELLED')),
 subtotal_paise agri_core.money_paise not null,tax_paise agri_core.money_paise not null,discount_paise agri_core.money_paise not null default 0,
 freight_paise agri_core.money_paise not null default 0,rounding_paise agri_core.signed_paise not null default 0,
 total_paise agri_core.money_paise not null,posted_at timestamptz,
 primary key(workspace_id,id),unique(workspace_id,firm_id,id),unique(workspace_id,firm_id,number),
 foreign key(workspace_id,firm_id) references agri_core.firms(workspace_id,id),
 foreign key(workspace_id,party_id) references agri_core.parties(workspace_id,id),
 foreign key(workspace_id,season_id) references agri_core.seasons(workspace_id,id),
 check(total_paise=subtotal_paise+tax_paise-discount_paise+freight_paise+rounding_paise)
);
create index sales_party_date_idx on agri_core.sales_invoices(workspace_id,party_id,invoice_on,id);
create index sales_firm_status_idx on agri_core.sales_invoices(workspace_id,firm_id,status,invoice_on);
create table agri_core.sales_invoice_items(
 workspace_id uuid not null,invoice_id uuid not null,line_no int not null check(line_no>0),product_id uuid not null,
 unit_id uuid not null,batch_id uuid,quantity agri_core.quantity not null check(quantity>0),
 unit_price_paise agri_core.money_paise not null,discount_paise agri_core.money_paise not null default 0,
 tax_rate numeric(7,4) not null check(tax_rate between 0 and 100),tax_paise agri_core.money_paise not null,
 line_total_paise agri_core.money_paise not null,primary key(workspace_id,invoice_id,line_no),
 foreign key(workspace_id,invoice_id) references agri_core.sales_invoices(workspace_id,id),
 foreign key(workspace_id,product_id,unit_id) references agri_core.product_units(workspace_id,product_id,unit_id),
 foreign key(workspace_id,product_id,batch_id) references agri_core.stock_batches(workspace_id,product_id,id)
);
create table agri_core.sale_returns(
 workspace_id uuid not null,id uuid not null default gen_random_uuid(),firm_id uuid not null,invoice_id uuid not null,
 number text not null,returned_on date not null,status text not null check(status in ('DRAFT','POSTED','REVERSED')),
 total_paise agri_core.money_paise not null,reason text not null,
 primary key(workspace_id,id),unique(workspace_id,firm_id,number),unique(workspace_id,id,invoice_id),
 foreign key(workspace_id,firm_id,invoice_id) references agri_core.sales_invoices(workspace_id,firm_id,id)
);
create table agri_core.sale_return_items(
 workspace_id uuid not null,return_id uuid not null,invoice_id uuid not null,invoice_line int not null,
 quantity agri_core.quantity not null check(quantity>0),refund_paise agri_core.money_paise not null,
 primary key(workspace_id,return_id,invoice_line),
 foreign key(workspace_id,return_id,invoice_id) references agri_core.sale_returns(workspace_id,id,invoice_id),
 foreign key(workspace_id,invoice_id,invoice_line) references agri_core.sales_invoice_items(workspace_id,invoice_id,line_no)
);
create table agri_core.invoice_adjustments(
 workspace_id uuid not null,id uuid not null default gen_random_uuid(),invoice_id uuid not null,
 adjustment_on date not null,delta_paise agri_core.signed_paise not null check(delta_paise<>0),
 reason text not null,kind text not null check(kind in ('RATE_CORRECTION','CREDIT_NOTE','DEBIT_NOTE','REVERSAL')),
 primary key(workspace_id,id),foreign key(workspace_id,invoice_id) references agri_core.sales_invoices(workspace_id,id)
);
create table agri_core.purchase_bills(
 workspace_id uuid not null,id uuid not null default gen_random_uuid(),firm_id uuid not null,supplier_id uuid not null,
 number text not null,bill_on date not null,status text not null check(status in ('DRAFT','POSTED','CANCELLED')),
 total_paise agri_core.money_paise not null,tax_paise agri_core.money_paise not null,
 primary key(workspace_id,id),unique(workspace_id,firm_id,supplier_id,number),unique(workspace_id,firm_id,id),
 foreign key(workspace_id,firm_id) references agri_core.firms(workspace_id,id),
 foreign key(workspace_id,supplier_id) references agri_core.parties(workspace_id,id)
);
create table agri_core.purchase_bill_items(
 workspace_id uuid not null,bill_id uuid not null,line_no int not null check(line_no>0),
 product_id uuid not null,unit_id uuid not null,batch_id uuid not null,quantity agri_core.quantity not null check(quantity>0),
 unit_cost_paise agri_core.money_paise not null,tax_paise agri_core.money_paise not null,line_total_paise agri_core.money_paise not null,
 primary key(workspace_id,bill_id,line_no),foreign key(workspace_id,bill_id) references agri_core.purchase_bills(workspace_id,id),
 foreign key(workspace_id,product_id,unit_id) references agri_core.product_units(workspace_id,product_id,unit_id),
 foreign key(workspace_id,product_id,batch_id) references agri_core.stock_batches(workspace_id,product_id,id)
);
create table agri_core.accounts(
 workspace_id uuid not null,id uuid not null default gen_random_uuid(),firm_id uuid not null,
 code text not null,name text not null,account_type text not null check(account_type in ('ASSET','LIABILITY','EQUITY','INCOME','EXPENSE')),
 active boolean not null default true,primary key(workspace_id,id),unique(workspace_id,firm_id,id),unique(workspace_id,firm_id,code),
 foreign key(workspace_id,firm_id) references agri_core.firms(workspace_id,id)
);
create table agri_core.payments(
 workspace_id uuid not null,id uuid not null default gen_random_uuid(),firm_id uuid not null,party_id uuid not null,
 request_id uuid not null,number text not null,payment_on date not null,direction text not null check(direction in ('IN','OUT')),
 method text not null check(method in ('CASH','UPI','BANK','CHEQUE','CARD')),
 amount_paise agri_core.money_paise not null check(amount_paise>0),reference_norm text,
 status text not null check(status in ('DRAFT','POSTED','VOID')),account_id uuid not null,
 primary key(workspace_id,id),unique(workspace_id,firm_id,id),unique(workspace_id,firm_id,number),unique(workspace_id,request_id),
 foreign key(workspace_id,firm_id) references agri_core.firms(workspace_id,id),
 foreign key(workspace_id,party_id) references agri_core.parties(workspace_id,id),
 foreign key(workspace_id,request_id) references agri_core.operations(workspace_id,request_id),
 foreign key(workspace_id,firm_id,account_id) references agri_core.accounts(workspace_id,firm_id,id),
 check(reference_norm is null or length(trim(reference_norm))>0)
);
create unique index payments_reference_once on agri_core.payments(workspace_id,reference_norm) where reference_norm is not null and status='POSTED';
create index payment_party_date_idx on agri_core.payments(workspace_id,party_id,payment_on,id);
create table agri_core.invoice_interest(
 workspace_id uuid not null,id uuid not null default gen_random_uuid(),firm_id uuid not null,invoice_id uuid not null,
 assessment_on date not null,period_key text not null,principal_base_paise agri_core.money_paise not null,
 rate_percent numeric(12,6) not null check(rate_percent>=0),assessed_paise agri_core.money_paise not null,
 status text not null check(status in ('ACTIVE','REVERSED')),primary key(workspace_id,id),
 unique(workspace_id,firm_id,id),unique(workspace_id,firm_id,id,invoice_id),
 foreign key(workspace_id,firm_id,invoice_id) references agri_core.sales_invoices(workspace_id,firm_id,id)
);
create unique index interest_period_once on agri_core.invoice_interest(workspace_id,invoice_id,period_key) where status='ACTIVE';
create table agri_core.payment_allocations(
 workspace_id uuid not null,id uuid not null default gen_random_uuid(),firm_id uuid not null,
 payment_id uuid not null,invoice_id uuid not null,interest_id uuid,
 component text not null check(component in ('PRINCIPAL','INTEREST')),
 amount_paise agri_core.money_paise not null check(amount_paise>0),
 primary key(workspace_id,id),
 foreign key(workspace_id,firm_id,payment_id) references agri_core.payments(workspace_id,firm_id,id),
 foreign key(workspace_id,firm_id,invoice_id) references agri_core.sales_invoices(workspace_id,firm_id,id),
 foreign key(workspace_id,firm_id,interest_id,invoice_id) references agri_core.invoice_interest(workspace_id,firm_id,id,invoice_id),
 check((component='PRINCIPAL' and interest_id is null) or (component='INTEREST' and interest_id is not null))
);
create unique index principal_alloc_once on agri_core.payment_allocations(workspace_id,payment_id,invoice_id) where component='PRINCIPAL';
create unique index interest_alloc_once on agri_core.payment_allocations(workspace_id,payment_id,interest_id) where component='INTEREST';
create index allocation_invoice_idx on agri_core.payment_allocations(workspace_id,invoice_id);
create table agri_core.supplier_payment_allocations(
 workspace_id uuid not null,firm_id uuid not null,payment_id uuid not null,bill_id uuid not null,
 amount_paise agri_core.money_paise not null check(amount_paise>0),
 primary key(workspace_id,payment_id,bill_id),foreign key(workspace_id,firm_id,payment_id) references agri_core.payments(workspace_id,firm_id,id),
 foreign key(workspace_id,firm_id,bill_id) references agri_core.purchase_bills(workspace_id,firm_id,id)
);
create table agri_core.loans(
 workspace_id uuid not null,id uuid not null default gen_random_uuid(),firm_id uuid not null,party_id uuid not null,
 number text not null,issued_on date not null,principal_paise agri_core.money_paise not null check(principal_paise>0),
 interest_rate_monthly numeric(12,6) not null default 0 check(interest_rate_monthly>=0),
 status text not null check(status in ('OPEN','CLOSED','VOID')),primary key(workspace_id,id),
 unique(workspace_id,firm_id,id),unique(workspace_id,firm_id,number),
 foreign key(workspace_id,firm_id) references agri_core.firms(workspace_id,id),
 foreign key(workspace_id,party_id) references agri_core.parties(workspace_id,id)
);
create table agri_core.loan_allocations(
 workspace_id uuid not null,firm_id uuid not null,payment_id uuid not null,loan_id uuid not null,
 principal_paise agri_core.money_paise not null,interest_paise agri_core.money_paise not null,
 primary key(workspace_id,payment_id,loan_id),check(principal_paise+interest_paise>0),
 foreign key(workspace_id,firm_id,payment_id) references agri_core.payments(workspace_id,firm_id,id),
 foreign key(workspace_id,firm_id,loan_id) references agri_core.loans(workspace_id,firm_id,id)
);
create table agri_core.crop_purchases(
 workspace_id uuid not null,id uuid not null default gen_random_uuid(),firm_id uuid not null,party_id uuid not null,
 crop text not null,variety text,received_on date not null,bags integer check(bags>=0),
 net_weight_kg agri_core.quantity not null check(net_weight_kg>0),rate_per_kg_paise agri_core.money_paise,
 value_paise agri_core.money_paise,status text not null check(status in ('PENDING_RATE','VALUED','VOID')),
 primary key(workspace_id,id),unique(workspace_id,firm_id,id),
 foreign key(workspace_id,firm_id) references agri_core.firms(workspace_id,id),foreign key(workspace_id,party_id) references agri_core.parties(workspace_id,id),
 check((status='PENDING_RATE' and rate_per_kg_paise is null and value_paise is null) or status='VOID' or (status='VALUED' and rate_per_kg_paise is not null and value_paise is not null))
);
create table agri_core.crop_dispatches(
 workspace_id uuid not null,id uuid not null default gen_random_uuid(),warehouse_id uuid not null,
 dispatched_on date not null,vehicle_no text,mill_name text not null,weight_kg agri_core.quantity not null check(weight_kg>0),
 received_on date,received_weight_kg agri_core.quantity,status text not null check(status in ('DRAFT','SENT','RECEIVED','VOID')),
 primary key(workspace_id,id),foreign key(workspace_id,warehouse_id) references agri_core.warehouses(workspace_id,id),
 check(received_on is null or received_on>=dispatched_on),check(status<>'RECEIVED' or received_on is not null and received_weight_kg is not null)
);
create table agri_core.crop_dispatch_items(
 workspace_id uuid not null,dispatch_id uuid not null,purchase_id uuid not null,weight_kg agri_core.quantity not null check(weight_kg>0),
 primary key(workspace_id,dispatch_id,purchase_id),foreign key(workspace_id,dispatch_id) references agri_core.crop_dispatches(workspace_id,id),
 foreign key(workspace_id,purchase_id) references agri_core.crop_purchases(workspace_id,id)
);
-- Noncash crop/credit settlement is separate from cash receipts and sales revenue.
create table agri_core.crop_settlements(
 workspace_id uuid not null,id uuid not null default gen_random_uuid(),firm_id uuid not null,purchase_id uuid not null,
 settled_on date not null,amount_paise agri_core.money_paise not null check(amount_paise>0),
 status text not null check(status in ('POSTED','REVERSED')),primary key(workspace_id,id),unique(workspace_id,firm_id,id),
 foreign key(workspace_id,firm_id,purchase_id) references agri_core.crop_purchases(workspace_id,firm_id,id)
);
create table agri_core.crop_settlement_allocations(
 workspace_id uuid not null,firm_id uuid not null,settlement_id uuid not null,invoice_id uuid not null,
 principal_paise agri_core.money_paise not null,interest_paise agri_core.money_paise not null,
 primary key(workspace_id,settlement_id,invoice_id),check(principal_paise+interest_paise>0),
 foreign key(workspace_id,firm_id,settlement_id) references agri_core.crop_settlements(workspace_id,firm_id,id),
 foreign key(workspace_id,firm_id,invoice_id) references agri_core.sales_invoices(workspace_id,firm_id,id)
);
create table agri_core.crop_payouts(
 workspace_id uuid not null,firm_id uuid not null,purchase_id uuid not null,payment_id uuid not null,
 amount_paise agri_core.money_paise not null check(amount_paise>0),
 primary key(workspace_id,purchase_id,payment_id),foreign key(workspace_id,firm_id,purchase_id) references agri_core.crop_purchases(workspace_id,firm_id,id),
 foreign key(workspace_id,firm_id,payment_id) references agri_core.payments(workspace_id,firm_id,id)
);
create table agri_core.journal_entries(
 workspace_id uuid not null,id uuid not null default gen_random_uuid(),firm_id uuid not null,
 journal_on date not null,source_type text not null,source_id uuid not null,event_type text not null,
 status text not null default 'DRAFT' check(status in ('DRAFT','POSTED')),reverses_id uuid,
 primary key(workspace_id,id),unique(workspace_id,firm_id,id),unique(workspace_id,firm_id,source_type,source_id,event_type),
 foreign key(workspace_id,firm_id) references agri_core.firms(workspace_id,id),
 foreign key(workspace_id,firm_id,reverses_id) references agri_core.journal_entries(workspace_id,firm_id,id),
 check(reverses_id is null or reverses_id<>id)
);
create unique index journal_reversal_once on agri_core.journal_entries(workspace_id,reverses_id) where reverses_id is not null;
create table agri_core.journal_lines(
 workspace_id uuid not null,firm_id uuid not null,journal_id uuid not null,line_no int not null check(line_no>0),account_id uuid not null,party_id uuid,
 debit_paise agri_core.money_paise not null default 0,credit_paise agri_core.money_paise not null default 0,
 primary key(workspace_id,journal_id,line_no),check((debit_paise>0 and credit_paise=0) or (credit_paise>0 and debit_paise=0)),
 foreign key(workspace_id,firm_id,journal_id) references agri_core.journal_entries(workspace_id,firm_id,id),
 foreign key(workspace_id,firm_id,account_id) references agri_core.accounts(workspace_id,firm_id,id),
 foreign key(workspace_id,party_id) references agri_core.parties(workspace_id,id)
);
create index journal_line_party_idx on agri_core.journal_lines(workspace_id,party_id,journal_id);
create table agri_core.audit_events(
 id bigint generated always as identity primary key,workspace_id uuid not null references agri_core.workspaces(id),
 actor_id uuid not null references auth.users(id),request_id uuid,action text not null,entity text not null,record_id uuid,
 reason text,before_state jsonb,after_state jsonb,created_at timestamptz not null default now(),
 foreign key(workspace_id,request_id) references agri_core.operations(workspace_id,request_id)
);
create index audit_history_idx on agri_core.audit_events(workspace_id,entity,record_id,created_at);
create table agri_core.collection_promises(
 workspace_id uuid not null,id uuid not null default gen_random_uuid(),party_id uuid not null,promise_on date not null,
 amount_paise agri_core.money_paise not null,status text not null check(status in ('OPEN','FULFILLED','CANCELLED','MISSED')),
 notes text,primary key(workspace_id,id),foreign key(workspace_id,party_id) references agri_core.parties(workspace_id,id)
);
create table agri_core.notification_outbox(
 workspace_id uuid not null references agri_core.workspaces(id),id uuid not null default gen_random_uuid(),
 channel text not null check(channel in ('WHATSAPP','SMS','EMAIL')),dedupe_key text not null,
 event_type text not null,payload jsonb not null,status text not null check(status in ('PENDING','SENT','FAILED','CANCELLED')),
 attempts integer not null default 0 check(attempts>=0),next_attempt_at timestamptz,primary key(workspace_id,id),unique(workspace_id,dedupe_key)
);
create table agri_core.document_attachments(
 workspace_id uuid not null references agri_core.workspaces(id),id uuid not null default gen_random_uuid(),
 entity_type text not null,entity_id uuid not null,storage_key text not null,
 mime_type text not null,bytes bigint not null check(bytes>0),checksum text not null check(checksum ~ '^[0-9a-f]{64}$'),
 primary key(workspace_id,id),unique(workspace_id,storage_key)
);
-- Source identity mapping, unresolved records, and cutover gates are separate
-- from financial events. No source row creates any receipt automatically.
create table agri_core.import_runs(
 workspace_id uuid not null references agri_core.workspaces(id),id uuid not null default gen_random_uuid(),
 source_snapshot_hash text not null check(source_snapshot_hash ~ '^[0-9a-f]{64}$'),
 status text not null check(status in ('STAGING','VALIDATED','REVIEW','PROMOTED')),
 manifest jsonb not null,started_at timestamptz not null default now(),
 primary key(workspace_id,id),unique(workspace_id,source_snapshot_hash)
);
create table agri_core.source_links(
 workspace_id uuid not null,import_id uuid not null,entity text not null,source_key text not null,
 target_id uuid,source_hash text not null check(source_hash ~ '^[0-9a-f]{64}$'),
 resolution text not null check(resolution in ('VERIFIED','REVIEW','EXCLUDED')),
 reason text,primary key(workspace_id,import_id,entity,source_key),
 foreign key(workspace_id,import_id) references agri_core.import_runs(workspace_id,id),
 check(resolution<>'VERIFIED' or target_id is not null)
);
create index source_links_review_idx on agri_core.source_links(workspace_id,import_id,entity) where resolution='REVIEW';
-- Further domain tables use the same workspace/firm/party identity.
create table agri_core.purchase_returns(
 workspace_id uuid not null,id uuid not null default gen_random_uuid(),firm_id uuid not null,bill_id uuid not null,
 number text not null,returned_on date not null,total_paise agri_core.money_paise not null,reason text not null,
 status text not null check(status in ('DRAFT','POSTED','REVERSED')),
 primary key(workspace_id,id),unique(workspace_id,firm_id,number),unique(workspace_id,id,bill_id),
 foreign key(workspace_id,firm_id,bill_id) references agri_core.purchase_bills(workspace_id,firm_id,id)
);
create table agri_core.purchase_return_items(
 workspace_id uuid not null,return_id uuid not null,bill_id uuid not null,bill_line int not null,
 quantity agri_core.quantity not null check(quantity>0),amount_paise agri_core.money_paise not null,
 primary key(workspace_id,return_id,bill_line),
 foreign key(workspace_id,return_id,bill_id) references agri_core.purchase_returns(workspace_id,id,bill_id),
 foreign key(workspace_id,bill_id,bill_line) references agri_core.purchase_bill_items(workspace_id,bill_id,line_no)
);
create table agri_core.customer_credits(
 workspace_id uuid not null,id uuid not null default gen_random_uuid(),firm_id uuid not null,party_id uuid not null,
 credit_on date not null,amount_paise agri_core.money_paise not null check(amount_paise>0),
 origin_type text not null,origin_id uuid not null,
 primary key(workspace_id,id),unique(workspace_id,firm_id,id),unique(workspace_id,firm_id,origin_type,origin_id),
 foreign key(workspace_id,firm_id) references agri_core.firms(workspace_id,id),
 foreign key(workspace_id,party_id) references agri_core.parties(workspace_id,id)
);
create table agri_core.credit_allocations(
 workspace_id uuid not null,firm_id uuid not null,credit_id uuid not null,invoice_id uuid not null,
 allocated_on date not null,amount_paise agri_core.money_paise not null check(amount_paise>0),
 primary key(workspace_id,credit_id,invoice_id),foreign key(workspace_id,firm_id,credit_id) references agri_core.customer_credits(workspace_id,firm_id,id),
 foreign key(workspace_id,firm_id,invoice_id) references agri_core.sales_invoices(workspace_id,firm_id,id)
);
create table agri_core.credit_refunds(
 workspace_id uuid not null,firm_id uuid not null,credit_id uuid not null,payment_id uuid not null,
 amount_paise agri_core.money_paise not null check(amount_paise>0),
 primary key(workspace_id,credit_id,payment_id),
 foreign key(workspace_id,firm_id,credit_id) references agri_core.customer_credits(workspace_id,firm_id,id),
 foreign key(workspace_id,firm_id,payment_id) references agri_core.payments(workspace_id,firm_id,id)
);
create table agri_core.payment_reversals(
 workspace_id uuid not null,id uuid not null default gen_random_uuid(),firm_id uuid not null,payment_id uuid not null,
 request_id uuid not null,reversed_on date not null,reason text not null check(length(trim(reason))>0),
 primary key(workspace_id,id),unique(workspace_id,payment_id),unique(workspace_id,request_id),
 foreign key(workspace_id,firm_id,payment_id) references agri_core.payments(workspace_id,firm_id,id),
 foreign key(workspace_id,request_id) references agri_core.operations(workspace_id,request_id)
);
create table agri_core.expenses(
 workspace_id uuid not null,id uuid not null default gen_random_uuid(),firm_id uuid not null,expense_account_id uuid not null,
 expense_on date not null,amount_paise agri_core.money_paise not null check(amount_paise>0),description text not null,
 status text not null check(status in ('DRAFT','POSTED','REVERSED')),
 primary key(workspace_id,id),foreign key(workspace_id,firm_id,expense_account_id) references agri_core.accounts(workspace_id,firm_id,id)
);
create table agri_core.stock_adjustments(
 workspace_id uuid not null,id uuid not null default gen_random_uuid(),warehouse_id uuid not null,number text not null,
 adjustment_on date not null,reason text not null,status text not null check(status in ('DRAFT','POSTED','REVERSED')),
 primary key(workspace_id,id),unique(workspace_id,warehouse_id,number),
 foreign key(workspace_id,warehouse_id) references agri_core.warehouses(workspace_id,id)
);
create table agri_core.stock_adjustment_items(
 workspace_id uuid not null,adjustment_id uuid not null,batch_id uuid not null,quantity_delta numeric(20,6) not null check(quantity_delta<>0),
 primary key(workspace_id,adjustment_id,batch_id),
 foreign key(workspace_id,adjustment_id) references agri_core.stock_adjustments(workspace_id,id),
 foreign key(workspace_id,batch_id) references agri_core.stock_batches(workspace_id,id)
);
create table agri_core.tax_documents(
 workspace_id uuid not null,id uuid not null default gen_random_uuid(),firm_id uuid not null,invoice_id uuid not null,
 tax_doc_type text not null,status text not null check(status in ('DRAFT','ISSUED','CANCELLED','FAILED')),
 external_reference text,created_at timestamptz not null default now(),
 primary key(workspace_id,id),unique(workspace_id,firm_id,invoice_id,tax_doc_type),
 foreign key(workspace_id,firm_id,invoice_id) references agri_core.sales_invoices(workspace_id,firm_id,id)
);
create table agri_core.product_price_history(
 workspace_id uuid not null,id uuid not null default gen_random_uuid(),product_id uuid not null,
 effective_on date not null,sale_price_paise agri_core.money_paise not null,reason text,created_at timestamptz not null default now(),
 primary key(workspace_id,id),foreign key(workspace_id,product_id) references agri_core.products(workspace_id,id)
);
create table agri_core.shop_preferences(
 shop_id uuid not null references agri_core.shops(id),setting_key text not null,value jsonb not null,
 primary key(shop_id,setting_key)
);
create table agri_core.firm_payment_accounts(
 workspace_id uuid not null,firm_id uuid not null,method text not null,account_id uuid not null,
 primary key(workspace_id,firm_id,method),foreign key(workspace_id,firm_id,account_id) references agri_core.accounts(workspace_id,firm_id,id)
);
-- Protected by default. No browser/anonymous/service-key table access or public
-- RPC endpoints. A tenant-authorized transactional API is a separate migration.
do $$ declare t record; begin
 for t in select tablename from pg_tables where schemaname='agri_core' loop
  execute format('alter table agri_core.%I enable row level security',t.tablename);
  execute format('alter table agri_core.%I force row level security',t.tablename);
 end loop;
end $$;
revoke all on all tables in schema agri_core from public,anon,authenticated,service_role;
revoke all on all sequences in schema agri_core from public,anon,authenticated,service_role;
alter default privileges in schema agri_core revoke all on tables from public,anon,authenticated,service_role;
alter default privileges in schema agri_core revoke execute on functions from public,anon,authenticated,service_role;
-- The sole immutable financial history guard. No destructive repair; add a compensating entry.
create function agri_core.immutable_event() returns trigger language plpgsql set search_path='' as $$
begin raise exception 'Posted history is immutable; record a compensating transaction'; end $$;
create trigger immutable_audit before update or delete on agri_core.audit_events for each row execute function agri_core.immutable_event();
create trigger immutable_stock before update or delete on agri_core.stock_movements for each row execute function agri_core.immutable_event();
create function agri_core.guard_journal_header() returns trigger language plpgsql set search_path='' as $$
begin
 if old.status='POSTED' then raise exception 'Posted journal is immutable'; end if;
 if tg_op='DELETE' then return old; end if;
 return new;
end $$;
create trigger journal_header_guard before update or delete on agri_core.journal_entries for each row execute function agri_core.guard_journal_header();
create function agri_core.guard_journal_line() returns trigger language plpgsql set search_path='' as $$
declare ws uuid; j uuid; st text;
begin
 if tg_op='UPDATE' then raise exception 'Journal lines cannot be updated; replace draft lines'; end if;
 ws:=case when tg_op='INSERT' then new.workspace_id else old.workspace_id end;
 j:=case when tg_op='INSERT' then new.journal_id else old.journal_id end;
 select status into st from agri_core.journal_entries where workspace_id=ws and id=j for update;
 if st='POSTED' then raise exception 'Posted journal lines are immutable'; end if;
 if tg_op='DELETE' then return old; end if;
 return new;
end $$;
create trigger journal_line_guard before insert or update or delete on agri_core.journal_lines for each row execute function agri_core.guard_journal_line();
create function agri_core.check_balanced_journal() returns trigger language plpgsql set search_path='' as $$
declare d numeric;c numeric;n bigint;
begin
 if new.status='POSTED' then
  select coalesce(sum(debit_paise),0),coalesce(sum(credit_paise),0),count(*) into d,c,n from agri_core.journal_lines where workspace_id=new.workspace_id and journal_id=new.id;
  if n<2 or d<>c or d=0 then raise exception 'Posted journal must balance exactly'; end if;
 end if;
 return null;
end $$;
create constraint trigger balanced_journal after insert or update on agri_core.journal_entries deferrable initially deferred for each row execute function agri_core.check_balanced_journal();
-- Defense in depth: backend transactions must also pass account ownership,
-- payment-party matching, and allocation limits. API workflows still need
-- complete receipt/credit/crop/loan business-rule tests and posting gates.
create function agri_core.guard_actor_membership() returns trigger language plpgsql set search_path='' as $$
begin
 if not exists(select 1 from agri_core.workspaces w join agri_core.memberships m on m.shop_id=w.shop_id
 where w.id=new.workspace_id and m.user_id=new.actor_id and m.active) then raise exception 'Actor is not a member of this shop'; end if;
 return new;
end $$;
create trigger operation_actor_guard before insert on agri_core.operations for each row execute function agri_core.guard_actor_membership();
create trigger audit_actor_guard before insert on agri_core.audit_events for each row execute function agri_core.guard_actor_membership();
create function agri_core.guard_payment_allocation() returns trigger language plpgsql set search_path='' as $$
declare p agri_core.payments%rowtype; bill agri_core.sales_invoices%rowtype; paid numeric; already numeric; limit_amount numeric;
begin
 if tg_op<>'INSERT' then raise exception 'Payment allocations are immutable; reverse the original transaction'; end if;
 select * into p from agri_core.payments where workspace_id=new.workspace_id and id=new.payment_id for update;
 select * into bill from agri_core.sales_invoices where workspace_id=new.workspace_id and id=new.invoice_id for update;
 if p.id is null or bill.id is null or p.direction<>'IN' or p.status<>'DRAFT' or bill.status<>'POSTED'
 or p.party_id<>bill.party_id or p.firm_id<>new.firm_id or bill.firm_id<>new.firm_id then raise exception 'Wrong payment, account, firm or invoice status'; end if;
 select coalesce(sum(amount_paise),0) into paid from agri_core.payment_allocations where workspace_id=new.workspace_id and payment_id=new.payment_id;
 paid:=paid+coalesce((select sum(principal_paise+interest_paise) from agri_core.loan_allocations where workspace_id=new.workspace_id and payment_id=new.payment_id),0)
 +coalesce((select sum(amount_paise) from agri_core.supplier_payment_allocations where workspace_id=new.workspace_id and payment_id=new.payment_id),0)
 +coalesce((select sum(amount_paise) from agri_core.crop_payouts where workspace_id=new.workspace_id and payment_id=new.payment_id),0)
 +coalesce((select sum(amount_paise) from agri_core.credit_refunds where workspace_id=new.workspace_id and payment_id=new.payment_id),0);
 if paid+new.amount_paise>p.amount_paise then raise exception 'Payment allocation exceeds receipt amount'; end if;
 if new.component='PRINCIPAL' then
   limit_amount:=bill.total_paise+coalesce((select sum(delta_paise) from agri_core.invoice_adjustments where workspace_id=new.workspace_id and invoice_id=new.invoice_id),0)
    -coalesce((select sum(total_paise) from agri_core.sale_returns where workspace_id=new.workspace_id and invoice_id=new.invoice_id and status='POSTED'),0);
   select coalesce(sum(a.amount_paise),0) into already from agri_core.payment_allocations a join agri_core.payments q on q.workspace_id=a.workspace_id and q.id=a.payment_id where a.workspace_id=new.workspace_id and a.invoice_id=new.invoice_id and a.component='PRINCIPAL' and q.status<>'VOID' and not exists(select 1 from agri_core.payment_reversals x where x.workspace_id=q.workspace_id and x.payment_id=q.id);
   already:=already+coalesce((select sum(a.principal_paise) from agri_core.crop_settlement_allocations a join agri_core.crop_settlements x on x.workspace_id=a.workspace_id and x.id=a.settlement_id where a.workspace_id=new.workspace_id and a.invoice_id=new.invoice_id and x.status='POSTED'),0)
    +coalesce((select sum(a.amount_paise) from agri_core.credit_allocations a where a.workspace_id=new.workspace_id and a.invoice_id=new.invoice_id),0);
 else
   select assessed_paise into limit_amount from agri_core.invoice_interest where workspace_id=new.workspace_id and id=new.interest_id and invoice_id=new.invoice_id and status='ACTIVE' for update;
   if limit_amount is null then raise exception 'Active interest assessment is required'; end if;
   select coalesce(sum(a.amount_paise),0) into already from agri_core.payment_allocations a join agri_core.payments q on q.workspace_id=a.workspace_id and q.id=a.payment_id where a.workspace_id=new.workspace_id and a.interest_id=new.interest_id and q.status<>'VOID' and not exists(select 1 from agri_core.payment_reversals x where x.workspace_id=q.workspace_id and x.payment_id=q.id);
 end if;
 if already+new.amount_paise>limit_amount then raise exception 'Payment allocation exceeds outstanding amount'; end if;
 return new;
end $$;
create trigger payment_allocation_guard before insert or update or delete on agri_core.payment_allocations for each row execute function agri_core.guard_payment_allocation();
create function agri_core.guard_payment_header() returns trigger language plpgsql set search_path='' as $$
begin
 if old.status='POSTED' then raise exception 'Posted payment is immutable; record a reversal'; end if;
 if tg_op='DELETE' then return old; end if;
 return new;
end $$;
create trigger payment_header_guard before update or delete on agri_core.payments for each row execute function agri_core.guard_payment_header();
create trigger immutable_payment_reversal before update or delete on agri_core.payment_reversals for each row execute function agri_core.immutable_event();
revoke all on all functions in schema agri_core from public,anon,authenticated,service_role;
commit;
