import {historicalCancellationCashbookEntries} from "./historical-cancel";
import {cropIntakeCashbook} from "./crop-intake-model";
import {cropMillCashbook} from "./crop-logistics-model";
import {historicalReceiptSourceLabel} from "./receipt-print-model";
import {loanPostingOf} from "./loan-repayment";
import {isPaddyReceipt} from "./paddy-settlement";
import {receiptFirm} from "./payment-receipt";
import {money,num,text} from "./format";
import type {Store} from "./types";
export type WorkingCashEntry={id:string;date:string;what:string;ref:string;mode:string;moneyIn:number;moneyOut:number};
const round=(v:number)=>Math.round((v+1e-8)*100)/100;
/** One operational cashbook for the imported working copy. Source archive
 * invoices/receipts and unrelated sample data do not post money a second time. */
export function historicalCashbookEntries(store:Store,firm:string):WorkingCashEntry[]{
 const scoped:Store=Object.fromEntries(Object.entries(store).map(([k,rows])=>[k,rows.filter(r=>receiptFirm(r)===firm)]));
 return [
   ...(scoped.receipts??[]).filter(r=>r.historicalTest===true&&r.sourceImport!==true&&!isPaddyReceipt(r)&&!["Cancelled","Reversed","Draft"].includes(text(r.status))).map(r=>({
      id:r.id,date:text(r.date),what:loanPostingOf(r)?`Loan repayment from ${text(r.customer)} · principal ${money(loanPostingOf(r)!.principalPaid)}, interest ${money(loanPostingOf(r)!.interestPaid)} · ${historicalReceiptSourceLabel(r)}`:`Test payment received from ${text(r.customer)} · ${historicalReceiptSourceLabel(r)}`,ref:text(r.no),mode:text(r.mode),moneyIn:num(r.amount),moneyOut:0})),
   ...cropIntakeCashbook(scoped,true),...cropMillCashbook(scoped,true),...historicalCancellationCashbookEntries(scoped),
   ...(scoped["sales-returns"]??[]).filter(r=>r.historicalReturn===true&&r.status==="Refunded"&&num(r.refundAmount)>0).map(r=>({id:"refund-"+r.id,date:text(r.date),what:`Recorded return refund to ${text(r.customer)} · ${text(r.sourceFirm)}`,ref:`${text(r.no)} · ${text(r.invoiceNo)}`,mode:r.refundMode==="Cash refund"?"Cash":r.refundMode==="UPI refund"?"UPI":"Bank transfer",moneyIn:0,moneyOut:num(r.refundAmount)})),
   ...(scoped["cash-advances"]??[]).filter(r=>r.historicalTest===true&&r.sourceImport!==true&&!["Cancelled","Reversed","Draft"].includes(text(r.status))).map(r=>({id:r.id,date:text(r.date),what:`Cash lent to ${text(r.customer)} · ${text(r.sourceFirm)}`,ref:text(r.no),mode:text(r.mode),moneyIn:0,moneyOut:num(r.amount)})),
 ].sort((a,b)=>b.date.localeCompare(a.date));
}
export function workingCashTotals(rows:WorkingCashEntry[]){
 const sum=(key:"moneyIn"|"moneyOut")=>round(rows.reduce((n,r)=>n+r[key],0));
 const moneyIn=sum("moneyIn"),moneyOut=sum("moneyOut");
 return {moneyIn,moneyOut,net:round(moneyIn-moneyOut),
  cashIn:round(rows.filter(r=>r.mode==="Cash").reduce((n,r)=>n+r.moneyIn,0)),
  upiIn:round(rows.filter(r=>r.mode==="UPI").reduce((n,r)=>n+r.moneyIn,0)),
  bankOtherIn:round(rows.filter(r=>r.mode!=="Cash"&&r.mode!=="UPI").reduce((n,r)=>n+r.moneyIn,0))};
}
