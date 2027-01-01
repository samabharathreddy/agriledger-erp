import {shopFarmerIdValue} from "./shop-farmer-id";
import {safeCsvCell} from "./spreadsheet-safety";
import type { Row } from "./types";
import { addDays, daysUntil, num, text, seasonOf, displayPartyName } from "./format";
import { ledgerBill } from "./farmer-ledger-model";

export const ALL_VILLAGES = "All villages";
// Not an actual village value. Keep unknown data distinguishable without modifying records.
export const MISSING_VILLAGE = "__agriledger_missing_village__";
export const villageKey = (row:Row) => text(row.village).trim() || MISSING_VILLAGE;
export const villageLabel = (key:string) => key===MISSING_VILLAGE?"Village not added":key;
export const villageMatches=(row:Row,selected:string)=>selected===ALL_VILLAGES||villageKey(row)===selected;
const round=(value:number)=>Math.round(value*100)/100;
export function farmerBalances(rows:Row[]){
  return rows.reduce((totals,row)=>{
    const balance=num(row.balance);
    if(balance>0)totals.due=round(totals.due+balance);
    else if(balance<0)totals.advance=round(totals.advance-balance);
    return totals;
  },{due:0,advance:0});
}

export function isValidLedgerDate(value:unknown):value is string{
  if(typeof value!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(value))return false;
  const parsed=new Date(value+"T00:00:00Z");
  return Number.isFinite(parsed.getTime())&&parsed.toISOString().slice(0,10)===value;
}
/** Respect the same promise rule as the inside ledger, without inventing historical credit terms. */
export function billDueDate(farmer:Row,bill:Row):string|null{
  if(!isValidLedgerDate(bill.date))return null;
  const promise=text(farmer.promiseDate).trim();
  if(isValidLedgerDate(promise)&&bill.date<=promise)return promise;
  const raw=farmer.creditDays;
  if((typeof raw!=="number"&&typeof raw!=="string")||text(raw).trim()===""||!Number.isInteger(Number(raw))||Number(raw)<0||Number(raw)>36500)return null;
  return addDays(bill.date,Number(raw));
}
export function farmerDueStatus(farmer:Row,bills:Row[],today:string){
  const balance=num(farmer.balance);
  if(balance<=0)return {status:balance<0?"advance":"clear",overdueDays:0,nextDue:null,unknown:false} as const;
  const pending=bills.filter(b=>ledgerBill(b).due>0);
  const dates=pending.map(b=>billDueDate(farmer,b));
  const overdueDays=Math.max(0,...dates.flatMap(d=>d?[-daysUntil(d,today)]:[]));
  const unknown=!pending.length||dates.some(d=>!d);
  const nextDue=dates.filter((d):d is string=>d!==null).sort()[0]??null;
  return {status:overdueDays>0?"overdue":unknown?"unknown":"due",overdueDays,nextDue,unknown} as const;
}
export function farmerAgeingBucket(farmer:Row,bill:Row,today:string){
  const dueDate=billDueDate(farmer,bill);if(!dueDate)return "unknown";
  const days=-daysUntil(dueDate,today);
  return days<=0?"not-due":days<=30?"1-30":days<=60?"31-60":days<=90?"61-90":"90+";
}

const mobileDigits=(value:unknown)=>text(value).replace(/\D/g,"");
const mobileLocal=(value:unknown)=>{
  let n=mobileDigits(value);
  if(n.length===12&&n.startsWith("91"))n=n.slice(2);
  if(n.length===11&&n.startsWith("0"))n=n.slice(1);
  return n;
};
export function farmerMatchesSearch(farmer:Row,query:string){
  const q=query.trim().toLocaleLowerCase().replace(/\s+/g," ");
  if(!q)return true;
  const data=[shopFarmerIdValue(farmer.shopFarmerId),farmer.name,villageLabel(villageKey(farmer)),farmer.phone,farmer.altPhone,farmer.mobile,farmer.crops].map(text).join(" ").toLocaleLowerCase().replace(/\s+/g," ");
  if(data.includes(q))return true;
  // Only normalize phone-shaped queries, not digits embedded in a name/crop search.
  if(!/^[+\d\s().-]+$/.test(q))return false;
  const digits=mobileDigits(q),local=mobileLocal(q);
  return !!digits&&[farmer.phone,farmer.altPhone,farmer.mobile].some(p=>{
    const original=mobileDigits(p),number=mobileLocal(p);
    return !!number&&(original.includes(digits)||number.includes(local));
  });
}

/** Read-only account overview. The net amount outside sale bills is a
 * difference, not an invented loan or a new transaction. */
