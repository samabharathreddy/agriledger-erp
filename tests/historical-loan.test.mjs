import test from "node:test";
import assert from "node:assert/strict";
import {registerHooks} from "node:module";
registerHooks({resolve(s,c,n){try{return n(s,c)}catch(e){if(s.startsWith(".")&&e.code==="ERR_MODULE_NOT_FOUND")return n(s+".ts",c);throw e}}});
const {todayIso,addDays}=await import("../src/features/agri/format.ts");
const {postHistoricalLoan,historicalLoanProblem}=await import("../src/features/agri/historical-loan.ts");
const {loanReceiptCandidate,postLoanReceipt,loanState}=await import("../src/features/agri/loan-repayment.ts");
const {historicalPaymentPlan,reverseHistoricalReceipt}=await import("../src/features/agri/historical-payment.ts");
const {receiptPrintData,historicalReceiptSourceLabel}=await import("../src/features/agri/receipt-print-model.ts");
const t=todayIso(),old=addDays(t,-30),c={id:"farmer",name:"QA",firmId:"main",sourceImport:true,balance:1000},bill={id:"bill",no:"P1",customer:"QA",firmId:"main",sourceImport:true,sourceFirm:"ODCMS",sourceDue:1000,date:old,status:"Credit",lines:[{product:"Test",qty:1,rate:1000,gst:0}]};
const base={customers:[c],"sales-invoices":[bill],"cash-advances":[],receipts:[],settlements:[]};
const req={id:"loan",historicalTest:true,historicalCustomerId:"farmer",customer:"QA",firmId:"main",sourceFirm:"ODCMS",date:old,amount:1000,interestRate:2,interestPeriod:"Monthly",mode:"Cash",reason:"Test"};
const pay={id:"pay",historicalTest:true,historicalCustomerId:"farmer",historicalSourceFirm:"ODCMS",customer:"QA",firmId:"main",loanId:"loan",date:t,amount:100,loanAddInterest:true,loanRate:2,loanPeriod:"Monthly",mode:"Cash"};
test("imported loan adds principal without changing sales or stock; partial payment interest first; reverse exactly",()=>{
 const s=postHistoricalLoan(base,req,"QA",t);assert.notEqual(s,base);assert.equal(s.customers[0].balance,2000);assert.deepEqual(s["sales-invoices"],[bill]);assert.equal(s["cash-advances"][0].sourceFirm,"ODCMS");
 const loan=s["cash-advances"][0];assert.equal(loanState(s,loan).due,1000);
 const quote=loanReceiptCandidate(s,pay);assert.equal(quote.problem,"");
 const next=postLoanReceipt(s,pay);assert.equal(next.customers[0].balance,1920);assert.equal(loanState(next,loan).principal,920);assert.equal(next.receipts[0].loanPosting.interestPaid,20);assert.equal(receiptPrintData(next.receipts[0]).historicalTest,true);assert.equal(historicalReceiptSourceLabel(next.receipts[0]),"ODCMS");assert.deepEqual(next["sales-invoices"],[bill]);
 const reversed=reverseHistoricalReceipt(next,next.receipts[0],"QA",t);assert.equal(reversed.customers[0].balance,2000);assert.equal(loanState(reversed,loan).due,1000);assert.equal(reversed["receipt-reversals"][0].status,"Reversed");
});
test("ordinary collection cannot absorb the open loan even with advance checkbox",()=>{
 const s=postHistoricalLoan(base,req,"QA",t);
 const p={id:"billpay",no:"RC-1234",historicalTest:true,historicalCustomerId:"farmer",firmId:"main",customer:"QA",amount:1500,date:t,mode:"Cash",historicalAllowAdvance:true};
 assert.ok(historicalPaymentPlan(s,p).problem);assert.equal(historicalPaymentPlan(s,{...p,amount:1000}).problem,"");
});
test("cross-firm, other farmer, invalid date, double disbursement, overpayment and duplicate digital reference prevented",()=>{
 for(const patch of [{sourceFirm:"Sri"},{historicalCustomerId:"other"},{date:addDays(t,1)},{amount:-10},{amount:10.999}])assert.ok(historicalLoanProblem(base,{...req,...patch}));
 const s=postHistoricalLoan(base,req,"QA",t);assert.equal(postHistoricalLoan(s,req,"QA",t),s);
 for(const patch of [{historicalSourceFirm:"Sri"},{historicalCustomerId:"other"},{amount:1021},{date:addDays(t,1)}])assert.equal(postLoanReceipt(s,{...pay,...patch}),s);
 const saved=postLoanReceipt(s,{...pay,mode:"UPI",reference:"TEST1"});assert.notEqual(saved,s);assert.equal(postLoanReceipt(saved,{...pay,id:"pay2",mode:"UPI",reference:"test1"}),saved);
});
test("loan reversal preserves original voucher, cannot remove a loan with live receipts",async()=>{
 const {reverseHistoricalLoan}=await import("../src/features/agri/historical-loan.ts");
 const s=postHistoricalLoan(base,req,"QA",t),loan=s["cash-advances"][0];
 const p=postLoanReceipt(s,pay);assert.equal(reverseHistoricalLoan(p,loan,"QA",t),p);
 const r=reverseHistoricalReceipt(p,p.receipts[0],"QA",t);
 const c=reverseHistoricalLoan(r,loan,"QA",t);assert.equal(c.customers[0].balance,1000);assert.equal(c["cash-advances"][0].status,"Reversed");assert.equal(c["cash-advances"][0].amount,1000);
 assert.equal(reverseHistoricalLoan(c,c["cash-advances"][0],"QA",t),c);
});
test("loan register omits reversed principal and edits an unallocated loan through exact balance delta",async()=>{
 const {editHistoricalLoan,reverseHistoricalLoan}=await import("../src/features/agri/historical-loan.ts");
 const s=postHistoricalLoan(base,req,"QA",t),l=s["cash-advances"][0];const changed=editHistoricalLoan(s,l,{...l,amount:1250},"QA",t);assert.equal(changed.customers[0].balance,2250);assert.equal(changed["cash-advances"][0].amount,1250);
 assert.equal(editHistoricalLoan(changed,changed["cash-advances"][0],{...changed["cash-advances"][0],sourceFirm:"wrong"},"QA",t),changed);
 const rev=reverseHistoricalLoan(changed,changed["cash-advances"][0],"QA",t);assert.equal(rev.customers[0].balance,1000);
 const {MODULES}=await import("../src/features/agri/modules.ts");const m=MODULES.find(r=>r.id==="cash-advances");assert.equal(m.stats(rev["cash-advances"])[0].note,"0 active entries");
});
