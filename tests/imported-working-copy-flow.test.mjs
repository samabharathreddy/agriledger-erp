import test from "node:test";
import assert from "node:assert/strict";
import {registerHooks} from "node:module";
registerHooks({resolve(s,c,n){try{return n(s,c)}catch(e){if(s.startsWith(".")&&e.code==="ERR_MODULE_NOT_FOUND")return n(s+".ts",c);throw e}}});
const {dueOf,totalsOf,todayIso}=await import("../src/features/agri/format.ts");
const {historicalEditInput,applyHistoricalBillEdit}=await import("../src/features/agri/historical-bill-edit.ts");
const {postHistoricalPayment,reverseHistoricalReceipt}=await import("../src/features/agri/historical-payment.ts");
const {historicalCancelInput,applyHistoricalCancellation,historicalCancellationCashbookEntries}=await import("../src/features/agri/historical-cancel.ts");
const {historicalStockRows,applyHistoricalStockOpening}=await import("../src/features/agri/historical-stock.ts");
const {returnDraftLines,prepareSalesReturn}=await import("../src/features/agri/return-plan.ts");
const {applyEffects,reverseReturn}=await import("../src/features/agri/store.ts");
const {ledgerBill,invoiceCashReceived}=await import("../src/features/agri/farmer-ledger-model.ts");
const {auditEvents}=await import("../src/features/agri/audit-history-model.ts");
const now=todayIso(),at=now+"T09:00:00Z";
const line={product:"QA Paddy Seed",batch:"QAB",unit:"Bag",qty:2,rate:500,gst:0,sourceAmount:1000,sourceTax:0,expiry:"2099-12-31"};
const invoice={id:"imported-test",firmId:"main",sourceImport:true,sourceFirm:"ODCMS",no:"VY-001",customer:"QA Farmer",date:"2026-11-01",sourceTotal:1000,sourceDue:1000,sourceTaxable:1000,sourceTax:0,paid:0,status:"Credit",lines:[line]};
const other={...invoice,id:"other-source",sourceFirm:"Sri Venkateswara",customer:"Other QA Farmer",no:"VY-001"};
const initial={"sales-invoices":[invoice,other],customers:[{id:"farmer",firmId:"main",sourceImport:true,name:"QA Farmer",balance:1000},{id:"other",sourceImport:true,name:"Other QA Farmer",balance:1000}],products:[{id:"demo",name:line.product,stock:99}],batches:[{id:"demo-batch",product:line.product,batchNo:line.batch,qty:99}],receipts:[],"sales-returns":[]};
const bill=s=>s["sales-invoices"].find(b=>b.id===invoice.id);
const stock=s=>historicalStockRows(s).find(v=>v.sourceFirm==="ODCMS"&&v.product===line.product&&v.batch===line.batch);
const payment=(amount,id="p1")=>({id,no:"TEST-"+id,sourceImport:false,historicalTest:true,historicalCustomerId:"farmer",historicalSourceFirm:"ODCMS",firmId:"main",customer:"QA Farmer",mode:"Cash",amount,date:now,scopedBillIds:[invoice.id]});
test("Imported working copy: edit quantity, collect partial, return item, cancel and refund, all balances/stock/audit tally",()=>{
 const baseline=JSON.stringify(initial);
 let s=applyHistoricalStockOpening(initial,{...stock(initial),id:"open-1",openingQty:10,version:0,reason:"QA test starting stock"}, "QA",at);
 assert.equal(stock(s).balance,10);
 let edit=historicalEditInput(bill(s),"edit-1");edit.reason="Entered extra bag";edit.items[0].qty="3";
 s=applyHistoricalBillEdit(s,edit,"QA",at);assert.equal(totalsOf(bill(s)).total,1500);assert.equal(dueOf(bill(s)),1500);assert.equal(s.customers[0].balance,1500);assert.equal(stock(s).balance,9);
 s=postHistoricalPayment(s,payment(600),"QA",at,now);assert.equal(dueOf(bill(s)),900);assert.equal(invoiceCashReceived(bill(s)),600);assert.equal(s.customers[0].balance,900);
 const draft={id:"return-1",no:"SR-TEST",date:now,invoiceId:invoice.id,invoiceNo:invoice.no,customer:invoice.customer,reason:"Bought extra",refundMode:"Adjust in ledger",restock:true,lines:returnDraftLines(s,bill(s)).map(l=>({...l,qty:1}))};
 const rp=prepareSalesReturn(s,draft,{isNew:true});assert.deepEqual(rp.errors,{});assert.equal(rp.total,500);
 s=applyEffects({...s,"sales-returns":[draft,...s["sales-returns"]]},"sales-returns",draft);assert.equal(dueOf(bill(s)),400);assert.equal(s.customers[0].balance,400);assert.equal(stock(s).balance,10);
 const cancel=historicalCancelInput(bill(s),now);Object.assign(cancel,{reason:"QA cancel remaining",date:now,mode:"Cash refund",restock:true});
 s=applyHistoricalCancellation(s,cancel,"QA",at,now);
 assert.equal(bill(s).status,"Cancelled");assert.equal(dueOf(bill(s)),0);assert.equal(s.customers[0].balance,0);assert.equal(stock(s).balance,12);
 assert.equal(historicalCancellationCashbookEntries(s)[0].moneyOut,600);assert.equal(s.receipts[0].amount,600);
 assert.equal(bill(s).sourceTotal,1000);assert.equal(bill(s).sourceDue,1000);assert.equal(bill(s).paid,0);
 assert.deepEqual(s["sales-invoices"].find(b=>b.id===other.id),other);assert.equal(s.customers[1].balance,1000);assert.equal(s.products[0].stock,99);assert.equal(s.batches[0].qty,99);
 assert.ok(auditEvents(s,"main").some(e=>/cancel/i.test(e.action)));assert.ok(auditEvents(s,"main").some(e=>/payment applied/i.test(e.action)));
 assert.equal(JSON.stringify(initial),baseline);
 assert.equal(reverseReturn(s,s["sales-returns"][0]),s);
});
test("Imported working copy: full collection and reversal restore exact due and leave source payments alone",()=>{
 const s=postHistoricalPayment(initial,payment(1000),"QA",at,now);
 assert.equal(dueOf(bill(s)),0);assert.equal(ledgerBill(bill(s)).settled,1000);assert.equal(s.customers[0].balance,0);
 const reversed=reverseHistoricalReceipt(s,s.receipts[0],"QA",at);
 assert.equal(dueOf(bill(reversed)),1000);assert.equal(s.customers[0].balance,0);assert.equal(reversed.customers[0].balance,1000);
 assert.equal(reversed["receipt-reversals"][0].status,"Reversed");assert.equal(bill(reversed).sourceDue,1000);assert.equal(bill(reversed).paid,0);
});
test("Working-copy cancellation sorts by cancellation posting time, not source invoice edit time",async()=>{
 const {ledgerChronologicalCompare,ledgerPostingTime}=await import("../src/features/agri/farmer-ledger-model.ts");
 const source={...invoice,history:[{what:"Imported bill details edited",at:"2026-12-28T18:00:00Z"}]};
 assert.equal(ledgerPostingTime(source),null);
 const paymentEvent={id:"p",date:"2026-12-29",row:{id:"p",postedAt:"2026-12-28T18:50:00Z"},debit:0};
 const returnEvent={id:"r",date:"2026-12-29",row:{id:"r",postedAt:"2026-12-28T18:52:00Z"},debit:0};
 const cancelEvent={id:"c",date:"2026-12-29",row:{...source,postedAt:"2026-12-28T18:53:00Z"},debit:0};
 assert.deepEqual([cancelEvent,returnEvent,paymentEvent].sort(ledgerChronologicalCompare).map(e=>e.id),["p","r","c"]);
});

