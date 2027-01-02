import {isHistoricalPaymentIn} from "./vyapar-test-data";
import {invoiceDisplayTime} from "./invoice-time";
import {hasActiveRateCorrections} from "./format";
import { date, dueOf, linesOf, money, num, seasonOf, text, totalsOf } from "./format";
import { ledgerBill, oldestLedgerBills, receiptAllocationPreview } from "./farmer-ledger-model";
import { isValidLedgerDate } from "./farmer-ledger-analytics";
import { ledgerSeasonStart, previousLedgerSeason, ledgerBillClass, ledgerProductClassIndex, insideLineValue, ledgerLineRate } from "./inside-ledger-ui";
import { NO_INTEREST_POLICY, type InterestCategory, type InterestPolicy } from "./interest-policy";
import { cashLentInterestEstimate } from "./cash-lent-model";
import { pendingBillInterest } from "./ledger-interest";
import {historicalSourceOpenBillDue} from "./historical-firm-balance";
import type { Row, Store } from "./types";
import { historicalDirectPayments } from "./vyapar-direct-payments";
import { historicalCancellationOf } from "./historical-cancel";
import { cropPayouts } from "./crop-intake-model";
import { paddyOf, isPaddyReceipt } from "./paddy-settlement";
export type CollectionScope="all"|"current"|"earlier"|"older";
export function collectionPeriodLabel(scope:CollectionScope){
 return {all:"All bills",current:"This season",earlier:"Last season",older:"Older bills"}[scope];
}
export function collectionPeriodDescription(scope:CollectionScope,current:string){
 const previous=previousLedgerSeason(current);
 return scope==="current"?current:scope==="earlier"?previous??"Previous season":scope==="older"?"Before "+(previous??current):"All seasons";
}
export function collectionBillPeriod(d:string,current:string):"current"|"earlier"|"older"|"other"{
 if(!isValidLedgerDate(d))return "other";
 const prior=previousLedgerSeason(current),priorStart=prior&&ledgerSeasonStart(prior);
 const billSeason=seasonOf(d);
 return billSeason===current?"current":prior&&billSeason===prior?"earlier":priorStart&&d<priorStart?"older":"other";
}
export type CollectionCategory=InterestCategory|"Mixed"|"Unclassified";
export type CollectionCategoryFilter="all"|InterestCategory|"other";
export type CollectionStatusFilter="all"|"outstanding"|"unpaid"|"partial"|"closed"|"returned"|"cancelled"|"payments"|"paymentout"|"allpayments";
export type CollectionSortKey="no"|"date"|"season"|"category"|"billed"|"settled"|"due"|"applied"|"after"|"status";
export type CollectionSort={key:CollectionSortKey;direction:"asc"|"desc"};
export type CollectionBillRow={sourceFirm?:string;category:CollectionCategory;id:string;no:string;date:string;season:string;period:"current"|"earlier"|"older"|"other";billed:number;settled:number;due:number;returned:number;applied:number|null;after:number|null;status:string;cancelled:boolean;recordedInterest?:number};
export function collectionWorkspaceRows(bills:Row[],preview:ReturnType<typeof receiptAllocationPreview>,canPreview:boolean,season:string,products:Row[]=[]):CollectionBillRow[]{
 const allocations=new Map(preview.bills.map(p=>[p.id,p]));
 // Catalog-only evidence preserves matching rules; index once instead of scanning every product for every line.
 const categoryIndex=ledgerProductClassIndex(products,[]);
 return bills.map(b=>{
  const d=text(b.date),valid=isValidLedgerDate(d),billSeason=valid?seasonOf(d):"Date not recorded",a=ledgerBill(b),p=allocations.get(b.id),cancelled=b.status==="Cancelled"||b.status==="Reversed";
  const period=collectionBillPeriod(d,season);
  return {sourceFirm:text(b.sourceFirm),category:ledgerBillClass(b,categoryIndex),id:b.id,no:text(b.no)||"Unnumbered",date:d,season:billSeason,period,billed:cancelled?totalsOf(b).total:a.billed,settled:a.settled,due:a.due,returned:a.returned,applied:canPreview?p?.applied??0:null,after:canPreview?p?.dueAfter??a.due:null,status:cancelled?"Cancelled":a.due<=0?"Paid / closed":!canPreview?(a.settled>0?"Partial":"Unpaid"):p?.status??(a.settled>0?"Partial":"Unpaid"),cancelled};
 }).sort((a,b)=>a.date.localeCompare(b.date)||a.no.localeCompare(b.no)||a.id.localeCompare(b.id));
}

