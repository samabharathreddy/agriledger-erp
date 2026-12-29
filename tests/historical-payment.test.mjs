import test from "node:test";
import assert from "node:assert/strict";
import {registerHooks} from "node:module";
registerHooks({resolve(s,c,n){try{return n(s,c)}catch(e){if(s.startsWith(".")&&e.code==="ERR_MODULE_NOT_FOUND")return n(s+".ts",c);throw e}}});
const {historicalPaymentProblem,postHistoricalPayment,historicalReceiptReversalProblem,reverseHistoricalReceipt}=await import("../src/features/agri/historical-payment.ts");
const {dueOf,totalsOf}=await import("../src/features/agri/format.ts");
const {postedPaymentsForBill,ledgerBill}=await import("../src/features/agri/farmer-ledger-model.ts");
const {openInterestCharges}=await import("../src/features/agri/interest-payments.ts");
const now="2026-12-29",at=now+"T06:00:00Z";
const bill=(id,sourceFirm,amount,date="2026-11-01")=>({id,sourceImport:true,sourceFirm,firmId:"main",customer:"QA Farmer",no:"DUP-01",date,status:"Partial",paid:20,sourceDue:amount,sourceTotal:amount+20,sourceTaxable:amount+20,sourceTax:0,lines:[{product:"QA",batch:"A",qty:1,rate:amount+20,gst:0,sourceAmount:amount+20}]});
const sourceReceipt={id:"source-payment",sourceImport:true,sourceArchiveRole:"transactions",sourceEventType:"Payment-In",sourcePartyId:"f1",firmId:"main",customer:"QA Farmer",date:"2026-11-02",amount:20,mode:"Cash",no:"SOURCE"};
const b1=bill("sri","Sri Venkateswara",100),b2=bill("odcms","ODCMS",50,"2026-11-03"),other={...b2,id:"other",customer:"Other farmer"};
const customer={id:"f1",sourceImport:true,firmId:"main",name:"QA Farmer",balance:150};
const st={"sales-invoices":[b1,b2,other],customers:[customer,{id:"f2",sourceImport:true,firmId:"main",name:"Other farmer",balance:50}],receipts:[sourceReceipt]};
const request=(amount,extras={})=>({id:"test-p1",no:"RC-0001",firmId:"main",historicalTest:true,historicalCustomerId:"f1",sourceImport:false,customer:"QA Farmer",mode:"Cash",amount,date:now,...extras});
const get=(s,id)=>s["sales-invoices"].find(b=>b.id===id);
test("Old Data test payment follows recorded oldest dues, keeps source invoices and payments intact",()=>{
 const before=JSON.stringify(st);
 const saved=postHistoricalPayment(st,request(125),"QA",at,now);
 assert.equal(dueOf(get(saved,"sri")),0);assert.equal(dueOf(get(saved,"odcms")),25);assert.equal(dueOf(get(saved,"other")),50);
 assert.equal(saved.customers[0].balance,25);assert.equal(get(saved,"sri").status,"Paid");assert.equal(get(saved,"odcms").status,"Partial");
 assert.equal(get(saved,"sri").sourceTotal,b1.sourceTotal);assert.equal(get(saved,"sri").sourceDue,b1.sourceDue);assert.equal(get(saved,"sri").paid,20);
 assert.equal(ledgerBill(get(saved,"sri")).settled,120);assert.equal(totalsOf(get(saved,"sri")).total,120);
 assert.equal(saved.receipts[1],sourceReceipt);assert.equal(JSON.stringify(st),before);
 assert.deepEqual(saved.receipts[0].postedAllocations.map(a=>[a.invoiceId,a.sourceFirm,a.amount]),[["sri","Sri Venkateswara",100],["odcms","ODCMS",25]]);
 assert.equal(postedPaymentsForBill(get(saved,"odcms"),saved.receipts)[0].amount,25);
 assert.equal(saved.receipts[0].principalPaid,125);assert.equal(saved.receipts[0].balanceBefore,150);assert.equal(saved.receipts[0].balanceAfter,25);
 assert.match(historicalPaymentProblem(saved,request(125),now),/receipt number/);
});
test("Source firm and exact bill id do not collide even when invoice numbers match",()=>{
 let row=request(30,{historicalSourceFirm:"ODCMS",scopedBillIds:["odcms"]});
 const s=postHistoricalPayment(st,row,"QA",at,now);
 assert.equal(dueOf(get(s,"odcms")),20);assert.equal(dueOf(get(s,"sri")),100);assert.equal(dueOf(get(s,"other")),50);
 assert.match(historicalPaymentProblem(st,request(30,{historicalSourceFirm:"ODCMS",scopedBillIds:["sri"]}),now),/selected bill/);
 assert.match(historicalPaymentProblem(st,request(70,{historicalSourceFirm:"ODCMS",scopedBillIds:["odcms"]}),now),/exceeds/);
 assert.match(historicalPaymentProblem(st,request(10,{scopedBillIds:["other"]}),now),/selected bill/);
 assert.match(historicalPaymentProblem(st,request(30,{historicalCustomerId:"f2"}),now),/uniquely matched/);
});
test("Unallocated positive account balance is separate and advance requires explicit consent",()=>{
 const open={...st,customers:[{...customer,balance:200},st.customers[1]]};
 const paid=postHistoricalPayment(open,request(200),"QA",at,now);
 assert.equal(paid.customers[0].balance,0);assert.equal(paid.receipts[0].otherDuePaid,50);assert.equal(paid.receipts[0].unappliedAdvance,0);
 assert.match(historicalPaymentProblem(st,request(151),now),/Confirm an advance/);
 const advanced=postHistoricalPayment(st,request(160,{historicalAllowAdvance:true}),"QA",at,now);
 assert.equal(advanced.customers[0].balance,-10);assert.equal(advanced.receipts[0].unappliedAdvance,10);
 assert.equal(historicalReceiptReversalProblem(advanced,advanced.receipts[0]),"");
 assert.match(historicalReceiptReversalProblem({...advanced,customers:[{...advanced.customers[0],balance:0},advanced.customers[1]]},advanced.receipts[0]),/advance credit/);
 const mismatch={...st,customers:[{...customer,balance:80},st.customers[1]]};
 const capped=postHistoricalPayment(mismatch,request(80),"QA",at,now);
 assert.equal(capped.customers[0].balance,0);assert.equal(dueOf(get(capped,"sri")),20);assert.equal(dueOf(get(capped,"odcms")),50);
});
test("Reference, invalid money/date, future date, duplicate and archived-source protections",()=>{
 assert.match(historicalPaymentProblem(st,request(10.001),now),/decimal/);
 assert.match(historicalPaymentProblem(st,request(10,{date:"2027-01-01"}),now),/future/);
 assert.match(historicalPaymentProblem(st,request(10,{date:"2026-10-01",scopedBillIds:["sri"]}),now),/selected bill/);
 const first=postHistoricalPayment(st,request(10,{mode:"UPI",reference:"TEST-UPI-1"}),"QA",at,now);
 assert.match(historicalPaymentProblem(first,request(10,{id:"new",no:"RC-0002",mode:"UPI",reference:"test-upi-1"}),now),/reference/);
 assert.match(historicalReceiptReversalProblem(st,sourceReceipt),/saved Old Data test receipt/);
});
test("Reversal restores exact bill and farmer balances, archives original test receipt",()=>{
 const posted=postHistoricalPayment(st,request(125),"QA",at,now),receipt=posted.receipts[0];
 assert.equal(historicalReceiptReversalProblem(posted,receipt),"");
 const undone=reverseHistoricalReceipt(posted,receipt,"QA",at);
 assert.equal(undone.customers[0].balance,150);assert.equal(dueOf(get(undone,"sri")),100);assert.equal(dueOf(get(undone,"odcms")),50);
 assert.equal(undone.receipts[0],sourceReceipt);assert.equal(undone["receipt-reversals"][0].status,"Reversed");
 assert.equal(reverseHistoricalReceipt(undone,receipt,"QA",at),undone);
 const cancelled={...posted,"sales-invoices":posted["sales-invoices"].map(b=>b.id==="sri"?{...b,status:"Cancelled"}:b)};
 assert.match(historicalReceiptReversalProblem(cancelled,receipt),/cancelled/);
});
test("Explicit interest is a distinct test assessment, interest clears before principal and reversal restores both",()=>{
 const row=request(50,{scopedBillIds:["sri"],collectionInterestEntries:[{invoiceId:"sri",mode:"fixed",value:"30",due:100,amount:30}]});
 assert.equal(historicalPaymentProblem(st,row,now),"");
 const s=postHistoricalPayment(st,row,"QA",at,now);
 const r=s.receipts[0];
 assert.equal(r.assessmentInterest,30);assert.equal(r.interestPaid,30);assert.equal(r.principalPaid,20);
 assert.equal(dueOf(get(s,"sri")),80);assert.equal(s.customers[0].balance,130);
 assert.equal(s.settlements[0].interest,30);assert.equal(s.settlements[0].historicalTest,true);
 assert.equal(openInterestCharges(s.settlements,s.receipts,customer.name,"main")[0].due,0);
 const undone=reverseHistoricalReceipt(s,r,"QA",at);
 assert.equal(undone.customers[0].balance,150);assert.equal(dueOf(get(undone,"sri")),100);assert.equal(undone.settlements[0].status,"Reversed");
});
test("Part interest payment carries forward and later allocation cannot be reversed out of order",()=>{
 const first=postHistoricalPayment(st,request(20,{scopedBillIds:["sri"],collectionInterestEntries:[{invoiceId:"sri",mode:"fixed",value:"30",due:100,amount:30}]}),"QA",at,now);
 assert.equal(first.customers[0].balance,160);assert.equal(dueOf(get(first,"sri")),100);
 const second=postHistoricalPayment(first,request(50,{id:"p2",no:"RC-0002",scopedBillIds:["sri"]}),"QA",at,now);
 assert.equal(second.receipts[0].interestPaid,10);assert.equal(second.receipts[0].principalPaid,40);
 assert.equal(second.customers[0].balance,110);assert.equal(dueOf(get(second,"sri")),60);
 assert.match(historicalReceiptReversalProblem(second,first.receipts[0]),/later payments/);
 const undone2=reverseHistoricalReceipt(second,second.receipts[0],"QA",at);
 const undone1=reverseHistoricalReceipt(undone2,first.receipts[0],"QA",at);
 assert.equal(undone1.customers[0].balance,150);
 assert.equal(dueOf(get(undone1,"sri")),100);
});

