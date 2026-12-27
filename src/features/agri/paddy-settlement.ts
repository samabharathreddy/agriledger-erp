import { openInterestCharges } from "./interest-payments";
import { cropLinkedReceiptProblem, INTAKES } from "./crop-intake-model";
import { normalizeCropDetails,cropDetailsToDraft,cropQuantityForRate,type CropDetailDraft,type CropDetails } from "./crop-weighment";
import { num,text,todayIso,dueOf } from "./format";
import type { Row,Store } from "./types";
export const PADDY_MODE="Paddy settlement"; // legacy receipt mode
export const CROP_MODE="Crop settlement";
export const CROP_TYPES=["Paddy","Maize","Cotton","Chilli","Turmeric","Groundnut","Wheat","Gram","Pulses","Soybean","Sunflower","Other"] as const;
export const PADDY_PAYOUT_MODES=["Cash","UPI","Bank transfer"] as const;
type PayoutMode=typeof PADDY_PAYOUT_MODES[number];
export type PaddyDraft={details?:CropDetailDraft;crop?:string;cropOther?:string;quantity:string;unit:"kg"|"quintal";rate:string;deduction:string;deductionReason:string;slip:string;payoutStatus:"Pending"|"Paid";payoutMode:PayoutMode;payoutReference:string;confirmPaid:boolean};
export type PaddySettlement={details?:CropDetails;crop?:string;quantity:number;unit:"kg"|"quintal";rate:number;deduction:number;deductionReason:string;slip:string;gross:number;net:number;offset:number;remainingDue:number;payout:number;payoutStatus:"None"|"Pending"|"Paid";payoutMode?:PayoutMode;payoutReference?:string;payoutDate?:string};
export const blankPaddyDraft=():PaddyDraft=>({crop:"Paddy",cropOther:"",quantity:"",unit:"quintal",rate:"",deduction:"0",deductionReason:"",slip:"",payoutStatus:"Pending",payoutMode:"Cash",payoutReference:"",confirmPaid:false});
const round=(v:number)=>Math.round(v*100)/100;
const decimal=(n:number,places=2)=>Number.isFinite(n)&&Math.abs(n*10**places-Math.round(n*10**places))<0.00001;
const validDate=(v:string)=>/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v+"T00:00:00Z"))&&new Date(v+"T00:00:00Z").toISOString().slice(0,10)===v;
const ref=(v:unknown)=>text(v).trim().toUpperCase().replace(/\s+/g,"");
export function paddySettlementPlan(balance:number,input:PaddyDraft,date:string,today=todayIso()):{plan:PaddySettlement|null;problem:string}{
 let quantity=Number(input.quantity);const rate=Number(input.rate),deduction=Number(input.deduction||0);
 const fail=(problem:string)=>({plan:null,problem});
 if(!Number.isFinite(balance))return fail("Select a farmer with a verified account balance.");
 const crop=input.crop==="Other"?text(input.cropOther).trim():text(input.crop).trim();
 if(input.crop!==undefined&&(!crop||crop.length>80))return fail("Choose a crop or enter its actual name.");
 if(!validDate(date)||date>today)return fail("Choose a valid settlement date.");
 const detailResult=input.details?normalizeCropDetails(input.details):null;
 if(detailResult?.problem)return fail(detailResult.problem);
 const details=detailResult?.details;
 if(details)quantity=cropQuantityForRate(details.netKg,input.unit);
 if(!["kg","quintal"].includes(input.unit)||!decimal(quantity,details&&input.unit==="quintal"?5:3)||quantity<=0||quantity>1000000)return fail("Enter recorded crop weight (up to three decimals).");
 if(!decimal(rate)||rate<=0||rate>10000000)return fail("Enter the agreed rate per selected unit.");
 const gross=round(quantity*rate);
 if(!decimal(deduction)||deduction<0||deduction>=gross)return fail("Deduction must be less than the gross crop value.");
 if(deduction>0&&!input.deductionReason.trim())return fail("Enter the reason for any deduction.");
 const slip=input.slip.trim();if(!slip)return fail("Enter the actual weighing / purchase slip reference.");
 const net=round(gross-deduction),offset=round(Math.min(net,Math.max(0,balance))),payout=round(net-offset);
 if(!Number.isFinite(net)||net<=0)return fail("Enter a positive crop value.");
 if(payout>0&&input.payoutStatus==="Paid"){
  if(!PADDY_PAYOUT_MODES.includes(input.payoutMode))return fail("Choose the actual farmer payout method.");
  if(input.payoutMode!=="Cash"&&!input.payoutReference.trim())return fail("Enter the actual payout reference.");
  if(!input.confirmPaid)return fail("Confirm that the farmer was already paid the remaining amount.");
 }
 return {problem:"",plan:{...(crop?{crop}:{}),...(details?{details}:{}),quantity,unit:input.unit,rate,deduction,deductionReason:input.deductionReason.trim(),slip,gross,net,offset,remainingDue:round(Math.max(0,balance-offset)),payout,payoutStatus:payout===0?"None":input.payoutStatus==="Paid"?"Paid":"Pending",...(payout>0&&input.payoutStatus==="Paid"?{payoutMode:input.payoutMode,payoutReference:input.payoutReference.trim(),payoutDate:date}:{})}};
}
export function paddyOf(row:Row):PaddySettlement|null{
 const p=row.paddySettlement as PaddySettlement|undefined;
 return isPaddyReceipt(row)&&p&&p.offset===num(row.amount)&&Number.isFinite(p.payout)&&p.payout>=0?p:null;
}
export const isPaddyReceipt=(r:Row)=>r.mode===PADDY_MODE||r.mode===CROP_MODE;
export const cropName=(p:PaddySettlement|null|undefined)=>text(p?.crop)||"Paddy";
export function paddyReceiptProblem(store:Store,row:Row,today=todayIso()){
 if(row.cropIntakeId)return cropLinkedReceiptProblem(store,row,today);
 if(!isPaddyReceipt(row))return row.paddySettlement?"Crop details require Crop settlement mode.":"";
 const firm=text(row.firmId)||"main",p=paddyOf(row),farmer=(store.customers??[]).filter(c=>c.name===row.customer&&(text(c.firmId)||"main")===firm);
 if(!p||farmer.length!==1||farmer[0].sourceImport===true)return "Crop settlement requires a live farmer account and crop details.";
 if(text(row.customer).trim().toLowerCase()==="walk-in customer")return "Select a named farmer or supplier for crop purchase; the walk-in account cannot hold a farmer payout.";
 if(row.againstInvoice||row.againstInvoiceId)return "Crop settlement must be allocated against the full farmer account.";
 if(row.mode===CROP_MODE&&!text(p.crop).trim())return "Choose the actual crop.";
 if(row.mode===PADDY_MODE&&p.crop&&p.crop!=="Paddy")return "Use Crop settlement for crops other than paddy.";
 const billDue=round((store["sales-invoices"]??[]).filter(b=>b.customer===row.customer&&(text(b.firmId)||"main")===firm&&b.status!=="Cancelled"&&b.sourceImport!==true).reduce((n,b)=>n+dueOf(b),0));
 const interestDue=round(openInterestCharges(store.settlements??[],store.receipts??[],row.customer,firm).reduce((n,c)=>n+c.due,0));
 if(round(billDue+interestDue)>Math.max(0,num(farmer[0].balance))+0.005)return "Account balance is stale or invoice and interest dues exceed it; reconcile before automatic crop adjustment.";
 const draft:PaddyDraft={...(p.details?{details:cropDetailsToDraft(p.details)}:{}),...(p.crop?{crop:(CROP_TYPES as readonly string[]).includes(p.crop)?p.crop:"Other",cropOther:p.crop}:{}),quantity:String(p.quantity),unit:p.unit,rate:String(p.rate),deduction:String(p.deduction),deductionReason:text(p.deductionReason),slip:text(p.slip),payoutStatus:p.payoutStatus==="Paid"?"Paid":"Pending",payoutMode:p.payoutMode??"Cash",payoutReference:text(p.payoutReference),confirmPaid:p.payoutStatus==="Paid"};
 const expected=paddySettlementPlan(num(farmer[0].balance),draft,text(row.date),today);
 if(expected.problem||!expected.plan)return expected.problem||"Paddy settlement requires crop details.";
 const keys=Object.keys(expected.plan) as (keyof PaddySettlement)[];
 if(keys.some(k=>JSON.stringify(expected.plan![k])!==JSON.stringify(p[k]))||Object.keys(p).some(k=>!keys.includes(k as keyof PaddySettlement))||p.offset!==num(row.amount)||ref(row.reference)!==ref(p.slip))return "Paddy settlement changed or farmer balance is stale. Recalculate before saving.";
 if(p.payoutStatus==="Paid"&&p.payoutMode!=="Cash"&&(store.receipts??[]).some(r=>r.id!==row.id&&(text(r.firmId)||"main")===firm&&paddyOf(r)?.payoutStatus==="Paid"&&paddyOf(r)?.payoutMode===p.payoutMode&&ref(paddyOf(r)?.payoutReference)===ref(p.payoutReference)))return "This payout reference is already recorded.";
 if((store[INTAKES]??[]).some(v=>(text(v.firmId)||"main")===firm&&ref((v.cropIntake as any)?.slip)===ref(p.slip)))return "This crop purchase slip is already recorded in the purchase register.";
 if([...(store.receipts??[]),...(store["receipt-reversals"]??[])].some(r=>r.id!==row.id&&(text(r.firmId)||"main")===firm&&isPaddyReceipt(r)&&ref(r.reference)===ref(p.slip)))return "This crop purchase slip is already recorded in this firm.";
 return "";
}
export function paddyPayoutProblem(store:Store,before:Row,input:Row,today=todayIso()){
 const prior=paddyOf(before),next=paddyOf(input);
 if(!prior||!next||prior.payoutStatus!=="Pending"||next.payoutStatus!=="Paid"||prior.payout<=0)return "No pending paddy payout remains.";
 const permitted=["payoutStatus","payoutMode","payoutReference","payoutDate"];
 if(Object.keys(prior).some(k=>!permitted.includes(k)&&JSON.stringify((prior as any)[k])!==JSON.stringify((next as any)[k]))||Object.keys(next).some(k=>!permitted.includes(k)&&!(k in prior)))return "Paddy settlement amount and weighing details are locked.";
 if(!next.payoutDate||!validDate(next.payoutDate)||next.payoutDate<text(before.date)||next.payoutDate>today)return "Choose an actual payout date on or after the crop settlement.";
 if(!next.payoutMode||!PADDY_PAYOUT_MODES.includes(next.payoutMode)||next.payoutMode!=="Cash"&&!text(next.payoutReference).trim())return "Enter the actual payout method and reference.";
 if(next.payoutMode!=="Cash"&&(store.receipts??[]).some(r=>r.id!==before.id&&(text(r.firmId)||"main")===(text(before.firmId)||"main")&&paddyOf(r)?.payoutStatus==="Paid"&&paddyOf(r)?.payoutMode===next.payoutMode&&ref(paddyOf(r)?.payoutReference)===ref(next.payoutReference)))return "This payout reference is already recorded.";
 return "";
}
export function paddyCashbookEntries(rows:Row[]){
 return rows.flatMap(r=>{const p=paddyOf(r);return p?.payoutStatus==="Paid"&&p.payout>0&&p.payoutDate&&r.status!=="Cancelled"&&r.status!=="Reversed"?[{id:"paddy-payout-"+r.id,date:p.payoutDate,what:cropName(p)+" purchase balance paid to "+text(r.customer),ref:text(r.no)+" · "+p.slip,mode:p.payoutMode??"Cash",moneyIn:0,moneyOut:p.payout}]:[];});
}
export function paddyPendingPayable(rows:Row[]){
 return round(rows.reduce((n,r)=>{const p=paddyOf(r);return n+(p?.payoutStatus==="Pending"&&r.status!=="Cancelled"&&r.status!=="Reversed"?p.payout:0)},0));
}

