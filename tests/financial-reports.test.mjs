import test from "node:test";
import assert from "node:assert/strict";
import {registerHooks} from "node:module";
registerHooks({resolve(s,c,n){try{return n(s,c)}catch(e){if(s.startsWith(".")&&e.code==="ERR_MODULE_NOT_FOUND")return n(s+".ts",c);throw e}}});
const {todayIso,addDays,productInvoiceAmount,totalsOf,invoiceEmbeddedInterest}=await import("../src/features/agri/format.ts");
const {financeReport}=await import("../src/features/agri/financial-reports.ts");
const {verifiedProductReceiptAmounts}=await import("../src/features/agri/product-sales-metrics.ts");
const {dailySalesSummary}=await import("../src/features/agri/invoice-grid-utils.ts");
const {buildSalesIndex}=await import("../src/features/agri/bulk-performance.ts");
const {postLoanReceipt}=await import("../src/features/agri/loan-repayment.ts");
const {reversePostedReceipt}=await import("../src/features/agri/store.ts");
const today=todayIso(),prior=addDays(today,-30);
const bill={id:"b",no:"F-001",firmId:"main",customer:"QA",date:prior,status:"Credit",paid:0,lines:[{product:"Product QA",qty:1,rate:10000,gst:0}]};
const loan={id:"loan",no:"CL-001",firmId:"main",customer:"QA",date:prior,amount:10000,mode:"Cash",interestRate:2,interestPeriod:"Monthly"};
const init=()=>({customers:[{id:"c",name:"QA",firmId:"main",balance:20000}],"sales-invoices":[bill],"cash-advances":[loan],settlements:[],receipts:[]});
const receipt=(id,amount)=>({id,loanId:loan.id,customer:"QA",firmId:"main",date:today,mode:"Cash",loanAddInterest:true,loanRate:2,loanPeriod:"Monthly",amount});
test("loan principal and interest separate from invoice sales, partial cash repayment with period filter and reversal",()=>{
 let s=postLoanReceipt(init(),receipt("a",100));s=postLoanReceipt(s,receipt("b",3000));assert.equal(s.receipts.length,2);
 const report=financeReport(s,"main",today,today);
 assert.equal(report.loanGiven,0);assert.equal(report.loanGivenLifetime,10000);assert.equal(report.loanPrincipalRecovered,2900);assert.equal(report.loanAssessed,200);
 assert.equal(report.loanInterest.monetary,200);assert.equal(report.loanInterestRemaining,0);assert.equal(report.loanRemaining,7100);assert.equal(report.review.length,0);
 assert.equal(report.postings.reduce((n,r)=>n+r.amount,0),3100);
 assert.equal(dailySalesSummary(s["sales-invoices"],prior).amount,10000);
 const older=financeReport(s,"main",prior,prior);
 assert.equal(older.loanGiven,10000);assert.equal(older.loanPrincipalRecovered,0);assert.equal(older.loanInterest.total,0);assert.equal(older.loanRemaining,7100);
 const reversed=reversePostedReceipt(s,"b");const rev=financeReport(reversed,"main");
 assert.equal(rev.loanPrincipalRecovered,0);assert.equal(rev.loanInterestRemaining,100);assert.equal(rev.loanInterest.total,100);assert.equal(rev.reversals.length,1);assert.equal(rev.loanRemaining,10000);
 const reverseAll=financeReport(reversePostedReceipt(reversed,"a"),"main");assert.equal(reverseAll.loanInterest.total,0);assert.equal(reverseAll.loanAssessed,0);assert.equal(reverseAll.loanRemaining,10000);
});
test("bill interest assessment, monetary and crop offsets are separate; archive, reversal and other firm never count",()=>{
 const settlement={id:"s",no:"ST-1",firmId:"main",customer:"QA",date:prior,interest:250,interestBillBreakdown:[{id:"b",interest:250}]};
 const link=(id,amount,mode,extra={})=>({id,no:id,firmId:"main",date:today,customer:"QA",amount,mode,postedInterestAllocations:[{settlementId:"s",invoiceId:"b",amount}],postedAllocations:[],interestPaid:amount,...extra});
 const store={...init(),settlements:[settlement,{...settlement,id:"ss",firmId:"other"}],receipts:[link("r1",60,"UPI"),link("r2",40,"Crop settlement"),link("void",15,"Cash",{status:"Reversed"}),link("other",170,"Cash",{firmId:"other"}),link("historic",30,"Cash",{sourceImport:true}),link("cancel",25,"Cash",{status:"Cancelled"})]};
 const r=financeReport(store,"main");
 assert.equal(r.billAssessed,250);assert.deepEqual(r.billInterest,{monetary:60,nonCash:40,unverifiedMode:0,total:100});assert.equal(r.billInterestRemaining,150);assert.equal(r.loanInterest.total,0);assert.equal(r.reversals.length,1);
 assert.equal(financeReport(store,"other").billAssessed,0);
 assert.equal(financeReport(store,"main",today,today).billAssessed,0);
});
test("ambiguous legacy payments and inconsistent linked amounts stay in review; no fabricated income or outstanding principal",()=>{
 const s={...init(),receipts:[{id:"legacy",no:"RC-001",firmId:"main",customer:"QA",date:today,amount:1000,mode:"Cash",postedAllocations:[],otherDuePaid:1000},{id:"old",sourceImport:true,firmId:"main",customer:"QA",date:today,amount:80}]};
 const r=financeReport(s,"main");assert.equal(r.loanPrincipalRecovered,0);assert.equal(r.loanRemaining,0);assert.equal(r.unverifiedLoans,1);assert.equal(r.loanBalances[0].remaining,null);assert.ok(r.review.some(x=>x.kind==="Unallocated receipt"));
 const charge={id:"s",firmId:"main",customer:"QA",date:prior,interest:100,interestBillBreakdown:[{id:bill.id,interest:100}]};
 const over={id:"o",firmId:"main",customer:"QA",date:today,amount:150,mode:"Cash",postedAllocations:[],postedInterestAllocations:[{settlementId:"s",invoiceId:"b",amount:150}],interestPaid:150};
 const bad=financeReport({...s,settlements:[charge],receipts:[over]},"main");assert.equal(bad.billInterest.total,0);assert.equal(bad.billInterestRemaining,0);assert.ok(bad.review.some(x=>/exceed/.test(x.reason)));
 const wrong={...over,amount:50,interestPaid:50,postedInterestAllocations:[{settlementId:"s",invoiceId:"b",amount:100}]};
 const malformed=financeReport({...s,settlements:[charge],receipts:[wrong]},"main");assert.equal(malformed.billInterest.total,0);assert.equal(malformed.billInterestRemaining,0);assert.ok(malformed.review.some(x=>/not reconcile/.test(x.reason)));
});
test("original bill amount remains immutable while embedded interest is separated from daily/season product sales",()=>{
 const b={...bill,interestIncluded:true,interest:125,roundOffOn:false,paid:4000};
 assert.equal(totalsOf(b).total,10125);assert.equal(productInvoiceAmount(b),10000);assert.equal(invoiceEmbeddedInterest(b),125);
 assert.equal(dailySalesSummary([b],prior).amount,10000);assert.equal(dailySalesSummary([b],prior).invoiceAmount,10125);
 assert.equal(buildSalesIndex([b],[]).salesByDay.get(prior),10000);
 const r=financeReport({...init(),"sales-invoices":[b]},"main");assert.equal(r.embeddedInterest,125);assert.equal(r.billInterest.total,0);assert.ok(r.review.some(x=>x.kind==="Invoice interest"));
});
test("verified product receipt metric excludes loan, bill interest, crop settlements, unallocated and embedded bill interest",()=>{
 const b2={...bill,id:"b2",no:"F-2",interestIncluded:true,interest:200};
 const r=(id,extra={})=>({id,firmId:"main",customer:"QA",date:today,amount:500,mode:"Cash",postedAllocations:[{invoiceId:"b",amount:400}],interestPaid:100,...extra});
 const got=verifiedProductReceiptAmounts([bill,b2],[r("actual"),r("loan",{loanPosting:{loanId:"loan"}}),r("paddy",{mode:"Crop settlement"}),r("unverified",{postedAllocations:undefined,interestPaid:0}),r("embedded",{postedAllocations:[{invoiceId:"b2",amount:500}],interestPaid:0}),r("other",{firmId:"other"}),r("legacy",{postedAllocations:undefined,againstInvoice:"F-001",interestPaid:0}),r("reversed",{status:"Reversed"}),r("bad",{postedAllocations:[{invoiceId:"b",amount:600}]})],"main");
 assert.deepEqual([...got.entries()],[["actual",400],["legacy",500]]);
});

