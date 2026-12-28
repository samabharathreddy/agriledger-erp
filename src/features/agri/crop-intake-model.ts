import {historicalDigitalReferenceTaken} from "./historical-money-reference";
import {historicalGrossCollectableBalance,historicalSourceCredits} from "./historical-firm-balance";
import {historicalLoanMatches,historicalLoanStates} from "./historical-loan";
import {loanState} from "./loan-repayment";
import { openInterestCharges } from "./interest-payments";
/** Crop procurement is independent of receipts. A voucher's available value is
 * derived from active linked receipts and actual payouts, never a mutable counter. */
import {
  cropDetailsToDraft,
  normalizeCropDetails,
  cropQuantityForRate,
  blankCropDetails,
  type CropDetailDraft,
  type CropDetails,
} from "./crop-weighment";
import { dueOf, nextNumber, num, text, todayIso } from "./format";
import { farmerPostingProblem } from "./farmer-safeguards";
import { normalizedReference, receiptAttachments, type ReceiptAttachment } from "./payment-receipt";
import type { Row, Store } from "./types";
import { shipmentReferencesIntake } from "./crop-logistics-model";
export const INTAKES = "crop-intakes";
export const CROP_PAYOUT_MODES = ["Cash", "UPI", "Bank transfer"] as const;
export type CropLotDraft = CropDetailDraft & {
  crop: string;
  unit: "kg" | "quintal" | "bag";
  rate: string;
};
export type CropLot = {
  crop: string;
  details: CropDetails;
  unit: CropLotDraft["unit"];
  quantity: number;
  rate: number;
  gross: number;
};
export type CropIntake = {
  lots: CropLot[];
  gross: number;
  deductions: { transport: number; loading: number; quality: number; other: number };
  deductionReason: string;
  net: number;
  netKg: number;
  bags: number;
  slip: string;
  warehouse: string;
  season: string;
  notes: string;
  reference?: string;
  valuationPending?: true;
  valuationDate?: string;
};
export type CropPayout = {
  id: string;
  date: string;
  amount: number;
  mode: (typeof CROP_PAYOUT_MODES)[number];
  reference: string;
  attachments?: ReceiptAttachment[];
};
export const blankCropLot = (): CropLotDraft => ({
  ...blankCropDetails(),
  crop: "Paddy",
  unit: "quintal",
  rate: "",
});
export const roundCrop = (n: number) => Math.round(n * 100) / 100;
const kg3 = (n: number) => Math.round(n * 1000) / 1000;
const firmOf = (r: Row) => text(r.firmId) || "main";
const active = (r: Row) => r.status !== "Cancelled" && r.status !== "Reversed";
const decimal = (n: number) =>
  Number.isFinite(n) && Math.abs(n * 100 - Math.round(n * 100)) < 0.00001;
const validDate = (d: string) =>
  /^\d{4}-\d{2}-\d{2}$/.test(d) &&
  Number.isFinite(Date.parse(d + "T00:00:00Z")) &&
  new Date(d + "T00:00:00Z").toISOString().slice(0, 10) === d;
