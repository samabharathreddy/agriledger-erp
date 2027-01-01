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
 assert.equal(current.table.rows.length,2);assert.ok(current.note.includes("not a payment receipt"));assert.match(current.table.foot[6],/1,500/);
 const earlier=collectionListPrint(scopedCollectionRows(table,"earlier",true),"earlier",{id:"qa",name:"QA"},"Rabi 2026-27","2026-12-27");assert.equal(earlier.table.rows[0][1],"F-1");assert.match(earlier.table.foot[6],/1,500/);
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

test("exact current, immediately previous and older seasons partition all dated open bills",async()=>{
 const {collectionScopeSelection,collectionBillPeriod,collectionPeriodDescription,collectionListPrint}=await import("../src/features/agri/payment-workspace.ts");
 const rows=[bill("r","F-R","2026-12-01",1000,100),bill("k","F-K","2026-10-31",2000,500),bill("s","F-S","2026-05-31",3000),bill("old","F-O","2025-12-17",4000),bill("paid","F-P","2026-08-01",500,500),bill("cancel","F-X","2026-07-10",1000,0,{status:"Cancelled"}),bill("foreign","F-OD","2026-07-15",250,0,{sourceFirm:"ODCMS"}),bill("future","F-F","2027-02-01",200),bill("missing","F-M","",100)];
 const season="Rabi 2026-27",d="2026-12-27",balance=9650;
 const results=["all","current","earlier","older"].map(scope=>collectionScopeSelection(rows,scope,season,"",balance,d));
 assert.deepEqual(results.map(r=>r.ids),[["r","k","s","old","foreign"],["r"],["k","foreign"],["s","old"]]);
 assert.equal(results[0].due,results.slice(1).reduce((n,r)=>n+r.due,0));
 assert.deepEqual(collectionScopeSelection(rows,"earlier",season,"ODCMS",balance,d).ids,["foreign"]);
 const table=collectionWorkspaceRows(rows,receiptAllocationPreview(rows,balance,1500,undefined,results[2].ids),true,season);
 assert.equal(table.find(r=>r.id==="s").period,"older");
 assert.deepEqual(scopedCollectionRows(table,"earlier",false).map(r=>r.id),["foreign","k"]);
 assert.equal(collectionListPrint(scopedCollectionRows(table,"older",false),"older",{id:"qa",name:"QA"},season,d).meta[0][1],"Before Kharif 2026");
 assert.equal(collectionPeriodDescription("earlier",season),"Kharif 2026");
 assert.equal(collectionBillPeriod("2026-03-31","Summer 2026"),"earlier");
 assert.equal(collectionBillPeriod("2026-05-31","Kharif 2026"),"earlier");
 assert.equal(collectionBillPeriod("2025-10-31","Summer 2026"),"older");
 assert.equal(collectionBillPeriod("","Rabi 2026-27"),"other");
});
test("bulk group interest selects exact category and period, preserves other selections, excludes paid and unknown",async()=>{
 const {collectionScopeSelection,collectionBulkCandidates,setCollectionInterestGroup,collectionInterestSelected}=await import("../src/features/agri/payment-workspace.ts");
 const rows=[bill("f1","F-1","2026-06-01",3000),bill("f2","F-2","2026-07-01",5000,2000),bill("older","F-3","2026-05-01",2000),bill("current","F-4","2026-11-01",1000),bill("p","P-1","2026-07-01",1000),bill("s","S-1","2026-07-01",500),bill("paid","F-5","2026-07-01",500,500),bill("bad","123","2026-07-01",500)];
 const date="2026-12-27",season="Rabi 2026-27",balance=11000,table=collectionWorkspaceRows(rows,receiptAllocationPreview(rows,balance,0),true,season);
 const selection=collectionScopeSelection(rows,"earlier",season,"",balance,date);
 const targets=collectionBulkCandidates(table,selection.ids,"Fertilizer");
 assert.deepEqual(targets.map(r=>r.id),["f1","f2"]);
 const policy={Fertilizer:"select",Seed:"select",Pesticide:"none"},next=setCollectionInterestGroup(table,targets,"Fertilizer",policy,["older","s"],true);
 assert.deepEqual(new Set(next.ids),new Set(["f1","f2","older","s"]));
 assert.equal(collectionInterestSelected(table.find(r=>r.id==="p"),next.policy,next.ids),false);
 const cleared=setCollectionInterestGroup(table,targets,"Fertilizer",next.policy,next.ids,false);
 assert.deepEqual(new Set(cleared.ids),new Set(["older","s"]));
 const repeated=setCollectionInterestGroup(table,targets,"Fertilizer",next.policy,next.ids,true);
 assert.equal(repeated.ids.length,4);
 const estimate=await import("../src/features/agri/payment-workspace.ts");
 const previouslyCharged=[{id:"q",customer:"QA",firmId:"main",date:"2026-10-01",interest:100,interestBillBreakdown:[{id:"f1",interest:100}]}];
 assert.equal(estimate.collectionGridInterestQuote(targets[0],{mode:"fixed",value:"30"},date,rows[0],{id:"qa",name:"QA",firmId:"main"},[],previouslyCharged,[]).amount,null);
 assert.equal(estimate.collectionGridInterestQuote(targets[1],{mode:"fixed",value:"30"},date,rows[1],{id:"qa",name:"QA",firmId:"main"},[],previouslyCharged,[]).amount,30);
});

