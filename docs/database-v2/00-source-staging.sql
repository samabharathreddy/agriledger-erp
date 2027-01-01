begin;
create table if not exists private.agri_migration_datasets (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.agri_shops(id),
  workspace text not null check(workspace in ('old','new')),
  snapshot_sha256 text not null check(snapshot_sha256 ~ '^[0-9a-f]{64}$'),
  captured_at timestamptz not null,
  expected_counts jsonb not null check(jsonb_typeof(expected_counts)='object'),
  expected_totals jsonb not null check(jsonb_typeof(expected_totals)='object'),
  state text not null default 'STAGING' check(state in ('STAGING','VERIFIED','NEEDS_REVIEW')),
  created_at timestamptz not null default now(),
  verified_at timestamptz,
  unique(shop_id,workspace,snapshot_sha256)
);
create table if not exists private.agri_migration_records (
  dataset_id uuid not null references private.agri_migration_datasets(id),
  entity text not null check(entity ~ '^[a-z][a-z0-9-]{0,63}$'),
  source_id text not null check(length(source_id) between 1 and 250),
  source_row integer not null check(source_row > 0),
  data jsonb not null check(jsonb_typeof(data)='object'),
  record_sha256 text not null check(record_sha256 ~ '^[0-9a-f]{64}$'),
  staged_at timestamptz not null default now(),
  primary key(dataset_id,entity,source_id),
  unique(dataset_id,entity,source_row)
);
alter table private.agri_migration_datasets enable row level security;
alter table private.agri_migration_datasets force row level security;
alter table private.agri_migration_records enable row level security;
alter table private.agri_migration_records force row level security;
revoke all on table private.agri_migration_datasets,private.agri_migration_records from public,anon,authenticated,service_role;
comment on table private.agri_migration_datasets is 'Private immutable migration inputs and verification checkpoints. Separate workspaces. No live posting.';
comment on table private.agri_migration_records is 'Read-only for application roles; original sanitized rows keyed by dataset and stable source identity. No application financial data is changed.';
commit;
