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
