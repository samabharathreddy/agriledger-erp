# AgriLedger backend security foundation — staging only

**Status:** principal-payment, interest-first payment, receipt reversal, credit-sale/stock posting and receipt/audit implementation, tested against a disposable PostgreSQL-compatible PGlite fixture; not applied to the hosted Supabase database, not wired to the current app, and not ready for production. The SQL is deliberately under `docs/`, not the automatically applied Cloudflare `migrations/` directory.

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

7. Fixed, explicitly agreed bill-interest assessment and payment candidate (04): separate per-bill annual assessment, no compound interest, all selected assessed interest is paid first; then the oldest selected invoice principal. Principal-only posting cannot bypass unpaid interest on that bill. A permission separate from collection is required to assess interest, and the original receipt records the exact principal/interest split. Interest income is recognized on receipt, not product sales. This cash-basis policy needs accountant approval; percentage/day-based assessment is not yet implemented server-side.
8. Interest receipt correction (05): reverse the original receipt, restore its loan-free bill principal and interest allocations, deactivate assessments created by that receipt only after dependent payments are reversed, and post balanced compensating journals. The receipt and its interest allocations remain visible with VOID status. Receipt reading returns both principal and interest allocations with tenant permissions. No actual refund is initiated.
9. Read-only hosted schema metadata confirmed account types ASSET, LIABILITY, EQUITY, INCOME, EXPENSE, payment status VOID and journal status POSTED; interest account mapping requires an active INCOME account. No live changes.
10. Single-category credit sale (06): server validates exact batch/unit/category, current stock and batch expiry, MRP (tax-inclusive), tax mapping, account mappings; locks customer and batches, posts sales, stock movement, receivable and cost journal atomically, and assigns its own category invoice number. No payment or GST filing is initiated. Cash-at-billing, mixed categories, paid cancellation and returns still require backend implementations.
11. Unpaid credit-sale correction (07): explicit permission and reason; verifies exact original sale, no active principal/interest, exact saleable batch and original journal. Retains invoice and item history, zeroes active due, restores exact stock with compensating movement, and reverses original journal with no payment or refund. A paid or expired-goods cancellation uses separate controlled workflows. Direct client writes to posted sales/stock tables are denied in the candidate.

## Reproduce the isolated tests

```sh
cd docs/security-foundation/test
npm ci --ignore-scripts
node test.mjs
node sales-stock.test.mjs
```

39 test cases passed on 29 Dec 2026: the original 18 include exact ₹4,000 payment, same-request replay, modified replay, no membership, wrong permission, disabled staff/branch, cross-shop bill, over-payment, invalid monetary precision, duplicate invoice allocation, audit actor mapping, duplicate reference, confirmation for similar payment, injected journal failure rollback, multi-invoice partial/full closure, anonymous rejection, receipt read isolation and linked audit history/no unauthorized audit deletion. Eight additional reversal cases verify independent permission, wrong tenant, required reason and date, void status with original receipt retained, compensating journals with net zero by account, idempotent reversal, rollback on journal failure, multi-invoice restoration, and scoped reversal audit access.

Thirteen additional tests verify independent assessment authorization, cross-shop access, unique bill selection, exact interest-only partial collection, canonical request replay, annual duplicate charge rejection, principal-only bypass prevention, oldest-first allocation after interest, overpayment and overlapping backdate denial, rollback, direct write denial, tenant-scoped principal/interest receipt reads, dependent reversal, reversal rollback, compensating journals and retained audit.

Another 20 isolated sales tests verify exact tax, receivable, inventory and COGS, duplicate requests, invalid quantities/rates, unavailable stock, expired and unknown-cost batches, cross-tenant customer/warehouse/batch rejection, permissions, separate series, balanced journals, failure rollback, and partial collection without a second stock deduction. 12 further tests cover cancellation/stock restoration, zero net ledger, immutable original invoice, request replay, paid/interest-only cancellation denial, branch/tenant and authorization, changed items and expired batch, late rollback, no collection on cancelled invoice, and direct table write denial. Total: 71 isolated database tests.

The test fixture uses synthetic data and only the needed schema shape; PGlite is single-instance and is **not** a multi-session concurrency test or a copy of the hosted DB. Locking is present but simultaneous requests from separate DB sessions must be tested on an isolated staging PostgreSQL instance. No hosted changes or paid services were made. Read-only hosted schema metadata confirmed payment statuses DRAFT/POSTED/VOID and journal statuses DRAFT/POSTED/REVERSED; candidate reversal uses VOID and balances the original and compensating POSTED journals.

## Next work, before connecting any real data

- Use a staging Supabase project or controlled PostgreSQL test instance (no production data). Generate proper Supabase migration via CLI; run schema compatibility, strict RLS/grants and database advisors.
- Establish ledger accounting policy, configure cash/UPI/bank accounts, document number scopes, permission seeds, branch roles, MFA, leaked-password protection options, and tenant isolation tests.
- Complete atomic operations for mixed-category and paid sales, invoice edit/paid cancellation/return and stock, rate/date-based interest assessment and season handling, loan disbursement/repayment, crop offsets, loan/crop reversals, authorized adjustments. The isolated fixed-interest candidate must be integration-tested alongside principal operations; do not route non-principal transactions through the principal-only endpoint.
- Add exact accounting invariants and reconciliation for all source firms; preserve imported original records and audit edits separately.
- Integrate authenticated API and server-validated request IDs in the existing app. All transaction screens must derive authoritative results from the backend, not browser-local balances. No real migration until import records/counts/totals are verified.
- Verify two actual sessions and network retries, role/tenant access, audit immutability, upload/receipt storage, backup retention and a real restore drill.
- Run end-to-end tests on staging and pilot one shop before broader client rollout. This is a development foundation, not a claim of complete security or zero leakage.
