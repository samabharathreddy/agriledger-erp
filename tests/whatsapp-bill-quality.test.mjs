import test from "node:test";
import assert from "node:assert/strict";
import {registerHooks} from "node:module";
registerHooks({resolve(specifier,context,next){try{return next(specifier,context)}catch(error){if(specifier.startsWith(".")&&error.code==="ERR_MODULE_NOT_FOUND"){return next(specifier+".ts",context)}throw error}}});

const {buildWaBill,normalizeWaPhone,waRecipient,waArtwork,waMessage,waCaption,waBillFilename,readWaFormat}=await import("../src/features/agri/whatsapp-bill-model.ts");
const {hasInvoiceReturn,matchesInvoiceStatus,countInvoiceStatus,invoiceReturnAmount}=await import("../src/features/agri/invoice-return-status.ts");
const {totalsOf,dueOf,money}=await import("../src/features/agri/format.ts");
const line={product:"QA Fertilizer & <Blend>",batch:"LOT-01",qty:2,rate:100,gst:5,unit:"bags",company:"QA Agro",expiry:"2027-03-01"};
const row={id:"bill-1",no:"QA/FPS-01",customer:"QA Farmer",phone:"9876500001",date:"2026-12-25",time:"09:02",previousBalance:350,status:"Partial",gstEnabled:true,lines:[line,{...line,product:"QA Seed",batch:"S1",qty:1}],discount:12,freight:7,interestIncluded:true,interest:4,roundOffOn:false,paid:100,returnedAmount:20,payMode:"Split (Cash 50 + UPI 50)"};
const store={shop:[{id:"shop",shopName:"QA Shop",gstin:"36ABCDE1234F1Z5",phone:"9888880000",gstAddress:"QA Market",bankName:"Dummy Bank",accountNo:"000",ifsc:"TEST0000"}],customers:[{id:"buyer",name:"QA Farmer",phone:"9876500009",village:"QA Village"}],settings:[{id:"cfg",printShowHsn:true,printShowGstin:true}],"sales-invoices":[row]};
test("WA recipient follows the selected invoice snapshot; rejects invalid or ambiguous phone",()=>{
 assert.equal(normalizeWaPhone("98765 00001"),"919876500001");assert.equal(normalizeWaPhone("+91 9876500001"),"919876500001");
 assert.equal(normalizeWaPhone("98765xxxxx"),"");assert.equal(normalizeWaPhone("1234"),"");assert.equal(normalizeWaPhone("abc9876500001"),"");
 assert.equal(waRecipient(row,store).phone,"919876500001");
 assert.equal(waRecipient({...row,phone:""},store).phone,"919876500009");
 assert.equal(waRecipient({...row,phone:""},{...store,customers:[...store.customers,{id:"duplicate",name:"QA Farmer",phone:"9876500008"}]}).phone,"");
 assert.equal(readWaFormat("bad input"),"Photo Bill");
});
test("All WhatsApp formats use stored invoice totals and return value with no fabricated prior balance",()=>{
 const bill=buildWaBill(row,store);
 assert.equal(bill.total,totalsOf(row).total);assert.equal(bill.due,dueOf(row));assert.equal(bill.previous,350);assert.equal(bill.previousPlusBill,bill.previous+bill.total);assert.equal(bill.totalDue,350+bill.due);
 assert.equal(bill.returns,20);assert.equal(bill.breakdown.find(r=>r.label==="Discount").amount,-12);
 const msg=waMessage(bill,"Ledger Bill");assert.ok(msg.includes("QA/FPS-01"));assert.ok(msg.includes("QA Fertilizer & <Blend>"));assert.ok(msg.includes("*Current invoice balance: " + money(bill.due)+"*"));assert.ok(msg.includes("Previous balance at billing"));
 for(const fmt of ["Photo Bill","Tax Invoice PDF","Ledger Bill","Compact Receipt"]){const caption=waCaption(bill,fmt);assert.ok(caption.includes(row.no));assert.ok(caption.includes(money(bill.due)));assert.ok(caption.includes("Current bill amount"));assert.ok(caption.includes("Previous balance at billing"));assert.ok(caption.includes("Total due: "+money(bill.totalDue)));}
 const legacy=buildWaBill({...row,previousBalance:undefined},store);assert.equal(legacy.previous,null);assert.equal(legacy.totalDue,null);assert.match(waMessage(legacy,"Ledger Bill"),/Previous balance: Not recorded/);
});
test("All three image layouts are distinct, escaped, item complete, include return details and page count",()=>{
 const big={...row,lines:Array.from({length:27},(_,i)=>({...line,product:`QA product <${i+1}>&`}))};const b=buildWaBill(big,store);
 const all=["Photo Bill","Ledger Bill","Compact Receipt"].map(format=>waArtwork(b,format));
 assert.equal(new Set(all.map(p=>p[0].svg)).size,3);
 for(const pages of all){
  assert.ok(pages.length>1);const joined=pages.map(p=>p.svg).join("");
  for(let i=1;i<=27;i++)assert.ok(joined.includes(`QA product &lt;${i}&gt;&amp;`),i);
  for(const [i,p] of pages.entries()){assert.ok(p.svg.startsWith("<svg "));assert.ok(p.svg.includes("QA/FPS-01"));assert.ok(p.svg.includes(`Page ${i+1} of ${pages.length}`));assert.match(p.filename,/page-\d+-of-\d+\.png$/);assert.ok(p.height>500);assert.ok(p.svg.includes("Returns / credits"));assert.ok(p.svg.includes("Current bill amount"));assert.ok(p.svg.includes("Previous balance at billing"));assert.ok(p.svg.includes("TOTAL DUE"));assert.ok(p.svg.includes(money(b.totalDue)));}
  assert.ok(!joined.includes("<Blend>"));
 }
 assert.equal(all[2][0].width,460);assert.match(waBillFilename(b,"Tax Invoice PDF"),/^QA-FPS-01-invoice\.pdf$/);
});
test("GST-disabled bill uses non-GST wording; cancelled/settled bill never carries payment bank/QR",()=>{
 const b=buildWaBill({...row,gstEnabled:false,lines:[{...line,gst:0}],status:"Credit"},store);
 assert.equal(b.gst,false);assert.equal(b.shopGstin,"");assert.equal(b.type,"Bill of supply");
 assert.ok(!waArtwork(b,"Photo Bill")[0].svg.includes("GSTIN"));assert.ok(!waMessage(b).includes("GST:"));
 const qr="data:image/png;base64,AAAA";
 const c=buildWaBill({...row,status:"Cancelled"},{...store,shop:[{...store.shop[0],bankQr:qr}]});
 assert.equal(c.due,0);assert.equal(c.totalDue,null);assert.equal(c.bankQr,"");assert.equal(c.bank.length,0);
 assert.ok(waMessage(c).includes("no payment due"));assert.ok(waArtwork(c,"Ledger Bill")[0].svg.includes("DO NOT PAY"));assert.ok(!waArtwork(c,"Ledger Bill")[0].svg.includes("BANK DETAILS"));
});
test("Returns tab counts distinct original invoices while paid/partial statuses remain intact",()=>{
 const paid={...row,id:"paid",no:"QA-2",returnedAmount:0,status:"Paid"};
 const credit={...row,id:"credit",no:"QA-3",returnedAmount:0,status:"Credit"};
 const cancelled={...row,id:"cancelled",no:"QA-4",returnedAmount:0,status:"Cancelled"};
 const unrelated={...row,id:"unrelated",no:"QA-3",customer:"Wrong Farmer",returnedAmount:0,status:"Partial"};
 const db={...store,"sales-invoices":[row,paid,credit,cancelled,unrelated],"sales-returns":[
   {id:"r1",invoiceId:paid.id,invoiceNo:paid.no,customer:paid.customer,lines:[line],status:"Adjusted"},
   {id:"r2",invoiceId:paid.id,invoiceNo:paid.no,customer:paid.customer,lines:[line],status:"Refunded"},
   {id:"r3",invoiceNo:credit.no,customer:credit.customer,lines:[line],status:"Cancelled"},
 ]};
 assert.equal(countInvoiceStatus(db["sales-invoices"],"Returns",db),2);
 assert.ok(hasInvoiceReturn(row,db));assert.ok(hasInvoiceReturn(paid,db));assert.ok(!hasInvoiceReturn(credit,db));assert.ok(!hasInvoiceReturn(unrelated,db));
 assert.ok(matchesInvoiceStatus(paid,"Paid",db));assert.ok(matchesInvoiceStatus(paid,"Returns",db));assert.ok(invoiceReturnAmount(paid,db)>0);
});

