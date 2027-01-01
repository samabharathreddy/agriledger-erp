# AgriLedger v2 database architecture

This is an independent database schema in the existing PostgreSQL project. Existing
public/legacy operational tables are not reused for posting. Private source staging
retains immutable input evidence; the fresh `agri_core` schema contains 75 relational
tables, with all tables protected by forced row-level security and no anonymous,
authenticated, or service-role direct table grants.

## Isolation
- A shop is the tenant; memberships and roles are dedicated to the shop, not determined by user-editable profile claims.
- Each workspace is distinct; all business foreign keys are workspace-scoped.
- Each billing firm is distinct within a workspace. A physical stock warehouse is workspace-scoped, so a firm never duplicates inventory.
- Farmers with the same name have distinct IDs; names are not unique keys. Phone and village assist search, never silently merge accounts.

## Financial integrity
- Amounts are integer paise; quantities are fixed-point decimals.
- Invoices/lines, payments/allocations, loans/loan allocations, purchase bills/items, returns/items, credits/refunds, crop settlements/payouts and stock movements are separated.
- Idempotent operation keys and document sequences support retry-safe posting; invoice numbers are independent by firm.
- Posted journal entries must balance; posted journal history, stock movement history and audit events are immutable; a correction uses compensating events.
- Payment allocations validate receipt, farmer, firm, direction, bill status and monetary ceilings. The transaction functions must still validate complete mixed transactions and coordinate stock/money/ledger updates atomically. No client posting until these are tested.
- Authentication, storage, secrets and Aadhaar verification are separate from ledger tables. Only optional last-four Aadhaar digits are retained; full-number storage requires verified legal authorization and a compliant service.

## Import sequence
1. `00-source-staging.sql` and `00b-protect-source-staging.sql`: private staged source copies, hashes and count/amount verification. No payment is posted.
2. `01-core.sql`: fresh relational schema, identities, FK relationships, guards, indexes.
3. `02-import-projection.sql`: typed import observations for source party balances, invoices/items, receipts/allocations, direct payments, other debits and inventory.
4. `03a–03e phase scripts (03-import-reference.txt is informational)`: trusted administrator-only import routine; run each SQL file in numbered order, in a separate bounded transaction. The phase files recreate the temporary scope, index and analyze the exact matches; no data is activated. Use only the verified source snapshots for the intended shop. Existing auth owner identity is reused, not existing financial rows. Verify counts, sums and hashes before marking the run REVIEW.
5. `04-import-guards.sql`: immutable source observations; a workspace cannot activate until migration is promoted.

6. `05-authenticated-read-overview.sql`: owner/report-role authenticated summary endpoint, scoped by database membership. It reads migration status/counts only; posting is deliberately disabled.

7. `06-principal-receipt-api.sql`: first atomic principal-only receipt workflow. Locks bills, assigns receipt number, records receipt/allocations, balances the journal and records audit plus idempotency. It rejects a later-dependent backdate or unpaid interest. Kept private, with no application-role execute grant, and refuses inactive workspaces.

8. `07-import-identity-review.sql` / `07b-populate-identity-review.sql`: separate, immutable candidate evidence for originally unlinked invoices. Only exact normalized name plus phone is recorded as identity-matched; phone-only, ambiguous or missing identity remains for review. These are not approvals to post balances.

9. `08-live-connection-readiness.sql` extends the actual shop-scoped read endpoint with identity, missing-item, receipt-attribution and posted-transaction counts. The live Settings → Database screen uses the publishable key and owner sign-in; access tokens remain in memory only. The browser working store still remains the current transaction source.\n\n10. `09-receipt-firm-review.sql` and `09b-receipt-firm-evidence.sql` isolate exact receipt firm parts from existing allocations, verifying invoice party, firm and fully allocated amount. Unlinked or partly attributed receipts remain reviewable. No payments are posted.\n\nSource observations are not operational transactions. Recorded unallocated receipts
are preserved, not guessed. Missing account or product links remain null or
reviewable. The original import is immutable. Before cutover, independently validate
party identities, direct payments, unlinked receipt amounts, missing invoices/item
lines, and batch vs product stock quantities. Do not post a discrepancy as a loan
or receipt simply to make figures match.

## Before live posting
- Build the owner/staff authenticated API with explicit workspace, firm and permission checks; do not grant direct financial table writes.
- Implement and test atomic sales, receipts including interest, split firm transactions, cancellations, returns and adjustments, loans, stock, crop purchase and payouts across the new schema.
- Test multi-session races, duplicate request replays, disconnect/reconnect and offline conflicts against isolated staging PostgreSQL.
- Validate debit/credit balances and restore backups, firm attribution, shop isolation and MFA.
- Select one validated working dataset at pilot cutover, preserve the other independently; never combine balances. Catch up transaction deltas after the captured snapshots before activation.

## Tests
Run `npm ci` in this directory, `node test.mjs`, `node test-principal.mjs` and `node test-connection.mjs`. The tests create a disposable
PGlite database with synthetic users and records. They check constraints, RLS/grants,
exact-money journals, same-name farmers, cross-firm allocation, idempotency,
immutable evidence and the workspace activation gate. They do not prove production
transaction functions or cross-session concurrency. No real customer data is in this repo.
