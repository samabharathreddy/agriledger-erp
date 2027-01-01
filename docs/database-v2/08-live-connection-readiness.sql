-- Extend the existing membership-scoped API without granting any table writes.
begin;
create or replace function agri_core.read_workspace_overview()
returns jsonb language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_agg(jsonb_build_object(
 'shop_id',s.id,'shop_name',s.name,'workspace_id',w.id,'workspace',w.code,'status',w.status,
 'import_status',coalesce(i.status,'NOT_IMPORTED'),
 'party_count',(select count(*) from agri_core.parties p where p.workspace_id=w.id),
 'product_count',(select count(*) from agri_core.products p where p.workspace_id=w.id),
 'source_bills',(select count(*) from agri_core.import_sales_records r where r.workspace_id=w.id and r.import_id=i.id),
 'source_receipts',(select count(*) from agri_core.import_receipts r where r.workspace_id=w.id and r.import_id=i.id),
 'source_due_paise',(select coalesce(sum(greatest(0,r.receivable_paise)),0) from agri_core.import_party_balances r where r.workspace_id=w.id and r.import_id=i.id),
 'source_stock_qty',(select coalesce(sum(reported_qty),0) from agri_core.import_stock_items r where r.workspace_id=w.id and r.import_id=i.id),
 'pending_identity_review',(select count(*) from agri_core.import_invoice_party_review r where r.workspace_id=w.id and r.import_id=i.id and r.status='REVIEW'),
 'missing_item_bills',(select count(*) from agri_core.import_sales_records b where b.workspace_id=w.id and b.import_id=i.id and not exists(select 1 from agri_core.import_sales_items l where l.workspace_id=b.workspace_id and l.import_id=b.import_id and l.sale_source_key=b.source_key)),
 'receipts_without_firm',(select count(*) from agri_core.import_receipts r where r.workspace_id=w.id and r.import_id=i.id and r.firm_id is null),
 'posted_sales',(select count(*) from agri_core.sales_invoices b where b.workspace_id=w.id),
 'posted_payments',(select count(*) from agri_core.payments p where p.workspace_id=w.id),
 'posting_enabled',false
 ) order by s.name,w.code),'[]'::jsonb)
 from agri_core.shops s join agri_core.workspaces w on w.shop_id=s.id
 left join lateral (select id,status from agri_core.import_runs i where i.workspace_id=w.id order by started_at desc,id limit 1) i on true
 where s.status='ACTIVE' and auth.uid() is not null and exists(
 select 1 from agri_core.memberships m join agri_core.member_roles mr on mr.shop_id=m.shop_id and mr.user_id=m.user_id
 join agri_core.role_permissions rp on rp.shop_id=mr.shop_id and rp.role_id=mr.role_id
 where m.shop_id=s.id and m.user_id=auth.uid() and m.active and rp.permission_code='REPORT_READ');
$$;
commit;
