import test from "node:test";
import assert from "node:assert/strict";
import {registerHooks} from "node:module";
registerHooks({resolve(specifier,context,next){try{return next(specifier,context)}catch(e){if(specifier.startsWith(".")&&e.code==="ERR_MODULE_NOT_FOUND")return next(specifier+".ts",context);throw e;}}});
const {ALL_VILLAGES,MISSING_VILLAGE,villageKey,villageLabel,villageMatches,farmerBalances,farmerMatchesSearch,billDueDate,farmerDueStatus,farmerAgeingBucket,farmerLedgerCSV,trendDateMatches,farmerTrendBuckets}=await import("../src/features/agri/farmer-ledger-analytics.ts");
const {ledgerBillTotals}=await import("../src/features/agri/farmer-ledger-model.ts");
const bill=(id,date,amount,paid=0,extra={})=>({id,no:id,customer:"QA Farmer",date,paid,lines:[{product:"QA F",qty:1,rate:amount,gst:0}],...extra});
const farmer=(id,village,balance,extra={})=>({id,name:"QA-"+id,village,balance,...extra});

test("villages include explicit unknown values and due totals do not offset other farmers' advances",()=>{
  const rows=[farmer("a"," A ",100),farmer("b","A",-40),farmer("c","B",50),farmer("d"," ",20)];
  assert.deepEqual(rows.filter(r=>villageMatches(r,"A")).map(r=>r.id),["a","b"]);
  assert.deepEqual(farmerBalances(rows.filter(r=>villageMatches(r,"A"))),{due:100,advance:40});
  assert.deepEqual(farmerBalances(rows),{due:170,advance:40});
  assert.equal(villageKey(rows[3]),MISSING_VILLAGE);
  assert.equal(villageLabel(MISSING_VILLAGE),"Village not added");
  assert.equal(rows.filter(r=>villageMatches(r,MISSING_VILLAGE)).length,1);
  assert.equal(rows.filter(r=>villageMatches(r,ALL_VILLAGES)).length,4);
});
test("phone queries normalize country prefix, formatted local phone and alternate numbers",()=>{
  const c=farmer("a","A",20,{phone:"+91 98765-43210",altPhone:"88888 12345"});
  for(const query of ["9876543210","+919876543210","+91 98765 43210","91 9876543210","98765","8888812345","QA-a"])assert.equal(farmerMatchesSearch(c,query),true,query);
  assert.equal(farmerMatchesSearch(c,"9999999999"),false);
  assert.equal(farmerMatchesSearch(c,"Crop 98765"),false);
});
test("honor explicit promise date, 0-day credit and missing historical terms",()=>{
  const b=bill("b","2026-12-01",1000);
  const today="2026-12-26";
  const promised=farmer("f","A",1000,{creditDays:7,promiseDate:"2027-01-02"});
  const immediate=farmer("f","A",1000,{creditDays:0});
  const unknown=farmer("f","A",1000,{sourceImport:true});
  assert.equal(billDueDate(promised,b),"2027-01-02");
  assert.equal(farmerDueStatus(promised,[b],today).status,"due");
  assert.equal(farmerDueStatus(immediate,[b],today).overdueDays,25);
  assert.equal(farmerDueStatus(unknown,[b],today).status,"unknown");
  assert.equal(farmerAgeingBucket(unknown,b,today),"unknown");
  assert.equal(farmerAgeingBucket(promised,b,today),"not-due");
  assert.equal(farmerDueStatus(farmer("f","A",-10),[b],today).status,"advance");
  assert.equal(farmerDueStatus(farmer("f","A",10),[],today).status,"unknown");
  assert.equal(billDueDate({...promised,creditDays:"",promiseDate:""} ,b),null);
  assert.equal(billDueDate({...promised,creditDays:30,promiseDate:"2026-11-01"},b),"2026-12-31");
});
test("32 months, empty months, and undated historical bills all reconcile exactly",()=>{
  const rows=[bill("first","2024-05-01",100,25),bill("middle","2025-02-28",200,100),bill("last","2026-12-25",300,200),bill("undated","",75,0)];
  const opts={season:"All seasons",from:"",to:"",today:"2026-12-26"};
  const buckets=farmerTrendBuckets(rows,[],opts);
  assert.ok(buckets.length<=8);
  assert.equal(buckets[0].fromMonth,"2024-05");
  assert.equal(buckets.at(-2).toMonth,"2026-12");
  assert.equal(buckets.at(-1).mk,"undated");
  assert.equal(buckets.reduce((s,b)=>s+b.billed,0),ledgerBillTotals(rows).billed);
  assert.equal(buckets.reduce((s,b)=>s+b.collected,0),ledgerBillTotals(rows).settled);
  assert.ok(buckets.some(b=>b.billed===0),"empty groups retained");
});
test("custom dates override retained incompatible season and include exact end date only",()=>{
  const opts={season:"Rabi 2026-27",from:"2025-06-01",to:"2025-07-31",today:"2026-12-26"};
  assert.equal(trendDateMatches("2025-07-31",opts),true);
  assert.equal(trendDateMatches("2025-08-01",opts),false);
  assert.equal(trendDateMatches("",opts),false);
  const rows=[bill("first","2025-06-01",100,25),bill("last","2025-07-31",200,100),bill("later","2025-08-01",300,200)].filter(r=>trendDateMatches(r.date,opts));
  const buckets=farmerTrendBuckets(rows,[],opts);
  assert.deepEqual(buckets.map(b=>b.billed),[100,200]);
});
test("CSV is filtered, safely escaped, with receivables and advance separate",()=>{
  const records=[farmer("a","A",100,{name:"=HYPERLINK(\"bad\")",phone:"+91 9999999999"}),farmer("b","B",-20),farmer("c","A",-15,{name:"\t=1+1"})];
  const filtered=records.filter(r=>villageMatches(r,"A"));
  const csv=farmerLedgerCSV(filtered,new Map());
  assert.equal(csv.split("\r\n").length,3);
  assert.ok(!csv.includes("QA-b"));
  assert.ok(csv.includes("'=HYPERLINK"));
  assert.ok(csv.includes("'+91"));
  assert.ok(csv.includes("'\t=1+1"));
  assert.ok(csv.includes('"0","15"'));
});
