import {loanAccountPaymentProblem,loanReceiptReversalProblem,loanPostingOf} from "./loan-repayment";
import { isPaddyReceipt, paddyReceiptProblem, paddyOf } from "./paddy-settlement";
import { duplicatePaymentReference, receiptTargetBills, paymentModes, receiptFirm } from "./payment-receipt";
import { dueOf, num, text, totalsOf, todayIso, seasonOf } from "./format";
import {openInterestCharges,interestDueByInvoice} from "./interest-payments";
import type { Row } from "./types";
const round=(n:number)=>Math.round(n*100)/100;
export function ledgerBill(row:Row){
  if(row.status==="Cancelled")return {gross:0,returned:0,billed:0,settled:0,due:0};
  const gross=Math.max(0,totalsOf(row).total),returned=Math.min(gross,Math.max(0,num(row.returnedAmount)));
  const billed=round(gross-returned),due=round(Math.min(billed,dueOf(row)));
  return {gross,returned,billed,due,settled:round(billed-due)};
}
export function ledgerBillTotals(rows:Row[]){
  return rows.reduce((a,row)=>{const b=ledgerBill(row);return {gross:round(a.gross+b.gross),returned:round(a.returned+b.returned),billed:round(a.billed+b.billed),settled:round(a.settled+b.settled),due:round(a.due+b.due)};},{gross:0,returned:0,billed:0,settled:0,due:0});
}
export function oldestLedgerBills(rows:Row[]){
  return rows.filter(r=>dueOf(r)>0).slice().sort((a,b)=>text(a.date).localeCompare(text(b.date))||text(a.no).localeCompare(text(b.no))||a.id.localeCompare(b.id));
}
export function collectionPlan(rows:Row[],balance:number,amount:number,firstInvoiceId?:string,selectedBillIds?:readonly string[]){
  let left=round(Math.max(0,amount));
  const selected=selectedBillIds?new Set(selectedBillIds):null;
  const sorted=oldestLedgerBills(rows).filter(r=>!selected||selected.has(r.id));
  const ordered=firstInvoiceId?[...sorted.filter(r=>r.id===firstInvoiceId),...sorted.filter(r=>r.id!==firstInvoiceId)]:sorted;
  const split=ordered.flatMap(r=>{const take=round(Math.min(left,dueOf(r)));left=round(left-take);return take>0?[{id:r.id,no:text(r.no),amount:take,pendingAfter:round(dueOf(r)-take)}]:[];});
  const applied=round(split.reduce((s,r)=>s+r.amount,0));
  const other=round(Math.min(left,Math.max(0,balance-applied)));
  const advance=round(left-other);
  return {split,other,advance,after:round(balance-amount)};
}
/** Exact oldest-first receipt outcome including untouched outstanding bills. */
export function receiptAllocationPreview(rows:Row[],balance:number,amount:number,firstInvoiceId?:string,selectedBillIds?:readonly string[]){
 const plan=collectionPlan(rows,balance,amount,firstInvoiceId,selectedBillIds),map=new Map(plan.split.map(p=>[p.id,p]));
 const bills=oldestLedgerBills(rows).map(r=>{
  const b=ledgerBill(r),p=map.get(r.id),applied=p?.amount??0,after=p?.pendingAfter??b.due;
  return {id:r.id,no:text(r.no),date:text(r.date),season:seasonOf(text(r.date)),billed:b.billed,settledBefore:b.settled,dueBefore:b.due,applied,dueAfter:after,status:after<=0?"Closed":applied>0?"Part-paid":b.settled>0?"Partial · unchanged":"Unpaid · unchanged"};
 });
 return {plan,bills,closed:bills.filter(b=>b.dueAfter<=0).length,partPaid:bills.filter(b=>b.applied>0&&b.dueAfter>0).length,untouched:bills.filter(b=>b.applied===0).length,remainingBills:bills.filter(b=>b.dueAfter>0).length,remainingDue:round(bills.reduce((n,b)=>n+b.dueAfter,0))};
}
/** Read actual posted bill links only. Historical receipts may have no links. */
export function postedPaymentsForBill(bill:Row,receipts:Row[]){
 return receipts.filter(r=>r.status!=="Cancelled"&&r.status!=="Reversed"&&r.customer===bill.customer&&(text(r.firmId)||"main")===(text(bill.firmId)||"main")).flatMap(r=>{
  const allocations=Array.isArray(r.postedAllocations)?r.postedAllocations as PostedReceiptAllocation[]:[];
  const amount=round(allocations.filter(a=>a.invoiceId===bill.id).reduce((n,a)=>n+num(a.amount),0));
  return amount>0?[{id:r.id,no:text(r.no),date:text(r.date),mode:text(r.mode),amount}]:[];
 }).sort((a,b)=>a.date.localeCompare(b.date)||a.no.localeCompare(b.no));
}
export function printAccountAdjustment(balance:number,allBillDue:number,allSeasons:boolean,scope:string){
  return allSeasons&&scope!=="paid"?round(balance-allBillDue):0;
}

