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
