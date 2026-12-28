import test from "node:test";
import assert from "node:assert/strict";
import {registerHooks} from "node:module";
registerHooks({resolve(s,c,n){try{return n(s,c)}catch(e){if(s.startsWith(".")&&e.code==="ERR_MODULE_NOT_FOUND")return n(s+".ts",c);throw e;}}});
const {blankCropLot,cropIntakePlan,cropIntakeProblem,cropIntakeBalance,cropIntakeEditProblem,cropIntakeCancelProblem,cropIntakeStock,cropPayoutUpdateProblem,availableCropIntakes,cropLinkedReceiptProblem,INTAKES}=await import("../src/features/agri/crop-intake-model.ts");
const {SHIPMENTS,CROP_MASTERS,shipmentProblem,shipmentUpdateProblem,shipmentCancelProblem,shipmentReversalAuditDetails,applyMillReceiptReversal,shipmentSources,shipmentValuation,shipmentCost,cropMillCashbook,cropMasterProblem,cropMasterOptions}=await import("../src/features/agri/crop-logistics-model.ts");
const d="2026-12-10",arrival="2026-12-12",pricing="2026-12-16",today="2026-12-27";
const draft=(rate="")=>({...blankCropLot(),crop:"Paddy",variety:"BPT 5204",bagCount:"100",kgPerBag:"50",rate});
const meta={slip:"",warehouse:"Godown A",season:"Rabi 2026-27",notes:"",deductionReason:""};
const create=(rate="",more={})=>cropIntakePlan([draft(rate)],{transport:0,loading:0,quality:0,other:0},{...meta,...more});
const store=()=>({customers:[{id:"farmer",name:"QA",firmId:"main",balance:1000}],[INTAKES]:[],[SHIPMENTS]:[],receipts:[],settlements:[],"sales-invoices":[]});
const voucher=(p=create().purchase,patch={})=>({id:"intake",no:"CP-0001",firmId:"main",customerId:"farmer",customer:"QA",date:d,status:"Active",cropIntake:p,cropPayouts:[],...patch});
const dispatch=(lines=[{intakeId:"intake",lotIndex:0,kg:3000,bags:60}],patch={})=>({id:"dispatch",no:"CS-0001",firmId:"main",date:d,status:"Sent",cropShipment:{lines,destination:"QA Mill",vehicle:"QA01",driver:"",transport:1000,reference:"LR-1",notes:"",receipts:[]},...patch});
const receiving=(rate=null)=>({date:arrival,slip:"WB-1",grossKg:4990,tareKg:2000,reason:"Moisture loss",rate,unit:"quintal",deduction:0,deductionReason:"",...(rate==null?{}:{valuationDate:pricing})});
test("unpriced intake without slip records physical stock and no payable or settlement",()=>{
 const s=store(),p=create().purchase;assert.equal(p.valuationPending,true);assert.equal(p.netKg,5000);assert.equal(p.net,0);
 const v=voucher(p);assert.equal(cropIntakeProblem(s,v,today),"");s[INTAKES].push(v);
 assert.equal(cropIntakeStock(s,"main")[0].kg,5000);assert.equal(cropIntakeBalance(s,v).available,0);
 assert.deepEqual(availableCropIntakes(s,s.customers[0],"main",today),[]);
 assert.match(cropPayoutUpdateProblem(s,v,{...v,cropPayouts:[{id:"p",date:today,amount:1,mode:"Cash",reference:""}]},today),/valuation/);
 assert.match(cropLinkedReceiptProblem(s,{id:"r",cropIntakeId:v.id,customer:"QA",firmId:"main",date:today,mode:"Crop settlement",amount:1},today),/valuation/);
 assert.ok(create("0").problem);assert.ok(create("-1").problem);
 const second=voucher(create().purchase,{id:"second",no:"CP-0002"});assert.equal(cropIntakeProblem(s,second,today),"");
});
test("later farmer valuation keeps intake date and disallows payments before valuation",()=>{
 const s=store(),v=voucher();s[INTAKES].push(v);
 const final=voucher(create("2200",{valuationDate:pricing}).purchase);
 assert.equal(cropIntakeEditProblem(s,v,final,today),"");assert.equal(final.cropIntake.net,110000);s[INTAKES]=[final];
 assert.equal(cropIntakeBalance(s,final).available,110000);assert.deepEqual(availableCropIntakes(s,s.customers[0],"main",arrival),[]);
 assert.equal(availableCropIntakes(s,s.customers[0],"main",today).length,1);
 assert.equal(cropIntakeStock(s,"main")[0].kg,5000);
 assert.ok(cropPayoutUpdateProblem(s,final,{...final,cropPayouts:[{id:"p",date:arrival,amount:1000,mode:"Cash",reference:""}]},today));
});
test("dispatch reserves original stock without double dispatch and permits rate-only finalization",()=>{
 const s=store(),v=voucher();s[INTAKES]=[v];const row=dispatch();assert.equal(shipmentProblem(s,row,today),"");s[SHIPMENTS]=[row];
 assert.deepEqual(shipmentSources(s,"main").map(x=>[x.kg,x.bags]),[[2000,40]]);
 assert.match(shipmentProblem(s,dispatch([{intakeId:"intake",lotIndex:0,kg:3000,bags:60}],{id:"other",no:"CS-0002"}),today),/exceed/i);
 assert.ok(cropIntakeCancelProblem(s,v));
 assert.equal(cropIntakeEditProblem(s,v,voucher(create("2200",{valuationDate:pricing}).purchase),today),"");
 const changed={...v,cropIntake:cropIntakePlan([{...draft(),bagCount:"101"}],{transport:0,loading:0,quality:0,other:0},meta).purchase};
 assert.match(cropIntakeEditProblem(s,v,changed,today),/locked/);
 assert.equal(shipmentCancelProblem(row),"");assert.match(shipmentReversalAuditDetails(s,row).join(" "),/2000 → 5000 kg available/);s[SHIPMENTS]=[{...row,status:"Reversed"}];
 assert.equal(shipmentSources(s,"main")[0].kg,5000);
 assert.equal(cropIntakeCancelProblem(s,v),"");
});
test("mill weighment, missing rate, later different mill price, shortage and separate partial incoming cash",()=>{
 const s=store(),v=voucher(create("2200",{valuationDate:pricing}).purchase);s[INTAKES]=[v];const sent=dispatch();s[SHIPMENTS]=[sent];
 const received={...sent,status:"Received",cropShipment:{...sent.cropShipment,receiving:receiving()}};
 assert.equal(shipmentUpdateProblem(s,sent,received,today),"");assert.equal(shipmentValuation(received.cropShipment).net,null);assert.equal(shipmentValuation(received.cropShipment).difference,-10);assert.equal(shipmentCost(s,sent),66000);
 assert.match(shipmentUpdateProblem(s,sent,{...received,cropShipment:{...received.cropShipment,receiving:{...receiving(),reason:""}}},today),/difference/);
 s[SHIPMENTS]=[received];
 const valued={...received,cropShipment:{...received.cropShipment,receiving:receiving(2300)}};
 assert.equal(shipmentUpdateProblem(s,received,valued,today),"");assert.equal(shipmentValuation(valued.cropShipment).net,68770);s[SHIPMENTS]=[valued];
 const r1={id:"m1",date:pricing,amount:20000,mode:"Bank transfer",reference:"MILL-1"};
 const paid={...valued,cropShipment:{...valued.cropShipment,receipts:[r1]}};
 assert.equal(shipmentUpdateProblem(s,valued,paid,today),"");s[SHIPMENTS]=[paid];assert.equal(shipmentValuation(paid.cropShipment).due,48770);
 const r2={id:"m2",date:today,amount:48770,mode:"Cash",reference:""};
 const complete={...paid,cropShipment:{...paid.cropShipment,receipts:[r1,r2]}};
 assert.equal(shipmentUpdateProblem(s,paid,complete,today),"");
 assert.ok(shipmentUpdateProblem(s,paid,{...complete,cropShipment:{...complete.cropShipment,receipts:[r1,{...r2,amount:48771}]}},today));
 s[SHIPMENTS]=[complete];assert.deepEqual(cropMillCashbook(s).map(p=>[p.date,p.moneyIn,p.moneyOut]),[[pricing,20000,0],[today,48770,0]]);
 assert.equal(s.customers[0].balance,1000);assert.equal(shipmentValuation(complete.cropShipment).due,0);assert.ok(shipmentCancelProblem(complete));
 assert.ok(shipmentUpdateProblem(s,complete,{...complete,cropShipment:{...complete.cropShipment,receiving:receiving(2500)}},today));
});
test("crop master options are deduped within firm, varieties crop specific and no fake customer id",()=>{
 const s=store();s[CROP_MASTERS]=[{id:"m",firmId:"main",kind:"variety",crop:"Paddy",name:"MTU 1001"},{id:"other",firmId:"other",kind:"variety",crop:"Paddy",name:"Other variety"},{id:"maize",firmId:"main",kind:"variety",crop:"Maize",name:"Hybrid A"}];
 assert.deepEqual(cropMasterOptions(s,"main","variety","Paddy","",["BPT 5204","MTU 1001"]),["BPT 5204","MTU 1001"]);
 assert.equal(cropMasterProblem(s,{id:"new",firmId:"other",kind:"variety",crop:"Paddy",name:"MTU 1001"}),"");
 assert.match(cropMasterProblem(s,{id:"new",firmId:"main",kind:"variety",crop:"Paddy",name:"mtu 1001"}),/already/);
});
test("imported dispatch isolates firm stock, mill money and farmer debts",()=>{
 const s=store(),a=voucher(create("2200",{valuationDate:pricing}).purchase,{historicalTest:true,sourceFirm:"Sri"}),b=voucher(create("2200",{valuationDate:pricing}).purchase,{id:"odcms",no:"CP-2",historicalTest:true,sourceFirm:"ODCMS"}),demo=voucher(create("2200",{valuationDate:pricing}).purchase,{id:"demo",no:"CP-3"});
 s[INTAKES]=[a,b,demo];const row=dispatch(undefined,{historicalTest:true,sourceFirm:"Sri"});
 assert.equal(shipmentProblem(s,row,today),"");
 assert.ok(shipmentProblem(s,{...row,sourceFirm:"ODCMS"},today));assert.ok(shipmentProblem(s,dispatch([{intakeId:"intake",lotIndex:0,kg:3000,bags:60},{intakeId:"odcms",lotIndex:0,kg:100,bags:2}],{historicalTest:true,sourceFirm:"Sri"}),today));
 assert.equal(shipmentSources(s,"main",true).length,2);assert.equal(shipmentSources(s,"main",false).length,1);s[SHIPMENTS]=[row];
 assert.deepEqual(shipmentSources(s,"main",true).map(v=>v.kg),[2000,5000]);
 const received={...row,status:"Received",cropShipment:{...row.cropShipment,receiving:receiving(2300)}};
 assert.equal(shipmentUpdateProblem(s,row,received,today),"");assert.ok(shipmentUpdateProblem(s,row,{...received,sourceFirm:"ODCMS"},today));
 s[SHIPMENTS]=[received];const pay={...received,cropShipment:{...received.cropShipment,receipts:[{id:"p",date:pricing,amount:1000,mode:"Cash",reference:""}]}};
 assert.equal(shipmentUpdateProblem(s,received,pay,today),"");s[SHIPMENTS]=[pay];assert.equal(cropMillCashbook(s,true)[0].moneyIn,1000);assert.equal(cropMillCashbook(s,false).length,0);assert.equal(s.customers[0].balance,1000);assert.equal(shipmentCost(s,pay),66000);
});