export function collectionBillDays(billDate:string,today:string):number|null{
 if(!isValidLedgerDate(billDate)||!isValidLedgerDate(today)||billDate>today)return null;
 return Math.round((Date.parse(today+"T00:00:00Z")-Date.parse(billDate+"T00:00:00Z"))/86400000);
}
/** Clear applied interest first, then oldest invoice principal. */
export function collectionTenderByBill(rows:Row[],amount:number,principalCap:number,entries:readonly {invoiceId:string;amount:number}[]){
 const round=(n:number)=>Math.round(n*100)/100;
 let left=round(Math.max(0,amount));
 const interestAllocations=oldestLedgerBills(rows).flatMap(b=>{const amount=round(Math.min(left,Math.max(0,entries.filter(e=>e.invoiceId===b.id).reduce((n,e)=>n+e.amount,0))));left=round(left-amount);return amount>0?[{invoiceId:b.id,no:text(b.no),amount}]:[];});
 return {principalTender:left,interestPaid:round(amount-left),interestAllocations,unallocated:round(Math.max(0,left-principalCap))};
}
export function collectionRowsWithInterest(rows:CollectionBillRow[],entries:readonly {invoiceId:string;amount:number}[],links:readonly {invoiceId:string;amount:number}[],today:string,recorded=new Map<string,number>()){
 const round=(v:number)=>Math.round(v*100)/100;
 const charged=new Map(entries.map(e=>[e.invoiceId,e.amount]));
 const paid=new Map<string,number>();for(const link of links)paid.set(link.invoiceId,round((paid.get(link.invoiceId)??0)+link.amount));
 return rows.map(row=>{
   const recordedInterest=row.cancelled?0:recorded.get(row.id)??0;
   const interest=row.cancelled?0:round((charged.get(row.id)??0)+recordedInterest);
   const interestPaid=Math.min(interest,paid.get(row.id)??0);
   const totalPayable=round(row.due+interest);
   const applied=row.applied===null?null:round(row.applied+interestPaid);
   const after=applied===null?null:round(totalPayable-applied);
   const status=row.cancelled?row.status:row.returned>0&&row.billed===0&&interest<=0?"Returned":after===null?row.status:after===0?(totalPayable>0?"Closed":"Paid / closed"):applied&&applied>0?"Part-paid":recordedInterest>0&&row.due===0?"Interest due":row.status==="Closed"?"Unpaid":row.status;
   return {...row,recordedInterest,days:collectionBillDays(row.date,today),interest,totalPayable,principalApplied:row.applied,interestPaid,applied,after,status};
 });
}
/** Recorded full-account KPI, independent of invoice filters, payment previews
 * and new proposed interest. Preserve the signed net non-invoice balance. */
export function collectionRecordedAccountSummary(balance:number,billPrincipal:number,recordedInterest:number){
 const round=(n:number)=>Math.round(n*100)/100;
 const total=round(balance),billDue=round(billPrincipal+recordedInterest);
 return {total,billDue,other:round(total-billDue)};
}
/** Reconciles the whole account, not just the visible invoice grid. All figures
 * are signed; an advance reduces the account balance but is not a bill payment.
 * Non-invoice amounts are net account balances, never assumed loan allocations. */
export function collectionAccountBreakdown(preview:ReturnType<typeof receiptAllocationPreview>,balance:number,interestDue:number,interestApplied:number,allAccountBillDue?:number){
 const round=(n:number)=>Math.round(n*100)/100;
 const billedDue=round(allAccountBillDue??preview.bills.reduce((n,b)=>n+b.dueBefore,0));
 const billApplied=round(preview.plan.split.reduce((n,b)=>n+b.amount,0));
 const otherBefore=round(balance-billedDue-interestDue);
 const otherApplied=round(preview.plan.other-interestApplied);
 const rows=[
  {key:"bills",label:"Outstanding invoices",before:billedDue,applied:billApplied,after:round(billedDue-billApplied)},
  {key:"interest",label:"Assessed interest",before:round(interestDue),applied:round(interestApplied),after:round(interestDue-interestApplied)},
  {key:"other",label:otherBefore<0?"Net account adjustment (credit)":"Cash lent / opening / other due",before:otherBefore,applied:otherApplied,after:round(otherBefore-otherApplied)},
  {key:"advance",label:"New advance credit",before:0,applied:preview.plan.advance,after:round(-preview.plan.advance)},
 ].filter(r=>r.key==="bills"||r.before!==0||r.applied!==0||r.after!==0);
 const total={before:round(rows.reduce((n,r)=>n+r.before,0)),applied:round(rows.reduce((n,r)=>n+r.applied,0)),after:round(rows.reduce((n,r)=>n+r.after,0))};
 return {rows,total};
}

/** Original loan vouchers are source evidence, not sales or allocated balances. */
export function collectionCashLentVouchers(rows:Row[],customer:Row,firm:string,asOf?:string,sourceFirm=""){
 return rows.filter(r=>r.customer===customer.name&&(text(r.firmId)||"main")===firm&&r.status!=="Cancelled"&&r.status!=="Reversed"&&num(r.amount)>0&&(customer.sourceImport===true?(r.sourceImport===true&&r.sourcePartyId===customer.id||r.historicalTest===true&&r.historicalCustomerId===customer.id):r.sourceImport!==true&&r.historicalTest!==true)&&(!sourceFirm||text(r.sourceFirm)===sourceFirm))
 .map(r=>({id:r.id,no:text(r.no)||"Unnumbered voucher",date:text(r.date),amount:num(r.amount),reason:text(r.reason),mode:text(r.mode),interestRate:num(r.interestRate),interestPeriod:text(r.interestPeriod),estimate:asOf&&num(r.interestRate)>0?cashLentInterestEstimate(r,asOf):null}))
 .sort((a,b)=>b.date.localeCompare(a.date)||a.no.localeCompare(b.no));
}
export function collectionRecordedStatus(row:CollectionBillRow):"cancelled"|"returned"|"closed"|"partial"|"unpaid"{
 if(row.cancelled)return "cancelled";
 if(row.returned>0&&row.billed===0&&(row.recordedInterest??0)<=0)return "returned";
 return row.due+(row.recordedInterest??0)<=0?"closed":row.settled>0||row.recordedInterest?"partial":"unpaid";
}
export function collectionRowStatusMatches(row:CollectionBillRow,status:CollectionStatusFilter){
 return status==="all"||status==="outstanding"&&!row.cancelled&&row.due+(row.recordedInterest??0)>0||status==="returned"&&!row.cancelled&&row.returned>0||collectionRecordedStatus(row)===status;
}
export function scopedCollectionRows<T extends CollectionBillRow>(rows:T[],scope:CollectionScope,includeClosed:boolean,query="",category:CollectionCategoryFilter="all",status:CollectionStatusFilter="all"){
 const q=query.trim().toLowerCase();
 return rows.filter(r=>(scope==="all"||r.period===scope)&&(includeClosed||!r.cancelled&&r.due+(r.recordedInterest??0)>0)&&collectionRowStatusMatches(r,status)&&(category==="all"||(category==="other"?r.category==="Mixed"||r.category==="Unclassified":r.category===category))&&(!q||[r.no,r.season,r.date,r.category].some(v=>v.toLowerCase().includes(q))));
}
/** Amount shown in filtered bill KPIs. Paid shows the recorded settled amount,
 * while unpaid and other views retain the recorded outstanding amount. */
