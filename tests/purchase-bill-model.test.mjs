import {registerHooks} from 'node:module';
import {test} from 'node:test';
import assert from 'node:assert/strict';
registerHooks({resolve(specifier,context,next){try{return next(specifier,context)}catch(e){if(specifier.startsWith(".")&&e.code==="ERR_MODULE_NOT_FOUND")return next(specifier+".ts",context);throw e}}});
const {postPurchaseBill,purchaseProblem,purchasePaymentProblem}=await import("../src/features/agri/purchase-bill-model.ts");
const {totalsOf,inWordsExact}=await import("../src/features/agri/format.ts");
const {applyEffects}=await import("../src/features/agri/store.ts");
const today="2026-12-28";
const l={product:"DAP",batch:"QA1",qty:4,rate:125.25,gst:5,expiry:"2027-12-31"};
const seed=()=>({suppliers:[{id:"s",name:"Supplier",balance:100,firmId:"main"},{id:"s2",name:"Supplier",balance:999,firmId:"other"}],products:[{id:"p",name:"DAP",stock:5,mrp:150,firmId:"main"},{id:"p2",name:"DAP",stock:55,firmId:"other"}],batches:[],"purchase-bills":[],"goods-receipts":[],"supplier-payments":[]});
const row=(patch={})=>({id:"pb",supplier:"Supplier",billNo:"A-1",date:today,firmId:"main",purchaseStockMode:"direct",lines:[l],freight:3.25,paid:200,paymentDate:today,payMode:"Cash",...patch});
test("new purchase receives stock once and posts initial payment with exact paise",()=>{const s=seed(),result=postPurchaseBill(s,row(),today),bill=result["purchase-bills"][0];assert.equal(totalsOf(bill).total,529.3);assert.equal(result.products[0].stock,9);assert.equal(result.products[1].stock,55);assert.equal(result.batches[0].qty,4);assert.equal(result.suppliers[0].balance,429.3);assert.equal(result.suppliers[1].balance,999);assert.equal(result["supplier-payments"][0].amount,200);assert.equal(result["supplier-payments"][0].againstBill,bill.no);assert.equal(result["goods-receipts"][0].no,bill.grnNo);assert.equal(bill.status,"Partial");assert.equal(postPurchaseBill(result,row(),today),result);assert.equal(s.products[0].stock,5)});
test("existing goods receipt does not receive stock a second time and cannot be billed twice",()=>{let s=seed();s["goods-receipts"]=[{id:"g",no:"GRN-0001",supplier:"Supplier",status:"Checked",lines:[l],firmId:"main"}];const a=row({purchaseStockMode:"receipt",grnNo:"GRN-0001",paid:0});const result=postPurchaseBill(s,a,today);assert.notEqual(result,s);assert.equal(result.products[0].stock,5);assert.equal(result["goods-receipts"].length,1);assert.ok(purchaseProblem(result,row({id:"other",billNo:"A-2",purchaseStockMode:"receipt",grnNo:"GRN-0001"}),today));assert.ok(purchaseProblem(s,row({purchaseStockMode:"receipt",grnNo:"GRN-0001",lines:[{...l,qty:5}]}),today))});
test("duplicate supplier invoice, invalid price, future date, excess payment and expired stock blocked",()=>{const s=seed();for(const bad of [{lines:[{...l,rate:-1}]},{lines:[{...l,qty:0}]},{lines:[{...l,expiry:"2025-12-01"}]},{date:"2026-12-29"},{paid:9999},{paid:-3},{payMode:"UPI",reference:""},{lines:[l,l]}])assert.equal(postPurchaseBill(s,row(bad),today),s);const saved=postPurchaseBill(s,row(),today);assert.equal(postPurchaseBill(saved,row({id:"new",billNo:" a-1 "}),today),saved)});
test("matching batch receives quantity; mismatched metadata is rejected",()=>{const s=seed();s.batches=[{id:"old",product:"DAP",batchNo:"QA1",expiryDate:l.expiry,purchaseRate:l.rate,qty:5}];assert.equal(postPurchaseBill(s,row(),today).batches[0].qty,9);assert.equal(postPurchaseBill(s,row({lines:[{...l,rate:130}]}),today),s)});
test("later supplier payment validates bill owner, actual due and reference",()=>{const s=postPurchaseBill(seed(),row(),today),bill=s["purchase-bills"][0],payment={id:"pay",no:"SP-0999",supplier:"Supplier",againstBill:bill.no,firmId:"main",date:today,amount:329.3,mode:"Cash"};assert.equal(purchasePaymentProblem(s,payment,today),null);assert.ok(purchasePaymentProblem(s,{...payment,amount:330},today));assert.ok(purchasePaymentProblem(s,{...payment,supplier:"Another"},today));const next=applyEffects(s,"supplier-payments",payment);assert.equal(next["purchase-bills"][0].status,"Paid");assert.equal(next["purchase-bills"][0].paid,529.3);assert.equal(next.suppliers[0].balance,100)});

test("purchase amount in words preserves paise",()=>assert.equal(inWordsExact(2572.5),"Rupees two thousand five hundred and seventy two and fifty paise only"));

test("backdated supplier invoice posts cash on actual payment date without duplicating stock or money",()=>{
  const s=seed(), entry=row({date:"2026-12-27",paymentDate:today,paid:500,freight:0,lines:[{...l,qty:2,rate:1225}]});
  const next=postPurchaseBill(s,entry,today),bill=next["purchase-bills"][0];
  assert.equal(bill.date,"2026-12-27");
  assert.equal(totalsOf(bill).total,2572.5);
  assert.equal(next["supplier-payments"].length,1);
  assert.equal(next["supplier-payments"][0].date,today);
  assert.equal(next["supplier-payments"][0].amount,500);
  assert.equal(next.suppliers[0].balance,2172.5);
  assert.equal(next.products[0].stock,7);
  assert.equal(postPurchaseBill(next,entry,today),next);
});

test("initial payment requires a real date within the bill-date-to-today interval; unpaid invoices do not",()=>{
  const s=seed();
  for(const paymentDate of ["",undefined,"2026-12-26","2026-12-29","2026-02-30"]){
    assert.equal(postPurchaseBill(s,row({date:"2026-12-27",paymentDate}),today),s);
  }
  const unpaid=postPurchaseBill(s,row({date:"2026-12-27",paymentDate:undefined,paid:0}),today);
  assert.equal(unpaid["purchase-bills"][0].status,"Unpaid");
  assert.equal(unpaid["supplier-payments"].length,0);
  const onBillDate=postPurchaseBill(s,row({date:"2026-12-27",paymentDate:"2026-12-27"}),today);
  assert.equal(onBillDate["supplier-payments"][0].date,"2026-12-27");
});
