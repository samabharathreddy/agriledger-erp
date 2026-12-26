import { billDueDate } from "./farmer-ledger-analytics";
import { farmerPostingProblem } from "./farmer-safeguards";
import { ArrowLeft, Banknote, Bell, CalendarDays, Check, ChevronLeft, ChevronRight, Download, Ellipsis, HandCoins, Landmark, MapPin, Pencil, Phone, Plus, Printer, Scale, Search, Settings2, Sprout, Tractor, Wallet, X } from "lucide-react";
import { Fragment, useMemo, useState } from "react";
import { addDays, date, daysUntil, dueOf, inWords, lineTax, lineTaxable, linesOf, live, maskAadhaar, money, moneyShort, nextNumber, num, seasonOf, stampText, sum, text, todayIso, totalsOf, uid } from "./format";
import { buildDoc, statementDoc, type PrintDoc } from "./print";
import type { ScreenProps } from "./shell";
import type { Row } from "./types";
import { Empty, Modal } from "./ui";
import { collectionPlan, ledgerBill, printAccountAdjustment, ledgerChronologicalCompare, ledgerPostingTime, receiptReversalProblem } from "./farmer-ledger-model";
import { MuseDatePicker, MuseSelect } from "./muse-controls";
import { returnLedgerCredit, roundMoney } from "./return-plan";

/* Inside one farmer's ledger — KhetBook reference structure.
   Money rule (Bharath): payments settle the OLDEST bills first; the pending
   balance carries to the next crop and interest is charged on it. */

type Kind = "bill" | "payment" | "return" | "cash" | "interest" | "discount" | "opening";
interface Entry {
  id: string; date: string; kind: Kind; title: string; sub: string; category: string;
  item: string; qty: string; rate: number; credit: number; debit: number;
  status: string; statusTone: string; row?: Row; season: string; cancelled?: boolean;
  overdueDays?: number; dueDate?: string;
}
interface BillAlloc { bill: Row; total: number; allocated: number; pending: number; bags: number; pendingBags: number; dueDate: string; overdueDays: number }

