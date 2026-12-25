import {test} from 'node:test';
import assert from 'node:assert/strict';
import {remainingSaleStock,saleBatchStockProblem,normalizedSaleGridFields,standardSaleGridFields,lowStockAfterDraft} from '../src/features/agri/sale-workflow.ts';
import {productSearchMatches} from '../src/features/agri/sale-search.ts';
test('draft quantity reduces availability; editing restores only original sold quantity',()=>{
 const draft=[{product:'A',batch:'X',qty:3},{product:'A',batch:'Y',qty:4}];
 assert.equal(remainingSaleStock(10,'A',draft),3);
 assert.equal(remainingSaleStock(5,'A',draft,[],'X'),2);
 assert.equal(remainingSaleStock(5,'A',draft,[{product:'A',batch:'X',qty:2}],'X'),4);
});
test('duplicate batch rows are summed and checked independently from product stock',()=>{
 const batches=[{id:'1',product:'A',batchNo:'X',qty:5},{id:'2',product:'A',batchNo:'Y',qty:20}];
 const draft=[{product:'A',batch:'X',qty:3},{product:'A',batch:'X',qty:3}];
 assert.match(saleBatchStockProblem(batches,draft),/Only 5 in batch X/);
 assert.equal(saleBatchStockProblem(batches,draft,[{product:'A',batch:'X',qty:1}]),'');
 assert.equal(saleBatchStockProblem(batches,[{product:'A',batch:'Y',qty:5}]),'');
 assert.match(saleBatchStockProblem(batches,[{product:'A',batch:'UNKNOWN',qty:1}]),/not registered/);
 assert.equal(saleBatchStockProblem([],[{product:'A',batch:'MANUAL',qty:1}]),'');
});
test('grid settings are explicit and preserve toggles; malformed settings fallback',()=>{
 assert.deepEqual(normalizedSaleGridFields(null),standardSaleGridFields());
 assert.deepEqual(normalizedSaleGridFields({batch:false,brand:false,stock:true,unknown:true}),{batch:false,brand:false,discount:true,packSize:true,stock:true});
});
test('stock warning does not repeat product and uses remaining projected amount',()=>{
 const p=[{id:'a',name:'A',stock:20,reorder:10,unit:'Bag'}];
 assert.deepEqual(lowStockAfterDraft(p,[{product:'A',qty:7},{product:'A',qty:4}]),[{name:'A',remaining:9,reorder:10,unit:'Bag'}]);
 assert.deepEqual(lowStockAfterDraft(p,[{product:'A',qty:7}],[]),[]);
 assert.equal(productSearchMatches('neem IF-U-2609',{id:'u',name:'neem coated urea'},['IF-U-2609']),true);
});

test('counter sales split F, P & S even when old combined preference is false; saved invoices stay intact',async()=>{
 const {categoryInvoiceGroups,separateCounterSaleInvoices}=await import('../src/features/agri/sale-workflow.ts');
 const rows=[{id:'f',kind:'Fertilizer'},{id:'p',kind:'Pesticide'},{id:'s',kind:'Seed'},{id:'f2',kind:'Fertilizer'},{id:'o',kind:'Other'}];
 const groups=categoryInvoiceGroups(rows,r=>r.kind,separateCounterSaleInvoices(false,false),false).groups;
 assert.deepEqual(groups.map(g=>[g.kind,g.items.map(r=>r.id)]),[['Fertilizer',['f','f2','o']],['Pesticide',['p']],['Seed',['s']]]);
 assert.equal(categoryInvoiceGroups(rows,r=>r.kind,false,true).groups.length,1);
 assert.equal(separateCounterSaleInvoices(true,false),false);
});
test('split amounts preserve every paisa and payments are allocated once across F/P/S',async()=>{
 const {allocateCategoryAmount,allocateCategoryPayments}=await import('../src/features/agri/sale-workflow.ts');
 assert.deepEqual(allocateCategoryAmount(10,[1,1,1]),[3.34,3.33,3.33]);
 assert.deepEqual(allocateCategoryAmount(12,[1350,360,1850]).reduce((s,n)=>Math.round((s+n)*100)/100,0),12);
 const payments=allocateCategoryPayments([1350,360,1850],1750,1000,750,500);
 assert.deepEqual(payments.map(r=>r.paid),[1350,360,40]);
 assert.deepEqual(payments.map(r=>r.payments),[{cash:1000,upi:350,credit:0},{cash:0,upi:360,credit:0},{cash:0,upi:40,credit:1810}]);
 assert.equal(payments.reduce((s,r)=>s+r.paid,0),1750);
 assert.deepEqual(allocateCategoryPayments([1350,360,1850],400,null,null,500).map(r=>r.previousBalance),[500,1450,1810]);
 assert.deepEqual(allocateCategoryPayments([10,20],50,40,10,0).map(r=>r.payments),[{cash:10,upi:0,credit:0},{cash:10,upi:10,credit:0}]);
});

