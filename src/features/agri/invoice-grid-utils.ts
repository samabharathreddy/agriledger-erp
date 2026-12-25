import { dueOf, live, num, sum, text, totalsOf } from "./format";
import type { Row } from "./types";

export const isSplitPayment = (value: unknown) => /^split(?:\s|\(|$)/i.test(text(value));
export const matchesInvoiceMode = (row: Row, mode: string) => mode === "All" || (mode === "Credit" ? row.status !== "Cancelled" && dueOf(row) > 0 : mode === "Split" ? isSplitPayment(row.payMode) : row.payMode === mode);

/** Only selected, currently filtered bills are used; cancelled bills remain visible but never count toward totals. */
export function summarizeSelection(rows: Row[], checked: string[]) {
  const ids = new Set(checked);
  const bills = rows.filter(row => ids.has(row.id));
  const active = live(bills);
  return { bills, active, total: sum(active, row => totalsOf(row).total), balance: sum(active, dueOf) };
}

/** Receipts are stored newest-first. Sort same-day entries by actual receipt sequence. */
export function chronologicalReceipts(receipts: Row[]) {
  return [...receipts].sort((a,b) => text(a.date).localeCompare(text(b.date)) ||
    Number(text(b.notes)==="Received at billing")-Number(text(a.notes)==="Received at billing") ||
    text(a.no).localeCompare(text(b.no),undefined,{numeric:true}));
}

/** Split billing receipts consume the recorded cash/UPI parts rather than being counted as Other. */
export function receivedByMode(row: Row, receipts: Row[], mode: string): number {
  let available=Math.max(0,Math.min(num(row.paid),totalsOf(row).total)), received=0;
  const parts=row.payments&&typeof row.payments==="object"?row.payments as Record<string,unknown>:null;
  let cashLeft=Math.max(0,num(parts?.cash)), upiLeft=Math.max(0,num(parts?.upi));
  const matches=(actual:string)=>mode==="Bank transfer"?["Bank transfer","Bank","Card","Cheque"].includes(actual):actual===mode;
  const allocateSplit=(amount:number)=>{
    const cash=Math.min(amount,cashLeft), upi=Math.min(Math.max(0,amount-cash),upiLeft);
    cashLeft-=cash;upiLeft-=upi;
    if(mode==="Cash") received+=cash;
    if(mode==="UPI") received+=upi;
  };
  for (const receipt of chronologicalReceipts(receipts.filter(r=>r.againstInvoice===row.no&&r.customer===row.customer))) {
    const amount=Math.min(available,Math.max(0,num(receipt.appliedAmount??receipt.amount)));
    if(parts&&isSplitPayment(receipt.mode)) allocateSplit(amount);
    else if(matches(text(receipt.mode))) received+=amount;
    available-=amount;
  }
  if(parts) allocateSplit(available);
  else if(matches(text(row.payMode))) received+=available;
  return received;
}

/** Print from the same filtered, sorted dataset that feeds the grid. */
export type InvoicePrintScope="selected"|"page"|"filtered";
export function scopedPrintRows(rows:Row[],selectedIds:string[],page:number,perPage:number,scope:InvoicePrintScope):Row[]{
  if(scope==="selected")return summarizeSelection(rows,selectedIds).bills;
  if(scope==="page")return rows.slice(Math.max(0,page-1)*perPage,Math.max(1,page)*perPage);
  return rows;
}
export function printableGridColumns<T extends string>(columns:T[],invoice:T):T[]{const withoutActions=columns.filter(key=>key!=="actions");return withoutActions.length?withoutActions:[invoice];}