test("common-rate select-all includes every open category, excludes closed and cancelled, and preserves other periods", async()=>{
 const {collectionBulkSelection,toggleCollectionBulkSelection,collectionScopeSelection,setCollectionInterestGroup,collectionGridInterestQuote}=await import("../src/features/agri/payment-workspace.ts");
 const rows=[bill("f","F-1","2026-12-01",3000),bill("s","S-1","2026-12-02",2000),bill("p","P-1","2026-12-03",1000),bill("paid","F-2","2026-12-04",100,100),bill("cancel","F-3","2026-12-05",500,0,{status:"Cancelled"}),bill("old","F-4","2026-10-01",500),bill("other","123","2026-12-05",100)];
 const d="2026-12-27",season="Rabi 2026-27",scope=collectionScopeSelection(rows,"current",season,"",6600,d),table=collectionWorkspaceRows(rows,receiptAllocationPreview(rows,6600,0),true,season);
 const selected=collectionBulkSelection(table,scope.ids);
 assert.deepEqual(selected.map(r=>r.id),["f","s","p","other"]);
 const staged=toggleCollectionBulkSelection(["old"],selected,true);
 assert.deepEqual(staged,["old","f","s","p","other"]);
 assert.deepEqual(toggleCollectionBulkSelection(staged,selected,true),staged);
 assert.deepEqual(toggleCollectionBulkSelection(staged,selected,false),["old"]);
 let p={policy:{Fertilizer:"select",Seed:"none",Pesticide:"none"},ids:["old"]};
 for(const category of ["Fertilizer","Seed","Pesticide"]){const targets=selected.filter(r=>r.category===category);p=setCollectionInterestGroup(table,targets,category,p.policy,p.ids,true);}
 assert.deepEqual(new Set(p.ids),new Set(["old","f","s","p"]));
 const customer={id:"c",name:"QA",firmId:"main"};
 const quoteF=collectionGridInterestQuote(selected[0],{mode:"monthly",value:"2"},d,rows[0],customer,[],[],[]);
 const quoteS=collectionGridInterestQuote(selected[1],{mode:"monthly",value:"2"},d,rows[1],customer,[],[],[]);
 const quoteP=collectionGridInterestQuote(selected[2],{mode:"monthly",value:"2"},d,rows[2],customer,[],[],[]);
 assert.equal(quoteF.amount,52);assert.equal(quoteS.amount,33.33);assert.equal(quoteP.amount,16);
 assert.equal(selected.reduce((n,r)=>n+collectionGridInterestQuote(r,{mode:"fixed",value:"25"},d,rows.find(b=>b.id===r.id),customer,[],[],[]).amount,0),100);
 assert.equal(rows[0].paid,0);assert.equal(rows[1].paid,0);assert.equal(rows[2].paid,0);
});

test("collection item dropdown preserves exact original names, quantities, rates and archived item amounts",async()=>{
 const {collectionInvoiceItems,collectionListPrint,collectionWorkspaceRows}=await import("../src/features/agri/payment-workspace.ts");
 const original=bill("q","S643","2026-05-30",13000,0,{sourceImport:true,sourceTotal:13000,sourceDue:13000,sourceFirm:"Sri Venkateswara",lines:[{product:"Recorded Seed A",batch:"B-1",qty:2,unit:"Bag",rate:2500,gst:0,sourceAmount:5000},{product:"Recorded Seed B",batch:"B-2",qty:4,unit:"Bag",rate:2000,gst:0,sourceAmount:8000}]});
 const items=collectionInvoiceItems(original);
 assert.deepEqual(items.map(i=>[i.product,i.quantity,i.unit,i.rate,i.amount]),[["Recorded Seed A",2,"Bag",2500,5000],["Recorded Seed B",4,"Bag",2000,8000]]);
 assert.deepEqual(collectionInvoiceItems(undefined),[]);
 assert.equal(collectionInvoiceItems({...original,lines:[]}).length,0);
 const table=collectionWorkspaceRows([original],receiptAllocationPreview([original],13000,0),true,"Rabi 2026-27");
 const doc=collectionListPrint(table,"all",{id:"qa",name:"QA"},"Rabi 2026-27","2026-12-27",new Map([["q",{amount:123.45}]]),new Map([["q",original]]));
 assert.equal(doc.collectionList,true);assert.equal(doc.table.rows[0].length,10);assert.equal(doc.table.rows[0][2],"30/05/2026");assert.equal(doc.table.rows[0][9],"Sri Venkateswara");assert.match(doc.table.foot[6],/13,000/);assert.match(doc.table.foot[7],/123.45/);assert.equal(doc.table.head[7],"Interest (est.)");assert.equal(doc.collectionItems[0][0].product,"Recorded Seed A");assert.match(doc.summary[2][1],/13,123.45/);
});

