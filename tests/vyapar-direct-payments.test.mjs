import test from "node:test";
import assert from "node:assert/strict";
import {registerHooks} from "node:module";
registerHooks({resolve(s,c,n){try{return n(s,c)}catch(e){if(s.startsWith(".")&&e.code==="ERR_MODULE_NOT_FOUND")return n(s+".ts",c);throw e}}});
const {refreshHistoricalDirectPayments,historicalDirectPayments,hasCurrentHistoricalDirectPayments,DIRECT_PAYMENT_MODULE}=await import("../src/features/agri/vyapar-direct-payments.ts");
const farmer={id:"p",name:"QA Farmer",sourceName:"QA Farmer",sourceImport:true,firmId:"main",balance:514314};
const bill={id:"vyapar-sale-sri-sales-5",sourceName:farmer.name,customer:farmer.name,sourceImport:true,sourceFirm:"Sri Venkateswara",firmId:"main",no:"QA-001",date:"2025-08-08",sourceTotal:860,sourceDue:0,paid:860,status:"Paid"};
const headers=["Date","Invoice No","Party Name","Transaction Type","Total Amount","Received/Paid Amount","Balance Due","Payment Status","Payment Type","Cash","CREDIT","UPI"];
const sale=(opts={})=>({row:5,cells:["08/08/2025","QA-001",farmer.name,"Sale","860","860","0","Paid","Cash","860","0","0"].map((v,i)=>opts[i]??v)});
const files=(rows=[sale()])=>[{role:"sri-sales",hash:"sale",filename:"QA sales.xlsx",sheets:[{name:"Sale Report",headers,rows}]},{role:"odcms-sales",hash:"empty",filename:"other.xlsx",sheets:[{name:"Sale Report",headers,rows:[]}]}];
const receipt={id:"source-payment",sourceImport:true,sourceArchiveRole:"transactions",sourceEventType:"Payment-In",sourcePartyId:"p",date:"2025-01-05",amount:802475};
const base={customers:[farmer],"sales-invoices":[bill],receipts:[receipt]};
test("verified cash on original invoice resolves reconciliation with no added receipt or change to party, bill or balance",()=>{
 const result=refreshHistoricalDirectPayments(base,files());
 const d=historicalDirectPayments(result,farmer);
 assert.equal(d.total,860);assert.equal(d.count,1);assert.equal(d.byBill.get(bill.id).cash,860);
 assert.equal(514314-(1317649-802475-d.total),0);
 assert.equal(result.customers,base.customers);assert.equal(result.receipts,base.receipts);assert.equal(result["sales-invoices"],base["sales-invoices"]);
 assert.equal(result.receipts.length,1);assert.ok(hasCurrentHistoricalDirectPayments(result));assert.equal(refreshHistoricalDirectPayments(result,files()),result);
});
test("cash, UPI and named CREDIT column stay distinct, paid snapshot alone cannot create direct payment",()=>{
 const d=historicalDirectPayments(refreshHistoricalDirectPayments(base,files([sale({9:"300",10:"100",11:"460"})])),farmer);
 assert.equal(d.total,760);assert.equal(d.unverified,100);assert.equal(d.byBill.get(bill.id).upi,460);
 const empty=historicalDirectPayments(refreshHistoricalDirectPayments(base,files([sale({9:"0"})])),farmer);
 assert.equal(empty.count,0);assert.equal(empty.total,0);
});
test("exclude cancelled, mismatching, duplicate, malformed, excess and ambiguous records, do not double count possible same-day receipt",()=>{
 for(const rows of [[sale({7:"Cancelled"})],[sale({1:"WRONG"})],[sale(),sale()],[sale({9:"abc"})],[sale({9:"861"})],[sale({0:"09/08/2025"})]]) {
  assert.equal(historicalDirectPayments(refreshHistoricalDirectPayments(base,files(rows)),farmer).total,0);
 }
 assert.equal(historicalDirectPayments(refreshHistoricalDirectPayments({...base,customers:[farmer,{...farmer,id:"p2"}]},files()),farmer).total,0);
 const overlapping={...base,receipts:[{...receipt,date:bill.date,amount:860}]};
 const d=historicalDirectPayments(refreshHistoricalDirectPayments(overlapping,files()),farmer);
 assert.equal(d.total,0);assert.equal(d.unverified,860);
 const other={...farmer,id:"other",firmId:"other"};
 assert.equal(historicalDirectPayments(refreshHistoricalDirectPayments(base,files()),other).total,0);
});

test("A working-copy cancellation preserves direct source receipt after archive refresh; genuine source cancellation still excludes it",()=>{
 const changedBill={...bill,status:"Cancelled",historicalCancellation:{id:"cancel-test",originalStatus:"Paid",ledgerAmount:860}};
 const refreshed=refreshHistoricalDirectPayments({...base,"sales-invoices":[changedBill]},files());
 const d=historicalDirectPayments(refreshed,farmer);
 assert.equal(d.total,860);assert.equal(d.byBill.get(bill.id).cash,860);
 assert.equal(refreshed["sales-invoices"][0],changedBill);
 assert.equal(historicalDirectPayments(refreshHistoricalDirectPayments({...base,"sales-invoices":[{...bill,status:"Cancelled"}]},files()),farmer).total,0);
});
