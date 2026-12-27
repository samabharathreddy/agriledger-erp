import {dueOf,num,text,todayIso} from "./format";
import {cashLentInterestEstimate} from "./cash-lent-model";
import {openInterestCharges} from "./interest-payments";
import {receiptFirm,duplicatePaymentReference,paymentModes,receiptNumber,receiptAttachments} from "./payment-receipt";
import {farmerPostingProblem} from "./farmer-safeguards";
import {finalizeReceiptAcknowledgement} from "./receipt-acknowledgement";
import type {Row,Store} from "./types";
const round=(n:number)=>Math.round(n*100)/100;
const active=(r:Row)=>r.status!=="Cancelled"&&r.status!=="Reversed"&&r.sourceImport!==true;
const moneyValid=(n:number)=>Number.isFinite(n)&&n>=0&&Number.isSafeInteger(Math.round(n*100))&&Math.abs(n*100-Math.round(n*100))<0.00001;
export type LoanPosting={loanId:string;loanNo:string;principalBefore:number;interestBefore:number;newInterest:number;rate:number;period:"Monthly"|"Annual";days:number;from:string;to:string;principalPaid:number;interestPaid:number;principalAfter:number;interestAfter:number;loanBalanceAfter:number;waived:boolean};
export const loanPostingOf=(r:Row):LoanPosting|undefined=>r.loanPosting&&typeof r.loanPosting==="object"?r.loanPosting as LoanPosting:undefined;
export function loanState(store:Store,loan:Row){
 const matching=(store.receipts??[]).filter(r=>active(r)&&receiptFirm(r)===receiptFirm(loan)&&r.customer===loan.customer);
 const posted=matching.filter(r=>loanPostingOf(r)?.loanId===loan.id).slice().reverse();
 let principal=num(loan.amount),interest=0,from=text(loan.date),problem="";
 for(const r of posted){const p=loanPostingOf(r)!;if(p.principalBefore!==principal||p.interestBefore!==interest||p.from!==from||p.to!==r.date||!moneyValid(p.principalAfter)||!moneyValid(p.interestAfter)){problem="Loan payment history needs reconciliation.";break;}principal=p.principalAfter;interest=p.interestAfter;from=p.to;}
 if(matching.some(r=>!loanPostingOf(r)&&text(r.date)>=text(loan.date)&&(num(r.otherDuePaid)>0||!Array.isArray(r.postedAllocations)&&num(r.amount)>0&&(!text(r.againstInvoice)||r.excessOnAccount===true))))problem="An earlier account payment may include this loan. Reconcile its allocation before collecting again.";
 if(!moneyValid(principal)||!moneyValid(interest)||!from)problem="Loan amount or date needs reconciliation.";
 return {principal,interest,from,due:round(principal+interest),problem,posted};
}
export function loanPaymentPreview(store:Store,loan:Row,options:{date:string;addInterest:boolean;rate:number;period:"Monthly"|"Annual";amount:number}){
 const s=loanState(store,loan),{date,addInterest,rate,period,amount}=options;
 let problem=s.problem;
 if(loan.sourceImport===true)problem="Historical loan is read-only. Reconcile and migrate before collection.";
 if(date!==todayIso()||date<s.from)problem="Use today's date for loan collection.";
 if(addInterest&&(!Number.isFinite(rate)||rate<=0||rate>100||!["Monthly","Annual"].includes(period)))problem="Enter a valid agreed interest rate.";
 const estimate=cashLentInterestEstimate({amount:s.principal,interestRate:addInterest?rate:0,interestPeriod:period,date:s.from},date);
 const newInterest=addInterest&&s.principal>0?(estimate?.interest??0):0;
 if(addInterest&&s.principal>0&&!estimate)problem="Loan interest date or principal needs review.";
 const total=round(s.due+newInterest),applied=moneyValid(amount)?Math.min(amount,total):0;
 if(!moneyValid(amount)||amount<=0||amount>total+.005)problem=problem||"Enter a payment greater than zero and no more than the loan total.";
 const interestPaid=round(Math.min(applied,s.interest+newInterest)),principalPaid=round(applied-interestPaid);
 const principalAfter=round(s.principal-principalPaid),interestAfter=round(s.interest+newInterest-interestPaid);
 const posting:LoanPosting={loanId:loan.id,loanNo:text(loan.no),principalBefore:s.principal,interestBefore:s.interest,newInterest,rate:addInterest?rate:0,period,days:estimate?.days??0,from:s.from,to:date,principalPaid,interestPaid,principalAfter,interestAfter,loanBalanceAfter:round(principalAfter+interestAfter),waived:!addInterest};
 return {problem,total,posting};
}
export function loanReceiptCandidate(store:Store,row:Row){
 const firm=receiptFirm(row),loan=(store["cash-advances"]??[]).find(r=>r.id===row.loanId&&receiptFirm(r)===firm&&r.customer===row.customer&&active(r));
 const party=(store.customers??[]).find(c=>c.name===row.customer&&receiptFirm(c)===firm&&active(c));
 if(!loan||!party||farmerPostingProblem(store,row.customer,firm))return {problem:"Select an active loan for this farmer."};
 const plan=loanPaymentPreview(store,loan,{date:text(row.date),addInterest:row.loanAddInterest===true,rate:Number(row.loanRate),period:row.loanPeriod as "Monthly"|"Annual",amount:Number(row.amount)});
 if(plan.problem)return {problem:plan.problem};
 const p=plan.posting;
 if(row.expectedLoanPosting&&JSON.stringify(row.expectedLoanPosting)!==JSON.stringify(p))return {problem:"Loan amounts changed. Review the new figures before saving."};
 if(!paymentModes.includes(text(row.mode))||duplicatePaymentReference(store,row))return {problem:"Check the payment method or duplicate payment reference."};
 const invoiceDue=(store["sales-invoices"]??[]).filter(b=>active(b)&&receiptFirm(b)===firm&&b.customer===row.customer).reduce((n,b)=>n+dueOf(b),0);
 const billInterest=openInterestCharges(store.settlements??[],store.receipts??[],row.customer,firm).reduce((n,c)=>n+c.due,0);
 const balance=num(party.balance),other=round(balance-invoiceDue-billInterest);
 const outstandingLoans=(store["cash-advances"]??[]).filter(l=>active(l)&&receiptFirm(l)===firm&&l.customer===row.customer).map(l=>loanState(store,l));
 if(outstandingLoans.some(s=>s.problem)||other+.005<outstandingLoans.reduce((n,s)=>n+s.due,0))return {problem:"Loan due does not reconcile with the farmer account. Review prior payments."};
 const nextBalance=round(balance+p.newInterest-num(row.amount));
 const candidate:Row={...row,no:receiptNumber(store,firm),loanPosting:p,postedAllocations:[],postedInterestAllocations:[],unappliedAdvance:0,balanceBefore:balance,assessmentInterest:p.newInterest,totalDueBefore:round(balance+p.newInterest),balanceAfter:nextBalance,principalPaid:0,interestPaid:p.interestPaid,otherDuePaid:p.principalPaid,interestDueBefore:round(p.interestBefore+p.newInterest),interestDueAfter:p.interestAfter,ledgerAllocation:[...(p.interestPaid?[{no:"Loan interest · "+p.loanNo,amount:p.interestPaid}]:[]),...(p.principalPaid?[{no:"Loan principal · "+p.loanNo,amount:p.principalPaid}]:[])],notes:"Cash loan repayment · "+p.loanNo,attachments:receiptAttachments(row.attachments)};
 delete candidate.expectedLoanPosting;
 return {problem:"",candidate,party,plan};
}
export function postLoanReceipt(store:Store,row:Row):Store{
 if([...store.receipts??[],...store["receipt-reversals"]??[]].some(r=>r.id===row.id))return store;
 const result=loanReceiptCandidate(store,row);if(!result.candidate||!result.party)return store;
 const posted=finalizeReceiptAcknowledgement(store,result.candidate,row.acknowledgementDraft);if(!posted)return store;
 return {...store,customers:(store.customers??[]).map(r=>r.id===result.party!.id?{...r,balance:posted.balanceAfter}:r),receipts:[posted,...store.receipts??[]]};
}
export function loanReceiptReversalProblem(store:Store,receipt:Row){
 const p=loanPostingOf(receipt);if(!p)return "";
 const loan=(store["cash-advances"]??[]).find(r=>r.id===p.loanId&&r.customer===receipt.customer&&receiptFirm(r)===receiptFirm(receipt));
 if(!loan||loanState(store,loan).posted.at(-1)?.id!==receipt.id)return "Reverse later loan receipts first.";
 return "";
}
/** Whole-account payments must not silently pay unidentified loan principal. */
export function loanAccountPaymentProblem(store:Store,row:Row){
 if(row.loanId||row.scopedBillIds||row.againstInvoice&&row.excessOnAccount!==true)return "";
 const firm=receiptFirm(row);
 const open=(store["cash-advances"]??[]).some(l=>active(l)&&receiptFirm(l)===firm&&l.customer===row.customer&&loanState(store,l).due>0);
 if(!open)return "";
 const billDue=(store["sales-invoices"]??[]).filter(b=>active(b)&&receiptFirm(b)===firm&&b.customer===row.customer).reduce((n,b)=>n+dueOf(b),0);
 const billInterest=openInterestCharges(store.settlements??[],store.receipts??[],row.customer,firm).reduce((n,c)=>n+c.due,0);
 return num(row.amount)>round(billDue+billInterest)+.005?"Select Cash lent to repay the loan separately. This payment cannot be allocated to sales bills.":"";
}

