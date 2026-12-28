import test from "node:test";
import assert from "node:assert/strict";
import {registerHooks} from "node:module";
registerHooks({resolve(s,c,n){try{return n(s,c)}catch(e){if(s.startsWith(".")&&e.code==="ERR_MODULE_NOT_FOUND")return n(s+".ts",c);throw e}}});
const {blankCropLot,cropIntakePlan,cropIntakeProblem,cropIntakeBalance,cropReceiptSnapshot,cropPayoutAvailable,cropPayoutUpdateProblem,cropIntakeCashbook,INTAKES,availableCropIntakes}=await import("../src/features/agri/crop-intake-model.ts");
const {postHistoricalPayment,historicalPaymentPlan,reverseHistoricalReceipt}=await import("../src/features/agri/historical-payment.ts");
const {todayIso,dueOf}=await import("../src/features/agri/format.ts");
const t=todayIso(),farmer={id:"farmer",name:"QA",firmId:"main",sourceImport:true,balance:1500};
const b=(id,sourceFirm,total)=>({id,no:id,customer:"QA",firmId:"main",sourceImport:true,sourceFirm,sourceDue:total,date:t,status:"Credit",lines:[{product:"test",qty:1,rate:total,gst:0}]});
const old=b("a","Sri",1000),other=b("b","ODCMS",500);
const base={customers:[farmer],"sales-invoices":[old,other],receipts:[],settlements:[],"cash-advances":[],[INTAKES]:[]};
const purchase=cropIntakePlan([{...blankCropLot(),variety:"BPT 5204",company:"Test Mill",bagCount:"2",kgPerBag:"50",unit:"quintal",rate:"2000"}],{transport:0,loading:0,quality:0,other:0},{slip:"QA-CP-1",warehouse:"QA",season:"Rabi",notes:"QA ONLY",deductionReason:"",valuationDate:t}).purchase;
const v={id:"crop",no:"CP-1",firmId:"main",customerId:"farmer",customer:"QA",sourceFirm:"Sri",historicalTest:true,historicalCustomerId:"farmer",date:t,status:"Active",cropIntake:purchase,cropPayouts:[]};
const withCrop={...base,[INTAKES]:[v]};
const pay=(amount=1000)=>({id:"receipt",no:"RC-1",firmId:"main",historicalTest:true,historicalCustomerId:"farmer",historicalSourceFirm:"Sri",customer:"QA",date:t,amount,mode:"Crop settlement",cropIntakeId:v.id,paddySettlement:cropReceiptSnapshot(v,amount,1500),reference:"CP-1/receipt",scopedBillIds:["a"]});
test("crop intake validates source firm; no sales, receipt or cash until adjustment",()=>{
 assert.equal(cropIntakeProblem(base,v),"");assert.ok(cropIntakeProblem(base,{...v,sourceFirm:"wrong"}));assert.ok(cropIntakeProblem(base,{...v,historicalTest:false}));
 assert.equal(cropIntakeBalance(withCrop,v).available,2000);assert.equal(cropPayoutAvailable(withCrop,v),1000);assert.deepEqual(cropIntakeCashbook(withCrop,true),[]);assert.deepEqual(availableCropIntakes(withCrop,farmer,"main"),[v]);
});
test("adjusts source firm bills only, uses crop value not cash, restores exact balances on reversal",()=>{
 const row=pay(),s=postHistoricalPayment(withCrop,row,"QA",t);assert.notEqual(s,withCrop,JSON.stringify(historicalPaymentPlan(withCrop,row)));assert.equal(s.customers[0].balance,500);assert.equal(dueOf(s["sales-invoices"][0]),0);assert.equal(dueOf(s["sales-invoices"][1]),500);assert.equal(cropIntakeBalance(s,v).available,1000);assert.equal(cropPayoutAvailable(s,v),1000);assert.equal(s.receipts[0].paddySettlement.offset,1000);assert.deepEqual(cropIntakeCashbook(s,true),[]);
 const r=reverseHistoricalReceipt(s,s.receipts[0],"QA",t);assert.equal(r.customers[0].balance,1500);assert.equal(dueOf(r["sales-invoices"][0]),1000);assert.equal(cropIntakeBalance(r,v).available,2000);
});
test("rejects over-offset, cross-firm, missing voucher, forged snapshot and excess payout",()=>{
 for(const r of [pay(1001),{...pay(),historicalSourceFirm:"ODCMS",scopedBillIds:["b"]},{...pay(),cropIntakeId:"missing"},{...pay(),paddySettlement:{...pay().paddySettlement,net:99999}}])assert.ok(historicalPaymentPlan(withCrop,r).problem);
 const payout={id:"p",date:t,amount:1001,mode:"Cash",reference:""};assert.ok(cropPayoutUpdateProblem(withCrop,v,{...v,cropPayouts:[payout]}));
 assert.equal(cropPayoutUpdateProblem(withCrop,v,{...v,cropPayouts:[{...payout,amount:1000}]}),"");
});
test("crop settlement with newly reviewed interest clears interest before principal",()=>{
 const row={...pay(500),collectionInterestEntries:[{invoiceId:"a",mode:"fixed",value:"100",due:1000,amount:100}],paddySettlement:cropReceiptSnapshot(v,500,1600)};
 const result=historicalPaymentPlan(withCrop,row);assert.equal(result.problem,"");
 const s=postHistoricalPayment(withCrop,row,"QA",t);assert.equal(s.receipts[0].interestPaid,100);assert.equal(s.receipts[0].principalPaid,400);assert.equal(s.customers[0].balance,1100);assert.equal(dueOf(s["sales-invoices"][0]),600);assert.equal(cropIntakeBalance(s,v).available,1500);
});
test("non-cash crop amount does not count as invoice money received",async()=>{
 const {invoiceCashReceived}=await import("../src/features/agri/farmer-ledger-model.ts");
 const s=postHistoricalPayment(withCrop,pay(),"QA",t);assert.equal(s["sales-invoices"][0].historicalCropApplied,1000);assert.equal(invoiceCashReceived(s["sales-invoices"][0]),0);
 const undone=reverseHistoricalReceipt(s,s.receipts[0],"QA",t);assert.equal(undone["sales-invoices"][0].historicalCropApplied,0);
});
