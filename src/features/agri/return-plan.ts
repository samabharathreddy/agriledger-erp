import {historicalDigitalReferenceTaken} from "./historical-money-reference";
import {historicalCreditUsedByBill} from "./historical-firm-balance";
import {historicalStockChangePlan,type HistoricalStockChange} from "./historical-stock";
import { dueOf, hasActiveRateCorrections, linesOf, lineTaxable, lineTax, num, text, todayIso, totalsOf } from "./format";
import type { Line, Row, Store } from "./types";

export const RETURN_REASONS = ["Bought extra", "Wrong item given", "Damaged pack", "Leaking pack", "Near expiry", "Expired stock", "Other"] as const;
export const RETURN_SETTLEMENTS = ["Adjust in ledger", "Cash refund", "UPI refund", "Bank refund"] as const;
export type ReturnLine = Line & { sourceLineIndex?: number };
export type ReturnDraft = Record<string, unknown>;
export const roundMoney = (n: number) => Math.round((n + 1e-8) * 100) / 100;
const roundQty = (n: number) => Math.round(n * 1e6) / 1e6;
const grossOf = (line: Line) => lineTaxable(line) + lineTax(line);
export const returnFirmKey=(row:ReturnDraft|undefined)=>text(row?.firmId)||"main";
/** Non-cash settlements may become account credit, never be misreported as cash refunds. */
export function recordedCropAllocation(store:Store,invoice:Row){
 const linked=(store.receipts??[]).filter(r=>r.status!=="Reversed"&&r.status!=="Cancelled"&&r.customer===invoice.customer&&returnFirmKey(r)===returnFirmKey(invoice)&&["Crop settlement","Paddy settlement"].includes(text(r.mode))&&Array.isArray(r.postedAllocations)).reduce((n,r)=>n+(r.postedAllocations as {invoiceId:string;amount:number}[]).filter(a=>a.invoiceId===invoice.id).reduce((m,a)=>m+num(a.amount),0),0);
 return roundMoney(Math.max(0,linked,num(invoice.historicalCropApplied)));
}
/** Only saleable goods may enter stock. Imported batches use the original source firm. */
export function returnedGoodsSaleableProblem(store:Store,invoice:Row,lines:Line[],when:string,reason=""){
 if(["Damaged pack","Leaking pack","Expired stock"].includes(reason))return "Damaged, leaking and expired items cannot be put back into saleable stock.";
 if(lines.some(l=>{
  const linked=(store.batches??[]).find(b=>b.product===l.product&&b.batchNo===l.batch&&returnFirmKey(b)===returnFirmKey(invoice)&&(invoice.sourceImport!==true||text(b.sourceFirm)===text(invoice.sourceFirm)));
  const expiry=text(l.expiry||linked?.expiryDate);
  return /^\d{4}-\d{2}-\d{2}$/.test(expiry)&&expiry<=when;
 }))return "Expired items cannot be put back into saleable stock.";
 return "";
}
const sameItem = (a: Line, b: Line) => a.product === b.product && text(a.batch) === text(b.batch);
const samePrice = (a: Line, b: Line) => sameItem(a,b) && Math.abs(num(a.rate)-num(b.rate)) < 1e-6 && Math.abs(num(a.gst)-num(b.gst)) < 1e-6;

/** A stable original invoice ID takes priority. Never bind an ambiguous bill number. */
export function returnInvoice(store: Store, draft: ReturnDraft): Row | undefined {
  const rows=store["sales-invoices"] ?? [];
  if (draft.invoiceId) return rows.find((r) => r.id === draft.invoiceId && (!draft.invoiceNo || text(r.no) === text(draft.invoiceNo)) && (!draft.firmId || returnFirmKey(r)===returnFirmKey(draft)));
  if (!text(draft.invoiceNo)) return undefined;
  const matches=rows.filter(r => text(r.no)===text(draft.invoiceNo) && (!draft.firmId || returnFirmKey(r)===returnFirmKey(draft)));
  return matches.length===1 ? matches[0] : undefined;
}
export const linkedReturns = (store: Store, invoice: Row, excludeId?: string) =>
  (store["sales-returns"] ?? []).filter(r=>r.id!==excludeId && !["Cancelled","Reversed"].includes(text(r.status)) &&
    (r.invoiceId ? r.invoiceId===invoice.id : invoice.sourceImport!==true && text(r.invoiceNo)===text(invoice.no) && text(r.customer)===text(invoice.customer) && returnFirmKey(r)===returnFirmKey(invoice)));

