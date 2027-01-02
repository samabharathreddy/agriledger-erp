import {isValidLedgerDate} from "./farmer-ledger-analytics";
import {historicalProfileFieldProblem,mergeHistoricalFarmerMetadata} from "./historical-profile-fields";
import {shopFarmerIdValue} from "./shop-farmer-id";
import { PLANS, planProblem, plannerEvents, firmKey, type PlanKind } from "./collection-planner-model";
import {refreshSharedStockSnapshot,SHARED_STOCK_META} from "./shared-stock";
import {refreshImportedVillages} from "./vyapar-village";
import {reconcileUnusedSourceReceipts} from "./source-receipt-allocation";
import {refreshSourceAccountDebits,reconcileSourceAliasBills,sourceDebitProjectionCurrent,SOURCE_ACCOUNT_DEBITS} from "./vyapar-account-debits";
import {IMPORTED_G_REVIEW,saveImportedGReview} from "./imported-ginvoice-model";
import {postHistoricalSeasonPayment} from "./historical-season";
import {postHistoricalLoan,reverseHistoricalLoan,editHistoricalLoan} from "./historical-loan";
import {postHistoricalWorkingSale,type HistoricalWorkingSaleRequest} from "./historical-working-sale";
import {applyHistoricalStockMovement,historicalStockChangePlan,HISTORICAL_STOCK_OPENINGS,HISTORICAL_STOCK_MOVEMENTS,HISTORICAL_STOCK_ADJUSTMENT,applyHistoricalStockOpening,applyHistoricalStockAdjustment,type HistoricalStockChange} from "./historical-stock";
import {postHistoricalPayment,reverseHistoricalReceipt} from "./historical-payment";
import {applyHistoricalCancellation,type HistoricalCancelRequest} from "./historical-cancel";
import {applyHistoricalBillEdit,type HistoricalBillEditRequest} from "./historical-bill-edit";
import {AUDIT_ARCHIVE,preserveAuditDeletion,saleAuditDetails} from "./audit-history-model";
import { postPurchaseBill, purchasePaymentProblem } from "./purchase-bill-model";
import {applyRateCorrection,reverseRateCorrection,type RateCorrectionRequest} from "./invoice-rate-correction";
import {invoiceRateCorrections,hasActiveRateCorrections} from "./format";
import {postLoanReceipt,loanPostingOf,seasonLoanAllocationProblem} from "./loan-repayment";
import {finalizeReceiptAcknowledgement} from "./receipt-acknowledgement";
import {queueReceiptDelivery,cancelReceiptDelivery} from "./receipt-delivery";
import {collectionAssessmentQuote,type CollectionInterestAssessmentInput} from "./payment-workspace";
import {SHIPMENTS,CROP_MASTERS,shipmentOf,shipmentValuation,shipmentNumber,shipmentProblem,shipmentUpdateProblem,shipmentCancelProblem,shipmentReversalAuditDetails,applyMillReceiptReversal,cropMasterProblem} from "./crop-logistics-model";
import { INTAKES,cropIntakeOf,cropIntakeBalance,cropPayouts,cropIntakeProblem,cropIntakeNumber,cropPayoutUpdateProblem,cropIntakeCancelProblem,cropIntakeEditProblem } from "./crop-intake-model";
import { isPaddyReceipt, paddyOf, paddyReceiptProblem, paddyPayoutProblem } from "./paddy-settlement";
import { pendingBillInterest, openInterestCharges, allocateInterestCharges, interestFirstPlan, interestDueByInvoice, type InterestPaymentLink, type InterestTerms } from "./ledger-interest";
import { isInterestPolicy } from "./interest-policy";
import { eligibleReceiptBills, receiptTargetBills, receiptNumber, receiptLinksBill, paymentModes, receiptAttachments, receiptPossibleRepeat } from "./payment-receipt";
import { farmerProfileProblem, farmerDeleteProblem, farmerPostingProblem, cashAdvanceProblem, cashLentCorrectionProblem, saleFarmerPostingProblem } from "./farmer-safeguards";
import { WORKSPACE_MODE_KEY, WORKSPACE_TAB_KEY, workspaceFlag, workspacePreference, workspaceLocation, type WorkspaceMode } from "./workspace-mode";
import { oldestLedgerBills, usableAdvance, settlementRecovery, receiptReversalProblem, receiptPostingProblem, settlementReversalProblem, invoiceCashReceived, type SettlementAllocation, type PostedReceiptAllocation } from "./farmer-ledger-model";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { readArchive } from "./vyapar-archive-storage";
import { hasCurrentHistoricalDirectPayments,refreshHistoricalDirectPayments } from "./vyapar-direct-payments";
import { buildBulkTestData, overlayBulkTestData,hasCurrentHistoricalPaymentProjection,refreshHistoricalPaymentProjection,markPaymentSourceUnavailable,isHistoricalPaymentIn } from "./vyapar-test-data";
import { BULK_WORKSPACE_POINTER,NEW_WORKSPACE_COPY_POINTER,isNewWorkspaceCopyKey,createNewWorkspaceCopy,readBulkStore, writeBulkStore,writeBulkChanges } from "./vyapar-bulk-store";
import { dueOf, linesOf, money, nextNumber, num, seasonOf, stamp, text, todayIso, totalsOf, uid, whatsappBillText, whatsappEventText, whatsappLink } from "./format";
import { MODULES } from "./modules";
import {installInterestDemoPack} from "./interest-demo-pack";
import { DEMO_COUNTER_OPENINGS } from "./sale-search";
import type { Row, Store } from "./types";
import { prepareSalesReturn, returnInvoice, returnStockErrors, historicalReturnReversalProblem, roundMoney, linkedReturns, returnFirmKey } from "./return-plan";

/** Change only profile metadata in the local archive working copy. */
export function editHistoricalFarmerProfile(current:Store,row:Row):Store{
  const before=(current.customers??[]).find(c=>c.id===row.id&&returnFirmKey(c)===returnFirmKey(row));
  if(!before||before.sourceImport!==true)return current;
  if(historicalProfileFieldProblem(row))return current;
  const id=shopFarmerIdValue(row.shopFarmerId);if(id&&(current.customers??[]).some(c=>c.id!==row.id&&returnFirmKey(c)===returnFirmKey(row)&&shopFarmerIdValue(c.shopFarmerId).toLowerCase()===id.toLowerCase()))return current;
  const profile=mergeHistoricalFarmerMetadata(before,row);
  const changed=Object.keys(profile).some(k=>profile[k]!==before[k]);
  if(!changed)return current;
  return {...current,customers:(current.customers??[]).map(existing=>existing===before?withHistory(profile,"Historical farmer profile edited",personOf(current),diffDetails(before,profile)):existing)};
}

/** Bump the suffix when the shape of saved data changes, so old data is not misread. */
const STORAGE_KEY = "agriledger-data-v5";

const seedStore = (): Store => ({
  ...Object.fromEntries(MODULES.filter((m) => m.seed).map((m) => [m.id, m.seed!.map((row) => ({ ...row }))])),
  // Persist opening counters as non-financial settings, scoped by firm and season.
  "sale-number-openings": DEMO_COUNTER_OPENINGS.map(row=>({...row})),
});

/** A new local firm gets its own empty legal/bank/print profile, never another firm's identity. */
export function ensureFirmProfiles(store:Store):Store{
 const existing=store.shop??[];
 const additions=(store.firms??[]).filter(f=>text(f.id)!=="main"&&!existing.some(shop=>returnFirmKey(shop)===f.id)).map(f=>({
   id:`shop-${f.id}`,firmId:f.id,shopName:text(f.shopName)||"New firm",logo:text(f.logo),splitInvoices:true,invoiceSize:"A5",printDesign:"Design 1 - Classic",whatsappEnabled:true,whatsappMode:"Ask every time",
 }));
 return settlementRecovery(additions.length?{...store,shop:[...existing,...additions]}:store);
}

/** Provision the firm and its own profile in one store update; no copied bank/GST or existing firm changes. */
export function createLocalFirm(store:Store,input:Row):Store{
 const id=text(input.id),shopName=text(input.shopName).trim();
 if(!id||id==="main"||!shopName||(store.firms??[]).some(f=>f.id===id)||(store.shop??[]).some(r=>text(r.shopName).trim().toLowerCase()===shopName.toLowerCase()))return store;
 const firm={id,shopName,logo:text(input.logo)};
 const next=ensureFirmProfiles({...store,firms:[firm,...(store.firms??[])]});
 const allowed=["owner","phone","email","address","town","district","state","pin","gstin","gstLegalName","gstAddress","fertilizerLicence","insecticideLicence","seedLicence","bankName","bankBranch","accountName","accountNo","ifsc","upiId","bankQr","logo","signature","invoiceSize","invoicePrefix"];
 const profile=Object.fromEntries(allowed.filter(key=>typeof input[key]==="string"&&text(input[key]).trim()).map(key=>[key,text(input[key]).trim()]));
 return {...next,shop:(next.shop??[]).map(r=>r.firmId===id?{...r,...profile}:r)};
}

export interface HistoryEntry {
  at: string;
  what: string;
  /** Who made the change (signed-in staff, else the shop owner). */
  by?: string;
  /** Field-by-field changes: farmer name, amount, products, qty, money. */
  details?: string[];
}

/** The person making changes now: signed-in staff from the switcher, else owner. */
const personOf = (store?: Store): string => {
  try {
    const id = window.localStorage.getItem("agriledger-user");
    const user = (store?.users ?? []).find((u) => u.id === id);
    if (user) return text(user.name);
  } catch { /* storage blocked */ }
  const owner = (store?.users ?? []).find((u) => u.role === "Owner");
  return text(owner?.name) || text((store?.shop ?? [])[0]?.owner) || "Owner";
};

/** Adds one line to a record's history. History is what "View history" shows. */
const withHistory = (row: Row, what: string, by?: string, details?: string[]): Row => ({
  ...row,
  history: [...(Array.isArray(row.history) ? (row.history as HistoryEntry[]) : []),
    { at: stamp(), what, ...(by ? { by } : {}), ...(details?.length ? { details } : {}) }],
});

/**
 * WhatsApp queue: every farmer-facing change (bill save/edit/cancel/delete,
 * return, payment/collect, estimate, advance, settlement) queues one message
 * with the full bill details. Today it opens on WhatsApp for Send; when the
 * WhatsApp API is connected later, the same queue sends automatically.
 */
const WA_EVENTS: Record<string, string> = {
  "sales-invoices": "Bill",
  "sales-returns": "Sales return",
  receipts: "Payment received",
  estimates: "Estimate",
  "cash-advances": "Cash lent",
  settlements: "Season settlement",
};
const queueWhatsApp = (store: Store, moduleId: string, event: string, row: Row): Store => {
  if(moduleId==="receipts")return event.includes("saved")?queueReceiptDelivery(store,row):store;
  const firm=returnFirmKey(row);
  const shop = (store.shop ?? []).find(s=>returnFirmKey(s)===firm) ?? (store.firms??[]).find(f=>f.id===firm);
  if (shop?.whatsappEnabled === false || !WA_EVENTS[moduleId] || !row.customer) return store;
  const customer = (store.customers ?? []).find((c) => c.name === row.customer && returnFirmKey(c)===firm);
  const phone = text(row.phone) || text(customer?.phone);
  const shopName = text(shop?.shopName);
  const message = moduleId === "sales-invoices"
    ? whatsappBillText(row, shopName, event)
    : whatsappEventText(event, row, shopName);
  const entry: Row = {
    id: uid(), firmId:firm, event, customer: row.customer, phone, refNo: text(row.no),
    date: todayIso(), at: stamp(), message,
    link: phone ? whatsappLink(phone, message) : "",
    status: !phone ? "No phone number" : shop?.whatsappMode === "API (later)" ? "Pending API" : "Ready to send",
  };
  return { ...store, "whatsapp-queue": [entry, ...(store["whatsapp-queue"] ?? [])] };
};

const inr = (value: unknown) => `₹ ${num(value).toLocaleString("en-IN")}`;

