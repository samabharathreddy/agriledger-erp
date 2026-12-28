import { registerHooks } from "node:module";
import { test } from "node:test";
import assert from "node:assert/strict";
registerHooks({resolve(specifier,context,next){
  try{return next(specifier,context)}catch(error){
    if(specifier.startsWith(".")&&error.code==="ERR_MODULE_NOT_FOUND")return next(specifier+".ts",context);
    throw error;
  }
}});
const {applyEffects,reverseReturn,replaceSalesReturn}=await import("../src/features/agri/store.ts");
const {prepareSalesReturn,returnDraftLines,returnAvailability,returnStockErrors,linkedReturns}=await import("../src/features/agri/return-plan.ts");
const {totalsOf,todayIso,dueOf}=await import("../src/features/agri/format.ts");
const date=todayIso();
const l1={product:"QA Seed",batch:"QA-B01",qty:2,rate:100,gst:5,expiry:"2099-12-31"};
const l2={product:"QA Seed",batch:"QA-B01",qty:3,rate:200,gst:5,expiry:"2099-12-31"};
const bill={id:"qa-original",no:"QA-001",date,customer:"QA Farmer",lines:[l1,l2],paid:500,status:"Partial",payMode:"Cash",discount:84,freight:25,interest:5,interestIncluded:true,roundOffOn:false};
const seed=(invoice=bill)=>({products:[{id:"p",name:l1.product,stock:20}],batches:[{id:"b",product:l1.product,batchNo:l1.batch,qty:20,expiryDate:"2099-12-31"}],customers:[{id:"f",name:invoice.customer,balance:0}],receipts:[],"sales-invoices":[invoice],"sales-returns":[]});
const posted=(invoice=bill)=>applyEffects(seed(invoice),"sales-invoices",invoice);
const draft=(st,index,qty,id="r1",more={})=>({id,no:id.toUpperCase(),date,invoiceId:bill.id,invoiceNo:bill.no,customer:bill.customer,reason:"Bought extra",refundMode:"Adjust in ledger",restock:true,lines:returnDraftLines(st,st["sales-invoices"][0]).map((l,i)=>({...l,qty:i===index?qty:0})),...more});
const post=(st,row)=>applyEffects({...st,"sales-returns":[row,...st["sales-returns"]]},"sales-returns",row);

