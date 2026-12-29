import {sharedStockActive,sharedStockState,sharedStockChangePlan,SHARED_STOCK_LABEL} from "./shared-stock";
import {linesOf,num,text,originalLinesOf} from "./format";
import type {Line,Row,Store} from "./types";

export const HISTORICAL_STOCK_OPENINGS="historical-test-stock-openings";
export const HISTORICAL_STOCK_MOVEMENTS="historical-test-stock-movements";
export const HISTORICAL_STOCK_ADJUSTMENT="historical-test-stock-adjustments";

const firmOf=(r:Row)=>text(r.firmId)||"main";
const clean=(v:unknown)=>text(v).trim();
const norm=(v:unknown)=>clean(v).replace(/\s+/g," ").toLowerCase();
const roundQty=(q:number)=>Math.round(q*1e6)/1e6;
const validQty=(q:unknown)=>typeof q==="number"&&Number.isFinite(q)&&Math.abs(q)<=1e9;
export type HistoricalStockChange={line:Pick<Line,"product"|"batch"|"unit">;delta:number};
export type HistoricalStockKey={firmId:string;sourceFirm:string;product:string;batch:string;unit:string};
export function historicalStockKey(invoice:Row,line:Pick<Line,"product"|"batch"|"unit">):HistoricalStockKey|null{
 if(invoice.sourceImport!==true||!clean(invoice.sourceFirm)||!clean(line.product))return null;
 return {firmId:firmOf(invoice),sourceFirm:clean(invoice.sourceFirm),product:clean(line.product),batch:clean(line.batch),unit:clean(line.unit)};
}
const asKey=(r:Row):HistoricalStockKey=>({firmId:firmOf(r),sourceFirm:clean(r.sourceFirm),product:clean(r.product),batch:clean(r.batch),unit:clean(r.unit)});
export const historicalStockId=(key:HistoricalStockKey)=>JSON.stringify([key.firmId,norm(key.sourceFirm),norm(key.product),norm(key.batch),norm(key.unit)]);
const same=(row:Row,key:HistoricalStockKey)=>historicalStockId(asKey(row))===historicalStockId(key);
export type HistoricalStockBalance=HistoricalStockKey&{key:string;opening:number|null;delta:number;balance:number|null;movementCount:number;openingVersion:number};

