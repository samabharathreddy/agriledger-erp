import {addDays, seasonOf, text, totalsOf} from "./format";
import {ledgerBill} from "./farmer-ledger-model";
import {ledgerSeasonStart,previousLedgerSeason} from "./inside-ledger-ui";
import type {Row,Store} from "./types";

const MARKER="qa-interest-pack-v2";
const FIRM="main";
const STOCK_MARKER="qa-multi-batch-stock-v1";
const names=["QA Farmer — Unpaid Bills","QA Farmer — Partial Payments","QA Farmer — Multiple Seasons"];
const productDefs=[["qa-interest-fertilizer","QA Test Fertilizer","Fertilizer","Bag",1000,5],["qa-interest-pesticide","QA Test Pesticide","Pesticide","Bottle",300,18],["qa-interest-seed","QA Test Seed","Seed","Packet",1800,0]] as const;
/** Isolated multi-batch stock for the already-installed New Data QA demo.
 * Do not top up existing products, modify existing transactions, or install in
 * a real shop or a workspace containing imported source records.
 */
export function installSampleStockPack(store:Store,today:string):Store{
 const main=(store.shop??[]).find(s=>(text(s.firmId)||FIRM)===FIRM);
 const markers=store["demo-fixtures"]??[];
 const interestFixture=markers.some(r=>r.id===MARKER&&(text(r.firmId)||FIRM)===FIRM)&&["qa-interest-farmer-1","qa-interest-farmer-2","qa-interest-farmer-3"].every(id=>(store.customers??[]).some(r=>r.id===id&&r.demoFixture===MARKER));
 const baseFixture=(store.customers??[]).some(r=>r.id==="c2"&&r.name==="Lakshmi Agro Farm"&&(text(r.firmId)||FIRM)===FIRM)&&(store.products??[]).some(r=>r.id==="p2"&&r.name==="DAP 18:46:0"&&(text(r.firmId)||FIRM)===FIRM);
 if(!main||text(main.shopName)!=="Sri Venkateswara Agro"||
    text(main.email).trim().toLowerCase()!=="svagro@example.com"||
    !interestFixture&&!baseFixture||
    markers.some(r=>r.id===STOCK_MARKER)||
    ["customers","sales-invoices","receipts","products","batches"].some(module=>(store[module]??[]).some(r=>r.sourceImport===true)))return store;
 const defs=[
   {id:"fertilizer",name:"QA Demo Multi-Batch Fertilizer",category:"Fertilizer",unit:"Bag",packSize:"10 kg",gst:"5",hsn:"31052000",buy:360,sell:450,mrp:520,quantities:[12,18]},
   {id:"pesticide",name:"QA Demo Multi-Batch Pesticide",category:"Pesticide",unit:"Bottle",packSize:"250 ml",gst:"18",hsn:"38089199",buy:160,sell:210,mrp:270,quantities:[9,15]},
   {id:"seed",name:"QA Demo Multi-Batch Seed",category:"Seed",unit:"Packet",packSize:"1 kg",gst:"0",hsn:"10051000",buy:280,sell:350,mrp:400,quantities:[8,16]},
 ] as const;
 const products:Row[]=defs.map(d=>({id:"qa-stock-"+d.id,firmId:FIRM,name:d.name,category:d.category,brand:"QA test only",unit:d.unit,packSize:d.packSize,hsn:d.hsn,gst:d.gst,purchasePrice:d.buy,sellPrice:d.sell,mrp:d.mrp,stock:d.quantities[0]+d.quantities[1],reorder:5,rack:"QA demo shelf",status:"Active",demoFixture:STOCK_MARKER}));
 const batches:Row[]=defs.flatMap(d=>d.quantities.map((qty,index)=>({id:"qa-stock-"+d.id+"-batch-"+(index+1),firmId:FIRM,product:d.name,batchNo:"QA-"+d.id.toUpperCase()+"-0"+(index+1),lotNo:"QA-LOT-"+d.id.toUpperCase()+"-0"+(index+1),unit:d.unit,qty,mfgDate:addDays(today,index===0?-120:-30),expiryDate:addDays(today,index===0?45:365),purchaseRate:d.buy,mrp:d.mrp,rack:"QA demo shelf",status:"Active",demoFixture:STOCK_MARKER})));
 const additions:Store={products,batches,"demo-fixtures":[{id:STOCK_MARKER,firmId:FIRM,date:today}]};
 // All-or-nothing: leave a collision (including an independently created
 // product name or batch number) untouched, rather than mixing QA stock in.
 for(const [module,rows] of Object.entries(additions)){
   const existing=store[module]??[];
   if(rows.some(r=>existing.some(e=>e.id===r.id||(r.name&&e.name===r.name)||(r.batchNo&&e.batchNo===r.batchNo))))return store;
 }
 return {...store,products:[...products,...(store.products??[])],batches:[...batches,...(store.batches??[])],"demo-fixtures":[...additions["demo-fixtures"],...markers]};
}
/** Local demo fixtures only; no external payment, messaging, GST filing, or actual stock transactions. */
export function installInterestDemoPack(store:Store,today:string):Store{
 const main=(store.shop??[]).find(s=>(text(s.firmId)||FIRM)===FIRM);
 if(!main||text(main.shopName)!=="Sri Venkateswara Agro"||text(main.email).trim().toLowerCase()!=="svagro@example.com"||((store.customers??[]).some(c=>c.sourceImport===true&&(text(c.firmId)||FIRM)===FIRM)&&!(store.customers??[]).some(c=>c.sourceImport!==true&&(text(c.firmId)||FIRM)===FIRM&&/^c[1-6]$/.test(c.id))))return store;
 if((store["demo-fixtures"]??[]).some(r=>r.id===MARKER))return installSampleStockPack(store,today);
 const current=seasonOf(today),last=previousLedgerSeason(current),older=last&&previousLedgerSeason(last);
 const currentStart=ledgerSeasonStart(current),lastStart=last&&ledgerSeasonStart(last),olderStart=older&&ledgerSeasonStart(older);
 if(!currentStart||!lastStart||!olderStart)return store;
 const currentDate=[currentStart,addDays(today,-20)].sort().at(-1)!;
 const lastDate=addDays(lastStart,14),olderDate=addDays(olderStart,14);
 const products:Row[]=productDefs.map(([id,name,category,unit,rate,gst])=>({id,firmId:FIRM,name,category,unit,brand:"QA test only",gst:String(gst),purchasePrice:rate*.8,sellPrice:rate,mrp:Math.ceil(rate*(1+gst/100)),stock:100,reorder:10,status:"Active",demoFixture:MARKER}));
 const batches:Row[]=products.map(p=>({id:p.id+"-batch",firmId:FIRM,product:p.name,batchNo:p.id.toUpperCase(),qty:100,mfgDate:addDays(olderDate,-15),expiryDate:addDays(today,730),purchaseRate:p.purchasePrice,mrp:p.mrp,status:"Active",demoFixture:MARKER}));
 const invoice=(i:number,farmer:number,product:number,qty:number,date:string,paid=0):Row=>{
  const p=products[product],b=batches[product],no="QA-INT-"+String(i).padStart(3,"0"),row:Row={id:"qa-interest-bill-"+i,no,firmId:FIRM,customer:names[farmer],date,paid,saleType:"Retail",payMode:paid?"Cash":"Credit",gstEnabled:true,discount:0,lines:[{product:p.name,category:p.category,batch:b.batchNo,qty,rate:p.sellPrice,gst:Number(p.gst),unit:p.unit,company:p.brand,mfg:b.mfgDate,expiry:b.expiryDate}],demoFixture:MARKER,notes:"Synthetic QA sample; not an actual sale."};
  const due=ledgerBill(row).due;return {...row,status:due<=0?"Paid":paid>0?"Partial":"Credit"};
 };
 const bills=[invoice(1,0,0,2,currentDate),invoice(2,0,1,5,currentDate),invoice(3,0,2,2,currentDate),
  invoice(4,1,0,10,lastDate,5000),invoice(5,1,2,2,currentDate,3600),invoice(6,1,1,3,currentDate),
  invoice(7,2,0,5,lastDate),invoice(8,2,1,8,olderDate),invoice(9,2,2,4,currentDate)];
 const receipts:Row[]=[
  {id:"qa-interest-receipt-1",no:"QA-INT-R01",bill:bills[3],amount:3000,date:addDays(lastDate,5)},
  {id:"qa-interest-receipt-2",no:"QA-INT-R02",bill:bills[3],amount:2000,date:addDays(lastDate,10)},
  {id:"qa-interest-receipt-3",no:"QA-INT-R03",bill:bills[4],amount:3600,date:currentDate},
 ].map(({bill,...r}:any)=>({...r,firmId:FIRM,customer:bill.customer,mode:"Cash",againstInvoice:bill.no,postedAllocations:[{invoiceId:bill.id,no:bill.no,amount:r.amount}],demoFixture:MARKER,notes:"Synthetic QA payment with verified sample allocation."}));
 const customers:Row[]=names.map((name,i)=>({id:"qa-interest-farmer-"+(i+1),firmId:FIRM,name,type:"Farmer",phone:"",village:["QA Village A","QA Village B","QA Village C"][i],district:"Warangal",crops:"Paddy",landAcres:5,creditLimit:50000,creditDays:90,status:"Active",balance:bills.filter(b=>b.customer===name).reduce((n,b)=>n+ledgerBill(b).due,0),demoFixture:MARKER,notes:"Synthetic QA record. No actual collection or message."}));
 // Post-sale inventory belongs only to synthetic products, not live product stock.
 for(let p=0;p<products.length;p++){const used=bills.flatMap(b=>b.lines as {product:string;qty:number}[]).filter(l=>l.product===products[p].name).reduce((n,l)=>n+l.qty,0);products[p].stock=100-used;batches[p].qty=100-used;}
 const additions:Store={customers,"sales-invoices":bills,receipts,products,batches,"demo-fixtures":[{id:MARKER,firmId:FIRM,date:today}]};
 // Existing fixtures or conflicting identifiers are left untouched; no partial pack.
 for(const [module,rows] of Object.entries(additions)){
  const existing=store[module]??[];
  if(rows.some(r=>existing.some(e=>e.id===r.id||(r.no&&e.no===r.no)||(r.name&&e.name===r.name))))return installSampleStockPack(store,today);
 }
 const next={...store};
 for(const [module,rows] of Object.entries(additions))next[module]=[...rows,...(store[module]??[])];
 return installSampleStockPack(next,today);
}