/**
 * Allocate legacy return lines without source IDs deterministically, exact price first.
 * Current records carry sourceLineIndex, so identical product+batch lines with different
 * rates never steal each other's available quantity.
 */
export function allocateReturned(sold: Line[], returned: Line[], caps?: number[], strict=false): {qty: number[]; excess: boolean} {
  const qty=sold.map(()=>0); let excess=false;
  const max=sold.map((l,i)=>Math.max(0,caps?.[i] ?? num(l.qty)));
  for(const raw of returned){
    const line=raw as ReturnLine; let left=num(line.qty);
    if(left<0 || !Number.isFinite(Number(line.qty))){excess=true;continue;}
    if(left<=0)continue;
    const hasIndex=line.sourceLineIndex!==undefined && line.sourceLineIndex!==null;
    const index=Number(line.sourceLineIndex);
    const indexed=hasIndex && Number.isInteger(index) && sold[index] && samePrice(sold[index],line);
    const strictMatches=sold.map((_,i)=>i).filter(i=>samePrice(sold[i],line));
    const legacyMatches=sold.map((_,i)=>i).filter(i=>sameItem(sold[i],line) && !strictMatches.includes(i));
    const order=indexed?[index]:strict&&hasIndex?[]:[...strictMatches,...(strict?[]:legacyMatches)];
    for(const i of order){
      const take=Math.min(left,Math.max(0,max[i]-qty[i]));
      qty[i]=roundQty(qty[i]+take);left=roundQty(left-take);
      if(left<=0)break;
    }
    if(left>1e-6)excess=true;
  }
  return {qty,excess};
}

export function returnAvailability(store: Store, invoice: Row, excludeId?: string) {
  const sold=linesOf(invoice);
  const previous=linkedReturns(store,invoice,excludeId);
  const prior=allocateReturned(sold,previous.flatMap(linesOf));
  return sold.map((line,i)=>({line,index:i,sold:roundQty(num(line.qty)),returned:prior.qty[i],remaining:Math.max(0,roundQty(num(line.qty)-prior.qty[i]))}));
}
/** Source item values are recorded totals, not unit prices. Scale the sold
 * amount and tax by returned quantity; use cumulative cents to avoid drift. */
export function returnLineAtQuantity(line:Line,qty:number,prior=0):ReturnLine {
 const sold=num(line.qty),result:ReturnLine={...line,qty};
 if(line.sourceAmount!==undefined&&sold>0){
  const fraction=(q:number)=>Math.min(1,Math.max(0,q/sold));
  const part=(v:unknown)=>roundMoney(roundMoney(num(v)*fraction(prior+qty))-roundMoney(num(v)*fraction(prior)));
  result.sourceAmount=part(line.sourceAmount);result.sourceTax=part(line.sourceTax);
 }
 return result;
}
/** Restock imported goods only into a verified source shop and exact product/batch. */
export function historicalRestockProblem(store:Store,invoice:Row,lines:Line[]=linesOf(invoice)):string|undefined{
 if(invoice.sourceImport!==true)return;
 const plan=historicalStockChangePlan(store,invoice,lines.map(line=>({line,delta:num(line.qty)})));
 return plan.problem||undefined;
}
export function returnDraftLines(store: Store, invoice: Row, current?: ReturnDraft): ReturnLine[] {
  const availability=returnAvailability(store,invoice,text(current?.id)||undefined);
  const quantities=current ? allocateReturned(linesOf(invoice),linesOf(current),undefined).qty : [];
  return availability.map(({line,index,returned})=>({...returnLineAtQuantity(line,quantities[index]??0,returned),sourceLineIndex:index}));
}