export function cropIntakePlan(
  lots: CropLotDraft[],
  deductions: Record<keyof CropIntake["deductions"], string | number>,
  metadata: {
    slip: string;
    warehouse: string;
    season: string;
    notes: string;
    deductionReason: string;
    reference?: string;
    valuationDate?: string;
  },
): { purchase: CropIntake | null; problem: string } {
  const fail = (problem: string) => ({ purchase: null, problem });
  if (!lots.length || lots.length > 50) return fail("Enter 1–50 crop lots.");
  const normalized: CropLot[] = [];
  let valuationPending = false;
  for (const [i, lot] of lots.entries()) {
    const { details, problem } = normalizeCropDetails(lot),
      crop = text(lot.crop).trim(),
      rateUnset = String(lot.rate).trim() === "",
      rate = Number(lot.rate);
    if (rateUnset) valuationPending = true;
    if (problem || !details) return fail("Lot " + (i + 1) + ": " + problem);
    if (!crop || crop.length > 80) return fail("Enter the actual crop name.");
    if (!rateUnset && (!decimal(rate) || rate <= 0 || rate > 10000000))
      return fail("Enter a valid positive rate for each lot.");
    if (!["kg", "quintal", "bag"].includes(lot.unit))
      return fail("Choose kg, quintal or bag rate.");
    if (lot.unit === "bag" && (details.weightMode !== "Bags" || details.bagCount === null))
      return fail("Bag rate requires recorded bag count.");
    const quantity =
        lot.unit === "bag" ? details.bagCount! : cropQuantityForRate(details.netKg, lot.unit),
      gross = roundCrop(quantity * rate);
    if (!rateUnset && (gross <= 0 || gross > 1e10))
      return fail("Crop lot value is outside the permitted range.");
    normalized.push({ crop, details, unit: lot.unit, quantity, rate, gross });
  }
  const d = {
    transport: Number(deductions.transport || 0),
    loading: Number(deductions.loading || 0),
    quality: Number(deductions.quality || 0),
    other: Number(deductions.other || 0),
  };
  if (Object.values(d).some((v) => !decimal(v) || v < 0))
    return fail("Deductions must be nonnegative amounts, up to two decimals.");
  const gross = valuationPending ? 0 : roundCrop(normalized.reduce((n, l) => n + l.gross, 0)),
    ded = roundCrop(Object.values(d).reduce((n, v) => n + v, 0)),
    net = valuationPending ? 0 : roundCrop(gross - ded);
  if (!valuationPending && net <= 0) return fail("Total deductions must be less than gross value.");
  if ((d.quality > 0 || d.other > 0) && !metadata.deductionReason.trim())
    return fail("Enter a reason for quality or other deductions.");
  const slip = metadata.slip.trim(),
    warehouse = metadata.warehouse.trim(),
    season = metadata.season.trim();
  if (!warehouse || !season) return fail("Enter warehouse and crop season.");
  if (!valuationPending && metadata.valuationDate && !validDate(metadata.valuationDate))
    return fail("Enter a valid valuation date.");
  if (
    [slip, warehouse, season].some((s) => s.length > 120) ||
    metadata.notes.length > 1000 ||
    metadata.deductionReason.length > 300 ||
    (metadata.reference?.trim().length ?? 0) > 120
  )
    return fail("Purchase reference or notes are too long.");
  return {
    problem: "",
    purchase: {
      lots: normalized,
      gross,
      deductions: d,
      deductionReason: metadata.deductionReason.trim(),
      net,
      netKg: kg3(normalized.reduce((n, l) => n + l.details.netKg, 0)),
      bags: normalized.reduce((n, l) => n + (l.details.bagCount ?? 0), 0),
      slip,
      warehouse,
      season,
      notes: metadata.notes.trim(),
      ...(metadata.reference?.trim() ? { reference: metadata.reference.trim() } : {}),
      ...(valuationPending
        ? { valuationPending: true as const }
        : metadata.valuationDate
          ? { valuationDate: metadata.valuationDate }
          : {}),
    },
  };
}
export const cropIntakeOf = (r: Row) => r.cropIntake as CropIntake | undefined;
export const cropIntakeNumber = (s: Store, firm: string) =>
  nextNumber(
    (s[INTAKES] ?? []).filter((r) => firmOf(r) === firm),
    "no",
    "CP",
  );
export const cropPayouts = (r: Row): CropPayout[] =>
  Array.isArray(r.cropPayouts) ? (r.cropPayouts as CropPayout[]) : [];
export const linkedCropReceipts = (s: Store, r: Row, excludeId?: string) =>
  (s.receipts ?? []).filter(
    (v) =>
      v.id !== excludeId &&
      active(v) &&
      v.cropIntakeId === r.id &&
      v.customer === r.customer &&
      firmOf(v) === firmOf(r),
  );
