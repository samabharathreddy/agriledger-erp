import {safeCsvCell} from "./spreadsheet-safety";
import { date, lineTax, lineTaxable, linesOf, num, stampText, text } from "./format";
import { isValidLedgerDate } from "./farmer-ledger-analytics";
import { ledgerBill,ledgerPostingTime } from "./farmer-ledger-model";
import type { Line, Row } from "./types";

export const INSIDE_LEDGER_THEMES=[
  {id:"khataPremium",label:"Ledger Premium"},{id:"khata",label:"Premium Cards"},
  {id:"village",label:"Village Command"},{id:"collection",label:"Collection First"},
  {id:"pro1",label:"Ageing Ledger"},{id:"pro2",label:"Collection Ledger"},{id:"pro3",label:"Dues Ledger"},
] as const;
export type InsideTheme=typeof INSIDE_LEDGER_THEMES[number]["id"];
export const insideThemeOf=(value:unknown):InsideTheme=>INSIDE_LEDGER_THEMES.some(t=>t.id===value)?value as InsideTheme:"khataPremium";

export const ENTRY_FILTERS=[
  {key:"all",label:"All Entries"},{key:"bill",label:"Bills"},{key:"payment",label:"Payments"},
  {key:"return",label:"Returns"},{key:"cash",label:"Cash lent"},{key:"source",label:"Other transactions"},{key:"settlement",label:"Settlements"},
] as const;
type FilterEntry={kind:string;row?:Row};
export const insideEntryMatches=(entry:FilterEntry,key:string)=>key==="all"||(key==="settlement"
  ? entry.kind==="interest"||entry.kind==="discount"||(entry.kind==="payment"&&text(entry.row?.notes).startsWith("Season settlement "))
  : entry.kind===key);

/** Keep the captured date and posting time distinct; date-only history stays date-only. */
export function insideLedgerDate(value:unknown,row?:Row){
  const valid=isValidLedgerDate(value);
  const posted=ledgerPostingTime(row);
  const recordedDay=posted===null?"":new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Kolkata",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date(posted));
  const clock=posted===null?"":stampText(new Date(posted).toISOString()).split(", ").slice(-1)[0];
  return {
    date:valid?date(value):"Date unavailable",
    subtitle:posted!==null?(row?.historicalTest===true&&valid&&recordedDay!==value?"Recorded "+date(recordedDay)+" · "+clock:clock):valid?new Date(value+"T00:00:00Z").toLocaleDateString("en-IN",{weekday:"short",timeZone:"UTC"}):"Not recorded",
  };
}

const finite=(value:unknown):value is number|string=>(typeof value==="number"||typeof value==="string")&&String(value).trim()!==""&&Number.isFinite(Number(value));
/** Uploaded historical line totals are authoritative; never reconstruct a missing archived price. */
export function insideLineValue(row:Row,line:Line):number|null{
  if(row.sourceImport===true)return finite(line.sourceAmount)?Number(line.sourceAmount):null;
  return finite(line.qty)&&finite(line.rate)&&finite(line.gst)?lineTaxable(line)+lineTax(line):null;
}
export function insideTopProducts(bills:Row[]){
  const totals=new Map<string,number>();
  for(const bill of bills){
    if(text(bill.status).toLowerCase()==="cancelled")continue;
    for(const line of linesOf(bill)){
      const product=text(line.product).trim();
      const value=insideLineValue(bill,line);
      if(!product||value===null||value<=0)continue;
      totals.set(product,(totals.get(product)??0)+value);
    }
  }
  return [...totals].map(([product,value])=>({product,value:Math.round(value*100)/100})).sort((a,b)=>b.value-a.value||a.product.localeCompare(b.product)).slice(0,5);
}
/** Explicit minimum widths ensure date, currency and status never collapse into 4–5 lines. */
const minima:Record<string,number>={date:112,entry:178,category:94,item:124,qty:68,rate:96,credit:104,debit:104,balance:112,status:104,season:108};
export function insideColumnWidth(key:string,requested:number):number{
  const min=minima[key]??56;
  return Math.min(640,Math.max(min,Number.isFinite(requested)?requested:min));
}
export function insideLedgerCsvCell(value:unknown){return safeCsvCell(value);}

