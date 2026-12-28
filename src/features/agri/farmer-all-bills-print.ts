import { interestEligibility, type InterestPolicy, type CategoryInterestTerms, type InterestCategory } from "./interest-policy";
import { pendingBillInterest } from "./ledger-interest";
import { isHistoricalPaymentIn } from "./vyapar-test-data";
import type { Line, Row, Store } from "./types";
import { date, daysUntil, lineTax, lineTaxable, linesOf, money, num, seasonOf, text } from "./format";
import { ledgerBill, ledgerBillTotals, printAccountAdjustment, invoiceCashReceived, invoiceNonCashSettled, postedPaymentsForBill } from "./farmer-ledger-model";
import { billDueDate, isValidLedgerDate } from "./farmer-ledger-analytics";
import { roundMoney } from "./return-plan";
import {ledgerBillClass,ledgerProductClassIndex,previousLedgerSeason,type LedgerProductClass} from "./inside-ledger-ui";
import {collectionBillPeriod,collectionPeriodDescription} from "./payment-workspace";

export type AllBillsOptions={
  season:string;scope:"all"|"pending"|"paid";showCancelled:boolean;itemWise:boolean;payments:boolean;
  interestOn:boolean;method:"months"|"date"|"bag";rate:string;customRate:string;months:string;
  customMonths:string;tillDate:string;dateBasis:"bill"|"due";perBag:string;interestPolicy?:InterestPolicy;interestSelectedIds?:string[];categoryTerms?:CategoryInterestTerms;categoryBagRates?:Partial<Record<InterestCategory,string>>;billInterestRates?:Record<string,string>;billBagRates?:Record<string,string>;
};
export const OLDER_PRINT_SEASONS="Older bills";
export function printSeasonMatches(value:unknown,selected:string,current:string){
 if(selected==="All seasons")return true;
 if(!isValidLedgerDate(value))return false;
 if(selected===OLDER_PRINT_SEASONS)return collectionBillPeriod(text(value),current)==="older";
 return seasonOf(value)===selected;
}
export function printSeasonLabel(selected:string,current:string){
 if(selected==="All seasons")return "All seasons";
 if(selected===current)return `This season · ${current}`;
 if(selected===previousLedgerSeason(current))return `Last season · ${selected}`;
 if(selected===OLDER_PRINT_SEASONS)return `Older bills · ${collectionPeriodDescription("older",current)}`;
 return selected;
}
export const defaultAllBillsOptions=(today:string):AllBillsOptions=>({
  season:seasonOf(today),scope:"all",showCancelled:false,itemWise:true,payments:true,interestOn:false,
  method:"date",rate:"2",customRate:"",months:"3",customMonths:"",tillDate:today,dateBasis:"bill",perBag:"20",
});
export type PrintBillAllocation={bill:Row;total:number;allocated:number;pending:number;dueDate:string};
type PaymentAllocation={label:string;amount:number;invoiceId?:string;no?:string};
export type FarmerBillPrintBlock={bill:Row;category:LedgerProductClass|"Mixed";netBilled:number;settled:number;pending:number;interest:number;interestProblem?:string;historicalInterestEstimate?:boolean;status:"Paid"|"Partial"|"Pending"|"Cancelled";dueDate:string|null;knownBags:number|null;lines:Line[];};
/** Selection applies only to eligible unpaid invoice rows with the manual category rule. */
export function selectablePrintInterestBills(blocks:FarmerBillPrintBlock[],products:Row[],policy:InterestPolicy|undefined){
 if(!policy)return [];
 return blocks.flatMap(block=>{
  if(block.pending<=0||block.status==="Cancelled")return [];
  const rule=interestEligibility(block.bill,products,policy,[]);
  return policy[rule.category as keyof InterestPolicy]==="select"?[{block,category:rule.category}]:[];
 });
}
export function bulkPrintInterestSelection(selected:readonly string[],eligible:readonly string[],checked:boolean){
 const ids=new Set(eligible);
 return checked?[...new Set([...selected,...eligible])]:selected.filter(id=>!ids.has(id));
}
export type FarmerPaymentPrintRow={receipt:Row;allocation:PaymentAllocation[];scopedAmount:number|null;received:number};
export type FarmerBillsPrintModel={
  options:AllBillsOptions;blocks:FarmerBillPrintBlock[];payments:FarmerPaymentPrintRow[];
  totalBilled:number;settled:number;pending:number;accountAdjustment:number;amountDue:number;interest:number;payable:number;
  paidCount:number;partialCount:number;pendingCount:number;cancelledCount:number;billCount:number;itemCount:number;
  pendingBags:number|null;unlinkedPayments:number;excludedCancelled:number;explanation:string;problem:string;historical:boolean;
  pageEstimate:number;reportDate:string;scopeLabel:string;
}
const isCancelled=(row:Row)=>["cancelled","canceled","void","reversed"].includes(text(row.status).trim().toLowerCase());
const validNumeric=(raw:string)=>raw.trim()!==""&&Number.isFinite(Number(raw))&&Number(raw)>=0;
const asPositive=(raw:string)=>validNumeric(raw)&&Number(raw)>0?Number(raw):null;
const isBag=(unit:unknown)=>/^bags?$/i.test(text(unit).trim());

