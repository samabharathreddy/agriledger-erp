import {sourceReceiptBalance} from "./historical-receipt-scope";
import {loanPostingOf} from "./loan-repayment";
import {date,money,num,text,todayIso,stamp} from "./format";
import {normalizeWaPhone} from "./whatsapp-bill-model";
import type {Row,Store} from "./types";

const firmOf=(r:Row)=>text(r.firmId)||"main";
export type ReceiptDeliveryChannel="WhatsApp"|"SMS";
export type ReceiptDeliveryState="queued"|"submitted"|"delivered"|"retryable"|"failed"|"no-phone"|"cancelled";
export type ReceiptDeliveryResult={channel:ReceiptDeliveryChannel;attemptId:string;result:"submitted"|"delivered"|"recipient-unavailable"|"retryable"|"failed";providerId?:string};
export function receiptMessage(row:Row,shopName:string){
 const signed=(n:number)=>n<0?money(-n)+" credit":money(n);
 const loan=loanPostingOf(row);
 const source=sourceReceiptBalance(row);
 if(loan)return [shopName||"AgriLedger",`Namaste ${text(row.customer)},`,`Cash loan receipt ${text(row.no)} · Loan ${loan.loanNo}`,`Principal before: ${money(loan.principalBefore)}`,`Interest added: ${money(loan.newInterest)}`,`Interest paid: ${money(loan.interestPaid)}`,`Principal paid: ${money(loan.principalPaid)}`,`Amount received: ${money(row.amount)}`,`Loan principal remaining: ${money(loan.principalAfter)}`,`Loan interest remaining: ${money(loan.interestAfter)}`,`Loan balance: ${money(loan.loanBalanceAfter)}`, "Thank you."].join("\n");

 return [
  source?.sourceFirm||shopName||"AgriLedger",`Namaste ${text(row.customer)},`,
  `Payment receipt ${text(row.no)} · ${date(row.date)}`,
  source?`Previous recorded firm bill balance: ${signed(source.previous)}`:typeof row.balanceBefore==="number"?`Previous balance: ${signed(num(row.balanceBefore))}`:"",
  typeof row.assessmentInterest==="number"?`Interest charged: ${money(row.assessmentInterest)}`:"",
  typeof row.principalPaid==="number"?`Principal paid: ${money(row.principalPaid)}`:"",
  typeof row.interestPaid==="number"?`Interest paid: ${money(row.interestPaid)}`:"",
  typeof row.otherDuePaid==="number"&&num(row.otherDuePaid)>0?`Other dues paid: ${money(row.otherDuePaid)}`:"",
  `Amount received: ${money(row.amount)}${row.mode?" ("+text(row.mode)+")":""}`,
  source?`Remaining firm bill interest: ${money(source.interestAfter)}`:typeof row.interestDueAfter==="number"?`Remaining interest: ${money(row.interestDueAfter)}`:"",
  source?`Remaining recorded firm bill balance: ${signed(source.after)}`:typeof row.balanceAfter==="number"?`Remaining balance: ${signed(num(row.balanceAfter))}`:"",
  source&&source.creditAvailable>0?`Separate firm credit: ${money(source.creditAvailable)}`:"",
  "Thank you."
 ].filter(Boolean).join("\n");
}
export function receiptDraftLinks(phone:unknown,message:string){
 const number=normalizeWaPhone(phone);
 return {phone:number,whatsapp:number?`https://wa.me/${number}?text=${encodeURIComponent(message)}`:"",sms:number?`sms:+${number}?body=${encodeURIComponent(message)}`:""};
}
/** Queue exactly one automatic delivery for each saved, non-archived receipt.
 * API credentials and worker are not connected: no request or delivered state. */