test("Conversion loads original batch/rate for every sold row, never silently chooses full qty",()=>{
  const st=posted(), rows=returnDraftLines(st,bill);
  assert.equal(rows.length,2);
  assert.deepEqual(rows.map(x=>[x.sourceLineIndex,x.qty,x.rate,x.batch]),[[0,0,100,"QA-B01"],[1,0,200,"QA-B01"]]);
  assert.deepEqual(returnAvailability(st,bill).map(a=>a.remaining),[2,3]);
});
test("Partial return retains stable source line identity, allocates original discount and credits due first",()=>{
  let st=posted();
  const row=draft(st,1,1);
  const plan=prepareSalesReturn(st,row,{isNew:true});
  assert.deepEqual(plan.errors,{});
  assert.equal(plan.total,189); // 210 less 10% original discount
  assert.equal(plan.discount,21);
  assert.equal(plan.dueReduction,189);assert.equal(plan.creditAmount,0);
  st=post(st,row);
  assert.equal(st.products[0].stock,16);assert.equal(st.batches[0].qty,16);
  assert.equal(st["sales-invoices"][0].returnedAmount,189);
  assert.equal(st.customers[0].balance,97);
  assert.equal(st["sales-returns"][0].lines[0].sourceLineIndex,1);
  assert.deepEqual(returnAvailability(st,st["sales-invoices"][0]).map(a=>a.remaining),[2,2]);
});
test("Repeated partial returns cannot exceed source qty even with identical product/batch at different rates",()=>{
  let st=posted(); st=post(st,draft(st,1,2));
  const invalid=draft(st,1,2,"r2");
  const plan=prepareSalesReturn(st,invalid,{isNew:true});
  assert.ok(plan.errors.lines);
  const before=st.products[0].stock, balance=st.customers[0].balance;
  const result=post(st,invalid);
  assert.equal(result.products[0].stock,before);assert.equal(result.customers[0].balance,balance);
  assert.deepEqual(returnAvailability(st,st["sales-invoices"][0]).map(a=>a.remaining),[2,1]);
});
test("Full goods credit across multiple notes equals original goods value after discount, with freight/interest excluded",()=>{
  let st=posted();st=post(st,draft(st,0,2));
  st=post(st,draft(st,1,1,"r2"));
  st=post(st,draft(st,1,2,"r3"));
  assert.equal(st["sales-returns"].reduce((s,r)=>s+totalsOf(r).total,0),756);
  assert.equal(st["sales-invoices"][0].returnedAmount,756);
  assert.equal(dueOf(st["sales-invoices"][0]),0);
  assert.equal(st.customers[0].balance,-470);
  assert.equal(st["sales-returns"].reduce((s,r)=>s+Number(r.creditAmount),0),470);
  assert.equal(st["sales-returns"].reduce((s,r)=>s+Number(r.refundAmount),0),0);
  assert.equal(st.products[0].stock,20);assert.equal(st.batches[0].qty,20);
});
test("Cash/UPI refund mode first reduces original due then records only paid surplus",()=>{
  let st=posted();const row=draft(st,1,3,"r1",{refundMode:"UPI refund",refundReference:"QA-TRANSFER",restock:false});
  st=post(st,row);
  const ret=st["sales-returns"][0];
  assert.equal(totalsOf(ret).total,567);assert.equal(ret.dueReduction,286);assert.equal(ret.refundAmount,281);
  assert.equal(ret.creditAmount,0);assert.equal(ret.ledgerAmount,286);assert.equal(ret.status,"Refunded");
  assert.equal(st.customers[0].balance,0);assert.equal(st.products[0].stock,15);assert.equal(st.batches[0].qty,15);
  assert.equal(st.receipts.length,1); // A refund is not a new receipt or actual UPI transfer.
});
test("Tampering customer, source price, batch, cancelled invoice, or unlinked bill fails closed",()=>{
  const st=posted(), row=draft(st,0,1);
  assert.ok(prepareSalesReturn(st,{...row,customer:"Wrong farmer"},{isNew:true}).errors.customer);
  assert.ok(prepareSalesReturn(st,{...row,lines:[{...row.lines[0],rate:999}]},{isNew:true}).errors.lines);
  assert.ok(prepareSalesReturn(st,{...row,lines:[{...row.lines[0],batch:"Wrong batch"}]},{isNew:true}).errors.lines);
  assert.ok(prepareSalesReturn(st,{...row,invoiceId:"missing"},{isNew:true}).errors.invoiceNo);
  assert.ok(prepareSalesReturn({...st,"sales-invoices":[{...bill,status:"Cancelled"}]},row,{isNew:true}).errors.invoiceNo);
});
test("Wrong batch or damaged/expired item cannot enter saleable stock; non-stock return still valid",()=>{
  const st=posted(),row=draft(st,0,1);
  assert.ok(prepareSalesReturn({...st,batches:[]},row,{isNew:true}).errors.restock);
  assert.ok(prepareSalesReturn(st,{...row,reason:"Damaged pack"},{isNew:true}).errors.restock);
  assert.deepEqual(prepareSalesReturn(st,{...row,reason:"Damaged pack",restock:false},{isNew:true}).errors,{});
});
test("Reverse and edit reconcile stock plus stored ledger/refund values without double posting",()=>{
  let st=posted();st=post(st,draft(st,1,2));const ret=st["sales-returns"][0];
  const edited={...ret,lines:ret.lines.map(l=>({...l,qty:1}))};
  const after=replaceSalesReturn(st,edited);
  assert.equal(after.products[0].stock,16);
  assert.equal(after.batches[0].qty,16);
  assert.equal(after["sales-invoices"][0].returnedAmount,189);
  assert.equal(after.customers[0].balance,97);
  const reversed=reverseReturn(after,after["sales-returns"][0]);
  assert.equal(reversed.products[0].stock,15);assert.equal(reversed.batches[0].qty,15);
  assert.equal(reversed.customers[0].balance,286);assert.equal(reversed["sales-invoices"][0].returnedAmount,0);
  const depleted={...after,products:[{...after.products[0],stock:0}],batches:[{...after.batches[0],qty:0}]};
  assert.ok(returnStockErrors(depleted,{},after["sales-returns"][0]));
  assert.equal(reverseReturn(depleted,after["sales-returns"][0]),depleted);
  // Same qty edit is allowed despite previously returned stock having sold later.
  assert.notEqual(replaceSalesReturn(depleted,{...after["sales-returns"][0],notes:"QA edited notes"}),depleted);
});
test("Source identity never matches a different customer or firm via a duplicate invoice number",()=>{
  const st=posted(), row=draft(st,0,1);
  const other={...bill,id:"other",firmId:"other-firm"};
  const mixed={...st,"sales-invoices":[st["sales-invoices"][0],other]};
  assert.ok(prepareSalesReturn(mixed,{...row,invoiceId:""},{isNew:true}).errors.invoiceNo);
  const legacy={id:"legacy",invoiceNo:bill.no,customer:"Other farmer",lines:[l1]};
  assert.equal(linkedReturns({...mixed,"sales-returns":[legacy]},bill).length,0);
});
test("Returns update only original firm's product, batch and farmer even with same names",()=>{
  const invoice={...bill,firmId:"firm-A"};
  const st0={...seed(invoice),products:[{id:"a",name:l1.product,firmId:"firm-A",stock:15},{id:"b",name:l1.product,firmId:"firm-B",stock:40}],batches:[{id:"a1",product:l1.product,batchNo:l1.batch,firmId:"firm-A",qty:15},{id:"b1",product:l1.product,batchNo:l1.batch,firmId:"firm-B",qty:40}],customers:[{id:"ca",name:bill.customer,firmId:"firm-A",balance:286},{id:"cb",name:bill.customer,firmId:"firm-B",balance:999}]};
  const row=draft(st0,1,1);
  const result=post(st0,row);
  assert.deepEqual(result.products.map(x=>x.stock),[16,40]);
  assert.deepEqual(result.batches.map(x=>x.qty),[16,40]);
  assert.deepEqual(result.customers.map(x=>x.balance),[97,999]);
  assert.equal(result["sales-returns"][0].firmId,"firm-A");
});
test("Cumulative paise rounding credits exactly the original goods amount",()=>{
  const invoice={...bill,lines:[{...l1,qty:3,rate:33.333333,gst:0}],discount:0,freight:0,interest:0,paid:0,status:"Credit",roundOffOn:false};
  let st=posted(invoice);
  for(let i=1;i<=3;i++)st=post(st,draft(st,0,1,"decimal"+i));
  assert.equal(st["sales-invoices"][0].returnedAmount,100);
  assert.equal(Math.round(st["sales-returns"].reduce((s,r)=>s+totalsOf(r).total,0)*100)/100,100);
  assert.equal(st.customers[0].balance,0);
});