test("Imported digital reference is optional; similar missing-reference receipts require explicit confirmation",()=>{
 const r=request(10,{mode:"UPI",reference:""});assert.equal(historicalPaymentProblem(st,r,now),"");const first=postHistoricalPayment(st,r,"QA",at,now);
 const again=request(10,{id:"test-p2",no:"RC-0002",mode:"UPI",reference:""});assert.match(historicalPaymentProblem(first,again,now),/Similar payment/);assert.equal(postHistoricalPayment(first,again,"QA",at,now),first);
 assert.equal(historicalPaymentProblem(first,{...again,historicalRepeatConfirmed:true},now),"");
 const actual=postHistoricalPayment(first,{...again,historicalRepeatConfirmed:true},"QA",at,now);assert.equal(actual.customers[0].balance,130);
 assert.equal(historicalPaymentProblem(first,{...again,amount:11},now),"");
});

test("Backdated payment against an independent imported bill uses actual date; overlapping later interest is not consumed",()=>{
 const later=postHistoricalPayment(st,request(30,{scopedBillIds:["sri"],collectionInterestEntries:[{invoiceId:"sri",mode:"fixed",value:"50",due:100,amount:50}]}),"QA",at,now);
 const independent=request(15,{id:"old",no:"RC-0002",date:"2026-12-20",scopedBillIds:["odcms"],historicalSourceFirm:"ODCMS",collectionInterestEntries:[{invoiceId:"odcms",mode:"fixed",value:"5",due:50,amount:5}]});
 assert.equal(historicalPaymentProblem(later,independent,now),"");
 const next=postHistoricalPayment(later,independent,"QA",at,now);
 assert.equal(next.receipts[0].date,"2026-12-20");assert.equal(next.receipts[0].interestPaid,5);assert.equal(next.receipts[0].principalPaid,10);
 assert.equal(dueOf(get(next,"odcms")),40);assert.equal(dueOf(get(next,"sri")),100);
 assert.match(historicalPaymentProblem(later,request(10,{id:"old",no:"RC-0002",date:"2026-12-20",scopedBillIds:["sri"]}),now),/later payment or interest assessment/);
 assert.equal(openInterestCharges(next.settlements,next.receipts,customer.name,"main").find(c=>c.invoiceId==="sri").due,20);
});

