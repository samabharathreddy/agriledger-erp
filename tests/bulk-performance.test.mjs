import {registerHooks} from "node:module";
import {test} from "node:test";
import assert from "node:assert/strict";
registerHooks({resolve(s,c,n){try{return n(s,c)}catch(e){if(s.startsWith(".")&&e.code==="ERR_MODULE_NOT_FOUND")return n(s+".ts",c);throw e}}});
const {buildSalesIndex,changedStoreModules,boundedPage,firmScopedRows}=await import("../src/features/agri/bulk-performance.ts");
const {dueOf,totalsOf}=await import("../src/features/agri/format.ts");
test("17,808 bulk bills and 1,904 farmers indexed in one pass; no missing dues or bills",()=>{
 const customers=Array.from({length:1904},(_,i)=>({id:"c"+i,name:"QA "+i,creditDays:30}));
 const invoices=Array.from({length:17808},(_,i)=>({id:"i"+i,customer:"QA "+(i%1904),date:"2026-12-"+String(1+i%25).padStart(2,"0"),sourceImport:true,sourceTotal:105.25,sourceDue:i%3===0?0:46.7,status:i%3===0?"Paid":"Credit",paid:58.55}));
 const start=performance.now();const idx=buildSalesIndex(invoices,customers);const elapsed=performance.now()-start;
 console.log("bulk index:",elapsed.toFixed(1),"ms");
 assert.equal([...idx.rowsByParty.values()].reduce((n,r)=>n+r.length,0),17808);
 assert.equal([...idx.rowsByDay.values()].reduce((n,r)=>n+r.length,0),17808);
 const party="QA 100";assert.equal(Math.round(idx.dueByParty.get(party)*100),Math.round(invoices.filter(r=>r.customer===party).reduce((a,r)=>a+dueOf(r),0)*100));
 assert.equal(Math.round([...idx.salesByDay.values()].reduce((a,b)=>a+b,0)*100),Math.round(invoices.reduce((a,r)=>a+totalsOf(r).total,0)*100));
 assert.ok(elapsed<2500,"Index must be a bounded single-pass operation");
});
test("Draft change keeps sales module unchanged; scoped cache preserves array identities",()=>{
 const sales=[{id:"1",firmId:"main"},{id:"2",firmId:"other"}],customers=[{id:"c"}],old={"sales-invoices":sales,customers,drafts:[{id:"draft"}]},next={...old,drafts:[{id:"draft",amount:5}]};
 assert.deepEqual(changedStoreModules(old,next),["drafts"]);
 assert.equal(firmScopedRows(sales,"main"),firmScopedRows(sales,"main"));
 assert.deepEqual(firmScopedRows(sales,"other").map(r=>r.id),["2"]);
 assert.deepEqual(firmScopedRows([...sales,{id:"3",firmId:"main"}],"main").map(r=>r.id),["1","3"]);
});
test("Bounded pages expose all records including final partial page",()=>{
 const rows=Array.from({length:17808},(_,i)=>i); const page=boundedPage(rows,9999,50);assert.equal(page.pages,357);assert.equal(page.rows.length,8);assert.equal(page.rows.at(-1),17807);assert.equal(page.total,17808);
});
test("imported chart index uses net product sales after return, without changing the original row or count",()=>{
 const a={id:"a",no:"F1",date:"2026-12-29",status:"Paid",sourceImport:true,sourceTotal:330,sourceDue:0,paid:330,returnedAmount:330,customer:"QA",lines:[{product:"Urea",qty:1,rate:330,gst:0}]};
 const b={...a,id:"b",sourceTotal:1000,returnedAmount:100};
 const idx=buildSalesIndex([a,b],[]);assert.equal(idx.salesByDay.get(a.date),900);assert.equal(idx.rowsByDay.get(a.date).length,2);assert.equal(a.returnedAmount,330);
});
