import {registerHooks} from "node:module";
import {test} from "node:test";
import assert from "node:assert/strict";
registerHooks({resolve(s,c,n){try{return n(s,c)}catch(e){if(s.startsWith(".")&&e.code==="ERR_MODULE_NOT_FOUND")return n(s+".ts",c);throw e;}}});
const {invoiceCalendarPlacement,invoiceReturnPrefill}=await import("../src/features/agri/invoice-grid-utils.ts");
const {notificationKind,notificationDuration}=await import("../src/features/agri/notifications.ts");
const {prepareSalesReturn,returnDraftLines,returnCommitMatches}=await import("../src/features/agri/return-plan.ts");
const {gLinkedSaleSummary,gReviewNumberProblem,makeGInvoice,gBuildReviewPayload,gSourceProblem}=await import("../src/features/agri/ginvoice.ts");
const {applyEffects,replaceSalesReturn}=await import("../src/features/agri/store.ts");
const {totalsOf,dueOf,todayIso}=await import("../src/features/agri/format.ts");
const line={product:"QA Seed",batch:"QA-1",qty:5,rate:100,gst:5,unit:"Bag",hsn:"12099190",expiry:"2099-01-01"};
const sale={id:"s",no:"QA-F-1",date:todayIso(),customer:"QA Farmer",status:"Partial",paid:100,lines:[line],gstEnabled:true,discount:25,freight:10,roundOffOn:false,placeOfSupply:"Telangana"};
const seed=()=>({shop:[{shopName:"QA Seller",gstin:"36AAACC1111A1Z1",address:"Market Road",town:"Warangal",pin:"506001",state:"Telangana"}],customers:[{id:"c",name:"QA Farmer",gstin:"36AAABA1111A1Z1",address:"Farm Road",town:"Warangal",pin:"506002",state:"Telangana",balance:410}],products:[{id:"p",name:line.product,stock:10,hsn:line.hsn}],batches:[{id:"b",product:line.product,batchNo:line.batch,qty:10}],"sales-invoices":[sale],"sales-returns":[],"e-invoices":[]});
const draft=(st,qty=2)=>({id:"r",no:"SR-QA-1",date:todayIso(),reason:"Bought extra",customer:sale.customer,invoiceId:sale.id,invoiceNo:sale.no,restock:true,refundMode:"Adjust in ledger",lines:returnDraftLines(st,st["sales-invoices"][0]).map(l=>({...l,qty}))});
test("return confirmation uses the actual stored quantities, settlement and source balance",()=>{
 let st=seed();const d=draft(st);const plan=prepareSalesReturn(st,d,{isNew:true});assert.deepEqual(plan.errors,{});
 let out=applyEffects({...st,"sales-returns":[plan.row]},"sales-returns",plan.row);
 const saved=out["sales-returns"][0];assert.equal(returnCommitMatches(saved,plan.row),true);
 assert.equal(returnCommitMatches({...saved,creditAmount:99},plan.row),false);assert.equal(returnCommitMatches(undefined,plan.row),false);
 assert.equal(totalsOf(saved).total,200);assert.equal(out.products[0].stock,12);assert.equal(out.batches[0].qty,12);assert.equal(out["sales-invoices"][0].returnedAmount,200);assert.equal(dueOf(out["sales-invoices"][0]),210);assert.equal(out.customers[0].balance,210);
 const edit={...saved,lines:saved.lines.map(l=>({...l,qty:1}))};const editPlan=prepareSalesReturn(out,edit);const changed=replaceSalesReturn(out,editPlan.row);assert.equal(returnCommitMatches(changed["sales-returns"][0],editPlan.row),true);assert.equal(changed.products[0].stock,11);assert.equal(dueOf(changed["sales-invoices"][0]),310);
});
test("unreconciled historical over-return blocks further posting",()=>{
 const st=seed();st["sales-returns"]=[{...draft(st,1),id:"legacy",lines:[{...line,qty:7}],status:"Adjusted"}];
 const plan=prepareSalesReturn(st,draft(st,1),{isNew:true});assert.match(plan.errors.lines,/Earlier returns|remaining quantity/);
});
test("G-Invoice preserves the source number, allows unique internal review number and exposes posted returns",()=>{
 let st=seed();const g=makeGInvoice(st,sale);assert.equal(g.invoiceNo,sale.no);assert.equal(gReviewNumberProblem(st,{...g,no:"GST-2026/001"}),"");
 st["e-invoices"]=[{...g,id:"duplicate",no:"GST-2026/001"}];assert.match(gReviewNumberProblem(st,{...g,no:"gst-2026/001"}),/exists/);
 const d=draft(st);const r=prepareSalesReturn(st,d,{isNew:true}).row;st=applyEffects({...st,"sales-returns":[r]},"sales-returns",r);
 const summary=gLinkedSaleSummary(st,g);assert.equal(summary.returns.length,1);assert.equal(summary.returned,200);assert.equal(summary.net,310);assert.equal(summary.due,210);assert.equal(summary.needsReconciliation,false);
 assert.equal(gBuildReviewPayload(g,st["sales-invoices"][0],st).payload,null);assert.match(gSourceProblem({...sale,status:"Draft"}),/Post the original sale/);
 const legacy={...st,"sales-invoices":[{...sale,returnedAmount:0}]};assert.equal(gLinkedSaleSummary(legacy,g).needsReconciliation,true);assert.equal(gBuildReviewPayload(g,legacy["sales-invoices"][0],legacy).payload,null);
});
test("invoice calendar stays inside viewport on up/down scroll, narrow displays and zoom",()=>{
 for(const [w,h,z] of [[1366,768,1],[360,520,1],[1024,600,1.25],[1600,900,.8]])for(const rect of [{left:1100,top:42,bottom:80},{left:700,top:650,bottom:690},{left:-20,top:-180,bottom:-142}]){
  const p=invoiceCalendarPlacement(rect,w,h,z);assert.ok(p.left*z>=12-1e-6);assert.ok(p.top*z>=12-1e-6);assert.ok((p.left+p.width)*z<=w-12+1e-6);assert.ok((p.top+p.maxHeight)*z<=h-12+1e-6);
 }
 const state={query:"QA-1",period:"All time",seasonKey:null,custom:["2026-12-01","2026-12-25"],payMode:"All",saleType:"All",status:"Returns",villageFilter:"All",ageBucket:null,sort:{key:"date",dir:-1},page:2,perPage:15,checked:["s"],selectedId:"s",mainScroll:180,gridScroll:30,gridScrollLeft:10};const restored=invoiceReturnPrefill({invoiceGridReturn:state});assert.equal(restored.invoiceGridRestore.query,"QA-1");assert.equal(restored.invoiceGridRestore.status,"Returns");
});
test("warning and success notifications have distinct semantics and reading time",()=>{
 assert.equal(notificationKind("Return SR-0001 saved successfully · ₹1,350 credit note posted"),"saved");assert.equal(notificationKind("Return not saved. Review stock."),"warning");assert.equal(notificationKind("Invoice is cancelled — return cannot be created"),"warning");assert.equal(notificationKind("Return SR-001 updated successfully"),"edited");assert.equal(notificationKind("G-Invoice draft saved"),"saved");assert.equal(notificationDuration("Return not saved."),8000);assert.equal(notificationDuration("Return saved successfully"),5500);
});

