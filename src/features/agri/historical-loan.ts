import {historicalDigitalReferenceTaken} from "./historical-money-reference";
import {money,num,text,todayIso,nextNumber} from "./format";
import {cashLentTermsProblem} from "./cash-lent-model";
import {receiptFirm,paymentModes} from "./payment-receipt";
import {isValidLedgerDate} from "./farmer-ledger-analytics";
import {loanState,sourcePaymentOutLoans} from "./loan-repayment";
import type {Row,Store} from "./types";
const round=(n:number)=>Math.round(n*100)/100;
export const historicalLoanMatches=(r:Row,c:Row)=>r.historicalTest===true&&r.sourceImport!==true&&r.historicalCustomerId===c.id&&r.customer===c.name&&receiptFirm(r)===receiptFirm(c)&&r.status!=="Cancelled"&&r.status!=="Reversed";
export function historicalLoanStates(store:Store,c:Row){return [...(store["cash-advances"]??[]).filter(r=>historicalLoanMatches(r,c)),...sourcePaymentOutLoans(store,c).loans].map(r=>loanState(store,r));}
export function historicalLoanProblem(store:Store,row:Row,now=todayIso()){
 if(row.historicalTest!==true||row.sourceImport===true)return "Choose the imported working account.";
 const c=(store.customers??[]).find(c=>c.id===row.historicalCustomerId&&c.sourceImport===true&&c.name===row.customer&&receiptFirm(c)===receiptFirm(row));
 if(!c||!Number.isFinite(c.balance))return "Choose a verified imported farmer.";
 if((store["cash-advances"]??[]).some(r=>r.id===row.id))return "This loan was already saved.";
 const firms=new Set((store["sales-invoices"]??[]).filter(b=>b.sourceImport===true&&b.customer===c.name&&receiptFirm(b)===receiptFirm(c)).map(b=>text(b.sourceFirm)).filter(Boolean));
 if(!firms.has(text(row.sourceFirm)))return "Select the firm giving the money.";
 if(!isValidLedgerDate(row.date)||text(row.date)>now)return "Enter a valid loan date.";
 const terms=cashLentTermsProblem(row,now);if(terms)return terms;
 if(!paymentModes.includes(text(row.mode)))return "Choose a payment method.";
 if(historicalDigitalReferenceTaken(store,receiptFirm(row),row.mode,row.reference,row.id))return "This money reference is already recorded.";
 if(row.mode!=="Cash"&&text(row.reference).trim()&&(store["cash-advances"]??[]).some(r=>r.status!=="Cancelled"&&r.status!=="Reversed"&&receiptFirm(r)===receiptFirm(row)&&r.mode===row.mode&&text(r.reference).trim().toUpperCase()===text(row.reference).trim().toUpperCase()))return "This loan payment reference is already recorded.";
 if(!Number.isSafeInteger(Math.round((num(c.balance)+num(row.amount))*100)))return "Account amount is too large.";
 if((store.receipts??[]).some(r=>r.historicalTest===true&&r.historicalCustomerId===c.id&&text(r.date)>=text(row.date)&&num(r.otherDuePaid)>0&&!r.loanPosting))return "An account adjustment already exists after this loan date. Use the actual date after reviewing it.";
 return "";
}
export function postHistoricalLoan(store:Store,row:Row,by:string,at:string,now=todayIso()):Store{
 if(historicalLoanProblem(store,row,now))return store;
 const c=store.customers.find(c=>c.id===row.historicalCustomerId)!;
 const balance=round(num(c.balance)+num(row.amount));
 const no=nextNumber(store["cash-advances"]??[],"no","CL");
 const detail={at,by,what:"Cash lent recorded",details:[no+" · "+text(row.sourceFirm),"Principal "+money(row.amount),"Account balance "+money(c.balance)+" → "+money(balance)]};
 const loan:Row={id:row.id,no,firmId:receiptFirm(c),customer:c.name,historicalCustomerId:c.id,sourceFirm:row.sourceFirm,historicalTest:true,sourceImport:false,date:row.date,amount:num(row.amount),mode:text(row.mode),reference:text(row.reference),reason:text(row.reason),notes:text(row.notes),interestRate:num(row.interestRate),interestPeriod:text(row.interestPeriod)||"Monthly",returnBy:text(row.returnBy),status:"Posted",postedAt:at,history:[detail]};
 return {...store,"cash-advances":[loan,...store["cash-advances"]??[]],customers:store.customers.map(r=>r.id===c.id?{...r,balance,originalImportedBalance:r.originalImportedBalance??r.balance,history:[...(Array.isArray(r.history)?r.history:[]),detail]}:r)};
}