export function collectionFilteredSummary(rows:CollectionBillRow[],status:CollectionStatusFilter){
 const totals=collectionViewTotals(rows);
 const due=Math.round(rows.filter(r=>!r.cancelled).reduce((n,r)=>n+r.due+(r.recordedInterest??0),0)*100)/100;
 const settled=totals.settled??0;
 return {count:rows.length,billed:totals.billed??0,due,settled,amount:status==="closed"?settled:due,amountLabel:status==="closed"?"paid":"due"};
}
/** Actual receipt events, never invoice settlements counted a second time. */
export function collectionPaymentInRows(receipts:Row[],customer:Row,scope:CollectionScope,season:string,sourceFirm:string,query:string,category:CollectionCategoryFilter,status:CollectionStatusFilter){
 if((status!=="all"&&status!=="payments")||category!=="all")return [];
 const q=query.trim().toLowerCase(),historical=customer.sourceImport===true,firm=text(customer.firmId)||"main";
 return receipts.filter(r=>r.status!=="Cancelled"&&r.status!=="Reversed"&&(text(r.firmId)||"main")===firm&&num(r.amount)>0&&(historical?isHistoricalPaymentIn(r)?r.sourcePartyId===customer.id:r.historicalTest===true&&r.historicalCustomerId===customer.id:r.sourceImport!==true&&r.historicalTest!==true&&r.customer===customer.name)&&(scope==="all"||collectionBillPeriod(text(r.date),season)===scope)&&(!sourceFirm||text(r.historicalSourceFirm||r.sourceFirm)===sourceFirm)&&(!q||[r.no,r.sourceReferenceNo,r.date,r.mode].some(x=>text(x).toLowerCase().includes(q)))).slice().sort((a,b)=>text(a.date).localeCompare(text(b.date)));
}
/** Filter recorded farmer outgoing transactions independently of sales and receipt history. */
export function collectionPaymentOutRows(rows:Row[],scope:CollectionScope,season:string,sourceFirm:string,query:string,category:CollectionCategoryFilter){
 if(category!=="all")return [];
 const q=query.trim().toLowerCase();
 return rows.filter(r=>(scope==="all"||collectionBillPeriod(text(r.date),season)===scope)&&(!sourceFirm||text(r.sourceFirm)===sourceFirm)&&(!q||[r.no,r.sourceReferenceNo,r.date,r.mode,"Payment-Out"].some(x=>text(x).toLowerCase().includes(q)))).slice().sort((a,b)=>text(a.date).localeCompare(text(b.date)));
}
/** Recorded payment activity for the selected period and source, independent
 * of invoice-only category/status. Outgoing totals use original principal given,
 * never the balance still to repay; receipts are not summed with bill settlements. */
export function collectionPaymentActivityKpis(receipts:Row[],outgoing:Row[],customer:Row,scope:CollectionScope,season:string,sourceFirm:string,query:string){
 const incoming=collectionPaymentInRows(receipts,customer,scope,season,sourceFirm,query,"all","payments");
 const outgoingEvents=collectionPaymentOutRows(outgoing,scope,season,sourceFirm,query,"all");
 const sumCents=(rows:Row[],field:string)=>rows.reduce((n,r)=>n+Math.round(num(r[field])*100),0)/100;
 return {paymentIn:{count:incoming.length,amount:sumCents(incoming,"amount")},paymentOut:{count:outgoingEvents.length,amount:sumCents(outgoingEvents,"given")}};
}
/** Display-only history. Each actual receipt, original outgoing voucher, or
 * independently recorded payout is represented once. Bill reductions, credit
 * adjustments and interest assessments are not new payments. */