test("new-data interest receipts across current, previous and older seasons add interest once, pay only chosen bills and reverse exactly",async()=>{
 const {applyCollectionInterestReceipt,reversePostedSettlement}=await import("../src/features/agri/store.ts");
 const {collectionScopeSelection,collectionAssessmentQuote}=await import("../src/features/agri/payment-workspace.ts");
 const {todayIso,seasonOf,addDays}=await import("../src/features/agri/format.ts");
 const {ledgerSeasonStart,previousLedgerSeason}=await import("../src/features/agri/inside-ledger-ui.ts");
 const today=todayIso(),season=seasonOf(today);
 const currentStart=ledgerSeasonStart(season),priorStart=ledgerSeasonStart(previousLedgerSeason(season));
 // Use crop-season dates instead of the calendar year (January is still Rabi of the prior year).
 const sample=[bill("now","F-N",currentStart,10000),bill("last","S-L",priorStart,20000),bill("older","P-O",addDays(priorStart,-1),30000)];
 const farmer={id:"qa-c",name:"QA",firmId:"main",balance:60000};
 let s={customers:[farmer],receipts:[],settlements:[],"sales-invoices":sample,products:[]};
 const scenarios=[["current",1400],["earlier",2000],["older",3000]];
 for(const [scope] of scenarios){
   const account=s.customers[0],selection=collectionScopeSelection(s["sales-invoices"],scope,season,"",account.balance,today);
   assert.equal(selection.count,1);
   const original=s["sales-invoices"].find(b=>b.id===selection.ids[0]);
   const input={invoiceId:original.id,mode:original.date===today?"fixed":"monthly",value:original.date===today?"100":"2",due:selection.due,amount:0};
   const assessment=collectionAssessmentQuote(original,input,today,account,s.receipts,s.settlements,[]);
   assert.equal(assessment.verified,true);
   input.amount=assessment.quote.amount;
   const amount=selection.due+input.amount,receipt={id:"receipt-"+scope,firmId:"main",customer:"QA",date:today,amount,mode:"Cash",scopedBillIds:selection.ids,collectionInterestEntries:[input]};
   const before=s;
   const posted=applyCollectionInterestReceipt(s,receipt);
   assert.notEqual(posted,s);
   assert.equal(posted.customers[0].balance,account.balance-selection.due);
   assert.equal(posted.receipts[0].amount,amount);
   assert.equal(posted.receipts[0].interestPaid,input.amount);
   assert.equal(posted.receipts[0].principalPaid,selection.due);
   assert.equal(posted.receipts[0].totalDueBefore,account.balance+input.amount);
   assert.deepEqual(posted.receipts[0].postedAllocations.map(a=>a.invoiceId),selection.ids);
   assert.equal(posted.settlements[0].interest,input.amount);
   assert.equal(posted["sales-invoices"].find(b=>b.id===original.id).paid,selection.due);
   assert.deepEqual(applyCollectionInterestReceipt(posted,{...receipt,id:"duplicate-"+scope}),posted);
   const reversed=reversePostedSettlement(posted,posted.settlements[0].id);
   assert.equal(reversed.customers[0].balance,before.customers[0].balance);
   assert.equal(reversed["sales-invoices"].find(b=>b.id===original.id).paid,0);
   s=posted;
 }
 assert.equal(s.customers[0].balance,0);
});
test("partial selected-period receipt clears interest before principal and rejects tampering, stale data and cross-firm bills",async()=>{
 const {applyCollectionInterestReceipt,reversePostedSettlement}=await import("../src/features/agri/store.ts");
 const {todayIso,seasonOf}=await import("../src/features/agri/format.ts");
 const {ledgerSeasonStart,previousLedgerSeason}=await import("../src/features/agri/inside-ledger-ui.ts");
 const today=todayIso(),currentStart=ledgerSeasonStart(seasonOf(today)),priorStart=ledgerSeasonStart(previousLedgerSeason(seasonOf(today)));
 const rows=[bill("current","F-1",currentStart,1000),bill("old","P-1",priorStart,2000),bill("other","F-2",currentStart,6000,0,{firmId:"other"})];
 const s={customers:[{id:"qa",name:"QA",firmId:"main",balance:3000},{id:"qa2",name:"QA",firmId:"other",balance:6000}],receipts:[],settlements:[],"sales-invoices":rows,products:[]};
 const terms={invoiceId:"current",mode:"fixed",value:"100",amount:100,due:1000};
 const receipt={id:"r",firmId:"main",customer:"QA",date:today,amount:500,mode:"Cash",scopedBillIds:["current"],collectionInterestEntries:[terms]};
 assert.equal(applyCollectionInterestReceipt(s,{...receipt,collectionInterestEntries:[{...terms,amount:101}]}),s);
 assert.equal(applyCollectionInterestReceipt(s,{...receipt,collectionInterestEntries:[{...terms,invoiceId:"other"}]}),s);
 assert.equal(applyCollectionInterestReceipt(s,{...receipt,amount:1101}),s);
 const posted=applyCollectionInterestReceipt(s,receipt);
 assert.equal(posted.customers[0].balance,2600);
 assert.equal(posted.receipts[0].principalPaid,400);assert.equal(posted.receipts[0].interestPaid,100);assert.equal(posted.receipts[0].interestDueAfter,0);
 assert.equal(posted.settlements[0].interest,100);
 assert.equal(posted["sales-invoices"].find(b=>b.id==="old").paid,0);
 assert.equal(posted.customers[1].balance,6000);
 assert.equal(reversePostedSettlement(posted,posted.settlements[0].id).customers[0].balance,3000);
});
test("collection print preserves every product and original bill totals in a 12-item invoice",()=>{
 const lines=Array.from({length:12},(_,i)=>({product:"Product "+(i+1),qty:i+1,unit:"Bag",rate:100+i,gst:0,batch:"B-"+i,mfg:"2026-10-01",expiry:"2027-10-01",company:"QA Company"}));
 const b=bill("many","F-999","2026-12-01",0,0,{lines});
 const rows=collectionWorkspaceRows([b],receiptAllocationPreview([b],100000,0),true,"Rabi 2026-27");
 const doc=collectionListPrint(rows,"all",{id:"qa",name:"QA"},"Rabi 2026-27","2026-12-27",new Map(),new Map([[b.id,b]]));
 assert.equal(doc.collectionItems[0].length,12);
 assert.deepEqual(doc.collectionItems[0].map(i=>i.product),lines.map(l=>l.product));
 assert.equal(doc.collectionItems[0][11].quantity,12);
 assert.equal(doc.collectionItems[0][11].rate,111);
 assert.equal(doc.collectionItems[0][11].mfg,"2026-10-01");assert.equal(doc.collectionItems[0][11].expiry,"2027-10-01");assert.equal(doc.collectionItems[0][11].company,"QA Company");
 assert.equal(doc.table.rows.length,1);
});
test("explicitly applied current-due estimate saves without extra confirmation and retains original basis",async()=>{
 const {applyCollectionInterestReceipt}=await import("../src/features/agri/store.ts");
 const {collectionAssessmentQuote}=await import("../src/features/agri/payment-workspace.ts");
 const {todayIso}=await import("../src/features/agri/format.ts");
 const today=todayIso(),prior=new Date(Date.parse(today+"T00:00:00Z")-6*86400000).toISOString().slice(0,10);
 const invoice=bill("part","F-001",prior,6570,2370);
 const customer={id:"qa",name:"QA",firmId:"main",balance:4200};
 const store={customers:[customer],receipts:[],settlements:[],"sales-invoices":[invoice],products:[]};
 const input={invoiceId:invoice.id,mode:"monthly",value:"2",due:4200,amount:16.8};
 const preliminary=collectionAssessmentQuote(invoice,input,today,customer,[],[],[]);
 assert.equal(preliminary.quote.label,"Current due estimate");
 assert.equal(preliminary.quote.amount,16.8);
 assert.equal(preliminary.verified,false);
 const receipt={id:"qa-receipt",firmId:"main",customer:"QA",date:today,amount:2500,mode:"Cash",scopedBillIds:[invoice.id],collectionInterestEntries:[{...input,acceptCurrentDueEstimate:true}]};
 assert.equal(applyCollectionInterestReceipt(store,{...receipt,collectionInterestEntries:[{...receipt.collectionInterestEntries[0],amount:99}]}),store);
 const saved=applyCollectionInterestReceipt(store,receipt);
 assert.equal(saved.customers[0].balance,1716.8);
 assert.equal(saved.receipts[0].interestDueAfter,0);
 assert.equal(saved.settlements[0].interestBillBreakdown[0].basis,"Current due estimate");
 assert.equal(saved.settlements[0].interestBillBreakdown[0].mode,"monthly");
 assert.equal(saved.settlements[0].interestBillBreakdown[0].value,"2");
 assert.equal(applyCollectionInterestReceipt(saved,{...receipt,id:"again"}),saved);
});
test("actual elapsed days and bill payable/applied/remainder include applied interest only",async()=>{
 const {collectionBillDays,collectionRowsWithInterest}=await import("../src/features/agri/payment-workspace.ts");
 const b=bill("d","F-D","2026-12-21",6570,2370);
 const rows=collectionWorkspaceRows([b],receiptAllocationPreview([b],4200,2500),true,"Rabi 2026-27");
 assert.equal(collectionBillDays(b.date,"2026-12-27"),6);
 assert.equal(collectionBillDays(b.date,"2026-12-21"),0);
 assert.equal(collectionBillDays(b.date,"2026-12-20"),null);
 let result=collectionRowsWithInterest(rows,[{invoiceId:b.id,amount:16.8}],[],"2026-12-27")[0];
 assert.deepEqual([result.days,result.interest,result.totalPayable,result.applied,result.after,result.status],[6,16.8,4216.8,2500,1716.8,"Part-paid"]);
 const fullPrincipal=collectionWorkspaceRows([b],receiptAllocationPreview([b],4200,4200),true,"Rabi 2026-27");
 result=collectionRowsWithInterest(fullPrincipal,[{invoiceId:b.id,amount:16.8}],[{invoiceId:b.id,amount:6.8}],"2026-12-27")[0];
 assert.deepEqual([result.totalPayable,result.applied,result.after,result.status],[4216.8,4206.8,10,"Part-paid"]);
 result=collectionRowsWithInterest(fullPrincipal,[{invoiceId:b.id,amount:16.8}],[{invoiceId:b.id,amount:16.8}],"2026-12-27")[0];
 assert.deepEqual([result.applied,result.after,result.status],[4216.8,0,"Closed"]);
});
test("₹5,000 first closes ₹4,216.80 principal plus interest before paying the next bill, exactly matching posting and reversal",async()=>{
 const {collectionTenderByBill,collectionRowsWithInterest}=await import("../src/features/agri/payment-workspace.ts");
 const {applyCollectionInterestReceipt,reversePostedSettlement}=await import("../src/features/agri/store.ts");
 const {todayIso}=await import("../src/features/agri/format.ts");
 const today=todayIso(),ago=n=>new Date(Date.parse(today+"T00:00:00Z")-n*86400000).toISOString().slice(0,10);
 const rows=[bill("first","F-1",ago(6),6570,2370),bill("next","F-2",ago(2),1350),bill("third","P-1",ago(2),520)];
 const customer={id:"qa",name:"QA",firmId:"main",balance:6070};
 const state={customers:[customer],receipts:[],settlements:[],"sales-invoices":rows,products:[]};
 const terms={invoiceId:"first",mode:"monthly",value:"2",due:4200,amount:16.8,acceptCurrentDueEstimate:true};
 const tender=collectionTenderByBill(rows,5000,6070,[terms]);
 assert.equal(tender.principalTender,4983.2);assert.equal(tender.interestPaid,16.8);
 const display=collectionRowsWithInterest(collectionWorkspaceRows(rows,receiptAllocationPreview(rows,6070,tender.principalTender),true,"Rabi 2026-27"),[terms],tender.interestAllocations,today);
 assert.deepEqual(display.map(r=>[r.id,r.applied,r.after]),[["first",4216.8,0],["next",783.2,566.8],["third",0,520]]);
 const receipt={id:"payment",firmId:"main",customer:"QA",date:today,amount:5000,mode:"Cash",collectionInterestEntries:[terms]};
 const saved=applyCollectionInterestReceipt(state,receipt);
 assert.equal(saved.customers[0].balance,1086.8);assert.equal(saved.receipts[0].principalPaid,4983.2);assert.equal(saved.receipts[0].interestPaid,16.8);assert.equal(saved.receipts[0].interestDueAfter,0);
 assert.equal(saved["sales-invoices"].find(b=>b.id==="first").paid,6570);assert.equal(saved["sales-invoices"].find(b=>b.id==="next").paid,783.2);assert.equal(saved["sales-invoices"].find(b=>b.id==="third").paid,0);
 assert.equal(reversePostedSettlement(saved,saved.settlements[0].id).customers[0].balance,6070);
 const partial=collectionTenderByBill(rows,4205,6070,[terms]);assert.equal(partial.principalTender,4188.2);assert.equal(partial.interestPaid,16.8);
 const full=collectionTenderByBill(rows,6086.8,6070,[terms]);assert.equal(full.principalTender,6070);assert.equal(full.interestPaid,16.8);
 const scoped=applyCollectionInterestReceipt(state,{...receipt,id:"scoped",scopedBillIds:["first","next"]});assert.equal(scoped.receipts[0].interestPaid,16.8);assert.equal(scoped["sales-invoices"].find(b=>b.id==="next").paid,783.2);
});
test("all statuses include closed and returns without reintroducing collectible debt",async()=>{
 const {collectionRecordedStatus,collectionScopeSelection}=await import("../src/features/agri/payment-workspace.ts");
 const rows=[bill("open","F-1","2026-12-04",1000),bill("partial","F-2","2026-12-05",1000,500),bill("closed","F-3","2026-12-06",1000,1000),bill("returned","P-1","2026-12-07",1000,0,{returnedAmount:1000}),bill("partreturn","P-2","2026-12-08",1000,0,{returnedAmount:300}),bill("cancel","P-3","2026-12-09",1000,0,{status:"Cancelled"})];
 const table=collectionWorkspaceRows(rows,receiptAllocationPreview(rows,2200,0),true,"Rabi 2026-27");
 assert.equal(scopedCollectionRows(table,"all",true).length,6);
 assert.deepEqual(scopedCollectionRows(table,"all",true,"","all","returned").map(r=>r.id),["returned","partreturn"]);
 assert.deepEqual(scopedCollectionRows(table,"all",true,"","all","closed").map(r=>r.id),["closed"]);
 assert.equal(collectionRecordedStatus(table.find(r=>r.id==="returned")),"returned");
 assert.deepEqual(collectionScopeSelection(rows,"all","Rabi 2026-27","",2200,"2026-12-27").ids,["open","partial","partreturn"]);
 assert.equal(table.find(r=>r.id==="returned").due,0);
 assert.equal(table.find(r=>r.id==="partreturn").due,700);
});
test("user's interest-first cases, including payment smaller than interest, and exact reversal",async()=>{
 const {applyCollectionInterestReceipt,applyEffects,reversePostedReceipt,reversePostedSettlement}=await import("../src/features/agri/store.ts");
 const {todayIso,dueOf}=await import("../src/features/agri/format.ts");
 const {openInterestCharges,groupedReceiptInterest,billInterestBalanceIndex}=await import("../src/features/agri/ledger-interest.ts");
 const {collectionScopeSelection,collectionRowsWithInterest}=await import("../src/features/agri/payment-workspace.ts");
 const {receiptPostingProblem}=await import("../src/features/agri/farmer-ledger-model.ts");
 const today=todayIso(),ago=new Date(Date.parse(today+"T00:00:00Z")-30*86400000).toISOString().slice(0,10);
 for(const [principal,interest,payment,expectedPrincipal,expectedInterest] of [[50000,4000,27000,23000,4000],[5000,1000,2000,1000,1000],[5000,1000,200,0,200]]){
  const b=bill("one","F-1",ago,principal);
  const s={customers:[{id:"qa",name:"QA",firmId:"main",balance:principal}],receipts:[],settlements:[],"sales-invoices":[b],products:[]};
  const r={id:"receipt",firmId:"main",customer:"QA",date:today,amount:payment,mode:"Cash",scopedBillIds:["one"],collectionInterestEntries:[{invoiceId:"one",mode:"fixed",value:String(interest),due:principal,amount:interest}]};
  const saved=applyCollectionInterestReceipt(s,r);
  assert.notEqual(saved,s);assert.equal(saved.customers[0].balance,principal+interest-payment);
  assert.equal(saved.receipts[0].principalPaid,expectedPrincipal);assert.equal(saved.receipts[0].interestPaid,expectedInterest);
  assert.equal(dueOf(saved["sales-invoices"][0]),principal-expectedPrincipal);
  assert.equal(openInterestCharges(saved.settlements,saved.receipts,"QA","main")[0].due,interest-expectedInterest);
  assert.equal(groupedReceiptInterest(saved.settlements,saved.receipts).byReceipt.get("receipt").amount,interest);
  assert.equal(groupedReceiptInterest(saved.settlements,[{...saved.receipts[0],firmId:"other"}]).grouped.size,0);
  assert.equal(billInterestBalanceIndex(saved.settlements,saved.receipts,"QA","main").get("one").due,interest-expectedInterest);
  if(payment<interest){
    const pay={id:"later",firmId:"main",customer:"QA",date:today,amount:500,mode:"UPI",reference:"qa-ref",scopedBillIds:["one"]};
    assert.equal(receiptPostingProblem(saved,pay),"");
    const paid=applyEffects({...saved,receipts:[pay,...saved.receipts]},"receipts",pay);
    assert.equal(paid.receipts[0].interestPaid,500);assert.equal(paid.receipts[0].principalPaid,0);
    assert.equal(paid.customers[0].balance,principal+interest-payment-500);
    assert.equal(reversePostedReceipt(paid,"later").customers[0].balance,saved.customers[0].balance);
  }
  assert.equal(reversePostedSettlement(saved,saved.settlements[0].id).customers[0].balance,principal);
 }
 // A legacy principal-closed bill with assessed interest is still payable, not a second sale.
 const b=bill("one","F-1",ago,5000,5000);
 const s={customers:[{id:"qa",name:"QA",firmId:"main",balance:1000}],receipts:[],settlements:[{id:"charge",firmId:"main",customer:"QA",date:today,interest:1000,interestBillBreakdown:[{id:"one",no:"F-1",interest:1000}]}],"sales-invoices":[b],products:[]};
 const prior=new Map([["one",1000]]);
 assert.equal(collectionScopeSelection([b],"all","Rabi 2026-27","",1000,today,prior).due,1000);
 const grid=collectionRowsWithInterest(collectionWorkspaceRows([b],receiptAllocationPreview([b],0,0),true,"Rabi 2026-27"),[],[],today,prior);
 assert.equal(scopedCollectionRows(grid,"all",true,"","all","outstanding").length,1);
 const r={id:"pay",customer:"QA",firmId:"main",amount:1000,date:today,mode:"Cash",scopedBillIds:["one"]};
 assert.equal(receiptPostingProblem(s,r),"");
 const saved=applyEffects({...s,receipts:[r]},"receipts",r);
 assert.equal(saved.receipts[0].interestPaid,1000);assert.equal(saved.receipts[0].principalPaid,0);assert.equal(saved.customers[0].balance,0);
});
test("multiple selected bills clear all interest first, then oldest principal only",async()=>{
 const {applyCollectionInterestReceipt}=await import("../src/features/agri/store.ts");
 const {todayIso}=await import("../src/features/agri/format.ts");
 const today=todayIso(),ago=n=>new Date(Date.parse(today+"T00:00:00Z")-n*86400000).toISOString().slice(0,10);
 const rows=[bill("one","F-1",ago(60),5000),bill("two","S-1",ago(30),7000),bill("closed","P-1",ago(20),1000,1000)];
 const s={customers:[{id:"qa",name:"QA",firmId:"main",balance:12000}],receipts:[],settlements:[],"sales-invoices":rows,products:[]};
 const saved=applyCollectionInterestReceipt(s,{id:"r",customer:"QA",firmId:"main",amount:7000,date:today,mode:"Cash",collectionInterestEntries:[{invoiceId:"one",mode:"fixed",value:"500",due:5000,amount:500},{invoiceId:"two",mode:"fixed",value:"1000",due:7000,amount:1000}]});
 assert.equal(saved.receipts[0].interestPaid,1500);assert.equal(saved.receipts[0].principalPaid,5500);
 assert.deepEqual(saved["sales-invoices"].map(b=>b.paid),[5000,500,1000]);assert.equal(saved.customers[0].balance,6500);
});
test("receipt action resolves exact linked settlement and rejects unrelated or ambiguous links",async()=>{
 const {linkedReceiptSettlement}=await import("../src/features/agri/farmer-ledger-model.ts");
 const r={id:"r",date:"2026-12-27",customer:"QA",firmId:"main"};
 const s={id:"s",receiptId:"r",date:r.date,customer:r.customer,firmId:"main"};
 assert.equal(linkedReceiptSettlement({settlements:[s,{...s,id:"foreign",firmId:"other"}]},r)?.id,"s");
 assert.equal(linkedReceiptSettlement({settlements:[{...s,firmId:"other"}]},r),undefined);
 assert.equal(linkedReceiptSettlement({settlements:[s,{...s,id:"duplicate"}]},r),undefined);
 assert.equal(linkedReceiptSettlement({settlements:[{...s,status:"Reversed"}]},r),undefined);
});
test("bill-list print keeps assessed interest separate from a new estimate and tags the correct firm",()=>{
 const b=bill("one","F-1","2026-12-01",5000,3000);
 const r=collectionWorkspaceRows([b],receiptAllocationPreview([b],2000,0),true,"Rabi 2026-27")[0];
 const doc=collectionListPrint([{...r,recordedInterest:100}],"all",{id:"qa",name:"QA",firmId:"firm-a"},"Rabi 2026-27","2026-12-28",new Map([["one",{amount:50}]]),new Map([["one",b]]));
 assert.equal(doc.collectionFirmId,"firm-a");assert.equal(doc.table.head[7],"Interest (due/est.)");
 assert.match(doc.table.rows[0][7],/100 due.*50 est\./);
 assert.match(doc.summary.find(r=>r[0]==="Recorded interest due")[1],/100/);
 assert.match(doc.summary.find(r=>r[0]==="Total due including interest")[1],/2,150/);
});
test("source firm dropdown follows all/closed/partial statuses and category search without changing payable allocation",async()=>{
 const {collectionSourceFirmOptions,collectionScopeSelection}=await import("../src/features/agri/payment-workspace.ts");
 const rows=[
  bill("o1","F-1","2026-12-01",1000,0,{sourceFirm:"ODCMS"}),
  bill("o2","P-2","2026-12-02",500,500,{sourceFirm:"ODCMS"}),
  bill("s1","F-3","2026-12-03",2000,500,{sourceFirm:"Sri Venkateswara"}),
  bill("s2","P-4","2026-12-04",900,900,{sourceFirm:"Sri Venkateswara"}),
  bill("s3","P-5","2026-12-05",300,0,{sourceFirm:"Sri Venkateswara",status:"Cancelled"})
 ];
 const table=collectionWorkspaceRows(rows,receiptAllocationPreview(rows,2500,0),true,"Rabi 2026-27");
 const opts=(status,cat="all",query="")=>collectionSourceFirmOptions(table,["ODCMS","Sri Venkateswara"],"all",query,cat,status).map(r=>[r.value,r.count,r.due]);
 assert.deepEqual(opts("all"),[["",5,2500],["ODCMS",2,1000],["Sri Venkateswara",3,1500]]);
 assert.deepEqual(opts("closed"),[["",2,0],["ODCMS",1,0],["Sri Venkateswara",1,0]]);
 assert.deepEqual(opts("partial"),[["",1,1500],["ODCMS",0,0],["Sri Venkateswara",1,1500]]);
 assert.deepEqual(opts("all","Pesticide","P-2"),[["",1,0],["ODCMS",1,0],["Sri Venkateswara",0,0]]);
 assert.deepEqual(collectionScopeSelection(rows,"all","Rabi 2026-27","ODCMS",2500,"2026-12-28").ids,["o1"]);
});

