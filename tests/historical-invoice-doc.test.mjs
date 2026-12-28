import test from "node:test";
import assert from "node:assert/strict";
import {registerHooks} from "node:module";
registerHooks({resolve(s,c,n){try{return n(s,c)}catch(e){if(s.startsWith(".")&&e.code==="ERR_MODULE_NOT_FOUND")return n(s+".ts",c);throw e}}});
const {historicalInvoiceDoc}=await import("../src/features/agri/historical-invoice-doc.ts");
test("Imported invoice actions print source copy, never an official new invoice or inferred receipt",()=>{
 const row={id:"old",no:"ODCMS1817",customer:"QA",sourceImport:true,sourceFirm:"ODCMS",sourceTotal:2640,sourceDue:2000,paid:640,sourceTax:0,sourceTaxable:2640,date:"2026-12-01",lines:[{product:"Test",qty:10,rate:264,gst:0,sourceTax:0,sourceAmount:2640}]};
 const store={receipts:[{id:"not-linked",customer:"QA",amount:640,againstInvoice:row.no,date:"2026-12-10"}]};
 const before=JSON.stringify({row,store});
 const doc=historicalInvoiceDoc(row,store);assert.equal(doc.sourceReferenceFirm,"ODCMS");assert.equal(doc.documentKind,"historical-source");assert.equal(doc.sourceInvoice,undefined);assert.match(doc.note,/not an issued tax invoice/);assert.match(doc.summary.find(([name])=>name==="Recorded pending")[1],/2,000/);
 const payments=historicalInvoiceDoc(row,store,"payment");assert.equal(payments.table.rows.length,0);assert.match(payments.summary[1][1],/640/);
 const challan=historicalInvoiceDoc(row,store,"challan");assert.match(challan.note,/Not a valid dispatch/);assert.deepEqual(challan.table.head,["Item","Quantity","Batch"]);
 assert.equal(JSON.stringify({row,store}),before);
});