test("imported product report matches net invoice balances, preserves source firms, uses real return quantities and ignores source default Cash",async()=>{
 const {historicalSalesReport}=await import("../src/features/agri/historical-sales-report.ts");
 const source=(id,no,sourceFirm,total,due,paid,extra={})=>({id,no,sourceFirm,sourceImport:true,firmId:"main",customer:"QA",date:prior,sourceTotal:total,sourceDue:due,sourceTaxable:total,sourceTax:0,paid,sourceStatus:"Sale",payMode:"Cash",status:"Credit",...extra});
 const line={product:"QA",batch:"B",unit:"Bag",qty:10,rate:100,gst:0,sourceAmount:1000,sourceTax:0};
 const a=source("a","123","Sri Venkateswara",1000,900,100,{historicalPaymentApplied:200,returnedAmount:100,historicalReturnDueReduction:100,lines:[line]});
 const b=source("b","ODCMS123","ODCMS",500,0,500,{lines:[{...line,product:"UREA",qty:5,sourceAmount:500}]});
 const c=source("c","124","Sri Venkateswara",200,200,0,{status:"Cancelled"}),other={...b,id:"other",firmId:"other"},demo={...b,id:"demo",sourceImport:false};
 const ret={id:"ret",invoiceId:"a",invoiceNo:"123",sourceFirm:"Sri Venkateswara",firmId:"main",status:"Adjusted",lines:[{...line,qty:1,sourceAmount:100,sourceLineIndex:0}],roundOffOn:false,interestIncluded:true};
 const s={"sales-invoices":[a,b,c,other,demo],"sales-returns":[ret],products:[{name:"QA",purchasePrice:0,category:"Seed"}]};
 const r=historicalSalesReport(s,"main");
 assert.equal(r.totals.billed,1400);assert.equal(r.totals.billed,r.totals.settled+r.totals.due);
 assert.equal(r.invoices.length,2);assert.equal(r.sold.get("QA").qty,9);assert.equal(r.sold.get("QA").value,900);assert.equal(r.salesValue,1400);assert.equal(r.unverifiedReturns,0);
 assert.equal(r.categories.find(x=>x.category==="Pesticide").value,900);
 assert.equal(r.modes.get("Partial"),900);assert.equal(r.modes.get("Paid"),500);
 assert.equal(historicalSalesReport(s,"main","ODCMS").totals.billed,500);
});

