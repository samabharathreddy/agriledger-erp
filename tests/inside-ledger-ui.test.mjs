import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
registerHooks({resolve(specifier,context,next){try{return next(specifier,context)}catch(e){if(specifier.startsWith(".")&&e.code==="ERR_MODULE_NOT_FOUND")return next(specifier+".ts",context);throw e;}}});
const {insideLedgerDate,insideEntryMatches,insideTopProducts,insideLineValue,insideColumnWidth,insideLedgerCsvCell,insideThemeOf,INSIDE_LEDGER_THEMES}=await import("../src/features/agri/inside-ledger-ui.ts");
test("Date-only history keeps a single readable date plus actual weekday, and new entries can show captured IST clock",()=>{
  assert.deepEqual(insideLedgerDate("2026-12-21"),{date:"21 Dec 2026",subtitle:"Mon"});
  assert.deepEqual(insideLedgerDate("2026-12-21",{id:"qa",postedAt:"2026-12-21T10:00:00Z"}),{date:"21 Dec 2026",subtitle:"3:30 pm"});
  assert.deepEqual(insideLedgerDate(""),{date:"Date unavailable",subtitle:"Not recorded"});
  assert.equal(insideLedgerDate("2026-02-31").date,"Date unavailable");
});
test("Entry counts and filter predicates agree for bills/payments/returns/lending/actual settlement entries",()=>{
  const rows=[{kind:"bill"},{kind:"payment",row:{id:"rc",notes:"Received at billing"}},{kind:"return"},{kind:"cash"},{kind:"interest"},{kind:"discount"},{kind:"payment",row:{id:"r2",notes:"Season settlement ST1, Rabi"}}];
  assert.equal(rows.filter(r=>insideEntryMatches(r,"all")).length,7);
  assert.equal(rows.filter(r=>insideEntryMatches(r,"payment")).length,2);
  assert.equal(rows.filter(r=>insideEntryMatches(r,"settlement")).length,3);
  assert.equal(rows.filter(r=>insideEntryMatches(r,"bill")).length,1);
  assert.equal(rows.filter(r=>insideEntryMatches(r,"return")).length,1);
  assert.equal(rows.filter(r=>insideEntryMatches(r,"cash")).length,1);
});
test("Top product bars use real positive item values, ignore cancellations and never invent imported line amounts",()=>{
  const base={product:"Seed",batch:"Q1",qty:2,rate:50,gst:10};
  assert.equal(insideLineValue({id:"n"},base),110);
  assert.equal(insideLineValue({id:"archive",sourceImport:true},base),null);
  assert.equal(insideLineValue({id:"archive",sourceImport:true},{...base,sourceAmount:119.55}),119.55);
  const result=insideTopProducts([
    {id:"b1",lines:[base,{product:"Fertilizer",qty:2,rate:200,gst:0}]},
    {id:"b2",sourceImport:true,lines:[{...base,sourceAmount:119.55},{product:"Unknown",qty:8,rate:190,gst:0}]},
    {id:"c1",status:"Cancelled",lines:[{product:"Cancelled",qty:20,rate:100,gst:0}]},
  ]);
  assert.deepEqual(result,[{product:"Fertilizer",value:400},{product:"Seed",value:229.55}]);
});
test("Compact date, status and money minima stay readable after resize; invalid theme or export data is safe",()=>{
  assert.equal(insideColumnWidth("date",56),112);
  assert.equal(insideColumnWidth("balance",10),112);
  assert.equal(insideColumnWidth("entry",5000),640);
  assert.equal(insideColumnWidth("date",NaN),112);
  assert.equal(insideThemeOf("invalid"),"khataPremium");
  assert.equal(insideThemeOf("village"),"village");
  assert.equal(INSIDE_LEDGER_THEMES.length,7);
  assert.equal(insideLedgerCsvCell("=SUM(A1:A2)"),"\"'=SUM(A1:A2)\"");
  assert.equal(insideLedgerCsvCell(-200),"\"-200\"");
});