/** Only count saved bag quantities; no estimated pro-rata "bags" from money settled. */
export function exactPendingBags(bill:Row):number|null{
  const a=ledgerBill(bill);
  if(a.due<=0)return 0;
  if(a.settled>0||a.returned>0)return null; // money/bill-level allocation is not quantity-level allocation
  const lines=linesOf(bill);
  if(!lines.length||lines.some(l=>!text(l.unit).trim()||!Number.isFinite(Number(l.qty))||num(l.qty)<=0))return null;
  return roundMoney(lines.filter(l=>isBag(l.unit)).reduce((n,l)=>n+num(l.qty),0));
}

export function interestPreview(block:FarmerBillPrintBlock,opt:AllBillsOptions,farmer:Row,receipts:Row[]=[],today=opt.tillDate,settlements:Row[]=[],category?:InterestCategory):{interest:number;problem:string;historicalEstimate?:boolean}{
  if(!opt.interestOn||block.pending<=0||block.status==="Cancelled")return {interest:0,problem:""};
  const months=asPositive(opt.months==="custom"?opt.customMonths:opt.months);
  const manual=!!category&&opt.interestPolicy?.[category]==="select"&&(opt.interestSelectedIds??[]).includes(block.bill.id);
  if(opt.method==="bag"){
    const rate=asPositive((manual?opt.billBagRates?.[block.bill.id]:undefined)??(category&&opt.categoryBagRates?opt.categoryBagRates[category]??"":opt.perBag));
    if(rate===null||months===null)return {interest:0,problem:"Enter a valid positive bag rate and duration."};
    if(block.knownBags===null)return {interest:0,problem:`Bill ${text(block.bill.no)||block.bill.id} has no verified pending bag quantity. Choose an amount-based method.`};
    return {interest:roundMoney(block.knownBags*rate*months),problem:""};
  }
  const individual=category&&opt.categoryTerms?opt.categoryTerms[category]:undefined;
  const rate=asPositive((manual?opt.billInterestRates?.[block.bill.id]:undefined)??individual?.rate??(opt.rate==="custom"?opt.customRate:opt.rate));
  const period=individual?.period??"Monthly";
  if(rate===null||rate>100)return {interest:0,problem:manual?`Enter the agreed interest rate for bill ${text(block.bill.no)||block.bill.id}.`:category?`Enter an agreed ${category.toLowerCase()} rate.`:"Enter a valid positive interest rate."};
  if(opt.method==="date"){
    if(!isValidLedgerDate(opt.tillDate))return {interest:0,problem:"Choose a valid calculation date."};
    const start=individual?.start||(opt.dateBasis==="bill"?(isValidLedgerDate(block.bill.date)?block.bill.date:null):billDueDate(farmer,block.bill));
    if(!start)return {interest:0,problem:`Bill ${text(block.bill.no)||block.bill.id} has no verified ${opt.dateBasis} date. Choose another method.`};
    if(start>=opt.tillDate)return {interest:0,problem:""};
    // Old Data: an explicitly fully-unpaid original invoice has a known source
    // principal, even though imported receipts are not linked. Estimate only
    // on that recorded full principal; never use this path for part-paid or
    // adjusted bills or to post a ledger charge.
    const b=block.bill;
    if(b.sourceImport===true&&start<today&&typeof b.sourceTotal==="number"&&typeof b.sourceDue==="number"&&Number.isFinite(b.sourceTotal)&&Number.isFinite(b.sourceDue)&&b.sourceTotal>0&&roundMoney(b.sourceDue)===roundMoney(b.sourceTotal)&&block.pending===block.netBilled&&block.settled===0&&roundMoney(b.sourceDue)===block.pending&&num(b.paid)===0&&invoiceCashReceived(b)===0&&invoiceNonCashSettled(b)===0&&num(b.returnedAmount)===0&&postedPaymentsForBill(b,receipts).length===0){
      const billed=text(b.date);
      if(!isValidLedgerDate(billed)||!isValidLedgerDate(start))return {interest:0,problem:"Missing verified bill date."};
      const previous=settlements.filter(s=>s.customer===b.customer&&(text(s.firmId)||"main")===(text(b.firmId)||"main")&&num(s.interest)>0&&!isCancelled(s)&&(!Array.isArray(s.interestBillBreakdown)||(s.interestBillBreakdown as {id:string;interest:number}[]).some(q=>q.id===b.id&&q.interest>0))).map(s=>text(s.date)).filter(isValidLedgerDate).sort().at(-1);
      if(previous&&start<previous)return {interest:0,problem:`Interest already recorded through ${previous}. Review before adding more.`};
      const elapsed=Math.max(0,(Date.parse(opt.tillDate+"T00:00:00Z")-Date.parse((start>billed?start:billed)+"T00:00:00Z"))/86400000);
      return {interest:roundMoney(block.pending*(rate/100)*elapsed/(period==="Annual"?365:30)),problem:"",historicalEstimate:true};
    }
    const calculated=pendingBillInterest([block.bill],receipts,settlements,{rate,period,start,end:opt.tillDate,scope:"all",season:"All seasons"},today,farmer);
    return {interest:calculated.problem?0:calculated.interest,problem:calculated.rows[0]?.problem||calculated.problem};
  }
  if(months===null)return {interest:0,problem:"Enter a valid positive duration in months."};
  return {interest:roundMoney(block.pending*(rate/100)*months*(period==="Annual"?30/365:1)),problem:""};
}

