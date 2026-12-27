import { interestEligibility, type InterestPolicy, type CategoryInterestTerms, type InterestCategory } from "./interest-policy";
import { num, text } from "./format";
import { isValidLedgerDate } from "./farmer-ledger-analytics";
import { invoiceCashReceived,ledgerBill,postedPaymentsForBill } from "./farmer-ledger-model";
import { ledgerSeasonStart } from "./inside-ledger-ui";
import type { Row } from "./types";
export type InterestBillScope="all"|"season"|"carry";
export type InterestTerms={rate:number;period:"Daily"|"Monthly"|"Annual";start:string;end:string;scope:InterestBillScope;season:string;policy?:InterestPolicy;selectedIds?:string[];categoryTerms?:CategoryInterestTerms};
const moneyRound=(n:number)=>Math.round(n*100)/100;
const day=(v:string)=>Date.parse(v+"T00:00:00Z")/86400000;
/** Simple interest, recalculated after each verified principal receipt.
 * Only still-open original sales bills qualify. No rate is assumed. */
export function pendingBillInterest(bills:Row[],receipts:Row[],settlements:Row[],terms:InterestTerms,today:string,customer:Row,products:Row[]=[]){
 const previousInterest=settlements.filter(r=>r.customer===customer.name&&(text(r.firmId)||"main")===(text(customer.firmId)||"main")&&num(r.interest)>0&&r.status!=="Reversed").map(r=>text(r.date)).filter(isValidLedgerDate).sort().at(-1);
 const scoped=bills.filter(r=>r.customer===customer.name&&(text(r.firmId)||"main")===(text(customer.firmId)||"main")&&ledgerBill(r).due>0&&r.status!=="Cancelled").filter(r=>{
  const start=ledgerSeasonStart(terms.season);
  if(terms.scope==="all"||terms.season==="All seasons"||!start)return true;
  if(!isValidLedgerDate(r.date))return false;
  const end=terms.season.startsWith("Rabi")?String(Number(start.slice(0,4))+1)+"-04-01":terms.season.startsWith("Kharif")?start.slice(0,4)+"-11-01":start.slice(0,4)+"-06-01";
  return terms.scope==="carry"?text(r.date)<start:text(r.date)>=start&&text(r.date)<end;
 });
 const eligibility=scoped.map(r=>({bill:r,...(terms.policy?interestEligibility(r,products,terms.policy,terms.selectedIds??[]):{category:"",eligible:true,reason:""})}));
 const included=eligibility.filter(r=>r.eligible);
 const principal=moneyRound(included.reduce((s,r)=>s+ledgerBill(r.bill).due,0));
 const result={principal,count:included.length,totalPrincipal:moneyRound(scoped.reduce((s,r)=>s+ledgerBill(r).due,0)),excludedCount:scoped.length-included.length,interest:0,rows:[] as {id:string;no:string;date:string;due:number;interest:number;problem:string;category:string;eligible:boolean;reason:string;rate?:number;period?:"Daily"|"Monthly"|"Annual";start?:string}[],problem:"",previousInterest};
 if(!terms.categoryTerms&&(!["Daily","Monthly","Annual"].includes(terms.period)||!Number.isFinite(terms.rate)||terms.rate<0||terms.rate>100)){result.problem="Enter the agreed rate (0–100%).";return result}
 if(!terms.categoryTerms&&terms.rate===0){result.rows=eligibility.map(({bill:r,eligible,category,reason})=>({id:r.id,no:text(r.no),date:text(r.date),due:ledgerBill(r).due,interest:0,problem:"",category,eligible,reason}));return result;}
 if(!terms.categoryTerms&&(!isValidLedgerDate(terms.start)||!isValidLedgerDate(terms.end)||terms.start>terms.end)){result.problem="Choose an agreed start date and calculation date.";result.rows=eligibility.map(({bill:r,eligible,category,reason})=>({id:r.id,no:text(r.no),date:text(r.date),due:ledgerBill(r).due,interest:0,problem:"",category,eligible,reason}));return result}
 for(const {bill:r,category,eligible,reason} of eligibility){
  const b=ledgerBill(r),links=postedPaymentsForBill(r,receipts);
  if(!eligible){result.rows.push({id:r.id,no:text(r.no),date:text(r.date),due:b.due,interest:0,problem:"",category,eligible,reason});continue;}
  const individual=terms.categoryTerms?.[category as InterestCategory];
  const rate=terms.categoryTerms?Number(individual?.rate):terms.rate;
  const period=terms.categoryTerms?individual?.period:terms.period;
  const agreedStart=terms.categoryTerms?individual?.start??"":terms.start;
  if(terms.categoryTerms&&(!individual||typeof individual.rate!=="string"||!individual.rate.trim()||!Number.isFinite(rate)||rate<=0||rate>100||!["Monthly","Annual"].includes(period??"")||!isValidLedgerDate(agreedStart)||!isValidLedgerDate(terms.end)||agreedStart>terms.end)){
   result.rows.push({id:r.id,no:text(r.no),date:text(r.date),due:b.due,interest:0,problem:`Enter the agreed ${category.toLowerCase()} rate and start date.`,category,eligible,reason});continue;
  }
  const denominator=period==="Daily"?1:period==="Monthly"?30:365;
  let problem="";
  const priorThrough=settlements.filter(s=>s.customer===customer.name&&(text(s.firmId)||"main")===(text(customer.firmId)||"main")&&num(s.interest)>0&&s.status!=="Reversed"&&(!Array.isArray(s.interestBillBreakdown)||(s.interestBillBreakdown as {id:string;interest:number}[]).some(q=>q.id===r.id&&q.interest>0))).map(s=>text(s.date)).filter(isValidLedgerDate).sort().at(-1);
  if(priorThrough&&agreedStart<priorThrough)problem="Interest already posted through "+priorThrough+". Use a later start.";
  if(!isValidLedgerDate(r.date))problem="Missing original bill date.";
  if(agreedStart<today&&(r.sourceImport===true||customer.sourceImport===true))problem="Historical bill payment allocation is unavailable; only a prospective estimate is safe.";
  if(agreedStart<today&&(num(r.returnedAmount)>0||num(r.settlementDiscount)>0||num(r.settlementWriteOff)>0))problem="Non-cash adjustment history requires reconciliation before retrospective interest.";
  if(agreedStart<today&&Math.abs(moneyRound(links.reduce((n,p)=>n+p.amount,0))-invoiceCashReceived(r))>0.005)problem="Receipt allocation history does not reconcile to paid cash.";
  if(agreedStart<today&&links.some(p=>!isValidLedgerDate(p.date)))problem="A payment allocation has no verified date.";
  let interest=0;
  if(!problem){
   const start=Math.max(day(agreedStart),day(text(r.date))),end=day(terms.end);
   if(end>start){
    // Current principal plus later actual repayments reconstructs the balance at start.
    let balance=b.due+links.filter(p=>day(p.date)>start).reduce((n,p)=>n+p.amount,0),cursor=start,weighted=0;
    for(const p of links.filter(p=>day(p.date)>start&&day(p.date)<=end)){
     const at=day(p.date);weighted+=balance*(at-cursor);balance=moneyRound(balance-p.amount);cursor=at;
    }
    weighted+=balance*(end-cursor);interest=moneyRound(weighted*(rate/100)/denominator);
   }
  }
  result.rows.push({id:r.id,no:text(r.no),date:text(r.date),due:b.due,interest,problem,category,eligible,reason,rate,period,start:agreedStart});
 }
 result.interest=moneyRound(result.rows.reduce((n,r)=>n+r.interest,0));
 if(result.rows.some(r=>r.problem))result.problem=result.rows.find(r=>r.problem.startsWith("Enter the agreed"))?.problem||result.rows.find(r=>r.problem.includes("already posted"))?.problem||"Some bills lack verified payment history. Resolve them before posting interest.";
 return result;
}