/** Compare recorded movement in the selected season, not opening balances.
 * Rabi follows Kharif, Kharif follows Summer, and Summer follows Rabi. */
export function previousLedgerSeason(current:string):string|null {
  const match=/^(Rabi|Kharif|Summer) (\d{4})(?:-\d{2})?$/.exec(current);
  if(!match)return null;
  const year=Number(match[2]);
  return match[1]==="Rabi"?`Kharif ${year}`:match[1]==="Kharif"?`Summer ${year}`:`Rabi ${year-1}-${String(year).slice(-2)}`;
}
export function ledgerSeasonTrend(entries:readonly {season:string;credit:number;debit:number;cancelled?:boolean}[],season:string,key:"credit"|"debit"):number|null {
  const past=previousLedgerSeason(season);
  if(!past)return null;
  const total=(period:string)=>entries.filter(e=>e.season===period&&!e.cancelled).reduce((a,e)=>a+Math.max(0,Number.isFinite(e[key])?e[key]:0),0);
  const previous=total(past);
  if(previous<=0)return null;
  return Math.round((total(season)/previous-1)*1000)/10;
}

/** Historical-only what-if arithmetic. These values never post a receipt,
 * cash advance or settlement against the source snapshot. */
export type HistoricalTrialKind="collect"|"lend"|"settle";
export function historicalTrial(kind:HistoricalTrialKind,balance:number,amount:number,interest=0,discount=0){
  const validMoney=(v:number)=>Number.isFinite(v)&&v>=0&&Math.abs(v*100-Math.round(v*100))<.00001;
  if(!Number.isFinite(balance)||!validMoney(amount)||!validMoney(interest)||!validMoney(discount))return {valid:false,after:balance};
  if(kind==="settle"&&(balance<=0||discount>Math.max(0,balance+interest)||amount+discount>Math.max(0,balance+interest)))return {valid:false,after:balance};
  if(kind!=="settle"&&amount<=0||kind==="settle"&&amount+discount+interest<=0)return {valid:false,after:balance};
  const change=kind==="lend"?amount:kind==="collect"?-amount:interest-amount-discount;
  return {valid:true,after:Math.round((balance+change)*100)/100};
}

export type LedgerProductClass="Fertilizer"|"Pesticide"|"Seed"|"Unclassified";
const cleanClass=(value:unknown):LedgerProductClass|null=>{
  const v=text(value).trim().toLowerCase();
  if(!v)return null;
  if(/^(f|fertili[sz]ers?|fertili[sz]er products?)$/.test(v)||/\bfertili[sz]ers?\b/.test(v))return "Fertilizer";
  if(/^(p|pesticides?|crop protection)$/.test(v)||/\b(pesticides?|insecticides?|fungicides?|herbicides?|acaricides?|weedicides?)\b/.test(v))return "Pesticide";
  if(/^(s|seeds?)$/.test(v)||/\bseeds?\b/.test(v))return "Seed";
  return null;
};
const explicitSeries=(row:Row):LedgerProductClass|null=>{
  const no=text(row.no).toUpperCase().trim();
  // The Sri Venkateswara source owner confirmed that the NONE (numeric-only) series is pesticide.
  // Scope the rule to this historical source; other firms and new bills do not inherit it.
  if(row.sourceImport===true&&text(row.sourceFirm)==="Sri Venkateswara"&&/^\d+$/.test(no))return "Pesticide";
  if(row.sourceImport===true&&/^F[-/]?OLD[-/]?\d+$/.test(no))return "Fertilizer";
  if(row.sourceImport===true&&/^SEED[-/]?OLD[-/]?\d+$/.test(no))return "Seed";
  // Otherwise use explicit F/P/S markers only.
  const m=no.match(/(?:^|[-/])([FPS])(?:[-/]?\d+)(?:$|[-/])/);
  return m?({F:"Fertilizer",P:"Pesticide",S:"Seed"} as const)[m[1] as "F"|"P"|"S"]:null;
};
const nameKey=(v:unknown)=>text(v).trim().normalize("NFKC").toLowerCase().replace(/\s+/g," ");
type LedgerClassCatalog=Row[]|Map<string,Set<LedgerProductClass>>;
/** Build an evidence index once across this firm. A legacy item can inherit a
 * category from the same exact product on an explicitly numbered F/P/S bill.
 * Contradictory evidence remains unclassified rather than guessed. */
