import type { Row } from './types';

export const SALE_GRID_FIELDS = [
 ['category','Item Category'],['code','Item Code'],['description','Description'],['cases','Cases'],
 ['batch','Batch No.'],['lot','Lot No.'],['expiry','Exp. Date'],['mfg','Mfg. Date'],
 ['brand','Company / Brand'],['unit','Unit'],['discount','Dis %'],['tax','Tax'],
 ['packSize','Pack Size'],['hsn','HSN'],['stock','Stock'],['purchaseRate','Purchase Rate'],
] as const;
export type SaleGridKey = typeof SALE_GRID_FIELDS[number][0];
export type SaleGridFields = Partial<Record<SaleGridKey,boolean>>;
export const standardSaleGridFields = (): SaleGridFields => ({batch:true,brand:true,discount:true,packSize:true});
export function normalizedSaleGridFields(value: unknown): SaleGridFields {
 const result=standardSaleGridFields();
 if (value && typeof value === 'object') for(const [key] of SALE_GRID_FIELDS){const v=(value as Record<string,unknown>)[key];if(typeof v==='boolean')result[key]=v;}
 return result;
}
const qty=(n:unknown)=>Math.max(0,Number(n)||0);
interface QtyLine {product:string;batch?:string;qty:number}
export function remainingSaleStock(stock: unknown, product: string, draft: QtyLine[], original: QtyLine[] = [], batch?:string): number {
 const sum=(list:QtyLine[])=>list.filter(item=>item.product===product&&(batch===undefined||item.batch===batch)).reduce((s,item)=>s+qty(item.qty),0);
 return Math.max(0,Math.round((qty(stock)+sum(original)-sum(draft))*1e6)/1e6);
}
/** Compare aggregate draft demand per known batch, allowing original quantities when editing a posted sale. */
export function saleBatchStockProblem(batches: Row[], draft: QtyLine[], original: QtyLine[] = []): string {
 const checked=new Set<string>();
 for(const line of draft) {
  if(!line.batch)continue;
  const key=JSON.stringify([line.product,line.batch]);if(checked.has(key))continue;checked.add(key);
  const matches=batches.filter(b=>b.product===line.product&&b.batchNo===line.batch);
  if(!matches.length){
   // Products without batch master data and unchanged historical lines can still be handled manually.
   if(batches.some(b=>b.product===line.product)&&!original.some(i=>i.product===line.product&&i.batch===line.batch))return `Batch ${line.batch} is not registered for ${line.product}. Select a valid batch.`;
   continue;
  }
  const available=remainingSaleStock(matches.reduce((sum,b)=>sum+qty(b.qty),0),line.product,[],original,line.batch);
  const total=draft.filter(i=>i.product===line.product&&i.batch===line.batch).reduce((sum,i)=>sum+qty(i.qty),0);
  if(total>available+1e-6)return `Only ${available} in batch ${line.batch} for ${line.product}. Reduce the quantity.`;
 }
 return '';
}
export function lowStockAfterDraft(products: Row[], draft: QtyLine[], original: QtyLine[] = []) {
 const used=new Set(draft.map(line=>line.product));
 return products.filter(p=>used.has(String(p.name))&&qty(p.reorder)>0).map(p=>({name:String(p.name),remaining:remainingSaleStock(p.stock,String(p.name),draft,original),reorder:qty(p.reorder),unit:String(p.unit||'units')})).filter(p=>p.remaining<=p.reorder);
}

/** Separate F/P/S on ordinary counter sales. A legacy shop setting only controls
 * optional G-Invoice consolidation. Opening a saved invoice never repartitions it. */
