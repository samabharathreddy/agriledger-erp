import test from "node:test";
import assert from "node:assert/strict";
import {registerHooks} from "node:module";
registerHooks({resolve(s,c,n){try{return n(s,c)}catch(e){if(s.startsWith(".")&&e.code==="ERR_MODULE_NOT_FOUND")return n(s+".ts",c);throw e}}});
const {PADDY_MODE,blankPaddyDraft,paddySettlementPlan,paddyReceiptProblem,paddyCashbookEntries,paddyPendingPayable,paddyPayoutProblem}=await import("../src/features/agri/paddy-settlement.ts");
const {applyEffects,reversePostedReceipt}=await import("../src/features/agri/store.ts");
const {receiptPostingProblem,receiptReversalProblem,ledgerBillTotals}=await import("../src/features/agri/farmer-ledger-model.ts");
const {dueOf}=await import("../src/features/agri/format.ts");
const date="2026-12-26",firm="main",customer="QA farmer";
const draft=(patch={})=>({...blankPaddyDraft(),quantity:"30",rate:"2000",slip:"WEIGH-001",...patch});
const setup=()=>({customers:[{id:"c",name:customer,firmId:firm,balance:40000},{id:"other",name:customer,firmId:"other",balance:50000}],"sales-invoices":[{id:"a",no:"S-1",customer,firmId:firm,date:"2026-10-01",paid:0,status:"Credit",lines:[{product:"QA",qty:1,rate:25000,gst:0}]},{id:"b",no:"F-1",customer,firmId:firm,date:"2026-12-01",paid:0,status:"Credit",lines:[{product:"QA",qty:1,rate:15000,gst:0}]}],receipts:[],settlements:[]});
function make(s,d=draft()){const p=paddySettlementPlan(s.customers[0].balance,d,date,date).plan;return {id:"rc",no:"RC-1",firmId:firm,customer,date,mode:PADDY_MODE,amount:p.offset,reference:p.slip,paddySettlement:p,excessOnAccount:true};}
test("Paddy purchase value ₹60,000 subtracts ₹40,000 debt, ₹20,000 payable separately; no cash in or sales increase",()=>{
 const s=setup(),r=make(s);assert.equal(receiptPostingProblem(s,r),"");assert.deepEqual([r.paddySettlement.gross,r.amount,r.paddySettlement.payout],[60000,40000,20000]);
 const after=applyEffects({...s,receipts:[r]},"receipts",r);
 assert.equal(after.customers[0].balance,0);assert.equal(after.customers[1].balance,50000);
 assert.equal(ledgerBillTotals(after["sales-invoices"]).billed,40000);assert.equal(ledgerBillTotals(after["sales-invoices"]).due,0);
 assert.deepEqual(after.receipts[0].postedAllocations.map(q=>q.amount),[25000,15000]);assert.equal(after.receipts[0].unappliedAdvance,0);
 assert.equal(paddyPendingPayable(after.receipts),20000);assert.deepEqual(paddyCashbookEntries(after.receipts),[]);
 const rev=reversePostedReceipt(after,r.id);assert.equal(rev.customers[0].balance,40000);assert.equal(paddyPendingPayable(rev.receipts),0);
});
test("Lower crop value and deductions apply oldest first, leave correct original bill remaining",()=>{
 const s=setup(),r=make(s,draft({quantity:"10",deduction:"1000",deductionReason:"Transport"}));assert.equal(r.amount,19000);assert.equal(r.paddySettlement.payout,0);const after=applyEffects({...s,receipts:[r]},"receipts",r);
 assert.equal(after.customers[0].balance,21000);assert.equal(dueOf(after["sales-invoices"][0]),6000);assert.equal(dueOf(after["sales-invoices"][1]),15000);
});
test("Already paid excess creates only outgoing farmer payout; prevent reversing as ordinary receipt",()=>{
 const s=setup(),r=make(s,draft({payoutStatus:"Paid",payoutMode:"UPI",payoutReference:"UPI-123",confirmPaid:true}));
 const after=applyEffects({...s,receipts:[r]},"receipts",r);
 const entries=paddyCashbookEntries(after.receipts);assert.equal(entries[0].moneyIn,0);assert.equal(entries[0].moneyOut,20000);assert.equal(entries[0].mode,"UPI");assert.equal(paddyPendingPayable(after.receipts),0);assert.match(receiptReversalProblem(after,after.receipts[0]),/Paddy payout/);
});
test("Pending payout transitions once with date and exact reference without modifying original crop value",()=>{
 const s=setup(),r=make(s),next={...r,paddySettlement:{...r.paddySettlement,payoutStatus:"Paid",payoutMode:"Bank transfer",payoutReference:"UTR-1",payoutDate:date}};
 assert.equal(paddyPayoutProblem({...s,receipts:[r]},r,next,date),"");
 assert.match(paddyPayoutProblem(s,next,next,date),/No pending/);
 assert.match(paddyPayoutProblem(s,r,{...next,paddySettlement:{...next.paddySettlement,payout:100}},date),/locked/);
 assert.match(paddyPayoutProblem(s,r,{...next,paddySettlement:{...next.paddySettlement,payoutDate:"2026-12-01"}},date),/date/);
});
test("Duplicate slips, stale balances, negative rates, invalid mode and unsupported paid status block posting",()=>{
 const s=setup(),r=make(s);
 assert.match(paddyReceiptProblem({...s,receipts:[{...r,id:"other"}]},r,date),/already recorded/);
 assert.match(paddyReceiptProblem({...s,customers:[{...s.customers[0],balance:20000}]},r,date),/stale/);
 assert.match(paddySettlementPlan(40000,draft({rate:"-1"}),date,date).problem,/rate/);
 assert.match(paddySettlementPlan(40000,draft({payoutStatus:"Paid"}),date,date).problem,/Confirm/);
 assert.match(paddyReceiptProblem(s,{...r,paddySettlement:undefined},date),/crop details/);
 assert.match(paddyReceiptProblem(s,{...r,againstInvoice:"S-1"},date),/full farmer/);
});

