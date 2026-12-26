import { num,text,todayIso } from "./format";
import type { Row,Store } from "./types";
export const PADDY_MODE="Paddy settlement";
export const PADDY_PAYOUT_MODES=["Cash","UPI","Bank transfer"] as const;
type PayoutMode=typeof PADDY_PAYOUT_MODES[number];
export type PaddyDraft={quantity:string;unit:"kg"|"quintal";rate:string;deduction:string;deductionReason:string;slip:string;payoutStatus:"Pending"|"Paid";payoutMode:PayoutMode;payoutReference:string;confirmPaid:boolean};
export type PaddySettlement={quantity:number;unit:"kg"|"quintal";rate:number;deduction:number;deductionReason:string;slip:string;gross:number;net:number;offset:number;remainingDue:number;payout:number;payoutStatus:"None"|"Pending"|"Paid";payoutMode?:PayoutMode;payoutReference?:string;payoutDate?:string};
export const blankPaddyDraft=():PaddyDraft=>({quantity:"",unit:"quintal",rate:"",deduction:"0",deductionReason:"",slip:"",payoutStatus:"Pending",payoutMode:"Cash",payoutReference:"",confirmPaid:false});
const round=(v:number)=>Math.round(v*100)/100;
const decimal=(n:number,places=2)=>Number.isFinite(n)&&Math.abs(n*10**places-Math.round(n*10**places))<0.00001;
const validDate=(v:string)=>/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v+"T00:00:00Z"))&&new Date(v+"T00:00:00Z").toISOString().slice(0,10)===v;
const ref=(v:unknown)=>text(v).trim().toUpperCase().replace(/\s+/g,"");
export function paddySettlementPlan(balance:number,input:PaddyDraft,date:string,today=todayIso()):{plan:PaddySettlement|null;problem:string}{
 const quantity=Number(input.quantity),rate=Number(input.rate),deduction=Number(input.deduction||0);
 const fail=(problem:string)=>({plan:null,problem});
 if(!Number.isFinite(balance)||balance<=0)return fail("Select a farmer with an outstanding account due.");
 if(!validDate(date)||date>today)return fail("Choose a valid settlement date.");
 if(!["kg","quintal"].includes(input.unit)||!decimal(quantity,3)||quantity<=0||quantity>1000000)return fail("Enter recorded paddy weight (up to three decimals).");
 if(!decimal(rate)||rate<=0||rate>10000000)return fail("Enter the agreed rate per selected unit.");
 const gross=round(quantity*rate);
 if(!decimal(deduction)||deduction<0||deduction>=gross)return fail("Deduction must be less than the gross crop value.");
 if(deduction>0&&!input.deductionReason.trim())return fail("Enter the reason for any deduction.");
 const slip=input.slip.trim();if(!slip)return fail("Enter the actual weighing / purchase slip reference.");
 const net=round(gross-deduction),offset=round(Math.min(net,balance)),payout=round(net-offset);
 if(!Number.isFinite(net)||offset<=0)return fail("Crop value must cover a positive amount of debt.");
 if(payout>0&&input.payoutStatus==="Paid"){
  if(!PADDY_PAYOUT_MODES.includes(input.payoutMode))return fail("Choose the actual farmer payout method.");
  if(input.payoutMode!=="Cash"&&!input.payoutReference.trim())return fail("Enter the actual payout reference.");
  if(!input.confirmPaid)return fail("Confirm that the farmer was already paid the remaining amount.");
 }
 return {problem:"",plan:{quantity,unit:input.unit,rate,deduction,deductionReason:input.deductionReason.trim(),slip,gross,net,offset,remainingDue:round(balance-offset),payout,payoutStatus:payout===0?"None":input.payoutStatus==="Paid"?"Paid":"Pending",...(payout>0&&input.payoutStatus==="Paid"?{payoutMode:input.payoutMode,payoutReference:input.payoutReference.trim(),payoutDate:date}:{})}};
}
export function paddyOf(row:Row):PaddySettlement|null{
 const p=row.paddySettlement as PaddySettlement|undefined;
 return row.mode===PADDY_MODE&&p&&p.offset===num(row.amount)&&Number.isFinite(p.payout)&&p.payout>=0?p:null;
}
export const isPaddyReceipt=(r:Row)=>r.mode===PADDY_MODE;
export function paddyReceiptProblem(store:Store,row:Row,today=todayIso()){
 if(!isPaddyReceipt(row))return row.paddySettlement?"Paddy details require Paddy settlement mode.":"";
 const firm=text(row.firmId)||"main",p=paddyOf(row),farmer=(store.customers??[]).filter(c=>c.name===row.customer&&(text(c.firmId)||"main")===firm);
 if(!p||farmer.length!==1||farmer[0].sourceImport===true)return "Paddy settlement requires a live farmer account and crop details.";
 if(row.againstInvoice||row.againstInvoiceId)return "Paddy settlement must be allocated against the full farmer account.";
 const draft:PaddyDraft={quantity:String(p.quantity),unit:p.unit,rate:String(p.rate),deduction:String(p.deduction),deductionReason:text(p.deductionReason),slip:text(p.slip),payoutStatus:p.payoutStatus==="Paid"?"Paid":"Pending",payoutMode:p.payoutMode??"Cash",payoutReference:text(p.payoutReference),confirmPaid:p.payoutStatus==="Paid"};
 const expected=paddySettlementPlan(num(farmer[0].balance),draft,text(row.date),today);
 if(expected.problem||!expected.plan)return expected.problem||"Paddy settlement requires crop details.";
 const keys=Object.keys(expected.plan) as (keyof PaddySettlement)[];
 if(keys.some(k=>expected.plan![k]!==p[k])||Object.keys(p).some(k=>!keys.includes(k as keyof PaddySettlement))||p.offset!==num(row.amount)||ref(row.reference)!==ref(p.slip))return "Paddy settlement changed or farmer balance is stale. Recalculate before saving.";
 if(p.payoutStatus==="Paid"&&p.payoutMode!=="Cash"&&(store.receipts??[]).some(r=>r.id!==row.id&&(text(r.firmId)||"main")===firm&&paddyOf(r)?.payoutStatus==="Paid"&&paddyOf(r)?.payoutMode===p.payoutMode&&ref(paddyOf(r)?.payoutReference)===ref(p.payoutReference)))return "This payout reference is already recorded.";
 if([...(store.receipts??[]),...(store["receipt-reversals"]??[])].some(r=>r.id!==row.id&&(text(r.firmId)||"main")===firm&&isPaddyReceipt(r)&&ref(r.reference)===ref(p.slip)))return "This paddy purchase slip is already recorded in this firm.";
 return "";
}
export function paddyPayoutProblem(store:Store,before:Row,input:Row,today=todayIso()){
 const prior=paddyOf(before),next=paddyOf(input);
 if(!prior||!next||prior.payoutStatus!=="Pending"||next.payoutStatus!=="Paid"||prior.payout<=0)return "No pending paddy payout remains.";
 const permitted=["payoutStatus","payoutMode","payoutReference","payoutDate"];
 if(Object.keys(prior).some(k=>!permitted.includes(k)&&(prior as any)[k]!== (next as any)[k])||Object.keys(next).some(k=>!permitted.includes(k)&&!(k in prior)))return "Paddy settlement amount and weighing details are locked.";
 if(!next.payoutDate||!validDate(next.payoutDate)||next.payoutDate<text(before.date)||next.payoutDate>today)return "Choose an actual payout date on or after the crop settlement.";
 if(!next.payoutMode||!PADDY_PAYOUT_MODES.includes(next.payoutMode)||next.payoutMode!=="Cash"&&!text(next.payoutReference).trim())return "Enter the actual payout method and reference.";
 if(next.payoutMode!=="Cash"&&(store.receipts??[]).some(r=>r.id!==before.id&&(text(r.firmId)||"main")===(text(before.firmId)||"main")&&paddyOf(r)?.payoutStatus==="Paid"&&paddyOf(r)?.payoutMode===next.payoutMode&&ref(paddyOf(r)?.payoutReference)===ref(next.payoutReference)))return "This payout reference is already recorded.";
 return "";
}
export function paddyCashbookEntries(rows:Row[]){
 return rows.flatMap(r=>{const p=paddyOf(r);return p?.payoutStatus==="Paid"&&p.payout>0&&p.payoutDate&&r.status!=="Cancelled"&&r.status!=="Reversed"?[{id:"paddy-payout-"+r.id,date:p.payoutDate,what:"Paddy balance paid to "+text(r.customer),ref:text(r.no)+" · "+p.slip,mode:p.payoutMode??"Cash",moneyIn:0,moneyOut:p.payout}]:[];});
}
export function paddyPendingPayable(rows:Row[]){
 return round(rows.reduce((n,r)=>{const p=paddyOf(r);return n+(p?.payoutStatus==="Pending"&&r.status!=="Cancelled"&&r.status!=="Reversed"?p.payout:0)},0));
}