test("WA total includes only outstanding of current bill plus previous snapshot, even when bill is paid",()=>{
 const paid=buildWaBill({...row,paid:totalsOf(row).total,previousBalance:350,returnedAmount:0,status:"Paid"},store);
 assert.equal(paid.due,0);assert.equal(paid.totalDue,350);assert.equal(paid.status,"SETTLED");
 const zero=buildWaBill({...row,previousBalance:0},store);assert.equal(zero.totalDue,zero.due);
 for(const f of ["Photo Bill","Ledger Bill","Compact Receipt","Tax Invoice PDF","Message Only"]){assert.ok(waMessage(paid,f).includes("Total due: "+money(350)));assert.ok(waCaption(paid,f).includes("Total due: "+money(350)));}
 const legacy=buildWaBill({...row,previousBalance:""},store);assert.equal(legacy.totalDue,null);assert.ok(waMessage(legacy).includes("Total due: Not available"));
});

test("WhatsApp PDF includes the same known or unknown prior balance and total due on A4 and A5",async()=>{
 const {invoiceBatchPreview}=await import("../src/features/agri/invoice-pdf.ts");
 const {PRINT_DESIGNS}=await import("../src/features/agri/invoice-designs.ts");
 for(const paper of ["A4","A5"]){for(const design of PRINT_DESIGNS){
  const o=await invoiceBatchPreview([row],store,paper,{design,waBalanceSummary:true,showLedger:true,showReceived:true,showBalance:true});
  assert.ok(o);const svg=o.pages.join("");const pdf=await o.blob.text();
  for(const label of ["Current bill amount","Previous at billing","Current bill due","Total due (snapshot)"]){assert.ok(svg.includes(label),paper+" "+design+" "+label);assert.ok(pdf.includes(label.replace(/[()]/g,m=>"\\"+m))||pdf.includes(label),paper+" "+design+" PDF "+label);}
 }
 const missing=await invoiceBatchPreview([{...row,previousBalance:undefined}],store,paper,{waBalanceSummary:true,showLedger:true,showReceived:true,showBalance:true});
 assert.ok(missing.pages.join("").includes("Not available"));assert.ok(missing.pages.join("").includes("Not recorded"));
 const cancelled=await invoiceBatchPreview([{...row,status:"Cancelled"}],store,paper,{waBalanceSummary:true,showLedger:true,showReceived:true,showBalance:true,showBank:false,showBankQr:false});
 assert.ok(!cancelled.pages.join("").includes("Total due (snapshot)"));
 }
});

