import {historicalDigitalReferenceTaken} from "./historical-money-reference";
import { money,nextNumber, num, text, todayIso } from "./format";
import { normalizedReference, receiptAttachments, type ReceiptAttachment } from "./payment-receipt";
import type { Row, Store } from "./types";
import type { CropIntake, CropLot } from "./crop-intake-model";

export const SHIPMENTS = "crop-shipments";
export const CROP_MASTERS = "crop-masters";
export const MILL_PAYMENT_MODES = ["Cash", "UPI", "Bank transfer", "Cheque"] as const;
export type ShipmentLine = { intakeId: string; lotIndex: number; kg: number; bags: number };
export type MillReceiving = {
  date: string;
  slip: string;
  grossKg: number;
  tareKg: number;
  reason: string;
  rate: number | null;
  unit: "kg" | "quintal";
  deduction: number;
  deductionReason: string;
  valuationDate?: string;
  attachments?: ReceiptAttachment[];
};
export type MillReceipt = {
  id: string;
  date: string;
  amount: number;
  mode: (typeof MILL_PAYMENT_MODES)[number];
  reference: string;
  attachments?: ReceiptAttachment[];
  status?: "Reversed";
  reversedAt?:string;reversedBy?:string;reversalReason?:string;
};
export type CropShipment = {
  lines: ShipmentLine[];
  destination: string;
  vehicle: string;
  driver: string;
  transport: number;
  reference: string;
  notes: string;
  attachments?: ReceiptAttachment[];
  receiving?: MillReceiving;
  receipts: MillReceipt[];
};
const firmOf = (r: Row) => text(r.firmId) || "main";
const active = (r: Row) => r.status !== "Reversed" && r.status !== "Cancelled";
const moneyRound = (n: number) => Math.round(n * 100) / 100;
const weightRound = (n: number) => Math.round(n * 1000) / 1000;
const decimal = (v: number, d = 2) =>
  Number.isFinite(v) && Math.abs(v * 10 ** d - Math.round(v * 10 ** d)) < 0.00001;
const dateOk = (v: string) =>
  /^\d{4}-\d{2}-\d{2}$/.test(v) &&
  !Number.isNaN(Date.parse(v + "T00:00:00Z")) &&
  new Date(v + "T00:00:00Z").toISOString().slice(0, 10) === v;
const docsOk = (v: unknown) =>
  v === undefined ||
  (Array.isArray(v) &&
    v.length <= 5 &&
    receiptAttachments(v).length === v.length &&
    new Set(v.map((x) => x.id)).size === v.length);
export const shipmentOf = (r: Row) => r.cropShipment as CropShipment | undefined;
const intakeOf = (r: Row) => r.cropIntake as CropIntake | undefined;
export const shipmentNumber = (s: Store, firm: string) =>
  nextNumber(
    (s[SHIPMENTS] ?? []).filter((r) => firmOf(r) === firm),
    "no",
    "CS",
  );
export const shipmentSources = (s: Store, firm: string,historical?:boolean) =>
  (s["crop-intakes"] ?? [])
    .filter((v) => firmOf(v) === firm && active(v) && intakeOf(v)&&(historical===undefined||(v.historicalTest===true)===historical))
    .flatMap((v) =>
      intakeOf(v)!.lots.map((lot, index) => {
        const lines = (s[SHIPMENTS] ?? [])
          .filter((r) => firmOf(r) === firm && active(r))
          .flatMap((r) => shipmentOf(r)?.lines ?? [])
          .filter((l) => l.intakeId === v.id && l.lotIndex === index);
        return {
          voucher: v,
          lot,
          index,
          kg: weightRound(Math.max(0, lot.details.netKg - lines.reduce((n, l) => n + l.kg, 0))),
          bags: Math.max(0, (lot.details.bagCount ?? 0) - lines.reduce((n, l) => n + l.bags, 0)),
        };
      }),
    );
