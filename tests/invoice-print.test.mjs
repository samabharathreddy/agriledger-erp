import {registerHooks} from "node:module";
import {test} from "node:test";
import assert from "node:assert/strict";
registerHooks({resolve(s,c,n){try{return n(s,c)}catch(e){if(s.startsWith(".")&&e.code==="ERR_MODULE_NOT_FOUND")return n(s+".ts",c);throw e}}});
const {invoicePdf}=await import("../src/features/agri/invoice-pdf.ts");
const shop={shopName:"QA Agro",gstLegalName:"QA Agro Legal",gstAddress:"GST Registered: 12 Market Road, Warangal 506001",address:"Other store address",town:"Hanamkonda",district:"Warangal",state:"Telangana",pin:"506001",gstin:"36QA12345678901",phone:"9000000000",fertilizerLicence:"QA-F-1",terms:"QA test terms."};
const store={shop:[shop],customers:[{id:"c",name:"QA Farmer",village:"QA Village"}],products:[]};
const item={product:"QA Fertilizer",batch:"QA-BATCH-1",company:"QA Company",qty:2,rate:500,gst:5,unit:"bag",hsn:"31021000",mfg:"2026-06-01",expiry:"2027-06-01"};
const row={id:"qa",no:"RAB2627-FPS-0001",date:"2026-12-25",customer:"QA Farmer",saleType:"Retail",placeOfSupply:"Telangana",status:"Partial",paid:400,previousBalance:0,payMode:"Split (Cash 200 + UPI 200 + Credit 650)",lines:[item],notes:"QA ONLY"};
const pdfText=async r=>{const blob=invoicePdf(r,store);assert.ok(blob);return await blob.text();};
test("A4 invoice has full GST identity and fits normal bill on one page",async()=>{const pdf=await pdfText(row);assert.match(pdf,/MediaBox \[0 0 595\.28 841\.89\]/);assert.match(pdf,/\/Count 1 >>/);assert.ok(pdf.includes("QA Agro"));assert.ok(pdf.includes("GSTIN: 36QA12345678901"));assert.ok(pdf.includes("12 Market Road"));assert.ok(pdf.includes("QA Agro Legal"));assert.ok(!pdf.includes("Other store address"));assert.ok(pdf.includes("QA-F-1"));assert.ok(pdf.includes("31021000"));assert.ok(pdf.includes("Page 1 of 1"));});
test("Multi-page invoice repeats header and retains every product",async()=>{const pdf=await pdfText({...row,lines:Array.from({length:25},(_,i)=>({...item,product:"QA Product "+(i+1)}))});assert.ok(!pdf.includes("/Count 1 >>"));for(let i=1;i<=25;i++)assert.ok(pdf.includes("(QA Product "+i+")"));assert.ok(pdf.includes("CONTINUED"));assert.ok(pdf.includes("Total outstanding"));});
test("Cancelled invoice shows no payable balance",async()=>{const pdf=await pdfText({...row,status:"Cancelled"});assert.ok(pdf.includes("CANCELLED - NOT DUE"));assert.ok(pdf.includes("NOT DUE"));});
test("Triplicate renders three independent labelled copies",async()=>{const pdf=await pdfText({...row,copies:"Triplicate"});assert.ok(pdf.includes("/Count 3 >>"));assert.ok(pdf.includes("ORIGINAL FOR RECIPIENT"));assert.ok(pdf.includes("DUPLICATE FOR TRANSPORTER"));assert.ok(pdf.includes("TRIPLICATE FOR SUPPLIER"));});
test("Unicode text chooses the browser print path rather than corrupting glyphs",()=>{assert.equal(invoicePdf({...row,customer:"పరీక్ష రైతు"},store),null);});

