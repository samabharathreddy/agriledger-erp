import test from "node:test";
import assert from "node:assert/strict";
import {registerHooks} from "node:module";
registerHooks({resolve(s,c,n){try{return n(s,c)}catch(e){if(s.startsWith(".")&&e.code==="ERR_MODULE_NOT_FOUND")return n(s+".ts",c);throw e}}});
const {installInterestDemoPack}=await import("../src/features/agri/interest-demo-pack.ts");
const {ledgerBill,postedPaymentsForBill}=await import("../src/features/agri/farmer-ledger-model.ts");
const {pendingBillInterest}=await import("../src/features/agri/ledger-interest.ts");
const {seasonOf}=await import("../src/features/agri/format.ts");
const demo={shop:[{id:"shop",email:"svagro@example.com",shopName:"Sri Venkateswara Agro"}],customers:[{id:"existing",name:"Existing",balance:999}],products:[{id:"real-product",name:"Existing Product",stock:10}]};
test("QA sample data installs once without changing existing farmers, stock or imported data",()=>{
 const today="2026-12-28",original=JSON.stringify(demo),pack=installInterestDemoPack(demo,today);
 assert.equal(pack.customers.length,4);assert.equal(pack["sales-invoices"].length,9);assert.equal(pack.receipts.length,3);
 assert.equal(JSON.stringify(demo),original);assert.strictEqual(pack.customers.at(-1),demo.customers[0]);
 assert.strictEqual(pack.products.at(-1),demo.products[0]);
 assert.strictEqual(installInterestDemoPack(pack,today),pack);
 const old={...demo,customers:[{id:"archived",sourceImport:true}]};
 assert.strictEqual(installInterestDemoPack(old,today),old);
 const real={...demo,shop:[{id:"shop",email:"real@example.com"}]};assert.strictEqual(installInterestDemoPack(real,today),real);
 for(const f of pack.customers.filter(c=>c.demoFixture)){
  const invoice=pack["sales-invoices"].filter(b=>b.customer===f.name);
  assert.equal(f.balance,invoice.reduce((n,b)=>n+ledgerBill(b).due,0));
  for(const b of invoice)assert.equal(b.paid,postedPaymentsForBill(b,pack.receipts).reduce((n,r)=>n+r.amount,0));
 }
 const multi=pack.customers.find(c=>c.name.includes("Multiple Seasons"));
 assert.equal(new Set(pack["sales-invoices"].filter(b=>b.customer===multi.name).map(b=>seasonOf(b.date))).size,3);
 const partial=pack.customers.find(c=>c.name.includes("Partial Payments"));
 const b=pack["sales-invoices"].find(b=>b.no==="QA-INT-004");
 const result=pendingBillInterest([b],pack.receipts,[],{rate:2,period:"Monthly",start:b.date,end:today,scope:"all",season:"All seasons"},today,partial);
 assert.equal(result.problem,"");assert.ok(result.interest>0);
});

test("Existing demo with original sample customers survives a separate historical record and renamed profile ID",()=>{
 const mixed={...demo,shop:[{...demo.shop[0],id:"renamed-local-profile"}],customers:[{id:"c1",name:"Ramesh Reddy",balance:100},{id:"old-other",firmId:"secondary",sourceImport:true},{id:"old-main-fixture",sourceImport:true}]};
 const pack=installInterestDemoPack(mixed,"2026-12-28");assert.equal(pack.customers.length,6);assert.strictEqual(pack.customers.find(c=>c.id==="c1"),mixed.customers[0]);
});

