import { registerHooks } from "node:module";
import { test } from "node:test";
import assert from "node:assert/strict";
// Node 24's native TS loader resolves the project's extensionless imports.
registerHooks({resolve(specifier, context, next) {
  try { return next(specifier,context); } catch(error) {
    if (specifier.startsWith(".") && error.code==="ERR_MODULE_NOT_FOUND") return next(specifier+".ts",context);
    throw error;
  }
}});
const {applyEffects}=await import("../src/features/agri/store.ts");
const {totalsOf,dueOf,nextNumber}=await import("../src/features/agri/format.ts");
const {matchesInvoiceMode,summarizeSelection,isSplitPayment,chronologicalReceipts,receivedByMode,scopedPrintRows,printableGridColumns,invoiceReturnPrefill,readInvoiceGridReturn}=await import("../src/features/agri/invoice-grid-utils.ts");
const line={product:"QA Fertilizer",batch:"QA-001",qty:2,rate:500,gst:5};
const sale={id:"qa-sale",no:"RAB2627-FPS-0001",customer:"QA Farmer",date:"2026-12-25",lines:[line],paid:400,status:"Partial",payMode:"Split (Cash ₹200 + UPI ₹200 + Credit ₹650)"};
const seed=()=>({products:[{id:"p",name:line.product,stock:10}],batches:[{id:"b",product:line.product,batchNo:line.batch,qty:10}],customers:[{id:"c",name:sale.customer,balance:0}],receipts:[],"sales-invoices":[sale],"sales-returns":[]});
test("GST and split payment leave expected outstanding balance",()=>{assert.equal(totalsOf(sale).total,1050);assert.equal(totalsOf(sale).tax,50);assert.equal(dueOf(sale),650);assert.ok(isSplitPayment(sale.payMode));assert.ok(matchesInvoiceMode(sale,"Split"));assert.ok(matchesInvoiceMode(sale,"Credit"));assert.ok(!matchesInvoiceMode(sale,"Cash"));});
test("New sale deducts product and batch quantity and creates billing receipt",()=>{const result=applyEffects(seed(),"sales-invoices",sale);assert.equal(result.products[0].stock,8);assert.equal(result.batches[0].qty,8);assert.equal(result.customers[0].balance,650);assert.equal(result.receipts[0].amount,400);assert.equal(result.receipts[0].againstInvoice,sale.no);});
test("Collection updates invoice paid amount and farmer balance",()=>{let st=applyEffects(seed(),"sales-invoices",sale);st=applyEffects(st,"receipts",{id:"rc",customer:sale.customer,againstInvoice:sale.no,amount:250,mode:"Cash"});assert.equal(st["sales-invoices"][0].paid,650);assert.equal(st["sales-invoices"][0].status,"Partial");assert.equal(st.customers[0].balance,400);st=applyEffects(st,"receipts",{id:"rc2",customer:sale.customer,againstInvoice:sale.no,amount:400,mode:"UPI"});assert.equal(st["sales-invoices"][0].status,"Paid");assert.equal(dueOf(st["sales-invoices"][0]),0);assert.equal(st.customers[0].balance,0);});
test("Return restores stock and lowers unpaid balance",()=>{let st=applyEffects(seed(),"sales-invoices",sale);const ret={id:"qa-return",no:"RET-0001",customer:sale.customer,invoiceNo:sale.no,restock:true,lines:[{...line,qty:1}]};st=applyEffects({...st,"sales-returns":[ret]},"sales-returns",ret);assert.equal(st.products[0].stock,9);assert.equal(st.batches[0].qty,9);assert.equal(st.customers[0].balance,125);assert.equal(st["sales-returns"][0].refundAmount,0);assert.equal(dueOf(st["sales-invoices"][0]),125);});
test("Selection ignores hidden rows and excludes cancelled from financial totals",()=>{const cancelled={...sale,id:"cancelled",status:"Cancelled"};const paid={...sale,id:"paid",status:"Paid",paid:1050,payMode:"UPI"};const result=summarizeSelection([sale,cancelled,paid],["qa-sale","cancelled","hidden"]);assert.equal(result.bills.length,2);assert.equal(result.active.length,1);assert.equal(result.total,1050);assert.equal(result.balance,650);assert.equal(dueOf(cancelled),0);assert.ok(!matchesInvoiceMode(cancelled,"Credit"));assert.ok(matchesInvoiceMode(paid,"UPI"));});
test("Combined invoice counter advances without changing saved invoices",()=>{assert.equal(nextNumber([sale],"no","RAB2627-FPS"),"RAB2627-FPS-0002");assert.equal(sale.no,"RAB2627-FPS-0001");});
test("Same-day billing receipt precedes collection and running balance remains chronological",()=>{const receipts=[{id:"later",no:"RC-0105",date:sale.date,notes:"QA collection",amount:250},{id:"initial",no:"RC-0104",date:sale.date,notes:"Received at billing",amount:400}];assert.deepEqual(chronologicalReceipts(receipts).map(r=>r.no),["RC-0104","RC-0105"]);});
test("Split collections allocate billing cash and UPI, plus subsequent cash",()=>{const bill={...sale,paid:650,payments:{cash:200,upi:200,credit:650}};const receipts=[{id:"later",no:"RC-0105",date:sale.date,customer:sale.customer,againstInvoice:sale.no,mode:"Cash",amount:250},{id:"initial",no:"RC-0104",date:sale.date,notes:"Received at billing",customer:sale.customer,againstInvoice:sale.no,mode:sale.payMode,amount:400}];assert.equal(receivedByMode(bill,receipts,"Cash"),450);assert.equal(receivedByMode(bill,receipts,"UPI"),200);assert.equal(receivedByMode(bill,receipts,"Bank transfer"),0);});

