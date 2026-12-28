import {linesOf,num,text,totalsOf} from "./format";
import {ledgerBill} from "./farmer-ledger-model";
import {receiptFirm} from "./payment-receipt";
import type {Store} from "./types";
export function importedGInvoiceReviewData(store:Store,firm:string,id:string){
 const original=(store["sales-invoices"]??[]).find(r=>r.sourceImport===true&&receiptFirm(r)===firm&&r.id===id);
 if(!original)return null;
 const t=totalsOf(original),b=ledgerBill(original);
 return {kind:"Imported source review - NOT IRP JSON",notSubmitted:true,notPortalVerified:true,sourceFirm:text(original.sourceFirm)||"Not recorded",
  originalInvoice:text(original.no),originalDate:text(original.date),customer:text(original.customer),
  status:text(original.status),recordedTotal:t.total,recordedTaxable:t.taxable,recordedGst:t.tax,recordedTaxDifference:Math.round((t.total-t.taxable-t.tax)*100)/100,
  returned:b.returned,settled:b.settled,due:b.due,items:linesOf(original).map(l=>({name:l.product,batch:text(l.batch),qty:num(l.qty),unit:text(l.unit),recordedAmount:l.sourceAmount??null,recordedTax:l.sourceTax??null})),
  requiredReview:["Verify original supplier/source firm GSTIN and buyer details","Verify actual GST rates, taxable amounts and any credit notes against original documents","Confirm invoice eligibility and any IRP reference externally."]};
}
