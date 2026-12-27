import test from "node:test";
import assert from "node:assert/strict";
import {registerHooks} from "node:module";
registerHooks({resolve(s,c,n){try{return n(s,c)}catch(e){if(s.startsWith(".")&&e.code==="ERR_MODULE_NOT_FOUND")return n(s+".ts",c);throw e}}});
const {auditHistoricalArchive,historicalAuditPaise}=await import("../src/features/agri/vyapar-reconciliation.ts");
const sheet=(name,headers,rows)=>({name,headers,rows:rows.map((cells,i)=>({row:i+2,cells})),footer:[]});
const file=(role,sheet)=>({role,filename:"QA "+role+".xlsx",hash:role,size:0,loadedAt:"2026-12-27",sheets:[sheet]});
const partyHeaders=["Name","Phone No.","Receivable Balance","Payable Balance"];
const salesHeaders=["Date","Invoice No","Party Name","Transaction Type","Total Amount","Received/Paid Amount","Balance Due","Payment Status","Cash","UPI","CREDIT"];
const txHeaders=["Date","Reference No","Party Name","Type","Total","Received","Balance","Payment Status","Payment Type","Firm Name"];
const sale=(over={})=>["01/01/2026","A001","QA Farmer","Sale","1000","300","700","Partial","100","0","0"].map((v,i)=>over[i]??v);
const tx=(over={})=>["02/01/2026","R001","QA Farmer","Payment-In","200","200","","Used","Cash",""].map((v,i)=>over[i]??v);
const fixture=({parties=[["QA Farmer","","700","0"]],sri=[sale()],odcms=[],txs=[tx()]}={})=>[file("parties",sheet("Party Report",partyHeaders,parties)),file("sri-sales",sheet("Sale Report",salesHeaders,sri)),file("odcms-sales",sheet("Sale Report",salesHeaders,odcms)),file("transactions",sheet("All Transactions",txHeaders,txs))];
test("Independent invoice and event reconciliation without altering source or inferring allocation",()=>{
 const files=fixture(),original=JSON.stringify(files),audit=auditHistoricalArchive(files),a=audit.accounts[0];
 assert.equal(audit.complete,true);assert.equal(audit.tallied,1);assert.equal(a.status,"tallied");
 assert.deepEqual([a.balance,a.billed,a.paidSnapshot,a.invoiceDue,a.paymentIn,a.directPayment],[70000,100000,30000,70000,20000,10000]);
 assert.deepEqual([a.invoiceDifference,a.eventDifference,a.paidDifference],[0,0,0]);
 assert.equal(a.firmSplitUnverified,true);assert.equal(a.unassignedPaymentIn,20000);assert.equal(a.firms["Sri Venkateswara"].paymentIn,0);
 assert.equal(JSON.stringify(files),original);
});
test("Firm-specific known receipt remains separate; same invoice number across two firms is not duplicate",()=>{
 const a=auditHistoricalArchive(fixture({parties:[["QA Farmer","","1400","0"]],sri:[sale()],odcms:[sale()],txs:[tx({1:"R1",9:"Sri Venkateswara"}),tx({1:"R2",9:"ODCMS"})]})).accounts[0];
 assert.equal(a.status,"tallied");assert.equal(a.firms["Sri Venkateswara"].paymentIn,20000);assert.equal(a.firms.ODCMS.paymentIn,20000);assert.equal(a.unassignedPaymentIn,0);
});
test("Duplicate normalized parties never receive inferred sale or payment balances",()=>{
 const audit=auditHistoricalArchive(fixture({parties:[["QA Farmer","","700","0"],[" qa  farmer ","","0","0"]]}));
 assert.equal(audit.review,2);assert.ok(audit.issues.some(i=>i.code==="ambiguous-sale-party"));assert.ok(audit.issues.some(i=>i.code==="ambiguous-party"));
 for(const a of audit.accounts){assert.equal(a.paymentIn,null);assert.equal(a.invoiceDifference,null);assert.equal(a.eventDifference,null);assert.ok(a.issues.some(i=>i.code==="ambiguous-party"));}
});
test("Missing, malformed or overprecision money stays unknown, not zero",()=>{
 for(const raw of ["","banana","0.001","Infinity","99999999999999999","1e2"])assert.equal(historicalAuditPaise(raw),null);
 assert.equal(historicalAuditPaise("₹1,234.50"),123450);assert.equal(historicalAuditPaise("—"),0);assert.equal(historicalAuditPaise("(12.30)"),-1230);
 const a=auditHistoricalArchive(fixture({sri:[sale({4:"bad"})]})).accounts[0];
 assert.equal(a.status,"review");assert.equal(a.billed,null);assert.equal(a.eventDifference,null);
 const p=auditHistoricalArchive(fixture({parties:[["QA Farmer","","","0"]]})).accounts[0];assert.equal(p.balance,null);assert.equal(p.invoiceDifference,null);
});
test("Same-day Payment-In is a possible overlap even when sum differs; CREDIT remains unverified",()=>{
 for(const options of [{txs:[tx({0:"01/01/2026"})]},{sri:[sale({10:"50"})]}]){
  const a=auditHistoricalArchive(fixture(options)).accounts[0];
  assert.equal(a.status,"review");assert.equal(a.directPayment,null);assert.equal(a.eventDifference,null);assert.equal(a.invoiceDifference,0);
 }
});
test("Repeated same-firm invoices, missing payment source and non-sale rows cannot be marked ready",()=>{
 const duplicates=auditHistoricalArchive(fixture({sri:[sale(),sale()]})).accounts[0];
 assert.equal(duplicates.status,"review");assert.ok(duplicates.issues.some(i=>i.code==="duplicate-firm-invoice"));
 const incomplete=auditHistoricalArchive(fixture().slice(0,3));assert.equal(incomplete.complete,false);assert.equal(incomplete.accounts[0].eventDifference,null);assert.equal(incomplete.accounts[0].status,"unverified");
 const other=auditHistoricalArchive(fixture({sri:[sale({3:"Payment-Out"})]})).accounts[0];assert.ok(other.issues.some(i=>i.code==="non-sale-source-row"));assert.equal(other.status,"review");
});
test("Malformed paid amounts and conflicting receipt directions never create a zero difference",()=>{
 const a=auditHistoricalArchive(fixture({txs:[tx({4:"200",5:"100"})]})).accounts[0];
 assert.equal(a.status,"review");assert.equal(a.paymentIn,null);assert.equal(a.eventDifference,null);
});
test("Explicit different-firm same-day payments do not falsely block a direct receipt",()=>{
 const a=auditHistoricalArchive(fixture({txs:[tx({0:"01/01/2026",9:"ODCMS"})]})).accounts[0];
 assert.equal(a.status,"tallied");assert.equal(a.directPayment,10000);assert.equal(a.firms.ODCMS.paymentIn,20000);
});
test("Malformed thousands grouping and a repeated same-firm bill cannot appear as a proven zero",()=>{
 for(const value of ["1,2,3","1 2","1,234,56","1,000,00"])assert.equal(historicalAuditPaise(value),null);
 assert.equal(historicalAuditPaise("₹ 1,23,456.50"),12345650);
 assert.equal(historicalAuditPaise("1,234,567.90"),123456790);
 const a=auditHistoricalArchive(fixture({parties:[["QA Farmer","","1400","0"]],sri:[sale({8:"0"}),sale({8:"0"})],txs:[tx({4:"600",5:"600"})]})).accounts[0];
 assert.equal(a.status,"review");assert.equal(a.invoiceDifference,null);assert.equal(a.eventDifference,null);
});