/** Preserve the actual source lot before/after quantities on reversal. */
export function shipmentReversalAuditDetails(store:Store,row:Row){
 const p=shipmentOf(row);if(!p)return [];
 const sources=shipmentSources(store,firmOf(row),row.historicalTest===true);
 const details=p.lines.map(l=>{
  const source=sources.find(v=>v.voucher.id===l.intakeId&&v.index===l.lotIndex);
  const voucher=text((store["crop-intakes"]??[]).find(v=>v.id===l.intakeId)?.no)||l.intakeId;
  return source?voucher+" · "+source.kg+" → "+weightRound(source.kg+l.kg)+" kg available; "+source.bags+" → "+(source.bags+l.bags)+" bags":voucher+" · "+l.kg+" kg released";
 });
 return ["Status: In transit → Reversed","Reason: load not delivered and stock returned", "Source firm: "+(text(row.sourceFirm)||firmOf(row)),...details,"No sale or cash payment posted."];
}
export function shipmentReferencesIntake(s: Store, id: string, firm: string) {
  return (s[SHIPMENTS] ?? []).some(
    (r) => firmOf(r) === firm && active(r) && shipmentOf(r)?.lines.some((l) => l.intakeId === id),
  );
}
export const shipmentSentKg = (p: CropShipment) =>
  weightRound(p.lines.reduce((n, l) => n + l.kg, 0));
