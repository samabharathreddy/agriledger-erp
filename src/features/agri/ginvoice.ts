import { dueOf, lineTax, lineTaxable, linesOf, nextNumber, num, text, totalsOf, uid } from "./format";
import type { Line, Row, Store } from "./types";
import { linkedReturns } from "./return-plan";

/** G-Invoice is a local document workspace, never a second sale nor an IRP API. */
export const G_MODULE = "e-invoices";
export const G_STATUS = { draft: "Draft", review: "Review exported", reference: "Portal reference recorded", archive: "Locally archived" } as const;
export const G_STATES = [
  ["01","Jammu and Kashmir"],["02","Himachal Pradesh"],["03","Punjab"],["04","Chandigarh"],["05","Uttarakhand"],["06","Haryana"],["07","Delhi"],["08","Rajasthan"],["09","Uttar Pradesh"],["10","Bihar"],["11","Sikkim"],["12","Arunachal Pradesh"],["13","Nagaland"],["14","Manipur"],["15","Mizoram"],["16","Tripura"],["17","Meghalaya"],["18","Assam"],["19","West Bengal"],["20","Jharkhand"],["21","Odisha"],["22","Chhattisgarh"],["23","Madhya Pradesh"],["24","Gujarat"],["26","Dadra and Nagar Haveli and Daman and Diu"],["27","Maharashtra"],["29","Karnataka"],["30","Goa"],["31","Lakshadweep"],["32","Kerala"],["33","Tamil Nadu"],["34","Puducherry"],["35","Andaman and Nicobar Islands"],["36","Telangana"],["37","Andhra Pradesh"],["38","Ladakh"],
] as const;
export const G_SUPPLY_TYPES = ["B2B","B2C","SEZWP","SEZWOP","EXPWP","EXPWOP","DEXP"] as const;
export const G_UQC = { bag:"BAG", bottle:"BTL", packet:"PAC", tin:"TIN", kg:"KGS", litre:"LTR", liter:"LTR", piece:"PCS", pcs:"PCS", nos:"NOS", kgs:"KGS", ltr:"LTR", btl:"BTL", pac:"PAC" } as Record<string,string>;
export type GLine = Line & { hsn?: string; uqc?: string };
export type GIssue = { field: string; message: string };
const clean = (v:unknown) => text(v).trim();
const upper = (v:unknown) => clean(v).toUpperCase();
const round = (v:number) => Math.round((v + 1e-8) * 100) / 100;
const stateCode = (v:unknown) => G_STATES.find(([code,name]) => code === clean(v) || name.toLowerCase() === clean(v).toLowerCase())?.[0] || "";
export const gstinSyntax = (v:unknown) => /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][0-9A-Z]{3}$/.test(upper(v)) && !!stateCode(upper(v).slice(0,2));
const isDate = (v:unknown) => { const s=clean(v); if (!/^\d{4}-\d{2}-\d{2}$/.test(s))return false; const d = new Date(s + "T00:00:00Z"); return !Number.isNaN(d.valueOf())&&d.toISOString().slice(0,10)===s; };
const dmy = (v:unknown) => clean(v).split("-").reverse().join("/");
export const gLines = (row:Row):GLine[] => linesOf(row) as GLine[];
export const gSourceProblem = (source?: Row):string => !source ? "Choose an original sale invoice first." : source.status === "Cancelled" ? "The original sale is cancelled. A G-Invoice cannot be prepared." : source.status==="Draft" ? "Post the original sale before preparing its G-Invoice." : source.gstEnabled === false ? "The original sale is No GST. G-Invoice is not applicable." : !clean(source.no) || !gLines(source).length ? "The original sale has no invoice number or item rows." : "";
export const eligibleGSales = (store:Store) => (store["sales-invoices"]??[]).filter(row=>!gSourceProblem(row));
export function resolveGSource(store:Store, input?: Record<string,unknown>):Row|undefined {
  const list = store["sales-invoices"]??[];
  if (input?.sourceInvoiceId) return list.find(row => row.id === input.sourceInvoiceId);
  const no = clean(input?.invoiceNo);
  if (!no) return undefined;
  const matches = list.filter(row => text(row.no) === no && (!input?.customer || text(row.customer) === text(input.customer)) && (!input?.date || clean(row.date)===clean(input.date)));
  return matches.length===1?matches[0]:undefined;
}
export const findGLinked = (store:Store, source:Row):Row[] => {
  const sales = store["sales-invoices"]??[];
  const sameNo = sales.filter(row => clean(row.no) === clean(source.no));
  // Old records used number only: reuse only if the number identifies one sale.
  return (store[G_MODULE]??[]).filter(row => row.sourceInvoiceId ? row.sourceInvoiceId===source.id : sameNo.length===1 && clean(row.invoiceNo)===clean(source.no));
};
export function gSourceFingerprint(row:Row) {
  return JSON.stringify({ no:clean(row.invoiceNo||row.no), date:clean(row.date), customer:clean(row.customer), billTo:clean(row.billTo), gstEnabled:row.gstEnabled!==false, placeOfSupply:clean(row.placeOfSupply), reverseCharge:row.reverseCharge===true,
    lines:gLines(row).map(line=>({product:line.product,batch:clean(line.batch),qty:num(line.qty),rate:num(line.rate),gst:num(line.gst),unit:clean(line.unit),expiry:clean(line.expiry),mfg:clean(line.mfg),lot:clean(line.lot),company:clean(line.company)})),
    discount:num(row.discount),freight:num(row.freight),interestIncluded:row.interestIncluded===true,interest:row.interestIncluded===true?num(row.interest):0,roundOffOn:row.roundOffOn!==false });
}
const financialFingerprint = (row:Row) => JSON.stringify({
  no:clean(row.invoiceNo||row.no),date:clean(row.date),customer:clean(row.customer),billTo:clean(row.billTo),gstEnabled:row.gstEnabled!==false,
  lines:gLines(row).map(line=>({product:line.product,batch:clean(line.batch),qty:num(line.qty),rate:num(line.rate),gst:num(line.gst),expiry:clean(line.expiry),mfg:clean(line.mfg),lot:clean(line.lot),company:clean(line.company)})),
  discount:num(row.discount),freight:num(row.freight),interestIncluded:row.interestIncluded===true,interest:row.interestIncluded===true?num(row.interest):0,roundOffOn:row.roundOffOn!==false
});
export const gSourceChanged = (source:Row|undefined, record:Row):boolean => !!source && (
  (clean(record.sourceFingerprint) && clean(record.sourceFingerprint) !== gSourceFingerprint(source)) ||
  financialFingerprint(record) !== financialFingerprint(source)
);

