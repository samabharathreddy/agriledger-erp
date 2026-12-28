import {dueOf,num,text} from "./format";
import type {Row} from "./types";
/** Vyapar's default payment type is not proof of payment. Keep the original
 * field unchanged and derive the imported invoice's visible status from money. */
export function invoicePaymentStatus(row:Row):string{
 if(row.sourceImport!==true)return text(row.status)||"Unknown";
 if(row.status==="Cancelled"||/cancel/i.test(text(row.sourceStatus)+" "+text(row.sourceTransaction)))return "Cancelled";
 if(dueOf(row)<=0)return "Paid";
 return num(row.paid)+num(row.historicalPaymentApplied)>0?"Partial":"Credit";
}
export function importedPaymentLabel(row:Row):string{
 const status=invoicePaymentStatus(row);
 return status==="Partial"?"Part-paid":status;
}
