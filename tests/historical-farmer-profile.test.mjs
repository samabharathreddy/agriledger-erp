import {test} from "node:test";
import assert from "node:assert/strict";
import {registerHooks} from "node:module";
registerHooks({resolve(s,c,n){try{return n(s,c)}catch(e){if(s.startsWith(".")&&e.code==="ERR_MODULE_NOT_FOUND")return n(s+".ts",c);throw e}}});
const {editHistoricalFarmerProfile}=await import("../src/features/agri/store.ts");
const old={id:"old",firmId:"main",name:"Original farmer",sourceImport:true,balance:1200,village:"",phone:""};
const other={id:"other",firmId:"branch",name:"Other farmer",sourceImport:true,balance:300};
const state={customers:[old,other],"sales-invoices":[{id:"bill",customer:old.name,sourceImport:true,paid:500}],receipts:[],products:[{id:"product",stock:10}]};
test("historical profile edit preserves original invoice links, balance and other firms",()=>{
  const result=editHistoricalFarmerProfile(state,{id:"old",firmId:"main",village:"QA Village",phone:"9876543210",name:"Changed",balance:0,sourceImport:false});
  assert.equal(result.customers[0].village,"QA Village");
  assert.equal(result.customers[0].phone,"9876543210");
  assert.equal(result.customers[0].name,old.name);
  assert.equal(result.customers[0].balance,1200);
  assert.equal(result.customers[0].sourceImport,true);
  assert.strictEqual(result.customers[1],other);
  for(const key of ["sales-invoices","receipts","products"])assert.strictEqual(result[key],state[key]);
  assert.equal(old.village,"");
});
test("historical profile edits cannot cross firms or edit only protected fields",()=>{
  assert.strictEqual(editHistoricalFarmerProfile(state,{id:"old",firmId:"branch",village:"Wrong"}),state);
  assert.strictEqual(editHistoricalFarmerProfile(state,{id:"old",firmId:"main",balance:0}),state);
  assert.strictEqual(editHistoricalFarmerProfile({customers:[{...old,sourceImport:false}]},{id:"old",firmId:"main",village:"Wrong"}).customers[0].village,"");
});
test("shared full profile editor changes only explicitly changed profile fields",async()=>{
 const {historicalFarmerPatch}=await import("../src/features/agri/historical-profile-fields.ts");
 const original={name:old.name,phone:"",village:"",gender:"Male",language:"Telugu",landAcres:"",creditLimit:"",shopFarmerId:""};
 const form={...original,shopFarmerId:"Farm ref / 7",landAcres:"3.5"};
 const prepared={...old,gender:"Male",language:"Telugu",shopFarmerId:"Farm ref / 7",landAcres:3.5,creditLimit:0,balance:0};
 const patch=historicalFarmerPatch(old,original,form,prepared);
 assert.deepEqual(patch,{id:"old",firmId:"main",shopFarmerId:"Farm ref / 7",landAcres:3.5});
 const result=editHistoricalFarmerProfile(state,patch);
 assert.equal(result.customers[0].shopFarmerId,"Farm ref / 7");
 assert.equal(result.customers[0].landAcres,3.5);
 assert.equal(result.customers[0].gender,undefined);
 assert.equal(result.customers[0].creditLimit,undefined);
 assert.equal(result.customers[0].balance,1200);
 assert.strictEqual(result["sales-invoices"],state["sales-invoices"]);
});
test("full-page historical profile rejects unsafe files and invalid values without partial changes",()=>{
 for(const extra of [{photo:"https://invalid.example/tracker.png"},{landAcres:-1},{creditLimit:NaN},{consentOffers:"yes"},{shopFarmerId:"234567890123"}]){
  assert.strictEqual(editHistoricalFarmerProfile(state,{id:"old",firmId:"main",village:"QA",...extra}),state);
 }
});
test("full-page form allows profile metadata including credit settings without changing actual dues",()=>{
 const result=editHistoricalFarmerProfile(state,{id:"old",firmId:"main",fatherName:"QA",gender:"Female",creditLimit:5000,creditDays:30,landAcres:2,consentOffers:true,balance:0,name:"Wrong"});
 const saved=result.customers[0];assert.equal(saved.fatherName,"QA");assert.equal(saved.gender,"Female");assert.equal(saved.creditLimit,5000);assert.equal(saved.creditDays,30);assert.equal(saved.landAcres,2);assert.equal(saved.consentOffers,true);assert.equal(saved.balance,1200);assert.equal(saved.name,old.name);
});
test("existing profile saves masked Aadhaar only and preserves separate retired shop ID",()=>{
 const before={...old,shopFarmerId:"Retired ref",aadhaarLast4:"1234",aadhaarVerified:true};
 const data={...state,customers:[before,other]};
 const updated=editHistoricalFarmerProfile(data,{id:"old",firmId:"main",aadhaarLast4:"4567",aadhaarNo:"987654321012"});
 assert.equal(updated.customers[0].aadhaarLast4,"4567");
 assert.equal(updated.customers[0].aadhaarNo,undefined);assert.equal(updated.customers[0].aadhaarVerified,false);
 assert.equal(updated.customers[0].shopFarmerId,"Retired ref");assert.equal(updated.customers[0].balance,1200);
 assert.strictEqual(editHistoricalFarmerProfile(data,{id:"old",firmId:"main",aadhaarLast4:"987654321012"}),data);
});
