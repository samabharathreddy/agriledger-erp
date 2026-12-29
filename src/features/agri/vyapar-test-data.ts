import {villageFromParty} from "./vyapar-village";
import {recordedBillTime} from "./invoice-time";
import type { ArchiveFile, ArchiveSheet, ArchiveRow } from "./vyapar-archive-model";
import { normalizeParty, paise, rupees, value, column, expectedHeaders } from "./vyapar-archive-model";
import type { Line, Row, Store } from "./types";

/** A local test projection, never a posting or a mutation of the source workbooks. */
export interface BulkTestData { customers:Row[]; invoices:Row[]; invalidDates:number; unmatchedSales:number; sourceCount:number; paymentHistory:HistoricalPaymentProjection }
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

export const PAYMENT_IMPORT_MODULE="vyapar-payment-import";
export const PAYMENT_IMPORT_VERSION=1;
const SUMMARY_ID="vyapar-payment-import-summary";
export const isHistoricalPaymentIn=(r:Row)=>r.sourceImport===true&&r.sourceArchiveRole==="transactions"&&r.sourceEventType==="Payment-In";
export type PaymentImportStatus="loaded"|"missing"|"invalid"|"unavailable";
export interface HistoricalPaymentProjection{receipts:Row[];summary:Row;issues:Row[]}
const cleanMoney=(raw:string):{kind:"missing"|"invalid"|"value";cents:number}=>{
 const s=raw.trim().replace(/[₹,\s]/g,"");
 if(!s||s==="-"||s==="—")return {kind:"missing",cents:0};
 const normalized=s.startsWith("(")&&s.endsWith(")")?"-"+s.slice(1,-1):s;
 const value=Number(normalized);
 if(!Number.isFinite(value)||!Number.isSafeInteger(Math.round(value*100))||!/^[-+]?\d+(?:\.\d+)?(?:e[-+]?\d+)?$/i.test(normalized))return {kind:"invalid",cents:0};
 return {kind:"value",cents:Math.round(value*100)};
};
const typeKey=(s:string)=>s.trim().toLowerCase().replace(/[^a-z0-9]/g,"");
const sourceMode=(raw:string)=>{
 const s=raw.trim().toLowerCase();
 return /cash.*upi|upi.*cash|split|multiple/.test(s)?"Split":/upi|gpay|phonepe/.test(s)?"UPI":s==="cash"?"Cash":/cheque|check/.test(s)?"Cheque":/bank|neft|rtgs|imps/.test(s)?"Bank transfer":/card/.test(s)?"Card":raw.trim()||"Not recorded";
};
const makeSummary=(source:ArchiveFile|undefined,status:PaymentImportStatus,counts:{candidateCount:number;importedCount:number;excludedCount:number;totalReceived:number}):Row=>({
 id:SUMMARY_ID,firmId:"main",sourceImport:true,sourceArchiveRole:"transactions",sourceVersion:PAYMENT_IMPORT_VERSION,
 status,sourceHash:source?.hash??"",sourceWorkbook:source?.filename??"",...counts,
});
/** One explicit Payment-In worksheet row = one source event. Receipt numbers,
 * same-date payments and identical amounts are not unique IDs: the physical
 * source row is. Never fill a missing payment from sale-level paid snapshots. */
