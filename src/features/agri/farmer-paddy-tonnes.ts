import type { Row, Store } from "./types";
import { text } from "./format";
import { isValidLedgerDate } from "./farmer-ledger-analytics";

export type PaddyPurchaseEvent={
  id:string;
  recordId:string;
  no:string;
  reference:string;
  customerId:string;
  firmId:string;
  sourceFirm:string;
  date:string;
  kg:number;
  source:"intake"|"legacy";
};
export type PaddyPurchaseScope={workspace:"old"|"new";bulkTest?:boolean;firmId?:string;sourceFirm?:string};
const firmOf=(row:Row)=>text(row.firmId)||"main";
const normalizeName=(v:unknown)=>text(v).trim().replace(/\s+/g," ").toLowerCase();
const ref=(v:unknown)=>text(v).trim().replace(/\s+/g,"").toUpperCase();
const paddy=(v:unknown)=>text(v).trim().toLowerCase()==="paddy";
const cropMode=(r:Row)=>r.mode==="Paddy settlement"||r.mode==="Crop settlement";
const active=(r:Row)=>!["cancelled","canceled","reversed","void","draft","deleted"].includes(text(r.status).trim().toLowerCase());
const scopeKey=(firm:string,value:string)=>JSON.stringify([firm,value]);

// All net crop weights are saved in kg to three decimal places. Accumulate
// integer grams rather than rounding every lot to tonnes.
const grams=(value:unknown):number|null=>{
  if(typeof value!=="number"||!Number.isFinite(value)||value<=0||value>1_000_000)return null;
  const n=Math.round(value*1000);
  return Number.isSafeInteger(n)&&Math.abs(value*1000-n)<.00001?n:null;
};
const legacyGrams=(purchase:Record<string,unknown>):number|null=>{
  const q=purchase.quantity;
  if(typeof q!=="number"||!Number.isFinite(q)||q<=0)return null;
  const factor=purchase.unit==="kg"?1:purchase.unit==="quintal"?100:0;
  if(!factor)return null;
  const stated=grams(q*factor);
  if(stated===null)return null;
  if(purchase.details!==undefined&&purchase.details!==null){
    const d=purchase.details as Record<string,unknown>;
    const weighed=grams(d.netKg);
    // The original net weighment must agree with the saved quantity/unit; never
    // repair a conflicting historical value by choosing the larger one.
    return weighed===stated?weighed:null;
  }
  // The legacy standalone receipt explicitly saved measured quantity and unit.
  // No bag-size default, mill receipt or financial amount may create weight.
  return stated;
};
const intakeOf=(row:Row)=>row.cropIntake as {slip?:unknown;lots?:{crop?:unknown;details?:{netKg?:unknown}}[]}|undefined;
const receiptOf=(row:Row)=>row.paddySettlement as Record<string,unknown>|undefined;
const sourceOf=(r:Row)=>text(r.sourceFirm||r.historicalSourceFirm).trim();
const consistentSource=(r:Row)=>!r.sourceFirm||!r.historicalSourceFirm||text(r.sourceFirm)===text(r.historicalSourceFirm);
// Workspace is the selected independent copy, not the data representation.
// Both Old Data and copied New Data can contain imported historicalTest rows.
const importedScope=(scope:PaddyPurchaseScope)=>scope.bulkTest??scope.workspace==="old";
const matchesScope=(r:Row,scope:PaddyPurchaseScope)=>importedScope(scope)?r.historicalTest===true:r.historicalTest!==true&&r.sourceImport!==true;
const farmerMatchesWorkspace=(r:Row,scope:PaddyPurchaseScope)=>importedScope(scope)?r.sourceImport===true:r.sourceImport!==true&&r.historicalTest!==true;
const addCount=(map:Map<string,number>,key:string)=>map.set(key,(map.get(key)??0)+1);

/** Actual paddy bought from farmers. The intake voucher is the authoritative
 * source; linked settlement receipts and all mill movements are never counted.
 * Legacy standalone receipts require an explicit paddy crop, uniquely
 * attributable farmer/slip and reliable measured quantity. */