export function farmerAccountOverview(accountBalance:number,billDue:number){
 const account=Math.round(accountBalance*100),bill=Math.round(billDue*100);
 return {billDue:bill/100,otherNet:(account-bill)/100,accountDue:Math.max(0,account)/100,accountCredit:Math.max(0,-account)/100};
}
function csvCell(value:unknown){return safeCsvCell(value);}
export function farmerLedgerCSV(rows:Row[],bought:ReadonlyMap<string,number>,sourceCredits?:ReadonlyMap<string,number>){
 const separate=Boolean(sourceCredits&&rows.some(c=>(sourceCredits.get(c.id)??0)>0));
 return ["Farmer,Village,Phone,Bought,Balance Due,Advance Credit"+(separate?",Separate Firm Credit,Net Account Balance":""),...rows.map(c=>{const credit=sourceCredits?.get(c.id)??0,net=num(c.balance),due=round(net+credit);return [displayPartyName(c.name),text(c.village).trim(),text(c.phone),round(bought.get(text(c.name))??0),Math.max(0,due),round(Math.max(0,-due)+credit),...(separate?[credit,net]:[])].map(csvCell).join(",");})].join("\r\n");
}

type TrendOption={season:string;from:string;to:string;today:string};
export const trendDateMatches=(value:unknown,{season,from,to}:TrendOption)=>{
  if(!isValidLedgerDate(value))return season==="All seasons"&&!from&&!to;
  if(from||to)return (!from||value>=from)&&(!to||value<=to);
  return season==="All seasons"||seasonOf(value)===season;
};
const monthIndex=(date:string)=>Number(date.slice(0,4))*12+Number(date.slice(5,7))-1;
const monthName=(index:number)=>`${Math.floor(index/12)}-${String(index%12+1).padStart(2,"0")}`;
const labelMonth=(month:string)=>new Date(month+"-02T00:00:00Z").toLocaleDateString("en-IN",{month:"short",year:"2-digit",timeZone:"UTC"});
export type TrendBucket={mk:string;label:string;collected:number;billed:number;fromMonth:string;toMonth:string};
export function farmerTrendBuckets(invoices:Row[], receipts:Row[], opt:TrendOption):TrendBucket[]{
  const data=[...invoices,...receipts].map(r=>r.date).filter(isValidLedgerDate).sort();
  let start=opt.from||data[0]||opt.today,end=opt.to||data.at(-1)||opt.today;
  if(!opt.from&&!opt.to&&opt.season!=="All seasons"){
    const year=Number(opt.season.match(/\d{4}/)?.[0]);
    if(Number.isFinite(year)&&opt.season.startsWith("Rabi")){start=`${year}-11-01`;end=`${year+1}-03-31`;}
    else if(Number.isFinite(year)&&opt.season.startsWith("Kharif")){start=`${year}-06-01`;end=`${year}-10-31`;}
    else if(Number.isFinite(year)&&opt.season.startsWith("Summer")){start=`${year}-04-01`;end=`${year}-05-31`;}
    if(seasonOf(opt.today)===opt.season&&opt.today<end)end=opt.today;
  }
  const invalid=invoices.filter(r=>!isValidLedgerDate(r.date));
  const countUndated=invalid.length>0;
  const startIndex=monthIndex(start),endIndex=monthIndex(end);
  const count=endIndex-startIndex+1;
  // Adaptive groups, not a 24-month truncation: every month appears once,
  // with the last group potentially shorter. Group width keeps labels readable.
  const maxGroups=countUndated?7:8,step=Math.max(1,Math.ceil(count/maxGroups));
  const buckets:TrendBucket[]=[];
  if(isValidLedgerDate(start)&&isValidLedgerDate(end)&&count>0&&(data.length||opt.from||opt.to||opt.season!=="All seasons")){
    for(let i=startIndex;i<=endIndex;i+=step){
      const fromMonth=monthName(i),toMonth=monthName(Math.min(endIndex,i+step-1));
      buckets.push({mk:fromMonth,label:fromMonth===toMonth?labelMonth(fromMonth):labelMonth(fromMonth)+"–"+labelMonth(toMonth),collected:0,billed:0,fromMonth,toMonth});
    }
  }
  if(countUndated)buckets.push({mk:"undated",label:"Date missing",collected:0,billed:0,fromMonth:"",toMonth:""});
  for(const row of invoices){
    const key=isValidLedgerDate(row.date)?row.date.slice(0,7):"";
    const b=buckets.find(b=>key?b.fromMonth&&key>=b.fromMonth&&key<=b.toMonth:b.mk==="undated");
    if(!b)continue;
    const amounts=ledgerBill(row);
    b.billed=round(b.billed+amounts.billed);
    b.collected=round(b.collected+amounts.settled);
  }
  return buckets;
}