export function categoryInvoiceGroups<T>(items: readonly T[], categoryOf:(item:T)=>string, separate:boolean, editing:boolean) {
 const present = ["Fertilizer","Pesticide","Seed"].filter(kind=>items.some(item=>categoryOf(item)===kind));
 if(!items.length)return {present,groups:[] as {kind:string,items:T[]}[]};
 const kinds=editing||!separate?[present[0]??"Fertilizer"]:(present.length?present:["Fertilizer"]);
 return {present,groups:kinds.map((kind,index)=>({kind,items:editing||!separate?[...items]:items.filter(item=>categoryOf(item)===kind||(categoryOf(item)==="Other"&&index===0))}))};
}
export const separateCounterSaleInvoices=(isGInvoice:boolean,shopSplit:unknown)=>!isGInvoice||shopSplit!==false;
const cents=(amount:number)=>Math.max(0,Math.round((Number.isFinite(amount)?amount:0)*100));
/** Allocate the exact amount in paise without losing or duplicating a cent. */
export function allocateCategoryAmount(amount:number, weights:readonly number[]):number[]{
 if(!weights.length)return [];
 const total=cents(amount), safe=weights.map(w=>Math.max(0,Number.isFinite(w)?w:0)), sum=safe.reduce((a,b)=>a+b,0);
 if(sum===0)return safe.map((_,i)=>i===0?total/100:0);
 const shares=safe.map(w=>total*w/sum), result=shares.map(Math.floor);
 let remainder=total-result.reduce((a,b)=>a+b,0);
 const order=shares.map((n,i)=>({i,remainder:n-result[i]})).sort((a,b)=>b.remainder-a.remainder||a.i-b.i);
 for(const entry of order){if(remainder<=0)break;result[entry.i]++;remainder--;}
 return result.map(n=>n/100);
}
/** Apply one actual tender across each generated invoice, not the full tender
 * repeated on each bill. Rolling prior balance includes earlier posted dues. */
export function allocateCategoryPayments(totals:readonly number[], received:number, cash:number|null, upi:number|null, previous:number) {
 let left=Math.min(cents(received),totals.reduce((n,value)=>n+cents(value),0)), cashLeft=cash===null?0:cents(cash), upiLeft=upi===null?0:cents(upi), prior=Math.round((Number.isFinite(previous)?previous:0)*100);
 const mixed=cash!==null||upi!==null;
 // If cash plus UPI exceeds the invoice, the change is taken from physical cash,
 // never silently deducted from an already-received UPI payment.
 if(mixed){upiLeft=Math.min(upiLeft,left);cashLeft=Math.min(cashLeft,Math.max(0,left-upiLeft));}
 return totals.map(amount=>{
  const total=cents(amount);
  let paid=Math.min(total,left);
  const partCash=mixed?Math.min(paid,cashLeft):0;
  const partUpi=mixed?Math.min(paid-partCash,upiLeft):0;
  if(mixed)paid=partCash+partUpi;
  cashLeft-=partCash;upiLeft-=partUpi;left-=paid;
  const advanceApplied=Math.min(Math.max(0,-prior),total-paid);
  const credit=total-paid-advanceApplied;
  const result={paid:paid/100,advanceApplied:advanceApplied/100,credit:credit/100,previousBalance:prior/100,payments:mixed?{cash:partCash/100,upi:partUpi/100,credit:credit/100}:undefined};
  prior+=total-paid;
  return result;
 });
}

/** Only a valid Indian mobile can be used for a one-click WhatsApp chat.
 * A formatted number is not proof the contact is registered with WhatsApp. */
export function billingWhatsAppNumber(value:unknown):{digits:string;display:string}|null{
 const raw=String(value??'').trim();
 if(!raw||!/^\+?[\d\s().-]+$/.test(raw))return null;
 let digits=raw.replace(/\D/g,'');
 if(/^91[6-9]\d{9}$/.test(digits))digits=digits.slice(2);
 else if(/^0[6-9]\d{9}$/.test(digits))digits=digits.slice(1);
 if(!/^[6-9]\d{9}$/.test(digits))return null;
 return {digits:'91'+digits,display:`+91 ${digits.slice(0,5)} ${digits.slice(5)}`};
}
export function farmerCreditProfile(row:Row|undefined, currentDue=0){
 const limit=Number(row?.creditLimit), balance=Number(row?.balance), days=Number(row?.creditDays);
 const validLimit=Number.isFinite(limit)&&limit>0;
 const knownBalance=row?.balance!==null&&row?.balance!==undefined&&String(row.balance).trim()!==''&&Number.isFinite(balance);
 const used=knownBalance?Math.max(0,balance):null;
 const available=validLimit&&used!==null?Math.max(0,Math.round((limit-used)*100)/100):null;
 const after=available!==null?Math.max(0,Math.round((limit-(used??0)-Math.max(0,currentDue))*100)/100):null;
 return {limit:validLimit?limit:null,used,available,after,days:Number.isFinite(days)&&days>0?days:null,percent:validLimit&&used!==null?Math.min(100,Math.round(100*used/limit)):null};
}