test("Collection cards use plain season labels and cash lent honors the historical source firm",async()=>{
 const {collectionPeriodLabel,collectionCashLentVouchers}=await import("../src/features/agri/payment-workspace.ts");
 assert.deepEqual(["all","current","earlier","older"].map(collectionPeriodLabel),["All bills","This season","Last season","Older bills"]);
 const customer={id:"archive-1",name:"QA",sourceImport:true};
 const orig={customer:"QA",firmId:"main",sourceImport:true,sourcePartyId:"archive-1",date:"2026-08-10",amount:500};
 const loans=[{...orig,id:"a",sourceFirm:"ODCMS"},{...orig,id:"b",sourceFirm:"Main",amount:750},{...orig,id:"c"},{...orig,id:"d",sourceFirm:"ODCMS",status:"Reversed"}];
 assert.equal(collectionCashLentVouchers(loans,customer,"main").reduce((n,v)=>n+v.amount,0),1750);
 assert.deepEqual(collectionCashLentVouchers(loans,customer,"main",undefined,"ODCMS").map(v=>v.id),["a"]);
 assert.deepEqual(collectionCashLentVouchers(loans,customer,"main",undefined,"Main").map(v=>v.id),["b"]);
});

test("imported bills never get a duplicate interest charge in same calendar year; next year starts after last assessment",async()=>{
 const {collectionGridInterestQuote}=await import("../src/features/agri/payment-workspace.ts");
 const b=bill("f","P-1","2026-01-01",10000,2000,{sourceImport:true,sourceTotal:10000,sourceDue:8000});
 const c={id:"c",name:"QA",firmId:"main"},r=collectionWorkspaceRows([b],receiptAllocationPreview([b],8000,0),true,"Rabi 2026-27")[0];
 const old={id:"i",customer:"QA",firmId:"main",date:"2026-12-01",interest:100,interestBillBreakdown:[{id:"f",interest:100}],status:"Posted"};
 const rate={mode:"monthly",value:"2"};
 assert.equal(collectionGridInterestQuote(r,rate,"2026-12-29",b,c,[],[old],[]).amount,null);
 assert.equal(collectionGridInterestQuote(r,rate,"2027-01-01",b,c,[],[old],[]).amount,165.33);
 assert.equal(collectionGridInterestQuote(r,rate,"2027-01-01",b,c,[],[old],[]).days,31);
 assert.equal(collectionGridInterestQuote(r,{mode:"fixed",value:"20"},"2026-12-01",b,c,[],[old],[]).amount,null);
 assert.ok(collectionGridInterestQuote(r,rate,"2026-12-29",b,c,[],[{...old,status:"Reversed"}],[]).amount>0);
});

