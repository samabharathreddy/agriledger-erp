import {dueOf,num,text} from "./format";
import type {Row,Store} from "./types";
const firm=(r:Row)=>text(r.firmId)||"main";
const round=(n:number)=>Math.round(n*100)/100;
const known=(n:unknown):n is number=>typeof n==="number"&&Number.isFinite(n)&&n>=0;
const active=(r:Row)=>r.status!=="Cancelled"&&r.status!=="Reversed";
export function historicalAccountSourceRows(store:Store,customer:Row){
 return (store["sales-invoices"]??[]).filter(r=>r.sourceImport===true&&firm(r)===firm(customer)&&text(r.customer)===text(customer.name));
}
export type HistoricalCreditLink={creditId:string;sourceFirm:string;amount:number};
type CreditEvent={id:string;sourceFirm:string;date:string;amount:number;available:number};
/** Only explicit source-firm credit from working-copy cancellations and returns.
 * Original receipts, unknown imported advances and other firms are not guessed. */
export function historicalSourceCredits(store:Store,customer:Row){
 const invoices=historicalAccountSourceRows(store,customer);
 const events:CreditEvent[]=[];
 for(const b of invoices){
  const c=b.status==="Cancelled"&&b.historicalCancellation&&typeof b.historicalCancellation==="object"?b.historicalCancellation as Row:undefined;
  if(c&&text(b.sourceFirm)&&known(c.creditAmount)&&c.creditAmount>0)events.push({id:"cancel:"+b.id,sourceFirm:text(b.sourceFirm),date:text(c.at||c.date),amount:c.creditAmount,available:c.creditAmount});
 }
 for(const r of store["sales-returns"]??[]){
  if(r.historicalReturn===true&&active(r)&&firm(r)===firm(customer)&&r.customer===customer.name&&text(r.sourceFirm)&&known(r.creditAmount)&&r.creditAmount>0&&invoices.some(b=>b.id===r.invoiceId&&b.sourceFirm===r.sourceFirm))events.push({id:"return:"+r.id,sourceFirm:text(r.sourceFirm),date:text(r.postedAt||r.date),amount:r.creditAmount,available:r.creditAmount});
 }
 const byId=new Map(events.map(e=>[e.id,e]));
 let problem="";
 for(const b of invoices){
  if(b.historicalWorkingSale!==true)continue;
  if(num(b.sourceCreditApplied)>0&&!Array.isArray(b.sourceCreditLinks)){problem="A source-firm credit allocation needs review.";continue;}
  if(!Array.isArray(b.sourceCreditLinks))continue;
  const links=b.sourceCreditLinks as HistoricalCreditLink[];
  if(links.some(l=>!l||typeof l.creditId!=="string")||new Set(links.map(l=>l.creditId)).size!==links.length||Math.abs(links.reduce((n,l)=>n+num(l.amount),0)-num(b.sourceCreditApplied))>.005){problem="A source-firm credit allocation needs review.";continue;}
  for(const link of b.sourceCreditLinks as HistoricalCreditLink[]){
   const e=byId.get(link.creditId);
   if(!e||!known(link.amount)||link.amount<=0||link.sourceFirm!==e.sourceFirm||b.sourceFirm!==e.sourceFirm||link.amount>e.available+.005){problem="A source-firm credit allocation needs review.";continue;}
   e.available=round(e.available-link.amount);
  }
 }
 events.sort((a,b)=>a.date.localeCompare(b.date)||a.id.localeCompare(b.id));
 const availableByFirm=new Map<string,number>();
 for(const e of events)availableByFirm.set(e.sourceFirm,round((availableByFirm.get(e.sourceFirm)||0)+e.available));
 return {events,availableByFirm,total:round(events.reduce((n,e)=>n+e.available,0)),problem};
}
export function historicalCreditLinks(events:CreditEvent[],source:string,amount:number):HistoricalCreditLink[]{
 let left=round(amount);const links:HistoricalCreditLink[]=[];
 for(const e of events){if(e.sourceFirm!==source||left<=0)continue;const take=round(Math.min(e.available,left));if(take>0){links.push({creditId:e.id,sourceFirm:source,amount:take});e.available=round(e.available-take);left=round(left-take);}}
 return links;
}
/** Separate verified source credits from any aggregate historical advance.
 * Only a single, explicitly identified source account can use an unallocated historical advance. */
export function historicalWorkingAdvanceBasis(store:Store,customer:Row|undefined,source:string){
 if(!customer)return 0;
 const credits=historicalSourceCredits(store,customer);
 if(credits.problem)return Math.max(0,num(customer.balance));
 const explicit=credits.availableByFirm.get(source)||0;
 const rows=historicalAccountSourceRows(store,customer),sources=new Set(rows.map(r=>text(r.sourceFirm)));
 const legacy=sources.size===1&&sources.has(source)&&text(customer.sourceFirm)===source?Math.max(0,-num(customer.balance)):0;
 const available=Math.max(explicit,legacy);return available>0?-available:Math.max(0,num(customer.balance));
}
/** Collectable balance includes source credits as separate liabilities; netting
 * a firm's credit against another firm's receivable would hide valid bill debt. */
export function historicalGrossCollectableBalance(store:Store,customer:Row){
 const c=historicalSourceCredits(store,customer);
 return round(num(customer.balance)+(c.problem?0:c.total));
}
export function historicalCreditUsedByBill(store:Store,customer:Row,creditId:string){
 return historicalAccountSourceRows(store,customer).some(b=>Array.isArray(b.sourceCreditLinks)&&(b.sourceCreditLinks as HistoricalCreditLink[]).some(l=>l.creditId===creditId&&l.amount>0));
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

/** Human-readable origin; opaque IDs remain exact internal linkage. */
export function historicalCreditOriginLabel(store:Store,creditId:string,source:string){
 const [kind,...parts]=creditId.split(":");const id=parts.join(":");
 const rows=kind==="cancel"?store["sales-invoices"]??[]:kind==="return"?store["sales-returns"]??[]:[];
 const r=rows.find(r=>r.id===id&&text(r.sourceFirm)===source);
 return r?((kind==="cancel"?"Cancellation ":"Return ")+text(r.no)):"Credit reference not recorded";
}
