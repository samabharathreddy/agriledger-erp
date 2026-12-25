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
export const farmerSearchMatches = (query: string, row: Row) => saleSearchMatches(query, [row.name, row.phone, row.mobile, row.village, row.mandal, row.taluka, row.district, row.state, row.type, row.crops, row.crop, row.gstin, row.code, row.customerCode]);
export const productSearchMatches = (query: string, row: Row, additional: unknown[] = []) => saleSearchMatches(query, [row.name, row.brand, row.technical, row.npk, row.crop, row.hsn, row.barcode, row.category, row.code, ...additional]);
export const invoiceSearchMatches = (query: string, row: Row) => saleSearchMatches(query, [row.no, row.customer, row.billTo, row.phone, row.date, row.saleType, row.status]);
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
