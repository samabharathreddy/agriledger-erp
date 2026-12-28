import test from "node:test";import assert from "node:assert/strict";import {registerHooks} from "node:module";
registerHooks({resolve(s,c,n){try{return n(s,c)}catch(e){if(s.startsWith(".")&&e.code==="ERR_MODULE_NOT_FOUND")return n(s+".ts",c);throw e}}});
const {historicalDigitalReferenceTaken}=await import("../src/features/agri/historical-money-reference.ts");
const {duplicatePaymentReference}=await import("../src/features/agri/payment-receipt.ts");
const cash={id:"r",firmId:"main",historicalTest:true,sourceImport:false,status:"Paid",mode:"UPI",reference:"TX 123"};
test("known reference is exclusive across imported test payment methods and firms, not missing or cash references",()=>{
 const s={receipts:[cash]};assert.equal(duplicatePaymentReference(s,{...cash,id:"other",mode:"Bank transfer",historicalSourceFirm:"Sri",reference:"tx123"}),true);
 assert.equal(historicalDigitalReferenceTaken(s,"main","UPI","",undefined),false);assert.equal(historicalDigitalReferenceTaken(s,"main","Cash","tx123"),false);assert.equal(historicalDigitalReferenceTaken(s,"another","UPI","tx123"),false);assert.equal(historicalDigitalReferenceTaken(s,"main","UPI","tx123",cash.id),false);
});
test("loan, refund, crop payout and mill collections cannot reuse another explicit reference",()=>{
 const s={"cash-advances":[{...cash,id:"loan",reference:"loanref"}],"sales-returns":[{id:"r1",firmId:"main",historicalReturn:true,status:"Refunded",refundAmount:20,refundMode:"Bank refund",refundReference:"returnref"}],"sales-invoices":[{id:"b",firmId:"main",status:"Cancelled",historicalCancellation:{id:"c",mode:"UPI refund",refundReference:"cancelref",refundAmount:10}}],"crop-intakes":[{id:"crop",firmId:"main",status:"Active",historicalTest:true,cropPayouts:[{id:"p",mode:"Bank transfer",amount:20,reference:"cropref"}]}],"crop-shipments":[{id:"mill",firmId:"main",status:"Received",historicalTest:true,cropShipment:{receipts:[{id:"m",mode:"Bank transfer",amount:20,reference:"millref"}]}}]};
 for(const ref of ["loanref","returnref","cancelref","cropref","millref"])assert.equal(historicalDigitalReferenceTaken(s,"main","UPI",ref),true,ref);
});
test("reversed test money and original historical archive do not occupy a new working reference",()=>{
 const s={receipts:[{...cash,status:"Reversed"},{...cash,id:"src",sourceImport:true,historicalTest:false}]};assert.equal(historicalDigitalReferenceTaken(s,"main","Bank transfer","tx123"),false);
});
test("loan issue and ordinary payment reject another screen's reference without changing a valid account",async()=>{
 const {historicalLoanProblem,postHistoricalLoan}=await import("../src/features/agri/historical-loan.ts");
 const {historicalPaymentProblem,postHistoricalPayment}=await import("../src/features/agri/historical-payment.ts");
 const {todayIso}=await import("../src/features/agri/format.ts");
 const day=todayIso(),farmer={id:"c",name:"QA",firmId:"main",sourceImport:true,balance:1000};
 const bill={id:"bill",no:"F1",customer:"QA",firmId:"main",sourceImport:true,sourceFirm:"Sri",sourceTotal:1000,sourceDue:1000,paid:0,date:day,status:"Credit",lines:[{product:"Test",qty:1,rate:1000,gst:0}]};
 const base={customers:[farmer],"sales-invoices":[bill],receipts:[]};
 const loan={id:"loan",historicalTest:true,historicalCustomerId:"c",customer:"QA",firmId:"main",sourceFirm:"Sri",date:day,amount:100,interestRate:2,interestPeriod:"Monthly",mode:"Bank transfer",reason:"QA",reference:"LOAN-REF"};
 const r={id:"receipt",no:"RC1",firmId:"main",historicalTest:true,historicalCustomerId:"c",historicalSourceFirm:"Sri",customer:"QA",date:day,amount:100,mode:"UPI",reference:"loan-ref",scopedBillIds:["bill"]};
 const n=postHistoricalLoan(base,loan,"QA",day);assert.notEqual(n,base);assert.match(historicalPaymentProblem(n,r),/reference is already recorded/);assert.equal(postHistoricalPayment(n,r,"QA",day),n);
 const paid=postHistoricalPayment(base,{...r,reference:"sale-ref"},"QA",day);assert.notEqual(paid,base);assert.match(historicalLoanProblem(paid,{...loan,reference:" SALE-REF "}),/reference is already recorded/);assert.equal(postHistoricalLoan(paid,{...loan,reference:"sale-ref"},"QA",day),paid);
});
