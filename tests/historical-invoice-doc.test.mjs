import test from "node:test";
import assert from "node:assert/strict";
import {registerHooks} from "node:module";
registerHooks({resolve(s,c,n){try{return n(s,c)}catch(e){if(s.startsWith(".")&&e.code==="ERR_MODULE_NOT_FOUND")return n(s+".ts",c);throw e}}});
const {historicalInvoiceDoc}=await import("../src/features/agri/historical-invoice-doc.ts");
test("Imported invoice actions print source copy, never an official new invoice or inferred receipt",()=>{
 const row={id:"old",no:"ODCMS1817",customer:"QA",sourceImport:true,sourceFirm:"ODCMS",sourceTotal:2640,sourceDue:2000,paid:640,sourceTax:0,sourceTaxable:2640,date:"2026-12-01",lines:[{product:"Test",qty:10,rate:264,gst:0,sourceTax:0,sourceAmount:2640}]};
 const store={receipts:[{id:"not-linked",customer:"QA",amount:640,againstInvoice:row.no,date:"2026-12-10"}]};
 const before=JSON.stringify({row,store});
 const doc=historicalInvoiceDoc(row,store);assert.equal(doc.sourceReferenceFirm,"ODCMS");assert.equal(doc.documentKind,"historical-source");assert.equal(doc.sourceInvoice,row);assert.match(doc.note,/not an issued tax invoice/);assert.match(doc.summary.find(([name])=>name==="Recorded pending")[1],/2,000/);
 const payments=historicalInvoiceDoc(row,store,"payment");assert.equal(payments.table.rows.length,0);assert.match(payments.summary[1][1],/640/);
 const challan=historicalInvoiceDoc(row,store,"challan");assert.match(challan.note,/Not a valid dispatch/);assert.deepEqual(challan.table.head,["Item","Quantity","Batch"]);
 assert.equal(JSON.stringify({row,store}),before);
});
test("Historical and new invoices use the same five real paper designs without leaking firm credentials or changing the source",async()=>{
 const {invoiceBatchPreview}=await import("../src/features/agri/invoice-pdf.ts");
 const {PRINT_DESIGNS}=await import("../src/features/agri/invoice-designs.ts");
 const row={id:"source",no:"OLD-100",customer:"Sample",sourceImport:true,sourceFirm:"ODCMS",sourceTotal:2800,sourceDue:2000,paid:800,sourceTax:0,sourceTaxable:2800,date:"2026-12-25",payMode:"Cash",lines:[{product:"DAP",qty:2,rate:1400,gst:0,sourceTax:0,sourceAmount:2800}]};
 const store={shop:[{id:"main",shopName:"OTHER SHOP",gstin:"OTHER GSTIN",accountNo:"OTHER ACCOUNT"}],settings:[],customers:[],receipts:[]};
 const before=JSON.stringify({row,store});
 for(const design of PRINT_DESIGNS)for(const paper of ["A4","A5"])for(const orientation of ["portrait","landscape"]){
   const result=await invoiceBatchPreview([row],store,paper,{design,orientation,demoBank:true});
   assert.ok(result);const svg=result.pages.join(" ");assert.match(svg,/OLD-100/);assert.match(svg,/ODCMS/);assert.match(svg,/DAP/);assert.match(svg,/2,800/);assert.match(svg,/2,000/);assert.match(svg,/800/);assert.match(svg,/Part-paid/);assert.doesNotMatch(svg,/OTHER SHOP|OTHER GSTIN|OTHER ACCOUNT|DEMO PAYMENT DETAILS|TAX INVOICE/);
   assert.equal(result.width>result.height,orientation==="landscape");
 }
 assert.equal(JSON.stringify({row,store}),before);
});
test("Source print shows previous, paid and current account due, and bank only for the exact source firm",async()=>{
 const {invoiceBatchPreview}=await import("../src/features/agri/invoice-pdf.ts");
 const source={id:"old-qa",no:"OLD-QA",customer:"QA",sourceImport:true,sourceFirm:"ODCMS",sourceTotal:800,sourceDue:600,paid:200,sourceTax:0,sourceTaxable:800,date:"2026-12-25",previousBalance:100,lines:[{product:"QA Seed",qty:2,rate:400,gst:0,sourceTax:0,sourceAmount:800}]};
 const st={shop:[{id:"wrong",shopName:"Wrong firm",accountNo:"WRONG ACCOUNT"},{id:"correct",shopName:"ODCMS",bankName:"Test Bank",accountNo:"EXACT ACCOUNT"}],customers:[{id:"f",sourceImport:true,name:"QA",balance:700}]};
 const p=await invoiceBatchPreview([source],st,"A5",{showBank:true,showBankQr:true});const svg=p.pages.join(" ");
 assert.match(svg,/Current bill amount/);assert.match(svg,/Previous balance at billing/);assert.match(svg,/Farmer account/);assert.match(svg,/EXACT ACCOUNT/);assert.doesNotMatch(svg,/WRONG ACCOUNT/);
});