test("imported loan/interest financial reports count explicit working allocations and exclude sample data and unallocated archive",async()=>{
 const {postHistoricalLoan}=await import("../src/features/agri/historical-loan.ts");
 const {postHistoricalPayment,reverseHistoricalReceipt}=await import("../src/features/agri/historical-payment.ts");
 const ib={...bill,sourceImport:true,sourceFirm:"ODCMS",sourceTotal:10000,sourceDue:10000,sourceTaxable:10000,sourceTax:0};
 const base={customers:[{id:"c",name:"QA",firmId:"main",sourceImport:true,balance:10000},{id:"sample",name:"QA",firmId:"main",balance:20000}],"sales-invoices":[ib,{...bill,id:"sample-bill"}],"cash-advances":[{...loan,id:"sample-loan",amount:999}],receipts:[],settlements:[]};
 const lent=postHistoricalLoan(base,{...loan,id:"old-loan",amount:1000,historicalTest:true,historicalCustomerId:"c",sourceFirm:"ODCMS",reason:"QA"},"QA",today+"T00:00:00Z");
 const paid=postLoanReceipt(lent,{...receipt("old-pay",100),loanId:"old-loan",historicalTest:true,historicalCustomerId:"c",historicalSourceFirm:"ODCMS"});
 const r=financeReport(paid,"main","","",true);assert.equal(r.loanGiven,1000);assert.equal(r.loanInterest.monetary,20);assert.equal(r.loanPrincipalRecovered,80);assert.equal(r.loanRemaining,920);assert.equal(r.unverifiedLoans,0);
 const bb={...base,customers:[base.customers[0]],"cash-advances":[]};
 const s=postHistoricalPayment(bb,{id:"i",no:"RC-1",customer:"QA",firmId:"main",historicalTest:true,historicalCustomerId:"c",historicalSourceFirm:"ODCMS",amount:100,date:today,mode:"Cash",scopedBillIds:["b"],collectionInterestEntries:[{invoiceId:"b",mode:"fixed",value:"30",due:10000,amount:30}]},"QA",today+"T00:00:00Z");
 const f=financeReport(s,"main","","",true);
 assert.equal(f.billAssessed,30);assert.equal(f.billInterest.total,30);assert.equal(f.billInterest.monetary,30);assert.equal(f.billInterestRemaining,0);
 const undone=reverseHistoricalReceipt(s,s.receipts[0],"QA",today+"T01:00:00Z");assert.equal(financeReport(undone,"main","","",true).billInterest.total,0);
});

