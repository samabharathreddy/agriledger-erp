import type { ArchiveFile, ArchiveSheet, ArchiveRow } from "./vyapar-archive-model";
import { normalizeParty, paise, rupees, value } from "./vyapar-archive-model";
import type { Line, Row, Store } from "./types";

/** A local test projection, never a posting or a mutation of the source workbooks. */
export interface BulkTestData { customers:Row[]; invoices:Row[]; invalidDates:number; unmatchedSales:number; sourceCount:number }
const cash=(s:string)=>rupees(paise(s));
const get=(s:ArchiveSheet,r:ArchiveRow,k:string)=>value(s,r,k).trim();
export function sourceDate(raw:string):string {
 const s=raw.trim(); if(!s)return "";
 const validate=(y:number,m:number,d:number)=>{const date=new Date(Date.UTC(y,m-1,d));return date.getUTCFullYear()===y&&date.getUTCMonth()===m-1&&date.getUTCDate()===d?date.toISOString().slice(0,10):""};
 const iso=s.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:\s|T|$)/); if(iso)return validate(+iso[1],+iso[2],+iso[3]);
 const dmy=s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2}|\d{4})(?:\s|$)/);if(dmy)return validate(+dmy[3]+(dmy[3].length===2?2000:0),+dmy[2],+dmy[1]);
 const name=s.match(/^(\d{1,2})[-\s]([A-Za-z]{3,9})[-\s](\d{2}|\d{4})(?:\s|$)/);if(name){const month=["jan","feb","mar","apr","may","jun","jul","aug","sep","oct","nov","dec"].indexOf(name[2].slice(0,3).toLowerCase())+1;return validate(+name[3]+(name[3].length===2?2000:0),month,+name[1])}
 if(/^\d{5}(?:\.\d+)?$/.test(s)&&+s>=25000&&+s<100000)return new Date(Date.UTC(1899,11,30)+Math.floor(+s)*86400000).toISOString().slice(0,10);
 return "";
}
const modeOf=(raw:string)=>{const s=raw.toLowerCase();return /cash.*upi|upi.*cash|split|multiple/.test(s)?"Split":/upi|gpay|phonepe/.test(s)?"UPI":/cash/.test(s)?"Cash":/card/.test(s)?"Card":/bank|cheque/.test(s)?"Bank transfer":/credit/.test(s)?"Credit":raw||"Other"};
const key=(no:string,name:string)=>JSON.stringify([no,normalizeParty(name)]);
export function buildBulkTestData(files:ArchiveFile[]):BulkTestData|null {
 const party=files.find(f=>f.role==="parties")?.sheets.find(s=>s.name==="Party Report");
 const sales=files.filter(f=>f.role==="sri-sales"||f.role==="odcms-sales");
 if(!party||sales.length!==2||!sales.every(f=>f.sheets.some(s=>s.name==="Sale Report")))return null;
 const names=new Map<string,ArchiveRow[]>();
 for(const r of party.rows){const n=normalizeParty(get(party,r,"Name"));const a=names.get(n)??[];a.push(r);names.set(n,a)}
 const customers:Row[]=party.rows.map(r=>{
   const rawName=get(party,r,"Name"),dup=(names.get(normalizeParty(rawName))?.length??0)>1;
   return {id:`vyapar-party-${r.row}`,firmId:"main",name:dup?`${rawName} [source row ${r.row}]`:rawName,sourceName:rawName,sourceImport:true,type:"Imported party",phone:get(party,r,"Phone No."),email:get(party,r,"Email"),address:get(party,r,"Address"),fatherName:get(party,r,"FATHER'S NAME"),gstin:get(party,r,"TIN"),balance:cash(get(party,r,"Receivable Balance")),sourcePayable:cash(get(party,r,"Payable Balance")),creditLimit:cash(get(party,r,"Credit Limit")),notes:"Vyapar party master; balances are source snapshots, not reconciled invoice allocations."};
 });
 let invalidDates=0,unmatchedSales=0,sourceCount=0;
 const invoices:Row[]=sales.flatMap(f=>{
   const sheet=f.sheets.find(s=>s.name==="Sale Report")!,items=f.sheets.find(s=>s.name==="Item Details");
   const counts=new Map<string,number>(),linesByKey=new Map<string,Line[]>();
   for(const r of sheet.rows){const k=key(get(sheet,r,"Invoice No"),get(sheet,r,"Party Name"));counts.set(k,(counts.get(k)??0)+1)}
   if(items)for(const r of items.rows){
     const no=get(items,r,"Invoice No./Txn No."),partyName=get(items,r,"Party Name");if(!no||!partyName)continue;
     const k=key(no,partyName),qty=Number(get(items,r,"Quantity").replace(/,/g,"")),amount=cash(get(items,r,"Amount")),tax=cash(get(items,r,"Tax"));
     const line:Line={product:get(items,r,"Item Name"),batch:get(items,r,"Batch No."),qty:Number.isFinite(qty)?qty:0,rate:cash(get(items,r,"UnitPrice")),gst:Number(get(items,r,"Tax Percent").replace("%",""))||0,unit:get(items,r,"Unit"),expiry:sourceDate(get(items,r,"Exp. Date")),mfg:sourceDate(get(items,r,"Mfg. Date")),lot:get(items,r,"Lot No."),company:get(items,r,"COMPANY"),category:get(items,r,"Category"),description:get(items,r,"Category"),sourceAmount:amount,sourceTax:tax};
     const group=linesByKey.get(k)??[];group.push(line);linesByKey.set(k,group)
   }
   return sheet.rows.map(r=>{
     sourceCount++;const no=get(sheet,r,"Invoice No"),rawName=get(sheet,r,"Party Name"),partyMatches=names.get(normalizeParty(rawName))??[];
     const customer=partyMatches.length===1?get(party,partyMatches[0],"Name"):rawName;
     if(partyMatches.length!==1)unmatchedSales++;
     const rawDate=get(sheet,r,"Date"),date=sourceDate(rawDate);if(!date)invalidDates++;
     const total=cash(get(sheet,r,"Total Amount")),paid=cash(get(sheet,r,"Received/Paid Amount")),due=cash(get(sheet,r,"Balance Due")),rawStatus=get(sheet,r,"Payment Status"),transaction=get(sheet,r,"Transaction Type"),cancelled=/cancel/i.test(rawStatus+" "+transaction);
     const status=cancelled?"Cancelled":due<=0?"Paid":paid>0?"Partial":"Credit";
     const k=key(no,rawName),lines=no&&rawName&&counts.get(k)===1?linesByKey.get(k)??[]:[];
     return {id:`vyapar-sale-${f.role}-${r.row}`,firmId:"main",sourceImport:true,sourceFirm:f.role==="sri-sales"?"Sri Venkateswara":"ODCMS",sourceRow:r.row,sourceDate:rawDate,sourceName:rawName,no,customer,date,sourceTotal:total,sourceDue:due,sourceStatus:rawStatus,sourceTransaction:transaction,paid,phone:get(sheet,r,"Party Phone No."),gstin:get(sheet,r,"GSTIN"),payMode:modeOf(get(sheet,r,"Payment Type")),sourcePaymentType:get(sheet,r,"Payment Type"),status,lines,sourceTax:lines.reduce((a,l)=>a+(l.sourceTax??0),0),sourceTaxable:lines.reduce((a,l)=>a+(l.sourceAmount??0)-(l.sourceTax??0),0),notes:get(sheet,r,"Description")};
   });
 });
 return {customers,invoices,invalidDates,unmatchedSales,sourceCount};
}
/** Existing demo data stays intact on disk. Imported rows replace the displayed main
 * workspace sample rows, not underlying stock, payments, or stored transactions. */
export function overlayBulkTestData(store:Store,data:BulkTestData):Store {
 const keepOther=(rows:Row[]|undefined)=>(rows??[]).filter(r=>String(r.firmId??"main")!=="main");
 const result:Store={...store,shop:(store.shop??[]).map(r=>String(r.firmId??"main")==="main"?{...r,whatsappEnabled:false}:r),customers:[...data.customers,...keepOther(store.customers)],"sales-invoices":[...data.invoices,...keepOther(store["sales-invoices"])]};
 for(const m of ["receipts","receipt-reversals","sales-returns","cash-advances","settlements","whatsapp-queue","e-invoices"])result[m]=keepOther(store[m]);
 return result;
}