test("Grid print follows checked rows, current page, or full filtered list and column order",()=>{const rows=[sale,{...sale,id:"b"},{...sale,id:"c"},{...sale,id:"d"}];assert.deepEqual(scopedPrintRows(rows,["d","hidden","b"],1,2,"selected").map(r=>r.id),["b","d"]);assert.deepEqual(scopedPrintRows(rows,[],2,2,"page").map(r=>r.id),["c","d"]);assert.deepEqual(scopedPrintRows(rows,[],1,2,"filtered"),rows);assert.deepEqual(printableGridColumns(["village","invoice","actions","payment"],"invoice"),["village","invoice","payment"]);assert.deepEqual(printableGridColumns(["actions"],"invoice"),["invoice"]);});

test("Back from sale restores grid query, date range, sort, page, selection and scroll, not the opened invoice number",()=>{const snapshot={query:"Farm",period:"Custom",seasonKey:null,custom:["2026-11-01","2026-12-25"],payMode:"Split",saleType:"All",status:"Partial",villageFilter:"QA Village",ageBucket:null,sort:{key:"amount",dir:-1},page:3,perPage:15,checked:["a","b"],selectedId:"invoice-1",mainScroll:250,gridScroll:160,gridScrollLeft:280};const next=invoiceReturnPrefill({editInvoiceId:"invoice-1",invoiceGridReturn:snapshot});assert.equal(next.query,undefined);assert.deepEqual(readInvoiceGridReturn(next.invoiceGridRestore),snapshot);assert.equal(invoiceReturnPrefill({editInvoiceId:"invoice-1"}),undefined);assert.equal(readInvoiceGridReturn({...snapshot,page:0}),undefined);});