export function projectHistoricalPayments(customers:Row[],source?:ArchiveFile):HistoricalPaymentProjection {
 const receipts:Row[]=[],issues:Row[]=[];
 const counts={candidateCount:0,importedCount:0,excludedCount:0,totalReceived:0};
 if(!source)return {receipts,issues,summary:makeSummary(undefined,"missing",counts)};
 const sheets=source.role==="transactions"?source.sheets.filter(sheet=>expectedHeaders("transactions",sheet.name).every(header=>column(sheet,header)>=0)):[];
 if(!sheets.length)return {receipts,issues,summary:makeSummary(source,"invalid",counts)};
 const byName=new Map<string,Row[]>();
 for(const c of customers){
  if(c.sourceImport!==true||String(c.firmId??"main")!=="main")continue;
  const name=normalizeParty(String(c.sourceName??c.name??""));
  if(name){const matches=byName.get(name)??[];matches.push(c);byName.set(name,matches);}
 }
 // A corrupt projection repeating the same physical row is ambiguous. Different
 // source row numbers are independent events even if every other value matches.
 const physicalNames=new Map<string,number>();
 for(const sheet of sheets)for(const r of sheet.rows)if(typeKey(get(sheet,r,"Type")).startsWith("paymentin")){
  const id=JSON.stringify([sheet.name,r.row]);physicalNames.set(id,(physicalNames.get(id)??0)+1);
 }
 let amountPaise=0;
 for(const sheet of sheets)for(const r of sheet.rows){
  const rawType=get(sheet,r,"Type"),type=typeKey(rawType);
  if(!type.startsWith("paymentin"))continue;
  counts.candidateCount++;
  const rawName=get(sheet,r,"Party Name"),rawDate=get(sheet,r,"Date"),rawReference=get(sheet,r,"Reference No"),rawMode=get(sheet,r,"Payment Type"),rawStatus=get(sheet,r,"Payment Status");
  const totalRaw=get(sheet,r,"Total"),receivedRaw=get(sheet,r,"Received"),paidRaw=get(sheet,r,"Paid"),balanceRaw=get(sheet,r,"Balance");
  const sourceFirm=get(sheet,r,"Firm Name")||get(sheet,r,"Business Name")||get(sheet,r,"Company Name");
  const provenance={
   firmId:"main",sourceImport:true,sourceArchiveRole:"transactions",sourceEventType:"Payment-In",sourceHash:source.hash,sourceWorkbook:source.filename,
   sourceSheet:sheet.name,sourceRow:r.row,sourceDate:rawDate,sourceName:rawName,sourceReferenceNo:rawReference,sourceTransaction:rawType,
   sourcePaymentType:rawMode,sourceStatus:rawStatus,sourceCategory:get(sheet,r,"Category Name"),sourceDescription:get(sheet,r,"Description"),
   ...(sourceFirm?{sourceFirm}:{}),sourceTotalRaw:totalRaw,sourceReceivedRaw:receivedRaw,sourcePaidRaw:paidRaw,sourceBalanceRaw:balanceRaw,
  };
  const physicalId=JSON.stringify([sheet.name,r.row]),encodedId=encodeURIComponent(sheet.name)+"-"+r.row;
  const matches=byName.get(normalizeParty(rawName))??[];
  const actualDate=sourceDate(rawDate);
  const a=cleanMoney(totalRaw),b=cleanMoney(receivedRaw),out=cleanMoney(paidRaw);
  let issueCode="",reason="";
  const reject=(code:string,message:string)=>{if(!issueCode){issueCode=code;reason=message}};
  if(type!=="paymentin"||/cancel|void|revers|fail|reject|unpaid|pending/i.test(rawStatus))reject("inactive-type","Not a completed Payment-In event.");
  if((physicalNames.get(physicalId)??0)!==1)reject("duplicate-source-row","The same physical source row occurs more than once.");
  if(!rawName||matches.length===0)reject("unmatched-party","No single matching imported party in the party master.");
  else if(matches.length!==1)reject("ambiguous-party","Multiple source parties have this normalized name. Do not allocate or combine them.");
  if(!actualDate)reject("invalid-date","The source payment date is missing or invalid.");
  if(a.kind==="invalid"||b.kind==="invalid"||out.kind==="invalid")reject("invalid-amount","A source amount is malformed.");
  if(out.kind==="value"&&out.cents!==0)reject("conflicting-direction","The payment-in row also records a nonzero paid/outgoing amount.");
  if(a.kind==="value"&&b.kind==="value"&&a.cents!==b.cents)reject("conflicting-amount","Total and received amount disagree.");
  const amount=b.kind==="value"?b.cents:a.kind==="value"?a.cents:0;
  if(amount<=0)reject("missing-positive-amount","No positive source Payment-In amount was recorded.");
  if(issueCode){
   issues.push({...provenance,id:"vyapar-payment-exclusion-"+encodedId+"-"+issues.length,issueCode,reason,partyMatchCount:matches.length});
   counts.excludedCount++;continue;
  }
  const customer=matches[0];
  amountPaise+=amount;
  const basis=a.kind==="value"&&b.kind==="value"?"Total and Received agree":b.kind==="value"?"Received":"Total (Payment-In)";
  receipts.push({...provenance,id:"vyapar-payment-in-"+encodedId,sourcePartyId:customer.id,customer:customer.name,date:actualDate,no:rawReference,
   mode:sourceMode(rawMode),reference:rawReference,amount:rupees(amount),status:rawStatus||"Recorded",againstInvoice:"",
   sourceAmountBasis:basis,notes:"Historical Payment-In source record only; no invoice allocation was recorded or posted."+(provenance.sourceDescription?" "+provenance.sourceDescription:"")});
  counts.importedCount++;
 }
 counts.totalReceived=rupees(amountPaise);
 receipts.sort((a,b)=>String(b.date).localeCompare(String(a.date))||String(a.sourceSheet).localeCompare(String(b.sourceSheet))||Number(a.sourceRow)-Number(b.sourceRow));
 return {receipts,issues,summary:makeSummary(source,"loaded",counts)};
}