/** Snapshot exact quantities/rates/taxes/discounts from the saved sale; do not
 * recalculate using today's price, stock or discount settings. HSN/UQC metadata may be reviewed. */
export function makeGInvoice(store:Store, source:Row, previous?:Row):Row {
  const firm=text(source.firmId)||"main", seller=(store.shop??[]).find(row=>(text(row.firmId)||"main")===firm)??(firm==="main"?(store.shop??[])[0]:undefined);
  const buyers=(store.customers??[]).filter(r=>(text(r.firmId)||"main")===firm&&(source.customerId?r.id===source.customerId:r.name===source.customer));const buyer=buyers.length===1?buyers[0]:undefined;
  const linked=findGLinked(store,source);
  if (!previous && linked.length) return linked[0];
  const buyerGstin = upper(source.buyerGstin || buyer?.gstin), sellerGstin = upper(source.sellerGstin || seller?.gstin);
  const possession = clean(source.placeOfSupply) || clean(buyer?.state) || clean(seller?.state);
  const sellerCode = stateCode(sellerGstin.slice(0,2)) || stateCode(seller?.state);
  const buyerCode = stateCode(buyerGstin.slice(0,2)) || stateCode(buyer?.state);
  const placeCode = stateCode(possession) || buyerCode || sellerCode;
  const productRows=store.products??[];
  const lines=gLines(source).map(line=>{
    const product=productRows.find(row=>row.name===line.product);
    const unit=clean(line.unit||product?.unit);
    return {...line, ...(unit ? {unit} : {}), hsn:clean(line.hsn||product?.hsn), uqc:upper(line.uqc||G_UQC[unit.toLowerCase()]||"")};
  });
  const base:Row = {
    id:previous?.id||uid(),no:previous?.no||nextNumber(store[G_MODULE]??[],"no","EI"),
    sourceInvoiceId:source.id,firmId:firm,invoiceNo:clean(source.no),date:clean(source.date), customer:source.customer, billTo:source.billTo,
    sellerName:clean(seller?.gstLegalName||seller?.legalName||seller?.shopName||seller?.name),
    sellerGstin, sellerAddress:clean(seller?.gstAddress||seller?.address), sellerCity:clean(seller?.town||seller?.city),sellerPin:clean(seller?.pin),sellerStateCode:sellerCode,
    buyerName:clean(source.billTo||buyer?.gstLegalName||buyer?.legalName||source.customer), buyerGstin,
    buyerAddress:clean(source.buyerAddress||buyer?.address)||[buyer?.village,buyer?.mandal,buyer?.district].map(clean).filter(Boolean).join(", "),
    buyerCity:clean(source.buyerCity||buyer?.town||buyer?.city||buyer?.village), buyerPin:clean(source.buyerPin||buyer?.pin), buyerStateCode:buyerCode,
    supplyType:buyerGstin?"B2B":"B2C", placeOfSupply:possession,placeOfSupplyCode:placeCode,
    lines, discount:num(source.discount), freight:num(source.freight), interest:num(source.interest), interestIncluded:source.interestIncluded===true,
    roundOffOn:source.roundOffOn!==false, gstEnabled:true,reverseCharge:source.reverseCharge===true, paid:num(source.paid),
    returnedAmount:num(source.returnedAmount), payMode:source.payMode, previousBalance:source.previousBalance,
    transporter:clean(source.transporter),transporterId:upper(source.transporterId),vehicleNo:upper(source.vehicleNo),distanceKm:source.distanceKm??"",
    ewayBillNo:clean(source.ewayBillNo),ewayDate:clean(source.ewayDate), notes:clean(source.notes), status:G_STATUS.draft,
    irn:"",ackNo:"",ackDate:"", sourceFingerprint:gSourceFingerprint(source), verifiedOnPortal:false
  };
  // An explicit refresh preserves review fields, but real financial data always comes from source.
  if (previous) {
    const keys = ["sellerName","sellerGstin","sellerAddress","sellerCity","sellerPin","sellerStateCode","buyerName","buyerGstin","buyerAddress","buyerCity","buyerPin","buyerStateCode","supplyType","placeOfSupplyCode","transporter","transporterId","vehicleNo","distanceKm","ewayBillNo","ewayDate","history"] as const;
    keys.forEach(k=>{if(previous[k]!==undefined && previous[k]!=="")base[k]=previous[k];});
    if(previous.legacyPortalFields)base.legacyPortalFields=previous.legacyPortalFields;
    if(previous.irn||previous.ackNo)base.legacyPortalFields={irn:previous.irn,ackNo:previous.ackNo,ackDate:previous.ackDate,previousStatus:previous.status};
  }
  return base;
}
export const gIsArchived = (record?:Row) => record?.status===G_STATUS.archive||record?.status==="Cancelled";
export const gHasReference = (record?:Row) => record?.status===G_STATUS.reference||record?.status==="IRN generated"||Boolean(record?.irn||record?.ackNo);
export const gReferenceSyntax = (row:Row):boolean => /^[0-9a-f]{64}$/i.test(clean(row.irn)) && /^\d{1,15}$/.test(clean(row.ackNo)) && isDate(row.ackDate);