export function shipmentValuation(p: CropShipment) {
  const r = p.receiving,
    received = r ? weightRound(r.grossKg - r.tareKg) : null,
    priced = !!r && r.rate !== null;
  const gross = priced ? moneyRound(received! * (r.unit === "kg" ? r.rate! : r.rate! / 100)) : null;
  const net = gross === null ? null : moneyRound(gross - r!.deduction);
  const paid = moneyRound((p.receipts ?? []).filter(r=>r.status!=="Reversed").reduce((n, r) => n + r.amount, 0));
  return {
    sent: shipmentSentKg(p),
    received,
    difference: received === null ? null : weightRound(received - shipmentSentKg(p)),
    gross,
    net,
    paid,
    due: net === null ? null : moneyRound(net - paid),
  };
}
export function shipmentCost(s: Store, r: Row): number | null {
  const p = shipmentOf(r);
  if (!p) return null;
  let total = 0;
  for (const line of p.lines) {
    const v = (s["crop-intakes"] ?? []).find(
      (v) => v.id === line.intakeId && firmOf(v) === firmOf(r) && active(v)&&(r.historicalTest===true?v.historicalTest===true&&v.sourceFirm===r.sourceFirm:v.historicalTest!==true),
    );
    const intake = v && intakeOf(v),
      lot = intake?.lots[line.lotIndex];
    if (!lot || !intake || intake.valuationPending || intake.gross <= 0 || lot.details.netKg <= 0)
      return null;
    total += intake.net * (lot.gross / intake.gross) * (line.kg / lot.details.netKg);
  }
  return moneyRound(total);
}
export function shipmentProblem(s: Store, r: Row, today = todayIso()): string {
  const p = shipmentOf(r),
    d = text(r.date),
    firm = firmOf(r);
  if (
    !p ||
    !Array.isArray(p.lines) ||
    !p.lines.length ||
    p.lines.length > 100 ||
    p.receiving ||
    !Array.isArray(p.receipts) ||
    p.receipts.length ||
    r.status !== "Sent" ||
    r.sourceImport === true
  )
    return "Enter a new dispatch with at least one source lot.";
  if (![p.destination, p.vehicle, p.driver, p.reference, p.notes].every(v => typeof v === "string") || !dateOk(d) || d > today || !p.destination.trim() || !p.vehicle.trim())
    return "Enter valid dispatch date, destination mill and vehicle.";
  if (
    !decimal(p.transport) ||
    p.transport < 0 ||
    [p.destination, p.vehicle, p.driver, p.reference].some((v) => v.length > 120) ||
    p.notes.length > 1000 ||
    !docsOk(p.attachments)
  )
    return "Invalid transport or dispatch details.";
  const source = shipmentSources(s, firm,r.historicalTest===true);
  if(r.historicalTest===true&&!text(r.sourceFirm))return "Select crop lots from one source firm.";
  const seen = new Set<string>();
  let kind = "";
  for (const l of p.lines) {
    const key = JSON.stringify([l.intakeId, l.lotIndex]);
    if (seen.has(key)) return "Each source lot may appear only once in a dispatch.";
    seen.add(key);
    const v = source.find((v) => v.voucher.id === l.intakeId && v.index === l.lotIndex);
    if (
      !v ||
      (r.historicalTest===true&&v.voucher.sourceFirm!==r.sourceFirm)||
      text(v.voucher.date) > d ||
      !decimal(l.kg, 3) ||
      l.kg <= 0 ||
      l.kg > v.kg + 0.0001 ||
      !Number.isSafeInteger(l.bags) ||
      l.bags < 0 ||
      l.bags > v.bags
    )
      return "Dispatch weight or bags exceed the available source lot; check firm and date.";
    const category = JSON.stringify([
      v.lot.crop.toLowerCase(),
      v.lot.details.variety.toLowerCase(),
    ]);
    if (kind && kind !== category)
      return "Use a separate dispatch for different crop varieties so mill weights and rates remain traceable.";
    kind = category;
    if (v.lot.details.bagCount !== null && v.lot.details.kgPerBag !== null) {
      if (l.bags <= 0 || Math.abs(weightRound(l.bags * v.lot.details.kgPerBag) - l.kg) > 0.001)
        return "For a bag-based lot, dispatch bags × recorded net kg per bag must match sent weight.";
    } else if (l.bags !== 0) return "No bag count was recorded for this source lot.";
  }
  if (
    (s[SHIPMENTS] ?? []).some(
      (v) =>
        v.id === r.id ||
        (firmOf(v) === firm &&
          !!normalizedReference(p.reference) &&
          normalizedReference(shipmentOf(v)?.reference) === normalizedReference(p.reference)),
    )
  )
    return "Dispatch or transport reference already recorded.";
  return "";
}
export function shipmentUpdateProblem(s: Store, prior: Row, next: Row, today = todayIso()): string {
  const old = shipmentOf(prior),
    p = shipmentOf(next),
    firm = firmOf(prior);
  if (!old || !p || !active(prior) || prior.sourceImport === true) return "Dispatch is not active.";
  if (
    ["id", "firmId", "no", "date","historicalTest","sourceFirm"].some((k) => text(prior[k]) !== text(next[k])) ||
    JSON.stringify({ ...old, receiving: undefined, receipts: undefined }) !==
      JSON.stringify({ ...p, receiving: undefined, receipts: undefined })
  )
    return "Original dispatch and sources are locked.";
  const received = p.receiving;
  if (!received || next.status !== "Received" || !Array.isArray(p.receipts) || ![received.slip, received.reason, received.deductionReason].every(v => typeof v === "string")) return "Record mill receiving details.";
  if (
    !dateOk(received.date) ||
    received.date < text(prior.date) ||
    received.date > today ||
    !received.slip.trim() ||
    received.slip.length > 120 ||
    !decimal(received.grossKg, 3) ||
    !decimal(received.tareKg, 3) ||
    received.tareKg < 0 ||
    received.grossKg <= received.tareKg ||
    !docsOk(received.attachments)
  )
    return "Enter actual receiving date, unique mill weighment slip, gross and tare weights.";
  const value = shipmentValuation(p);
  if (value.difference !== null && Math.abs(value.difference) > 0.001 && !received.reason.trim())
    return "Explain the difference between sent and received weight.";
  if (
    received.reason.length > 500 ||
    received.deductionReason.length > 500 ||
    !decimal(received.deduction) ||
    received.deduction < 0 ||
    (received.deduction > 0 && !received.deductionReason.trim()) ||
    !["kg", "quintal"].includes(received.unit)
  )
    return "Enter valid mill deduction and reason.";
  if (
    received.rate !== null &&
    (!decimal(received.rate) ||
      received.rate <= 0 ||
      received.rate > 1e7 ||
      value.net === null ||
      value.net <= 0 ||
      !received.valuationDate ||
      !dateOk(received.valuationDate) ||
      received.valuationDate < received.date ||
      received.valuationDate > today)
  )
    return "Enter a valid mill sale rate and valuation date; deductions must be less than gross.";
  if (received.rate === null && received.valuationDate)
    return "Rate is pending; no sale valuation date yet.";
  if (
    (s[SHIPMENTS] ?? []).some(
      (v) =>
        v.id !== prior.id &&
        firmOf(v) === firm &&
        normalizedReference(shipmentOf(v)?.receiving?.slip) === normalizedReference(received.slip),
    )
  )
    return "Mill weighment slip already recorded.";
  if (!Array.isArray(p.receipts)) return "Invalid payment history.";
  if (old.receiving) {
    const physical = (r: MillReceiving) => ({
      date: r.date,
      slip: r.slip,
      grossKg: r.grossKg,
      tareKg: r.tareKg,
      reason: r.reason,
      attachments: r.attachments,
    });
    if (JSON.stringify(physical(old.receiving)) !== JSON.stringify(physical(received)))
      return "Receiving weight and slip are locked after receipt; reconcile corrections separately.";
  } else if (p.receipts.length) return "Save receiving before recording mill payment.";
  const previous = old.receipts ?? [];
  if (p.receipts.length === previous.length) {
    if (JSON.stringify(previous) !== JSON.stringify(p.receipts))
      return "Payment history is locked.";
    if (previous.some(r=>r.status!=="Reversed") && JSON.stringify(old.receiving) !== JSON.stringify(received))
      return "Mill valuation is locked after payments.";
    return "";
  }
  if (
    !old.receiving ||
    JSON.stringify(old.receiving) !== JSON.stringify(received) ||
    p.receipts.length !== previous.length + 1 ||
    JSON.stringify(p.receipts.slice(0, -1)) !== JSON.stringify(previous)
  )
    return "Append one payment to a finalized mill sale.";
  const payment = p.receipts.at(-1)!,
    due = shipmentValuation(old).due;
  if (
    due === null ||
    !payment || typeof payment.reference !== "string" || !payment.id || payment.status!==undefined || payment.reversedAt!==undefined || payment.reversedBy!==undefined || payment.reversalReason!==undefined ||
    !decimal(payment.amount) ||
    payment.amount <= 0 ||
    payment.amount > due + 0.005 ||
    !dateOk(payment.date) ||
    payment.date < (old.receiving.valuationDate || old.receiving.date) ||
    payment.date > today ||
    !MILL_PAYMENT_MODES.includes(payment.mode) ||
    (payment.mode !== "Cash" && !payment.reference.trim()) ||
    !docsOk(payment.attachments)
  )
    return "Record actual received money within confirmed mill balance, with date and reference.";
  if(prior.historicalTest===true&&historicalDigitalReferenceTaken(s,firm,payment.mode,payment.reference,payment.id))return "Duplicate mill payment reference.";
  if (
    (s[SHIPMENTS] ?? []).some(
      (v) =>
        firmOf(v) === firm &&
        shipmentOf(v)?.receipts.some(
          (a) =>
            a.id === payment.id ||
            (payment.mode !== "Cash" &&
              a.status!=="Reversed" && a.mode === payment.mode &&
              normalizedReference(a.reference) === normalizedReference(payment.reference)),
        ),
    )
  )
    return "Duplicate mill payment reference.";
  return "";
}
/** Correct a recorded mill receipt without pretending money was paid out. */
export function millReceiptReversalProblem(s:Store,row:Row,receiptId:string,reason:string){
 const current=(s[SHIPMENTS]??[]).find(r=>r.id===row.id&&firmOf(r)===firmOf(row)&&text(r.sourceFirm)===text(row.sourceFirm)&&r.historicalTest===row.historicalTest);
 const p=current&&shipmentOf(current),payment=p?.receipts.find(r=>r.id===receiptId);
 if(!current||!active(current)||!p?.receiving||!payment||payment.status==="Reversed")return "Select an active mill receipt to correct.";
 if(!reason.trim()||reason.trim().length>240)return "Enter the reason for reversing the incorrect mill receipt.";
 return "";
}
export function applyMillReceiptReversal(s:Store,row:Row,receiptId:string,reason:string,by:string,at:string):Store{
 if(millReceiptReversalProblem(s,row,receiptId,reason))return s;
 const current=(s[SHIPMENTS]??[]).find(r=>r.id===row.id&&firmOf(r)===firmOf(row)&&text(r.sourceFirm)===text(row.sourceFirm)&&r.historicalTest===row.historicalTest)!,p=shipmentOf(current)!,payment=p.receipts.find(r=>r.id===receiptId)!;
 const before=shipmentValuation(p),updated:CropShipment={...p,receipts:p.receipts.map(r=>r.id===receiptId?{...r,status:"Reversed",reversedAt:at,reversedBy:by,reversalReason:reason.trim()}:r)},after=shipmentValuation(updated);
 const history=[...(Array.isArray(current.history)?current.history:[]),{at,by,what:"Mill receipt reversed",details:["Receipt "+text(current.no)+"/R"+String(p.receipts.indexOf(payment)+1).padStart(2,"0"),"Reason: "+reason.trim(),"Original received amount "+money(payment.amount), "Mill paid "+money(before.paid)+" → "+money(after.paid),"Outstanding "+money(before.due)+" → "+money(after.due),"No cash refund posted."]}];
 return {...s,[SHIPMENTS]:(s[SHIPMENTS]??[]).map(r=>r===current?{...current,cropShipment:updated,history}:r)};
}
export const shipmentCancelProblem = (r: Row) =>
  r.status !== "Sent" || shipmentOf(r)?.receiving || shipmentOf(r)?.receipts.length
    ? "Only an unreceived dispatch with no payments may be reversed."
    : "";