export type InterestPaymentLink={settlementId:string;invoiceId:string;no:string;amount:number};
type InterestCharge={settlementId:string;invoiceId:string;no:string;date:string;charged:number;paid:number;due:number};
export function openInterestCharges(settlements:Row[],receipts:Row[],customer:unknown,firm:string):InterestCharge[]{
 const paid=new Map<string,number>();
 for(const r of receipts){if(r.customer!==customer||(text(r.firmId)||"main")!==firm||r.status==="Reversed"||r.status==="Cancelled"||!Array.isArray(r.postedInterestAllocations))continue;
  for(const a of r.postedInterestAllocations as InterestPaymentLink[]){const key=JSON.stringify([a.settlementId,a.invoiceId]);paid.set(key,moneyRound((paid.get(key)??0)+num(a.amount)));}
 }
 return settlements.filter(s=>s.customer===customer&&(text(s.firmId)||"main")===firm&&s.status!=="Reversed"&&Array.isArray(s.interestBillBreakdown)).flatMap(s=>(s.interestBillBreakdown as {id:string;no:string;interest:number}[]).filter(q=>num(q.interest)>0).map(q=>{const charged=moneyRound(num(q.interest)),p=moneyRound(paid.get(JSON.stringify([s.id,q.id]))??0);return {settlementId:s.id,invoiceId:q.id,no:q.no,date:text(s.date),charged,paid:p,due:moneyRound(Math.max(0,charged-p))};})).sort((a,b)=>a.date.localeCompare(b.date)||a.no.localeCompare(b.no)||a.settlementId.localeCompare(b.settlementId));
}
export function allocateInterestCharges(charges:InterestCharge[],amount:number):InterestPaymentLink[]{
 let left=moneyRound(Math.max(0,amount));return charges.flatMap(c=>{const applied=moneyRound(Math.min(left,c.due));left=moneyRound(left-applied);return applied>0?[{settlementId:c.settlementId,invoiceId:c.invoiceId,no:c.no,amount:applied}]:[];});
}