const a5Store={...store,shop:[{...shop,invoiceSize:"A5",email:"qa@example.com",insecticideLicence:"QA-P-1",seedLicence:"QA-S-1"}]};
const a5Text=async r=>{const blob=invoicePdf(r,a5Store);assert.ok(blob);return await blob.text();};
test("Native A5 default respects shop print size and fits routine three-item invoice",async()=>{const pdf=await a5Text({...row,lines:[item,{...item,product:"QA Seed",batch:"QA-SEED-1"},{...item,product:"QA Pesticide",batch:"QA-PEST-1"}]});assert.match(pdf,/MediaBox \[0 0 419\.53 595\.28\]/);assert.match(pdf,/\/Count 1 >>/);assert.ok(pdf.includes("QA Agro Legal"));assert.ok(pdf.includes("QA-F-1"));assert.ok(pdf.includes("QA-P-1"));assert.ok(pdf.includes("QA-S-1"));assert.ok(pdf.includes("QA Seed"));assert.ok(pdf.includes("QA Pesticide"));assert.ok(pdf.includes("Balance due"));});
test("A5 repeats the table header for a long bill without losing product rows",async()=>{const pdf=await a5Text({...row,lines:Array.from({length:25},(_,i)=>({...item,product:"QA Product "+(i+1)}))});assert.ok(!pdf.includes("/Count 1 >>"));for(let i=1;i<=25;i++)assert.ok(pdf.includes("(QA Product "+i+")"));assert.ok(pdf.includes("CONTINUED"));assert.ok(pdf.includes("Page 1 of"));});
test("Settings paper override preserves A4 and A5 copies and cancelled status",async()=>{const a4=await (invoicePdf(row,{...a5Store,settings:[{id:"settings",printPaperSize:"A4"}]})).text();assert.match(a4,/MediaBox \[0 0 595\.28 841\.89\]/);const pdf=await a5Text({...row,status:"Cancelled",copies:"Triplicate"});assert.match(pdf,/\/Count 3 >>/);assert.ok(pdf.includes("CANCELLED - NOT DUE"));assert.ok(pdf.includes("DUPLICATE FOR TRANSPORTER"));assert.ok(pdf.includes("TRIPLICATE FOR SUPPLIER"));});

test("A5 PDF includes configured logo, bank QR and signature resources, but suppresses QR on cancellations",async()=>{const mark={width:1,height:1,hex:"FFD8FFD9"};const pdf=await invoicePdf(row,a5Store,mark,"A5",{qr:mark,signature:mark}).text();assert.match(pdf,/\/Logo \d+ 0 R/);assert.match(pdf,/\/QR \d+ 0 R/);assert.match(pdf,/\/Signature \d+ 0 R/);const cancelled=await invoicePdf({...row,status:"Cancelled"},a5Store,mark,"A5",{qr:mark,signature:mark}).text();assert.ok(!cancelled.includes("/QR Do"));});

test("All five invoice designs generate distinct A5 PDFs containing the same data",async()=>{
 const {PRINT_DESIGNS}=await import("../src/features/agri/invoice-designs.ts");
 assert.equal(PRINT_DESIGNS.length,5);
 const pdfs=await Promise.all(PRINT_DESIGNS.map(design=>invoicePdf(row,a5Store,undefined,"A5",{}, {design}).text()));
 assert.equal(new Set(pdfs).size,5);
 for(const pdf of pdfs){assert.match(pdf,/MediaBox \[0 0 419\.53 595\.28\]/);assert.match(pdf,/\/Count 1 >>/);assert.ok(pdf.includes(row.no));assert.ok(pdf.includes(item.product));}
});
test("Batch PDF has each selected invoice and the selected design",async()=>{
 const {invoiceBatchPdf}=await import("../src/features/agri/invoice-pdf.ts");
 const blob=await invoiceBatchPdf([row,{...row,no:"QA-SECOND"}],a5Store,"A5",{design:"Design 6 - Navy Premium"});
 assert.ok(blob);const pdf=await blob.text();
 assert.match(pdf,/\/Count 2 >>/);assert.ok(pdf.includes(row.no));assert.ok(pdf.includes("QA-SECOND"));
});
test("Print options hide optional header and footer, while retaining invoice details",async()=>{
 const mark={width:1,height:1,hex:"FFD8FFD9"};
 const pdf=await invoicePdf(row,a5Store,mark,"A5",{qr:mark,signature:mark},{showLogo:false,showBankQr:false,showSignature:false,showTerms:false,showAddress:false,showPhone:false,showEmail:false,showLicences:false}).text();
 for(const value of ["QA test terms","12 Market Road","9000000000","qa@example.com","QA-F-1","/Logo Do","/QR Do","/Signature Do"])assert.ok(!pdf.includes(value),value);
 assert.ok(pdf.includes(row.no));assert.ok(pdf.includes(item.product));
});

