import test from "node:test";
import assert from "node:assert/strict";
import {registerHooks} from "node:module";
registerHooks({resolve(s,c,n){try{return n(s,c)}catch(e){if(s.startsWith(".")&&e.code==="ERR_MODULE_NOT_FOUND")return n(s+".ts",c);throw e}}});
const {cashLentTermsProblem,cashLentInterestEstimate,cashLentBalanceImpact}=await import("../src/features/agri/cash-lent-model.ts");
const loan={id:"CL-QA",amount:10000,date:"2026-01-01",returnBy:"2026-01-31",interestRate:2,interestPeriod:"Monthly",customer:"QA",firmId:"main"};
test("cash lending principal and agreed interest estimate are separate, no default rate or automatic accrual",()=>{
 assert.deepEqual(cashLentBalanceImpact(4000,10000),{before:4000,debit:10000,after:14000});
 assert.deepEqual(cashLentBalanceImpact(14000,8000,10000),{before:4000,debit:8000,after:12000});
 assert.deepEqual(cashLentInterestEstimate(loan),{days:30,interest:200,total:10200});
 assert.deepEqual(cashLentInterestEstimate({...loan,interestRate:12,interestPeriod:"Annual",returnBy:"2027-01-01"}),{days:365,interest:1200,total:11200});
 assert.equal(cashLentInterestEstimate({...loan,returnBy:""}),null);
 assert.equal(cashLentTermsProblem(loan,"2026-12-27"),null);
});
test("cash lending rejects invalid money, dates, terms, products and GST",()=>{
 for(const r of [{...loan,amount:0},{...loan,amount:1.001},{...loan,amount:Infinity},{...loan,date:"2027-01-01"},{...loan,date:"2026-02-30"},{...loan,returnBy:"2025-12-31"},{...loan,interestRate:-1},{...loan,interestPeriod:""},{...loan,lines:[{}]},{...loan,gst:18}])assert.ok(cashLentTermsProblem(r,"2026-12-27"));
 assert.equal(cashLentTermsProblem({...loan,interestRate:"",interestPeriod:""},"2026-12-27"),null);
});
test("recorded cash principal is protected after later repayments and cannot duplicate vouchers",async()=>{
 const {cashAdvanceProblem,cashLentCorrectionProblem}=await import("../src/features/agri/farmer-safeguards.ts");
 const farmer={id:"qa",name:"QA",firmId:"main",balance:6000};
 const store={customers:[farmer],"cash-advances":[{...loan,no:"CL-1"}],receipts:[{id:"rc",customer:"QA",date:"2026-01-25",amount:4000,firmId:"main"}]};
 const prior=store["cash-advances"][0];
 assert.match(cashLentCorrectionProblem(store,prior),/later account payments/);
 assert.match(cashAdvanceProblem(store,{...prior,amount:9000},prior),/later account payments/);
 assert.match(cashAdvanceProblem(store,{...prior,id:"second"}),/already exists/);
 assert.equal(cashAdvanceProblem(store,{...prior,notes:"Updated note"},prior),null);
});
