import test from "node:test";import assert from "node:assert/strict";import {registerHooks} from "node:module";
registerHooks({resolve(s,c,n){try{return n(s,c)}catch(e){if(s.startsWith(".")&&e.code==="ERR_MODULE_NOT_FOUND")return n(s+".ts",c);throw e}}});
const {historicalSourceCredits,historicalGrossCollectableBalance,historicalWorkingAdvanceBasis}=await import("../src/features/agri/historical-firm-balance.ts");
const {historicalCancelInput,applyHistoricalCancellation,historicalCancellationOf,historicalCancellationCashbookEntries}=await import("../src/features/agri/historical-cancel.ts");
const {postHistoricalWorkingSale}=await import("../src/features/agri/historical-working-sale.ts");
const {historicalPaymentProblem,postHistoricalPayment,reverseHistoricalReceipt}=await import("../src/features/agri/historical-payment.ts");
const {historicalStockRows,applyHistoricalStockOpening}=await import("../src/features/agri/historical-stock.ts");
const {prepareSalesReturn,historicalReturnReversalProblem}=await import("../src/features/agri/return-plan.ts");
const {dueOf}=await import("../src/features/agri/format.ts");
const now="2026-12-29",at=now+"T05:00:00Z";
const line=(product,rate,qty=1)=>({product,batch:"A1",unit:"Bag",rate,qty,gst:0,sourceAmount:rate*qty,sourceTax:0});
const invoice=(id,source,rate,due,product)=>({id,no:id,sourceImport:true,sourceFirm:source,firmId:"main",customer:"QA",date:"2026-12-01",sourceTotal:rate,sourceDue:due,sourceTaxable:rate,sourceTax:0,paid:rate-due,status:due?"Credit":"Paid",lines:[line(product,rate)]});
const sri=invoice("sri","Sri",1000,1000,"Sri product"),od=invoice("od","ODCMS",330,0,"Urea");
const customer={id:"c",name:"QA",firmId:"main",sourceImport:true,balance:1000};
let base={customers:[customer],"sales-invoices":[sri,od],receipts:[]};
for(const row of historicalStockRows(base))base=applyHistoricalStockOpening(base,{...row,id:"open-"+row.sourceFirm,version:0,openingQty:20,reason:"QA verified opening"},"QA",at);
const get=(s,id)=>s["sales-invoices"].find(r=>r.id===id);
const cancel=(s,b,mode="Adjust in ledger")=>applyHistoricalCancellation(s,{...historicalCancelInput(b,now),id:"cancel-"+b.id,reason:"QA correction",mode}, "QA",at,now);
const paidCredit=()=>cancel(base,od);
const sale=(s,id,source,price,paid=0)=>{const product=source==="Sri"?"Sri product":"Urea";const {sourceAmount,sourceTax,...l}=line(product,price);return postHistoricalWorkingSale(s,{id:"group-"+id,customerId:"c",firmId:"main",sourceFirm:source,rows:[{id,no:id,customer:"QA",date:now,lines:[l],paid,cashAtBilling:paid,discount:0,freight:0,interest:0,roundOffOn:false,interestIncluded:true,payMode:paid?"Cash":"Credit"}]},"QA",at,now)};
const payment=(amount)=>({id:"rc",no:"RC-0001",firmId:"main",historicalTest:true,historicalCustomerId:"c",sourceImport:false,customer:"QA",mode:"Cash",amount,date:now,historicalSourceFirm:"Sri",scopedBillIds:["sri"]});
test("ODCMS cancellation credit stays separate while Sri principal remains fully collectable",()=>{
 const s=paidCredit(),c=s.customers[0];assert.equal(c.balance,670);const pool=historicalSourceCredits(s,c);
 assert.equal(pool.total,330);assert.equal(pool.availableByFirm.get("ODCMS"),330);assert.equal(historicalGrossCollectableBalance(s,c),1000);assert.equal(historicalWorkingAdvanceBasis(s,c,"ODCMS"),-330);assert.equal(historicalWorkingAdvanceBasis(s,c,"Sri"),670);
 assert.equal(historicalPaymentProblem(s,payment(1000),now),"");const n=postHistoricalPayment(s,payment(1000),"QA",at,now);
 assert.equal(dueOf(get(n,"sri")),0);assert.equal(n.customers[0].balance,-330);assert.equal(historicalSourceCredits(n,n.customers[0]).total,330);assert.equal(n.receipts[0].unappliedAdvance,0);
 const r=reverseHistoricalReceipt(n,n.receipts[0],"QA",at);assert.equal(r.customers[0].balance,670);assert.equal(dueOf(get(r,"sri")),1000);
});
test("source credit applies only to exact firm and origin, even if net combined account is positive",()=>{
 const initial=paidCredit(),notCross=sale(initial,"sri-new","Sri",200);
 assert.equal(dueOf(get(notCross,"sri-new")),200);assert.equal(get(notCross,"sri-new").sourceCreditApplied,0);
 const own=sale(notCross,"od-new","ODCMS",330);
 const b=get(own,"od-new");assert.equal(b.sourceCreditApplied,330);assert.deepEqual(b.sourceCreditLinks,[{creditId:"cancel:od",sourceFirm:"ODCMS",amount:330}]);assert.equal(dueOf(b),0);assert.equal(own.customers[0].balance,1200);assert.equal(historicalSourceCredits(own,own.customers[0]).total,0);assert.equal(own.receipts.length,0);
});
test("cancelling a credit-paid bill restores exact source credit without fictional cash refund",()=>{
 const s=sale(paidCredit(),"od-new","ODCMS",330),v=cancel(s,get(s,"od-new"),"Cash refund"),c=historicalCancellationOf(get(v,"od-new"));
 assert.equal(c.refundAmount,0);assert.equal(c.creditAmount,330);assert.equal(c.mode,"Adjust in ledger");assert.equal(historicalSourceCredits(v,v.customers[0]).total,330);assert.equal(v.customers[0].balance,670);assert.deepEqual(historicalCancellationCashbookEntries(v),[]);
});
test("mixed credit and cash cancellation refunds only the actual cash and restores reused credit",()=>{
 const s=sale(paidCredit(),"od-new","ODCMS",500,170),v=cancel(s,get(s,"od-new"),"Cash refund"),c=historicalCancellationOf(get(v,"od-new"));
 assert.equal(c.refundAmount,170);assert.equal(c.creditAmount,330);assert.equal(historicalSourceCredits(v,v.customers[0]).total,330);assert.equal(v.customers[0].balance,670);assert.equal(historicalCancellationCashbookEntries(v)[0].moneyOut,170);
});
test("return of a credit-paid bill returns source credit before any cash refund",()=>{
 const s=sale(paidCredit(),"od-new","ODCMS",500,170),b=get(s,"od-new");
 const r=prepareSalesReturn(s,{id:"ret",no:"SR1",invoiceId:b.id,invoiceNo:b.no,customer:"QA",firmId:"main",date:now,refundMode:"Cash refund",reason:"QA return",restock:false,lines:b.lines},{isNew:true});
 assert.deepEqual(r.errors,{});assert.equal(r.row.creditAmount,330);assert.equal(r.row.refundAmount,170);assert.equal(r.row.sourceCreditRestored,330);
});
test("credit from a historical return cannot be silently reversed after exact allocation",()=>{
 const b={...od,returnedAmount:330,historicalReturnDueReduction:0};
 const ret={id:"ret",no:"SR1",invoiceId:b.id,invoiceNo:b.no,customer:"QA",sourceFirm:"ODCMS",firmId:"main",historicalReturn:true,date:now,status:"Adjusted",refundMode:"Adjust in ledger",reason:"QA return",creditAmount:330,refundAmount:0,dueReduction:0,ledgerAmount:330,lines:b.lines,restock:false};
 const st={...base,"sales-invoices":[sri,b],"sales-returns":[ret],customers:[{...customer,balance:670}]};
 const s=sale(st,"od-new","ODCMS",330);
 assert.equal(get(s,"od-new").sourceCreditApplied,330);assert.match(historicalReturnReversalProblem(s,ret),/return credit has been used/);
});
test("source-specific receipt prints gross source balance instead of other firm's net credit",async()=>{
 const s=paidCredit(),n=postHistoricalPayment(s,payment(1000),"QA",at,now);
 const r=n.receipts[0];assert.equal(r.balanceAfter,-330);assert.equal(r.sourceReceiptBalance.sourceFirm,"Sri");assert.equal(r.sourceReceiptBalance.previous,1000);assert.equal(r.sourceReceiptBalance.after,0);assert.equal(r.sourceReceiptBalance.creditAvailable,0);
 const {receiptPrintData}=await import("../src/features/agri/receipt-print-model.ts");const doc=receiptPrintData(r);assert.equal(doc.sourceFirmBalance,"Sri");assert.equal(doc.previous,1000);assert.equal(doc.remaining,0);assert.equal(doc.sourceCreditAvailable,0);
});
test("billing receipt retains source-only balances and never presents Sri debt as ODCMS due",async()=>{
 const s=sale(paidCredit(),"od-new","ODCMS",500,100);const r=s.receipts[0];
 assert.equal(r.sourceReceiptBalance.previous,170);assert.equal(r.sourceReceiptBalance.after,70);assert.equal(r.sourceReceiptBalance.creditAvailable,0);assert.equal(r.balanceAfter,1070);
 const {receiptMessage}=await import("../src/features/agri/receipt-delivery.ts");const m=receiptMessage(r,"Sri");assert.match(m,/ODCMS/);assert.match(m,/Remaining recorded firm bill balance: ₹ 70/);assert.doesNotMatch(m,/1,070|Sri/);
});
test("source credit export keeps collectable due and net account separate",async()=>{
 const s=paidCredit();const {farmerLedgerCSV}=await import("../src/features/agri/farmer-ledger-analytics.ts");const csv=farmerLedgerCSV(s.customers,new Map([["QA",1000]]),new Map([["c",330]]));assert.match(csv,/Separate Firm Credit,Net Account Balance/);assert.match(csv,/"1000","1000","330","330","670"/);
});
test("credit history displays original transaction number rather than internal id",async()=>{
 const s=sale(paidCredit(),"od-new","ODCMS",330);const {historicalInvoicePaymentHistory}=await import("../src/features/agri/historical-invoice-doc.ts");const h=historicalInvoicePaymentHistory(get(s,"od-new"),s);assert.equal(h[0].receipt,"Cancellation od");assert.equal(h[0].nonCash,true);assert.equal(h[0].principal,330);
});
test("another firm's credit does not block legitimate crop adjustment or payout",async()=>{
 const {blankCropLot,cropIntakePlan,cropIntakeBalance,cropReceiptSnapshot,cropPayoutAvailable,historicalCropFirmDues,cropIntakeCashbook,INTAKES}=await import("../src/features/agri/crop-intake-model.ts");
 const purchase=cropIntakePlan([{...blankCropLot(),variety:"BPT 5204",company:"Test Mill",bagCount:"2",kgPerBag:"50",unit:"quintal",rate:"2000"}],{transport:0,loading:0,quality:0,other:0},{slip:"QA-CP-1",warehouse:"QA",season:"Rabi",notes:"QA ONLY",deductionReason:"",valuationDate:now}).purchase;
 const v={id:"crop",no:"CP-1",firmId:"main",customerId:"c",customer:"QA",sourceFirm:"Sri",historicalTest:true,historicalCustomerId:"c",date:now,status:"Active",cropIntake:purchase,cropPayouts:[]};
 const s={...paidCredit(),[INTAKES]:[v]};
 assert.equal(historicalCropFirmDues(s,s.customers[0],"Sri").problem,"");assert.equal(cropPayoutAvailable(s,v),1000);
 const row={...payment(1000),mode:"Crop settlement",cropIntakeId:v.id,paddySettlement:cropReceiptSnapshot(v,1000,1000),reference:"CP-1/rc"};assert.equal(historicalPaymentProblem(s,row,now),"");const n=postHistoricalPayment(s,row,"QA",at,now);
 assert.notEqual(s,n);assert.equal(n.customers[0].balance,-330);assert.equal(historicalSourceCredits(n,n.customers[0]).total,330);assert.equal(cropIntakeBalance(n,v).available,1000);assert.equal(cropPayoutAvailable(n,v),1000);assert.deepEqual(cropIntakeCashbook(n,true),[]);
 const rev=reverseHistoricalReceipt(n,n.receipts[0],"QA",at);assert.equal(rev.customers[0].balance,670);assert.equal(cropIntakeBalance(rev,v).available,2000);
});
test("another firm's credit does not block exact loan repayment",async()=>{
 const {postHistoricalLoan}=await import("../src/features/agri/historical-loan.ts");
 const {loanReceiptCandidate,postLoanReceipt,loanState}=await import("../src/features/agri/loan-repayment.ts");
 const s=paidCredit(),l=postHistoricalLoan(s,{id:"loan",historicalTest:true,historicalCustomerId:"c",customer:"QA",firmId:"main",sourceFirm:"Sri",date:now,amount:100,interestRate:2,interestPeriod:"Monthly",mode:"Cash",reason:"QA"},"QA",at,now);
 assert.notEqual(l,s);assert.equal(l.customers[0].balance,770);
 const pay={id:"loan-pay",historicalTest:true,historicalCustomerId:"c",historicalSourceFirm:"Sri",customer:"QA",firmId:"main",loanId:"loan",date:now,amount:100,loanAddInterest:false,loanRate:2,loanPeriod:"Monthly",mode:"Cash"};
 assert.equal(loanReceiptCandidate(l,pay).problem,"");const n=postLoanReceipt(l,pay);
 assert.equal(n.customers[0].balance,670);assert.equal(loanState(n,n["cash-advances"][0]).due,0);assert.equal(historicalSourceCredits(n,n.customers[0]).total,330);assert.equal(dueOf(get(n,"sri")),1000);
 const rev=reverseHistoricalReceipt(n,n.receipts[0],"QA",at);assert.equal(rev.customers[0].balance,770);assert.equal(loanState(rev,rev["cash-advances"][0]).due,100);
});
test("credit-only return offers no cash refund, while mixed return has only its real monetary portion",()=>{
 for(const [price,cash] of [[330,0],[500,170]]){
  const s=sale(paidCredit(),"od-new","ODCMS",price,cash),b=get(s,"od-new");
  const quote=prepareSalesReturn(s,{id:"ret",no:"SR1",invoiceId:b.id,invoiceNo:b.no,customer:"QA",firmId:"main",date:now,refundMode:"Cash refund",reason:"QA return",restock:false,lines:b.lines},{isNew:true});
  assert.deepEqual(quote.errors,{});assert.equal(quote.refundAmount,cash);assert.equal(quote.creditAmount,330);
  assert.equal(quote.row.refundMode,cash?"Cash refund":"Adjust in ledger");
 }
});