test("Season comparison uses the previous agricultural season and ignores cancelled entries",async()=>{
  const {previousLedgerSeason,ledgerSeasonTrend}=await import("../src/features/agri/inside-ledger-ui.ts");
  assert.equal(previousLedgerSeason("Rabi 2026-27"),"Kharif 2026");
  assert.equal(previousLedgerSeason("Kharif 2026"),"Summer 2026");
  assert.equal(previousLedgerSeason("Summer 2026"),"Rabi 2025-26");
  const entries=[{season:"Kharif 2026",credit:100,debit:200},{season:"Rabi 2026-27",credit:300,debit:50},{season:"Rabi 2026-27",credit:9990,debit:9990,cancelled:true}];
  assert.equal(ledgerSeasonTrend(entries,"Rabi 2026-27","credit"),200);
  assert.equal(ledgerSeasonTrend(entries,"Rabi 2026-27","debit"),-75);
  assert.equal(ledgerSeasonTrend(entries,"Summer 2026","credit"),null);
});
test("Historical trial previews never require a source mutation and handle partial, advance and settlement math",async()=>{
  const {historicalTrial}=await import("../src/features/agri/inside-ledger-ui.ts");
  assert.deepEqual(historicalTrial("collect",1000,450),{valid:true,after:550});
  assert.deepEqual(historicalTrial("collect",1000,1250),{valid:true,after:-250});
  assert.deepEqual(historicalTrial("lend",1000,100),{valid:true,after:1100});
  assert.deepEqual(historicalTrial("settle",1000,700,50,350),{valid:true,after:0});
  assert.equal(historicalTrial("settle",1000,1001,0,0).valid,false);
  assert.equal(historicalTrial("collect",1000,-1).valid,false);
  assert.equal(historicalTrial("lend",1000,1.001).valid,false);
});

test("Ledger bill headings use recorded category, exact catalog and explicit legacy series without guessing numerical bills",async()=>{
 const {ledgerBillClass,ledgerBillTitle,ledgerLineClass,insideCategoryPurchases,ledgerGridColumn}=await import("../src/features/agri/inside-ledger-ui.ts");
 const l={product:"Legacy item",batch:"A",qty:1,rate:100,gst:0,sourceAmount:100};
 assert.equal(ledgerBillTitle({id:"a",sourceImport:true,no:"RAB-26-27-P217",lines:[l]},[]),"Pesticide Bill");
 assert.equal(ledgerBillTitle({id:"b",sourceImport:true,no:"F5010",lines:[l]},[]),"Fertilizer Bill");
 assert.equal(ledgerBillTitle({id:"c",sourceImport:true,no:"10496",lines:[{...l,category:"CRYSTAL"}]},[]),"Sales Bill");
 assert.equal(ledgerBillTitle({id:"d",no:"001",lines:[{...l,category:"Pesticides"}]},[]),"Pesticide Bill");
 assert.equal(ledgerBillClass({id:"e",no:"001",lines:[{...l,category:"Seeds"},{...l,category:"Fertilizer"}]},[]),"Mixed");
 assert.equal(ledgerLineClass({...l,product:"DAP 18:46:0"},[]),"Fertilizer");
 assert.equal(ledgerLineClass({...l,product:"Sample"},[{id:"m",name:"Sample",category:"Seed"}]),"Seed");
 const totals=insideCategoryPurchases([{id:"d",no:"P-01",sourceImport:true,lines:[l]},{id:"e",sourceImport:true,lines:[{...l,category:"Seeds",sourceAmount:150}]},{id:"f",sourceImport:true,lines:[{...l,category:"CRYSTAL",sourceAmount:25}]},{id:"cancel",status:"Cancelled",sourceImport:true,lines:[{...l,category:"Seeds",sourceAmount:999}]}],[]);
 assert.deepEqual(totals,[{category:"Fertilizer",value:0},{category:"Pesticide",value:100},{category:"Seed",value:150},{category:"Unclassified",value:25}]);
 assert.ok(32+58+["date","entry","category","item","qty","rate","credit","debit","balance","status"].reduce((a,k)=>a+ledgerGridColumn(k),0)<=1100);
 assert.equal(ledgerGridColumn("entry",300),300);
});

