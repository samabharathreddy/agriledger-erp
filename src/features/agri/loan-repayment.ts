import {dueOf,num,text,todayIso} from "./format";
import {sourceAccountDebits,sourceAccountDebitProof} from "./vyapar-account-debits";
import {historicalGrossCollectableBalance,historicalSourceCredits} from "./historical-firm-balance";
import {cashLentInterestEstimate} from "./cash-lent-model";
import {openInterestCharges} from "./interest-payments";
import {receiptFirm,duplicatePaymentReference,paymentModes,receiptNumber,receiptAttachments} from "./payment-receipt";
import {farmerPostingProblem} from "./farmer-safeguards";
import {finalizeReceiptAcknowledgement} from "./receipt-acknowledgement";
import type {Row,Store} from "./types";
const round=(n:number)=>Math.round(n*100)/100;
const active=(r:Row)=>r.status!=="Cancelled"&&r.status!=="Reversed"&&r.sourceImport!==true;
const dateValid=(v:unknown):v is string=>{if(typeof v!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(v))return false;const ms=Date.parse(v+"T00:00:00Z");return Number.isFinite(ms)&&new Date(ms).toISOString().slice(0,10)===v;};
const financialModules=["sales-invoices","receipts","sales-returns","cash-advances","settlements"] as const;
const sameWorkingAccount=(r:Row,loan:Row)=>receiptFirm(r)===receiptFirm(loan)&&r.customer===loan.customer&&(loan.historicalTest===true?(r.historicalTest===true&&r.historicalCustomerId===loan.historicalCustomerId||r.historicalWorkingSale===true):r.historicalTest!==true);
const workingEvent=(r:Row)=>active(r)||r.historicalWorkingSale===true&&r.status!=="Cancelled"&&r.status!=="Reversed";
const laterEvent=(store:Store,loan:Row,date:string,exclude?:string)=>financialModules.some(module=>(store[module]??[]).some(r=>r.id!==exclude&&workingEvent(r)&&sameWorkingAccount(r,loan)&&(!dateValid(r.date)||r.date>date)));
const moneyValid=(n:number)=>Number.isFinite(n)&&n>=0&&Number.isSafeInteger(Math.round(n*100))&&Math.abs(n*100-Math.round(n*100))<0.00001;
export type LoanPosting={loanId:string;loanNo:string;principalBefore:number;interestBefore:number;newInterest:number;rate:number;period:"Monthly"|"Annual";days:number;from:string;to:string;principalPaid:number;interestPaid:number;principalAfter:number;interestAfter:number;loanBalanceAfter:number;waived:boolean};
export const loanPostingOf=(r:Row):LoanPosting|undefined=>r.loanPosting&&typeof r.loanPosting==="object"?r.loanPosting as LoanPosting:undefined;
export function loanState(store:Store,loan:Row){
 const matching=(store.receipts??[]).filter(r=>workingEvent(r)&&sameWorkingAccount(r,loan));
 const posted=matching.filter(r=>loanPostingOf(r)?.loanId===loan.id).slice().reverse();
 let principal=num(loan.amount),interest=0,from=text(loan.date),problem="";
 for(const r of posted){const p=loanPostingOf(r)!;
 // Receipt dates and before/after allocations must form one coherent, immutable chain.
 const expectedInterest=!p.waived&&principal>0?cashLentInterestEstimate({amount:principal,interestRate:p.rate,interestPeriod:p.period,date:from},p.to)?.interest:0;
 if(p.principalBefore!==principal||p.interestBefore!==interest||p.from!==from||p.to!==r.date||!dateValid(p.to)||p.to<from||
  ![p.principalPaid,p.interestPaid,p.newInterest,p.principalAfter,p.interestAfter,p.loanBalanceAfter].every(moneyValid)||
  expectedInterest===undefined||p.newInterest!==expectedInterest||
  round(p.principalPaid+p.interestPaid)!==num(r.amount)||p.principalAfter!==round(principal-p.principalPaid)||
  p.interestAfter!==round(interest+p.newInterest-p.interestPaid)||p.loanBalanceAfter!==round(p.principalAfter+p.interestAfter)||
  p.interestPaid!==round(Math.min(num(r.amount),interest+p.newInterest))){problem="Loan payment history needs reconciliation.";break;}
 principal=p.principalAfter;interest=p.interestAfter;from=p.to;}
 if(matching.some(r=>!loanPostingOf(r)&&(!dateValid(r.date)||r.date>=text(loan.date))&&(num(r.otherDuePaid)>0||!Array.isArray(r.postedAllocations)&&num(r.amount)>0&&(!text(r.againstInvoice)||r.excessOnAccount===true))))problem="An earlier account payment may include this loan. Reconcile its allocation before collecting again.";
 // Older settlement receipts/adjustments may have reduced a loan without an allocation.
 if((store.settlements??[]).some(r=>workingEvent(r)&&sameWorkingAccount(r,loan)&&(!dateValid(r.date)||r.date>=text(loan.date))&&num(r.discount)+num(r.writtenOff)>0&&(!Array.isArray(r.postedAllocations)||round(r.postedAllocations.reduce((n,a)=>n+num(a.discount)+num(a.writeOff),0))+.005<round(num(r.discount)+num(r.writtenOff)))))problem="An earlier settlement adjustment may include this loan. Reconcile it before collecting again.";
 if(!moneyValid(principal)||!moneyValid(interest)||!dateValid(from))problem="Loan amount or date needs reconciliation.";
 return {principal,interest,from,due:round(principal+interest),problem,posted};
}
/** Original unused Payment-Out debits can be collected as already-recorded
 * loans without creating a second cash-out, stock event or account debit.
 * Only independently reconciled source debits are eligible. The virtual
 * voucher identity includes the archive hash and physical source record. */
