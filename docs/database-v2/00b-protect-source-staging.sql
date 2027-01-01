begin;
alter table private.agri_migration_datasets add column if not exists verification jsonb;
create or replace function private.agri_guard_migration_record()
returns trigger language plpgsql set search_path='' as $$
declare ds uuid; st text;
begin
  if tg_op='UPDATE' then raise exception 'Staged source records are immutable'; end if;
  ds:=case when tg_op='INSERT' then new.dataset_id else old.dataset_id end;
  select state into st from private.agri_migration_datasets where id=ds for share;
  if st is distinct from 'STAGING' then raise exception 'Verified or paused migration records cannot be modified'; end if;
  if tg_op='DELETE' then raise exception 'Staged source records cannot be deleted'; end if;
  return new;
end $$;
revoke all on function private.agri_guard_migration_record() from public,anon,authenticated,service_role;
create trigger agri_guard_migration_record before insert or update or delete on private.agri_migration_records for each row execute function private.agri_guard_migration_record();
create or replace function private.agri_guard_migration_dataset()
returns trigger language plpgsql set search_path='' as $$
begin
 if tg_op='DELETE' then raise exception 'Migration evidence cannot be deleted'; end if;
 if old.state='VERIFIED' then raise exception 'Verified migration evidence is immutable'; end if;
 if new.id is distinct from old.id or new.shop_id is distinct from old.shop_id or new.workspace is distinct from old.workspace or new.snapshot_sha256 is distinct from old.snapshot_sha256 or new.captured_at is distinct from old.captured_at or new.expected_counts is distinct from old.expected_counts or new.expected_totals is distinct from old.expected_totals or new.created_at is distinct from old.created_at then raise exception 'Migration source identity cannot be changed'; end if;
 if new.state='VERIFIED' and (new.verification is null or new.verified_at is null) then raise exception 'Verification evidence is required'; end if;
 return new;
end $$;
revoke all on function private.agri_guard_migration_dataset() from public,anon,authenticated,service_role;
create trigger agri_guard_migration_dataset before update or delete on private.agri_migration_datasets for each row execute function private.agri_guard_migration_dataset();
commit;