export type FarmerPaymentEvent={id:string;date:string;reference:string;sourceFirm:string;type:string;direction:"in"|"out";mode:string;amount:number;note?:string};
export function farmerPaymentHistory(store:Store,customer:Row,outgoing:Row[]):FarmerPaymentEvent[]{
 const historical=customer.sourceImport===true,firm=text(customer.firmId)||"main";
 const active=(r:Row)=>!["Cancelled","Reversed","Draft","Void"].includes(text(r.status));
 const belongs=(r:Row)=>(text(r.firmId)||"main")===firm&&(historical?r.sourceImport===true?r.sourcePartyId===customer.id||(!r.sourcePartyId&&r.customer===customer.name):r.historicalTest===true&&r.historicalCustomerId===customer.id:r.sourceImport!==true&&r.historicalTest!==true&&r.customer===customer.name&&(!r.customerId||r.customerId===customer.id));
 const rows:FarmerPaymentEvent[]=[];
 const add=(id:string,d:unknown,ref:unknown,source:unknown,type:string,direction:"in"|"out",mode:unknown,amount:unknown,note?:string)=>{
   const n=num(amount);if(n<=0||!Number.isFinite(n))return;
   rows.push({id,date:text(d),reference:text(ref)||"—",sourceFirm:text(source),type,direction,mode:text(mode)||"Not recorded",amount:n,note});
 };
 for(const r of collectionPaymentInRows(store.receipts??[],customer,"all","","","","all","payments").filter(active)){
   const crop=isPaddyReceipt(r),type=crop?"Crop settlement":r.loanPosting?"Loan repayment":num(r.interestPaid)>0?"Payment with interest":text(r.notes)==="Received at billing"||r.id.startsWith("sale-receipt:")?"Bill payment":"Payment received";
   add("receipt:"+r.id,r.date,r.sourceReferenceNo||r.no,r.historicalSourceFirm||r.sourceFirm,type,"in",r.mode,r.amount,crop?"Non-cash adjustment":undefined);
   const p=paddyOf(r);if(p?.payoutStatus==="Paid"&&p.payoutDate&&!r.cropIntakeId)add("legacy-crop:"+r.id,p.payoutDate,p.payoutReference||r.no,r.historicalSourceFirm||r.sourceFirm,"Crop payout","out",p.payoutMode,p.payout);
 }
 if(historical){
   const direct=historicalDirectPayments(store,customer);
   for(const r of direct.byBill.values()){
     if((text(r.firmId)||"main")!==firm)continue;
     add("direct:"+r.id+":cash",r.date,r.no,r.sourceFirm,"Bill payment","in","Cash",r.cash);
     add("direct:"+r.id+":upi",r.date,r.no,r.sourceFirm,"Bill payment","in","UPI",r.upi);
   }
 }
 for(const r of outgoing)add("outgoing:"+r.id,r.date,r.sourceReferenceNo||r.no,r.sourceFirm,"Money given / cash lent","out",r.mode,r.given);
 const ownedInvoiceIds=new Set((store["sales-invoices"]??[]).filter(belongs).map(r=>r.id));
 for(const r of (store["sales-returns"]??[]).filter(r=>(text(r.firmId)||"main")===firm&&ownedInvoiceIds.has(text(r.invoiceId))&&active(r)&&r.status==="Refunded"))add("return:"+r.id,r.date,r.refundReference||r.no,r.sourceFirm,"Return refund","out",r.refundMode,r.refundAmount);
 for(const r of (store["sales-invoices"]??[]).filter(belongs)){
   const c=historicalCancellationOf(r);
   if(c)add("cancel:"+c.id,c.date,c.refundReference||r.no,c.sourceFirm,"Cancellation refund","out",c.mode,c.refundAmount);
 }
 for(const r of (store["crop-intakes"]??[]).filter(r=>belongs(r)&&active(r)))for(const p of cropPayouts(r))add("crop:"+p.id,p.date,p.reference||r.no,r.sourceFirm,"Crop payout","out",p.mode,p.amount);
 const unique=new Map<string,FarmerPaymentEvent>();for(const r of rows)if(!unique.has(r.id))unique.set(r.id,r);
 return [...unique.values()].sort((a,b)=>b.date.localeCompare(a.date)||a.id.localeCompare(b.id));
}
export function scopedFarmerPaymentHistory(rows:FarmerPaymentEvent[],scope:CollectionScope,season:string,sourceFirm:string,query:string){
 const q=query.trim().toLowerCase();
 return rows.filter(r=>(scope==="all"||collectionBillPeriod(r.date,season)===scope)&&(!sourceFirm||r.sourceFirm===sourceFirm)&&(!q||[r.reference,r.date,r.type,r.mode,r.sourceFirm,r.direction==="in"?"Payment-In":"Payment-Out"].some(x=>x.toLowerCase().includes(q))));
}
/** Ledger payment activity is lifetime through today, not an invoice-season total.
 * Undated original records stay visible as "Not recorded", never assigned a date. */
export function farmerPaymentHistoryThrough(rows:FarmerPaymentEvent[],today:string){
 return rows.filter(r=>!isValidLedgerDate(r.date)||r.date<=today);
}
export function farmerPaymentHistoryTotals(rows:FarmerPaymentEvent[]){
 const sum=(direction:"in"|"out")=>{const matches=rows.filter(r=>r.direction===direction);return {count:matches.length,amount:matches.reduce((n,r)=>n+Math.round(r.amount*100),0)/100};};
 return {paymentIn:sum("in"),paymentOut:sum("out")};
}
/** Dated non-invoice transactions are displayed only when source proof reconciles
 * the account. They never become sales bills or change receipt allocation. A
 * bill number/category search and a paid/partial/returned filter remain bill-only. */
