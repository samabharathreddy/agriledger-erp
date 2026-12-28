import {historicalDigitalReferenceTaken} from "./historical-money-reference";
import { linesOf, money, num, text, todayIso, totalsOf, uid } from "./format";
import { allocateReturned, linkedReturns, returnFirmKey, roundMoney,recordedCropAllocation,returnedGoodsSaleableProblem } from "./return-plan";
import { historicalStockChangePlan, applyHistoricalStockMovement } from "./historical-stock";
import type { Row, Store } from "./types";

export const HISTORICAL_CANCEL_MODES = ["No refund", "Adjust in ledger", "Cash refund", "UPI refund", "Bank refund"] as const;
export type HistoricalCancelMode = typeof HISTORICAL_CANCEL_MODES[number];
export type HistoricalCancellation = {
  id: string; date: string; at: string; by: string; reason: string; mode: HistoricalCancelMode;
  sourceFirm: string; invoiceNo: string; originalStatus: string; originalTotal: number; originalDue: number;
  originalPaid: number; originalSourceStatus: string; totalBefore: number; netBefore: number; returnedBefore: number;
  dueBefore: number; settledBefore: number; refundAmount: number; refundReference: string;
  creditAmount: number; ledgerAmount: number; balanceBefore: number; balanceAfter: number;
  restock: boolean; stockQuantity: number; stockPending: boolean; sourceCreditRestored?:number;
};
export type HistoricalCancelRequest = {
  id: string; invoiceId: string; firmId: string; sourceFirm: string; expectedTotal: number; expectedDue: number;
  expectedReturned: number; expectedPaid: number; expectedVersion: number; date: string;
  reason: string; mode: HistoricalCancelMode; refundReference?: string; restock: boolean;
};

const validAmount=(v:unknown):v is number=>typeof v==="number"&&Number.isFinite(v)&&v>=0;
const close=(a:number,b:number)=>Math.abs(a-b)<0.005;
const toFinite=(v:unknown)=>typeof v==="number"&&Number.isFinite(v);
const validDate=(v:string)=>/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v;
type HistoricalCancelAmounts={problem:string;total?:number;returned?:number;net?:number;settled?:number;due?:number;prior?:Row[]};
const amountOf=(row:Row,key:string)=>row[key]===undefined?0:(validAmount(row[key])?row[key] as number:NaN);

export function historicalCancellationOf(row:Row):HistoricalCancellation|undefined {
 const c=row.historicalCancellation;
 return row.sourceImport===true&&row.status==="Cancelled"&&c&&typeof c==="object"&&text((c as HistoricalCancellation).id)?c as HistoricalCancellation:undefined;
}
/** Source figures are immutable. A cancellation extinguishes only the remaining working balance. */
export function historicalCancelAmounts(store:Store,row:Row):HistoricalCancelAmounts{
 const total=totalsOf(row).total,returned=amountOf(row,"returnedAmount"),returnDueReduction=amountOf(row,"historicalReturnDueReduction"),extraPaid=amountOf(row,"historicalPaymentApplied");
 if(!validAmount(row.sourceTotal)||!validAmount(row.sourceDue)||!validAmount(row.paid)||!validAmount(total)||!validAmount(returned)||!validAmount(returnDueReduction)||!validAmount(extraPaid))return {problem:"Original bill amounts are missing or invalid."} as const;
 const currentDue=roundMoney(num(row.sourceDue)+num(row.historicalAmountDelta)-returnDueReduction-extraPaid);
 const net=roundMoney(total-returned),settled=roundMoney(net-currentDue);
 if(currentDue<-.005||net<-.005||settled<-.005||returnDueReduction>returned+.005)return {problem:"The bill balance, payment and returns do not tally. Review the figures first."} as const;
 const prior=linkedReturns(store,row);
 const returnedVerified=prior.reduce((sum,r)=>sum+totalsOf(r).total,0);
 if(!close(returned,returnedVerified))return {problem:"A previous return has not been reconciled to this bill. Verify its amount before cancellation."} as const;
 const priorDue=prior.reduce((sum,r)=>sum+num(r.dueReduction),0),priorCredit=prior.reduce((sum,r)=>sum+num(r.creditAmount),0),priorRefund=prior.reduce((sum,r)=>sum+num(r.refundAmount),0);
 if(prior.some(r=>!validAmount(r.dueReduction)||!validAmount(r.creditAmount)||!validAmount(r.refundAmount)||!close(totalsOf(r).total,num(r.dueReduction)+num(r.creditAmount)+num(r.refundAmount)))||!close(returnDueReduction,priorDue))return {problem:"A previous return is missing its settlement breakdown. Review it before cancellation."} as const;
 if(!close(row.sourceTotal-row.sourceDue,row.paid)||!close(settled,row.paid+extraPaid-priorCredit-priorRefund))return {problem:"The original recorded payment and invoice balance do not tally. Reconcile the source payment first."} as const;
 return {problem:"",total,returned,net,settled,due:Math.max(0,currentDue),prior} as const;
}

