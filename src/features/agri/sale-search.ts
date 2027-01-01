import {shopFarmerIdValue} from "./shop-farmer-id.ts";
import type { Row } from './types';

const clean = (value: unknown) => String(value ?? '').normalize('NFKC').toLowerCase().trim();
const compact = (value: unknown) => clean(value).replace(/[^\p{L}\p{N}]/gu, '');
/** Match every word across the relevant displayed business fields. Formatting of phone, GSTIN or invoice numbers is immaterial. */
export function saleSearchMatches(query: string, values: unknown[]): boolean {
  const terms = clean(query).split(/\s+/).filter(Boolean);
  const strings = values.map(clean).filter(Boolean);
  const merged = strings.map(compact);
  return terms.every(term => strings.some(v => v.includes(term)) || (compact(term).length > 0 && merged.some(v => v.includes(compact(term)))));
}
function localPhone(value:unknown):string {const digits=String(value??'').replace(/\D/g,'');return digits.length===12&&digits.startsWith('91')?digits.slice(2):digits.length===14&&digits.startsWith('0091')?digits.slice(4):digits.length===11&&digits.startsWith('0')?digits.slice(1):digits;}
export function farmerSearchMatches(query:string,row:Row):boolean {const fields=[shopFarmerIdValue(row.shopFarmerId),row.name,row.phone,row.mobile,row.village,row.mandal,row.taluka,row.district,row.state,row.type,row.crops,row.crop,row.gstin,row.code,row.customerCode];if(saleSearchMatches(query,fields))return true;const needle=query.trim();if(/^[+\d().\s-]+$/.test(needle)){const local=localPhone(needle);if(local.length===10&&[row.phone,row.mobile].some(v=>localPhone(v)===local))return true;}return false;}
export const productSearchMatches=(query:string,row:Row,additional:unknown[]=[])=>saleSearchMatches(query,[row.name,row.brand,row.company,row.manufacturer,row.technical,row.npk,row.crop,row.hsn,row.barcode,row.category,row.code,row.packSize,row.unit,...additional]);
export const invoiceSearchMatches=(query:string,row:Row)=>saleSearchMatches(query,[row.no,row.customer,row.billTo,row.phone,row.date,row.saleType,row.status]);
export function saleGlobalSearch(query:string,products:readonly Row[],farmers:readonly Row[],invoices:readonly Row[],batches:readonly Row[],limit=6){const needle=query.trim();if(!needle)return {products:[] as Row[],farmers:[] as Row[],invoices:[] as Row[]};const batchIndex=new Map<string,unknown[]>();for(const b of batches){const key=String(b.product??'');if(!key)continue;const fields=batchIndex.get(key)??[];fields.push(b.batchNo,b.lotNo,b.lot,b.expiryDate,b.mfgDate,b.rack,b.barcode,b.company,b.brand);batchIndex.set(key,fields);}const top=(rows:readonly Row[],match:(row:Row)=>boolean):Row[]=>{const result:Row[]=[];for(const row of rows){if(match(row))result.push(row);if(result.length>=limit)break;}return result;};return {products:top(products,row=>productSearchMatches(needle,row,batchIndex.get(String(row.name??'')))),farmers:top(farmers,row=>String(row.name??'')!=='Walk-in customer'&&farmerSearchMatches(needle,row)),invoices:top(invoices,row=>invoiceSearchMatches(needle,row))};}
/** One category mapping for cards, filters, and invoice allocation. */
export function saleProductCategory(value: unknown): "Fertilizer" | "Pesticide" | "Seed" | "Other" {
  const kind = String(value ?? "").trim().toLowerCase();
  if (["f", "fertilizer", "fertilizers", "fertiliser", "fertilisers"].includes(kind)) return "Fertilizer";
  if (["p", "pesticide", "pesticides"].includes(kind)) return "Pesticide";
  if (["s", "seed", "seeds"].includes(kind)) return "Seed";
  return "Other";
}
export const farmerInitials = (name: string) => name.trim().split(/\s+/).filter(Boolean).slice(0, 2).map(word => word.charAt(0)).join('').toUpperCase() || 'F';