export function returnSettlement(total: number, dueBefore: number, mode: string) {
  const dueReduction=roundMoney(Math.min(Math.max(0,total),Math.max(0,dueBefore)));
  const surplus=roundMoney(Math.max(0,total-dueReduction));
  const creditAmount=mode==="Adjust in ledger"?surplus:0;
  const refundAmount=mode==="Adjust in ledger"?0:surplus;
  return {dueReduction,creditAmount,refundAmount,ledgerAmount:roundMoney(dueReduction+creditAmount),dueAfter:roundMoney(Math.max(0,dueBefore-dueReduction))};
}
/** Register shows active financial movement; archived credit note value and
 * original allocations remain available in the detailed audit/print. */
export const RETURN_SETTLEMENT_COLUMNS = ["dueReduction","creditAmount","refundAmount"] as const;
export function returnRegisterAmount(row:Row,key:string):number|null{
 if(!RETURN_SETTLEMENT_COLUMNS.includes(key as typeof RETURN_SETTLEMENT_COLUMNS[number])||row.ledgerAmount===undefined)return null;
 if(row.status==="Cancelled"||row.status==="Reversed")return 0;
 return num(row[key]);
}
export const returnLedgerCredit = (row: Row) => ["Cancelled","Reversed"].includes(text(row.status))?0:row.ledgerAmount!==undefined ? num(row.ledgerAmount) : row.refundMode==="Adjust in ledger"?totalsOf(row).total:0;

/** Returns changing stock must never silently clamp negative stock or invent a missing batch. */
export function returnStockErrors(store:Store, draft:ReturnDraft, previous?:Row): string|undefined {
  const historicalWorking=draft.historicalStockVersion===1||previous?.historicalStockVersion===1;
  if(historicalWorking){
    const invoice=returnInvoice(store,draft.invoiceId?draft:previous??draft);
    if(!invoice||invoice.sourceImport!==true)return "Original imported bill is not available.";
    if(invoice.status==="Cancelled")return "The linked bill is cancelled; reverse the cancellation before changing its return.";
    const changes:HistoricalStockChange[]=[];
    for(const [entry,sign] of [[previous,-1],[draft,1]] as const)if(entry?.restock)for(const line of linesOf(entry))changes.push({line,delta:sign*num(line.qty)});
    return historicalStockChangePlan(store,invoice,changes).problem||undefined;
  }
  const firm=returnFirmKey(draft.firmId?draft:previous??draft);
  const deltas=new Map<string, {product:string;batch:string;delta:number}>();
  const add=(row:ReturnDraft|undefined,sign:number)=>{
    if(!row?.restock)return;
    for(const l of linesOf(row)){
      const key=JSON.stringify([l.product,text(l.batch)]);
      const prior=deltas.get(key)?.delta??0;
      deltas.set(key,{product:l.product,batch:text(l.batch),delta:roundQty(prior+sign*num(l.qty))});
    }
  };
  add(previous,-1);add(draft,1);
  const productDeltas=new Map<string,number>();
  for(const {product,batch,delta} of deltas.values()){
    if(Math.abs(delta)<1e-6)continue;
    productDeltas.set(product,roundQty((productDeltas.get(product)??0)+delta));
    if(batch){
      const matches=(store.batches??[]).filter(b=>b.product===product && text(b.batchNo)===batch && returnFirmKey(b)===firm);
      if(matches.length!==1) return `Batch ${batch} for ${product} is missing or duplicated. Correct inventory before changing saleable stock.`;
      if(num(matches[0].qty)+delta < -1e-6) return `Batch ${batch} has insufficient stock to reverse this return.`;
    }
  }
  for(const [product,delta] of productDeltas){
    if(Math.abs(delta)<1e-6)continue;
    const matches=(store.products??[]).filter(p=>p.name===product && returnFirmKey(p)===firm);
    if(matches.length!==1)return `Product ${product} is missing or duplicated. Correct inventory before changing saleable stock.`;
    if(num(matches[0].stock)+delta < -1e-6)return `Product ${product} has insufficient stock to reverse this return.`;
  }
}