test("whole account breakdown preserves unselected invoice dues as invoices, not cash lent or other dues",async()=>{
 const {collectionAccountBreakdown}=await import("../src/features/agri/payment-workspace.ts");
 const one=bill("single","P-1","2026-10-01",800);
 const preview=receiptAllocationPreview([one],484654,800,undefined,["single"]);
 const summary=collectionAccountBreakdown(preview,484654,0,0,484654);
 assert.deepEqual(summary.rows,[{key:"bills",label:"Outstanding invoices",before:484654,applied:800,after:483854}]);
 assert.deepEqual(summary.total,{before:484654,applied:800,after:483854});
});


test("Selected imported bill print shows original source, farmer details, full balance and unsaved payment without using another firm",async()=>{
 const {collectionListPrint,collectionWorkspaceRows,collectionPrintSourceShop}=await import("../src/features/agri/payment-workspace.ts");
 const b=bill("od","RAB26-27461","2026-12-25",2970,0,{sourceImport:true,sourceFirm:"ODCMS",sourceDue:2970,sourceTotal:2970,lines:[{product:"Urea",qty:9,rate:330,unit:"Bag",sourceAmount:2970,batch:"B1",company:"QA"}]});
 const rows=collectionWorkspaceRows([b],receiptAllocationPreview([b],5000,1000,undefined,["od"]),true,"Rabi 2026-27");
 const farmer={id:"qa",name:"QA Farmer",sourceImport:true,firmId:"main",phone:"9000000000",village:"QA Village"};
 const opt={paymentDate:"2026-12-29",method:"Cash",interest:100,applied:1000,remaining:2070,accountBefore:5000,accountAfter:4100,printedTime:"08:30 pm"};
 const doc=collectionListPrint(rows,"all",farmer,"Rabi 2026-27","2026-12-29",new Map(),new Map([[b.id,b]]),opt);
 assert.equal(doc.sourceReferenceFirm,"ODCMS");assert.equal(doc.number,"RAB26-27461");assert.equal(doc.collectionSingleBill,true);assert.match(doc.partyLines.join(" "),/9000000000.*QA Village/);assert.equal(doc.collectionItems[0][0].quantity,9);
 assert.match(doc.summary.find(r=>r[0]==="Total to pay")[1],/3,070/);assert.match(doc.summary.find(r=>r[0]==="Interest added")[1],/100/);assert.equal(doc.summary.some(r=>r[0].includes("Farmer total")||r[0].includes("Payment entered")),false);assert.match(doc.note,/not a payment receipt/);
 const shop={id:"s",shopName:"Sri Venkateswara Agro",bankName:"Wrong bank"},od={id:"o",shopName:"ODCMS",bankName:"Correct bank"};
 assert.equal(collectionPrintSourceShop("ODCMS",[shop]),undefined);assert.equal(collectionPrintSourceShop("ODCMS",[shop,od]),od);assert.equal(collectionPrintSourceShop("ODCMS",[od,{...od,id:"duplicate"}]),undefined);
 const invalid=collectionListPrint(rows,"all",farmer,"Rabi 2026-27","2026-12-29",new Map(),new Map([[b.id,b]]),{...opt,interest:0,applied:null,remaining:null,accountAfter:null});
 assert.equal(invalid.summary.some(r=>r[0].includes("Interest")||r[0].includes("Payment entered")),false);assert.equal(invalid.summary.length,4);assert.match(invalid.summary.find(r=>r[0]==="Balance")[1],/2,970/);
});

