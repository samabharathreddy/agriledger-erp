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
 assert.equal(current.table.rows.length,2);assert.ok(current.note.includes("not a payment receipt"));assert.match(current.table.foot[7],/1,500/);
 const earlier=collectionListPrint(scopedCollectionRows(table,"earlier",true),"earlier",{id:"qa",name:"QA"},"Rabi 2026-27","2026-12-27");assert.equal(earlier.table.rows[0][1],"F-1");assert.match(earlier.table.foot[7],/1,500/);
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

test("Category filter and sortable grid retain source category and never change FIFO",async()=>{
 const {sortCollectionRows,collectionViewTotals}=await import("../src/features/agri/payment-workspace.ts");
 const rows=[bill("f","F-10","2026-12-11",1000),bill("s","S-2","2026-12-06",500),bill("p","10412","2026-10-03",300,0,{sourceImport:true,sourceFirm:"Sri Venkateswara"}),bill("o","123","2026-12-22",100)];
 const preview=receiptAllocationPreview(rows,1900,600),table=collectionWorkspaceRows(rows,preview,true,"Rabi 2026-27");
 assert.deepEqual(scopedCollectionRows(table,"all",false,"","Pesticide").map(r=>r.no),["10412"]);
 assert.deepEqual(scopedCollectionRows(table,"all",false,"","other").map(r=>r.no),["123"]);
 const sorted=sortCollectionRows(table,{key:"due",direction:"desc"});
 assert.deepEqual(sorted.map(r=>r.no),["F-10","S-2","10412","123"]);
 assert.equal(sorted.find(r=>r.no==="10412").applied,300);
 assert.deepEqual(collectionViewTotals(scopedCollectionRows(table,"earlier",false)),{billed:300,settled:0,due:300,applied:300,after:0,closing:1,partial:0,remaining:0});
});
test("Per-invoice checkbox preserves other selected bills in hidden periods and excludes cancelled, mixed, unknown and closed",async()=>{
 const {toggleCollectionInterest,collectionInterestSelected}=await import("../src/features/agri/payment-workspace.ts");
 const rows=[bill("f1","F-1","2026-10-03",500),bill("f2","F-2","2026-12-06",500),bill("s","S-1","2026-12-06",500),bill("closed","F-3","2026-12-06",500,500)];
 const t=collectionWorkspaceRows(rows,receiptAllocationPreview(rows,1500,100),true,"Rabi 2026-27"),policy={Fertilizer:"all",Seed:"none",Pesticide:"none"};
 let next=toggleCollectionInterest(t,t.find(r=>r.id==="f2"),policy,[],false);
 assert.equal(next.policy.Fertilizer,"select");assert.deepEqual(next.ids,["f1"]);
 next=toggleCollectionInterest(t,t.find(r=>r.id==="s"),next.policy,next.ids,true);assert.deepEqual(next.ids,["f1","s"]);assert.ok(collectionInterestSelected(t.find(r=>r.id==="s"),next.policy,next.ids));
 assert.equal(collectionInterestSelected(t.find(r=>r.id==="closed"),policy,[]),false);
});
test("Invoice-date grid quote shows 30-day monthly or annual interest on pending principal; fixed amount never becomes sales",async()=>{
 const {collectionGridInterestEstimate}=await import("../src/features/agri/payment-workspace.ts");
 const rows=[bill("f","F-1","2026-11-27",10000,4000)],row=collectionWorkspaceRows(rows,receiptAllocationPreview(rows,6000,1000),true,"Rabi 2026-27")[0];
 assert.deepEqual(collectionGridInterestEstimate(row,{mode:"monthly",value:"2"},"2026-12-27"),{days:30,amount:120,problem:""});
 assert.equal(collectionGridInterestEstimate(row,{mode:"annual",value:"12"},"2026-12-27").amount,59.18);
 assert.equal(collectionGridInterestEstimate(row,{mode:"fixed",value:"200"},"2026-12-27").amount,200);
 assert.equal(collectionGridInterestEstimate(row,{mode:"monthly",value:""},"2026-12-27").amount,null);
 assert.equal(collectionGridInterestEstimate(row,{mode:"monthly",value:"101"},"2026-12-27").amount,null);
 assert.equal(collectionGridInterestEstimate({...row,category:"Mixed"},{mode:"fixed",value:"200"},"2026-12-27").amount,200);
});
test("Grid quote uses verified payment dates and blocks duplicate assessed period",async()=>{
 const {collectionGridInterestQuote}=await import("../src/features/agri/payment-workspace.ts");
 const b=bill("f","F-1","2026-11-27",10000,4000),row=collectionWorkspaceRows([b],receiptAllocationPreview([b],6000,1000),true,"Rabi 2026-27")[0];
 const customer={id:"c",name:"QA",firmId:"main"};
 const r={id:"receipt",customer:"QA",firmId:"main",date:"2026-12-12",amount:4000,postedAllocations:[{invoiceId:"f",no:"F-1",amount:4000}]};
 const t={mode:"monthly",value:"2"};
 const exact=collectionGridInterestQuote(row,t,"2026-12-27",b,customer,[r],[],[]);
 assert.equal(exact.amount,160);assert.equal(exact.label,"Verified principal history");
 const estimate=collectionGridInterestQuote(row,t,"2026-12-27",b,customer,[],[],[]);
 assert.equal(estimate.amount,120);assert.equal(estimate.label,"Current due estimate");
 const already=collectionGridInterestQuote(row,t,"2026-12-27",b,customer,[r],[{id:"settled",customer:"QA",firmId:"main",date:"2026-12-20",interest:50,interestBillBreakdown:[{id:"f",interest:50}]}],[]);
 assert.equal(already.amount,null);assert.match(already.problem,/Already assessed/);
});
test("Historical checkbox is available for an individually verified original bill even if account allocation is unreconciled",async()=>{
 const {collectionGridInterestAllowed,collectionGridInterestQuote}=await import("../src/features/agri/payment-workspace.ts");
 const b=bill("old","F-1","2026-11-27",10000,4000,{sourceImport:true,sourceTotal:10000,sourceDue:6000}),row=collectionWorkspaceRows([b],receiptAllocationPreview([],500,0),false,"Rabi 2026-27")[0];
 assert.equal(collectionGridInterestAllowed(row,b,true),true);
 assert.equal(collectionGridInterestAllowed(row,{...b,sourceDue:500},true),false);
 assert.equal(collectionGridInterestAllowed(row,{...b,sourceDue:undefined},true),false);
 assert.equal(collectionGridInterestQuote({...row,category:"Mixed"},{mode:"fixed",value:"200"},"2026-12-27",b,{id:"c",name:"QA"},[],[],[]).label,"Manual whole-bill estimate");
});

