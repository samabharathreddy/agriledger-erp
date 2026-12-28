import {dueOf,num,text,totalsOf} from "./format";
import type {Row,Store} from "./types";

export const AUDIT_ARCHIVE="audit-archived-records";
export const AUDIT_MODULES:Record<string,string>={
 "historical-test-stock-openings":"Imported Stock Openings","historical-test-stock-movements":"Imported Stock Movements","sales-invoices":"Sale Bills","sales-returns":"Sales Returns",receipts:"Collections","receipt-reversals":"Receipt Reversals",customers:"Farmers","cash-advances":"Cash Lent",settlements:"Season Settlement","purchase-bills":"Purchase Bills","supplier-payments":"Supplier Payments","purchase-returns":"Purchase Returns","goods-receipts":"Goods Receipts","purchase-orders":"Purchase Orders",products:"Products",batches:"Batches","stock-adjustments":"Stock Adjustments","crop-intakes":"Crop Purchases","crop-shipments":"Crop Dispatch / Receiving",expenses:"Expenses",suppliers:"Suppliers",estimates:"Estimates","e-invoices":"G-Invoices",
};
export type AuditChange={field:string;before:string;after:string;note:string};
export type AuditEvent={id:string;at:string;by:string;module:string;ref:string;party:string;firm:string;action:string;changes:AuditChange[];deleted:boolean};
const firmKey=(r:Row)=>text(r.firmId)||"main";
const change=(raw:unknown):AuditChange=>{
 const value=text(raw),arrow=value.indexOf(" → "),colon=value.indexOf(": ");
 if(arrow>=0&&colon>=0&&colon<arrow)return {field:value.slice(0,colon),before:value.slice(colon+2,arrow),after:value.slice(arrow+3),note:""};
 return {field:"",before:"",after:"",note:value};
};
const eventsFor=(row:Row,module:string,deleted=false):AuditEvent[]=>{
 if(!Array.isArray(row.history))return [];
 return row.history.flatMap((h,i)=>{
  if(!h||typeof h!=="object"||!text(h.what))return [];
  return [{id:module+":"+row.id+":"+i,at:text(h.at),by:text(h.by)||"Not recorded",module,ref:text(row.no||row.name||row.product)||row.id,party:text(row.customer||row.supplier||row.name),firm:text(row.sourceFirm)||(row.historicalTest===true?(text(row.historicalSourceFirm)||"All source firms"):firmKey(row)),action:text(h.what),changes:(Array.isArray(h.details)?h.details:[]).map(change).filter((c:AuditChange)=>c.field||c.note),deleted}];
 });
};
export function auditDate(at:string):string {
 const date=new Date(at);if(!Number.isFinite(date.getTime()))return "";
 return new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Kolkata",year:"numeric",month:"2-digit",day:"2-digit"}).format(date);
}
export function auditEvents(store:Store,firm:string,historicalWorkspace=false):AuditEvent[]{
 const events:AuditEvent[]=[];
 const importedFarmers=new Set((store.customers??[]).filter(c=>firmKey(c)===firm).map(c=>text(c.name).trim().toLowerCase()));
 const belongs=(row:Row)=>!historicalWorkspace||row.sourceImport===true||row.historicalTest===true||row.historicalReturn===true||!!text(row.sourceFirm)||!text(row.customer)||importedFarmers.has(text(row.customer).trim().toLowerCase());
 for(const module of Object.keys(AUDIT_MODULES)){
  for(const row of store[module]??[])if(firmKey(row)===firm&&belongs(row)&&(module!=="receipt-reversals"||historicalWorkspace===true&&row.historicalTest===true||historicalWorkspace===false&&row.historicalTest!==true))events.push(...eventsFor(row,module));
 }
 for(const row of store[AUDIT_ARCHIVE]??[]){
  const module=text(row.auditModule);
  if(firmKey(row)===firm&&belongs(row)&&AUDIT_MODULES[module])events.push(...eventsFor(row,module,true));
 }
 return events.sort((a,b)=>b.at.localeCompare(a.at)||b.id.localeCompare(a.id));
}
const moneyText=(value:number)=>"₹ "+value.toLocaleString("en-IN",{maximumFractionDigits:2,minimumFractionDigits:2});
export function saleAuditDetails(before:Row,after:Row):string[]{
 const data:[string,number,number][]=[
  ["Bill amount",totalsOf(before).total,totalsOf(after).total],
  ["Paid amount",num(before.paid),num(after.paid)],
  ["Balance due",dueOf(before),dueOf(after)]
 ];
 return data.filter(([,a,b])=>a!==b).map(([label,a,b])=>label+": "+moneyText(a)+" → "+moneyText(b));
}
/** Preserve the events of a deleted record. Keep only audit-level information, not images or attachments. */
export function preserveAuditDeletion(store:Store,module:string,target:Row,at:string,by:string):Store{
 if(!AUDIT_MODULES[module])return store;
 const details=[`Record: ${text(target.no||target.name||target.product)||target.id} → Removed`];
 if(module==="sales-invoices")details.push(`Bill amount: ${moneyText(totalsOf(target).total)} → Removed`,`Paid amount: ${moneyText(num(target.paid))} → Removed`,`Balance due: ${moneyText(dueOf(target))} → Removed`);
 const record:Row={id:module+":"+target.id+":"+at,firmId:firmKey(target),sourceFirm:target.sourceFirm,sourceImport:target.sourceImport,historicalTest:target.historicalTest,historicalReturn:target.historicalReturn,auditModule:module,no:target.no,name:target.name,product:target.product,customer:target.customer,supplier:target.supplier,history:[...(Array.isArray(target.history)?target.history:[]),{what:"Deleted",at,by,details}]};
 return {...store,[AUDIT_ARCHIVE]:[record,...(store[AUDIT_ARCHIVE]??[])]};
}
