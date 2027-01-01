import {dueOf, money, num, text, todayIso, totalsOf} from "./format";
import {normalizeParty} from "./vyapar-archive-model";
import {hasCurrentHistoricalPaymentProjection,isHistoricalPaymentIn, PAYMENT_IMPORT_MODULE} from "./vyapar-test-data";
import type {Row,Store} from "./types";
import {sourceAccountDebitProof} from "./vyapar-account-debits";

type Allocation={invoiceId:string;no:string;sourceFirm:string;amount:number;dueBefore:number;dueAfter:number;allocationDate?:string};
type BillLink={receiptId:string;sourceHash:string;reference:string;date:string;amount:number;dueBefore:number;dueAfter:number;allocationDate?:string};
const cents=(v:unknown):number|null=>{
 if(typeof v!=="number"||!Number.isFinite(v)||Math.abs(v*100-Math.round(v*100))>0.00001||!Number.isSafeInteger(Math.round(v*100)))return null;
 return Math.round(v*100);
};
const rawCents=(v:unknown):number|null=>{
 const s=text(v).trim().replace(/[₹,\s]/g,"");
 if(!/^\d+(?:\.\d{1,2})?$/.test(s))return null;
 return cents(Number(s));
};
const isDate=(v:unknown):v is string=>typeof v==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v+"T00:00:00Z"))&&new Date(v+"T00:00:00Z").toISOString().slice(0,10)===v;
const firm=(r:Row)=>text(r.firmId)||"main";
const key=(r:Row,name:string)=>JSON.stringify([firm(r),name]);
const accountKey=(r:Row)=>key(r,text(r.name));
const nameKey=(r:Row)=>key(r,normalizeParty(text(r.sourceName)||text(r.name)));
const active=(r:Row)=>r.status!=="Cancelled"&&r.status!=="Reversed"&&!/cancel|void|revers/i.test(text(r.sourceStatus)+" "+text(r.sourceTransaction));
const sourceFirmKey=(v:unknown)=>{
 const k=text(v).toLowerCase().replace(/[^a-z0-9]/g,"");
 return k==="srivenkateswaraagro"?"srivenkateswara":k;
};
const history=(r:Row,at:string,what:string,details:string[]):Row=>({...r,history:[...(Array.isArray(r.history)?r.history:[]),{at,by:"System",what,details}]});
const links=(r:Row):BillLink[]=>Array.isArray(r.sourceReceiptAllocationLinks)?r.sourceReceiptAllocationLinks as BillLink[]:[];
/** Status Used means the source sale balance already includes the receipt. Only
 * explicitly Unused or explicitly partially used receipts have available tender.
 * No inference from payment mode or from the account discrepancy. */
export function unusedSourceReceiptAmount(r:Row):number{
 if(!isHistoricalPaymentIn(r)||!active(r))return 0;
 const amount=cents(r.amount);
 if(amount===null||amount<=0)return 0;
 const status=text(r.sourceStatus).trim().toLowerCase().replace(/[^a-z]/g,"");
 const raw=text(r.sourceBalanceRaw).trim();
 const unused=rawCents(raw);
 if(status==="unused"){
  if(raw&&raw!=="-"&&raw!=="—"&&unused!==amount)return 0;
  return amount/100;
 }
 if(["partial","partiallyused","partialused","partused"].includes(status)&&unused!==null&&unused>0&&unused<amount)return unused/100;
 return 0;
}
function appendIndex<T>(map:Map<string,T[]>,k:string,v:T){const a=map.get(k);if(a)a.push(v);else map.set(k,[v]);}

/** Reconcile existing source money to actual recorded invoices, oldest first.
 * Only verified available receipts and an independently recorded account gap
 * are used. The receipt date is the cutoff unless the original account equation
 * proves an unused advance; then later existing historical bills may be settled. Known source firms are respected;
 * a combined party receipt without a source-firm label is applied to the
 * same unique imported party's bills, retaining each bill's actual firm.
 * No new receipt, account balance, cashbook entry, stock or tax posting.
 * Existing allocations are durable; a changed source export is review-only
 * for an account previously allocated, rather than guessing source identity. */