export function ledgerProductClassIndex(products:Row[],sales:Row[]):Map<string,Set<LedgerProductClass>>{
  const map=new Map<string,Set<LedgerProductClass>>();
  const add=(name:unknown,kind:LedgerProductClass|null)=>{const k=nameKey(name);if(!k||!kind)return;const set=map.get(k)??new Set<LedgerProductClass>();set.add(kind);map.set(k,set)};
  for(const p of products)add(p.name,cleanClass(p.category));
  for(const bill of sales){if(text(bill.status).toLowerCase()==="cancelled")continue;const series=explicitSeries(bill);for(const l of linesOf(bill)){add(l.product,cleanClass(l.category)||cleanClass(l.description));if(series)add(l.product,series);}}
  return map;
}
export function ledgerLineClass(line:Line,products:LedgerClassCatalog,bill?:Row):LedgerProductClass{
  const archivedSeries=bill?.sourceImport===true?explicitSeries(bill):null;
  // The archive owner confirmed that its invoice series is the category of
  // every item on that bill. Preserve raw source labels for audit, but do not
  // let catalog/name evidence from another invoice override a known series.
  if(archivedSeries)return archivedSeries;
  const name=text(line.product);
  const matched=products instanceof Map?(products.get(nameKey(name))??new Set<LedgerProductClass>()):new Set(products.filter(p=>nameKey(p.name)===nameKey(name)&&nameKey(name)!=="").map(p=>cleanClass(p.category)).filter((c):c is LedgerProductClass=>!!c));
  const own=cleanClass(line.category)||cleanClass(line.description);
  if(own&&matched.size===1&&!matched.has(own))return "Unclassified";
  if(own)return own;
  if(matched.size===1)return [...matched][0];
  if(matched.size>1)return "Unclassified";
  const byName=cleanClass(name)||(/\b(?:UREA|DAP|MOP|SSP|NPK|POTASH)\b|\b\d{1,2}\s*[:\-]\s*\d{1,2}\s*[:\-]\s*\d{1,2}(?:\s*:\s*\d{1,2})?\b/i.test(name)?"Fertilizer":null);
  if(byName)return byName;
  return bill?explicitSeries(bill)??"Unclassified":"Unclassified";
}
export function ledgerBillClass(row:Row,products:LedgerClassCatalog):LedgerProductClass|"Mixed"{
  const lines=linesOf(row);
  const archivedSeries=row.sourceImport===true?explicitSeries(row):null;
  if(archivedSeries)return archivedSeries;
  if(!lines.length)return explicitSeries(row)??"Unclassified";
  const classes=new Set(lines.map(l=>ledgerLineClass(l,products,row)));
  const known=[...classes].filter(v=>v!=="Unclassified");
  if(known.length>1)return "Mixed";
  return classes.size===1&&known.length===1?known[0]:explicitSeries(row)&&(!known.length||known[0]===explicitSeries(row))?explicitSeries(row)!:"Unclassified";
}
export function ledgerBillTitle(row:Row,products:LedgerClassCatalog){
  const kind=ledgerBillClass(row,products);
  return kind==="Unclassified"?"Sales Bill":kind==="Mixed"?"Mixed Category Bill":`${kind} Bill`;
}
export type LedgerCategoryItem={id:string;billId:string;invoice:string;date:string;product:string;batch:string;quantity:number|null;unit:string;sourceCategory:string;sourceFirm:string;amount:number;category:LedgerProductClass};
/** Single evidence source for the category totals and drill-down; excludes the same cancelled and unrecorded lines. */
function* ledgerCategoryRows(bills:Row[],products:LedgerClassCatalog):Generator<LedgerCategoryItem>{
  for(const row of bills){
    if(text(row.status).toLowerCase()==="cancelled")continue;
    for(const [i,line] of linesOf(row).entries()){
      const amount=insideLineValue(row,line);
      if(amount===null||amount<=0)continue;
      yield {id:`${row.id}:${i}`,billId:row.id,invoice:text(row.no),date:text(row.date),product:text(line.product),batch:text(line.batch),quantity:finite(line.qty)?Number(line.qty):null,unit:text(line.unit),sourceCategory:text(line.category)||text(line.description),sourceFirm:text(row.sourceFirm),amount,category:ledgerLineClass(line,products,row)};
    }
  }
}
export function insideCategoryPurchases(bills:Row[],products:LedgerClassCatalog){
  const sums:Record<LedgerProductClass,number>={Fertilizer:0,Pesticide:0,Seed:0,Unclassified:0};
  for(const item of ledgerCategoryRows(bills,products))sums[item.category]+=item.amount;
  return (Object.keys(sums) as LedgerProductClass[]).map(category=>({category,value:Math.round(sums[category]*100)/100}));
}
export function ledgerCategoryItems(bills:Row[],products:LedgerClassCatalog,category:LedgerProductClass):LedgerCategoryItem[]{
  return [...ledgerCategoryRows(bills,products)].filter(item=>item.category===category).sort((a,b)=>b.date.localeCompare(a.date)||a.invoice.localeCompare(b.invoice)||a.id.localeCompare(b.id));
}
/** Fit all default ledger columns on common desktop widths; explicitly resized
 * columns remain under user control, with horizontal scroll on narrow screens. */
