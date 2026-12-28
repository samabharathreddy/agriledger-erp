import { linesOf, nextNumber, num, text, todayIso, totalsOf, uid } from "./format";
import type { Line, Row, Store } from "./types";

export const purchaseFirm = (r: Record<string, unknown>) => text(r.firmId) || "main";
const sameFirm = (s: Store, m: string, firm: string) => (s[m] ?? []).filter(r => purchaseFirm(r) === firm);
const norm = (v: unknown) => text(v).trim().toLowerCase();
const cents = (v: number) => Math.round(v * 100) / 100;
const finite = (v: unknown) => typeof v === "number" && Number.isFinite(v);
const validDate = (v: unknown) => {
  const raw = text(v);
  const d = new Date(raw + "T00:00:00Z");
  return /^\d{4}-\d{2}-\d{2}$/.test(raw) && Number.isFinite(d.getTime()) && d.toISOString().slice(0, 10) === raw;
};
export const PURCHASE_PAYMENT_MODES = ["Cash", "UPI", "Card", "Bank transfer", "Cheque"] as const;
const linesKey = (l: Line) => JSON.stringify([l.product, l.batch]);
const quantities = (ls: Line[]) => {
  const result = new Map<string, number>();
  for (const l of ls) result.set(linesKey(l), (result.get(linesKey(l)) ?? 0) + l.qty);
  return result;
};
export const purchaseNumber = (s: Store, firm: string) => nextNumber(sameFirm(s,"purchase-bills",firm), "no", "PB");
export function availablePurchaseReceipts(s: Store, supplier: string, firm: string) {
  const used = new Set(sameFirm(s,"purchase-bills",firm).map(b=>text(b.grnNo)).filter(Boolean));
  return sameFirm(s,"goods-receipts",firm).filter(r => r.supplier === supplier && r.status === "Checked" && !used.has(text(r.no)));
}
export function purchaseProblem(s: Store, entry: Row, today = todayIso()): string | null {
  const firm = purchaseFirm(entry), direct = entry.purchaseStockMode === "direct";
  if (entry.sourceImport || !["direct","receipt"].includes(text(entry.purchaseStockMode))) return "Choose a stock receipt method.";
  if ((s["purchase-bills"] ?? []).some(r=>r.id===entry.id)) return "This purchase has already been saved.";
  const supplier = sameFirm(s,"suppliers",firm).filter(r => r.name === entry.supplier);
  if (supplier.length !== 1 || supplier[0].sourceImport || ["Inactive","Stopped"].includes(text(supplier[0].status))) return "Select a unique active supplier in this firm.";
  if (!text(entry.billNo).trim()) return "Enter the supplier's invoice number.";
  if (sameFirm(s,"purchase-bills",firm).some(b=>b.supplier===entry.supplier && norm(b.billNo)===norm(entry.billNo))) return "This supplier invoice number is already recorded.";
  if (!validDate(entry.date) || text(entry.date)>today) return "Enter a valid bill date, not in the future.";
  if (entry.dueDate && (!validDate(entry.dueDate) || text(entry.dueDate)<text(entry.date))) return "Pay-by date cannot precede the invoice.";
  if (num(entry.discount)!==0||num(entry.interest)!==0||num(entry.returnedAmount)!==0) return "Unsupported additional amounts; record only the original supplier invoice.";
  if (!finite(entry.freight) || num(entry.freight)<0 || !finite(entry.paid) || num(entry.paid)<0) return "Freight and amount paid must be non-negative.";
  const lines = linesOf(entry);
  if (!lines.length) return "Add at least one product.";
  const products=sameFirm(s,"products",firm), batches=sameFirm(s,"batches",firm);
  const seen=new Set<string>();
  for (const l of lines) {
    if (!l || typeof l !== "object" || l.sourceAmount!==undefined || l.sourceTax!==undefined || !text(l.batch).trim() || text(l.batch)!==text(l.batch).trim()) return "Enter a valid batch number on every line.";
    if (products.filter(p=>p.name===l.product && !p.sourceImport).length!==1 || products.filter(p=>p.name===l.product).length!==1) return "Each line must use one unambiguous product in this firm.";
    if (!finite(l.qty)||l.qty<=0||!finite(l.rate)||l.rate<=0||!finite(l.gst)||l.gst<0||l.gst>40) return "Enter positive quantity and purchase rate and a valid GST percentage.";
    const key=linesKey(l); if(seen.has(key)) return "Combine duplicate product and batch lines first."; seen.add(key);
    if(direct){
      if(!validDate(l.expiry)||text(l.expiry)<today) return "New stock requires a valid unexpired batch expiry date.";
      const matches=batches.filter(b=>b.product===l.product&&norm(b.batchNo)===norm(l.batch));
      if(matches.length>1 || matches.some(b=>b.batchNo!==l.batch||b.expiryDate!==l.expiry||num(b.purchaseRate)!==l.rate)) return "Existing batch expiry or cost differs. Reconcile the batch before receiving it.";
    }
  }
  if (!direct) {
    const grns=availablePurchaseReceipts(s,text(entry.supplier),firm).filter(r=>r.no===entry.grnNo);
    if(grns.length!==1) return "Choose an unused checked goods receipt for this supplier.";
    const grn=grns[0], expected=quantities(linesOf(grn)), actual=quantities(lines);
    if (expected.size!==actual.size || [...expected].some(([k,v])=>actual.get(k)!==v)) return "Billed products, batches and quantities must match the goods receipt exactly.";
    if(text(grn.supplierInvoiceNo).trim()&&norm(grn.supplierInvoiceNo)!==norm(entry.billNo)) return "Supplier invoice number differs from goods receipt.";
  }
  const total=totalsOf(entry).total;
  if(total<=0 || cents(num(entry.paid))!==num(entry.paid) || num(entry.paid)>total) return "Amount paid cannot exceed the bill total.";
  if(num(entry.paid)>0 && (!validDate(entry.paymentDate)||text(entry.paymentDate)<text(entry.date)||text(entry.paymentDate)>today)) return "Payment date must be between bill date and today.";
  if(num(entry.paid)>0 && !PURCHASE_PAYMENT_MODES.includes(text(entry.payMode) as typeof PURCHASE_PAYMENT_MODES[number])) return "Choose how the supplier was paid.";
  if(num(entry.paid)>0 && entry.payMode!=="Cash" && !text(entry.reference).trim()) return "Enter the payment reference.";
  if(num(entry.paid)>0&&entry.payMode!=="Cash"&&sameFirm(s,"supplier-payments",firm).some(p=>p.mode===entry.payMode&&norm(p.reference)===norm(entry.reference)))return "This supplier payment reference has already been used.";
  return null;
}
/** All effects in one local store transition. Existing GRN stock is never received twice. */
export function postPurchaseBill(s: Store, entry: Row, today = todayIso()): Store {
  if(purchaseProblem(s,entry,today)) return s;
  const firm=purchaseFirm(entry), total=totalsOf(entry).total, paid=num(entry.paid);
  const bill:Row={...entry,firmId:firm,no:purchaseNumber(s,firm),billNo:text(entry.billNo).trim(),status:paid>=total?"Paid":paid>0?"Partial":"Unpaid",purchasePostingVersion:1};
  let next={...s};
  if(entry.purchaseStockMode==="direct"){
    const grnNo=nextNumber(sameFirm(s,"goods-receipts",firm),"no","GRN");
    const grn:Row={id:uid(),firmId:firm,no:grnNo,date:entry.date,supplier:entry.supplier,supplierInvoiceNo:bill.billNo,lines:linesOf(entry).map(l=>({...l})),status:"Checked",purchaseBillId:bill.id};
    bill.grnNo=grnNo;
    next["goods-receipts"]=[grn,...(s["goods-receipts"]??[])];
    const products=(s.products??[]).slice(), batches=(s.batches??[]).slice();
    for(const l of linesOf(entry)){
      const pi=products.findIndex(p=>p.name===l.product&&purchaseFirm(p)===firm);
      const p=products[pi]; products[pi]={...p,stock:num(p.stock)+l.qty};
      const bi=batches.findIndex(b=>b.product===l.product&&b.batchNo===l.batch&&purchaseFirm(b)===firm);
      if(bi>=0) batches[bi]={...batches[bi],qty:num(batches[bi].qty)+l.qty};
      else batches.unshift({id:uid(),firmId:firm,product:l.product,batchNo:l.batch,expiryDate:l.expiry,mfgDate:l.mfg??"",qty:l.qty,purchaseRate:l.rate,mrp:num(p.mrp),supplier:entry.supplier,rack:text(p.rack)});
    }
    next.products=products; next.batches=batches;
  }
  next["purchase-bills"]=[bill,...(s["purchase-bills"]??[])];
  next.suppliers=(s.suppliers??[]).map(r=>r.name===entry.supplier&&purchaseFirm(r)===firm?{...r,balance:cents(num(r.balance)+total-paid)}:r);
  if(paid>0){
    const payment={id:uid(),firmId:firm,no:nextNumber(sameFirm(s,"supplier-payments",firm),"no","SP"),date:entry.paymentDate,supplier:entry.supplier,againstBill:bill.no,purchaseBillId:bill.id,mode:entry.payMode,amount:paid,reference:text(entry.reference),notes:"Paid at purchase billing"};
    next["supplier-payments"]=[payment,...(s["supplier-payments"]??[])];
  }
  return next;
}
/** Later payments for posted purchases cannot be applied to a different firm or overpaid. */
export function purchasePaymentProblem(s: Store, row: Row, today = todayIso()): string | null {
  const firm=purchaseFirm(row), matches=sameFirm(s,"purchase-bills",firm).filter(b=>b.no===row.againstBill);
  if(!text(row.againstBill).trim())return null;
  if(matches.length!==1)return "Select a valid bill in the current firm.";
  const bill=matches[0];
  if(bill.supplier!==row.supplier||bill.status==="Cancelled")return "The bill is unavailable or belongs to a different supplier.";
  if(bill.purchasePostingVersion!==1)return null;
  if(sameFirm(s,"suppliers",firm).filter(r=>r.name===row.supplier).length!==1||num(sameFirm(s,"suppliers",firm).find(r=>r.name===row.supplier)?.balance)<num(row.amount))return "Supplier balance does not support this payment. Reconcile the account first.";
  if(!validDate(row.date)||text(row.date)<text(bill.date)||text(row.date)>today) return "Payment date must be between bill date and today.";
  if(!finite(row.amount)||num(row.amount)<=0||cents(num(row.amount))!==num(row.amount)||num(row.amount)>cents(totalsOf(bill).total-num(bill.paid))) return "Payment exceeds the outstanding bill amount.";
  if(!PURCHASE_PAYMENT_MODES.includes(text(row.mode) as typeof PURCHASE_PAYMENT_MODES[number]) || (row.mode!=="Cash"&&!text(row.reference).trim())) return "Choose a payment method and enter its reference.";
  if(sameFirm(s,"supplier-payments",firm).some(p=>p.id===row.id||norm(p.no)===norm(row.no)||(row.mode!=="Cash"&&p.mode===row.mode&&norm(p.reference)===norm(row.reference)))) return "Duplicate supplier payment.";
  return null;
}