export function cropIntakeBalance(s: Store, r: Row, excludeId?: string) {
  const net = cropIntakeOf(r)?.net ?? 0,
    adjusted = roundCrop(
      linkedCropReceipts(s, r, excludeId).reduce((n, v) => n + num(v.amount), 0),
    ),
    paid = roundCrop(cropPayouts(r).reduce((n, p) => n + p.amount, 0));
  return { net, adjusted, paid, available: active(r) ? roundCrop(net - adjusted - paid) : 0 };
}
export function historicalCropSourceFirms(s:Store,farmer:Row){return [...new Set((s["sales-invoices"]??[]).filter(b=>b.sourceImport===true&&b.customer===farmer.name&&firmOf(b)===firmOf(farmer)).map(b=>text(b.sourceFirm)).filter(Boolean))].sort();}
export function historicalCropFirmDues(s:Store,farmer:Row,source:string){
 const bills=(s["sales-invoices"]??[]).filter(b=>b.sourceImport===true&&b.customer===farmer.name&&firmOf(b)===firmOf(farmer)&&active(b));
 const scoped=bills.filter(r=>text(r.sourceFirm)===source),ids=new Set(scoped.map(r=>r.id));
 const charges=openInterestCharges((s.settlements??[]).filter(r=>r.historicalTest===true&&r.historicalCustomerId===farmer.id),(s.receipts??[]).filter(r=>r.historicalTest===true&&r.historicalCustomerId===farmer.id),farmer.name,firmOf(farmer));
 const totalBills=roundCrop(bills.reduce((n,b)=>n+dueOf(b),0)),allInterest=roundCrop(charges.reduce((n,c)=>n+c.due,0));
 const states=historicalLoanStates(s,farmer),loanDue=roundCrop(states.reduce((n,l)=>n+l.due,0));
 const scopedLoans=(s["cash-advances"]??[]).filter(r=>historicalLoanMatches(r,farmer)&&r.sourceFirm===source).map(r=>loanState(s,r));
 const billDue=roundCrop(scoped.reduce((n,b)=>n+dueOf(b),0)),interest=roundCrop(charges.filter(c=>ids.has(c.invoiceId)).reduce((n,c)=>n+c.due,0));
 const unallocated=roundCrop(historicalGrossCollectableBalance(s,farmer)-totalBills-allInterest-loanDue);
 return {billDue,interest,loanDue:roundCrop(scopedLoans.reduce((n,l)=>n+l.due,0)),unallocated,problem:historicalSourceCredits(s,farmer).problem||states.some(l=>l.problem)||unallocated<-.005?"Account dues need review before releasing crop value.":""};
}
export function availableCropIntakes(s: Store, farmer: Row, firm: string, date = todayIso()) {
  return (s[INTAKES] ?? []).filter(
    (r) =>
      active(r) &&
      r.customerId === farmer.id &&
      (farmer.sourceImport===true?r.historicalTest===true:r.historicalTest!==true) &&
      r.customer === farmer.name &&
      firmOf(r) === firm &&
      text(r.date) <= date &&
      !cropIntakeOf(r)?.valuationPending &&
      (!cropIntakeOf(r)?.valuationDate || cropIntakeOf(r)!.valuationDate! <= date) &&
      cropIntakeBalance(s, r).available > 0,
  );
}
export function cropIntakeProblem(s: Store, r: Row, today = todayIso(), editingId?: string) {
  const p = cropIntakeOf(r),
    firm = firmOf(r);
  if (!p || !Array.isArray(p.lots) || !p.deductions) return "Enter crop purchase details.";
  if (p.valuationDate && (p.valuationDate < text(r.date) || p.valuationDate > today))
    return "Valuation date must be between intake date and today.";
  if (
    r.sourceImport ||
    r.status !== "Active" ||
    cropPayouts(r).length ||
    !validDate(text(r.date)) ||
    text(r.date) > today
  )
    return "Choose a valid purchase date and an unposted purchase.";
  const farmer = (s.customers ?? []).find(
    (c) => c.id === r.customerId && c.name === r.customer && firmOf(c) === firm,
  );
  if (
    !farmer ||
    farmer.status === "Inactive" ||
    text(farmer.name).trim().toLowerCase() === "walk-in customer"
  )
    return "Select a named active farmer in this firm.";
  if(farmer.sourceImport===true){
    if(r.historicalTest!==true||r.historicalCustomerId!==farmer.id||!historicalCropSourceFirms(s,farmer).includes(text(r.sourceFirm)))return "Select the source firm for this imported farmer.";
  }else {if(r.historicalTest===true)return "Choose an imported farmer for the working copy.";const partyIssue=farmerPostingProblem(s,r.customer,firm);if(partyIssue)return partyIssue;}
  let expected;
  try {
    expected = cropIntakePlan(
      p.lots.map((l) => ({
        ...cropDetailsToDraft(l.details),
        crop: l.crop,
        unit: l.unit,
        rate: p.valuationPending && l.rate === 0 ? "" : String(l.rate),
      })),
      p.deductions,
      p,
    );
  } catch {
    return "Invalid crop lot details.";
  }
  if (expected.problem || JSON.stringify(expected.purchase) !== JSON.stringify(p))
    return expected.problem || "Crop quantity or purchase total changed; recalculate.";
  if (
    (s[INTAKES] ?? []).some(
      (v) =>
        v.id !== editingId &&
        (v.id === r.id ||
          (firmOf(v) === firm &&
            !!normalizedReference(p.slip) &&
            normalizedReference(cropIntakeOf(v)?.slip) === normalizedReference(p.slip))),
    )
  )
    return "Purchase or weighment slip already recorded.";
  if (
    [...(s.receipts ?? []), ...(s["receipt-reversals"] ?? [])].some(
      (v) =>
        firmOf(v) === firm &&
        !v.cropIntakeId &&
        ["Crop settlement", "Paddy settlement"].includes(text(v.mode)) &&
        !!normalizedReference(p.slip) &&
        normalizedReference(v.reference) === normalizedReference(p.slip),
    )
  )
    return "Weighment slip has already been used in a crop settlement.";
  return "";
}
/** Receipt snapshot describes the full original crop while offset is just this allocation. */
export function cropReceiptSnapshot(r: Row, amount: number, balance: number) {
  const p = cropIntakeOf(r)!;
  return {
    crop: [...new Set(p.lots.map((l) => l.crop))].join(", "),
    quantity: p.netKg,
    unit: "kg" as const,
    rate: roundCrop(p.gross / p.netKg),
    deduction: roundCrop(p.gross - p.net),
    deductionReason: p.deductionReason,
    slip: p.slip,
    gross: p.gross,
    net: p.net,
    offset: amount,
    remainingDue: roundCrop(Math.max(0, balance - amount)),
    payout: 0,
    payoutStatus: "None" as const,
  };
}
export function cropLinkedReceiptProblem(s: Store, r: Row, today = todayIso()) {
  const v = (s[INTAKES] ?? []).find((v) => v.id === r.cropIntakeId),
    amount = Number(r.amount);
  if (!v || !active(v) || !cropIntakeOf(v) || firmOf(v) !== firmOf(r) || v.customer !== r.customer)
    return "Select an available crop purchase for this farmer and firm.";
  if (cropIntakeOf(v)?.valuationPending) return "Finalize the crop purchase valuation first.";
  const farmer = (s.customers ?? []).find(
    (c) => c.id === v.customerId && c.name === r.customer && firmOf(c) === firmOf(r),
  );
  if(!farmer)return "Farmer account cannot be verified.";
  const history=farmer.sourceImport===true;
  if(history?!(r.historicalTest===true&&v.historicalTest===true&&r.historicalCustomerId===farmer.id&&r.historicalSourceFirm===v.sourceFirm):!!farmerPostingProblem(s,r.customer,firmOf(r))||r.historicalTest===true||v.historicalTest===true)return "Select the matching farmer and source firm.";
  if (
    r.mode !== "Crop settlement" ||
    r.againstInvoice ||
    r.againstInvoiceId ||
    !validDate(text(r.date)) ||
    text(r.date) < (cropIntakeOf(v)?.valuationDate || text(v.date)) ||
    text(r.date) > today
  )
    return "Crop settlement must be on account, on or after purchase date.";
  const balance = history?historicalGrossCollectableBalance(s,farmer):num(farmer.balance),
    available = cropIntakeBalance(s, v, r.id).available;
  const bills = roundCrop(
    (s["sales-invoices"] ?? [])
      .filter(
        (b) => active(b) && (history?b.sourceImport===true:b.sourceImport!==true) && firmOf(b) === firmOf(r) && b.customer === r.customer,
      )
      .reduce((n, b) => n + dueOf(b), 0),
  );
  const interestDue = roundCrop(openInterestCharges((s.settlements??[]).filter(x=>!history||x.historicalTest===true&&x.historicalCustomerId===farmer.id),(s.receipts??[]).filter(x=>!history||x.historicalTest===true&&x.historicalCustomerId===farmer.id),r.customer,firmOf(r)).reduce((n,c)=>n+c.due,0));
  if (roundCrop(bills+interestDue) > Math.max(0, balance) + 0.005)
    return "Invoice and interest dues exceed account balance; reconcile first.";
  if (
    !decimal(amount) ||
    amount <= 0 ||
    amount > available + 0.005 ||
    amount > Math.max(0, balance) + 0.005
  )
    return "Adjustment exceeds available crop value or farmer debt.";
  if (JSON.stringify(cropReceiptSnapshot(v, amount, balance)) !== JSON.stringify(r.paddySettlement))
    return "Crop settlement snapshot is stale; recalculate.";
  if (text(r.reference) !== text(v.no) + "/" + r.id) return "Crop settlement reference is invalid.";
  return "";
}
/** Reserve this farmer's outstanding debt before releasing cash from a purchase. */
export function cropPayoutAvailable(s: Store, r: Row) {
  const farmer = (s.customers ?? []).find(
    (c) => c.id === r.customerId && c.name === r.customer && firmOf(c) === firmOf(r),
  );
  if(!farmer)return 0;
  if(farmer.sourceImport===true){
    if(r.historicalTest!==true||r.historicalCustomerId!==farmer.id)return 0;
    const d=historicalCropFirmDues(s,farmer,text(r.sourceFirm));
    if(d.problem)return 0;
    return roundCrop(Math.max(0,cropIntakeBalance(s,r).available-d.billDue-d.interest-d.loanDue-Math.max(0,d.unallocated)));
  }
  if(farmerPostingProblem(s,r.customer,firmOf(r)))return 0;
  return roundCrop(
    Math.max(0, cropIntakeBalance(s, r).available - Math.max(0, num(farmer.balance))),
  );
}
export function cropPayoutUpdateProblem(s: Store, prior: Row, next: Row, today = todayIso()) {
  if (!active(prior) || !cropIntakeOf(prior) || cropIntakeOf(prior)?.valuationPending)
    return "Finalize the crop purchase valuation first.";
  if (
    Object.keys(prior).some(
      (k) => k !== "cropPayouts" && JSON.stringify(prior[k]) !== JSON.stringify(next[k]),
    ) ||
    Object.keys(next).some((k) => k !== "cropPayouts" && !(k in prior))
  )
    return "Purchase details are locked.";
  const old = cropPayouts(prior),
    payouts = cropPayouts(next),
    p = payouts.at(-1);
  if (
    payouts.length !== old.length + 1 ||
    JSON.stringify(old) !== JSON.stringify(payouts.slice(0, -1)) ||
    !p ||
    !p.id ||
    !decimal(p.amount) ||
    p.amount <= 0 ||
    p.amount > cropPayoutAvailable(s, prior) + 0.005 ||
    !validDate(p.date) ||
    p.date < (cropIntakeOf(prior)?.valuationDate || text(prior.date)) ||
    p.date > today ||
    !CROP_PAYOUT_MODES.includes(p.mode) ||
    (p.mode !== "Cash" && !p.reference.trim()) ||
    (p.attachments !== undefined &&
      (!Array.isArray(p.attachments) ||
        p.attachments.length > 5 ||
        receiptAttachments(p.attachments).length !== p.attachments.length ||
        new Set(p.attachments.map((a) => a.id)).size !== p.attachments.length))
  )
    return "Enter an actual payout within the balance remaining after reserving farmer dues.";
  if(prior.historicalTest===true&&historicalDigitalReferenceTaken(s,firmOf(prior),p.mode,p.reference,p.id))return "Payout reference is already recorded.";
  if (
    (p.mode !== "Cash" &&
      (s.receipts ?? []).some((v) => {
        const legacy = v.paddySettlement as
          { payoutStatus?: string; payoutMode?: string; payoutReference?: string } | undefined;
        return (
          firmOf(v) === firmOf(prior) &&
          active(v) &&
          legacy?.payoutStatus === "Paid" &&
          legacy.payoutMode === p.mode &&
          normalizedReference(legacy.payoutReference) === normalizedReference(p.reference)
        );
      })) ||
    (s[INTAKES] ?? []).some(
      (v) =>
        firmOf(v) === firmOf(prior) &&
        cropPayouts(v).some(
          (x) =>
            x.id === p.id ||
            (p.mode !== "Cash" &&
              x.mode === p.mode &&
              normalizedReference(x.reference) === normalizedReference(p.reference)),
        ),
    )
  )
    return "Payout reference is already recorded.";
  return "";
}
export function cropIntakeCancelProblem(s: Store, r: Row) {
  return !active(r)
    ? "Purchase is already reversed."
    : shipmentReferencesIntake(s, r.id, firmOf(r))
      ? "This purchase has an active lorry dispatch; reconcile the shipment first."
      : linkedCropReceipts(s, r).length || cropPayouts(r).length
        ? "Reverse linked receipt allocations and reconcile actual payouts before cancelling."
        : "";
}
export function cropIntakeCashbook(s: Store, historicalOnly?:boolean) {
  return (s[INTAKES] ?? []).filter(r=>active(r)&&(historicalOnly===undefined||(r.historicalTest===true)===historicalOnly)).flatMap((r) =>
    cropPayouts(r).map((p) => ({
      id: p.id,
      date: p.date,
      what: "Crop purchase payout to " + text(r.customer)+(r.historicalTest===true?" · "+text(r.sourceFirm):""),
      ref: text(r.no) + " · " + p.reference,
      mode: p.mode,
      moneyIn: 0,
      moneyOut: p.amount,
    })),
  );
}
export function cropIntakeStock(s: Store, firm: string) {
  const result = new Map<
    string,
    { crop: string; variety: string; warehouse: string; kg: number; bags: number;sourceFirm?:string }
  >();
  for (const row of s[INTAKES] ?? []) {
    const p = cropIntakeOf(row);
    if (!active(row) || firmOf(row) !== firm || !p) continue;
    for (const l of p.lots) {
      const key = JSON.stringify([l.crop, l.details.variety, p.warehouse,row.historicalTest===true?text(row.sourceFirm):""]),
        v = result.get(key) ?? {
          crop: l.crop,
          variety: l.details.variety,
          warehouse: p.warehouse,
          ...(row.historicalTest===true?{sourceFirm:text(row.sourceFirm)}:{}),
          kg: 0,
          bags: 0,
        };
      v.kg = kg3(v.kg + l.details.netKg);
      v.bags += l.details.bagCount ?? 0;
      result.set(key, v);
    }
  }
  return [...result.values()];
}