function recordedPaymentAllocations(receipt:Row,allBills:Row[]):PaymentAllocation[]{
  const numbers=new Map<string,Row[]>();
  for(const bill of allBills){const no=text(bill.no);if(no)numbers.set(no,[...(numbers.get(no)??[]),bill]);}
  const byNo=(no:string)=>numbers.get(no)?.length===1?numbers.get(no)?.[0].id:undefined;
  if(Array.isArray(receipt.postedAllocations)){
    const posted=(receipt.postedAllocations as Record<string,unknown>[]).filter(p=>Number.isFinite(Number(p.amount))&&num(p.amount)>0);
    const allocations:PaymentAllocation[]=posted.map(p=>({label:text(p.no)||"Posted invoice",amount:roundMoney(num(p.amount)),invoiceId:text(p.invoiceId)||undefined,no:text(p.no)||undefined}));
    if(Array.isArray(receipt.postedInterestAllocations))for(const p of receipt.postedInterestAllocations as Record<string,unknown>[]){if(num(p.amount)>0)allocations.push({label:"Interest · "+text(p.no),amount:roundMoney(num(p.amount)),invoiceId:text(p.invoiceId)||undefined,no:text(p.no)||undefined});}
    // The actual non-bill allocation remains explicit, but never match it as a bill.
    if(Array.isArray(receipt.ledgerAllocation)){
      for(const p of receipt.ledgerAllocation as Record<string,unknown>[]){
        const no=text(p.no);
        if(!numbers.has(no)&&/opening|other due|advance/i.test(no)&&num(p.amount)>0)allocations.push({label:no,amount:roundMoney(num(p.amount))});
      }
    }
    return allocations;
  }
  if(Array.isArray(receipt.ledgerAllocation)){
    return (receipt.ledgerAllocation as Record<string,unknown>[]).filter(p=>num(p.amount)>0).map(p=>{
      const no=text(p.no);return {label:no||"Unspecified recorded allocation",no,invoiceId:byNo(no),amount:roundMoney(num(p.amount))};
    });
  }
  // An against-invoice reference alone is not an allocation snapshot. A receipt may include excess on-account.
  // Show the receipt and its reference in the whole account report, not a guessed scoped amount.
  return [];
}
export function buildFarmerBillsPrintModel(customer:Row,allBills:Row[],receipts:Row[],opts:AllBillsOptions,today:string,settlements:Row[]=[],products:Row[]=[],categoryIndex?:ReturnType<typeof ledgerProductClassIndex>):FarmerBillsPrintModel{
  const catalog=categoryIndex??ledgerProductClassIndex(products,allBills);
  const matchesSeason=(r:Row)=>printSeasonMatches(r.date,opts.season,seasonOf(today));
  const active=allBills.filter(b=>!isCancelled(b));
  const seasonCancelled=allBills.filter(b=>isCancelled(b)&&matchesSeason(b));
  const filtered=active.filter(matchesSeason).filter(b=>opts.scope==="all"||(opts.scope==="pending"?ledgerBill(b).due>0:ledgerBill(b).due<=0));
  const ordered=filtered.slice().sort((a,b)=>text(a.date).localeCompare(text(b.date))||text(a.no).localeCompare(text(b.no))||a.id.localeCompare(b.id));
  let problem="";
  const blocks:FarmerBillPrintBlock[]=ordered.map(b=>{
    const a=ledgerBill(b);
    const block:FarmerBillPrintBlock={bill:b,category:ledgerBillClass(b,catalog),netBilled:a.billed,settled:a.settled,pending:a.due,interest:0,status:a.due<=0?"Paid":a.settled>0?"Partial":"Pending",dueDate:billDueDate(customer,b),knownBags:exactPendingBags(b),lines:linesOf(b)};
    const categoryRule=opts.interestPolicy?interestEligibility(b,products,opts.interestPolicy,opts.interestSelectedIds??[]):null;
    const eligible=!categoryRule||categoryRule.eligible;
    const result=eligible?interestPreview(block,opts,customer,receipts,today,settlements,categoryRule?.category as InterestCategory|undefined):{interest:0,problem:""};
    if(result.problem&&!problem)problem=result.problem;
    block.interest=result.interest;block.interestProblem=result.problem||undefined;block.historicalInterestEstimate="historicalEstimate" in result&&result.historicalEstimate===true;
    return block;
  });
  if(opts.showCancelled&&opts.scope==="all")for(const b of seasonCancelled)blocks.push({bill:b,category:ledgerBillClass(b,catalog),netBilled:0,settled:0,pending:0,interest:0,status:"Cancelled",dueDate:null,knownBags:0,lines:[]});
  const totals=ledgerBillTotals(filtered),interest=roundMoney(blocks.reduce((n,b)=>n+b.interest,0));
  const pending=totals.due;
  const accountAdjustment=printAccountAdjustment(num(customer.balance),ledgerBillTotals(active).due,opts.season==="All seasons",opts.scope);
  const amountDue=roundMoney(pending+accountAdjustment);
  const payable=Math.max(0,roundMoney(amountDue+interest));
  const ids=new Set(ordered.map(b=>b.id));
  const whole=opts.season==="All seasons"&&opts.scope==="all";
  let unlinkedPayments=0;
  const paymentRows:FarmerPaymentPrintRow[]=opts.payments?receipts.filter(r=>!isCancelled(r)&&num(r.amount)>0).flatMap<FarmerPaymentPrintRow>(r=>{
    // Explicit source Payment-In records belong to their recorded receipt
    // period when showing all bills. They are genuine receipts, but have no
    // verified bill-level allocation and cannot be attributed to paid/pending
    // invoice subsets or subtracted again from invoice-paid snapshots.
    if(isHistoricalPaymentIn(r)){
      if(opts.scope!=="all"||!matchesSeason(r))return [];
      unlinkedPayments++;
      return [{receipt:r,allocation:[],scopedAmount:null,received:roundMoney(num(r.amount))}];
    }
    const alloc=recordedPaymentAllocations(r,active);
    const selected=alloc.filter(a=>!!a.invoiceId&&ids.has(a.invoiceId));
    const actual=roundMoney(num(r.amount));
    const recordedTotal=roundMoney(alloc.reduce((s,a)=>s+a.amount,0));
    // A malformed legacy snapshot is displayed as unallocated, not as extra payments.
    const valid=recordedTotal<=actual+0.005;
    if(!valid||!alloc.length||alloc.some(a=>a.no&&!a.invoiceId))unlinkedPayments++;
    if(whole)return [{receipt:r,allocation:valid?alloc:[],scopedAmount:actual,received:actual}];
    if(!valid||!selected.length){
      // Legacy receipt references can be listed in the filtered report when
      // they identify a single selected bill. Do not assume the referenced
      // bill received the entire amount; the scoped allocation is unknown.
      const ref=text(r.againstInvoice);
      const candidates=ref?active.filter(b=>text(b.no)===ref):[];
      return candidates.length===1&&ids.has(candidates[0].id)?[{receipt:r,allocation:[],scopedAmount:null,received:actual}]:[];
    }
    const scoped=roundMoney(selected.reduce((s,a)=>s+a.amount,0));
    return [{receipt:r,allocation:selected,scopedAmount:scoped,received:actual}];
  }).sort((a,b)=>text(a.receipt.date).localeCompare(text(b.receipt.date))||text(a.receipt.no).localeCompare(text(b.receipt.no))):[];
  const paidCount=blocks.filter(b=>b.status==="Paid").length,partialCount=blocks.filter(b=>b.status==="Partial").length,pendingCount=blocks.filter(b=>b.status==="Pending").length,cancelledCount=blocks.filter(b=>b.status==="Cancelled").length;
  const pendingBags=blocks.some(b=>b.pending>0&&b.knownBags===null)?null:roundMoney(blocks.reduce((s,b)=>s+(b.knownBags??0),0));
  const itemCount=ordered.reduce((s,r)=>s+linesOf(r).length,0);
  const pageEstimate=Math.max(1,Math.ceil((9+blocks.length*4+(opts.itemWise?itemCount:0)+(opts.payments?paymentRows.length+2:0))/40));
  const rate=opts.rate==="custom"?opts.customRate:opts.rate,months=opts.months==="custom"?opts.customMonths:opts.months;
  const explanation=!opts.interestOn?"No interest added.":opts.categoryTerms?`Independent category rates · ${opts.method==="date"?"each bill’s "+opts.dateBasis+" date through "+date(opts.tillDate)+" (30-day months; verified reducing principal; agreed start overrides if entered)":opts.method==="bag"?"verified pending bags × "+months+" months":"pending principal × "+months+" months (prospective estimate)"}.`:opts.method==="bag"?`₹${opts.perBag} per verified pending bag/month × ${months} months.`:opts.method==="date"?`₹${rate} per ₹100/month from recorded ${opts.dateBasis} date to ${date(opts.tillDate)} (30-day months, verified reducing principal).`:`₹${rate} per ₹100/month × ${months} months, prospective estimate assuming no further repayment.`;
  return {options:opts,blocks,payments:paymentRows,totalBilled:totals.billed,settled:totals.settled,pending,accountAdjustment,amountDue,interest,payable,paidCount,partialCount,pendingCount,cancelledCount,billCount:ordered.length,itemCount,pendingBags,unlinkedPayments,excludedCancelled:seasonCancelled.length-cancelledCount,explanation:explanation+(opts.interestOn&&opts.interestPolicy?" Only eligible category/selected bills included.":"")+(blocks.some(b=>b.historicalInterestEstimate)?" Historical interest is estimated on recorded fully unpaid source bills; confirm balances before collection.":""),problem,historical:customer.sourceImport===true,reportDate:today,scopeLabel:opts.scope==="all"?"All bills":opts.scope==="pending"?"Pending & partial bills":"Paid bills",pageEstimate};
}
export function printLineValue(line:Line,showUnit=true){
  const qty=Number(line.qty);
  return {qty:Number.isFinite(qty)&&qty>0?`${qty}${showUnit&&text(line.unit)?` ${text(line.unit)}`:""}`:"Not recorded",rate:Number.isFinite(Number(line.rate))?money(line.rate):"Not recorded",amount:money(roundMoney(lineTaxable(line)+lineTax(line)))};
}