test("Historical bill edits have a separate ledger event at the real edit time, not an altered prior balance",async()=>{
 const {historicalLedgerCorrections}=await import("../src/features/agri/farmer-ledger-model.ts");
 const invoice={id:"md-test",sourceImport:true,sourceTotal:29600,sourceDue:29600,historicalAmountDelta:1800,history:[{what:"Bill amount corrected",at:"2026-12-28T19:27:00Z",details:["Bill amount: ₹ 29,600 → ₹ 31,400","Reason: QA quantity correction"]}]};
 const x=historicalLedgerCorrections(invoice);assert.equal(x.originalDebit,29600);assert.equal(x.events[0].delta,1800);assert.equal(x.events[0].date,"2026-12-29");assert.equal(x.events[0].reason,"QA quantity correction");
 const incomplete=historicalLedgerCorrections({...invoice,history:[]});assert.equal(incomplete.events.length,0);assert.equal(incomplete.originalDebit,31400);
});

test("linked season payment posts before the same transaction write-off in the running balance",async()=>{
 const {ledgerChronologicalCompare}=await import("../src/features/agri/farmer-ledger-model.ts");
 const date="2026-12-29",postedAt="2026-12-28T21:33:00Z",payment={id:"pay-r1",date,row:{id:"r1",postedAt},debit:0},discount={id:"dis-s1",date,row:{id:"s1",receiptId:"r1",postedAt},debit:0};
 assert.deepEqual([discount,payment].sort(ledgerChronologicalCompare).map(v=>v.id),["pay-r1","dis-s1"]);
});

test("imported return reversal retains original number and history, restores exact farmer/invoice stock and does not count twice",async()=>{
 const {reverseHistoricalSalesReturn}=await import("../src/features/agri/store.ts");
 const {linkedReturns,returnAvailability,returnLedgerCredit}=await import("../src/features/agri/return-plan.ts");
 let s=applyHistoricalStockOpening(initial,{...stock(initial),id:"open-r",openingQty:10,version:0,reason:"QA opening"},"QA",at);
 const draft={id:"return-r",no:"SR-0001",date:now,invoiceId:invoice.id,invoiceNo:invoice.no,customer:invoice.customer,reason:"Bought extra",refundMode:"Adjust in ledger",restock:true,lines:returnDraftLines(s,bill(s)).map(l=>({...l,qty:1}))};
 s=applyEffects({...s,"sales-returns":[draft]},"sales-returns",draft);
 assert.equal(s.customers[0].balance,500);assert.equal(stock(s).balance,11);
 const saved=s["sales-returns"][0];const r=reverseHistoricalSalesReturn(s,saved);
 assert.equal(r.customers[0].balance,1000);assert.equal(dueOf(bill(r)),1000);assert.equal(stock(r).balance,10);assert.equal(r["sales-returns"][0].status,"Reversed");assert.equal(r["sales-returns"][0].no,"SR-0001");
 assert.equal(returnLedgerCredit(r["sales-returns"][0]),0);assert.equal(linkedReturns(r,bill(r)).length,0);assert.equal(returnAvailability(r,bill(r))[0].remaining,2);assert.equal(reverseHistoricalSalesReturn(r,saved),r);
 assert.equal(prepareSalesReturn(r,{...draft,id:"new"},{isNew:true}).errors.no,"Return number already exists.");
 assert.ok(auditEvents(r,"main").some(e=>e.action==="Return reversed"));
});
