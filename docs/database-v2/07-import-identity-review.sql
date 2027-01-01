-- Separate identity evidence from immutable original source observations.
-- A verified identity match does not approve amounts or post a receipt.
begin;
create table agri_core.import_invoice_party_review(
 workspace_id uuid not null,import_id uuid not null,sale_source_key text not null,candidate_party_id uuid,
 match_method text not null check(match_method in ('EXACT_SOURCE_LINK','NORMALIZED_NAME_AND_PHONE','PHONE_ONLY','MULTIPLE_MATCHES','MISSING_IDENTITY','NAME_ONLY')),
 status text not null check(status in ('IDENTITY_MATCHED','REVIEW')),candidate_count integer not null check(candidate_count>=0),
 created_at timestamptz not null default now(),
 primary key(workspace_id,import_id,sale_source_key),
 foreign key(workspace_id,import_id,sale_source_key) references agri_core.import_sales_records(workspace_id,import_id,source_key),
 foreign key(workspace_id,candidate_party_id) references agri_core.parties(workspace_id,id),
 check(status<>'IDENTITY_MATCHED' or candidate_party_id is not null and match_method in ('EXACT_SOURCE_LINK','NORMALIZED_NAME_AND_PHONE'))
);
alter table agri_core.import_invoice_party_review enable row level security;
alter table agri_core.import_invoice_party_review force row level security;
revoke all on table agri_core.import_invoice_party_review from public,anon,authenticated,service_role;
create index import_review_pending_idx on agri_core.import_invoice_party_review(workspace_id,import_id,status) where status='REVIEW';
create trigger import_identity_evidence_immutable before update or delete on agri_core.import_invoice_party_review for each row execute function agri_core.immutable_event();
commit;
