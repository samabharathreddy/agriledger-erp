begin;
create or replace function agri_core.guard_import_observation()
returns trigger language plpgsql set search_path='' as $$
declare st text;
begin
 if tg_op<>'INSERT' then raise exception 'Original import observations are immutable'; end if;
 select status into st from agri_core.import_runs where workspace_id=new.workspace_id and id=new.import_id for share;
 if st is distinct from 'STAGING' then raise exception 'Import is not open for staging'; end if;
 return new;
end $$;
do $$ declare t text; begin
 foreach t in array array['import_party_balances','import_sales_records','import_sales_items','import_receipts','import_receipt_allocations','import_stock_items','import_stock_batches','import_other_debits','import_direct_payments'] loop
  execute format('create trigger import_observation_guard before insert or update or delete on agri_core.%I for each row execute function agri_core.guard_import_observation()',t);
 end loop;
end $$;
create or replace function agri_core.guard_workspace_activation()
returns trigger language plpgsql set search_path='' as $$
begin
 if new.status='ACTIVE' and old.status is distinct from new.status and exists
 (select 1 from agri_core.import_runs r where r.workspace_id=new.id and r.status<>'PROMOTED') then
 raise exception 'Complete import reconciliation and promotion before activating the workspace';
 end if;
 return new;
end $$;
create trigger workspace_activation_guard before update on agri_core.workspaces for each row execute function agri_core.guard_workspace_activation();
revoke all on function agri_core.guard_import_observation(),agri_core.guard_workspace_activation() from public,anon,authenticated,service_role;
commit;
