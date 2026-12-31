import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
registerHooks({resolve(s,c,n){try{return n(s,c)}catch(e){if(s.startsWith(".")&&e.code==="ERR_MODULE_NOT_FOUND")return n(s+".ts",c);throw e}}});
const {planRange,planProgress,planProblem,paymentPlanEvents,PLANS,roundPlan}=await import("../src/features/agri/collection-planner-model.ts");
const farmer={id:"f1",name:"Farmer A",firmId:"main",balance:10000};
const plan={id:"p1",kind:"payment",firmId:"main",customerId:"f1",date:"2026-12-31",amount:5000,eventIds:[],status:"Open"};
const receipt={id:"r1",customer:"Farmer A",firmId:"main",date:"2026-12-31",amount:2000,mode:"Cash",status:"Paid",no:"R1"};
const base={customers:[farmer],receipts:[receipt],[PLANS]:[plan]};
test("promise never changes balances, actual receipts require linking",()=>{
 const events=paymentPlanEvents(base);
 assert.equal(events.length,1);
 assert.deepEqual(planProgress(plan,events,[plan],"2026-12-31"),{target:5000,actual:0,pending:5000,status:"Due today"});
 assert.equal(planProgress({...plan,eventIds:["r1"]},events,[plan],"2026-12-31").pending,3000);
 assert.equal(farmer.balance,10000);
});
test("reversed payments, paddy offsets, and loans are not actual collections",()=>{
 const store={...base,receipts:[receipt,{...receipt,id:"r2",mode:"Crop settlement"},{...receipt,id:"r3",status:"Reversed"},{...receipt,id:"r4",loanId:"loan"}],"receipt-reversals":[receipt]};
 assert.equal(paymentPlanEvents(store).length,0);
 assert.equal(planProgress({...plan,eventIds:["r1"]},[],[plan],"2027-01-01").status,"Missed");
});
test("exact historical source IDs map only to recorded payment-in",()=>{
 const f={...farmer,sourceImport:true},r={...receipt,sourceImport:true,sourcePartyId:"f1",sourceArchiveRole:"transactions",sourceEventType:"Payment-In",mode:"Not recorded"};
 assert.equal(paymentPlanEvents({customers:[f],receipts:[r]}).length,1);
 assert.equal(paymentPlanEvents({customers:[f],receipts:[{...r,sourcePartyId:"wrong"}]}).length,0);
});
test("cannot reuse a payment for another promise or a different farmer/firm",()=>{
 const p={...plan,id:"p2",date:"2027-01-01",eventIds:["r1"]},e=paymentPlanEvents(base);
 const claimed={...base,[PLANS]:[{...plan,eventIds:["r1"]}]};
 assert.match(planProblem(p,claimed,e),/available recorded/);
 assert.match(planProblem({...p,customerId:"wrong"},base,e),/named farmer/);
 assert.match(planProblem({...p,sourceFirm:"other"},base,e),/available recorded/);
});
test("blocks invalid amounts, duplicate day plans and invalid time windows",()=>{
 assert.match(planProblem({...plan,id:"p2"},base,[]),/already exists/);
 assert.match(planProblem({...plan,amount:-1},base,[]),/positive/);
 assert.match(planProblem({...plan,start:"11:00",end:"10:00"},base,[]),/time window/);
 assert.equal(planProblem(plan,base,[]),"");
});
test("paddy stays precise to gram and cannot complete from rounded tonnes",()=>{
 const p={...plan,kind:"paddy",amount:1,eventIds:["i1"]},e=[{id:"i1",customerId:"f1",date:plan.date,amount:0.9996,reference:"I1",sourceFirm:"main"}];
 assert.equal(planProgress(p,e,[p],plan.date).pending,.0004);
 assert.equal(planProgress(p,e,[p],plan.date).status,"Partial");
 assert.equal(roundPlan(.000001,"paddy"),.000001);
});
test("week/month cross-year and leap year boundaries are exact",()=>{
 assert.deepEqual(planRange("2026-12-31","Week"),{from:"2026-12-28",to:"2027-01-03"});
 assert.deepEqual(planRange("2028-02-17","Month"),{from:"2028-02-01",to:"2028-02-29"});
});
test("split billing receipts count only the recorded cash/UPI amount, never the credit portion",()=>{
 const split={...receipt,mode:"Split (Cash ₹ 500 + UPI ₹ 500 + Credit ₹ 1,527)",notes:"Received at billing",againstInvoice:"S1",amount:1000,postedAllocations:[{invoiceId:"bill",no:"S1",amount:1000}]};
 assert.equal(paymentPlanEvents({customers:[farmer],receipts:[split]})[0].amount,1000);
 assert.equal(paymentPlanEvents({customers:[farmer],receipts:[{...split,postedAllocations:undefined,notes:"Older recorded payment"}]})[0].amount,1000);
 assert.equal(paymentPlanEvents({customers:[farmer],receipts:[{...split,postedAllocations:undefined,amount:2527}]}).length,0);
 assert.equal(paymentPlanEvents({customers:[farmer],receipts:[{...split,postedAllocations:[{no:"S1",amount:2527}]}]}).length,0);
});
