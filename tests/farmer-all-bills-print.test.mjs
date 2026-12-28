import {test} from "node:test";
import assert from "node:assert/strict";
import {registerHooks} from "node:module";
registerHooks({resolve(specifier,context,next){try{return next(specifier,context)}catch(e){if(specifier.startsWith(".")&&e.code==="ERR_MODULE_NOT_FOUND")return next(specifier+".ts",context);throw e;}}});
const {buildFarmerBillsPrintModel,defaultAllBillsOptions,exactPendingBags,printLineValue}=await import("../src/features/agri/farmer-all-bills-print.ts");
const today="2026-12-26";
const opts=(extra={})=>({...defaultAllBillsOptions(today),...extra});
const person=(extra={})=>({id:"f",name:"QA farmer",balance:1700,creditDays:30,...extra});
const bill=(id,rate,paid=0,extra={})=>({id,no:id,date:"2026-11-25",customer:"QA farmer",paid,lines:[{product:"Fertilizer",qty:2,unit:"Bag",batch:"B1",expiry:"2028-01-01",gst:0,rate}],...extra});
test("selection, actual paid/partial/pending, exclusions and account difference tally",()=>{
 const bills=[bill("paid",500,1000),bill("partial",500,400),bill("pending",500),bill("cancelled",2000,100,{status:"Cancelled"}),bill("other",100,0,{date:"2026-08-01"})];
 const r=buildFarmerBillsPrintModel(person(),bills,[],opts({showCancelled:true}),today);
 assert.deepEqual([r.billCount,r.paidCount,r.partialCount,r.pendingCount,r.cancelledCount,r.itemCount],[3,1,1,1,1,3]);
 assert.deepEqual([r.totalBilled,r.settled,r.pending,r.accountAdjustment,r.interest,r.payable],[3000,1400,1600,0,0,1600]);
 const pending=buildFarmerBillsPrintModel(person(),bills,[],opts({scope:"pending",showCancelled:true}),today);
 assert.equal(pending.billCount,2);assert.equal(pending.cancelledCount,0);
 const paid=buildFarmerBillsPrintModel(person(),bills,[],opts({scope:"paid",season:"All seasons"}),today);
 assert.equal(paid.payable,0);assert.equal(paid.accountAdjustment,0);
 const all=buildFarmerBillsPrintModel(person(),bills,[],opts({season:"All seasons"}),today);
 assert.equal(all.accountAdjustment,-100);assert.equal(all.payable,1700);
});
test("amount interest is round-to-paisa and print only",()=>{
 const b=bill("pending",500.25,0,{interestIncluded:true,roundOffOn:false});
 const original=JSON.stringify(b);
 const r=buildFarmerBillsPrintModel(person({balance:1000.5}),[b],[],opts({interestOn:true,method:"months",rate:"2.5",months:"6"}),today);
 assert.equal(r.interest,150.08);assert.equal(r.payable,1150.58);
 assert.equal(JSON.stringify(b),original);assert.equal(r.problem,"");
 const custom=buildFarmerBillsPrintModel(person(),[b],[],opts({interestOn:true,method:"months",rate:"custom",customRate:"3",months:"custom",customMonths:"1.5"}),today);
 assert.equal(custom.interest,45.02);
});
test("bill-date and due-date methods differ, honor promise and reject missing terms",()=>{
 const b=bill("pending",500);
 const due=buildFarmerBillsPrintModel(person(),[b],[],opts({interestOn:true,method:"date",dateBasis:"due",tillDate:"2027-01-24"}),today);
 const byBill=buildFarmerBillsPrintModel(person(),[b],[],opts({interestOn:true,method:"date",dateBasis:"bill",tillDate:"2027-01-24"}),today);
 assert.equal(due.interest,20);assert.equal(byBill.interest,40);
 const promised=buildFarmerBillsPrintModel(person({promiseDate:"2027-01-30"}),[b],[],opts({interestOn:true,method:"date",dateBasis:"due",tillDate:"2027-01-24"}),today);
 assert.equal(promised.interest,0);
 const missing=buildFarmerBillsPrintModel(person({creditDays:undefined,sourceImport:true}),[b],[],opts({interestOn:true,method:"date",dateBasis:"due",tillDate:"2027-01-24"}),today);
 assert.match(missing.problem,/no verified due date/);
});
test("bag interest only verified unpaid quantities; never pro-rata estimate from money",()=>{
 const unpaid=bill("bag",500),partial=bill("part",500,300),unknown=bill("unknown",500,0,{lines:[{qty:2,rate:500,product:"Fertilizer",gst:0}]}),returned=bill("ret",500,0,{returnedAmount:500});
 assert.equal(exactPendingBags(unpaid),2);assert.equal(exactPendingBags(partial),null);assert.equal(exactPendingBags(unknown),null);assert.equal(exactPendingBags(returned),null);
 const r=buildFarmerBillsPrintModel(person(),[unpaid],[],opts({interestOn:true,method:"bag",perBag:"20",months:"3"}),today);
 assert.equal(r.interest,120);assert.equal(r.pendingBags,2);assert.equal(r.problem,"");
 const invalid=buildFarmerBillsPrintModel(person(),[partial],[],opts({interestOn:true,method:"bag",perBag:"20",months:"3"}),today);
 assert.match(invalid.problem,/no verified pending bag/);assert.equal(invalid.pendingBags,null);
});
test("selected receipt amounts use actual invoice-ID allocations, not receipt totals or guessing",()=>{
 const a=bill("a",500,500),b=bill("b",500,100,{date:"2026-08-01"}),legacy=bill("c",500,0,{no:"duplicate"}),legacy2=bill("d",500,0,{no:"duplicate"});
 const receipts=[
 {id:"recorded",no:"RC1",date:"2026-12-26",amount:1000,postedAllocations:[{invoiceId:"a",no:"a",amount:500},{invoiceId:"b",no:"b",amount:100}],ledgerAllocation:[{no:"a",amount:999},{no:"Advance (Cr)",amount:400}]},
 {id:"unverified",no:"RC2",amount:50,againstInvoice:"a"},
 {id:"duplicate",no:"RC3",amount:100,ledgerAllocation:[{no:"duplicate",amount:100}]},
 {id:"reversed",no:"RC4",status:"Reversed",amount:999,ledgerAllocation:[{no:"a",amount:999}]}
 ];
 const scope=buildFarmerBillsPrintModel(person(),[a,b,legacy,legacy2],receipts,opts(),today);
 assert.equal(scope.payments.length,2);
 const posted=scope.payments.find(p=>p.receipt.id==="recorded");
 assert.equal(posted.scopedAmount,500);assert.equal(posted.received,1000);
 assert.deepEqual(posted.allocation.map(p=>p.label),["a"]);
 const referenced=scope.payments.find(p=>p.receipt.id==="unverified");
 assert.equal(referenced.received,50);assert.equal(referenced.scopedAmount,null);
 assert.deepEqual(referenced.allocation,[]); // actual reference shown, not an inferred allocation
 assert.equal(scope.payments.some(p=>p.receipt.id==="duplicate"),false);
 const all=buildFarmerBillsPrintModel(person(),[a,b,legacy,legacy2],receipts,opts({season:"All seasons"}),today);
 assert.equal(all.payments.length,3);assert.ok(all.unlinkedPayments>=2);
 assert.deepEqual(all.payments.find(p=>p.receipt.id==="unverified").allocation,[]);
});
test("unknown line quantity is printed as unrecorded, exact decimals retained",()=>{
 const p=printLineValue({product:"A",qty:2,rate:10.125,gst:0,batch:"B",unit:"Bag"});
 assert.equal(p.qty,"2 Bag");assert.match(p.amount,/20\.25/);
 assert.equal(printLineValue({qty:0,rate:0,gst:0,product:"Unknown"}).qty,"Not recorded");
});

