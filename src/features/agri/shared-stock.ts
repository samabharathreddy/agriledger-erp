import type {ArchiveFile,ArchiveSheet,ArchiveRow} from "./vyapar-archive-model";
import {value} from "./vyapar-archive-model";
import {linesOf,num,text} from "./format";
import {ledgerLineClass,ledgerProductClassIndex} from "./inside-ledger-ui";
import type {Line,Row,Store} from "./types";

export const SHARED_STOCK_ITEMS="vyapar-shared-stock-items";
export const SHARED_STOCK_BATCHES="vyapar-shared-stock-batches";
export const SHARED_STOCK_META="vyapar-shared-stock-meta";
export const SHARED_STOCK_LABEL="Shared stock";
const MOVEMENTS="historical-test-stock-movements";
// A source product can differ from another by capitalization or internal spacing.
// Retain exact identities; normalize only firm labels and units.
export const stockNameKey=(v:unknown)=>text(v).trim();
const normalLabel=(v:unknown)=>stockNameKey(v).replace(/\s+/g," ").toLowerCase();
const batchKey=(product:unknown,batch:unknown)=>JSON.stringify([stockNameKey(product),stockNameKey(batch)]);
const round=(n:number)=>Math.round(n*1e6)/1e6;
function quantity(raw:string):number{
 const v=raw.trim().replace(/,/g,"");
 if(!v||!/^[-+]?\d+(?:\.\d+)?$/.test(v)||!Number.isFinite(Number(v)))throw Error("Invalid stock quantity in source report: "+raw);
 return round(Number(v));
}
const moneyNumber=(raw:string):number|null=>{const v=raw.trim().replace(/[₹,]/g,"");return v&&Number.isFinite(Number(v))?Number(v):null};
export function sharedStockActive(store:Store,firmId="main",sourceFirm?:string){
 return (store[SHARED_STOCK_META]??[]).some(r=>r.id==="snapshot")&&firmId==="main"&&(!sourceFirm||["sri venkateswara","odcms","shared stock"].includes(normalLabel(sourceFirm)));
}
export function refreshSharedStockSnapshot(store:Store,files:ArchiveFile[]):Store{
 const sa=files.find(f=>f.role==="stock-summary"),ba=files.find(f=>f.role==="stock-batches");
 const summary=sa?.sheets.find(s=>s.name==="Stock Summary Report"),batches=ba?.sheets.find(s=>s.name==="Item Batch Report");
 if(!sa||!ba||!summary||!batches)return store;
 const previous=(store[SHARED_STOCK_META]??[]).find(r=>r.id==="snapshot");
 if(previous?.summaryHash===sa.hash&&previous?.batchHash===ba.hash)return store;
 if(!summary.rows.length||!batches.rows.length)throw Error("Stock report has no records.");
 const names=new Set<string>(), items:Row[]=summary.rows.map(r=>{
  const name=value(summary,r,"Item Name").trim(), key=stockNameKey(name);
  if(!key||names.has(key))throw Error("Duplicate or missing product in stock report: "+name);names.add(key);
  return {id:"shared-item:"+encodeURIComponent(key),name,reportedQty:quantity(value(summary,r,"Stock Quantity")),availableQty:quantity(value(summary,r,"Available Quantity for Sale")),reservedQty:quantity(value(summary,r,"Reserved Quantity")),sellPrice:moneyNumber(value(summary,r,"Sale Price")),purchasePrice:moneyNumber(value(summary,r,"Purchase Price")),stockValue:moneyNumber(value(summary,r,"Stock Value")),sourceRow:r.row};
 });
 const bs:Row[]=batches.rows.map(r=>({id:"shared-batch:"+r.row,product:value(batches,r,"Item Name").trim(),batch:value(batches,r,"Batch No.").trim(),lot:value(batches,r,"Lot No.").trim(),mfg:value(batches,r,"Mfg. Date").trim(),expiry:value(batches,r,"Exp. Date").trim(),company:value(batches,r,"COMPANY").trim(),reportedQty:quantity(value(batches,r,"Current Quantity")),sourceRow:r.row}));
 // Source quantities are recorded once, not as a receipt or adjustment.
 // Prior working-copy movements stay separate and are applied exactly once.
 return {...store,[SHARED_STOCK_ITEMS]:items,[SHARED_STOCK_BATCHES]:bs,[SHARED_STOCK_META]:[{id:"snapshot",summaryHash:sa.hash,batchHash:ba.hash,summaryFile:sa.filename,batchFile:ba.filename,loadedAt:sa.loadedAt}]};
}
export function stockMonthDate(raw:unknown,end:boolean):string{
 const s=text(raw).trim();if(!s)return "";
 const m=s.match(/^(\d{1,2})[\/-](\d{4})$/);if(m&&+m[1]>=1&&+m[1]<=12){const dt=end?new Date(Date.UTC(+m[2],+m[1],0)):new Date(Date.UTC(+m[2],+m[1]-1,1));return dt.toISOString().slice(0,10);}
 const d=s.match(/^(\d{1,2})[\/-](\d{1,2})[\/-](\d{4})$/);if(d){const dt=new Date(Date.UTC(+d[3],+d[2]-1,+d[1]));return dt.getUTCFullYear()===+d[3]&&dt.getUTCMonth()===+d[2]-1&&dt.getUTCDate()===+d[1]?dt.toISOString().slice(0,10):"";}
 if(/^\d{4}-\d{2}-\d{2}$/.test(s)){const d=new Date(s+"T00:00:00Z");return Number.isFinite(d.valueOf())&&d.toISOString().slice(0,10)===s?s:"";}return "";
}
export type SharedBatchBalance=Row & {batchKey:string;unique:boolean;currentQty:number|null;expiryIso:string;mfgIso:string};
export type SharedStockItem=Row & {key:string;delta:number;currentQty:number;currentAvailable:number;movementCount:number;batchQty:number;batchMismatch:boolean;batches:SharedBatchBalance[]};
export function sharedStockState(store:Store){
 const deltas=new Map<string,number>(),batchDeltas=new Map<string,number>(),counts=new Map<string,number>();
 for(const m of store[MOVEMENTS]??[]){
  if(m.historicalTestStock!==true||!sharedStockActive(store,text(m.firmId)||"main",text(m.sourceFirm)))continue;
  const k=stockNameKey(m.product), bk=batchKey(m.product,m.batch);const delta=num(m.delta);
  deltas.set(k,round((deltas.get(k)??0)+delta));batchDeltas.set(bk,round((batchDeltas.get(bk)??0)+delta));counts.set(k,(counts.get(k)??0)+1);
 }
 const batchCounts=new Map<string,number>(),byItem=new Map<string,Row[]>();
 for(const b of store[SHARED_STOCK_BATCHES]??[]){const k=stockNameKey(b.product),bk=batchKey(b.product,b.batch);batchCounts.set(bk,(batchCounts.get(bk)??0)+1);const a=byItem.get(k)??[];a.push(b);byItem.set(k,a);}
 const items:SharedStockItem[]=(store[SHARED_STOCK_ITEMS]??[]).map((row):SharedStockItem=>{
  const key=stockNameKey(row.name),delta=deltas.get(key)??0,sourceBatches=byItem.get(key)??[];
  const batches:SharedBatchBalance[]=sourceBatches.map((b):SharedBatchBalance=>{const bk=batchKey(b.product,b.batch),unique=batchCounts.get(bk)===1;return {...b,batchKey:bk,unique,currentQty:unique?round(num(b.reportedQty)+(batchDeltas.get(bk)??0)):null,expiryIso:stockMonthDate(b.expiry,true),mfgIso:stockMonthDate(b.mfg,false)}});
  const batchQty=round(sourceBatches.reduce((s,b)=>s+num(b.reportedQty),0));
  return {...row,key,delta,currentQty:round(num(row.reportedQty)+delta),currentAvailable:round(num(row.availableQty)+delta),movementCount:counts.get(key)??0,batchQty,batchMismatch:sourceBatches.length>0&&Math.abs(num(row.reportedQty)-batchQty)>1e-6,batches};
 });
 return {items,byKey:new Map(items.map(r=>[r.key,r])),batchDeltas};
}
type Change={line:Pick<Line,"product"|"batch"|"unit">;delta:number};
export function sharedStockChangePlan(store:Store,invoice:Row,changes:Change[]){
 const state=sharedStockState(store),merged=new Map<string,{firmId:string;sourceFirm:string;product:string;batch:string;unit:string;delta:number;opening:number|null;before:number|null;after:number|null}>();
 const productChanges=new Map<string,number>(),batchChanges=new Map<string,number>();
 const adjustment=text(invoice.id).startsWith("stock-adjustment:");
 for(const c of changes){
  if(!Number.isFinite(c.delta)||Math.abs(c.delta)>1e9)return {problem:"Invalid stock quantity.",entries:[]};
  if(Math.abs(c.delta)<1e-7)continue;
  const k=stockNameKey(c.line.product),r=state.byKey.get(k),bk=batchKey(c.line.product,c.line.batch);
  // Historical returns may restore a product absent in this stock snapshot only
  // after a real opening is added; they must not create invisible quantities.
  if(!r)return {problem:"Product not found in the shared stock report: "+c.line.product,entries:[]};
  productChanges.set(k,round((productChanges.get(k)??0)+c.delta));
  batchChanges.set(bk,round((batchChanges.get(bk)??0)+c.delta));
  const id=JSON.stringify([k,bk,normalLabel(c.line.unit)]),previous=merged.get(id),delta=round((previous?.delta??0)+c.delta);
  merged.set(id,{firmId:"main",sourceFirm:text(invoice.sourceFirm)||SHARED_STOCK_LABEL,product:text(r.name),batch:text(c.line.batch),unit:text(c.line.unit),delta,opening:num(r.reportedQty),before:r.currentQty,after:round(r.currentQty+delta)});
  if(c.delta<0&&!adjustment&&r.batches.length){
   const matching=r.batches.filter(b=>b.batchKey===bk&&b.unique);
   if(matching.length!==1)return {problem:"Select an unambiguous recorded batch for "+r.name+".",entries:[]};
  }
 }
 for(const [k,delta] of productChanges){const r=state.byKey.get(k)!;if(delta<0&&(r.currentQty+delta<-.000001||r.currentAvailable+delta<-.000001))return {problem:"Insufficient shared stock for "+r.name+". Available "+Math.min(r.currentQty,r.currentAvailable)+".",entries:[]};}
 if(!adjustment)for(const [bk,delta] of batchChanges){
  if(delta>=0)continue;const [k]=JSON.parse(bk) as string[];const r=state.byKey.get(k)!;
  if(!r.batches.length)continue;const b=r.batches.find(x=>x.batchKey===bk&&x.unique);
  if(!b||b.currentQty===null||b.currentQty+delta<-.000001)return {problem:"Insufficient quantity in the recorded batch for "+r.name+".",entries:[]};
 }
 return {problem:"",entries:[...merged.values()].filter(r=>Math.abs(r.delta)>1e-7)};
}

