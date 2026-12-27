import { dueOf, num, text } from "./format";
import {
  cropIntakeBalance,
  cropPayouts,
  linkedCropReceipts,
  roundCrop,
  type CropLotDraft,
} from "./crop-intake-model";
import { paymentModes } from "./payment-receipt";
import { farmerPostingProblem } from "./farmer-safeguards";
import type { Row, Store } from "./types";
import type { CropWeightMode } from "./crop-weighment";

const firmOf = (r: Row) => text(r.firmId) || "main";
const live = (r: Row) => r.status !== "Reversed" && r.status !== "Cancelled";
export function switchCropWeightMode(
  lot: CropLotDraft,
  mode: CropWeightMode,
): Partial<CropLotDraft> {
  if (lot.weightMode === mode) return {};
  return {
    weightMode: mode,
    bagCount: "",
    kgPerBag: "",
    grossKg: "",
    tareKg: "",
    actualNetKg: "",
    ...(mode !== "Bags" && lot.unit === "bag" ? { unit: "quintal", rate: "" } : {}),
  };
}
export function cropPurchasePreview(
  store: Store,
  farmer: Row | undefined,
  firm: string,
  net: number | undefined,
) {
  if (!farmer || firmOf(farmer) !== firm) return null;
  if (farmer.sourceImport !== true && farmerPostingProblem(store, farmer.name, firm)) return null;
  const balance = roundCrop(num(farmer.balance));
  const bills = roundCrop(
    (store["sales-invoices"] ?? [])
      .filter(
        (r) =>
          firmOf(r) === firm &&
          r.customer === farmer.name &&
          live(r) &&
          (farmer.sourceImport === true
            ? r.sourceImport === true && r.sourcePartyId === farmer.id
            : r.sourceImport !== true),
      )
      .reduce((a, b) => a + dueOf(b), 0),
  );
  const due = Math.max(0, balance),
    other = roundCrop(balance - bills);
  const offset = net == null ? null : roundCrop(Math.min(due, net));
  return {
    balance,
    due,
    bills,
    other,
    offset,
    remainingDue: offset == null ? null : roundCrop(due - offset),
    payable: offset == null || net == null ? null : roundCrop(net - offset),
  };
}
/** Monetary receipts belong to the account, not the crop voucher. Only actual
 * linked offsets and outgoing payouts reduce its available crop value. */
export function cropPurchaseHistory(store: Store, voucher: Row) {
  const b = cropIntakeBalance(store, voucher);
  const events = [
    ...linkedCropReceipts(store, voucher).map((r) => ({
      id: r.id,
      date: text(r.date),
      ref: text(r.no),
      externalRef: text(r.reference),
      kind: "Crop adjustment",
      mode: "Non-cash",
      amount: num(r.amount),
      attachments: r.attachments,
    })),
    ...cropPayouts(voucher).map((p, i) => ({
      id: p.id,
      date: p.date,
      ref: text(voucher.no) + "/P" + String(i + 1).padStart(2, "0"),
      externalRef: text(p.reference),
      kind: "Shop paid farmer",
      mode: p.mode,
      amount: p.amount,
      attachments: p.attachments,
    })),
  ].sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
  const farmer = (store.customers ?? []).find(
    (f) =>
      f.id === voucher.customerId && f.name === voucher.customer && firmOf(f) === firmOf(voucher),
  );
  const accountReceipts =
    farmer && !farmerPostingProblem(store, farmer.name, firmOf(voucher))
      ? (store.receipts ?? [])
          .filter(
            (r) =>
              live(r) &&
              r.sourceImport !== true &&
              firmOf(r) === firmOf(voucher) &&
              r.customer === farmer.name &&
              text(r.date) >= text(voucher.date) &&
              paymentModes.includes(text(r.mode)) &&
              num(r.amount) > 0,
          )
          .sort(
            (a, b) =>
              text(a.date).localeCompare(text(b.date)) || text(a.no).localeCompare(text(b.no)),
          )
      : [];
  const reversed = (store["receipt-reversals"] ?? []).filter(
    (r) =>
      r.cropIntakeId === voucher.id &&
      r.customer === voucher.customer &&
      firmOf(r) === firmOf(voucher),
  );
  return {
    ...b,
    reversed,
    events,
    accountReceipts,
    accountReceived: roundCrop(accountReceipts.reduce((n, r) => n + num(r.amount), 0)),
  };
}