export function reconcileUnusedSourceReceipts(store:Store,at=new Date().toISOString(),today=todayIso()):Store{
 if(!hasCurrentHistoricalPaymentProjection(store))return store;
 const summary=(store[PAYMENT_IMPORT_MODULE]??[]).find(r=>r.id==="vyapar-payment-import-summary");
 const sourceHash=text(summary?.sourceHash);
 if(summary?.status!=="loaded"||!sourceHash)return store;
 const accounts=(store.customers??[]).filter(c=>c.sourceImport===true),byId=new Map(accounts.map(c=>[c.id,c]));
 const names=new Map<string,Row[]>(),billsByAccount=new Map<string,Row[]>(),receiptsByCustomer=new Map<string,Row[]>();
 for(const c of accounts)appendIndex(names,nameKey(c),c);
 const invoices=store["sales-invoices"]??[];
 const counts=(rows:Row[])=>{const result=new Map<string,number>();for(const r of rows)result.set(r.id,(result.get(r.id)??0)+1);return result;};
 const invoiceCounts=counts(invoices),customerCounts=counts(store.customers??[]),receiptCounts=counts(store.receipts??[]);
 for(const b of invoices)if(b.sourceImport===true)appendIndex(billsByAccount,key(b,text(b.customer)),b);
 const allReceipts=store.receipts??[];
 for(const r of allReceipts)if(isHistoricalPaymentIn(r)&&byId.has(text(r.sourcePartyId)))appendIndex(receiptsByCustomer,text(r.sourcePartyId),r);
 const invoiceUpdates=new Map<string,Row>(),receiptUpdates=new Map<string,Row>();
 for(const [customerId,receipts] of receiptsByCustomer){
  const c=byId.get(customerId)!;
  const accountBalance=cents(c.balance);
  if(accountBalance===null||customerCounts.get(c.id)!==1||names.get(nameKey(c))?.length!==1||!text(c.name))continue;
  const allBills=billsByAccount.get(accountKey(c))??[];
  if(!allBills.length||allBills.some(b=>invoiceCounts.get(b.id)!==1)||receipts.some(r=>receiptCounts.get(r.id)!==1))continue;
  // If an archive has been replaced, preserve the prior allocation evidence but
  // do not try to match row numbers across different workbook versions.
  const oldLinks=allBills.flatMap(links);
  if(oldLinks.some(l=>!l||l.sourceHash!==sourceHash||!receipts.some(r=>r.id===l.receiptId)))continue;
  const availableByReceipt=new Map<string,number>();
  const priorByReceipt=new Map<string,Allocation[]>();
  const candidates=receipts.filter(r=>{
   if(r.sourceHash!==sourceHash||firm(r)!==firm(c)||r.customer!==c.name||!isDate(r.date)||r.date>today)return false;
   const original=Math.round(unusedSourceReceiptAmount(r)*100);if(original<=0)return false;
   const old=oldLinks.filter(l=>l.receiptId===r.id);
   if(r.sourceAutoAllocationVersion!==1){
    if(old.length||Array.isArray(r.postedAllocations)||num(r.sourceAutoAllocatedAmount)!==0)return false;
    availableByReceipt.set(r.id,original);return true;
   }
   const posted=Array.isArray(r.postedAllocations)?r.postedAllocations as Allocation[]:[];
   const already=cents(r.sourceAutoAllocatedAmount),left=cents(r.sourceAutoUnusedAfter);
   if(already===null||left===null||already<=0||left<=0||already+left!==original||!old.length||!posted.length)return false;
   if(old.some(l=>cents(l.amount)===null||l.amount<=0)||posted.some(a=>cents(a.amount)===null||a.amount<=0))return false;
   if(old.reduce((n,l)=>n+Math.round(l.amount*100),0)!==already||posted.reduce((n,a)=>n+Math.round(a.amount*100),0)!==already)return false;
   // Every previously posted amount must still match its exact original invoice
   // and link. Never reapply a cancelled bill's tender or an edited receipt.
   const linked=new Map<string,number>();for(const b of allBills){const l=links(b).filter(x=>x.receiptId===r.id);if(!l.length)continue;if(!active(b))return false;linked.set(b.id,l.reduce((n,x)=>n+Math.round(x.amount*100),0));}
   const postedByBill=new Map<string,number>();
   for(const a of posted){const b=allBills.find(x=>x.id===a.invoiceId);if(!b||text(b.no)!==a.no||text(b.sourceFirm)!==a.sourceFirm)return false;postedByBill.set(a.invoiceId,(postedByBill.get(a.invoiceId)??0)+Math.round(a.amount*100));}
   if(linked.size!==postedByBill.size||[...linked].some(([id,n])=>postedByBill.get(id)!==n))return false;
   availableByReceipt.set(r.id,left);priorByReceipt.set(r.id,posted);return true;
  });
  if(!candidates.length)continue;
  // A known valid bill snapshot is required for every active bill on the
  // account. We cannot use a guessed or incomplete total to allocate money.
  const activeBills=allBills.filter(active);
  if(activeBills.some(b=>cents(b.sourceDue)===null||num(b.sourceDue)<0||cents(num(b.historicalPaymentApplied))===null||cents(num(b.historicalAmountDelta))===null||cents(num(b.historicalReturnDueReduction))===null||cents(dueOf(b))===null||dueOf(b)>Math.max(0,totalsOf(b).total-num(b.returnedAmount))+.005))continue;
  const gap=activeBills.reduce((n,b)=>n+(cents(dueOf(b))??0),0)-accountBalance;
  const available=candidates.reduce((n,r)=>n+(availableByReceipt.get(r.id)??0),0);
  // If the source receipt would overstate the account credit, don't pretend
  // the discrepancy proves which money was already used.
  // Account debit evidence is an independent original source transaction,
  // not a balancing plug. Only extend the allowance when the full equation
  // independently proves the proposed unused receipts (including Payment-Out).
  const debitProof=sourceAccountDebitProof(store,c,today);
  const fullProof=debitProof!==null&&gap+debitProof===available;
  const provenGap=fullProof?available:gap;
  // If the entire original account equation proves the funds are still unused,
  // a receipt is also a genuine advance for later existing historical bills.
  // Without that evidence retain the strict receipt-date cutoff.
  if(provenGap<=0||available>provenGap||(!fullProof&&priorByReceipt.size>0))continue;
  let remainingGap=provenGap;
  const eligible=activeBills.filter(b=>b.historicalWorkingSale!==true&&isDate(b.date)&&b.date<=today&&text(b.sourceFirm)&&text(b.no)&&(normalizeParty(text(b.sourceName)||text(b.customer))===normalizeParty(text(c.sourceName)||text(c.name))||b.sourceResolvedPartyId===c.id&&b.sourceResolvedPartyHash===sourceHash))
   .sort((a,b)=>text(a.date).localeCompare(text(b.date))||text(a.no).localeCompare(text(b.no),undefined,{numeric:true})||a.id.localeCompare(b.id));
  for(const r of candidates.slice().sort((a,b)=>text(a.date).localeCompare(text(b.date))||num(a.sourceRow)-num(b.sourceRow)||a.id.localeCompare(b.id))){
   let left=Math.min(remainingGap,availableByReceipt.get(r.id)??0);
   const scope=sourceFirmKey(r.sourceFirm),allocation:Allocation[]=[];
   for(const original of eligible){
    if(left<=0)break;
    if((!fullProof&&text(original.date)>text(r.date))||scope&&sourceFirmKey(original.sourceFirm)!==scope)continue;
    const b=invoiceUpdates.get(original.id)??original, before=Math.round(dueOf(b)*100);
    if(before<=0)continue;
    const take=Math.min(before,left);
    const link:BillLink={receiptId:r.id,sourceHash,reference:text(r.sourceReferenceNo)||text(r.no),date:text(r.date),allocationDate:text(original.date)>text(r.date)?text(original.date):text(r.date),amount:take/100,dueBefore:before/100,dueAfter:(before-take)/100};
    const next:Row={...b,historicalPaymentApplied:(Math.round(num(b.historicalPaymentApplied)*100)+take)/100,sourceReceiptAllocationLinks:[...links(b),link]};
    next.status=dueOf(next)<=.005?"Paid":"Partial";
    if(Math.round(dueOf(next)*100)!==before-take)break;
    invoiceUpdates.set(b.id,history(next,at,"Existing payment allocated",["Payment reference "+link.reference+" · "+link.date,"Oldest unpaid invoice · "+text(b.sourceFirm)+(link.allocationDate!==link.date?" · Advance applied on bill date "+link.allocationDate:""),money(link.amount)+" already received; no new cash",money(link.dueBefore)+" → "+money(link.dueAfter)]));
    allocation.push({invoiceId:b.id,no:text(b.no),sourceFirm:text(b.sourceFirm),amount:link.amount,dueBefore:link.dueBefore,dueAfter:link.dueAfter,allocationDate:link.allocationDate});
    left-=take;remainingGap-=take;
   }
   const applied=allocation.reduce((n,a)=>n+Math.round(a.amount*100),0);
   if(!applied)continue;
   const unused=(availableByReceipt.get(r.id)??0)-applied;
   const amount=applied/100;
   const previous=priorByReceipt.get(r.id)??[],combined=[...previous,...allocation];
   const cumulative=(Math.round(num(r.sourceAutoAllocatedAmount)*100)+applied)/100;
   // Keep all source receipt fields including the original status and amount.
   // Only a local invoice linkage is added, so existing monetary totals stay exact.
   const updated:Row={...r,status:unused===0?"Used":"Partially Used",sourceAutoAllocationVersion:1,sourceAutoAllocatedAmount:cumulative,sourceAutoUnusedAfter:unused/100,postedAllocations:combined,ledgerAllocation:combined.map(a=>({no:a.no+" · "+a.sourceFirm,amount:a.amount})),notes:"Existing source payment allocated oldest-first in AgriLedger; no new collection."+(r.sourceDescription?" "+text(r.sourceDescription):"")};
   receiptUpdates.set(r.id,history(updated,at,"Existing payment allocated",["Source reference "+(text(r.sourceReferenceNo)||text(r.no)),money(amount)+" applied to "+allocation.length+" recorded bills",money(unused/100)+" remains unallocated","Account balance unchanged · "+money(c.balance),...allocation.map(a=>a.no+" · "+a.sourceFirm+" · "+money(a.amount))]));
  }
 }
 if(!invoiceUpdates.size)return store;
 return {...store,"sales-invoices":invoices.map(b=>invoiceUpdates.get(b.id)??b),receipts:allReceipts.map(r=>receiptUpdates.get(r.id)??r)};
}
