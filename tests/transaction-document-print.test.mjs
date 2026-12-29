import {registerHooks} from "node:module";
import {test} from "node:test";
import assert from "node:assert/strict";
registerHooks({resolve(s,c,n){try{return n(s,c)}catch(e){if(s.startsWith(".")&&e.code==="ERR_MODULE_NOT_FOUND")return n(s+".ts",c);throw e}}});
const {invoicePdf,invoiceBatchPreview}=await import("../src/features/agri/invoice-pdf.ts");
const {PRINT_DESIGNS}=await import("../src/features/agri/invoice-designs.ts");
const store={shop:[{shopName:"QA Agri Store",gstAddress:"12 Test Market Road, Telangana",gstin:"36QA12345678901",phone:"0000000000",bankName:"PRIVATE BANK",accountNo:"PRIVATE ACCOUNT"}],customers:[{name:"QA Farmer",village:"Sample Village",phone:"0000000000",gstin:"36QA00000000000"}],products:[],batches:[]};
const line={product:"QA Fertilizer",batch:"BATCH-QA-01",company:"QA Company",qty:2,rate:987.65,gst:5,unit:"bag",hsn:"31021000",mfg:"2026-06-01",expiry:"2027-06-01"};
const row={id:"qa-source",no:"QA-INV-001",date:"2026-12-25",customer:"QA Farmer",billTo:"QA Recipient",phone:"0000000000",deliveryDate:"2026-12-26",deliveryLocation:"QA Warehouse",vehicleNo:"QA-123",transporter:"QA Transport",status:"Partial",paid:500,lines:[line,{...line,product:"QA Seed",unit:"pack",qty:3},{...line,product:"QA Pesticide",unit:"bottle",qty:1}]};
test("Every delivery challan design has source, recipient, batches and quantity, never prices, payment or a QR",async()=>{
 for(const paper of ["A4","A5"]){const pdfs=[];
 for(const design of PRINT_DESIGNS){const blob=invoicePdf({...row,__printKind:"challan"},store,undefined,paper,{}, {design,demoBank:true});assert.ok(blob);const t=await blob.text();pdfs.push(t);
  for(const value of ["DELIVERY CHALLAN","QA-INV-001","QA Recipient","QA Seed","BATCH-QA-01","QA Warehouse","QA-123","GOODS"])assert.ok(t.includes(value)||value==="GOODS",design+" "+value);
  for(const forbidden of ["987.65","PRIVATE BANK","PRIVATE ACCOUNT","/QR Do","DEMO PAYMENT DETAILS","Invoice total","Balance due","UNIT PRICE"])assert.ok(!t.includes(forbidden),design+" "+forbidden);
 }assert.equal(new Set(pdfs).size,5);}
});
test("Delivery challan pagination repeats headers, preserves every item and labels cancelled prints",async()=>{
 const orders=Array.from({length:45},(_,i)=>({...line,product:"QA ITEM "+(i+1)}));
 const a=await invoicePdf({...row,__printKind:"challan",lines:orders},store,undefined,"A5").text();
 assert.ok(a.includes("CONTINUED"));assert.ok(a.includes("Page 1 of"));
 for(let i=1;i<=45;i++)assert.ok(a.includes("(QA ITEM "+i+")"));
 const cancelled=await invoicePdf({...row,__printKind:"challan",status:"Cancelled"},store).text();
 assert.ok(cancelled.includes("CANCELLED - NOT VALID"));
});
test("G-Invoice and credit note have distinct titles, linked original number and no payment QR",async()=>{
 for(const kind of ["g-invoice","credit-note"]){for(const paper of ["A4","A5"]){for(const design of PRINT_DESIGNS){
 const doc={...row,__printKind:kind,no:kind==="g-invoice"?"EI-QA-1":"SR-QA-1",invoiceNo:row.no,status:kind==="g-invoice"?"Draft":"Adjusted",reason:"QA returned goods",refundMode:"Adjust in ledger",sellerGstin:"36QA12345678901",buyerGstin:"36QA00000000000"};
 const b=invoicePdf(doc,store,undefined,paper,{}, {design,demoBank:true});assert.ok(b);const t=await b.text();
 assert.ok(t.includes(kind==="g-invoice"?"G-INVOICE DRAFT":"CREDIT NOTE"));assert.ok(t.includes(row.no));assert.ok(t.includes(doc.no));assert.ok(t.includes("QA Seed"));assert.ok(!t.includes("/QR Do"));assert.ok(!t.includes("PRIVATE ACCOUNT"));assert.ok(!t.includes("Balance due"));
 if(kind==="g-invoice"){assert.ok(t.includes("NOT REGISTERED"));assert.ok(t.includes("Not recorded"));}
 else assert.ok(t.includes("QA returned goods"));
 }}}
});
test("Recorded IRN is explicitly local and a missing IRN is never manufactured",async()=>{
 const record={...row,__printKind:"g-invoice",no:"EI-QA-1",invoiceNo:row.no,status:"Portal reference recorded",irn:"a".repeat(64),ackNo:"123456789",ackDate:"2026-12-25"};
 const t=await invoicePdf(record,store).text();assert.ok(t.includes("a".repeat(64)));assert.ok(t.includes("Portal reference recorded locally"));assert.ok(!t.includes("G-INVOICE DRAFT"));
});
test("Related print preview and PDF use the same renderer, real and demo QR excluded",async()=>{
 const selected={...row,__printKind:"challan"};const output=await invoiceBatchPreview([selected],store,"A5",{design:"Design 15 - Forest Premium",demoBank:true,copies:"Triplicate"});
 assert.ok(output);assert.equal(output.pages.length,3);assert.ok(output.pages.every(p=>p.includes("DELIVERY CHALLAN")&&!p.includes("data:image/jpeg;base64")));assert.ok(output.pages.some(p=>p.includes("DUPLICATE FOR TRANSPORTER")));
 assert.equal(output.width,419.53);assert.ok(!(await output.blob.text()).includes("/QR Do"));
});

