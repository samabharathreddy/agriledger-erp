import {historicalDigitalReferenceTaken} from "./historical-money-reference";
import { dueOf, nextNumber, num, text } from "./format";
import {openInterestCharges,interestDueByInvoice} from "./interest-payments";
import type { Row, Store } from "./types";
export const receiptFirm=(r:Record<string,unknown>)=>text(r.firmId)||"main";
export const receiptNumber=(store:Store,firm:string)=>nextNumber([...(store.receipts??[]),...(store["receipt-reversals"]??[])].filter(r=>receiptFirm(r)===firm),"no","RC");
export const paymentModes=["Cash","UPI","Card","Bank transfer","Cheque"];
export const eligibleReceiptBills=(store:Store,customer:unknown,firm:string)=>(store["sales-invoices"]??[]).filter(b=>receiptFirm(b)===firm&&b.customer===customer&&b.sourceImport!==true&&b.status!=="Cancelled"&&b.status!=="Reversed"&&dueOf(b)>0);
export const receiptTargetBills=(store:Store,customer:unknown,firm:string)=>{
 const interest=interestDueByInvoice(openInterestCharges(store.settlements??[],store.receipts??[],customer,firm));
 return (store["sales-invoices"]??[]).filter(b=>receiptFirm(b)===firm&&b.customer===customer&&b.sourceImport!==true&&b.status!=="Cancelled"&&b.status!=="Reversed"&&(dueOf(b)>0||(interest.get(b.id)??0)>0));
};
export const normalizedReference=(r:unknown)=>text(r).trim().toUpperCase().replace(/\s+/g,"");
export function duplicatePaymentReference(store:Store,row:Row){
 if(row.historicalTest===true&&historicalDigitalReferenceTaken(store,receiptFirm(row),row.mode,row.reference,row.id))return true;
 const ref=normalizedReference(row.reference);
 return paymentModes.includes(text(row.mode))&&row.mode!=="Cash"&&ref!==""&&(store.receipts??[]).some(r=>r.id!==row.id&&r.sourceImport!==true&&r.status!=="Reversed"&&r.status!=="Cancelled"&&receiptFirm(r)===receiptFirm(row)&&paymentModes.includes(text(r.mode))&&r.mode!=="Cash"&&normalizedReference(r.reference)===ref);
}
/** Reference-free repeats are warnings, not proof of a duplicate. A real
 * second payment can continue after the operator confirms this exact draft. */
export function receiptPossibleRepeat(store:Store,row:Row){
 if(!paymentModes.includes(text(row.mode))||!text(row.date)||num(row.amount)<=0)return false;
 const history=row.historicalTest===true;
 return (store.receipts??[]).some(r=>r.id!==row.id&&r.sourceImport!==true&&!["cancelled","reversed","draft","failed","pending","rejected","void"].includes(text(r.status).toLowerCase())&&receiptFirm(r)===receiptFirm(row)&&r.customer===row.customer&&(history?r.historicalTest===true&&!!row.historicalCustomerId&&r.historicalCustomerId===row.historicalCustomerId&&(!text(r.historicalSourceFirm)||!text(row.historicalSourceFirm)||r.historicalSourceFirm===row.historicalSourceFirm):r.historicalTest!==true&&(!row.customerId||!r.customerId||r.customerId===row.customerId))&&r.mode===row.mode&&r.date===row.date&&Math.round(num(r.amount)*100)===Math.round(num(row.amount)*100)&&(row.mode==="Cash"||!normalizedReference(r.reference)||!normalizedReference(row.reference)));
}
export function receiptLinksBill(store:Store,bill:Row){
 return (store.receipts??[]).some(r=>r.sourceImport!==true&&r.status!=="Cancelled"&&r.status!=="Reversed"&&receiptFirm(r)===receiptFirm(bill)&&r.customer===bill.customer&&(Array.isArray(r.postedAllocations)?r.postedAllocations.some(a=>a.invoiceId===bill.id&&num(a.amount)>0):text(r.againstInvoice)===text(bill.no)));
}
export type ReceiptAttachment={id:string;name:string;size:number;type:string};
export function receiptAttachments(value:unknown):ReceiptAttachment[]{
 return Array.isArray(value)?value.filter((f):f is ReceiptAttachment=>!!f&&typeof f.id==="string"&&typeof f.name==="string"&&Number.isSafeInteger(f.size)&&f.size>0&&f.size<=10*1024*1024&&typeof f.type==="string"):[];
}