export function queueReceiptDelivery(store:Store,requested:Row):Store{
 const matches=(store.receipts??[]).filter(r=>r.id===requested.id&&firmOf(r)===firmOf(requested));
 if(matches.length!==1||requested.historicalTest===true||requested.sourceImport===true)return store;
 const receipt=matches[0];
 if(receipt.sourceImport===true||receipt.historicalTest===true||/^(reversed|cancelled|void|deleted|draft|failed|pending|rejected)$/i.test(text(receipt.status))||!receipt.customer||!receipt.id||!text(receipt.no)||!text(receipt.date)||!(typeof receipt.amount==="number"&&Number.isFinite(receipt.amount)&&receipt.amount>0)||/crop settlement|paddy settlement/i.test(text(receipt.mode)))return store;
 const firm=firmOf(receipt),id="receipt-delivery:"+firm+":"+receipt.id;
 const customers=(store.customers??[]).filter(c=>firmOf(c)===firm&&c.name===receipt.customer&&c.sourceImport!==true&&(!receipt.customerId||c.id===receipt.customerId));
 if(customers.length!==1||(store["whatsapp-queue"]??[]).some(r=>r.id===id||r.receiptId===receipt.id&&firmOf(r)===firm))return store;
 const shop=(store.shop??[]).find(r=>firmOf(r)===firm)??(store.firms??[]).find(r=>r.id===firm);
 const message=receiptMessage(receipt,text(shop?.shopName||shop?.name)),links=receiptDraftLinks(customers[0].phone,message);
 const channel:ReceiptDeliveryChannel=shop?.whatsappEnabled===false?"SMS":"WhatsApp";
 const entry:Row={id,firmId:firm,receiptId:receipt.id,event:"Payment receipt",customer:receipt.customer,phone:links.phone,refNo:text(receipt.no),date:todayIso(),at:stamp(),message,link:links.whatsapp,smsLink:links.sms,deliveryChannel:channel,deliveryState:links.phone?"queued":"no-phone",status:links.phone?"Pending API":"No valid phone number",automatic:true,attemptId:id+":"+channel+":1"};
 return {...store,"whatsapp-queue":[entry,...(store["whatsapp-queue"]??[])]};
}
/** Future provider worker calls this using authenticated results for the exact attempt.
 * Retryable errors do not trigger SMS; only confirmed unavailable WhatsApp does.
 * Delivered entries and stale/repeated callbacks cannot initiate another send. */
export function receiptDeliveryAfterResult(entry:Row,event:ReceiptDeliveryResult,verifiedByServer=false):Row{
 if(!verifiedByServer||!["queued","retryable","submitted"].includes(text(entry.deliveryState)))return entry;
 if(entry.providerId&&event.providerId&&entry.providerId!==event.providerId)return entry;
 if((event.result==="submitted"||event.result==="delivered")&&!event.providerId&&!entry.providerId)return entry;
 if(entry.deliveryState==="submitted"&&(event.result==="submitted"||event.result==="retryable"))return entry;
 if(entry.deliveryState==="delivered"||entry.deliveryState==="no-phone"||entry.deliveryState==="failed"||entry.deliveryState==="cancelled"||event.attemptId!==entry.attemptId||event.channel!==entry.deliveryChannel)return entry;
 const update={providerId:event.providerId||entry.providerId};
 if(event.result==="delivered")return {...entry,...update,deliveryState:"delivered",status:"Delivered"};
 if(event.result==="submitted")return {...entry,...update,deliveryState:"submitted",status:"Submitted to provider"};
 if(event.result==="recipient-unavailable"&&event.channel==="WhatsApp")return {...entry,whatsappProviderId:event.providerId||entry.providerId,providerId:undefined,deliveryChannel:"SMS",deliveryState:"queued",status:"SMS fallback queued",attemptId:entry.id+":SMS:1",whatsappUnavailable:true};
 if(event.result==="retryable")return {...entry,...update,deliveryState:"retryable",status:"Retry pending"};
 return {...entry,...update,deliveryState:"failed",status:"Delivery failed"};
}

/** Do not deliver an active payment confirmation once the receipt is reversed. */
export function cancelReceiptDelivery(store:Store,receipt:Row):Store{
 return {...store,"whatsapp-queue":(store["whatsapp-queue"]??[]).map(r=>r.receiptId===receipt.id&&firmOf(r)===firmOf(receipt)?{...r,deliveryState:"cancelled",status:r.deliveryState==="delivered"?"Receipt reversed after delivery":"Receipt reversed — cancelled",link:"",smsLink:""}:r)};
}
