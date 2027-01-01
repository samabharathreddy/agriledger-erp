/** Read-only evidence from existing transaction workbook. A Payment-Out is not a
 * sale, cash loan, new payout, or supplier payment. Missing sale entries remain
 * source evidence until the original invoice/item/firm details can be imported. */
import {dueOf,num,text,todayIso} from "./format";
import {normalizeParty,expectedHeaders,column,value,type ArchiveFile} from "./vyapar-archive-model";
import {unusedSourceReceiptAmount} from "./source-receipt-allocation";
import {sourceDate,PAYMENT_IMPORT_MODULE,isHistoricalPaymentIn} from "./vyapar-test-data";
import type {Row,Store} from "./types";
export const SOURCE_ACCOUNT_DEBITS="vyapar-account-debits";
const VERSION=2,SUMMARY="source-account-debits-summary";
const norm=(s:unknown)=>text(s).trim().toLowerCase().replace(/[^a-z0-9]/g,"");
const amount=(s:unknown):number|null=>{const x=text(s).trim().replace(/[₹,\s]/g,"");if(!x||x==="-"||x==="—")return null;if(!/^\d+(\.\d{1,2})?$/.test(x))return null;const n=Math.round(Number(x)*100);return Number.isSafeInteger(n)?n:null};
const firm=(r:Row)=>text(r.firmId)||"main";
const name=(r:Row)=>normalizeParty(text(r.sourceName)||text(r.name));
const sourceHash=(store:Store)=>text((store[PAYMENT_IMPORT_MODULE]??[]).find(r=>r.id==="vyapar-payment-import-summary")?.sourceHash);
const key=(s:string,n:string)=>JSON.stringify([s,n.toLowerCase()]);
const mobile=(r:Row)=>{const n=text(r.phone).replace(/[^0-9]/g,"");return n.length===10?n:n.length===12&&n.startsWith("91")?n.slice(2):"";};
const refDateAmount=(ref:string,date:string,total:number|null)=>JSON.stringify([ref.trim().toLowerCase(),date,total]);
/** Distinct reference is not a duplicate merely because another genuine invoice
 * has the same party, date and amount. Require exact source identity and phone. */
function aliasIdentity(b:Row,c:Row){
 const original=text(b.sourceName)||text(b.customer),alias=original.match(/^(.+?)\s*\(([^()]+)\)$/);
 return !!alias&&normalizeParty(alias[1])===name(c)&&normalizeParty(original)===normalizeParty(text(b.customer))&&!!mobile(c)&&mobile(b)===mobile(c)&&!!text(b.sourceFirm)&&b.sourceImport===true&&b.status==="Credit"&&norm(b.sourceStatus)==="unpaid"&&typeof b.sourceDue==="number"&&b.sourceDue>0&&b.sourceDue===b.sourceTotal&&num(b.paid)===0&&num(b.historicalPaymentApplied)===0&&num(b.historicalAmountDelta)===0&&num(b.historicalReturnDueReduction)===0&&!b.historicalWorkingSale&&!b.historicalCancellation&&!(Array.isArray(b.sourceReceiptAllocationLinks)&&b.sourceReceiptAllocationLinks.length)&&Array.isArray(b.lines)&&b.lines.length>0;
}