test("Single bill A5 print separates previous and current balances from selected payable, exact source firm only",async()=>{
 const {collectionListPrint,collectionWorkspaceRows}=await import("../src/features/agri/payment-workspace.ts");
 const farmer={id:"qa",name:"QA Farmer",sourceImport:true,firmId:"main"};
 const b=bill("od","RAB26-27461","2026-12-25",2970,0,{customer:farmer.name,firmId:"main",sourceImport:true,sourceFirm:"ODCMS",sourceDue:2970,sourceTotal:2970,sourcePreviousBillDue:1200,lines:[{product:"QA Urea",qty:9,rate:330,unit:"Bag",sourceAmount:2970,sourceTax:0,batch:"QA B1",company:"QA Supplier"}]});
 const other={...b,id:"old",no:"OD-OLD",date:"2026-12-20",sourceDue:900,sourceTotal:1000,paid:100};
 const cross={...b,id:"sri",sourceFirm:"Sri Venkateswara",sourceTotal:50000,sourceDue:50000};
 const cancelled={...b,id:"cancel",status:"Cancelled",sourceTotal:1000,sourceDue:1000};
 const otherFarmer={...b,id:"other",customer:"Other",sourceDue:5000,sourceTotal:5000};
 const opt={paymentDate:"2026-12-29",method:"Cash",interest:100,applied:1000,remaining:2070,accountBefore:54930,accountAfter:53930,printedTime:"08:30 pm"};
 const rows=collectionWorkspaceRows([b],receiptAllocationPreview([b],b.sourceDue,0),true,"Rabi 2026-27");
 const doc=collectionListPrint(rows,"all",farmer,"Rabi 2026-27","2026-12-29",new Map(),new Map([b,other,cross,cancelled,otherFarmer].map(x=>[x.id,x])),opt);
 assert.equal(doc.date,"2026-12-25");assert.equal(doc.collectionSingleBill,true);assert.equal(doc.collectionAccountFirm,"ODCMS");
 assert.deepEqual(doc.collectionAccountSummary.map(r=>r[0]),["Old Balance","Current Balance"]);assert.match(doc.collectionAccountSummary[0][1],/900/);assert.match(doc.collectionAccountSummary[1][1],/3,870/);
 assert.match(doc.summary.find(r=>r[0]==="Bill Amount")[1],/2,970/);
 assert.match(doc.summary.find(r=>r[0]==="Balance")[1],/2,970/);
 assert.match(doc.summary.find(r=>r[0]==="Total to pay")[1],/3,070/);
 assert.ok(!JSON.stringify(doc).includes("50,000"));assert.equal(doc.table.rows.length,1);
 const {invoiceBatchPreview}=await import("../src/features/agri/invoice-pdf.ts");
 assert.ok(doc.sourceInvoice);for(const design of ["Design 1 - Classic","Design 2 - Modern","Design 3 - Compact","Design 4 - Ledger","Design 5 - Agri Green"]){const out=await invoiceBatchPreview([doc.sourceInvoice],{"sales-invoices":[b,other,cross,cancelled],customers:[farmer],shop:[{id:"s",shopName:"ODCMS"}]},"A5",{design,orientation:"portrait"});assert.ok(out);assert.equal(out.width,419.53);const text=out.pages.join(" ");assert.match(text,/BILL DETAILS/);assert.match(text,/Old Balance/);assert.match(text,/3,870/);assert.match(text,/3,070/);assert.match(text,/QA Urea/);assert.doesNotMatch(text,/50,000/);}
 const unknown={...other,sourceDue:undefined};const unverified=collectionListPrint(rows,"all",farmer,"Rabi 2026-27","2026-12-29",new Map(),new Map([[b.id,{...b,sourcePreviousBillDue:undefined}],[unknown.id,unknown]]),opt);
 assert.deepEqual(unverified.collectionAccountSummary.map(x=>x[1]),["Not recorded","Not recorded"]);
 assert.match(unverified.summary.find(r=>r[0]==="Total to pay")[1],/3,070/);
});