/** Every meaningful change between two versions of a bill, for View History. */
const diffDetails = (before: Row, after: Row): string[] => {
  const details: string[] = [];
  const fields: [string, string][] = [
    ["customer", "Farmer"], ["supplier", "Supplier"], ["name", "Name"], ["date", "Date"],
    ["status", "Status"], ["payMode", "Payment"], ["saleType", "Sale type"], ["notes", "Notes"], ["biller","Sales person"], ["phone","Mobile"], ["altPhone","Alternate mobile"], ["email","Email"], ["village","Village"], ["mandal","Mandal"], ["district","District"], ["state","State"], ["pin","PIN"], ["address","Address"], ["crops","Crops"], ["no","Bill number"],
  ];
  fields.forEach(([key, label]) => {
    if (text(before[key]) !== text(after[key])) details.push(`${label}: ${text(before[key]) || "—"} → ${text(after[key]) || "—"}`);
  });
  (["paid", "discount", "freight"] as const).forEach((key) => {
    if (num(before[key]) !== num(after[key])) details.push(`${key === "paid" ? "Paid amount" : key}: ${inr(before[key])} → ${inr(after[key])}`);
  });
  const oldTotal = totalsOf(before).total, newTotal = totalsOf(after).total;
  if (oldTotal !== newTotal) details.push(`Bill amount: ${inr(oldTotal)} → ${inr(newTotal)}`);
  const keyOf = (l: { product: string; batch?: string }) => `${l.product}|${l.batch ?? ""}`;
  const oldLines = new Map(linesOf(before).map((l) => [keyOf(l), l]));
  const newLines = new Map(linesOf(after).map((l) => [keyOf(l), l]));
  newLines.forEach((line, key) => {
    const old = oldLines.get(key);
    if (!old) details.push(`Product added: ${line.product}${line.batch ? ` (batch ${line.batch})` : ""} · qty ${num(line.qty)} · ${inr(num(line.qty) * num(line.rate))}`);
    else {
      if (num(old.qty) !== num(line.qty)) details.push(`Qty changed: ${line.product} ${num(old.qty)} → ${num(line.qty)}`);
      if (num(old.rate) !== num(line.rate)) details.push(`Price/Unit changed: ${line.product} ${inr(old.rate)} → ${inr(line.rate)}`);
    }
  });
  oldLines.forEach((line, key) => {
    if (!newLines.has(key)) details.push(`Product removed: ${line.product} · qty ${num(line.qty)} · ${inr(num(line.qty) * num(line.rate))}`);
  });
  return details;
};

const adjustStock = (store: Store, product: string, delta: number, firm = "main"): Store => ({
  ...store,
  products: (store.products ?? []).map((row) =>
    row.name === product && returnFirmKey(row)===firm ? { ...row, stock: Math.max(0, num(row.stock) + delta) } : row,
  ),
});

const adjustBatch = (store: Store, product: string, batchNo: string, delta: number, firm = "main"): Store => ({
  ...store,
  batches: (store.batches ?? []).map((row) =>
    row.product === product && row.batchNo === batchNo && returnFirmKey(row)===firm
      ? { ...row, qty: Math.max(0, num(row.qty) + delta) }
      : row,
  ),
});

/* Customer balance may go negative: that is Advance (Cr), auto-adjusted in the next bill. */
const adjustBalance = (store: Store, module: "customers" | "suppliers", name: string, delta: number, firm = "main"): Store => ({
  ...store,
  [module]: (store[module] ?? []).map((row) =>
    row.name === name && returnFirmKey(row)===firm ? { ...row, balance: module === "customers" ? roundMoney(num(row.balance) + delta) : Math.max(0, roundMoney(num(row.balance) + delta)) } : row,
  ),
});

/** Marks money against a bill: raises its "paid" figure and moves its status along. */
const settleBill = (store: Store, module: string, no: unknown, amount: number, paidWord: string, firm = "main", customer?:string): Store => ({
  ...store,
  [module]: (store[module] ?? []).map((row) => {
    if (!no || row.no !== no || row.status === "Cancelled" || returnFirmKey(row)!==firm || (customer&&row.customer!==customer)) return row;
    const total = Math.max(0,totalsOf(row).total - num(row.returnedAmount));
    const paid = roundMoney(Math.max(num(row.paid),Math.min(total, num(row.paid) + amount)));
    return withHistory({ ...row, paid, status: paid >= total ? "Paid" : "Partial" }, `${paidWord} ₹ ${amount.toLocaleString("en-IN")}`, personOf(store), [`Paid: ${inr(row.paid)} → ${inr(paid)}`, `Balance due: ${inr(Math.max(0, total - paid))}`]);
  }),
});

/** Spreads money over a customer's unpaid bills, oldest bill first. */
const allocate = (store: Store, customer: string, amount: number, word: string, firm = "main", selectedBillIds?: readonly string[]): Store => {
  let left = roundMoney(amount);
  const order=oldestLedgerBills(eligibleReceiptBills(store,customer,firm)).filter(r=>!selectedBillIds||selectedBillIds.includes(r.id));
  const share = new Map<string, number>();
  order.forEach((row) => {
    if (left <= 0) return;
    const take = roundMoney(Math.min(left, Math.max(0,totalsOf(row).total - num(row.paid) - num(row.returnedAmount))));
    share.set(row.id, take);
    left = roundMoney(left-take);
  });
  if (share.size === 0) return store;
  return {
    ...store,
    "sales-invoices": (store["sales-invoices"] ?? []).map((row) => {
      const take = returnFirmKey(row)===firm&&row.customer===customer?share.get(row.id):undefined;
      if (!take) return row;
      const total = roundMoney(Math.max(0,totalsOf(row).total - num(row.returnedAmount)));
      const paid = roundMoney(num(row.paid) + take);
      return withHistory({ ...row, paid, ...(word==="Discount allowed"?{settlementDiscount:roundMoney(num(row.settlementDiscount)+take)}:word==="Written off"?{settlementWriteOff:roundMoney(num(row.settlementWriteOff)+take)}:{}), status: paid >= total ? "Paid" : "Partial" }, `${word} ₹ ${take.toLocaleString("en-IN")}`, personOf(store), [`Paid: ${inr(row.paid)} → ${inr(paid)}`]);
    }),
  };
};

function recordReceiptPosting(before:Store,after:Store,r:Row,additionalDue=0,assessment?:Row,newInterestLinks?:InterestPaymentLink[],selected=false):Store{
  const firm=returnFirmKey(r);
  const priorBills=new Map((before["sales-invoices"]??[]).filter(b=>returnFirmKey(b)===firm&&b.customer===r.customer).map(b=>[b.id,b]));
  const postedAllocations:PostedReceiptAllocation[]=(after["sales-invoices"]??[]).filter(b=>b.customer===r.customer&&returnFirmKey(b)===firm).flatMap(b=>{
    const old=priorBills.get(b.id);
    const amount=roundMoney(num(b.paid)-num(old?.paid));
    return amount>0?[{invoiceId:b.id,no:text(b.no),amount}]:[];
  });
  const applied=roundMoney(postedAllocations.reduce((v,a)=>v+a.amount,0));
  const prior=roundMoney(num((before.customers??[]).find(c=>c.name===r.customer&&returnFirmKey(c)===firm)?.balance)+additionalDue);
  const other=roundMoney(Math.min(Math.max(0,num(r.amount)-applied),Math.max(0,prior-applied)));
  const unappliedAdvance=roundMoney(Math.max(0,num(r.amount)-applied-other));
  const charges=openInterestCharges([...(before.settlements??[]),...(assessment?[assessment]:[])],before.receipts??[],r.customer,firm);
  const postedInterestAllocations=newInterestLinks??allocateInterestCharges(charges,other);
  const otherRemaining=roundMoney(other-postedInterestAllocations.reduce((n,a)=>n+a.amount,0));
  return {...after,receipts:(after.receipts??[]).map(q=>q.id===r.id&&returnFirmKey(q)===firm?{...q,postedAllocations,postedInterestAllocations,unappliedAdvance,balanceBefore:roundMoney(prior-additionalDue),assessmentInterest:roundMoney(additionalDue),totalDueBefore:prior,balanceAfter:roundMoney(num((after.customers??[]).find(c=>c.name===r.customer&&returnFirmKey(c)===firm)?.balance)),principalPaid:applied,interestDueBefore:roundMoney(charges.reduce((n,a)=>n+a.due,0)),interestDueAfter:roundMoney(charges.reduce((n,a)=>n+a.due,0)-postedInterestAllocations.reduce((n,a)=>n+a.amount,0)),interestPaid:roundMoney(postedInterestAllocations.reduce((n,a)=>n+a.amount,0)),otherDuePaid:otherRemaining,ledgerAllocation:[...postedAllocations.map(a=>({no:a.no,amount:a.amount})),...postedInterestAllocations.map(a=>({no:`Interest · ${a.no}`,amount:a.amount})),...(otherRemaining?[{no:"Opening / other due",amount:otherRemaining}]:[]),...(unappliedAdvance?[{no:"Advance (Cr)",amount:unappliedAdvance}]:[])]}:q)};
}
/** One atomic posting: new interest assessment + receipt, never another sale.
 * All selected interest is cleared first, then principal oldest-first. */
