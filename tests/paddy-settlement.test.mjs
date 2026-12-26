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