test("mill receipt correction restores cashbook and due without changing mill valuation or farmer balance",()=>{
 const s=store(),v=voucher(create("2200",{valuationDate:pricing}).purchase,{historicalTest:true,sourceFirm:"Sri"});s[INTAKES]=[v];
 const sent=dispatch(undefined,{historicalTest:true,sourceFirm:"Sri"}),received={...sent,status:"Received",cropShipment:{...sent.cropShipment,receiving:receiving(2300),receipts:[{id:"p1",date:pricing,amount:5000,mode:"Bank transfer",reference:"MILL-REF"}]}};
 s[SHIPMENTS]=[received];const a=applyMillReceiptReversal(s,received,"p1","QA incorrect receipt","QA",today+"T10:00:00Z");
 assert.equal(shipmentValuation(a[SHIPMENTS][0].cropShipment).paid,0);assert.equal(shipmentValuation(a[SHIPMENTS][0].cropShipment).due,68770);assert.equal(a[SHIPMENTS][0].cropShipment.receipts[0].status,"Reversed");
 assert.deepEqual(cropMillCashbook(a,true),[]);assert.equal(a.customers[0].balance,1000);assert.equal(applyMillReceiptReversal(a,a[SHIPMENTS][0],"p1","again","QA",today),a);
 const newReceipt={id:"p2",date:today,amount:5000,mode:"Bank transfer",reference:"MILL-REF"},next={...a[SHIPMENTS][0],cropShipment:{...a[SHIPMENTS][0].cropShipment,receipts:[...a[SHIPMENTS][0].cropShipment.receipts,newReceipt]}};
 assert.equal(shipmentUpdateProblem(a,a[SHIPMENTS][0],next,today),"");a[SHIPMENTS]=[next];assert.equal(cropMillCashbook(a,true)[0].moneyIn,5000);assert.match(cropMillCashbook(a,true)[0].ref,/R02/);
});