export function applyCollectionInterestReceipt(current:Store,row:Row):Store{
  const firm=returnFirmKey(row),name=text(row.customer),date=text(row.date),amount=num(row.amount);
  const raw=row.collectionInterestEntries;
  if(!isValidLedgerDate(date)||date>todayIso()||receiptPossibleRepeat(current,row)&&row.receiptRepeatConfirmed!==true||row.sourceImport===true||(row.loanId!==undefined||row.loanPosting!==undefined)||farmerPostingProblem(current,name,firm)||!Array.isArray(raw)||!raw.length||!Number.isFinite(amount)||amount<=0||Math.abs(amount*100-Math.round(amount*100))>.00001||[...(current.receipts??[]),...(current["receipt-reversals"]??[])].some(r=>r.id===row.id))return current;
  const party=(current.customers??[]).find(c=>c.name===name&&returnFirmKey(c)===firm);
  if(!party||party.sourceImport===true)return current;
  const balance=num(party.balance),bills=receiptTargetBills(current,name,firm).filter(b=>b.status!=="Reversed"&&text(b.date)<=date);
  const ids=Array.isArray(row.scopedBillIds)?row.scopedBillIds as string[]:row.againstInvoiceId?[text(row.againstInvoiceId)]:undefined;
  if(ids&&(!ids.length||new Set(ids).size!==ids.length||ids.some(id=>!bills.some(b=>b.id===id))))return current;
  const priorCharges=openInterestCharges(current.settlements??[],current.receipts??[],name,firm),oldInterest=interestDueByInvoice(priorCharges);
  const source=bills.filter(b=>!ids||ids.includes(b.id)),principalCap=roundMoney(ids?Math.min(Math.max(0,balance),source.reduce((n,b)=>n+dueOf(b)+(oldInterest.get(b.id)??0),0)):Math.max(0,balance));
  if(principalCap<=0)return current;
  const assessed=[] as {id:string;no:string;date:string;due:number;interest:number;mode:string;value:string;basis:string}[];
  const seen=new Set<string>();
  for(const item of raw as CollectionInterestAssessmentInput[]){
    if(!item||typeof item.invoiceId!=="string"||typeof item.value!=="string"||!Number.isFinite(item.due)||!Number.isFinite(item.amount)||seen.has(item.invoiceId))return current;
    seen.add(item.invoiceId);
    const bill=source.find(b=>b.id===item.invoiceId);
    if(!bill)return current;
    const q=collectionAssessmentQuote(bill,item,date,party,current.receipts??[],current.settlements??[],(current.products??[]).filter(p=>returnFirmKey(p)===firm));
    if(!q.verified||Math.abs(q.row.due-item.due)>.005||Math.abs(q.quote.amount!-item.amount)>.005)return current;
    assessed.push({id:bill.id,no:text(bill.no),date:text(bill.date),due:q.row.due,interest:q.quote.amount!,mode:item.mode,value:item.value,basis:q.quote.label});
  }
  const interest=roundMoney(assessed.reduce((n,a)=>n+a.interest,0)),total=roundMoney(principalCap+interest);
  if(interest<=0||amount>total+.005)return current;
  const settlementId=uid(),season=seasonOf(date),settlementNo=nextNumber([...(current.settlements??[]),...(current["settlement-reversals"]??[])].filter(r=>returnFirmKey(r)===firm),"no","ST");
  const assessment:Row={id:settlementId,firmId:firm,customer:name,date,interest,interestBillBreakdown:assessed};
  const charges=openInterestCharges([...(current.settlements??[]),assessment],current.receipts??[],name,firm).filter(c=>!ids||ids.includes(c.invoiceId));
  const tender=interestFirstPlan(charges,amount,bills),principal=tender.principalTender;
  const baseTender=roundMoney(amount-tender.links.filter(a=>a.settlementId===settlementId).reduce((n,a)=>n+a.amount,0));
  // A crop voucher offsets its FULL non-cash amount (including newly assessed
  // interest). Revalidate the supplied snapshot against the verified temporary
  // assessment and augmented account, not a reduced synthetic cash tender.
  const crop=isPaddyReceipt(row);
  if(crop){
    if(row.acknowledgementDraft)return current;
    const validationStore:Store={...current,customers:(current.customers??[]).map(c=>c.id===party.id?{...c,balance:roundMoney(balance+interest)}:c),settlements:[assessment,...(current.settlements??[])]};
    if(receiptPostingProblem(validationStore,row))return current;
  }else if(baseTender>principalCap+.005||receiptPostingProblem(current,{...row,amount:baseTender},true)||!paymentModes.includes(text(row.mode)))return current;
  const receipt:Row={...row,no:receiptNumber(current,firm),attachments:receiptAttachments(row.attachments),notes:`Season settlement ${settlementNo}, ${season} · Collection interest${text(row.notes)?" · "+text(row.notes):""}`};
  let next=adjustBalance(current,"customers",name,roundMoney(interest-amount),firm);
  next={...next,receipts:[receipt,...(next.receipts??[])]};
  next=allocate(next,name,principal,"Payment received",firm,ids);
  const links=tender.links;
  next=recordReceiptPosting(current,next,receipt,interest,assessment,links,!!ids);
  const savedReceipt=(next.receipts??[]).find(r=>r.id===receipt.id)!;
  const posted=finalizeReceiptAcknowledgement(next,savedReceipt,row.acknowledgementDraft);
  if(!posted)return current;
  next={...next,receipts:(next.receipts??[]).map(r=>r.id===posted.id?posted:r)};
  const allocations=((posted.postedAllocations??[]) as PostedReceiptAllocation[]).map(a=>({invoiceId:a.invoiceId,cash:a.amount,discount:0,writeOff:0}));
  const carried=roundMoney(balance+interest-amount);
  const settlement:Row={...assessment,postedAt:stamp(),no:settlementNo,season,receiptId:receipt.id,postedAllocations:allocations,priorPromiseDate:text(party.promiseDate),priorLastSettled:text(party.lastSettled),dueBefore:balance,received:amount,mode:row.mode,discount:0,writtenOff:0,carried,promiseDate:text(party.promiseDate),notes:"Interest assessment at collection · original bill principal preserved"+(isPaddyReceipt(row)?" · crop value adjusted, no cash received":"")};
  return queueReceiptDelivery({...next,settlements:[settlement,...(next.settlements??[])]},posted);
}

export function reversePostedReceipt(store:Store,id:string):Store{
  const receipt=(store.receipts??[]).find(r=>r.id===id);
  if(!receipt||receiptReversalProblem(store,receipt))return store;
  const allocations=receipt.postedAllocations as PostedReceiptAllocation[];
  const firm=returnFirmKey(receipt);
  let next=adjustBalance(store,"customers",text(receipt.customer),roundMoney(num(receipt.amount)-(loanPostingOf(receipt)?.newInterest??0)),firm);
  next={...next,"sales-invoices":(next["sales-invoices"]??[]).map(b=>{
    const take=returnFirmKey(b)===firm?allocations.find(a=>a.invoiceId===b.id)?.amount??0:0;if(!take)return b;
    const paid=roundMoney(Math.max(0,num(b.paid)-take)),total=Math.max(0,totalsOf(b).total-num(b.returnedAmount));
    return withHistory({...b,paid,...(text(receipt.notes)==="Received at billing"?{cashAtBilling:roundMoney(Math.max(0,num(b.cashAtBilling)-take))}:{}),status:paid>=total?"Paid":paid>0?"Partial":"Credit"},`Receipt ${text(receipt.no)} reversed`,personOf(store));
  }),receipts:(next.receipts??[]).filter(r=>r.id!==id),"receipt-reversals":[{...receipt,reversedAt:stamp(),reversedBy:personOf(store),status:"Reversed"},...(next["receipt-reversals"]??[])]};
  return cancelReceiptDelivery(next,receipt);
}

/** Everything typed on the season settlement form. */
export interface SettlementInput {
  firmId?:string;
  no: string;
  date: string;
  season: string;
  customer: string;
  interest: number;
  interestTerms?:InterestTerms;
  interestBillBreakdown?:{id:string;interest:number;due:number}[];
  received: number;
  mode: string;
  discount: number;
  /** True writes the unpaid remainder off; false carries it to the next season. */
  writeOff: boolean;
  promiseDate: string;
  notes: string;
}

export function applySeasonSettlement(current:Store,input:SettlementInput):Store {
      const name = input.customer,firm=text(input.firmId)||"main";
      if(farmerPostingProblem(current,name,firm))return current;
      const dueBefore = num((current.customers ?? []).find((row) => row.name === name && returnFirmKey(row)===firm)?.balance);
      if((current.settlements??[]).some(r=>r.no===input.no&&returnFirmKey(r)===firm)||dueBefore<=0 || !Number.isFinite(input.interest)||input.interest<0||!Number.isFinite(input.received)||input.received<0||!Number.isFinite(input.discount)||input.discount<0)return current;
      let verifiedInterest:ReturnType<typeof pendingBillInterest>|undefined;
      if(input.interestTerms){
        if(!isInterestPolicy(input.interestTerms.policy)||input.interestTerms.end!==input.date||input.interestTerms.season!==input.season)return current;
        const party=(current.customers??[]).find(c=>c.name===name&&returnFirmKey(c)===firm)!;
        verifiedInterest=pendingBillInterest(current["sales-invoices"]??[],current.receipts??[],current.settlements??[],input.interestTerms,input.date,party,(current.products??[]).filter(p=>returnFirmKey(p)===firm));
        const expected=verifiedInterest.rows.filter(r=>r.eligible).map(({id,interest,due})=>({id,interest,due})).sort((a,b)=>a.id.localeCompare(b.id));
        const quoted=(input.interestBillBreakdown??[]).map(({id,interest,due})=>({id,interest,due})).sort((a,b)=>a.id.localeCompare(b.id));
        if(verifiedInterest.problem||roundMoney(verifiedInterest.interest)!==roundMoney(input.interest)||JSON.stringify(expected)!==JSON.stringify(quoted))return current;
      }
      if(seasonLoanAllocationProblem(current,{...input,firmId:firm,verifiedBillInterest:!!verifiedInterest}))return current;
      const owed = roundMoney(dueBefore + input.interest);
      const received = Math.min(owed, input.received);
      const discount = Math.min(owed - received, input.discount);
      const remaining = Math.max(0, owed - received - discount);
      const writtenOff = input.writeOff ? remaining : 0;
      const carried = remaining - writtenOff;

      const priorCustomer=(current.customers??[]).find(c=>c.name===name&&returnFirmKey(c)===firm)!;
      const receiptId=received>0?uid():"";
      const settlementId=uid();
      const assessment:Row|undefined=verifiedInterest?{id:settlementId,customer:name,firmId:firm,date:input.date,interestBillBreakdown:verifiedInterest.rows.filter(r=>r.eligible)}:undefined;
      const interestOpen=openInterestCharges([...(current.settlements??[]),...(assessment?[assessment]:[])],current.receipts??[],name,firm).reduce((n,c)=>n+c.due,0);
      const principalDue=eligibleReceiptBills(current,name,firm).reduce((n,b)=>n+Math.max(0,totalsOf(b).total-num(b.paid)-num(b.returnedAmount)),0);
      if(interestOpen>0&&discount+writtenOff>Math.max(0,roundMoney(principalDue-received)))return current;
      let next = adjustBalance(current, "customers", name, input.interest - received - discount - writtenOff,firm);
      if (received > 0) {
        const receipts = next.receipts ?? [];
        next = {
          ...next,
          receipts: [
            { id: receiptId, postedAt:stamp(), firmId:firm, no: nextNumber([...receipts,...(next["receipt-reversals"]??[])].filter(r=>returnFirmKey(r)===firm),"no","RC"), date: input.date, customer: name, amount: received, mode: input.mode, reference: "", againstInvoice: "", notes: `Season settlement ${input.no}, ${input.season}` },
            ...receipts,
          ],
        };
        next = allocate(next, name, received, "Payment received",firm);
        next=recordReceiptPosting(current,next,(next.receipts??[]).find(r=>r.id===receiptId)!,input.interest,assessment);
      }
      if (discount > 0) next = allocate(next, name, discount, "Discount allowed",firm);
      if (writtenOff > 0) next = allocate(next, name, writtenOff, "Written off",firm);
      const postedAllocations:SettlementAllocation[]=(next["sales-invoices"]??[]).filter(r=>r.customer===name&&returnFirmKey(r)===firm).flatMap(r=>{
        const prior=(current["sales-invoices"]??[]).find(b=>b.id===r.id&&returnFirmKey(b)===firm);
        const cash=roundMoney(invoiceCashReceived(r)-(prior?invoiceCashReceived(prior):0)),disc=roundMoney(num(r.settlementDiscount)-num(prior?.settlementDiscount)),writeOff=roundMoney(num(r.settlementWriteOff)-num(prior?.settlementWriteOff));
        return cash||disc||writeOff?[{invoiceId:r.id,cash,discount:disc,writeOff}]:[];
      });
      const settled: Row = { id: uid(), firmId:firm, no: input.no, date: input.date, customer: name, amount: received, mode: input.mode, notes: `Season ${input.season}` };
      return queueWhatsApp({
        ...next,
        customers: (next.customers ?? []).map((row) =>
          row.name === name && returnFirmKey(row)===firm
            ? withHistory({ ...row, promiseDate: carried > 0 ? input.promiseDate : "", lastSettled: input.date }, `Season settled (${input.season}): received ₹ ${received.toLocaleString("en-IN")}, carried forward ₹ ${carried.toLocaleString("en-IN")}`)
            : row,
        ),
        settlements: [
          { id: settlementId,postedAt:stamp(), firmId:firm, no: input.no, date: input.date, season: input.season, customer: name, receiptId,postedAllocations,priorPromiseDate:text(priorCustomer.promiseDate),priorLastSettled:text(priorCustomer.lastSettled),dueBefore, interest: input.interest, ...(verifiedInterest?{interestTerms:input.interestTerms,interestBillBreakdown:verifiedInterest.rows.filter(r=>r.eligible)}:{}), received, mode: input.mode, discount, writtenOff, carried, promiseDate: carried > 0 ? input.promiseDate : "", notes: input.notes },
          ...(next.settlements ?? []),
        ],
      }, "settlements", "Season settlement", settled);

}

