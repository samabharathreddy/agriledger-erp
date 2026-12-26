import { num, text } from "./format";
import { isValidLedgerDate } from "./farmer-ledger-analytics";
import { invoiceCashReceived,ledgerBill,postedPaymentsForBill } from "./farmer-ledger-model";
import { ledgerSeasonStart } from "./inside-ledger-ui";
import type { Row } from "./types";
export type InterestBillScope="all"|"season"|"carry";
export type InterestTerms={rate:number;period:"Monthly"|"Annual";start:string;end:string;scope:InterestBillScope;season:string};
const moneyRound=(n:number)=>Math.round(n*100)/100;
const day=(v:string)=>Date.parse(v+"T00:00:00Z")/86400000;
/** Simple interest, recalculated after each verified principal receipt.
 * Only still-open original sales bills qualify. No rate is assumed. */
export function pendingBillInterest(bills:Row[],receipts:Row[],settlements:Row[],terms:InterestTerms,today:string,customer:Row){
 const previousInterest=settlements.filter(r=>r.customer===customer.name&&(text(r.firmId)||"main")===(text(customer.firmId)||"main")&&num(r.interest)>0&&r.status!=="Reversed").map(r=>text(r.date)).filter(isValidLedgerDate).sort().at(-1);
 const scoped=bills.filter(r=>r.customer===customer.name&&(text(r.firmId)||"main")===(text(customer.firmId)||"main")&&ledgerBill(r).due>0&&r.status!=="Cancelled").filter(r=>{
  const start=ledgerSeasonStart(terms.season);
  if(terms.scope==="all"||terms.season==="All seasons"||!start)return true;
  if(!isValidLedgerDate(r.date))return false;
  const end=terms.season.startsWith("Rabi")?String(Number(start.slice(0,4))+1)+"-04-01":terms.season.startsWith("Kharif")?start.slice(0,4)+"-11-01":start.slice(0,4)+"-06-01";
  return terms.scope==="carry"?text(r.date)<start:text(r.date)>=start&&text(r.date)<end;
 });
 const principal=moneyRound(scoped.reduce((s,r)=>s+ledgerBill(r).due,0));
 const result={principal,count:scoped.length,interest:0,rows:[] as {id:string;no:string;date:string;due:number;interest:number;problem:string}[],problem:"",previousInterest};
 if(!Number.isFinite(terms.rate)||terms.rate<0||terms.rate>100){result.problem="Enter the agreed rate (0–100%).";return result}
 if(terms.rate===0)return result;
 if(!isValidLedgerDate(terms.start)||!isValidLedgerDate(terms.end)||terms.start>terms.end){result.problem="Choose an agreed start date and calculation date.";return result}
 if(previousInterest&&terms.start<previousInterest){result.problem="Interest was already posted through "+previousInterest+". Choose a later start date to avoid charging twice.";return result}
 const denominator=terms.period==="Monthly"?30:365;
 for(const r of scoped){
  const b=ledgerBill(r),links=postedPaymentsForBill(r,receipts);
  let problem="";
  if(!isValidLedgerDate(r.date))problem="Missing original bill date.";
  if(terms.start<today&&(r.sourceImport===true||customer.sourceImport===true))problem="Historical bill payment allocation is unavailable; only a prospective estimate is safe.";
  if(terms.start<today&&(num(r.returnedAmount)>0||num(r.settlementDiscount)>0||num(r.settlementWriteOff)>0))problem="Non-cash adjustment history requires reconciliation before retrospective interest.";
  if(terms.start<today&&Math.abs(moneyRound(links.reduce((n,p)=>n+p.amount,0))-invoiceCashReceived(r))>0.005)problem="Receipt allocation history does not reconcile to paid cash.";
  if(terms.start<today&&links.some(p=>!isValidLedgerDate(p.date)))problem="A payment allocation has no verified date.";
  let interest=0;
  if(!problem){
   const start=Math.max(day(terms.start),day(text(r.date))),end=day(terms.end);
   if(end>start){
    // Current principal plus later actual repayments reconstructs the balance at start.
    let balance=b.due+links.filter(p=>day(p.date)>start).reduce((n,p)=>n+p.amount,0),cursor=start,weighted=0;
    for(const p of links.filter(p=>day(p.date)>start&&day(p.date)<=end)){
     const at=day(p.date);weighted+=balance*(at-cursor);balance=moneyRound(balance-p.amount);cursor=at;
    }
    weighted+=balance*(end-cursor);interest=moneyRound(weighted*(terms.rate/100)/denominator);
   }
  }
  result.rows.push({id:r.id,no:text(r.no),date:text(r.date),due:b.due,interest,problem});
 }
 result.interest=moneyRound(result.rows.reduce((n,r)=>n+r.interest,0));
 if(result.rows.some(r=>r.problem))result.problem="Some bills lack verified payment history. Resolve them before posting interest.";
 return result;
}
