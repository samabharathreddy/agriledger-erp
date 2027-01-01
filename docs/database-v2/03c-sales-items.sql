analyze agri_core.import_sales_records;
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
insert into agri_core.import_sales_items(workspace_id,import_id,sale_source_key,line_no,product_id,product_label,unit_label,batch_label,quantity,unit_price_paise,line_total_paise,tax_paise,tax_rate)
 select s.workspace_id,s.import_id,r.source_id,a.i,p.id,a.line->>'product',a.line->>'unit',a.line->>'batch',(a.line->>'qty')::numeric,
 round((a.line->>'rate')::numeric*100)::bigint,round((a.line->>'sourceAmount')::numeric*100)::bigint,round((a.line->>'sourceTax')::numeric*100)::bigint,(a.line->>'gst')::numeric
 from import_scope s join private.agri_migration_records r on r.dataset_id=s.dataset_id and r.entity='sales-invoices'
 cross join lateral jsonb_array_elements(coalesce(r.data->'lines','[]')) with ordinality as a(line,i)
 left join exact_product_match p on p.workspace_id=s.workspace_id and p.name=a.line->>'product';

commit;
