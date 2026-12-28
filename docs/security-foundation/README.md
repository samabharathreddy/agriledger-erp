# AgriLedger backend security foundation — staging only

**Status:** principal-payment, receipt reversal and receipt/audit implementation, tested against a disposable PostgreSQL-compatible PGlite fixture; not applied to the hosted Supabase database, not wired to the current app, and not ready for production. The SQL is deliberately under `docs/`, not the automatically applied Cloudflare `migrations/` directory.

## Read-only inspection of the existing AgriLedger database (29 Dec 2026 IST)

- Existing public AgriLedger tables have RLS and force RLS enabled, including shops, users, payments, invoices, allocations, journals and audit logs.
- Effective grants on payments, allocations, audit and journals do not currently allow anonymous or authenticated direct table mutations. Preserve that protection. The existing membership-only RLS predicates are not a substitute for specific transaction permissions.
- Payment and invoice keys already constrain shop relationships. Existing audit triggers cover relevant writes; their actor used the login UUID directly despite the audit foreign key referencing the employee UUID. The candidate maps the two identities separately.
- No public atomic customer-receipt RPC was observed. The three existing public purchase-bill security-definer operations check shop owner but choose the first active shop; the bulk replacement operation is destructive. Review them in staging with explicit shop scope and replace-delete restricted to controlled imports.
- The security advisor reports three authenticated purchase RPCs to review, leaked-password protection disabled, and three RLS-enabled tables with no policies (these may intentionally deny direct access; do not open them). See official [API security](https://supabase.com/docs/guides/api/securing-your-api) and [database advisor guidance](https://supabase.com/docs/guides/database/database-linter).
- No chart-of-accounts rows or permission rows were returned; setup of explicit receipt accounts and role permission grants is required before this new workflow can be used. Do not guess account mappings.

## What is implemented in this candidate

1. Exact principal-only receipt posting: invoice balances, allocations, receipt number, double-entry journal and audit write in one transaction.
2. Server-side amount validation, row-level locking, ordered bill locks, shop/branch/customer checks and exact amount limits. Retried requests cannot post twice. Optional reference is normalized and checked; a similar digital payment without a reference needs confirmation.
3. Owner or specifically permitted active employee, based on database membership, not browser-supplied roles. Anonymous calls denied.
4. Receipt read and audit read are scoped to shop and permissions; audit retains both login and employee IDs plus before/after values, request ID and reason. Receipt and audit storage aren't directly mutable by app roles.
5. Principal-only correction/reversal is atomic. Retains original allocations and journals, marks receipt VOID (matching the existing hosted constraint), adds opposite journal, restores exact bills, and records immutable separately scoped audit events; it is not a cash refund. Requires FARMER_PAYMENT_REVERSE.
6. Explicit account mapping and receipt sequence per branch are intentionally required; no invented account or receipt-number settings.

## Reproduce the isolated tests

```sh
cd docs/security-foundation/test
npm ci --ignore-scripts
node test.mjs
```

26 test cases passed on 29 Dec 2026: the original 18 include exact ₹4,000 payment, same-request replay, modified replay, no membership, wrong permission, disabled staff/branch, cross-shop bill, over-payment, invalid monetary precision, duplicate invoice allocation, audit actor mapping, duplicate reference, confirmation for similar payment, injected journal failure rollback, multi-invoice partial/full closure, anonymous rejection, receipt read isolation and linked audit history/no unauthorized audit deletion. Eight additional reversal cases verify independent permission, wrong tenant, required reason and date, void status with original receipt retained, compensating journals with net zero by account, idempotent reversal, rollback on journal failure, multi-invoice restoration, and scoped reversal audit access.

The test fixture uses synthetic data and only the needed schema shape; PGlite is single-instance and is **not** a multi-session concurrency test or a copy of the hosted DB. Locking is present but simultaneous requests from separate DB sessions must be tested on an isolated staging PostgreSQL instance. No hosted changes or paid services were made. Read-only hosted schema metadata confirmed payment statuses DRAFT/POSTED/VOID and journal statuses DRAFT/POSTED/REVERSED; candidate reversal uses VOID and balances the original and compensating POSTED journals.

## Next work, before connecting any real data

- Use a staging Supabase project or controlled PostgreSQL test instance (no production data). Generate proper Supabase migration via CLI; run schema compatibility, strict RLS/grants and database advisors.
- Establish ledger accounting policy, configure cash/UPI/bank accounts, document number scopes, permission seeds, branch roles, MFA, leaked-password protection options, and tenant isolation tests.
- Implement atomic operations for invoice sales/edit/cancel/return and stock, interest-first payment and season handling, loan disbursement/repayment, crop offsets, interest/loan/crop reversals, authorized adjustments. Do not route them through the principal-only endpoint.
- Add exact accounting invariants and reconciliation for all source firms; preserve imported original records and audit edits separately.
- Integrate authenticated API and server-validated request IDs in the existing app. All transaction screens must derive authoritative results from the backend, not browser-local balances. No real migration until import records/counts/totals are verified.
- Verify two actual sessions and network retries, role/tenant access, audit immutability, upload/receipt storage, backup retention and a real restore drill.
- Run end-to-end tests on staging and pilot one shop before broader client rollout. This is a development foundation, not a claim of complete security or zero leakage.