test("Exact product evidence from explicit series classifies older numeric bills, conflicts remain unclassified",async()=>{
  const {ledgerProductClassIndex,ledgerBillTitle}=await import("../src/features/agri/inside-ledger-ui.ts");
  const l={product:"Historical Product",batch:"A",qty:1,rate:100,gst:0};
  const i=ledgerProductClassIndex([], [{id:"a",no:"RAB-26-27-P217",lines:[l]}]);
  assert.equal(ledgerBillTitle({id:"b",no:"10496",lines:[l]},i),"Pesticide Bill");
  const conflict=ledgerProductClassIndex([], [{id:"a",no:"F-001",lines:[l]},{id:"b",no:"P-001",lines:[l]}]);
  assert.equal(ledgerBillTitle({id:"c",no:"10496",lines:[l]},conflict),"Sales Bill");
});


test("Confirmed historical invoice series overrides conflicting item labels in the archive only",async()=>{
 const {ledgerBillTitle,ledgerLineClass,ledgerProductClassIndex,insideCategoryPurchases}=await import("../src/features/agri/inside-ledger-ui.ts");
 const l={product:"Historical Crop Product",qty:1,rate:100,gst:0,sourceAmount:100};
 const sri={id:"a",no:"13846",sourceImport:true,sourceFirm:"Sri Venkateswara",lines:[l]};
 assert.equal(ledgerBillTitle(sri,[]),"Pesticide Bill");
 assert.equal(ledgerLineClass(l,[],sri),"Pesticide");
 assert.equal(ledgerBillTitle({...sri,sourceFirm:"ODCMS"},[]),"Sales Bill");
 assert.equal(ledgerBillTitle({...sri,sourceImport:false},[]),"Sales Bill");
 assert.equal(ledgerBillTitle({...sri,no:"F-OLD-123"},[]),"Fertilizer Bill");
 assert.equal(ledgerBillTitle({...sri,no:"SEEDOLD123"},[]),"Seed Bill");
 assert.equal(ledgerBillTitle({...sri,no:"BERCCOL123"},[]),"Sales Bill");
 assert.equal(ledgerLineClass({...l,category:"Fertilizer"},[],sri),"Pesticide");
 const conflict=ledgerProductClassIndex([{id:"p",name:l.product,category:"Seed"}],[sri]);
 assert.equal(ledgerLineClass(l,conflict,sri),"Pesticide");
 assert.equal(ledgerLineClass({...l,product:"DAP 18:46:0"},[],{...sri,no:"RAB-26-27-P218"}),"Pesticide");
 assert.equal(ledgerLineClass({...l,category:"Pesticide"},conflict,{...sri,no:"RAB-26-27-F57"}),"Fertilizer");
 assert.equal(ledgerLineClass({...l,category:"Fertilizer"},conflict,{...sri,no:"SEEDOLD123"}),"Seed");
 assert.equal(ledgerLineClass(l,conflict,{...sri,sourceImport:false}),"Unclassified");
 assert.equal(ledgerBillTitle(sri,conflict),"Pesticide Bill");
 assert.deepEqual(insideCategoryPurchases([sri],[]),[{category:"Fertilizer",value:0},{category:"Pesticide",value:100},{category:"Seed",value:0},{category:"Unclassified",value:0}]);
});


test("Ledger pagination displays all four pages without gaps and bounds large page sets",async()=>{
 const {ledgerPageTokens}=await import("../src/features/agri/inside-ledger-ui.ts");
 assert.deepEqual(ledgerPageTokens(1,4),[1,2,3,4]);
 assert.deepEqual(ledgerPageTokens(4,4),[1,2,3,4]);
 assert.deepEqual(ledgerPageTokens(1,14),[1,2,3,4,5,"gap",14]);
 assert.deepEqual(ledgerPageTokens(7,14),[1,"gap",6,7,8,"gap",14]);
 assert.deepEqual(ledgerPageTokens(13,14),[1,"gap",10,11,12,13,14]);
 assert.deepEqual(ledgerPageTokens(99,0),[1]);
 assert.equal(ledgerPageTokens(500000,1000000).length,7);
});


