import type { Line, Row } from "./types";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export const num = (value: unknown): number => {
  const parsed = typeof value === "number" ? value : parseFloat(String(value ?? ""));
  return Number.isFinite(parsed) ? parsed : 0;
};

export const text = (value: unknown): string => (value == null ? "" : String(value));

/** Presentation only. Imported duplicate names carry a unique internal suffix;
 * never use this label as a record key or replace the stored name. */
export const displayPartyName = (value: unknown): string => text(value).replace(/\s+\[source row \d+\]$/, "");

// Reuse the locale formatters across cells and KPI cards. Creating a new
// Intl formatter for each displayed amount is expensive on large ledgers.
const wholeMoneyFormatter=new Intl.NumberFormat("en-IN",{minimumFractionDigits:0,maximumFractionDigits:2});
const paiseMoneyFormatter=new Intl.NumberFormat("en-IN",{minimumFractionDigits:2,maximumFractionDigits:2});
/** ₹ 1,24,500 — Indian digit grouping, paise only when present. */
export const money = (value: unknown): string => {
  const amount = num(value);
  const hasPaise = Math.round(amount * 100) % 100 !== 0;
  return `₹ ${(hasPaise?paiseMoneyFormatter:wholeMoneyFormatter).format(amount)}`;
};

/** ₹ 4.8 L style, for tight dashboard tiles. */
export const moneyShort = (value: unknown): string => {
  const amount = num(value);
  if (Math.abs(amount) >= 10000000) return `₹ ${(amount / 10000000).toFixed(2)} Cr`;
  if (Math.abs(amount) >= 100000) return `₹ ${(amount / 100000).toFixed(2)} L`;
  return money(Math.round(amount));
};

/** "2026-11-12" → "12 Nov 2026". Parsed by hand so time zones never shift the day. */
export const date = (value: unknown): string => {
  const parts = text(value).split("-");
  if (parts.length !== 3) return text(value) || "—";
  return `${parts[2]} ${MONTHS[Number(parts[1]) - 1] ?? ""} ${parts[0]}`;
};