export const sourceDebitProjectionCurrent=(store:Store)=>{const s=(store[SOURCE_ACCOUNT_DEBITS]??[]).find(r=>r.id===SUMMARY);return !!s&&s.version===VERSION&&s.sourceHash===sourceHash(store)&&s.status==="loaded"};
export function refreshSourceAccountDebits(store:Store,source?:ArchiveFile):Store{
 if(sourceDebitProjectionCurrent(store))return store;
 if(!source||source.role!=="transactions"||!source.hash||source.hash!==sourceHash(store))return store;
 const sheets=source.sheets.filter(s=>expectedHeaders("transactions",s.name).every(h=>column(s,h)>=0));
 if(!sheets.length)return store;
 const parties=new Map<string,Row[]>();for(const c of store.customers??[]){if(c.sourceImport!==true||firm(c)!=="main")continue;const a=parties.get(name(c))??[];a.push(c);parties.set(name(c),a)}
 const bills=new Map<string,Row[]>(),exactBills=new Map<string,Row[]>(),billDateAmount=new Set<string>();
 for(const b of store["sales-invoices"]??[]){if(b.sourceImport!==true||b.historicalWorkingSale===true||firm(b)!=="main")continue;
  const n=b.sourceResolvedPartyId&&b.sourceResolvedPartyHash===source.hash?normalizeParty(text(b.customer)):normalizeParty(text(b.sourceName)||text(b.customer)),k=key(n,text(b.no)),d=sourceDate(text(b.sourceDate)||text(b.date)),total=Math.round(num(b.sourceTotal)*100);
  const a=bills.get(k)??[];a.push(b);bills.set(k,a);billDateAmount.add(JSON.stringify([n,d,total]));
  const ek=refDateAmount(text(b.no),d,total),e=exactBills.get(ek)??[];e.push(b);exactBills.set(ek,e);
 }
 const result:Row[]=[],invalid=new Set<string>(),seen=new Set<string>(),missingKeys=new Map<string,number>();
 for(const sheet of sheets)for(const r of sheet.rows){const get=(h:string)=>value(sheet,r,h).trim();const t=norm(get("Type"));if(t!=="paymentout"&&t!=="sale")continue;
  const n=normalizeParty(get("Party Name")),cs=parties.get(n)??[];if(cs.length!==1)continue;const c=cs[0];
  const status=get("Payment Status"),st=norm(status),ref=get("Reference No"),date=sourceDate(get("Date")),total=amount(get("Total")),paid=amount(get("Paid")),received=amount(get("Received")),balance=amount(get("Balance")),rawBalance=get("Balance");
  if(/cancel|void|revers|fail|reject/i.test(status))continue;
  const moneyMalformed=["Total","Paid","Received","Balance"].some(h=>{const raw=get(h);return raw!==""&&raw!=="-"&&raw!=="—"&&amount(raw)===null;});
  const physical=sheet.name+":"+r.row;if(seen.has(physical)){invalid.add(c.id);continue}seen.add(physical);
  const fields={sourcePartyId:c.id,customer:c.name,firmId:firm(c),sourceImport:true,sourceHash:source.hash,sourceWorkbook:source.filename,sourceSheet:sheet.name,sourceRow:r.row,sourceStatus:status,sourceReferenceNo:ref,sourceFirm:get("Firm Name")||get("Business Name")||get("Company Name"),sourceDescription:get("Description"),date,no:ref,mode:get("Payment Type")};
  if(t==="paymentout"){
   // Used outgoing payments may be linked to purchases; do not infer a farmer debit.
   if(st!=="unused")continue;
   if(moneyMalformed||!date||total===null||total<=0||(paid!==null&&paid!==total)||(received!==null&&received!==0)||(rawBalance&&rawBalance!=="-"&&rawBalance!=="—"&&balance!==total)){invalid.add(c.id);continue;}
   result.push({...fields,id:"source-payment-out-"+encodeURIComponent(physical),sourceEventType:"Payment-Out",amount:total/100,status:"Recorded"});continue;
  }
  // Identify exact existing invoice by party and number. If the reference exists,
  // do not create another debit, even where reports disagree.
  const k=key(n,ref);if(bills.has(k))continue;
  // A source-only UNPAID sale is valid debit evidence, not a reconstructed invoice.
  if(st!=="unpaid")continue;
  const sameDateAmount=billDateAmount.has(JSON.stringify([n,date,total]));
  const exact=exactBills.get(refDateAmount(ref,date,total))??[];
  const distinctAlias=exact.length===1&&aliasIdentity(exact[0],c)&&!parties.has(normalizeParty(text(exact[0].customer)))&&(!fields.sourceFirm||normalizeParty(text(fields.sourceFirm))===normalizeParty(text(exact[0].sourceFirm)));
  if(moneyMalformed||!ref||!date||total===null||total<=0||sameDateAmount&&!distinctAlias||(received!==null&&received!==0)||(paid!==null&&paid!==0)||(rawBalance&&rawBalance!=="-"&&rawBalance!=="—"&&balance!==total)){invalid.add(c.id);continue;}
  missingKeys.set(k,(missingKeys.get(k)??0)+1);
  result.push({...fields,id:"source-unlisted-sale-"+encodeURIComponent(physical),sourceEventType:"Missing Sale",amount:total/100,status:"Recorded",sourceMatchKey:k});
 }
 const safe=result.filter(r=>{if(r.sourceEventType==="Missing Sale"&&missingKeys.get(text(r.sourceMatchKey))!==1){invalid.add(text(r.sourcePartyId));return false}return true});
 return {...store,[SOURCE_ACCOUNT_DEBITS]:[{id:SUMMARY,version:VERSION,sourceHash:source.hash,status:"loaded",invalidPartyIds:[...invalid]},...safe]};
}
// A reconciliation pass asks for evidence across many farmers. Index the
// immutable working-copy arrays once rather than scanning every invoice and
// source debit for each farmer. A new store or replaced module gets a new index.
const debitIndexes=new WeakMap<Store,{invoices:Row[]|undefined;debits:Row[]|undefined;hash:string;byCustomer:Map<string,Row[]>;byAccount:Map<string,Set<string>>}>();
function debitIndex(store:Store){
 const invoices=store["sales-invoices"],debits=store[SOURCE_ACCOUNT_DEBITS],hash=sourceHash(store);
 const cached=debitIndexes.get(store);
 if(cached&&cached.invoices===invoices&&cached.debits===debits&&cached.hash===hash)return cached;
 const byCustomer=new Map<string,Row[]>(),byAccount=new Map<string,Set<string>>();
 for(const row of debits??[]){if(row.sourceHash!==hash)continue;const id=text(row.sourcePartyId),rows=byCustomer.get(id)??[];rows.push(row);byCustomer.set(id,rows);}
 for(const row of invoices??[]){const k=JSON.stringify([firm(row),typeof row.customer,row.customer]),nos=byAccount.get(k)??new Set<string>();nos.add(text(row.no).toLowerCase());byAccount.set(k,nos);}
 const next={invoices,debits,hash,byCustomer,byAccount};debitIndexes.set(store,next);return next;
}
export function sourceAccountDebits(store:Store,customer:Row):Row[]{
 if(!sourceDebitProjectionCurrent(store)||customer.sourceImport!==true)return [];
 const i=debitIndex(store),nos=i.byAccount.get(JSON.stringify([firm(customer),typeof customer.name,customer.name]))??new Set<string>();
 const known=new Set([...nos].map(no=>key(name(customer),no)));
 return (i.byCustomer.get(customer.id)??[]).filter(r=>r.sourcePartyId===customer.id&&firm(r)===firm(customer)&&(r.sourceEventType==="Payment-Out"||(r.sourceEventType==="Missing Sale"&&!known.has(text(r.sourceMatchKey)))));
}
/** Exact independent debit evidence. No amount is derived from the discrepancy. */
export function sourceAccountDebitProof(store:Store,customer:Row,today:string):number|null{
 if(!sourceDebitProjectionCurrent(store))return null;
 const summary=(store[SOURCE_ACCOUNT_DEBITS]??[]).find(r=>r.id===SUMMARY);
 if(Array.isArray(summary?.invalidPartyIds)&&summary.invalidPartyIds.includes(customer.id))return null;
 const rows=sourceAccountDebits(store,customer);
 if(rows.some(r=>text(r.date)>today||!text(r.date)||num(r.amount)<=0))return null;
 const cents=rows.reduce((n,r)=>n+Math.round(num(r.amount)*100),0);
 return Number.isSafeInteger(cents)?cents:null;
}

