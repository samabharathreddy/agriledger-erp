import { hasActiveRateCorrections, linesOf, lineTaxable, lineTax, num, text, todayIso, totalsOf } from "./format";
import type { Line, Row, Store } from "./types";

export const RETURN_REASONS = ["Bought extra", "Wrong item given", "Damaged pack", "Leaking pack", "Near expiry", "Expired stock", "Other"] as const;
export const RETURN_SETTLEMENTS = ["Adjust in ledger", "Cash refund", "UPI refund", "Bank refund"] as const;
export type ReturnLine = Line & { sourceLineIndex?: number };
export type ReturnDraft = Record<string, unknown>;
export const roundMoney = (n: number) => Math.round((n + 1e-8) * 100) / 100;
const roundQty = (n: number) => Math.round(n * 1e6) / 1e6;
const grossOf = (line: Line) => lineTaxable(line) + lineTax(line);
export const returnFirmKey=(row:ReturnDraft|undefined)=>text(row?.firmId)||"main";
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
  (store["sales-returns"] ?? []).filter(r=>r.id!==excludeId && r.status!=="Cancelled" &&
    (r.invoiceId ? r.invoiceId===invoice.id : text(r.invoiceNo)===text(invoice.no) && text(r.customer)===text(invoice.customer) && returnFirmKey(r)===returnFirmKey(invoice)));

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
export function returnDraftLines(store: Store, invoice: Row, current?: ReturnDraft): ReturnLine[] {
  const availability=returnAvailability(store,invoice,text(current?.id)||undefined);
  const quantities=current ? allocateReturned(linesOf(invoice),linesOf(current),undefined).qty : [];
  return availability.map(({line,index})=>({...line,sourceLineIndex:index,qty:quantities[index]??0}));
}

export function returnSettlement(total: number, dueBefore: number, mode: string) {
  const dueReduction=roundMoney(Math.min(Math.max(0,total),Math.max(0,dueBefore)));
  const surplus=roundMoney(Math.max(0,total-dueReduction));
  const creditAmount=mode==="Adjust in ledger"?surplus:0;
  const refundAmount=mode==="Adjust in ledger"?0:surplus;
  return {dueReduction,creditAmount,refundAmount,ledgerAmount:roundMoney(dueReduction+creditAmount),dueAfter:roundMoney(Math.max(0,dueBefore-dueReduction))};
}
export const returnLedgerCredit = (row: Row) => row.ledgerAmount!==undefined ? num(row.ledgerAmount) : row.refundMode==="Adjust in ledger"?totalsOf(row).total:0;

/** Returns changing stock must never silently clamp negative stock or invent a missing batch. */
export function returnStockErrors(store:Store, draft:ReturnDraft, previous?:Row): string|undefined {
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
  const lines=allocation.qty.map((qty,i)=>({...sold[i],sourceLineIndex:i,qty})).filter(l=>l.qty>0);
  if(!lines.length)errors.lines=errors.lines??"Enter a return quantity for at least one item.";
  if(lines.some(l=>!l.product || num(l.rate)<0 || num(l.gst)<0))errors.lines="The original item has invalid price or tax details.";
  const mode=text(draft.refundMode)||"Adjust in ledger";
  if(!RETURN_SETTLEMENTS.includes(mode as typeof RETURN_SETTLEMENTS[number]))errors.refundMode="Choose a valid settlement mode.";
  if(requireDetails && draft.restock){
    const unsuitable=["Damaged pack","Leaking pack","Expired stock"].includes(text(draft.reason));
    const expired=lines.find(l=>{
      const expiry=text(l.expiry || (store.batches??[]).find(b=>b.product===l.product && b.batchNo===l.batch && returnFirmKey(b)===returnFirmKey(invoice))?.expiryDate);
      return /^\d{4}-\d{2}-\d{2}$/.test(expiry) && expiry<=text(draft.date);
    });
    if(unsuitable || expired)errors.restock="Damaged, leaking and expired items cannot be put back into saleable stock.";
  }
  const previousSame=previous && (previous.invoiceId?previous.invoiceId===invoice.id:text(previous.invoiceNo)===text(invoice.no));
  const oldTotal=previousSame?totalsOf(previous).total:0;
  const previousReturns=linkedReturns(store,invoice,text(draft.id)||undefined);
  const priorCredit=Math.max(0,roundMoney(Math.max(num(invoice.returnedAmount)-oldTotal,previousReturns.reduce((s,r)=>s+totalsOf(r).total,0))));
  const grossSold=sold.reduce((s,l)=>s+grossOf(l),0);
  // Freight and interest do not form part of the credit for physical goods returned.
  const goodsCap=Math.max(0,roundMoney(totalsOf(invoice).total-Math.max(0,num(invoice.freight))-(invoice.interestIncluded===true?Math.max(0,num(invoice.interest)):0)));
  const grossThis=lines.reduce((s,l)=>s+grossOf(l),0);
  const grossPrior=availability.reduce((s,a)=>s+grossOf({...a.line,qty:a.returned}),0);
  const cumulative=roundMoney(goodsCap * Math.min(1,grossSold>0?(grossPrior+grossThis)/grossSold:0));
  // Cumulative value less previous credit avoids per-return rounding drift.
  const total=roundMoney(Math.max(0,Math.min(cumulative-priorCredit,goodsCap-priorCredit)));
  const discount=Number((grossThis-total).toFixed(8));
  const priorApplied=Math.max(0,num(invoice.returnedAmount)-(previousSame && previous?.ledgerAmount!==undefined?oldTotal:0));
  const dueBefore=roundMoney(Math.max(0,totalsOf(invoice).total-num(invoice.paid)-priorApplied));
  const settlement=returnSettlement(total,dueBefore,mode);
  if(settlement.ledgerAmount>0 && (store.customers??[]).filter(c=>c.name===invoice.customer&&returnFirmKey(c)===returnFirmKey(invoice)).length!==1)
    errors.customer="The original farmer account is missing or ambiguous. Resolve it before posting ledger credit.";
  if(settlement.creditAmount>0 && text(invoice.customer).toLowerCase()==="walk-in customer")
    errors.refundMode="Walk-in bills cannot carry credit to a shared customer account. Choose a recorded refund mode.";
  const normalized:Row={...draft,id:text(draft.id),invoiceId:invoice.id,invoiceNo:text(invoice.no),customer:text(invoice.customer),
    firmId:returnFirmKey(invoice),gstEnabled:invoice.gstEnabled!==false,placeOfSupply:invoice.placeOfSupply,
    no:text(draft.no).trim(),lines,discount,freight:0,interest:0,interestIncluded:true,roundOffOn:false,restock:Boolean(draft.restock),
    refundMode:mode,...settlement,status:settlement.refundAmount>0?"Refunded":"Adjusted"};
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