test("Ledger rate summary uses actual per-item unit rates, does not double-tax archives or invent averages",async()=>{
 const {ledgerLineRate,ledgerRateSummary}=await import("../src/features/agri/inside-ledger-ui.ts");
 const a={product:"A",batch:"A1",qty:4,rate:1250,gst:18,unit:"Ltr"};
 const b={product:"B",batch:"B1",qty:3,rate:3100,gst:0,unit:"Ltr"};
 const archive={id:"old",sourceImport:true,lines:[a,b]};
 assert.equal(ledgerLineRate(archive,a),1250);
 assert.equal(ledgerLineRate({id:"new"},a),1475);
 assert.deepEqual(ledgerRateSummary(archive),{kind:"multiple",value:null});
 assert.deepEqual(ledgerRateSummary({...archive,lines:[a]}),{kind:"single",value:1250});
 assert.deepEqual(ledgerRateSummary({...archive,lines:[a,{...a,product:"C"}]}),{kind:"common",value:1250});
 assert.deepEqual(ledgerRateSummary({...archive,lines:[a,{...a,unit:"Kg"}]}),{kind:"multiple",value:null});
 assert.deepEqual(ledgerRateSummary({...archive,lines:[{...a,rate:0}]}),{kind:"single",value:0});
 assert.deepEqual(ledgerRateSummary({...archive,lines:[{...a,rate:undefined}]}),{kind:"unknown",value:null});
 assert.deepEqual(ledgerRateSummary({...archive,lines:[a,{...b,rate:undefined}]}),{kind:"multiple",value:null});
 assert.deepEqual(ledgerRateSummary({...archive,lines:[]}),{kind:"unknown",value:null});
});


test("Rate is hidden by default and migrated legacy choices; a new explicit selection persists",async()=>{
 const {ledgerVisibleColumns}=await import("../src/features/agri/inside-ledger-ui.ts");
 const allowed=["date","rate","credit","debit","status","season"], defaults=["date","credit","debit","status"];
 assert.deepEqual(ledgerVisibleColumns(null,null,allowed,defaults),defaults);
 assert.deepEqual(ledgerVisibleColumns(null,["season","rate","date","credit"],allowed,defaults),["season","date","credit"]);
 assert.deepEqual(ledgerVisibleColumns(["date","rate","credit","rate"],["date","credit"],allowed,defaults),["date","rate","credit"]);
 assert.deepEqual(ledgerVisibleColumns(null,["rate"],allowed,defaults),defaults);
 assert.deepEqual(ledgerVisibleColumns(["bad"],["bad"],allowed,defaults),defaults);
});


test("Bills date range is inclusive, handles unset bounds and preserves undated records only without a filter",async()=>{
 const {ledgerBillDateMatches,ledgerBillPresetRange}=await import("../src/features/agri/inside-ledger-ui.ts");
 assert.equal(ledgerBillDateMatches("2026-10-23","2026-10-23","2026-10-23"),true);
 assert.equal(ledgerBillDateMatches("2026-10-23","2026-10-24",""),false);
 assert.equal(ledgerBillDateMatches("2026-10-23","","2026-10-23"),true);
 assert.equal(ledgerBillDateMatches("","2026-10-01","2026-10-31"),false);
 assert.equal(ledgerBillDateMatches("","",""),true);
 assert.equal(ledgerBillDateMatches("2026-10-23","2026-11-01","2026-10-01"),false);
 assert.equal(ledgerBillDateMatches("2026-02-31","2026-01-01","2026-12-31"),false);
 assert.deepEqual(ledgerBillPresetRange("today","2026-12-27"),{from:"2026-12-27",to:"2026-12-27"});
 assert.deepEqual(ledgerBillPresetRange("last7","2026-01-02"),{from:"2025-12-27",to:"2026-01-02"});
 assert.deepEqual(ledgerBillPresetRange("last30","2026-01-02"),{from:"2025-12-04",to:"2026-01-02"});
 assert.deepEqual(ledgerBillPresetRange("month","2026-12-27"),{from:"2026-12-01",to:"2026-12-27"});
 assert.deepEqual(ledgerBillPresetRange("any","2026-12-27"),{from:"",to:""});
});


