import test from "node:test";
import assert from "node:assert/strict";
import {registerHooks} from "node:module";
registerHooks({resolve(s,c,n){try{return n(s,c)}catch(e){if(s.startsWith(".")&&e.code==="ERR_MODULE_NOT_FOUND")return n(s+".ts",c);throw e}}});
const {invoicePaymentStatus,importedPaymentLabel}=await import("../src/features/agri/imported-invoice-status.ts");
const {matchesInvoiceMode,receivedByMode}=await import("../src/features/agri/invoice-grid-utils.ts");
const base={id:"old",no:"V-01",customer:"QA",sourceImport:true,sourceTotal:10000,payMode:"Cash",sourcePaymentType:"Cash",status:"Paid",firmId:"main"};
test("Cash source label doesn't determine payment status; source records stay unchanged",()=>{
 const unpaid={...base,paid:0,sourceDue:10000};
 const partial={...base,paid:4000,sourceDue:6000};
 const paid={...base,paid:10000,sourceDue:0};
 assert.deepEqual([unpaid,partial,paid].map(invoicePaymentStatus),["Credit","Partial","Paid"]);
 assert.equal(importedPaymentLabel(partial),"Part-paid");assert.equal(unpaid.payMode,"Cash");
 assert.equal(matchesInvoiceMode(unpaid,"Cash"),false);assert.equal(matchesInvoiceMode(unpaid,"Credit"),true);
 assert.equal(receivedByMode(paid,[],"Cash"),0);assert.equal(receivedByMode(partial,[],"Cash"),0);
 const direct={billId:partial.id,firmId:"main",cash:1000,upi:500,amount:1500};
 assert.equal(receivedByMode(partial,[],"Cash",direct),1000);
 assert.equal(receivedByMode(partial,[],"UPI",direct),500);
 assert.equal(matchesInvoiceMode(partial,"Cash",[],direct),true);
 const unlinked={id:"r",customer:"QA",firmId:"main",againstInvoice:"V-01",amount:4000,mode:"Cash"};
 assert.equal(receivedByMode(partial,[unlinked],"Cash"),0);
 const posted={...unlinked,postedAllocations:[{invoiceId:partial.id,amount:4000}]};
 assert.equal(receivedByMode(partial,[posted],"Cash"),4000);
 const normal={...base,sourceImport:false,status:"Partial",paid:4000,lines:[{qty:1,rate:10000,gst:0}]};
 assert.equal(matchesInvoiceMode(normal,"Cash"),true);assert.equal(receivedByMode(normal,[],"Cash"),4000);
});

test("actual bank + cash on imported bills displays both, and split excludes noncash crop",async()=>{
 const {importedVerifiedModes,importedVerifiedModeLabel}=await import("../src/features/agri/invoice-grid-utils.ts");
 const paid={...base,sourceDue:10000,paid:0,historicalPaymentApplied:10000,sourceFirm:"ODCMS"};
 const r=(id,mode,amount)=>({id,no:id,date:"2026-12-01",customer:"QA",firmId:"main",mode,amount,postedAllocations:[{invoiceId:paid.id,sourceFirm:"ODCMS",amount}]});
 const entries=[r("a","Cash",230),r("b","Bank transfer",100),r("c","Card",20),r("d","Crop settlement",50)];
 const amounts=importedVerifiedModes(paid,entries);assert.equal(amounts.get("Cash"),230);assert.equal(amounts.get("Bank transfer"),100);assert.equal(amounts.get("Card"),20);assert.equal(receivedByMode(paid,entries,"Split"),350);assert.equal(receivedByMode(paid,entries,"Bank transfer"),100);
 assert.match(importedVerifiedModeLabel(paid,entries),/Cash \+ Bank transfer \+ Card/);assert.match(importedVerifiedModeLabel(paid,entries),/Crop adjusted/);assert.equal(matchesInvoiceMode(paid,"Cash",[]),false);
});
