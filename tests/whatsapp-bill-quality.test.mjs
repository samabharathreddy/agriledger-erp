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
 assert.equal(bill.total,totalsOf(row).total);assert.equal(bill.due,dueOf(row));assert.equal(bill.previous,350);assert.equal(bill.previousPlusBill,bill.previous+bill.total);
 assert.equal(bill.returns,20);assert.equal(bill.breakdown.find(r=>r.label==="Discount").amount,-12);
 const msg=waMessage(bill,"Ledger Bill");assert.ok(msg.includes("QA/FPS-01"));assert.ok(msg.includes("QA Fertilizer & <Blend>"));assert.ok(msg.includes("*Current invoice balance: " + money(bill.due)+"*"));assert.ok(msg.includes("Previous balance at billing"));
 for(const fmt of ["Photo Bill","Tax Invoice PDF","Ledger Bill","Compact Receipt"]){const caption=waCaption(bill,fmt);assert.ok(caption.includes(row.no));assert.ok(caption.includes(money(bill.due)));}
 const legacy=buildWaBill({...row,previousBalance:undefined},store);assert.equal(legacy.previous,null);assert.match(waMessage(legacy,"Ledger Bill"),/Previous balance: Not recorded/);
});
test("All three image layouts are distinct, escaped, item complete, include return details and page count",()=>{
 const big={...row,lines:Array.from({length:27},(_,i)=>({...line,product:`QA product <${i+1}>&`}))};const b=buildWaBill(big,store);
 const all=["Photo Bill","Ledger Bill","Compact Receipt"].map(format=>waArtwork(b,format));
 assert.equal(new Set(all.map(p=>p[0].svg)).size,3);
 for(const pages of all){
  assert.ok(pages.length>1);const joined=pages.map(p=>p.svg).join("");
  for(let i=1;i<=27;i++)assert.ok(joined.includes(`QA product &lt;${i}&gt;&amp;`),i);
  for(const [i,p] of pages.entries()){assert.ok(p.svg.startsWith("<svg "));assert.ok(p.svg.includes("QA/FPS-01"));assert.ok(p.svg.includes(`Page ${i+1} of ${pages.length}`));assert.match(p.filename,/page-\d+-of-\d+\.png$/);assert.ok(p.height>500);assert.ok(p.svg.includes("Returns / credits"));}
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
 assert.equal(c.due,0);assert.equal(c.bankQr,"");assert.equal(c.bank.length,0);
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
