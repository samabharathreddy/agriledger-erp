import test from "node:test";
import assert from "node:assert/strict";
import {registerHooks} from "node:module";
registerHooks({resolve(s,c,n){try{return n(s,c)}catch(e){if(s.startsWith(".")&&e.code==="ERR_MODULE_NOT_FOUND")return n(s+".ts",c);throw e}}});
const {applyEffects,applyCollectionInterestReceipt,reversePostedReceipt,reversePostedSettlement}=await import("../src/features/agri/store.ts");
const {receiptPostingProblem,receiptReversalProblem,settlementReversalProblem,ledgerBillTotals,linkedReceiptSettlement}=await import("../src/features/agri/farmer-ledger-model.ts");
const {todayIso,addDays,dueOf}=await import("../src/features/agri/format.ts");
const {openInterestCharges}=await import("../src/features/agri/interest-payments.ts");
const {PADDY_MODE,CROP_MODE,blankPaddyDraft,paddySettlementPlan,paddyCashbookEntries,cropPurchaseRows,paddyPendingPayable}=await import("../src/features/agri/paddy-settlement.ts");
const {cropIntakePlan,blankCropLot,INTAKES,cropIntakeBalance,cropReceiptSnapshot,cropIntakeCashbook,cropPayoutAvailable}=await import("../src/features/agri/crop-intake-model.ts");
const {receivedByMode}=await import("../src/features/agri/invoice-grid-utils.ts");
const day=todayIso(),ago=addDays(day,-30),firm="main",customer="QA farmer";
const bill=(id,no,rate,paid=0)=>({id,no,firmId:firm,customer,date:ago,paid,status:paid===rate?"Paid":paid>0?"Partial":"Credit",lines:[{product:"QA product",qty:1,rate,gst:0}]});
const loan={id:"loan",no:"CL-1",firmId:firm,customer,date:ago,amount:3000,mode:"Cash"};
const old={id:"old-assessment",no:"ST-1",firmId:firm,customer,date:addDays(day,-10),interest:1000,interestBillBreakdown:[{id:"a",no:"F-1",interest:1000}]};
const base=(withOld=true,withLoan=false)=>({customers:[{id:"c",name:customer,firmId:firm,balance:40000+(withOld?1000:0)+(withLoan?3000:0)},{id:"other",name:customer,firmId:"other",balance:90000}],"sales-invoices":[bill("a","F-1",25000),bill("b","S-1",15000)],settlements:withOld?[old]:[],receipts:[],[INTAKES]:[],...(withLoan?{"cash-advances":[loan]}:{})});
const pending=(s)=>openInterestCharges(s.settlements,s.receipts,customer,firm).reduce((n,c)=>n+c.due,0);
const legacy=(s,amount,id="r",newInterest=0,status="Pending",scope)=>{const p=paddySettlementPlan(s.customers[0].balance+newInterest,{...blankPaddyDraft(),quantity:"1",rate:String(amount),slip:"Slip-"+id,payoutStatus:status,payoutMode:"UPI",payoutReference:"UPI-"+id,confirmPaid:status==="Paid"},day,day).plan;return {id,no:"RC-"+id,firmId:firm,customer,date:day,mode:PADDY_MODE,amount:p.offset,reference:p.slip,paddySettlement:p,...(scope?{scopedBillIds:scope}:{})}};
const intake=()=>({id:"intake",no:"CP-1",customerId:"c",firmId:firm,customer,date:ago,status:"Active",cropIntake:cropIntakePlan([{...blankCropLot(),variety:"QA",company:"QA mill",bagCount:"40",kgPerBag:"50",rate:"2200"}],{transport:500,loading:0,quality:0,other:0},{slip:"INTAKE-1",warehouse:"QA",season:"Rabi",notes:"",deductionReason:""}).purchase,cropPayouts:[]});
const linked=(s,v,amount,id="r",newInterest=0,scope)=>({id,no:"RC-"+id,firmId:firm,customer,date:day,mode:CROP_MODE,amount,cropIntakeId:v.id,reference:v.no+"/"+id,paddySettlement:cropReceiptSnapshot(v,amount,s.customers[0].balance+newInterest),...(scope?{scopedBillIds:scope}:{})});
const apply=(s,r)=>{assert.equal(receiptPostingProblem(s,r),"");return applyEffects({...s,receipts:[r,...s.receipts]},"receipts",r)};
const assertSplit=(s,principal,interest,other=0)=>{const r=s.receipts[0];assert.equal(r.principalPaid,principal);assert.equal(r.interestPaid,interest);assert.equal(r.otherDuePaid,other);assert.equal(r.unappliedAdvance,0);assert.equal(r.amount,principal+interest+other);assert.equal(r.ledgerAllocation.reduce((n,a)=>n+a.amount,0),r.amount)};
test("Legacy paddy pays carried interest before any principal, with exact partial and reversal",()=>{
 const s=base(),r=legacy(s,500);const a=apply(s,r);assertSplit(a,0,500);assert.equal(a.customers[0].balance,40500);assert.equal(a.customers[1].balance,90000);assert.equal(pending(a),500);assert.equal(dueOf(a["sales-invoices"][0]),25000);assert.equal(ledgerBillTotals(a["sales-invoices"]).billed,40000);assert.equal(paddyCashbookEntries(a.receipts).length,0);
 const register=cropPurchaseRows(a,firm);assert.equal(register[0].interestAdjusted,500);assert.equal(register[0].otherAdjusted,0);
 const rev=reversePostedReceipt(a,r.id);assert.equal(rev.customers[0].balance,41000);assert.equal(pending(rev),1000);assert.equal(ledgerBillTotals(rev["sales-invoices"]).due,40000);
});
test("Linked crop voucher clears carried interest then principal in the selected bill and returns value on reversal",()=>{
 const v=intake(),s={...base(),[INTAKES]:[v]},r=linked(s,v,3000,"r",0,["a"]);const a=apply(s,r);assertSplit(a,2000,1000);assert.equal(pending(a),0);assert.equal(dueOf(a["sales-invoices"][0]),23000);assert.equal(dueOf(a["sales-invoices"][1]),15000);assert.equal(cropIntakeBalance(a,v).adjusted,3000);assert.equal(receivedByMode(a["sales-invoices"][0],a.receipts,"Cash"),0);assert.equal(cropIntakeCashbook(a,v).length??0,0);
 const rev=reversePostedReceipt(a,r.id);assert.equal(cropIntakeBalance(rev,v).adjusted,0);assert.equal(cropIntakeBalance(rev,v).available,43500);assert.equal(rev.customers[0].balance,41000);assert.equal(pending(rev),1000);
});
test("Scoped crop receipt can pay a paid-principal invoice's outstanding interest only",()=>{
 const v=intake(),s={...base(),customers:[{id:"c",name:customer,firmId:firm,balance:16000}], "sales-invoices":[bill("a","F-1",25000,25000),bill("b","S-1",15000)], [INTAKES]:[v]},r=linked(s,v,1000,"r",0,["a"]);const a=apply(s,r);assertSplit(a,0,1000);assert.equal(a.customers[0].balance,15000);assert.equal(dueOf(a["sales-invoices"][1]),15000);assert.equal(pending(a),0);assert.match(receiptPostingProblem(s,linked(s,v,1000.01,"r2",0,["a"])),/exceeds/);
});
const assessment={invoiceId:"b",mode:"fixed",value:"500",due:15000,amount:500};
test("New assessed bill interest + existing carried interest + linked non-cash receipt are atomic; partial and full scenarios reverse",()=>{
 for(const [amount,principal,interest,remain] of [[600,0,600,40900],[1300,0,1300,40200],[1600,100,1500,39900],[41500,40000,1500,0]]){
  const v=intake(),s={...base(),[INTAKES]:[v]},r={...linked(s,v,amount,"new",500,["a","b"]),collectionInterestEntries:[assessment]};
  const a=applyCollectionInterestReceipt(s,r);
  assert.notEqual(a,s);assertSplit(a,principal,interest);assert.equal(a.customers[0].balance,remain);assert.equal(pending(a),1500-interest);assert.equal(ledgerBillTotals(a["sales-invoices"]).billed,40000);assert.equal(ledgerBillTotals(a["sales-invoices"]).due,40000-principal);assert.equal(cropIntakeBalance(a,v).adjusted,amount);assert.equal(cropIntakeBalance(a,v).available,43500-amount);
  assert.equal((a["whatsapp-queue"]??[]).length,0);
  const st=linkedReceiptSettlement(a,a.receipts[0]);assert.ok(st);assert.match(receiptReversalProblem(a,a.receipts[0]),/linked season settlement/);assert.equal(settlementReversalProblem(a,st),"");assert.equal(reversePostedReceipt(a,r.id),a);
  const rev=reversePostedSettlement(a,st.id);assert.equal(rev.customers[0].balance,41000);assert.equal(pending(rev),1000);assert.equal(cropIntakeBalance(rev,v).available,43500);assert.equal(ledgerBillTotals(rev["sales-invoices"]).due,40000);
 }
});
test("Stale snapshots, forged assessment, duplicate receipt and mismatched crop voucher cannot post",()=>{
 const v=intake(),s={...base(),[INTAKES]:[v]},r={...linked(s,v,41500,"new",500,["a","b"]),collectionInterestEntries:[assessment]};
 for(const bad of [{...r,paddySettlement:{...r.paddySettlement,remainingDue:1}},{...r,collectionInterestEntries:[{...assessment,amount:501}]},{...r,cropIntakeId:"foreign"},{...r,scopedBillIds:["a"]},{...r,amount:45000},{...r,loanId:"fake"},{...r,acknowledgementDraft:{fake:true}}])assert.equal(applyCollectionInterestReceipt(s,bad),s);
 const a=applyCollectionInterestReceipt(s,r);assert.equal(applyCollectionInterestReceipt(a,r),a);
});
test("Cash loan boundaries are preserved in ordinary and atomic crop settlement; new charge permits its exact amount but not loan",()=>{
 const v=intake(),s={...base(true,true),[INTAKES]:[v]};
 assert.match(receiptPostingProblem(s,linked(s,v,44000,"old")),/Cash lent/);
 const r={...linked(s,v,41500,"new",500),collectionInterestEntries:[assessment]};const a=applyCollectionInterestReceipt(s,r);assertSplit(a,40000,1500);assert.equal(a.customers[0].balance,3000);
 const over={...linked(s,v,42000,"new",500),collectionInterestEntries:[assessment]};assert.equal(applyCollectionInterestReceipt(s,over),s);
});
test("Legacy paddy combined assessment creates no cash collection and blocks reversal after actual surplus payout",()=>{
 const s=base(false),r={...legacy(s,60000,"new",500,"Paid"),collectionInterestEntries:[assessment]};const a=applyCollectionInterestReceipt(s,r);assertSplit(a,40000,500);assert.equal(a.customers[0].balance,0);assert.equal(paddyCashbookEntries(a.receipts).length,1);assert.equal(paddyCashbookEntries(a.receipts)[0].moneyOut,19500);assert.equal(paddyCashbookEntries(a.receipts)[0].moneyIn,0);assert.equal(paddyPendingPayable(a.receipts),0);const st=linkedReceiptSettlement(a,a.receipts[0]);assert.match(settlementReversalProblem(a,st),/Paddy payout/);assert.equal(reversePostedSettlement(a,st.id),a);
});
test("Purchase preview separates loan reserve from bill offset and never suggests paying reserved value out",async()=>{
 const {cropPurchasePreview}=await import("../src/features/agri/crop-purchase-summary.ts");
 const s=base(true,true);assert.deepEqual(cropPurchasePreview(s,s.customers[0],firm,43500),{balance:44000,due:44000,bills:40000,other:4000,offset:41000,remainingDue:3000,payable:0,separateLoan:true});
});