export function collectionPeriodOtherRows(rows:Row[],scope:CollectionScope,season:string,sourceFirm:string,query:string,category:CollectionCategoryFilter,status:CollectionStatusFilter){
 if(query.trim()||category!=="all"||!["all","outstanding","unpaid"].includes(status))return [];
 return rows.filter(r=>(scope==="all"||collectionBillPeriod(text(r.date),season)===scope)&&(!sourceFirm||text(r.sourceFirm)===sourceFirm));
}
export function collectionPeriodDueSummary(bills:CollectionBillRow[],status:CollectionStatusFilter,otherRows:Row[]){
 const summary=collectionFilteredSummary(bills,status);
 const other=Math.round(otherRows.reduce((n,r)=>n+Math.round(num(r.amount)*100),0))/100;
 return {...summary,other,otherCount:otherRows.length,amount:Math.round((summary.amount+other)*100)/100};
}
/** Source-firm dropdown describes the same filtered records as the grid.
 * These display counts never change the outstanding payment allocation target. */
export function collectionSourceFirmOptions(rows:CollectionBillRow[],firms:string[],scope:CollectionScope,query:string,category:CollectionCategoryFilter,status:CollectionStatusFilter){
 const matching=scopedCollectionRows(rows,scope,true,query,category,status);
 return ["",...firms].map(value=>{
   const visible=value?matching.filter(r=>r.sourceFirm===value):matching;
   const summary=collectionFilteredSummary(visible,status);
   return {value,...summary,label:`${value||"All source firms"} · ${summary.count} ${summary.count===1?"bill":"bills"} · ${money(summary.amount)} ${summary.amountLabel}`};
 });
}
const natural = new Intl.Collator("en-IN",{numeric:true,sensitivity:"base"});
/** Period and historical source-firm are explicit allocation targets, not just display filters. */
export function collectionScopeSelection(bills:Row[],scope:CollectionScope,season:string,sourceFirm:string,balance:number,receiptDate:string,interest=new Map<string,number>()){
 const rows=bills.filter(b=>{
   const d=text(b.date),valid=isValidLedgerDate(d);
   return b.status!=="Cancelled"&&b.status!=="Reversed"&&ledgerBill(b).due+(interest.get(b.id)??0)>0&&valid&&d<=receiptDate&&(!sourceFirm||text(b.sourceFirm)===sourceFirm)&&(scope==="all"||collectionBillPeriod(d,season)===scope);
 });
 const due=Math.round(rows.reduce((n,b)=>n+ledgerBill(b).due+(interest.get(b.id)??0),0)*100)/100;
 return {ids:rows.map(b=>b.id),due,collectable:Math.round(Math.min(Math.max(0,balance),due)*100)/100,count:rows.length};
}
export function sortCollectionRows<T extends CollectionBillRow>(rows:T[],sort:CollectionSort){
 return [...rows].sort((a,b)=>{
  const av=a[sort.key],bv=b[sort.key];
  // Missing values always go last, independent of sort direction.
  if(av===null||bv===null)return av===bv?0:av===null?1:-1;
  const n=typeof av==="number"&&typeof bv==="number"?av-bv:natural.compare(String(av),String(bv));
  return (sort.direction==="asc"?n:-n)||a.date.localeCompare(b.date)||natural.compare(a.no,b.no)||a.id.localeCompare(b.id);
 });
}
export function collectionViewTotals(rows:CollectionBillRow[]){
 const active=rows.filter(r=>!r.cancelled),round=(n:number)=>Math.round(n*100)/100;
 const sum=(k:"billed"|"settled"|"due"|"applied"|"after")=>active.some(r=>r[k]===null)?null:round(active.reduce((n,r)=>n+(r[k]??0),0));
 return {billed:sum("billed"),settled:sum("settled"),due:sum("due"),applied:sum("applied"),after:sum("after"),closing:active.filter(r=>r.due+(r.recordedInterest??0)>0&&r.after===0).length,partial:active.filter(r=>(r.applied??0)>0&&(r.after??0)>0).length,remaining:active.filter(r=>(r.after??0)>0).length};
}
/** Original bill due can support a labelled interest quote even when the
 * whole historical account does not reconcile for hypothetical allocation. */
export function collectionGridInterestAllowed(row:CollectionBillRow,bill:Row|undefined,historical:boolean){
 if(row.cancelled||row.due<=0||!bill||!isValidLedgerDate(row.date))return false;
 return !historical||typeof bill.sourceDue==="number"&&Number.isFinite(bill.sourceDue)&&Math.abs(dueOf(bill)-row.due)<0.005;
}
export function collectionInterestSelected(row:CollectionBillRow,policy:InterestPolicy,ids:string[]){
 if(row.cancelled||row.due<=0||row.category==="Mixed"||row.category==="Unclassified")return false;
 return policy[row.category]==="all"||policy[row.category]==="select"&&ids.includes(row.id);
}
/** Convert a whole-category default to explicit selected IDs without dropping
 * the other unpaid bills, even if they are hidden by filters or sorting. */