export function historicalCancelInput(row:Row,now=todayIso()):HistoricalCancelRequest{
 const due=roundMoney(num(row.sourceDue)+num(row.historicalAmountDelta)-num(row.historicalReturnDueReduction)-num(row.historicalPaymentApplied));
 return {id:uid(),invoiceId:row.id,firmId:returnFirmKey(row),sourceFirm:text(row.sourceFirm),expectedTotal:totalsOf(row).total,expectedDue:due,expectedReturned:num(row.returnedAmount),expectedPaid:num(row.historicalPaymentApplied),expectedVersion:num(row.historicalDetailsVersion),date:now,reason:"",mode:totalsOf(row).total-num(row.returnedAmount)-due>0.005?"Adjust in ledger":"No refund",restock:false};
}
type HistoricalCancelPlan={problem:string;row?:Row;customer?:Row;amounts?:HistoricalCancelAmounts;credit?:number;refund?:number;reference?:string;ledgerAmount?:number;balanceBefore?:number;balanceAfter?:number;stockChanges?:Parameters<typeof historicalStockChangePlan>[2];stockQuantity?:number;stockPending?:boolean;sourceCreditRestored?:number};
const resultError=(problem:string):HistoricalCancelPlan=>({problem});
const active=(r:Row)=>!["Cancelled","Reversed"].includes(text(r.status));
const refundReferenceTaken=(store:Store,row:Row,reference:string)=>[...(store["sales-invoices"]??[]).filter(r=>returnFirmKey(r)===returnFirmKey(row)&&text(r.sourceFirm)===text(row.sourceFirm)).map(historicalCancellationOf).filter(Boolean),...(store["sales-returns"]??[]).filter(r=>returnFirmKey(r)===returnFirmKey(row)&&text(r.sourceFirm)===text(row.sourceFirm)&&active(r))].some(r=>r&&text(r.refundReference).trim().toLowerCase()===reference.trim().toLowerCase());

