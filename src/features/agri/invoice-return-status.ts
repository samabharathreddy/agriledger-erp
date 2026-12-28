import {num,totalsOf} from "./format";
import type {Row,Store} from "./types";
import {invoicePaymentStatus} from "./imported-invoice-status";
import {linkedReturns} from "./return-plan";

export const hasInvoiceReturn=(row:Row,store:Store):boolean=>num(row.returnedAmount)>0||linkedReturns(store,row).length>0;
export const invoiceReturnAmount=(row:Row,store:Store):number=>Math.max(0,num(row.returnedAmount),linkedReturns(store,row).reduce((total,r)=>total+Math.max(0,num(r.creditNoteAmount??r.amount)||totalsOf(r).total),0));
export const matchesInvoiceStatus=(row:Row,status:string,store:Store)=>status==="All"||(status==="Returns"?hasInvoiceReturn(row,store):invoicePaymentStatus(row)===status);
/** Each original invoice is counted once, even with multiple return receipts. */
export const countInvoiceStatus=(rows:Row[],status:string,store:Store)=>new Set(rows.filter(r=>matchesInvoiceStatus(r,status,store)).map(r=>r.id)).size;
