import test from "node:test";
import assert from "node:assert/strict";
import {registerHooks} from "node:module";
registerHooks({resolve(s,c,n){try{return n(s,c)}catch(e){if(s.startsWith(".")&&e.code==="ERR_MODULE_NOT_FOUND")return n(s+".ts",c);throw e}}});
const {projectHistoricalPayments,refreshHistoricalPaymentProjection,markPaymentSourceUnavailable,historicalPaymentImportInfo,hasCurrentHistoricalPaymentProjection,isHistoricalPaymentIn}=await import("../src/features/agri/vyapar-test-data.ts");
const {buildFarmerBillsPrintModel,defaultAllBillsOptions}=await import("../src/features/agri/farmer-all-bills-print.ts");
const {receiptPostingProblem,receiptReversalProblem}=await import("../src/features/agri/farmer-ledger-model.ts");
const customer={id:"vyapar-party-2",sourceName:"QA Farmer",name:"QA Farmer",firmId:"main",sourceImport:true,balance:12345};
const headers=["Date","Reference No","Party Name","Category Name","Type","Total","Payment Type","Paid","Received","Balance","Payment Status","Description"];
const row=(n,opts={})=>({row:n,cells:["05/01/2025",String(n),"QA Farmer","","Payment-In ","100.00","Cash","","100.00","","Used","QA description"].map((v,i)=>opts[i]??v)});
const source=(rows,hash="sha-test")=>({role:"transactions",hash,filename:"QA transactions.xlsx",sheets:[{name:"All Transactions",headers,rows,footer:[]}]});
test("eight explicit Used payments including independent duplicate-looking rows; no fabricated payment allocations",()=>{
  const file=source([...Array.from({length:8},(_,i)=>row(i+2,{1:i===1?"2":String(i+2)})),row(20,{4:"Sale"}),row(21,{4:"Payment-Out"})]);
  const p=projectHistoricalPayments([customer],file);
  assert.equal(p.summary.candidateCount,8);assert.equal(p.summary.importedCount,8);assert.equal(p.summary.totalReceived,800);
  assert.equal(p.issues.length,0);assert.equal(new Set(p.receipts.map(x=>x.id)).size,8);assert.equal(p.receipts[0].date,"2025-01-05");
  for(const x of p.receipts){assert.ok(isHistoricalPaymentIn(x));assert.equal(x.sourcePartyId,customer.id);assert.equal(x.status,"Used");assert.equal(x.sourceWorkbook,file.filename);assert.equal(x.againstInvoice,"");assert.equal(x.ledgerAllocation,undefined);assert.equal(x.postedAllocations,undefined);}
});
test("quarantine ambiguous source parties, malformed payment values and non-completed transactions with source row",()=>{
  const ambiguous={...customer,id:"duplicate",sourceName:"qa  farmer"}, good={...customer,id:"good",sourceName:"Good Farmer",name:"Good Farmer"};
  const p=projectHistoricalPayments([customer,ambiguous,good],source([row(2),row(3,{2:"Missing Farmer"}),row(4,{2:"Good Farmer",0:"31/02/2025"}),row(5,{2:"Good Farmer",10:"Cancelled"}),row(6,{2:"Good Farmer",8:"90"}),row(7,{2:"Good Farmer",7:"100"}),row(8,{2:"Good Farmer",8:"abc"}),row(9,{2:"Good Farmer",5:"",8:""})]));
  assert.equal(p.receipts.length,0);assert.equal(p.summary.excludedCount,8);
  assert.deepEqual(p.issues.map(x=>x.issueCode),["ambiguous-party","unmatched-party","invalid-date","inactive-type","conflicting-amount","conflicting-direction","invalid-amount","missing-positive-amount"]);
  assert.equal(p.issues[0].sourceRow,2);
});
test("cached migration replaces only historical records; preserves all account snapshots and operational receipts",()=>{
  const base={customers:[customer],receipts:[{id:"live",amount:25,customer:"QA Farmer"}],"sales-invoices":[{id:"bill",amount:500,paid:400}],products:[{id:"stock",qty:100}]};
  const missing=refreshHistoricalPaymentProjection(base);assert.equal(historicalPaymentImportInfo(missing,customer).status,"missing");assert.ok(hasCurrentHistoricalPaymentProjection(missing));
  const file=source([row(2),row(3)]);
  const loaded=refreshHistoricalPaymentProjection(missing,file);assert.equal(loaded.customers,base.customers);assert.equal(loaded["sales-invoices"],base["sales-invoices"]);assert.equal(loaded.products,base.products);
  assert.equal(loaded.receipts.length,3);assert.equal(loaded.receipts[2],base.receipts[0]);assert.equal(historicalPaymentImportInfo(loaded,customer).total,200);assert.equal(refreshHistoricalPaymentProjection(loaded,file),loaded);
  const unavailable=markPaymentSourceUnavailable(loaded);assert.equal(historicalPaymentImportInfo(unavailable,customer).status,"unavailable");assert.equal(unavailable.receipts,loaded.receipts);
  const replaced=refreshHistoricalPaymentProjection(unavailable,source([row(9)],"new"));assert.equal(replaced.receipts.length,2);assert.equal(replaced.receipts[1],base.receipts[0]);assert.match(receiptPostingProblem(replaced,replaced.receipts[0]),/Historical/i);assert.match(receiptReversalProblem(replaced,replaced.receipts[0]),/Historical/i);
});
test("print receives unallocated source history as exact historical amounts, never inferred bill settlement",()=>{
  const data=projectHistoricalPayments([customer],source([row(2),row(3)]));
  const bill={id:"bill",no:"B1",date:"2025-01-05",customer:customer.name,sourceImport:true,paid:50,total:100,lines:[{product:"QA seed",qty:1,rate:100,gst:0}]};
  const today="2026-12-26",opts={...defaultAllBillsOptions(today),season:"All seasons"};
  const before=buildFarmerBillsPrintModel(customer,[bill],[],opts,today), after=buildFarmerBillsPrintModel(customer,[bill],data.receipts,opts,today);
  assert.equal(after.payments.length,2);assert.equal(after.unlinkedPayments,2);assert.equal(after.payments[0].scopedAmount,null);assert.deepEqual(after.payments[0].allocation,[]);
  assert.equal(after.totalBilled,before.totalBilled);assert.equal(after.settled,before.settled);assert.equal(after.pending,before.pending);assert.equal(after.payable,before.payable);
  assert.equal(buildFarmerBillsPrintModel(customer,[bill],data.receipts,{...opts,scope:"pending"},today).payments.length,0);
});
