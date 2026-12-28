import test from "node:test";import assert from "node:assert/strict";import {registerHooks} from "node:module";
registerHooks({resolve(s,c,n){try{return n(s,c)}catch(e){if(s.startsWith(".")&&e.code==="ERR_MODULE_NOT_FOUND")return n(s+".ts",c);throw e}}});
const {historicalReturnDetail}=await import("../src/features/agri/historical-return-detail.ts");
const row={id:"r",no:"SR0001",historicalReturn:true,status:"Adjusted",sourceTotal:1800,dueReduction:1800,creditAmount:0,refundAmount:0,restock:true,dueAfter:29600,reason:"QA return",lines:[{product:"Test",qty:1,rate:1800,gst:0}]};
test("active return shows active values and reversed detail identifies original values separately",()=>{
 const active=historicalReturnDetail(row);assert.equal(active.title,"Sales return · SR0001");assert.equal(active.reversed,false);
 const reversed=historicalReturnDetail({...row,status:"Reversed",reversedAt:"2026-12-28T22:00:00Z"});
 assert.equal(reversed.reversed,true);const values=Object.fromEntries(reversed.values);
 assert.match(values["Original credit note"],/1,800/);assert.match(values["Active credit / refund"],/₹ 0/);assert.equal(values["Active stock effect"],"None");assert.equal(values["Stock originally restored"],"Yes");assert.equal(values["Stock restored"],undefined);assert.equal(values["Reversed at"],"2026-12-28T22:00:00Z");
 assert.match(values["Invoice due after original return"],/29,600/);
});