/** Paid is total bill settlement for backward compatibility, not necessarily money received. */
export const invoiceNonCashSettled=(r:Row)=>round(Math.max(0,num(r.advanceApplied))+Math.max(0,num(r.settlementDiscount))+Math.max(0,num(r.settlementWriteOff))+Math.max(0,num(r.historicalCropApplied)));
export const invoiceCashReceived=(r:Row)=>round(Math.max(0,num(r.paid)+(r.sourceImport===true?num(r.historicalPaymentApplied):0)-invoiceNonCashSettled(r)));
export const usableAdvance=(balance:number,total:number,tender:number)=>round(Math.min(Math.max(0,-balance),Math.max(0,total-tender)));
/** With a signed prior balance, remove advance applied from bill-settled to avoid counting it twice. */
export function invoiceAccountAfter(row:Row):number|null{
  if(row.previousBalance==null||text(row.previousBalance).trim()==="")return null;
  return round(num(row.previousBalance)+dueOf(row)+Math.max(0,num(row.advanceApplied)));
}
export function settlementRecovery(store:import("./types").Store):import("./types").Store{
  let changed=false;
  const settlements=(store.settlements??[]).map(s=>{
    if(s.firmId||num(s.received)<=0)return s;
    const matches=(store.receipts??[]).filter(r=>text(r.notes)===`Season settlement ${text(s.no)}, ${text(s.season)}`&&r.customer===s.customer&&r.date===s.date&&num(r.amount)===num(s.received));
    if(matches.length!==1)return s;
    const firm=text(matches[0].firmId)||"main";
    if(firm==="main"||!(store.firms??[]).some(f=>f.id===firm)||!(store.customers??[]).some(c=>c.name===s.customer&&(text(c.firmId)||"main")===firm))return s;
    changed=true;return {...s,firmId:firm,firmRecoveredFromReceipt:matches[0].id};
  });
  return changed?{...store,settlements}:store;
}
export type PostedReceiptAllocation={invoiceId:string;no:string;amount:number};
/** Resolve a receipt's verified active settlement, never by description or number. */
export function linkedReceiptSettlement(store:import("./types").Store,receipt:Row):Row|undefined{
 const matches=(store.settlements??[]).filter(s=>s.receiptId===receipt.id&&s.customer===receipt.customer&&(text(s.firmId)||"main")===(text(receipt.firmId)||"main")&&text(s.date)===text(receipt.date)&&s.status!=="Cancelled"&&s.status!=="Reversed"&&s.sourceImport!==true);
 return matches.length===1?matches[0]:undefined;
}
export function laterInterestDependsOnReceipt(store:import("./types").Store,receipt:Row,invoiceIds:ReadonlySet<string>):boolean{
 if(!invoiceIds.size)return false;
 const firm=receiptFirm(receipt),paymentAt=ledgerPostingTime(receipt);
 return (store.settlements??[]).some(s=>{
  if(s.receiptId===receipt.id||s.customer!==receipt.customer||receiptFirm(s)!==firm||s.status==="Cancelled"||s.status==="Reversed"||s.sourceImport===true||num(s.interest)<=0)return false;
  const at=ledgerPostingTime(s);
  const later=text(s.date)>text(receipt.date)||text(s.date)===text(receipt.date)&&at!==null&&paymentAt!==null&&at>paymentAt;
  return later&&(!Array.isArray(s.interestBillBreakdown)||s.interestBillBreakdown.some(a=>invoiceIds.has(text(a.id))&&num(a.interest)>0));
 });
}
const positiveMoney=(value:unknown)=>typeof value==="number"&&Number.isFinite(value)&&value>0&&Math.abs(value*100-Math.round(value*100))<.00001;
const nonnegativeMoney=(value:unknown)=>value===undefined||value===0||positiveMoney(value);
export function receiptReversalProblem(store:import("./types").Store,receipt:Row):string{
  if(receipt.sourceImport===true)return "Historical source Payment-In records are read-only; no live receipt was posted to reverse.";
  const loanProblem=loanReceiptReversalProblem(store,receipt);if(loanProblem||loanPostingOf(receipt))return loanProblem;
  if(paddyOf(receipt)?.payoutStatus==="Paid")return "Paddy payout already recorded. Reconcile the actual payout and crop return before reversal.";
  if(!Array.isArray(receipt.postedAllocations))return "Historical receipt has no verified allocation snapshot. Reconcile it before reversal.";
  if(text(receipt.notes).startsWith("Season settlement "))return "Reverse the linked season settlement as a whole, not its receipt.";
  const firm=text(receipt.firmId)||"main";
  const matches=(store.customers??[]).filter(c=>c.name===receipt.customer&&(text(c.firmId)||"main")===firm&&c.sourceImport!==true);
  const customer=matches.length===1?matches[0]:undefined;
  if(!customer)return "The farmer account was not found or is ambiguous.";
  const principal=receipt.postedAllocations as PostedReceiptAllocation[];
  const links=Array.isArray(receipt.postedInterestAllocations)?receipt.postedInterestAllocations:[];
  if(!positiveMoney(receipt.amount)||!nonnegativeMoney(receipt.otherDuePaid)||!nonnegativeMoney(receipt.unappliedAdvance)||principal.some(a=>!positiveMoney(a.amount))||new Set(principal.map(a=>a.invoiceId)).size!==principal.length||links.some(a=>!positiveMoney(a.amount))||new Set(links.map(a=>JSON.stringify([a.settlementId,a.invoiceId]))).size!==links.length||Math.abs(round(principal.reduce((n,a)=>n+a.amount,0)+links.reduce((n,a)=>n+a.amount,0)+num(receipt.otherDuePaid)+num(receipt.unappliedAdvance))-num(receipt.amount))>.005)return "Receipt allocations do not reconcile to the original payment. Review before reversal.";
  const charges=openInterestCharges(store.settlements??[],store.receipts??[],receipt.customer,firm);
  if(links.some(a=>!charges.some(c=>c.settlementId===a.settlementId&&c.invoiceId===a.invoiceId&&c.paid+.005>=a.amount)))return "A linked interest assessment is missing or changed. Review before reversal.";
  if(laterInterestDependsOnReceipt(store,receipt,new Set(principal.map(a=>a.invoiceId))))return "A later interest assessment depends on this bill balance. Reverse that assessment first.";
  if(num(receipt.unappliedAdvance)>Math.max(0,-num(customer.balance))+0.005)return "This receipt's advance has been used. Reverse the dependent bill first.";
  for(const a of receipt.postedAllocations as PostedReceiptAllocation[]){
    const bill=(store["sales-invoices"]??[]).find(r=>r.id===a.invoiceId&&(text(r.firmId)||"main")===firm);
    if(!bill||bill.customer!==receipt.customer||(text(bill.firmId)||"main")!==firm||bill.status==="Cancelled"||num(bill.returnedAmount)>0||num(bill.settlementDiscount)+num(bill.settlementWriteOff)>0||invoiceCashReceived(bill)+0.005<a.amount)return "A linked bill was cancelled, adjusted or no longer has enough payment. Reconcile it first.";
  }
  return "";
}
export type SettlementAllocation={invoiceId:string;cash:number;discount:number;writeOff:number};
export function settlementReversalProblem(store:import("./types").Store,row:Row):string{
  if(!Array.isArray(row.postedAllocations))return "Historical settlement has no verified posting snapshot. Reconcile it before reversal.";
  const firm=text(row.firmId)||"main";
  const latest=(store.settlements??[]).find(r=>r.customer===row.customer&&(text(r.firmId)||"main")===firm);
  if(latest?.id!==row.id)return "Reverse the latest settlement first.";
  if((store.receipts??[]).some(r=>r.id!==row.receiptId&&r.customer===row.customer&&(text(r.firmId)||"main")===firm&&Array.isArray(r.postedInterestAllocations)&&r.postedInterestAllocations.some(a=>a.settlementId===row.id)))return "Reverse payments applied to this settlement interest first.";
  const linked=(store.receipts??[]).find(r=>r.id===row.receiptId&&(text(r.firmId)||"main")===firm);
  if(num(row.received)>0&&!linked)return "Linked receipt is missing. Reconcile before reversal.";
  if(linked&&paddyOf(linked)?.payoutStatus==="Paid")return "Paddy payout already recorded. Reconcile the actual payout and crop return before reversal.";
  if(!(store.customers??[]).some(c=>c.name===row.customer&&(text(c.firmId)||"main")===firm))return "Farmer account missing.";
  for(const a of row.postedAllocations as SettlementAllocation[]){
    const b=(store["sales-invoices"]??[]).find(r=>r.id===a.invoiceId&&(text(r.firmId)||"main")===firm);
    if(!b||b.status==="Cancelled"||num(b.returnedAmount)>0||invoiceCashReceived(b)+.005<a.cash||num(b.settlementDiscount)+.005<a.discount||num(b.settlementWriteOff)+.005<a.writeOff)return "A linked bill was changed or returned. Reconcile before reversing the settlement.";
  }
  return "";
}

