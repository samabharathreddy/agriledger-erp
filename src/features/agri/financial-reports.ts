import { num, text, totalsOf, dueOf } from "./format";
import { loanPostingOf, loanState, type LoanPosting } from "./loan-repayment";
import { receiptFirm } from "./payment-receipt";
import { isPaddyReceipt } from "./paddy-settlement";
import type { Row, Store } from "./types";

const cents=(v:unknown):number|null=>{
 if(typeof v!=="number"||!Number.isFinite(v)||v<0||!Number.isSafeInteger(Math.round(v*100))||Math.abs(v*100-Math.round(v*100))>0.00001)return null;
 return Math.round(v*100);
};
const rupees=(v:number)=>v/100;
const validDay=(v:string)=>/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v+"T00:00:00Z"))&&new Date(v+"T00:00:00Z").toISOString().slice(0,10)===v;
const active=(r:Row)=>!["Cancelled","Reversed","Draft"].includes(text(r.status));
const sameParty=(a:Row,b:Row)=>a.customer===b.customer&&receiptFirm(a)===receiptFirm(b);
const monetaryModes=new Set(["Cash","UPI","Card","Bank transfer","Bank","Cheque"]);
export type TenderType="Monetary"|"Non-cash crop"|"Unverified mode";
const tenderType=(r:Row):TenderType=>isPaddyReceipt(r)?"Non-cash crop":monetaryModes.has(text(r.mode))||/^split(?:\s|\(|$)/i.test(text(r.mode))?"Monetary":"Unverified mode";
const reversalDay=(r:Row)=>{
 const t=text(r.reversedAt);
 if(!t||!Number.isFinite(Date.parse(t)))return "";
 const parts=new Intl.DateTimeFormat("en-GB",{timeZone:"Asia/Kolkata",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(new Date(t));
 const p=Object.fromEntries(parts.map(x=>[x.type,x.value]));return p.year+"-"+p.month+"-"+p.day;
};

export type FinanceReview={kind:string;id:string;date:string;party:string;reference:string;amount:number|null;reason:string};
type BillCharge={settlement:Row;invoice:Row;amount:number;key:string};
export type FinancePosting={date:string;reference:string;party:string;account:string;category:"Bill interest"|"Loan interest"|"Loan principal"|"Loan disbursement";tender:TenderType;amount:number};
export type InterestBalance={key:string;party:string;reference:string;date:string;charged:number;paid:number;remaining:number};
export type LoanBalance={id:string;party:string;reference:string;date:string;given:number;recovered:number|null;remaining:number|null;assessed:number|null;interestPaid:number|null;interestRemaining:number|null;reason:string};

/** Firm scoped, source-linked reporting. Period activities use actual posting dates.
 * Outstanding figures always use current active posting history, not a period closing balance.
 * Review rows are excluded from verified income/remaining when their links are ambiguous.
 */
export function financeReport(store:Store,firm:string,from="",to="",history=false){
 const inPeriod=(d:string)=>validDay(d)&&(!from||d>=from)&&(!to||d<=to);
 const review:FinanceReview[]=[];
 const seenReview=new Set<string>();
 const addReview=(kind:string,r:Row,reason:string,amount:unknown=r.amount)=>{
   const id=kind+":"+r.id+":"+reason;
   if(seenReview.has(id))return;seenReview.add(id);
   const value=cents(amount);
   review.push({kind,id,date:text(r.date),party:text(r.customer)||"Unassigned",reference:text(r.no)||r.id,amount:value===null?null:rupees(value),reason});
 };
 const scoped=(name:string)=> (store[name]??[]).filter(r=>receiptFirm(r)===firm&&(!history||r.sourceImport===true||r.historicalTest===true));
 const historicalParty=(r:Row)=>scoped("customers").find(c=>c.sourceImport===true&&c.id===r.historicalCustomerId&&c.name===r.customer);
 const matchesPosting=(a:Row,b:Row)=>sameParty(a,b)&&(!history||(a.historicalTest===true&&b.historicalTest===true&&a.historicalCustomerId===b.historicalCustomerId&&!!historicalParty(a)));
 const matchesLoan=(r:Row,l:Row)=>matchesPosting(r,l)&&(!history||text(r.historicalSourceFirm)===text(l.sourceFirm));
 const uniqueActive=(name:string,kind:string,excluded?:Set<string>)=>{
   const rows=scoped(name).filter(r=>active(r)&&!(excluded?.has(r.id)));
   const counts=new Map<string,number>();for(const r of rows)counts.set(r.id,(counts.get(r.id)??0)+1);
   return rows.filter(r=>{if((counts.get(r.id)??0)>1){addReview(kind,r,"Duplicate record ID; not included.");return false;}return true;});
 };
 const reversedReceipts=new Set([...scoped("receipt-reversals"),...scoped("receipts").filter(r=>r.status==="Reversed")].map(r=>r.id));
 const reversedSettlements=new Set([...scoped("settlement-reversals"),...scoped("settlements").filter(r=>r.status==="Reversed")].map(r=>r.id));
 const invoices=uniqueActive("sales-invoices","Invoice");
 const billMap=new Map(invoices.map(r=>[r.id,r]));
 const receipts=uniqueActive("receipts","Payment",reversedReceipts);
 const settlements=uniqueActive("settlements","Interest assessment",reversedSettlements);
 const loans=uniqueActive("cash-advances","Loan");
 const partyReceipts=new Map<string,Row[]>();
 const rawPartyReceipts=new Map<string,Row[]>();
 for(const r of scoped("receipts").filter(r=>active(r)&&!reversedReceipts.has(r.id)&&r.sourceImport!==true)){const n=text(r.customer),arr=rawPartyReceipts.get(n)??[];arr.push(r);rawPartyReceipts.set(n,arr);}
 const loanIds=new Map(loans.map(r=>[r.id,r]));
 for(const r of receipts){
   if(r.sourceImport===true)continue;
   const name=text(r.customer);const arr=partyReceipts.get(name)??[];arr.push(r);partyReceipts.set(name,arr);
 }
 const ledger:FinancePosting[]=[];
 const addPosting=(r:Row,account:string,category:FinancePosting["category"],p:number)=>{
   if(p<=0||!inPeriod(text(r.date)))return;
   ledger.push({date:text(r.date),reference:text(r.no)||r.id,party:text(r.customer)||"Unassigned",account,category,tender:tenderType(r),amount:rupees(p)});
 };
 let billAssessed=0, loanAssessed=0, loanGiven=0, loanPrincipalRecovered=0, loanGivenLifetime=0, loanRemaining=0, loanInterestRemaining=0, unverifiedLoans=0;
 const receiptsByCharge=new Map<string,{row:Row;amount:number}[]>();
 const charges=new Map<string,BillCharge>();
 const uncertainChargeKeys=new Set<string>();
 const currentChargeBalances:InterestBalance[]=[];
 const loanBalances:LoanBalance[]=[];
 const key=(s:string,b:string)=>JSON.stringify([s,b]);

 // A legacy seasonal interest debit is evidence of an assessment, not evidence of a specific bill or collection.
 for(const s of settlements){
   const amount=cents(s.interest);
   if(s.sourceImport===true){if(num(s.interest)>0)addReview("Interest assessment",s,"Imported interest is not a verified posting.",s.interest);continue;}
   if((amount??0)===0&&!Array.isArray(s.interestBillBreakdown))continue;
   if(amount===null||!validDay(text(s.date))||!Array.isArray(s.interestBillBreakdown)){
     if(num(s.interest)>0||Array.isArray(s.interestBillBreakdown))addReview("Interest assessment",s,"No verified bill-level assessment breakdown.",s.interest);
     continue;
   }
   const seen=new Set<string>(), pending:BillCharge[]=[];
   let bad=false;
   for(const x of s.interestBillBreakdown as {id?:unknown;no?:unknown;interest?:unknown;sourceFirm?:unknown}[]){
     if(!x||typeof x!=="object"){bad=true;break;}
     const p=cents(x.interest);
     if(p===0)continue;
     const id=text(x.id),b=billMap.get(id);
     if(p===null||!id||seen.has(id)||!b||!sameParty(s,b)||(history?b.sourceImport!==true||s.historicalTest!==true||!historicalParty(s)||text(x.sourceFirm)!==text(b.sourceFirm):b.sourceImport===true)){bad=true;break;}
     seen.add(id);const k=key(s.id,id);pending.push({settlement:s,invoice:b,amount:p,key:k});
   }
   if(bad||pending.reduce((n,c)=>n+c.amount,0)!==amount){addReview("Interest assessment",s,"Bill links or assessment amounts do not reconcile.",s.interest);continue;}
   for(const c of pending){charges.set(c.key,c);if(inPeriod(text(s.date)))billAssessed+=c.amount;}
 }

 // Loan postings must point to an active loan, not just use the same farmer name.
 for(const r of receipts){
   if(r.sourceImport===true){if(num(r.amount)>0)addReview("Historical Payment-In",r,"Historical receipt: bill/loan/interest allocation not verified.");continue;}
   const amount=cents(r.amount);
   if(amount===null||!validDay(text(r.date))){addReview("Payment",r,"Invalid amount or date; posting not included.");continue;}
   const loan=loanPostingOf(r);
   if(loan){
     if(!loanIds.has(loan.loanId)||!matchesLoan(r,loanIds.get(loan.loanId)!))addReview("Loan repayment",r,"Loan receipt is not linked to an active loan in this firm.");
     if(Array.isArray(r.postedInterestAllocations)&&r.postedInterestAllocations.length)addReview("Loan repayment",r,"Loan receipt contains bill interest links; review duplicate allocation.");
     continue;
   }
   const links=Array.isArray(r.postedInterestAllocations)?r.postedInterestAllocations as {settlementId?:unknown;invoiceId?:unknown;amount?:unknown}[]:[];
   if(links.length){
     const seen=new Set<string>(),p: {k:string;amount:number}[]=[];
     let bad=false;
     for(const x of links){
       if(!x||typeof x!=="object"){bad=true;break;}
       const k=key(text(x.settlementId),text(x.invoiceId)),charge=charges.get(k),v=cents(x.amount);
       if(!charge||!matchesPosting(r,charge.settlement)||v===null||v<=0||seen.has(k)||text(r.date)<text(charge.settlement.date)){bad=true;break;}
       seen.add(k);p.push({k,amount:v});
     }
     const allocated=p.reduce((n,x)=>n+x.amount,0);
     let other=0;
     for(const a of Array.isArray(r.postedAllocations)?r.postedAllocations as {amount?:unknown}[]:[]){const v=cents(a?.amount);if(v===null){bad=true;break;}other+=v;}
     for(const field of ["otherDuePaid","unappliedAdvance"]){if(r[field]!==undefined){const v=cents(r[field]);if(v===null){bad=true;break;}other+=v;}}
     if(bad||allocated+other>amount||r.interestPaid!==undefined&&cents(r.interestPaid)!==allocated){
       addReview("Bill interest payment",r,"Interest links, tender amount or receipt split do not reconcile.");
       for(const x of links){const k=key(text(x?.settlementId),text(x?.invoiceId)),c=charges.get(k);if(c&&matchesPosting(r,c.settlement))uncertainChargeKeys.add(k);}
       continue;
     }
     for(const x of p){const list=receiptsByCharge.get(x.k)??[];list.push({row:r,amount:x.amount});receiptsByCharge.set(x.k,list);}
   }else if(num(r.interestPaid)>0){
     addReview("Interest payment",r,"Interest received is not linked to an assessment.",r.interestPaid);
     for(const [k,c] of charges)if(matchesPosting(r,c.settlement)&&text(c.settlement.date)<=text(r.date))uncertainChargeKeys.add(k);
   }
   if(num(r.otherDuePaid)>0)addReview("Unallocated receipt",r,"Opening/other due allocation is not verified as principal or interest.",r.otherDuePaid);
   else if(!Array.isArray(r.postedAllocations)&&!text(r.againstInvoice)&&amount>0)addReview("Unallocated receipt",r,"Receipt has no explicit bill or loan allocation.");
 }

 for(const [k,c] of charges){
   const paidList=receiptsByCharge.get(k)??[];
   const paid=paidList.reduce((n,r)=>n+r.amount,0);
   if(paid>c.amount){
     addReview("Interest assessment",c.settlement,"Interest payments exceed the assessed amount; remaining balance not verified.",rupees(c.amount));
     continue;
   }
    if(uncertainChargeKeys.has(k)){
     addReview("Interest assessment",c.settlement,"A matching unverified receipt may affect outstanding interest.",rupees(c.amount));continue;
   }
   for(const x of paidList)addPosting(x.row,text(c.invoice.no)||c.invoice.id,"Bill interest",x.amount);
   currentChargeBalances.push({key:k,party:text(c.settlement.customer),reference:text(c.invoice.no)||c.invoice.id,date:text(c.settlement.date),charged:rupees(c.amount),paid:rupees(paid),remaining:rupees(c.amount-paid)});
 }

 // Validate every loan receipt chain in posting order. An ambiguous old payment never becomes assumed loan principal.
 for(const l of loans){
   const given=cents(l.amount);
   const date=text(l.date);
   if(l.sourceImport===true||given===null||given<=0||!validDay(date)){
     addReview("Loan",l,l.sourceImport===true?"Historical loan balance not verified.":"Loan amount or date needs review.");
     unverifiedLoans++;continue;
   }
   loanGivenLifetime+=given;if(inPeriod(date)){loanGiven+=given;addPosting(l,text(l.no)||l.id,"Loan disbursement",given);}
   const related=(partyReceipts.get(text(l.customer))??[]).filter(r=>loanPostingOf(r)?.loanId===l.id&&matchesLoan(r,l)).slice().reverse();
   let principal=given,interest=0,assessed=0,recovered=0,collected=0,last=date,bad="";
   const records:{r:Row;p:LoanPosting;principal:number;interest:number;charge:number}[]=[];
   for(const r of related){
     const p=loanPostingOf(r)!;
     const a=cents(p.principalPaid),b=cents(p.interestPaid),c=cents(p.newInterest),d=cents(p.principalAfter),e=cents(p.interestAfter);
     const day=text(r.date);
     if(a===null||b===null||c===null||d===null||e===null||cents(p.principalBefore)!==principal||cents(p.interestBefore)!==interest||p.from!==last||p.to!==day||!validDay(day)||day<last||a+b!==cents(r.amount)||d!==principal-a||e!==interest+c-b||(a>0&&e!==0)||cents(p.loanBalanceAfter)!==d+e||(Array.isArray(r.postedInterestAllocations)&&r.postedInterestAllocations.length>0)){
       bad="Receipt amounts, dates or loan links do not reconcile.";addReview("Loan repayment",r,bad);break;
     }
     principal=d;interest=e;last=day;assessed+=c;recovered+=a;collected+=b;records.push({r,p,principal:a,interest:b,charge:c});
   }
   // loanState additionally guards prior unallocated on-account receipts.
   const state=loanState({...store,receipts:rawPartyReceipts.get(text(l.customer))??[]},l);
   const unverified=bad||state.problem||(state.principal!==rupees(principal)||state.interest!==rupees(interest)?"Loan balance differs from posted allocations.":"");
   if(unverified){addReview("Loan",l,unverified);unverifiedLoans++;}
   if(!bad){
     for(const r of records){if(inPeriod(text(r.r.date))){
       loanAssessed+=r.charge;loanPrincipalRecovered+=r.principal;
       addPosting(r.r,text(l.no)||l.id,"Loan principal",r.principal);
       addPosting(r.r,text(l.no)||l.id,"Loan interest",r.interest);
     }}
   }
   if(!unverified){loanRemaining+=principal;loanInterestRemaining+=interest;}
   loanBalances.push({id:l.id,party:text(l.customer),reference:text(l.no)||l.id,date,given:rupees(given),recovered:bad?null:rupees(recovered),remaining:unverified?null:rupees(principal),assessed:bad?null:rupees(assessed),interestPaid:bad?null:rupees(collected),interestRemaining:unverified?null:rupees(interest),reason:unverified});
 }

 // Check the residual account balance as well as individual loan snapshots.
 // A smaller residual may mean a prior adjustment was never linked to the loan.
 const loanByParty=new Map<string,LoanBalance[]>();
 for(const l of loanBalances){const account=history?text(loanIds.get(l.id)?.historicalCustomerId):l.party;const arr=loanByParty.get(account)??[];arr.push(l);loanByParty.set(account,arr);}
 const customers=scoped("customers").filter(r=>active(r)&&(history?r.sourceImport===true:r.sourceImport!==true));
 const billDueByParty=new Map<string,number>();
 for(const b of invoices){if(history?b.sourceImport!==true:b.sourceImport===true)continue;const n=text(b.customer);billDueByParty.set(n,(billDueByParty.get(n)??0)+Math.round(dueOf(b)*100));}
 const interestByParty=new Map<string,number>();
 for(const b of currentChargeBalances)interestByParty.set(b.party,(interestByParty.get(b.party)??0)+Math.round(b.remaining*100));
 for(const [party,items] of loanByParty){
   const candidates=customers.filter(c=>history?c.id===party:text(c.name)===party);
   const verified=items.filter(x=>x.remaining!==null&&x.interestRemaining!==null);
   if(!verified.length)continue;
   const account=candidates.length===1?Number(candidates[0].balance):NaN;
   const accountName=history?text(candidates[0]?.name):party;
   const residual=Math.round(account*100)-(billDueByParty.get(accountName)??0)-(interestByParty.get(accountName)??0);
   const outstanding=verified.reduce((n,x)=>n+Math.round((x.remaining!+x.interestRemaining!)*100),0);
   if(!Number.isFinite(account)||residual+.5<outstanding){
     for(const item of verified){
       const row=loanIds.get(item.id)!;
       const reason="Verified loan links do not reconcile with the remaining farmer account balance.";
       addReview("Loan",row,reason);
       loanRemaining-=Math.round(item.remaining!*100);loanInterestRemaining-=Math.round(item.interestRemaining!*100);unverifiedLoans++;
       item.remaining=null;item.interestRemaining=null;item.reason=reason;
     }
   }
 }

 // Invoice add-on interest is a recorded charge, but existing bill receipts don't split it from goods.
 let embeddedInterest=0;
 for(const b of invoices){
   if(b.sourceImport===true||b.interestIncluded!==true||num(b.interest)<=0)continue;
   const full=totalsOf(b).total,products=totalsOf({...b,interest:0}).total;const actual=Math.max(0,cents(Math.round((full-products)*100)/100)??0);
   if(actual&&inPeriod(text(b.date)))embeddedInterest+=actual;
   if(actual)addReview("Invoice interest",b,"Interest included in original invoice; receipt does not identify interest collected separately.",rupees(actual));
 }

 // Reversal records are audit only; original reversed postings are never active income.
 const auditRows=(module:string,activeModule:string,kind:string)=>{
   const seen=new Set<string>(),result:{kind:string;date:string;originalDate:string;reference:string;party:string;amount:number|null}[]=[];
   for(const r of [...scoped(module),...scoped(activeModule).filter(r=>r.status==="Reversed")]){
     if(seen.has(r.id))continue;seen.add(r.id);
     const day=reversalDay(r);if(day&&!inPeriod(day))continue;
     if(!day)addReview(kind,r,"Reversal date was not recorded.");
     const value=cents(kind==="Receipt reversal"?r.amount:r.interest);
     result.push({kind,date:day,originalDate:text(r.date),reference:text(r.no)||r.id,party:text(r.customer),amount:value===null?null:rupees(value)});
   }
   return result;
 };
 const reversals=[...auditRows("receipt-reversals","receipts","Receipt reversal"),...auditRows("settlement-reversals","settlements","Assessment reversal")].sort((a,b)=>b.date.localeCompare(a.date));
 const sumPost=(category:FinancePosting["category"],tender?:TenderType)=>ledger.filter(r=>r.category===category&&(!tender||r.tender===tender)).reduce((n,r)=>n+Math.round(r.amount*100),0);
 const income=(category:"Bill interest"|"Loan interest")=>{
   const cash=sumPost(category,"Monetary"),nonCash=sumPost(category,"Non-cash crop"),unknown=sumPost(category,"Unverified mode");
   return {monetary:rupees(cash),nonCash:rupees(nonCash),unverifiedMode:rupees(unknown),total:rupees(cash+nonCash+unknown)};
 };
 return {
   period:{from,to},firm,loanGiven:rupees(loanGiven),loanGivenLifetime:rupees(loanGivenLifetime),loanPrincipalRecovered:rupees(loanPrincipalRecovered),
   loanPrincipalMonetary:rupees(sumPost("Loan principal","Monetary")),loanPrincipalNonCash:rupees(sumPost("Loan principal","Non-cash crop")),
   loanRemaining:rupees(loanRemaining),loanInterestRemaining:rupees(loanInterestRemaining),unverifiedLoans,
   billAssessed:rupees(billAssessed),loanAssessed:rupees(loanAssessed),embeddedInterest:rupees(embeddedInterest),
   billInterest:income("Bill interest"),loanInterest:income("Loan interest"),
   billInterestRemaining:rupees(currentChargeBalances.reduce((n,r)=>n+Math.round(r.remaining*100),0)),
   loanBalances:loanBalances.sort((a,b)=>b.date.localeCompare(a.date)),billBalances:currentChargeBalances.sort((a,b)=>b.date.localeCompare(a.date)),
   postings:ledger.sort((a,b)=>b.date.localeCompare(a.date)),review,reversals
 };
}