const WhatsAppIcon = ({ size = 15 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 32 32" role="img" aria-label="WhatsApp"><path fill="mediumseagreen" d="M16 2a13.9 13.9 0 0 0-12 21.1L2.6 30l7.1-1.9A14 14 0 1 0 16 2Z"/><path fill="white" d="M23.6 19.4c-.3-.2-1.9-1-2.2-1.1-.3-.1-.5-.2-.7.2-.2.3-.8 1.1-1 1.3-.2.2-.3.2-.6.1a9.6 9.6 0 0 1-4.7-4.1c-.4-.6.3-.6 1-2 .1-.2 0-.4 0-.5l-1-2.4c-.3-.6-.5-.5-.7-.5h-.6c-.2 0-.5.1-.8.4-.3.3-1 1-1 2.5s1.1 2.9 1.2 3.1c.2.2 2.1 3.3 5.2 4.6.7.3 1.3.5 1.7.7.7.2 1.4.2 1.9.1.6-.1 1.9-.8 2.1-1.5.3-.8.3-1.4.2-1.5-.1-.2-.3-.3-.6-.4Z"/></svg>
);
const initialsOf = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join("").toUpperCase() || "?";
const seasonLabel = (iso: string) => seasonOf(iso).replace("-", "–");
const presentSeason = () => seasonOf(todayIso());

/** Oldest-first allocation: every receipt (and ledger return) fills the oldest open bill first. */
export function allocateOldestFirst(bills: Row[], receipts: Row[], returns: Row[], creditDays: number, promiseDate: string, farmer?:Row): { allocs: BillAlloc[]; receiptSplit: Map<string, { no: string; amount: number }[]>; advance: number } {
  const today = todayIso();
  const sorted = live(bills).slice().sort((a, b) => text(a.date).localeCompare(text(b.date)) || text(a.no).localeCompare(text(b.no)));
  const allocs: BillAlloc[] = sorted.map((bill) => {
    const total = totalsOf(bill).total;
    const bags = linesOf(bill).reduce((s, l) => s + num(l.qty), 0);
    const dueDate=billDueDate(farmer??{id:"",creditDays,promiseDate},bill)??"";
    return { bill, total, allocated: 0, pending: total, bags, pendingBags: bags, dueDate, overdueDays: 0 };
  });
  const receiptSplit = new Map<string, { no: string; amount: number }[]>();
  // Posted invoice balances are authoritative. Historical receipts without an
  // allocation record must not invent an invoice link or an advance.
  for(const r of receipts){
    if(r.status==="Cancelled")continue;
    if(Array.isArray(r.ledgerAllocation)){
      const parts=r.ledgerAllocation as {no:string;amount:number}[];
      receiptSplit.set(r.id,parts);
    }else if(text(r.againstInvoice)){
      receiptSplit.set(r.id,[{no:text(r.againstInvoice)+(r.excessOnAccount?" (incl. on-account amount)":""),amount:num(r.amount)}]);
    }
  }
  const advance=0; // actual advance is the signed customer account balance
  allocs.forEach(a=>{const amounts=ledgerBill(a.bill);a.total=amounts.billed;a.pending=amounts.due;a.allocated=amounts.settled;});
  allocs.forEach((a) => {
    a.pendingBags = a.total > 0 ? Math.round((a.bags * a.pending / a.total) * 10) / 10 : 0;
    a.overdueDays = a.pending > 0 && a.dueDate && a.dueDate < today ? -daysUntil(a.dueDate, today) : 0;
  });
  return { allocs, receiptSplit, advance };
}

type ColKey = "date" | "entry" | "category" | "item" | "qty" | "rate" | "credit" | "debit" | "balance" | "status" | "season";
const COLUMNS: { key: ColKey; label: string; width: number; right?: boolean }[] = [
  { key: "date", label: "Date", width: 104 }, { key: "entry", label: "Entry / Party", width: 210 },
  { key: "category", label: "Category", width: 92 }, { key: "item", label: "Crop / Item", width: 190 },
  { key: "qty", label: "Quantity", width: 84, right: true }, { key: "rate", label: "Rate", width: 84, right: true },
  { key: "credit", label: "Credit (₹)", width: 104, right: true }, { key: "debit", label: "Debit (₹)", width: 104, right: true },
  { key: "balance", label: "Balance (₹)", width: 112, right: true }, { key: "status", label: "Status", width: 104 },
  { key: "season", label: "Season", width: 110 },
];
const DEFAULT_COLS: ColKey[] = ["date", "entry", "category", "item", "qty", "rate", "credit", "debit", "balance", "status"];
const COLS_KEY = "agriledger-inside-ledger-columns";
const PRINT_KEY = "agriledger-print-all-bills-options";

interface PrintOpts { season: string; scope: string; showCancelled:boolean; itemWise: boolean; payments: boolean; interestOn: boolean; rate: string; customRate: string; method: string; months: string; tillDate: string; perBag: string }
const defaultPrintOpts = (): PrintOpts => ({ season: presentSeason(), scope: "all", showCancelled:false, itemWise: true, payments: true, interestOn: false, rate: "2", customRate: "", method: "months", months: "3", tillDate: addDays(todayIso(), 90), perBag: "20" });

export function InsideLedger(props: ScreenProps & { customer: Row; onBack: () => void; onEdit: () => void }) {
  const { api, go, ui, notify, customer, onBack, onEdit } = props;
  const store = api.store;
  const today = todayIso();
  const name = text(customer.name);
  const postingIssue=farmerPostingProblem(store,name,text(customer.firmId)||api.firmId||"main");
  const balance = num(customer.balance);
  const limit = num(customer.creditLimit);
  const creditDays = num(customer.creditDays);

  const invoices = useMemo(() => (store["sales-invoices"] ?? []).filter((r) => r.customer === name), [store, name]);
  const receipts = useMemo(() => (store.receipts ?? []).filter((r) => r.customer === name), [store, name]);
  const reversedReceipts=useMemo(()=>(store["receipt-reversals"]??[]).filter(r=>r.customer===name),[store,name]);
  const returns = useMemo(() => (store["sales-returns"] ?? []).filter((r) => r.customer === name), [store, name]);
  const lent = useMemo(() => (store["cash-advances"] ?? []).filter((r) => r.customer === name), [store, name]);
  const settlements = useMemo(() => (store.settlements ?? []).filter((r) => r.customer === name), [store, name]);

  const { allocs, receiptSplit } = useMemo(
    () => allocateOldestFirst(invoices, receipts, returns, creditDays, text(customer.promiseDate),customer),
    [invoices, receipts, returns, creditDays, customer]);
  const advance=Math.max(0,-balance);
  const allocById = useMemo(() => new Map(allocs.map((a) => [a.bill.id, a])), [allocs]);
  const cancelled = invoices.filter((r) => r.status === "Cancelled");
  const overdueAllocs = allocs.filter((a) => a.overdueDays > 0);
  const pendingBills = allocs.filter((a) => a.pending > 0);

  /* Entries with running balance; opening is the carried-forward plug shown, not hidden. */
  const { entries, opening } = useMemo(() => {
    const list: Entry[] = [];
    invoices.forEach((r) => {
      const lines = linesOf(r); const total = totalsOf(r).total; const a = allocById.get(r.id);
      const isCancelled = r.status === "Cancelled";
      const status = isCancelled ? "Cancelled" : a && a.pending <= 0 ? "Paid" : a && a.overdueDays > 0 ? "Overdue" : a && a.allocated > 0 ? "Partial" : "Pending";
      list.push({
        id: `bill-${r.id}`, date: text(r.date), kind: "bill",
        title: lines.length ? `${lines[0].product.split(" (")[0]}${lines.length > 1 ? ` + ${lines.length - 1} more` : ""}` : "Bill",
        sub: `Bill ${text(r.no)} · ${text(r.payMode) || "Credit"}`,
        category: "Bill", item: lines.map((l) => l.product).join(", ") || "—",
        qty: lines.length ? `${lines.reduce((s, l) => s + num(l.qty), 0)}` : "—",
        rate: lines.length === 1 ? num(lines[0].rate) * (1 + num(lines[0].gst) / 100) : 0,
        credit: 0, debit: isCancelled ? 0 : total, status,
        statusTone: status === "Paid" ? "paid" : status === "Overdue" || status === "Cancelled" ? "bad" : status === "Partial" ? "warn" : "pending",
        row: r, season: seasonOf(text(r.date)), cancelled: isCancelled,
        overdueDays: a?.overdueDays, dueDate: a?.dueDate,
      });
    });
    receipts.forEach((r) => list.push({
      id: `pay-${r.id}`, date: text(r.date), kind: "payment", title: "Payment received",
      sub: `Receipt ${text(r.no)} · ${text(r.mode)}${r.reference ? ` · ${text(r.reference)}` : ""}`,
      category: "Payment", item: (receiptSplit.get(r.id) ?? []).map((s) => s.no).join(", ") || "On account",
      qty: "—", rate: 0, credit: num(r.amount), debit: 0, status: "Paid", statusTone: "paid",
      row: r, season: seasonOf(text(r.date)),
    }));
    reversedReceipts.forEach(r=>list.push({id:`reversed-${r.id}`,date:text(r.date),kind:"payment",title:"Receipt reversed",sub:`${text(r.no)} · ${money(r.amount)} originally received · reversed ${stampText(r.reversedAt)}`,category:"Reversal",item:"Archived, not counted",qty:"—",rate:0,credit:0,debit:0,status:"Reversed",statusTone:"pending",row:r,season:seasonOf(text(r.date)),cancelled:true}));
    returns.forEach((r) => list.push({
      id: `ret-${r.id}`, date: text(r.date), kind: "return", title: "Sales return",
      sub: `Return ${text(r.no)} · against ${text(r.invoiceNo)}${num(r.refundAmount)>0?` · refund ${money(r.refundAmount)} (${text(r.refundMode)})`:""}${num(r.creditAmount)>0?` · credit ${money(r.creditAmount)}`:""}`, category: "Return",
      item: linesOf(r).map((l) => l.product).join(", ") || "—",
      qty: `${linesOf(r).reduce((s, l) => s + num(l.qty), 0)}`, rate: 0,
      credit:returnLedgerCredit(r),debit:0,
      status:text(r.status)||"Adjusted",statusTone:"pending",
      row: r, season: seasonOf(text(r.date)),
    }));
    lent.forEach((r) => list.push({
      id: `cash-${r.id}`, date: text(r.date), kind: "cash", title: "Cash lent",
      sub: `${text(r.no)}${r.reason ? ` · ${text(r.reason)}` : ""}`, category: "Cash lent", item: "Cash",
      qty: "—", rate: 0, credit: 0, debit: num(r.amount), status: "Pending", statusTone: "pending",
      row: r, season: seasonOf(text(r.date)),
    }));
    settlements.forEach((r) => {
      if (num(r.interest) > 0) list.push({ id: `int-${r.id}`, date: text(r.date), kind: "interest", title: "Interest", sub: `Settlement ${text(r.no)} · ${text(r.season)}`, category: "Interest", item: "—", qty: "—", rate: 0, credit: 0, debit: num(r.interest), status: "Pending", statusTone: "pending", row: r, season: seasonOf(text(r.date)) });
      if (num(r.discount) + num(r.writtenOff) > 0) list.push({ id: `dis-${r.id}`, date: text(r.date), kind: "discount", title: num(r.writtenOff) > 0 ? "Written off" : "Discount", sub: `Settlement ${text(r.no)} · ${text(r.season)}`, category: "Discount", item: "—", qty: "—", rate: 0, credit: num(r.discount) + num(r.writtenOff), debit: 0, status: "Adjusted", statusTone: "pending", row: r, season: seasonOf(text(r.date)) });
    });
    list.sort(ledgerChronologicalCompare);
    const net = list.reduce((s, e) => s + e.debit - e.credit, 0);
    return { entries: list, opening: roundMoney(balance - net) };
  }, [invoices, receipts, reversedReceipts, returns, lent, settlements, allocById, receiptSplit, balance]);

  const seasons = useMemo(() => [...new Set([presentSeason(), ...entries.map((e) => e.season)])].sort().reverse(), [entries]);
  const [season, setSeason] = useState(presentSeason());
  const [tab, setTab] = useState<"all" | "bills" | "details">("all");
  const [entryType,setEntryType]=useState("all");
  const [logicFilter, setLogicFilter] = useState("");
  const [query, setQuery] = useState("");
  const [expanded, setExpanded] = useState("");
  const [checked, setChecked] = useState<string[]>([]);
  const [page, setPage] = useState(1);
  const [perPage, setPerPage] = useState(10);
  const [sort, setSort] = useState<{ key: ColKey; dir: 1 | -1 }>({ key: "date", dir: -1 });
  const [cols, setCols] = useState<ColKey[]>(() => {
    try { const saved = JSON.parse(window.localStorage.getItem(COLS_KEY) ?? "[]") as string[]; const valid = saved.filter((c): c is ColKey => COLUMNS.some((d) => d.key === c)); return valid.length ? valid : DEFAULT_COLS; } catch { return DEFAULT_COLS; }
  });
  const [widths, setWidths] = useState<Record<string, number>>({});
  const [colsOpen, setColsOpen] = useState(false);
  const [collectOpen, setCollectOpen] = useState(false);
  const [printOpen, setPrintOpen] = useState(false);
  const saveCols = (next: ColKey[]) => { setCols(next); try { window.localStorage.setItem(COLS_KEY, JSON.stringify(next)); } catch { /* ignore */ } };

  /* Carried forward into the selected season + running balance per entry. */
  const seasonStart = season === "All seasons" ? "" : entries.filter((e) => e.season === season).map((e) => e.date).sort()[0] ?? today;
  const carried = opening + entries.filter((e) => season !== "All seasons" && e.date < seasonStart).reduce((s, e) => s + e.debit - e.credit, 0);
  const withBalance = useMemo(() => {
    let running = opening;
    return entries.map((e) => { running += e.debit - e.credit; return { ...e, balance: roundMoney(running) }; });
  }, [entries, opening]);

  const visible = withBalance.filter((e) => season === "All seasons" || e.season === season)
    .filter((e) => tab !== "bills" || e.kind === "bill")
    .filter(e=>entryType==="all" || (entryType==="settlement"?e.kind==="interest"||e.kind==="discount"||e.kind==="payment"&&text(e.row?.notes).startsWith("Season settlement "):e.kind===entryType))
    .filter((e) => !logicFilter || (logicFilter === "overdue" ? (e.overdueDays ?? 0) > 0 : logicFilter === "cancelled" ? e.cancelled : logicFilter === "advance" ? e.kind === "payment" && (receiptSplit.get(e.row?.id ?? "") ?? []).some((s) => s.no.startsWith("Advance")) : logicFilter === "billwise" ? e.kind === "payment" : true))
    .filter((e) => !query.trim() || `${e.title} ${e.sub} ${e.item} ${e.category} ${e.status}`.toLowerCase().includes(query.trim().toLowerCase()));
  const sortValue = (e: (typeof visible)[number], key: ColKey): string | number =>
    key === "credit" ? e.credit : key === "debit" ? e.debit : key === "balance" ? e.balance : key === "rate" ? e.rate
    : key === "entry" ? e.title : key === "item" ? e.item : key === "category" ? e.category : key === "status" ? e.status
    : key === "season" ? e.season : key === "qty" ? num(e.qty) : e.date;
  const sortedVisible = [...visible].sort((a, b) => { if(sort.key==="date")return ledgerChronologicalCompare(a,b)*sort.dir; const x = sortValue(a, sort.key), y = sortValue(b, sort.key); return (typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y))) * sort.dir; });
  const pageCount = Math.max(1, Math.ceil(sortedVisible.length / perPage));
  const safePage = Math.min(page, pageCount);
  const pageRows = sortedVisible.slice((safePage - 1) * perPage, safePage * perPage);
  const pageCredit = sum(pageRows as unknown as Row[], (r) => num((r as unknown as Entry).credit));
  const pageDebit = sum(pageRows as unknown as Row[], (r) => num((r as unknown as Entry).debit));

  const totalDebit = entries.reduce((v,e)=>v+e.debit,0)+Math.max(0,opening);
  const totalCredit = entries.reduce((v,e)=>v+e.credit,0)+Math.max(0,-opening);
  const monthKey = today.slice(0, 7);
  /* Same entries as the December rows in the grid, so card = rows. */
  const thisMonthBilled = sum(entries.filter((e) => e.kind === "bill" && !e.cancelled && e.date.slice(0, 7) === monthKey) as unknown as Row[], (r) => num((r as unknown as Entry).debit));
  const thisMonthPaid = sum(entries.filter((e) => e.kind === "payment" && e.date.slice(0, 7) === monthKey) as unknown as Row[], (r) => num((r as unknown as Entry).credit));
  const creditAvailable = Math.max(0, limit - Math.max(0, balance)) + advance;
  const phone = text(customer.phone).replace(/\s/g, "");
  const waPhone = phone.replace(/\D/g, "").length === 10 ? `91${phone.replace(/\D/g, "")}` : phone.replace(/\D/g, "");

  /* Cash flow: last 6 months billed vs collected. */
  const cashMonths = useMemo(() => {
    const out: { mk: string; label: string; billed: number; collected: number }[] = [];
    const base = new Date(`${today.slice(0, 7)}-02T00:00:00`);
    for (let i = 5; i >= 0; i--) {
      const d = new Date(base.getFullYear(), base.getMonth() - i, 2);
      const mk = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
      out.push({ mk, label: d.toLocaleDateString("en-IN", { month: "short" }),
        billed: sum(live(invoices).filter((r) => text(r.date).slice(0, 7) === mk), (r) => totalsOf(r).total),
        collected: sum(receipts.filter((r) => text(r.date).slice(0, 7) === mk), (r) => num(r.amount)) });
    }
    return out;
  }, [invoices, receipts, today]);
  const cashMax = Math.max(1, ...cashMonths.flatMap((m) => [m.billed, m.collected]));
  const cashPts = (key: "billed" | "collected") => cashMonths.map((m, i) => `${(i / 5) * 100},${92 - (m[key] / cashMax) * 84}`).join(" ");

  const exportCsv = () => {
    const csv = ["Date,Entry,Category,Item,Quantity,Rate,Credit,Debit,Balance,Status",
      ...sortedVisible.map((e) => [e.date, `${e.title} (${e.sub})`, e.category, e.item, e.qty, Math.round(e.rate), e.credit, e.debit, e.balance, e.status]
        .map((v) => `"${String(v).replace(/"/g, '""')}"`).join(","))].join("\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
    a.download = `${name.replace(/\s+/g, "-").toLowerCase()}-ledger.csv`; a.click(); URL.revokeObjectURL(a.href);
  };

  const logicStrip: { key: string; label: string; value: string }[] = [
    { key: "opening", label: "Opening / carried forward", value: money(carried) },
    { key: "billwise", label: "Bill-wise payment (oldest first)", value: `${receipts.length} receipts` },
    { key: "overdue", label: "Overdue", value: overdueAllocs.length ? `${overdueAllocs.length} bills · ${money(sum(overdueAllocs as unknown as Row[], (r) => num((r as unknown as BillAlloc).pending)))}` : "Nil" },
    { key: "cancelled", label: "Cancelled (not counted)", value: cancelled.length ? `${cancelled.length} · ${money(sum(cancelled, (r) => totalsOf(r).total))}` : "Nil" },
    { key: "advance", label: "Advance (Cr)", value: advance > 0 ? money(advance) : "Nil" },
  ];

  const cell = (e: (typeof pageRows)[number], key: ColKey) => {
    switch (key) {
      case "date": return <span className="ag-il-date"><b>{date(e.date)}</b><small>{ledgerPostingTime(e.row)!=null?stampText(new Date(ledgerPostingTime(e.row)!).toISOString()).split(", ").slice(-1)[0]:new Date(`${e.date}T00:00:00`).toLocaleDateString("en-IN", { weekday: "short" })}</small></span>;
      case "entry": return <span className="ag-il-entry"><i className={`ag-il-dot ag-il-dot-${e.kind}`}>{e.kind === "bill" ? "🧾" : e.kind === "payment" ? "₹" : e.kind === "return" ? "↩" : "•"}</i><span><b>{e.title}</b><small>{e.sub}</small></span></span>;
      case "category": return <span className={`ag-il-cat ag-il-cat-${e.kind}`}>{e.category}</span>;
      case "item": return e.kind === "bill" && e.row ? (
        <button type="button" className="ag-il-itempill" onClick={(ev) => { ev.stopPropagation(); setExpanded(expanded === e.id ? "" : e.id); }}>
          {linesOf(e.row).length} items {expanded === e.id ? "▾" : "▸"}</button>) : <span className="ag-il-item">{e.item}</span>;
      case "qty": return e.qty;
      case "rate": return e.rate ? money(Math.round(e.rate)) : "—";
      case "credit": return e.credit ? money(e.credit) : "—";
      case "debit": return e.debit ? money(e.debit) : "—";
      case "balance": return money(e.balance);
      case "status": return <span className={`ag-il-status ag-il-status-${e.statusTone}`}>● {e.status}{e.overdueDays ? ` ${e.overdueDays}d` : ""}</span>;
      case "season": return seasonLabel(e.date);
    }
  };

  const expandRow = (e: (typeof pageRows)[number]) => {
    if (e.kind === "bill" && e.row) {
      const lines = linesOf(e.row); const a = allocById.get(e.row.id);
      return (
        <div className="ag-il-expand">
          <table className="ag-il-items">
            <thead><tr><th>#</th><th>Item</th><th>Batch</th><th className="ag-r">Qty</th><th className="ag-r">Rate</th><th className="ag-r">GST</th><th className="ag-r">Amount</th></tr></thead>
            <tbody>{lines.map((l, i) => (
              <tr key={i}><td>{i + 1}</td><td><b>{l.product}</b></td><td>{text(l.batch) || "—"}</td>
                <td className="ag-r">{num(l.qty)}{l.unit ? ` ${l.unit}` : ""}</td>
                <td className="ag-r">{money(Math.round(num(l.rate) * (1 + num(l.gst) / 100)))}</td>
                <td className="ag-r">{num(l.gst)}%</td>
                <td className="ag-r"><b>{money(Math.round(lineTaxable(l) + lineTax(l)))}</b></td></tr>))}
            </tbody>
          </table>
          <p className="ag-il-expand-foot">
            Items total {money(sum(lines as unknown as Row[], (r) => { const l = r as unknown as (typeof lines)[number]; return Math.round(lineTaxable(l) + lineTax(l)); }))}
            {num(e.row.discount) > 0 ? ` · Discount −${money(e.row.discount)}` : ""} · Bill total <b>{money(totalsOf(e.row).total)}</b>
            {a ? <> · Paid (oldest first) {money(a.allocated)} · Balance due <b>{money(a.pending)}</b>{a.dueDate ? ` · Due date ${date(a.dueDate)}` : a.pending>0?" · Credit terms unknown":""}</> : null}
            {e.cancelled ? " · Cancelled — zero effect on due" : ""}
          </p>
        </div>);
    }
    if (e.kind === "payment" && e.row) {
      const split = receiptSplit.get(e.row.id) ?? [];
      return (
        <div className="ag-il-expand"><p className="ag-il-expand-head">Recorded receipt allocation:</p>
          <ul className="ag-il-split">{split.map((s, i) => <li key={i}><span>{s.no}</span><b>{money(s.amount)}</b></li>)}
            {split.length === 0 && <li><span>On account · historical allocation not recorded</span><b>{money(e.credit)}</b></li>}</ul>
        </div>);
    }
    return null;
  };

  return (
    <section className="ag-il">
      <header className="ag-il-head">
        <div>
          <button type="button" className="ag-link ag-il-back" onClick={onBack}><ArrowLeft size={14} /> Farmers Ledger</button>
          <h1>Ledger</h1>
          <p>Home / Ledger / {season === "All seasons" ? "All seasons" : seasonLabel(seasonStart)}</p>
        </div>
        <label className="ag-il-search"><Search size={15} /><input value={query} onChange={(ev) => { setQuery(ev.target.value); setPage(1); }} placeholder="Search entry, crop, party or bill no..." /></label>
        <span className="ag-il-head-actions">
          <button type="button" className="ag-btn ag-btn-soft ag-il-btn" onClick={exportCsv}><Download size={15} /> Export</button>
          <button type="button" className="ag-btn ag-il-newentry" onClick={() => go("new-sale", false, { customer: name })}><Plus size={15} /> New Entry</button>
          <button type="button" className="ag-il-iconbtn" title="Notifications" onClick={() => go("dues")}><Bell size={16} />{overdueAllocs.length > 0 && <i>{overdueAllocs.length}</i>}</button>
        </span>
      </header>

      <div className="ag-il-top">
        <section className="ag-il-summary">
          <div className="ag-il-farmer">
            <small>Farmer</small>
            <div className="ag-il-farmer-row">
              {customer.photo ? <img src={text(customer.photo)} alt="" /> : <span className="ag-il-avatar">{initialsOf(name)}</span>}
              <span><b>{name}</b><em>{text(customer.type) || "Farmer"}</em>
                <small>{[text(customer.village), text(customer.mandal), text(customer.district)].map(text).filter(Boolean).join(", ") || "Village not added"}
                  {num(customer.landAcres) ? ` · Farm: ${num(customer.landAcres)} acres` : ""}</small>
                <small>{text(customer.crops) ? `• ${text(customer.crops)}` : ""}{phone ? ` · ${text(customer.phone)}` : ""}</small></span>
            </div>
          </div>
          <div className="ag-il-money"><small>↗ Total Credit</small><b>{money(totalCredit)}</b><span>Payments received</span></div>
          <div className="ag-il-money"><small>↘ Total Debit</small><b>{money(totalDebit)}</b><span>Bills + cash lent</span></div>
          <div className="ag-il-money"><small>🍃 Net Balance</small><b>{money(Math.abs(balance))} <em>{balance < 0 ? "Cr" : "Dr"}</em></b>
            <span>{balance > 0 ? `Outstanding ${money(balance)}` : balance < 0 ? `Advance ${money(-balance)}` : "Fully settled"}</span></div>
          <div className="ag-il-actions">
            <button type="button" className="ag-il-collect" disabled={customer.sourceImport===true} onClick={() => setCollectOpen(true)}><HandCoins size={15} /> Collect payment</button>
            {customer.sourceImport!==true && waPhone && <a className="ag-il-act" target="_blank" rel="noreferrer" href={`https://wa.me/${waPhone}?text=${encodeURIComponent(`Namaste ${name}, your balance due is ${money(Math.max(0, balance))}. Please pay when possible.`)}`}><WhatsAppIcon size={15} /> WhatsApp</a>}
            {customer.sourceImport!==true && phone && <a className="ag-il-act" href={`tel:${phone}`}><Phone size={14} /> Call</a>}
            <button type="button" className="ag-il-act" disabled={customer.sourceImport===true} onClick={() => ui.print(statementDoc(store, "customer", name))}><Printer size={14} /> Statement</button>
            <button type="button" className="ag-il-act ag-il-printall" onClick={() => setPrintOpen(true)}><Printer size={14} /> Print all bills</button>
            <button type="button" className="ag-il-act" disabled={!!postingIssue} title={postingIssue??"Lend cash"} onClick={() => {if(postingIssue){notify(postingIssue);return;}go("cash-advances", true, { customer: name });}}><Banknote size={14} /> Lend cash</button>
            <button type="button" className="ag-il-act" disabled={!!postingIssue} title={postingIssue??"Settle season"} onClick={() => {if(postingIssue){notify(postingIssue);return;}go("season", false, { customer: name });}}><Sprout size={14} /> Settle season</button>
            <button type="button" className="ag-il-act" onClick={onEdit}><Pencil size={14} /> Edit</button>
          </div>
        </section>
        <section className="ag-il-cashflow">
          <header><b>Cash Flow</b><small>Last 6 months</small><span>6M</span></header>
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" role="img" aria-label="Cash flow last 6 months">
            <polygon points={`0,100 ${cashPts("collected")} 100,100`} className="ag-il-cash-area" />
            <polyline points={cashPts("collected")} className="ag-il-cash-line" />
            <polyline points={cashPts("billed")} className="ag-il-cash-line2" />
          </svg>
          <div className="ag-il-cash-labels">{cashMonths.map((m) => <span key={m.mk}>{m.label}</span>)}</div>
          <p><i className="ag-il-legend-credit" /> Credit <i className="ag-il-legend-debit" /> Debit</p>
        </section>
      </div>

      <div className="ag-il-cards">
        <div className="ag-il-card"><span className="ag-il-card-ic">₹</span><span><small>This Month ({new Date(`${monthKey}-02T00:00:00`).toLocaleDateString("en-IN", { month: "short" })})</small><b>{money(thisMonthBilled)}</b><em>{money(thisMonthPaid)} collected</em></span></div>
        <div className="ag-il-card"><span className="ag-il-card-ic"><Landmark size={17} /></span><span><small>Pending Receivable</small><b>{money(Math.max(0, balance))}</b><em>{pendingBills.length} bills pending{overdueAllocs.length ? ` · ${overdueAllocs.length} overdue` : ""}</em></span></div>
        <div className="ag-il-card"><span className="ag-il-card-ic"><Tractor size={17} /></span><span><small>Credit Available</small><b>{limit > 0 ? money(creditAvailable) : "Cash only"}</b><em>{limit > 0 ? `of ${money(limit)} limit · ${customer.creditDays==null||text(customer.creditDays).trim()===""?"terms not recorded":creditDays+" days"}` : "No credit limit"}</em></span></div>
        <div className="ag-il-card"><span className="ag-il-card-ic"><Scale size={17} /></span><span><small>Running Balance</small><b>{money(Math.abs(balance))} {balance < 0 ? "Cr" : "Dr"}</b><em>Updated today ●</em></span></div>
      </div>

      <div className="ag-il-logicstrip" aria-label="Ledger logics">
        {logicStrip.map((chip) => (
          <button key={chip.key} type="button" className={logicFilter === chip.key ? "ag-il-logic-on" : ""}
            onClick={() => { setLogicFilter(logicFilter === chip.key ? "" : chip.key); setPage(1); }}>
            <small>{chip.label}</small><b>{chip.value}</b>
          </button>))}
      </div>

      <section className="ag-il-gridwrap">
        <div className="ag-il-toolbar">
          <span className="ag-il-tabs">
            {([["all", `Ledger (${entries.length})`], ["bills", `Bills (${invoices.length})`], ["details", "Details & Due"]] as const).map(([key, label]) => (
              <button key={key} type="button" className={tab === key ? "ag-il-tab-on" : ""} onClick={() => { setTab(key); setEntryType("all");setLogicFilter("");setPage(1); }}>{label}</button>))}
          </span>
          {tab==="all"&&<select aria-label="Entry type" value={entryType} onChange={e=>{setEntryType(e.target.value);setPage(1);}}>{[["all","All Entries"],["bill","Bills"],["payment","Payments"],["return","Returns"],["cash","Cash lent"],["settlement","Settlements"]].map(([v,l])=><option key={v} value={v}>{l}</option>)}</select>}
          <label className="ag-il-season"><CalendarDays size={14} />
            <select aria-label="Season" value={season} onChange={(ev) => { setSeason(ev.target.value); setPage(1); }}>
              <option value={presentSeason()}>Season: {seasonLabel(today)} (present)</option>
              {seasons.filter((s) => s !== presentSeason()).map((s) => <option key={s} value={s}>Season: {s.replace("-", "–")}</option>)}
              <option value="All seasons">All Seasons</option>
            </select>
          </label>
          <span className="ag-grow" />
          {tab === "bills" && <button type="button" className="ag-il-act ag-il-printall" onClick={() => setPrintOpen(true)}><Printer size={14} /> Print all bills</button>}
          <span className="ag-il-colswrap">
            <button type="button" className="ag-il-act" onClick={() => setColsOpen((v) => !v)}><Settings2 size={14} /> Columns {cols.length}/{COLUMNS.length}</button>
            {colsOpen && (
              <span className="ag-il-colsmenu">
                {COLUMNS.map((col) => (
                  <label key={col.key}><input type="checkbox" checked={cols.includes(col.key)}
                    onChange={(ev) => saveCols(ev.target.checked ? COLUMNS.map((c) => c.key).filter((k) => cols.includes(k) || k === col.key) : cols.filter((k) => k !== col.key))} /> {col.label}</label>))}
                <button type="button" onClick={() => saveCols(DEFAULT_COLS)}>Reset columns</button>
              </span>)}
          </span>
        </div>

        {tab==="details"?<div className="ag-fl-details-panel">
          <article><h3>Due ageing</h3><div className="ag-fl-receipt-kpis">{[[0,30],[31,60],[61,90],[91,99999]].map(([f,t])=><span key={f}><small>{t===99999?"90+ days":`${f}–${t} days`}</small><b>{money(allocs.filter(a=>{const age=Math.max(0,-daysUntil(a.bill.date,today));return age>=f&&age<=t;}).reduce((v,a)=>v+a.pending,0))}</b></span>)}</div><p>Invoice due {money(allocs.reduce((v,a)=>v+a.pending,0))} · Account due {money(Math.max(0,balance))} · Account credit {money(advance)}</p><p>Cash lent (historical) {money(sum(lent,r=>num(r.amount)))} · Cancelled bills {cancelled.length} · Opening/carry-forward {money(opening)}</p></article>
          <article><h3>Season history</h3>{seasons.map(s=>{const aa=allocs.filter(a=>seasonOf(a.bill.date as string)===s);const billed=aa.reduce((v,a)=>v+a.total,0);const paid=aa.reduce((v,a)=>v+a.allocated,0);return <button className="ag-fl-season-detail" key={s} onClick={()=>{setSeason(s);setTab("all");setEntryType("all");setPage(1);}}><b>{s}</b><span>Net billed {money(billed)}</span><span>Settled {money(paid)}</span><span>{billed?Math.round(100*paid/billed):0}%</span></button>})}</article>
          <article><h3>Farmer details <button className="ag-link" onClick={onEdit}>Edit</button></h3><dl>{[["Name",customer.name],["Mobile",customer.phone],["Village",customer.village],["Mandal",customer.mandal],["District",customer.district],["State",customer.state],["Crops",customer.crops],["Land",customer.acres??customer.land],["GSTIN",customer.gstin],["Credit days",customer.creditDays],["Credit limit",money(limit)],["Aadhaar",customer.aadhaar?maskAadhaar(customer.aadhaar):"Not added"]].map(([l,v])=><div key={String(l)}><dt>{String(l)}</dt><dd>{text(v)||"—"}</dd></div>)}</dl></article>
        </div>:<>
        <div className="ag-il-gridscroll">
          <table className="ag-il-grid">
            <thead><tr>
              <th className="ag-il-check"><input type="checkbox" aria-label="Select all" checked={pageRows.length > 0 && pageRows.every((e) => checked.includes(e.id))}
                onChange={(ev) => setChecked(ev.target.checked ? [...new Set([...checked, ...pageRows.map((e) => e.id)])] : checked.filter((id) => !pageRows.some((e) => e.id === id)))} /></th>
              {cols.map((key) => { const col = COLUMNS.find((c) => c.key === key)!; return (
                <th key={key} style={{ width: widths[key] ?? col.width }} className={col.right ? "ag-r" : ""}
                  draggable onDragStart={(ev) => ev.dataTransfer.setData("text/plain", key)}
                  onDragOver={(ev) => ev.preventDefault()}
                  onDrop={(ev) => { const from = ev.dataTransfer.getData("text/plain") as ColKey; if (!from || from === key) return; const next = cols.filter((k) => k !== from); next.splice(next.indexOf(key), 0, from); saveCols(next); }}>
                  <button type="button" className="ag-il-th" onClick={() => setSort({ key, dir: sort.key === key ? (sort.dir === 1 ? -1 : 1) : 1 })}>
                    {col.label} {sort.key === key ? (sort.dir === 1 ? "↑" : "↓") : "↕"}</button>
                  <span className="ag-il-resize" aria-hidden="true" onPointerDown={(ev) => {
                    ev.preventDefault(); const startX = ev.clientX; const startW = widths[key] ?? col.width;
                    const move = (mv: PointerEvent) => setWidths((w) => ({ ...w, [key]: Math.max(56, startW + mv.clientX - startX) }));
                    const up = () => { window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); };
                    window.addEventListener("pointermove", move); window.addEventListener("pointerup", up);
                  }} />
                </th>); })}
              <th className="ag-il-rowmenu-h">⋯</th>
            </tr></thead>
            <tbody>
              <tr className="ag-il-opening">
                <td /><td colSpan={Math.max(1, cols.length - 2)}><b>Opening / Carried forward</b> <small>{season === "All seasons" ? "when the account was added" : `balance before ${season.replace("-", "–")}`}</small></td>
                <td className="ag-r"><b>{money(carried)}</b></td><td />
              </tr>
              {pageRows.map((e) => (
                <Fragment key={e.id}>
                  <tr key={e.id} className={`${e.cancelled ? "ag-il-cancelled" : ""} ${expanded === e.id ? "ag-il-row-open" : ""}`}
                    onClick={() => setExpanded(expanded === e.id ? "" : e.id)}>
                    <td className="ag-il-check" onClick={(ev) => ev.stopPropagation()}>
                      <input type="checkbox" aria-label={`Select ${e.title}`} checked={checked.includes(e.id)}
                        onChange={(ev) => setChecked(ev.target.checked ? [...checked, e.id] : checked.filter((id) => id !== e.id))} /></td>
                    {cols.map((key) => <td key={key} className={COLUMNS.find((c) => c.key === key)?.right ? "ag-r ag-num" : ""}>{cell(e, key)}</td>)}
                    <td className="ag-il-rowmenu" onClick={(ev) => ev.stopPropagation()}>
                      <span className="ag-il-menuwrap">
                        <button type="button" aria-label="Row actions" onClick={() => setExpanded(expanded === `menu-${e.id}` ? "" : `menu-${e.id}`)}><Ellipsis size={16} /></button>
                        {expanded === `menu-${e.id}` && (
                          <span className="ag-il-menu">
                            <button type="button" onClick={() => setExpanded(e.id)}>View items</button>
                            {e.kind === "bill" && e.row && e.row.sourceImport!==true && <button type="button" onClick={() => { const doc = buildDoc("sales-invoices", e.row!, store); if (doc) ui.print(doc); }}>Print bill</button>}
                            <button type="button" disabled={customer.sourceImport===true} onClick={() => setCollectOpen(true)}>Collect</button>
                            {e.kind==="payment"&&e.row&&!e.cancelled&&<button type="button" onClick={()=>{const r=e.row!;const error=receiptReversalProblem(store,r);if(error){notify(error);return;}ui.confirm({title:`Reverse receipt ${text(r.no)}?`,body:"Restore the original bill allocations and account balance; retain the receipt in history. No cash refund is posted.",action:"Reverse receipt",danger:true,onConfirm:()=>{api.remove("receipts",r.id);setExpanded("");notify("Receipt reversed");}});}}>Reverse receipt</button>}
                            {customer.sourceImport!==true && waPhone && <a target="_blank" rel="noreferrer" href={`https://wa.me/${waPhone}?text=${encodeURIComponent(`Namaste ${name}, ${e.sub} — balance due ${money(Math.max(0, balance))}.`)}`}>WhatsApp</a>}
                          </span>)}
                      </span>
                    </td>
                  </tr>
                  {expanded === e.id && (
                    <tr key={`${e.id}-x`} className="ag-il-expandrow"><td /><td colSpan={cols.length + 1}>{expandRow(e) ?? <p className="ag-il-expand-foot">{e.sub} · {e.status}</p>}</td></tr>)}
                </Fragment>
              ))}
              {pageRows.length === 0 && <tr><td colSpan={cols.length + 2}><Empty title={season === "All seasons" ? "No entries yet" : `No entries in ${season.replace("-", "–")}`}>Bills and payments appear here as you save them.</Empty></td></tr>}
            </tbody>
          </table>
        </div>
        <footer className="ag-il-gridfoot">
          <span>Showing {sortedVisible.length === 0 ? 0 : (safePage - 1) * perPage + 1} to {Math.min(sortedVisible.length, safePage * perPage)} of {sortedVisible.length} entries</span>
          <label><select aria-label="Rows per page" value={perPage} onChange={(ev) => { setPerPage(Number(ev.target.value)); setPage(1); }}>
            {[10, 20, 50].map((n) => <option key={n} value={n}>{n} / page</option>)}</select></label>
          <span className="ag-il-pagetotals">
            <span><small>Page Credit</small><b>{money(pageCredit)}</b></span>
            <span><small>Page Debit</small><b>{money(pageDebit)}</b></span>
            <span><small>Net due added</small><b>{money(pageDebit - pageCredit)}</b></span>
          </span>
          <span className="ag-il-pager">
            <button type="button" aria-label="Previous page" disabled={safePage <= 1} onClick={() => setPage(safePage - 1)}><ChevronLeft size={15} /></button>
            {Array.from({ length: pageCount }, (_, i) => i + 1).filter((p) => p === 1 || p === pageCount || Math.abs(p - safePage) <= 1).map((p, i, arr) => (
              <span key={p}>{i > 0 && arr[i - 1] < p - 1 ? <em>…</em> : null}
                <button type="button" className={p === safePage ? "ag-il-page-on" : ""} onClick={() => setPage(p)}>{p}</button></span>))}
            <button type="button" aria-label="Next page" disabled={safePage >= pageCount} onClick={() => setPage(safePage + 1)}><ChevronRight size={15} /></button>
          </span>
        </footer>
        </>}
      </section>

      {collectOpen && (
        <CollectModal {...props} customer={customer} balance={balance}
          onClose={() => setCollectOpen(false)} />
      )}
      {printOpen && (
        <PrintAllBillsModal {...props} customer={customer} allocs={allocs} cancelled={cancelled} receipts={receipts}
          receiptSplit={receiptSplit} opening={opening} cashLent={sum(lent, (r) => num(r.amount))} balance={balance} onClose={() => setPrintOpen(false)} />
      )}
      <p className="ag-il-foot-note"><MapPin size={12} /> {text(customer.village) || "—"} · Last updated {date(today)} · Sample data on the public URL is browser-local and not synced.</p>
    </section>
  );
}

