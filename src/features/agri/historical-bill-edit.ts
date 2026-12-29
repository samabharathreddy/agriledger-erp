import {sharedStockActive} from "./shared-stock";
import {historicalWorkingSaleCatalog} from "./historical-working-sale";
import {historicalGrossCollectableBalance} from "./historical-firm-balance";
import {historicalBillStockChanges,historicalStockChangePlan,applyHistoricalStockMovement} from "./historical-stock";
import {dueOf,originalLinesOf,money,num,text,totalsOf,lineTaxable,lineTax,invoiceRateCorrections,todayIso} from "./format";
import {hasInvoiceReturn} from "./invoice-return-status";
import {returnFirmKey,roundMoney} from "./return-plan";
import type {Line,Row,Store} from "./types";
export const HIST_ITEM_FIELDS=["batch","lot","mfg","expiry","company","description"] as const;
export type HistoricalItemField=typeof HIST_ITEM_FIELDS[number];
export type BillEditFinancialField="qty"|"rate";
export type BillEditItem=Record<HistoricalItemField,string>&{qty?:string;rate?:string;newProduct?:string;newUnit?:string;catalogBatchId?:string};
export const billEditUnitPrice=(row:Row,l:Line)=>roundMoney(row.sourceImport===true?num(l.rate):typeof l.listedUnitPrice==="number"?l.listedUnitPrice:num(l.rate)*(1+(row.gstEnabled===false?0:num(l.gst))/100));
export type HistoricalBillEditRequest={id:string;invoiceId:string;firmId:string;version:number;sourceImported?:boolean;reason:string;biller:string;time:string;notes:string;date?:string;items:BillEditItem[];expectedCustomer?:string;expectedSourceFirm?:string;targetCustomerId?:string;targetFirmId?:string;targetSourceFirm?:string;saleType?:string;placeOfSupply?:string;copies?:string;billImage?:string;billImageName?:string};
const labels:Record<HistoricalItemField,string>={batch:"Batch",lot:"Lot",mfg:"Manufacture",expiry:"Expiry",company:"Company",description:"Description"};
const iso=(v:string)=>!v||(/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v);
export const historicalDetailsVersion=(row:Row)=>Math.max(0,num(row.historicalDetailsVersion));
export function historicalEditInput(row:Row,id:string):HistoricalBillEditRequest{
 return {id,invoiceId:row.id,firmId:returnFirmKey(row),version:historicalDetailsVersion(row),sourceImported:row.sourceImport===true,expectedCustomer:text(row.customer),expectedSourceFirm:text(row.sourceFirm),reason:"",biller:text(row.biller),time:text(row.time),notes:text(row.notes),date:text(row.date),saleType:text(row.saleType),placeOfSupply:text(row.placeOfSupply),copies:text(row.copies),billImage:text(row.billImage),billImageName:text(row.billImageName),items:originalLinesOf(row).map(line=>({...Object.fromEntries(HIST_ITEM_FIELDS.map(k=>[k,text(line[k])])),qty:String(line.qty),rate:String(billEditUnitPrice(row,line))}) as BillEditItem)};
}

