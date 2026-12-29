import {sharedStockActive,sharedSaleCatalog} from "./shared-stock";
import {openInterestCharges} from "./interest-payments";
import {historicalSourceOpenBillDue,historicalWorkingAdvanceBasis,historicalSourceCredits,historicalCreditLinks,historicalCreditOriginLabel} from "./historical-firm-balance";
import {linesOf,lineTax,lineTaxable,money,nextNumber,num,text,totalsOf,todayIso} from "./format";
import {historicalStockChangePlan,applyHistoricalStockMovement,historicalStockId,historicalStockKey,historicalStockRows} from "./historical-stock";
import {isValidLedgerDate} from "./farmer-ledger-analytics";
import {ledgerLineClass,ledgerProductClassIndex} from "./inside-ledger-ui";
import {receiptFirm,paymentModes} from "./payment-receipt";
import type {Row,Store} from "./types";
const round=(n:number)=>Math.round((n+1e-9)*100)/100;
const finite=(v:unknown):v is number=>typeof v==="number"&&Number.isFinite(v);
const cents=(v:unknown):v is number=>finite(v)&&v>=0&&Math.abs(v*100-Math.round(v*100))<.000001;
const audit=(r:Row,what:string,by:string,at:string,details:string[]):Row=>({...r,history:[...(Array.isArray(r.history)?r.history:[]),{what,by,at,details}]});
export interface HistoricalWorkingSaleRequest {
 id:string;customerId:string;firmId:string;sourceFirm:string;rows:Row[];
}
/** Compatibility flag routes a new working invoice through the imported-account payment,
 * return, cancellation and stock projections; explicit provenance distinguishes newly
 * entered sales from the archived original evidence. */
export const isHistoricalWorkingSale=(r:Row)=>r.sourceArchiveRole==="working-sale"&&r.historicalWorkingSale===true;
/** Old Data must never resume demo/New Data draft invoices. Retain hidden
 * drafts in the underlying copy; display only verified imported farmer drafts. */