test("GSTIN autofill uses exact same-firm saved profile and never invents external address",async()=>{
 const {gLookupSavedGstin}=await import("../src/features/agri/ginvoice.ts");const st=seed();const result=gLookupSavedGstin(st,"36aaaba1111a1z1","buyer",sale);assert.equal(result.kind,"matched");assert.equal(result.fields.buyerAddress,"Farm Road");assert.equal(result.fields.buyerPin,"506002");assert.equal(result.fields.buyerStateCode,"36");assert.match(result.message,/not portal-verified/);
 const seller=gLookupSavedGstin(st,"36AAACC1111A1Z1","seller",sale);assert.equal(seller.fields.sellerAddress,"Market Road");assert.equal(seller.fields.sellerCity,"Warangal");
 const unknown=gLookupSavedGstin(st,"29AAABA1111A1Z1","buyer",sale);assert.equal(unknown.kind,"unknown");assert.deepEqual(unknown.fields,{buyerStateCode:"29"});
 const duplicate={...st,customers:[...st.customers,{...st.customers[0],id:"dup"}]};assert.equal(gLookupSavedGstin(duplicate,"36AAABA1111A1Z1","buyer",sale).kind,"ambiguous");
 const mismatch={...st,customers:[{...st.customers[0],name:"Other customer"}]};assert.equal(gLookupSavedGstin(mismatch,"36AAABA1111A1Z1","buyer",sale).kind,"mismatch");
 assert.equal(gLookupSavedGstin(st,"INVALID","buyer",sale).kind,"invalid");
});
test("counter sales badge counts today's active sale invoices only for the selected firm",async()=>{
 const {todayActiveInvoiceCount}=await import("../src/features/agri/invoice-grid-utils.ts");const day="2026-12-25";const rows=[{...sale,id:"1",date:day},{...sale,id:"2",date:day,returnedAmount:500},{...sale,id:"2",date:day},{...sale,id:"3",date:day,status:"Cancelled"},{...sale,id:"4",date:day,status:"Draft"},{...sale,id:"5",date:day,billKind:"g-invoice"},{...sale,id:"6",date:"2026-12-24"},{...sale,id:"7",date:day,firmId:"other"}];assert.equal(todayActiveInvoiceCount(rows,day),3);assert.equal(todayActiveInvoiceCount(rows,day,"other"),1);assert.equal(todayActiveInvoiceCount(rows,"2026-12-26"),0);
});