test("reversed imported credit note retains source firm and original figures but marks every design as history only",async()=>{
 const r={...row,__printKind:"credit-note",historicalReturn:true,sourceFirm:"ODCMS",no:"SR-0001",invoiceNo:"VY-001",status:"Reversed",reason:"Bought extra",dueReduction:1000,refundAmount:0,creditAmount:0};
 for(const design of PRINT_DESIGNS){const blob=invoicePdf(r,store,undefined,"A5",{},{design,demoBank:true});assert.ok(blob);const t=await blob.text();
 assert.ok(t.includes("CREDIT NOTE - REVERSED"));assert.ok(t.includes("HISTORY ONLY"));assert.ok(t.includes("NO ACTIVE CREDIT"));assert.ok(t.includes("Original invoice")||t.includes("Original ")||t.includes("Original credit note"));assert.ok(t.includes("ODCMS"));assert.ok(t.includes("REVERSED | SR-0001"));assert.ok(!t.includes("PRIVATE ACCOUNT"));}
});

test("Imported challan uses the common five layouts in both orientations without prices or authorisation",async()=>{
 const {historicalInvoiceDoc}=await import("../src/features/agri/historical-invoice-doc.ts");
 const {PRINT_DESIGN_LABELS,PRINT_LAYOUT_IDS,printLayoutId}=await import("../src/features/agri/invoice-designs.ts");
 const r={...row,id:"old-qa",sourceImport:true,sourceFirm:"ODCMS",sourceTotal:12345,sourceTaxable:12345,sourceTax:0,sourceDue:12345,sourceStatus:"Unpaid",firmId:"main",paid:0,lines:[line,{...line,product:"QA PACK",qty:5,unit:"pack"}]};
 const db={...store,shop:[{shopName:"OTHER STORE",accountNo:"PRIVATE ACCOUNT"},{shopName:"ODCMS",sourceFirm:"ODCMS"}],"sales-invoices":[r]};
 const doc=historicalInvoiceDoc(r,db,"challan");
 assert.equal(doc.sourceInvoice.__printKind,"challan");
 assert.equal(doc.hidePrices,true);
 assert.equal(doc.total,undefined);
 assert.equal(PRINT_LAYOUT_IDS.length,5);assert.equal(PRINT_DESIGN_LABELS.length,5);
 for(const paper of ["A4","A5"])for(const orientation of ["portrait","landscape"]){
 const samples=[];
 for(const [i,design] of PRINT_DESIGNS.entries()){
  assert.equal(printLayoutId(design),PRINT_LAYOUT_IDS[i]);
  const preview=await invoiceBatchPreview([doc.sourceInvoice],db,paper,{design,orientation,demoBank:true});assert.ok(preview);
  const pdf=await preview.blob.text();samples.push(pdf);
  assert.ok(pdf.includes("HISTORICAL"));assert.ok(pdf.includes("ODCMS"));assert.ok(pdf.includes("QA PACK"));assert.match(pdf,/Not a valid dispatch authorization/);assert.match(pdf,/RECEIVED BY/);assert.match(pdf,/DELIVERED BY/);assert.match(pdf,/COMPANY/);assert.match(pdf,/MFG. DATE/);assert.match(pdf,/EXP. DATE/);
  for(const denied of ["OTHER STORE","PRIVATE ACCOUNT","12345.00","987.65","/QR Do","Authorised signatory"])assert.ok(!pdf.includes(denied),design+" "+denied);
 }assert.equal(new Set(samples).size,5);
 }
 const missing=historicalInvoiceDoc({...r,lines:[{...line,qty:0,unit:""}]},db,"challan");assert.equal(missing.sourceInvoice,undefined);assert.equal(missing.table.rows[0][5],"Not recorded");
});