/** The cached projection is current while its pointer is present. Archive
 * writes/removals invalidate the pointer; first-time payment migration does
 * run even when the prior bulk working-copy pointer exists. */
export function hasCurrentHistoricalPaymentProjection(store:Store):boolean{
 const summary=(store[PAYMENT_IMPORT_MODULE]??[]).find(r=>r.id===SUMMARY_ID);
 if(!summary||summary.sourceVersion!==PAYMENT_IMPORT_VERSION||!["loaded","missing","invalid"].includes(String(summary.status)))return false;
 const receipts=(store.receipts??[]).filter(isHistoricalPaymentIn);
 return receipts.length===Number(summary.importedCount??0)&&receipts.every(r=>r.sourceHash===summary.sourceHash);
}
function withPaymentProjection(store:Store,projection:HistoricalPaymentProjection):Store{
 const summary=(store[PAYMENT_IMPORT_MODULE]??[]).find(r=>r.id===SUMMARY_ID);
 if(summary&&hasCurrentHistoricalPaymentProjection(store)&&summary.status===projection.summary.status&&summary.sourceHash===projection.summary.sourceHash&&summary.sourceWorkbook===projection.summary.sourceWorkbook)return store;
 const retained=(store.receipts??[]).filter(row=>!isHistoricalPaymentIn(row));
 return {...store,receipts:[...projection.receipts,...retained],[PAYMENT_IMPORT_MODULE]:[projection.summary,...projection.issues]};
}
/** Replace tagged historical receipt projections only; leave every existing
 * customer balance, contact edit, live test receipt and bill unchanged. */
export function refreshHistoricalPaymentProjection(store:Store,source?:ArchiveFile):Store{
 const summary=(store[PAYMENT_IMPORT_MODULE]??[]).find(r=>r.id===SUMMARY_ID);
 if(summary&&hasCurrentHistoricalPaymentProjection(store)&&summary.sourceHash===(source?.hash??"")&&summary.sourceWorkbook===(source?.filename??"")&&((!source&&summary.status==="missing")||(source&&["loaded","invalid"].includes(String(summary.status)))))return store;
 return withPaymentProjection(store,projectHistoricalPayments(store.customers??[],source));
}
export function markPaymentSourceUnavailable(store:Store):Store{
 const existing=store[PAYMENT_IMPORT_MODULE]??[],prior=existing.find(r=>r.id===SUMMARY_ID);
 if(prior?.status==="unavailable")return store;
 const summary={...(prior??makeSummary(undefined,"missing",{candidateCount:0,importedCount:0,excludedCount:0,totalReceived:0})),status:"unavailable",sourceVersion:PAYMENT_IMPORT_VERSION};
 return {...store,[PAYMENT_IMPORT_MODULE]:[summary,...existing.filter(r=>r.id!==SUMMARY_ID)]};
}
export function historicalPaymentImportInfo(store:Store,customer?:Row){
 const metadata=store[PAYMENT_IMPORT_MODULE]??[],summary=metadata.find(r=>r.id===SUMMARY_ID);
 const name=normalizeParty(String(customer?.sourceName??customer?.name??""));
 const issues=metadata.filter(r=>r.id!==SUMMARY_ID&&(!customer||normalizeParty(String(r.sourceName??""))===name));
 const receipts=(store.receipts??[]).filter(r=>isHistoricalPaymentIn(r)&&(!customer||r.sourcePartyId===customer.id));
 return {status:String(summary?.status??"missing") as PaymentImportStatus,summary,issues,receipts,count:receipts.length,total:rupees(receipts.reduce((n,r)=>n+Math.round(Number(r.amount)*100),0))};
}