/** Local preparation checks only: real IRP eligibility and validation cannot be inferred by this app. */
export function gReviewIssues(row:Row, source?:Row, store?:Store):GIssue[] {
  const errors:GIssue[]=[];
  const add=(field:string,message:string)=>errors.push({field,message});
  const problem=gSourceProblem(source);
  if (problem) add("source",problem);
  if (gIsArchived(row)) add("source","The review is locally archived.");
  if (gSourceChanged(source,row)) add("source","The original sale changed. Refresh the draft or review the mismatch before export.");
  if (!/^[1-9A-Z][A-Z0-9/-]{0,15}$/i.test(clean(row.invoiceNo))) add("invoiceNo","Original invoice number is not a valid 1–16 character document number. Review it with your accountant; do not renumber a posted sale here.");
  if (!isDate(row.date)) add("date","Original invoice date is invalid.");
  if (row.supplyType!=="B2B") add("supplyType","Only domestic B2B JSON preparation is supported. Save or print a local review for other supply types.");
  if (!gstinSyntax(row.sellerGstin)) add("sellerGstin","Seller GSTIN format is incomplete or invalid.");
  if (!gstinSyntax(row.buyerGstin)) add("buyerGstin","Buyer GSTIN format is incomplete or invalid for B2B.");
  if (clean(row.sellerGstin)&&upper(row.sellerGstin)===upper(row.buyerGstin)) add("buyerGstin","Buyer and seller GSTIN must not be the same for this review.");
  if(store&&source&&gLookupSavedGstin(store,row.buyerGstin,"buyer",source).kind==="mismatch")add("buyerGstin","The entered GSTIN is linked to a different saved customer; review the original sale.");
  for (const side of ["seller","buyer"] as const) {
    const label=side==="seller"?"Seller":"Buyer";
    if (clean(row[side+"Name"]).length<3) add(side+"Name",label+" legal name is required.");
    if (clean(row[side+"Address"]).length<3) add(side+"Address",label+" address is required.");
    if (clean(row[side+"City"]).length<3) add(side+"City",label+" locality/city is required.");
    if (!/^\d{6}$/.test(clean(row[side+"Pin"]))) add(side+"Pin",label+" 6-digit PIN is required.");
    const code=clean(row[side+"StateCode"]);
    if (!stateCode(code)) add(side+"StateCode",label+" state code is required.");
    else if (gstinSyntax(row[side+"Gstin"]) && code !== upper(row[side+"Gstin"]).slice(0,2)) add(side+"StateCode",label+" state code does not match GSTIN.");
  }
  if (!stateCode(row.placeOfSupplyCode)) add("placeOfSupplyCode","Place of supply state code is required.");
  else if (source&&stateCode(source.placeOfSupply)&&stateCode(source.placeOfSupply)!==clean(row.placeOfSupplyCode)) add("placeOfSupplyCode","Place of supply differs from the original invoice. Review the sale before export.");
  if (row.reverseCharge) add("reverseCharge","Reverse-charge tax treatment needs external review; this workspace does not prepare its IRP JSON.");
  const lines=gLines(row);
  if (!lines.length) add("lines","At least one original item is required.");
  lines.forEach((line,i)=>{
    if (!line.product||num(line.qty)<=0||num(line.rate)<0||num(line.gst)<0) add("lines","Item "+(i+1)+" has incomplete source amounts or quantity.");
    if (!/^\d{4,8}$/.test(clean(line.hsn))) add("lines","Item "+(i+1)+": review the HSN code.");
    if (!/^[A-Z]{3}$/.test(upper(line.uqc))) add("lines","Item "+(i+1)+": review the UQC.");
  });
  if (totalsOf(row).total<0) add("lines","Invoice total is negative.");
  if (num(row.returnedAmount)>0||num(source?.returnedAmount)>0||(source&&store&&linkedReturns(store,source).length>0)) add("source","A return is linked to the original invoice. Reconcile the credit note externally before preparing JSON.");
  return errors;
}
export function gTaxBreakdown(row:Row) {
  // Reflect the saved supply jurisdiction, not the buyer's address alone.
  const interstate=!!stateCode(row.sellerStateCode)&&!!stateCode(row.placeOfSupplyCode)&&clean(row.sellerStateCode)!==clean(row.placeOfSupplyCode);
  const totals=totalsOf(row);
  const lines=gLines(row);
  const tax = round(lines.reduce((s,line)=>s+round(lineTax(line)),0)), first=round(lines.reduce((s,line)=>s+round(round(lineTax(line))/2),0));
  const taxable=round(lines.reduce((s,line)=>s+round(lineTaxable(line)),0));
  const charges=round(num(row.freight)+(row.interestIncluded===true?num(row.interest):0));
  return { ...totals, taxable, tax, total:round(totals.total), discount:round(num(row.discount)), charges, roundOff:round(totals.total-taxable-tax+num(row.discount)-charges),
    interstate, igst:interstate?tax:0,cgst:interstate?0:first,sgst:interstate?0:round(tax-first) };
}