/** Loan grid values use the same approved receipt quote; no estimate is posted. */
export function loanGridFigures(store:Store,loan:Row,preview:ReturnType<typeof loanPaymentPreview>|null,selected:boolean){
 const state=loanState(store,loan),review=loan.sourceImport===true||!!state.problem;
 const q=selected?preview?.posting:undefined;
 const newInterest=!review&&q?q.newInterest:0;
 const interest=round(state.interest+newInterest),payable=round(state.principal+interest);
 const applied=review?null:selected?(preview&&!preview.problem?round(q!.interestPaid+q!.principalPaid):null):0;
 const after=applied===null?null:round(payable-applied);
 return {state,review,given:num(loan.amount),settled:review?null:round(num(loan.amount)-state.principal),principal:review?null:state.principal,interest:review?null:interest,newInterest,carried:state.interest,paidInterest:state.posted.reduce((n,r)=>round(n+(loanPostingOf(r)?.interestPaid??0)),0),dueBefore:review?null:state.due,payable:review?null:payable,applied,after,status:review?"Review":state.due===0?"Closed":applied===null?(state.principal<num(loan.amount)?"Part-paid":"Unpaid"):after===0?"Will close":applied>0?"Part-paid":state.principal<num(loan.amount)?"Part-paid":"Unpaid"};
}
