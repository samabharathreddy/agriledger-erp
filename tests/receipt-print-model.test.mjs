import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {registerHooks} from "node:module";
registerHooks({resolve(s,c,n){try{return n(s,c)}catch(e){if(s.startsWith(".")&&e.code==="ERR_MODULE_NOT_FOUND")return n(s+".ts",c);throw e}}});
const {receiptPrintData,receiptPrintTime,receiptLabel,receiptBalanceContext,RECEIPT_LANGUAGES,receiptSignedAmount}=await import("../src/features/agri/receipt-print-model.ts");
test("receipt print uses original time, exact allocations and balance snapshot, which tally",()=>{
 const r={id:"r",no:"RC-0112",postedAt:"2026-12-27T18:00:01Z",date:"2026-12-27",amount:5000,mode:"Cash",reference:"",balanceBefore:6070,assessmentInterest:16.8,totalDueBefore:6086.8,principalPaid:4983.2,interestPaid:16.8,otherDuePaid:0,balanceAfter:1086.8,interestDueAfter:0,postedAllocations:[{invoiceId:"first",no:"INV-0182",amount:4200},{invoiceId:"next",no:"F-0059",amount:783.2}],postedInterestAllocations:[{invoiceId:"first",no:"INV-0182",amount:16.8}]};
 const p=receiptPrintData(r);
 assert.match(p.time,/11:30:01.*pm IST/i);
 assert.equal(p.recordedDate,"2026-12-27");
 assert.deepEqual(p.allocations,[{no:"INV-0182",principal:4200,interest:16.8,total:4216.8},{no:"F-0059",principal:783.2,interest:0,total:783.2}]);
 assert.equal(p.allocations.reduce((n,a)=>n+a.total,0),5000);
 assert.equal(p.remaining,1086.8);
 assert.equal(receiptPrintTime({id:"old"}),"—");
 const legacy=receiptPrintData({id:"legacy",amount:200,date:"2025-01-01",mode:"Cash"});
 assert.equal(legacy.snapshot,false);assert.equal(legacy.remaining,undefined);
});
test("receipt print supports six local languages and bilingual labels, and all 15 design treatments",()=>{
 for(const [lang] of RECEIPT_LANGUAGES){for(const k of ["title","received","remaining","invoice","principal","interest","signed","paperPending","documents"])assert.ok(receiptLabel(k,lang));}
 for(const [lang] of RECEIPT_LANGUAGES.filter(([k])=>k!=="en"))assert.notEqual(receiptLabel("title",lang),receiptLabel("title","en"));
 assert.match(receiptSignedAmount(-500,"te"),/500/);
 const css=readFileSync(new URL("../src/features/agri/receipt-print-sheet.css",import.meta.url),"utf8");
 for(let i=2;i<=15;i++)assert.match(css,new RegExp("ag-sheet-payment-receipt\\.ag-sheet-design-"+i+"\\s"));
});
test("receipt bank fields use only the original firm, configurable bank details, no automatic payment request",async()=>{
 const {receiptBankFields}=await import("../src/features/agri/receipt-print-model.ts");
 const shop={id:"shop",firmId:"firm-a",bankName:"QA Bank",bankBranch:"QA Branch",accountName:"QA Firm",accountNo:"000001",ifsc:"QA0000",upiId:"qa@example"};
 assert.equal(receiptPrintData({id:"r",firmId:"firm-a"}).firmId,"firm-a");
 assert.deepEqual(receiptBankFields(shop,"firm-b"),[]);
 assert.deepEqual(receiptBankFields({id:"shop"},"main"),[]);
 assert.deepEqual(receiptBankFields(shop,"firm-a"),[["Bank / branch","QA Bank · QA Branch"],["Account holder","QA Firm"],["Account no.","000001"],["IFSC","QA0000"],["UPI ID","qa@example"]]);
 for(const [lang] of RECEIPT_LANGUAGES)for(const k of ["bankDetails","bankName","holder","accountNo","ifsc","upi","thumbSign","thumbPending"])assert.ok(receiptLabel(k,lang));
});
test("optional QR is non-payable in demo and real QR is restricted to the correct outstanding firm",async()=>{
 const {receiptPrintQr}=await import("../src/features/agri/receipt-print-model.ts");
 const shop={id:"shop",firmId:"a",bankQr:"data:image/png;base64,QA"};
 const options={show:true,demo:false,demoQr:"TEST ONLY",outstanding:500,allowReal:true};
 assert.equal(receiptPrintQr(shop,"a",options),shop.bankQr);
 assert.equal(receiptPrintQr(shop,"b",options),"");
 assert.equal(receiptPrintQr(shop,"a",{...options,outstanding:0}),"");
 assert.equal(receiptPrintQr(shop,"a",{...options,allowReal:false}),"");
 assert.equal(receiptPrintQr(shop,"a",{...options,show:false}),"");
 assert.equal(receiptPrintQr(shop,"a",{...options,demo:true,allowReal:false,outstanding:0}),"TEST ONLY");
});

test("imported payment receipt header follows the source firm and never assumes the active shop",async()=>{
 const {historicalReceiptSourceLabel}=await import("../src/features/agri/receipt-print-model.ts");
 assert.equal(historicalReceiptSourceLabel({id:"r",historicalTest:true,historicalSourceFirm:"ODCMS",firmId:"main"}),"ODCMS");
 assert.equal(historicalReceiptSourceLabel({id:"r",historicalTest:true,postedAllocations:[{sourceFirm:"ODCMS"},{sourceFirm:"ODCMS"}]}),"ODCMS");
 assert.equal(historicalReceiptSourceLabel({id:"r",historicalTest:true,postedAllocations:[{sourceFirm:"ODCMS"},{sourceFirm:"Sri Venkateswara"}]}),"Multiple source firms");
 assert.equal(historicalReceiptSourceLabel({id:"r",historicalTest:true}),"Imported working copy");
 assert.equal(historicalReceiptSourceLabel({id:"r",firmId:"main"}),undefined);
});

test("backdated imported receipt labels balances as entry-date snapshots, not prior-day running balances",()=>{
 const r={id:"backdated",historicalTest:true,date:"2026-12-28",postedAt:"2026-12-28T21:25:00Z",balanceBefore:484654,balanceAfter:484574,amount:100};
 assert.equal(receiptPrintData(r).backdatedAccountSnapshot,true);
 assert.equal(receiptPrintData({...r,date:"2026-12-29"}).backdatedAccountSnapshot,false);
 assert.match(receiptBalanceContext("en"),/when this receipt was entered/);for(const [lang] of RECEIPT_LANGUAGES)assert.ok(receiptBalanceContext(lang));
});
