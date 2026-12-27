# Crop Purchases — workflow and code guide

## 1. Create purchase

In **New Data → Crop Purchases → New purchase**, select a named farmer and the billing firm,
date and season. Add one or more crop lots with variety, company/mill, grade, lot number,
moisture and vehicle. Each lot supports bags × net kg, gross minus tare (weighbridge),
or actual loose kg; rates can be per kg, quintal, or bag when a bag count exists.
Enter weighment slip, warehouse, optional documents and explicit deductions.
Save creates a CP voucher and received crop stock, **not** a payment or sales invoice.
A historical imported farmer is read-only.

## 2. Settle the debt

Open the farmer's Collect Payment and select **Crop Settlement (saved purchase)**.
Only active vouchers for the same farmer, firm and date with remaining value are shown.
The selected voucher automatically loads crop details, available value, and the maximum
possible offset. Choose a smaller amount for partial settlement if needed.
The existing receipt engine allocates oldest unpaid bills first across seasons and
applies any verified residual to account dues. It reduces debt, not sales revenue.
Each allocation is a distinct RC receipt with original CP voucher ID and reference.

## 3. Pay or carry forward the remaining value

Net purchase − active crop settlement receipts − actual recorded payouts = available
purchase value. The register derives this balance every time; there is no editable
"remaining amount" counter. Record a partial or full payout only after money is actually
paid to the farmer. Current farmer dues are reserved before payout, so the purchase cannot be overpaid instead of settling debt. Payouts are outgoing cashbook entries; crop adjustments never count
as cash collected. Available value stays attached to the original voucher for later use.

## 4. Corrections and history

Every purchase number remains consumed. Editing is allowed only before any settlement/payout history exists. A purchase can be reversed only when no active
settlement or payout exists. Reverse a linked receipt first to restore the original bill
allocation and voucher value; paid payouts require financial reconciliation. Reversed
intakes stay in history and are excluded from stock and active totals. Existing combined
crop settlement receipts remain visible separately; they are not migrated or reposted.

## 5. Code map

- `crop-weighment.ts`: physical quantity calculation, conversion and validation.
- `crop-intake-model.ts`: canonical multi-lot purchase, voucher balances, settlement
  validation, payout guards and stock inward aggregation.
- `crop-purchase-entry.tsx`: full-page purchase entry; separate from payment collection.
- `crop-purchase-entry.css`: navy/teal design and responsive entry/register UI.
- `crop-purchases.tsx`: register, filters, pagination, linked payments, payouts,
  vouchers, CSV, stock inward and legacy combined receipts.
- `crop-purchase-print.ts`: purchase voucher production; same print/PDF framework.
- `inside-ledger.tsx`: Collect Payment dropdown and automatic saved voucher details.
- `paddy-settlement.ts`, `store.ts`: preserve legacy receipt support and enforce
  validations at the transaction boundary; new CP record does not alter account debt.
- `screens.tsx`, `print.tsx`: cashbook/dashboard payout values and linked RC print.
- `tests/crop-intake.test.mjs`: weight, price, allocation, payout, isolation and reversal.

## 6. Test

Run `node --test --test-concurrency=1 tests/*.mjs`. In the browser, use an isolated
New Data test farmer. Create a 40-bag, 50 kg/bag purchase at ₹2,200/quintal with ₹500
transport deduction: ₹43,500. Verify no immediate farmer-debt change, then apply
₹10,000 and remaining dues independently, check sales bill statuses and available
purchase value. Record payouts only if simulated/authorized; reverse test receipts
and intake if no payout was made.

## 7. Remaining production scope

Stock inward is the sum of received lots, not a full crop resale/wastage/transfer or
physical-stock reconciliation. Secure multi-tenant database, durable cross-device
sync, and transaction-level idempotency across concurrent devices are future work.
Browser-local records and attachments are not a production accounting database.

### Premium intake and actual payment directions
The entry form shows six compact sections and a live purchase summary (no displayed Farmer ID).
Optional voucher references, familiar crop/variety/company/grade suggestions, recalculated lot weight, rate and conditional deduction validation are separate from posting. Changing from a bag rate to a different weighing method clears the incompatible rate, requiring a new rate. The farmer's displayed non-invoice balance is labeled cash lent / other rather than inferred loan allocation.

Save Purchase creates physical stock and purchase value only. For a saved voucher, use **Adjust crop against dues** for a non-cash settlement, **Record Payment In** for actual farmer-account collections, or **Record payout** for money already paid to the farmer. These never substitute for each other. The saved voucher shows actual linked offsets / payouts by date and reference, separate farmer Payment In receipts since purchase (account-level, not a voucher allocation), reversed adjustments separately, and remaining voucher value. Payout evidence may be attached and is stored locally in this browser; no transfer is initiated. Purchase date and number remain unchanged when actual payments occur in a later month. Payout dates before the purchase or after today, overpayments, duplicate references, and edits/cancellations with active financial history remain blocked. To correct an actual payout, reconcile the money movement first; no silent reversal is provided.

Example: 43,500 purchase, 4,200 outstanding. If 1,000 is received from the farmer, 3,200 crop offset clears the remaining debt. Paying 30,000 leaves 10,300 on the purchase voucher. Actual receipts and outgoing payouts appear in the Cashbook on their own transaction dates; non-cash adjustments do not.

## Physical intake and mill dispatch
1. Receive crop by weight or bags. If the farmer price is not agreed, leave the rate and intake slip blank. The register shows **Valuation pending** and reserves no financial credit. Finalize the farmer rate later with its actual agreement date.
2. Open **Crop Dispatch & Receiving** in New Data. Select a firm, source lots of the same crop and variety, available quantity, mill and vehicle. Save dispatch; the available physical stock decreases. A dispatch can be reversed before mill receipt.
3. Once the vehicle arrives, record actual gross/tare weighment, mill slip, received date and variance reason. Farmer purchase and mill sale prices are independent; mill price may also remain pending until agreed.
4. Record only actual money received from the mill with its receipt date, payment mode and reference. Partial receipts reduce mill outstanding; they do not create farmer receipts or sales invoices. Estimated margin excludes unspecified costs and remains pending if either rate is unknown.

The module is operational/working-copy storage, not a government GST filing or secure multi-client backend. Attachments remain browser-local. For mixed varieties use separate dispatch lots/records with independently attributable mill weights rather than guessing the split.