test("quantity and batch-limit notifications use warning styling",()=>{
 assert.equal(notificationKind("Only 6 in batch EX-GL-2606 for Glyphosate. Reduce quantity."),"warning");
 assert.equal(notificationKind("No unexpired batch stock remains"),"warning");
 assert.equal(notificationKind("DAP added · Qty 1"),"saved");
 assert.equal(notificationKind("DAP removed from draft"),"deleted");
 assert.equal(notificationKind("Payment type changed to UPI"),"edited");
});

test("save validation alerts are warning notifications",()=>{for(const message of ["Tick the restricted product check before saving.","Expired stock cannot be sold.","The farmer will cross the credit limit."])assert.equal(notificationKind(message),"warning");});

test("daily totals share one posted-sales definition with amount, split invoices and firm isolation",async()=>{const {dailySalesSummary}=await import("../src/features/agri/invoice-grid-utils.ts");const day="2026-12-26",base={...sale,date:day,status:"Paid"};const a={...base,id:"a"},b={...base,id:"b",billKind:"g-invoice"},draft={...base,id:"c",status:"Draft"},cancel={...base,id:"d",status:"Cancelled"},other={...base,id:"e",firmId:"other"};const result=dailySalesSummary([a,a,b,draft,cancel,other],day);assert.equal(result.count,2);assert.equal(result.amount,totalsOf(a).total+totalsOf(b).total);assert.equal(dailySalesSummary([a,other],day,"other").count,1);});

test("new firm stores complete shop profile without inheriting the original firm's data",async()=>{const {createLocalFirm}=await import("../src/features/agri/store.ts");const old={id:"main-profile",shopName:"Main",gstin:"MAIN-GST",accountNo:"MAIN-ACC"};const source={shop:[old],firms:[]};const next=createLocalFirm(source,{id:"new-shop",shopName:"Example Firm",owner:"QA Owner",phone:"9000000000",address:"Demo Street",town:"Town",state:"Telangana",pin:"500001",bankName:"Demo Bank",invoiceSize:"A5"});assert.deepEqual(next.shop[0],old);const profile=next.shop.find(r=>r.firmId==="new-shop");assert.equal(profile.shopName,"Example Firm");assert.equal(profile.owner,"QA Owner");assert.equal(profile.pin,"500001");assert.equal(profile.bankName,"Demo Bank");assert.equal(profile.gstin,undefined);assert.equal(profile.accountNo,undefined);assert.equal(createLocalFirm(next,{id:"duplicate",shopName:"example firm"}),next);});
test("imported daily counter uses net bill values after partial and full returns, without changing the posted bill count",async()=>{
 const {dailySalesSummary}=await import("../src/features/agri/invoice-grid-utils.ts");
 const day="2026-12-29",a={id:"a",no:"F1",date:day,firmId:"main",sourceImport:true,sourceFirm:"ODCMS",status:"Paid",sourceTotal:330,sourceDue:0,paid:330,returnedAmount:330,lines:[{product:"Urea",qty:1,rate:330,gst:0}]};
 const b={...a,id:"b",no:"F2",sourceTotal:1000,sourceDue:600,paid:400,returnedAmount:100};
 const s=dailySalesSummary([a,b],day);assert.equal(s.count,2);assert.equal(s.amount,900);assert.equal(s.invoiceAmount,900);assert.equal(s.returned,430);assert.equal(s.fullyReturned,1);
 const restored=dailySalesSummary([{...a,returnedAmount:0},b],day);assert.equal(restored.amount,1230);assert.equal(restored.fullyReturned,0);
});