test("Imported partial return uses source item amount by quantity, reduces recorded due and preserves original paid/total",()=>{
 const source={id:"old-sale",firmId:"main",sourceFirm:"Sri Venkateswara",sourceImport:true,sourceTotal:10000,sourceTaxable:10000,sourceTax:0,sourceDue:7000,paid:3000,no:"OLD-01",date,customer:"QA Farmer",status:"Partial",lines:[{product:"QA Seed",batch:"QA-B01",qty:5,rate:2000,gst:0,sourceAmount:10000,sourceTax:0}]};
 const st={...seed(source),customers:[{id:"old-farmer",firmId:"main",sourceImport:true,name:source.customer,balance:7000}], "sales-invoices":[source],"sales-returns":[]};
 const draft={id:"historical-return-1",no:"SR-OLD-1",date,invoiceId:source.id,invoiceNo:source.no,customer:source.customer,reason:"Bought extra",refundMode:"Adjust in ledger",restock:false,lines:returnDraftLines(st,source).map(l=>({...l,qty:1}))};
 const plan=prepareSalesReturn(st,draft,{isNew:true});
 assert.deepEqual(plan.errors,{});assert.equal(plan.total,2000);assert.equal(plan.dueBefore,7000);assert.equal(plan.dueAfter,5000);assert.equal(plan.row.historicalReturn,true);
 const next=post(st,draft),bill=next["sales-invoices"][0],ret=next["sales-returns"][0];
 assert.equal(bill.sourceTotal,10000);assert.equal(bill.sourceDue,7000);assert.equal(bill.paid,3000);assert.equal(dueOf(bill),5000);assert.equal(bill.returnedAmount,2000);assert.equal(next.customers[0].balance,5000);assert.equal(next.products[0].stock,st.products[0].stock);
 assert.equal(ret.lines[0].sourceAmount,2000);assert.match(bill.history.at(-1).details.join(" "),/7,000.*5,000/);
 const reversed=reverseReturn(next,ret);assert.equal(dueOf(reversed["sales-invoices"][0]),7000);assert.equal(reversed.customers[0].balance,7000);
});
test("Imported return cannot exceed recorded quantity, working-copy restock is allowed, repeated cents tally",()=>{
 const source={id:"old-sale",sourceFirm:"ODCMS",sourceImport:true,sourceTotal:100,sourceTaxable:100,sourceTax:0,sourceDue:100,paid:0,no:"OLD-02",date,customer:"QA Farmer",status:"Credit",lines:[{product:"QA Seed",batch:"QA-B01",qty:3,rate:33.33,gst:0,sourceAmount:100,sourceTax:0}]};
 let st={...seed(source),shop:[{id:"shop",shopName:"Different shop"}],customers:[{id:"old-farmer",name:source.customer,sourceImport:true,balance:100}],"sales-invoices":[source],"sales-returns":[]};
 const make=(state,i,qty,restock=false)=>({id:"old-return-"+i,no:"OLD-R"+i,date,invoiceId:source.id,invoiceNo:source.no,customer:source.customer,reason:"Bought extra",refundMode:"Adjust in ledger",restock,lines:returnDraftLines(state,state["sales-invoices"][0]).map(l=>({...l,qty}))});
 assert.deepEqual(prepareSalesReturn(st,make(st,0,1,true),{isNew:true}).errors,{});
 assert.ok(prepareSalesReturn(st,make(st,0,4),{isNew:true}).errors.lines);
 const values=[];
 for(let i=1;i<=3;i++){const draft=make(st,i,1);const q=prepareSalesReturn(st,draft,{isNew:true});assert.deepEqual(q.errors,{});values.push(q.total);st=post(st,draft)}
 assert.deepEqual(values,[33.33,33.34,33.33]);assert.equal(dueOf(st["sales-invoices"][0]),0);assert.equal(st.customers[0].balance,0);
 assert.ok(prepareSalesReturn(st,make(st,4,1),{isNew:true}).errors.lines);
});

