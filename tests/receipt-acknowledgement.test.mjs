import test from "node:test";
import assert from "node:assert/strict";
import {registerHooks} from "node:module";
registerHooks({resolve(s,c,n){try{return n(s,c)}catch(e){if(s.startsWith(".")&&e.code==="ERR_MODULE_NOT_FOUND")return n(s+".ts",c);throw e}}});
const {receiptAcknowledgementKey,finalizeReceiptAcknowledgement,receiptAcknowledgementOf}=await import("../src/features/agri/receipt-acknowledgement.ts");
const {applyCollectionInterestReceipt,reversePostedSettlement}=await import("../src/features/agri/store.ts");
const {receiptNumber}=await import("../src/features/agri/payment-receipt.ts");
const {todayIso}=await import("../src/features/agri/format.ts");
// Synthetic tiny PNG: no real person's signature or payment.
const png="data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/lfsAAAAASUVORK5CYII=";
const day=todayIso(),farmer={id:"f",name:"QA",firmId:"main",balance:4200};
const base={customers:[farmer],receipts:[],settlements:[],"sales-invoices":[]};
const r={id:"r",firmId:"main",customer:"QA",no:"RC-0001",date:day,mode:"Cash",reference:"",amount:2500,balanceBefore:4200,assessmentInterest:100,totalDueBefore:4300,balanceAfter:1800,principalPaid:2500,interestPaid:0,otherDuePaid:0,unappliedAdvance:0,postedAllocations:[{invoiceId:"bill",amount:2500}],postedInterestAllocations:[]};
test("signature is bound to exact receipt, amounts and bill allocations; paper request is not signed",()=>{
 const draft={method:"digital",signature:png,key:receiptAcknowledgementKey(r,farmer.id),confirmedAt:new Date().toISOString()};
 const saved=finalizeReceiptAcknowledgement(base,r,draft);
 assert.equal(receiptAcknowledgementOf(saved).status,"Signature captured");
 assert.equal(saved.acknowledgementDraft,undefined);
 for(const edit of [{amount:2600},{balanceAfter:1700},{no:"RC-0002"},{mode:"UPI"},{reference:"changed"},{postedAllocations:[{invoiceId:"different",amount:2500}]}])assert.equal(finalizeReceiptAcknowledgement(base,{...r,...edit},draft),null);
 assert.equal(finalizeReceiptAcknowledgement(base,r,{...draft,signature:"https://example.com/sign.png"}),null);
 assert.equal(receiptAcknowledgementOf(finalizeReceiptAcknowledgement(base,r,{method:"paper"})).status,"Paper signature pending");
 assert.equal(receiptAcknowledgementOf(finalizeReceiptAcknowledgement(base,{...r,farmerAcknowledgement:saved.farmerAcknowledgement},undefined)),undefined);
});
test("signed interest receipt validates actual saved allocation and reversal preserves signature history",()=>{
 const bill={id:"bill",no:"F-1",date:new Date(Date.parse(day+"T00:00:00Z")-6*86400000).toISOString().slice(0,10),customer:"QA",firmId:"main",paid:0,status:"Credit",interestIncluded:true,roundOffOn:false,lines:[{product:"QA",qty:1,rate:4200,gst:0}]};
 const state={...base,"sales-invoices":[bill],products:[]};
 const row={id:"receipt",no:receiptNumber(state,"main"),firmId:"main",customer:"QA",date:day,mode:"Cash",amount:2500,reference:"",collectionInterestEntries:[{invoiceId:"bill",mode:"fixed",value:"100",due:4200,amount:100}]};
 const unsigned=applyCollectionInterestReceipt(state,row);
 const posted=unsigned.receipts[0];
 const draft={method:"digital",signature:png,key:receiptAcknowledgementKey(posted,farmer.id),confirmedAt:new Date().toISOString()};
 const signed=applyCollectionInterestReceipt(state,{...row,acknowledgementDraft:draft});
 assert.equal(signed.customers[0].balance,1800);
 assert.equal(receiptAcknowledgementOf(signed.receipts[0]).status,"Signature captured");
 assert.equal(applyCollectionInterestReceipt(state,{...row,amount:2600,acknowledgementDraft:draft}),state);
 const reversed=reversePostedSettlement(signed,signed.settlements[0].id);
 assert.equal(reversed.customers[0].balance,4200);
 assert.equal(receiptAcknowledgementOf(reversed["receipt-reversals"][0]).status,"Signature captured");
});
test("paper thumb impression is only a pending paper acknowledgement, never a stored fingerprint",()=>{
 const saved=finalizeReceiptAcknowledgement(base,r,{method:"thumb-paper",signature:png,biometricTemplate:"not accepted"});
 const ack=receiptAcknowledgementOf(saved);
 assert.equal(ack.status,"Thumb impression pending");
 assert.equal(ack.method,"thumb-paper");assert.equal(ack.signature,undefined);assert.equal(ack.confirmedAt,undefined);
 assert.equal(receiptAcknowledgementOf({...saved,farmerAcknowledgement:{...ack,signature:png}}),undefined);
});
