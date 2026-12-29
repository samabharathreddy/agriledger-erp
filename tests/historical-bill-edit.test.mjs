import test from "node:test";
import assert from "node:assert/strict";
import {registerHooks} from "node:module";
registerHooks({resolve(s,c,n){try{return n(s,c)}catch(e){if(s.startsWith(".")&&e.code==="ERR_MODULE_NOT_FOUND")return n(s+".ts",c);throw e}}});
const {historicalEditInput,historicalEditPlan,applyHistoricalBillEdit}=await import("../src/features/agri/historical-bill-edit.ts");
const {dueOf,totalsOf}=await import("../src/features/agri/format.ts");
const row={id:"historical-bill",firmId:"main",sourceImport:true,sourceFirm:"ODCMS",no:"OLD-1",date:"2026-12-25",customer:"QA",sourceTotal:800,sourceTaxable:800,sourceTax:0,sourceDue:600,paid:200,status:"Partial",lines:[{product:"QA Seed",batch:"A",qty:2,rate:400,gst:0,sourceAmount:800,sourceTax:0}]};
const store={"sales-invoices":[row],customers:[{id:"f",name:"QA",balance:600,sourceImport:true}]};
test("Imported details can be edited with a reason; source money, identity, stock and ledger stay unchanged",()=>{
 const request=historicalEditInput(row,"qa-correction");request.reason="Correct batch label";request.items[0].batch="B";request.biller="QA staff";request.notes="Checked physical batch";request.time="11:45";
 const source=JSON.stringify(store);const result=applyHistoricalBillEdit(store,request,"Owner","2026-12-28T17:00:00Z");const saved=result["sales-invoices"][0];
 assert.equal(saved.lines[0].batch,"B");assert.equal(saved.biller,"QA staff");assert.equal(totalsOf(saved).total,800);assert.equal(dueOf(saved),600);assert.equal(saved.paid,200);assert.equal(saved.no,row.no);assert.equal(saved.customer,row.customer);assert.equal(result.customers,store.customers);assert.equal(saved.originalImportedDetails.items[0].batch,"A");assert.match(saved.history[0].details.join(" "),/Batch: A → B/);assert.match(saved.history[0].details.join(" "),/Financial values unchanged/);assert.equal(JSON.stringify(store),source);
 assert.equal(applyHistoricalBillEdit(result,request,"Owner","2026-12-28T17:00:00Z"),result);
});
test("Linked return locks batch identity but allows notes; reject bad date, no reason, wrong firm and stale editing",()=>{
 const returned={...row,returnedAmount:400,historicalReturnDueReduction:400};
 const s={...store,"sales-invoices":[returned],"sales-returns":[{id:"ret",invoiceId:row.id,status:"Adjusted"}]};
 let req=historicalEditInput(returned,"qa2");req.reason="Correct notes";req.items[0].batch="B";assert.match(historicalEditPlan(s,req).problem,/locked/);
 req.items[0].batch="A";req.notes="Returned one bag";const next=applyHistoricalBillEdit(s,req,"QA","2026-12-28T17:00:00Z");assert.equal(dueOf(next["sales-invoices"][0]),200);assert.equal(next["sales-invoices"][0].returnedAmount,400);assert.equal(next["sales-returns"],s["sales-returns"]);
 req=historicalEditInput(row,"qa3");req.notes="New";assert.ok(historicalEditPlan(store,req).problem);req.reason="QA";req.firmId="other";assert.ok(historicalEditPlan(store,req).problem);
 req.firmId="main";req.items[0].mfg="bad";assert.ok(historicalEditPlan(store,req).problem);
});
test("Posted New Data invoice details can be corrected without reallocating receipts, inventory or totals",()=>{
 const posted={...row,id:"posted",sourceImport:false,sourceFirm:undefined,firmId:"main",history:[],notes:"Old"};
 const s={...store,"sales-invoices":[posted],receipts:[{id:"receipt",againstInvoiceId:posted.id,amount:200}],products:[{id:"p",stock:10}]};
 const req=historicalEditInput(posted,"posted-qa");req.reason="Correct note";req.notes="New note";
 const updated=applyHistoricalBillEdit(s,req,"QA","2026-12-28T18:00:00Z");
 assert.equal(updated["sales-invoices"][0].notes,"New note");assert.equal(updated.receipts,s.receipts);assert.equal(updated.products,s.products);assert.equal(dueOf(updated["sales-invoices"][0]),dueOf(posted));assert.equal(updated["sales-invoices"][0].history[0].what,"Posted bill details edited");
 req.items[0].batch="B";assert.match(historicalEditPlan(s,req).problem,/locked/);
 req.items[0].batch="A";req.sourceImported=true;assert.ok(historicalEditPlan(s,req).problem);
});
test("Imported quantity correction changes due by exact delta and preserves source snapshot",()=>{
 const req=historicalEditInput(row,"qty-correction");req.reason="Correct entered quantity";req.items[0].qty="1";
 const result=applyHistoricalBillEdit(store,req,"QA","2026-12-28T18:20:00Z");const saved=result["sales-invoices"][0];
 assert.equal(saved.lines[0].qty,1);assert.equal(saved.sourceTotal,800);assert.equal(saved.sourceDue,600);assert.equal(saved.paid,200);assert.equal(totalsOf(saved).total,400);assert.equal(dueOf(saved),200);assert.equal(result.customers[0].balance,200);assert.equal(saved.originalImportedFinancial.lines[0].qty,2);assert.match(saved.history[0].details.join(" "),/Balance due/);
 const second=historicalEditInput(saved,"qty-correction-2");second.reason="Correct quantity again";second.items[0].qty="3";const adjusted=applyHistoricalBillEdit(result,second,"QA","2026-12-28T18:21:00Z");assert.equal(totalsOf(adjusted["sales-invoices"][0]).total,1200);assert.equal(dueOf(adjusted["sales-invoices"][0]),1000);assert.equal(adjusted.customers[0].balance,1000);
});
test("Posted invoice quantity correction preserves received payments and adjusts exact stock and due",()=>{
 const posted={id:"posted-qty",firmId:"main",sourceImport:false,no:"NEW-01",date:"2026-12-25",customer:"QA",paid:200,stock:0,gstEnabled:false,status:"Partial",lines:[{product:"QA Seed",batch:"A",qty:2,rate:400,gst:0}]};
 const st={"sales-invoices":[posted],customers:[{id:"f",name:"QA",balance:600}],receipts:[{id:"r",againstInvoiceId:posted.id,amount:200}],products:[{id:"p",name:"QA Seed",stock:10}],batches:[{id:"b",product:"QA Seed",batchNo:"A",qty:10,expiryDate:"2027-12-31"}]};
 const req=historicalEditInput(posted,"qty-new");req.reason="Correct quantity";req.items[0].qty="3";
 const updated=applyHistoricalBillEdit(st,req,"QA","2026-12-28T18:20:00Z");assert.equal(updated["sales-invoices"][0].paid,200);assert.equal(totalsOf(updated["sales-invoices"][0]).total,1200);assert.equal(dueOf(updated["sales-invoices"][0]),1000);assert.equal(updated.customers[0].balance,1000);assert.equal(updated.products[0].stock,9);assert.equal(updated.batches[0].qty,9);assert.equal(updated.receipts,st.receipts);
 req.items[0].qty="0.1";assert.match(historicalEditPlan(st,req).problem,/less than the money/);
 req.items[0].qty="50";assert.match(historicalEditPlan(st,req).problem,/stock/);
});

