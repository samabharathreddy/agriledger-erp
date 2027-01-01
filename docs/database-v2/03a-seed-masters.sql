-- Run only for the two latest VERIFIED staged snapshots of ONE shop, once.
-- New operational financial tables remain empty. Source observations cannot
-- create cash, unpaid balances, or stock movements. Nothing from old operational
-- public tables is migrated except the already-authorized owner's auth identity.
begin;
do $$ begin
 if exists(select 1 from agri_core.shops) then raise exception 'Core shop must be empty for initial import'; end if;
 if (select count(distinct shop_id) from private.agri_migration_datasets where state='VERIFIED')<>1 then raise exception 'Explicit tenant selection required'; end if;
 if (select count(distinct workspace) from private.agri_migration_datasets where state='VERIFIED')<>2 then raise exception 'Both verified workspaces required'; end if;
end $$;
create temp table import_datasets on commit drop as
 select distinct on (workspace) id,shop_id,workspace,snapshot_sha256,expected_counts,expected_totals,captured_at
 from private.agri_migration_datasets where state='VERIFIED' order by workspace,captured_at desc;
insert into agri_core.shops(code,name)
 select upper(regexp_replace(r.data->>'shopName','[^a-zA-Z0-9]+','-','g')),r.data->>'shopName' from import_datasets d join private.agri_migration_records r on r.dataset_id=d.id
 where d.workspace='new' and r.entity='shop' and r.source_id='shop';
insert into agri_core.memberships(shop_id,user_id,display_name)
 select s.id,old.owner_user_id,'Shop owner' from agri_core.shops s cross join (select distinct shop_id from import_datasets) d
 join public.agri_shops old on old.id=d.shop_id join auth.users au on au.id=old.owner_user_id;
do $$ begin if (select count(*) from agri_core.memberships)<>1 then raise exception 'Valid existing owner login required'; end if; end $$;
insert into agri_core.roles(shop_id,code,label) select s.id,v.code,v.label from agri_core.shops s cross join
 (values ('OWNER','Owner'),('BILLER','Billing'),('COLLECTOR','Collection'),('STOCK','Stock manager'),('ACCOUNTANT','Accountant'),('VIEWER','Read only')) v(code,label);
insert into agri_core.permissions(code,description) values
 ('SHOP_ADMIN','Manage authorized shop settings and memberships'),('FARMER_READ','Read assigned shop parties'),('FARMER_EDIT','Edit farmer contact details'),
 ('SALE_POST','Post atomic sale'),('SALE_CANCEL','Cancel or reverse sale with reason'),('SALE_RETURN','Post product return'),('RATE_ADJUST','Correct posted rates with audit'),
 ('PAYMENT_POST','Record payment'),('PAYMENT_REVERSE','Reverse payment with compensating journal'),('PAYMENT_READ','Read receipts'),
 ('INTEREST_ASSESS','Assess authorized bill interest'),('LOAN_POST','Post loan or repayment'),('CROP_POST','Post crop purchase or settlement'),
 ('PURCHASE_POST','Post supplier purchase'),('STOCK_READ','Read inventory'),('STOCK_ADJUST','Post stock adjustment'),('REPORT_READ','Read financial reports'),('AUDIT_READ','Read immutable audit history');
insert into agri_core.role_permissions select r.shop_id,r.id,p.code from agri_core.roles r cross join agri_core.permissions p
 where r.code='OWNER' or (r.code='BILLER' and p.code in ('FARMER_READ','FARMER_EDIT','SALE_POST','STOCK_READ')) or
 (r.code='COLLECTOR' and p.code in ('FARMER_READ','PAYMENT_POST','PAYMENT_READ')) or
 (r.code='STOCK' and p.code in ('STOCK_READ','STOCK_ADJUST','PURCHASE_POST')) or
 (r.code='ACCOUNTANT' and p.code in ('FARMER_READ','PAYMENT_READ','REPORT_READ','AUDIT_READ')) or
 (r.code='VIEWER' and p.code in ('FARMER_READ','STOCK_READ'));
insert into agri_core.member_roles select m.shop_id,m.user_id,r.id from agri_core.memberships m join agri_core.roles r on r.shop_id=m.shop_id and r.code='OWNER';
insert into agri_core.workspaces(shop_id,code,label,status)
 select s.id,d.workspace,case d.workspace when 'old' then 'Old Data' else 'New Data' end,'STAGING' from agri_core.shops s cross join import_datasets d;
insert into agri_core.import_runs(workspace_id,source_snapshot_hash,status,manifest)
 select w.id,d.snapshot_sha256,'STAGING',jsonb_build_object('expected_counts',d.expected_counts,'expected_totals',d.expected_totals,'captured_at',d.captured_at)
 from import_datasets d join agri_core.workspaces w on w.code=d.workspace;
