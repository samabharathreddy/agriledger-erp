import { addDays,dueOf,text,netImportedProductInvoiceAmount,num } from "./format";
import type {Row,Store} from "./types";

/** One pass over invoices, even with thousands of farmer accounts. */
export function buildSalesIndex(invoices:readonly Row[],customers:readonly Row[]){
 const credit=new Map(customers.map(c=>[text(c.name),num(c.creditDays)||30]));
 const dueByParty=new Map<string,number>(),firstDueByParty=new Map<string,string>(),salesByDay=new Map<string,number>(),rowsByDay=new Map<string,Row[]>(),rowsByParty=new Map<string,Row[]>();
 const dueDates=new Map<string,string>();
 for(const r of invoices){
   const party=text(r.customer),day=text(r.date),sum=netImportedProductInvoiceAmount(r),due=dueOf(r);
   salesByDay.set(day,(salesByDay.get(day)??0)+sum);
   const ds=rowsByDay.get(day)??[];ds.push(r);rowsByDay.set(day,ds);
   const ps=rowsByParty.get(party)??[];ps.push(r);rowsByParty.set(party,ps);
   dueByParty.set(party,(dueByParty.get(party)??0)+due);
   if(due>0){
     const dueDate=text(r.promiseDate)||text(r.dueDate)||(/^\d{4}-\d{2}-\d{2}$/.test(day)?addDays(day,credit.get(party)??30):"");
     dueDates.set(r.id,dueDate);
     if(dueDate&&(!firstDueByParty.has(party)||dueDate<firstDueByParty.get(party)!))firstDueByParty.set(party,dueDate);
   }
 }
 return {dueByParty,firstDueByParty,salesByDay,rowsByDay,rowsByParty,dueDates};
}
export const changedStoreModules=(previous:Store,next:Store)=>[...new Set([...Object.keys(previous),...Object.keys(next)])].filter(k=>previous[k]!==next[k]);
export function boundedPage<T>(rows:readonly T[],page:number,size:number){const pages=Math.max(1,Math.ceil(rows.length/size));const current=Math.min(pages,Math.max(1,page));return {rows:rows.slice((current-1)*size,current*size),page:current,pages,total:rows.length}}
/** A draft-only store change must not recreate every firm-scoped row array. */
const scopeCache=new WeakMap<Row[],Map<string,Row[]>>();
export function firmScopedRows(rows:Row[],firmId:string):Row[]{
 let cache=scopeCache.get(rows);if(!cache){cache=new Map();scopeCache.set(rows,cache)}
 const prior=cache.get(firmId);if(prior)return prior;
 const result=rows.filter(r=>(text(r.firmId)||"main")===firmId);cache.set(firmId,result);return result;
}