export function buildBulkTestData(files:ArchiveFile[]):BulkTestData|null {
 const party=files.find(f=>f.role==="parties")?.sheets.find(s=>s.name==="Party Report");
 const sales=files.filter(f=>f.role==="sri-sales"||f.role==="odcms-sales");
 if(!party||sales.length!==2||!sales.every(f=>f.sheets.some(s=>s.name==="Sale Report")))return null;
 const names=new Map<string,ArchiveRow[]>();
 for(const r of party.rows){const n=normalizeParty(get(party,r,"Name"));const a=names.get(n)??[];a.push(r);names.set(n,a)}
 const customers:Row[]=party.rows.map(r=>{
   const rawName=get(party,r,"Name"),dup=(names.get(normalizeParty(rawName))?.length??0)>1;
   const village=villageFromParty(party,r);
   return {id:`vyapar-party-${r.row}`,firmId:"main",name:dup?`${rawName} [source row ${r.row}]`:rawName,sourceName:rawName,sourceImport:true,type:"Imported party",phone:get(party,r,"Phone No."),email:get(party,r,"Email"),address:get(party,r,"Address"),...(village?{village,sourceVillageBasis:"Party report"}:{}),fatherName:get(party,r,"FATHER'S NAME"),gstin:get(party,r,"TIN"),balance:cash(get(party,r,"Receivable Balance")),sourcePayable:cash(get(party,r,"Payable Balance")),creditLimit:cash(get(party,r,"Credit Limit")),notes:"Vyapar party master; balances are source snapshots, not reconciled invoice allocations."};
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
     const rawDate=get(sheet,r,"Date"),date=sourceDate(rawDate),time=recordedBillTime(get(sheet,r,"Time")||get(sheet,r,"Invoice Time"),rawDate);if(!date)invalidDates++;
     const total=cash(get(sheet,r,"Total Amount")),paid=cash(get(sheet,r,"Received/Paid Amount")),due=cash(get(sheet,r,"Balance Due")),rawStatus=get(sheet,r,"Payment Status"),transaction=get(sheet,r,"Transaction Type"),cancelled=/cancel/i.test(rawStatus+" "+transaction);
     const status=cancelled?"Cancelled":due<=0?"Paid":paid>0?"Partial":"Credit";
     const k=key(no,rawName),lines=no&&rawName&&counts.get(k)===1?linesByKey.get(k)??[]:[];
     return {id:`vyapar-sale-${f.role}-${r.row}`,firmId:"main",sourceImport:true,sourceFirm:f.role==="sri-sales"?"Sri Venkateswara":"ODCMS",sourceRow:r.row,sourceDate:rawDate,sourceName:rawName,no,customer,date,...(time?{time}:{}),sourceTotal:total,sourceDue:due,sourceStatus:rawStatus,sourceTransaction:transaction,paid,phone:get(sheet,r,"Party Phone No."),gstin:get(sheet,r,"GSTIN"),payMode:modeOf(get(sheet,r,"Payment Type")),sourcePaymentType:get(sheet,r,"Payment Type"),status,lines,sourceTax:lines.reduce((a,l)=>a+(l.sourceTax??0),0),sourceTaxable:lines.reduce((a,l)=>a+(l.sourceAmount??0)-(l.sourceTax??0),0),notes:get(sheet,r,"Description")};
   });
 });
 return {customers,invoices,invalidDates,unmatchedSales,sourceCount,paymentHistory:projectHistoricalPayments(customers,files.find(f=>f.role==="transactions"))};
}
/** Existing demo data stays intact on disk. Imported rows replace the displayed main
 * workspace sample rows, not underlying stock, payments, or stored transactions. */
export function overlayBulkTestData(store:Store,data:BulkTestData):Store {
 const keepOther=(rows:Row[]|undefined)=>(rows??[]).filter(r=>String(r.firmId??"main")!=="main");
 const result:Store={...store,shop:(store.shop??[]).map(r=>String(r.firmId??"main")==="main"?{...r,whatsappEnabled:false}:r),customers:[...data.customers,...keepOther(store.customers)],"sales-invoices":[...data.invoices,...keepOther(store["sales-invoices"])]};
 for(const m of ["open-bills","receipts","receipt-reversals","sales-returns","cash-advances","settlements","whatsapp-queue","e-invoices","crop-intakes","crop-shipments","audit-archived-records","estimates","purchase-orders","goods-receipts","purchase-bills","purchase-returns","supplier-payments","expenses","stock-adjustments"])result[m]=keepOther(store[m]);
 result[PAYMENT_IMPORT_MODULE]=[];
 return withPaymentProjection(result,data.paymentHistory??projectHistoricalPayments(data.customers));
}
