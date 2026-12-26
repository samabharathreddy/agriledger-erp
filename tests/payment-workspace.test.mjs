import test from "node:test";
import assert from "node:assert/strict";
import {registerHooks} from "node:module";
registerHooks({resolve(s,c,n){try{return n(s,c)}catch(e){if(s.startsWith(".")&&e.code==="ERR_MODULE_NOT_FOUND")return n(s+".ts",c);throw e}}});
const {collectionWorkspaceRows,scopedCollectionRows,collectionListPrint}=await import("../src/features/agri/payment-workspace.ts");
const {receiptAllocationPreview}=await import("../src/features/agri/farmer-ledger-model.ts");
const bill=(id,no,d,amount,paid=0,extra={})=>({id,no,date:d,customer:"QA",firmId:"main",paid,status:paid===amount?"Paid":paid>0?"Partial":"Credit",interestIncluded:true,roundOffOn:false,lines:[{product:"QA",qty:1,rate:amount,gst:0}],...extra});
test("All current and earlier invoice numbers load; view filters do not change oldest-first allocation",()=>{
 const rows=[bill("1","F-001","2026-10-21",1500),bill("2","S-020","2026-12-10",2000,500),bill("3","P-099","2026-10-03",1000,1000),bill("4","P-100","2026-11-12",500,0,{status:"Cancelled"})];
 const preview=receiptAllocationPreview(rows,3000,1700),table=collectionWorkspaceRows(rows,preview,true,"Rabi 2026-27");
 assert.equal(table.length,4);assert.deepEqual(scopedCollectionRows(table,"all",false).map(r=>r.no),["F-001","S-020"]);
 assert.deepEqual(scopedCollectionRows(table,"earlier",false).map(r=>r.no),["F-001"]);
 assert.deepEqual(scopedCollectionRows(table,"current",true).map(r=>r.no),["P-100","S-020"]);
 assert.equal(scopedCollectionRows(table,"current",false)[0].applied,200);
 assert.equal(preview.remainingDue,1300);
 assert.equal(scopedCollectionRows(table,"all",true,"P-099")[0].status,"Paid / closed");
});
test("Current/earlier print lists show original balances, not planned receipt, and cancelled excluded from total",()=>{
 const rows=[bill("1","F-1","2026-10-21",1500),bill("2","S-2","2026-12-10",2000,500),bill("3","P-3","2026-12-01",99,0,{status:"Cancelled"})];
 const plan=receiptAllocationPreview(rows,3000,1700),table=collectionWorkspaceRows(rows,plan,true,"Rabi 2026-27");
 const current=collectionListPrint(scopedCollectionRows(table,"current",true),"current",{id:"qa",name:"QA"},"Rabi 2026-27","2026-12-27");
 assert.equal(current.table.rows.length,2);assert.ok(current.note.includes("not a payment receipt"));assert.match(current.table.foot[5],/1,500/);
 const earlier=collectionListPrint(scopedCollectionRows(table,"earlier",true),"earlier",{id:"qa",name:"QA"},"Rabi 2026-27","2026-12-27");assert.equal(earlier.table.rows[0][0],"F-1");assert.match(earlier.table.foot[5],/1,500/);
});
test("Unreconciled historical records still display original invoice numbers without inventing allocations",()=>{
 const rows=[bill("1","F-1","2026-10-21",1500,0,{sourceImport:true,sourceTotal:1500,sourceDue:1500})];
 const table=collectionWorkspaceRows(rows,receiptAllocationPreview([],500,250),false,"Rabi 2026-27");
 assert.equal(table[0].no,"F-1");assert.equal(table[0].due,1500);assert.equal(table[0].applied,null);assert.equal(table[0].after,null);
});

test("Account breakdown reconciles ₹12,600 invoice and ₹5,000 other due for full, partial, excess and unpaid previews",async()=>{
 const {collectionAccountBreakdown}=await import("../src/features/agri/payment-workspace.ts");
 const rows=[bill("1","INV-0183","2026-12-22",12600)];
 for(const [received,invoiceApplied,otherApplied,remaining] of [[0,0,0,17600],[8800,8800,0,8800],[14000,12600,1400,3600],[17600,12600,5000,0],[18000,12600,5000,-400]]){
  const p=receiptAllocationPreview(rows,17600,received),b=collectionAccountBreakdown(p,17600,0,0);
  assert.deepEqual(b.total,{before:17600,applied:received,after:remaining});
  assert.equal(b.rows.find(r=>r.key==="bills").applied,invoiceApplied);
  assert.equal(b.rows.find(r=>r.key==="other").applied,otherApplied);
 }
});
test("Assessed interest, cash lent and account credit are separate, including loan-only account",async()=>{
 const {collectionAccountBreakdown}=await import("../src/features/agri/payment-workspace.ts");
 const p=receiptAllocationPreview([bill("1","F-1","2026-12-22",1000)],1600,1200);
 const b=collectionAccountBreakdown(p,1600,300,200);
 assert.deepEqual(b.rows.map(r=>[r.key,r.before,r.applied,r.after]),[["bills",1000,1000,0],["interest",300,200,100],["other",300,0,300]]);
 assert.deepEqual(b.total,{before:1600,applied:1200,after:400});
 assert.deepEqual(collectionAccountBreakdown(receiptAllocationPreview([],5000,2000),5000,0,0).total,{before:5000,applied:2000,after:3000});
 assert.deepEqual(collectionAccountBreakdown(receiptAllocationPreview([],-300,100),-300,0,0).total,{before:-300,applied:100,after:-400});
});
test("Cash lent sources remain separate vouchers, scoped to farmer and firm, excluding cancelled and historical records",async()=>{
 const {collectionCashLentVouchers}=await import("../src/features/agri/payment-workspace.ts");
 const loan={id:"cl1",no:"CL-0003",date:"2026-12-02",customer:"QA",firmId:"main",amount:5000,mode:"Cash"};
 const rows=[loan,{...loan,id:"cl2",firmId:"other"},{...loan,id:"cl3",status:"Cancelled"},{...loan,id:"cl4",sourceImport:true,sourcePartyId:"old"},{...loan,id:"cl5",customer:"Other"}];
 assert.deepEqual(collectionCashLentVouchers(rows,{id:"q",name:"QA"},"main").map(r=>[r.no,r.amount]),[["CL-0003",5000]]);
 assert.deepEqual(collectionCashLentVouchers(rows,{id:"old",name:"QA",sourceImport:true},"main").map(r=>r.id),["cl4"]);
});
