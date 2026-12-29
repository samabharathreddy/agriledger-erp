import {linesOf,num,text,totalsOf} from "./format";
import {ledgerBill} from "./farmer-ledger-model";
import {receiptFirm} from "./payment-receipt";
import type {Row,Store} from "./types";
import {G_STATES,G_SUPPLY_TYPES,G_UQC,gReferenceSyntax} from "./ginvoice";
export function importedGInvoiceReviewData(store:Store,firm:string,id:string){
 const original=(store["sales-invoices"]??[]).find(r=>r.sourceImport===true&&receiptFirm(r)===firm&&r.id===id);
 if(!original)return null;
 const t=totalsOf(original),b=ledgerBill(original);
 return {kind:"Imported source review - NOT IRP JSON",notSubmitted:true,notPortalVerified:true,sourceFirm:text(original.sourceFirm)||"Not recorded",
  originalInvoice:text(original.no),originalDate:text(original.date),customer:text(original.customer),
  status:text(original.status),recordedTotal:t.total,recordedTaxable:t.taxable,recordedGst:t.tax,recordedTaxDifference:Math.round((t.total-t.taxable-t.tax)*100)/100,
  returned:b.returned,settled:b.settled,due:b.due,items:linesOf(original).map(l=>({name:l.product,batch:text(l.batch),qty:num(l.qty),unit:text(l.unit),recordedAmount:l.sourceAmount??null,recordedTax:l.sourceTax??null})),
  requiredReview:["Verify original supplier/source firm GSTIN and buyer details","Verify actual GST rates, taxable amounts and any credit notes against original documents","Confirm invoice eligibility and any IRP reference externally."]};
}