test("Mapped source firm returns to its separate working stock; surplus refund only when original paid tallies",()=>{
 const source={id:"old-stock",firmId:"main",sourceFirm:"Sri Venkateswara",sourceImport:true,sourceTotal:300,sourceTaxable:300,sourceTax:0,sourceDue:100,paid:200,no:"OLD-3",date,customer:"QA Farmer",status:"Partial",lines:[{product:"QA Seed",batch:"QA-B01",qty:3,rate:100,gst:0,sourceAmount:300,sourceTax:0}]};
 const st={...seed(source),shop:[{id:"shop",shopName:"Sri Venkateswara Agro"}],customers:[{id:"old-farmer",sourceImport:true,name:source.customer,balance:100}],"sales-invoices":[source],"sales-returns":[]};
 const draft={id:"src-r",no:"SRC-R",date,invoiceId:source.id,invoiceNo:source.no,customer:source.customer,reason:"Bought extra",refundMode:"Cash refund",restock:true,lines:returnDraftLines(st,source).map(l=>({...l,qty:2}))};
 const q=prepareSalesReturn(st,draft,{isNew:true});assert.deepEqual(q.errors,{});assert.equal(q.dueReduction,100);assert.equal(q.refundAmount,100);const next=post(st,draft);
 assert.equal(next.products[0].stock,st.products[0].stock);assert.equal(next.batches[0].qty,st.batches[0].qty);assert.equal(next["historical-test-stock-movements"][0].delta,2);assert.equal(next["historical-test-stock-movements"][0].sourceFirm,"Sri Venkateswara");assert.equal(next.customers[0].balance,0);assert.equal(dueOf(next["sales-invoices"][0]),0);assert.equal(next["sales-invoices"][0].paid,200);
 const wrong={...st,"sales-invoices":[{...source,paid:190}]};
 assert.ok(prepareSalesReturn(wrong,draft,{isNew:true}).errors.refundMode);
});