test("Old Data acknowledgement uses the exact posted receipt and rejects changed payment or firm",async()=>{
 const {receiptAcknowledgementKey,receiptAcknowledgementOf}=await import("../src/features/agri/receipt-acknowledgement.ts");
 const png="data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/lfsAAAAASUVORK5CYII=";
 const req=request(30,{historicalSourceFirm:"ODCMS",scopedBillIds:["odcms"]});
 const unsigned=postHistoricalPayment(st,req,"QA",at,now);
 const draft={method:"digital",signature:png,key:receiptAcknowledgementKey(unsigned.receipts[0],"f1"),confirmedAt:new Date().toISOString()};
 const signed=postHistoricalPayment(st,{...req,acknowledgementDraft:draft},"QA",at,now);
 assert.equal(receiptAcknowledgementOf(signed.receipts[0]).status,"Signature captured");
 assert.equal(dueOf(get(signed,"odcms")),20); assert.equal(dueOf(get(signed,"sri")),100);
 assert.equal(signed.customers[0].balance,120);
 assert.equal(postHistoricalPayment(st,{...req,amount:31,acknowledgementDraft:draft},"QA",at,now),st);
 assert.equal(postHistoricalPayment(st,{...req,historicalSourceFirm:"Sri Venkateswara",scopedBillIds:["sri"],acknowledgementDraft:draft},"QA",at,now),st);
 const paper=postHistoricalPayment(st,{...req,acknowledgementDraft:{method:"thumb-paper"}},"QA",at,now);
 assert.equal(receiptAcknowledgementOf(paper.receipts[0]).status,"Thumb impression pending");
 assert.equal(receiptAcknowledgementOf(paper.receipts[0]).signature,undefined);
 const reversed=reverseHistoricalReceipt(signed,signed.receipts[0],"QA",at);
 assert.equal(reversed.customers[0].balance,150);
 assert.equal(receiptAcknowledgementOf(reversed["receipt-reversals"][0]).status,"Signature captured");
 assert.equal(st.customers[0].balance,150);
});
test("Single historical invoice payment displays and applies only the selected bill",async()=>{
 const {receiptAllocationPreview}=await import("../src/features/agri/farmer-ledger-model.ts");
 const {collectionWorkspaceRows,collectionRowsWithInterest,collectionViewTotals}=await import("../src/features/agri/payment-workspace.ts");
 const preview=receiptAllocationPreview([b2],150,30,undefined,["odcms"]);
 const rows=collectionRowsWithInterest(collectionWorkspaceRows([b2],preview,true,"Rabi 2026-27"),[],[],now);
 assert.equal(rows.length,1);
 assert.equal(rows.find(r=>r.id==="sri"),undefined);
 assert.equal(rows.find(r=>r.id==="odcms").applied,30);
 assert.equal(rows.find(r=>r.id==="odcms").after,20);
 assert.equal(collectionViewTotals(rows).after,20);
 const saved=postHistoricalPayment(st,request(30,{historicalSourceFirm:"ODCMS",scopedBillIds:["odcms"]}),"QA",at,now);
 assert.equal(dueOf(get(saved,"sri")),100);
 assert.equal(dueOf(get(saved,"odcms")),20);
});