export function toggleCollectionInterest(rows:CollectionBillRow[],row:CollectionBillRow,policy:InterestPolicy,ids:string[],enabled:boolean){
 if(row.cancelled||row.due<=0||row.category==="Mixed"||row.category==="Unclassified")return {policy,ids};
 const category=row.category;
 const categoryRows=rows.filter(r=>r.category===category&&!r.cancelled&&r.due>0);
 const categoryIds=new Set(categoryRows.map(r=>r.id));
 const next=ids.filter(id=>!categoryIds.has(id));
 for(const r of categoryRows)if(r.id===row.id?enabled:collectionInterestSelected(r,policy,ids))next.push(r.id);
 return {policy:{...policy,[category]:"select" as const},ids:[...new Set(next)]};
}
/** Select a single category in an explicit period and source firm; paid, cancelled,
 * invalid-date and not-yet-issued bills are excluded. Search/sort do not affect targeting. */
export function collectionBulkCandidates(rows:CollectionBillRow[],ids:readonly string[],category:InterestCategory){
 const allowed=new Set(ids);
 return rows.filter(r=>allowed.has(r.id)&&r.category===category&&!r.cancelled&&r.due>0);
}
/** Explicit selection for a common-rate estimate, independent of item category.
 * This does not modify firm policy or post an interest assessment. */