export function receiptPostingProblem(store:import("./types").Store,r:Row,allowZero=false):string{
  if(r.sourceImport===true)return "Historical source Payment-In records cannot be posted as live receipts.";
  if(isPaddyReceipt(r)&&(r.loanId!==undefined||r.loanPosting!==undefined))return "Crop adjustment cannot silently post a separate loan repayment.";
  const loanProblem=loanAccountPaymentProblem(store,r);if(loanProblem)return loanProblem;
  if(!Number.isFinite(Number(r.amount))||(isPaddyReceipt(r)||allowZero?num(r.amount)<0:num(r.amount)<=0)||Math.abs(num(r.amount)*100-Math.round(num(r.amount)*100))>0.00001)return "Enter a positive receipt amount with up to two decimal places.";
  const cropProblem=paddyReceiptProblem(store,r);if(cropProblem)return cropProblem;
  if(r.mode!==undefined&&!isPaddyReceipt(r)&&!paymentModes.includes(text(r.mode)))return "Choose a valid payment mode.";
  if(duplicatePaymentReference(store,r))return "This payment reference is already recorded in this firm. Check for a duplicate receipt.";
  if(r.date){
    const d=text(r.date),parsed=Date.parse(d+"T00:00:00Z");
    if(!/^\d{4}-\d{2}-\d{2}$/.test(d)||!Number.isFinite(parsed)||new Date(parsed).toISOString().slice(0,10)!==d||d>todayIso())return "Enter a valid receipt date, not in the future.";
    const firm=text(r.firmId)||"main";
    if(["sales-invoices","receipts","sales-returns","cash-advances","settlements"].some(module=>(store[module]??[]).some(x=>x.id!==r.id&&x.customer===r.customer&&(text(x.firmId)||"main")===firm&&x.status!=="Cancelled"&&x.status!=="Reversed"&&text(x.date)>d)))return "A later transaction already exists. Reconcile it before posting a backdated receipt.";
  }
  if(r.scopedBillIds!==undefined){
    const ids=r.scopedBillIds, firm=receiptFirm(r);
    if(!Array.isArray(ids)||!ids.length||ids.some(id=>typeof id!=="string"||!id)||new Set(ids).size!==ids.length||r.againstInvoice||r.againstInvoiceId)return "Choose a valid set of outstanding bills.";
    const interest=interestDueByInvoice(openInterestCharges(store.settlements??[],store.receipts??[],r.customer,firm));
    const eligible=receiptTargetBills(store,r.customer,firm).filter(b=>ids.includes(b.id)&&b.status!=="Reversed"&&(!r.date||text(b.date)<=text(r.date)));
    const customer=(store.customers??[]).filter(c=>c.name===r.customer&&receiptFirm(c)===firm&&c.sourceImport!==true);
    if(eligible.length!==ids.length||customer.length!==1)return "Selected invoices have changed or belong to another account. Select them again.";
    const limit=round(Math.min(Math.max(0,num(customer[0].balance)),eligible.reduce((n,b)=>n+dueOf(b)+(interest.get(b.id)??0),0)));
    if(num(r.amount)>limit+.005)return "Payment exceeds the selected unpaid bills. Choose whole account for other dues.";
  }
  if(r.againstInvoiceId&&!r.againstInvoice)return "Select an active invoice for this farmer.";
  if(r.againstInvoice){
    const firm=text(r.firmId)||"main";
    const interest=interestDueByInvoice(openInterestCharges(store.settlements??[],store.receipts??[],r.customer,firm));
    const matches=receiptTargetBills(store,r.customer,firm).filter(b=>r.againstInvoiceId?b.id===r.againstInvoiceId&&b.no===r.againstInvoice:b.no===r.againstInvoice);
    const invoice=matches.length===1?matches[0]:undefined;
    if(!invoice)return "Select an active invoice for this farmer.";
    if(num(r.amount)>dueOf(invoice)+(interest.get(invoice.id)??0)+.005&&r.excessOnAccount!==true)return "Amount exceeds this bill's due. Use Collect Payment with excess-on-account or create an on-account receipt.";
  }
  return "";
}
/** Keep original bill-date debit and put each recorded working-copy correction
 * on its own actual posting date. Do not manufacture an adjustment date if the
 * older snapshot lacks verifiable before/after history. */