// The original identifiers locate the source record. Target identifiers are
// separate, so a scoped update cannot silently relabel a posted invoice.
type IdentityPlan={from:Row;to:Row;firm:string;source:string;firmChanged:boolean;due:number;stockChanges?:{old:Parameters<typeof historicalStockChangePlan>[2];next:Parameters<typeof historicalStockChangePlan>[2]}};
function invoiceIdentityPlan(store:Store,row:Row,request:HistoricalBillEditRequest,lines:Line[]):{identity?:IdentityPlan;problem:string}{
 const beforeFirm=returnFirmKey(row),imported=row.sourceImport===true,beforeSource=text(row.sourceFirm);
 const firm=request.targetFirmId??beforeFirm,source=imported?(request.targetSourceFirm??beforeSource):beforeSource;
 if(typeof firm!=="string"||!firm.trim()||typeof source!=="string"||imported&&!source.trim()||imported&&firm!==beforeFirm)return {problem:"Choose a valid billing firm in the current workspace."};
 const firmChanged=firm!==beforeFirm||source!==beforeSource;
 if(!request.targetCustomerId&&!firmChanged)return {problem:""};
 const old=(store.customers??[]).filter(c=>returnFirmKey(c)===beforeFirm&&c.name===row.customer&&(c.sourceImport===true)===imported);
 if(old.length!==1)return {problem:"The original farmer account is not uniquely matched."};
 const from=old[0],candidateId=request.targetCustomerId??from.id;
 const target=(store.customers??[]).filter(c=>returnFirmKey(c)===firm&&c.id===candidateId&&(c.sourceImport===true)===imported);
 if(target.length!==1||!text(target[0].name).trim()||target[0].status==="Inactive"||target[0].status==="Blocked"||(store.customers??[]).filter(c=>returnFirmKey(c)===firm&&c.name===target[0].name&&(c.sourceImport===true)===imported).length!==1)return {problem:"Choose a unique active farmer in the selected firm."};
 const to=target[0];if(!firmChanged&&to.id===from.id)return {problem:""};
 if(imported&&text(to.sourceFirm)&&text(to.sourceFirm)!==source)return {problem:"Select the farmer account for this billing firm."};
 if(!imported&&firmChanged&&!(store.firms??[]).some(f=>f.id===firm)&&firm!=="main")return {problem:"Select an existing billing firm."};
 const due=dueOf(row),total=totalsOf(row).total;
 if(row.status==="Cancelled"||row.status==="Reversed"||!(due>0)||Math.abs(due-total)>.005||num(row.paid)>0||num(row.cashAtBilling)>0||num(row.historicalPaymentApplied)>0||num(row.advanceApplied)>0||num(row.sourceCreditApplied)>0||num(row.settlementDiscount)>0||num(row.settlementWriteOff)>0||num(row.returnedAmount)>0||invoiceRateCorrections(row).length||hasInvoiceReturn(row,store))return {problem:"This bill has payment or adjustment history. Correct the linked transaction before changing the farmer or firm."};
 const linked=(v:Row)=>v.invoiceId===row.id||v.againstInvoiceId===row.id||[v.postedAllocations,v.postedInterestAllocations,v.interestBillBreakdown,v.allocations,v.ledgerAllocation].some(list=>Array.isArray(list)&&list.some(a=>a&&(a.id===row.id||a.invoiceId===row.id||(!a.invoiceId&&a.no===row.no&&returnFirmKey(v)===beforeFirm&&v.customer===row.customer))))||(returnFirmKey(v)===beforeFirm&&v.customer===row.customer&&text(v.againstInvoice)&&text(v.againstInvoice)===text(row.no));
 if([...(store.receipts??[]),...(store["receipt-reversals"]??[]),...(store.settlements??[]),...(store["vyapar-direct-payments"]??[])].some(linked)||(store["vyapar-direct-payments"]??[]).some(r=>r.billId===row.id&&num(r.amount)>0))return {problem:"This bill has a linked payment or interest record. Correct the related record first."};
 if(row.irn||row.billKind==="g-invoice"||(store["e-invoices"]??[]).some(r=>r.invoiceId===row.id||returnFirmKey(r)===beforeFirm&&r.invoiceNo===row.no))return {problem:"An issued or linked GST invoice needs a credit/debit note before its identity changes."};
 if(firmChanged&&!imported&&row.gstEnabled!==false&&totalsOf(row).tax>0)return {problem:"A tax invoice cannot move to another GST firm; issue the appropriate credit/debit note."};
 if(typeof from.balance!=="number"||typeof to.balance!=="number"||!Number.isFinite(from.balance)||!Number.isFinite(to.balance)||(imported?historicalGrossCollectableBalance(store,from):from.balance)+.005<due)return {problem:"The farmer account balance cannot be verified. Reconcile the recorded money first."};
 if(firmChanged&&(store["sales-invoices"]??[]).some(r=>r.id!==row.id&&returnFirmKey(r)===firm&&(r.sourceImport===true)===imported&&(!imported||text(r.sourceFirm)===source)&&text(r.no).toUpperCase()===text(row.no).toUpperCase()))return {problem:"This invoice number already exists in the selected billing firm."};
 const identity:IdentityPlan={from,to,firm,source,firmChanged,due};
 if(!firmChanged)return {identity,problem:""};
 if(lines.some(l=>!Number.isFinite(l.qty)||l.qty<=0||!text(l.product).trim()))return {problem:"Review each item quantity and identity before moving the bill."};
 if(imported){
   if(sharedStockActive(store,beforeFirm,text(row.sourceFirm))&&sharedStockActive(store,firm,source))return {identity,problem:""};
   const marker={...row,firmId:firm,sourceFirm:source};
   const catalog=historicalWorkingSaleCatalog(store,firm,source,text(row.date)||todayIso());
   for(const line of lines){
     const match=catalog.batches.filter(b=>text(b.product)===text(line.product)&&text(b.batchNo)===text(line.batch)&&text(b.unit)===text(line.unit));
     if(match.length!==1)return {problem:"Select a firm with the same recorded product and batch: "+line.product+"."};
     const batch=match[0];if(batch.openingRequired===true)return {problem:"Enter the destination firm's opening stock for "+line.product+" before changing the firm."};
     if(text(batch.mfgDate)&&text(batch.mfgDate)>text(row.date)||text(batch.expiryDate)&&text(batch.expiryDate)<text(row.date))return {problem:"The destination firm's batch was not valid on the bill date: "+line.product+"."};
     if(text(line.mfg)&&text(batch.mfgDate)&&text(line.mfg)!==text(batch.mfgDate)||text(line.expiry)&&text(batch.expiryDate)&&text(line.expiry)!==text(batch.expiryDate))return {problem:"The destination firm's batch dates are different for "+line.product+"."};
   }
   const old=lines.map(line=>({line,delta:line.qty})),next=lines.map(line=>({line,delta:-line.qty}));
   for(const plan of [historicalStockChangePlan(store,row,old),historicalStockChangePlan(store,marker,next)])if(plan.problem)return {problem:plan.problem};
   identity.stockChanges={old,next};
 }else{
   const qtys=new Map<string,number>(),batchQtys=new Map<string,number>();
   for(const line of lines){qtys.set(line.product,(qtys.get(line.product)??0)+line.qty);if(!text(line.batch))return {problem:"Select an invoice with a verified batch for every item."};const key=JSON.stringify([line.product,line.batch]);batchQtys.set(key,(batchQtys.get(key)??0)+line.qty);}
   for(const [product,qty] of qtys){
    const a=(store.products??[]).filter(p=>returnFirmKey(p)===beforeFirm&&p.name===product),b=(store.products??[]).filter(p=>returnFirmKey(p)===firm&&p.name===product);
    if(a.length!==1||b.length!==1||typeof a[0].stock!=="number"||!Number.isFinite(a[0].stock)||typeof b[0].stock!=="number"||!Number.isFinite(b[0].stock)||num(b[0].stock)+.000001<qty||text(a[0].unit)!==text(b[0].unit))return {problem:"The destination firm's product or stock is not verified for "+product+"."};
    if(num(b[0].mrp)>0&&lines.some(l=>l.product===product&&billEditUnitPrice(row,l)>num(b[0].mrp)))return {problem:"The price exceeds the destination firm's recorded MRP for "+product+"."};
   }
   for(const [key,qty] of batchQtys){const [product,batch]=JSON.parse(key);
    const a=(store.batches??[]).filter(b=>returnFirmKey(b)===beforeFirm&&b.product===product&&b.batchNo===batch),b=(store.batches??[]).filter(b=>returnFirmKey(b)===firm&&b.product===product&&b.batchNo===batch);
    if(a.length!==1||b.length!==1||typeof a[0].qty!=="number"||!Number.isFinite(a[0].qty)||typeof b[0].qty!=="number"||!Number.isFinite(b[0].qty)||num(b[0].qty)+.000001<qty)return {problem:"Insufficient or unverified destination batch for "+product+" · "+batch+"."};
    if(text(b[0].mfgDate)&&text(b[0].mfgDate)>text(row.date)||text(b[0].expiryDate)&&text(b[0].expiryDate)<text(row.date)||["mfgDate","expiryDate","lotNo"].some(k=>text(a[0][k])!==text(b[0][k])))return {problem:"The destination firm's batch details differ or are invalid for "+product+"."};
    if(num(b[0].mrp)>0&&lines.some(l=>l.product===product&&l.batch===batch&&billEditUnitPrice(row,l)>num(b[0].mrp)))return {problem:"The price exceeds the destination batch MRP for "+product+"."};
   }
 }
 return {identity,problem:""};
}
function applyBillIdentity(store:Store,old:Row,updated:Row,identity:IdentityPlan,request:HistoricalBillEditRequest,by:string,at:string):Store{
 let next=store;
 if(identity.firmChanged&&old.sourceImport===true&&identity.stockChanges){
  next=applyHistoricalStockMovement(next,old,"bill-identity:"+request.id+":old","Bill firm corrected — stock restored",identity.stockChanges.old,by,at,request.reason.trim());
  if(next===store)return store;
  const restored=next;next=applyHistoricalStockMovement(next,updated,"bill-identity:"+request.id+":new","Bill firm corrected — stock deducted",identity.stockChanges.next,by,at,request.reason.trim());
  if(next===restored)return store;
 }
 const currentFirm=returnFirmKey(old),targetFirm=identity.firm;
 const qtys=new Map<string,number>(),batches=new Map<string,number>();
 if(identity.firmChanged&&old.sourceImport!==true)for(const l of originalLinesOf(old)){qtys.set(l.product,(qtys.get(l.product)??0)+l.qty);const key=JSON.stringify([l.product,l.batch]);batches.set(key,(batches.get(key)??0)+l.qty);}
 const changesStock=(r:Row,delta:number,key:"qty"|"stock")=>{const firm=returnFirmKey(r);return delta&&(firm===currentFirm||firm===targetFirm)?{...r,[key]:Math.round((num(r[key])+(firm===currentFirm?delta:-delta))*1e6)/1e6}:r;};
 const balanceDelta=(r:Row)=>identity.from===identity.to?0:(r===identity.from?-identity.due:r===identity.to?identity.due:0);
 const audit=(r:Row,what:string,details:string[])=>({...r,history:[...(Array.isArray(r.history)?r.history:[]),{at,by,what,details}]});
 return {...next,"sales-invoices":(next["sales-invoices"]??[]).map(r=>r===old?updated:r),customers:(next.customers??[]).map(c=>{
   const d=balanceDelta(c);return d?audit({...c,...(c.sourceImport===true?{originalImportedBalance:c.originalImportedBalance??c.balance}:{}),balance:roundMoney(num(c.balance)+d)},"Invoice farmer corrected",["Bill "+text(old.no),"Balance "+money(c.balance)+" → "+money(roundMoney(num(c.balance)+d)),"Reason: "+request.reason.trim()]):c;
 }),products:(next.products??[]).map(p=>changesStock(p,qtys.get(text(p.name))??0,"stock")),batches:(next.batches??[]).map(b=>changesStock(b,batches.get(JSON.stringify([text(b.product),text(b.batchNo)]))??0,"qty")),
 ...(identity.firmChanged&&old.sourceImport!==true?{"sale-number-history":[...(next["sale-number-history"]??[]),{id:"bill-identity:"+request.id,no:old.no,date:old.date,firmId:currentFirm}]}:{})};
}