/** Export a B2B schema-shaped *draft* for user review only. No IRN, Ack or
 * signed QR fields are sent/generated. The portal must validate independently. */
export function gBuildReviewPayload(row:Row, source?:Row,store?:Store) {
  const issues=gReviewIssues(row,source,store);
  if (issues.length) return {issues,payload:null};
  const taxes=gTaxBreakdown(row);
  const items=gLines(row).map((line,i)=>{
    const ass=round(lineTaxable(line)),tax=round(lineTax(line)),first=round(tax/2);
    return {SlNo:String(i+1),PrdDesc:line.product,IsServc:"N",HsnCd:clean(line.hsn),Qty:num(line.qty),Unit:upper(line.uqc),UnitPrice:num(line.rate),TotAmt:ass,Discount:0,AssAmt:ass,GstRt:num(line.gst),IgstAmt:taxes.interstate?tax:0,CgstAmt:taxes.interstate?0:first,SgstAmt:taxes.interstate?0:round(tax-first),TotItemVal:round(ass+tax)};
  });
  const sum=(key:"AssAmt"|"IgstAmt"|"CgstAmt"|"SgstAmt")=>round(items.reduce((s,item)=>s+item[key],0));
  const ass=sum("AssAmt"),igst=sum("IgstAmt"),cgst=sum("CgstAmt"),sgst=sum("SgstAmt");
  const rounding=round(taxes.total-(ass+igst+cgst+sgst-taxes.discount+taxes.charges));
  // Preserve the source invoice total. Reject large discrepancy rather than hiding it as rounding.
  if (Math.abs(rounding)>1) return {issues:[{field:"lines",message:"Item/total rounding does not reconcile with the saved invoice. Review the original bill."}],payload:null};
  const payload={Version:"1.1",TranDtls:{TaxSch:"GST",SupTyp:"B2B",RegRev:"N"},
    DocDtls:{Typ:"INV",No:clean(row.invoiceNo),Dt:dmy(row.date)},
    SellerDtls:{Gstin:upper(row.sellerGstin),LglNm:clean(row.sellerName),Addr1:clean(row.sellerAddress),Loc:clean(row.sellerCity),Pin:Number(row.sellerPin),Stcd:clean(row.sellerStateCode)},
    BuyerDtls:{Gstin:upper(row.buyerGstin),LglNm:clean(row.buyerName),Addr1:clean(row.buyerAddress),Loc:clean(row.buyerCity),Pin:Number(row.buyerPin),Stcd:clean(row.buyerStateCode),Pos:clean(row.placeOfSupplyCode)},
    ItemList:items,
    ValDtls:{AssVal:ass,CgstVal:cgst,SgstVal:sgst,IgstVal:igst,Discount:taxes.discount,OthChrg:taxes.charges,RndOffAmt:rounding,TotInvVal:taxes.total}};
  return {issues:[],payload};
}