/** Only eligible, unexpired registered batches contribute to sellable quantity.
 * When the product has no batch master records, the product stock is the limit. */
export function sellableSaleQuantity(productRemaining:number, eligibleBatchQuantities:readonly number[], hasBatchRecords:boolean):number{
 const stock=Math.max(0,Number(productRemaining)||0);
 if(!hasBatchRecords)return stock;
 return Math.round(Math.min(stock,eligibleBatchQuantities.reduce((s,v)=>s+Math.max(0,Number(v)||0),0))*1e6)/1e6;
}
export function draftSaleLineAmounts(item:{qty:number;price:number;discount?:number}){
 const gross=Math.max(0,Number(item.qty)||0)*Math.max(0,Number(item.price)||0);
 const percent=Math.min(100,Math.max(0,Number(item.discount)||0));
 return {gross:Math.round(gross*100)/100,net:Math.round(gross*(1-percent/100)*100)/100,percent};
}

/** Save-time validation: input min/max attributes alone don't protect a draft. */
export function saleLineValueProblem(lines:readonly {product:string;price:number;discount?:number}[],billDiscount:number,discountType:string,gross:number){
 for(const line of lines){
  if(!Number.isFinite(line.price)||line.price<0)return `Enter a non-negative price for ${line.product}.`;
  const discount=line.discount??0;
  if(!Number.isFinite(discount)||discount<0||discount>100)return `Enter a discount from 0% to 100% for ${line.product}.`;
 }
 if(!Number.isFinite(billDiscount)||billDiscount<0)return "Enter a non-negative bill discount.";
 if(discountType==="%"&&billDiscount>100)return "Bill discount cannot exceed 100%.";
 if(discountType!=="%"&&billDiscount>Math.max(0,gross)+.005)return "Bill discount cannot exceed the bill subtotal.";
 return "";
}
/** Digital tender cannot be silently reduced or returned as cash. */
export function digitalTenderProblem(total:number,mode:string,tendered:number,splitUpi:number|null){
 if(splitUpi!==null&&cents(splitUpi)>cents(total))return "UPI amount exceeds the invoice total. Reduce the UPI amount or record a separate advance.";
 if(splitUpi===null&&mode!=="Cash"&&mode!=="Credit"&&cents(tendered)>cents(total))return `The ${mode} amount exceeds the invoice total. Reduce the amount or record a separate advance.`;
 return "";
}
/** Financial drafts cannot orphan items or ledger entries after the master is changed. */
export function saleMasterProblem(products:Row[],customers:Row[],customer:string,lines:readonly {product:string}[]){
 if(customer!=="Walk-in customer"&&!customers.some(row=>row.name===customer))return "Selected farmer is no longer available. Select an existing farmer.";
 const invalid=lines.find(line=>!products.some(row=>row.name===line.product&&row.status!=="Stopped"));
 return invalid?`Product ${invalid.product} is unavailable or stopped. Remove it from the draft.`:"";
}
/** Batch master expiry and batch MRP are authoritative, not editable invoice text. */
export function saleBatchSafetyProblem(batches:Row[],draft:readonly {product:string;batch?:string;qty:number;price:number}[],original:readonly QtyLine[]=[],today:string){
 const checked=new Set<string>();
 for(const line of draft){
   if(!line.batch)continue;
   const matches=batches.filter(row=>row.product===line.product&&row.batchNo===line.batch);
   const inMaster=batches.some(row=>row.product===line.product);
   const oldQty=original.filter(i=>i.product===line.product&&i.batch===line.batch).reduce((sum,i)=>sum+qty(i.qty),0);
   const demand=draft.filter(i=>i.product===line.product&&i.batch===line.batch).reduce((sum,i)=>sum+qty(i.qty),0);
   if(inMaster&&!matches.length&&demand>oldQty+1e-6)return `Batch ${line.batch} is not registered for ${line.product}. Select a valid batch.`;
   const key=JSON.stringify([line.product,line.batch]);
   if(!checked.has(key)){
     checked.add(key);
     if(demand>oldQty+1e-6&&matches.some(row=>{const expiry=String(row.expiryDate??"").slice(0,10);return /^\d{4}-\d{2}-\d{2}$/.test(expiry)&&expiry<today;}))return `Batch ${line.batch} for ${line.product} is expired in the batch master. Select an unexpired batch.`;
   }
   const mrps=matches.map(row=>Number(row.mrp)).filter(value=>Number.isFinite(value)&&value>0);
   if(mrps.length&&line.price>Math.min(...mrps)+.005)return `Price for ${line.product} exceeds batch ${line.batch} MRP of ₹ ${Math.min(...mrps)}.`;
 }
 return "";
}
export function saleGstinValid(value:unknown):boolean{
 return /^\d{2}[A-Z]{5}\d{4}[A-Z][A-Z0-9]Z[A-Z0-9]$/i.test(String(value??"").trim());
}