test("F/P/S counter sale creates three distinct ledger invoices, receipts and exact stock changes",async()=>{
 const {categoryInvoiceGroups,allocateCategoryPayments}=await import("../src/features/agri/sale-workflow.ts");
 const {nextCounterInvoiceNumber,DEMO_COUNTER_OPENINGS}=await import("../src/features/agri/sale-search.ts");
 const items=[{product:"QA F",qty:2,rate:500,gst:0,batch:"F1",kind:"Fertilizer"},{product:"QA P",qty:1,rate:300,gst:0,batch:"P1",kind:"Pesticide"},{product:"QA S",qty:1,rate:500,gst:0,batch:"S1",kind:"Seed"}];
 const groups=categoryInvoiceGroups(items,i=>i.kind,true,false).groups;
 const amounts=groups.map(g=>g.items.reduce((s,i)=>s+i.qty*i.rate,0));
 const paid=allocateCategoryPayments(amounts,1200,700,500,250);
 let st={products:items.map((i,n)=>({id:"p"+n,name:i.product,stock:10})),batches:items.map((i,n)=>({id:"b"+n,product:i.product,batchNo:i.batch,qty:10})),customers:[{id:"qa",name:"QA farmer",balance:250}],"sales-invoices":[],receipts:[]};
 for(let k=0;k<groups.length;k++){
  const g=groups[k], code=g.kind[0], number=nextCounterInvoiceNumber([...DEMO_COUNTER_OPENINGS,...st["sales-invoices"]],"RAB-26-27",code);
  const row={id:"qa"+k,no:number,customer:"QA farmer",date:"2026-12-25",lines:g.items,paid:paid[k].paid,payments:paid[k].payments,payMode:"Split",status:paid[k].credit?"Partial":"Paid",billGroup:"one-checkout",billType:g.kind,previousBalance:paid[k].previousBalance};
  st=applyEffects({...st,"sales-invoices":[...st["sales-invoices"],row]},"sales-invoices",row);
 }
 assert.deepEqual(st["sales-invoices"].map(r=>r.no),["RAB-26-27-F-0059","RAB-26-27-P-0047","RAB-26-27-S-0011"]);
 assert.deepEqual(st.products.map(p=>p.stock),[8,9,9]);
 assert.deepEqual(st.batches.map(p=>p.qty),[8,9,9]);
 assert.equal(st.receipts.reduce((sum,r)=>sum+r.amount,0),1200);
 assert.equal(st.customers[0].balance,850);
 assert.equal(st["sales-invoices"].reduce((sum,r)=>sum+dueOf(r),0),600);
});

test("same product, batch, farmer and invoice ID in two firms cannot cross-update",()=>{
 const main={id:"a",firmId:"main",no:"RAB-F-0020",customer:"Same Farmer",date:"2026-12-25",lines:[{product:"Same Product",batch:"B1",qty:2,rate:100,gst:0}],paid:50,payMode:"Cash"};
 const other={...main,id:"b",firmId:"other",paid:0,status:"Credit"};
 const seed={products:[{id:"p1",name:"Same Product",stock:10},{id:"p2",name:"Same Product",stock:10,firmId:"other"}],batches:[{id:"b1",product:"Same Product",batchNo:"B1",qty:10},{id:"b2",product:"Same Product",batchNo:"B1",qty:10,firmId:"other"}],customers:[{id:"c1",name:"Same Farmer",balance:0},{id:"c2",name:"Same Farmer",balance:200,firmId:"other"}],"sales-invoices":[main,other],receipts:[]};
 let s=applyEffects(seed,"sales-invoices",main);
 assert.deepEqual(s.products.map(r=>r.stock),[8,10]);
 assert.deepEqual(s.batches.map(r=>r.qty),[8,10]);
 assert.deepEqual(s.customers.map(r=>r.balance),[150,200]);
 assert.equal(s.receipts[0].firmId,"main");
 s=applyEffects(s,"receipts",{id:"r",firmId:"other",customer:"Same Farmer",againstInvoice:"RAB-F-0020",amount:75,mode:"Cash"});
 assert.equal(s["sales-invoices"].find(r=>r.id==="a").paid,50);
 assert.equal(s["sales-invoices"].find(r=>r.id==="b").paid,75);
 assert.deepEqual(s.customers.map(r=>r.balance),[150,125]);
});
test("firm draft replacement preserves other shops and isolated profile never copies bank or GST",async()=>{
 const {replaceFirmRows,ensureFirmProfiles}=await import("../src/features/agri/store.ts");
 const rows=replaceFirmRows([{id:"old"},{id:"other",firmId:"b"}],[{id:"new"}],"main");
 assert.deepEqual(rows.map(r=>[r.id,r.firmId]),[["new","main"],["other","b"]]);
 const st=ensureFirmProfiles({shop:[{id:"shop",shopName:"Shop A",gstin:"GST-A",bankName:"Bank A"}],firms:[{id:"b",shopName:"Shop B"}]});
 const b=st.shop.find(r=>r.firmId==="b");
 assert.equal(b.shopName,"Shop B");assert.equal(b.gstin,undefined);assert.equal(b.bankName,undefined);
 assert.equal(st.shop[0].gstin,"GST-A");
 assert.equal(ensureFirmProfiles(st),st);
});