const IST = "Asia/Kolkata";
const istFormatter = new Intl.DateTimeFormat("en-GB", { timeZone: IST, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
const istParts = (when = new Date()) => Object.fromEntries(
  istFormatter.formatToParts(when).map((part) => [part.type, part.value]),
);
export const todayIso = (): string => {
  const p = istParts();
  return `${p.year}-${p.month}-${p.day}`;
};
/** Current India time for a time input, HH:mm in IST on every device. */
export const istTime = (): string => {
  const p = istParts();
  return `${p.hour}:${p.minute}`;
};

export const addDays = (iso: string, days: number): string => {
  const [y, m, d] = iso.split("-").map(Number);
  const next = new Date(y, m - 1, d + days);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${next.getFullYear()}-${pad(next.getMonth() + 1)}-${pad(next.getDate())}`;
};

/** Whole days from today until the given date. Negative means already past. */
export const daysUntil = (iso: unknown, from: string = todayIso()): number => {
  const parse = (v: string) => {
    const [y, m, d] = v.split("-").map(Number);
    return Date.UTC(y, m - 1, d);
  };
  const target = text(iso);
  if (target.split("-").length !== 3) return 9999;
  return Math.round((parse(target) - parse(from)) / 86400000);
};

export const lineTaxable = (line: Line): number => line.sourceAmount!==undefined ? num(line.sourceAmount)-num(line.sourceTax) : num(line.qty) * num(line.rate);
export const lineTax = (line: Line): number => line.sourceTax!==undefined ? num(line.sourceTax) : (lineTaxable(line) * num(line.gst)) / 100;

export type InvoiceRateCorrection = {
  id: string; date: string; at: string; by: string; reason: string; lineIndex: number;
  product: string; batch: string; quantity: number; priorRate: number; revisedRate: number;
  mrpLimit: number; priorTotal: number; revisedTotal: number; delta: number;
  reversedAt?: string; reversedBy?: string; reversalReason?: string;
};
export const invoiceRateCorrections = (row:Record<string,unknown>):InvoiceRateCorrection[] =>
  Array.isArray(row.rateCorrections) ? row.rateCorrections.filter(n=>n&&typeof n==="object"&&typeof n.id==="string") as InvoiceRateCorrection[] : [];
export const hasActiveRateCorrections = (row:Record<string,unknown>) => invoiceRateCorrections(row).some(n=>!n.reversedAt);
export const originalLinesOf = (row:Record<string,unknown>):Line[] =>
  Array.isArray(row.lines) ? row.lines as Line[] : [];
/** Original invoice lines stay immutable; audited amendments supply effective rates. */
export const linesOf = (row: Record<string, unknown>): Line[] => {
  const original=originalLinesOf(row);
  if(row.sourceImport===true||row.gstEnabled!==false||!hasActiveRateCorrections(row))return original;
  const amended=original.slice();
  for(const n of invoiceRateCorrections(row)){
    if(n.reversedAt)continue;
    const before=amended[n.lineIndex];
    if(!before||before.product!==n.product||text(before.batch)!==n.batch||num(before.qty)!==n.quantity||Math.abs(num(before.rate)-n.priorRate)>1e-7||!Number.isFinite(n.revisedRate)||n.revisedRate<0||!Number.isFinite(n.mrpLimit)||n.revisedRate>n.mrpLimit)return original;
    amended[n.lineIndex]={...before,rate:n.revisedRate,listedUnitPrice:undefined,discountPercent:undefined};
  }
  return amended;
};
export const invoiceRateSummary = (row:Record<string,unknown>) =>
  invoiceRateCorrections(row).filter(n=>!n.reversedAt).map(n=>`Correction ${n.id} (${n.date}), ${n.product}: ${money(n.priorRate)} → ${money(n.revisedRate)} per unit; invoice difference ${money(n.delta)}. Reason: ${n.reason}.`).join(" ");


export interface Totals {
  taxable: number;
  tax: number;
  total: number;
}

/** Bill totals: taxable value + GST, less discount, plus freight where present. */
export const totalsOf = (row: Record<string, unknown>): Totals => {
  if(row.sourceImport===true && typeof row.sourceTotal==="number")return {total:Math.round((row.sourceTotal+num(row.historicalAmountDelta))*100)/100,taxable:Math.round((num(row.sourceTaxable)+num(row.historicalTaxableDelta))*100)/100,tax:Math.round((num(row.sourceTax)+num(row.historicalTaxDelta))*100)/100};
  const lines = linesOf(row);
  const taxable = lines.reduce((sum, line) => sum + lineTaxable(line), 0);
  const tax = lines.reduce((sum, line) => sum + lineTax(line), 0);
  // The tiny nudge stops a total such as 266.4999999 (really 266.50) rounding the wrong way.
  const raw = taxable + tax - num(row.discount) + num(row.freight) + (row.interestIncluded === true ? num(row.interest) : 0);
  // New counter bills explicitly persist their rounding and interest choices.
  // Preserve historical totals for records created before the flag existed.
  const total = (row.purchaseStockMode === "direct" || row.purchaseStockMode === "receipt" || row.interestIncluded === true && row.roundOffOn === false) ? Math.round((raw + 1e-6) * 100) / 100 : Math.round(raw + 1e-6);
  return { taxable, tax, total };
};

/** The product-sale amount (including GST, discount and freight) excludes explicit
 * non-product interest recorded on a sale bill. The original invoice amount,
 * receipt balance and tax values stay unchanged. Imported totals are preserved. */
export const productInvoiceAmount = (row: Record<string, unknown>): number =>
  row.sourceImport!==true && row.interestIncluded===true && num(row.interest)>0
    ? totalsOf({...row,interest:0}).total
    : totalsOf(row).total;
/** Imported net product sales, grouped by original invoice date. The linked
 * credit note remains a separate return/cashbook record. */
export const netImportedProductInvoiceAmount = (row:Record<string,unknown>):number =>
  row.sourceImport===true?Math.max(0,Math.round((productInvoiceAmount(row)-Math.max(0,num(row.returnedAmount)))*100)/100):productInvoiceAmount(row);
export const invoiceEmbeddedInterest = (row: Record<string, unknown>): number =>
  Math.max(0,Math.round((totalsOf(row).total-productInvoiceAmount(row))*100)/100);

export const sum = (rows: Row[], pick: (row: Row) => number): number =>
  rows.reduce((total, row) => total + pick(row), 0);

/**
 * Next running number in one series, e.g. INV-0185 after INV-0184.
 * Only numbers that start with the same prefix are counted, so the fertilizer,
 * pesticide and seed series (F-, P-, S-) each run on their own.
 */
export const nextNumber = (rows: Row[], key: string, prefix: string): string => {
  // Count every saved form of the series so the counter always advances after
  // saving: RAB-26-27F-0001, RAB-26-27F1 and the short chip form F-0001.
  const letter = prefix.slice(-1);
  const highest = rows.reduce((max, row) => {
    // Archive Payment-In references are source IDs, never live numbering series.
    if(row.sourceImport===true&&row.sourceArchiveRole==="transactions"&&row.sourceEventType==="Payment-In")return max;
    const value = text(row[key]).trim().toUpperCase();
    const escaped = prefix.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const noDash = escaped.replace(/-([A-Z])$/, "$1");
    const match =
      value.match(new RegExp(`^${escaped}-?(\\d+)$`)) ||
      value.match(new RegExp(`^${noDash}-?(\\d+)$`)) ||
      (/^[A-Z]$/.test(letter) ? value.match(new RegExp(`^${letter}-(\\d+)$`)) : null);
    return match ? Math.max(max, Number(match[1])) : max;
  }, 0);
  return `${prefix}-${String(highest + 1).padStart(4, "0")}`;
};

export const uid = (): string =>
  `r${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;

/** Rows that still count. A cancelled bill stays on the list but out of every total. */
export const live = (rows: Row[]): Row[] => rows.filter((row) => row.status !== "Cancelled");

/** What is still unpaid on a bill. Cancelled bills owe nothing. */
export const dueOf = (row: Row): number =>
  row.status === "Cancelled" ? 0 : row.sourceImport===true && typeof row.sourceDue==="number" ? Math.max(0,Math.round((row.sourceDue+num(row.historicalAmountDelta)-Math.max(0,num(row.historicalReturnDueReduction))-Math.max(0,num(row.historicalPaymentApplied)))*100)/100) : Math.max(0, totalsOf(row).total - num(row.paid) - num(row.returnedAmount));

export const stamp = (): string => new Date().toISOString();

/** "2026-11-12T09:14:00Z" → "12 Nov 2026, 2:44 pm" in IST on every device. */
export const stampText = (iso: unknown): string => {
  const when = new Date(text(iso));
  if (Number.isNaN(when.getTime())) return "—";
  const p = istParts(when);
  const hours = Number(p.hour);
  return `${p.day} ${MONTHS[Number(p.month) - 1]} ${p.year}, ${hours % 12 || 12}:${p.minute} ${hours < 12 ? "am" : "pm"}`;
};

export const monthLabel = (iso: string): string => `${MONTHS[Number(iso.slice(5, 7)) - 1]} ${iso.slice(2, 4)}`;

const ONES = ["", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen"];
const TENS = ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];
const below100 = (n: number): string => (n < 20 ? ONES[n] : `${TENS[Math.floor(n / 10)]}${n % 10 ? ` ${ONES[n % 10]}` : ""}`);
const below1000 = (n: number): string =>
  n < 100 ? below100(n) : `${ONES[Math.floor(n / 100)]} hundred${n % 100 ? ` and ${below100(n % 100)}` : ""}`;

/** 152430 → "Rupees one lakh fifty two thousand four hundred and thirty only" (Indian units). */
export const inWords = (value: unknown): string => {
  let rest = Math.round(Math.abs(num(value)));
  if (rest === 0) return "Rupees zero only";
  const parts: string[] = [];
  const take = (size: number, label: string) => {
    const count = Math.floor(rest / size);
    if (count) parts.push(`${below1000(count)} ${label}`.trim());
    rest %= size;
  };
  take(10000000, "crore");
  take(100000, "lakh");
  take(1000, "thousand");
  if (rest) parts.push(below1000(rest));
  return `Rupees ${parts.join(" ")} only`;
};

/** Exact purchase-document amount in words, including paise. */
export const inWordsExact = (value: unknown): string => {
  const paise = Math.round(Math.abs(num(value))*100);
  const rupees = Math.floor(paise/100), fraction = paise%100;
  return fraction ? `${inWords(rupees).replace(/ only$/, "")} and ${below100(fraction)} paise only` : inWords(rupees);
};

/** Aadhaar is shown with only its last four digits: XXXX XXXX 1234. */
export const maskAadhaar = (value: unknown): string => {
  const digits = text(value).replace(/\D/g, "");
  return digits.length >= 4 ? `XXXX XXXX ${digits.slice(-4)}` : "";
};

/** Crop season a date falls in: Kharif June to October, Rabi November to March, Summer April and May. */
export const seasonOf = (iso: string): string => {
  const [y, m] = iso.split("-").map(Number);
  if (m >= 6 && m <= 10) return `Kharif ${y}`;
  if (m >= 11) return `Rabi ${y}-${String(y + 1).slice(2)}`;
  if (m <= 3) return `Rabi ${y - 1}-${String(y).slice(2)}`;
  return `Summer ${y}`;
};

/** Best WhatsApp bill format: full bill in one message (save/edit/cancel/return/collect). */
export const whatsappBillText = (row: Record<string, unknown>, shopName = "", event = "Bill"): string => {
  const t = totalsOf(row);
  const paid = Math.min(num(row.paid), t.total);
  const due = row.status === "Cancelled" ? 0 : Math.max(0, t.total - paid - num(row.returnedAmount));
  const prev = num(row.previousBalance);
  const items = linesOf(row).map((l, i) =>
    `${i + 1}. ${text(l.product)}${l.batch ? ` (${text(l.batch)})` : ""} × ${num(l.qty)} = ${money(lineTaxable(l) + lineTax(l))}`).join("\n");
  return [
    shopName ? `*${shopName}*` : "*AgriLedger*",
    `Namaste ${text(row.customer)},`,
    `${event}: *${text(row.no)}* · ${date(row.date)}${row.status === "Cancelled" ? " · ❌ CANCELLED" : ""}`,
    items,
    invoiceRateSummary(row),
    `Current bill: *${money(t.total)}*`,
    prev > 0 ? `Previous amount: ${money(prev)}` : "",
    prev > 0 ? `Total amount: *${money(prev + t.total)}*` : "",
    `Paid: ${money(paid)}${text(row.payMode) ? ` (${text(row.payMode)})` : ""}`,
    row.status === "Cancelled" ? "Cancelled — no payment due" : due > 0 ? `Balance due: *${money(due)}*` : "Paid in full ✅",
    "Thank you 🙏",
  ].filter(Boolean).join("\n");
};
export const whatsappLink = (phone: unknown, message: string): string => {
  const digits = text(phone).replace(/\D/g, "");
  const wa = digits.length === 10 ? `91${digits}` : digits;
  return `https://wa.me/${wa}?text=${encodeURIComponent(message)}`;
};

/** WhatsApp text for returns, receipts and other farmer changes (API-ready). */
export const whatsappEventText = (event: string, row: Record<string, unknown>, shopName = ""): string => {
  const amount = num(row.amount) || totalsOf(row).total;
  const items = linesOf(row).map((l, i) =>
    `${i + 1}. ${text(l.product)}${l.batch ? ` (${text(l.batch)})` : ""} × ${num(l.qty)} = ${money(lineTaxable(l) + lineTax(l))}`).join("\n");
  return [
    shopName ? `*${shopName}*` : "*AgriLedger*",
    `Namaste ${text(row.customer)},`,
    `${event}: *${text(row.no)}* · ${date(row.date)}`,
    items,
    amount ? `Amount: *${money(amount)}*` : "",
    row.againstInvoice ? `Against bill: ${text(row.againstInvoice)}` : "",
    row.invoiceNo ? `Against bill: ${text(row.invoiceNo)}` : "",
    row.mode ? `Mode: ${text(row.mode)}` : "",
    row.refundMode ? `Settlement: ${text(row.refundMode)}` : "",
    "Thank you 🙏",
  ].filter(Boolean).join("\n");
};