export function reversePostedSettlement(store:Store,id:string):Store{
  const row=(store.settlements??[]).find(r=>r.id===id);
  if(!row||settlementReversalProblem(store,row))return store;
  const firm=returnFirmKey(row);
  const allocations=row.postedAllocations as SettlementAllocation[];
  let next=adjustBalance(store,"customers",text(row.customer),num(row.received)+num(row.discount)+num(row.writtenOff)-num(row.interest),firm);
  const receipt=(next.receipts??[]).find(r=>r.id===row.receiptId&&returnFirmKey(r)===firm);
  const reversed={...next,
    customers:(next.customers??[]).map(c=>c.name===row.customer&&returnFirmKey(c)===firm?withHistory({...c,promiseDate:row.priorPromiseDate,lastSettled:row.priorLastSettled},`Settlement ${text(row.no)} reversed`,personOf(store)):c),
    "sales-invoices":(next["sales-invoices"]??[]).map(b=>{
      const a=returnFirmKey(b)===firm?allocations.find(r=>r.invoiceId===b.id):undefined;
      if(!a)return b;const paid=roundMoney(num(b.paid)-a.cash-a.discount-a.writeOff),total=Math.max(0,totalsOf(b).total-num(b.returnedAmount));
      return withHistory({...b,paid,settlementDiscount:roundMoney(num(b.settlementDiscount)-a.discount),settlementWriteOff:roundMoney(num(b.settlementWriteOff)-a.writeOff),status:paid>=total?"Paid":paid>0?"Partial":"Credit"},`Settlement ${text(row.no)} reversed`,personOf(store));
    }),
    receipts:(next.receipts??[]).filter(r=>r.id!==receipt?.id),
    "receipt-reversals":receipt?[{...receipt,status:"Reversed",reversedAt:stamp(),reversedBy:personOf(store)},...(next["receipt-reversals"]??[])]:next["receipt-reversals"]??[],
    settlements:(next.settlements??[]).filter(r=>r.id!==id),
    "settlement-reversals":[{...row,status:"Reversed",reversedAt:stamp(),reversedBy:personOf(store)},...(next["settlement-reversals"]??[])]
  };
  return receipt?cancelReceiptDelivery(reversed,receipt):reversed;
}

/**
 * What else changes when a NEW record is saved. Editing an old record does not
 * re-run these, so stock and balances are never counted twice.
 */
export const applyEffects = (input: Store, moduleId: string, row: Row): Store => {
  let store = input;
  const firm=returnFirmKey(row);
  const lines = linesOf(row);
  const total = totalsOf(row).total;

  switch (moduleId) {
    case "sales-invoices": {
      lines.forEach((line) => {
        store = adjustStock(store, line.product, -num(line.qty), firm);
        store = adjustBatch(store, line.product, line.batch, -num(line.qty), firm);
      });
      const paid = Math.max(0,Math.min(row.cashAtBilling===undefined?num(row.paid):num(row.cashAtBilling),total));
      const previous=num((store.customers??[]).find(c=>c.name===row.customer&&returnFirmKey(c)===firm)?.balance);
      const advanceApplied=row.customer==="Walk-in customer"?0:usableAdvance(previous,total,paid);
      const settled=roundMoney(paid+advanceApplied);
      store=adjustBalance(store,"customers",text(row.customer),total-paid,firm);
      store={...store,"sales-invoices":(store["sales-invoices"]??[]).map(b=>b.id===row.id&&returnFirmKey(b)===firm?{...b,paid:settled,advanceApplied,cashAtBilling:paid,accountingVersion:1,previousBalance:previous,status:settled>=total?"Paid":settled>0?"Partial":"Credit"}:b)};
      if (paid > 0) {
        const receipts = store.receipts ?? [];
        store = {
          ...store,
          receipts: [
            {
              id: uid(), firmId:firm,
              no: nextNumber([...receipts,...(store["receipt-reversals"]??[])].filter(r=>returnFirmKey(r)===firm), "no", "RC"),
              postedAt:stamp(),postedAllocations:[{invoiceId:row.id,no:text(row.no),amount:paid}],unappliedAdvance:0,ledgerAllocation:[{no:text(row.no),amount:paid}],
              date: text(row.date) || todayIso(),
              customer: row.customer,
              amount: paid,
              mode: row.payMode === "Credit" ? "Cash" : row.payMode,
              reference: "",
              againstInvoice: row.no,
              notes: "Received at billing",
            },
            ...receipts,
          ],
        };
      }
      // A sale made from an estimate closes that estimate.
      if (row.fromEstimate) {
        store = {
          ...store,
          estimates: (store.estimates ?? []).map((estimate) =>
            estimate.no === row.fromEstimate && returnFirmKey(estimate)===firm ? withHistory({ ...estimate, status: "Converted" }, `Converted to invoice ${text(row.no)}`) : estimate,
          ),
        };
      }
      return store;
    }
    case "sales-returns": {
      return applyReturn(store, row);
    }
    case "goods-receipts": {
      const batches = [...(store.batches ?? [])];
      lines.forEach((line) => {
        store = adjustStock(store, line.product, num(line.qty), firm);
        if (line.batch) {
          const product = (store.products ?? []).find((p) => p.name === line.product && returnFirmKey(p)===firm);
          batches.unshift({
            id: uid(), firmId:firm,
            product: line.product,
            batchNo: line.batch,
            mfgDate: "",
            expiryDate: line.expiry ?? "",
            qty: num(line.qty),
            purchaseRate: num(line.rate),
            mrp: num(product?.mrp),
            supplier: row.supplier,
            rack: text(product?.rack),
          });
        }
      });
      store = { ...store, batches };
      // Receiving against an order moves the order along.
      if (row.poNo) {
        store = {
          ...store,
          "purchase-orders": (store["purchase-orders"] ?? []).map((order) =>
            order.no === row.poNo && returnFirmKey(order)===firm && order.status !== "Received"
              ? withHistory({ ...order, status: row.status === "Shortage reported" ? "Partly received" : "Received" }, `Goods received on ${text(row.no)}`)
              : order,
          ),
        };
      }
      return store;
    }
    case "purchase-bills":
      return adjustBalance(store, "suppliers", text(row.supplier), total - num(row.paid), firm);
    case "purchase-returns": {
      lines.forEach((line) => {
        store = adjustStock(store, line.product, -num(line.qty), firm);
        store = adjustBatch(store, line.product, line.batch, -num(line.qty), firm);
      });
      return adjustBalance(store, "suppliers", text(row.supplier), -total, firm);
    }
    case "stock-adjustments": {
      const delta = row.type === "Excess found in count" ? num(row.qty) : -num(row.qty);
      store = adjustStock(store, text(row.product), delta, firm);
      return adjustBatch(store, text(row.product), text(row.batch), delta, firm);
    }
    case "receipts": {
      if(row.sourceImport===true||paddyReceiptProblem(store,row)||((row.scopedBillIds!==undefined||isPaddyReceipt(row))&&receiptPostingProblem(store,row)))return store;
      const before=store;
      const targets=receiptTargetBills(before,row.customer,firm);
      const target=row.againstInvoice?targets.find(b=>b.no===row.againstInvoice&&(!row.againstInvoiceId||row.againstInvoiceId===b.id)):undefined;
      const selected=Array.isArray(row.scopedBillIds)?row.scopedBillIds as string[]:target?[target.id]:undefined;
      const charges=openInterestCharges(before.settlements??[],before.receipts??[],row.customer,firm).filter(c=>!selected||selected.includes(c.invoiceId));
      const plan=interestFirstPlan(charges,num(row.amount),targets);
      const tender=plan?.principalTender??num(row.amount);
      store=adjustBalance(store,"customers",text(row.customer),-num(row.amount),firm);
      if(row.againstInvoice){
        const matches=eligibleReceiptBills(store,row.customer,firm).filter(r=>row.againstInvoiceId?r.id===row.againstInvoiceId&&r.no===row.againstInvoice:r.no===row.againstInvoice);
        const invoice=matches.length===1?matches[0]:undefined;
        const applied=invoice?Math.min(tender,Math.max(0,totalsOf(invoice).total-num(invoice.paid)-num(invoice.returnedAmount))):0;
        if(applied>0&&invoice)store={...store,"sales-invoices":(store["sales-invoices"]??[]).map(b=>b.id===invoice.id&&returnFirmKey(b)===firm?withHistory({...b,paid:roundMoney(num(b.paid)+applied),status:roundMoney(num(b.paid)+applied)>=roundMoney(totalsOf(b).total-num(b.returnedAmount))?"Paid":"Partial"},"Payment received",personOf(store)):b)};
        if(row.excessOnAccount===true&&tender>applied)store=allocate(store,text(row.customer),roundMoney(tender-applied),"Payment received on account",firm);
      }else store=allocate(store,text(row.customer),tender,"Payment received",firm,Array.isArray(row.scopedBillIds)?row.scopedBillIds:undefined);
      return recordReceiptPosting(before,store,row,0,undefined,plan?.links);
    }
    case "cash-advances":
      // Cash lent to a customer is owed back, so it is added to their due.
      return cashAdvanceProblem(store,row)?store:adjustBalance(store, "customers", text(row.customer), num(row.amount), firm);
    case "supplier-payments":
      store = adjustBalance(store, "suppliers", text(row.supplier), -num(row.amount), firm);
      return settleBill(store, "purchase-bills", row.againstBill, num(row.amount), "Paid", firm);
    default:
      return store;
  }
};

/**
 * A sales return: qty goes back to product AND batch stock, the invoice's
 * returned amount rises (so its due falls), and money splits exactly —
 * the unpaid part leaves the farmer's ledger, only the paid part is refunded.
 * The split is stored on the return so edit/delete can reverse it exactly.
 */
export const applyReturn = (input: Store, row: Row): Store => {
  const plan=prepareSalesReturn(input,row,{requireDetails:false,isNew:true});
  if(!plan.row || Object.keys(plan.errors).length) return input;
  return applyPreparedReturn(input,plan.row);
};

/** Reconcile the net inventory change without temporarily reducing stock below zero. */
const reconcileReturnStock = (input:Store, before:Row|undefined, after:Row|undefined):Store => {
  if(after?.historicalStockVersion===1||before?.historicalStockVersion===1){
    const reference=after??before,invoice=reference&&returnInvoice(input,reference);
    if(!reference||!invoice||invoice.sourceImport!==true)return input;
    const changes:HistoricalStockChange[]=[];
    for(const [row,dir] of [[before,-1],[after,1]] as const)if(row?.restock)for(const line of linesOf(row))changes.push({line,delta:dir*num(line.qty)});
    const operation=before&&after?"historical-return-edit:"+reference.id+":"+uid():before?"historical-return-reverse:"+reference.id:"historical-return:"+reference.id;
    return applyHistoricalStockMovement(input,invoice,operation,before&&after?"Test return stock corrected":before?"Test return stock reversed":"Test returned stock",changes,personOf(input),stamp(),text(reference.reason)||"Sales return");
  }
  const firm=returnFirmKey(after??before);
  const products=new Map<string,number>();
  const batches=new Map<string,{product:string;batch:string;delta:number}>();
  for(const [row,dir] of [[before,-1],[after,1]] as const){
    if(!row?.restock)continue;
    for(const line of linesOf(row)){
      const delta=dir*num(line.qty);products.set(line.product,(products.get(line.product)??0)+delta);
      if(line.batch){
        const key=JSON.stringify([line.product,line.batch]);const prior=batches.get(key)?.delta??0;
        batches.set(key,{product:line.product,batch:line.batch,delta:prior+delta});
      }
    }
  }
  let store=input;
  store={...store,products:(store.products??[]).map(r=>{
    const delta=returnFirmKey(r)===firm?products.get(text(r.name))??0:0;
    return Math.abs(delta)>1e-6?{...r,stock:Math.max(0,num(r.stock)+delta)}:r;
  }),batches:(store.batches??[]).map(r=>{
    const key=JSON.stringify([text(r.product),text(r.batchNo)]);
    const delta=returnFirmKey(r)===firm?batches.get(key)?.delta??0:0;
    return Math.abs(delta)>1e-6?{...r,qty:Math.max(0,num(r.qty)+delta)}:r;
  })};
  return store;
};

