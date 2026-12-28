import assert from "node:assert/strict";
import test from "node:test";
import { registerHooks } from "node:module";
registerHooks({resolve(specifier, context, nextResolve){try{return nextResolve(specifier,context)}catch(e){if(specifier.startsWith(".")&&!specifier.endsWith(".ts"))return nextResolve(specifier+".ts",context);throw e}}});
const {historicalCancelInput,historicalCancelAmounts,historicalCancellationPlan,applyHistoricalCancellation,historicalCancellationOf,historicalCancellationCashbookEntries}=await import("../src/features/agri/historical-cancel.ts");
const {historicalStockRows,HISTORICAL_STOCK_MOVEMENTS}=await import("../src/features/agri/historical-stock.ts");
const {dueOf,totalsOf}=await import("../src/features/agri/format.ts");
const date="2026-12-28",at=date+"T10:00:00Z",by="QA";
const line={product:"QA Seed",batch:"A",unit:"Bag",qty:4,rate:250,gst:0,sourceAmount:1000,sourceTax:0};
const row=(patch={})=>({id:"old-bill",firmId:"main",sourceFirm:"Source A",sourceImport:true,sourceTotal:1000,sourceDue:1000,sourceTaxable:1000,sourceTax:0,paid:0,customer:"QA Farmer",no:"OLD-1",date:"2026-12-01",status:"Credit",sourceStatus:"Unpaid",lines:[line],...patch});
const fixture=(bill,patch={})=>({"sales-invoices":[bill],customers:[{id:"old-farmer",name:"QA Farmer",firmId:"main",sourceImport:true,balance:bill.sourceDue}],products:[{id:"new",firmId:"main",name:"QA Seed",stock:99}],batches:[{id:"new-batch",firmId:"main",product:"QA Seed",batchNo:"A",qty:99}],...patch});
const draft=(b,patch={})=>({...historicalCancelInput(b,date),id:"qa-cancel",reason:"Wrong test bill",...patch});
const apply=(store,request)=>applyHistoricalCancellation(store,request,by,at,date);
test("unpaid import cancels balance and returns stock only in source-firm test ledger",()=>{
  const b=row(),s=fixture(b),req=draft(b,{restock:true});
  const out=apply(s,req),inv=out["sales-invoices"][0],c=historicalCancellationOf(inv);
  assert.ok(c);assert.equal(inv.status,"Cancelled");assert.equal(dueOf(inv),0);assert.equal(inv.sourceDue,1000);assert.equal(inv.sourceTotal,1000);assert.equal(inv.sourceStatus,"Unpaid");assert.equal(inv.no,"OLD-1");
  assert.equal(out.customers[0].balance,0);assert.equal(c.ledgerAmount,1000);assert.equal(c.creditAmount,0);assert.equal(c.refundAmount,0);assert.equal(c.stockQuantity,4);assert.equal(c.stockPending,true);
  assert.equal(out.products[0].stock,99);assert.equal(out.batches[0].qty,99);assert.equal(historicalStockRows(out)[0].delta,4);assert.equal(out[HISTORICAL_STOCK_MOVEMENTS].length,1);
  assert.equal(apply(out,req),out);assert.equal(s.customers[0].balance,1000);assert.equal(s["sales-invoices"][0].status,"Credit");
});
test("partial paid cancellation with credit extinguishes due and carries exact paid amount as account advance",()=>{
 const b=row({sourceDue:600,paid:400,status:"Partial",sourceStatus:"Partial"}),s=fixture(b),req=draft(b,{mode:"Adjust in ledger"});
 const out=apply(s,req),inv=out["sales-invoices"][0],c=historicalCancellationOf(inv);
 assert.equal(out.customers[0].balance,-400);assert.equal(c.ledgerAmount,1000);assert.equal(c.creditAmount,400);assert.equal(c.refundAmount,0);
 assert.equal(inv.paid,400);assert.equal(inv.sourceDue,600);assert.equal(dueOf(inv),0);assert.deepEqual(historicalCancellationCashbookEntries(out),[]);
});
test("cash refund settles partial cancellation without double credit; paid refund records outflow",()=>{
 for(const paid of [400,1000]){
  const b=row({sourceDue:1000-paid,paid,status:paid===1000?"Paid":"Partial",sourceStatus:paid===1000?"Paid":"Partial"}),s=fixture(b);
  const out=apply(s,draft(b,{mode:"Cash refund"})),c=historicalCancellationOf(out["sales-invoices"][0]),cash=historicalCancellationCashbookEntries(out);
  assert.ok(c);assert.equal(out.customers[0].balance,0);assert.equal(c.refundAmount,paid);assert.equal(c.creditAmount,0);assert.equal(c.ledgerAmount,1000-paid);assert.equal(cash.length,1);assert.equal(cash[0].moneyOut,paid);assert.equal(cash[0].mode,"Cash");
 }
});
test("posted test collection remains immutable and refund includes its principal exactly",()=>{
 const b=row({sourceDue:800,paid:200,status:"Partial",historicalPaymentApplied:300}),receipt={id:"test-receipt",historicalTest:true,postedAllocations:[{invoiceId:b.id,amount:300}],amount:300};
 const s=fixture(b,{customers:[{id:"old-farmer",name:"QA Farmer",firmId:"main",sourceImport:true,balance:500}],receipts:[receipt]});
 const out=apply(s,draft(b,{mode:"UPI refund",refundReference:"TEST-123"})),inv=out["sales-invoices"][0],c=historicalCancellationOf(inv);
 assert.equal(c.dueBefore,500);assert.equal(c.settledBefore,500);assert.equal(c.refundAmount,500);assert.equal(c.ledgerAmount,500);assert.equal(inv.historicalPaymentApplied,300);assert.equal(inv.paid,200);assert.deepEqual(out.receipts,[receipt]);assert.equal(historicalCancellationCashbookEntries(out)[0].mode,"UPI");
});
test("cancel after partial return reduces only remaining due and restocks only remaining goods",()=>{
 const b=row({sourceDue:700,paid:300,status:"Partial",returnedAmount:500,historicalReturnDueReduction:500});
 const ret={id:"ret",invoiceId:b.id,customer:b.customer,firmId:"main",sourceFirm:"Source A",status:"Adjusted",historicalReturn:true,dueReduction:500,creditAmount:0,refundAmount:0,ledgerAmount:500,lines:[{...line,qty:2,sourceAmount:500,sourceLineIndex:0}]};
 const s=fixture(b,{"sales-returns":[ret],customers:[{id:"old-farmer",name:"QA Farmer",firmId:"main",sourceImport:true,balance:200}]});
 const out=apply(s,draft(b,{mode:"Adjust in ledger",restock:true})),c=historicalCancellationOf(out["sales-invoices"][0]);
 assert.ok(c);assert.equal(c.netBefore,500);assert.equal(c.dueBefore,200);assert.equal(c.creditAmount,300);assert.equal(c.ledgerAmount,500);assert.equal(c.stockQuantity,2);assert.equal(out.customers[0].balance,-300);assert.deepEqual(out["sales-returns"],[ret]);assert.equal(historicalStockRows(out)[0].delta,2);
});
test("previous refund is not repeated on cancellation",()=>{
 const b=row({sourceDue:200,paid:800,status:"Partial",returnedAmount:500,historicalReturnDueReduction:200});
 const ret={id:"ret",invoiceId:b.id,customer:b.customer,firmId:"main",sourceFirm:"Source A",status:"Refunded",historicalReturn:true,dueReduction:200,creditAmount:0,refundAmount:300,ledgerAmount:200,lines:[{...line,qty:2,sourceAmount:500,sourceLineIndex:0}]};
 const s=fixture(b,{"sales-returns":[ret],customers:[{id:"old-farmer",name:"QA Farmer",firmId:"main",sourceImport:true,balance:0}]});
 const out=apply(s,draft(b,{mode:"Cash refund"})),c=historicalCancellationOf(out["sales-invoices"][0]);assert.equal(c.refundAmount,500);assert.equal(c.dueBefore,0);assert.equal(out.customers[0].balance,0);assert.equal(c.ledgerAmount,0);assert.equal(c.settledBefore,500);
});
test("invalid reason, stale balance, unknown receipt, source mismatch or unrelated new bill fail closed",()=>{
 const b=row(),s=fixture(b);
 for(const req of [draft(b,{reason:" "}),draft(b,{expectedDue:999}),draft(b,{sourceFirm:"Source B"}),draft(b,{firmId:"Other"}),draft(b,{mode:"Cash refund"})])assert.equal(apply(s,req),s);
 const ambiguous=fixture(b,{customers:[...s.customers,{...s.customers[0],id:"other-farmer"}]});assert.match(historicalCancellationPlan(ambiguous,draft(b),date).problem,/duplicated/);
 const mismatch=row({sourceDue:400,paid:0,status:"Partial"}),ms=fixture(mismatch);assert.match(historicalCancellationPlan(ms,draft(mismatch,{mode:"Adjust in ledger"}),date).problem,/do not tally/);
 const newBill={...b,sourceImport:false},ns=fixture(newBill);assert.equal(apply(ns,draft(newBill)),ns);
 const paid=row({paid:1000,sourceDue:0,status:"Paid"}),ps=fixture(paid);assert.match(historicalCancellationPlan(ps,draft(paid,{mode:"UPI refund"}),date).problem,/reference/);
});
test("member of source firm duplicate numbers are independent",()=>{
 const b=row(),other=row({id:"other",sourceFirm:"Source B"}),newBill=row({id:"new-bill",sourceFirm:"Source A",sourceImport:false});
 const s=fixture(b,{"sales-invoices":[b,other,newBill],customers:[{id:"old-farmer",name:"QA Farmer",firmId:"main",sourceImport:true,balance:2000}]});
 const out=apply(s,draft(b));assert.equal(out["sales-invoices"][0].status,"Cancelled");assert.equal(out["sales-invoices"][1],other);assert.equal(out["sales-invoices"][2],newBill);assert.equal(out.customers[0].balance,1000);
});
test("active reviewed test interest must be settled or reversed with linked receipt before cancellation",()=>{
 const b=row(),interest={id:"int",historicalTest:true,customer:b.customer,firmId:b.firmId,status:"Posted",interestBillBreakdown:[{id:b.id,interest:200}],interest:200};
 const s=fixture(b,{settlements:[interest]});assert.match(historicalCancellationPlan(s,draft(b),date).problem,/Reverse its linked test interest/);assert.equal(apply(s,draft(b)),s);
 const reversed={...s,settlements:[{...interest,status:"Reversed"}]};assert.equal(apply(reversed,draft(b))["sales-invoices"][0].status,"Cancelled");
});