export function historicalOpenDraftBelongs(store:Store,draft:{customer?:unknown;editingInvoiceId?:unknown;historicalSourceFirm?:unknown;items?:unknown}){
 if(text(draft.editingInvoiceId))return false;
 const name=text(draft.customer).trim(),source=text(draft.historicalSourceFirm).trim();
 if(source&&!(store["sales-invoices"]??[]).some(r=>r.sourceImport===true&&text(r.sourceFirm)===source))return false;
 if(!name||name==="Walk-in customer")return !!source||!Array.isArray(draft.items)||draft.items.length===0;
 return (store.customers??[]).some(c=>c.sourceImport===true&&text(c.name)===name);
}
export function planHistoricalWorkingSale(store:Store,request:HistoricalWorkingSaleRequest,now=todayIso()){
 if(!request?.id||!request.customerId||!request.sourceFirm?.trim()||!request.rows?.length)return {problem:"Choose the farmer, billing firm and items."};
 const candidates=(store.customers??[]).filter(c=>c.sourceImport===true&&receiptFirm(c)===request.firmId&&c.id===request.customerId);
 if(candidates.length!==1||!finite(candidates[0].balance))return {problem:"Select an existing farmer account."};
 const customer=candidates[0];
 if((store.customers??[]).filter(c=>c.sourceImport===true&&receiptFirm(c)===request.firmId&&text(c.name)===text(customer.name)).length!==1)return {problem:"More than one farmer account has this name. Select a unique account."};
 if(text(customer.sourceFirm)&&text(customer.sourceFirm)!==request.sourceFirm)return {problem:"Select the correct billing firm for this farmer."};
 const existing=store["sales-invoices"]??[];
 if(existing.some(r=>isHistoricalWorkingSale(r)&&r.historicalSaleGroup===request.id))return {problem:"This bill has already been saved."};
 if(!existing.some(r=>r.sourceImport===true&&receiptFirm(r)===request.firmId&&text(r.sourceFirm)===request.sourceFirm))return {problem:"Billing firm not found in the working records."};
 const oldInterest=openInterestCharges((store.settlements??[]).filter(r=>r.historicalTest===true&&r.historicalCustomerId===customer.id),(store.receipts??[]).filter(r=>r.historicalTest===true&&r.historicalCustomerId===customer.id),customer.name,request.firmId);
 const sourceBillIds=new Set(existing.filter(r=>r.sourceImport===true&&receiptFirm(r)===request.firmId&&r.sourceFirm===request.sourceFirm&&r.customer===customer.name&&r.status!=="Cancelled").map(r=>r.id));
 const sourceInterest=round(oldInterest.filter(r=>sourceBillIds.has(r.invoiceId)).reduce((n,r)=>n+r.due,0)),allInterest=round(oldInterest.reduce((n,r)=>n+r.due,0));
 const sharing=sharedStockActive(store,request.firmId,request.sourceFirm);
 const sharedCatalog=sharing?sharedSaleCatalog(store,request.sourceFirm,now):null;
 const catalog=new Map(historicalStockRows(store).filter(r=>r.firmId===request.firmId&&r.sourceFirm===request.sourceFirm).map(r=>[r.key,r]));
 const ids=new Set<string>(),numbers=new Set<string>();
 let balance=num(customer.balance), sourcePrior=historicalSourceOpenBillDue(store,customer,request.sourceFirm);
 const credits=historicalSourceCredits(store,customer);
 if(credits.problem)return {problem:credits.problem};
 let creditBudget=Math.max(0,-historicalWorkingAdvanceBasis(store,customer,request.sourceFirm));
 const rows:Row[]=[],changes:Parameters<typeof historicalStockChangePlan>[2]=[],receipts:Row[]=[];
 for(const raw of request.rows){
  const no=text(raw.no).trim(),date=text(raw.date);
  if(!raw.id||ids.has(raw.id)||existing.some(r=>r.id===raw.id)||!no||numbers.has(no.toUpperCase())||existing.some(r=>receiptFirm(r)===request.firmId&&text(r.sourceFirm)===request.sourceFirm&&text(r.no).toUpperCase()===no.toUpperCase()))return {problem:"This invoice number already exists. Refresh the number."};
  if(!isValidLedgerDate(date)||date>now||text(raw.customer)!==text(customer.name)||receiptFirm(raw)!==request.firmId||raw.sourceImport===true)return {problem:"Review the farmer, company and bill date."};
  if(!cents(num(raw.discount))||!cents(num(raw.freight))||num(raw.interest)!==0)return {problem:"Review discount, delivery and separately recorded interest."};
  const lines=linesOf(raw);
  if(!lines.length||lines.some(l=>!text(l.product).trim()||!finite(l.qty)||l.qty<=0||(!finite(l.rate)||l.rate<0||l.rate>1e9)||!finite(l.gst)||l.gst<0||l.gst>100||l.sourceAmount!==undefined||l.sourceTax!==undefined||l.expiry&&(!isValidLedgerDate(l.expiry)||l.expiry<date)))return {problem:"Review item quantity, price, tax and expiry."};
  const marker={id:raw.id,firmId:request.firmId,sourceFirm:request.sourceFirm,sourceImport:true};
  for(const line of lines){
   const key=historicalStockKey(marker,line),stock=key&&catalog.get(historicalStockId(key));
   if(sharing){const p=sharedCatalog?.products.find(p=>text(p.name)===line.product&&text(p.unit)===text(line.unit)&&!p.openingRequired);const b=sharedCatalog?.batches.find(b=>text(b.product)===line.product&&text(b.batchNo)===text(line.batch)&&text(b.unit)===text(line.unit)&&!b.openingRequired&&num(b.qty)>=line.qty);if(!p||!b)return {problem:"Select a valid available shared stock item and batch for "+line.product+"."};}
   else if(!stock||stock.balance===null)return {problem:"Enter the opening stock for "+line.product+" in the selected firm and batch."};
   changes.push({line,delta:-line.qty});
  }
  const t=totalsOf(raw),paid=raw.cashAtBilling===undefined?num(raw.paid):num(raw.cashAtBilling);
  if(!cents(t.total)||t.total<=0||!cents(paid)||paid>t.total)return {problem:"Payment exceeds the bill total or amount is invalid."};
  const split=raw.payments&&typeof raw.payments==="object"?raw.payments as {cash?:unknown;upi?:unknown}:undefined;
  const tenderParts:{mode:string;amount:number}[]=split?[{mode:"Cash",amount:num(split.cash)},{mode:"UPI",amount:num(split.upi)}].filter(x=>x.amount>0):paid>0?[{mode:text(raw.payMode),amount:paid}]:[];
  if(split&&(!cents(split.cash)||!cents(split.upi)||round(num(split.cash)+num(split.upi))!==paid)||tenderParts.some(x=>!paymentModes.includes(x.mode)))return {problem:"Review the cash and UPI amounts for this sale."};
  const advance=round(Math.min(creditBudget,t.total-paid)),before=balance;
  const creditLinks=historicalCreditLinks(credits.events,request.sourceFirm,advance);
  const sourceCreditApplied=round(creditLinks.reduce((n,l)=>n+l.amount,0));
  creditBudget=round(creditBudget-advance);
  const charged=round(balance+t.total),after=round(charged-paid);
  // Actual additional receipts are subtracted from this opening invoice due.
  const sourceDue=round(t.total-advance);
  const sourcedLines=lines.map(l=>({...l,sourceAmount:round(lineTaxable(l)+lineTax(l)),sourceTax:round(lineTax(l))}));
  const row:Row={...raw,firmId:request.firmId,sourceFirm:request.sourceFirm,sourceImport:true,sourceArchiveRole:"working-sale",historicalWorkingSale:true,
    historicalCustomerId:customer.id,historicalSaleGroup:request.id,sourceTotal:t.total,sourceDue,sourceTaxable:round(t.taxable),sourceTax:round(t.tax),
    lines:sourcedLines,paid:advance,advanceApplied:advance,historicalPaymentApplied:paid,cashAtBilling:paid,previousBalance:before,sourcePreviousBillDue:sourcePrior,previousBalanceScope:"all-firms",sourceCreditApplied,sourceCreditLinks:creditLinks,
    status:sourceDue-paid<=.005?"Paid":advance+paid>0?"Partial":"Credit",sourceStatus:"Working sale",sourceTransaction:"Sale",postedAt:undefined,
    sourceName:customer.name,sourcePartyId:customer.id};
  let billDue=sourceDue,running=charged;
  for(const [index,tender] of tenderParts.entries()){
   const rno=nextNumber([...(store.receipts??[]),...(store["receipt-reversals"]??[]),...receipts].filter(r=>receiptFirm(r)===request.firmId),"no","RC");
   const allocation={invoiceId:row.id,no,sourceFirm:request.sourceFirm,amount:tender.amount,dueBefore:billDue,dueAfter:round(billDue-tender.amount)};
   const afterTender=round(running-tender.amount);
   const sourceReceiptBalance=sourcePrior===null?undefined:{sourceFirm:request.sourceFirm,previous:round(sourcePrior+billDue+sourceInterest),payable:round(sourcePrior+billDue+sourceInterest),after:round(sourcePrior+allocation.dueAfter+sourceInterest),interestAfter:sourceInterest,creditAvailable:round(credits.events.filter(e=>e.sourceFirm===request.sourceFirm).reduce((n,e)=>n+e.available,0))};
   receipts.push({id:"sale-receipt:"+row.id+":"+index,no:rno,firmId:request.firmId,sourceImport:false,historicalTest:true,historicalCustomerId:customer.id,historicalSourceFirm:request.sourceFirm,
    customer:customer.name,date,amount:tender.amount,mode:tender.mode,reference:"",notes:"Received at billing",status:"Paid",againstInvoice:no,againstInvoiceId:row.id,
    postedAllocations:[allocation],postedInterestAllocations:[],assessmentInterest:0,principalPaid:tender.amount,interestPaid:0,otherDuePaid:0,unappliedAdvance:0,balanceBefore:running,balanceAfter:afterTender,
    totalDueBefore:running,interestDueAfter:allInterest,sourceReceiptBalance,ledgerAllocation:[{no:no+" · "+request.sourceFirm,amount:tender.amount}]});
   billDue=allocation.dueAfter;running=afterTender;
  }
  ids.add(raw.id);numbers.add(no.toUpperCase());rows.push(row);balance=after;if(sourcePrior!==null)sourcePrior=round(sourcePrior+sourceDue-paid);
 }
 const marker:Row={id:request.id,firmId:request.firmId,sourceFirm:request.sourceFirm,sourceImport:true};
 const stockPlan=historicalStockChangePlan(store,marker,changes);
 if(stockPlan.problem)return {problem:stockPlan.problem};
 return {problem:"",customer,rows,changes,receipts,balance,marker};
}
export function postHistoricalWorkingSale(store:Store,request:HistoricalWorkingSaleRequest,by:string,at:string,now=todayIso()):Store{
 const p=planHistoricalWorkingSale(store,request,now);
 if(p.problem||!p.customer||!p.rows||!p.marker||!p.changes||!p.receipts||p.balance===undefined)return store;
 let stock=store;
 for(const invoice of p.rows){const prior=stock;stock=applyHistoricalStockMovement(stock,invoice,"working-sale:"+invoice.id,"Sale bill",linesOf(invoice).map(line=>({line,delta:-line.qty})),by,at,"Sale entered in working account");if(stock===prior)return store;}
 const customer=p.customer,posted=p.rows.map(r=>audit({...r,postedAt:at},"Sale bill saved",by,at,["Bill "+text(r.no),"Amount "+money(r.sourceTotal),"Amount received "+money(r.cashAtBilling),"Firm "+request.sourceFirm,...(num(r.sourceCreditApplied)>0?["Source credit applied "+money(r.sourceCreditApplied),...((r.sourceCreditLinks as {creditId:string;amount:number}[]).map(l=>historicalCreditOriginLabel(store,l.creditId,request.sourceFirm)+" "+money(l.amount)))]:[])]));
 return {...stock,"sales-invoices":[...posted,...(store["sales-invoices"]??[])],receipts:[...p.receipts.map(r=>audit({...r,postedAt:at},"Payment received at billing",by,at,["Receipt "+text(r.no)+" · "+money(r.amount)])),...(store.receipts??[])],
 customers:(store.customers??[]).map(c=>c.id===customer.id?audit({...c,originalImportedBalance:c.originalImportedBalance??c.balance,balance:p.balance},"Sale bill posted",by,at,["Balance "+money(c.balance)+" → "+money(p.balance),"Billing firm "+request.sourceFirm,"Invoices: "+posted.map(r=>text(r.no)).join(", ")]):c)};
}