export function CollectModal(props: ScreenProps & { customer: Row; balance: number; onClose: () => void }) {
  const { api, notify, customer, balance, onClose } = props;
  const [amount,setAmount]=useState(String(Math.max(0,balance)||""));
  const [mode,setMode]=useState("Cash");
  const [receiptDate,setReceiptDate]=useState(todayIso());
  const [note,setNote]=useState("");
  const [reference,setReference]=useState("");
  const [saved,setSaved]=useState(false);
  const [shareSummary,setShareSummary]=useState({amount:0,after:0});
  const value=Number(amount),valid=Number.isFinite(value)&&value>0&&Math.abs(value*100-Math.round(value*100))<0.00001&&receiptDate<=todayIso()&&!!receiptDate;
  const bills=(api.store["sales-invoices"]??[]).filter(r=>r.customer===customer.name);
  const plan=collectionPlan(bills,balance,valid?value:0);
  const summary=ledgerBillTotalsForCollect(bills);
  const phone=text(customer.phone).replace(/\D/g,"");
  const save=(whatsapp:boolean)=>{
    if(!valid||saved)return;
    const issue=farmerPostingProblem(api.store,customer.name,text(customer.firmId)||api.firmId||"main");if(issue){notify(issue);return;}
    setSaved(true);
    setShareSummary({amount:value,after:plan.after});
    const ledgerAllocation=[...plan.split.map(p=>({no:p.no,amount:p.amount})),...(plan.other>0?[{no:"Opening / other due",amount:plan.other}]:[]),...(plan.advance>0?[{no:"Advance (Cr)",amount:plan.advance}]:[])];
    api.create("receipts",{id:uid(),no:nextNumber([...(api.store.receipts??[]),...(api.store["receipt-reversals"]??[])],"no","RC"),date:receiptDate,customer:customer.name,amount:value,mode,reference,againstInvoice:"",ledgerAllocation,notes:note||"Oldest outstanding bills first"});
    notify(`Collected ${money(value)} · ${plan.after>=0?`${money(plan.after)} due`:`${money(-plan.after)} account credit`}`);
    if(whatsapp){setShare(true);}else onClose();
  };
  const [share,setShare]=useState(false);
  return <Modal title={`Collect payment — ${text(customer.name)}`} onClose={onClose}>
    <div className="ag-il-form ag-fl-collectform">
    {share?<><div className="ag-il-preview"><b>Receipt saved</b><p>Received {money(shareSummary.amount)} · {mode}</p><p>Remaining balance {money(Math.max(0,shareSummary.after))}</p></div><a className="ag-btn ag-il-newentry" target="_blank" rel="noreferrer" href={`https://wa.me/${phone.length===10?"91"+phone:phone}?text=${encodeURIComponent(`Namaste ${customer.name}, payment of ${money(shareSummary.amount)} received. Balance due ${money(Math.max(0,shareSummary.after))}.`)}`}>Open WhatsApp draft</a><button className="ag-btn" onClick={onClose}>Done</button></>:<>
      <div className="ag-fl-receipt-kpis"><span><small>Farmer</small><b>{text(customer.name)}</b></span><span><small>Net billed</small><b>{money(summary.billed)}</b></span><span><small>Bill settled</small><b>{money(summary.settled)}</b></span><span><small>Account due</small><b>{money(Math.max(0,balance))}</b></span></div>
      <label><span>Amount received (₹) <strong className="ag-fl-required">*</strong></span><input inputMode="decimal" value={amount} onChange={e=>setAmount(e.target.value.replace(/[^0-9.]/g,""))}/></label>
      <div className="ag-fl-quickpay">{[["Full",Math.max(0,balance)],["Half",roundMoney(Math.max(0,balance)/2)],["₹1k",1000],["₹5k",5000],["₹10k",10000],["Full + ₹5k",Math.max(0,balance)+5000]].map(([label,n])=><button type="button" key={label} className={value===n?"ag-fl-chip-on":""} onClick={()=>setAmount(String(n))}>{label}</button>)}</div>
      <div className="ag-il-formgrid"><label><span>Receipt date *</span><MuseDatePicker label="Receipt date" value={receiptDate} onChange={setReceiptDate}/></label><label><span>Payment mode *</span><MuseSelect label="Payment mode" value={mode} options={["Cash","UPI","Card","Bank transfer","Cheque"]} onChange={setMode}/></label></div>
      <label><span>Reference / transaction ID</span><input value={reference} onChange={e=>setReference(e.target.value)}/></label>
      <label><span>Note</span><input value={note} onChange={e=>setNote(e.target.value)}/></label>
      <div className="ag-il-preview"><b>Bill-wise allocation · oldest outstanding first</b><ul>{plan.split.map(p=><li key={p.id}><span>{p.no}</span><b>{money(p.amount)}</b><small>{p.pendingAfter>0?`${money(p.pendingAfter)} still due`:"Settled"}</small></li>)}{plan.other>0&&<li><span>Opening / other due</span><b>{money(plan.other)}</b></li>}{plan.advance>0&&<li><span>Advance (account credit)</span><b>{money(plan.advance)}</b></li>}<li><span>Account after receipt</span><b>{money(Math.abs(plan.after))} {plan.after<0?"Cr":"Dr"}</b></li></ul></div>
      <footer className="ag-il-formfoot"><button className="ag-btn ag-btn-cancel" onClick={onClose}>Cancel</button><button className="ag-btn" disabled={!valid||saved||phone.length<10} onClick={()=>save(true)}><WhatsAppIcon/> Collect &amp; WhatsApp</button><button className="ag-btn ag-il-newentry" disabled={!valid||saved} onClick={()=>save(false)}><Check size={15}/> Save receipt</button></footer>
    </>}
    </div>
  </Modal>;
}
function ledgerBillTotalsForCollect(bills:Row[]){return bills.reduce((a,r)=>{const t=ledgerBill(r);return {billed:a.billed+t.billed,settled:a.settled+t.settled};},{billed:0,settled:0});}

