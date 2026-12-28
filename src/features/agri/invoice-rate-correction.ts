import { money,dueOf, hasActiveRateCorrections, invoiceRateCorrections, linesOf, num, originalLinesOf, text, todayIso, totalsOf, type InvoiceRateCorrection } from "./format";
import { farmerPostingProblem } from "./farmer-safeguards";
import { receiptLinksBill } from "./payment-receipt";
import { linkedReturns, returnFirmKey, roundMoney } from "./return-plan";
import type { Row,Store } from "./types";

export type RateCorrectionRequest={id:string;firmId:string;invoiceId:string;lineIndex:number;revisedRate:number;expectedRate:number;expectedTotal:number;expectedHistory:number;reason:string};
type ReversalRequest={id:string;firmId:string;invoiceId:string;correctionId:string;expectedTotal:number;expectedHistory:number;reason:string};
const validMoney=(n:unknown)=>typeof n==="number"&&Number.isFinite(n)&&n>=0&&Math.abs(n*100-Math.round(n*100))<1e-7;
const inFirm=(row:Row,firm:string)=>returnFirmKey(row)===firm;
const active=(r:Row)=>r.status!=="Reversed"&&r.status!=="Cancelled";
const invoiceOf=(store:Store,firm:string,id:string)=>{const matches=(store["sales-invoices"]??[]).filter(r=>r.id===id&&inFirm(r,firm));return matches.length===1?matches[0]:undefined;};
const noteKey=(n:InvoiceRateCorrection)=>n.id;
export function rateCorrectionBlock(store:Store,bill:Row|undefined,now=todayIso()):string{
 if(!bill)return "The invoice is not available.";
 const firm=returnFirmKey(bill);
 if(bill.sourceImport===true)return "Imported source invoices are read-only; migrate and reconcile them before posting a price correction.";
 if(bill.gstEnabled!==false||linesOf(bill).some(l=>num(l.gst)!==0))return "Tax invoices require the formal GST debit/credit-note workflow. Direct rate correction is unavailable.";
 if(text(bill.date)!==now)return "Only today's unpaid non-GST invoice may be corrected here. Older bills require a dated credit/debit-note workflow and interest reconciliation.";
 if(bill.status==="Cancelled"||bill.status==="Reversed"||bill.status==="Draft"||bill.billKind&&bill.billKind!=="sale"||!Number.isFinite(dueOf(bill))||dueOf(bill)<=0)return "Only an active unpaid sale invoice can be corrected.";
 if(num(bill.paid)!==0||num(bill.cashAtBilling)!==0||num(bill.advanceApplied)!==0||num(bill.settlementDiscount)!==0||num(bill.settlementWriteOff)!==0||num(bill.returnedAmount)!==0||receiptLinksBill(store,bill)||linkedReturns(store,bill).length)return "This bill already has payment, return or settlement activity. Reverse or reconcile those records first.";
 if(num(bill.interest)!==0||num(bill.discount)!==0||num(bill.freight)!==0)return "A bill-level discount, interest or freight allocation needs review before item-rate correction.";
 if((store.settlements??[]).some(r=>active(r)&&inFirm(r,firm)&&r.customer===bill.customer&&Array.isArray(r.interestBillBreakdown)&&r.interestBillBreakdown.some(x=>x?.id===bill.id||x?.invoiceId===bill.id)))return "Recorded interest must be reversed or reconciled before correcting the principal.";
 if((store.receipts??[]).some(r=>active(r)&&inFirm(r,firm)&&r.customer===bill.customer&&text(r.date)>=text(bill.date)&&!Array.isArray(r.postedAllocations)&&!text(r.againstInvoice)))return "An account payment is missing verified invoice allocations. Reconcile it before correcting the bill.";
 if((store["e-invoices"]??[]).some(r=>inFirm(r,firm)&&(r.invoiceId===bill.id||r.invoiceNo===bill.no)))return "This invoice has a linked e-invoice record and needs formal review.";
 const customers=(store.customers??[]).filter(r=>inFirm(r,firm)&&r.name===bill.customer&&r.sourceImport!==true);
 if(farmerPostingProblem(store,bill.customer,firm)||customers.length!==1||num(customers[0].balance)+.005<dueOf(bill))return "The farmer account is missing, duplicated or not reconciled with this invoice.";
 if(originalLinesOf(bill).some(l=>l.sourceAmount!==undefined||l.sourceTax!==undefined||!Number.isFinite(l.qty)||l.qty<=0||!Number.isFinite(l.rate)||l.rate<0))return "Item quantities or rates are not verified.";
 return "";
}
export function verifiedRateLimit(store:Store,bill:Row,lineIndex:number):{limit:number|null;problem:string}{
 const line=linesOf(bill)[lineIndex],firm=returnFirmKey(bill);
 if(!line)return {limit:null,problem:"Select a recorded item."};
 const ps=(store.products??[]).filter(p=>inFirm(p,firm)&&p.name===line.product);
 const product=ps[0],cap=num(product?.mrp);
 if(ps.length!==1||product.status==="Stopped"||!(cap>0)||!Number.isFinite(cap))return {limit:null,problem:"The exact product and applicable MRP must be verified in the selling firm's product master."};
 const bs=(store.batches??[]).filter(b=>inFirm(b,firm)&&b.product===line.product&&text(b.batchNo)===text(line.batch));
 const anyBatches=(store.batches??[]).some(b=>inFirm(b,firm)&&b.product===line.product);
 if(text(line.batch)||anyBatches){
   const batchCap=num(bs[0]?.mrp);
   if(!text(line.batch)||bs.length!==1||!(batchCap>0)||!Number.isFinite(batchCap))return {limit:null,problem:"The exact sold batch and its MRP must be verified."};
   return {limit:Math.min(cap,batchCap),problem:""};
 }
 return {limit:cap,problem:""};
}
export function rateCorrectionQuote(store:Store,input:RateCorrectionRequest,now=todayIso()){
 const bill=invoiceOf(store,input.firmId,input.invoiceId),problem=rateCorrectionBlock(store,bill,now);
 if(problem||!bill)return {problem};
 const line=linesOf(bill)[input.lineIndex];
 if(!line||!Number.isInteger(input.lineIndex)||input.lineIndex<0)return {problem:"Select a recorded item."};
 if(!validMoney(input.revisedRate))return {problem:"Enter a non-negative rate with up to two decimal places."};
 if(!Number.isFinite(input.expectedRate)||Math.abs(line.rate-input.expectedRate)>1e-7||totalsOf(bill).total!==input.expectedTotal||invoiceRateCorrections(bill).length!==input.expectedHistory)return {problem:"The invoice changed. Reopen the correction and review the latest amounts."};
 if(Math.abs(line.rate-input.revisedRate)<1e-7)return {problem:"Enter a different rate."};
 if(!input.id||!text(input.reason).trim()||text(input.reason).length>240)return {problem:"A clear correction reason (up to 240 characters) is required."};
 if(invoiceRateCorrections(bill).some(n=>n.id===input.id)||(store["invoice-rate-corrections"]??[]).some(r=>r.id===input.id))return {problem:"This correction was already recorded."};
 const limit=verifiedRateLimit(store,bill,input.lineIndex);
 if(limit.problem||limit.limit===null)return {problem:limit.problem};
 if(input.revisedRate>limit.limit)return {problem:"The revised rate exceeds the verified applicable MRP (including the sold batch)."};
 // Do not treat a markup on subsidised urea as a price-correction loophole.
 const product=(store.products??[]).find(r=>inFirm(r,input.firmId)&&r.name===line.product);
 if(input.revisedRate>line.rate&&(/urea|carbamide/i.test(line.product)||text(product?.hsn).startsWith("310210")||product?.subsidised===true))return {problem:"Upward rate correction is unavailable for subsidised or urea products; the applicable controlled price requires independent verification."};
 const before=totalsOf(bill).total;
 const changed=linesOf(bill).map((l,i)=>i===input.lineIndex?{...l,rate:input.revisedRate,listedUnitPrice:undefined,discountPercent:undefined}:l);
 const after=totalsOf({...bill,lines:changed,rateCorrections:[]}).total;
 const delta=roundMoney(after-before);
 if(!Number.isFinite(after)||after<=0||delta===0)return {problem:"This change must produce a positive revised invoice total and an actual bill amount difference after rounding."};
 return {problem:"",bill,line,limit:limit.limit,before,after,delta};
}
export function applyRateCorrection(store:Store,input:RateCorrectionRequest,by:string,at:string,now=todayIso()):Store{
 const q=rateCorrectionQuote(store,input,now);if(q.problem||!q.bill||!q.line||q.limit===undefined||q.before===undefined||q.after===undefined||q.delta===undefined)return store;
 const note:InvoiceRateCorrection={id:input.id,date:now,at,by,reason:text(input.reason).trim(),lineIndex:input.lineIndex,product:q.line.product,batch:text(q.line.batch),quantity:num(q.line.qty),priorRate:q.line.rate,revisedRate:input.revisedRate,mrpLimit:q.limit,priorTotal:q.before,revisedTotal:q.after,delta:q.delta};
 const amended={...q.bill,rateCorrections:[...invoiceRateCorrections(q.bill),note],history:[...(Array.isArray(q.bill.history)?q.bill.history:[]),{at,by,what:"Item rate correction",details:[`Item: ${note.product} · ${note.batch||"No batch"}`,`Rate: ${note.priorRate} → ${note.revisedRate}`,`Bill amount: ${money(note.priorTotal)} → ${money(note.revisedTotal)}`,`Balance due: ${money(note.priorTotal)} → ${money(note.revisedTotal)}`,`Difference: ${money(note.delta)}`,`Correction ${note.id}: ${note.reason}`]}]};
 const checked=totalsOf(amended).total;if(checked!==q.after)return store;
 return {...store,"sales-invoices":(store["sales-invoices"]??[]).map(r=>r===q.bill?amended:r),customers:(store.customers??[]).map(r=>inFirm(r,input.firmId)&&r.name===q.bill!.customer?{...r,balance:roundMoney(num(r.balance)+note.delta)}:r),"invoice-rate-corrections":[{...note,firmId:input.firmId,invoiceId:q.bill.id,invoiceNo:q.bill.no,customer:q.bill.customer,status:"Posted"},...(store["invoice-rate-corrections"]??[])]};
}
export function reverseRateCorrection(store:Store,input:ReversalRequest,by:string,at:string,now=todayIso()):Store{
 const invoice=invoiceOf(store,input.firmId,input.invoiceId);if(!invoice||rateCorrectionBlock(store,invoice,now)||!input.id||!text(input.reason).trim()||text(input.reason).length>240)return store;
 const notes=invoiceRateCorrections(invoice),n=notes.filter(x=>!x.reversedAt).at(-1);
 if(!n||noteKey(n)!==input.correctionId||notes.length!==input.expectedHistory||totalsOf(invoice).total!==input.expectedTotal||(store["invoice-rate-corrections"]??[]).some(r=>r.id===input.id))return store;
 const saved=(store["invoice-rate-corrections"]??[]).find(r=>r.id===n.id&&r.invoiceId===invoice.id&&inFirm(r,input.firmId)&&r.status==="Posted");if(!saved)return store;
 const reversed={...n,reversedAt:at,reversedBy:by,reversalReason:text(input.reason).trim()},amended={...invoice,rateCorrections:notes.map(x=>x.id===n.id?reversed:x),history:[...(Array.isArray(invoice.history)?invoice.history:[]),{at,by,what:"Item rate correction reversed",details:[`Correction ${n.id}`,`Bill amount: ${money(n.revisedTotal)} → ${money(n.priorTotal)}`,`Balance due: ${money(n.revisedTotal)} → ${money(n.priorTotal)}`,reversed.reversalReason]}]};
 const after=totalsOf(amended).total,delta=roundMoney(after-input.expectedTotal);
 if(after!==n.priorTotal||delta!==-n.delta)return store;
 return {...store,"sales-invoices":(store["sales-invoices"]??[]).map(r=>r===invoice?amended:r),customers:(store.customers??[]).map(r=>inFirm(r,input.firmId)&&r.name===invoice.customer?{...r,balance:roundMoney(num(r.balance)+delta)}:r),"invoice-rate-corrections":[{id:input.id,firmId:input.firmId,invoiceId:invoice.id,invoiceNo:invoice.no,customer:invoice.customer,date:now,at,by,reason:reversed.reversalReason,reverses:n.id,status:"Reversal",delta},...(store["invoice-rate-corrections"]??[]).map(r=>r===saved?{...saved,status:"Reversed",reversedAt:at,reversedBy:by,reversalReason:reversed.reversalReason}:r)]};
}