export function historicalLoanReversalProblem(store:Store,row:Row){
 const c=(store.customers??[]).find(c=>c.sourceImport===true&&historicalLoanMatches(row,c));
 if(!c||!(store["cash-advances"]??[]).some(r=>r.id===row.id&&historicalLoanMatches(r,c)))return "Only a saved active loan can be reversed.";
 const state=loanState(store,row);
 if(state.problem)return state.problem;
 if(state.posted.length)return "Reverse the loan receipts first, or record the actual repayment instead.";
 return "";
}
export function reverseHistoricalLoan(store:Store,row:Row,by:string,at:string):Store{
 if(historicalLoanReversalProblem(store,row))return store;
 const c=store.customers.find(c=>c.id===row.historicalCustomerId)!;
 const after=round(num(c.balance)-num(row.amount));
 const detail={at,by,what:"Cash lent reversed",details:[text(row.no)+" · "+text(row.sourceFirm),"Principal removed "+money(row.amount),"Account balance "+money(c.balance)+" → "+money(after)]};
 return {...store,"cash-advances":store["cash-advances"].map(r=>r.id===row.id?{...r,status:"Reversed",reversedAt:at,history:[...(Array.isArray(r.history)?r.history:[]),detail]}:r),customers:store.customers.map(r=>r.id===c.id?{...r,balance:after,history:[...(Array.isArray(r.history)?r.history:[]),detail]}:r)};
}
export function historicalLoanEditProblem(store:Store,prior:Row,next:Row,now=todayIso()){
 if(["id","no","firmId","sourceFirm","customer","historicalCustomerId","historicalTest"].some(k=>prior[k]!==next[k]))return "Loan number, farmer and firm cannot be changed. Reverse and repost if these are incorrect.";
 const check=historicalLoanReversalProblem(store,prior);if(check)return check;
 const filtered={...store,"cash-advances":(store["cash-advances"]??[]).filter(r=>r.id!==prior.id)};
 return historicalLoanProblem(filtered,next,now);
}
export function editHistoricalLoan(store:Store,prior:Row,next:Row,by:string,at:string,now=todayIso()):Store{
 if(historicalLoanEditProblem(store,prior,next,now))return store;
 const c=store.customers.find(c=>c.id===prior.historicalCustomerId)!;
 const after=round(num(c.balance)+num(next.amount)-num(prior.amount));
 const fields=["date","amount","reason","notes","mode","interestRate","interestPeriod","returnBy","reference"];
 const changes=fields.filter(k=>text(next[k])!==text(prior[k])).map(k=>k+": "+text(prior[k])+" → "+text(next[k]));
 const detail={at,by,what:"Cash lent edited",details:[text(prior.no)+" · "+text(prior.sourceFirm),...changes,"Account balance "+money(c.balance)+" → "+money(after)]};
 const row={...prior,...Object.fromEntries(fields.map(k=>[k,next[k]])),amount:num(next.amount),interestRate:num(next.interestRate),history:[...(Array.isArray(prior.history)?prior.history:[]),detail]};
 return {...store,"cash-advances":store["cash-advances"].map(r=>r.id===prior.id?row:r),customers:store.customers.map(r=>r.id===c.id?{...r,balance:after,history:[...(Array.isArray(r.history)?r.history:[]),detail]}:r)};
}