export interface SalesReturnPlan {
  errors:Record<string,string>; invoice?:Row; row?:Row;
  availability?:ReturnType<typeof returnAvailability>; gross?:number; total?:number; discount?:number;
  dueBefore?:number; priorCredit?:number; dueReduction?:number; creditAmount?:number; refundAmount?:number; ledgerAmount?:number; dueAfter?:number;
}
/** All amounts are derived from immutable sold lines + prior returns, not current catalogue rates. */
export function prepareSalesReturn(store:Store,draft:ReturnDraft, {requireDetails=true,validateStock=true,isNew=false}: {requireDetails?:boolean;validateStock?:boolean;isNew?:boolean}={}):SalesReturnPlan {
  const errors:Record<string,string>={};
  const invoice=returnInvoice(store,draft);
  const previous=isNew?undefined:(store["sales-returns"]??[]).find(r=>r.id===draft.id);
  if(!invoice){errors.invoiceNo="Select a valid original invoice.";return {errors};}
  if(hasActiveRateCorrections(invoice)){errors.invoiceNo="Reverse or formally reconcile the linked item-rate correction before returning this bill.";return {errors};}
  if(num(invoice.settlementDiscount)+num(invoice.settlementWriteOff)>0){errors.invoiceNo="Reverse the linked settlement adjustment before returning this bill.";return {errors};}
  if(invoice.status==="Cancelled" || invoice.status==="Draft"){errors.invoiceNo="This invoice cannot be returned.";return {errors};}
  if(invoice.billKind && invoice.billKind!=="sale") {errors.invoiceNo="Select the original posted sales invoice, not a copy or draft.";return {errors};}
  if(previous?.status==="Reversed")errors.invoiceNo="Reversed credit notes are kept for history and cannot be edited.";
  if(previous && previous.ledgerAmount===undefined)errors.invoiceNo="This historical return has not been reconciled. Review its ledger and stock before editing.";
  if(previous && (previous.invoiceId ? previous.invoiceId!==invoice.id : text(previous.invoiceNo)!==text(invoice.no))){errors.invoiceNo="A saved return cannot be moved to another invoice.";}
  if(text(draft.customer) && text(draft.customer)!==text(invoice.customer))errors.customer="Return customer must match the original invoice.";
  if(requireDetails){
    const no=text(draft.no).trim(), date=text(draft.date);
    if(!no)errors.no="Return number is required.";
    else if((store["sales-returns"]??[]).some(r=>r.id!==draft.id && returnFirmKey(r)===returnFirmKey(invoice) && text(r.no).trim().toUpperCase()===no.toUpperCase())) errors.no="Return number already exists.";
    if(!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(Date.parse(date)) || new Date(date).toISOString().slice(0,10)!==date || date>todayIso() || (text(invoice.date) && date<text(invoice.date).slice(0,10))) errors.date="Return date must be between the original invoice date and today.";
    if(!text(draft.reason).trim())errors.reason="Choose a reason.";
  }
  const sold=linesOf(invoice);
  const availability=returnAvailability(store,invoice,text(draft.id)||undefined);
  const priorAllocation=allocateReturned(sold,linkedReturns(store,invoice,text(draft.id)||undefined).flatMap(linesOf));
  if(priorAllocation.excess)errors.lines="Earlier returns exceed or do not match the original sold items. Reconcile the existing credit notes before posting a new return.";
  const requested=linesOf(draft);
  const allocation=allocateReturned(sold,requested,availability.map(a=>a.remaining),true);
  if(allocation.excess)errors.lines="Return quantities must be from the original invoice and cannot exceed its remaining quantity.";
  const lines=allocation.qty.map((qty,i)=>({...returnLineAtQuantity(sold[i],qty,availability[i].returned),sourceLineIndex:i})).filter(l=>l.qty>0);
  if(!lines.length)errors.lines=errors.lines??"Enter a return quantity for at least one item.";
  const imported=invoice.sourceImport===true;
  if(imported){
    if(typeof invoice.sourceTotal!=="number"||!Number.isFinite(invoice.sourceTotal)||invoice.sourceTotal<0||typeof invoice.sourceDue!=="number"||!Number.isFinite(invoice.sourceDue)||invoice.sourceDue<0||invoice.sourceDue>invoice.sourceTotal)errors.invoiceNo="Original bill total or pending amount is not recorded accurately.";
    if(sold.some(l=>!Number.isFinite(l.qty)||l.qty<=0||typeof l.sourceAmount!=="number"||!Number.isFinite(l.sourceAmount)||l.sourceAmount<0||typeof l.sourceTax!=="number"||l.sourceTax<0||l.sourceTax>l.sourceAmount))errors.lines="Original item values are incomplete. Verify the source bill before returning products.";
  }
  if(lines.some(l=>!l.product || num(l.rate)<0 || num(l.gst)<0))errors.lines="The original item has invalid price or tax details.";
  const requestedMode=text(draft.refundMode)||"Adjust in ledger";
  let mode=requestedMode;
  if(!RETURN_SETTLEMENTS.includes(mode as typeof RETURN_SETTLEMENTS[number]))errors.refundMode="Choose a valid settlement mode.";
  if(requireDetails && draft.restock){
    const stockCondition=returnedGoodsSaleableProblem(store,invoice,lines,text(draft.date),text(draft.reason));
    if(stockCondition)errors.restock=stockCondition;
  }
  const previousSame=previous && (previous.invoiceId?previous.invoiceId===invoice.id:text(previous.invoiceNo)===text(invoice.no));
  const oldTotal=previousSame?totalsOf(previous).total:0;
  const previousReturns=linkedReturns(store,invoice,text(draft.id)||undefined);
  const priorCredit=Math.max(0,roundMoney(Math.max(num(invoice.returnedAmount)-oldTotal,previousReturns.reduce((s,r)=>s+totalsOf(r).total,0))));
  const grossSold=sold.reduce((s,l)=>s+grossOf(l),0);
  // Freight and interest do not form part of the credit for physical goods returned.
  const goodsCap=Math.max(0,roundMoney(Math.min(imported?grossSold:Infinity,totalsOf(invoice).total-Math.max(0,num(invoice.freight))-(invoice.interestIncluded===true?Math.max(0,num(invoice.interest)):0))));
  const grossThis=lines.reduce((s,l)=>s+grossOf(l),0);
  const grossPrior=availability.reduce((s,a)=>s+grossOf(returnLineAtQuantity(a.line,a.returned)),0);
  const cumulative=roundMoney(goodsCap * Math.min(1,grossSold>0?(grossPrior+grossThis)/grossSold:0));
  // Cumulative value less previous credit avoids per-return rounding drift.
  const total=roundMoney(Math.max(0,Math.min(cumulative-priorCredit,goodsCap-priorCredit)));
  const discount=Number((grossThis-total).toFixed(8));
  const priorApplied=Math.max(0,num(invoice.returnedAmount)-(previousSame && previous?.ledgerAmount!==undefined?oldTotal:0));
  const dueBefore=imported?roundMoney(dueOf(invoice)+(previousSame?num(previous?.dueReduction):0)):roundMoney(Math.max(0,totalsOf(invoice).total-num(invoice.paid)-priorApplied));
  if(imported&&total<=dueBefore+.005)mode="Adjust in ledger";
  const initialSettlement=returnSettlement(total,dueBefore,mode);
  const priorCreditRestored=imported?previousReturns.reduce((n,r)=>n+num(r.sourceCreditRestored),0):0;
  const sourceCreditRestored=imported?roundMoney(Math.min(initialSettlement.creditAmount+initialSettlement.refundAmount,Math.max(0,num(invoice.sourceCreditApplied)-priorCreditRestored))):0;
  const restoredFromRefund=Math.min(initialSettlement.refundAmount,sourceCreditRestored);
  const settlement={...initialSettlement,creditAmount:roundMoney(initialSettlement.creditAmount+restoredFromRefund),refundAmount:roundMoney(initialSettlement.refundAmount-restoredFromRefund),ledgerAmount:roundMoney(initialSettlement.ledgerAmount+restoredFromRefund)};
  if(imported){
    const party=(store.customers??[]).filter(c=>c.name===invoice.customer&&returnFirmKey(c)===returnFirmKey(invoice)&&c.sourceImport===true);
    if(party.length!==1)errors.customer="The original imported farmer could not be identified uniquely.";
    if(previous&&party.length===1&&num(previous.creditAmount)>0&&historicalCreditUsedByBill(store,party[0],"return:"+previous.id)&&Math.abs(num(previous.creditAmount)-settlement.creditAmount)>.005)errors.refundMode="This return credit has been applied to another bill; review the linked credit before changing its amount.";
    if(settlement.creditAmount+settlement.refundAmount>0&&(Math.abs(num(invoice.sourceTotal)-num(invoice.sourceDue)-num(invoice.paid))>.005||roundMoney(settlement.creditAmount+settlement.refundAmount)>roundMoney(num(invoice.paid)+num(invoice.historicalPaymentApplied))))errors.refundMode="A return above the original pending amount requires verified paid values. Review the source bill before refunding or carrying credit.";
    if(total>dueBefore+.005&&num(invoice.settlementDiscount)+num(invoice.settlementWriteOff)>0)errors.refundMode="Reverse the linked season discount or write-off before settling a return above the unpaid amount.";
    if(settlement.refundAmount>0&&recordedCropAllocation(store,invoice)>0)errors.refundMode="This bill includes a non-cash crop adjustment. Carry the refund as account credit, or reverse the linked crop adjustment first.";
    const refundReference=text(draft.refundReference).trim();
    if(requireDetails&&settlement.refundAmount>0&&mode!=="Cash refund"&&!refundReference)errors.refundReference="Enter the refund transaction reference.";
    if(requireDetails&&settlement.refundAmount>0&&refundReference&&historicalDigitalReferenceTaken(store,returnFirmKey(invoice),mode,refundReference,text(draft.id)))errors.refundReference="This refund reference is already recorded.";
    if(requireDetails&&settlement.refundAmount>0&&refundReference&&[...(store["sales-returns"]??[]),...(store["sales-invoices"]??[])].some(r=>r.id!==draft.id&&r.status!=="Reversed"&&returnFirmKey(r)===returnFirmKey(invoice)&&text(r.sourceFirm)===text(invoice.sourceFirm)&&((num(r.refundAmount)>0&&text(r.refundReference).trim().toLowerCase()===refundReference.toLowerCase())||(r.historicalCancellation&&typeof r.historicalCancellation==="object"&&num((r.historicalCancellation as Row).refundAmount)>0&&text((r.historicalCancellation as Row).refundReference).trim().toLowerCase()===refundReference.toLowerCase()))))errors.refundReference="This refund reference is already recorded for the source firm.";
    if(validateStock&&draft.restock){
     const stockProblem=historicalRestockProblem(store,invoice,lines);
     if(stockProblem)errors.restock=stockProblem;
    }
  }
  if(settlement.ledgerAmount>0 && (store.customers??[]).filter(c=>c.name===invoice.customer&&returnFirmKey(c)===returnFirmKey(invoice)).length!==1)
    errors.customer="The original farmer account is missing or ambiguous. Resolve it before posting ledger credit.";
  if(settlement.creditAmount>0 && text(invoice.customer).toLowerCase()==="walk-in customer")
    errors.refundMode="Walk-in bills cannot carry credit to a shared customer account. Choose a recorded refund mode.";
  const normalized:Row={...draft,sourceImport:false,historicalReturn:imported,id:text(draft.id),invoiceId:invoice.id,invoiceNo:text(invoice.no),customer:text(invoice.customer),
    firmId:returnFirmKey(invoice),...(imported?{historicalReturn:true,historicalStockVersion:previous?.restock&&previous.historicalStockVersion!==1?0:1,sourceFirm:invoice.sourceFirm,sourceInvoiceTotal:invoice.sourceTotal,sourceInvoiceDue:invoice.sourceDue,sourceCreditRestored}:{}),gstEnabled:imported?num(invoice.sourceTax)>0:invoice.gstEnabled!==false,placeOfSupply:invoice.placeOfSupply,
    no:text(draft.no).trim(),lines,discount,freight:0,interest:0,interestIncluded:true,roundOffOn:false,restock:Boolean(draft.restock),
    refundMode:imported&&settlement.refundAmount<=0&&settlement.creditAmount>0?"Adjust in ledger":mode,...(imported&&settlement.refundAmount<=0?{refundReference:""}:{}),...settlement,status:settlement.refundAmount>0?"Refunded":"Adjusted"};
  if(lines.length && validateStock){const error=returnStockErrors(store,normalized,previous);if(error)errors.restock=error;}
  return {errors,invoice,row:normalized,availability,gross:roundMoney(grossThis),total:totalsOf(normalized).total,discount,dueBefore,priorCredit,...settlement};
}

