-- Preserve firm attribution evidence for historical receipts, never post money here.
begin;
create table agri_core.import_receipt_firm_review(
 workspace_id uuid not null, import_id uuid not null, receipt_source_key text not null,
 receipt_paise agri_core.signed_paise not null, allocated_paise agri_core.signed_paise not null,
 allocation_count integer not null check(allocation_count>=0), invalid_count integer not null check(invalid_count>=0 and invalid_count<=allocation_count),
 firm_count integer not null check(firm_count>=0), status text not null check(status in ('FULL_SINGLE_FIRM','FULL_SPLIT_FIRMS','NO_ALLOCATIONS','REVIEW')),
 created_at timestamptz not null default now(),
 primary key(workspace_id,import_id,receipt_source_key),
 foreign key(workspace_id,import_id,receipt_source_key) references agri_core.import_receipts(workspace_id,import_id,source_key),
 check(status not in ('FULL_SINGLE_FIRM','FULL_SPLIT_FIRMS') or receipt_paise>0 and receipt_paise=allocated_paise and invalid_count=0 and allocation_count>0),
 check(status<>'FULL_SINGLE_FIRM' or firm_count=1),
 check(status<>'FULL_SPLIT_FIRMS' or firm_count>1),
 check(status<>'NO_ALLOCATIONS' or allocation_count=0)
);
create table agri_core.import_receipt_firm_parts(
 workspace_id uuid not null,import_id uuid not null,receipt_source_key text not null,firm_id uuid not null,
 amount_paise agri_core.money_paise not null check(amount_paise>0), allocation_count integer not null check(allocation_count>0),
 primary key(workspace_id,import_id,receipt_source_key,firm_id),
 foreign key(workspace_id,import_id,receipt_source_key) references agri_core.import_receipt_firm_review(workspace_id,import_id,receipt_source_key),
 foreign key(workspace_id,firm_id) references agri_core.firms(workspace_id,id)
);
alter table agri_core.import_receipt_firm_review enable row level security;
alter table agri_core.import_receipt_firm_review force row level security;
alter table agri_core.import_receipt_firm_parts enable row level security;
alter table agri_core.import_receipt_firm_parts force row level security;
revoke all on table agri_core.import_receipt_firm_review,agri_core.import_receipt_firm_parts from public,anon,authenticated,service_role;
create trigger import_receipt_firm_review_immutable before update or delete on agri_core.import_receipt_firm_review for each row execute function agri_core.immutable_event();
create trigger import_receipt_firm_parts_immutable before update or delete on agri_core.import_receipt_firm_parts for each row execute function agri_core.immutable_event();
create index import_receipt_firm_review_status_idx on agri_core.import_receipt_firm_review(workspace_id,import_id,status);
commit;