function PrintAllBillsModal(props: ScreenProps & { customer: Row; allocs: BillAlloc[]; cancelled:Row[]; receipts: Row[]; receiptSplit: Map<string, { no: string; amount: number }[]>; opening: number; cashLent: number; balance: number; onClose: () => void }) {
  const { ui, customer, allocs, cancelled, receipts, receiptSplit, opening, cashLent, balance, onClose } = props;
  const [opts, setOpts] = useState<PrintOpts>(() => {
    try { const saved = JSON.parse(window.localStorage.getItem(PRINT_KEY) ?? "null") as PrintOpts | null; return saved ? { ...defaultPrintOpts(), ...saved, interestOn:false } : defaultPrintOpts(); } catch { return defaultPrintOpts(); }
  });
  const set = (patch: Partial<PrintOpts>) => setOpts((o) => { const next = { ...o, ...patch }; try { window.localStorage.setItem(PRINT_KEY, JSON.stringify(next)); } catch { /* ignore */ } return next; });
  const rate = opts.rate === "custom" ? num(opts.customRate) : num(opts.rate);
  const months = Math.max(0, num(opts.months));
  const interestOf = (a: BillAlloc): number => {
    if (!opts.interestOn || a.pending <= 0) return 0;
    if (opts.method === "bag") return Math.round(a.pendingBags * Math.max(0,num(opts.perBag)) * months);
    if (opts.method === "date") {
      const days = a.dueDate?Math.max(0, daysUntil(opts.tillDate, a.dueDate)):0;
      return Math.round(a.pending * (Math.max(0,rate) / 100) * (days / 30));
    }
    return Math.round(a.pending * (Math.max(0,rate) / 100) * months);
  };
  const bills = allocs.filter((a) => opts.season === "All seasons" || seasonOf(text(a.bill.date)) === opts.season)
    .filter((a) => opts.scope === "all" || (opts.scope === "pending" ? a.pending > 0 : a.pending <= 0));
  const totalBilled = sum(bills as unknown as Row[], (r) => num((r as unknown as BillAlloc).total));
  const totalPaid = sum(bills as unknown as Row[], (r) => num((r as unknown as BillAlloc).allocated));
  const totalPending = sum(bills as unknown as Row[], (r) => num((r as unknown as BillAlloc).pending));
  const scopedBillNos=new Set(bills.map(a=>text(a.bill.no)));
  const printReceipts=receipts.filter(r=>opts.season==="All seasons"&&opts.scope==="all" || (receiptSplit.get(r.id)??[]).some(p=>scopedBillNos.has(p.no)));
  const totalInterest = bills.reduce((s, a) => s + interestOf(a), 0);
  const accountAdjustment=printAccountAdjustment(balance,allocs.reduce((v,a)=>v+a.pending,0),opts.season==="All seasons",opts.scope);
  const openingDue=accountAdjustment;
  const cashDue=0;
  const payable=Math.max(0,roundMoney(totalPending+accountAdjustment+totalInterest));
  const itemRows = bills.reduce((s, a) => s + (opts.itemWise ? linesOf(a.bill).length : 0) + 1, 0) + (opts.payments ? printReceipts.length + 1 : 0);
  const pages = Math.max(1, Math.ceil(itemRows / 34));

  const print = () => {
    const rows: string[][] = [];
    if (openingDue !== 0) rows.push(["", "Net non-bill account balance / credit", "", "", money(openingDue), "", money(openingDue)]);
    if (cashDue > 0) rows.push(["", "Cash lent (in ledger balance, not in bills)", "", "", money(cashDue), "", money(cashDue)]);
    bills.forEach((a) => {
      const status = a.pending <= 0 ? "PAID" : a.allocated > 0 ? "PART PAID" : "PENDING";
      rows.push([date(a.bill.date), `Bill ${text(a.bill.no)} — ${status}`, "", "", money(a.total), money(a.allocated), money(a.pending)]);
      if (opts.itemWise) linesOf(a.bill).forEach((l, i) => rows.push(["", `  ${i + 1}. ${l.product}${l.batch ? ` (${l.batch})` : ""}`, `${num(l.qty)}${l.unit ? ` ${l.unit}` : " bags"}`, money(Math.round(num(l.rate) * (1 + num(l.gst) / 100))), money(Math.round(lineTaxable(l) + lineTax(l))), "", ""]));
      if (interestOf(a) > 0) rows.push(["", `  Interest on pending ${money(a.pending)}${opts.method === "bag" ? ` · ${a.pendingBags} pending bags × ${money(num(opts.perBag))} × ${months} months` : ` · ₹${rate} per ₹100/month${opts.method === "date" ? ` till ${date(opts.tillDate)}` : ` × ${months} months`}`}`, "", "", "", "", money(interestOf(a))]);
    });
    if(opts.showCancelled&&opts.scope==="all")cancelled.filter(r=>opts.season==="All seasons"||seasonOf(text(r.date))===opts.season).forEach(r=>rows.push([date(r.date),`CANCELLED · ${text(r.no)} (not counted)`,"","","","",""]));
    if (opts.payments) {
      rows.push(["", "Payments received (recorded allocations)", "", "", "", "", ""]);
      printReceipts.slice().sort((x, y) => text(x.date).localeCompare(text(y.date))).forEach((r) => {
        const split = (receiptSplit.get(r.id) ?? []).map((s) => `${s.no} ${money(s.amount)}`).join(", ");
        rows.push([date(r.date), `Receipt ${text(r.no)} · ${text(r.mode)}${split ? ` → ${split}` : ""}`, "", "", "", money(r.amount), ""]);
      });
    }
    const doc: PrintDoc = {
      title: "All bills — farmer ledger",
      date: todayIso(),
      partyLabel: "Farmer",
      partyName: text(customer.name),
      partyLines: [[customer.village, customer.mandal, customer.district].map(text).filter(Boolean).join(", "), customer.phone ? `Phone ${text(customer.phone)}` : ""].filter(Boolean),
      meta: [["Season", opts.season === "All seasons" ? "All seasons" : opts.season.replace("-", "–")], ["Bills", `${bills.length} (${opts.scope})`], ["Interest", opts.interestOn ? (opts.method === "bag" ? `${money(num(opts.perBag))} per pending bag/month × ${months} months` : `₹${rate} per ₹100 per month${opts.method === "date" ? ` till ${date(opts.tillDate)}` : ` × ${months} months till next crop`}`) : "No interest"]],
      table: {
        head: ["Date", "Bill / Item", "Qty / Bags", "Rate", "Amount", "Paid", "Pending"],
        rows, right: [2, 3, 4, 5, 6],
        foot: ["", "Total", "", "", money(totalBilled), money(totalPaid), money(totalPending)],
      },
      total: payable,
      note: `Summary: Net non-bill account balance/credit ${money(openingDue)} + Net billed ${money(totalBilled)} − Settled ${money(totalPaid)} = Pending ${money(totalPending + openingDue + cashDue)} + Interest ${money(totalInterest)} = Total to pay ${money(payable)}. Ledger balance ${money(balance)}. ${inWords(payable)}.`,
      receiver: "Farmer signature",
    };
    ui.print(doc);
    onClose();
  };

  const seasons = [...new Set([presentSeason(), ...allocs.map((a) => seasonOf(text(a.bill.date)))])].sort().reverse();
  return (
    <Modal title={`Print all bills — ${text(customer.name)}`} onClose={onClose}>
      <div className="ag-il-form ag-il-printform">
        <div className="ag-il-formgrid">
          <label><span>Season</span><select value={opts.season} onChange={(e) => set({ season: e.target.value })}>
            {seasons.map((s) => <option key={s} value={s}>{s.replace("-", "–")}{s === presentSeason() ? " (present)" : ""}</option>)}
            <option value="All seasons">All Seasons</option></select></label>
          <label><span>Bills</span><select value={opts.scope} onChange={(e) => set({ scope: e.target.value })}>
            <option value="all">All bills</option><option value="pending">Only pending</option><option value="paid">Only paid</option></select></label>
          <label className="ag-il-checkline"><input type="checkbox" checked={opts.itemWise} onChange={(e) => set({ itemWise: e.target.checked })} /> Item-wise lines</label>
          <label className="ag-il-checkline"><input type="checkbox" checked={opts.payments} onChange={(e) => set({ payments: e.target.checked })} /> Payments list</label>
          <label className="ag-il-checkline"><input type="checkbox" checked={opts.showCancelled} onChange={e=>set({showCancelled:e.target.checked})}/> Show cancelled (not counted)</label>
        </div>
        <fieldset className="ag-il-interest">
          <legend>Interest on pending amount / bags</legend>
          <label className="ag-il-checkline"><input type="checkbox" checked={opts.interestOn} onChange={(e) => set({ interestOn: e.target.checked })} /> Add interest</label>
          {opts.interestOn && (<>
            <div className="ag-il-formgrid">
              <label><span>Rate (₹ per ₹100 / month)</span><select value={opts.rate} onChange={(e) => set({ rate: e.target.value })}>
                {["1", "1.5", "2", "2.5", "3"].map((r) => <option key={r} value={r}>₹{r}{r === "2" ? " (default)" : ""}</option>)}
                <option value="custom">Custom</option></select></label>
              {opts.rate === "custom" && <label><span>Custom rate</span><input inputMode="decimal" value={opts.customRate} onChange={(e) => set({ customRate: e.target.value.replace(/[^0-9.]/g, "") })} /></label>}
              <label><span>Method</span><select value={opts.method} onChange={(e) => set({ method: e.target.value })}>
                <option value="months">Pending × months till next crop</option>
                <option value="date">Bill / due date to picked date</option>
                <option value="bag">Per pending bag per month</option></select></label>
              {opts.method !== "date" && <label><span>Months</span><select value={opts.months} onChange={(e) => set({ months: e.target.value })}>
                {["1", "2", "3", "4", "5", "6", "9", "12"].map((m) => <option key={m} value={m}>{m} months</option>)}</select></label>}
              {opts.method === "date" && <label><span>Calculate till</span><input type="date" value={opts.tillDate} onChange={(e) => set({ tillDate: e.target.value })} /></label>}
              {opts.method === "bag" && <label><span>₹ per pending bag / month</span><input inputMode="numeric" value={opts.perBag} onChange={(e) => set({ perBag: e.target.value.replace(/[^0-9.]/g, "") })} /></label>}
            </div>
          </>)}
        </fieldset>
        <div className="ag-il-preview">
          <b>{bills.length} bills · about {pages} A4 page{pages > 1 ? "s" : ""}</b>
          <ul>
            <li><span>Total billed ({opts.season}, bills only)</span><b>{money(totalBilled)}</b></li>
            <li><span>Bill settled</span><b>− {money(totalPaid)}</b></li>
            <li><span>Net non-bill balance / credit</span><b>{money(openingDue)}</b></li>{cashDue > 0 && <li><span>Cash lent (not in bills)</span><b>+ {money(cashDue)}</b></li>}<li><span>Pending (carries to next crop)</span><b>{money(totalPending + openingDue + cashDue)}</b></li><li><span>Ledger balance</span><b>{money(balance)}</b></li>
            <li><span>Interest</span><b>+ {money(totalInterest)}</b></li>
            <li><span>Total to pay</span><b>{money(payable)}</b></li>
          </ul>
          <small>Print shows {opts.season} net bills. Non-bill account balance is included only for All seasons. {moneyShort(payable)} · {inWords(payable)}</small>
        </div>
        <footer className="ag-il-formfoot">
          <button type="button" className="ag-btn ag-btn-cancel" onClick={onClose}><X size={15} /> Cancel</button>
          <button type="button" className="ag-btn ag-il-newentry" onClick={print}><Printer size={15} /> Print</button>
        </footer>
      </div>
    </Modal>
  );
}