/** Optional statement fields use original invoice line values only. */
export function reportPrintItemDetails(line:Line,options:{collectionShowBatch?:boolean;collectionShowExpiry?:boolean;collectionShowMfg?:boolean;collectionShowCompany?:boolean}={}){
 const displayDate=(value:string)=>isValidLedgerDate(value)?date(value):text(value);
 return [options.collectionShowBatch!==false&&line.batch?`Batch: ${line.batch}`:"",options.collectionShowExpiry!==false&&line.expiry?`Expiry: ${displayDate(line.expiry)}`:"",options.collectionShowMfg?`Mfg: ${line.mfg?displayDate(line.mfg):"Not recorded"}`:"",options.collectionShowCompany?`Company: ${line.company||"Not recorded"}`:""].filter(Boolean);
}
export function reportBillFirm(bill:Row,store:Store){
 const source=text(bill.sourceFirm||bill.firmName);
 if(source)return source;
 if(bill.sourceImport===true)return "Source firm not recorded";
 const firm=text(bill.firmId)||"main";
 const shop=(store.shop??[]).find(r=>(text(r.firmId)||"main")===firm);
 const entry=(store.firms??[]).find(r=>r.id===firm);
 return text(shop?.shopName||entry?.shopName)||"Source firm not recorded";
}
