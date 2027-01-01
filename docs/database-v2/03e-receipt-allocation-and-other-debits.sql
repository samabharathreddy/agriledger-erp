analyze agri_core.import_receipts;
begin;
set local statement_timeout='90s';
create temp table import_scope on commit drop as
 select d.id dataset_id,w.id workspace_id,i.id import_id from private.agri_migration_datasets d join agri_core.import_runs i on i.source_snapshot_hash=d.snapshot_sha256 join agri_core.workspaces w on w.id=i.workspace_id and w.code=d.workspace where d.state='VERIFIED' and i.status='STAGING';
create index on import_scope(dataset_id);create index on import_scope(workspace_id);analyze import_scope;
create temp table exact_product_match on commit drop as select workspace_id,name,min(id::text)::uuid id from agri_core.products group by workspace_id,name having count(*)=1;
create temp table exact_party_match on commit drop as select s.workspace_id,s.import_id,r.data->>'name' name,min(l.target_id::text)::uuid id
 from import_scope s join private.agri_migration_records r on r.dataset_id=s.dataset_id and r.entity='customers'
 join agri_core.source_links l on l.workspace_id=s.workspace_id and l.import_id=s.import_id and l.entity=r.entity and l.source_key=r.source_id
 group by s.workspace_id,s.import_id,r.data->>'name' having count(*)=1;

create unique index on exact_product_match(workspace_id,name);analyze exact_product_match;
create unique index on exact_party_match(workspace_id,import_id,name);analyze exact_party_match;
insert into agri_core.import_receipt_allocations(workspace_id,import_id,receipt_source_key,line_no,sale_reference,sale_source_key,firm_id,amount_paise,due_before_paise,due_after_paise)
 select s.workspace_id,s.import_id,r.source_id,a.i,a.line->>'invoiceId',b.source_key,f.id,round((a.line->>'amount')::numeric*100)::bigint,
 round((a.line->>'dueBefore')::numeric*100)::bigint,round((a.line->>'dueAfter')::numeric*100)::bigint
 from import_scope s join private.agri_migration_records r on r.dataset_id=s.dataset_id and r.entity='receipts'
 cross join lateral jsonb_array_elements(coalesce(r.data->'postedAllocations','[]')) with ordinality as a(line,i)
 left join agri_core.import_sales_records b on b.workspace_id=s.workspace_id and b.import_id=s.import_id and b.source_key=a.line->>'invoiceId'
 left join agri_core.firms f on f.workspace_id=s.workspace_id and f.name=a.line->>'sourceFirm';
insert into agri_core.import_other_debits(workspace_id,import_id,source_key,party_id,firm_id,transaction_type,reference_no,recorded_on,source_status,amount_paise)
 select s.workspace_id,s.import_id,r.source_id,l.target_id,f.id,r.data->>'sourceEventType',r.data->>'sourceReferenceNo',
 case when pg_input_is_valid(r.data->>'date','date') then (r.data->>'date')::date end,r.data->>'sourceStatus',round((r.data->>'amount')::numeric*100)::bigint
 from import_scope s join private.agri_migration_records r on r.dataset_id=s.dataset_id and r.entity='vyapar-account-debits' and r.source_id<>'source-account-debits-summary'
 left join agri_core.source_links l on l.workspace_id=s.workspace_id and l.import_id=s.import_id and l.entity='customers' and l.source_key=r.data->>'sourcePartyId'
 left join agri_core.firms f on f.workspace_id=s.workspace_id and f.name=r.data->>'sourceFirm';
insert into agri_core.import_direct_payments(workspace_id,import_id,source_key,sale_source_key,party_id,firm_id,recorded_on,amount_paise,cash_paise,upi_paise,unverified_credit_paise)
 select s.workspace_id,s.import_id,r.source_id,b.source_key,l.target_id,f.id,case when pg_input_is_valid(r.data->>'date','date') then (r.data->>'date')::date end,
 round((r.data->>'amount')::numeric*100)::bigint,round((r.data->>'cash')::numeric*100)::bigint,round((r.data->>'upi')::numeric*100)::bigint,round((r.data->>'unverifiedCredit')::numeric*100)::bigint
 from import_scope s join private.agri_migration_records r on r.dataset_id=s.dataset_id and r.entity='vyapar-direct-payments' and r.data ? 'billId'
 left join agri_core.import_sales_records b on b.workspace_id=s.workspace_id and b.import_id=s.import_id and b.source_key=r.data->>'billId'
 left join agri_core.source_links l on l.workspace_id=s.workspace_id and l.import_id=s.import_id and l.entity='customers' and l.source_key=r.data->>'sourcePartyId'
 left join agri_core.firms f on f.workspace_id=s.workspace_id and f.name=r.data->>'sourceFirm';

commit;
