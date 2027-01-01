import {invoiceDisplayTime} from "./invoice-time";
import {historicalCreditOriginLabel,historicalSourceOpenBillDue} from "./historical-firm-balance";
import {date, linesOf, money, text, num, totalsOf, displayPartyName } from "./format";
import {ledgerBill} from "./farmer-ledger-model";
import type {Row,Store} from "./types";
import {invoicePaymentStatus} from "./imported-invoice-status";
import type {PrintDoc} from "./print";
import {receiptFirm} from "./payment-receipt";
import {historicalCancellationOf} from "./historical-cancel";

const value=(raw:unknown)=>raw===undefined||raw===null||text(raw).trim()===""?"Not recorded":money(raw);
type HistoryRow={date:string;receipt:string;mode:string;principal:number;interest:number;reversed:boolean;nonCash:boolean};
export function historicalInvoicePaymentHistory(bill:Row,store:Store){
 const result:HistoryRow[]=[];
 const firm=text(bill.firmId)||"main";
 const direct=(store["vyapar-direct-payments"]??[]).find(r=>r.billId===bill.id&&(text(r.firmId)||"main")===firm&&(!text(r.sourceFirm)||r.sourceFirm===bill.sourceFirm)&&num(r.amount)>0);
 if(direct){
  let left=Math.min(num(direct.amount),num(bill.paid));
  for(const [mode,value] of [["Cash",num(direct.cash)],["UPI",num(direct.upi)]] as const){
   const amount=Math.max(0,Math.min(left,value));left-=amount;
   if(amount>0)result.push({date:text(direct.date)||text(bill.date),receipt:"Direct bill payment (source)",mode,principal:amount,interest:0,reversed:false,nonCash:false});
  }
 }
 if(Array.isArray(bill.sourceCreditLinks))for(const a of bill.sourceCreditLinks){if(text(a.sourceFirm)===text(bill.sourceFirm)&&num(a.amount)>0)result.push({date:text(bill.date),receipt:historicalCreditOriginLabel(store,text(a.creditId),text(bill.sourceFirm)),mode:"Firm credit applied (non-cash)",principal:num(a.amount),interest:0,reversed:false,nonCash:true});}
 const seen=new Set<string>();
 for(const r of [...(store.receipts??[]),...(store["receipt-reversals"]??[])]){
  if(seen.has(r.id)||r.customer!==bill.customer||(text(r.firmId)||"main")!==firm||r.status==="Cancelled")continue;
  seen.add(r.id);
  const exact=(a:{invoiceId?:unknown;sourceFirm?:unknown})=>a.invoiceId===bill.id&&(!text(a.sourceFirm)||text(a.sourceFirm)===text(bill.sourceFirm));
  const sumAmount=(source:unknown)=>Array.isArray(source)?source.filter(exact).reduce((n,a)=>n+num(a.amount),0):0;
  const principal=sumAmount(r.postedAllocations),interest=sumAmount(r.postedInterestAllocations),reversed=r.status==="Reversed";
  const crop=["Crop settlement","Paddy settlement"].includes(text(r.mode));
  if(principal>0||interest>0)result.push({date:text(r.date),receipt:text(r.no),mode:crop?"Crop adjustment (non-cash)":text(r.mode)||"Not recorded",principal,interest,reversed,nonCash:crop});
  const adjustments=Array.isArray(r.seasonDiscountAllocations)?r.seasonDiscountAllocations.filter(exact):[];
  for(const a of adjustments){
   if(num(a.discount)>0)result.push({date:text(r.date),receipt:text(r.no),mode:"Discount (non-cash)",principal:num(a.discount),interest:0,reversed,nonCash:true});
   if(num(a.amount)>num(a.discount))result.push({date:text(r.date),receipt:text(r.no),mode:"Write-off (non-cash)",principal:num(a.amount)-num(a.discount),interest:0,reversed,nonCash:true});
  }
 }
 return result.sort((a,b)=>a.date.localeCompare(b.date)||a.receipt.localeCompare(b.receipt)||Number(a.nonCash)-Number(b.nonCash));
}
export function historicalInvoiceDoc(row:Row,store:Store,mode:"bill"|"payment"|"challan"="bill"):PrintDoc{
 const bill=ledgerBill(row),totals=totalsOf(row),items=linesOf(row),cancel=historicalCancellationOf(row);
 const cancellationSummary:[string,string][]=cancel?[["Balance removed",money(cancel.dueBefore)],["Credit carried to account",money(cancel.creditAmount)],["Test refund recorded",money(cancel.refundAmount)],["Farmer balance after cancellation",money(cancel.balanceAfter)]]:[];
 const source=text(row.sourceFirm)||"Source firm not recorded";
 const working=row.historicalWorkingSale===true;
 const matching=(store.customers??[]).filter(r=>r.sourceImport===true&&r.name===row.customer&&(text(r.firmId)||"main")===(text(row.firmId)||"main"));
 const openDue=matching.length===1?historicalSourceOpenBillDue(store,matching[0],text(row.sourceFirm)):null;
 const common:PrintDoc={documentKind:"historical-source",sourceReferenceFirm:source,title:working?"Sale invoice — TEST ONLY":"Imported invoice — source copy",number:text(row.no),date:text(row.date),partyLabel:"Farmer",partyName:displayPartyName(row.customer||row.sourceName),meta:[["Source firm",source],["Payment status",invoicePaymentStatus(row)],["Source status",text(row.sourceStatus||row.status)],["Invoice date",date(row.date)||text(row.sourceDate)],["Time",invoiceDisplayTime(row)],...(cancel?[["Cancelled on",date(cancel.date)],["Cancellation reason",cancel.reason],["Settlement mode",cancel.mode],...(cancel.refundReference?[["Test refund reference",cancel.refundReference]]:[])] as [string,string][]:[])],note:working?(cancel?"Cancelled working-copy test invoice. No actual funds or goods were transferred.":"Working-copy test sale. Not a legally issued invoice or payment request."):cancel?"Cancelled in the imported working copy. Payments and original source values are retained. This is not a payment request or an issued tax invoice.":"Historical reference only. This is not an issued tax invoice, payment request, or new stock transaction."};
 if(mode==="challan")return {...common,title:"Delivery challan — historical preview",hidePrices:true,gstEnabled:false,...(items.length>0&&items.every(l=>Number.isFinite(l.qty)&&l.qty>0&&text(l.product)&&text(l.unit))?{sourceInvoice:{...row,__printKind:"challan"}}:{}),deliveryChallan:true,table:deliveryChallanTable(row),note:"Historical goods list only. Not a valid dispatch authorization."};
 if(mode==="payment"){
  const history=historicalInvoicePaymentHistory(row,store),active=history.filter(p=>!p.reversed);
  const monetary=active.filter(p=>!p.nonCash).reduce((n,p)=>n+p.principal,0),interest=active.reduce((n,p)=>n+p.interest,0),nonCash=active.filter(p=>p.nonCash).reduce((n,p)=>n+p.principal,0);
  return {...common,title:working?"Payment History — TEST ONLY":"Payment History — historical reference",summary:[["Recorded bill total",money(cancel?.netBefore??bill.billed)],["Recorded paid / settled",money(cancel?.settledBefore??bill.settled)],["Recorded pending",money(bill.due)],["Verified money allocated to principal",money(monetary)],...(interest>0?[["Interest paid / adjusted",money(interest)] as [string,string]]:[]),...(nonCash>0?[["Verified non-cash principal adjustment",money(nonCash)] as [string,string]]:[]),...cancellationSummary],table:{head:["Date","Receipt / status","Mode","Principal / adj.","Interest"],rows:history.map(p=>[date(p.date),p.receipt+(p.reversed?" · REVERSED":""),p.mode,money(p.principal),money(p.interest)]),right:[3,4]},note:"Verified invoice-ID allocations, direct bill payments and exact firm-credit links only. Reversed receipts are shown for history and excluded from totals. Older money without a recorded bill link is not guessed."};
 }
 return {...common,title:working?"Sale Bill — TEST ONLY":"Sale Bill",copy:text(row.copies)||"Original",sourceInvoice:row,table:{head:["Item","Qty","Unit rate","Tax","Amount"],rows:items.map(l=>[text(l.product)||"Item not recorded",l.qty>0?`${l.qty} ${text(l.unit)}`.trim():"Not recorded",value(l.rate),value(l.sourceTax),value(l.sourceAmount)]),right:[1,2,3,4]},summary:[["Subtotal",items.length?value(totals.taxable):"Not recorded"],["GST",items.length?value(totals.tax):"Not recorded"],["Bill Amount",money(totals.total)],...(num(row.historicalAmountDelta)?[["Previous bill amount",money(row.sourceTotal)] as [string,string],["Amount changed",money(row.historicalAmountDelta)] as [string,string]]:[]),...((cancel?.returnedBefore??bill.returned)>0?[["Return Amount",money(cancel?.returnedBefore??bill.returned)] as [string,string]]:[]),["Received / adjusted",money(cancel?.settledBefore??bill.settled)],["Balance",money(bill.due)],["Old Balance",openDue===null?"Not recorded":money(Math.max(0,openDue-bill.due))],["Current Balance",openDue===null?"Not recorded":money(openDue)],...cancellationSummary]};
}