export function historicalCancellationPlan(store:Store,request:HistoricalCancelRequest,now=todayIso()):HistoricalCancelPlan{
 if(!request?.id||!text(request.reason).trim()||text(request.reason).length>240)return resultError("Enter a cancellation reason (up to 240 characters).");
 const matches=(store["sales-invoices"]??[]).filter(r=>r.sourceImport===true&&r.id===request.invoiceId&&returnFirmKey(r)===request.firmId&&text(r.sourceFirm)===request.sourceFirm);
 const row=matches[0];
 if(matches.length!==1||!row)return resultError("Select an imported bill in the correct source firm.");
 if(row.status==="Cancelled"||row.historicalCancellation||/cancel/i.test(text(row.sourceStatus)+" "+text(row.sourceTransaction))||(store["sales-invoices"]??[]).some(r=>historicalCancellationOf(r)?.id===request.id))return resultError("This bill is already cancelled.");
 if(!validDate(request.date)||request.date>now||validDate(text(row.date))&&request.date<text(row.date).slice(0,10))return resultError("Cancellation date must be between the bill date and today.");
 const linkedInterest=(store.settlements??[]).some(s=>s.historicalTest===true&&active(s)&&returnFirmKey(s)===request.firmId&&s.customer===row.customer&&Array.isArray(s.interestBillBreakdown)&&s.interestBillBreakdown.some(b=>b&&(text(b.id)||text(b.invoiceId))===row.id&&num(b.interest)>0));
 if(linkedInterest)return resultError("This bill has active test interest. Reverse its linked test interest receipt before cancellation.");
 if(num(row.settlementDiscount)+num(row.settlementWriteOff)>0)return resultError("Reverse the linked season discount or write-off before cancelling this bill.");
 const a=historicalCancelAmounts(store,row);
 if(a.problem)return resultError(a.problem);
 if(!close(request.expectedTotal,a.total!)||!close(request.expectedDue,a.due!)||!close(request.expectedReturned,a.returned!)||!close(request.expectedPaid,num(row.historicalPaymentApplied))||request.expectedVersion!==num(row.historicalDetailsVersion))return resultError("The bill changed. Reopen cancellation to check the latest amounts.");
 const customers=(store.customers??[]).filter(c=>c.sourceImport===true&&c.name===row.customer&&returnFirmKey(c)===request.firmId&&(!text(c.sourceFirm)||text(c.sourceFirm)===request.sourceFirm));
 if(customers.length!==1||!toFinite(customers[0].balance))return resultError("The imported farmer account is missing, duplicated or has an invalid balance.");
 const customer=customers[0];
 const settled=a.settled!,due=a.due!,net=a.net!,mode=request.mode;
 if(!HISTORICAL_CANCEL_MODES.includes(mode)||settled>0.005&&mode==="No refund"||settled<=0.005&&mode!=="No refund")return resultError(settled>0?"Choose how the previously received amount should be settled.":"This unpaid bill has no amount to refund.");
 const priorCreditRestored=(a.prior??[]).reduce((n,r)=>n+num(r.sourceCreditRestored),0);
 const sourceCreditRestored=roundMoney(Math.min(settled,Math.max(0,num(row.sourceCreditApplied)-priorCreditRestored)));
 const credit=mode==="Adjust in ledger"?settled:sourceCreditRestored,refund=mode!=="No refund"&&mode.endsWith(" refund")?roundMoney(settled-sourceCreditRestored):0,reference=refund>0?text(request.refundReference).trim():"";
 if(refund>0&&recordedCropAllocation(store,row)>0)return resultError("This bill includes a non-cash crop adjustment. Choose Adjust in ledger, or reverse the linked crop receipt first.");
 if(refund>0&&(mode==="UPI refund"||mode==="Bank refund")&&!reference)return resultError("Enter the test refund reference.");
 if(reference.length>120)return resultError("Refund reference must be up to 120 characters.");
 if(refund>0&&reference&&(refundReferenceTaken(store,row,reference)||historicalDigitalReferenceTaken(store,returnFirmKey(row),mode,reference,request.id)))return resultError("That refund reference is already recorded for this source firm.");
 const ledgerAmount=roundMoney(due+credit),balanceBefore=num(customer.balance),balanceAfter=roundMoney(balanceBefore-ledgerAmount);
 const sold=linesOf(row),prior=a.prior??[];
 const allocation=allocateReturned(sold,prior.flatMap(linesOf),undefined,true);
 if(allocation.excess&&request.restock)return resultError("Earlier returned quantities cannot be reconciled. Do not restock until they are verified.");
 const changes=sold.map((l,i)=>({line:l,delta:Math.max(0,Math.round((num(l.qty)-(allocation.qty[i]??0))*1e6)/1e6)})).filter(v=>v.delta>0);
 if(request.restock&&(!sold.length||sold.some(l=>!text(l.product).trim()||!Number.isFinite(l.qty)||l.qty<=0)))return resultError("The source item quantities are incomplete. Leave stock unchanged until verified.");
 if(request.restock){const condition=returnedGoodsSaleableProblem(store,row,changes.map(c=>c.line),request.date);if(condition)return resultError(condition);}
 const stockChanges=request.restock?changes:[];
 const stockPlan=historicalStockChangePlan(store,row,stockChanges);
 if(stockPlan.problem)return resultError(stockPlan.problem);
 return {problem:"",row,customer,amounts:a,credit,refund,reference,sourceCreditRestored,ledgerAmount,balanceBefore,balanceAfter,stockChanges,stockQuantity:stockChanges.reduce((n,c)=>n+c.delta,0),stockPending:stockPlan.entries.some(e=>e.after===null)};
}

