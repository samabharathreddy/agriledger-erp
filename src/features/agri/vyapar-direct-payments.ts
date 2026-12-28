import type { ArchiveFile } from "./vyapar-archive-model";
import { column, normalizeParty, value } from "./vyapar-archive-model";
import { isHistoricalPaymentIn, sourceDate } from "./vyapar-test-data";
import type { Row, Store } from "./types";

export const DIRECT_PAYMENT_MODULE="vyapar-direct-payments";
const VERSION=2;
const SUMMARY_ID="vyapar-direct-payment-summary";
const cents=(raw:unknown):number|null=>{
 const s=String(raw??"").trim().replace(/[₹,\s]/g,"");
 if(!s||s==="-"||s==="—")return 0;
 if(!/^\d+(?:\.\d+)?$/.test(s))return null;
 const n=Math.round(Number(s)*100);
 return Number.isSafeInteger(n)?n:null;
};
const partyKey=(r:Row)=>normalizeParty(String(r.sourceName??r.name??""));
const isMain=(r:Row)=>String(r.firmId??"main")==="main";
export function hasCurrentHistoricalDirectPayments(store:Store){
 const rows=store[DIRECT_PAYMENT_MODULE]??[];
 const summary=rows.find(r=>r.id===SUMMARY_ID);
 return !!summary&&summary.sourceVersion===VERSION&&summary.status==="loaded"&&rows.length===Number(summary.projectedCount)+1;
}
/** Source sale report explicitly records cash and UPI received on the sale.
 * These are credits on the bill itself, NOT new Payment-In receipts.
 * A paid snapshot or Payment Type alone is never a payment event. The
 * custom bank/ledger column named CREDIT is preserved but not treated as cash. */
export function refreshHistoricalDirectPayments(store:Store,files:ArchiveFile[]):Store{
 const sources=files.filter(f=>f.role==="sri-sales"||f.role==="odcms-sales");
 if(sources.length!==2)return store;
 const hash=sources.map(f=>f.role+":"+f.hash).sort().join("|");
 const existing=(store[DIRECT_PAYMENT_MODULE]??[]).find(r=>r.id===SUMMARY_ID);
 const paymentHash=(store["vyapar-payment-import"]??[]).find(r=>r.id==="vyapar-payment-import-summary")?.sourceHash??"";
 if(hasCurrentHistoricalDirectPayments(store)&&existing?.sourceHash===hash&&existing?.paymentHash===paymentHash)return store;
 const parties=new Map<string,Row[]>();
 for(const c of store.customers??[]){if(c.sourceImport!==true||!isMain(c))continue;const k=partyKey(c),a=parties.get(k)??[];a.push(c);parties.set(k,a)}
 const invoices=new Map((store["sales-invoices"]??[]).filter(r=>r.sourceImport===true&&isMain(r)).map(r=>[r.id,r]));
 const paymentKeys=new Set((store.receipts??[]).filter(isHistoricalPaymentIn).map(r=>JSON.stringify([r.sourcePartyId,r.date,cents(r.amount)])));
 const projected:Row[]=[];let directCents=0,unknownCents=0,excludedCount=0,sourceRows=0,missingColumns=0;
 for(const file of sources){
  const sheet=file.sheets.find(s=>s.name==="Sale Report");
  if(!sheet||column(sheet,"Cash")<0||column(sheet,"UPI")<0){missingColumns++;continue}
  const physical=new Map<number,number>();
  for(const r of sheet.rows)physical.set(r.row,(physical.get(r.row)??0)+1);
  for(const r of sheet.rows){
   if(!/^sale$/i.test(value(sheet,r,"Transaction Type").trim())||/cancel|void|revers/i.test(value(sheet,r,"Payment Status")))continue;
   sourceRows++;
   const cash=cents(value(sheet,r,"Cash")),upi=cents(value(sheet,r,"UPI")),credit=cents(value(sheet,r,"CREDIT"));
   if(cash===null||upi===null||credit===null){excludedCount++;continue}
   const direct=cash+upi;
   if(direct===0&&credit===0)continue;
   const paid=cents(value(sheet,r,"Received/Paid Amount")),gross=cents(value(sheet,r,"Total Amount"));
   const rawName=value(sheet,r,"Party Name"),matches=parties.get(normalizeParty(rawName))??[];
   const billId="vyapar-sale-"+file.role+"-"+r.row,bill=invoices.get(billId),date=sourceDate(value(sheet,r,"Date"));
   const no=value(sheet,r,"Invoice No").trim();
   if(!bill||matches.length!==1||physical.get(r.row)!==1||!no||!date||
     bill.no!==no||bill.date!==date||partyKey(bill)!==normalizeParty(rawName)||bill.customer!==matches[0].name||
     paid===null||gross===null||direct+credit>paid||paid>gross||gross!==cents(bill.sourceTotal)||paid!==cents(bill.paid)||
     bill.status==="Cancelled"&& !bill.historicalCancellation){excludedCount++;continue}
   const overlap=direct>0&&paymentKeys.has(JSON.stringify([matches[0].id,date,direct]));
   if(overlap)excludedCount++;
   const recognized=overlap?0:direct;
   directCents+=recognized;unknownCents+=credit;
   projected.push({id:"direct-"+billId,firmId:"main",sourceImport:true,billId,sourcePartyId:matches[0].id,sourceFirm:bill.sourceFirm,sourceRow:r.row,sourceWorkbook:file.filename,sourceHash:file.hash,date,no,
    amount:recognized/100,cash:overlap?0:cash/100,upi:overlap?0:upi/100,unverifiedCredit:credit/100,overlapUnverified:overlap?direct/100:0});
  }
 }
 const summary:Row={id:SUMMARY_ID,firmId:"main",sourceVersion:VERSION,status:missingColumns?"missing-columns":"loaded",sourceHash:hash,paymentHash,projectedCount:projected.length,sourceRows,directTotal:directCents/100,unverifiedCreditTotal:unknownCents/100,excludedCount};
 return {...store,[DIRECT_PAYMENT_MODULE]:[summary,...projected]};
}
export function historicalDirectPayments(store:Store,customer:Row){
 const rows=(store[DIRECT_PAYMENT_MODULE]??[]).filter(r=>r.sourcePartyId===customer.id&&customer.sourceImport===true);
 const byBill=new Map(rows.map(r=>[String(r.billId),r]));
 const total=rows.reduce((n,r)=>n+Math.round(Number(r.amount??0)*100),0)/100;
 const unverified=rows.reduce((n,r)=>n+Math.round((Number(r.unverifiedCredit??0)+Number(r.overlapUnverified??0))*100),0)/100;
 return {byBill,total,unverified,count:rows.filter(r=>Number(r.amount)>0).length,loaded:hasCurrentHistoricalDirectPayments(store)};
}