export function counterSeasonBase(iso: string): string {
  const d = new Date(`${iso}T00:00:00`);
  const m = d.getMonth()+1, year=d.getFullYear();
  const yy=(y:number)=>String(y%100).padStart(2,'0');
  if(m>=11) return `RAB-${yy(year)}-${yy(year+1)}`;
  if(m<=3) return `RAB-${yy(year-1)}-${yy(year)}`;
  return `${m>=6&&m<=10?'KHA':'SUM'}-${yy(year)}`;
}
const validSeason = (value: string) => /^(?:RAB-\d{2}-\d{2}|(?:KHA|SUM)-\d{2})$/.test(value);
export function counterSeasonLabel(series: string): string {
  const [kind,start,end]=series.split('-');
  const full=start && /^\d{2}$/.test(start) ? `20${start}` : start||'';
  return kind==='RAB'?`Rabi ${full}–${end}`:kind==='KHA'?`Kharif ${full}`:kind==='SUM'?`Summer ${full}`:series;
}
export function effectiveCounterSeason(iso: string, selected?: string): string {
  return selected&&validSeason(selected)?selected:counterSeasonBase(iso);
}
export function counterSeasonOptions(iso: string, selected?: string) {
  const current=counterSeasonBase(iso), year=Number(iso.slice(0,4));
  const yy=(y:number)=>String(y%100).padStart(2,'0');
  const choices=new Set([current, `RAB-${yy(year)}-${yy(year+1)}`, `KHA-${yy(year)}`, `SUM-${yy(year)}`, `RAB-${yy(year-1)}-${yy(year)}`, `KHA-${yy(year-1)}`, `SUM-${yy(year-1)}`]);
  if(selected&&validSeason(selected))choices.add(selected);
  return [{value:'auto',label:`Automatic · ${counterSeasonLabel(current)}`}, ...[...choices].map(value=>({value,label:counterSeasonLabel(value),description:value}))];
}
/** Opening high-water marks supplied for the existing demo shop's Rabi 2026–27
 * series. These are sequence settings, not invoices or financial transactions.
 * Other firms and seasons have no opening marks and begin at 0001.
 */
export const DEMO_COUNTER_OPENINGS: readonly Row[] = [
  {id:"opening-rab2627-f",firmId:"main",no:"RAB-26-27-F-0058"},
  {id:"opening-rab2627-p",firmId:"main",no:"RAB-26-27-P-0046"},
  {id:"opening-rab2627-s",firmId:"main",no:"RAB-26-27-S-0010"},
];
/** Allocate only within the selected shop's exact season/category series.
 * Opening marks, saved and cancelled invoices, and reserved deleted numbers
 * are consumed independently. Legacy short numbers count in their bill's season.
 */
const invoiceNumberCache=new WeakMap<readonly Row[],Map<string,string>>();
export function nextCounterInvoiceNumber(rows: readonly Row[], season: string, category: string): string {
  const code = category.toUpperCase();
  const canonical = season.toUpperCase();
  const prefix = `${code.length > 1 ? canonical.replace(/-/g, '') : canonical}-${code}`;
  const key=canonical+"|"+code;let cached=Object.isFrozen(rows)?invoiceNumberCache.get(rows):undefined;if(!cached&&Object.isFrozen(rows)){cached=new Map();invoiceNumberCache.set(rows,cached)}const hit=cached?.get(key);if(hit!==undefined)return hit;
  // Accept historical dashed/compact forms, but require the complete category
  // code: F cannot consume FP/FPS, nor can another season consume this one.
  const seasonPattern = canonical.split('-').join('-?');
  const full = new RegExp(`^${seasonPattern}-?${code}-?(\\d+)$`);
  const short = new RegExp(`^${code}-(\\d+)$`);
  let highest = 0;
  for (const row of rows) {
    const value = String(row.no ?? '').trim().toUpperCase();
    const rowDate = String(row.date ?? '');
    const match = full.exec(value) ?? (
      (!/^\d{4}-\d{2}-\d{2}$/.test(rowDate) || counterSeasonBase(rowDate) === canonical)
        ? short.exec(value) : null
    );
    if (match) {
      const number = Number(match[1]);
      if (Number.isSafeInteger(number)) highest = Math.max(highest, number);
    }
  }
  const number=`${prefix}-${String(highest + 1).padStart(4, '0')}`;cached?.set(key,number);return number;
}
/** Popup stays on screen even when the operator scrolls or uses a narrow phone. */
export function farmerPopupPlacement(rect: Pick<DOMRect,'left'|'top'|'bottom'|'width'>, viewportWidth: number, viewportHeight: number) {
  const pad=12, gap=6, width=Math.max(0,Math.min(405,viewportWidth-2*pad));
  const left=Math.max(pad,Math.min(rect.left,viewportWidth-width-pad));
  const below=viewportHeight-rect.bottom-gap-pad, above=rect.top-gap-pad;
  const flip=below<270&&above>below;
  const maxHeight=Math.max(0,Math.min(344,Math.max(0,flip?above:below),viewportHeight-2*pad));
  const top=Math.max(pad,Math.min(flip?rect.top-gap-maxHeight:rect.bottom+gap, viewportHeight-pad-maxHeight));
  return {left,top,width,maxHeight};
}