/** Do not display successful posting until the actual persisted note matches the validated plan. */
export function returnCommitMatches(saved:Row|undefined,expected:Row):boolean{
 if(!saved)return false;
 const keys=["id","invoiceId","invoiceNo","customer","no","date","reason","refundMode","refundReference","notes","status"];
 const moneyKeys=["dueReduction","creditAmount","refundAmount","ledgerAmount","dueAfter"];
 return keys.every(key=>text(saved[key])===text(expected[key]))&&returnFirmKey(saved)===returnFirmKey(expected)&&Boolean(saved.restock)===Boolean(expected.restock)&&JSON.stringify(linesOf(saved))===JSON.stringify(linesOf(expected))&&moneyKeys.every(key=>Math.abs(num(saved[key])-num(expected[key]))<.005)&&Math.abs(totalsOf(saved).total-totalsOf(expected).total)<.005;
}

/** The copied account may reverse a posted imported credit note, not delete source evidence.
 * An invalid/cancelled/reversed note or unavailable stock fails without changing the ledger. */
export function historicalReturnReversalProblem(store:Store,row:Row){
 const current=(store["sales-returns"]??[]).find(r=>r.id===row.id);
 if(!current||current.historicalReturn!==true||current.sourceImport===true||["Reversed","Cancelled"].includes(text(current.status)))return "Only an active imported credit note can be reversed.";
 const invoice=returnInvoice(store,current);
 if(!invoice||invoice.sourceImport!==true||invoice.status==="Cancelled")return "The original bill is missing or cancelled. Review its audit history.";
 if(current.ledgerAmount===undefined)return "The original ledger allocation is not recorded.";
 if(num(invoice.returnedAmount)+.005<totalsOf(current).total||num(invoice.historicalReturnDueReduction)+.005<num(current.dueReduction))return "The return amount no longer matches the original bill.";
 const account=(store.customers??[]).filter(c=>c.sourceImport===true&&c.name===current.customer&&returnFirmKey(c)===returnFirmKey(current));
 if(account.length!==1||!Number.isFinite(account[0].balance))return "The original farmer balance is not available.";
 if(num(current.creditAmount)>0&&historicalCreditUsedByBill(store,account[0],"return:"+current.id))return "This exact return credit has been used on another bill. Review the linked credit allocation before reversing.";
 return returnStockErrors(store,{},current)??"";
}