/** Optional explicit interest is charged against the amount after bill discount. */
export function saleInterestProblem(kind: string | undefined, value: number): string {
  if (!kind || kind === "NONE") return "";
  if (kind !== "%" && kind !== "₹") return "Choose a valid interest type.";
  if (!Number.isFinite(value) || value < 0) return "Enter a non-negative interest amount.";
  if (kind === "%" && value > 100) return "Interest percentage must be between 0% and 100%.";
  return "";
}
export function saleInterestAmount(net: number, kind: string | undefined, value: number): number {
  if (!kind || kind === "NONE" || saleInterestProblem(kind,value)) return 0;
  return Math.round((kind === "%" ? Math.max(0,net)*value/100 : value)*100)/100;
}
/** An asynchronous attachment may only modify a draft that still exists. */
export function patchSaleDraftAttachment<T extends {id:string;imageName?:string;imageData?:string}>(
  current: T[], id: string, attachment: {imageName:string;imageData:string},
): T[] | null {
  if (!current.some(b=>b.id===id)) return null;
  return current.map(b=>b.id===id?{...b,...attachment}:b);
}

/** A new bill dated today follows IST until explicitly overridden. An edit or
 * historical bill always keeps its selected / recorded time. */
export function saleBillUsesLiveTime(bill:{date:string;timeManuallySelected?:boolean;editingInvoiceId?:string},today:string):boolean {
  return bill.date===today&&!bill.timeManuallySelected&&!bill.editingInvoiceId;
}
export function effectiveSaleBillTime(bill:{date:string;time?:string;timeManuallySelected?:boolean;editingInvoiceId?:string},today:string,nowIst:string):string {
  return saleBillUsesLiveTime(bill,today)?nowIst:(bill.time||nowIst);
}

/** A saved invoice already forms part of the recorded farmer balance. Do not charge it twice during edit. */
export function editedBillAccountBefore(current:number,originalDue:number,sameFarmer:boolean):number{return Math.round((current-(sameFarmer?Math.max(0,originalDue):0))*100)/100;}
export function creditOverrideNeeded(recorded:number,projected:number,limit:number,newDue:number,editSameFarmer:boolean):boolean{return newDue>0&&limit>0&&projected>limit+.005&&(!editSameFarmer||projected>recorded+.005);}
