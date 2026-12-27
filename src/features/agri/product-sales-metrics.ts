import {invoiceEmbeddedInterest,num,text} from "./format";
import type {Row} from "./types";

/** A receipt is product cash collection only when it has an explicit link.
 * No guessing historical or account payments, and no allocation of embedded invoice interest.
 * Separately assessed interest and loan repayments are never product receipts.
 */
export function verifiedProductReceiptAmounts(invoices:Row[],receipts:Row[],firm:string){
 const mine=(r:Row)=>(text(r.firmId)||"main")===firm;
 const billMap=new Map<string,Row>(),duplicates=new Set<string>();
 const numberMap=new Map<string,Row[]>();
 for(const b of invoices.filter(mine)){
   if(b.sourceImport===true||["Cancelled","Draft","Reversed"].includes(text(b.status)))continue;
   if(billMap.has(b.id))duplicates.add(b.id);
   billMap.set(b.id,b);
   const n=JSON.stringify([b.customer,b.no]);numberMap.set(n,[...(numberMap.get(n)??[]),b]);
 }
 const sameProduct=(b:Row|undefined,r:Row)=>b&&b.customer===r.customer&&!duplicates.has(b.id)&&invoiceEmbeddedInterest(b)===0;
 const output=new Map<string,number>();
 const receiptCounts=new Map<string,number>();
 for(const r of receipts.filter(mine))receiptCounts.set(r.id,(receiptCounts.get(r.id)??0)+1);
 for(const r of receipts.filter(mine)){
   if(receiptCounts.get(r.id)!==1||["Cancelled","Reversed","Draft"].includes(text(r.status))||r.sourceImport===true||r.loanPosting||r.mode==="Crop settlement"||r.mode==="Paddy settlement")continue;
   const amount=num(r.amount);if(amount<=0)continue;
   let product=0;
   if(Array.isArray(r.postedAllocations)){
     const seen=new Set<string>();let valid=true,allocated=0;
     for(const x of r.postedAllocations as {invoiceId?:unknown;amount?:unknown}[]){
       const id=text(x?.invoiceId),value=Number(x?.amount);const b=billMap.get(id);
       if(!id||seen.has(id)||!b||b.customer!==r.customer||!Number.isFinite(value)||value<0){valid=false;break;}
       seen.add(id);allocated+=value;
       if(sameProduct(b,r))product+=value;
     }
     if(!valid||allocated+Math.max(0,num(r.interestPaid))+Math.max(0,num(r.otherDuePaid))+Math.max(0,num(r.unappliedAdvance))>amount+.005)continue;
   }else if(!r.excessOnAccount&&text(r.againstInvoice)&&num(r.interestPaid)===0&&num(r.otherDuePaid)===0){
     // Original seed receipts explicitly identify one invoice. Unknown legacy links are not guessed.
     const bills=numberMap.get(JSON.stringify([r.customer,r.againstInvoice]))??[];
     const matches=text(r.againstInvoiceId)?bills.filter(b=>b.id===r.againstInvoiceId):bills;
     if(matches.length===1&&sameProduct(matches[0],r))product=Math.min(amount,r.appliedAmount===undefined?amount:num(r.appliedAmount));
   }
   if(product>0)output.set(r.id,Math.round(product*100)/100);
 }
 return output;
}
