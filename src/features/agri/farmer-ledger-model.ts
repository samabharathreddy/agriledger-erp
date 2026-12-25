import { dueOf, num, text, totalsOf } from "./format";
import type { Row } from "./types";
const round=(n:number)=>Math.round(n*100)/100;
export function ledgerBill(row:Row){
  if(row.status==="Cancelled")return {gross:0,returned:0,billed:0,settled:0,due:0};
  const gross=Math.max(0,totalsOf(row).total),returned=Math.min(gross,Math.max(0,num(row.returnedAmount)));
  const billed=round(gross-returned),due=round(Math.min(billed,dueOf(row)));
  return {gross,returned,billed,due,settled:round(billed-due)};
}
export function ledgerBillTotals(rows:Row[]){
  return rows.reduce((a,row)=>{const b=ledgerBill(row);return {gross:round(a.gross+b.gross),returned:round(a.returned+b.returned),billed:round(a.billed+b.billed),settled:round(a.settled+b.settled),due:round(a.due+b.due)};},{gross:0,returned:0,billed:0,settled:0,due:0});
}
export function oldestLedgerBills(rows:Row[]){
  return rows.filter(r=>dueOf(r)>0).slice().sort((a,b)=>text(a.date).localeCompare(text(b.date))||text(a.no).localeCompare(text(b.no))||a.id.localeCompare(b.id));
}
export function collectionPlan(rows:Row[],balance:number,amount:number){
  let left=round(Math.max(0,amount));
  const split=oldestLedgerBills(rows).flatMap(r=>{const take=round(Math.min(left,dueOf(r)));left=round(left-take);return take>0?[{id:r.id,no:text(r.no),amount:take,pendingAfter:round(dueOf(r)-take)}]:[];});
  const applied=round(split.reduce((s,r)=>s+r.amount,0));
  const other=round(Math.min(left,Math.max(0,balance-applied)));
  const advance=round(left-other);
  return {split,other,advance,after:round(balance-amount)};
}
export function printAccountAdjustment(balance:number,allBillDue:number,allSeasons:boolean,scope:string){
  return allSeasons&&scope!=="paid"?round(balance-allBillDue):0;
}
