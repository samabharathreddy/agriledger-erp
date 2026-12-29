import test from "node:test";
import assert from "node:assert/strict";
import {registerHooks} from "node:module";
registerHooks({resolve(s,c,n){try{return n(s,c)}catch(e){if(s.startsWith(".")&&e.code==="ERR_MODULE_NOT_FOUND")return n(s+".ts",c);throw e}}});
const {historicalInvoiceDoc}=await import("../src/features/agri/historical-invoice-doc.ts");
test("Imported invoice actions print source copy, never an official new invoice or inferred receipt",()=>{
 const row={id:"old",no:"ODCMS1817",customer:"QA",sourceImport:true,sourceFirm:"ODCMS",sourceTotal:2640,sourceDue:2000,paid:640,sourceTax:0,sourceTaxable:2640,date:"2026-12-01",lines:[{product:"Test",qty:10,rate:264,gst:0,sourceTax:0,sourceAmount:2640}]};
 const store={receipts:[{id:"not-linked",customer:"QA",amount:640,againstInvoice:row.no,date:"2026-12-10"}]};
 const before=JSON.stringify({row,store});
 const doc=historicalInvoiceDoc(row,store);assert.equal(doc.sourceReferenceFirm,"ODCMS");assert.equal(doc.documentKind,"historical-source");assert.equal(doc.sourceInvoice,row);assert.match(doc.note,/not an issued tax invoice/);assert.match(doc.summary.find(([name])=>name==="Balance")[1],/2,000/);
 const payments=historicalInvoiceDoc(row,store,"payment");assert.equal(payments.table.rows.length,0);assert.match(payments.summary[1][1],/640/);
 const challan=historicalInvoiceDoc(row,store,"challan");assert.match(challan.note,/Not a valid dispatch/);assert.deepEqual(challan.table.head,["#","Item / batch / lot","Company","Mfg. date","Exp. date","Qty"]);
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
 const source={id:"old-qa",no:"OLD-QA",customer:"QA",sourceImport:true,sourceFirm:"ODCMS",sourceTotal:800,sourceDue:600,paid:200,sourceTax:0,sourceTaxable:800,date:"2026-12-25",previousBalance:723456,sourcePreviousBillDue:100,lines:[{product:"QA Seed",qty:2,rate:400,gst:0,sourceTax:0,sourceAmount:800}]};
 const st={shop:[{id:"wrong",shopName:"Wrong firm",accountNo:"WRONG ACCOUNT"},{id:"correct",shopName:"ODCMS",bankName:"Test Bank",accountNo:"EXACT ACCOUNT"}],customers:[{id:"f",sourceImport:true,name:"QA",balance:723456}],"sales-invoices":[source,{...source,id:"sri",sourceFirm:"Sri",sourceTotal:722856,sourceDue:722856}]};
 const p=await invoiceBatchPreview([source],st,"A5",{showBank:true,showBankQr:true});const svg=p.pages.join(" ");
 assert.match(svg,/Bill Amount/);assert.match(svg,/Old Balance/);assert.match(svg,/Current Balance/);assert.match(svg,/Received/);assert.match(svg,/Balance/);assert.ok([...svg.matchAll(/<text[^>]*fill="([^"]+)"/g)].every(m=>m[1]==="#000"));assert.doesNotMatch(svg,/7,23,456|Farmer account/);assert.match(svg,/EXACT ACCOUNT/);assert.doesNotMatch(svg,/WRONG ACCOUNT/);
});

test("Cancelled imported bill prints original money, cancellation settlement and reason; no payment QR",async()=>{
 const {historicalCancelInput,applyHistoricalCancellation}=await import("../src/features/agri/historical-cancel.ts");
 const {invoicePdf,invoiceBatchPreview}=await import("../src/features/agri/invoice-pdf.ts");
 const b={id:"cancelled-qa",firmId:"main",sourceFirm:"ODCMS",sourceImport:true,no:"OLD-CANC-1",customer:"QA",sourceTotal:1000,sourceDue:600,paid:400,sourceTaxable:1000,sourceTax:0,date:"2026-12-01",status:"Partial",sourceStatus:"Partial",lines:[{product:"QA Seed",batch:"A",qty:2,rate:500,gst:0,sourceTax:0,sourceAmount:1000}]};
 const st={"sales-invoices":[b],shop:[{id:"odcms",shopName:"ODCMS",accountNo:"ODCMS ACCOUNT"}],customers:[{id:"f",sourceImport:true,name:"QA",balance:600}]};
 const req={...historicalCancelInput(b,"2026-12-28"),reason:"Wrong farmer test invoice",mode:"UPI refund",refundReference:"TEST-REF"};
 const cancelled=applyHistoricalCancellation(st,req,"QA","2026-12-28T11:00:00Z","2026-12-28"),row=cancelled["sales-invoices"][0];
 const doc=historicalInvoiceDoc(row,cancelled),history=historicalInvoiceDoc(row,cancelled,"payment");
 assert.match(doc.summary.find(([name])=>name==="Received / adjusted")[1],/400/);
 assert.match(doc.summary.find(([name])=>name==="Test refund recorded")[1],/400/);
 assert.match(doc.summary.find(([name])=>name==="Balance")[1],/0/);
 assert.match(doc.meta.find(([name])=>name==="Cancellation reason")[1],/Wrong farmer test invoice/);
 assert.match(history.summary.find(([name])=>name==="Recorded paid / settled")[1],/400/);
 const mark={width:1,height:1,hex:"FFD8FFD9"};
 for(const paper of ["A4","A5"]){
  const blob=invoicePdf(row,cancelled,undefined,paper,{qr:mark},{showBankQr:true});assert.ok(blob);
  const pdf=await blob.text();assert.match(pdf,/CANCELLED/);assert.match(pdf,/Settled before cancel/);assert.match(pdf,/Test refund recorded/);assert.match(pdf,/Balance removed/);assert.match(pdf,/Wrong farmer test invoice/);assert.doesNotMatch(pdf,/\/QR Do/);
  const preview=await invoiceBatchPreview([row],cancelled,paper,{showBankQr:true});assert.ok(preview);assert.match(preview.pages.join(" "),/Test refund recorded/);
 }
});

test("payment history distinguishes direct source payment, actual bank/cash, interest, noncash adjustment and reversed receipts",async()=>{
 const {historicalInvoicePaymentHistory}=await import("../src/features/agri/historical-invoice-doc.ts");
 const b={id:"b",no:"P1",sourceFirm:"Sri",firmId:"main",customer:"QA",sourceImport:true,sourceTotal:1000,sourceDue:900,paid:100,historicalPaymentApplied:200,date:"2026-11-01"};
 const r=(id,mode,amount,extra={})=>({id,no:id,date:"2026-12-01",customer:"QA",firmId:"main",mode,postedAllocations:[{invoiceId:b.id,sourceFirm:"Sri",amount}],...extra});
 const st={"vyapar-direct-payments":[{billId:"b",sourceFirm:"Sri",firmId:"main",date:b.date,amount:100,cash:100}],receipts:[r("bank","Bank transfer",100),r("cash","Cash",50,{postedInterestAllocations:[{invoiceId:"b",amount:10}]}),r("crop","Crop settlement",20),r("discount","Cash",0,{seasonDiscountAllocations:[{invoiceId:"b",sourceFirm:"Sri",amount:30,discount:30}]})],"receipt-reversals":[r("reversed","Cash",300,{status:"Reversed"})]};
 const history=historicalInvoicePaymentHistory(b,st),doc=historicalInvoiceDoc(b,st,"payment");
 assert.equal(history.find(r=>r.receipt==="Direct bill payment (source)").principal,100);
 assert.ok(doc.table.rows.some(r=>r[1].includes("REVERSED")));assert.match(doc.summary.find(([k])=>k==="Verified money allocated to principal")[1],/250/);assert.match(doc.summary.find(([k])=>k==="Interest paid / adjusted")[1],/10/);assert.match(doc.summary.find(([k])=>k==="Verified non-cash principal adjustment")[1],/50/);
});

test("Payment History action is absent before payment, visible after direct or exactly linked payment and retained after reversal",async()=>{
 const {invoiceHasPaymentHistory}=await import("../src/features/agri/historical-invoice-doc.ts");
 const bill={id:"new",no:"INV-1",customer:"QA",firmId:"f",lines:[{product:"Test",qty:1,rate:500,gst:0}],paid:0,status:"Credit"};
 const db={"sales-invoices":[bill],receipts:[]};
 assert.equal(invoiceHasPaymentHistory(db,bill),false);assert.equal(invoiceHasPaymentHistory(db,{...bill,paid:100}),true);
 const receipt={id:"r1",customer:"QA",firmId:"f",amount:100,postedAllocations:[{invoiceId:bill.id,amount:100}],status:"Saved"};
 assert.equal(invoiceHasPaymentHistory({...db,receipts:[receipt]},bill),true);
 assert.equal(invoiceHasPaymentHistory({...db,receipts:[{...receipt,firmId:"other"}]},bill),false);
 assert.equal(invoiceHasPaymentHistory({...db,"receipt-reversals":[{...receipt,status:"Reversed"}]},bill),true);
 const old={...bill,id:"import",sourceImport:true,sourceFirm:"ODCMS",sourceTotal:500,sourceDue:500,sourceTaxable:500,sourceTax:0};
 assert.equal(invoiceHasPaymentHistory({"sales-invoices":[old]},old),false);
 assert.equal(invoiceHasPaymentHistory({"sales-invoices":[old]},{...old,sourceDue:400,paid:100}),true);
 assert.equal(invoiceHasPaymentHistory({"sales-invoices":[old],receipts:[{...receipt,historicalTest:true,postedAllocations:[{invoiceId:old.id,sourceFirm:"Wrong",amount:100}]}]},old),false);
 assert.equal(invoiceHasPaymentHistory({"sales-invoices":[old],receipts:[{...receipt,historicalTest:true,postedAllocations:[{invoiceId:old.id,sourceFirm:"ODCMS",amount:100}]}]},old),true);
});