test("Ledger/Bills season scope stays 32 ledger entries to 30 bills when custom dates are cleared",async()=>{
 const {ledgerScopedBillEntries}=await import("../src/features/agri/inside-ledger-ui.ts");
 const entries=[...Array.from({length:30},(_,i)=>({kind:"bill",season:"Rabi 2025-26",date:`2026-03-${String(i+1).padStart(2,"0")}` })),{kind:"payment",season:"Rabi 2025-26",date:"2026-03-05"},{kind:"payment",season:"Rabi 2025-26",date:"2026-03-12"},...Array.from({length:3},(_,i)=>({kind:"bill",season:"Rabi 2026-27",date:`2026-12-${String(i+1).padStart(2,"0")}`}))];
 assert.equal(entries.filter(e=>e.season==="Rabi 2025-26").length,32);
 assert.equal(ledgerScopedBillEntries(entries,"Rabi 2025-26",{from:"",to:""}).length,30);
 assert.equal(ledgerScopedBillEntries(entries,"Rabi 2025-26",{from:"2026-12-01",to:"2026-12-31"}).length,3);
 assert.equal(ledgerScopedBillEntries(entries,"Rabi 2025-26",{from:"",to:""}).length,30);
 assert.equal(ledgerScopedBillEntries(entries,"All seasons",{from:"",to:""}).length,33);
});


test("Category list exactly reconciles to summary for unknown, recorded and excluded invoice rows",async()=>{
 const {ledgerCategoryItems,insideCategoryPurchases}=await import("../src/features/agri/inside-ledger-ui.ts");
 const line={product:"Item A",batch:"B123",qty:3,rate:100,gst:0,sourceAmount:300,category:"Brand only"};
 const bills=[{id:"a",no:"BERCCOL123",date:"2026-06-01",sourceImport:true,lines:[line,{...line,sourceAmount:100.25,product:"Item B"}]},{id:"b",no:"F123",date:"2026-01-01",sourceImport:true,lines:[{...line,product:"Known fertilizer",category:"Fertilizer",sourceAmount:50}]},{id:"c",no:"C1",status:"Cancelled",sourceImport:true,lines:[{...line,sourceAmount:999}]},{id:"d",no:"D1",sourceImport:true,lines:[{...line,sourceAmount:undefined}]},{id:"e",no:"E1",sourceImport:true,lines:[{...line,sourceAmount:-5}]}];
 const summary=insideCategoryPurchases(bills,[]);
 const list=ledgerCategoryItems(bills,[],"Unclassified");
 assert.equal(list.length,2);assert.equal(list.reduce((s,x)=>s+x.amount,0),summary.find(x=>x.category==="Unclassified").value);
 assert.equal(list[0].invoice,"BERCCOL123");assert.equal(list[0].sourceCategory,"Brand only");assert.equal(list[0].quantity,3);
 assert.deepEqual(ledgerCategoryItems(bills,[],"Fertilizer").map(x=>x.amount),[50]);
});


test("Historical category drill-down follows confirmed series and preserves original amount and source labels",async()=>{
 const {ledgerCategoryItems,insideCategoryPurchases,ledgerProductClassIndex}=await import("../src/features/agri/inside-ledger-ui.ts");
 const l={product:"Shared product",category:"Fertilizer",qty:1,rate:100,gst:0,sourceAmount:100};
 const sales=[{id:"p",no:"RAB-26-27-P218",sourceImport:true,sourceFirm:"Sri Venkateswara",lines:[l]},{id:"f",no:"F57",sourceImport:true,sourceFirm:"Sri Venkateswara",lines:[{...l,category:"Pesticide",sourceAmount:200}]},{id:"n",no:"2346",sourceImport:true,sourceFirm:"Sri Venkateswara",lines:[{...l,sourceAmount:300}]},{id:"s",no:"S-1",sourceImport:true,sourceFirm:"Sri Venkateswara",lines:[{...l,sourceAmount:400}]}];
 const index=ledgerProductClassIndex([],sales);
 assert.deepEqual(insideCategoryPurchases(sales,index),[{category:"Fertilizer",value:200},{category:"Pesticide",value:400},{category:"Seed",value:400},{category:"Unclassified",value:0}]);
 assert.equal(ledgerCategoryItems(sales,index,"Pesticide").reduce((n,r)=>n+r.amount,0),400);
 assert.equal(ledgerCategoryItems(sales,index,"Fertilizer")[0].sourceCategory,"Pesticide");
});

test("backdated imported receipt ledger keeps payment date and separately labels the recorded time",()=>{
 const d=insideLedgerDate("2026-12-28",{id:"r",historicalTest:true,postedAt:"2026-12-28T21:25:00Z"});
 assert.equal(d.date,"28 Dec 2026");assert.match(d.subtitle,/Recorded 29 Dec 2026 · 2:55 am/);
});