/** Current sale/credit-note facts are shown alongside a saved, immutable review snapshot. */
export function gLinkedSaleSummary(store:Store,review:Row){
 const source=resolveGSource(store,review);if(!source)return null;
 const returns=linkedReturns(store,source);
 const original=round(totalsOf(source).total);
 const posted=round(Math.max(0,num(source.returnedAmount))),linkedValue=round(returns.reduce((s,r)=>s+Math.max(0,totalsOf(r).total),0));
 const returned=posted;
 const net=round(Math.max(0,original-returned));
 return {source,returns,original,returned,net,paid:round(num(source.paid)),due:round(dueOf(source)),needsReconciliation:Math.abs(posted-linkedValue)>0.005&&returns.length>0};
}
export function gReviewNumberProblem(store:Store,row:Row):string{
 const no=clean(row.no);if(!no||no.length>40||!/^[A-Za-z0-9][A-Za-z0-9/_-]*$/.test(no))return "Enter an internal review reference (letters, digits, slash, underscore or hyphen; maximum 40 characters).";
 if((store[G_MODULE]??[]).some(r=>r.id!==row.id&&clean(r.no).toUpperCase()===no.toUpperCase()&&(text(r.firmId)||"main")===(text(row.firmId)||"main")))return "This G-Invoice review reference already exists.";
 return "";
}

export function gLookupSavedGstin(store:Store,value:unknown,side:"seller"|"buyer",source?:Row){
 const gstin=upper(value);const code=gstinSyntax(gstin)?gstin.slice(0,2):"";
 if(!code)return {kind:"invalid" as const,fields:{},message:"Enter a valid-format 15-character GSTIN."};
 const firm=text(source?.firmId)||"main";const pool=side==="seller"?(store.shop??[]):(store.customers??[]);
 const exact=pool.filter(r=>upper(r.gstin)===gstin&&(text(r.firmId)||"main")===firm);
 const stateFields={[side+"StateCode"]:code};
 if(exact.length!==1)return {kind:exact.length>1?"ambiguous" as const:"unknown" as const,fields:stateFields,message:exact.length>1?"Multiple saved records have this GSTIN. Review the registered address manually.":"No saved GSTIN match. Verify registered details on the official portal and enter them manually."};
 const row=exact[0];
 if(side==="buyer"&&source&&(source.customerId?row.id!==source.customerId:clean(row.name)!==clean(source.customer)))return {kind:"mismatch" as const,fields:stateFields,message:"GSTIN belongs to a different saved customer. Review the original sale; no address was copied."};
 const name=clean(row.gstLegalName||row.legalName||(side==="seller"?row.shopName:row.name)||row.name);
 const address=clean(row.gstAddress||row.registeredAddress||row.address)||[row.village,row.mandal||row.taluka,row.district].map(clean).filter(Boolean).join(", ");
 const city=clean(row.town||row.city||row.village),pin=clean(row.pin||row.pincode||row.pinCode);
 return {kind:"matched" as const,fields:{...stateFields,[side+"Name"]:name,[side+"Address"]:address,[side+"City"]:city,[side+"Pin"]:pin},message:"Loaded from your saved party profile. Review against GST registration; not portal-verified."};
}