test("Paid KPI and firm labels show actual settled amounts, other filters show due",async()=>{
 const {collectionFilteredSummary,collectionSourceFirmOptions}=await import("../src/features/agri/payment-workspace.ts");
 const rows=[bill("1","F-1","2026-12-01",1200,1200,{sourceFirm:"ODCMS"}),bill("2","P-2","2026-08-01",700,700,{sourceFirm:"Sri Venkateswara"}),bill("3","F-3","2026-12-01",1000,100,{sourceFirm:"ODCMS"}),bill("4","P-4","2026-12-01",300,0,{status:"Cancelled",sourceFirm:"ODCMS"})];
 const table=collectionWorkspaceRows(rows,receiptAllocationPreview(rows,900,0),true,"Rabi 2026-27");
 const closed=scopedCollectionRows(table,"all",true,"","all","closed");
 assert.deepEqual(collectionFilteredSummary(closed,"closed"),{count:2,billed:1900,due:0,settled:1900,amount:1900,amountLabel:"paid"});
 assert.equal(collectionFilteredSummary(scopedCollectionRows(table,"current",true,"","all","closed"),"closed").amount,1200);
 assert.equal(collectionFilteredSummary(scopedCollectionRows(table,"all",true,"F-1","all","closed"),"closed").amount,1200);
 assert.equal(collectionFilteredSummary(scopedCollectionRows(table,"all",true,"","all","outstanding"),"outstanding").amount,900);
 assert.equal(collectionFilteredSummary([], "closed").amount,0);
 const firms=collectionSourceFirmOptions(table,["ODCMS","Sri Venkateswara"],"all","","all","closed");
 assert.deepEqual(firms.map(f=>[f.count,f.due,f.amount,f.amountLabel]),[[2,0,1900,"paid"],[1,0,1200,"paid"],[1,0,700,"paid"]]);
 assert.match(firms[0].label,/1,900 paid/);
});


