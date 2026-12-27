import test from "node:test";
import assert from "node:assert/strict";
import {registerHooks} from "node:module";
registerHooks({resolve(s,c,n){try{return n(s,c)}catch(e){if(s.startsWith(".")&&e.code==="ERR_MODULE_NOT_FOUND")return n(s+".ts",c);throw e}}});
const {rateCorrectionQuote,applyRateCorrection,reverseRateCorrection,verifiedRateLimit,rateCorrectionBlock}=await import("../src/features/agri/invoice-rate-correction.ts");
const {totalsOf,dueOf,linesOf,originalLinesOf,todayIso,hasActiveRateCorrections}=await import("../src/features/agri/format.ts");
const {ledgerBill,receiptPostingProblem}=await import("../src/features/agri/farmer-ledger-model.ts");
const {applyEffects,reversePostedReceipt}=await import("../src/features/agri/store.ts");
const {prepareSalesReturn}=await import("../src/features/agri/return-plan.ts");
const today=todayIso(), at=new Date().toISOString();
const invoice={id:"bill-1",no:"P-001",date:today,customer:"QA",firmId:"main",gstEnabled:false,status:"Credit",paid:0,interestIncluded:true,roundOffOn:false,lines:[{product:"Pest",batch:"B1",qty:2,rate:100,gst:0},{product:"Other",batch:"",qty:1,rate:50,gst:0}]};
const fixture=()=>({customers:[{id:"c1",name:"QA",firmId:"main",balance:250},{id:"c2",name:"QA",firmId:"other",balance:999}],products:[{id:"p1",name:"Pest",firmId:"main",mrp:150,stock:50},{id:"p2",name:"Other",firmId:"main",mrp:100,stock:3},{id:"p3",name:"Pest",firmId:"other",mrp:500,stock:3}],batches:[{id:"b1",product:"Pest",batchNo:"B1",firmId:"main",mrp:130,qty:50}],"sales-invoices":[structuredClone(invoice)],receipts:[],settlements:[]});
const req=(ext={})=>({id:"CR-QA-1",firmId:"main",invoiceId:invoice.id,lineIndex:0,revisedRate:120,expectedRate:100,expectedTotal:250,expectedHistory:0,reason:"Original entry mistake corrected",...ext});
const reverse=(ext={})=>({id:"REV-QA",firmId:"main",invoiceId:invoice.id,correctionId:"CR-QA-1",expectedTotal:290,expectedHistory:1,reason:"Correction recorded in error",...ext});
test("verified correction increases due by exact item delta; original invoice lines and inventory never change",()=>{
 const s=fixture(), input=req(),q=rateCorrectionQuote(s,input);
 assert.equal(q.problem,"");assert.equal(q.limit,130);assert.equal(q.before,250);assert.equal(q.after,290);assert.equal(q.delta,40);
 const next=applyRateCorrection(s,input,"QA",at);assert.notEqual(next,s);
 const b=next["sales-invoices"][0];assert.deepEqual(originalLinesOf(b),invoice.lines);assert.equal(linesOf(b)[0].rate,120);assert.equal(totalsOf(b).total,290);assert.equal(dueOf(b),290);assert.equal(ledgerBill(b).due,290);
 assert.equal(next.customers[0].balance,290);assert.equal(next.customers[1].balance,999);assert.equal(next.products,s.products);assert.equal(next.batches,s.batches);assert.equal(next.receipts,s.receipts);
 assert.equal(next["invoice-rate-corrections"][0].reason,input.reason);assert.equal(next["invoice-rate-corrections"][0].delta,40);
 assert.equal(applyRateCorrection(next,input,"QA",at),next);
});
test("decrease, multiple amendments, latest first reversal and preserved immutable note history",()=>{
 const s=fixture(),a=applyRateCorrection(s,req(),"QA",at);
 const b=applyRateCorrection(a,req({id:"CR-QA-2",lineIndex:1,revisedRate:40,expectedRate:50,expectedTotal:290,expectedHistory:1}),"QA",at);
 assert.equal(b.customers[0].balance,280);assert.equal(dueOf(b["sales-invoices"][0]),280);
 assert.equal(reverseRateCorrection(b,reverse({expectedTotal:280,expectedHistory:2}),"QA",at),b);
 const c=reverseRateCorrection(b,reverse({id:"REV2",correctionId:"CR-QA-2",expectedTotal:280,expectedHistory:2}),"QA",at);
 assert.equal(c.customers[0].balance,290);assert.equal(hasActiveRateCorrections(c["sales-invoices"][0]),true);
 const d=reverseRateCorrection(c,reverse({expectedHistory:2}),"QA",at);
 assert.equal(d.customers[0].balance,250);assert.equal(dueOf(d["sales-invoices"][0]),250);assert.equal(hasActiveRateCorrections(d["sales-invoices"][0]),false);assert.equal(d["invoice-rate-corrections"].length,4);
 assert.equal(d["sales-invoices"][0].rateCorrections.length,2);
});
test("rejects missing or wrong-firm, above batch cap, stale, GST, historical, old, partially paid and subsidised upward corrections",()=>{
 const s=fixture();
 for(const bad of [req({revisedRate:130.01}),req({expectedTotal:251}),req({expectedHistory:1}),req({expectedRate:99}),req({reason:" "}),req({firmId:"other"}),req({revisedRate:1.001}),req({revisedRate:-1})])assert.ok(rateCorrectionQuote(s,bad).problem);
 for(const patch of [{sourceImport:true},{gstEnabled:true},{date:"2025-01-01"},{paid:10},{advanceApplied:10},{interest:10},{returnedAmount:20}]){const t=fixture();Object.assign(t["sales-invoices"][0],patch);assert.ok(rateCorrectionQuote(t,req()).problem);}
 const missing=fixture();missing.batches=[];assert.equal(verifiedRateLimit(missing,invoice,0).limit,null);
 const subsidy=fixture();subsidy.products[0].subsidised=true;assert.match(rateCorrectionQuote(subsidy,req()).problem,/subsidised/);assert.equal(rateCorrectionQuote(subsidy,req({revisedRate:90})).problem,"");
 const urea=fixture();urea["sales-invoices"][0].lines[0].product="Urea 46% N";urea.products[0].name="Urea 46% N";urea.batches[0].product="Urea 46% N";
 assert.match(rateCorrectionQuote(urea,req()).problem,/urea/);
});
test("ordinary receipt uses corrected amount; reversal restores corrected due; active correction blocks unsafe returns",()=>{
 const s=applyRateCorrection(fixture(),req(),"QA",at);
 const r={id:"receipt-qa",no:"RC-1",date:today,customer:"QA",firmId:"main",amount:290,mode:"Cash",scopedBillIds:[invoice.id]};
 assert.equal(receiptPostingProblem(s,r),"");
 assert.match(receiptPostingProblem(s,{...r,amount:291}),/exceeds/);
 const after=applyEffects({...s,receipts:[r]},"receipts",r);
 assert.equal(after.customers[0].balance,0);assert.equal(dueOf(after["sales-invoices"][0]),0);assert.equal(after.receipts[0].postedAllocations[0].amount,290);
 assert.equal(reverseRateCorrection(after,reverse(),"QA",at),after);
 const restored=reversePostedReceipt(after,r.id);assert.equal(restored.customers[0].balance,290);assert.equal(dueOf(restored["sales-invoices"][0]),290);
 assert.match(prepareSalesReturn(s,{id:"rt",invoiceId:invoice.id,firmId:"main"}, {requireDetails:false,validateStock:false}).errors.invoiceNo,/rate correction/);
});
test("corrected invoice PDF and WhatsApp show revised amount and correction notice even with remarks off",async()=>{
 const {invoiceBatchPreview}=await import("../src/features/agri/invoice-pdf.ts");
 const {buildWaBill,waMessage}=await import("../src/features/agri/whatsapp-bill-model.ts");
 const s=applyRateCorrection({...fixture(),shop:[{id:"shop",shopName:"QA",firmId:"main"}]},req(),"QA",at),bill=s["sales-invoices"][0];
 const wa=buildWaBill(bill,s);
 assert.equal(wa.total,290);assert.equal(wa.details[0].rate,120);assert.match(wa.correctionNotice,/Original entry mistake/);assert.match(waMessage(wa),/Correction CR-QA-1/);
 for(const paper of ["A4","A5"]){
   const out=await invoiceBatchPreview([bill],s,paper,{showDescription:false,showBank:false,showBankQr:false});
   assert.ok(out,paper);
   const svg=out.pages.join("");
   assert.match(svg,/CORRECTED BILL OF SUPPLY/);
   assert.match(svg,/PRICE CORRECTION/);
   assert.match(svg,/CR-QA-1/);
 }
});