export function historicalLedgerCorrections(row:Row){
 const total=totalsOf(row).total,delta=round(num(row.historicalAmountDelta));
 const empty={originalDebit:total,events:[] as {id:string;at:string;date:string;delta:number;reason:string}[]};
 if(row.sourceImport!==true||!Array.isArray(row.history))return empty;
 const events=empty.events.slice();
 const moneyValue=(v:string)=>Number(v.replace(/[₹,\s]/g,""));
 for(const [index,h] of row.history.entries()){
  if(!h||h.what!=="Bill amount corrected"||!Number.isFinite(Date.parse(text(h.at)))||!Array.isArray(h.details))continue;
  const d=h.details.find((x:unknown)=>text(x).startsWith("Bill amount: "));
  const parts=text(d).replace(/^Bill amount: /,"").split(" → ");if(parts.length!==2||!parts[0].trim()||!parts[1].trim())continue;
  const before=moneyValue(parts[0]),after=moneyValue(parts[1]);if(!Number.isFinite(before)||!Number.isFinite(after))continue;
  const change=round(after-before);if(Math.abs(change)<.005)continue;
  const at=text(h.at),date=new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Kolkata",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date(at));
  const reason=text(h.details.find((x:unknown)=>text(x).startsWith("Reason: "))).replace(/^Reason: /,"");
  events.push({id:row.id+":"+index,at,date,delta:change,reason});
 }
 if(!events.length||Math.abs(round(events.reduce((s,e)=>s+e.delta,0))-delta)>.005)return empty;
 return {originalDebit:round(total-delta),events};
}
/** Use captured posting time first. Historical date-only entries keep a deterministic fallback. */
export function ledgerPostingTime(r?:Row):number|null{
  if(!r)return null;
  // A source bill's later correction timestamp is not its original posting time.
  // Synthetic working-copy event rows carry their own explicit postedAt.
  if(r.sourceImport===true&&!text(r.postedAt)){
    const day=text(r.date).slice(0,10),clock=text(r.time);
    if(/^\d{4}-\d{2}-\d{2}$/.test(day)&&/^([01]\d|2[0-3]):[0-5]\d$/.test(clock)){
      const at=Date.parse(day+"T"+clock+":00+05:30");if(Number.isFinite(at))return at;
    }
    return null;
  }
  const h=Array.isArray(r.history)?r.history as {at?:string;what?:string}[]:[];
  const first=h.find(x=>x.what==="Created")??h[0];
  const raw=text(r.postedAt)||text(first?.at);
  const ms=Date.parse(raw);
  if(Number.isFinite(ms))return ms;
  const id=text(r.id);
  const generated=id.match(/^r([0-9a-z]{8})[0-9a-z]{1,5}$/i);
  if(generated){const n=parseInt(generated[1],36);if(n>1577836800000&&n<4102444800000)return n;}
  return null;
}
export function ledgerChronologicalCompare(a:{date:string;row?:Row;debit:number;id?:string},b:{date:string;row?:Row;debit:number;id?:string}){
  if(a.date!==b.date)return a.date.localeCompare(b.date);
  // A same-transaction settlement discount is posted after its payment.
  if(a.id?.startsWith("dis-")&&b.id?.startsWith("pay-")&&a.row?.receiptId===b.row?.id)return 1;
  if(b.id?.startsWith("dis-")&&a.id?.startsWith("pay-")&&b.row?.receiptId===a.row?.id)return -1;
  const at=ledgerPostingTime(a.row),bt=ledgerPostingTime(b.row);
  if(at!==null&&bt!==null&&at!==bt)return at-bt;
  // Unknown legacy timestamps cannot be mixed as if exact. Keep them first.
  if(at!==null&&bt===null)return 1;if(at===null&&bt!==null)return -1;
  return b.debit-a.debit||text(a.id).localeCompare(text(b.id));
}