export function applyHistoricalCancellation(store:Store,request:HistoricalCancelRequest,by:string,at:string,now=todayIso()):Store{
 const p=historicalCancellationPlan(store,request,now);if(p.problem||!p.row||!p.customer||!p.amounts)return store;
 const row=p.row,a=p.amounts,customer=p.customer;
 const snapshot:HistoricalCancellation={id:request.id,date:request.date,at,by,reason:text(request.reason).trim(),mode:p.refund!<=.005&&p.credit!>0?"Adjust in ledger":request.mode,sourceFirm:request.sourceFirm,invoiceNo:text(row.no),
 originalStatus:text(row.status),originalTotal:num(row.sourceTotal),originalDue:num(row.sourceDue),originalPaid:num(row.paid),originalSourceStatus:text(row.sourceStatus),
 totalBefore:a.total!,netBefore:a.net!,returnedBefore:a.returned!,dueBefore:a.due!,settledBefore:a.settled!,refundAmount:p.refund!,refundReference:p.reference!,creditAmount:p.credit!,ledgerAmount:p.ledgerAmount!,balanceBefore:p.balanceBefore!,balanceAfter:p.balanceAfter!,restock:request.restock,stockQuantity:p.stockQuantity!,stockPending:Boolean(p.stockPending),sourceCreditRestored:p.sourceCreditRestored};
 const next=p.stockChanges?.length?applyHistoricalStockMovement(store,row,"cancel:"+row.id,"Cancellation",p.stockChanges,by,at,snapshot.reason):store;
 if(p.stockChanges?.length&&next===store)return store;
 const invoice={...row,status:"Cancelled",historicalCancellation:snapshot,history:[...(Array.isArray(row.history)?row.history:[]),{at,by,what:"Imported bill cancelled",details:[
  `Reason: ${snapshot.reason}`,`Source firm: ${snapshot.sourceFirm||"Not recorded"}`,`Status: ${snapshot.originalStatus} → Cancelled`,
  `Bill balance: ${money(snapshot.dueBefore)} → ${money(0)}`,`Recorded received amount retained in history: ${money(snapshot.settledBefore)}`,
  `Customer balance: ${money(snapshot.balanceBefore)} → ${money(snapshot.balanceAfter)}`,`Settlement: ${snapshot.mode}`,
  ...(snapshot.refundAmount?[ `Test refund: ${money(snapshot.refundAmount)} · ${snapshot.refundReference||snapshot.mode}`]:[]),
  ...(snapshot.creditAmount?[ `Credit carried to account: ${money(snapshot.creditAmount)}`]:[]),
  snapshot.restock?`Stock: ${snapshot.stockQuantity} remaining units retaken${snapshot.stockPending?" · opening stock pending":""}`:"Stock: unchanged (goods not returned to saleable stock)"
 ]}]};
 const changedCustomer={...customer,originalImportedBalance:customer.originalImportedBalance??customer.balance,balance:snapshot.balanceAfter,history:[...(Array.isArray(customer.history)?customer.history:[]),{at,by,what:"Imported bill cancellation",details:[`Invoice: ${text(row.no)}`,`Balance: ${money(snapshot.balanceBefore)} → ${money(snapshot.balanceAfter)}`,`Reason: ${snapshot.reason}`]}]};
 return {...next,"sales-invoices":(next["sales-invoices"]??[]).map(r=>r.id===row.id?invoice:r),customers:(next.customers??[]).map(c=>c.id===customer.id?changedCustomer:c)};
}

/** Local test cashbook records a simulated refund, never a real outgoing transaction. */
export function historicalCancellationCashbookEntries(store:Store){
 return (store["sales-invoices"]??[]).flatMap(row=>{const c=historicalCancellationOf(row);return c&&c.refundAmount>0?[{id:`cancel-refund-${c.id}`,date:c.date,what:`Test cancellation refund to ${text(row.customer)} · ${c.sourceFirm||"Source firm not recorded"}`,ref:[text(row.no),c.refundReference].filter(Boolean).join(" · "),mode:c.mode==="Cash refund"?"Cash":c.mode==="UPI refund"?"UPI":"Bank transfer",moneyIn:0,moneyOut:c.refundAmount}]:[];});
}