export function sourcePaymentOutLoans(store:Store,customer:Row,today=todayIso()){
 const proof=sourceAccountDebitProof(store,customer,today);
 if(proof===null||proof<=0)return {loans:[] as Row[],rows:[] as Row[],verified:false};
 const rows=sourceAccountDebits(store,customer),firm=receiptFirm(customer);
 const loans:Row[]=rows.filter(r=>r.sourceEventType==="Payment-Out").map(r=>({...r,id:"payment-out:"+text(r.sourceHash)+":"+r.id,no:text(r.no)||"Payment-Out · "+text(r.date),sourceDebitId:r.id,historicalTest:true,historicalCustomerId:customer.id,sourceImport:false,sourceFirm:text(r.sourceFirm),firmId:firm,customer:customer.name,reason:"Original Payment-Out",status:"Posted"}));
 const sourceStates=loans.map(l=>loanState(store,l));
 const actualStates=(store["cash-advances"]??[]).filter(l=>active(l)&&l.historicalTest===true&&l.historicalCustomerId===customer.id&&l.customer===customer.name&&receiptFirm(l)===firm).map(l=>loanState(store,l));
 const credits=historicalSourceCredits(store,customer);
 const existingBills=(store["sales-invoices"]??[]).filter(b=>b.sourceImport===true&&b.customer===customer.name&&receiptFirm(b)===firm&&b.status!=="Cancelled"&&b.status!=="Reversed");
 const interest=openInterestCharges((store.settlements??[]).filter(r=>r.historicalTest===true&&r.historicalCustomerId===customer.id),(store.receipts??[]).filter(r=>r.historicalTest===true&&r.historicalCustomerId===customer.id),customer.name,firm).reduce((n,c)=>n+c.due,0);
 const netOther=round(num(customer.balance)+credits.total-existingBills.reduce((n,b)=>n+dueOf(b),0)-interest-actualStates.reduce((n,a)=>n+a.due,0));
 const missing=rows.filter(r=>r.sourceEventType!=="Payment-Out"),expected=round(sourceStates.reduce((n,a)=>n+a.due,0)+missing.reduce((n,a)=>n+num(a.amount),0));
 if(credits.problem||[...sourceStates,...actualStates].some(s=>s.problem)||netOther!==expected)return {loans:[] as Row[],rows:[] as Row[],verified:false};
 const adjusted=loans.map((l,i)=>({...rows.find(r=>r.id===l.sourceDebitId)!,amount:sourceStates[i].due,given:num(l.amount),sourceLoanId:l.id,sourcePrincipal:sourceStates[i].principal,sourceInterest:sourceStates[i].interest,sourceFrom:sourceStates[i].from})).filter(r=>num(r.amount)>0);
 return {loans,rows:[...missing,...adjusted],verified:true};
}
export function loanPaymentPreview(store:Store,loan:Row,options:{date:string;addInterest:boolean;rate:number;period:"Monthly"|"Annual";amount:number}){
 const s=loanState(store,loan),{date,addInterest,rate,period,amount}=options;
 let problem=s.problem;
 if(loan.sourceImport===true)problem="Historical loan is read-only. Reconcile and migrate before collection.";
 if(!dateValid(date)||date>todayIso()||date<s.from)problem="Choose a valid payment date on or after the loan’s last allocation, not in the future.";
 else if(date<todayIso()&&laterEvent(store,loan,date))problem="A later farmer transaction already exists. Reconcile it before posting a backdated loan receipt.";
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
export function loanPossibleRepeat(store:Store,row:Row){
 return row.historicalTest===true&&row.mode!=="Cash"&&num(row.amount)>0&&(store.receipts??[]).some(r=>r.id!==row.id&&active(r)&&r.historicalTest===true&&r.historicalCustomerId===row.historicalCustomerId&&receiptFirm(r)===receiptFirm(row)&&r.date===row.date&&r.mode===row.mode&&num(r.amount)===num(row.amount)&&(!text(r.reference).trim()||!text(row.reference).trim()));
}
export function loanReceiptCandidate(store:Store,row:Row){
 if(!active(row))return {problem:"Only a new active loan receipt can be posted."};
 const history=row.historicalTest===true,firm=receiptFirm(row);
 const party=(store.customers??[]).find(c=>c.name===row.customer&&receiptFirm(c)===firm&&(history?c.sourceImport===true&&c.id===row.historicalCustomerId:active(c)));
 const sourceLoans=history&&party?sourcePaymentOutLoans(store,party).loans:[];
 const loan=[...(store["cash-advances"]??[]),...sourceLoans].find(r=>r.id===row.loanId&&receiptFirm(r)===firm&&r.customer===row.customer&&active(r)&&(history?r.historicalTest===true&&r.historicalCustomerId===row.historicalCustomerId&&text(r.sourceFirm)===text(row.historicalSourceFirm):r.historicalTest!==true));
 if(!loan||!party||(!history&&farmerPostingProblem(store,row.customer,firm)))return {problem:"Select an active loan for this farmer."};
 const plan=loanPaymentPreview(store,loan,{date:text(row.date),addInterest:row.loanAddInterest===true,rate:Number(row.loanRate),period:row.loanPeriod as "Monthly"|"Annual",amount:Number(row.amount)});
 if(plan.problem)return {problem:plan.problem};
 const p=plan.posting;
 if(row.expectedLoanPosting&&JSON.stringify(row.expectedLoanPosting)!==JSON.stringify(p))return {problem:"Loan amounts changed. Review the new figures before saving."};
 if(!paymentModes.includes(text(row.mode))||duplicatePaymentReference(store,row))return {problem:"Check the payment method or duplicate payment reference."};
 if(loanPossibleRepeat(store,row)&&row.historicalRepeatConfirmed!==true)return {problem:"Similar payment already recorded today. Confirm this is another genuine payment."};
 const invoiceDue=(store["sales-invoices"]??[]).filter(b=>(history?b.sourceImport===true&&b.status!=="Cancelled"&&b.status!=="Reversed":active(b))&&receiptFirm(b)===firm&&b.customer===row.customer).reduce((n,b)=>n+dueOf(b),0);
 const billInterest=openInterestCharges((store.settlements??[]).filter(r=>!history||r.historicalTest===true&&r.historicalCustomerId===party.id),(store.receipts??[]).filter(r=>!history||r.historicalTest===true&&r.historicalCustomerId===party.id),row.customer,firm).reduce((n,c)=>n+c.due,0);
 const balance=num(party.balance),other=round((history?historicalGrossCollectableBalance(store,party):balance)-invoiceDue-billInterest);
 const outstandingLoans=[...(store["cash-advances"]??[]),...sourceLoans].filter(l=>active(l)&&receiptFirm(l)===firm&&l.customer===row.customer&&(history?l.historicalTest===true&&l.historicalCustomerId===party.id:l.historicalTest!==true)).map(l=>loanState(store,l));
 if((history&&historicalSourceCredits(store,party).problem)||outstandingLoans.some(s=>s.problem)||other+.005<outstandingLoans.reduce((n,s)=>n+s.due,0))return {problem:"Loan due does not reconcile with the farmer account. Review prior payments."};
 const nextBalance=round(balance+p.newInterest-num(row.amount));
 const candidate:Row={...row,no:receiptNumber(store,firm),loanPosting:p,postedAllocations:[],postedInterestAllocations:[],unappliedAdvance:0,balanceBefore:balance,assessmentInterest:p.newInterest,totalDueBefore:round(balance+p.newInterest),balanceAfter:nextBalance,principalPaid:0,interestPaid:p.interestPaid,otherDuePaid:p.principalPaid,interestDueBefore:round(p.interestBefore+p.newInterest),interestDueAfter:p.interestAfter,ledgerAllocation:[...(p.interestPaid?[{no:"Loan interest · "+p.loanNo,amount:p.interestPaid}]:[]),...(p.principalPaid?[{no:"Loan principal · "+p.loanNo,amount:p.principalPaid}]:[])],notes:"Cash loan repayment · "+p.loanNo,attachments:receiptAttachments(row.attachments)};
 delete candidate.expectedLoanPosting;
 return {problem:"",candidate,party,plan};
}
export function postLoanReceipt(store:Store,row:Row):Store{
 if([...store.receipts??[],...store["receipt-reversals"]??[]].some(r=>r.id===row.id))return store;
 const result=loanReceiptCandidate(store,row);if(!result.candidate||!result.party)return store;
 const posted=finalizeReceiptAcknowledgement(store,{...result.candidate,status:"Paid"},row.acknowledgementDraft);if(!posted)return store;
 return {...store,customers:(store.customers??[]).map(r=>r.id===result.party!.id?{...r,balance:posted.balanceAfter}:r),receipts:[posted,...store.receipts??[]]};
}
export function loanReceiptReversalProblem(store:Store,receipt:Row){
 const p=loanPostingOf(receipt);if(!p)return "";
 const party=(store.customers??[]).find(c=>c.id===receipt.historicalCustomerId&&c.name===receipt.customer&&receiptFirm(c)===receiptFirm(receipt));
 const loan=[...(store["cash-advances"]??[]),...(party?sourcePaymentOutLoans(store,party).loans:[])].find(r=>r.id===p.loanId&&r.customer===receipt.customer&&receiptFirm(r)===receiptFirm(receipt));
 if(!loan)return "Loan record not found. Reconcile this receipt before reversal.";
 const state=loanState(store,loan);
 if(state.problem)return state.problem;
 if(state.posted.at(-1)?.id!==receipt.id)return "Reverse later loan receipts first.";
 if(laterEvent(store,loan,text(receipt.date),receipt.id)||financialModules.some(module=>(store[module]??[]).some(r=>r.id!==receipt.id&&workingEvent(r)&&sameWorkingAccount(r,loan)&&r.date===receipt.date&&Date.parse(text(r.postedAt))>Date.parse(text(receipt.postedAt)))))return "A later farmer transaction depends on this balance. Reconcile it before reversing the loan receipt.";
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

/** Season settlement must not silently reduce cash loans via payments, discounts or write-offs.
 * Reconciliation preserves older ambiguous records. Verified loans are collected explicitly
 * through the Cash lent tab; future settlements can still close sales bills and carry loans. */
export function seasonLoanAllocationProblem(store:Store,input:{customer:unknown;firmId?:unknown;received:number;discount:number;writeOff:boolean;interest:number;verifiedBillInterest?:boolean}){
 const firm=text(input.firmId)||"main",name=input.customer;
 const hasLoan=(store["cash-advances"]??[]).some(r=>active(r)&&receiptFirm(r)===firm&&r.customer===name&&(()=>{const s=loanState(store,r);return !!s.problem||s.due>0;})());
 if(!hasLoan)return "";
 const balance=num((store.customers??[]).find(c=>c.name===name&&receiptFirm(c)===firm)?.balance);
 const principal=round((store["sales-invoices"]??[]).filter(b=>active(b)&&receiptFirm(b)===firm&&b.customer===name).reduce((n,b)=>n+dueOf(b),0));
 const billInterest=round(openInterestCharges(store.settlements??[],store.receipts??[],name,firm).reduce((n,c)=>n+c.due,0));
 if(input.interest>0&&!input.verifiedBillInterest)return "Verify bill interest separately. Season settlement must not add unallocated loan interest.";
 const owed=round(balance+input.interest),received=Math.min(owed,input.received),discount=Math.min(owed-received,input.discount),writtenOff=input.writeOff?Math.max(0,round(owed-received-discount)):0;
 if(round(received+discount+writtenOff)>round(principal+billInterest+input.interest)+.005)return "Cash lent has a separate loan balance. Collect it in the Cash lent payment tab; carry the remaining loan here without write-off or discount.";
 return "";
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