const gridDefaults:Record<string,number>={date:98,entry:173,category:76,item:102,qty:65,rate:78,credit:92,debit:92,balance:96,status:92,season:100};
export function ledgerGridColumn(key:string,requested?:number):number{
  return requested===undefined?(gridDefaults[key]??75):insideColumnWidth(key,requested);
}

/** Bounded inline pagination: all small page sets, and at most seven tokens for large sets. */
export function ledgerPageTokens(page:number,total:number):(number|"gap")[]{
  const n=Math.max(1,Math.floor(Number.isFinite(total)?total:1));
  const p=Math.min(n,Math.max(1,Math.floor(Number.isFinite(page)?page:1)));
  if(n<=7)return Array.from({length:n},(_,i)=>i+1);
  if(p<=4)return [1,2,3,4,5,"gap",n];
  if(p>=n-3)return [1,"gap",n-4,n-3,n-2,n-1,n];
  return [1,"gap",p-1,p,p+1,"gap",n];
}

/** Unit price as displayed in the invoice breakdown. Historical UnitPrice is already recorded; never add GST again. */
export function ledgerLineRate(bill:Row,line:Line):number|null {
  if(!finite(line.rate))return null;
  const rate=Number(line.rate);
  if(bill.sourceImport===true)return rate;
  const gst=finite(line.gst)?Number(line.gst):0;
  const inclusive=rate*(1+gst/100);
  return Number.isFinite(inclusive)?inclusive:null;
}
export type LedgerRateSummary={kind:"single"|"common"|"multiple"|"unknown";value:number|null};
export function ledgerRateSummary(bill:Row):LedgerRateSummary {
  const lines=linesOf(bill), rates=lines.map(line=>ledgerLineRate(bill,line));
  if(!rates.length||rates.every(rate=>rate===null))return {kind:"unknown",value:null};
  if(rates.length===1)return {kind:"single",value:rates[0]};
  const first=rates[0];
  const sameUnit=lines.every(l=>text(l.unit).trim().toLowerCase()===text(lines[0].unit).trim().toLowerCase());
  if(first!==null&&sameUnit&&rates.every(rate=>rate!==null&&Math.abs(rate-first)<1e-8))return {kind:"common",value:first};
  return {kind:"multiple",value:null};
}

/** Rate is now opt-in. Preserve other legacy column choices and all new explicit choices. */
export function ledgerVisibleColumns<T extends string>(current:unknown,legacy:unknown,allowed:readonly T[],defaults:readonly T[]):T[]{
  const valid=(input:unknown):T[]=>Array.isArray(input)?[...new Set(input.filter((key):key is T=>typeof key==="string"&&allowed.includes(key as T)))]:[];
  const newer=valid(current);
  if(newer.length)return newer;
  const older=valid(legacy).filter(key=>key!=="rate");
  return older.length?older:[...defaults];
}

