import test from "node:test";import assert from "node:assert/strict";
import {registerHooks} from "node:module";
registerHooks({resolve(s,c,n){try{return n(s,c)}catch(e){if(s.startsWith(".")&&e.code==="ERR_MODULE_NOT_FOUND")return n(s+".ts",c);throw e}}});
const {postHistoricalWorkingSale,planHistoricalWorkingSale,isHistoricalWorkingSale}=await import("../src/features/agri/historical-working-sale.ts");
const {historicalStockRows,applyHistoricalStockOpening}=await import("../src/features/agri/historical-stock.ts");
const {ledgerBillTotals}=await import("../src/features/agri/farmer-ledger-model.ts");
const {dueOf}=await import("../src/features/agri/format.ts");
const {reverseHistoricalReceipt}=await import("../src/features/agri/historical-payment.ts");
const line={product:"QA product",batch:"B1",unit:"Bag",qty:1,rate:100,gst:0,sourceAmount:100,sourceTax:0};
const base={customers:[{id:"c",name:"QA Farmer",balance:1000,sourceImport:true}], "sales-invoices":[{id:"old",no:"123",customer:"QA Farmer",sourceImport:true,sourceFirm:"Sri",sourceTotal:1000,sourceDue:1000,paid:0,date:"2026-12-01",status:"Credit",lines:[{...line,qty:10,sourceAmount:1000}]}],receipts:[]};
const at="2026-12-29T00:00:00Z",now="2026-12-29";
const opening=()=>{const key=historicalStockRows(base)[0];return applyHistoricalStockOpening(base,{...key,id:"opening",version:0,openingQty:10,reason:"QA opening"},"QA",at)};
const newLine=({sourceAmount,sourceTax,...rest})=>rest;
const row=(id="new",qty=2,paid=0)=>({id,no:id,customer:"QA Farmer",date:now,lines:[{...newLine(line),qty}],paid,cashAtBilling:paid,discount:0,freight:0,interest:0,roundOffOn:false,interestIncluded:true,payMode:paid?"Cash":"Credit"});
const req=(rows=[row()])=>({id:"group",customerId:"c",firmId:"main",sourceFirm:"Sri",rows});
const post=(s,r=req())=>postHistoricalWorkingSale(s,r,"QA",at,now);
test("imported farmer can post a normal new credit bill against verified working stock",()=>{const s=opening(),next=post(s);assert.notEqual(s,next);assert.equal(next.customers[0].balance,1200);assert.equal(dueOf(next["sales-invoices"][0]),200);assert.equal(ledgerBillTotals(next["sales-invoices"]).billed,1200);assert.equal(historicalStockRows(next)[0].balance,8);assert(isHistoricalWorkingSale(next["sales-invoices"][0]));assert.deepEqual(next["sales-invoices"][1],base["sales-invoices"][0]);assert.equal(next.receipts.length,0)});
test("partial at-billing payment is a separate exact receipt linked to invoice",()=>{const s=post(opening(),req([row("new",2,75)]));assert.equal(s.customers[0].balance,1125);const b=s["sales-invoices"][0];assert.equal(dueOf(b),125);assert.equal(s.receipts[0].amount,75);assert.equal(s.receipts[0].postedAllocations[0].invoiceId,b.id);const rev=reverseHistoricalReceipt(s,s.receipts[0],"QA",at);assert.equal(rev.customers[0].balance,1200);assert.equal(dueOf(rev["sales-invoices"][0]),200);assert.equal(historicalStockRows(rev)[0].balance,8);});
test("unknown opening and insufficient aggregate stock never invent sellable goods",()=>{assert.match(planHistoricalWorkingSale(base,req(),now).problem,/opening stock/);const s=opening();assert.equal(post(s,req([row("a",6),row("b",5)])),s);});
test("same request and duplicate bill numbers cannot post twice",()=>{const s=post(opening());assert.equal(post(s),s);const duplicate=opening();assert.equal(post(duplicate,req([row("a"),row("a")])),duplicate);});
test("wrong source firm, wrong batch, duplicate party, excess amount rejected",()=>{const s=opening();for(const r of [{...req(),sourceFirm:"ODCMS"},req([{...row(),lines:[{...newLine(line),batch:"wrong"}]}]),req([row("new",2,201)])])assert.equal(post(s,r),s);const dup={...s,customers:[...s.customers,{...s.customers[0],id:"other"}]};assert.equal(post(dup),dup)});
test("valid multi-category batch posts all rows and accurate stock/cash",()=>{const s=post(opening(),req([row("a",2,100),row("b",3,0)]));assert.equal(s.customers[0].balance,1400);assert.equal(historicalStockRows(s)[0].balance,5);assert.equal(s.receipts.length,1);assert.equal(s["sales-invoices"].length,3);assert.equal(ledgerBillTotals(s["sales-invoices"]).due,1400)});
test("sale catalogue never uses demo stock and marks an unknown opening separately",async()=>{const {historicalWorkingSaleCatalog}=await import("../src/features/agri/historical-working-sale.ts");const s={...base,products:[{id:"demo",name:"Fake Stock",stock:1000}]};const a=historicalWorkingSaleCatalog(s,"main","Sri",now);assert.equal(a.products.length,1);assert.equal(a.products[0].name,"QA product");assert.equal(a.products[0].stock,0);assert.equal(a.products[0].openingRequired,true);const b=historicalWorkingSaleCatalog(opening(),"main","Sri",now);assert.equal(b.products[0].stock,10);assert.equal(b.products[0].sellPrice,100);assert.equal(b.batches[0].batchNo,"B1");assert.equal(historicalWorkingSaleCatalog(s,"main","ODCMS",now).products.length,0);});
test("cash and UPI split produces two distinct receipts and exact outstanding",()=>{const x={...row("new",2,125),payMode:"Split (Cash ₹ 75 + UPI ₹ 50)",payments:{cash:75,upi:50}};const s=post(opening(),req([x]));assert.equal(s.customers[0].balance,1075);assert.equal(dueOf(s["sales-invoices"][0]),75);assert.deepEqual(s.receipts.map(r=>[r.mode,r.amount,r.balanceBefore,r.balanceAfter]),[["Cash",75,1200,1125],["UPI",50,1125,1075]]);assert.notEqual(s.receipts[0].no,s.receipts[1].no);});
test("source product classification uses the same verified invoice-series and item evidence as ledger",async()=>{const {historicalWorkingSaleCatalog}=await import("../src/features/agri/historical-working-sale.ts");const s={...base,"sales-invoices":[{...base["sales-invoices"][0],no:"ODCMS1817",sourceFirm:"ODCMS",lines:[{...line,product:"UREA-ODCM'S",category:""}]}]};assert.equal(historicalWorkingSaleCatalog(s,"main","ODCMS",now).products[0].category,"Fertilizer");const sri={...s,"sales-invoices":[{...s["sales-invoices"][0],no:"13573",sourceFirm:"Sri Venkateswara",lines:[{...line,product:"SUNPHATE",category:""}]}]};assert.equal(historicalWorkingSaleCatalog(sri,"main","Sri Venkateswara",now).products[0].category,"Pesticide");});