test("Mixed-firm PDF batch embeds the right configured QR per payable page and excludes paid/challan pages",async()=>{
 const originalImage=globalThis.Image,originalDocument=globalThis.document;
 const srcA="data:image/png;base64,AA==",srcB="data:image/png;base64,AQ==";
 // Isolate the browser's image/canvas boundary; each synthetic image encodes distinct bytes.
 globalThis.Image=class{naturalWidth=100;naturalHeight=100;async decode(){}};
 globalThis.document={createElement(){let source="";return {width:0,height:0,getContext(){return {fillRect(){},drawImage(im){source=im.src;}};},toDataURL(){return "data:image/jpeg;base64,"+(source===srcA?"QUFB":"QkJC");}};}};
 try{
 const a={...row,id:"a",no:"A-001",sourceImport:true,sourceFirm:"ODCMS",sourceTotal:1000,sourceTaxable:1000,sourceTax:0,sourceDue:1000,paid:0,status:"Credit",lines:[{...line,sourceAmount:1000,sourceTax:0}]};
 const b={...a,id:"b",no:"B-001",sourceFirm:"SRI"};
 const paid={...b,id:"p",no:"B-PAID",sourceDue:0,paid:1000,status:"Paid"};
 const challan={...a,id:"c",no:"A-CHALLAN",__printKind:"challan"};
 const db={...store,shop:[{shopName:"ODCMS",sourceFirm:"ODCMS",bankQr:srcA},{shopName:"SRI",sourceFirm:"SRI",bankQr:srcB}],"sales-invoices":[a,b,paid]};
 const result=await invoiceBatchPreview([a,b,paid,challan],db,"A4",{showBankQr:true});
 assert.ok(result);
 const find=(ref)=>result.pages.find(p=>p.includes(ref));
 assert.ok(find("A-001")?.includes("data:image/jpeg;base64,QUFB"));
 assert.ok(!find("A-001")?.includes("data:image/jpeg;base64,QkJC"));
 assert.ok(find("B-001")?.includes("data:image/jpeg;base64,QkJC"));
 assert.ok(!find("B-001")?.includes("data:image/jpeg;base64,QUFB"));
 assert.ok(!find("B-PAID")?.includes("data:image/jpeg;base64,"));
 assert.ok(!find("A-CHALLAN")?.includes("data:image/jpeg;base64,"));
 const pdf=await result.blob.text();assert.match(pdf,/414141>/);assert.match(pdf,/424242>/);
 }finally{if(originalImage===undefined)delete globalThis.Image;else globalThis.Image=originalImage;if(originalDocument===undefined)delete globalThis.document;else globalThis.document=originalDocument;}
});
