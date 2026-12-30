import test from "node:test";
import assert from "node:assert/strict";
import {importedPayables} from "../src/features/agri/imported-payables.ts";
const account=(id,amount,name="Same Name")=>({id,name,sourceImport:true,sourcePayable:amount,balance:888});
test("source payable snapshot sums distinct party rows exactly, not receivables or demo suppliers",()=>{
 const snapshot=importedPayables([account("a",1.01),account("b",200.22),account("c",0),{id:"demo",sourcePayable:900}]);
 assert.equal(snapshot.total,201.23);
 assert.equal(snapshot.partyCount,3);
 assert.deepEqual(snapshot.balances.map(x=>x.id),["b","a"]);
});
test("zero verified payable differs from missing or incomplete source values",()=>{
 assert.equal(importedPayables([account("a",0)]).total,0);
 assert.equal(importedPayables([]),null);
 assert.equal(importedPayables([account("a",100),account("b",undefined)]),null);
 assert.equal(importedPayables([account("a",100),account("a",100)]),null);
 assert.equal(importedPayables([account("a",-100)]),null);
});