/** One register derived from the original settlement records; no second posting. */
export function cropPurchaseRows(store:Store,firm:string,includeReversed=false){
 const bills=new Map((store["sales-invoices"]??[]).filter(b=>(text(b.firmId)||"main")===firm).map(b=>[b.id,b]));
 return [...(store.receipts??[]),...(includeReversed?(store["receipt-reversals"]??[]):[])].filter(r=>(text(r.firmId)||"main")===firm&&(includeReversed||r.status!=="Reversed")&&r.status!=="Cancelled"&&!r.sourceImport&&!r.cropIntakeId&&isPaddyReceipt(r)).flatMap(r=>{
  const purchase=paddyOf(r);if(!purchase)return [];
  const links=(Array.isArray(r.postedAllocations)?r.postedAllocations as {invoiceId:string;no:string;amount:number}[]:[]).map(a=>{
   const b=bills.get(a.invoiceId);
   return {id:a.invoiceId,no:a.no,amount:a.amount,bill:b&&b.customer===r.customer?b:undefined};
  });
  const allocated=round(links.reduce((n,a)=>n+a.amount,0));
  const interestLinks=(Array.isArray(r.postedInterestAllocations)?r.postedInterestAllocations as {invoiceId:string;settlementId:string;no:string;amount:number}[]:[]).map(a=>{
   const b=bills.get(a.invoiceId);
   return {id:a.invoiceId,settlementId:a.settlementId,no:a.no,amount:a.amount,bill:b&&b.customer===r.customer?b:undefined};
  });
  const interestAdjusted=round(interestLinks.reduce((n,a)=>n+a.amount,0));
  return [{receipt:r,purchase,crop:cropName(purchase),reversed:r.status==="Reversed",links,allocated,interestLinks,interestAdjusted,otherAdjusted:round(Math.max(0,purchase.offset-allocated-interestAdjusted)),verified:Array.isArray(r.postedAllocations)&&links.every(a=>!!a.bill)&&interestLinks.every(a=>!!a.bill)&&allocated+interestAdjusted<=purchase.offset+.005}];
 }).sort((a,b)=>text(b.receipt.date).localeCompare(text(a.receipt.date))||text(b.receipt.no).localeCompare(text(a.receipt.no),undefined,{numeric:true}));
}
export function cropPurchaseTotals(rows:ReturnType<typeof cropPurchaseRows>){
 const active=rows.filter(r=>!r.reversed);
 const sum=(fn:(r:ReturnType<typeof cropPurchaseRows>[number])=>number)=>round(active.reduce((n,r)=>n+fn(r),0));
 return {count:active.length,net:sum(r=>r.purchase.net),adjusted:sum(r=>r.purchase.offset),invoiceAdjusted:sum(r=>r.allocated),pending:sum(r=>r.purchase.payoutStatus==="Pending"?r.purchase.payout:0),paid:sum(r=>r.purchase.payoutStatus==="Paid"?r.purchase.payout:0)};
}

/** Exact bill links from posted crop receipts, scoped by both customer and shop. */
export function cropAllocationIndex(bills:Row[],receipts:Row[]){
 const byId=new Map(bills.map(b=>[b.id,b])),index=new Map<string,{amount:number;vouchers:{receiptId:string;no:string;crop:string;amount:number}[]}>();
 for(const r of receipts){
  const p=paddyOf(r);
  if(!p||r.status==="Cancelled"||r.status==="Reversed"||r.sourceImport===true||!Array.isArray(r.postedAllocations))continue;
  for(const a of r.postedAllocations as {invoiceId:string;amount:number}[]){
   const b=byId.get(a.invoiceId);if(!b||b.customer!==r.customer||(text(b.firmId)||"main")!==(text(r.firmId)||"main")||num(a.amount)<=0)continue;
   const current=index.get(b.id)??{amount:0,vouchers:[]};
   current.amount=round(current.amount+num(a.amount));current.vouchers.push({receiptId:r.id,no:text(r.no),crop:cropName(p),amount:num(a.amount)});index.set(b.id,current);
  }
 }
 return index;
}