test("Imported unpaid returns cannot be marked as refunds; real digital surplus refunds need one unique reference",()=>{
 const b={id:"src-qa",sourceImport:true,sourceFirm:"ODCMS",sourceTotal:300,sourceDue:300,paid:0,sourceTaxable:300,sourceTax:0,customer:"QA Farmer",date,no:"QA-3",lines:[{product:"QA Seed",qty:3,rate:100,gst:0,sourceAmount:300,sourceTax:0}]};
 const st={"sales-invoices":[b],"sales-returns":[],customers:[{id:"f",sourceImport:true,name:b.customer,balance:300}]};
 const d={id:"r1",no:"SR-1",date,customer:b.customer,invoiceId:b.id,invoiceNo:b.no,reason:"Bought extra",refundMode:"UPI refund",refundReference:"unneeded",restock:false,lines:returnDraftLines(st,b).map(l=>({...l,qty:2}))};
 let q=prepareSalesReturn(st,d,{isNew:true});assert.deepEqual(q.errors,{});assert.equal(q.row.refundMode,"Adjust in ledger");assert.equal(q.refundAmount,0);assert.equal(q.row.refundReference,"");
 const paid={...b,sourceDue:100,paid:200};const p={...st,"sales-invoices":[paid],customers:[{...st.customers[0],balance:100}]};
 q=prepareSalesReturn(p,{...d,refundReference:""},{isNew:true});assert.match(q.errors.refundReference,/transaction reference/);
 const dup={...p,"sales-returns":[{id:"other",invoiceId:"other-bill",sourceFirm:"ODCMS",refundAmount:50,refundReference:"QA-123",status:"Refunded"}]};q=prepareSalesReturn(dup,{...d,refundReference:"qa-123"},{isNew:true});assert.match(q.errors.refundReference,/already recorded/);
});
test("crop-paid imported return may carry credit but cannot create a false cash refund",()=>{
 const b={id:"src-crop",firmId:"main",sourceImport:true,sourceFirm:"Sri",sourceTotal:300,sourceDue:300,paid:0,historicalPaymentApplied:200,historicalCropApplied:200,sourceTaxable:300,sourceTax:0,customer:"QA Farmer",date,no:"QA-CROP-BILL",lines:[{product:"QA Seed",qty:3,rate:100,gst:0,sourceAmount:300,sourceTax:0}]};
 const s={"sales-invoices":[b],"sales-returns":[],customers:[{id:"f",name:b.customer,sourceImport:true,balance:100}],receipts:[{id:"crop",customer:b.customer,firmId:"main",mode:"Crop settlement",postedAllocations:[{invoiceId:b.id,amount:200}],amount:200,historicalTest:true}]};
 const d={id:"r1",no:"SR-1",date,customer:b.customer,invoiceId:b.id,invoiceNo:b.no,reason:"Bought extra",refundMode:"Cash refund",restock:false,lines:returnDraftLines(s,b).map(l=>({...l,qty:2}))};
 assert.match(prepareSalesReturn(s,d,{isNew:true}).errors.refundMode,/non-cash/);
 const q=prepareSalesReturn(s,{...d,refundMode:"Adjust in ledger"},{isNew:true});assert.deepEqual(q.errors,{});assert.equal(q.creditAmount,100);assert.equal(q.refundAmount,0);
});
