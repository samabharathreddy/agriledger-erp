-- Initial authenticated read API. Explicitly migration status, not financial posting.
begin;
create function agri_core.read_workspace_overview()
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
 'posting_enabled',false
 ) order by s.name,w.code),'[]'::jsonb)
 from agri_core.shops s join agri_core.workspaces w on w.shop_id=s.id
 left join lateral (select id,status from agri_core.import_runs i where i.workspace_id=w.id order by started_at desc,id limit 1) i on true
 where s.status='ACTIVE' and auth.uid() is not null and exists(
 select 1 from agri_core.memberships m join agri_core.member_roles mr on mr.shop_id=m.shop_id and mr.user_id=m.user_id
 join agri_core.role_permissions rp on rp.shop_id=mr.shop_id and rp.role_id=mr.role_id
 where m.shop_id=s.id and m.user_id=auth.uid() and m.active and rp.permission_code='REPORT_READ');
$$;
revoke all on function agri_core.read_workspace_overview() from public,anon,authenticated,service_role;
-- Only the scoped function is callable; no direct access to core tables.
grant usage on schema agri_core to authenticated;
grant execute on function agri_core.read_workspace_overview() to authenticated;
create function public.agri_core_workspace_overview_v1()
returns jsonb language sql stable security invoker set search_path='' as $$
 select agri_core.read_workspace_overview();
$$;
revoke all on function public.agri_core_workspace_overview_v1() from public,anon,authenticated,service_role;
grant execute on function public.agri_core_workspace_overview_v1() to authenticated;
commit;