export function paddyPurchaseEvents(store:Store,scope:PaddyPurchaseScope):PaddyPurchaseEvent[]{
  const farmers=(store.customers??[]).filter(r=>farmerMatchesWorkspace(r,scope)&&(!scope.firmId||firmOf(r)===scope.firmId)&&normalizeName(r.name)!=="walk-in customer");
  const byId=new Map<string,Row[]>(),byName=new Map<string,Row[]>();
  for(const f of farmers){
    const k=scopeKey(firmOf(f),f.id),n=scopeKey(firmOf(f),normalizeName(f.name));
    byId.set(k,[...(byId.get(k)??[]),f]);byName.set(n,[...(byName.get(n)??[]),f]);
  }
  const lookupId=(r:Row,id:string)=>{
    if(!id)return undefined;
    const matches=byId.get(scopeKey(firmOf(r),id));
    return matches?.length===1?matches[0]:undefined;
  };
  const lookupReceiptFarmer=(r:Row)=>{
    const id=text(importedScope(scope)?r.historicalCustomerId:r.customerId);
    if(importedScope(scope))return lookupId(r,id);
    if(id)return lookupId(r,id);
    const matches=byName.get(scopeKey(firmOf(r),normalizeName(r.customer)));
    // Older combined receipts use party names, not ids. An exact saved name
    // may be resolved only when it identifies exactly one farmer in this firm.
    return matches?.length===1&&text(matches[0].name)===text(r.customer)?matches[0]:undefined;
  };
  const sameFirm=(r:Row)=>!scope.firmId||firmOf(r)===scope.firmId;
  const sourceAllowed=(r:Row)=>(!importedScope(scope)||!!sourceOf(r))&&consistentSource(r)&&(!scope.sourceFirm||sourceOf(r)===scope.sourceFirm);
  const intakes=(store["crop-intakes"]??[]).filter(r=>matchesScope(r,scope)&&sameFirm(r));
  const intakeSlipOwners=new Map<string,Set<string>>(),intakeByIdentity=new Map<string,Row[]>();
  // Include reversed/cancelled intake slips in the reservation set. A legacy
  // receipt must not resurrect that physical purchase.
  for(const r of intakes){
    const key=scopeKey(firmOf(r),r.id);
    intakeByIdentity.set(key,[...(intakeByIdentity.get(key)??[]),r]);
    const slip=ref(intakeOf(r)?.slip);
    if(slip){const s=scopeKey(firmOf(r),slip),ids=intakeSlipOwners.get(s)??new Set<string>();ids.add(r.id);intakeSlipOwners.set(s,ids);}
  }
  const events:PaddyPurchaseEvent[]=[];
  const add=(r:Row,f:Row,n:number,source:PaddyPurchaseEvent["source"])=>{
    if(n<=0||!Number.isSafeInteger(n)||!isValidLedgerDate(r.date))return;
    events.push({id:source+":"+r.id,recordId:r.id,no:text(r.no),reference:text(source==="intake"?intakeOf(r)?.slip:receiptOf(r)?.slip),customerId:f.id,firmId:firmOf(r),sourceFirm:sourceOf(r),date:r.date,kg:n/1000,source});
  };
  const distinctIntake=(rows:Row[])=>{
    // Identical copies of the same intake id can be collapsed. Conflicting
    // copies, an active and reversed copy, or a reused slip are ambiguous.
    const sig=(r:Row)=>JSON.stringify([r.status,r.customerId,r.historicalCustomerId,r.date,sourceOf(r),intakeOf(r)]);
    return rows.every(r=>sig(r)===sig(rows[0]))?rows[0]:undefined;
  };
  for(const rows of intakeByIdentity.values()){
    const r=distinctIntake(rows);
    if(!r||!r.id||text(r.status).trim().toLowerCase()!=="active"||!sourceAllowed(r))continue;
    const f=lookupId(r,text(r.customerId));
    if(!f||(importedScope(scope)&&text(r.historicalCustomerId)!==f.id))continue;
    const intake=intakeOf(r),slip=ref(intake?.slip);
    if(!intake||!Array.isArray(intake.lots)||(slip&&(intakeSlipOwners.get(scopeKey(firmOf(r),slip))?.size??0)!==1))continue;
    const total=intake.lots.reduce((n,l)=>n+(l&&paddy(l.crop)?grams(l.details?.netKg)??0:0),0);
    // No valuation requirement: weight was received even before rate agreement.
    add(r,f,total,"intake");
  }

  const receipts=(store.receipts??[]).filter(r=>matchesScope(r,scope)&&sameFirm(r));
  const archived=(store["receipt-reversals"]??[]).filter(r=>matchesScope(r,scope)&&sameFirm(r));
  const reversedIds=new Set(archived.map(r=>scopeKey(firmOf(r),r.id)));
  const legacyOwners=new Map<string,Set<string>>(),receiptCounts=new Map<string,number>();
  const linkedSlipKeys=new Set<string>();
  for(const r of [...receipts,...archived]){
    const slip=ref(receiptOf(r)?.slip);if(r.cropIntakeId&&slip)linkedSlipKeys.add(scopeKey(firmOf(r),slip));
  }
  // A slip or reference reused by another standalone receipt is unverified,
  // even if one of those rows was reversed. Linked receipts never participate.
  for(const r of [...receipts,...archived]){
    if(!cropMode(r)||r.cropIntakeId)continue;
    const k=scopeKey(firmOf(r),r.id);
    addCount(receiptCounts,k);
    for(const v of new Set([ref(receiptOf(r)?.slip),ref(r.reference)].filter(Boolean))){
      const s=scopeKey(firmOf(r),v),ids=legacyOwners.get(s)??new Set<string>();ids.add(r.id);legacyOwners.set(s,ids);
    }
  }
  // Mill receipts normally live only under shipments; defensively reject any
  // receipt id also stored there, even if a corrupted copy claims Crop mode.
  const millIds=new Set<string>();
  for(const r of store["crop-shipments"]??[]){
    if(!matchesScope(r,scope)||!sameFirm(r))continue;
    const p=r.cropShipment as {receipts?:{id?:string}[]}|undefined;
    for(const x of Array.isArray(p?.receipts)?p.receipts:[])if(x?.id)millIds.add(scopeKey(firmOf(r),x.id));
  }
  for(const r of receipts){
    const key=scopeKey(firmOf(r),r.id),purchase=receiptOf(r);
    if(!r.id||!cropMode(r)||r.cropIntakeId||r.cropShipmentId||r.shipmentId||r.millReceiptId||millIds.has(key)||!active(r)||r.sourceImport===true||!sourceAllowed(r)||reversedIds.has(key)||(receiptCounts.get(key)??0)!==1||!purchase)continue;
    if(!(paddy(purchase.crop)||r.mode==="Paddy settlement"&&!text(purchase.crop).trim()))continue;
    const slip=ref(purchase.slip),reference=ref(r.reference),slipKey=scopeKey(firmOf(r),slip);
    if(!slip||slip!==reference||intakeSlipOwners.has(slipKey)||linkedSlipKeys.has(slipKey)||(legacyOwners.get(slipKey)?.size??0)!==1)continue;
    // Standalone combined receipts were actually posted for a positive crop
    // value. A mere financial or unverified historical row cannot create kg.
    if(typeof purchase.offset!=="number"||!Number.isFinite(purchase.offset)||purchase.offset<0||purchase.offset!==r.amount||
      typeof purchase.payout!=="number"||!Number.isFinite(purchase.payout)||purchase.payout<0||
      typeof purchase.rate!=="number"||!Number.isFinite(purchase.rate)||purchase.rate<=0)continue;
    const f=lookupReceiptFarmer(r),n=legacyGrams(purchase);
    if(f&&n!==null)add(r,f,n,"legacy");
  }
  return events.sort((a,b)=>a.date.localeCompare(b.date)||a.id.localeCompare(b.id));
}

export function paddyKgByFarmer(events:readonly PaddyPurchaseEvent[]):Map<string,number>{
  const gramsByFarmer=new Map<string,number>();
  for(const e of events)gramsByFarmer.set(e.customerId,(gramsByFarmer.get(e.customerId)??0)+Math.round(e.kg*1000));
  return new Map([...gramsByFarmer].map(([id,n])=>[id,n/1000]));
}
export const paddyTonnesLabel=(kg:number)=>kg>0?(kg/1000).toLocaleString("en-IN",{maximumFractionDigits:6})+" t":"—";
export const paddyWeightTitle=(kg:number)=>kg>0?`${kg.toLocaleString("en-IN",{maximumFractionDigits:3})} kg verified paddy purchase weight`:"No verified paddy purchase weight recorded";
