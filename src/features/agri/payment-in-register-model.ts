import type {Row} from "./types";
import {num,text,displayPartyName} from "./format";
import {isPaddyReceipt} from "./paddy-settlement";
export const isActiveReceipt=(r:Row)=>!["cancelled","reversed","draft","void","failed","pending","rejected"].includes(text(r.status).toLowerCase())&&num(r.amount)>0;
export const receiptGroup=(r:Row)=>isPaddyReceipt(r)?"Crop adjustments":text(r.mode)==="Cash"?"Cash":text(r.mode)==="UPI"?"UPI":text(r.mode)==="Bank transfer"?"Bank":"Other";
export const receiptSourceFirm=(r:Row)=>text(r.historicalSourceFirm||r.sourceFirm)||"Not recorded";
export function receiptRegisterRows(receipts:Row[],farmers:Row[],firms:Row[]=[],shopName=""){
 const ids=new Map(farmers.map(f=>[f.id,f])), names=new Map<string,Row[]>();
 for(const f of farmers){const k=text(f.name);names.set(k,[...(names.get(k)??[]),f]);}
 return receipts.map(row=>{
  const identity=text(row.sourcePartyId||row.historicalCustomerId||row.customerId);
  const candidates=names.get(text(row.customer))??[];
  const farmer=identity?ids.get(identity):candidates.length===1?candidates[0]:undefined;
  const applied=Array.isArray(row.postedAllocations)?row.postedAllocations as {no?:string;invoiceId?:string;amount?:number}[]:[];
  const bills=[...new Set(applied.map(a=>text(a.no)).filter(Boolean))];
  const links=bills.length?bills.join(", "):text(row.againstInvoice)||"—";
  const status=!isActiveReceipt(row)?text(row.status)||"Inactive":isPaddyReceipt(row)?"Adjusted":text(row.status)==="Unused"?"Not linked":text(row.status)==="Partially Used"?"Partly linked":"Received";
  return {row,name:displayPartyName(row.customer),village:text(farmer?.village)||"—",phone:text(farmer?.phone),firm:receiptSourceFirm(row)!=="Not recorded"?receiptSourceFirm(row):row.sourceImport===true||row.historicalTest===true?"Not recorded":text(firms.find(f=>f.id===(text(row.firmId)||"main"))?.name)||((text(row.firmId)||"main")==="main"?shopName:"")||"Not recorded",links,status,group:receiptGroup(row)};
 });
}
export type ReceiptRegisterRow=ReturnType<typeof receiptRegisterRows>[number];
export function receiptRegisterTotals(rows:ReceiptRegisterRow[]){
 let received=0,cash=0,digital=0,crop=0,other=0,count=0;
 for(const {row,group} of rows){if(!isActiveReceipt(row))continue;count++;const p=Math.round(num(row.amount)*100);
  if(group==="Crop adjustments"){crop+=p;continue;}received+=p;
  if(group==="Cash")cash+=p;else if(group==="UPI"||group==="Bank")digital+=p;else other+=p;
 }
 return {received:received/100,cash:cash/100,digital:digital/100,crop:crop/100,other:other/100,count};
}
export function receiptRegisterFilter(rows:ReceiptRegisterRow[],f:{query:string;from:string;to:string;firm:string;group:string}){
 const q=f.query.trim().toLowerCase(),digits=q.replace(/\D/g,"");
 return rows.filter(r=>(f.group==="All receipts"||r.group===f.group)&&(!f.firm||r.firm===f.firm)&&(!f.from||text(r.row.date)>=f.from)&&(!f.to||!!r.row.date&&text(r.row.date)<=f.to)&&(!q||[r.name,r.village,r.links,r.row.no,r.row.reference,r.firm].some(x=>text(x).toLowerCase().includes(q))||digits.length>=3&&r.phone.replace(/\D/g,"").includes(digits))).sort((a,b)=>text(b.row.date).localeCompare(text(a.row.date))||text(b.row.no).localeCompare(text(a.row.no)));
}