/** Same goods-only table for browser fallback in both data modes. */
export function deliveryChallanTable(row:Row){
 return {head:["#","Item / batch / lot","Company","Mfg. date","Exp. date","Qty"],rows:linesOf(row).map((l,i)=>[String(i+1),[text(l.product)||"Not recorded",l.batch?"Batch: "+text(l.batch):"",l.lot?"Lot: "+text(l.lot):""].filter(Boolean).join(" · "),text(l.company)||"Not recorded",l.mfg?date(l.mfg):"Not recorded",l.expiry?date(l.expiry):"Not recorded",l.qty>0?`${l.qty} ${text(l.unit)}`.trim():"Not recorded"]),right:[5]};
}
/** Only explicit invoice-ID allocation (or a unique legacy invoice reference) counts as receipt history. */
export function invoicePaymentHistoryReceipts(store:Store,bill:Row){
 const uniqueRef=(store["sales-invoices"]??[]).filter(b=>receiptFirm(b)===receiptFirm(bill)&&b.customer===bill.customer&&text(b.no)===text(bill.no)&&(b.sourceImport===true)===(bill.sourceImport===true)).length===1;
 const seen=new Set<string>();return [...(store.receipts??[]),...(store["receipt-reversals"]??[])].filter(r=>{
  if(seen.has(r.id)||r.sourceImport===true||r.status==="Cancelled"||receiptFirm(r)!==receiptFirm(bill)||r.customer!==bill.customer)return false;
  seen.add(r.id);
  if(bill.sourceImport===true&&r.historicalTest!==true)return false;
  if(bill.sourceImport!==true&&r.historicalTest===true)return false;
  const allocation=(a:unknown)=>Array.isArray(a)&&a.some(v=>v.invoiceId===bill.id&&num(v.amount)>0&&(!text(v.sourceFirm)||text(v.sourceFirm)===text(bill.sourceFirm)));
  return allocation(r.postedAllocations)||allocation(r.postedInterestAllocations)||(!Array.isArray(r.postedAllocations)&&uniqueRef&&!!text(bill.no)&&text(r.againstInvoice)===text(bill.no)&&num(r.appliedAmount??r.amount)>0);
 });
}
export function invoiceHasPaymentHistory(store:Store,bill:Row):boolean{
 if(bill.sourceImport===true)return ledgerBill(bill).settled>0||num(historicalCancellationOf(bill)?.settledBefore)>0||historicalInvoicePaymentHistory(bill,store).length>0||invoicePaymentHistoryReceipts(store,bill).length>0;
 return num(bill.paid)>0||num(bill.advanceApplied)>0||invoicePaymentHistoryReceipts(store,bill).length>0;
}
