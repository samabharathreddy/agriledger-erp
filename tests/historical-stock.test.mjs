import test from "node:test";
import assert from "node:assert/strict";
import {registerHooks} from "node:module";
registerHooks({resolve(s,c,n){try{return n(s,c)}catch(e){if(s.startsWith(".")&&e.code==="ERR_MODULE_NOT_FOUND")return n(s+".ts",c);throw e}}});
const {
 HISTORICAL_STOCK_OPENINGS,HISTORICAL_STOCK_MOVEMENTS,
 historicalStockRows,historicalStockChangePlan,historicalStockKey,
 historicalStockOpeningProblem,applyHistoricalStockOpening,
 historicalStockAdjustmentProblem,applyHistoricalStockAdjustment,
 applyHistoricalStockMovement
}=await import("../src/features/agri/historical-stock.ts");
const {historicalEditInput,applyHistoricalBillEdit,historicalEditPlan}=await import("../src/features/agri/historical-bill-edit.ts");
const at="2026-12-28T18:40:00Z",by="QA";
const line={product:"QA Seed",batch:"B1",unit:"Bag",qty:5,rate:100,gst:0,sourceAmount:500,sourceTax:0};
const old={id:"old-a",firmId:"main",sourceImport:true,sourceFirm:"Sri Venkateswara",no:"A1",date:"2026-12-28",customer:"QA Farmer",status:"Credit",sourceTotal:500,sourceDue:500,sourceTaxable:500,sourceTax:0,paid:0,lines:[line]};
const other={...old,id:"old-b",sourceFirm:"ODCMS",no:"B1"};
const store={"sales-invoices":[old,other],customers:[{id:"c",firmId:"main",sourceImport:true,name:old.customer,balance:1000}],products:[{id:"demo-p",name:line.product,stock:20}],batches:[{id:"demo-b",product:line.product,batchNo:line.batch,qty:20}]};
const key=historicalStockKey(old,line),otherKey=historicalStockKey(other,line);
const move=(s,delta,id="test-op",invoice=old)=>applyHistoricalStockMovement(s,invoice,id,"Test stock movement",[{line,delta}],by,at,"QA working-copy transaction");
const opening=(s,q,invoice=old,id="opening-a")=>applyHistoricalStockOpening(s,{...historicalStockKey(invoice,line),id,version:0,openingQty:q,reason:"Set test opening"},by,at);
const row=(s,firm=old.sourceFirm)=>historicalStockRows(s).find(r=>r.sourceFirm===firm&&r.product===line.product&&r.batch===line.batch);
test("Pending imported movements do not manufacture an opening or alter demo inventory",()=>{
 const next=move(store,2);
 assert.equal(row(next).opening,null);assert.equal(row(next).balance,null);assert.equal(row(next).delta,2);
 assert.equal(row(next,other.sourceFirm).delta,0);assert.equal(next.products,store.products);assert.equal(next.batches,store.batches);assert.equal(next["sales-invoices"],store["sales-invoices"]);
 assert.equal(next[HISTORICAL_STOCK_MOVEMENTS][0].sourceFirm,old.sourceFirm);assert.equal(next[HISTORICAL_STOCK_MOVEMENTS][0].history[0].details.at(-1),"Invoice: A1");
 assert.equal(move(next,2),next);
 const reversed=move(next,-2,"return-reverse");assert.equal(row(reversed).delta,0);assert.equal(row(reversed).balance,null);
});
test("Explicit independent openings, corrections and return reversals reconcile exact working stock",()=>{
 let s=opening(store,3);s=opening(s,10,other,"opening-b");
 assert.equal(row(s).balance,3);assert.equal(row(s,other.sourceFirm).balance,10);
 s=move(s,-2,"bill-edit");assert.equal(row(s).balance,1);
 assert.match(historicalStockChangePlan(s,old,[{line,delta:-2}]).problem,/Insufficient working stock/);
 assert.equal(move(s,-2,"cannot-negative"),s);
 s=move(s,1,"return");assert.equal(row(s).balance,2);
 s=move(s,-1,"return-reverse");assert.equal(row(s).balance,1);
 s=move(s,4,"cancel");assert.equal(row(s).balance,5);
 assert.equal(row(s,other.sourceFirm).balance,10);
 assert.equal(move(s,4,"cancel"),s);
 assert.equal(s.products,store.products);assert.equal(s.batches,store.batches);
});
test("Opening entered after pending movements must support every previous stock movement",()=>{
 let s=move(store,-4,"sale");s=move(s,5,"return");
 const request={...key,id:"opening-late",version:0,openingQty:0,reason:"Baseline test"};
 assert.equal(row(s).balance,null);assert.equal(row(s).delta,1);
 assert.match(historicalStockOpeningProblem(s,request),/earlier test stock movement negative/);
 assert.equal(applyHistoricalStockOpening(s,request,by,at),s);
 const saved=applyHistoricalStockOpening(s,{...request,openingQty:4},by,at);
 assert.equal(row(saved).balance,5);assert.equal(row(saved).opening,4);assert.equal(saved[HISTORICAL_STOCK_OPENINGS][0].version,1);
 assert.match(historicalStockOpeningProblem(saved,{...request,openingQty:5}),/changed/);
});
test("Manual adjustment persists a separate audited delta with stale and duplicate requests guarded",()=>{
 let s=opening(store,3);
 const req={...key,id:"admin-adjust",expectedBalance:3,newBalance:9,reason:"Test counted stock"};
 assert.equal(historicalStockAdjustmentProblem(s,req),"");
 const next=applyHistoricalStockAdjustment(s,req,by,at);
 assert.equal(row(next).balance,9);assert.equal(row(next).opening,3);assert.equal(row(next).delta,6);
 assert.equal(next[HISTORICAL_STOCK_MOVEMENTS][0].kind,"Test stock adjustment");
 assert.equal(applyHistoricalStockAdjustment(next,req,by,at),next);
 assert.match(historicalStockAdjustmentProblem(next,{...req,newBalance:-1}),/nonnegative/);
 assert.equal(row(next,other.sourceFirm).opening,null);
});
test("Quantity edit writes source-firm stock movement, exact invoice/ledger, no duplicate",()=>{
 let s=opening(store,3);const req=historicalEditInput(old,"old-qty-edit");req.reason="Correct quantity from five to seven";req.items[0].qty="7";
 const next=applyHistoricalBillEdit(s,req,by,at);assert.equal(row(next).delta,-2);assert.equal(row(next).balance,1);assert.equal(row(next,other.sourceFirm).delta,0);
 assert.equal(next.customers[0].balance,1200);assert.equal(next["sales-invoices"][0].sourceTotal,500);assert.equal(next["sales-invoices"][0].historicalAmountDelta,200);
 assert.equal(applyHistoricalBillEdit(next,req,by,at),next);
 const corrected=next["sales-invoices"][0];const tooMuch=historicalEditInput(corrected,"old-qty-too-big");tooMuch.reason="Test insufficient stock";tooMuch.items[0].qty="9";assert.match(historicalEditPlan(next,tooMuch).problem,/Insufficient working stock/);
 assert.equal(applyHistoricalBillEdit(next,tooMuch,by,at),next);
 const lower=historicalEditInput(corrected,"old-qty-down");lower.reason="Correct quantity down";lower.items[0].qty="4";const result=applyHistoricalBillEdit(next,lower,by,at);assert.equal(row(result).balance,4);assert.equal(result.customers[0].balance,900);
});
test("Batch-only correction transfers stock without touching original money or unrelated source firms",()=>{
 let s=opening(store,3);
 const alternate={...old,id:"old-other-batch",lines:[{...line,batch:"B2"}]};
 s={...s,"sales-invoices":[...s["sales-invoices"],alternate]};
 s=applyHistoricalStockOpening(s,{...key,batch:"B2",id:"opening-batch2",version:0,openingQty:10,reason:"Set alternate test batch"},by,at);
 const req=historicalEditInput(old,"old-batch-edit");req.reason="Correct physical batch";req.items[0].batch="B2";
 const next=applyHistoricalBillEdit(s,req,by,at);
 const stocks=historicalStockRows(next).filter(r=>r.sourceFirm===old.sourceFirm&&r.product===line.product);
 assert.equal(stocks.find(r=>r.batch==="B1").balance,8);assert.equal(stocks.find(r=>r.batch==="B2").balance,5);
 assert.equal(next.customers,s.customers);assert.equal(next["sales-invoices"][0].sourceTotal,500);
 assert.equal(next.products,s.products);assert.equal(next.batches,s.batches);
});
test("New data and unmatched source identities never post to imported test stock",()=>{
 const incorrect={...old,sourceImport:false},unknown={...old,sourceFirm:""};
 assert.equal(move(store,1,"new",incorrect),store);assert.equal(move(store,1,"unknown",unknown),store);
 const req={...otherKey,sourceFirm:"Wrong shop",id:"fake-opening",version:0,openingQty:10,reason:"Unmatched"};
 assert.match(historicalStockOpeningProblem(store,req),/imported source firm/);
});
test("Imported quantity correction after a test payment preserves raw paid and adjusts only remaining due",async()=>{
 const {dueOf,totalsOf}=await import("../src/features/agri/format.ts");
 const bill={...old,historicalPaymentApplied:200,status:"Partial"};
 let s={...store,"sales-invoices":[bill,other],customers:[{...store.customers[0],balance:800}]};
 s=opening(s,10);
 const req=historicalEditInput(bill,"payment-then-edit");req.reason="One additional unit";req.items[0].qty="6";
 const next=applyHistoricalBillEdit(s,req,by,at);const updated=next["sales-invoices"][0];
 assert.equal(updated.paid,0);assert.equal(updated.historicalPaymentApplied,200);assert.equal(updated.status,"Partial");
 assert.equal(totalsOf(updated).total,600);assert.equal(dueOf(updated),400);assert.equal(next.customers[0].balance,900);assert.equal(row(next).balance,9);
 assert.match(updated.history[0].details.join(" "),/Payment unchanged — ₹ 200/);
});
