import test from "node:test";
import assert from "node:assert/strict";
import {registerHooks} from "node:module";
registerHooks({resolve(s,c,n){try{return n(s,c)}catch(e){if(s.startsWith(".")&&e.code==="ERR_MODULE_NOT_FOUND")return n(s+".ts",c);throw e}}});
const {receiptRegisterRows,receiptRegisterFilter,receiptRegisterTotals}=await import("../src/features/agri/payment-in-register-model.ts");
const receipts=[
 {id:"1",no:"RC1",customer:"Same",sourcePartyId:"a",sourceImport:true,date:"2026-12-29",mode:"Cash",amount:600,status:"Used",sourceFirm:"Firm A",postedAllocations:[{no:"F1",amount:200},{no:"F2",amount:400}]},
 {id:"2",no:"RC2",customer:"Same",historicalCustomerId:"b",historicalTest:true,date:"2026-12-30",mode:"Crop settlement",amount:250,status:"Paid",historicalSourceFirm:"Firm B"},
 {id:"3",no:"RC3",customer:"Same",date:"2026-12-30",mode:"UPI",amount:10,status:"Reversed"},
 {id:"4",no:"RC4",customer:"Same",date:"2026-12-30",mode:"Bank transfer",amount:100.11,status:"Paid"},
 {id:"5",no:"RC5",customer:"Same",date:"2026-12-30",mode:"Card",amount:2.01,status:"Paid"},
];
const rows=receiptRegisterRows(receipts,[{id:"a",name:"Same",village:"A",phone:"1234567890"},{id:"b",name:"Same",village:"B",phone:"9876543210"}],[],"Main shop");
test("receipt register separates actual receipt amounts and crop adjustments, ignores reversal and counts receipt once",()=>assert.deepEqual(receiptRegisterTotals(rows),{received:702.12,cash:600,digital:100.11,crop:250,other:2.01,count:4}));
test("duplicate farmer names never borrow village or phone; exact ID and actual allocation references are retained",()=>{assert.equal(rows[0].village,"A");assert.equal(rows[0].links,"F1, F2");assert.equal(rows[1].village,"B");assert.equal(rows[2].village,"—");assert.equal(rows[3].firm,"Main shop");assert.equal(rows[0].firm,"Firm A");});
test("receipt scope filters firm, payment method, actual date, mobile, and invoice without changing receipt data",()=>{const q={from:"2026-12-29",to:"2026-12-30",firm:"Firm A",group:"All receipts",query:"+91 1234567890"};assert.equal(receiptRegisterFilter(rows,{...q,query:"F2"}).length,1);assert.equal(receiptRegisterFilter(rows,{...q,query:"12345"}).length,1);assert.equal(receiptRegisterFilter(rows,{...q,query:"",group:"Crop adjustments"}).length,0);assert.equal(receiptRegisterFilter(rows,{...q,query:"",from:"2026-12-30"}).length,0);assert.equal(receipts[0].amount,600);});
const {receiptFirmDisplay,sortReceiptRegister}=await import("../src/features/agri/payment-in-register-model.ts");
test("only fully linked one-firm receipts get linked firm; mixed and incomplete retain distinction",()=>{
 const r={id:"historical",sourceImport:true,amount:300,firmId:"main"};
 assert.equal(receiptFirmDisplay(r,[],"Main").firm,"Not recorded");
 assert.equal(receiptFirmDisplay({...r,postedAllocations:[{sourceFirm:"B",amount:100}]},[],"Main").firm,"Not recorded");
 const linked=receiptFirmDisplay({...r,postedAllocations:[{sourceFirm:"B",amount:100},{sourceFirm:"B",amount:200}]},[],"Main");assert.equal(linked.firm,"B");assert.match(linked.firmBasis,/original receipt firm not recorded/);
 const mixed=receiptFirmDisplay({...r,postedAllocations:[{sourceFirm:"A",amount:100},{sourceFirm:"B",amount:200}]},[],"Main");assert.equal(mixed.firm,"Multiple firms");
 assert.equal(receiptFirmDisplay({...r,sourceFirm:"B",postedAllocations:[{sourceFirm:"A",amount:300}]},[],"Main").firm,"B");
 assert.equal(receiptFirmDisplay({id:"normal",firmId:"f",amount:12},[{id:"f",shopName:"Real firm"}],"Main").firm,"Real firm");
});
test("sort all eight receipt columns, amounts numerically, original records unchanged",()=>{
 const naturalRows=receiptRegisterRows([{id:"11",no:"10",customer:"Z",amount:100,date:"2026-12-31",mode:"UPI",sourceFirm:"Z",status:"Unused"},{id:"12",no:"2",customer:"A",amount:9,date:"2026-12-01",mode:"Cash",sourceFirm:"A",status:"Paid"}],[{id:"a",name:"A",village:"A"},{id:"z",name:"Z",village:"Z"}]);
 for(const key of ["no","farmer","village","date","mode","firm","amount","status"]){const asc=sortReceiptRegister(naturalRows,{key,direction:1});const desc=sortReceiptRegister(naturalRows,{key,direction:-1}); assert.deepEqual(asc.map(r=>r.row.id),key==="status"?["11","12"]:["12","11"],key);assert.deepEqual(desc.map(r=>r.row.id),key==="status"?["12","11"]:["11","12"],key);}
 assert.deepEqual(naturalRows.map(r=>r.row.id),["11","12"]);
 assert.equal(receiptRegisterFilter(rows,{query:"+91 1234567890",from:"",to:"",firm:"",group:"All receipts"}).length,1);
});
test("receipt print retains explicitly recorded invoice reference without inventing allocation",async()=>{
 const {receiptPrintData}=await import("../src/features/agri/receipt-print-model.ts");
 const d=receiptPrintData({id:"billing",amount:1000,mode:"Cash",againstInvoice:"RAB-001",status:"Paid"});
 assert.equal(d.invoiceReference,"RAB-001");assert.deepEqual(d.allocations,[]);assert.equal(d.snapshot,false);
});