create temp table import_scope on commit drop as select d.id dataset_id,w.id workspace_id,i.id import_id
 from import_datasets d join agri_core.workspaces w on w.code=d.workspace join agri_core.import_runs i on i.workspace_id=w.id and i.source_snapshot_hash=d.snapshot_sha256;
-- Exact source-firm labels from original bill report, not demo firm labels.
insert into agri_core.firms(workspace_id,code,name)
 select distinct s.workspace_id,upper(regexp_replace(r.data->>'sourceFirm','[^a-zA-Z0-9]+','-','g')),r.data->>'sourceFirm'
 from import_scope s join private.agri_migration_records r on r.dataset_id=s.dataset_id where r.entity='sales-invoices' and nullif(r.data->>'sourceFirm','') is not null;
insert into agri_core.warehouses(workspace_id,code,name) select workspace_id,'SHARED','Shared stock warehouse' from import_scope;
insert into agri_core.units(workspace_id,code,label) select workspace_id,'UNRECORDED','Source unit not recorded' from import_scope;
insert into agri_core.villages(workspace_id,name)
 select distinct s.workspace_id,trim(r.data->>'village') from import_scope s join private.agri_migration_records r on r.dataset_id=s.dataset_id where r.entity='customers' and nullif(trim(r.data->>'village'),'') is not null;
-- One durable UUID per exact source identity in each independent workspace.
insert into agri_core.source_links(workspace_id,import_id,entity,source_key,target_id,source_hash,resolution)
 select s.workspace_id,s.import_id,r.entity,r.source_id,gen_random_uuid(),r.record_sha256,'VERIFIED'
 from import_scope s join private.agri_migration_records r on r.dataset_id=s.dataset_id where r.entity in ('customers','vyapar-shared-stock-items');
insert into agri_core.parties(workspace_id,id,party_type,name,phone,email,father_name,village_id,address,gstin,credit_limit)
 select s.workspace_id,l.target_id,'UNCLASSIFIED',coalesce(nullif(r.data->>'sourceName',''),r.data->>'name'),
 nullif(r.data->>'phone',''),nullif(r.data->>'email',''),nullif(r.data->>'fatherName',''),v.id,
 jsonb_build_object('original_address',coalesce(r.data->>'address','')),nullif(r.data->>'gstin',''),
 case when (r.data->>'creditLimit')::numeric>=0 then round((r.data->>'creditLimit')::numeric*100)::bigint else null end
 from import_scope s join private.agri_migration_records r on r.dataset_id=s.dataset_id and r.entity='customers'
 join agri_core.source_links l on l.workspace_id=s.workspace_id and l.import_id=s.import_id and l.entity=r.entity and l.source_key=r.source_id
 left join agri_core.villages v on v.workspace_id=s.workspace_id and v.name=trim(r.data->>'village');
insert into agri_core.import_party_balances(workspace_id,import_id,party_id,source_key,receivable_paise,payable_paise,source_party_type)
 select s.workspace_id,s.import_id,l.target_id,r.source_id,round(coalesce((r.data->>'balance')::numeric,0)*100)::bigint,
 round(coalesce((r.data->>'sourcePayable')::numeric,0)*100)::bigint,r.data->>'type'
 from import_scope s join private.agri_migration_records r on r.dataset_id=s.dataset_id and r.entity='customers'
 join agri_core.source_links l on l.workspace_id=s.workspace_id and l.import_id=s.import_id and l.entity=r.entity and l.source_key=r.source_id;
insert into agri_core.products(workspace_id,id,sku,name,base_unit_id)
 select s.workspace_id,l.target_id,'SRC-'||r.source_id,r.data->>'name',u.id
 from import_scope s join private.agri_migration_records r on r.dataset_id=s.dataset_id and r.entity='vyapar-shared-stock-items'
 join agri_core.source_links l on l.workspace_id=s.workspace_id and l.import_id=s.import_id and l.entity=r.entity and l.source_key=r.source_id
 join agri_core.units u on u.workspace_id=s.workspace_id and u.code='UNRECORDED';
insert into agri_core.import_stock_items(workspace_id,import_id,source_key,product_id,reported_qty,available_qty,reserved_qty,sell_price_paise,purchase_price_paise,reported_value_paise)
 select s.workspace_id,s.import_id,r.source_id,l.target_id,(r.data->>'reportedQty')::numeric,(r.data->>'availableQty')::numeric,(r.data->>'reservedQty')::numeric,
 round((r.data->>'sellPrice')::numeric*100)::bigint,round((r.data->>'purchasePrice')::numeric*100)::bigint,round((r.data->>'stockValue')::numeric*100)::bigint
 from import_scope s join private.agri_migration_records r on r.dataset_id=s.dataset_id and r.entity='vyapar-shared-stock-items'
 join agri_core.source_links l on l.workspace_id=s.workspace_id and l.import_id=s.import_id and l.entity=r.entity and l.source_key=r.source_id;

commit;