test("All-bills report uses the same evidence-based category as the ledger",()=>{
 const products=[{id:"p",name:"QA crop protection",category:"Pesticide"},{id:"s",name:"QA maize seed",category:"Seed"},{id:"f",name:"QA nutrient",category:"Fertilizer"}];
 const row=(id,productsList,extra={})=>bill(id,500,0,{lines:productsList.map(product=>({product,qty:1,rate:500,gst:0})),...extra});
 const rows=[row("INV-1",["QA crop protection"]),row("INV-2",["QA maize seed","QA nutrient"]),row("INV-3",["Unknown"]),row("321",["Unknown"],{sourceImport:true,sourceFirm:"Sri Venkateswara"}),row("F-OLD-123",["Unknown"],{sourceImport:true})];
 const r=buildFarmerBillsPrintModel(person(),rows,[],opts(),today,[],products);
 const map=new Map(r.blocks.map(b=>[b.bill.id,b.category]));
 assert.equal(map.get("INV-1"),"Pesticide");assert.equal(map.get("INV-2"),"Mixed");assert.equal(map.get("INV-3"),"Unclassified");assert.equal(map.get("321"),"Pesticide");assert.equal(map.get("F-OLD-123"),"Fertilizer");
});

test("Older period covers every bill strictly before previous season without duplicating balances",()=>{
 const current=bill("present",500,200,{date:"2026-12-01"});
 const last=bill("previous",400,300,{date:"2026-09-01"});
 const old1=bill("prior1",300,100,{date:"2026-04-10"});
 const old2=bill("prior2",200,0,{date:"2025-12-01"});
 const undated=bill("undated",100,0,{date:""});
 const rows=[current,last,old1,old2,undated];
 const farmer=person({balance:3000});
 const older=buildFarmerBillsPrintModel(farmer,rows,[],opts({season:"Older bills"}),today);
 assert.deepEqual(older.blocks.map(b=>b.bill.id),["prior2","prior1"]);
 assert.equal(older.pending,900);assert.equal(older.accountAdjustment,0);
 const prior=buildFarmerBillsPrintModel(farmer,rows,[],opts({season:"Kharif 2026"}),today);
 assert.deepEqual(prior.blocks.map(b=>b.bill.id),["previous"]);
 const all=buildFarmerBillsPrintModel(farmer,rows,[],opts({season:"All seasons"}),today);
 assert.equal(all.billCount,5);assert.equal(all.payable,3000);
});

