-- Migration-specific relational records. These are source observations, not
-- actual financial postings. Unknown firm/account references are nullable and
-- remain visible for review; no defaults are invented.
begin;
alter table agri_core.parties drop constraint parties_party_type_check;
alter table agri_core.parties add constraint parties_party_type_check check(party_type in ('FARMER','SUPPLIER','CUSTOMER','BOTH','UNCLASSIFIED'));
create table agri_core.import_party_balances(
 workspace_id uuid not null,import_id uuid not null,party_id uuid not null,source_key text not null,
 receivable_paise agri_core.signed_paise not null,payable_paise agri_core.signed_paise not null,
 source_party_type text,primary key(workspace_id,import_id,source_key),unique(workspace_id,import_id,party_id),
 foreign key(workspace_id,import_id) references agri_core.import_runs(workspace_id,id),
 foreign key(workspace_id,party_id) references agri_core.parties(workspace_id,id)
);
create table agri_core.import_sales_records(
 workspace_id uuid not null,import_id uuid not null,source_key text not null,firm_id uuid,party_id uuid,
 customer_label text,original_name text,invoice_no text not null,invoice_on date,original_date text,source_status text,
 total_paise agri_core.signed_paise not null,reported_due_paise agri_core.signed_paise not null,
 linked_receipt_paise agri_core.money_paise not null,original_paid_paise agri_core.signed_paise,
 tax_paise agri_core.signed_paise not null,source_row integer,
 resolution text not null check(resolution in ('SOURCE_LINKED','REVIEW')),primary key(workspace_id,import_id,source_key),
 foreign key(workspace_id,import_id) references agri_core.import_runs(workspace_id,id),
 foreign key(workspace_id,firm_id) references agri_core.firms(workspace_id,id),
 foreign key(workspace_id,party_id) references agri_core.parties(workspace_id,id)
);
create index imported_sales_party_idx on agri_core.import_sales_records(workspace_id,import_id,party_id,invoice_on);
create index imported_sales_firm_no_idx on agri_core.import_sales_records(workspace_id,import_id,firm_id,invoice_no);
create table agri_core.import_sales_items(
 workspace_id uuid not null,import_id uuid not null,sale_source_key text not null,line_no int not null check(line_no>0),
 product_id uuid,product_label text,unit_label text,batch_label text,quantity numeric(20,6),unit_price_paise agri_core.signed_paise,
 line_total_paise agri_core.signed_paise,tax_paise agri_core.signed_paise,tax_rate numeric(10,4),
 primary key(workspace_id,import_id,sale_source_key,line_no),
 foreign key(workspace_id,import_id,sale_source_key) references agri_core.import_sales_records(workspace_id,import_id,source_key),
 foreign key(workspace_id,product_id) references agri_core.products(workspace_id,id)
);
create table agri_core.import_receipts(
 workspace_id uuid not null,import_id uuid not null,source_key text not null,party_id uuid,firm_id uuid,
 receipt_no text,receipt_on date,original_date text,customer_label text,source_status text,method text,
 amount_paise agri_core.signed_paise not null,allocated_paise agri_core.money_paise not null,unallocated_paise agri_core.money_paise,
 primary key(workspace_id,import_id,source_key),foreign key(workspace_id,import_id) references agri_core.import_runs(workspace_id,id),
 foreign key(workspace_id,party_id) references agri_core.parties(workspace_id,id),foreign key(workspace_id,firm_id) references agri_core.firms(workspace_id,id)
);
create index imported_receipts_party_idx on agri_core.import_receipts(workspace_id,import_id,party_id,receipt_on);
create table agri_core.import_receipt_allocations(
 workspace_id uuid not null,import_id uuid not null,receipt_source_key text not null,line_no integer not null check(line_no>0),
 sale_reference text not null,sale_source_key text,firm_id uuid,amount_paise agri_core.signed_paise not null,
 due_before_paise agri_core.signed_paise,due_after_paise agri_core.signed_paise,
 primary key(workspace_id,import_id,receipt_source_key,line_no),
 foreign key(workspace_id,import_id,receipt_source_key) references agri_core.import_receipts(workspace_id,import_id,source_key),
 foreign key(workspace_id,import_id,sale_source_key) references agri_core.import_sales_records(workspace_id,import_id,source_key),
 foreign key(workspace_id,firm_id) references agri_core.firms(workspace_id,id)
);
create table agri_core.import_stock_items(
 workspace_id uuid not null,import_id uuid not null,source_key text not null,product_id uuid not null,
 reported_qty numeric(20,6) not null,available_qty numeric(20,6),reserved_qty numeric(20,6),
 sell_price_paise agri_core.signed_paise,purchase_price_paise agri_core.signed_paise,reported_value_paise agri_core.signed_paise,
 primary key(workspace_id,import_id,source_key),unique(workspace_id,import_id,product_id),
 foreign key(workspace_id,import_id) references agri_core.import_runs(workspace_id,id),foreign key(workspace_id,product_id) references agri_core.products(workspace_id,id)
);
create table agri_core.import_stock_batches(
 workspace_id uuid not null,import_id uuid not null,source_key text not null,product_id uuid,
 product_label text,batch_label text,lot_label text,manufacture_raw text,expiry_raw text,company text,
 reported_qty numeric(20,6) not null,primary key(workspace_id,import_id,source_key),
 foreign key(workspace_id,import_id) references agri_core.import_runs(workspace_id,id),foreign key(workspace_id,product_id) references agri_core.products(workspace_id,id)
);
create table agri_core.import_other_debits(
 workspace_id uuid not null,import_id uuid not null,source_key text not null,party_id uuid,firm_id uuid,
 transaction_type text,reference_no text,recorded_on date,source_status text,amount_paise agri_core.signed_paise,
 primary key(workspace_id,import_id,source_key),
 foreign key(workspace_id,import_id) references agri_core.import_runs(workspace_id,id),
 foreign key(workspace_id,party_id) references agri_core.parties(workspace_id,id),foreign key(workspace_id,firm_id) references agri_core.firms(workspace_id,id)
);
create table agri_core.import_direct_payments(
 workspace_id uuid not null,import_id uuid not null,source_key text not null,sale_source_key text,party_id uuid,firm_id uuid,
 recorded_on date,amount_paise agri_core.signed_paise,cash_paise agri_core.signed_paise,upi_paise agri_core.signed_paise,unverified_credit_paise agri_core.signed_paise,
 primary key(workspace_id,import_id,source_key),
 foreign key(workspace_id,import_id) references agri_core.import_runs(workspace_id,id),
 foreign key(workspace_id,import_id,sale_source_key) references agri_core.import_sales_records(workspace_id,import_id,source_key),
 foreign key(workspace_id,party_id) references agri_core.parties(workspace_id,id),foreign key(workspace_id,firm_id) references agri_core.firms(workspace_id,id)
);
do $$ declare t record; begin
 for t in select tablename from pg_tables where schemaname='agri_core' and tablename like 'import_%' loop
  execute format('alter table agri_core.%I enable row level security',t.tablename);
  execute format('alter table agri_core.%I force row level security',t.tablename);
 end loop;
end $$;
revoke all on all tables in schema agri_core from public,anon,authenticated,service_role;
commit;
