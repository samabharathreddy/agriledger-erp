import test from "node:test";
import assert from "node:assert/strict";
import {registerHooks} from "node:module";
registerHooks({resolve(s,c,n){try{return n(s,c)}catch(e){if(s.startsWith(".")&&e.code==="ERR_MODULE_NOT_FOUND")return n(s+".ts",c);throw e}}});
const {villageFromAddress,villageFromParty,refreshImportedVillages}=await import("../src/features/agri/vyapar-village.ts");
const {buildBulkTestData}=await import("../src/features/agri/vyapar-test-data.ts");
test("only exact recorded locality addresses are assigned, no address or code guesses",()=>{
 assert.equal(villageFromAddress("  Dhodla "),"DHODLA");
 assert.equal(villageFromAddress("Chinna boinapalli"),"CHINNABOINAPALLI");
 assert.equal(villageFromAddress("House 12, Dhodla"),"");
 assert.equal(villageFromAddress("CBP"),"CHINNABOINAPALLI");
 assert.equal(villageFromAddress("C B P"),"CHINNABOINAPALLI");
 assert.equal(villageFromAddress("G G P"),"GOGUPALLI");
 assert.equal(villageFromAddress("Unknown code"),"");
 assert.equal(villageFromAddress(""),"");
});
test("explicit village data overrides the address fallback and General is not a village",()=>{
 const s={name:"Party Report",headers:["Village","Party Group","Address"],rows:[],footer:[]};
 assert.equal(villageFromParty(s,{row:1,cells:["New village","General","Dhodla"]}),"New village");
 assert.equal(villageFromParty(s,{row:2,cells:["","General","Dhodla"]}),"DHODLA");
 assert.equal(villageFromParty(s,{row:3,cells:["","GOGUPALLI","Dhodla"]}),"GOGUPALLI");
});
test("existing imported workspace backfills village only without modifying invoices, balances, edits, or normal customers",()=>{
 const input={customers:[{id:"one",sourceImport:true,address:"Dhodla",balance:120},{id:"two",sourceImport:true,address:"SHIVAPURAM",village:"Manually assigned",balance:300},{id:"three",sourceImport:true,address:"SHIVAPURAM",village:""},{id:"four",address:"Dhodla"},{id:"five",sourceImport:true,address:"House 1"}],"sales-invoices":[{id:"s",paid:44}]};
 const out=refreshImportedVillages(input);
 assert.equal(out.customers[0].village,"DHODLA");assert.equal(out.customers[0].balance,120);
 for(let i=1;i<5;i++)assert.equal(out.customers[i],input.customers[i]);
 assert.equal(out["sales-invoices"],input["sales-invoices"]);assert.equal(refreshImportedVillages(out),out);
});
test("new import projects village from party addresses",()=>{
 const sheet=(name,headers,rows)=>({name,headers,rows:rows.map((cells,i)=>({row:i+2,cells})),footer:[]});
 const party=sheet("Party Report",["Name","Address","Phone No.","Receivable Balance","Payable Balance"],[["Farmer A","SHIVAPURAM","","100","0"]]);
 const sale=sheet("Sale Report",[],[]);
 const data=buildBulkTestData([{role:"parties",sheets:[party]},{role:"sri-sales",sheets:[sale]},{role:"odcms-sales",sheets:[sale]}]);
 assert.equal(data.customers[0].village,"SHIVAPURAM");assert.equal(data.customers[0].balance,100);
});
