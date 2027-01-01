import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
registerHooks({resolve(s,c,n){try{return n(s,c)}catch(e){if(s.startsWith(".")&&e.code==="ERR_MODULE_NOT_FOUND")return n(s+".ts",c);throw e}}});
const {shopFarmerIdProblem,shopFarmerIdValue}=await import("../src/features/agri/shop-farmer-id.ts");
const {farmerProfileProblem}=await import("../src/features/agri/farmer-safeguards.ts");
const {editHistoricalFarmerProfile}=await import("../src/features/agri/store.ts");
const {privateFarmerDraft}=await import("../src/features/agri/private-media.ts");
const {farmerSearchMatches}=await import("../src/features/agri/sale-search.ts");
const {farmerMatchesSearch}=await import("../src/features/agri/farmer-ledger-analytics.ts");
const id="000000000123";
const farmer={id:"qa",name:"QA Farmer",firmId:"main",balance:7650,sourceImport:true,aadhaarLast4:"1234"};
test("exact 12-digit shop reference preserves leading zeros",()=>{
 assert.equal(shopFarmerIdProblem(id),null);assert.equal(shopFarmerIdValue(id),id);
 assert.equal(shopFarmerIdValue(JSON.parse(JSON.stringify({shopFarmerId:id})).shopFarmerId),id);
 assert.equal(privateFarmerDraft({shopFarmerId:id}).shopFarmerId,id);
});
test("government-ID shaped values cannot be disguised as shop references",()=>{
 for(const x of ["234567890123","2345-6789-0123","F-234567890123"]){assert.ok(shopFarmerIdProblem(x));assert.equal(shopFarmerIdValue(x),"");assert.equal(privateFarmerDraft({shopFarmerId:x}).shopFarmerId,"");}
});
test("historical ID edit preserves previous identity, balance and transactions",()=>{
 const state={customers:[farmer],"sales-invoices":[{id:"invoice",customer:"QA Farmer",total:7650}]};
 const out=editHistoricalFarmerProfile(state,{id:"qa",firmId:"main",shopFarmerId:id,name:"Wrong",balance:1});
 assert.equal(out.customers[0].shopFarmerId,id);assert.equal(out.customers[0].name,farmer.name);assert.equal(out.customers[0].balance,7650);assert.equal(out.customers[0].aadhaarLast4,"1234");assert.strictEqual(out["sales-invoices"],state["sales-invoices"]);
 assert.equal(farmer.shopFarmerId,undefined);
});
test("duplicate shop references rejected within firm but allowed across firms",()=>{
 const state={customers:[{...farmer,shopFarmerId:id}]};
 assert.match(farmerProfileProblem(state,{id:"other",name:"Different QA",firmId:"main",shopFarmerId:id}),/already belongs/);
 assert.equal(farmerProfileProblem(state,{id:"other",name:"Different QA",firmId:"other",shopFarmerId:id}),null);
 const s={customers:[farmer,{id:"other",name:"Other QA",firmId:"main",shopFarmerId:id}]};
 assert.strictEqual(editHistoricalFarmerProfile(s,{id:"qa",firmId:"main",shopFarmerId:id}),s);
});
test("farmer ledger and sale search use the saved shop ID, not masked identity",()=>{
 const c={...farmer,shopFarmerId:id};
 assert.equal(farmerSearchMatches(id,c),true);assert.equal(farmerMatchesSearch(c,id),true);
 assert.equal(farmerSearchMatches("1234",farmer),false);assert.equal(farmerMatchesSearch(farmer,"1234"),false);
});
test("free text supports spaces and ordinary punctuation unchanged",()=>{
 for(const x of ["Customer #18 • Rabi", "F / 2026: 007", "  Shop Ref 7  ", "000000000123"]){
   assert.equal(shopFarmerIdProblem(x),null);assert.equal(shopFarmerIdValue(x),x);assert.equal(privateFarmerDraft({shopFarmerId:x}).shopFarmerId,x);
 }
 for(const x of ["2345 6789 0123", "2345/6789/0123", "２３４５６７８９０１２３"])assert.ok(shopFarmerIdProblem(x));
});