export function collectionBulkSelection(rows:CollectionBillRow[],ids:readonly string[]){
 const allowed=new Set(ids);
 return rows.filter(r=>allowed.has(r.id)&&!r.cancelled&&r.due>0);
}
export function toggleCollectionBulkSelection(selected:readonly string[],targets:readonly CollectionBillRow[],enabled:boolean){
 const ids=new Set(selected),targetIds=new Set(targets.map(r=>r.id));
 if(enabled)for(const id of targetIds)ids.add(id);else for(const id of targetIds)ids.delete(id);
 return [...ids];
}
/** Keep every other existing selection as-is, even when hidden by period or source. */
export function setCollectionInterestGroup(rows:CollectionBillRow[],targets:CollectionBillRow[],category:InterestCategory,policy:InterestPolicy,ids:string[],enabled:boolean){
 const categoryRows=rows.filter(r=>r.category===category&&!r.cancelled&&r.due>0);
 const targetIds=new Set(targets.filter(r=>r.category===category).map(r=>r.id));
 const categoryIds=new Set(categoryRows.map(r=>r.id));
 const next=ids.filter(id=>!categoryIds.has(id));
 for(const r of categoryRows)if(targetIds.has(r.id)?enabled:collectionInterestSelected(r,policy,ids))next.push(r.id);
 return {policy:{...policy,[category]:"select" as const},ids:[...new Set(next)]};
}
/** The drill-down preserves each recorded line and its original archived amount. */
export function collectionInvoiceItems(bill:Row|undefined){
 if(!bill)return [];
 return linesOf(bill).map((line,index)=>({
   index:index+1,product:text(line.product).trim()||"Item name not recorded",batch:text(line.batch),mfg:text(line.mfg),expiry:text(line.expiry),company:text(line.company),
   quantity:typeof line.qty==="number"&&Number.isFinite(line.qty)?line.qty:null,unit:text(line.unit),
   rate:ledgerLineRate(bill,line),amount:insideLineValue(bill,line),
 }));
}
export function collectionPrintSourceShop(source:string,shops:Row[]):Row|undefined{
 const key=source.trim().toLowerCase();if(!key)return;
 const matches=shops.filter(s=>[text(s.sourceFirm),text(s.shopName||s.name)].some(v=>v.trim().toLowerCase()===key));
 return matches.length===1?matches[0]:undefined;
}
type SelectedBillPrint={paymentDate:string;method:string;interest:number;applied:number|null;remaining:number|null;accountBefore:number;accountAfter:number|null;printedTime:string};
export function collectionListPrint(rows:CollectionBillRow[],scope:CollectionScope,farmer:Row,season:string,today:string,quotes:ReadonlyMap<string,{amount:number|null}>=new Map(),billById:ReadonlyMap<string,Row>=new Map(),selected?:SelectedBillPrint){
 const sum=(key:"billed"|"settled"|"due")=>Math.round(rows.filter(r=>!r.cancelled).reduce((n,r)=>n+r[key],0)*100)/100;
 const active=rows.filter(r=>!r.cancelled);
 const recordedTotal=Math.round(active.reduce((n,r)=>n+(r.recordedInterest??0),0)*100)/100;
 const estimateTotal=Math.round(active.filter(r=>r.due>0).reduce((n,r)=>n+(quotes.get(r.id)?.amount??0),0)*100)/100;
 const interestTotal=Math.round((recordedTotal+estimateTotal)*100)/100;
 const single=rows.length===1&&selected?rows[0]:undefined;
 const sourceFirms=[...new Set(rows.map(r=>text(r.sourceFirm).trim()||"Firm not recorded"))];
 const sourceReferenceFirm=farmer.sourceImport===true?(sourceFirms.length===1?sourceFirms[0]:"Multiple firms"):undefined;
 const partyLines=[`Phone: ${text(farmer.phone)||"Not recorded"}`,`Village: ${text(farmer.village)||"Not recorded"}`,...[text(farmer.address),[farmer.mandal,farmer.district,farmer.state,farmer.pin].map(text).filter(Boolean).join(", "),farmer.gstin?"GSTIN: "+text(farmer.gstin):""].filter(Boolean)];
 const interestCell=(r:CollectionBillRow)=>{
  if(r.cancelled)return "—";
  const due=r.recordedInterest??0,quote=r.due>0?quotes.get(r.id):undefined;
  return [due>0?money(due)+" due":"",quote?quote.amount===null?"Review":money(quote.amount)+(due>0?" est.":""):""].filter(Boolean).join(" + ")||"—";
 };
 const doc={title:`${collectionPeriodLabel(scope)} · Bill list`,sourceReferenceFirm,partyLines,collectionList:true as const,collectionFirmId:text(farmer.firmId)||"main",collectionHistorical:farmer.sourceImport===true,collectionOutstanding:Math.round((sum("due")+recordedTotal)*100)/100,collectionItems:rows.map(r=>collectionInvoiceItems(billById.get(r.id))),summary:[["Principal due",money(sum("due"))],...(recordedTotal>0?[["Recorded interest due",money(recordedTotal)]]:[]),["Interest estimate",money(estimateTotal)],["Total due including interest",money(sum("due")+interestTotal)]] as [string,string][],date:today,partyLabel:"Farmer",partyName:text(farmer.name),meta:[["Period",collectionPeriodDescription(scope,season)],["Invoices",String(rows.length)],["Category",rows.length&&rows.every(r=>r.category===rows[0].category)?rows[0].category:"All / mixed categories"]] as [string,string][],table:{head:["S.No","Invoice","Date","Category","Billed","Settled","Due",recordedTotal>0?"Interest (due/est.)":"Interest (est.)","Status","Source firm"],rows:rows.map((r,i)=>[String(i+1),r.no,isValidLedgerDate(r.date)?r.date.split("-").reverse().join("/"):r.date||"Not recorded",r.category,money(r.billed),money(r.settled),money(r.due),interestCell(r),r.cancelled?"Cancelled":(r.recordedInterest??0)>0&&r.due===0?"Interest due":r.returned>0?(r.billed===0?"Returned":(r.due<=0?"Closed":"Open")+" · Part return "+money(r.returned)):r.due<=0?"Paid / closed":r.settled>0?"Partial":"Unpaid",r.sourceFirm||"Current firm"]),right:[4,5,6,7],foot:["","Total (active)","","",money(sum("billed")),money(sum("settled")),money(sum("due")),money(interestTotal),"",""]},note:"Recorded balances before proposed payment. "+(rows.some(r=>{const b=billById.get(r.id);return !!b&&hasActiveRateCorrections(b);})?"Corrected invoice totals include audited price corrections. ":"")+(recordedTotal>0?"Previously assessed interest is included separately. ":"")+"Interest estimates are not posted charges. This list is not a payment receipt."};
 if(!single||!selected)return doc;
 const round=(n:number)=>Math.round(n*100)/100;
 const payable=round(single.due+selected.interest);
 const newInterest=round(Math.max(0,selected.interest-(single.recordedInterest??0)));
 const sourceBill=billById.get(single.id);

 const allAccountBills=Array.from(billById.values()).filter(b=>b.customer===farmer.name&&(text(b.firmId)||"main")===(text(farmer.firmId)||"main")&&(b.sourceImport===true)===(farmer.sourceImport===true));
 const firmBills=allAccountBills.filter(b=>farmer.sourceImport!==true||!!text(single.sourceFirm)&&text(b.sourceFirm)===text(single.sourceFirm));
 const sameFirmDue=sourceBill&&firmBills.some(b=>b.id===sourceBill.id)?farmer.sourceImport===true?historicalSourceOpenBillDue({"sales-invoices":allAccountBills},farmer,text(single.sourceFirm)):round(firmBills.reduce((n,b)=>n+(b.status==="Reversed"?0:ledgerBill(b).due),0)):null;
 const otherDue=sameFirmDue===null?null:round(Math.max(0,sameFirmDue-single.due));
 // Historical figures are only verified recorded principal for this source firm.
 // Keep account context outside the amount payable for the selected invoice.
 const collectionAccountSummary:[string,string][]=[["Old Balance",otherDue===null?"Not recorded":money(otherDue)],["Current Balance",sameFirmDue===null?"Not recorded":money(sameFirmDue)]];
 const summary:[string,string][]=[["Bill Amount",money(single.billed)],["Received / adjusted",money(single.settled)],["Balance",money(single.due)],...((single.recordedInterest??0)>0?[["Interest due",money(single.recordedInterest)]] as [string,string][]:[]),...(newInterest>0?[["Interest added",money(newInterest)]] as [string,string][]:[]),["Total to pay",money(payable)]];
 const table={...doc.table,head:[...doc.table.head],rows:doc.table.rows.map(r=>[...r]),foot:[...doc.table.foot]};table.head[4]="Bill amount";table.head[5]="Paid / adjusted";table.head[6]="Balance";table.head[7]="Interest";table.rows[0][7]=money(selected.interest);table.foot[7]=money(selected.interest);
 return {...doc,title:"Bill details",number:single.no,date:single.date,summary,collectionAccountSummary,collectionAccountFirm:single.sourceFirm||"Current firm",...(sourceBill&&doc.collectionItems[0]?.length>0&&doc.collectionItems[0].every(item=>item.quantity!==null&&item.rate!==null&&item.amount!==null)?{sourceInvoice:{...sourceBill,__collectionBillPrint:{accountSummary:collectionAccountSummary,interestDue:single.recordedInterest??0,interestAdded:newInterest,payable}}}:{}),table,meta:[["Bill date",date(single.date)||"Not recorded"],["Time",sourceBill?invoiceDisplayTime(sourceBill):"Not recorded"],["Season",single.season],["Firm",single.sourceFirm||"Current firm"],["Category",single.category],["Payment status",single.cancelled?"Cancelled":single.due<=0?"Paid":single.settled>0?"Partial":"Credit"],["Printed on",date(today)+" · "+selected.printedTime]] as [string,string][],note:"This is not a payment receipt. "+(newInterest>0?"Interest shown is not saved until the payment is saved.":""),collectionSingleBill:true as const};

}

