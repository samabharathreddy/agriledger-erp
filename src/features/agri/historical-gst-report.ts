import {linesOf,lineTax,lineTaxable,text,totalsOf} from "./format";
import {receiptFirm} from "./payment-receipt";
import type {Store} from "./types";
const round=(n:number)=>Math.round((n+1e-8)*100)/100;
const finite=(v:unknown):v is number=>typeof v==="number"&&Number.isFinite(v);
/** Reconcile recorded invoice totals, not incomplete item tax rates or sample purchases.
 * Imported sources may not identify the legal tax split. This is not a tax return. */
export function historicalGstReport(store:Store,firm:string,source="",month="all"){
 const all=(store["sales-invoices"]??[]).filter(r=>r.sourceImport===true&&receiptFirm(r)===firm);
 const firms=[...new Set(all.map(r=>text(r.sourceFirm)).filter(Boolean))].sort();
 const matching=all.filter(r=>!source||text(r.sourceFirm)===source);
 const inMonth=(d:unknown)=>month==="all"||text(d).startsWith(month);
 const records:{id:string;no:string;date:string;firm:string;type:string;taxable:number|null;tax:number|null;total:number}[]=[];
 const seen=new Set<string>();
 for(const b of matching){
  if(seen.has(b.id)||["Cancelled","Draft","Reversed"].includes(text(b.status)))continue;seen.add(b.id);
  const t=totalsOf(b);
  if(inMonth(b.date))records.push({id:b.id,no:text(b.no),date:text(b.date),firm:text(b.sourceFirm),type:"Invoice",taxable:finite(b.sourceTaxable)?t.taxable:null,tax:finite(b.sourceTax)?t.tax:null,total:t.total});
  for(const r of (store["sales-returns"]??[]).filter(r=>r.invoiceId===b.id&&r.historicalReturn===true&&receiptFirm(r)===firm&&text(r.sourceFirm)===text(b.sourceFirm)&&!["Cancelled","Draft","Reversed"].includes(text(r.status))&&inMonth(r.date))){
   const lines=linesOf(r),verified=lines.length>0&&lines.every(l=>finite(l.sourceTax)&&finite(l.sourceAmount));
   records.push({id:r.id,no:text(r.no),date:text(r.date),firm:text(r.sourceFirm),type:"Return",taxable:verified?-round(lines.reduce((n,l)=>n+lineTaxable(l),0)):null,tax:verified?-round(lines.reduce((n,l)=>n+lineTax(l),0)):null,total:-totalsOf(r).total});
  }
 }
 const rows=records.map(r=>({...r,difference:r.tax===null||r.taxable===null?null:round(r.total-r.taxable-r.tax)}));
 const sum=(k:"tax"|"taxable"|"total")=>round(records.reduce((n,r)=>n+(r[k]??0),0));
 const differences=rows.filter(r=>r.difference!==null&&Math.abs(r.difference)>.005);
 return {firms,difference:round(differences.reduce((n,r)=>n+r.difference!,0)),differenceCount:differences.length,records:rows.sort((a,b)=>b.date.localeCompare(a.date)||a.no.localeCompare(b.no)),taxable:sum("taxable"),tax:sum("tax"),total:sum("total"),unknown:records.filter(r=>r.tax===null||r.taxable===null).length};
}
