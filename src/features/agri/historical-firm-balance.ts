import {dueOf,num,text} from "./format";
import type {Row,Store} from "./types";
const firm=(r:Row)=>text(r.firmId)||"main";
const round=(n:number)=>Math.round(n*100)/100;
const known=(n:unknown):n is number=>typeof n==="number"&&Number.isFinite(n)&&n>=0;
const active=(r:Row)=>r.status!=="Cancelled"&&r.status!=="Reversed";
export function historicalAccountSourceRows(store:Store,customer:Row){
 return (store["sales-invoices"]??[]).filter(r=>r.sourceImport===true&&firm(r)===firm(customer)&&text(r.customer)===text(customer.name));
}
/** A combined imported balance or advance is not proof of a particular source
 * firm's credit. Do not apply it automatically to a newly created firm invoice. */
export function historicalWorkingAdvanceBasis(store:Store,customer:Row|undefined,source:string){
 if(!customer)return 0;
 const rows=historicalAccountSourceRows(store,customer);
 const sources=new Set(rows.map(r=>text(r.sourceFirm)));
 return sources.size===1&&sources.has(source)&&text(customer.sourceFirm)===source?num(customer.balance):Math.max(0,num(customer.balance));
}
/** This is recorded bill principal only, excluding any unlinked balances,
 * loan/interest or unknown source rows. It is never the complete account balance. */
export function historicalSourceOpenBillDue(store:Store,customer:Row,source:string):number|null{
 const rows=historicalAccountSourceRows(store,customer);
 const scoped=rows.filter(r=>text(r.sourceFirm)===source&&active(r));
 if(!source||!rows.some(r=>text(r.sourceFirm)===source)||scoped.some(r=>!known(r.sourceDue)))return null;
 return round(scoped.reduce((n,r)=>n+dueOf(r),0));
}
export function historicalSourcePreviousBillDue(row:Row):number|null{
 return known(row.sourcePreviousBillDue)?row.sourcePreviousBillDue:null;
}
export function historicalSourceBillSnapshotDue(row:Row):number|null{
 const previous=historicalSourcePreviousBillDue(row);
 return previous===null||row.status==="Cancelled"?null:round(previous+dueOf(row));
}