const changeReturnLedger=(input:Store,row:Row,delta:number):Store=>({...input,customers:(input.customers??[]).map(c=>{
 if(c.name!==row.customer||returnFirmKey(c)!==returnFirmKey(row))return c;
 const balance=roundMoney(num(c.balance)+delta);
 return withHistory({...c,balance,...(row.historicalReturn===true&&c.originalImportedBalance===undefined?{originalImportedBalance:c.balance}:{})},`Return ${text(row.no)} ${delta<0?"applied":"reversed"}`,personOf(input),[`Account balance: ${inr(c.balance)} → ${inr(balance)}`]);
})});
const applyPreparedReturn = (input:Store,row:Row,includeStock=true):Store => {
  const total=totalsOf(row).total;
  let store=includeStock?reconcileReturnStock(input,undefined,row):input;
  const ledgerAmount=num(row.ledgerAmount),dueReduction=num(row.dueReduction),creditAmount=num(row.creditAmount),refundAmount=num(row.refundAmount);
  if(ledgerAmount>0)store=changeReturnLedger(store,row,-ledgerAmount);
  const invoice=returnInvoice(store,row);
  if(invoice){
    store={...store,"sales-invoices":(store["sales-invoices"]??[]).map(r=>{
      if(r.id!==invoice.id)return r;
      const returnedAmount=roundMoney(num(r.returnedAmount)+total);
      const updated={...r,returnedAmount,...(r.sourceImport===true?{historicalReturnDueReduction:roundMoney(num(r.historicalReturnDueReduction)+dueReduction)}:{})};
      const due=dueOf(updated);
      const status=due<=0?"Paid":num(r.paid)+(r.sourceImport===true?num(r.historicalPaymentApplied):0)>0?"Partial":"Credit";
      return withHistory({...updated,status},`Return ${text(row.no)} received`,personOf(store),[
        `Returned qty: ${linesOf(row).reduce((a,l)=>a+num(l.qty),0)}`,
        `Return credit note: ${inr(total)}`,
        `Invoice due reduced: ${inr(dueReduction)}`,
        ...(creditAmount>0?[`Credit carried on farmer account: ${inr(creditAmount)}`]:[]),
        ...(refundAmount>0?[`Refund recorded: ${inr(refundAmount)} (${text(row.refundMode)})`]:[]),
        `Balance due: ${inr(dueOf(r))} → ${inr(due)}`]);
    })};
  }
  return {...store,"sales-returns":(store["sales-returns"]??[]).map(r=>r.id===row.id?row:r)};
};

/** Reverse a saved credit note exactly; historic records without posting metadata are guarded. */
export const reverseReturn = (input:Store,row:Row,includeStock=true):Store => {
  if(row.status==="Reversed" || row.ledgerAmount===undefined || (row.historicalReturn===true&&returnInvoice(input,row)?.status==="Cancelled") || (includeStock && returnStockErrors(input,{},row)))return input;
  let store=includeStock?reconcileReturnStock(input,row,undefined):input;
  const total=totalsOf(row).total;
  const ledgerAmount=num(row.ledgerAmount);
  if(ledgerAmount>0)store=changeReturnLedger(store,row,ledgerAmount);
  const invoice=returnInvoice(store,row);
  if(invoice && invoice.status!=="Cancelled"){
    store={...store,"sales-invoices":(store["sales-invoices"]??[]).map(r=>{
      if(r.id!==invoice.id)return r;
      const returnedAmount=roundMoney(Math.max(0,num(r.returnedAmount)-total));
      const updated={...r,returnedAmount,...(r.sourceImport===true?{historicalReturnDueReduction:roundMoney(Math.max(0,num(r.historicalReturnDueReduction)-num(row.dueReduction)))}:{})};
      const due=dueOf(updated);
      const status=due<=0?"Paid":num(r.paid)+(r.sourceImport===true?num(r.historicalPaymentApplied):0)>0?"Partial":"Credit";
      return withHistory({...updated,status},`Return ${text(row.no)} reversed`,personOf(store),[
        `Returned amount removed: ${inr(total)}`,`Balance due: ${inr(dueOf(r))} → ${inr(due)}`]);
    })};
  }
  return store;
};


/** A historical working-copy return correction retains the original credit note and number. */
export function reverseHistoricalSalesReturn(input:Store,row:Row):Store{
 const current=(input["sales-returns"]??[]).find(r=>r.id===row.id);
 if(!current||historicalReturnReversalProblem(input,current))return input;
 const next=reverseReturn(input,current);
 if(next===input)return input;
 const original=returnInvoice(input,current),updated=returnInvoice(next,current);
 const archived=withHistory({...current,status:"Reversed",reversedAt:stamp()},"Return reversed",personOf(input),["Reason: incorrect return entry corrected","Original credit note "+text(current.no),"Original amount "+inr(totalsOf(current).total),"Ledger credit restored "+inr(current.ledgerAmount),"Invoice due "+inr(original?dueOf(original):0)+" → "+inr(updated?dueOf(updated):0),"Source firm "+text(current.sourceFirm),"No physical refund issued."]);
 return {...next,"sales-returns":(next["sales-returns"]??[]).map(r=>r.id===current.id?archived:r)};
}

/** Apply edits as one atomic credit-note/stock reconciliation. */
export function replaceSalesReturn(input:Store,row:Row):Store{
  const before=(input["sales-returns"]??[]).find(r=>r.id===row.id);
  if(!before)return input;
  const plan=prepareSalesReturn(input,row);
  if(!plan.row || Object.keys(plan.errors).length)return input;
  let next=reverseReturn(input,before,false);
  if(next===input && (before.ledgerAmount===undefined||before.historicalReturn===true))return input;
  next=reconcileReturnStock(next,before,plan.row);
  next={...next,"sales-returns":(next["sales-returns"]??[]).map(r=>r.id===row.id?plan.row!:r)};
  return applyPreparedReturn(next,plan.row,false);
}

/** A sale with posted returns cannot be cancelled or deleted until its credit notes are reversed. */
const hasLinkedReturns=(store:Store,row:Row)=>num(row.returnedAmount)>0 || linkedReturns(store,row).length>0;

/** Undoes a sale: goods go back on the shelf and the unpaid part leaves the customer's due. */
const reverseSale = (input: Store, row: Row, cancelled=false): Store => {
  let store = input;
  const firm=returnFirmKey(row);
  linesOf(row).forEach((line) => {
    store = adjustStock(store, line.product, num(line.qty), firm);
    store = adjustBatch(store, line.product, line.batch, num(line.qty), firm);
  });
  return adjustBalance(store, "customers", text(row.customer), -Math.max(0, totalsOf(row).total - (cancelled&&row.accountingVersion===1?num(row.settlementDiscount)+num(row.settlementWriteOff):num(row.paid)) - num(row.returnedAmount)),firm);
};

/** Replace only one firm’s local drafts or records; preserve all the other firms. */
export const replaceFirmRows=(current:Row[],rows:Row[],firm:string):Row[]=>[
 ...rows.map(row=>({...row,firmId:firm})),
 ...current.filter(row=>returnFirmKey(row)!==firm),
];

export interface AgriStore {
  store: Store;
  /** False until the browser has loaded saved data. Screens wait for this. */
  ready: boolean;
  /** Local copied test workspace from the imported reports. */
  bulkTest?: boolean;
  /** Mode is independent of imported-data transaction rules. */
  workspaceMode?: WorkspaceMode;
  newCopyExists?: boolean;
  newWorkspaceUnavailable?: boolean;
  copyOldToNew?:()=>Promise<void>;
  /** Explicit old/new workspace selection; all pending writes finish before navigation. */
  switchWorkspace?: (mode: "old" | "new", screen?: string) => Promise<void>;
  oldWorkspaceUnavailable?: boolean;
  create: (moduleId: string, row: Row) => void;
  /** `note` is the line written to the record's history. Defaults to "Edited". */
  update: (moduleId: string, row: Row, note?: string) => void;
  remove: (moduleId: string, id: string) => void;
  /** Swaps a module's whole list with no side effects. Used for bills still being typed. */
  replace: (moduleId: string, rows: Row[], firmId?:string) => void;
  /** Present on a firm-scoped UI API. */
  firmId?:string;
  /** Switch local billing workspace without another screen remount choosing the firm. */
  selectFirm?: (id:string)=>void;
  /** All firms in this local owner workspace, for the firm switcher summary only. */
  allFirmsStore?:Store;
  /** Season-end settlement: interest, money received, discount, and what happens to the rest. */
  settleSeason: (input: SettlementInput) => void;
  /** Keeps the invoice on the list as Cancelled and puts its stock and due back. */
  cancelInvoice: (id: string) => void;
  /** Replaces all shop data from a backup file (validated by the caller). */
  restoreBackup: (data: Store) => void;
  resetToSample: () => void;
}