test("imported GST report uses source aggregates, exact linked returns and dates, and never fabricates tax splits or purchase credits",async()=>{
 const {historicalGstReport}=await import("../src/features/agri/historical-gst-report.ts");
 const b={...bill,id:"imported",sourceImport:true,sourceFirm:"Sri",sourceTotal:1050,sourceTaxable:1000,sourceTax:50,sourceDue:1050,date:"2026-11-15",lines:[{product:"A",qty:10,rate:105,gst:0,sourceAmount:1050,sourceTax:0}]};
 const r={id:"return",historicalReturn:true,invoiceId:b.id,invoiceNo:b.no,sourceFirm:"Sri",firmId:"main",date:"2026-12-02",no:"SR-1",status:"Adjusted",lines:[{product:"A",qty:1,rate:100,gst:5,sourceAmount:105,sourceTax:5}],interestIncluded:true,roundOffOn:false};
 const s={"sales-invoices":[b,{...b,id:"odcms",sourceFirm:"ODCMS"},{...b,id:"native",sourceImport:false},{...b,id:"cancel",status:"Cancelled"}],"sales-returns":[r],"purchase-bills":[{id:"demo-purchase",amount:40000}]};
 const all=historicalGstReport(s,"main");assert.equal(all.tax,95);assert.equal(all.taxable,1900);assert.equal(all.total,1995);assert.equal(all.records.length,3);
 assert.equal(historicalGstReport(s,"main","Sri","2026-11").tax,50);assert.equal(historicalGstReport(s,"main","Sri","2026-12").tax,-5);assert.equal(historicalGstReport(s,"main","ODCMS").tax,50);assert.equal(historicalGstReport(s,"other").tax,0);
});

test("all-firm category breakdown equals separate source-firm category totals even for identical products",async()=>{
 const {historicalSalesReport}=await import("../src/features/agri/historical-sales-report.ts");
 const mk=(id,no,sourceFirm,amount)=>({id,no,sourceImport:true,sourceFirm,firmId:"main",customer:"QA",sourceTotal:amount,sourceTaxable:amount,sourceTax:0,sourceDue:amount,paid:0,date:prior,lines:[{product:"UREA",qty:1,rate:amount,gst:0,sourceAmount:amount,sourceTax:0}]});
 const s={"sales-invoices":[mk("a","123","Sri Venkateswara",100),mk("b","ODCMS123","ODCMS",200)]};
 const all=historicalSalesReport(s,"main"),a=historicalSalesReport(s,"main","Sri Venkateswara"),b=historicalSalesReport(s,"main","ODCMS");
 for(const c of all.categories)assert.equal(c.value,a.categories.find(x=>x.category===c.category).value+b.categories.find(x=>x.category===c.category).value);
 assert.equal(all.categories.find(x=>x.category==="Fertilizer").value,200);
});

test("source GST totals flag unexplained bill/taxable/tax differences without treating them as collected tax",async()=>{
 const {historicalGstReport}=await import("../src/features/agri/historical-gst-report.ts");
 const s={"sales-invoices":[{...bill,sourceImport:true,sourceFirm:"ODCMS",sourceTotal:1050,sourceTaxable:1000,sourceTax:0}]};
 const r=historicalGstReport(s,"main");assert.equal(r.tax,0);assert.equal(r.difference,50);assert.equal(r.differenceCount,1);assert.equal(r.records[0].difference,50);
});