test("Bulk print interest selection only affects the selected period and manual category rules",async()=>{
 const {selectablePrintInterestBills,bulkPrintInterestSelection}=await import("../src/features/agri/farmer-all-bills-print.ts");
 const products=[{id:"p",name:"Fertilizer",category:"Fertilizer"},{id:"s",name:"QA Seed",category:"Seed"}];
 const one=bill("F1",500,0);
 const paid=bill("F2",500,1000);
 const seed=bill("S1",500,0,{lines:[{product:"QA Seed",qty:2,rate:500,gst:0}]});
 const old=bill("F3",500,0,{date:"2026-04-01"});
 const r=buildFarmerBillsPrintModel(person(),[one,paid,seed,old],[],opts(),today,[],products);
 const policy={Fertilizer:"select",Seed:"none",Pesticide:"all"};
 const ids=selectablePrintInterestBills(r.blocks,products,policy).map(r=>r.block.bill.id);
 assert.deepEqual(ids,["F1"]);
 assert.deepEqual(bulkPrintInterestSelection(["old-selection"],ids,true),["old-selection","F1"]);
 assert.deepEqual(bulkPrintInterestSelection(["old-selection","F1"],ids,false),["old-selection"]);
});

test("Print interest defaults to each original bill date through today, not a shared three-month period",()=>{
 const today="2026-12-28";
 const options=defaultAllBillsOptions(today);
 assert.deepEqual([options.method,options.dateBasis,options.tillDate],["date","bill",today]);
 const rows=[bill("older",500,0,{date:"2026-10-29"}),bill("newer",500,0,{date:"2026-11-28"}),bill("today",500,0,{date:today}),bill("paid",500,1000,{date:"2026-10-29"})];
 const result=buildFarmerBillsPrintModel(person({balance:3000}),rows,[],{...options,season:"All seasons",interestOn:true},today);
 assert.equal(result.problem,"");
 assert.deepEqual(Object.fromEntries(result.blocks.map(b=>[b.bill.id,b.interest])),{older:40,paid:0,newer:20,today:0});
 assert.equal(result.interest,60);assert.equal(result.payable,3060);
});

