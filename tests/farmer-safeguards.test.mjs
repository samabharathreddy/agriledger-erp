import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
registerHooks({resolve(specifier,context,next){try{return next(specifier,context)}catch(e){if(specifier.startsWith(".")&&e.code==="ERR_MODULE_NOT_FOUND")return next(specifier+".ts",context);throw e;}}});
const {farmerIdentityLocked,farmerProfileProblem,farmerDeleteProblem,farmerPostingProblem,saleFarmerPostingProblem,cashAdvanceProblem,farmerDraftKey,readFarmerDraft}=await import("../src/features/agri/farmer-safeguards.ts");
const {applyEffects,applySeasonSettlement}=await import("../src/features/agri/store.ts");
const farmer={id:"f1",firmId:"main",name:"Test Farmer",balance:0};
const foreign={id:"f2",firmId:"other",name:"Test Farmer",balance:4000};
const store={customers:[farmer,foreign],"sales-invoices":[],receipts:[]};
test("Case/space-normalized duplicate names are blocked only within same firm; existing names remain editable for nonidentity details",()=>{
  assert.match(farmerProfileProblem(store,{id:"f3",name:"  test    FARMER ",firmId:"main"}),/already exists/);
  assert.equal(farmerProfileProblem(store,{id:"f3",name:"Test Farmer",firmId:"third"}),null);
  const dup={id:"legacy-duplicate",name:"test farmer",firmId:"main",balance:0};
  const existing={...store,customers:[...store.customers,dup]};
  assert.equal(farmerProfileProblem(existing,{...farmer,phone:"123"},farmer),null);
  assert.match(farmerPostingProblem(existing,farmer.name,"main"),/Multiple farmers/);
  assert.equal(existing.customers.length,3);
});
test("Linked historical references, including reversed receipt, prevent renaming or deleting even at zero balance",()=>{
  for(const module of ["sales-invoices","receipts","receipt-reversals","cash-advances","estimates","sales-returns","settlements","settlement-reversals","e-invoices","whatsapp-queue"]){
    const linked={...store,[module]:[{id:"x",customer:"Test Farmer",firmId:"main"}]};
    assert.equal(farmerIdentityLocked(linked,farmer),true,module);
    assert.match(farmerProfileProblem(linked,{...farmer,name:"Changed"},farmer),/financial history/,module);
    assert.match(farmerDeleteProblem(linked,farmer),/linked bills/,module);
    assert.equal(farmerProfileProblem(linked,{...farmer,village:"Test"},farmer),null,module);
  }
});
test("Balance/advance and source snapshots prevent deletion; unlinked zero-balance identities are safe and foreign records do not lock another firm",()=>{
  assert.equal(farmerDeleteProblem(store,farmer),null);
  assert.equal(farmerProfileProblem(store,{...farmer,name:"Changed"},farmer),null);
  const otherLink={...store,receipts:[{id:"r",customer:farmer.name,firmId:"other"}]};
  assert.equal(farmerDeleteProblem(otherLink,farmer),null);
  for(const balance of [-200,200])assert.match(farmerDeleteProblem(store,{...farmer,balance}),/balance/);
  assert.match(farmerDeleteProblem(store,{...farmer,sourceImport:true}),/historical/);
  assert.match(farmerDeleteProblem(store,{...farmer,name:"Walk-in customer"}),/reserved/);
});
test("Cash lending checks exact scoped farmer, amount, and both previous and new party before posting",()=>{
  const old={...farmer,sourceImport:true,balance:1000};
  const snapshot={...store,customers:[old,foreign]};
  const cash={id:"loan",customer:farmer.name,firmId:"main",amount:500};
  assert.match(cashAdvanceProblem(snapshot,cash),/historical snapshot/);
  assert.match(cashAdvanceProblem(snapshot,{...cash,firmId:"other"},cash),/another firm/);
  assert.match(cashAdvanceProblem(snapshot,{...cash,customer:"Missing"}),/existing farmer/);
  assert.match(cashAdvanceProblem(store,{...cash,amount:0}),/greater than zero/);
  assert.equal(cashAdvanceProblem(store,cash),null);
  assert.equal(applyEffects(snapshot,"cash-advances",cash),snapshot);
  assert.equal(applyEffects(store,"cash-advances",cash).customers[0].balance,500);
  assert.equal(snapshot.customers[0].balance,1000);
});
test("Season settlement rejects imported and ambiguous names at effect layer while valid firm settlement posts correctly",()=>{
  const historic={...farmer,balance:1000,sourceImport:true};
  const input={no:"ST1",date:"2026-12-26",season:"Rabi",customer:farmer.name,firmId:"main",interest:0,received:500,mode:"Cash",discount:0,writeOff:false,promiseDate:"",notes:"QA"};
  const blocked={...store,customers:[historic,foreign]};
  assert.equal(applySeasonSettlement(blocked,input),blocked);
  const duplicate={...store,customers:[{...farmer,balance:1000},{...farmer,id:"duplicate"},foreign]};
  assert.equal(applySeasonSettlement(duplicate,input),duplicate);
  const posted=applySeasonSettlement({...store,customers:[{...farmer,balance:1000},foreign]},input);
  assert.equal(posted.customers[0].balance,500);
  assert.equal(posted.customers[1].balance,4000);
});
test("Farmer drafts never share a storage key across firms, workspaces, edit targets or new entry",()=>{
  const keys=[farmerDraftKey("main",false),farmerDraftKey("main",true),farmerDraftKey("other",false),farmerDraftKey("other",true),farmerDraftKey("main",false,"f1"),farmerDraftKey("main",false,"f2"),farmerDraftKey("main",true,"f1"),farmerDraftKey("main",false,"new")];
  assert.equal(new Set(keys).size,keys.length);
  assert.equal(farmerDraftKey("a:b",false,"new").includes("a%3Ab"),true);
  const base={name:"Saved name",phone:"123"};
  assert.deepEqual(readFarmerDraft(JSON.stringify({form:{name:"Draft",phone:42,foreignField:"no"},step:3}),base),{form:{name:"Draft",phone:"123"},step:3});
  assert.equal(readFarmerDraft("{",base),null);
  assert.equal(readFarmerDraft(JSON.stringify({name:"legacy global draft"}),base),null);
});

test("Sale and receipt party checks preserve walk-in billing but reject ambiguous named customers and imported snapshots",()=>{
  assert.equal(saleFarmerPostingProblem({customers:[]},"Walk-in customer","branch"),null);
  assert.equal(saleFarmerPostingProblem(store,farmer.name,"main"),null);
  assert.match(saleFarmerPostingProblem({...store,customers:[farmer,{...farmer,id:"dup",name:"test farmer"}]},farmer.name,"main"),/Multiple farmers/);
  assert.match(saleFarmerPostingProblem({...store,customers:[{...farmer,sourceImport:true}]},farmer.name,"main"),/historical/);
  assert.match(saleFarmerPostingProblem(store,"Unknown","main"),/existing farmer/);
});
