import { date, money, num, seasonOf, text, totalsOf } from "./format";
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

/** Reconciles the whole account, not just the visible invoice grid. All figures
 * are signed; an advance reduces the account balance but is not a bill payment.
 * Non-invoice amounts are net account balances, never assumed loan allocations. */
export function collectionAccountBreakdown(preview:ReturnType<typeof receiptAllocationPreview>,balance:number,interestDue:number,interestApplied:number){
 const round=(n:number)=>Math.round(n*100)/100;
 const billedDue=round(preview.bills.reduce((n,b)=>n+b.dueBefore,0));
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
export function collectionCashLentVouchers(rows:Row[],customer:Row,firm:string){
 return rows.filter(r=>r.customer===customer.name&&(text(r.firmId)||"main")===firm&&r.status!=="Cancelled"&&r.status!=="Reversed"&&num(r.amount)>0&&(customer.sourceImport===true?r.sourceImport===true&&r.sourcePartyId===customer.id:r.sourceImport!==true))
 .map(r=>({id:r.id,no:text(r.no)||"Unnumbered voucher",date:text(r.date),amount:num(r.amount),reason:text(r.reason),mode:text(r.mode)}))
 .sort((a,b)=>b.date.localeCompare(a.date)||a.no.localeCompare(b.no));
}
export function scopedCollectionRows(rows:CollectionBillRow[],scope:CollectionScope,includeClosed:boolean,query=""){
 const q=query.trim().toLowerCase();
 return rows.filter(r=>(scope==="all"||r.period===scope)&&(includeClosed||r.due>0)&&(!q||[r.no,r.season,r.date].some(v=>v.toLowerCase().includes(q))));
}
export function collectionListPrint(rows:CollectionBillRow[],scope:CollectionScope,farmer:Row,season:string,today:string){
 const sum=(key:"billed"|"settled"|"due")=>Math.round(rows.filter(r=>!r.cancelled).reduce((n,r)=>n+r[key],0)*100)/100;
 return {title:`${scope==="current"?"Current season":scope==="earlier"?"Earlier seasons":"All seasons"} · Bill list`,date:today,partyLabel:"Farmer",partyName:text(farmer.name),meta:[["Period",scope==="current"?season:scope==="earlier"?"Before "+season:"All seasons"],["Invoices",String(rows.length)]] as [string,string][],table:{head:["Invoice","Date","Season","Billed","Previously settled","Due","Status"],rows:rows.map(r=>[r.no,r.date?date(r.date):"Not recorded",r.season,money(r.billed),money(r.settled),money(r.due),r.cancelled?"Cancelled":r.due<=0?"Paid / closed":r.settled>0?"Partial":"Unpaid"]),right:[3,4,5],foot:["Total (active)","","",money(sum("billed")),money(sum("settled")),money(sum("due")),""]},note:"Original recorded balances before the proposed payment. This bill list is not a payment receipt."};
}
