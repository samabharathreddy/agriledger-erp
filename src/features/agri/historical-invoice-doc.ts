import {date, linesOf, money, text, num, totalsOf} from "./format";
import {ledgerBill,postedPaymentsForBill} from "./farmer-ledger-model";
import type {Row,Store} from "./types";
import {invoicePaymentStatus} from "./imported-invoice-status";
import type {PrintDoc} from "./print";

const value=(raw:unknown)=>raw===undefined||raw===null||text(raw).trim()===""?"Not recorded":money(raw);
export function historicalInvoiceDoc(row:Row,store:Store,mode:"bill"|"payment"|"challan"="bill"):PrintDoc{
 const bill=ledgerBill(row),totals=totalsOf(row),items=linesOf(row);
 const source=text(row.sourceFirm)||"Source firm not recorded";
 const common:PrintDoc={documentKind:"historical-source",sourceReferenceFirm:source,title:"Imported invoice — source copy",number:text(row.no),date:text(row.date),partyLabel:"Farmer",partyName:text(row.customer||row.sourceName),meta:[["Source firm",source],["Payment status",invoicePaymentStatus(row)],["Source status",text(row.sourceStatus||row.status)],["Source bill date",date(row.date)||text(row.sourceDate)]],note:"Historical reference only. This is not an issued tax invoice, payment request, or new stock transaction."};
 if(mode==="challan")return {...common,title:"Delivery challan — historical preview",table:{head:["Item","Quantity","Batch"],rows:items.map(l=>[text(l.product)||"Not recorded",l.qty>0?`${l.qty} ${text(l.unit)}`.trim():"Not recorded",text(l.batch)||"Not recorded"]),right:[1]},note:"Historical goods list only. Not a valid dispatch authorization."};
 if(mode==="payment"){
  const links=postedPaymentsForBill(row,store.receipts??[]);
  return {...common,title:"Payment History — historical reference",summary:[["Recorded bill total",money(bill.billed)],["Recorded paid / settled",money(bill.settled)],["Recorded pending",money(bill.due)]],table:{head:["Date","Receipt","Mode","Verified allocation"],rows:links.map(p=>[date(p.date),p.no,p.mode,money(p.amount)]),right:[3]},note:"Only verified invoice-ID allocations are listed. Imported account payments without an invoice allocation are not assigned to this bill."};
 }
 return {...common,title:"Sale Bill",sourceInvoice:row,table:{head:["Item","Qty","Unit rate","Tax","Amount"],rows:items.map(l=>[text(l.product)||"Item not recorded",l.qty>0?`${l.qty} ${text(l.unit)}`.trim():"Not recorded",value(l.rate),value(l.sourceTax),value(l.sourceAmount)]),right:[1,2,3,4]},summary:[["Source taxable",items.length?value(totals.taxable):"Not recorded"],["Source tax",items.length?value(totals.tax):"Not recorded"],["Original bill total",money(row.sourceTotal??totals.total)],...(num(row.historicalAmountDelta)?[["Amount correction",money(row.historicalAmountDelta)] as [string,string],["Current bill total",money(totals.total)] as [string,string]]:[]),...(bill.returned>0?[["Return credit",money(bill.returned)] as [string,string]]:[]),["Recorded paid / settled",money(bill.settled)],["Recorded pending",money(bill.due)]]};
}