export type CollectionInterestMode="monthly"|"annual"|"fixed";
export type CollectionInterestInput={mode:CollectionInterestMode;value:string};
/** Quote from recorded invoice date to the current date. The current-due
 * estimate is explicitly separate from a verified retrospective assessment. */
export function collectionGridInterestEstimate(row:CollectionBillRow,input:CollectionInterestInput,today:string){
 if(row.cancelled||row.due<=0)return {days:0,amount:null,problem:"Not eligible"};
 if(!isValidLedgerDate(row.date)||!isValidLedgerDate(today)||row.date>today)return {days:0,amount:null,problem:"Review bill date"};
 const days=Math.round((Date.parse(today+"T00:00:00Z")-Date.parse(row.date+"T00:00:00Z"))/86400000);
 const value=Number(input.value);
 if(!["monthly","annual","fixed"].includes(input.mode)||!input.value.trim()||!Number.isFinite(value)||value<=0||Math.abs(value*100-Math.round(value*100))>0.00001||input.mode!=="fixed"&&value>100)return {days,amount:null,problem:"Enter agreed amount / rate"};
 const amount=Math.round((input.mode==="fixed"?value:row.due*(value/100)*days/(input.mode==="annual"?365:30))*100)/100;
 return {days,amount,problem:""};
}

/** Use verified reducing-principal history for live bills. For imported or
 * unreconciled history retain the clearly labelled current-principal estimate;
 * never double-count a previously assessed interval. */
export function collectionGridInterestQuote(row:CollectionBillRow,input:CollectionInterestInput,today:string,bill:Row|undefined,customer:Row,receipts:Row[],settlements:Row[],products:Row[]){
 const imported=bill?.sourceImport===true;
 const assessments=settlements.filter(s=>s.customer===customer.name&&(text(s.firmId)||"main")===(text(customer.firmId)||"main")&&s.status!=="Reversed"&&s.status!=="Cancelled"&&num(s.interest)>0&&isValidLedgerDate(s.date)&&text(s.date)>=row.date&&(!Array.isArray(s.interestBillBreakdown)||(s.interestBillBreakdown as {id:string;interest:number}[]).some(q=>q.id===row.id&&num(q.interest)>0)));
 const last=assessments.map(s=>text(s.date)).sort().at(-1);
 let base=collectionGridInterestEstimate(row,input,today);
 const label=row.category==="Mixed"||row.category==="Unclassified"?"Manual whole-bill estimate":input.mode==="fixed"?"Fixed quote":"Current due estimate";
 if(last){
   if(last>=today||last.slice(0,4)===today.slice(0,4))return {...base,amount:null,problem:imported?"Interest already assessed this year or on a later date. Collect existing dues only.":"Already assessed this year or on a later date. Collect existing dues only.",label:"Review"};
   // After a new calendar year, use only the remaining recorded principal
   // from the last assessment date. Never charge interest on interest.
   base=collectionGridInterestEstimate({...row,date:last},input,today);
   if(imported)return {...base,label};
 }
 if(base.amount===null||!bill||input.mode==="fixed")return {...base,label};
 const quote=pendingBillInterest([bill],receipts,settlements,{rate:Number(input.value),period:input.mode==="annual"?"Annual":"Monthly",start:last||row.date,end:today,scope:"all",season:"All seasons"},today,customer,products);
 const result=quote.rows.find(r=>r.id===row.id);
 if(result?.problem.includes("already posted"))return {...base,amount:null,problem:"Already assessed; review later period",label:"Review"};
 return result&&!result.problem&&result.eligible?{...base,amount:result.interest,label:"Verified principal history"}:{...base,label};
}

/** Exact reviewed bill terms are revalidated against current balances at save. */
export type CollectionInterestAssessmentInput={invoiceId:string;mode:CollectionInterestMode;value:string;due:number;amount:number;acceptCurrentDueEstimate?:boolean};
export function collectionAssessmentQuote(bill:Row,input:CollectionInterestAssessmentInput,today:string,customer:Row,receipts:Row[],settlements:Row[],products:Row[]){
 const row=collectionWorkspaceRows([bill],receiptAllocationPreview([bill],ledgerBill(bill).due,0),true,seasonOf(today),products)[0];
 const q=collectionGridInterestQuote(row,input,today,bill,customer,receipts,settlements,products);
 // Applying a disclosed current-due quote is an agreed interest amount, not verified historical interest.
 const acceptedEstimate=input.acceptCurrentDueEstimate===true&&(q.label==="Current due estimate"||q.label==="Manual whole-bill estimate");
 const verified=bill.sourceImport!==true&&q.amount!==null&&q.amount>0&&(input.mode==="fixed"||q.label==="Verified principal history"||acceptedEstimate);
 return {verified,quote:q,row};
}