/** Catalogues are built from the selected firm's imported item evidence and the
 * separately tracked stock openings. No demo products or synthetic stock are sold. */
export function historicalWorkingSaleCatalog(store:Store,firmId:string,sourceFirm:string,now=todayIso()){
 if(sharedStockActive(store,firmId,sourceFirm))return sharedSaleCatalog(store,sourceFirm,now);
 const stock=historicalStockRows(store).filter(r=>r.firmId===firmId&&r.sourceFirm===sourceFirm);
 const evidence=new Map<string,{line:ReturnType<typeof linesOf>[number];date:string;category:string}>();
 const scoped=(store["sales-invoices"]??[]).filter(r=>r.sourceImport===true&&receiptFirm(r)===firmId&&text(r.sourceFirm)===sourceFirm);
 const classes=ledgerProductClassIndex([],scoped);
 for(const invoice of scoped){
  for(const line of linesOf(invoice)){
   const key=historicalStockKey(invoice,line);if(!key)continue;
   const id=historicalStockId(key),date=text(invoice.date);
   if(!evidence.has(id)||evidence.get(id)!.date<date)evidence.set(id,{line,date,category:ledgerLineClass(line,classes,invoice)});
  }
 }
 const products=new Map<string,Row>(),batches:Row[]=[];
 for(const s of stock){
  const e=evidence.get(s.key),line=e?.line;
  if(!line)continue;
  const price=num(line.qty)>0&&line.sourceAmount!==undefined?round(num(line.sourceAmount)/num(line.qty)):round(num(line.rate)*(1+num(line.gst)/100));
  const qty=s.balance===null||s.balance<0||line.expiry&&line.expiry<now?0:s.balance;
  let product=products.get(s.product);
  if(!product){product={id:"working-product:"+JSON.stringify([sourceFirm,s.product]),name:s.product,brand:text(line.company),unit:s.unit,category:e.category,stock:0,sellPrice:0,gst:num(line.gst),status:"Active",sourceFirm,openingRequired:false};products.set(s.product,product);}
  product.stock=num(product.stock)+qty;
  if(s.balance===null)product.openingRequired=true;
  if(!text(product.lastSaleDate)||e.date>=text(product.lastSaleDate)){product.sellPrice=price;product.gst=num(line.gst);product.lastSaleDate=e.date;}
  batches.push({id:"working-batch:"+s.key,product:s.product,batchNo:s.batch,unit:s.unit,qty,expiryDate:text(line.expiry),mfgDate:text(line.mfg),lotNo:text(line.lot),sellPrice:price,gst:num(line.gst),sourceFirm,openingRequired:s.balance===null});
 }
 return {products:[...products.values()],batches};
}