test("imported non-GST downward correction uses recorded evidence and exact original restoration, not unknown MRP to raise prices",()=>{
 const old={...row,sourceDue:800,paid:0,status:"Credit"};
 const st={...store,"sales-invoices":[old],customers:[{id:"cust",name:"QA",firmId:"main",sourceImport:true,balance:800}],products:[],batches:[],shop:[]};
 const req={...historicalEditInput(old,"down"),reason:"QA reduce recorded debt"};req.items[0].rate="350";
 const q=historicalEditPlan(st,req);assert.equal(q.problem,"");assert.equal(q.delta,-100);assert.match(q.changes.join(" "),/downward working-copy/);
 const next=applyHistoricalBillEdit(st,req,"QA","2026-12-29T00:00:00Z");const b=next["sales-invoices"][0];assert.equal(totalsOf(b).total,700);assert.equal(next.customers[0].balance,700);assert.equal(b.sourceTotal,800);
 const over={...historicalEditInput(b,"over"),reason:"QA reject unverified increase"};over.items[0].rate="401";assert.match(historicalEditPlan(next,over).problem,/MRP/);
 const restore={...historicalEditInput(b,"restore"),reason:"QA restore exact source"};restore.items[0].rate="400";const restored=applyHistoricalBillEdit(next,restore,"QA","2026-12-29T00:01:00Z");assert.equal(totalsOf(restored["sales-invoices"][0]).total,800);assert.equal(restored.customers[0].balance,800);
});


