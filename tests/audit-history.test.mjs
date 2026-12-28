import test from "node:test";
import assert from "node:assert/strict";
import {registerHooks} from "node:module";
registerHooks({resolve(s,c,n){try{return n(s,c)}catch(e){if(s.startsWith(".")&&e.code==="ERR_MODULE_NOT_FOUND")return n(s+".ts",c);throw e}}});
const {auditEvents,saleAuditDetails,preserveAuditDeletion,AUDIT_ARCHIVE}=await import("../src/features/agri/audit-history-model.ts");
test("Read-only audit distinguishes before and after, unknown fields and source firms",()=>{
 const a={id:"a",no:"S-100",firmId:"main",sourceFirm:"ODCMS",customer:"QA",history:[{at:"2026-12-28T17:00:00Z",by:"Owner",what:"Edited",details:["Batch: A → B","Reason: spelling correction"]}]};
 const b={...a,id:"b",no:"S-101",firmId:"other"};
 const store={"sales-invoices":[a,b]};
 const snapshot=JSON.stringify(store);
 const events=auditEvents(store,"main");
 assert.equal(events.length,1);assert.equal(events[0].firm,"ODCMS");assert.equal(events[0].ref,"S-100");assert.deepEqual(events[0].changes[0],{field:"Batch",before:"A",after:"B",note:""});assert.equal(events[0].changes[1].note,"Reason: spelling correction");assert.equal(JSON.stringify(store),snapshot);assert.equal(auditEvents(store,"other")[0].ref,"S-101");
});
test("Bill amount and balance changes use actual totals and paid values",()=>{
 const before={id:"sale",paid:300,lines:[{product:"QA",qty:2,rate:500,gst:0,batch:"A"}],gstEnabled:false};
 const after={...before,lines:[{...before.lines[0],rate:400}]};
 const result=saleAuditDetails(before,after);
 assert.match(result[0],/Bill amount: ₹ 1,000.00 → ₹ 800.00/);
 assert.match(result[1],/Balance due: ₹ 700.00 → ₹ 500.00/);
 assert.equal(result.length,2);assert.deepEqual(saleAuditDetails(before,before),[]);
});
test("Deleted record history is preserved without source mutation or cross-firm leakage",()=>{
 const target={id:"x",firmId:"firm-2",no:"X1",customer:"QA",paid:0,sourceImport:false,lines:[{qty:1,rate:100,gst:0}],history:[{what:"Created",at:"2026-12-27T00:00:00Z"}],billImage:"secret"};
 const store={"sales-invoices":[]};
 const updated=preserveAuditDeletion(store,"sales-invoices",target,"2026-12-28T00:00:00Z","Owner");
 assert.equal(updated[AUDIT_ARCHIVE].length,1);assert.equal(updated[AUDIT_ARCHIVE][0].billImage,undefined);assert.equal(auditEvents(updated,"main").length,0);
 const events=auditEvents(updated,"firm-2");assert.equal(events.length,2);assert.equal(events[0].action,"Deleted");assert.equal(events[0].deleted,true);assert.equal(events[0].ref,"X1");assert.equal(store[AUDIT_ARCHIVE],undefined);
});

test("imported audit shows receipt reversals but excludes unrelated demo farmer actions",()=>{
 const h=[{what:"Reversed",at:"2026-12-28T00:00:00Z"}];const store={customers:[{id:"md",name:"Imported Farmer",sourceImport:true}], "crop-intakes":[{id:"demo",customer:"Demo Farmer",history:h},{id:"imported",customer:"Imported Farmer",history:h}], "receipt-reversals":[{id:"r",no:"RC-1",customer:"Imported Farmer",historicalTest:true,history:h}]};
 const events=auditEvents(store,"main",true);assert.deepEqual(events.map(v=>v.ref).sort(),["RC-1","imported"]);assert.ok(events.some(e=>e.module==="receipt-reversals"));assert.equal(auditEvents(store,"main").some(e=>e.ref==="RC-1"),false);
});