test("Print copy and detail controls remain consistent in the shared renderer",async()=>{
 const blob=invoicePdf(row,a5Store,undefined,"A5",{}, {copies:"Triplicate",showGstin:false,showHsn:false,showTaxBreakdown:false,showReceived:false,showBalance:false,showPaymentMode:false,showDescription:false,showPageNumbers:false,signatureText:"QA Signature"});
 assert.ok(blob); const pdf=await blob.text(); assert.match(pdf,/\/Count 3 >>/);assert.ok(pdf.includes("QA Signature"));
 for(const value of ["GSTIN: 36QA12345678901","HSN 31021000","GST BREAKDOWN","(Received)","(Balance due)","PAYMENT AT BILLING","QA ONLY","Page 1 of"])assert.ok(!pdf.includes(value),value);
 assert.ok(pdf.includes(row.no));assert.ok(pdf.includes(item.product));
});

test("Regular printing supports true A4 and A5 landscape page dimensions",async()=>{
 for(const [paper,dimensions] of [["A4","841.89 595.28"],["A5","595.28 419.53"]]){
  const blob=invoicePdf(row,store,undefined,paper,{}, {orientation:"landscape",design:"Design 8 - GST Statement"});
  assert.ok(blob);const pdf=await blob.text();assert.ok(pdf.includes("/MediaBox [0 0 "+dimensions+"]"));assert.ok(pdf.includes(row.no));assert.ok(pdf.includes(item.product));
 }
});
test("All five designs generate A4 PDFs with unchanged item and invoice numbers",async()=>{
 const {PRINT_DESIGNS}=await import("../src/features/agri/invoice-designs.ts");
 const texts=await Promise.all(PRINT_DESIGNS.map(design=>invoicePdf(row,store,undefined,"A4",{}, {design}).text()));
 assert.equal(new Set(texts).size,5);for(const pdf of texts){assert.match(pdf,/MediaBox \[0 0 595\.28 841\.89\]/);assert.ok(pdf.includes(row.no));assert.ok(pdf.includes(item.product));}
});

test("Non-GST farmer bill prints as bill of supply without GST breakdown",async()=>{
 const nonGst={...row,gstEnabled:false,lines:[{...item,gst:0}]};
 const pdf=await invoicePdf(nonGst,{...store,settings:[{gstEnabled:false,printShowGstin:false}]}).text();
 assert.ok(pdf.includes("BILL OF SUPPLY"));assert.ok(!pdf.includes("GST BREAKDOWN"));assert.ok(!pdf.includes("PRODUCT / BATCH / GST"));assert.ok(!pdf.includes("GSTIN: 36QA12345678901"));assert.ok(pdf.includes(row.no));
});

test("Native PDF preview and download share page data and dimensions without a browser PDF plugin",async()=>{
 const {invoiceBatchPreview,invoiceBatchPdf}=await import("../src/features/agri/invoice-pdf.ts");
 const options={design:"Design 15 - Forest Premium",copies:"Triplicate"};
 const rendered=await invoiceBatchPreview([row],a5Store,"A5",options);
 assert.ok(rendered); assert.equal(rendered.pages.length,3);assert.equal(rendered.width,419.53);assert.equal(rendered.height,595.28);
 for(const svg of rendered.pages){assert.match(svg,/^<svg /);assert.ok(svg.includes(row.no));assert.ok(svg.includes(item.product));assert.ok(svg.includes("QA Agro Legal"));}
 const direct=await invoiceBatchPdf([row],a5Store,"A5",options);
 assert.deepEqual(new Uint8Array(await direct.arrayBuffer()),new Uint8Array(await rendered.blob.arrayBuffer()));
});