test("imported WhatsApp local review uses exact source firm, source amounts and settlement label, with no recipient or bank disclosure",()=>{
 const source={...row,sourceImport:true,sourceFirm:"ODCMS",sourceTotal:1000,sourceTaxable:990,sourceTax:0,sourceDue:300,paid:700,returnedAmount:0,payMode:"Cash",previousBalance:undefined,lines:[{product:"UREA",qty:2,rate:500,gst:0,sourceAmount:1000,sourceTax:0}]};
 const b=buildWaBill(source,store);assert.equal(b.shop,"ODCMS");assert.equal(b.phone,"");assert.equal(b.bankQr,"");assert.deepEqual(b.bank,[]);assert.equal(b.total,1000);assert.equal(b.due,300);assert.equal(b.moneyReceived,700);assert.equal(b.paymentMode,"");assert.equal(b.totalDue,null);assert.equal(b.type,"Imported bill - TEST PREVIEW");
 assert.ok(waMessage(b).includes("Recorded settled"));assert.ok(waCaption(b,"Photo Bill").includes("TEST PREVIEW"));assert.ok(!waMessage(b).includes("Round-off"));
 for(const layout of ["Photo Bill","Ledger Bill","Compact Receipt"]){const art=waArtwork(b,layout)[0].svg;assert.ok(art.includes("ODCMS"));assert.ok(art.includes("TEST PREVIEW"));assert.ok(art.includes("Recorded settled"));}
});

test("imported ODCMS invoice must not describe the combined farmer balance as this source firm's debt",()=>{
 const source={...row,sourceImport:true,historicalWorkingSale:true,sourceFirm:"ODCMS",sourceTotal:330,sourceTaxable:330,sourceTax:0,sourceDue:330,historicalPaymentApplied:330,paid:0,returnedAmount:0,previousBalance:484654,lines:[{product:"UREA",qty:1,rate:330,sourceAmount:330,sourceTax:0}]};
 const sri={...source,id:"sri",sourceFirm:"Sri",sourceTotal:484654,sourceDue:484654,historicalPaymentApplied:0};
 const snapshot={...store,customers:[{id:"party",name:source.customer,sourceImport:true,balance:484654}], "sales-invoices":[source,sri]};
 const b=buildWaBill(source,snapshot);assert.equal(b.previous,null);assert.equal(b.totalDue,null);assert.equal(b.sourceOpenDue,0);assert.doesNotMatch(waMessage(b),/4,84,654/);assert.match(waMessage(b),/Recorded unpaid bills now \(this firm\): ₹ 0/);
 const verified=buildWaBill({...source,sourcePreviousBillDue:0},snapshot);assert.equal(verified.totalDue,0);assert.equal(verified.previous,0);
});
