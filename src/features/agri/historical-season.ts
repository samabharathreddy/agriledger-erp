import {sourceReceiptBalance} from "./historical-receipt-scope";
import {historicalPaymentPlan,postHistoricalPayment,type HistoricalAllocation} from "./historical-payment";
import {dueOf,money,num,text,todayIso,nextNumber,seasonOf} from "./format";
import {isPaddyReceipt} from "./paddy-settlement";
import {ledgerBill} from "./farmer-ledger-model";
import {isValidLedgerDate} from "./farmer-ledger-analytics";
import type {Row,Store} from "./types";
const round=(n:number)=>Math.round(n*100)/100;
type SeasonAllocation=HistoricalAllocation&{discount:number};
export type SeasonClose={label:string;promiseDate:string;discount:number;writeOff:boolean};
export function historicalSeasonPlan(store:Store,row:Row,now=todayIso()){
 const close=row.seasonClose as SeasonClose|undefined;
 const plan=historicalPaymentPlan(store,row,now);
 const fail=(problem:string)=>({problem,plan,allocations:[] as SeasonAllocation[],sourceFirm:"",discount:0,writtenOff:0,after:0,selectedDueBefore:0,selectedRemainingAfter:0});
 if(plan.problem||!plan.customer)return fail(plan.problem||"Select the farmer.");
 if(!close||!text(close.label).trim()||!Number.isFinite(close.discount)||close.discount<0||Math.abs(close.discount*100-Math.round(close.discount*100))>1e-6)return fail("Enter a valid settlement discount.");
 if(close.promiseDate&&(!isValidLedgerDate(close.promiseDate)||close.promiseDate<text(row.date)))return fail("Choose a promised date on or after the payment date.");
 // Only exact selected sale principal may be discounted; never loan or interest.
 const selected=Array.isArray(row.scopedBillIds)?new Set(row.scopedBillIds):null;
 if(!selected||selected.size===0)return fail("Select the bills for this season settlement.");
 const bills=(store["sales-invoices"]??[]).filter(b=>selected.has(b.id)&&b.sourceImport===true&&b.customer===plan.customer!.name&&b.status!=="Cancelled"&&b.status!=="Reversed").sort((a,b)=>text(a.date).localeCompare(text(b.date))||text(a.no).localeCompare(text(b.no))||a.id.localeCompare(b.id));
 const firms=[...new Set(bills.map(b=>text(b.sourceFirm)).filter(Boolean))];if(firms.length!==1)return fail("Select one source firm for this season settlement.");
 const cash=new Map((plan.principal??[]).map(a=>[a.invoiceId,a.amount]));
 const remaining=round(bills.reduce((n,b)=>n+dueOf(b)-(cash.get(b.id)??0),0));
 if(close.discount>remaining+.005||plan.advance||plan.other)return fail("Discount cannot exceed selected unpaid bill principal or apply to an advance.");
 if(close.writeOff&&!text(row.notes).trim())return fail("Enter the reason for writing off the amount.");
 if(close.writeOff&&num(plan.scopedInterestAfter)>0)return fail("Collect outstanding assessed interest first. Write-off is for selected principal only.");
 const total=close.writeOff?remaining:close.discount;
 if(total>num(plan.after)+.005)return fail("Discount exceeds the remaining farmer balance.");
 let left=total,disc=close.discount;
 const allocations:SeasonAllocation[]=[];
 for(const b of bills){
   const due=round(dueOf(b)-(cash.get(b.id)??0)),take=round(Math.min(due,left));
   if(take>0){const d=round(Math.min(disc,take));allocations.push({invoiceId:b.id,no:text(b.no),sourceFirm:text(b.sourceFirm),amount:take,discount:d,dueBefore:due,dueAfter:round(due-take)});disc=round(disc-d);left=round(left-take);}
 }
 return {problem:"",plan,allocations,sourceFirm:firms[0],discount:close.discount,writtenOff:round(total-close.discount),after:round(num(plan.after)-total),selectedDueBefore:round(bills.reduce((n,b)=>n+dueOf(b),0)+num(plan.scopedInterestBefore)),selectedRemainingAfter:round(remaining-total+num(plan.scopedInterestAfter))};
}
export function postHistoricalSeasonPayment(store:Store,row:Row,by:string,at:string,now=todayIso()):Store{
 const s=historicalSeasonPlan(store,row,now);
 if(s.problem||!s.plan.customer)return store;
 const next=postHistoricalPayment(store,row,by,at,now);
 if(next===store)return store;
 const c=s.plan.customer,close=row.seasonClose as SeasonClose,receipt=next.receipts.find(r=>r.id===row.id)!;
 const no=nextNumber(store.settlements??[],"no","ST"),promise=s.after>0?(close.promiseDate||text(c.promiseDate)):"";
 const details=[no+" · "+close.label,"Receipt "+text(receipt.no),"Discount "+money(s.discount),"Write-off "+money(s.writtenOff),"Balance "+money(c.balance)+" → "+money(s.after),"Promise "+(promise||"Not recorded"),...s.allocations.map(a=>a.no+" · "+a.sourceFirm+": "+money(a.dueBefore)+" → "+money(a.dueAfter))];
 const audit={at,by,what:"Season settlement recorded",details};
 const snapshot={label:close.label,no,promiseDate:promise,priorPromiseDate:text(c.promiseDate),discount:s.discount,writtenOff:s.writtenOff,carried:s.after,priorLastSettled:text(c.lastSettled),selectedDueBefore:s.selectedDueBefore,selectedRemainingAfter:s.selectedRemainingAfter};
 const allocationMap=new Map(s.allocations.map(a=>[a.invoiceId,a]));
 const existing=next.settlements?.find(v=>v.receiptId===receipt.id&&v.historicalTest===true);
 const summary:Row={...(existing??{id:"historical-season:"+receipt.id,interest:0,interestBillBreakdown:[],date:receipt.date,firmId:receipt.firmId,customer:c.name,historicalTest:true,historicalCustomerId:c.id,receiptId:receipt.id,status:"Posted"}),no,season:close.label,historicalSeasonClosure:true,historicalSourceFirm:s.sourceFirm||text(row.historicalSourceFirm)||text(existing?.historicalSourceFirm),dueBefore:c.balance,selectedDueBefore:s.selectedDueBefore,selectedRemainingAfter:s.selectedRemainingAfter,postedAt:receipt.postedAt,received:receipt.amount,mode:receipt.mode,notes:text(row.notes),discount:s.discount,writtenOff:s.writtenOff,carried:s.after,promiseDate:promise,priorPromiseDate:text(c.promiseDate),priorLastSettled:text(c.lastSettled),postedAllocations:s.allocations.map(a=>({invoiceId:a.invoiceId,cash:0,discount:a.discount,writeOff:round(a.amount-a.discount)})),history:[...(Array.isArray(existing?.history)?existing.history:[]),audit]};
 return {...next,receipts:next.receipts.map(r=>r.id===receipt.id?{...r,historicalSourceFirm:s.sourceFirm||r.historicalSourceFirm,seasonSettlement:snapshot,seasonDiscountAllocations:s.allocations,balanceAfter:s.after,...(sourceReceiptBalance(r)?{sourceReceiptBalance:{...sourceReceiptBalance(r)!,after:round(sourceReceiptBalance(r)!.after-s.discount-s.writtenOff)}}:{}),history:[...(Array.isArray(r.history)?r.history:[]),audit]}:r),customers:next.customers.map(r=>r.id===c.id?{...r,balance:s.after,promiseDate:promise,lastSettled:row.date,history:[...(Array.isArray(r.history)?r.history:[]),audit]}:r),"sales-invoices":next["sales-invoices"].map(b=>{const a=allocationMap.get(b.id);if(!a)return b;const updated={...b,historicalPaymentApplied:round(num(b.historicalPaymentApplied)+a.amount),settlementDiscount:round(num(b.settlementDiscount)+a.discount),settlementWriteOff:round(num(b.settlementWriteOff)+a.amount-a.discount),history:[...(Array.isArray(b.history)?b.history:[]),{...audit,details:[no,a.no+" · "+a.sourceFirm,"Principal due "+money(a.dueBefore)+" → "+money(a.dueAfter)]}]};return {...updated,status:dueOf(updated)<=.005?"Paid":ledgerBill(updated).settled>0?"Partial":"Credit"};}),settlements:[summary,...(next.settlements??[]).filter(v=>v.id!==existing?.id)]};
}

/** Settlement activity is dated by the payment, not by the older bills it settles. */
export function historicalSettlementActivity(rows:Row[],season:string){
 const history=rows.filter(r=>isValidLedgerDate(r.date)&&(season==="All seasons"||seasonOf(text(r.date))===season));
 const active=history.filter(r=>r.status!=="Reversed"&&r.status!=="Cancelled");
 return {history,moneyCollected:round(active.filter(r=>!isPaddyReceipt(r)).reduce((n,r)=>n+num(r.received),0)),cropAdjusted:round(active.filter(isPaddyReceipt).reduce((n,r)=>n+num(r.received),0)),discount:round(active.reduce((n,r)=>n+num(r.discount)+num(r.writtenOff),0))};
}