export function cropMillCashbook(s: Store,historical?:boolean) {
  return (s[SHIPMENTS] ?? [])
    .filter(r=>active(r)&&(historical===undefined||(r.historicalTest===true)===historical))
    .flatMap((r) =>
      (shipmentOf(r)?.receipts ?? []).map((p, i) => ({
        id: p.id,
        date: p.date,
        what: "Crop mill payment from " + shipmentOf(r)!.destination+(r.historicalTest===true?" · "+text(r.sourceFirm):""),
        ref:
          text(r.no) +
          "/R" +
          String(i + 1).padStart(2, "0") +
          (p.reference ? " · " + p.reference : ""),
        mode: p.mode,
        moneyIn: p.amount,
        moneyOut: 0,
        reversed:p.status==="Reversed",
      })).filter(p=>!p.reversed).map(({reversed,...p})=>p),
    );
}
export type CropMasterKind = "crop" | "variety" | "company" | "grade" | "warehouse" | "season";
const kinds: CropMasterKind[] = ["crop", "variety", "company", "grade", "warehouse", "season"];
export function cropMasterProblem(s: Store, r: Row) {
  const kind = text(r.kind) as CropMasterKind,
    name = text(r.name).trim(),
    crop = text(r.crop).trim();
  if (
    !kinds.includes(kind) ||
    !name ||
    name.length > 120 ||
    (kind === "variety" && !crop) ||
    r.sourceImport === true
  )
    return "Enter a valid crop master option.";
  if (
    (s[CROP_MASTERS] ?? []).some(
      (v) =>
        v.id === r.id ||
        (firmOf(v) === firmOf(r) &&
          v.kind === kind &&
          text(v.crop).toLowerCase() === crop.toLowerCase() &&
          text(v.name).trim().toLowerCase() === name.toLowerCase()),
    )
  )
    return "Option already exists.";
  return "";
}
export function cropMasterOptions(
  s: Store,
  firm: string,
  kind: CropMasterKind,
  crop: string,
  value: string,
  defaults: string[],
) {
  const prior = (s["crop-intakes"] ?? [])
    .filter((r) => firmOf(r) === firm && active(r))
    .flatMap((r) => {
      const p = intakeOf(r);
      if (!p) return [];
      if (kind === "warehouse") return [p.warehouse];
      if (kind === "season") return [p.season];
      return p.lots
        .filter((l) => kind !== "variety" || l.crop.toLowerCase() === crop.toLowerCase())
        .map((l) =>
          kind === "crop" ? l.crop : l.details[kind as "variety" | "company" | "grade"],
        );
    });
  const saved = (s[CROP_MASTERS] ?? [])
    .filter(
      (r) =>
        firmOf(r) === firm &&
        r.kind === kind &&
        (kind !== "variety" || text(r.crop).toLowerCase() === crop.toLowerCase()),
    )
    .map((r) => text(r.name));
  const unique = new Map<string, string>();
  for (const string of [...defaults, ...prior, ...saved, value]) {
    const v = string.trim();
    if (v && !unique.has(v.toLowerCase())) unique.set(v.toLowerCase(), v);
  }
  return [...unique.values()];
}