/** Corrections are permitted only before any receipt or payout history exists. */
export function cropIntakeEditProblem(s: Store, prior: Row, next: Row, today = todayIso()) {
  if (
    !active(prior) ||
    cropPayouts(prior).length ||
    [...(s.receipts ?? []), ...(s["receipt-reversals"] ?? [])].some(
      (r) => r.cropIntakeId === prior.id,
    )
  )
    return "Purchase has settlement or payout history; preserve original details and reconcile before corrections.";
  if (
    ["id", "no", "firmId", "customerId", "customer", "status", "sourceFirm", "historicalTest", "historicalCustomerId"].some(
      (k) => text(prior[k]) !== text(next[k]),
    )
  )
    return "Purchase voucher, farmer and firm cannot be changed.";
  if (shipmentReferencesIntake(s, prior.id, firmOf(prior))) {
    const a = cropIntakeOf(prior),
      b = cropIntakeOf(next);
    if (
      !a ||
      !b ||
      prior.date !== next.date ||
      a.warehouse !== b.warehouse ||
      a.season !== b.season ||
      JSON.stringify(a.lots.map((l) => [l.crop, l.details])) !==
        JSON.stringify(b.lots.map((l) => [l.crop, l.details]))
    )
      return "Physical lot quantities, date, crop and warehouse are locked after dispatch; valuation may be completed separately.";
  }
  return cropIntakeProblem(s, next, today, prior.id);
}
