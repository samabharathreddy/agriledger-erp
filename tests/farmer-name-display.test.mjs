import test from "node:test";
import assert from "node:assert/strict";
import {registerHooks} from "node:module";
registerHooks({resolve(s,c,n){try{return n(s,c)}catch(e){if(s.startsWith(".")&&e.code==="ERR_MODULE_NOT_FOUND")return n(s+".ts",c);throw e}}});
const {displayPartyName}=await import("../src/features/agri/format.ts");
const {farmerMatchesSearch,farmerLedgerCSV,farmerAccountOverview}=await import("../src/features/agri/farmer-ledger-analytics.ts");
const {farmerSearchMatches}=await import("../src/features/agri/sale-search.ts");
test("same village and name: both search results are visible, labels are clean and phone identifies exactly one account",()=>{
 const a={id:"first",name:"QA  FARMER [source row 14]",phone:"9876543210",village:"Village A",balance:30050};
 const b={id:"second",name:"QA FARMER [source row 51]",phone:"9999988888",village:"Village A",balance:0};
 const rows=[a,b],before=structuredClone(rows);
 assert.deepEqual(rows.map(r=>displayPartyName(r.name).replace(/\s+/g," ")),["QA FARMER","QA FARMER"]);
 assert.deepEqual(rows.filter(r=>farmerMatchesSearch(r,"QA FARMER")).map(r=>r.id),["first","second"]);
 assert.deepEqual(rows.filter(r=>farmerSearchMatches("QA FARMER",r)).map(r=>r.id),["first","second"]);
 assert.deepEqual(rows.filter(r=>farmerMatchesSearch(r,"9876543210")).map(r=>r.id),["first"]);
 assert.deepEqual(rows.filter(r=>farmerMatchesSearch(r,"9999988888")).map(r=>r.id),["second"]);
 const csv=farmerLedgerCSV(rows,new Map([[a.name,400],[b.name,300]]));
 assert.ok(!csv.includes("[source row"));assert.ok(csv.includes('"9876543210","400","30050"'));assert.ok(csv.includes('"9999988888","300","0"'));
 assert.deepEqual(rows,before);
 assert.equal(displayPartyName("Regular Farmer (ODCMS)"),"Regular Farmer (ODCMS)");
});
test("balance explanation exactly reconciles sale dues to actual account balance without posting a transaction",()=>{
 assert.deepEqual(farmerAccountOverview(555440,203440),{billDue:203440,otherNet:352000,accountDue:555440,accountCredit:0});
 assert.deepEqual(farmerAccountOverview(-15.25,20),{billDue:20,otherNet:-35.25,accountDue:0,accountCredit:15.25});
 assert.deepEqual(farmerAccountOverview(1000,1000),{billDue:1000,otherNet:0,accountDue:1000,accountCredit:0});
});