/** Reuse item quantities only, never source identity, payment status, older dates,
 * expired batches, returns, or archived tax amounts as a newly posted transaction. */
export function historicalDuplicateDraft(store:Store,invoiceId:string,firmId:string,now=todayIso()){
 const row=(store["sales-invoices"]??[]).find(r=>r.id===invoiceId&&r.sourceImport===true&&receiptFirm(r)===firmId);
 if(!row||!text(row.sourceFirm)||!text(row.customer))return null;
 const sourceFirm=text(row.sourceFirm),catalog=historicalWorkingSaleCatalog(store,firmId,sourceFirm,now);
 return {customer:text(row.customer),historicalSourceFirm:sourceFirm,date:now,payMode:"Credit",received:0,
  items:linesOf(row).filter(l=>text(l.product)&&num(l.qty)>0).map(l=>{
   const batches=catalog.batches.filter(b=>b.product===l.product&&text(b.unit)===text(l.unit)&&num(b.qty)>=num(l.qty)&&!b.openingRequired&&(!text(b.expiryDate)||text(b.expiryDate)>=now));
   const batch=batches.find(b=>b.batchNo===l.batch)??(batches.length===1?batches[0]:undefined);
   return {product:l.product,cases:"" as const,batch:text(batch?.batchNo),lot:text(batch?.lotNo),exp:text(batch?.expiryDate),mfg:text(batch?.mfgDate),company:text(l.company),qty:num(l.qty),unit:text(l.unit),price:l.sourceAmount!==undefined?round(num(l.sourceAmount)/num(l.qty)):round(num(l.rate)*(1+num(l.gst)/100)),gst:num(l.gst)};
  })};
}
