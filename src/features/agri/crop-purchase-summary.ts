import { loanState } from "./loan-repayment";
import { openInterestCharges } from "./interest-payments";
import { dueOf, num, text } from "./format";
import {
  cropIntakeBalance,historicalCropFirmDues,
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
  net: number | undefined,sourceFirm="",
) {
  if (!farmer || firmOf(farmer) !== firm) return null;
  if (farmer.sourceImport !== true && farmerPostingProblem(store, farmer.name, firm)) return null;
  if(farmer.sourceImport===true&&sourceFirm){
    const d=historicalCropFirmDues(store,farmer,sourceFirm);
    const collectible=roundCrop(d.billDue+d.interest),due=roundCrop(collectible+d.loanDue+Math.max(0,d.unallocated));
    const offset=net==null?null:roundCrop(Math.min(collectible,net));
    return {balance:due,due,bills:d.billDue,other:roundCrop(due-d.billDue),offset,remainingDue:offset==null?null:roundCrop(due-offset),payable:net==null?null:roundCrop(Math.max(0,net-due)),...(d.loanDue>0?{separateLoan:true as const}:{})};
  }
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
  // Whole-account crop settlement cannot silently consume an open cash loan.
  // The payout reserve still covers the entire balance, including any loan.
  const separateLoan=farmer.sourceImport!==true&&(store["cash-advances"]??[]).some(r=>firmOf(r)===firm&&r.customer===farmer.name&&r.sourceImport!==true&&live(r)&&loanState(store,r).due>0);
  const carriedInterest=farmer.sourceImport===true?0:roundCrop(openInterestCharges(store.settlements??[],store.receipts??[],farmer.name,firm).reduce((n,c)=>n+c.due,0));
  const collectible=separateLoan?Math.min(due,bills+carriedInterest):due;
  const offset = net == null ? null : roundCrop(Math.min(collectible, net));
  return {
    balance,
    due,
    bills,
    other,
    offset,
    remainingDue: offset == null ? null : roundCrop(due - offset),
    payable: offset == null || net == null ? null : roundCrop(Math.max(0,net-due)),
    ...(separateLoan?{separateLoan:true as const}:{}),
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
    farmer && (farmer.sourceImport===true?voucher.historicalTest===true&&voucher.historicalCustomerId===farmer.id:!farmerPostingProblem(store, farmer.name, firmOf(voucher)))
      ? (store.receipts ?? [])
          .filter(
            (r) =>
              live(r) &&
              r.sourceImport !== true &&
              (farmer.sourceImport===true?r.historicalTest===true&&r.historicalCustomerId===farmer.id&&r.historicalSourceFirm===voucher.sourceFirm:r.historicalTest!==true)&&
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
