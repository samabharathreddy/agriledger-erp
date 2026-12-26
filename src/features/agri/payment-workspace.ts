import { date, money, seasonOf, text, totalsOf } from "./format";
import { ledgerBill, receiptAllocationPreview } from "./farmer-ledger-model";
import { isValidLedgerDate } from "./farmer-ledger-analytics";
import { ledgerSeasonStart } from "./inside-ledger-ui";
import type { Row } from "./types";
export type CollectionScope="all"|"current"|"earlier";
export type CollectionBillRow={id:string;no:string;date:string;season:string;period:"current"|"earlier"|"other";billed:number;settled:number;due:number;applied:number|null;after:number|null;status:string;cancelled:boolean};
export function collectionWorkspaceRows(bills:Row[],preview:ReturnType<typeof receiptAllocationPreview>,canPreview:boolean,season:string):CollectionBillRow[]{
 const allocations=new Map(preview.bills.map(p=>[p.id,p])),start=ledgerSeasonStart(season);
 return bills.map(b=>{
  const d=text(b.date),valid=isValidLedgerDate(d),billSeason=valid?seasonOf(d):"Date not recorded",a=ledgerBill(b),p=allocations.get(b.id),cancelled=b.status==="Cancelled";
  const period:CollectionBillRow["period"]=billSeason===season?"current":valid&&start&&d<start?"earlier":"other";
  return {id:b.id,no:text(b.no)||"Unnumbered",date:d,season:billSeason,period,billed:cancelled?totalsOf(b).total:a.billed,settled:a.settled,due:a.due,applied:canPreview?p?.applied??0:null,after:canPreview?p?.dueAfter??a.due:null,status:cancelled?"Cancelled":a.due<=0?"Paid / closed":!canPreview?(a.settled>0?"Partial":"Unpaid"):p?.status??"Unpaid",cancelled};
 }).sort((a,b)=>a.date.localeCompare(b.date)||a.no.localeCompare(b.no)||a.id.localeCompare(b.id));
}
export function scopedCollectionRows(rows:CollectionBillRow[],scope:CollectionScope,includeClosed:boolean,query=""){
 const q=query.trim().toLowerCase();
 return rows.filter(r=>(scope==="all"||r.period===scope)&&(includeClosed||r.due>0)&&(!q||[r.no,r.season,r.date].some(v=>v.toLowerCase().includes(q))));
}
export function collectionListPrint(rows:CollectionBillRow[],scope:CollectionScope,farmer:Row,season:string,today:string){
 const sum=(key:"billed"|"settled"|"due")=>Math.round(rows.filter(r=>!r.cancelled).reduce((n,r)=>n+r[key],0)*100)/100;
 return {title:`${scope==="current"?"Current season":scope==="earlier"?"Earlier seasons":"All seasons"} · Bill list`,date:today,partyLabel:"Farmer",partyName:text(farmer.name),meta:[["Period",scope==="current"?season:scope==="earlier"?"Before "+season:"All seasons"],["Invoices",String(rows.length)]] as [string,string][],table:{head:["Invoice","Date","Season","Billed","Previously settled","Due","Status"],rows:rows.map(r=>[r.no,r.date?date(r.date):"Not recorded",r.season,money(r.billed),money(r.settled),money(r.due),r.cancelled?"Cancelled":r.due<=0?"Paid / closed":r.settled>0?"Partial":"Unpaid"]),right:[3,4,5],foot:["Total (active)","","",money(sum("billed")),money(sum("settled")),money(sum("due")),""]},note:"Original recorded balances before the proposed payment. This bill list is not a payment receipt."};
}