export function historicalEditPlan(store:Store,request:HistoricalBillEditRequest){
 if(!request||typeof request.id!=="string"||!request.id.trim()||typeof request.reason!=="string"||!request.reason.trim()||request.reason.length>240)return {problem:"A correction reason is required (up to 240 characters)."};
 const matches=(store["sales-invoices"]??[]).filter(row=>row.id===request.invoiceId&&returnFirmKey(row)===request.firmId&&(row.sourceImport===true)===(request.sourceImported!==false));
 const row=matches[0];
 if(matches.length!==1||!row||row.status==="Cancelled")return {problem:"Select an active bill in the correct firm."};
 if(historicalDetailsVersion(row)!==request.version||row.historicalLastEditId===request.id||request.expectedCustomer!==undefined&&request.expectedCustomer!==text(row.customer)||request.expectedSourceFirm!==undefined&&request.expectedSourceFirm!==text(row.sourceFirm))return {problem:"This bill has changed. Reopen the editor for the latest details."};
 if(typeof request.biller!=="string"||typeof request.time!=="string"||typeof request.notes!=="string"||request.biller.length>100||request.notes.length>200||request.time!==text(row.time)&&request.time&&!/^([01]\d|2[0-3]):[0-5]\d$/.test(request.time))return {problem:"Enter valid sales person, time and notes."};
 const lines=originalLinesOf(row);if(!Array.isArray(request.items)||request.items.length<lines.length||request.items.length>lines.length+100)return {problem:"Use Return for saved items. You can add or remove new draft items."};
 const additions=request.items.slice(lines.length);
 if(additions.length&&row.sourceImport!==true)return {problem:"Add products through a new sale for this posted bill."};
 if(request.items.slice(0,lines.length).some(item=>item?.newProduct||item?.catalogBatchId))return {problem:"Saved item identity must stay with its original bill. Use Return for a saved item."};
 const correctedDate=request.date??text(row.date);
 if(correctedDate!==text(row.date)){
  if(!iso(correctedDate)||!correctedDate||correctedDate>todayIso())return {problem:"Enter a valid bill date, not after today."};
  if(num(row.paid)>0||num(row.historicalPaymentApplied)>0||hasInvoiceReturn(row,store)||invoiceRateCorrections(row).length||(store.receipts??[]).some(r=>r.againstInvoiceId===row.id||Array.isArray(r.postedAllocations)&&r.postedAllocations.some(a=>a?.invoiceId===row.id))||(store.settlements??[]).some(r=>Array.isArray(r.interestBillBreakdown)&&r.interestBillBreakdown.some(a=>a?.id===row.id||a?.invoiceId===row.id))||row.irn||row.billKind==="g-invoice")return {problem:"Bill date cannot be changed after a payment, return or interest entry. Use the related transaction correction."};
 }
 const changes:string[]=[];
 const changed=(name:string,before:unknown,after:string)=>{if(text(before)!==after)changes.push(name+": "+(text(before)||"—")+" → "+(after||"—"));};
 const updated:Row={...row,date:correctedDate,biller:request.biller.trim(),time:request.time,notes:request.notes.trim()};
 changed("Bill date",row.date,correctedDate);
 for(const [key,label,limit] of [["saleType","Sale type",30],["placeOfSupply","Place of supply",100],["copies","Print copies",40],["billImageName","Bill image name",255],["billImage","Bill image",2_500_000]] as const){
  const v=request[key];if(v===undefined||text(row[key])===v)continue;
  if(typeof v!=="string"||v.length>limit||key==="billImage"&&v&&!/^data:image\/(?:jpeg|png|webp);base64,[a-z0-9+/=]+$/i.test(v)||key==="saleType"&&v&&!["Retail","Wholesale"].includes(v)||key==="copies"&&v&&!["Original","Duplicate","Original + Duplicate","Triplicate"].includes(v))return {problem:"Enter valid "+label.toLowerCase()+"."};
  if((key==="saleType"||key==="placeOfSupply")&&(key==="placeOfSupply"&&row.gstEnabled!==false&&totalsOf(row).tax>0||row.irn||row.billKind==="g-invoice"||(store["e-invoices"]??[]).some(e=>e.invoiceId===row.id||returnFirmKey(e)===returnFirmKey(row)&&e.invoiceNo===row.no)))return {problem:"An issued or linked GST invoice needs the related transaction correction."};
  updated[key]=v;
  if(key==="billImage")changes.push(v?"Bill image attached or replaced":"Bill image removed");else changed(label,row[key],v);
 }
 const identityPlan=invoiceIdentityPlan(store,row,request,lines);if(identityPlan.problem)return {problem:identityPlan.problem};
 const identity=identityPlan.identity;
 if(identity){
  changed("Farmer",row.customer,text(identity.to.name));changed("Firm",row.sourceImport===true?row.sourceFirm:returnFirmKey(row),row.sourceImport===true?identity.source:identity.firm);
  updated.customer=identity.to.name;updated.phone=text(identity.to.phone);updated.billTo="";
  updated.firmId=identity.firm;if(row.sourceImport===true){updated.sourceFirm=identity.source;updated.historicalCustomerId=identity.to.id;}
  // Historical previous balance was attached to the previous account.
  updated.previousBalance=undefined;updated.sourcePreviousBillDue=undefined;
  updated.originalInvoiceIdentity=row.originalInvoiceIdentity??{firmId:row.firmId,sourceFirm:row.sourceFirm,customer:row.customer,sourceName:row.sourceName,sourcePartyId:row.sourcePartyId,historicalCustomerId:row.historicalCustomerId,billTo:row.billTo,phone:row.phone,previousBalance:row.previousBalance,sourcePreviousBillDue:row.sourcePreviousBillDue};
 }
 for(const [key,label] of [["biller","Sales person"],["time","Bill time"],["notes","Notes"]] as const)changed(label,row[key],text(updated[key]));
 const locked=row.sourceImport!==true||hasInvoiceReturn(row,store);
 const nextLines:Line[]=[],imported=row.sourceImport===true;
 const sameFirm=(r:Row)=>returnFirmKey(r)===request.firmId;
 const customers=(store.customers??[]).filter(c=>sameFirm(c)&&c.name===row.customer&&(c.sourceImport===true)===imported);
 const stockDeltas=new Map<string,number>(),batchDeltas=new Map<string,number>();
 let financial=false,sourceAmountDelta=0,sourceTaxDelta=0;
 const anyFinancial=additions.length>0||request.items.slice(0,lines.length).some((given,i)=>given?.qty!==undefined&&Number(given.qty)!==num(lines[i]?.qty)||given?.rate!==undefined&&Math.abs(Number(given.rate)-billEditUnitPrice(row,lines[i]))>0.00001);
 if(identity&&(anyFinancial||correctedDate!==text(row.date)||request.items.slice(0,lines.length).some((item,i)=>HIST_ITEM_FIELDS.filter(k=>k!=="description").some(k=>item?.[k]!==text(lines[i][k])))))return {problem:"Save the farmer or firm correction first; then edit the bill items or date."};
 if(anyFinancial){
   if(hasInvoiceReturn(row,store))return {problem:"This bill already has a return. Adjust the return or post a new return instead of changing its original item amounts."};
   if(invoiceRateCorrections(row).length||num(row.settlementDiscount)||num(row.settlementWriteOff)||num(row.advanceApplied))return {problem:"This bill has an existing financial adjustment. Reconcile that adjustment before changing its amount."};
   if((store["e-invoices"]??[]).some(v=>sameFirm(v)&&(v.invoiceId===row.id||v.invoiceNo===row.no)&&v.status!=="Cancelled")||row.irn||row.billKind==="g-invoice")return {problem:"An issued or linked GST e-invoice needs a debit/credit note, not a direct rewrite."};
   if(customers.length!==1||typeof customers[0].balance!=="number"||!Number.isFinite(customers[0].balance))return {problem:"The farmer account is not uniquely matched. Correct the account before changing money."};
   if(imported&&(typeof row.sourceTotal!=="number"||typeof row.sourceDue!=="number"||!Number.isFinite(row.sourceTotal)||!Number.isFinite(row.sourceDue)||Math.abs(num(row.sourceTotal)-num(row.sourceDue)-num(row.paid))>.005))return {problem:"The imported bill's original total, paid and due do not tally. Reconcile the source amounts first."};
   if((store.settlements??[]).some(v=>sameFirm(v)&&v.customer===row.customer&&v.status!=="Cancelled"&&v.status!=="Reversed"&&Array.isArray(v.interestBillBreakdown)&&v.interestBillBreakdown.some(a=>a?.id===row.id||a?.invoiceId===row.id)))return {problem:"Interest has already been settled on this bill. Reconcile the recorded interest before changing principal."};
 }
 for(let i=0;i<lines.length;i++){
  const given=request.items[i],original=lines[i],next={...original};
  if(!given||HIST_ITEM_FIELDS.some(k=>typeof given[k]!=="string"||given[k].length>150))return {problem:"Enter valid item details."};
  if((given.mfg!==text(original.mfg)&&!iso(given.mfg))||(given.expiry!==text(original.expiry)&&!iso(given.expiry))||(iso(given.mfg)&&iso(given.expiry)&&given.mfg&&given.expiry&&given.mfg>given.expiry))return {problem:"Check manufacture and expiry dates."};
  for(const key of HIST_ITEM_FIELDS){
    const value=given[key]===text(original[key])?given[key]:given[key].trim();
    if(locked&&key!=="description"&&value!==text(original[key]))return {problem:"Posted bill item identity is locked. Remarks can still be updated."};
    if(value!==text(original[key])){changed(`${original.product} · ${labels[key]}`,original[key],value);next[key]=value;}
  }
  const qty=given.qty===undefined?num(original.qty):Number(given.qty),price=given.rate===undefined?billEditUnitPrice(row,original):Number(given.rate);
  const qtyChanged=Math.abs(qty-num(original.qty))>1e-7,priceChanged=Math.abs(price-billEditUnitPrice(row,original))>1e-5;
  if((qtyChanged||priceChanged||!Number.isFinite(qty)||!Number.isFinite(price))&&(!Number.isFinite(qty)||qty<=0||qty>1000000||!Number.isFinite(price)||price<0||price>100000000))return {problem:"Enter a valid positive quantity and non-negative unit price."};
  if(qtyChanged||priceChanged){
    financial=true;
    if(qtyChanged&&!imported&&text(original.batch)!==text(next.batch))return {problem:"Use the normal product return or stock adjustment when changing an existing batch."};
    if(priceChanged){
      if(imported&&num(original.sourceTax)!==0)return {problem:"A historical GST rate change needs a credit/debit note. Quantity may still be corrected at the recorded rate."};
      const products=(store.products??[]).filter(p=>sameFirm(p)&&p.name===original.product),batches=(store.batches??[]).filter(b=>sameFirm(b)&&b.product===original.product&&text(b.batchNo)===text(original.batch));
      // A historical import has no reliable catalogue mapping unless the source shop was verified.
      const mapped=!imported||(store.shop??[]).some(s=>sameFirm(s)&&[text(s.sourceFirm),text(s.shopName||s.name)].map(x=>x.trim().toLowerCase()).includes(text(row.sourceFirm).trim().toLowerCase()));
      const cap=products.length===1&&num(products[0].mrp)>0?num(products[0].mrp):0;
      const limit=text(original.batch)?batches.length===1&&num(batches[0].mrp)>0?Math.min(cap,num(batches[0].mrp)):0:cap;
      const currentRate=billEditUnitPrice(row,original);
      const controlled=/urea|carbamide/i.test(original.product)||products[0]?.subsidised===true||text(products[0]?.hsn).startsWith("310210");
      const sameIdentity=HIST_ITEM_FIELDS.filter(k=>k!=="description").every(k=>text(next[k])===text(original[k]));
      // A downward adjustment in the imported working copy reduces the already
      // recorded obligation. It is not a new sale, tax invoice or permission to
      // charge a price beyond MRP. Never increase quantity or alter its batch here.
      const downward=imported&&!qtyChanged&&sameIdentity&&price<currentRate&&typeof original.sourceAmount==="number"&&roundMoney(price*qty)<=original.sourceAmount+.005&&(!mapped||limit<=0||price<=limit);
      const auditOriginal=row.originalImportedFinancial&&typeof row.originalImportedFinancial==="object"?(row.originalImportedFinancial as {lines?:Line[]}).lines?.[i]:undefined;
      // Exact reversal of an earlier downward working-copy edit, never an
      // increase above the immutable original source record or a controlled price.
      const restore=imported&&!controlled&&!qtyChanged&&sameIdentity&&auditOriginal&&text(auditOriginal.product)===text(original.product)&&text(auditOriginal.batch)===text(original.batch)&&num(auditOriginal.sourceTax)===0&&num(auditOriginal.qty)===qty&&typeof auditOriginal.sourceAmount==="number"&&roundMoney(price*qty)===roundMoney(auditOriginal.sourceAmount)&&price===billEditUnitPrice(row,auditOriginal)&&price>currentRate&&num(original.sourceAmount)<num(auditOriginal.sourceAmount)&&(!mapped||limit<=0||price<=limit);
      if(price>currentRate&&controlled)return {problem:"Upward correction for subsidised products requires verified controlled pricing."};
      if(!downward&&!restore&&(!mapped||!(limit>0)||price>limit))return {problem:"Verify this product's selling-firm and batch MRP before increasing its price."};
      if(downward&&(!mapped||limit<=0))changes.push(original.product+" · downward working-copy amount only; source MRP not verified. Original invoice retained.");
      if(restore&&(!mapped||limit<=0))changes.push(original.product+" · exact restoration to the recorded source amount; no new price approved.");
    }
    changed(original.product+" · Quantity",original.qty,String(qty));
    changed(original.product+" · Unit price",billEditUnitPrice(row,original),String(price));
    next.qty=qty;
    if(imported){
      if(typeof original.sourceAmount!=="number"||typeof original.sourceTax!=="number"||!(num(original.qty)>0)||original.sourceAmount<original.sourceTax||original.sourceTax<0)return {problem:"Original item amount or tax is missing. Verify the source bill before changing the amount."};
      const gross=priceChanged?roundMoney(price*qty):roundMoney(original.sourceAmount*qty/original.qty);
      const tax=priceChanged?0:roundMoney(original.sourceTax*qty/original.qty);
      next.rate=price;next.sourceAmount=gross;next.sourceTax=tax;
      sourceAmountDelta=roundMoney(sourceAmountDelta+gross-original.sourceAmount);
      sourceTaxDelta=roundMoney(sourceTaxDelta+tax-original.sourceTax);
    }else{
      next.rate=priceChanged?price*(1-Math.min(100,Math.max(0,num(original.discountPercent)))/100)/(row.gstEnabled===false?1:1+num(original.gst)/100):original.rate;
      if(priceChanged&&original.listedUnitPrice!==undefined)next.listedUnitPrice=price;
      if(qtyChanged){
        stockDeltas.set(original.product,(stockDeltas.get(original.product)??0)+num(original.qty)-qty);
        if(original.batch){const key=JSON.stringify([original.product,original.batch]);batchDeltas.set(key,(batchDeltas.get(key)??0)+num(original.qty)-qty);}
      }
    }
  }
  nextLines.push(next);
 }
 if(additions.length){
   const catalog=historicalWorkingSaleCatalog(store,request.firmId,text(row.sourceFirm),correctedDate||todayIso());
   for(const given of additions){
     if(!given||HIST_ITEM_FIELDS.some(k=>typeof given[k]!=="string"||given[k].length>150))return {problem:"Enter valid details for the added product."};
     const batch=catalog.batches.find(b=>b.id===given.catalogBatchId&&b.product===given.newProduct&&text(b.batchNo)===given.batch&&text(b.unit)===given.newUnit);
     const product=catalog.products.find(p=>p.name===given.newProduct);
     if(!batch||!product)return {problem:"Choose the product and batch from this bill's firm."};
     if(text(batch.expiryDate)&&text(batch.expiryDate)<correctedDate)return {problem:"This batch expired before the bill date."};
     if(text(batch.mfgDate)&&text(batch.mfgDate)>correctedDate)return {problem:"This batch was manufactured after the bill date."};
     const qty=Number(given.qty),price=Number(given.rate),recordedRate=num(batch.sellPrice),gst=num(batch.gst);
     if(!given.qty?.trim()||!given.rate?.trim()||!Number.isFinite(qty)||qty<=0||qty>1000000||!Number.isFinite(price)||price<0||price>recordedRate+.00001||!Number.isFinite(gst)||gst<0||gst>100)return {problem:"Enter a valid quantity and a rate no higher than the recorded source rate."};
     if(!iso(given.mfg)||!iso(given.expiry)||given.mfg&&given.expiry&&given.mfg>given.expiry||given.mfg&&given.mfg>correctedDate||given.expiry&&given.expiry<correctedDate)return {problem:"Check the added product's manufacture and expiry dates."};
     const matchedShop=(store.shop??[]).filter(s=>sameFirm(s)&&[text(s.sourceFirm),text(s.shopName||s.name)].some(v=>v.trim().toLowerCase()===text(row.sourceFirm).trim().toLowerCase()));
     if(matchedShop.length===1){const caps=[...(store.products??[]).filter(p=>sameFirm(p)&&p.name===given.newProduct).map(p=>num(p.mrp)),...(store.batches??[]).filter(b=>sameFirm(b)&&b.product===given.newProduct&&text(b.batchNo)===given.batch).map(b=>num(b.mrp))].filter(n=>n>0);if(caps.length&&price>Math.min(...caps))return {problem:"The added product rate exceeds the recorded MRP."};}
     const gross=roundMoney(qty*price),tax=roundMoney(gross-gross/(1+gst/100));
     nextLines.push({product:text(given.newProduct),unit:text(given.newUnit),batch:given.batch,lot:given.lot,mfg:given.mfg,expiry:given.expiry,company:given.company,description:given.description,qty,rate:price,gst,sourceAmount:gross,sourceTax:tax});
     sourceAmountDelta=roundMoney(sourceAmountDelta+gross);sourceTaxDelta=roundMoney(sourceTaxDelta+tax);financial=true;
     changes.push(`Added product: ${given.newProduct} · ${given.batch||"Batch not recorded"} · Qty ${qty} × ${money(price)} = ${money(gross)}`);
   }
 }
 if(!changes.length)return {problem:"No bill details changed."};
 updated.lines=nextLines;
 updated.historicalDetailsVersion=request.version+1;updated.historicalLastEditId=request.id;
 const snapshotKey=row.sourceImport===true?"originalImportedDetails":"originalBillDetails";updated[snapshotKey]=row[snapshotKey]??{biller:row.biller,time:row.time,notes:row.notes,date:row.date,saleType:row.saleType,placeOfSupply:row.placeOfSupply,copies:row.copies,billImage:row.billImage,billImageName:row.billImageName,items:lines.map(l=>Object.fromEntries(HIST_ITEM_FIELDS.map(k=>[k,l[k]])))};
 // Imported sales were not originally posted to demo inventory. Reconcile only
 // their working-copy quantity changes in the separate source-firm stock ledger.
 const historicalStockChanges=imported?historicalBillStockChanges(lines,nextLines):[];
 if(historicalStockChanges.length){
   const stockPlan=historicalStockChangePlan(store,row,historicalStockChanges);
   if(stockPlan.problem)return {problem:stockPlan.problem};
   for(const e of stockPlan.entries)changes.push(`Working stock ${e.product} · ${e.batch||"batch not recorded"}: ${e.before===null?"Opening not entered":e.before} → ${e.after===null?`pending ${e.delta>=0?"+":""}${e.delta}`:e.after}`);
 }
 const beforeTotal=totalsOf(row).total,beforeDue=dueOf(row);
 if(financial){
   if(imported){
     updated.historicalAmountDelta=roundMoney(num(row.historicalAmountDelta)+sourceAmountDelta);
     updated.historicalTaxDelta=roundMoney(num(row.historicalTaxDelta)+sourceTaxDelta);
     updated.historicalTaxableDelta=roundMoney(num(row.historicalTaxableDelta)+sourceAmountDelta-sourceTaxDelta);
     updated.originalImportedFinancial=row.originalImportedFinancial??{total:row.sourceTotal,due:row.sourceDue,paid:row.paid,tax:row.sourceTax,taxable:row.sourceTaxable,lines};
   }else updated.originalBillFinancial=row.originalBillFinancial??{total:beforeTotal,due:beforeDue,paid:row.paid,lines};
   const delta=roundMoney(totalsOf(updated).total-beforeTotal);
   if(beforeDue+delta<-.005)return {problem:"The revised bill is less than the money already received. Use Return / Refund to account for the excess."};
   if(totalsOf(updated).total<0||!Number.isFinite(totalsOf(updated).total)||Math.abs(dueOf(updated)-roundMoney(beforeDue+delta))>.005)return {problem:"The revised total and remaining balance do not tally."};
   if((imported?historicalGrossCollectableBalance(store,customers[0]):num(customers[0].balance))+.005<beforeDue && beforeDue>0)return {problem:"The farmer account and bill balance do not tally. Reconcile before editing money."};
   for(const [name,change] of stockDeltas){
     const matches=(store.products??[]).filter(p=>sameFirm(p)&&p.name===name);
     if(matches.length!==1||!Number.isFinite(num(matches[0].stock))||num(matches[0].stock)+change<-.000001)return {problem:"Insufficient or unverified product stock for "+name+"."};
   }
   for(const [key,change] of batchDeltas){
     const [product,batch]=JSON.parse(key),matches=(store.batches??[]).filter(b=>sameFirm(b)&&b.product===product&&b.batchNo===batch);
     if(matches.length!==1||num(matches[0].qty)+change<-.000001)return {problem:"Insufficient or unverified batch stock for "+product+" · "+batch+"."};
     if(change<0&&text(matches[0].expiryDate)&&text(matches[0].expiryDate)<todayIso())return {problem:"Cannot increase quantity from an expired batch."};
   }
   updated.status=dueOf(updated)<=0?"Paid":num(row.paid)+(imported?num(row.historicalPaymentApplied):0)>0?"Partial":"Credit";
   changed("Bill amount",money(beforeTotal),money(totalsOf(updated).total));changed("Balance due",money(beforeDue),money(dueOf(updated)));
   changed("Farmer balance",money(customers[0].balance),money(roundMoney(num(customers[0].balance)+delta)));
   
 }
 if(updated.paid!==row.paid||updated.sourceDue!==row.sourceDue||updated.sourceTotal!==row.sourceTotal||(!financial&&(totalsOf(updated).total!==beforeTotal||dueOf(updated)!==beforeDue)))return {problem:"Original payment and source values must stay unchanged."};
 return {row,updated,changes,problem:"",financial,identity,delta:roundMoney(totalsOf(updated).total-beforeTotal),customer:financial?customers[0]:undefined,stockDeltas,batchDeltas,historicalStockChanges};
}
export function applyHistoricalBillEdit(store:Store,request:HistoricalBillEditRequest,by:string,at:string):Store{
 const plan=historicalEditPlan(store,request);if(!plan.updated||!plan.row)return store;
 const effectivePaid=num(plan.row.paid)+(plan.row.sourceImport===true?num(plan.row.historicalPaymentApplied):0);
 const updated={...plan.updated,history:[...(Array.isArray(plan.row.history)?plan.row.history:[]),{at,by,what:plan.identity?"Invoice farmer or firm corrected":plan.financial?"Bill amount corrected":plan.row.sourceImport===true?"Imported bill details edited":"Posted bill details edited",details:[...plan.changes!,`Reason: ${request.reason.trim()}`,plan.financial?`Payment unchanged — ${money(effectivePaid)}; difference ${money(plan.delta)}`:`Financial values unchanged — bill ${money(totalsOf(plan.row).total)}, paid ${money(effectivePaid)}, due ${money(dueOf(plan.row))}`]}]};
 if(plan.identity)return applyBillIdentity(store,plan.row,updated,plan.identity,request,by,at);
 let result:Store={...store,"sales-invoices":(store["sales-invoices"]??[]).map(row=>row===plan.row?updated:row)};
 if(plan.row.sourceImport===true&&plan.historicalStockChanges?.length){
   const stockResult=applyHistoricalStockMovement(result,plan.row,"bill-edit:"+request.id,"Test bill stock correction",plan.historicalStockChanges,by,at,request.reason.trim());
   // A net-zero movement is fine; otherwise a duplicate/failed write must not post money.
   if(stockResult===result&&historicalStockChangePlan(result,plan.row,plan.historicalStockChanges).entries.length)return store;
   result=stockResult;
 }
 if(!plan.financial)return result;
 const firm=request.firmId,delta=plan.delta??0;
 return {...result,customers:(store.customers??[]).map(c=>c===plan.customer?{...c,...(c.sourceImport===true?{originalImportedBalance:c.originalImportedBalance??c.balance}:{}),balance:roundMoney(num(c.balance)+delta),history:[...(Array.isArray(c.history)?c.history:[]),{at,by,what:"Bill amount corrected",details:[`Bill ${text(plan.row!.no)}`,`Account balance: ${money(c.balance)} → ${money(roundMoney(num(c.balance)+delta))}`,`Reason: ${request.reason.trim()}`]}]}:c),
 products:(store.products??[]).map(p=>returnFirmKey(p)===firm&&plan.stockDeltas?.has(text(p.name))?{...p,stock:num(p.stock)+(plan.stockDeltas.get(text(p.name))??0)}:p),
 batches:(store.batches??[]).map(b=>{const key=JSON.stringify([text(b.product),text(b.batchNo)]);return returnFirmKey(b)===firm&&plan.batchDeltas?.has(key)?{...b,qty:num(b.qty)+(plan.batchDeltas.get(key)??0)}:b;})};
}