test("imported workspace draft tabs exclude unrelated sample farmers and stale native edits",async()=>{
 const {historicalOpenDraftBelongs}=await import("../src/features/agri/historical-working-sale.ts");
 const sample={customer:"Unrelated demo",items:[{product:"test"}]},valid={customer:base.customers[0].name,historicalSourceFirm:"Sri",items:[]};
 assert.equal(historicalOpenDraftBelongs(base,sample),false);
 assert.equal(historicalOpenDraftBelongs(base,{...valid,editingInvoiceId:"native"}),false);
 assert.equal(historicalOpenDraftBelongs(base,valid),true);
 assert.equal(historicalOpenDraftBelongs(base,{customer:"Walk-in customer",items:[]}),true);
 assert.equal(historicalOpenDraftBelongs(base,{...valid,historicalSourceFirm:"Other"}),false);
});

test("duplicate imported invoice creates a new unsigned no-payment draft; no original identity, tax snapshots or expiry copied",async()=>{
 const {historicalDuplicateDraft}=await import("../src/features/agri/historical-working-sale.ts");
 const source={...base["sales-invoices"][0],paid:1000,status:"Paid",date:"2024-01-01",lines:[{...line,qty:2,sourceAmount:200,expiry:"2024-02-01"}]};
 const s={...base,"sales-invoices":[source]};
 const original=JSON.stringify(s),draft=historicalDuplicateDraft(s,"old","main",now);
 assert.equal(draft.customer,"QA Farmer");assert.equal(draft.historicalSourceFirm,"Sri");assert.equal(draft.date,now);assert.equal(draft.received,0);assert.equal(draft.payMode,"Credit");
 assert.equal(draft.items[0].qty,2);assert.equal(draft.items[0].price,100);assert.equal(draft.items[0].batch,"");assert.equal(draft.items[0].exp,"");assert.equal(draft.items[0].sourceAmount,undefined);
 assert.equal(draft.id,undefined);assert.equal(draft.no,undefined);assert.equal(draft.editingInvoiceId,undefined);assert.equal(JSON.stringify(s),original);
 assert.equal(historicalDuplicateDraft(s,"old","other",now),null);
});
test("multiple source firms never share an unallocated account advance; retain both independent snapshots",async()=>{
 const s=opening(), other={...base["sales-invoices"][0],id:"otherbill",no:"ODCMS1",sourceFirm:"ODCMS",sourceTotal:600,sourceDue:600};
 const multi={...s,customers:[{...s.customers[0],balance:-100}], "sales-invoices":[...s["sales-invoices"],other]};
 const p=planHistoricalWorkingSale(multi,req(),now);
 assert.equal(p.problem,"");assert.equal(p.rows[0].previousBalance,-100);assert.equal(p.rows[0].sourcePreviousBillDue,1000);assert.equal(p.rows[0].advanceApplied,0);assert.equal(p.rows[0].sourceDue,200);
 const n=post(multi);assert.equal(n.customers[0].balance,100);assert.equal(dueOf(n["sales-invoices"][0]),200);assert.equal(dueOf(n["sales-invoices"].find(r=>r.id==="otherbill")),600);
});
test("same-source bill principal snapshot accumulates each category exactly; aggregate snapshot remains separate",()=>{
 const s=opening(), other={...base["sales-invoices"][0],id:"otherbill",no:"ODCMS1",sourceFirm:"ODCMS",sourceTotal:600,sourceDue:600};
 const multi={...s,customers:[{...s.customers[0],balance:1600}], "sales-invoices":[...s["sales-invoices"],other]};
 const p=planHistoricalWorkingSale(multi,req([row("a",2,75),row("b",3,0)]),now);
 assert.equal(p.problem,"");assert.deepEqual(p.rows.map(r=>r.sourcePreviousBillDue),[1000,1125]);assert.deepEqual(p.rows.map(r=>r.previousBalance),[1600,1725]);
});
