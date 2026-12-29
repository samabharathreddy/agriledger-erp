import {num,text} from "./format";
import type {Row,Store} from "./types";

export type ReceiptAckMethod="none"|"digital"|"paper"|"thumb-paper";
export type ReceiptAckDraft={method:"digital";signature:string;key:string;confirmedAt:string}|{method:"paper"|"thumb-paper"};
export type ReceiptAcknowledgement={method:"digital"|"paper"|"thumb-paper";status:"Signature captured"|"Paper signature pending"|"Thumb impression pending";key:string;confirmedAt?:string;signature?:string};
const rounded=(v:unknown)=>Math.round(num(v)*100)/100;
function allocationKey(value:unknown){
 const amounts=new Map<string,number>();
 if(Array.isArray(value))for(const a of value){if(!a||typeof a.invoiceId!=="string")continue;amounts.set(a.invoiceId,rounded((amounts.get(a.invoiceId)??0)+num(a.amount)));}
 return [...amounts].sort(([a],[b])=>a.localeCompare(b));
}
/** Canonical statement: changes to money, farmer, bill allocations, date or
 * receipt number invalidate a previously captured signature. */
export function receiptAcknowledgementKey(row:Row,farmerId:string){
 return JSON.stringify([farmerId,text(row.firmId)||"main",text(row.customer),text(row.no),text(row.date),text(row.mode),text(row.reference),
  ...["balanceBefore","assessmentInterest","totalDueBefore","amount","principalPaid","interestPaid","otherDuePaid","unappliedAdvance","balanceAfter"].map(k=>rounded(row[k])),
  allocationKey(row.postedAllocations),allocationKey(row.postedInterestAllocations),...(row.loanPosting?[row.loanPosting]:[]),...(row.historicalTest===true?[text(row.historicalCustomerId),text(row.historicalSourceFirm),Array.isArray(row.scopedBillIds)?[...row.scopedBillIds].sort():[]]:[])]);
}
export function isReceiptSignature(value:unknown):value is string{
 return typeof value==="string"&&value.length<=120000&&/^data:image\/png;base64,iVBORw0KGgo[A-Za-z0-9+/=]+$/.test(value);
}
export function receiptAcknowledgementOf(row:Row):ReceiptAcknowledgement|undefined{
 const a=row.farmerAcknowledgement as ReceiptAcknowledgement|undefined;
 if(a?.method==="digital"&&a.status==="Signature captured"&&isReceiptSignature(a.signature)&&typeof a.key==="string"&&Number.isFinite(Date.parse(a.confirmedAt??"")))return a;
 if(a?.method==="paper"&&a.status==="Paper signature pending"&&typeof a.key==="string")return a;
 if(a?.method==="thumb-paper"&&a.status==="Thumb impression pending"&&typeof a.key==="string"&&!a.signature)return a;
 return undefined;
}
/** Validate after computing the actual receipt, before committing store state.
 * No input can claim a saved signature without the matching final statement. */
export function finalizeReceiptAcknowledgement(store:Store,receipt:Row,draft:unknown):Row|null{
 const clean={...receipt};delete clean.acknowledgementDraft;delete clean.farmerAcknowledgement;
 if(draft===undefined||draft===null)return clean;
 if(!draft||typeof draft!=="object")return null;
 const d=draft as ReceiptAckDraft;
 const historical=receipt.historicalTest===true;
 const farmer=(store.customers??[]).find(c=>c.name===receipt.customer&&(text(c.firmId)||"main")===(text(receipt.firmId)||"main")&&(historical?c.id===receipt.historicalCustomerId&&c.sourceImport===true:c.sourceImport!==true));
 if(!farmer||receipt.sourceImport===true||typeof receipt.balanceBefore!=="number"||typeof receipt.balanceAfter!=="number")return null;
 const key=receiptAcknowledgementKey(receipt,farmer.id);
 if(d.method==="paper")return {...clean,farmerAcknowledgement:{method:"paper",status:"Paper signature pending",key}};
 if(d.method==="thumb-paper")return {...clean,farmerAcknowledgement:{method:"thumb-paper",status:"Thumb impression pending",key}};
 if(d.method!=="digital"||d.key!==key||!isReceiptSignature(d.signature)||!Number.isFinite(Date.parse(d.confirmedAt))||Date.parse(d.confirmedAt)>Date.now()+60000)return null;
 return {...clean,farmerAcknowledgement:{method:"digital",status:"Signature captured",signature:d.signature,key,confirmedAt:d.confirmedAt}};
}
