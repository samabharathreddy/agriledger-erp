import { invoiceCashReceived,ledgerBill } from "./farmer-ledger-model";
import { dueOf, linesOf, live, num, sum, text, totalsOf, productInvoiceAmount, invoiceEmbeddedInterest } from "./format";
import type { Row } from "./types";

export const isSplitPayment = (value: unknown) => /^split(?:\s|\(|$)/i.test(text(value));
export function matchesInvoiceMode(row:Row,mode:string,receipts:Row[]=[],direct?:Row):boolean{
 if(mode==="All")return true;
 if(mode==="Credit")return row.status!=="Cancelled"&&dueOf(row)>0;
 if(row.sourceImport===true)return receivedByMode(row,receipts,mode,direct)>0;
 return mode==="Split"?isSplitPayment(row.payMode):row.payMode===mode;
}

/** Only selected, currently filtered bills are used; cancelled bills remain visible but never count toward totals. */
export function summarizeSelection(rows: Row[], checked: string[]) {
  const ids = new Set(checked);
  const bills = rows.filter(row => ids.has(row.id));
  const active = live(bills);
  return { bills, active, total: sum(active, row => totalsOf(row).total), balance: sum(active, dueOf) };
}

/** Receipts are stored newest-first. Sort same-day entries by actual receipt sequence. */
export function chronologicalReceipts(receipts: Row[]) {
  return [...receipts].sort((a,b) => text(a.date).localeCompare(text(b.date)) ||
    Number(text(b.notes)==="Received at billing")-Number(text(a.notes)==="Received at billing") ||
    text(a.no).localeCompare(text(b.no),undefined,{numeric:true}));
}

/** Split billing receipts consume the recorded cash/UPI parts rather than being counted as Other. */
/** Exact imported receipt modes are evidence, not the archived payment type.
 * Noncash crop values remain separate from the monetary totals. */
export function importedVerifiedModes(row:Row,receipts:Row[],direct?:Row){
 const amounts=new Map<string,number>();
 if(row.sourceImport!==true||row.status==="Cancelled")return amounts;
 let available=Math.max(0,Math.min(ledgerBill(row).settled,num(row.paid)+num(row.historicalPaymentApplied)));
 const take=(amount:number,actual:string)=>{
  const valid=Math.max(0,Math.min(available,amount));available-=valid;
  const mode=actual==="Bank"?"Bank transfer":actual==="Paddy settlement"?"Crop settlement":actual;
  if(valid>0&&mode)amounts.set(mode,Math.round(((amounts.get(mode)??0)+valid)*100)/100);
 };
 if(direct?.billId===row.id&&(text(direct.firmId)||"main")===(text(row.firmId)||"main")&&(!text(direct.sourceFirm)||text(direct.sourceFirm)===text(row.sourceFirm))&&num(direct.amount)>0){
  let recognized=Math.min(available,num(direct.amount));
  const cash=Math.min(recognized,Math.max(0,num(direct.cash)));recognized-=cash;take(cash,"Cash");
  take(Math.min(recognized,Math.max(0,num(direct.upi))),"UPI");
 }
 for(const r of chronologicalReceipts(receipts.filter(r=>r.customer===row.customer&&(text(r.firmId)||"main")===(text(row.firmId)||"main")&&r.status!=="Reversed"&&r.status!=="Cancelled"&&Array.isArray(r.postedAllocations)))){
  const allocation=(r.postedAllocations as {invoiceId:string;sourceFirm?:string;amount:number}[]).filter(a=>a.invoiceId===row.id&&(!a.sourceFirm||a.sourceFirm===text(row.sourceFirm))).reduce((n,a)=>n+num(a.amount),0);
  if(allocation>0)take(allocation,text(r.mode));
 }
 return amounts;
}
export function importedVerifiedModeLabel(row:Row,receipts:Row[],direct?:Row){
 if(row.status==="Cancelled")return "";
 const modes=importedVerifiedModes(row,receipts,direct);
 const labels=["Cash","UPI","Bank transfer","Card","Cheque"].filter(m=>num(modes.get(m))>0);
 const pieces=[labels.length?labels.join(" + ")+" · verified":"",num(modes.get("Crop settlement"))>0?"Crop adjusted (non-cash)":"",num(row.settlementDiscount)+num(row.settlementWriteOff)>0?"Discount / write-off":"",num(row.sourceCreditApplied)>0?"Firm credit applied":num(row.advanceApplied)>0?"Advance adjusted":""].filter(Boolean);
 return pieces.join(" · ");
}
export function receivedByMode(row: Row, receipts: Row[], mode: string, direct?:Row): number {
  if(row.sourceImport===true){
    const modes=importedVerifiedModes(row,receipts,direct);
    if(mode==="Split"){const moneyModes=["Cash","UPI","Bank transfer","Card","Cheque"].map(m=>modes.get(m)??0).filter(v=>v>0);return moneyModes.length>1?Math.round(moneyModes.reduce((n,v)=>n+v,0)*100)/100:0;}
    return modes.get(mode)??0;
  }
  let available=Math.max(0,Math.min(invoiceCashReceived(row),totalsOf(row).total)), received=0;
  const parts=row.payments&&typeof row.payments==="object"?row.payments as Record<string,unknown>:null;
  let cashLeft=Math.max(0,num(parts?.cash)), upiLeft=Math.max(0,num(parts?.upi));
  const matches=(actual:string)=>mode==="Bank transfer"?["Bank transfer","Bank","Card","Cheque"].includes(actual):actual===mode;
  const allocateSplit=(amount:number)=>{
    const cash=Math.min(amount,cashLeft), upi=Math.min(Math.max(0,amount-cash),upiLeft);
    cashLeft-=cash;upiLeft-=upi;
    if(mode==="Cash") received+=cash;
    if(mode==="UPI") received+=upi;
  };
  for (const receipt of chronologicalReceipts(receipts.filter(r=>r.customer===row.customer&&(text(r.firmId)||"main")===(text(row.firmId)||"main")&&r.status!=="Reversed"&&r.status!=="Cancelled"&&(r.againstInvoice===row.no||Array.isArray(r.postedAllocations)&&(r.postedAllocations as {invoiceId:string;amount:number}[]).some(a=>a.invoiceId===row.id))))) {
    const amount=Math.min(available,Math.max(0,num(Array.isArray(receipt.postedAllocations)?(receipt.postedAllocations as {invoiceId:string;amount:number}[]).find(a=>a.invoiceId===row.id)?.amount:receipt.appliedAmount??receipt.amount)));
    if(parts&&isSplitPayment(receipt.mode)) allocateSplit(amount);
    else if(matches(text(receipt.mode))) received+=amount;
    available-=amount;
  }
  if(parts) allocateSplit(available);
  else if(matches(text(row.payMode))) received+=available;
  return received;
}

/** Index receipts once, so bulk invoice totals do not rescan every receipt
 * for every invoice and payment mode. The individual calculator remains the
 * authority for splits, status exclusions and settlement caps. */
export function invoiceModeReceiptIndex(receipts:Row[]){
 const byNo=new Map<string,Row[]>(),byId=new Map<string,Row[]>(),order=new Map<Row,number>();
 const key=(r:Row,v:unknown)=>JSON.stringify([text(r.firmId)||"main",r.customer,v]);
 const add=(map:Map<string,Row[]>,k:string,r:Row)=>{const list=map.get(k);if(list)list.push(r);else map.set(k,[r]);};
 for(const [index,receipt] of receipts.entries()){
  order.set(receipt,index);
  if(receipt.status==="Reversed"||receipt.status==="Cancelled")continue;
  add(byNo,key(receipt,receipt.againstInvoice),receipt);
  if(Array.isArray(receipt.postedAllocations))for(const id of new Set(receipt.postedAllocations.map(a=>a.invoiceId)))add(byId,key(receipt,id),receipt);
 }
 return (row:Row)=>[...new Set([...(byNo.get(key(row,row.no))??[]),...(byId.get(key(row,row.id))??[])])].sort((a,b)=>(order.get(a)??0)-(order.get(b)??0));
}

/** Print from the same filtered, sorted dataset that feeds the grid. */
export type InvoicePrintScope="selected"|"page"|"filtered";
export function scopedPrintRows(rows:Row[],selectedIds:string[],page:number,perPage:number,scope:InvoicePrintScope):Row[]{
  if(scope==="selected")return summarizeSelection(rows,selectedIds).bills;
  if(scope==="page")return rows.slice(Math.max(0,page-1)*perPage,Math.max(1,page)*perPage);
  return rows;
}
export function printableGridColumns<T extends string>(columns:T[],invoice:T):T[]{const withoutActions=columns.filter(key=>key!=="actions");return withoutActions.length?withoutActions:[invoice];}

/** Snapshot only the invoice grid's navigation context, never its business data. */
export interface InvoiceGridReturnState {
  query:string; period:string; seasonKey:string|null; custom:[string,string];
  payMode:string; saleType:string; status:string; villageFilter:string; ageBucket:number|null;
  sort:{key:string;dir:1|-1}; page:number; perPage:number; checked:string[]; selectedId:string;
  mainScroll:number; gridScroll:number; gridScrollLeft:number;
}
export function readInvoiceGridReturn(value:unknown):InvoiceGridReturnState|undefined {
  if(!value||typeof value!=="object")return undefined;
  const v=value as Record<string,unknown>, sort=v.sort as Record<string,unknown>|undefined;
  const fields=["query","period","payMode","saleType","status","villageFilter","selectedId"];
  if(fields.some(k=>typeof v[k]!=="string")||!(typeof v.seasonKey==="string"||v.seasonKey===null)||!Array.isArray(v.custom)||v.custom.length!==2||v.custom.some(x=>typeof x!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(x))||!sort||typeof sort.key!=="string"||![1,-1].includes(Number(sort.dir)))return undefined;
  const periods=["Season","Today","Yesterday","This week","This month","Last month","Last 30 days","This year","All time","Custom"];
  if(!periods.includes(String(v.period))||![8,15,25,50].includes(Number(v.perPage))||!Number.isInteger(v.page)||Number(v.page)<1||!(v.ageBucket===null||[0,1,2,3].includes(Number(v.ageBucket))))return undefined;
  if(!Array.isArray(v.checked)||v.checked.some(x=>typeof x!=="string"))return undefined;
  return {...v,sort:{key:sort.key,dir:Number(sort.dir) as 1|-1},mainScroll:Math.max(0,Number(v.mainScroll)||0),gridScroll:Math.max(0,Number(v.gridScroll)||0),gridScrollLeft:Math.max(0,Number(v.gridScrollLeft)||0)} as unknown as InvoiceGridReturnState;
}
export function invoiceReturnPrefill(prefill?:Record<string,unknown>):Record<string,unknown>|undefined {
  const state=readInvoiceGridReturn(prefill?.invoiceGridReturn);
  return state?{invoiceGridRestore:state}:undefined;
}

/** Keep an invoice calendar wholly inside the viewport, regardless of sticky header or scroll. */
export function invoiceCalendarPlacement(rect:{left:number;top:number;bottom:number},viewportWidth:number,viewportHeight:number,zoom=1){
 const scale=Number.isFinite(zoom)&&zoom>0?zoom:1;
 const vw=Math.max(48,viewportWidth),vh=Math.max(48,viewportHeight);
 const width=Math.min(352*scale,vw-24),height=Math.min(420*scale,vh-24);
 const below=vh-rect.bottom-12,above=rect.top-12;
 const desiredTop=below>=height||below>=above?rect.bottom+8:rect.top-height-8;
 const top=Math.max(12,Math.min(desiredTop,vh-height-12));
 const left=Math.max(12,Math.min(rect.left,vw-width-12));
 return {left:left/scale,top:top/scale,maxHeight:height/scale,width:width/scale};
}

/** Posted sales only: drafts and void invoices never inflate revenue. Deduplicate by ID. */
export function postedSalesRows(rows:Row[]):Row[]{
  const seen=new Set<string>();
  return rows.filter(r=>{if(["Cancelled","Draft","Reversed"].includes(text(r.status)))return false;const id=text(r.id);if(id&&seen.has(id))return false;if(id)seen.add(id);return true;});
}
/** One daily sales definition for the sidebar, sale header, invoice list and dashboard.
 * Posted B2B sales are sales too; e-Invoice workspace drafts are a separate module.
 */
export function dailySalesSummary(rows:Row[],isoDay:string,firmId="main"){
 const active=postedSalesRows(rows.filter(r=>text(r.date).slice(0,10)===isoDay&&(text(r.firmId)||"main")===firmId));
 const net=(r:Row)=>r.sourceImport===true?ledgerBill(r).billed:totalsOf(r).total;
 const productNet=(r:Row)=>r.sourceImport===true?Math.max(0,productInvoiceAmount(r)-ledgerBill(r).returned):productInvoiceAmount(r);
 return {rows:active,count:active.length,amount:sum(active,productNet),invoiceAmount:sum(active,net),returned:sum(active,r=>r.sourceImport===true?ledgerBill(r).returned:0),fullyReturned:active.filter(r=>r.sourceImport===true&&ledgerBill(r).gross>0&&ledgerBill(r).billed===0).length,interestIncludedAmount:sum(active,invoiceEmbeddedInterest),received:sum(active,r=>Math.min(invoiceCashReceived(r),net(r))),due:sum(active,dueOf)};
}
export function todayActiveInvoiceCount(rows:Row[],isoDay:string,firmId="main"):number{
 return dailySalesSummary(rows,isoDay,firmId).count;
}

/** Search source firm, invoice number, farmer, all item names/batches and
 * formatted phone numbers. Source default payment type is not a payment fact. */
export function invoiceSearchMatches(row:Row,query:string,fields:unknown[]=[],phone?:unknown):boolean{
 const needle=text(query).trim().toLowerCase();if(!needle)return true;
 const normalize=(v:unknown)=>text(v).toLowerCase().replace(/[^a-z0-9]/g,"").replace(/^(rab|kha|sum)20(\d{2})/,"$1$2");
 const n=normalize(needle);
 if(n&&normalize(row.no).includes(n))return true;
 const digits=needle.replace(/\D/g,"");
 if(/^[+()\d.\s-]+$/.test(needle)&&digits.length>=7&&[row.phone,phone].some(v=>{const p=text(v).replace(/\D/g,"");return p&&p.includes(digits)||digits.length===12&&digits.startsWith("91")&&p.includes(digits.slice(2));}))return true;
 return [row.no,row.customer,row.status,row.sourceFirm,...fields,...linesOf(row).flatMap(l=>[l.product,l.batch,l.company])].some(v=>text(v).toLowerCase().includes(needle));
}