/** Reattach an existing unpaid invoice whose sales report used "party (alias)"
 * while the original transactions report identifies the actual party. Require
 * exact reference/date/amount/mobile, a unique party and invoice, and a fully
 * reconciled account. Keep the original source name, financial fields, invoice
 * identity, stock and receipt history unchanged. Never reconstruct a bill. */
export function reconcileSourceAliasBills(store:Store,at=new Date().toISOString(),today=todayIso()):Store{
 if(!sourceDebitProjectionCurrent(store))return store;
 const invoices=store["sales-invoices"]??[],customers=store.customers??[],debits=store[SOURCE_ACCOUNT_DEBITS]??[];
 const pending=debits.filter(r=>r.sourceEventType==="Missing Sale"&&r.sourceHash===sourceHash(store));
 if(!pending.length)return store;
 const cents=(v:unknown)=>typeof v==="number"&&Number.isFinite(v)?Math.round(v*100):null;
 const mobile=(v:unknown)=>{const n=text(v).replace(/[^0-9]/g,"");return n.length===10?n:n.length===12&&n.startsWith("91")?n.slice(2):""};
 const index=new Map<string,Row[]>(),byAccount=new Map<string,Row[]>(),byName=new Map<string,Row[]>(),invoiceIds=new Map<string,number>(),pendingKeys=new Map<string,number>();
 const add=(map:Map<string,Row[]>,k:string,r:Row)=>{const rows=map.get(k)??[];rows.push(r);map.set(k,rows)};
 const partyKey=(r:Row,n:string)=>JSON.stringify([firm(r),normalizeParty(n)]);
 const billKey=(r:Row,no:string,d:string,total:number|null)=>JSON.stringify([firm(r),no.trim().toLowerCase(),d,total]);
 for(const c of customers){add(byName,partyKey(c,text(c.name)),c);if(name(c)!==normalizeParty(text(c.name)))add(byName,partyKey(c,name(c)),c);}
 for(const d of pending){const k=billKey(d,text(d.no),text(d.date),cents(d.amount));pendingKeys.set(k,(pendingKeys.get(k)??0)+1);}
 for(const b of invoices){invoiceIds.set(b.id,(invoiceIds.get(b.id)??0)+1);add(byAccount,partyKey(b,text(b.customer)),b);if(b.sourceImport===true&&b.historicalWorkingSale!==true)add(index,billKey(b,text(b.no),text(b.date),cents(b.sourceTotal)),b);}
 const upgrades=new Map<string,Row>(),eligible=new Map<string,boolean>(),byId=new Map(customers.map(c=>[c.id,c]));
 for(const d of pending){
   const c=byId.get(text(d.sourcePartyId));if(!c||c.sourceImport!==true||firm(c)!==firm(d)||d.customer!==c.name||byName.get(partyKey(c,text(c.name)))?.length!==1||!mobile(c.phone))continue;
   if(!eligible.has(c.id)){
     const existing=byAccount.get(partyKey(c,text(c.name)))??[],proof=sourceAccountDebitProof(store,c,today);
     const activeLocal=(r:Row)=>r.historicalCustomerId===c.id&&r.historicalTest===true&&r.status!=="Cancelled"&&r.status!=="Reversed";
     const hasLocal=(store.receipts??[]).some(activeLocal)||(store.settlements??[]).some(activeLocal)||(store["cash-advances"]??[]).some(activeLocal)||(store["sales-returns"]??[]).some(activeLocal);
     const billDue=existing.reduce((n,b)=>n+Math.round(dueOf(b)*100),0),balance=cents(c.balance);
     // Existing source receipts can prove the account even when the missing
     // original invoice and prior payment must be reconciled together.
     const oldLinks=existing.flatMap(b=>Array.isArray(b.sourceReceiptAllocationLinks)?b.sourceReceiptAllocationLinks as {receiptId:string;sourceHash:string;amount:number}[]:[]);
     const candidateReceipts=(store.receipts??[]).filter(r=>isHistoricalPaymentIn(r)&&r.sourcePartyId===c.id&&r.customer===c.name&&firm(r)===firm(c)&&r.sourceHash===sourceHash(store)&&text(r.date)&&text(r.date)<=today);
     let unused=0;
     for(const r of candidateReceipts){
       const original=Math.round(unusedSourceReceiptAmount(r)*100);if(original<=0)continue;
       const prior=oldLinks.filter(l=>l.receiptId===r.id);
       if(r.sourceAutoAllocationVersion!==1){if(prior.length||Array.isArray(r.postedAllocations)||num(r.sourceAutoAllocatedAmount)!==0)continue;unused+=original;continue;}
       const used=cents(r.sourceAutoAllocatedAmount),left=cents(r.sourceAutoUnusedAfter),posted=Array.isArray(r.postedAllocations)?r.postedAllocations as {invoiceId:string;amount:number}[]:[];
       if(used===null||left===null||used<=0||left<0||used+left!==original||prior.some(l=>l.sourceHash!==sourceHash(store)||!Number.isFinite(l.amount)||l.amount<=0)||prior.reduce((n,l)=>n+Math.round(l.amount*100),0)!==used||posted.reduce((n,l)=>n+Math.round(l.amount*100),0)!==used)continue;
       unused+=left;
     }
     eligible.set(c.id,!hasLocal&&proof!==null&&proof>0&&balance!==null&&(billDue+proof===balance||billDue+proof-unused===balance));
   }
   if(!eligible.get(c.id))continue;
   const matches=index.get(billKey(d,text(d.no),text(d.date),cents(d.amount)))??[];
   if(matches.length!==1)continue;
   const b=matches[0],recordedName=text(b.sourceName)||text(b.customer),alias=recordedName.match(/^(.+?)\s*\(([^()]+)\)$/);
   if(!alias||normalizeParty(alias[1])!==name(c)||normalizeParty(recordedName)!==normalizeParty(text(b.customer))||byName.has(partyKey(b,text(b.customer)))||mobile(b.phone)!==mobile(c.phone)||!text(b.sourceFirm)||text(d.sourceFirm)&&normalizeParty(text(d.sourceFirm))!==normalizeParty(text(b.sourceFirm))||!Array.isArray(b.lines)||!b.lines.length||b.status!=="Credit"||norm(b.sourceStatus)!=="unpaid"||cents(b.sourceDue)!==cents(d.amount)||cents(dueOf(b))!==cents(d.amount)||num(b.paid)!==0||num(b.historicalPaymentApplied)!==0||num(b.historicalAmountDelta)!==0||num(b.historicalReturnDueReduction)!==0||b.historicalCancellation||Array.isArray(b.sourceReceiptAllocationLinks)&&b.sourceReceiptAllocationLinks.length||upgrades.has(b.id)||invoiceIds.get(b.id)!==1)continue;
   // Exclude a second source event with the same invoice identity.
   if(pendingKeys.get(billKey(d,text(d.no),text(d.date),cents(d.amount)))!==1)continue;
   upgrades.set(b.id,{...b,customer:c.name,sourceResolvedPartyId:c.id,sourceResolvedPartyHash:d.sourceHash,history:[...(Array.isArray(b.history)?b.history:[]),{at,by:"System",what:"Original invoice linked to verified farmer",details:["Original sales name: "+recordedName,"Verified party: "+text(c.name),"Exact transaction reference, date, total and mobile matched; no amount changed."]}]});
 }
 return upgrades.size?{...store,"sales-invoices":invoices.map(b=>upgrades.get(b.id)??b)}:store;
}