test("Maize purchase uses the same voucher as Collect Payment, applies original sale bills automatically and registers only once",async()=>{
 const {CROP_MODE,cropPurchaseRows,cropPurchaseTotals,cropAllocationIndex}=await import("../src/features/agri/paddy-settlement.ts");
 const {receivedByMode}=await import("../src/features/agri/invoice-grid-utils.ts");
 const {buildWaBill,waBillText}=await import("../src/features/agri/whatsapp-bill-model.ts");
 const s=setup(),p=paddySettlementPlan(40000,draft({crop:"Maize",quantity:"15",rate:"2000"}),date,date).plan;
 const r={id:"crop-1",no:"RC-0099",firmId:firm,customer,date,mode:CROP_MODE,amount:p.offset,reference:p.slip,paddySettlement:p};
 assert.equal(receiptPostingProblem(s,r),"");
 const after=applyEffects({...s,receipts:[r]},"receipts",r),register=cropPurchaseRows(after,firm);
 assert.equal(register.length,1);assert.equal(register[0].crop,"Maize");assert.deepEqual(register[0].links.map(a=>[a.no,a.amount,a.bill.status]),[["S-1",25000,"Paid"],["F-1",5000,"Partial"]]);
 assert.deepEqual(cropPurchaseTotals(register),{count:1,net:30000,adjusted:30000,invoiceAdjusted:30000,pending:0,paid:0});
 assert.equal(after.customers[0].balance,10000);
 const index=cropAllocationIndex(after["sales-invoices"],after.receipts);
 assert.equal(index.get("a").amount,25000);assert.equal(index.get("b").amount,5000);assert.equal(receivedByMode(after["sales-invoices"][0],after.receipts,"Cash"),0);
 const wa=buildWaBill(after["sales-invoices"][0],after);assert.equal(wa.cropAdjusted,25000);assert.equal(wa.moneyReceived,0);
});
test("Crop purchase from a clear or credit farmer creates no fake collection and full crop value is payable",async()=>{
 const {CROP_MODE,cropPurchaseRows,cropPurchaseTotals}=await import("../src/features/agri/paddy-settlement.ts");
 for(const balance of [0,-1500]){
  const s={...setup(),customers:[{id:"c",name:customer,firmId:firm,balance}],"sales-invoices":[]};
  const p=paddySettlementPlan(balance,draft({crop:"Cotton",quantity:"5",rate:"5000"}),date,date).plan;
  const r={id:"crop-zero",no:"RC-0100",firmId:firm,customer,date,mode:CROP_MODE,amount:p.offset,reference:p.slip,paddySettlement:p};
  assert.equal(receiptPostingProblem(s,r),"");assert.equal(p.offset,0);assert.equal(p.payout,25000);assert.equal(p.remainingDue,0);
  const after=applyEffects({...s,receipts:[r]},"receipts",r);
  assert.equal(after.customers[0].balance,balance);assert.equal(after.receipts[0].postedAllocations.length,0);assert.equal(after.receipts[0].unappliedAdvance,0);
  assert.equal(cropPurchaseTotals(cropPurchaseRows(after,firm)).pending,25000);assert.equal(paddyCashbookEntries(after.receipts).length,0);
 }
});
test("Custom crops, legacy paddy, cross-firm filtering and reversed archival are handled safely",async()=>{
 const {CROP_MODE,cropPurchaseRows,cropPurchaseTotals,cropAllocationIndex}=await import("../src/features/agri/paddy-settlement.ts");
 const s=setup(),p=paddySettlementPlan(40000,draft({crop:"Other",cropOther:"Sesame"}),date,date).plan;
 const r={id:"custom",no:"RC-0200",firmId:firm,customer,date,mode:CROP_MODE,amount:p.offset,reference:p.slip,paddySettlement:p};
 assert.equal(p.crop,"Sesame");assert.equal(receiptPostingProblem(s,r),"");
 const after=applyEffects({...s,receipts:[r]},"receipts",r);
 assert.equal(cropPurchaseRows(after,"other").length,0);assert.equal(cropAllocationIndex(after["sales-invoices"],[{...after.receipts[0],firmId:"other"}]).size,0);
 const rev=reversePostedReceipt(after,r.id);assert.equal(rev.customers[0].balance,40000);
 assert.equal(cropPurchaseRows(rev,firm).length,0);const archived=cropPurchaseRows(rev,firm,true);
 assert.equal(archived.length,1);assert.equal(archived[0].reversed,true);assert.equal(cropPurchaseTotals(archived).net,0);
 const legacy=make(s);delete legacy.paddySettlement.crop;
 assert.equal(cropPurchaseRows({...s,receipts:[legacy]},firm)[0].crop,"Paddy");
 assert.match(paddySettlementPlan(1000,draft({crop:"Other",cropOther:""}),date,date).problem,/actual name/);
});
test("Crop settlement cannot exceed account or double-count a prior crop slip in a different crop mode",async()=>{
 const {CROP_MODE}=await import("../src/features/agri/paddy-settlement.ts");const s=setup(),prior=make(s),p=paddySettlementPlan(40000,draft({crop:"Maize"}),date,date).plan;
 const r={...prior,id:"new-choice",mode:CROP_MODE,paddySettlement:p};assert.match(paddyReceiptProblem({...s,receipts:[prior]},r,date),/already recorded/);
 assert.match(paddyReceiptProblem({...s,customers:[{...s.customers[0],balance:20000}]},r,date),/reconcile/);
});
test("Crop settlement is included separately in original A4/A5 sale bill PDFs, not represented as cash",async()=>{
 const {CROP_MODE}=await import("../src/features/agri/paddy-settlement.ts");
 const {invoicePdf}=await import("../src/features/agri/invoice-pdf.ts");
 const s=setup(),p=paddySettlementPlan(40000,draft({crop:"Maize",quantity:"10",rate:"2000"}),date,date).plan;
 const r={id:"crop-pdf",no:"RC-80",firmId:firm,customer,date,mode:CROP_MODE,amount:p.offset,reference:p.slip,paddySettlement:p};
 const after=applyEffects({...s,receipts:[r]},"receipts",r);
 for(const size of ["A4","A5"]){const pdf=invoicePdf(after["sales-invoices"][0],after,undefined,size);assert.ok(pdf);const raw=await pdf.text();assert.match(raw,/Crop adjustment/);}
});
test("Two crop purchases close different original invoices with exact per-voucher links and no duplicate sales",async()=>{
 const {CROP_MODE,cropPurchaseRows,cropPurchaseTotals,cropAllocationIndex}=await import("../src/features/agri/paddy-settlement.ts");
 let s=setup();const p1=paddySettlementPlan(40000,draft({crop:"Cotton",quantity:"7",rate:"2000",slip:"C-1"}),date,date).plan;
 let r={id:"c1",no:"RC-1",firmId:firm,customer,date,mode:CROP_MODE,amount:p1.offset,reference:p1.slip,paddySettlement:p1};
 s=applyEffects({...s,receipts:[r]},"receipts",r);
 const p2=paddySettlementPlan(s.customers[0].balance,draft({crop:"Maize",quantity:"15",rate:"2000",slip:"M-2"}),date,date).plan;
 r={...r,id:"c2",no:"RC-2",amount:p2.offset,reference:p2.slip,paddySettlement:p2};assert.equal(receiptPostingProblem(s,r),"");s=applyEffects({...s,receipts:[r,...s.receipts]},"receipts",r);
 assert.equal(s.customers[0].balance,0);assert.equal(ledgerBillTotals(s["sales-invoices"]).billed,40000);
 assert.deepEqual(cropPurchaseTotals(cropPurchaseRows(s,firm)),{count:2,net:44000,adjusted:40000,invoiceAdjusted:40000,pending:4000,paid:0});
 const i=cropAllocationIndex(s["sales-invoices"],s.receipts);assert.equal(i.get("a").amount,25000);assert.equal(i.get("a").vouchers.length,2);assert.equal(i.get("b").amount,15000);
});
test("Anonymous walk-in account cannot receive a crop purchase payout",async()=>{
 const {CROP_MODE}=await import("../src/features/agri/paddy-settlement.ts");
 const s={customers:[{id:"walk",name:"Walk-in customer",firmId:firm,balance:0}],"sales-invoices":[]};
 const p=paddySettlementPlan(0,draft({crop:"Paddy"}),date,date).plan;
 const r={id:"anonymous",customer:"Walk-in customer",firmId:firm,date,mode:CROP_MODE,amount:0,reference:p.slip,paddySettlement:p};
 assert.match(paddyReceiptProblem(s,r,date),/named farmer/);
});