export function useAgriStore(): AgriStore {
  const [store, setStore] = useState<Store>({});
  const [ready, setReady] = useState(false);
  const [bulkKey,setBulkKey]=useState("");
  const [oldWorkspaceUnavailable,setOldWorkspaceUnavailable]=useState(false);
  const [newWorkspaceUnavailable,setNewWorkspaceUnavailable]=useState(false);
  const [workspaceMode,setWorkspaceMode]=useState<WorkspaceMode>("new");
  const [newCopyExists,setNewCopyExists]=useState(false);
  const copyingNew=useRef(false);
  const savedBulk=useRef<Store|null>(null);
  const wantedBulk=useRef<Store|null>(null);
  const writingBulk=useRef(false);

  // Browser storage is read after mount only, so server rendering never touches it.
  useEffect(() => {
    let loaded: Store | null = null;
    try {
      const saved = window.localStorage.getItem(STORAGE_KEY);
      if (saved) loaded = JSON.parse(saved) as Store;
    } catch {
      loaded = null;
    }
    // Drop null/corrupt rows from older saved data so no screen crashes reading fields.
    const clean = loaded ? Object.fromEntries(Object.entries(loaded).map(([k, v]) => [k, Array.isArray(v) ? v.filter((r) => r && typeof r === "object") : v])) as Store : null;
    const base=ensureFirmProfiles(clean ? { ...seedStore(), ...clean } : seedStore());
    let alive=true;
    let tabValue:string|null=null, sharedValue:string|null=null;
    try{tabValue=window.sessionStorage.getItem(WORKSPACE_TAB_KEY)}catch{}
    try{sharedValue=window.localStorage.getItem(WORKSPACE_MODE_KEY)}catch{}
    const requested=workspacePreference(window.location.href,tabValue,sharedValue);
    const remember=(mode:WorkspaceMode)=>{
      setWorkspaceMode(mode);
      try{window.sessionStorage.setItem(WORKSPACE_TAB_KEY,workspaceFlag(mode))}catch{}
      try{window.history.replaceState(window.history.state,"",workspaceLocation(window.location.href,undefined,mode))}catch{}
    };
    (async()=>{
      let clonePointer:string|null=null;
      try{clonePointer=window.localStorage.getItem(NEW_WORKSPACE_COPY_POINTER);setNewCopyExists(!!clonePointer);}catch{}
      try {
        if(requested==="new"&&clonePointer){
          if(!isNewWorkspaceCopyKey(clonePointer))throw Error("Invalid New Data copy pointer");
          const cloned=await readBulkStore(clonePointer);
          if(!cloned)throw Error("New Data copy unavailable");
          if(!alive)return;
          let withDebits=cloned;
          if(!sourceDebitProjectionCurrent(cloned))try{withDebits=refreshSourceAccountDebits(cloned,(await readArchive(["transactions"])).find(f=>f.role==="transactions"));}catch(error){console.error("Source debit evidence unavailable",error);}
          let reconciled=reconcileUnusedSourceReceipts(reconcileSourceAliasBills(withDebits));
          if(reconciled!==cloned)try{await writeBulkChanges(clonePointer,cloned,reconciled,["customers","receipts","sales-invoices",SOURCE_ACCOUNT_DEBITS]);}catch(error){console.error("Existing receipt allocation was not saved; preserving the original working copy",error);reconciled=await readBulkStore(clonePointer)??cloned;}
          if(!alive)return;
          const copy=ensureFirmProfiles(reconciled);savedBulk.current=reconciled;wantedBulk.current=copy;setBulkKey(clonePointer);setStore(copy);remember("new");setReady(true);return;
        }
        if(requested!=="new"){
          const pointer=window.localStorage.getItem(BULK_WORKSPACE_POINTER);
          if(pointer){
            const cached=await readBulkStore(pointer);
            if(cached&&alive){
              let refreshed=refreshImportedVillages(cached);
              if(!(cached[SHARED_STOCK_META]??[]).length){try{refreshed=refreshSharedStockSnapshot(refreshed,await readArchive(["stock-summary","stock-batches"]));}catch(error){console.error("Shared stock import validation failed",error);}}
              // Old cached workspaces predate Payment-In history. Migrate only
              // receipt projections, preserving all party, bill and local edits.
              // A newly uploaded archive clears the pointer, forcing refresh.
              if(!hasCurrentHistoricalPaymentProjection(cached)||!hasCurrentHistoricalDirectPayments(cached)){
                try{
                  const files=await readArchive(["sri-sales","odcms-sales","transactions"]);
                  refreshed=refreshHistoricalPaymentProjection(refreshed,files.find(f=>f.role==="transactions"));
                  refreshed=refreshHistoricalDirectPayments(refreshed,files);
                }catch{refreshed=markPaymentSourceUnavailable(refreshed);}
              }
              const beforeDebits=refreshed;
              if(!sourceDebitProjectionCurrent(refreshed))try{refreshed=refreshSourceAccountDebits(refreshed,(await readArchive(["transactions"])).find(f=>f.role==="transactions"));}catch(error){console.error("Source debit evidence unavailable",error);}
              const beforeAllocation=refreshed;
              refreshed=reconcileUnusedSourceReceipts(reconcileSourceAliasBills(refreshed));
              const allocated=refreshed!==beforeAllocation||beforeDebits!==beforeAllocation;
              let copy=ensureFirmProfiles(refreshed);
              let persisted=copy;
              if(refreshed!==cached)try{await writeBulkChanges(pointer,cached,copy,allocated?["customers","receipts","sales-invoices",SOURCE_ACCOUNT_DEBITS]:[]);}catch(error){console.error("Historical payment refresh could not be saved; preserving local working copy",error);if(allocated){copy=ensureFirmProfiles(await readBulkStore(pointer)??cached);persisted=copy;}else persisted=cached;}
              if(!alive)return;
              savedBulk.current=persisted;wantedBulk.current=copy;setBulkKey(pointer);setStore(copy);remember("old");setReady(true);return
            }
          }
          const files=await readArchive(["parties","sri-sales","odcms-sales","transactions","stock-summary","stock-batches"]);
          const hasSources=["parties","sri-sales","odcms-sales"].every(role=>files.some(f=>f.role===role));
          if(hasSources){
            const key="v1:"+files.filter(f=>["parties","sri-sales","odcms-sales"].includes(f.role)).map(f=>f.role+":"+f.hash).sort().join("|");
            const prior=await readBulkStore(key);
            const data=prior?null:buildBulkTestData(files);
            const projected=prior?refreshHistoricalPaymentProjection(prior,files.find(f=>f.role==="transactions")):(data?overlayBulkTestData(base,data):null);
            if(!projected)throw Error("Incomplete bulk source files");
            const beforeDebits=refreshImportedVillages(refreshHistoricalDirectPayments(projected,files));
            const beforeAllocation=refreshSourceAccountDebits(beforeDebits,files.find(f=>f.role==="transactions"));
            let copy=reconcileUnusedSourceReceipts(reconcileSourceAliasBills(beforeAllocation));
            const allocated=copy!==beforeAllocation||beforeAllocation!==beforeDebits;
            try{copy=refreshSharedStockSnapshot(copy,files);}catch(error){console.error("Shared stock import validation failed",error);}
            if(!prior)await writeBulkStore(key,copy);
            let persisted=copy;
            if(prior&&copy!==prior)try{await writeBulkChanges(key,prior,copy,allocated?["customers","receipts","sales-invoices",SOURCE_ACCOUNT_DEBITS]:[]);}catch(error){console.error("Historical payment refresh could not be saved; preserving local working copy",error);if(allocated){copy=await readBulkStore(key)??prior;persisted=copy;}else persisted=prior;}
            if(alive){const normalized=ensureFirmProfiles(copy);savedBulk.current=persisted===copy?normalized:persisted;wantedBulk.current=normalized;try{window.localStorage.setItem(BULK_WORKSPACE_POINTER,key)}catch{}setBulkKey(key);setStore(normalized);remember("old");setReady(true)}
            return;
          }
        }
      }catch(error){console.error("Local bulk test workspace could not load",error)}
      if(alive){setOldWorkspaceUnavailable(requested==="old");setNewWorkspaceUnavailable(requested==="new"&&!!clonePointer);setStore(requested==="new"&&clonePointer?{}:requested!=="old"?installInterestDemoPack(base,todayIso()):base);remember(requested==="old"?"old":"new");setReady(true)}
    })();
    return()=>{alive=false};
  }, []);

  useEffect(() => {
    if (!ready||oldWorkspaceUnavailable||newWorkspaceUnavailable) return;
    if(bulkKey){
      wantedBulk.current=store;
      if(!writingBulk.current&&savedBulk.current!==store){
        writingBulk.current=true;
        void (async()=>{try{while(savedBulk.current!==wantedBulk.current&&wantedBulk.current&&savedBulk.current){const next=wantedBulk.current;await writeBulkChanges(bulkKey,savedBulk.current,next);savedBulk.current=next}}catch(error){console.error("Bulk test workspace save failed",error)}finally{writingBulk.current=false}})();
      }
      return;
    }
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(store));
    } catch {
      // Storage can be full or blocked; the app keeps working for this visit.
    }
  }, [store, ready, bulkKey,oldWorkspaceUnavailable,newWorkspaceUnavailable]);

  const create = useCallback((moduleId: string, input: Row) => {
    const row = withHistory({...input,postedAt:stamp()}, "Created", personOf(), [
      ...(input.customer ? [`Farmer: ${text(input.customer)}`] : []),
      ...(linesOf(input).length ? [`Items: ${linesOf(input).map((l) => `${l.product} × ${num(l.qty)}`).join(", ")}`, `Amount: ${inr(totalsOf(input).total)}`] : []),
    ]);
    setStore((current) => {
      if(moduleId===AUDIT_ARCHIVE||moduleId===HISTORICAL_STOCK_MOVEMENTS||moduleId==="whatsapp-queue"&&row.receiptId)return current;
      if(moduleId===PLANS){
        if((current[PLANS]??[]).some(p=>p.id===row.id)||planProblem(row,current,plannerEvents(current,row.kind as PlanKind,firmKey(row),!!savedBulk.current)))return current;
        return {...current,[PLANS]:[row,...(current[PLANS]??[])]};
      }
      if(moduleId===IMPORTED_G_REVIEW)return savedBulk.current?saveImportedGReview(current,input,personOf(current),stamp()):current;
      if(moduleId==="historical-working-sale")return savedBulk.current?postHistoricalWorkingSale(current,input as unknown as HistoricalWorkingSaleRequest,personOf(current),stamp()):current;
      if(moduleId===HISTORICAL_STOCK_OPENINGS)return savedBulk.current?applyHistoricalStockOpening(current,input as unknown as Parameters<typeof applyHistoricalStockOpening>[1],personOf(current),stamp()):current;
      if(moduleId===HISTORICAL_STOCK_ADJUSTMENT)return savedBulk.current?applyHistoricalStockAdjustment(current,input as unknown as Parameters<typeof applyHistoricalStockAdjustment>[1],personOf(current),stamp()):current;
      if(moduleId==="cash-advances"&&input.historicalTest===true)return savedBulk.current?postHistoricalLoan(current,input,personOf(current),stamp()):current;
      if(moduleId==="receipts"&&input.historicalTest===true){
        if(!savedBulk.current)return current;
        if(input.loanId!==undefined){
          const at=stamp(),next=postLoanReceipt(current,{...input,postedAt:at});
          if(next===current)return current;
          const receipt=next.receipts.find(r=>r.id===input.id)!,p=loanPostingOf(receipt)!;
          const detail={at,by:personOf(current),what:"Cash lent repayment recorded",details:[p.loanNo+" · Receipt "+text(receipt.no)+" · "+text(receipt.historicalSourceFirm), "Interest paid "+money(p.interestPaid),"Principal paid "+money(p.principalPaid),"Loan due "+money(p.loanBalanceAfter),"Account balance "+money(receipt.balanceBefore)+" → "+money(receipt.balanceAfter)]};
          return {...next,receipts:next.receipts.map(r=>r.id===input.id?{...r,history:[detail]}:r),customers:next.customers.map(c=>c.id===input.historicalCustomerId?{...c,history:[...(Array.isArray(c.history)?c.history:[]),detail]}:c)};
        }
        return input.seasonClose?postHistoricalSeasonPayment(current,input,personOf(current),stamp()):postHistoricalPayment(current,input,personOf(current),stamp());
      }
      if(moduleId==="firms")return createLocalFirm(current,input);
      if(moduleId==="purchase-bills")return postPurchaseBill(current,row);
      if(moduleId==="supplier-payments"){
        if(purchasePaymentProblem(current,row))return current;
        const bill=(current["purchase-bills"]??[]).find(b=>b.purchasePostingVersion===1&&b.no===row.againstBill&&returnFirmKey(b)===returnFirmKey(row));
        if(bill)row.purchaseBillId=bill.id;
      }
      if(moduleId==="purchase-returns"&&(current["purchase-bills"]??[]).some(b=>b.purchasePostingVersion===1&&returnFirmKey(b)===returnFirmKey(row)&&b.supplier===row.supplier&&b.billNo===row.billNo))return current;
      if(moduleId==="invoice-rate-corrections"){
        if(row.action==="reverse")return reverseRateCorrection(current,row as unknown as Parameters<typeof reverseRateCorrection>[1],personOf(current),stamp());
        return applyRateCorrection(current,row as unknown as RateCorrectionRequest,personOf(current),stamp());
      }
      if(moduleId==="sales-invoices"&&row.rateCorrections!==undefined)return current;
      if(moduleId===CROP_MASTERS){if(cropMasterProblem(current,row))return current;return {...current,[CROP_MASTERS]:[row,...(current[CROP_MASTERS]??[])]};}
      if(moduleId===SHIPMENTS){if((row.historicalTest===true)!==!!savedBulk.current||shipmentProblem(current,row))return current;const p=shipmentOf(row)!;return {...current,[SHIPMENTS]:[withHistory({...row,no:shipmentNumber(current,returnFirmKey(row))},"Crop dispatch recorded",personOf(current),["Sent "+shipmentValuation(p).sent+" kg","Mill "+p.destination,"Transport "+money(p.transport),...p.lines.map(l=>text((current[INTAKES]??[]).find(v=>v.id===l.intakeId)?.no)+" · "+l.kg+" kg")]),...(current[SHIPMENTS]??[])]};}
      if(moduleId===INTAKES){if((row.historicalTest===true)!==!!savedBulk.current||cropIntakeProblem(current,row))return current;return {...current,[INTAKES]:[withHistory({...row,no:cropIntakeNumber(current,returnFirmKey(row)),attachments:receiptAttachments(row.attachments),cropPayouts:[],postedAt:stamp()},"Crop purchase recorded",personOf(current),[cropIntakeOf(row)!.netKg+" kg · "+cropIntakeOf(row)!.bags+" bags",cropIntakeOf(row)!.valuationPending?"Valuation pending":"Net purchase "+money(cropIntakeOf(row)!.net),text(row.sourceFirm)||returnFirmKey(row)]),...(current[INTAKES]??[])]};}
      if(moduleId==="customers"&&((current.customers??[]).some(c=>c.id===row.id)||farmerProfileProblem(current,row)))return current;
      if(moduleId==="cash-advances"&&((current["cash-advances"]??[]).some(r=>r.id===row.id)||cashAdvanceProblem(current,row)))return current;
      if(moduleId==="sales-invoices"&&saleFarmerPostingProblem(current,row.customer,returnFirmKey(row)))return current;
      // Historical data is a fixture, not a stock or receivable posting.
      if(moduleId==="receipts"&&receiptPossibleRepeat(current,row)&&row.receiptRepeatConfirmed!==true&&row.historicalRepeatConfirmed!==true)return current;
      if(moduleId==="receipts"&&(row.sourceImport===true||farmerPostingProblem(current,row.customer,returnFirmKey(row))))return current;

      if(moduleId==="receipts"){
        if(row.loanId!==undefined){const next=postLoanReceipt(current,row);const saved=(next.receipts??[]).find(r=>r.id===row.id);return next===current||!saved?current:queueReceiptDelivery(next,saved);}
        if(row.collectionInterestEntries!==undefined)return applyCollectionInterestReceipt(current,row);
        const firm=returnFirmKey(row);
        if(!row.date||(!isPaddyReceipt(row)&&!paymentModes.includes(text(row.mode)))||receiptPostingProblem(current,row)||!(current.customers??[]).some(c=>c.name===row.customer&&returnFirmKey(c)===firm)||[...(current.receipts??[]),...(current["receipt-reversals"]??[])].some(r=>r.id===row.id))return current;
        row.no=receiptNumber(current,firm);
        row.attachments=receiptAttachments(row.attachments);
        delete row.postedAllocations;delete row.postedInterestAllocations;delete row.ledgerAllocation;delete row.unappliedAdvance;delete row.appliedAmount;delete row.loanPosting;
      }
      if(moduleId==="sales-returns"){
        if((current[moduleId]??[]).some(r=>r.id===row.id))return current;
        const plan=prepareSalesReturn(current,row,{isNew:true});
        if(!plan.row || Object.keys(plan.errors).length)return current;
        const saved=plan.row;
        const next=applyPreparedReturn({...current,[moduleId]:[saved,...(current[moduleId]??[])]},saved);
        return saved.historicalReturn===true?next:queueWhatsApp(next,moduleId,"Sales return saved",saved);
      }
      let next = applyEffects({ ...current, [moduleId]: [row, ...(current[moduleId] ?? [])] }, moduleId, row);
      let saved = (next[moduleId] ?? []).find((r) => r.id === row.id) ?? row;
      if(moduleId==="receipts"){
        if(isPaddyReceipt(saved)&&row.acknowledgementDraft)return current;
        const finalized=finalizeReceiptAcknowledgement(next,saved,row.acknowledgementDraft);
        if(!finalized)return current;
        saved=finalized;next={...next,receipts:(next.receipts??[]).map(r=>r.id===saved.id?saved:r)};
        if(isPaddyReceipt(saved))return next;
      }
      return queueWhatsApp(next, moduleId, moduleId === "sales-invoices" ? "New bill" : `${WA_EVENTS[moduleId] ?? "Update"} saved`, saved);
    });
  }, []);

  const update = useCallback((moduleId: string, row: Row, note = "Edited") => {
    setStore((current) => {
      if(moduleId===IMPORTED_G_REVIEW)return savedBulk.current?saveImportedGReview(current,row,personOf(current),stamp()):current;
      if(moduleId==="invoice-rate-corrections"||moduleId===AUDIT_ARCHIVE||[HISTORICAL_STOCK_OPENINGS,HISTORICAL_STOCK_MOVEMENTS,HISTORICAL_STOCK_ADJUSTMENT].includes(moduleId))return current;
      const before = (current[moduleId] ?? []).find((existing) => existing.id === row.id);
      if (!before||moduleId==="whatsapp-queue"&&(before.receiptId||row.receiptId)) return current;
      if(moduleId===PLANS){
        if(firmKey(row)!==firmKey(before)||row.kind!==before.kind||before.status==="Cancelled")return current;
        const updated=row.status==="Cancelled"?{...before,status:"Cancelled"}:row;
        if(row.status!=="Cancelled"&&planProblem(row,current,plannerEvents(current,row.kind as PlanKind,firmKey(row),!!savedBulk.current)))return current;
        return {...current,[PLANS]:(current[PLANS]??[]).map(p=>p.id===row.id?withHistory(updated,note,personOf(current),diffDetails(before,updated)):p)};
      }
      if(moduleId==="purchase-bills" || moduleId==="supplier-payments"&&before.purchaseBillId || moduleId==="goods-receipts"&&(current["purchase-bills"]??[]).some(b=>b.purchasePostingVersion===1&&b.grnNo===before.no&&returnFirmKey(b)===returnFirmKey(before)))return current;
      if(moduleId===SHIPMENTS){if((before.historicalTest===true)!==!!savedBulk.current)return current;if(note==="Mill receipt reversed")return applyMillReceiptReversal(current,before,text(row.millReceiptReversalId),text(row.millReceiptReversalReason),personOf(current),stamp());if(shipmentUpdateProblem(current,before,row))return current;const a=shipmentValuation(shipmentOf(before)!),b=shipmentValuation(shipmentOf(row)!);return {...current,[SHIPMENTS]:(current[SHIPMENTS]??[]).map(v=>v.id===row.id?withHistory(row,note||"Crop shipment updated",personOf(current),["Mill received "+(a.received??"Pending")+" → "+(b.received??"Pending")+" kg","Mill value "+(a.net===null?"Pending":money(a.net))+" → "+(b.net===null?"Pending":money(b.net)),"Actual received "+money(a.paid)+" → "+money(b.paid)]):v)};}
      if(moduleId===CROP_MASTERS)return current;
      if(moduleId===INTAKES){if((before.historicalTest===true)!==!!savedBulk.current)return current;const editing=note==="Crop purchase edited";if(editing?cropIntakeEditProblem(current,before,row):cropPayoutUpdateProblem(current,before,row))return current;const saved=editing?{...before,date:row.date,cropIntake:row.cropIntake,attachments:receiptAttachments(row.attachments)}:row;
        const a=cropIntakeOf(before)!,b=cropIntakeOf(saved)!,p=cropPayouts(saved).at(-1);
        const details=editing?["Net value "+(a.valuationPending?"Pending":money(a.net))+" → "+(b.valuationPending?"Pending":money(b.net)),"Weight "+a.netKg+" → "+b.netKg+" kg","Bags "+a.bags+" → "+b.bags]:["Actual payout "+money(p?.amount)+" · "+text(p?.mode)+" · "+text(p?.reference),"Date "+text(p?.date),"Voucher balance "+money(cropIntakeBalance(current,before).available)+" → "+money(cropIntakeBalance(current,saved).available)];
        return {...current,[INTAKES]:(current[INTAKES]??[]).map(v=>v.id===row.id?withHistory(saved,editing?"Crop purchase edited":"Crop payout recorded",personOf(current),details):v)};}
      if(moduleId==="sales-invoices"&&note==="Posted bill details edited"&&before.sourceImport!==true&&row.historicalEditRequest&&returnFirmKey(before)===returnFirmKey(row)){
        const request=row.historicalEditRequest as HistoricalBillEditRequest;
        if(request.invoiceId!==before.id||request.sourceImported!==false||request.firmId!==returnFirmKey(before))return current;
        return applyHistoricalBillEdit(current,request,personOf(current),stamp());
      }
      if(moduleId==="cash-advances"&&before.historicalTest===true)return savedBulk.current?editHistoricalLoan(current,before,row,personOf(current),stamp()):current;
      if (before.sourceImport===true) {
        if(moduleId==="sales-invoices"&&note==="Historical bill cancelled"&&row.historicalCancelRequest&&returnFirmKey(before)===returnFirmKey(row)){const request=row.historicalCancelRequest as HistoricalCancelRequest;if(request.invoiceId!==before.id||request.firmId!==returnFirmKey(before)||!savedBulk.current)return current;return applyHistoricalCancellation(current,request,personOf(current),stamp());}
        // Only verified contact/agronomic metadata may be edited in the local
        // historical working copy. Keep the invoice linkage, original balance,
        // source identity, and financial postings untouched.
        if(moduleId==="sales-invoices"&&note==="Historical bill details edited"&&row.historicalEditRequest&&returnFirmKey(before)===returnFirmKey(row)){const request=row.historicalEditRequest as HistoricalBillEditRequest;if(request.invoiceId!==before.id||request.sourceImported===false||request.firmId!==returnFirmKey(before))return current;return applyHistoricalBillEdit(current,request,personOf(current),stamp());}
        if(moduleId!=="customers" || note!=="Historical farmer profile edited" || returnFirmKey(before)!==returnFirmKey(row))return current;
        return editHistoricalFarmerProfile(current,row);
      }
      if(moduleId==="customers"){
        if(farmerProfileProblem(current,row,before))return current;
        // Profile editing never rewrites a balance computed from posted transactions.
        row={...row,balance:before.balance};
      }
      let next = current;
      // Editing a bill reconciles qty and money exactly: undo the old bill's
      // stock/due, then apply the new bill's. Cancelled bills hold neither.
      if (moduleId === "sales-invoices") {
        if(invoiceRateCorrections(before).length||row.rateCorrections!==undefined)return current;
        const firm=returnFirmKey(before);
        if(returnFirmKey(row)!==firm)return current;
        // Identity changes in the generic edit path are limited to a wholly
        // unpaid, unallocated invoice. Cross-firm corrections use the audited
        // historicalEditRequest path above, which validates both firms.
        if(text(before.customer)!==text(row.customer)){
          const originalParty=(current.customers??[]).filter(c=>returnFirmKey(c)===firm&&c.name===before.customer&&c.sourceImport!==true);
          const linkedIdentity=(v:Row)=>v.againstInvoiceId===before.id||v.invoiceId===before.id||[v.postedAllocations,v.postedInterestAllocations,v.interestBillBreakdown].some(items=>Array.isArray(items)&&items.some(a=>a&&(a.id===before.id||a.invoiceId===before.id)))||returnFirmKey(v)===firm&&v.customer===before.customer&&(text(v.againstInvoice)===text(before.no)||text(v.invoiceNo)===text(before.no));
          if(num(before.paid)>0||num(before.cashAtBilling)>0||num(before.advanceApplied)>0||num(before.settlementDiscount)>0||num(before.settlementWriteOff)>0||num(before.returnedAmount)>0||dueOf(before)<=0||Math.abs(totalsOf(before).total-dueOf(before))>.005||originalParty.length!==1||typeof originalParty[0].balance!=="number"||num(originalParty[0].balance)+.005<dueOf(before)||before.irn||before.billKind==="g-invoice"||[...(current.receipts??[]),...(current["receipt-reversals"]??[]),...(current.settlements??[]),...(current["e-invoices"]??[])].some(linkedIdentity))return current;
        }
        if(receiptLinksBill(current,before)&&(["customer","no","date","status","paid","returnedAmount"].some(k=>text(before[k])!==text(row[k]))||totalsOf(before).total!==totalsOf(row).total||JSON.stringify(linesOf(before))!==JSON.stringify(linesOf(row))))return current;
        if(saleFarmerPostingProblem(current,before.customer,firm)||saleFarmerPostingProblem(current,row.customer,firm))return current;
        if((num(before.advanceApplied)>0||num(before.settlementDiscount)+num(before.settlementWriteOff)>0)&&(text(before.customer)!==text(row.customer)||totalsOf(before).total!==totalsOf(row).total))return current;
        Object.assign(row,{advanceApplied:before.advanceApplied,settlementDiscount:before.settlementDiscount,settlementWriteOff:before.settlementWriteOff,cashAtBilling:before.cashAtBilling,accountingVersion:before.accountingVersion});
        // A linked credit note uses the original quantities, rates and customer.
        // Editing identity or financial items would invalidate that source.
        if(hasLinkedReturns(current,before) && (
          text(before.customer)!==text(row.customer)||text(before.no)!==text(row.no)||
          text(before.firmId)!==text(row.firmId)|| before.gstEnabled!==row.gstEnabled||
          JSON.stringify(linesOf(before))!==JSON.stringify(linesOf(row))||
          num(before.discount)!==num(row.discount)||num(before.freight)!==num(row.freight)||
          num(before.interest)!==num(row.interest)||before.status!==row.status||
          num(before.returnedAmount)!==num(row.returnedAmount)||num(before.paid)!==num(row.paid)
        ))return current;
        if (before.status !== "Cancelled") next = reverseSale(next, before);
        if (row.status !== "Cancelled") {
          linesOf(row).forEach((line) => {
            next = adjustStock(next, line.product, -num(line.qty),firm);
            next = adjustBatch(next, line.product, line.batch, -num(line.qty),firm);
          });
          next = adjustBalance(next, "customers", text(row.customer),
            Math.max(0, totalsOf(row).total - num(row.paid) - num(row.returnedAmount)),firm);
        }
      }
      if(moduleId==="cash-advances"){
        const firm=returnFirmKey(before);
        if(cashAdvanceProblem(current,row,before))return current;
        next=adjustBalance(next,"customers",text(before.customer),-num(before.amount),firm);
        next=adjustBalance(next,"customers",text(row.customer),num(row.amount),firm);
      }
      if(moduleId==="receipts"){
        if(["customer","amount","againstInvoice","againstInvoiceId","firmId","no","date","mode","reference"].some(k=>text(before[k])!==text(row[k])))return current;
        const cropUpdate=note==="Paddy payout recorded";
        if(cropUpdate&&paddyPayoutProblem(current,before,row))return current;
        row={...before,notes:row.notes,attachments:receiptAttachments(row.attachments??before.attachments),...(cropUpdate?{paddySettlement:paddyOf(row)}:{})};
      }
      if (moduleId === "sales-returns") {
        next=replaceSalesReturn(current,row);
        if(next===current)return current;
        const applied=(next[moduleId]??[]).find(r=>r.id===row.id)??row;
        const done={...next,[moduleId]:(next[moduleId]??[]).map(r=>r.id===row.id?withHistory(applied,note,personOf(current),diffDetails(before,applied)):r)};
        return applied.historicalReturn===true?done:queueWhatsApp(done,moduleId,"Sales return updated",applied);
      }
      const done = {
        ...next,
        [moduleId]: (next[moduleId] ?? []).map((existing) =>
          existing.id === row.id ? withHistory(row, note, personOf(current), (moduleId==="sales-invoices"?[...diffDetails(before,row).filter(v=>!v.startsWith("Bill amount:")&&!v.startsWith("Paid amount:")),...saleAuditDetails(before,row)]:diffDetails(before,row))) : existing),
      };
      if(moduleId==="receipts"&&(isPaddyReceipt(row)||row.historicalTest===true))return done;
      return queueWhatsApp(done, moduleId,
        moduleId === "sales-invoices" ? (row.status === "Cancelled" ? "Bill cancelled" : "Bill updated") : `${WA_EVENTS[moduleId] ?? "Update"} updated`, row);
    });
  }, []);

  const remove = useCallback((moduleId: string, id: string) => {
    setStore((current) => {
      if(moduleId===IMPORTED_G_REVIEW)return current;
      if(moduleId==="invoice-rate-corrections"||moduleId===AUDIT_ARCHIVE||[HISTORICAL_STOCK_OPENINGS,HISTORICAL_STOCK_MOVEMENTS,HISTORICAL_STOCK_ADJUSTMENT].includes(moduleId))return current;
      const target = (current[moduleId] ?? []).find((row) => row.id === id);
      if(moduleId==="whatsapp-queue"&&target?.receiptId)return current;
      if(moduleId==="receipts"&&target?.historicalTest===true)return savedBulk.current?reverseHistoricalReceipt(current,target,personOf(current),stamp()):current;
      if(moduleId==="settlements"&&target?.historicalSeasonClosure===true&&savedBulk.current){const r=(current.receipts??[]).find(r=>r.id===target.receiptId&&r.historicalTest===true);return r?reverseHistoricalReceipt(current,r,personOf(current),stamp()):current;}
      if(moduleId==="cash-advances"&&target?.historicalTest===true)return savedBulk.current?reverseHistoricalLoan(current,target,personOf(current),stamp()):current;
      if(target?.sourceImport===true)return current;
      if(target&&(moduleId==="purchase-bills"||moduleId==="supplier-payments"&&target.purchaseBillId||moduleId==="goods-receipts"&&(current["purchase-bills"]??[]).some(b=>b.purchasePostingVersion===1&&b.grnNo===target.no&&returnFirmKey(b)===returnFirmKey(target))))return current;
      if(target&&moduleId===CROP_MASTERS)return current;
      if(target&&moduleId===SHIPMENTS){if((target.historicalTest===true)!==!!savedBulk.current||shipmentCancelProblem(target))return current;return {...current,[SHIPMENTS]:(current[SHIPMENTS]??[]).map(v=>v.id===id?withHistory({...v,status:"Reversed"},"Dispatch reversed",personOf(current),shipmentReversalAuditDetails(current,v)):v)};}
      if(target&&moduleId===INTAKES){if((target.historicalTest===true)!==!!savedBulk.current||cropIntakeCancelProblem(current,target))return current;return {...current,[INTAKES]:(current[INTAKES]??[]).map(v=>v.id===id?withHistory({...v,status:"Reversed"},"Crop purchase reversed",personOf(current),["Status: "+text(v.status)+" → Reversed","Reason: unused purchase entry reversed","Source firm: "+(text(v.sourceFirm)||returnFirmKey(v)),cropIntakeOf(v)!.netKg+" kg · "+cropIntakeOf(v)!.bags+" bags removed from available stock",cropIntakeOf(v)!.valuationPending?"Valuation not recorded":"Purchase value "+money(cropIntakeOf(v)!.net)+" → ₹ 0 active","No cash payment or farmer debt adjustment posted."]):v)};}
      if(target&&moduleId==="customers"&&farmerDeleteProblem(current,target))return current;
      if(target&&moduleId==="cash-advances"&&cashLentCorrectionProblem(current,target))return current;
      let next = current;
      // Deleting a live invoice must not leave its stock and due behind.
      if(target && moduleId==="sales-invoices" && (invoiceRateCorrections(target).length||hasLinkedReturns(current,target)||receiptLinksBill(current,target)||num(target.settlementDiscount)+num(target.settlementWriteOff)>0))return current;
      if(target&&moduleId==="receipts"){const reversed=reversePostedReceipt(current,id);return reversed!==current&&!(reversed.receipts??[]).some(r=>r.id===id)?preserveAuditDeletion(reversed,moduleId,target,stamp(),personOf(current)):reversed;}
      if(target&&moduleId==="settlements"){const reversed=reversePostedSettlement(current,id);return reversed!==current&&!(reversed.settlements??[]).some(r=>r.id===id)?preserveAuditDeletion(reversed,moduleId,target,stamp(),personOf(current)):reversed;}
      if(target&&moduleId==="cash-advances")next=adjustBalance(next,"customers",text(target.customer),-num(target.amount),returnFirmKey(target));
      if (target && moduleId === "sales-invoices" && target.status !== "Cancelled") next = reverseSale(next, target,true);
      if(target && moduleId==="sales-returns"){
        if(target.historicalReturn===true)return savedBulk.current?reverseHistoricalSalesReturn(current,target):current;
        if(target.ledgerAmount===undefined || returnStockErrors(current,{},target)) return current;
        next=reverseReturn(next,target);
      }
      const done = { ...next, [moduleId]: (next[moduleId] ?? []).filter((row) => row.id !== id) };
      // Keep invoice numbers consumed even if a saved invoice is deleted.
      // Retain only the number and date, never the customer or financial data.
      if (target && moduleId === "sales-invoices") {
        done["sale-number-history"] = [...(next["sale-number-history"] ?? []), { id: target.id, no: target.no, date: target.date, firmId: target.firmId }];
      }
      return target?.historicalReturn===true?preserveAuditDeletion(done,moduleId,target,stamp(),personOf(current)):target ? queueWhatsApp(preserveAuditDeletion(done,moduleId,target,stamp(),personOf(current)), moduleId, `${WA_EVENTS[moduleId] ?? "Record"} deleted`, target) : done;
    });
  }, []);

  const cancelInvoice = useCallback((id: string) => {
    setStore((current) => {
      const target = (current["sales-invoices"] ?? []).find((row) => row.id === id);
      if (!target || target.sourceImport===true || hasActiveRateCorrections(target) || target.status === "Cancelled" || receiptLinksBill(current,target)||hasLinkedReturns(current,target)||num(target.settlementDiscount)+num(target.settlementWriteOff)>0) return current;
      const next = reverseSale(current, target,true);
      return queueWhatsApp({
        ...next,
        "sales-invoices": (next["sales-invoices"] ?? []).map((row) =>
          row.id === id ? withHistory({ ...row, status: "Cancelled" }, "Cancelled. Stock and due were put back.", personOf(current),
            [`Farmer: ${text(row.customer)}`, `Bill amount: ${inr(totalsOf(row).total)}`,
             `Qty back to stock: ${linesOf(row).reduce((a, l) => a + num(l.qty), 0)}`,
             `Due removed: ${inr(Math.max(0, totalsOf(row).total - num(row.paid) - num(row.returnedAmount)))}`,
             ...(num(row.paid) > 0 ? [`Already received (refund or advance): ${inr(row.paid)}`] : [])]) : row,
        ),
      }, "sales-invoices", "Bill cancelled", { ...target, status: "Cancelled" });
    });
  }, []);

  const replace = useCallback((moduleId: string, rows: Row[], firmId?:string) => {
    setStore((current) => {
      if(moduleId===IMPORTED_G_REVIEW)return current;
      if(moduleId===AUDIT_ARCHIVE||moduleId==="invoice-rate-corrections"||moduleId==="sales-invoices"&&((current[moduleId]??[]).some(r=>(!firmId||returnFirmKey(r)===firmId)&&invoiceRateCorrections(r).length)||rows.some(r=>r.rateCorrections!==undefined)))return current;
      return { ...current, [moduleId]: firmId?replaceFirmRows(current[moduleId]??[],rows,firmId):rows };
    });
  }, []);

  const settleSeason = useCallback((input: SettlementInput) => {setStore(current=>applySeasonSettlement(current,input));}, []);

  const restoreBackup = useCallback((data: Store) => setStore(ensureFirmProfiles({ ...seedStore(), ...data })), []);
  const resetToSample = useCallback(() => {if(!bulkKey)setStore(installInterestDemoPack(seedStore(),todayIso()))}, [bulkKey]);

  const switchWorkspace = useCallback(async (mode: "old" | "new", screen="dashboard") => {
    if(!ready)throw Error("Your workspace is still opening.");
    if(bulkKey){
      // Wait for an in-flight module delta before writing the current snapshot.
      while(writingBulk.current)await new Promise(resolve=>setTimeout(resolve,25));
      if(!savedBulk.current)throw Error("Unable to verify saved data.");
      await writeBulkChanges(bulkKey,savedBulk.current,store);
      savedBulk.current=store;wantedBulk.current=store;
    }else if(!oldWorkspaceUnavailable&&!newWorkspaceUnavailable){
      window.localStorage.setItem(STORAGE_KEY,JSON.stringify(store));
    }
    // Preserve the per-tab mode even when a second tab changes the shared default.
    try{window.sessionStorage.setItem(WORKSPACE_TAB_KEY,workspaceFlag(mode))}catch{}
    try{window.localStorage.setItem(WORKSPACE_MODE_KEY,workspaceFlag(mode))}catch{}
    window.location.assign(workspaceLocation(window.location.href,screen,mode));
  },[ready,bulkKey,store,oldWorkspaceUnavailable,newWorkspaceUnavailable]);
  const copyOldToNew=useCallback(async()=>{
    if(!ready||workspaceMode!=="old"||!bulkKey||!savedBulk.current||copyingNew.current)throw Error("Open the imported Old Data first.");
    copyingNew.current=true;
    try{
      while(writingBulk.current)await new Promise(resolve=>setTimeout(resolve,25));
      await writeBulkChanges(bulkKey,savedBulk.current,store);
      savedBulk.current=store;wantedBulk.current=store;
      // Do not write or remove the legacy New Data entry; it remains the backup.
      const key="new-copy:"+crypto.randomUUID();
      await createNewWorkspaceCopy(bulkKey,store,window.localStorage,key);
      setNewCopyExists(true);
      try{window.sessionStorage.setItem(WORKSPACE_TAB_KEY,workspaceFlag("new"));window.localStorage.setItem(WORKSPACE_MODE_KEY,workspaceFlag("new"));}catch{}
      window.location.assign(workspaceLocation(window.location.href,"dashboard","new"));
    }finally{copyingNew.current=false;}
  },[ready,workspaceMode,bulkKey,store]);
  return useMemo(()=>({ store, ready, bulkTest:!!bulkKey, workspaceMode,newCopyExists,newWorkspaceUnavailable,copyOldToNew,switchWorkspace, oldWorkspaceUnavailable, create, update, remove, replace, settleSeason, cancelInvoice, restoreBackup, resetToSample }),[store,ready,bulkKey,workspaceMode,newCopyExists,newWorkspaceUnavailable,copyOldToNew,switchWorkspace,oldWorkspaceUnavailable,create,update,remove,replace,settleSeason,cancelInvoice,restoreBackup,resetToSample]);
}