const {installSampleStockPack}=await import("../src/features/agri/interest-demo-pack.ts");
const {remainingSaleStock,sellableSaleQuantity,saleBatchStockProblem,saleBatchSafetyProblem}=await import("../src/features/agri/sale-workflow.ts");
const stockMarker="qa-multi-batch-stock-v1";
const today="2026-12-29";
test("New Data demo stock exposes two usable FEFO batches per category without any sale or receipt",()=>{
 const pack=installInterestDemoPack(demo,today),products=pack.products.filter(p=>p.demoFixture===stockMarker),batches=pack.batches.filter(b=>b.demoFixture===stockMarker);
 assert.deepEqual(products.map(p=>p.category),["Fertilizer","Pesticide","Seed"]);
 assert.equal(batches.length,6);
 assert.equal(pack["sales-invoices"].length,9);
 assert.equal(pack.receipts.length,3);
 for(const p of products){
  const pair=batches.filter(b=>b.product===p.name).sort((a,b)=>a.expiryDate.localeCompare(b.expiryDate));
  assert.equal(pair.length,2);
  assert.ok(pair.every(b=>b.firmId==="main"&&b.mfgDate<=today&&b.expiryDate>today&&b.qty>0&&b.mrp>=p.sellPrice&&b.unit===p.unit));
  assert.ok(pair[0].expiryDate<pair[1].expiryDate);
  assert.equal(p.stock,pair.reduce((total,b)=>total+b.qty,0));
  assert.equal(sellableSaleQuantity(remainingSaleStock(p.stock,p.name,[]),pair.map(b=>b.qty),true),p.stock);
  const draft=pair.map(b=>({product:p.name,batch:b.batchNo,qty:1,price:p.sellPrice}));
  assert.equal(saleBatchStockProblem(pair,draft),"");
  assert.equal(saleBatchSafetyProblem(pair,draft,[],today),"");
  assert.match(saleBatchStockProblem(pair,[{...draft[0],qty:pair[0].qty+1}]),/Only/);
 }
});

test("Existing QA demo upgrades once, preserving edited products, bills, receipts and customers",()=>{
 const pack=installInterestDemoPack(demo,today);
 const previous={...pack,products:pack.products.filter(r=>r.demoFixture!==stockMarker),batches:pack.batches.filter(r=>r.demoFixture!==stockMarker),"demo-fixtures":pack["demo-fixtures"].filter(r=>r.id!==stockMarker)};
 const snapshot=JSON.stringify(previous),upgraded=installInterestDemoPack(previous,today);
 assert.equal(JSON.stringify(previous),snapshot);
 assert.strictEqual(upgraded.customers,previous.customers);
 assert.strictEqual(upgraded.receipts,previous.receipts);
 assert.strictEqual(upgraded["sales-invoices"],previous["sales-invoices"]);
 assert.ok(previous.products.every(p=>upgraded.products.includes(p)));
 assert.ok(previous.batches.every(b=>upgraded.batches.includes(b)));
 assert.strictEqual(installInterestDemoPack(upgraded,"2026-12-30"),upgraded);
});

test("Stock pack is blocked for real/renamed or imported data and for conflicting item/batch identities",()=>{
 const pack=installInterestDemoPack(demo,today);
 const previous={...pack,products:pack.products.filter(r=>r.demoFixture!==stockMarker),batches:pack.batches.filter(r=>r.demoFixture!==stockMarker),"demo-fixtures":pack["demo-fixtures"].filter(r=>r.id!==stockMarker)};
 for(const blocked of [
   demo,
   {...previous,shop:[{...previous.shop[0],email:"myshop@actual.invalid"}]},
   {...previous,customers:[...previous.customers,{id:"imported-farmer",sourceImport:true}]},
   {...previous,"sales-invoices":[...previous["sales-invoices"],{id:"imported-sale",sourceImport:true}]},
   {...previous,products:[...previous.products,{id:"custom",name:"QA Demo Multi-Batch Seed"}]},
   {...previous,batches:[...previous.batches,{id:"custom",batchNo:"QA-SEED-01"}]},
   {...previous,customers:previous.customers.filter(c=>c.id!=="qa-interest-farmer-2")},
 ])assert.strictEqual(installSampleStockPack(blocked,today),blocked);
});

test("Existing original demo gets sample stock even when prior QA interest fixtures were removed",()=>{const original={...demo,customers:[{id:"c2",name:"Lakshmi Agro Farm"}],products:[{id:"p2",name:"DAP 18:46:0",stock:84}],"demo-fixtures":[{id:"qa-interest-pack-v2",firmId:"main"}]};const x=installInterestDemoPack(original,today);assert.equal(x.products.filter(r=>r.demoFixture===stockMarker).length,3);assert.equal(x.batches.filter(r=>r.demoFixture===stockMarker).length,6);assert.strictEqual(original.customers,x.customers);assert.equal(x.products.find(r=>r.id==="p2").stock,84);});
