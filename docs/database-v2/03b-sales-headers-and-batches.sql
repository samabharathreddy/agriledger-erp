analyze private.agri_migration_records; analyze agri_core.source_links; analyze agri_core.parties; analyze agri_core.products; analyze agri_core.firms; analyze agri_core.import_runs; analyze agri_core.workspaces;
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
insert into agri_core.import_stock_batches(workspace_id,import_id,source_key,product_id,product_label,batch_label,lot_label,manufacture_raw,expiry_raw,company,reported_qty)
 select s.workspace_id,s.import_id,r.source_id,p.id,r.data->>'product',r.data->>'batch',r.data->>'lot',r.data->>'mfg',r.data->>'expiry',r.data->>'company',(r.data->>'reportedQty')::numeric
 from import_scope s join private.agri_migration_records r on r.dataset_id=s.dataset_id and r.entity='vyapar-shared-stock-batches'
 left join exact_product_match p on p.workspace_id=s.workspace_id and p.name=r.data->>'product';
insert into agri_core.import_sales_records(workspace_id,import_id,source_key,firm_id,party_id,customer_label,original_name,invoice_no,invoice_on,original_date,source_status,total_paise,reported_due_paise,linked_receipt_paise,original_paid_paise,tax_paise,source_row,resolution)
 select s.workspace_id,s.import_id,r.source_id,f.id,coalesce(l.target_id,n.id),r.data->>'customer',r.data->>'sourceName',coalesce(nullif(r.data->>'no',''),r.source_id),
 case when pg_input_is_valid(r.data->>'date','date') then (r.data->>'date')::date end,r.data->>'sourceDate',r.data->>'sourceStatus',
 round(coalesce((r.data->>'sourceTotal')::numeric,0)*100)::bigint, round(coalesce((r.data->>'sourceDue')::numeric,0)*100)::bigint,
 round(coalesce((r.data->>'historicalPaymentApplied')::numeric,0)*100)::bigint,round((r.data->>'paid')::numeric*100)::bigint,
 round(coalesce((r.data->>'sourceTax')::numeric,0)*100)::bigint, (r.data->>'sourceRow')::int,
 case when f.id is not null and coalesce(l.target_id,n.id) is not null and nullif(r.data->>'no','') is not null and pg_input_is_valid(r.data->>'date','date') and jsonb_array_length(coalesce(r.data->'lines','[]'))>0 then 'SOURCE_LINKED' else 'REVIEW' end
 from import_scope s join private.agri_migration_records r on r.dataset_id=s.dataset_id and r.entity='sales-invoices'
 left join agri_core.firms f on f.workspace_id=s.workspace_id and f.name=r.data->>'sourceFirm'
 left join exact_party_match n on n.workspace_id=s.workspace_id and n.import_id=s.import_id and n.name=r.data->>'customer'
 left join agri_core.source_links l on l.workspace_id=s.workspace_id and l.import_id=s.import_id and l.entity='customers' and l.source_key=r.data->>'sourceResolvedPartyId';

commit;