test("farmer billing contact normalizes only valid mobile numbers and leaves missing numbers unavailable",async()=>{
 const {billingWhatsAppNumber}=await import("../src/features/agri/sale-workflow.ts");
 assert.deepEqual(billingWhatsAppNumber("98480 12345"),{digits:"919848012345",display:"+91 98480 12345"});
 assert.equal(billingWhatsAppNumber("+91 98480 12345").digits,"919848012345");
 assert.equal(billingWhatsAppNumber("09848012345").digits,"919848012345");
 for(const n of ["",null,"123","1111111111","abc9848012345","+14155552671"])assert.equal(billingWhatsAppNumber(n),null);
});
test("farmer credit metrics use actual limit and due; missing settings are not displayed as zero",async()=>{
 const {farmerCreditProfile}=await import("../src/features/agri/sale-workflow.ts");
 assert.deepEqual(farmerCreditProfile({id:"c",creditLimit:100000,balance:17600,creditDays:120},600),{limit:100000,used:17600,available:82400,after:81800,days:120,percent:18});
 const unknown=farmerCreditProfile(undefined);assert.equal(unknown.limit,null);assert.equal(unknown.available,null);assert.equal(unknown.days,null);
 assert.equal(farmerCreditProfile({id:"c",creditLimit:1000,balance:1200}).available,0);
});

test("sellable stock excludes expired or unavailable batches",async()=>{
 const {sellableSaleQuantity}=await import("../src/features/agri/sale-workflow.ts");
 assert.equal(sellableSaleQuantity(9,[6],true),6);
 assert.equal(sellableSaleQuantity(9,[],true),0);
 assert.equal(sellableSaleQuantity(9,[8,7],true),9);
 assert.equal(sellableSaleQuantity(9,[],false),9);
});
test("WhatsApp draft reports the discounted net line, with the original rate and discount",async()=>{
 const {draftSaleLineAmounts}=await import("../src/features/agri/sale-workflow.ts");
 assert.deepEqual(draftSaleLineAmounts({qty:1,price:1350,discount:10}),{gross:1350,net:1215,percent:10});
 assert.deepEqual(draftSaleLineAmounts({qty:3,price:266.5,discount:5}),{gross:799.5,net:759.53,percent:5});
});

test("sale save rejects invalid prices, discounts and orphan master records",async()=>{const {saleLineValueProblem,saleMasterProblem,saleGstinValid}=await import("../src/features/agri/sale-workflow.ts");assert.match(saleLineValueProblem([{product:"A",price:-1}],0,"₹",0),/non-negative price/);assert.match(saleLineValueProblem([{product:"A",price:100,discount:101}],0,"₹",100),/0% to 100%/);assert.match(saleLineValueProblem([{product:"A",price:100}],101,"₹",100),/subtotal/);assert.match(saleMasterProblem([{id:"p",name:"A"}],[],"Deleted farmer",[{product:"A"}]),/farmer is no longer/);assert.match(saleMasterProblem([{id:"p",name:"A",status:"Stopped"}],[],"Walk-in customer",[{product:"A"}]),/stopped/);assert.equal(saleGstinValid(""),false);assert.equal(saleGstinValid("36ABCPR1234K1Z6"),true);});
test("excess cash can be returned but UPI is preserved and digital overpayment blocked",async()=>{const {allocateCategoryPayments,digitalTenderProblem}=await import("../src/features/agri/sale-workflow.ts");const result=allocateCategoryPayments([60,40],100,90,90,0);assert.equal(result.reduce((s,r)=>s+r.payments.upi,0),90);assert.equal(result.reduce((s,r)=>s+r.payments.cash,0),10);assert.match(digitalTenderProblem(100,"UPI",101,null),/exceeds/);assert.match(digitalTenderProblem(100,"Cash",140,110),/UPI amount exceeds/);assert.equal(digitalTenderProblem(100,"Cash",200,null),"");});
test("batch expiry and MRP cannot be overridden by editing invoice text",async()=>{const {saleBatchSafetyProblem}=await import("../src/features/agri/sale-workflow.ts");const master=[{id:"b",product:"A",batchNo:"X",expiryDate:"2026-12-24",mrp:90}];const line={product:"A",batch:"X",qty:1,price:100};assert.match(saleBatchSafetyProblem(master,[line],[],"2026-12-26"),/expired in the batch master/);assert.match(saleBatchSafetyProblem([{...master[0],expiryDate:"2028-01-01"}],[line],[],"2026-12-26"),/MRP/);assert.equal(saleBatchSafetyProblem(master,[{...line,price:90}],[line],"2026-12-26"),"");});