test("scope targets exact unpaid current, earlier and each original firm without mutating historical records",async()=>{
 const {collectionScopeSelection}=await import("../src/features/agri/payment-workspace.ts");
 const rows=[...Array.from({length:44},(_,i)=>bill("earlier"+i,"E"+i,"2026-07-15",i===0?72104:10000,0,{sourceFirm:"Sri Venkateswara"})),bill("od1","OD-1","2026-07-15",2640,0,{sourceFirm:"ODCMS"}),bill("od2","OD-2","2026-08-07",2640,0,{sourceFirm:"ODCMS"}),...Array.from([2000,4230,700],(amount,i)=>bill("current"+i,"C"+i,"2026-12-20",amount,0,{sourceFirm:"Sri Venkateswara"}))];
 // Synthetic rows reproduce the verified aggregate shape without customer-identifying data.
 const season="Rabi 2026-27",d="2026-12-27",balance=514314;
 const current=collectionScopeSelection(rows,"current",season,"",balance,d);
 const earlier=collectionScopeSelection(rows,"earlier",season,"",balance,d);
 const od=collectionScopeSelection(rows,"all",season,"ODCMS",balance,d);
 const all=collectionScopeSelection(rows,"all",season,"",balance,d);
 assert.deepEqual([current.count,current.due],[3,6930]);
 assert.deepEqual([earlier.count,earlier.due],[46,507384]);
 assert.deepEqual([od.count,od.due],[2,5280]);
 assert.deepEqual([all.count,all.due],[49,514314]);
 const p=receiptAllocationPreview(rows,balance,current.due,undefined,current.ids);
 assert.equal(p.plan.after,507384);assert.equal(p.plan.other,0);assert.equal(p.plan.advance,0);
 assert.equal(p.closed,3);assert.equal(p.bills.filter(b=>current.ids.includes(b.id)&&b.dueAfter===0).length,3);
 assert.equal(p.bills.filter(b=>earlier.ids.includes(b.id)&&b.applied>0).length,0);
 assert.equal(receiptAllocationPreview(rows,balance,2640,undefined,od.ids).plan.split[0].id,"od1");
});
test("actual scoped receipt settles only selected bills, rejects stale, foreign or excessive selections and reverses exactly",async()=>{
 const {applyEffects,reversePostedReceipt}=await import("../src/features/agri/store.ts");
 const {receiptPostingProblem}=await import("../src/features/agri/farmer-ledger-model.ts");
 const rows=[bill("old","E1","2026-10-01",5000),bill("now","C1","2026-12-10",2000),bill("other","O1","2026-12-12",8000,0,{firmId:"other"})];
 const s={customers:[{id:"qa",name:"QA",firmId:"main",balance:7500},{id:"qa2",name:"QA",firmId:"other",balance:8000}],receipts:[],settlements:[],"sales-invoices":rows};
 const r={id:"pay",no:"RC-1",date:"2026-12-27",customer:"QA",firmId:"main",amount:2000,mode:"Cash",scopedBillIds:["now"]};
 assert.equal(receiptPostingProblem(s,r),"");
 assert.match(receiptPostingProblem(s,{...r,amount:2001}),/exceeds/);
 assert.match(receiptPostingProblem(s,{...r,scopedBillIds:["other"]}),/changed|another/);
 assert.match(receiptPostingProblem(s,{...r,scopedBillIds:["now","now"]}),/valid set/);
 const after=applyEffects({...s,receipts:[r]},"receipts",r);
 assert.equal(after.customers[0].balance,5500);
 assert.equal(after["sales-invoices"].find(b=>b.id==="old").paid,0);
 assert.equal(after["sales-invoices"].find(b=>b.id==="now").paid,2000);
 assert.equal(after["sales-invoices"].find(b=>b.id==="other").paid,0);
 assert.deepEqual(after.receipts[0].postedAllocations,[{invoiceId:"now",no:"C1",amount:2000}]);
 assert.match(receiptPostingProblem(after,{...r,id:"retry"}),/changed/);
 const reversed=reversePostedReceipt(after,"pay");
 assert.equal(reversed.customers[0].balance,7500);
 assert.equal(reversed["sales-invoices"].find(b=>b.id==="now").paid,0);
});