test("All five designs render non-payable demo bank details and QR on both A4 and A5",async()=>{
 const {PRINT_DESIGNS}=await import("../src/features/agri/invoice-designs.ts");
 const sample={...row,lines:[item,{...item,product:"QA Seed"},{...item,product:"QA Pesticide"}]};
 for(const paper of ["A4","A5"]){for(const design of PRINT_DESIGNS){
  const blob=invoicePdf(sample,a5Store,undefined,paper,{}, {design,demoBank:true});
  assert.ok(blob);const pdf=await blob.text();
  assert.ok(pdf.includes("DEMO PAYMENT DETAILS - DO NOT PAY"),design);assert.ok(pdf.includes("Demo Bank"),design);assert.ok(pdf.includes("000000000000"),design);
  assert.ok(pdf.includes("/QR Do"),design);assert.ok(pdf.includes(row.no));assert.ok(pdf.includes("QA Seed"));
 }}
});
test("Demo bank is preview-only, does not expose real details or QR when cancelled",async()=>{
 const {invoiceBatchPreview}=await import("../src/features/agri/invoice-pdf.ts");
 const actualStore={...store,shop:[{...shop,bankName:"Real bank name",accountNo:"REAL ACCOUNT"}]};
 const shown=await invoiceBatchPreview([row],actualStore,"A5",{demoBank:true});
 assert.ok(shown);const pdf=await shown.blob.text();
 assert.ok(pdf.includes("DEMO PAYMENT DETAILS - DO NOT PAY"));assert.ok(!pdf.includes("REAL ACCOUNT"));assert.ok(shown.pages[0].includes("data:image/jpeg;base64,"));
 const normal=await invoiceBatchPreview([row],actualStore,"A5",{});assert.ok(normal);assert.ok((await normal.blob.text()).includes("REAL ACCOUNT"));assert.ok(!(await normal.blob.text()).includes("DEMO PAYMENT DETAILS"));
 const cancelled=await invoiceBatchPreview([{...row,status:"Cancelled"}],actualStore,"A5",{demoBank:true});assert.ok(cancelled);assert.ok(!(await cancelled.blob.text()).includes("/QR Do"));
 assert.equal(actualStore.shop[0].accountNo,"REAL ACCOUNT");
});

test("Five layouts preserve all line items in both paper orientations, and vary structure rather than only ink",async()=>{
 const {invoiceBatchPreview}=await import("../src/features/agri/invoice-pdf.ts");
 const {PRINT_DESIGNS}=await import("../src/features/agri/invoice-designs.ts");
 const many={...row,lines:Array.from({length:12},(_,i)=>({...item,product:"QA Unique Item "+(i+1)}))};
 for(const paper of ["A4","A5"])for(const orientation of ["portrait","landscape"]){
   const views=await Promise.all(PRINT_DESIGNS.map(design=>invoiceBatchPreview([many],store,paper,{design,orientation})));
   for(const view of views){assert.ok(view);const svg=view.pages.join(" ");for(let i=1;i<=12;i++)assert.ok(svg.includes("QA Unique Item "+i+"</text>"),"Item "+i);assert.equal(view.width>view.height,orientation==="landscape");}
   const [classic,letterhead,voucher,ledger,cards]=views.map(v=>v.pages[0]);
   assert.ok(letterhead.indexOf("QA Agro Legal")<letterhead.indexOf("TAX INVOICE"));
   assert.ok(voucher.indexOf("TAX INVOICE")<voucher.indexOf("QA Agro Legal"));
   assert.ok(ledger.includes(">SELLER</text>"));
   assert.ok(cards.indexOf(">BILL TO</text>")<cards.indexOf(">INVOICE DETAILS</text>"));
   assert.notEqual(classic,letterhead);
 }
});
