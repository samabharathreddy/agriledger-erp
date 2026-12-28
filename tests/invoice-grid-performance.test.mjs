import test from "node:test";
import assert from "node:assert/strict";
import {registerHooks} from "node:module";
registerHooks({resolve(s,c,n){try{return n(s,c)}catch(e){if(s.startsWith(".")&&e.code==="ERR_MODULE_NOT_FOUND")return n(s+".ts",c);throw e}}});
const {invoiceModeReceiptIndex,receivedByMode}=await import("../src/features/agri/invoice-grid-utils.ts");
test("Indexed invoice mode totals are identical to original full receipt scans",()=>{
 const rows=Array.from({length:150},(_,i)=>({id:"i"+i,no:"I"+(i%50),customer:"Farmer "+(i%3),firmId:i%2?"main":"other",date:"2026-12-01",paid:100,payMode:"Cash",lines:[{qty:1,rate:100,gst:0}],...(i%5===0?{payMode:"Split",payments:{cash:40,upi:60}}:{})}));
 const receipts=rows.flatMap((r,i)=>[
  {id:"r"+i,no:"R"+i,againstInvoice:r.no,customer:r.customer,firmId:r.firmId,date:"2026-12-02",amount:30,mode:"UPI",postedAllocations:[{invoiceId:r.id,amount:30}]},
  {id:"s"+i,no:"R"+i,customer:r.customer,firmId:r.firmId,date:"2026-12-02",againstInvoice:r.no,amount:10,mode:i%5===0?"Split":"Cash"},
  {id:"v"+i,no:"Z"+i,againstInvoice:r.no,customer:r.customer,firmId:r.firmId,date:"2026-12-02",amount:100,mode:"Bank transfer",status:"Reversed"}
 ]);
 const index=invoiceModeReceiptIndex(receipts);
 for(const row of rows)for(const mode of ["Cash","UPI","Bank transfer"])assert.equal(receivedByMode(row,index(row),mode),receivedByMode(row,receipts,mode));
});
test("17,000 invoices match only their own receipt candidates",()=>{
 const count=17000,rows=Array.from({length:count},(_,i)=>({id:"bill"+i,no:"INV-"+i,customer:"Farmer"+(i%100),firmId:"main",paid:100,payMode:"Cash",lines:[{qty:1,rate:100,gst:0}]}));
 const receipts=rows.map((r,i)=>({id:"r"+i,no:"R"+i,customer:r.customer,firmId:"main",date:"2026-12-15",againstInvoice:r.no,amount:100,mode:"Cash",postedAllocations:[{invoiceId:r.id,amount:100}]}));
 const start=performance.now(),index=invoiceModeReceiptIndex(receipts);
 let sum=0;for(const r of rows){assert.equal(index(r).length,1);sum+=receivedByMode(r,index(r),"Cash");}
 assert.equal(sum,1700000);console.log("Indexed 17,000 bills in",Math.round(performance.now()-start),"ms");
});

test("invoice search handles normalized numbers, every item and normalized farmer phone without relying on source cash label",async()=>{
 const {invoiceSearchMatches}=await import("../src/features/agri/invoice-grid-utils.ts");
 const r={id:"qa",no:"RAB-26-27-F-0059",customer:"QA Farmer",sourceImport:true,sourceFirm:"ODCMS",sourcePaymentType:"Cash",payMode:"Cash",status:"Credit",lines:[{product:"A",qty:1,rate:1,gst:0},{product:"B",qty:1,rate:1,gst:0},{product:"Third product",batch:"THIRD-1",qty:1,rate:1,gst:0}]};
 assert(invoiceSearchMatches(r,"Rab2026-27-f0059"));assert(invoiceSearchMatches(r,"Third product"));assert(invoiceSearchMatches(r,"THIRD-1"));assert(invoiceSearchMatches(r,"+91 98765 43210",[],"9876543210"));assert(invoiceSearchMatches(r,"ODCMS"));assert(!invoiceSearchMatches(r,"Cash",["Credit"]));
});