test("imported dashboard and cashbook share exact monetary amounts; crop offset and sample/other-firm data excluded",async()=>{
 const {historicalCashbookEntries,workingCashTotals}=await import("../src/features/agri/historical-cashbook.ts");
 const s=store(),p=create("2200",{valuationDate:pricing}).purchase;
 const v=voucher(p,{historicalTest:true,sourceFirm:"Sri",cropPayouts:[{id:"cp-pay",date:today,amount:1000,mode:"Cash",reference:"P1"}]});s[INTAKES]=[v];
 const sh=dispatch(undefined,{historicalTest:true,sourceFirm:"Sri",status:"Part paid",cropShipment:{...dispatch().cropShipment,receiving:receiving(2200),receipts:[{id:"mill",date:today,amount:5000,mode:"Bank transfer",reference:"M1"},{id:"mill-void",date:today,amount:9000,mode:"Bank transfer",reference:"M2",status:"Reversed"}]}});s[SHIPMENTS]=[sh];
 s.receipts=[{id:"farmer-r",historicalTest:true,historicalSourceFirm:"Sri",firmId:"main",date:today,amount:100,mode:"Cash"},{id:"noncash",historicalTest:true,firmId:"main",date:today,amount:2000,mode:"Crop settlement"},{id:"archived",historicalTest:true,firmId:"main",date:today,amount:888,mode:"Cash",status:"Reversed"},{id:"other",historicalTest:true,firmId:"other",date:today,amount:999,mode:"Cash"},{id:"sample",firmId:"main",date:today,amount:999,mode:"Cash"},{id:"origin",sourceImport:true,firmId:"main",date:today,amount:999,mode:"Cash"}];
 const entries=historicalCashbookEntries(s,"main"),t=workingCashTotals(entries);
 assert.equal(t.moneyIn,5100);assert.equal(t.moneyOut,1000);assert.equal(t.net,4100);assert.equal(t.cashIn,100);assert.equal(t.bankOtherIn,5000);
 assert.deepEqual(entries.map(e=>e.id).sort(),["cp-pay","farmer-r","mill"]);
 assert.equal(workingCashTotals(historicalCashbookEntries(s,"other")).moneyIn,999);
});
