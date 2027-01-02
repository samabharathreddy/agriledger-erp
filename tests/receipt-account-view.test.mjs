import test from "node:test";
import assert from "node:assert/strict";
import {registerHooks} from "node:module";
registerHooks({resolve(s,c,n){try{return n(s,c)}catch(e){if(s.startsWith(".")&&e.code==="ERR_MODULE_NOT_FOUND")return n(s+".ts",c);throw e}}});
const {receiptAccountView,receiptLedgerBalanceNote,receiptFirmNames,receiptShopView,receiptLinkedShopLines,receiptPrintStore}=await import("../src/features/agri/receipt-account-view.ts");
const {paymentReceiptPreview}=await import("../src/features/agri/invoice-pdf.ts");
const receipt={id:"source-payment",customer:"Sample",sourcePartyId:"farmer",sourceImport:true,sourceArchiveRole:"transactions",sourceEventType:"Payment-In",date:"2026-12-29",no:"865",amount:523000,mode:"Cash",status:"Used",postedAllocations:[{invoiceId:"a",sourceFirm:"Firm A",amount:300000},{invoiceId:"b",sourceFirm:"Firm B",amount:223000}]};
const later={...receipt,id:"later",date:"2026-12-30",amount:1000,postedAllocations:[]};
const store={customers:[{id:"farmer",name:"Sample",sourceImport:true,balance:554440}],receipts:[receipt,later],shop:[{id:"a",shopName:"Firm A",address:"Address A",phone:"111",bankName:"Bank A"},{id:"b",shopName:"Firm B",address:"Address B",phone:"222",bankName:"Bank B"}]};
test("legacy receipt shows ledger-calculated date balance rather than inventing an original snapshot",()=>{
 const prior=structuredClone(store);
 const d=receiptAccountView(receipt,store);assert.equal(d.previous,1078440);assert.equal(d.remaining,555440);assert.equal(d.snapshot,false);assert.equal(d.ledgerCalculated,true);assert.match(receiptLedgerBalanceNote(d),/not an original receipt snapshot/);assert.deepEqual(store,prior);
 const sd=receiptAccountView(receipt,{...store,receipts:[receipt,{...later,date:receipt.date}]});assert.equal(sd.ledgerDateOrderUncertain,true);
 assert.equal(receiptAccountView(receipt,{...store,customers:[...store.customers,{id:"other",name:"Sample",sourceImport:true,balance:1}]}).previous,undefined);
 assert.equal(receiptAccountView({...receipt,balanceBefore:600000,balanceAfter:77000},store).previous,600000);
});
test("multi-firm receipt names the allocated firms and prints verified contact details without claiming issuer or bank",async()=>{
 const names=receiptFirmNames(receipt,store);assert.equal(names.label,"Firm A / Firm B");
 const shop=receiptShopView(store,receipt);assert.match(shop.receiptFirmNote,/issuing firm not recorded/);assert.deepEqual(receiptLinkedShopLines(shop),["Firm A: Address A | Phone: 111","Firm B: Address B | Phone: 222"]);assert.equal(shop.bankName,undefined);
 const doc={title:"Payment receipt",number:receipt.no,date:receipt.date,partyName:"Sample",receiptShop:shop,paymentReceipt:receiptAccountView(receipt,store)};
 const result=await paymentReceiptPreview(doc,"A5");assert.ok(result);const svg=result.pages.join("");assert.equal(result.pages.length,1);for(const v of ["Firm A / Firm B","Address A","Address B","5,55,440","10,78,440","5,23,000", "snapshot."])assert.ok(svg.includes(v),v);assert.doesNotMatch(svg,/Bank A|Bank B/);
 const unlinked=receiptShopView(store,{...receipt,postedAllocations:[]});assert.equal(unlinked.shopName,"Firm not recorded");assert.equal(unlinked.bankName,undefined);
});

test("older normal receipts use their own firm ledger, never another firm's same-name account",()=>{
 const r={id:"local",firmId:"shop-a",customer:"Sample",date:"2026-12-29",amount:500,mode:"Cash",status:"Paid"};
 const s={customers:[{id:"a",firmId:"shop-a",name:"Sample",balance:1000},{id:"b",firmId:"shop-b",name:"Sample",balance:90000}],receipts:[r,{...r,id:"other-firm",firmId:"shop-b",date:"2026-12-30",amount:30000}]};
 const d=receiptAccountView(r,s);assert.equal(d.previous,1500);assert.equal(d.remaining,1000);assert.equal(d.ledgerCalculated,true);
 assert.equal(receiptAccountView(r,{...s,customers:[...s.customers,{id:"a2",firmId:"shop-a",name:"Sample",balance:900}]}).previous,undefined);
});

test("receipt source profile recognizes only exact known alias or configured identifier, never ambiguous firm",()=>{
 const r={...receipt,postedAllocations:[{sourceFirm:"Sri Venkateswara",amount:523000}]};
 const profile={id:"shop",firmId:"main",shopName:"Sri Venkateswara Agro",address:"Market Road",phone:"123",logo:"data:image/png;base64,dummy",bankName:"Do not use"};
 const s={...store,shop:[profile]};
 const a=receiptShopView(s,r);assert.equal(a.shopName,"Sri Venkateswara Agro");assert.equal(a.phone,"123");assert.equal(a.address,"Market Road");assert.equal(a.logo,profile.logo);assert.equal(a.bankName,undefined);
 const b=receiptShopView({...s,shop:[profile,{id:"conflict",firmId:"other",shopName:"Sri Venkateswara",phone:"456"}]},r);assert.equal(b.phone,undefined);
 assert.equal(receiptShopView({...s,shop:[{...profile,sourceFirm:"ODCMS"}]},r).phone,undefined);
 const odcms={...profile,id:"od",firmId:"other",shopName:"ODCMS Society",sourceFirm:"ODCMS",phone:"789"};
 const merged=receiptPrintStore(s,{...store,customers:[{id:"unrelated"}],shop:[profile,odcms]});assert.equal(merged.customers,s.customers);
 const linked={...r,postedAllocations:[{sourceFirm:"ODCMS",amount:523000}]};assert.equal(receiptShopView(merged,linked).phone,"789");
});
