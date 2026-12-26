import { date, lineTax, lineTaxable, linesOf, num, stampText, text } from "./format";
import { isValidLedgerDate } from "./farmer-ledger-analytics";
import { ledgerPostingTime } from "./farmer-ledger-model";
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
  {key:"return",label:"Returns"},{key:"cash",label:"Cash lent"},{key:"settlement",label:"Settlements"},
] as const;
type FilterEntry={kind:string;row?:Row};
export const insideEntryMatches=(entry:FilterEntry,key:string)=>key==="all"||(key==="settlement"
  ? entry.kind==="interest"||entry.kind==="discount"||(entry.kind==="payment"&&text(entry.row?.notes).startsWith("Season settlement "))
  : entry.kind===key);

/** Keep the captured date and posting time distinct; date-only history stays date-only. */
export function insideLedgerDate(value:unknown,row?:Row){
  const valid=isValidLedgerDate(value);
  const posted=ledgerPostingTime(row);
  return {
    date:valid?date(value):"Date unavailable",
    subtitle:posted!==null?stampText(new Date(posted).toISOString()).split(", ").slice(-1)[0]:valid?new Date(value+"T00:00:00Z").toLocaleDateString("en-IN",{weekday:"short",timeZone:"UTC"}):"Not recorded",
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
export function insideLedgerCsvCell(value:unknown){
  const s=text(value);
  const guarded=typeof value==="string"&&/^[\t\r\n ]*[=+\-@]/.test(s)?"'"+s:s;
  return '"'+guarded.replace(/"/g,'""')+'"';
}
