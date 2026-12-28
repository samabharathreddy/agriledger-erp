import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {registerHooks} from "node:module";
registerHooks({resolve(s,c,n){try{return n(s,c)}catch(e){if(s.startsWith(".")&&e.code==="ERR_MODULE_NOT_FOUND")return n(s+".ts",c);throw e}}});
const {ledgerBillTotals,ledgerBill,invoiceCashReceived}=await import("../src/features/agri/farmer-ledger-model.ts");
const b=(id,amount,paid,more={})=>({id,no:id,customer:"QA",date:"2026-12-25",paid,lines:[{product:"QA",qty:1,rate:amount,gst:0}],...more});
test("Sales and farmer ledger reconcile after a return and partial-payment cancellation",()=>{
 const rows=[b("return",31400,0,{returnedAmount:1800}),b("cancel",3150,500,{status:"Cancelled"}),b("other",10000,5000)];
 const totals=ledgerBillTotals(rows); assert.equal(totals.gross,41400); assert.equal(totals.returned,1800);assert.equal(totals.billed,39600); assert.equal(totals.settled,5000);assert.equal(totals.due,34600);
 assert.equal(totals.billed,totals.settled+totals.due);
 assert.equal(rows.reduce((sum,r)=>sum+Math.min(ledgerBill(r).billed,invoiceCashReceived(r)),0),5000);
});
test("Sales KPI, footer and printed summary distinguish net from gross invoice rows",()=>{
 const src=readFileSync(new URL("../src/features/agri/screens2.tsx",import.meta.url),"utf8");
 assert.match(src,/const \{billed,returned,due\}=ledgerBill\(r\)/);
 assert.match(src,/NET SALES INVOICE AMOUNT/);
 assert.match(src,/Net in view:.*ledgerBillTotals\(visibleRows\).billed/);
 assert.match(src,/Gross invoice amount.*Returns.*Net billed/);
});
