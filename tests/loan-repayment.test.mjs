import test from "node:test";
import assert from "node:assert/strict";
import {registerHooks} from "node:module";
registerHooks({resolve(s,c,n){try{return n(s,c)}catch(e){if(s.startsWith(".")&&e.code==="ERR_MODULE_NOT_FOUND")return n(s+".ts",c);throw e}}});
const {todayIso,addDays}=await import("../src/features/agri/format.ts");
const {loanState,loanPaymentPreview,loanReceiptCandidate,postLoanReceipt,loanAccountPaymentProblem}=await import("../src/features/agri/loan-repayment.ts");
const {reversePostedReceipt}=await import("../src/features/agri/store.ts");
const {receiptPrintData}=await import("../src/features/agri/receipt-print-model.ts");
const today=todayIso(),loan={id:"loan",no:"CL-1",customer:"QA",firmId:"main",date:addDays(today,-30),amount:10000,interestRate:2,interestPeriod:"Monthly"};
const bill={id:"s",no:"F-1",customer:"QA",firmId:"main",date:today,paid:0,status:"Credit",roundOffOn:false,lines:[{product:"QA",qty:1,rate:4000,gst:0}]};
const initial={customers:[{id:"qa",name:"QA",firmId:"main",balance:14000}],"sales-invoices":[bill],"cash-advances":[loan],receipts:[],settlements:[]};
const input={id:"receipt",loanId:"loan",customer:"QA",firmId:"main",date:today,amount:100,loanAddInterest:true,loanRate:2,loanPeriod:"Monthly",mode:"Cash"};
test("loan interest first, partial repayment and reversal never modify invoice",()=>{
 const quote=loanPaymentPreview(initial,loan,{date:today,addInterest:true,rate:2,period:"Monthly",amount:100});
 assert.equal(quote.total,10200);assert.equal(quote.posting.interestPaid,100);assert.equal(quote.posting.principalAfter,10000);assert.equal(quote.posting.interestAfter,100);
 const s=postLoanReceipt(initial,input);assert.notEqual(s,initial);assert.equal(s.customers[0].balance,14100);assert.deepEqual(s["sales-invoices"],[bill]);assert.equal(loanState(s,loan).due,10100);
 const s2=postLoanReceipt(s,{...input,id:"r2",amount:3000});assert.equal(s2.customers[0].balance,11100);assert.equal(loanState(s2,loan).principal,7100);assert.equal(loanState(s2,loan).interest,0);
 assert.equal(receiptPrintData(s2.receipts[0]).remaining,7100);assert.equal(receiptPrintData(s2.receipts[0]).interestPaid,100);
 assert.equal(reversePostedReceipt(s2,input.id),s2);
 const rev=reversePostedReceipt(s2,"r2");assert.equal(rev.customers[0].balance,14100);
 const rev2=reversePostedReceipt(rev,input.id);assert.equal(rev2.customers[0].balance,14000);assert.equal(loanState(rev2,loan).due,10000);
});
test("loan rejects overpayment, ambiguous history and incorrect firm; no loan money in generic receipt",()=>{
 assert.equal(postLoanReceipt(initial,{...input,amount:10201}),initial);
 assert.equal(postLoanReceipt(initial,{...input,firmId:"other"}),initial);
 const previous={...initial,receipts:[{id:"old",customer:"QA",firmId:"main",date:today,amount:1000,otherDuePaid:1000,postedAllocations:[]}]};
 assert.match(loanReceiptCandidate(previous,input).problem,/earlier account/);
 assert.match(loanAccountPaymentProblem(initial,{id:"generic",customer:"QA",firmId:"main",amount:4001}),/Cash lent/);
 assert.equal(loanAccountPaymentProblem(initial,{id:"generic",customer:"QA",firmId:"main",amount:4000}),"");
 const noInterest=postLoanReceipt(initial,{...input,amount:2000,loanAddInterest:false});assert.equal(noInterest.customers[0].balance,12000);assert.equal(loanState(noInterest,loan).principal,8000);
});
test("Cash lent grid tallies quoted and carried interest, partial payment and unselected rows",async()=>{
 const {loanGridFigures}=await import("../src/features/agri/loan-repayment.ts");
 const preview=loanPaymentPreview(initial,loan,{date:today,addInterest:true,rate:2,period:"Monthly",amount:1000});
 const a=loanGridFigures(initial,loan,preview,true);
 assert.deepEqual([a.given,a.settled,a.principal,a.interest,a.payable,a.applied,a.after,a.status],[10000,0,10000,200,10200,1000,9200,"Part-paid"]);
 const b=loanGridFigures(initial,loan,preview,false);
 assert.deepEqual([b.interest,b.payable,b.applied,b.after,b.status],[0,10000,0,10000,"Unpaid"]);
 const saved=postLoanReceipt(initial,{...input,amount:100});
 const c=loanGridFigures(saved,loan,null,false);
 assert.deepEqual([c.paidInterest,c.carried,c.interest,c.payable,c.after],[100,100,100,10100,10100]);
 assert.equal(loanGridFigures(initial,{...loan,sourceImport:true},preview,true).payable,null);
});
test("controlled backdated loan payment accrues only to actual receipt date and then on unpaid principal",()=>{
 const firstDate=addDays(today,-15),olderBill={...bill,date:addDays(today,-20)},base={...initial,"sales-invoices":[olderBill]};
 const back={...input,date:firstDate,amount:1100};
 const p=loanPaymentPreview(base,loan,{date:firstDate,addInterest:true,rate:2,period:"Monthly",amount:1100});
 assert.equal(p.problem,"");assert.equal(p.posting.days,15);assert.equal(p.posting.newInterest,100);assert.equal(p.posting.interestPaid,100);assert.equal(p.posting.principalAfter,9000);
 const saved=postLoanReceipt(base,back);assert.equal(saved.receipts[0].date,firstDate);assert.equal(saved.customers[0].balance,13000);
 const second=postLoanReceipt(saved,{...input,id:"later-rc",amount:1090});assert.equal(second.receipts[0].loanPosting.days,15);assert.equal(second.receipts[0].loanPosting.newInterest,90);assert.equal(second.receipts[0].loanPosting.principalAfter,8000);assert.equal(second.customers[0].balance,12000);assert.equal(second["sales-invoices"][0],olderBill);
 assert.equal(reversePostedReceipt(second,back.id),second);
 const r=reversePostedReceipt(second,"later-rc");assert.equal(r.customers[0].balance,13000);assert.equal(reversePostedReceipt(r,back.id).customers[0].balance,14000);
});
test("backdated loan receipt rejects invalid/future/pre-loan dates and all later active same-firm account transactions",()=>{
 const firstDate=addDays(today,-15),base={...initial,"sales-invoices":[]};
 for(const d of ["2026-02-30",addDays(today,1),addDays(today,-31),""])assert.equal(postLoanReceipt(base,{...input,date:d}),base);
 assert.match(loanReceiptCandidate(initial,{...input,date:firstDate}).problem,/later farmer transaction/);
 for(const module of ["sales-returns","receipts","settlements","cash-advances"]){
  const dep={...base,[module]:[...(base[module]??[]),{id:"later-"+module,date:today,firmId:"main",customer:"QA",amount:0}]};
  assert.match(loanReceiptCandidate(dep,{...input,date:firstDate}).problem,/later farmer transaction/);
 }
 const foreign={...initial,"sales-invoices":[{...bill,firmId:"other"}]};
 assert.notEqual(postLoanReceipt(foreign,{...input,date:firstDate}),foreign);
 const cancelled={...initial,"sales-invoices":[{...bill,status:"Cancelled"}]};
 assert.notEqual(postLoanReceipt(cancelled,{...input,date:firstDate}),cancelled);
 const posted=postLoanReceipt(base,{...input,date:firstDate});
 const later={...posted,"sales-invoices":[bill]};
 assert.equal(reversePostedReceipt(later,input.id),later);
});
test("season settlement carries cash loans and flags historical unallocated adjustments without reinventing history",async()=>{
 const {seasonLoanAllocationProblem}=await import("../src/features/agri/loan-repayment.ts");
 const {applySeasonSettlement}=await import("../src/features/agri/store.ts");
 const {dueOf}=await import("../src/features/agri/format.ts");
 const si={firmId:"main",customer:"QA",no:"ST1",date:today,season:"Rabi 2026-27",interest:0,received:4000,mode:"Cash",discount:0,writeOff:false,promiseDate:"",notes:""};
 assert.equal(seasonLoanAllocationProblem(initial,si),"");
 const paidBills=applySeasonSettlement(initial,si);
 assert.equal(paidBills.customers[0].balance,10000);assert.equal(dueOf(paidBills["sales-invoices"][0]),0);assert.equal(loanState(paidBills,loan).due,10000);assert.equal(loanState(paidBills,loan).problem,"");
 for(const patch of [{received:14000},{received:4000,discount:1000},{received:4000,writeOff:true},{interest:100}]){
  assert.ok(seasonLoanAllocationProblem(initial,{...si,...patch}));
  assert.equal(applySeasonSettlement(initial,{...si,...patch}),initial);
 }
 const historic={...initial,settlements:[{id:"old",customer:"QA",firmId:"main",date:today,discount:1000,writtenOff:0,postedAllocations:[]}]};
 assert.match(loanState(historic,loan).problem,/earlier settlement adjustment/);
 assert.equal(postLoanReceipt(historic,input),historic);
});
test("loan history rejects a tampered posting rather than silently recomputing saved receipts",()=>{
 const s=postLoanReceipt(initial,input),rc=s.receipts[0],p={...rc.loanPosting,principalAfter:9900,loanBalanceAfter:10000};
 const tampered={...s,receipts:[{...rc,loanPosting:p}]};
 assert.match(loanState(tampered,loan).problem,/needs reconciliation/);
 assert.equal(postLoanReceipt(tampered,{...input,id:"next"}),tampered);
 assert.equal(reversePostedReceipt(tampered,rc.id),tampered);
 assert.equal(postLoanReceipt(initial,{...input,status:"Reversed"}),initial);
 assert.deepEqual(tampered.receipts[0].loanPosting,p);
});
