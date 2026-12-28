import test from "node:test";
import assert from "node:assert/strict";
import {registerHooks} from "node:module";
registerHooks({resolve(s,c,n){try{return n(s,c)}catch(e){if(s.startsWith(".")&&e.code==="ERR_MODULE_NOT_FOUND")return n(s+".ts",c);throw e}}});
const {buildBulkTestData,overlayBulkTestData,sourceDate}=await import("../src/features/agri/vyapar-test-data.ts");
const {totalsOf,dueOf,lineTaxable,lineTax}=await import("../src/features/agri/format.ts");
const sheet=(name,headers,rows)=>({name,headers,rows:rows.map((cells,i)=>({row:i+2,cells})),footer:[]});
const party=sheet("Party Report",["Name","Phone No.","Receivable Balance","Payable Balance","Credit Limit"],[["A Farmer","1234567890","46.70","0","1000"],["B Farmer","","80","9",""]]);
const sale=sheet("Sale Report",["Date","Invoice No","Party Name","Transaction Type","Total Amount","Received/Paid Amount","Balance Due","Payment Status","Payment Type"],[["25/12/2026","A01","A Farmer","Sale","105.25","58.55","46.70","Partial","Cash"]]);
const items=sheet("Item Details",["Invoice No./Txn No.","Party Name","Item Name","Quantity","UnitPrice","Tax Percent","Tax","Amount"],[["A01","a farmer","Test seed","2","50","5","5.25","105.25"]]);
const second=sheet("Sale Report",sale.headers,[["24-12-2026","A01","B Farmer","Sale","80","0","80","Unpaid","Credit"],["24-12-2026","","B Farmer","Sale","15.50","0","15.50","Unpaid","Credit"]]);
const files=[{role:"parties",sheets:[party]},{role:"sri-sales",sheets:[sale,items]},{role:"odcms-sales",sheets:[second,items]}];
test("Bulk fixture uses source dates and exact cents, no fake invoice numbers or stock posting",()=>{
 const data=buildBulkTestData(files);assert.equal(data.customers.length,2);assert.equal(data.invoices.length,3);
 assert.equal(data.invoices[0].date,"2026-12-25");assert.equal(data.invoices[1].sourceFirm,"ODCMS");assert.notEqual(data.invoices[0].id,data.invoices[1].id);assert.equal(data.invoices[2].no,"");
 assert.equal(data.invoices[0].lines.length,1);assert.equal(data.invoices[1].lines.length,0);
 assert.equal(totalsOf(data.invoices[0]).total,105.25);assert.equal(dueOf(data.invoices[0]),46.7);
 assert.equal(lineTaxable(data.invoices[0].lines[0]),100);assert.equal(lineTax(data.invoices[0].lines[0]),5.25);
 const base={customers:[{id:"demo",name:"Demo"}],"sales-invoices":[{id:"demo-sale"},{id:"other",firmId:"other"}],receipts:[{id:"demo-rc"}],products:[{id:"stock"}]};
 const out=overlayBulkTestData(base,data);assert.equal(out.customers.length,2);assert.equal(out["sales-invoices"].length,4);assert.equal(out.receipts.length,0);assert.deepEqual(out.products,base.products);assert.equal(base.customers[0].id,"demo");
});
test("Date variants, missing dates and incomplete source set",()=>{assert.equal(sourceDate("25 Dec 2026"),"2026-12-25");assert.equal(sourceDate("2026-12-25"),"2026-12-25");assert.equal(sourceDate("31/02/2026"),"");assert.equal(buildBulkTestData(files.slice(0,2)),null)});

test("new imported projection never inherits active-firm demo operational transactions",()=>{
 const base={"crop-intakes":[{id:"demo",firmId:"main"},{id:"other",firmId:"other"}],"audit-archived-records":[{id:"demo"}],"purchase-bills":[{id:"sample"}],customers:[]};
 const out=overlayBulkTestData(base,{customers:[],invoices:[],invalidDates:0,unmatchedSales:0,sourceCount:0});assert.deepEqual(out["crop-intakes"],[{id:"other",firmId:"other"}]);assert.deepEqual(out["audit-archived-records"],[]);assert.deepEqual(out["purchase-bills"],[]);assert.equal(base["crop-intakes"].length,2);
});

test("new imported workspace does not clone sample open sales drafts, original workspace is unchanged",()=>{
 const demo={id:"d",customer:"Sample"},{id:unused,...other}={id:"x",firmId:"other",customer:"Other"};
 const base={"open-bills":[demo,{id:unused,...other}],customers:[],"sales-invoices":[]};
 const result=overlayBulkTestData(base,{customers:[],invoices:[],invalidDates:0,unmatchedSales:0,sourceCount:0});
 assert.deepEqual(result["open-bills"],[{id:"x",firmId:"other",customer:"Other"}]);assert.equal(base["open-bills"].length,2);
});