/** Date limits use invoice dates, not payment posting dates or account balance dates. */
export function ledgerBillDateMatches(value:unknown,from:string,to:string):boolean {
  if(!from&&!to)return true;
  if((from&&!isValidLedgerDate(from))||(to&&!isValidLedgerDate(to))||(from&&to&&from>to)||!isValidLedgerDate(value))return false;
  const d=String(value);
  return (!from||d>=from)&&(!to||d<=to);
}
export type BillDatePreset="any"|"today"|"last7"|"last30"|"month";
export function ledgerBillPresetRange(preset:BillDatePreset,today:string):{from:string;to:string} {
  if(!isValidLedgerDate(today)||preset==="any")return {from:"",to:""};
  if(preset==="today")return {from:today,to:today};
  if(preset==="month")return {from:today.slice(0,7)+"-01",to:today};
  const d=new Date(today+"T00:00:00Z");d.setUTCDate(d.getUTCDate()-(preset==="last7"?6:29));
  return {from:d.toISOString().slice(0,10),to:today};
}

export type LedgerBillScope="season"|"both"|"carry";
export type LedgerBillFilter="all"|"closed"|"partial"|"unpaid"|"outstanding"|"cancelled";
export function ledgerSeasonStart(season:string):string|null{
 const m=/^(Rabi|Kharif|Summer) (\d{4})(?:-\d{2})?$/.exec(season);
 return m?`${m[2]}-${m[1]==="Rabi"?"11":m[1]==="Kharif"?"06":"04"}-01`:null;
}
export function ledgerBillState(row:Row,interestDue=0):Exclude<LedgerBillFilter,"all"|"outstanding">{
 if(text(row.status).toLowerCase()==="cancelled")return "cancelled";
 const a=ledgerBill(row);
 return a.due+Math.max(0,interestDue)<=0?"closed":a.settled>0?"partial":"unpaid";
}
export function ledgerBillFilterMatches(row:Row,filter:LedgerBillFilter,interestDue=0){
 const state=ledgerBillState(row,interestDue);
 return filter==="all"||filter===state||(filter==="outstanding"&&(state==="partial"||state==="unpaid"));
}
export function ledgerCarriedBill(e:{kind:string;season:string;date:unknown;row?:Row},season:string,interestDue=0){
 const start=ledgerSeasonStart(season);
 return !!(start&&e.kind==="bill"&&e.row&&isValidLedgerDate(e.date)&&String(e.date)<start&&ledgerBillFilterMatches(e.row,"outstanding",interestDue));
}
/** Carried invoices are the original earlier invoices that are still due, not
 * recreated sales. Explicit date filters override the season/scope. */
export function ledgerScopedBillEntries<T extends {kind:string;season:string;date:unknown;row?:Row}>(entries:readonly T[],season:string,dates:{from:string;to:string},scope:LedgerBillScope="season",interest?:ReadonlyMap<string,{due:number}>):T[]{
 const custom=!!(dates.from||dates.to);
 return entries.filter(e=>e.kind==="bill"&&(custom?ledgerBillDateMatches(e.date,dates.from,dates.to):season==="All seasons"||(scope!=="carry"&&e.season===season)||(scope!=="season"&&ledgerCarriedBill(e,season,interest?.get(e.row?.id??"")?.due??0))));
}
export function ledgerBillScopeSummary(entries:readonly {row?:Row}[],interest?:ReadonlyMap<string,{due:number}>){
 const result={count:0,billed:0,settled:0,due:0,closed:0,partial:0,unpaid:0,cancelled:0};
 for(const e of entries){if(!e.row)continue;result.count++;const interestDue=interest?.get(e.row.id)?.due??0;const s=ledgerBillState(e.row,interestDue);result[s]++;const b=ledgerBill(e.row);
 result.billed+=Math.round(b.billed*100);result.settled+=Math.round(b.settled*100);result.due+=Math.round((b.due+(s==="cancelled"?0:interestDue))*100);}
 return {...result,billed:result.billed/100,settled:result.settled/100,due:result.due/100};
}
