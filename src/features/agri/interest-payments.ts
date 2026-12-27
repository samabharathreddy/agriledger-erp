import { num, text } from "./format";
import type { Row } from "./types";
const moneyRound=(n:number)=>Math.round(n*100)/100;
export type InterestPaymentLink={settlementId:string;invoiceId:string;no:string;amount:number};
export type InterestCharge={settlementId:string;invoiceId:string;no:string;date:string;charged:number;paid:number;due:number};
export function openInterestCharges(settlements:Row[],receipts:Row[],customer:unknown,firm:string):InterestCharge[]{
 const paid=new Map<string,number>();
 for(const r of receipts){if(r.customer!==customer||(text(r.firmId)||"main")!==firm||r.status==="Reversed"||r.status==="Cancelled"||!Array.isArray(r.postedInterestAllocations))continue;
  for(const a of r.postedInterestAllocations as InterestPaymentLink[]){const key=JSON.stringify([a.settlementId,a.invoiceId]);paid.set(key,moneyRound((paid.get(key)??0)+num(a.amount)));}
 }
 return settlements.filter(s=>s.customer===customer&&(text(s.firmId)||"main")===firm&&s.status!=="Reversed"&&s.status!=="Cancelled"&&s.sourceImport!==true&&Array.isArray(s.interestBillBreakdown)).flatMap(s=>(s.interestBillBreakdown as {id:string;no:string;interest:number}[]).filter(q=>num(q.interest)>0).map(q=>{const charged=moneyRound(num(q.interest)),p=moneyRound(paid.get(JSON.stringify([s.id,q.id]))??0);return {settlementId:s.id,invoiceId:q.id,no:q.no,date:text(s.date),charged,paid:p,due:moneyRound(Math.max(0,charged-p))};})).sort((a,b)=>a.date.localeCompare(b.date)||a.no.localeCompare(b.no)||a.settlementId.localeCompare(b.settlementId));
}
export function allocateInterestCharges(charges:InterestCharge[],amount:number):InterestPaymentLink[]{
 let left=moneyRound(Math.max(0,amount));return charges.flatMap(c=>{const applied=moneyRound(Math.min(left,c.due));left=moneyRound(left-applied);return applied>0?[{settlementId:c.settlementId,invoiceId:c.invoiceId,no:c.no,amount:applied}]:[];});
}


/** Interest is cleared first, oldest assessed balance first; residual tender is principal. */
export function interestFirstPlan(charges:InterestCharge[],amount:number,rows:Row[]=[]){
 const dates=new Map(rows.map(r=>[r.id,text(r.date)]));
 const ordered=[...charges].sort((a,b)=>(dates.get(a.invoiceId)||a.date).localeCompare(dates.get(b.invoiceId)||b.date)||a.date.localeCompare(b.date)||a.no.localeCompare(b.no)||a.settlementId.localeCompare(b.settlementId));
 const links=allocateInterestCharges(ordered,amount);
 const interestPaid=moneyRound(links.reduce((n,a)=>n+a.amount,0));
 return {links,interestPaid,principalTender:moneyRound(Math.max(0,amount-interestPaid))};
}
export function interestDueByInvoice(charges:InterestCharge[]){
 const map=new Map<string,number>();for(const c of charges)map.set(c.invoiceId,moneyRound((map.get(c.invoiceId)??0)+c.due));return map;
}