test("Optional print fields preserve original values and totals, including source firm",async()=>{
 const {reportPrintItemDetails,reportBillFirm}=await import("../src/features/agri/farmer-all-bills-print.ts");
 const line={product:"Seed",qty:3,rate:500,gst:0,batch:"A23",expiry:"2028-01-01",mfg:"2026-07-01",company:"QA Co",unit:"Bag"};
 assert.deepEqual(reportPrintItemDetails(line),["Batch: A23","Expiry: 01 Jan 2028"]);
 assert.deepEqual(reportPrintItemDetails(line,{collectionShowBatch:false,collectionShowExpiry:false,collectionShowMfg:true,collectionShowCompany:true}),["Mfg: 01 Jul 2026","Company: QA Co"]);
 assert.deepEqual(reportPrintItemDetails({...line,mfg:undefined,company:undefined},{collectionShowBatch:false,collectionShowExpiry:false,collectionShowMfg:true,collectionShowCompany:true}),["Mfg: Not recorded","Company: Not recorded"]);
 assert.equal(printLineValue(line).qty,"3 Bag");
 assert.equal(printLineValue(line,false).qty,"3");
 assert.equal(printLineValue(line,false).amount,printLineValue(line).amount);
 const store={shop:[{id:"main",shopName:"Main shop"}],firms:[{id:"f",shopName:"Second shop"}]};
 assert.equal(reportBillFirm({id:"1",firmId:"f"},store),"Second shop");
 assert.equal(reportBillFirm({id:"2",sourceImport:true,sourceFirm:"ODCMS"},store),"ODCMS");
 assert.equal(reportBillFirm({id:"3",sourceImport:true},store),"Source firm not recorded");
});

test("Manual print-interest rates stay scoped to individual selected invoice IDs",()=>{
 const today="2026-12-28",farmer=person({balance:3000});
 const options={...defaultAllBillsOptions(today),interestOn:true,season:"All seasons",interestPolicy:{Fertilizer:"select",Seed:"select",Pesticide:"select"}, interestSelectedIds:["F1","F2","F4"],billInterestRates:{F1:"2",F2:"3",F3:"99",F4:"99"}};
 const rows=[bill("F1",500,0,{date:"2026-11-28"}),bill("F2",500,0,{date:"2026-11-28"}),bill("F3",500,0,{date:"2026-11-28"}),bill("F4",500,1000,{date:"2026-11-28"})];
 const products=[{id:"f",name:"Fertilizer",category:"Fertilizer"}];
 const r=buildFarmerBillsPrintModel(farmer,rows,[],options,today,[],products);
 assert.equal(r.problem,"");
 assert.deepEqual(Object.fromEntries(r.blocks.map(b=>[b.bill.id,b.interest])),{F1:20,F2:30,F3:0,F4:0});
 assert.equal(r.interest,50);assert.equal(r.payable,3050);
 const bad=buildFarmerBillsPrintModel(farmer,rows,[],{...options,billInterestRates:{F1:"101",F2:"3"}},today,[],products);
 assert.match(bad.problem,/F1/);
});

test("Old Data fully-unpaid print estimates for screenshot bills calculate without altering stored balances",()=>{
 const today="2026-12-28";
 const source=(id,amount,date,category)=>bill(id,amount/2,0,{date,sourceImport:true,sourceTotal:amount,sourceDue:amount,sourceStatus:"Unpaid",lines:[{product:category,qty:2,rate:amount/2,gst:0}]});
 const rows=[source("RAB-26-27-F23",2000,"2026-12-08","Fertilizer"),source("RAB-26-27-P185",4230,"2026-12-20","Pesticide"),source("RAB-26-27-P217",700,"2026-12-23","Pesticide")];
 const products=[{id:"f",name:"Fertilizer",category:"Fertilizer"},{id:"p",name:"Pesticide",category:"Pesticide"}];
 const farmer=person({sourceImport:true,balance:6930});
 const options={...defaultAllBillsOptions(today),interestOn:true,interestPolicy:{Fertilizer:"select",Pesticide:"select",Seed:"select"},interestSelectedIds:rows.map(r=>r.id),billInterestRates:Object.fromEntries(rows.map(r=>[r.id,"2"]))};
 const before=JSON.stringify({farmer,rows});
 const r=buildFarmerBillsPrintModel(farmer,rows,[],options,today,[],products);
 assert.equal(r.problem,"");
 assert.deepEqual(r.blocks.map(b=>[b.interest,b.historicalInterestEstimate]),[[26.67,true],[22.56,true],[2.33,true]]);
 assert.equal(r.interest,51.56);assert.equal(r.payable,6981.56);assert.equal(JSON.stringify({farmer,rows}),before);
 const part={...rows[0],sourceDue:1500,paid:500};
 const partial=buildFarmerBillsPrintModel(farmer,[part],[],options,today,[],products);
 assert.ok(partial.problem);assert.equal(partial.interest,0);
 const already={id:"s",customer:farmer.name,firmId:"main",date:"2026-12-20",interest:10,interestBillBreakdown:[{id:rows[0].id,interest:10}]};
 assert.match(buildFarmerBillsPrintModel(farmer,rows,[],options,today,[already],products).problem,/already recorded/);
});