test("Add a recorded same-firm product to an imported bill: exact money, stock, audit and original payment unchanged",async()=>{
 const {historicalWorkingSaleCatalog}=await import("../src/features/agri/historical-working-sale.ts");
 const additional={...row,id:"stock-evidence",no:"REF",customer:"Other",lines:[{product:"QA Spray",batch:"SPR-1",unit:"Bottle",qty:1,rate:120,gst:0,sourceAmount:120,sourceTax:0,mfg:"2026-01-01",expiry:"2027-01-01"}]};
 const other={...additional,id:"other-firm",sourceFirm:"Other Firm"};
 const st={...store,"sales-invoices":[row,additional,other],"historical-test-stock-openings":[{id:"opening",sourceFirm:"ODCMS",firmId:"main",product:"QA Spray",batch:"SPR-1",unit:"Bottle",openingQty:5,historicalTestStock:true}]};
 const batch=historicalWorkingSaleCatalog(st,"main","ODCMS",row.date).batches.find(b=>b.product==="QA Spray");
 const req={...historicalEditInput(row,"add-item"),reason:"Missed one spray"}; req.items.push({newProduct:"QA Spray",newUnit:"Bottle",catalogBatchId:batch.id,batch:"SPR-1",lot:"",mfg:"2026-01-01",expiry:"2027-01-01",company:"",description:"",qty:"2",rate:"120"});
 const p=historicalEditPlan(st,req);assert.equal(p.problem,"");assert.equal(p.delta,240);
 const saved=applyHistoricalBillEdit(st,req,"QA","2026-12-29T10:00:00Z");
 assert.equal(totalsOf(saved["sales-invoices"][0]).total,1040);assert.equal(dueOf(saved["sales-invoices"][0]),840);assert.equal(saved.customers[0].balance,840);assert.equal(saved["sales-invoices"][0].paid,200);assert.equal(saved["sales-invoices"][0].sourceTotal,800);assert.equal(saved["sales-invoices"][0].originalImportedFinancial.lines.length,1);assert.equal(saved["historical-test-stock-movements"][0].delta,-2);assert.equal(saved["historical-test-stock-movements"][0].sourceFirm,"ODCMS");assert.equal(saved["sales-invoices"][2],other);assert.equal(applyHistoricalBillEdit(saved,req,"QA","2026-12-29T10:00:00Z"),saved);
 req.items[1].qty="6";assert.match(historicalEditPlan(st,req).problem,/stock/i);req.items[1].qty="2";req.items[1].rate="121";assert.match(historicalEditPlan(st,req).problem,/rate/);req.items[1].rate="120";req.items[1].catalogBatchId="foreign";assert.match(historicalEditPlan(st,req).problem,/firm/);
});
test("An unpaid imported bill date can be corrected with audit while paid bill date cannot be silently changed",()=>{
 const old={...row,paid:0,sourceDue:800,status:"Credit"};
 const st={...store,"sales-invoices":[old],customers:[{id:"f",name:"QA",balance:800,sourceImport:true}]};const req={...historicalEditInput(old,"date-change"),reason:"Correct date",date:"2026-12-24"};
 const saved=applyHistoricalBillEdit(st,req,"QA","2026-12-29T10:00:00Z");assert.equal(saved["sales-invoices"][0].date,"2026-12-24");assert.equal(saved["sales-invoices"][0].originalImportedDetails.date,row.date);assert.equal(dueOf(saved["sales-invoices"][0]),800);
 assert.match(historicalEditPlan(store,{...req,id:"paid-date"}).problem,/payment/);
});