/** Derive unit/category/tax from archived sale item evidence, never invent it. */
export function sharedStockEvidence(store:Store){
 const out=new Map<string,{line:Line;date:string;category:string;units:Set<string>;unitNames:Map<string,string>}>();
 const scoped=(store["sales-invoices"]??[]).filter(invoice=>invoice.sourceImport===true&&(text(invoice.firmId)||"main")==="main"&&["sri venkateswara","odcms"].includes(normalLabel(invoice.sourceFirm)));
 const classes=ledgerProductClassIndex([],scoped);
 for(const invoice of scoped){
  for(const line of linesOf(invoice)){
   const k=stockNameKey(line.product);if(!k)continue;
   const date=text(invoice.date),entry=out.get(k)??{line,date,category:ledgerLineClass(line,classes,invoice),units:new Set<string>(),unitNames:new Map<string,string>()};
   const u=normalLabel(line.unit);if(u){entry.units.add(u);entry.unitNames.set(u,text(line.unit));}
   if(date>=entry.date){entry.line=line;entry.date=date;entry.category=ledgerLineClass(line,classes,invoice);}
   out.set(k,entry);
  }
 }
 return out;
}
export function sharedSaleCatalog(store:Store,sourceFirm:string,now:string){
 const {items}=sharedStockState(store),evidence=sharedStockEvidence(store),products:Row[]=[],batches:Row[]=[];
 for(const r of items){
  const e=evidence.get(r.key),unit=e?.units.size===1?[...e.unitNames.values()][0]:"";
  const ready=!!e&&e.units.size===1&&r.sellPrice!==null&&r.sellPrice!==undefined;
  const available=Math.max(0,Math.min(r.currentQty,r.currentAvailable));
  let sellable=0;
  if(r.batches.length){
   for(const b of r.batches){
    const validExpiry=!text(b.expiry)||!!b.expiryIso&&b.expiryIso>=now;
    const validMfg=!text(b.mfg)||!!b.mfgIso&&b.mfgIso<=now&&(!b.expiryIso||b.mfgIso<=b.expiryIso);
    const qty=ready&&b.unique&&validExpiry&&validMfg?Math.max(0,Math.min(available,b.currentQty??0)):0;
    sellable+=qty;
    batches.push({id:"working-shared:"+b.id,product:r.name,batchNo:b.batch,unit,qty,expiryDate:b.expiryIso,mfgDate:b.mfgIso,lotNo:b.lot,brand:b.company,company:b.company,sellPrice:r.sellPrice,gst:e?.line.gst??0,sourceFirm,openingRequired:!ready||!b.unique});
   }
  }else{
   sellable=ready?available:0;
   batches.push({id:"working-shared-unbatched:"+r.id,product:r.name,batchNo:"",unit,qty:sellable,sellPrice:r.sellPrice,gst:e?.line.gst??0,sourceFirm,openingRequired:!ready});
  }
  products.push({id:"working-shared-product:"+r.id,name:r.name,brand:e?.line.company??"",category:e?.category||"Others",unit,stock:Math.min(available,sellable),sellPrice:r.sellPrice,purchasePrice:r.purchasePrice,gst:e?.line.gst??0,status:"Active",sourceFirm,openingRequired:!ready,sharedStock:true});
 }
 return {products,batches};
}
