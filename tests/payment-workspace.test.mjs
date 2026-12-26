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