export const IMPORTED_G_REVIEW="imported-ginvoice-reviews";
export const IMPORTED_G_FIELDS=["sellerGstin","sellerName","sellerAddress","sellerCity","sellerPin","sellerStateCode","buyerGstin","buyerName","buyerAddress","buyerCity","buyerPin","buyerStateCode","supplyType","placeOfSupplyCode","transporter","transporterId","vehicleNo","distanceKm","ewayBillNo","ewayDate","irn","ackNo","ackDate"] as const;
export type ImportedGField=typeof IMPORTED_G_FIELDS[number];
const clean=(v:unknown)=>text(v).trim();
const sourceFingerprint=(source:Row)=>JSON.stringify([source.id,source.sourceFirm,source.no,source.date,source.customer,totalsOf(source),linesOf(source)]);
const state=(v:unknown)=>G_STATES.find(([code,name])=>code===clean(v)||name.toLowerCase()===clean(v).toLowerCase())?.[0]||"";
export function importedGReviewDraft(store:Store,firm:string,source:Row):Row{
 const sourceFirm=clean(source.sourceFirm),sourceKey=sourceFirm.toLowerCase();
 const shops=(store.shop??[]).filter(s=>receiptFirm(s)===firm&&sourceKey&&[clean(s.sourceFirm),clean(s.shopName||s.name)].some(v=>v.toLowerCase()===sourceKey));
 const seller=shops.length===1?shops[0]:undefined;
 const buyers=(store.customers??[]).filter(r=>r.sourceImport===true&&receiptFirm(r)===firm&&r.name===source.customer);
 const buyer=buyers.length===1?buyers[0]:undefined;
 const sellerGstin=clean(source.sellerGstin||seller?.gstin),buyerGstin=clean(source.buyerGstin||buyer?.gstin);
 return {id:"imported-g-review:"+JSON.stringify([firm,source.id]),firmId:firm,sourceInvoiceId:source.id,sourceFirm,invoiceNo:clean(source.no),customer:clean(source.customer),sourceFingerprint:sourceFingerprint(source),status:"Draft",version:0,
  no:"REVIEW-"+clean(source.no),sellerName:clean(source.sellerName||seller?.shopName||sourceFirm),sellerGstin,sellerAddress:clean(source.sellerAddress||seller?.gstAddress||seller?.registeredAddress||seller?.address),sellerCity:clean(source.sellerCity||seller?.town),sellerPin:clean(source.sellerPin||seller?.pin),sellerStateCode:state(source.sellerStateCode||seller?.state)||(sellerGstin.length===15?sellerGstin.slice(0,2):""),
  buyerName:clean(source.buyerName||source.customer),buyerGstin,buyerAddress:clean(source.buyerAddress||buyer?.address),buyerCity:clean(source.buyerCity||buyer?.village),buyerPin:clean(source.buyerPin||buyer?.pin),buyerStateCode:state(source.buyerStateCode||buyer?.state)||(buyerGstin.length===15?buyerGstin.slice(0,2):""),
  supplyType:G_SUPPLY_TYPES.includes(source.supplyType as typeof G_SUPPLY_TYPES[number])?source.supplyType:"",placeOfSupplyCode:state(source.placeOfSupplyCode||source.placeOfSupply),reverseCharge:source.reverseCharge===true,
  transporter:clean(source.transporter),transporterId:clean(source.transporterId),vehicleNo:clean(source.vehicleNo),distanceKm:clean(source.distanceKm),ewayBillNo:clean(source.ewayBillNo),ewayDate:clean(source.ewayDate),irn:"",ackNo:"",ackDate:"",
  itemReview:linesOf(source).map(l=>({hsn:clean((l as {hsn?:string}).hsn),uqc:clean((l as {uqc?:string}).uqc)||G_UQC[clean(l.unit).toLowerCase()]||""}))};
}
export function importedGReviewChanged(store:Store,review:Row){
 const source=(store["sales-invoices"]??[]).find(r=>r.sourceImport===true&&r.id===review.sourceInvoiceId&&receiptFirm(r)===receiptFirm(review)&&clean(r.sourceFirm)===clean(review.sourceFirm));
 return !source||sourceFingerprint(source)!==review.sourceFingerprint;
}
export function saveImportedGReview(store:Store,request:Row,by:string,at:string):Store{
 const source=(store["sales-invoices"]??[]).find(r=>r.sourceImport===true&&r.id===request.sourceInvoiceId&&receiptFirm(r)===receiptFirm(request)&&clean(r.sourceFirm)===clean(request.sourceFirm));
 if(!source||sourceFingerprint(source)!==request.sourceFingerprint)return store;
 const initial=importedGReviewDraft(store,receiptFirm(request),source);
 if(request.id!==initial.id||!clean(request.no)||clean(request.no).length>100||!Array.isArray(request.itemReview)||request.itemReview.length!==linesOf(source).length)return store;
 const existing=(store[IMPORTED_G_REVIEW]??[]).find(r=>r.id===request.id);
 if((existing?num(existing.version):0)!==num(request.version)||existing&&existing.status==="External reference recorded")return store;
 const values:Record<string,string>={};
 for(const k of IMPORTED_G_FIELDS){const v=clean(request[k]);if(v.length>(k.endsWith("Address")?300:120))return store;values[k]=v;}
 if(values.supplyType&&!G_SUPPLY_TYPES.includes(values.supplyType as typeof G_SUPPLY_TYPES[number]))return store;
 for(const k of ["sellerStateCode","buyerStateCode","placeOfSupplyCode"])if(values[k]&&!G_STATES.some(([code])=>code===values[k]))return store;
 const items=request.itemReview.map((v:unknown)=>{const item=v as {hsn?:string;uqc?:string};return {hsn:clean(item?.hsn),uqc:clean(item?.uqc)};});
 if(items.some(v=>!/^\d{0,8}$/.test(v.hsn)||!/^[A-Za-z0-9]{0,3}$/.test(v.uqc)))return store;
 const hasReference=request.status==="External reference recorded";
 if(hasReference&&!gReferenceSyntax({...request,...values}))return store;
 const next:Row={...initial,...values,...(!hasReference?{irn:"",ackNo:"",ackDate:""}:{}),no:clean(request.no),reverseCharge:request.reverseCharge===true,itemReview:items,version:num(request.version)+1,status:hasReference?"External reference recorded":"Draft",notSubmitted:true,notPortalVerified:true,sourceImport:false,
  history:[...(Array.isArray(existing?.history)?existing.history:[]),{at,by,what:hasReference?"External reference recorded locally":"Imported G-Invoice review saved",details:[`Original bill ${clean(source.no)} · ${clean(source.sourceFirm)}`,"No sale, stock, payment or GST filing changed."]}]};
 return {...store,[IMPORTED_G_REVIEW]:[next,...(store[IMPORTED_G_REVIEW]??[]).filter(r=>r.id!==next.id)]};
}