test("unpaid credit cancellation rejects all refund modes and never records a refund reference",()=>{
 const b=row(),st=fixture(b);for(const mode of ["Cash refund","UPI refund","Bank refund","Adjust in ledger"])assert.match(historicalCancellationPlan(st,draft(b,{mode}),date).problem,/no amount to refund/);
 const out=apply(st,draft(b,{refundReference:"irrelevant"}));const c=historicalCancellationOf(out["sales-invoices"][0]);assert.equal(c.mode,"No refund");assert.equal(c.refundReference,"");assert.equal(c.refundAmount,0);assert.deepEqual(historicalCancellationCashbookEntries(out),[]);
});
test("non-cash crop allocations never turn into automatic cash refunds on cancellation",()=>{
 const b=row({sourceDue:1000,paid:0,historicalPaymentApplied:600,historicalCropApplied:600,status:"Partial"}),r={id:"crop-r",customer:b.customer,firmId:"main",mode:"Crop settlement",historicalTest:true,postedAllocations:[{invoiceId:b.id,amount:600}],amount:600};
 const s=fixture(b,{customers:[{id:"old-farmer",name:"QA Farmer",firmId:"main",sourceImport:true,balance:400}],receipts:[r]});
 assert.match(historicalCancellationPlan(s,draft(b,{mode:"Cash refund"}),date).problem,/non-cash/);
 const o=apply(s,draft(b,{mode:"Adjust in ledger"}));assert.equal(o.customers[0].balance,-600);assert.equal(historicalCancellationCashbookEntries(o).length,0);
});

test("expired imported goods may cancel with correct balance but never restock into saleable inventory",()=>{
 const b=row({lines:[{...line,expiry:"2026-12-01"}]}),s=fixture(b);
 assert.match(historicalCancellationPlan(s,draft(b,{restock:true}),date).problem,/Expired items/);
 assert.equal(apply(s,draft(b,{restock:true})),s);
 const out=apply(s,draft(b,{restock:false}));assert.equal(out.customers[0].balance,0);assert.equal(historicalCancellationOf(out["sales-invoices"][0]).stockQuantity,0);
});
