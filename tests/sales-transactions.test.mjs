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
const {matchesInvoiceMode,summarizeSelection,isSplitPayment}=await import("../src/features/agri/invoice-grid-utils.ts");
const line={product:"QA Fertilizer",batch:"QA-001",qty:2,rate:500,gst:5};
const sale={id:"qa-sale",no:"RAB2627-FPS-0001",customer:"QA Farmer",date:"2026-12-25",lines:[line],paid:400,status:"Partial",payMode:"Split (Cash ₹200 + UPI ₹200 + Credit ₹650)"};
const seed=()=>({products:[{id:"p",name:line.product,stock:10}],batches:[{id:"b",product:line.product,batchNo:line.batch,qty:10}],customers:[{id:"c",name:sale.customer,balance:0}],receipts:[],"sales-invoices":[sale],"sales-returns":[]});
test("GST and split payment leave expected outstanding balance",()=>{assert.equal(totalsOf(sale).total,1050);assert.equal(totalsOf(sale).tax,50);assert.equal(dueOf(sale),650);assert.ok(isSplitPayment(sale.payMode));assert.ok(matchesInvoiceMode(sale,"Split"));assert.ok(matchesInvoiceMode(sale,"Credit"));assert.ok(!matchesInvoiceMode(sale,"Cash"));});
test("New sale deducts product and batch quantity and creates billing receipt",()=>{const result=applyEffects(seed(),"sales-invoices",sale);assert.equal(result.products[0].stock,8);assert.equal(result.batches[0].qty,8);assert.equal(result.customers[0].balance,650);assert.equal(result.receipts[0].amount,400);assert.equal(result.receipts[0].againstInvoice,sale.no);});
test("Collection updates invoice paid amount and farmer balance",()=>{let st=applyEffects(seed(),"sales-invoices",sale);st=applyEffects(st,"receipts",{id:"rc",customer:sale.customer,againstInvoice:sale.no,amount:250,mode:"Cash"});assert.equal(st["sales-invoices"][0].paid,650);assert.equal(st["sales-invoices"][0].status,"Partial");assert.equal(st.customers[0].balance,400);st=applyEffects(st,"receipts",{id:"rc2",customer:sale.customer,againstInvoice:sale.no,amount:400,mode:"UPI"});assert.equal(st["sales-invoices"][0].status,"Paid");assert.equal(dueOf(st["sales-invoices"][0]),0);assert.equal(st.customers[0].balance,0);});
test("Return restores stock and lowers unpaid balance",()=>{let st=applyEffects(seed(),"sales-invoices",sale);const ret={id:"qa-return",no:"RET-0001",customer:sale.customer,invoiceNo:sale.no,restock:true,lines:[{...line,qty:1}]};st=applyEffects({...st,"sales-returns":[ret]},"sales-returns",ret);assert.equal(st.products[0].stock,9);assert.equal(st.batches[0].qty,9);assert.equal(st.customers[0].balance,125);assert.equal(st["sales-returns"][0].refundAmount,0);assert.equal(dueOf(st["sales-invoices"][0]),125);});
test("Selection ignores hidden rows and excludes cancelled from financial totals",()=>{const cancelled={...sale,id:"cancelled",status:"Cancelled"};const paid={...sale,id:"paid",status:"Paid",paid:1050,payMode:"UPI"};const result=summarizeSelection([sale,cancelled,paid],["qa-sale","cancelled","hidden"]);assert.equal(result.bills.length,2);assert.equal(result.active.length,1);assert.equal(result.total,1050);assert.equal(result.balance,650);assert.equal(dueOf(cancelled),0);assert.ok(!matchesInvoiceMode(cancelled,"Credit"));assert.ok(matchesInvoiceMode(paid,"UPI"));});
test("Combined invoice counter advances without changing saved invoices",()=>{assert.equal(nextNumber([sale],"no","RAB2627-FPS"),"RAB2627-FPS-0002");assert.equal(sale.no,"RAB2627-FPS-0001");});