test("Whole account recorded totals separate listed invoice dues and net other balance",async()=>{
 const {collectionRecordedAccountSummary}=await import("../src/features/agri/payment-workspace.ts");
 assert.deepEqual(collectionRecordedAccountSummary(555440,192040,0),{total:555440,billDue:192040,other:363400});
 assert.deepEqual(collectionRecordedAccountSummary(1750.75,1000,150.25),{total:1750.75,billDue:1150.25,other:600.5});
 assert.deepEqual(collectionRecordedAccountSummary(900,1000,0),{total:900,billDue:1000,other:-100});
 assert.deepEqual(collectionRecordedAccountSummary(-100,0,0),{total:-100,billDue:0,other:-100});
});


test("Collection category index preserves direct catalog classification across 220 mixed or archived bills",async()=>{
 const {ledgerBillClass}=await import("../src/features/agri/inside-ledger-ui.ts");
 const products=Array.from({length:767},(_,i)=>({id:"p"+i,name:"Product "+i,category:["Fertilizer","Pesticide","Seed"][i%3]}));
 products.push({id:"conflict",name:" PRODUCT  1 ",category:"Seed"});
 const rows=Array.from({length:220},(_,i)=>bill("b"+i,i%4===0?"F-"+i:"Bill-"+i,"2026-12-01",600,0,{sourceImport:i%4===0,lines:[0,1,2].map(j=>({product:"Product "+((i+j*110)%767),qty:1,rate:200,gst:0,category:j===1&&i%5===0?"Fertilizer":undefined}))}));
 const table=collectionWorkspaceRows(rows,receiptAllocationPreview(rows,132000,0),true,"Rabi 2026-27",products),byId=new Map(table.map(r=>[r.id,r]));
 for(const r of rows)assert.equal(byId.get(r.id).category,ledgerBillClass(r,products));
 assert.equal(table.length,220);
 assert.equal(table.reduce((n,r)=>n+r.due,0),132000);
});


test("Selected period loads precisely its own invoices, with older due only before last season",()=>{
 const rows=[bill("c","F-1","2026-12-01",1000),bill("l","F-2","2026-07-01",2000),bill("o","F-3","2025-12-01",3000),bill("p","F-4","2025-12-01",500,500)];
 const table=collectionWorkspaceRows(rows,receiptAllocationPreview(rows,6000,0),true,"Rabi 2026-27");
 for(const [scope,ids,due] of [["current",["c"],1000],["earlier",["l"],2000],["older",["o"],3000]]){const found=scopedCollectionRows(table,scope,true,"","all","outstanding");assert.deepEqual(found.map(x=>x.id),ids);assert.equal(found.reduce((n,x)=>n+x.due,0),due);}
 assert.deepEqual(scopedCollectionRows(table,"older",true,"","all","closed").map(x=>x.id),["p"]);
});

test("Dated other dues contribute to total and season cards without adding invoice rows or changing payment targets",async()=>{
 const {collectionPeriodOtherRows,collectionPeriodDueSummary,collectionScopeSelection}=await import("../src/features/agri/payment-workspace.ts");
 const bills=[bill("cur","F-1","2026-12-01",131070),bill("last","F-2","2026-07-01",60970)];
 const rows=collectionWorkspaceRows(bills,receiptAllocationPreview(bills,555440,0),true,"Rabi 2026-27");
 const debit=[{id:"old-payment",date:"2026-05-27",amount:162000},{id:"missing-sale",date:"2025-06-09",amount:11400},{id:"last-payment",date:"2026-07-03",amount:190000}];
 const summarize=(scope,status="outstanding",query="",category="all",firm="")=>collectionPeriodDueSummary(scopedCollectionRows(rows,scope,true,query,category,status),status,collectionPeriodOtherRows(debit,scope,"Rabi 2026-27",firm,query,category,status));
 assert.deepEqual(["all","current","earlier","older"].map(s=>summarize(s).amount),[555440,131070,250970,173400]);
 assert.deepEqual(["all","current","earlier","older"].map(s=>summarize(s).count),[2,1,1,0]);
 assert.equal(summarize("older").otherCount,2);
 assert.equal(summarize("all","closed").other,0);
 assert.equal(summarize("all","partial").other,0);
 assert.equal(summarize("all","outstanding","F-1").other,0);
 assert.equal(summarize("all","outstanding","","Fertilizer").other,0);
 assert.equal(summarize("all","outstanding","","all","Unknown firm").other,0);
 assert.equal(collectionScopeSelection(bills,"older","Rabi 2026-27","",555440,"2027-01-01").collectable,0);
});

test("Reusable currency formatters preserve exact original Indian number formatting",async()=>{
 const {money,num}=await import("../src/features/agri/format.ts");
 const samples=[undefined,null,"","123.52","abc",-0,-0.005,-0.001,-100000.995,0,0.004999,0.005,1.999,100000.12,555440,19497743.46,Infinity,NaN,...Array.from({length:1200},(_,i)=>(i-600)*521.139)];
 for(const sample of samples){
   const amount=num(sample),hasPaise=Math.round(amount*100)%100!==0;
   assert.equal(money(sample),"₹ "+amount.toLocaleString("en-IN",{minimumFractionDigits:hasPaise?2:0,maximumFractionDigits:2}));
 }
});
