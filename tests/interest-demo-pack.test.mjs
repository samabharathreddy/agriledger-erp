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