export function historicalStockRows(store:Store):HistoricalStockBalance[]{
 if(sharedStockActive(store)){return sharedStockState(store).items.map(r=>{const key={firmId:"main",sourceFirm:SHARED_STOCK_LABEL,product:text(r.name),batch:"",unit:""};return {...key,key:JSON.stringify([key.firmId,key.sourceFirm,key.product]),opening:num(r.reportedQty),delta:r.delta,balance:r.currentQty,movementCount:r.movementCount,openingVersion:1};});}
 const candidates=new Map<string,HistoricalStockBalance>();
 const get=(key:HistoricalStockKey)=>{
  const id=historicalStockId(key);let r=candidates.get(id);
  if(!r){r={...key,key:id,opening:null,delta:0,balance:null,movementCount:0,openingVersion:0};candidates.set(id,r);}
  return r;
 };
 for(const invoice of store["sales-invoices"]??[]){
  if(invoice.sourceImport!==true)continue;
  // Include original and current item identities; a batch correction may move stock between both.
  const originals=invoice.originalImportedFinancial&&typeof invoice.originalImportedFinancial==="object"&&Array.isArray((invoice.originalImportedFinancial as {lines?:Line[]}).lines)?(invoice.originalImportedFinancial as {lines:Line[]}).lines:originalLinesOf(invoice);
  for(const line of [...originals,...linesOf(invoice)]){const key=historicalStockKey(invoice,line);if(key)get(key);}
 }
 for(const opening of store[HISTORICAL_STOCK_OPENINGS]??[]){
  if(opening.historicalTestStock!==true||!clean(opening.sourceFirm)||!clean(opening.product)||!validQty(opening.openingQty)||Number(opening.openingQty)<0)continue;
  const r=get(asKey(opening));r.opening=Number(opening.openingQty);r.openingVersion=num(opening.version);
 }
 for(const m of store[HISTORICAL_STOCK_MOVEMENTS]??[]){
  if(m.historicalTestStock!==true||!clean(m.sourceFirm)||!clean(m.product)||!validQty(m.delta))continue;
  const r=get(asKey(m));r.delta=roundQty(r.delta+Number(m.delta));r.movementCount++;
 }
 return [...candidates.values()].map(r=>({...r,balance:r.opening===null?null:roundQty(r.opening+r.delta)})).sort((a,b)=>a.sourceFirm.localeCompare(b.sourceFirm)||a.product.localeCompare(b.product)||a.batch.localeCompare(b.batch)||a.unit.localeCompare(b.unit));
}
function balanceFor(store:Store,key:HistoricalStockKey){
 const openings=(store[HISTORICAL_STOCK_OPENINGS]??[]).filter(r=>r.historicalTestStock===true&&same(r,key));
 if(openings.length>1)return {problem:"Duplicate working stock opening. Reconcile the test stock first.",opening:null as number|null,delta:0};
 const opening=openings.length&&validQty(openings[0].openingQty)&&Number(openings[0].openingQty)>=0?Number(openings[0].openingQty):null;
 const delta=roundQty((store[HISTORICAL_STOCK_MOVEMENTS]??[]).filter(r=>r.historicalTestStock===true&&same(r,key)).reduce((a,r)=>a+num(r.delta),0));
 return {problem:"",opening,delta};
}
export function historicalStockChangePlan(store:Store,invoice:Row,changes:HistoricalStockChange[]){
 const merged=new Map<string,HistoricalStockKey&{delta:number;opening:number|null;before:number|null;after:number|null}>();
 if(invoice.sourceImport!==true)return {problem:"Only imported working-copy bills may post historical test stock.",entries:[]};
 if(sharedStockActive(store,firmOf(invoice),clean(invoice.sourceFirm)))return sharedStockChangePlan(store,invoice,changes);
 for(const c of changes){
  const key=historicalStockKey(invoice,c.line);
  if(!validQty(c.delta))return {problem:"Invalid working-copy stock movement quantity.",entries:[]};
  if(Math.abs(c.delta)<1e-7)continue;
  if(!key)return {problem:"The source shop or item identity is missing, so this stock movement cannot be assigned.",entries:[]};
  const id=historicalStockId(key),previous=merged.get(id),delta=roundQty((previous?.delta??0)+c.delta);
  if(previous){merged.set(id,{...previous,delta,after:previous.before===null?null:roundQty(previous.before+delta)});continue;}
  const balance=balanceFor(store,key);
  if(balance.problem)return {problem:balance.problem,entries:[]};
  const before=balance.opening===null?null:roundQty(balance.opening+balance.delta);
  merged.set(id,{...key,delta,opening:balance.opening,before,after:before===null?null:roundQty(before+delta)});
 }
 const entries=[...merged.values()].filter(e=>Math.abs(e.delta)>1e-7);
 const negative=entries.find(e=>e.after!==null&&e.after<-.000001);
 if(negative)return {problem:`Insufficient working stock for ${negative.sourceFirm} · ${negative.product}${negative.batch?" · "+negative.batch:""}. Available ${negative.before}; change ${negative.delta}. Adjust test stock first.`,entries:[]};
 return {problem:"",entries};
}
export function historicalBillStockChanges(before:Line[],after:Line[]):HistoricalStockChange[]{
 const unchanged=(a:Line,b:Line|undefined)=>!!b&&norm(a.product)===norm(b.product)&&norm(a.batch)===norm(b.batch)&&norm(a.unit)===norm(b.unit)&&Math.abs(num(a.qty)-num(b.qty))<1e-7;
 return [...before.flatMap((line,i)=>unchanged(line,after[i])?[]:[{line,delta:num(line.qty)}]),...after.flatMap((line,i)=>unchanged(line,before[i])?[]:[{line,delta:-num(line.qty)}])];
}
/** An operation is counted once. Missing stock openings remain unknown rather than inventing an on-hand quantity. */
export function applyHistoricalStockMovement(store:Store,invoice:Row,operationId:string,kind:string,changes:HistoricalStockChange[],by:string,at:string,reason:string):Store{
 if(!clean(operationId)||!clean(reason)||!clean(kind)||(store[HISTORICAL_STOCK_MOVEMENTS]??[]).some(r=>r.operationId===operationId))return store;
 const plan=historicalStockChangePlan(store,invoice,changes);
 if(plan.problem||!plan.entries.length)return store;
 const movements:Row[]=plan.entries.map((v,i)=>({id:`${operationId}:stock:${i}`,operationId,firmId:v.firmId,sourceFirm:v.sourceFirm,product:v.product,batch:v.batch,unit:v.unit,delta:v.delta,
  historicalTestStock:true,invoiceId:invoice.id,invoiceNo:invoice.no,kind,reason,by,at,
  history:[{at,by,what:kind,details:[`Source firm: ${v.sourceFirm}`,`Product: ${v.product} · ${v.batch||"batch not recorded"}`,`Quantity change: ${v.delta>=0?"+":""}${v.delta}`,`Working stock: ${v.before===null?"Not recorded":v.before} → ${v.after===null?"Opening required":v.after}`,`Reason: ${reason}`,...(invoice.no?[`Invoice: ${text(invoice.no)}`]:[])]}]}));
 return {...store,[HISTORICAL_STOCK_MOVEMENTS]:[...movements,...(store[HISTORICAL_STOCK_MOVEMENTS]??[])]};
}
type StockOpeningRequest=HistoricalStockKey&{id:string;openingQty:number;version:number;reason:string};
function matchingCandidate(store:Store,key:HistoricalStockKey){
 // Restrict openings/adjustments to exact imported catalogues, including items already moved in this test copy.
 const rows=historicalStockRows(store);
 if(sharedStockActive(store,key.firmId,key.sourceFirm))return rows.find(r=>r.firmId===key.firmId&&r.sourceFirm===SHARED_STOCK_LABEL&&r.product===key.product&&key.sourceFirm===SHARED_STOCK_LABEL&&!key.batch&&!key.unit);
 return rows.find(r=>historicalStockId(r)===historicalStockId(key));
}
export function historicalStockOpeningProblem(store:Store,request:StockOpeningRequest){
 if(sharedStockActive(store,request?.firmId,request?.sourceFirm))return "Use Adjust stock to change the recorded shared quantity.";
 if(!request||!clean(request.id)||!clean(request.reason)||clean(request.reason).length>240||!validQty(request.openingQty)||request.openingQty<0)return "Enter a valid nonnegative test opening quantity and a reason.";
 const candidate=matchingCandidate(store,request);
 if(!candidate)return "Choose an item from the imported source firm.";
 if(request.version!==candidate.openingVersion)return "The working stock opening changed. Reopen the item.";
 if(candidate.delta+request.openingQty<-.000001)return "This opening quantity would make current working stock negative.";
 // An opening must support each past working-copy movement, not just the net total.
 let prior=request.openingQty;const records=(store[HISTORICAL_STOCK_MOVEMENTS]??[]).filter(r=>r.historicalTestStock===true&&same(r,request)).slice().reverse();
 for(const r of records){prior=roundQty(prior+num(r.delta));if(prior<-.000001)return "The opening quantity would make an earlier test stock movement negative.";}
 return "";
}
export function applyHistoricalStockOpening(store:Store,request:StockOpeningRequest,by:string,at:string):Store{
 if(historicalStockOpeningProblem(store,request))return store;
 const existing=(store[HISTORICAL_STOCK_OPENINGS]??[]).find(r=>r.historicalTestStock===true&&same(r,request));
 if(existing?.lastOperationId===request.id||existing?.openingQty===request.openingQty)return store;
 const candidate=matchingCandidate(store,request)!;
 const saved:Row={...existing,id:existing?.id??request.id,firmId:candidate.firmId,sourceFirm:candidate.sourceFirm,product:candidate.product,batch:candidate.batch,unit:candidate.unit,openingQty:request.openingQty,version:request.version+1,reason:clean(request.reason),lastOperationId:request.id,historicalTestStock:true,
  history:[...(Array.isArray(existing?.history)?existing.history:[]),{at,by,what:existing?"Test stock opening corrected":"Test stock opening entered",details:[`Opening quantity: ${existing?existing.openingQty:"Not recorded"} → ${request.openingQty}`,`Reason: ${clean(request.reason)}`]}]};
 return {...store,[HISTORICAL_STOCK_OPENINGS]:[saved,...(store[HISTORICAL_STOCK_OPENINGS]??[]).filter(r=>r!==existing)]};
}
export type HistoricalStockAdjustmentRequest=HistoricalStockKey&{id:string;reason:string;expectedBalance:number;newBalance:number};
export function historicalStockAdjustmentProblem(store:Store,request:HistoricalStockAdjustmentRequest){
 if(!request||!clean(request.id)||!clean(request.reason)||clean(request.reason).length>240||!validQty(request.newBalance)||request.newBalance<0)return "Enter a valid nonnegative adjusted quantity and a reason.";
 const candidate=matchingCandidate(store,request);
 if(!candidate||candidate.balance===null)return "Enter working stock opening before adjusting stock.";
 if(request.expectedBalance!==candidate.balance)return "The working stock quantity changed. Reopen the item.";
 if(request.newBalance===candidate.balance)return "Enter a different working stock quantity.";
 return "";
}
export function applyHistoricalStockAdjustment(store:Store,request:HistoricalStockAdjustmentRequest,by:string,at:string):Store{
 if(historicalStockAdjustmentProblem(store,request))return store;
 const candidate=matchingCandidate(store,request)!;
 return applyHistoricalStockMovement(store,{id:"stock-adjustment:"+request.id,sourceImport:true,firmId:candidate.firmId,sourceFirm:candidate.sourceFirm},request.id,"Test stock adjustment",[{line:candidate,delta:roundQty(request.newBalance-candidate.balance!)}],by,at,request.reason);
}
