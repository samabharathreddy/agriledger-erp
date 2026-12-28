import test from "node:test";
import assert from "node:assert/strict";
import {registerHooks} from "node:module";
registerHooks({resolve(s,c,n){try{return n(s,c)}catch(e){if(s.startsWith(".")&&e.code==="ERR_MODULE_NOT_FOUND")return n(s+".ts",c);throw e}}});
const {historicalSeasonPlan,postHistoricalSeasonPayment,historicalSettlementActivity}=await import("../src/features/agri/historical-season.ts");
const {reverseHistoricalReceipt}=await import("../src/features/agri/historical-payment.ts");
const {dueOf,todayIso,addDays}=await import("../src/features/agri/format.ts");
const {invoiceCashReceived}=await import("../src/features/agri/farmer-ledger-model.ts");
const {receiptPrintData}=await import("../src/features/agri/receipt-print-model.ts");
const t=todayIso(),farmer={id:"f",name:"QA",firmId:"main",sourceImport:true,balance:1000,promiseDate:""};
const bill={id:"b",no:"P1",sourceImport:true,sourceFirm:"Sri",sourceTotal:1000,sourceDue:1000,paid:0,firmId:"main",customer:"QA",date:t,status:"Credit",lines:[{product:"test",qty:1,rate:1000,gst:0,sourceAmount:1000,sourceTax:0}]};
const s={customers:[farmer],"sales-invoices":[bill],receipts:[],settlements:[],"cash-advances":[]};
const input={id:"r",no:"RC-1",historicalTest:true,historicalCustomerId:"f",historicalSourceFirm:"Sri",customer:"QA",firmId:"main",date:t,amount:400,mode:"Cash",scopedBillIds:["b"],seasonClose:{label:"Last season",promiseDate:addDays(t,30),discount:100,writeOff:false}};
test("season part payment plus separately allocated discount carries exact outstanding and promise; reverse restores everything",()=>{
 const q=historicalSeasonPlan(s,input);assert.equal(q.problem,"");assert.equal(q.after,500);
 const n=postHistoricalSeasonPayment(s,input,"QA",t);assert.equal(n.customers[0].balance,500);assert.equal(n.customers[0].promiseDate,addDays(t,30));assert.equal(n.receipts[0].amount,400);assert.equal(dueOf(n["sales-invoices"][0]),500);assert.equal(invoiceCashReceived(n["sales-invoices"][0]),400);assert.equal(n.settlements[0].discount,100);assert.equal(receiptPrintData(n.receipts[0]).seasonDiscount,100);
 const rev=reverseHistoricalReceipt(n,n.receipts[0],"QA",t);assert.equal(rev.customers[0].balance,1000);assert.equal(rev.customers[0].promiseDate,"");assert.equal(dueOf(rev["sales-invoices"][0]),1000);assert.equal(rev.settlements[0].status,"Reversed");
});
test("discount is limited to bill principal; scoped interest paid first and no write-off without reason",()=>{
 const bad={...input,seasonClose:{...input.seasonClose,discount:601}};assert.ok(historicalSeasonPlan(s,bad).problem);assert.equal(postHistoricalSeasonPayment(s,bad,"QA",t),s);
 assert.ok(historicalSeasonPlan(s,{...input,seasonClose:{...input.seasonClose,writeOff:true}}).problem);
 const quote={...input,collectionInterestEntries:[{invoiceId:"b",mode:"fixed",value:"50",due:1000,amount:50}]};
 const n=postHistoricalSeasonPayment(s,quote,"QA",t);assert.equal(n.receipts[0].interestPaid,50);assert.equal(n.receipts[0].principalPaid,350);assert.equal(n.customers[0].balance,550);assert.equal(n.settlements.length,1);assert.equal(reverseHistoricalReceipt(n,n.receipts[0],"QA",t).customers[0].balance,1000);
});

test("import settlement register counts actual receipt date, not bill scope; crop and reversal remain separate",()=>{
 const rows=[{id:"s1",date:"2026-12-29",season:"All bills · All seasons",status:"Posted",mode:"Cash",received:500,discount:100},{id:"s2",date:"2026-12-29",season:"Before last season",status:"Posted",mode:"Crop settlement",received:200},{id:"s3",date:"2026-12-29",season:"All bills",status:"Reversed",mode:"Crop settlement",received:900,discount:400},{id:"s4",date:"2026-10-10",season:"All bills",status:"Posted",mode:"Cash",received:300}];
 const r=historicalSettlementActivity(rows,"Rabi 2026-27");assert.equal(r.moneyCollected,500);assert.equal(r.cropAdjusted,200);assert.equal(r.discount,100);assert.equal(r.history.length,3);
 assert.equal(historicalSettlementActivity(rows,"All seasons").moneyCollected,800);assert.equal(historicalSettlementActivity(rows,"Kharif 2026").moneyCollected,300);
});

test("closure tracks selected firm scope independently of entire farmer account, and preserves existing promise",()=>{
 const other={...bill,id:"b2",no:"P2",sourceFirm:"ODCMS",sourceDue:500,sourceTotal:500,lines:[{...bill.lines[0],rate:500,sourceAmount:500}]};
 const store={...s,customers:[{...farmer,balance:1500,promiseDate:addDays(t,20)}],"sales-invoices":[bill,other]};
 const req={...input,amount:100,scopedBillIds:["b2"],historicalSourceFirm:"ODCMS",notes:"QA reason",seasonClose:{...input.seasonClose,discount:0,writeOff:true,promiseDate:""}};
 const n=postHistoricalSeasonPayment(store,req,"QA",t);assert.equal(n.customers[0].balance,1000);assert.equal(n.customers[0].promiseDate,addDays(t,20));assert.equal(n.settlements[0].selectedDueBefore,500);assert.equal(n.settlements[0].selectedRemainingAfter,0);assert.equal(n.settlements[0].writtenOff,400);assert.equal(n.settlements[0].carried,1000);assert.equal(n.settlements[0].notes,"QA reason");assert.equal(receiptPrintData(n.receipts[0]).seasonSelectedRemainingAfter,0);assert.equal(reverseHistoricalReceipt(n,n.receipts[0],"QA",t).customers[0].balance,1500);
});

test("writing off one firm does not get blocked by unpaid interest on unrelated selected-excluded bill",()=>{
 const other={...bill,id:"b2",no:"P2",sourceFirm:"ODCMS",sourceDue:500,sourceTotal:500,lines:[{...bill.lines[0],rate:500,sourceAmount:500}]};
 const store={...s,customers:[{...farmer,balance:1600}],"sales-invoices":[bill,other],settlements:[{id:"charge",customer:"QA",firmId:"main",historicalTest:true,historicalCustomerId:"f",date:t,interest:100,status:"Posted",interestBillBreakdown:[{id:"b",no:"P1",interest:100}]}]};
 const req={...input,amount:100,scopedBillIds:["b2"],historicalSourceFirm:"ODCMS",notes:"QA",seasonClose:{...input.seasonClose,discount:0,writeOff:true,promiseDate:""}};
 const q=historicalSeasonPlan(store,req);assert.equal(q.problem,"");assert.equal(q.after,1100);assert.equal(q.selectedRemainingAfter,0);
});
