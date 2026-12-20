import { ArrowDownRight, ArrowLeft, ArrowUpRight, Banknote, Bell, Building2, CalendarDays, Check, ChevronDown, ChevronLeft, ChevronRight, Download, Ellipsis, Clock3, HandCoins, Landmark, LayoutGrid, List, MapPin, Pencil, Phone, Plus, Printer, Search, Settings, ShoppingCart, CreditCard, ReceiptText, Sprout, Wallet, BookOpen, CheckCircle2, Trophy, Target, Users } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { addDays, date, daysUntil, dueOf, lineTax, lineTaxable, linesOf, live, maskAadhaar, money, moneyShort, num, seasonOf, sum, text, todayIso, totalsOf, uid, whatsappBillText, whatsappLink } from "./format";
import { NewFarmerEntry, RangeCalendar } from "./new-farmer";
import { PAY_MODES, moduleById } from "./modules";
import { buildDoc, statementDoc, statementEntries } from "./print";
import { RecordsScreen } from "./record-screen";
import type { ScreenProps } from "./shell";
import type { Row } from "./types";
import { Empty, Modal, Pill, RowMenu } from "./ui";
import { actionsFor } from "./actions";

interface PageProps extends ScreenProps {
  openNew?: boolean;
  onOpened?: () => void;
}

/* ================================================================== */
/* Sales invoices                                                      */
/* ================================================================== */

const PERIODS = ["Today", "This week", "This month", "Last month", "This year", "All time", "Custom"];

/** First and last day of a named period, as ISO dates. Weeks start on Monday. */
const rangeOf = (period: string, today: string): [string, string] => {
  const [y, m, d] = today.split("-").map(Number);
  const iso = (when: Date) => `${when.getFullYear()}-${String(when.getMonth() + 1).padStart(2, "0")}-${String(when.getDate()).padStart(2, "0")}`;
  switch (period) {
    case "Today":
      return [today, today];
    case "This week": {
      const weekdayIndex = (new Date(y, m - 1, d).getDay() + 6) % 7;
      return [addDays(today, -weekdayIndex), addDays(today, 6 - weekdayIndex)];
    }
    case "This month":
      return [iso(new Date(y, m - 1, 1)), iso(new Date(y, m, 0))];
    case "Last month":
      return [iso(new Date(y, m - 2, 1)), iso(new Date(y, m - 1, 0))];
    case "This year":
      // The Indian financial year runs from 1 April to 31 March.
      return m >= 4 ? [`${y}-04-01`, `${y + 1}-03-31`] : [`${y - 1}-04-01`, `${y}-03-31`];
    default:
      return ["0000-01-01", "9999-12-31"];
  }
};


type InvoiceColumn = "invoice"|"farmer"|"village"|"phone"|"date"|"payment"|"amount"|"paid"|"balance"|"status"|"saleType"|"items"|"gst"|"actions";
const INVOICE_COLUMNS: {key:InvoiceColumn;label:string;right?:boolean}[] = [
 {key:"invoice",label:"Invoice"},{key:"farmer",label:"Farmer"},{key:"village",label:"Village"},{key:"phone",label:"Phone"},
 {key:"date",label:"Date"},{key:"payment",label:"Payment"},{key:"amount",label:"Amount",right:true},{key:"paid",label:"Paid",right:true},
 {key:"balance",label:"Balance",right:true},{key:"status",label:"Status"},{key:"saleType",label:"Sale type"},{key:"items",label:"Items"},
 {key:"gst",label:"GST",right:true},{key:"actions",label:"Actions"}];
const DEFAULT_INVOICE_COLUMNS: InvoiceColumn[] = ["invoice","farmer","village","date","payment","amount","balance","status","actions"];
// Fixed pixel widths: selecting every field in Settings never squeezes or
// re-aligns existing columns — extra fields extend the table and the side
// scrollbar moves across them.
const INVOICE_COLUMN_WIDTHS: Record<InvoiceColumn, number> = {
  invoice:112, farmer:155, village:115, phone:105, date:95, payment:108,
  amount:92, paid:85, balance:98, status:122, saleType:85, items:70, gst:85, actions:175,
};
const INVOICE_COLUMNS_KEY = "agriledger-sales-grid-columns";
const initialsOf = (name:string) => name.split(/\s+/).filter(Boolean).slice(0,2).map(w=>w[0]).join("").toUpperCase() || "?";
const avatarTone = (name:string) => [...name].reduce((a,c)=>a+c.charCodeAt(0),0)%6;
const maskedPhone = (phone:unknown) => { const d=text(phone).replace(/\D/g,""); return d.length>=6 ? `${d.slice(0,6)}xxxx` : text(phone); };
const itemsSummary = (row:Row) => { const lines=linesOf(row); if(!lines.length) return text(row.saleType); const names=lines.slice(0,2).map(l=>l.product.replace(/\s*\(.*\)/,"").split(" ").slice(0,2).join(" ")).join(", "); const qty=lines.reduce((a,l)=>a+num(l.qty),0); return `${names} • Qty ${qty}`; };

/** Original UPI mark: navy italic UPI wordmark + orange/green NPCI arrows. */
export function UpiIcon({ size = 22 }: { size?: number }) {
  return (
    <svg width={size * 1.9} height={size} viewBox="0 0 76 40" role="img" aria-label="UPI" className="ag-upi-icon">
      <text x="2" y="29" fontFamily="Arial, Helvetica, sans-serif" fontSize="24" fontWeight="900" fontStyle="italic" letterSpacing="-1" fill="navy">UPI</text>
      <path d="M48 6 L62 20 L48 34 L54 20 Z" fill="darkorange" />
      <path d="M59 6 L73 20 L59 34 L65 20 Z" fill="green" />
    </svg>
  );
}

/** Original WhatsApp mark: green speech bubble with white handset. */
export function WhatsAppIcon({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" role="img" aria-label="WhatsApp" className="ag-wa-icon">
      <path fill="mediumseagreen" d="M16 2a13.9 13.9 0 0 0-12 21.1L2.6 30l7.1-1.9A14 14 0 1 0 16 2Z"/>
      <path fill="white" d="M23.6 19.4c-.3-.2-1.9-1-2.2-1.1-.3-.1-.5-.2-.7.2-.2.3-.8 1.1-1 1.3-.2.2-.3.2-.6.1a9.6 9.6 0 0 1-4.7-4.1c-.4-.6.3-.6 1-2 .1-.2 0-.4 0-.5l-1-2.4c-.3-.6-.5-.5-.7-.5h-.6c-.2 0-.5.1-.8.4-.3.3-1 1-1 2.5s1.1 2.9 1.2 3.1c.2.2 2.1 3.3 5.2 4.6.7.3 1.3.5 1.7.7.7.2 1.4.2 1.9.1.6-.1 1.9-.8 2.1-1.5.3-.8.3-1.4.2-1.5-.1-.2-.3-.3-.6-.4Z"/>
    </svg>
  );
}

type InvoiceTheme = "A" | "D" | "AD" | "B" | "C";
const INVOICE_THEMES: { value: InvoiceTheme; name: string }[] = [
  { value: "A", name: "Best Table" },
  { value: "D", name: "Split Receipt" },
  { value: "AD", name: "Combination" },
  { value: "B", name: "Farmer First" },
  { value: "C", name: "Timeline" },
];
const INVOICE_THEME_KEY = "agriledger-sales-invoice-theme";

export function SalesInvoices(props: PageProps) {
  const { api, go, ui } = props;
  const [theme, setTheme] = useState<InvoiceTheme>(() => {
    if (typeof window === "undefined") return "A";
    const saved = window.localStorage.getItem(INVOICE_THEME_KEY);
    return INVOICE_THEMES.some((t) => t.value === saved) ? (saved as InvoiceTheme) : "A";
  });
  const [selectedId, setSelectedId] = useState("");
  const [editId, setEditId] = useState("");
  const [query, setQuery] = useState("");
  const [columns, setColumns] = useState<InvoiceColumn[]>(() => {
    if (typeof window === "undefined") return DEFAULT_INVOICE_COLUMNS;
    try { const saved = JSON.parse(window.localStorage.getItem(INVOICE_COLUMNS_KEY) ?? "[]") as string[];
      const valid = saved.filter((c): c is InvoiceColumn => INVOICE_COLUMNS.some(d=>d.key===c));
      return valid.length ? valid : DEFAULT_INVOICE_COLUMNS; } catch { return DEFAULT_INVOICE_COLUMNS; }
  });
  const [gridSettings, setGridSettings] = useState(false);
  const [calendarOpen, setCalendarOpen] = useState(false);
  const [printPreview, setPrintPreview] = useState(false);
  const [modesOpen, setModesOpen] = useState(false);
  const [now, setNow] = useState(() => new Date());
  useEffect(() => { const t = window.setInterval(() => setNow(new Date()), 1000); return () => window.clearInterval(t); }, []);
  const [sort, setSort] = useState<{key:InvoiceColumn;dir:1|-1}>({key:"date",dir:-1});
  const [page, setPage] = useState(1);
  const [perPage, setPerPage] = useState(8);
  const [checked, setChecked] = useState<string[]>([]);
  useEffect(()=>{ window.localStorage.setItem(INVOICE_COLUMNS_KEY, JSON.stringify(columns)); },[columns]);
  useEffect(() => {
    window.localStorage.setItem(INVOICE_THEME_KEY, theme);
  }, [theme]);
  useEffect(() => {
    if (!editId) return;
    const timer = window.setTimeout(() => setEditId(""), 0);
    return () => window.clearTimeout(timer);
  }, [editId]);
  const today = todayIso();
  const [period, setPeriod] = useState("This month");
  const [seasonKey, setSeasonKey] = useState<string | null>(null);
  const [custom, setCustom] = useState<[string, string]>([addDays(today, -30), today]);
  const [payMode, setPayMode] = useState("All");
  const [saleType, setSaleType] = useState("All"); const [status,setStatus]=useState("All");
  useEffect(()=>{ setPage(1); },[query,period,seasonKey,payMode,saleType,status,theme,perPage]);

  // Crop seasons replace FY: Kharif Jun–Oct, Rabi Nov–Mar, Summer Apr–May
  // (same ranges as seasonOf in format.ts). Current season first, then previous.
  const seasonOptions = (() => {
    const y = now.getFullYear();
    const list: { key: string; name: string; from: string; to: string; months: string }[] = [];
    for (let yr = y + 1; yr >= y - 3; yr--) {
      list.push({ key: `rabi-${yr}`, name: `Rabi ${yr}–${String(yr + 1).slice(2)}`, from: `${yr}-11-01`, to: `${yr + 1}-03-31`, months: `Nov ${yr} – Mar ${yr + 1}` });
      list.push({ key: `kharif-${yr}`, name: `Kharif ${yr}`, from: `${yr}-06-01`, to: `${yr}-10-31`, months: `Jun – Oct ${yr}` });
      list.push({ key: `summer-${yr}`, name: `Summer ${yr}`, from: `${yr}-04-01`, to: `${yr}-05-31`, months: `Apr – May ${yr}` });
    }
    return list.filter((o) => o.from <= today).sort((a, b) => b.from.localeCompare(a.from)).slice(0, 9);
  })();
  const currentSeason = seasonOptions[0];
  const selectedSeason = seasonOptions.find((o) => o.key === seasonKey) ?? null;
  const [from, to] = selectedSeason ? [selectedSeason.from, selectedSeason.to] as [string, string] : period === "Custom" ? custom : rangeOf(period, today);
  const filter = useCallback(
    (row: Row) =>
      text(row.date) >= from && text(row.date) <= to && (payMode === "All" || row.payMode === payMode) && (saleType === "All" || row.saleType === saleType) && (status==="All" || row.status===status),
    [from, to, payMode, saleType, status],
  );

  const all = api.store["sales-invoices"] ?? [];
  const rowsBase = all.filter((row)=>text(row.date)>=from && text(row.date)<=to && (payMode==="All"||row.payMode===payMode) && (saleType==="All"||row.saleType===saleType));
  const rows = live(rowsBase.filter((row)=>status==="All"||row.status===status));
  const statusCount = (value:string) => value==="All" ? rowsBase.length : rowsBase.filter((r)=>r.status===value).length;
  const total = sum(rows, (r) => totalsOf(r).total);
  const received = sum(rows, (r) => Math.min(num(r.paid), totalsOf(r).total));
  const balance = sum(rows, dueOf);

  // Compare with the period of the same length just before this one.
  const length = period === "All time" ? 0 : daysUntil(to, from) + 1;
  const before = length
    ? sum(live(all).filter((r) => text(r.date) >= addDays(from, -length) && text(r.date) < from && (payMode === "All" || r.payMode === payMode) && (saleType === "All" || r.saleType === saleType)), (r) => totalsOf(r).total)
    : 0;
  const change = before > 0 ? Math.round(((total - before) / before) * 100) : null;

  const label = selectedSeason ? `${selectedSeason.name}, ${date(from)} to ${date(to)}` : period === "Custom" || period === "All time" ? (period === "All time" ? "All time" : `${date(from)} to ${date(to)}`) : `${period}, ${date(from)} to ${date(to)}`;


  const customerOfEarly = (row: Row) => (api.store.customers ?? []).find((c) => c.name === row.customer);
  const searchedRows = (status==="Cancelled" ? rowsBase.filter(r=>r.status==="Cancelled") : rows).filter((r) => {
    const needle = query.trim().toLowerCase();
    return !needle || [r.no, r.customer, r.status, r.payMode, customerOfEarly(r)?.village, customerOfEarly(r)?.phone, itemsSummary(r)].some((v) => text(v).toLowerCase().includes(needle));
  });
  const sortValue = (row:Row,key:InvoiceColumn):string|number => {
    switch(key){ case "amount": return totalsOf(row).total; case "paid": return num(row.paid); case "balance": return dueOf(row);
      case "gst": return totalsOf(row).tax; case "farmer": return text(row.customer); case "village": return text(customerOfEarly(row)?.village);
      case "invoice": return text(row.no); case "payment": return text(row.payMode); case "status": return text(row.status);
      case "saleType": return text(row.saleType); case "items": return linesOf(row).length; default: return text(row.date); } };
  const visibleRows = [...searchedRows].sort((a,b)=>{ const x=sortValue(a,sort.key),y=sortValue(b,sort.key);
    return (typeof x==="number"&&typeof y==="number" ? x-y : String(x).localeCompare(String(y))) * sort.dir; });
  const pageCount = Math.max(1, Math.ceil(visibleRows.length/perPage));
  const safePage = Math.min(page,pageCount);
  const pageRows = visibleRows.slice((safePage-1)*perPage, safePage*perPage);
  const selected = visibleRows.find((r) => r.id === selectedId) ?? visibleRows[0];
  const customerOf = (row: Row) => (api.store.customers ?? []).find((c) => c.name === row.customer);
  const themeToggle = (
    <label className="ag-theme-dropdown">
      <span>Theme</span>
      <select aria-label="Sales invoice theme" value={theme} onChange={(e) => setTheme(e.target.value as InvoiceTheme)}>
        {INVOICE_THEMES.map((t) => <option key={t.value} value={t.value}>{t.name}</option>)}
      </select>
    </label>
  );
  const receipt = selected ? (() => {
    const totals = totalsOf(selected);
    const due = dueOf(selected);
    const customer = customerOf(selected);
    const phone = text(customer?.phone).replace(/\D/g, "");
    const waPhone = phone.length === 10 ? `91${phone}` : phone;
    return (
      <section className={`ag-receipt${selected.status==="Cancelled" ? " ag-receipt-cancelled" : ""}`} aria-label={`Invoice ${text(selected.no)} detail`}>{selected.status==="Cancelled" && <div className="ag-cancelled-banner">⦸ CANCELLED BILL — stock &amp; due removed</div>}
        <header>
          <div>
            <span className="ag-id">{text(selected.no)}</span>
            <h2>{text(selected.customer)}</h2>
            <small>{[text(customer?.village), date(selected.date), text(selected.saleType)].filter(Boolean).join(" · ")}</small>
          </div>
          <Pill value={text(selected.status)} />
        </header>
        <table className="ag-table ag-receipt-lines">
          <thead><tr><th>Item</th><th className="ag-r">Qty</th><th className="ag-r">Rate</th><th className="ag-r">GST</th><th className="ag-r">Amount</th></tr></thead>
          <tbody>
            {linesOf(selected).map((line, i) => (
              <tr key={i}>
                <td className="ag-strong">{line.product}</td>
                <td className="ag-r ag-num">{num(line.qty)}</td>
                <td className="ag-r ag-num">{money(line.rate)}</td>
                <td className="ag-r ag-num">{num(line.gst)}%</td>
                <td className="ag-r ag-num">{money(lineTaxable(line) + lineTax(line))}</td>
              </tr>
            ))}
            {linesOf(selected).length === 0 && <tr><td colSpan={5}>No items on this bill</td></tr>}
          </tbody>
        </table>
        <dl className="ag-receipt-totals">
          <div><dt>Taxable</dt><dd>{money(totals.taxable)}</dd></div>
          <div><dt>GST</dt><dd>{money(totals.tax)}</dd></div>
          {num(selected.discount) > 0 && <div><dt>Discount</dt><dd>- {money(selected.discount)}</dd></div>}
          {num(selected.freight) > 0 && <div><dt>Freight</dt><dd>{money(selected.freight)}</dd></div>}
          <div className="ag-receipt-grand"><dt>Total</dt><dd>{money(totals.total)}</dd></div>
          <div><dt>Paid ({text(selected.payMode) || "—"})</dt><dd className="ag-tone-good">{money(selected.paid)}</dd></div>
          <div><dt>Balance</dt><dd className={due > 0 ? "ag-tone-bad" : ""}>{due > 0 ? money(due) : "Nil"}</dd></div>
        </dl>
        <div className="ag-receipt-actions">
          <button className="ag-btn ag-btn-primary" disabled={due <= 0} onClick={() => go("receipts", true, { customer: text(selected.customer), amount: due, invoice: text(selected.no) })}>₹ Collect money</button>
          <button className="ag-btn ag-btn-soft" onClick={() => { const doc = buildDoc("sales-invoices", selected, api.store); if (doc) ui.print(doc); }}>Print</button>
          {waPhone ? (
            <a className="ag-btn ag-btn-soft" target="_blank" rel="noreferrer" href={whatsappLink(waPhone, whatsappBillText(selected))}><WhatsAppIcon size={18}/> WhatsApp bill</a>
          ) : null}
          <button className="ag-btn ag-btn-soft" onClick={() => { setEditId(selected.id); setTheme("A"); }}>Edit</button>
        </div>
      </section>
    );
  })() : <section className="ag-receipt"><Empty title="No invoice selected">Change the filters to see bills here.</Empty></section>;

  const modeReceived = (mode:string) => sum(rows.filter(r=>r.payMode===mode),(r)=>Math.min(num(r.paid),totalsOf(r).total));
  const creditRows = rows.filter(r=>r.status==="Credit"||r.payMode==="Credit");
  const pendingFarmers = new Set(rows.filter(r=>dueOf(r)>0).map(r=>text(r.customer))).size;
  const pct = (v:number) => received ? `${((v/received)*100).toFixed(1)}% of received` : "—";
  const allKpis = [
    {label:"TOTAL SALES",value:total,icon:ReceiptText,tone:"deep",note:`${rows.length} invoices`,sub:"Invoice amount"},
    {label:"TOTAL RECEIVED",value:received,icon:Wallet,tone:"teal",note:`${rows.length} invoices`,sub:change!==null?`${change>=0?"↑":"↓"} ${Math.abs(change)}% vs period before`:""},
    {label:"BALANCE DUE",value:balance,icon:HandCoins,tone:"orange",note:`${pendingFarmers} farmers pending`,sub:`${rows.filter(r=>dueOf(r)>0).length} bills due`},
    {label:"CASH COLLECTED",value:modeReceived("Cash"),icon:Banknote,tone:"green",note:pct(modeReceived("Cash")),sub:""},
    {label:"UPI COLLECTED",value:modeReceived("UPI"),icon:null,tone:"violet",note:pct(modeReceived("UPI")),sub:""},
    {label:"BANK TRANSFER",value:modeReceived("Bank transfer"),icon:Landmark,tone:"blue",note:pct(modeReceived("Bank transfer")),sub:""},
    {label:"CREDIT SALES",value:sum(creditRows,r=>totalsOf(r).total),icon:Building2,tone:"amber",note:`${creditRows.length} invoices • On credit`,sub:"View all →"},
  ];
  // Design 4: only 4 cards in the same row/place — Cash/UPI/Bank live
  // inside one Payment Split card instead of three separate cards.
  const paymentSplit = {
    label:"PAYMENT SPLIT",value:received,icon:Wallet,tone:"split",note:"",sub:"",
    split:[
      {label:"Cash",value:modeReceived("Cash"),tone:"green"},
      {label:"UPI",value:modeReceived("UPI"),tone:"violet"},
      {label:"Bank",value:modeReceived("Bank transfer"),tone:"blue"},
    ],
  };
  // Whole theme changes: top cards change with the selected view too.
  const kpis = theme === "C" ? [allKpis[0], allKpis[3], allKpis[4], allKpis[6],
      {label:"TOTAL RECEIVABLE",value:balance,icon:ReceiptText,tone:"deep",note:`${rows.length} invoices • ${rows.filter(r=>dueOf(r)>0).length} pending`,sub:total?`${Math.round((received/total)*100)}% collected`:""}]
    : theme === "B" ? [allKpis[0], allKpis[2], allKpis[6], allKpis[1]]
    : theme === "D" ? [allKpis[0], allKpis[1], allKpis[2], allKpis[3]]
    : [allKpis[0], allKpis[1], allKpis[2], paymentSplit, allKpis[6]];
  const above = (
    <section className={`ag-sales-kpis ag-sales-kpis-${theme.toLowerCase()}`} aria-label="Sales summary">
      {kpis.map(k=>{ const Icon=k.icon; const split="split" in k ? k.split : null; return (
        <article key={k.label} className={`ag-sales-kpi ag-kpi-${k.tone}`}>
          <span className="ag-sales-kpi-icon">{Icon ? <Icon size={16}/> : <UpiIcon size={16}/>}</span>
          {split ? (
            <span className="ag-sales-kpi-text ag-payment-split">
              <span>{k.label}</span>
              <span className="ag-payment-split-rows">
                {split.map(s=>(
                  <span key={s.label} className={`ag-split-${s.tone}`}>
                    <small>{s.label}{s.label==="UPI" ? <UpiIcon size={11}/> : null}</small>
                    <b>{money(s.value)}</b>
                    <em>{received ? `${((s.value/received)*100).toFixed(0)}%` : "—"}</em>
                  </span>))}
              </span>
            </span>
          ) : (
            <span className="ag-sales-kpi-text"><span>{k.label}</span><b>{money(k.value)}</b><small>{k.note}{k.sub?` · ${k.sub}`:""}</small></span>
          )}
        </article>);})}
    </section>
  );

  const exportCsv = () => { const csv=["Invoice,Farmer,Village,Date,Payment,Amount,Paid,Balance,Status",...visibleRows.map(r=>[r.no,r.customer,customerOf(r)?.village??"",r.date,r.payMode,totalsOf(r).total,r.paid,dueOf(r),r.status].map(v=>`"${text(v).replace(/"/g,'""')}"`).join(","))].join("\n");
    const a=document.createElement("a"); a.href=URL.createObjectURL(new Blob([csv],{type:"text/csv"})); a.download="sales-invoices.csv"; a.click(); URL.revokeObjectURL(a.href); };
  const toggleColumn = (key:InvoiceColumn) => setColumns(prev=>prev.includes(key) ? (prev.length>1?prev.filter(c=>c!==key):prev) : INVOICE_COLUMNS.map(d=>d.key).filter(c=>prev.includes(c)||c===key));
  const gridSettingsPanel = gridSettings && (
    <div className="ag-grid-settings" role="dialog" aria-label="Grid column settings">
      <header><b>Grid fields</b><span>Add / remove columns</span></header>
      <div className="ag-grid-field-list">
        {INVOICE_COLUMNS.map(col=>(
          <label key={col.key}><input type="checkbox" checked={columns.includes(col.key)} onChange={()=>toggleColumn(col.key)}/> {col.label}</label>
        ))}
      </div>
      <footer><button onClick={()=>setColumns(INVOICE_COLUMNS.map(c=>c.key))}>Select all</button><button onClick={()=>setColumns(DEFAULT_INVOICE_COLUMNS)}>Reset fields</button><button onClick={()=>setGridSettings(false)}>Done</button></footer>
    </div>
  );
  // Row actions: Collect + WhatsApp (icon only, no name) + Print + ⋮ more.
  const rowActions = (row:Row) => {
    const customer=customerOf(row), due=dueOf(row);
    const phone=text(customer?.phone).replace(/\D/g,""); const wa=phone.length===10?`91${phone}`:phone;
    return <span className="ag-row-actions" onClick={e=>e.stopPropagation()}>
      {due>0 && <button type="button" className="ag-collect-btn" title={`Collect ${money(due)}`}
        onClick={()=>go("receipts", true, { customer: text(row.customer), amount: due, invoice: text(row.no) })}><HandCoins size={14} /> Collect</button>}
      {wa ? <a className="ag-wa-only" aria-label="WhatsApp bill" title="WhatsApp bill" target="_blank" rel="noreferrer" href={whatsappLink(wa, whatsappBillText(row))}><WhatsAppIcon size={20}/></a> : <span className="ag-wa-only ag-wa-off" aria-hidden="true"><WhatsAppIcon size={20}/></span>}
      <button type="button" aria-label={`Print ${text(row.no)}`} title="Print"
        onClick={()=>{ const doc=buildDoc("sales-invoices", row, api.store); if(doc) ui.print(doc); }}><Printer size={16}/></button>
      <RowMenu label={`More actions for ${text(row.no)}`} actions={actionsFor("sales-invoices", row, { ...props, edit: () => { setSelectedId(row.id); setEditId(row.id); if(theme==="D"||theme==="AD") setTheme("A"); } })} />
    </span>;
  };
  const cellFor = (row:Row,key:InvoiceColumn) => {
    const customer=customerOf(row), due=dueOf(row), totals=totalsOf(row);
    const phone=text(customer?.phone).replace(/\D/g,""); const wa=phone.length===10?`91${phone}`:phone;
    switch(key){
      case "invoice": return row.status==="Cancelled" ? <span className="ag-id ag-invoice-cancelled"><s>{text(row.no)}</s><em>⦸ CANCELLED</em></span> : <span className="ag-id">{text(row.no)}</span>;
      case "farmer": return <span className="ag-farmer-cell"><span className={`ag-farmer-avatar ag-av-${avatarTone(text(row.customer))}`}>{initialsOf(text(row.customer))}</span><span className="ag-two"><b>{text(row.customer)}</b><small>{maskedPhone(customer?.phone)}</small></span></span>;
      case "village": return <span className="ag-village"><span className="ag-village-pin"><MapPin size={12} fill="currentColor"/></span>{text(customer?.village)||"—"}</span>;
      case "phone": return maskedPhone(customer?.phone)||"—";
      case "date": return <span>{date(row.date)}</span>;
      case "payment": return row.status==="Cancelled" ? <span className="ag-pay-pill ag-pay-cancelled">⦸ Cancelled</span> : text(row.payMode)==="UPI" ? <span className="ag-pay-pill ag-pay-upi"><UpiIcon size={15}/></span> : <span className={`ag-pay-pill ag-pay-${text(row.payMode).toLowerCase().replace(/\s+/g,"-")||"none"}`}>{text(row.payMode)||"—"}</span>;
      case "amount": return row.status==="Cancelled" ? <s className="ag-num ag-amount-cancelled">{money(totals.total)}</s> : <b className="ag-num">{money(totals.total)}</b>;
      case "paid": return <span className="ag-num">{money(row.paid)}</span>;
      case "balance": return row.status==="Cancelled" ? <span className="ag-two ag-cancelled-balance"><s>{money(totals.total - num(row.paid))}</s><small>not due</small></span> : <span className={`ag-num ${due>0?"ag-tone-bad":""}`}>{due>0?money(due):"₹0"}</span>;
      case "status": return row.status==="Cancelled" ? <span className="ag-status-pill ag-status-cancelled ag-cancelled-stamp">⦸ CANCELLED</span> : <span className={`ag-status-pill ag-status-${text(row.status).toLowerCase()}`}>{text(row.status)}</span>;
      case "saleType": return text(row.saleType)||"—";
      case "items": return `${linesOf(row).length} items`;
      case "gst": return <span className="ag-num">{money(totals.tax)}</span>;
      case "actions": return rowActions(row);
    }
  };
  const salesGrid = () => (
    <section className="ag-sales-grid-card" aria-label="Sales invoices grid">
      <div className="ag-grid-scroll"><table className="ag-sales-grid" style={{width:34+columns.reduce((a,c)=>a+INVOICE_COLUMN_WIDTHS[c],0)}}>
        <colgroup><col className="ag-col-check" style={{width:34}}/>{INVOICE_COLUMNS.filter(c=>columns.includes(c.key)).map(c=><col key={c.key} className={`ag-col-${c.key}`} style={{width:INVOICE_COLUMN_WIDTHS[c.key]}}/>)}</colgroup>
        <thead><tr>
          <th className="ag-check-col"><input type="checkbox" aria-label="Select all on page" checked={pageRows.length>0&&pageRows.every(r=>checked.includes(r.id))}
            onChange={e=>setChecked(e.target.checked?[...new Set([...checked,...pageRows.map(r=>r.id)])]:checked.filter(id=>!pageRows.some(r=>r.id===id)))}/></th>
          {INVOICE_COLUMNS.filter(c=>columns.includes(c.key)).map(col=>(
            <th key={col.key} className={`${col.right?"ag-r ":""}ag-th-${col.key}`}><button className="ag-sort-btn" onClick={()=>setSort(prev=>({key:col.key,dir:prev.key===col.key?(prev.dir===1?-1:1):1}))}>
              {col.label}{sort.key===col.key?(sort.dir===1?" ↑":" ↓"):""}</button></th>))}
        </tr></thead>
        <tbody>
          {pageRows.map(row=>(
            <tr key={row.id} className={`${selected?.id===row.id?"ag-row-on":""} ${row.status==="Cancelled"?"ag-row-cancelled":""}`} onClick={()=>setSelectedId(row.id)}>
              <td className="ag-check-col" onClick={e=>e.stopPropagation()}><input type="checkbox" aria-label={`Select ${text(row.no)}`} checked={checked.includes(row.id)}
                onChange={e=>setChecked(e.target.checked?[...checked,row.id]:checked.filter(id=>id!==row.id))}/></td>
              {INVOICE_COLUMNS.filter(c=>columns.includes(c.key)).map(col=>(
                <td key={col.key} className={`ag-cell-${col.key}${col.right?" ag-r":""}`}>{cellFor(row,col.key)}</td>))}
            </tr>))}
          {pageRows.length===0 && <tr><td colSpan={columns.length+1}><Empty title="No invoices">No bills match these filters.</Empty></td></tr>}
        </tbody></table></div>
      <footer className="ag-grid-foot">
        <span>Showing {visibleRows.length?((safePage-1)*perPage+1):0} to {Math.min(safePage*perPage,visibleRows.length)} of {visibleRows.length} invoices{checked.length?` • ${checked.length} selected`:""}</span>
        <label className="ag-per-page">Per page <select aria-label="Invoices per page" value={perPage} onChange={e=>setPerPage(Number(e.target.value))}>{[8,15,25,50].map(n=><option key={n} value={n}>{n}</option>)}</select></label>
        <span className="ag-grid-pages">
          <button disabled={safePage<=1} onClick={()=>setPage(safePage-1)} aria-label="Previous page"><ChevronLeft size={16}/></button>
          {Array.from({length:pageCount},(_,i)=>i+1).filter(n=>n===1||n===pageCount||Math.abs(n-safePage)<=1).map((n,i,arr)=>(
            <span key={n}>{i>0&&n-arr[i-1]>1?"…":""}<button className={n===safePage?"ag-on":""} onClick={()=>setPage(n)}>{n}</button></span>))}
          <button disabled={safePage>=pageCount} onClick={()=>setPage(safePage+1)} aria-label="Next page"><ChevronRight size={16}/></button>
        </span>
        <span>Total in view: <b>{money(sum(visibleRows,r=>totalsOf(r).total))}</b> <b className="ag-tone-bad">{money(sum(visibleRows,dueOf))} outstanding</b></span>
      </footer>
    </section>
  );
  const [calMonth, setCalMonth] = useState(() => today.slice(0, 7));
  const calDays = (() => {
    const [y, m] = calMonth.split("-").map(Number);
    const first = new Date(y, m - 1, 1);
    const start = addDays(`${calMonth}-01`, -((first.getDay() + 6) % 7));
    return Array.from({ length: 42 }, (_, i) => addDays(start, i));
  })();
  const shiftMonth = (n: number) => {
    const [y, m] = calMonth.split("-").map(Number);
    const d = new Date(y, m - 1 + n, 1);
    setCalMonth(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`);
  };
  const pickDay = (day: string) => {
    setSeasonKey(null);
    setPeriod("Custom");
    setCustom((prev) => (day < prev[0] || prev[0] !== prev[1] ? [day, day] : [prev[0], day]));
  };
  const smallCalendar = (
    <span className="ag-small-cal-wrap">
      <button type="button" className="ag-small-cal-btn" aria-label="Choose dates" onClick={() => setCalendarOpen((v) => !v)}>
        <CalendarDays size={15} /> {date(from)} – {date(to)}
      </button>
      {calendarOpen && (
        <div className="ag-small-cal" role="dialog" aria-label="Small calendar">
          <header>
            <button type="button" aria-label="Previous month" onClick={() => shiftMonth(-1)}><ChevronLeft size={15} /></button>
            <b>{new Date(`${calMonth}-02`).toLocaleDateString("en-IN", { month: "long", year: "numeric" })}</b>
            <button type="button" aria-label="Next month" onClick={() => shiftMonth(1)}><ChevronRight size={15} /></button>
          </header>
          <div className="ag-small-cal-week">{["Mo","Tu","We","Th","Fr","Sa","Su"].map((d) => <span key={d}>{d}</span>)}</div>
          <div className="ag-small-cal-days">
            {calDays.map((day) => (
              <button key={day} type="button"
                className={`${day.slice(0,7) !== calMonth ? "ag-dim " : ""}${day >= from && day <= to ? "ag-in-range " : ""}${day === today ? "ag-today" : ""}`}
                onClick={() => pickDay(day)}>{Number(day.slice(8))}</button>
            ))}
          </div>
          <footer>
            <button type="button" onClick={() => { setSeasonKey(null); setPeriod("Today"); setCalendarOpen(false); }}>Today</button>
            <button type="button" onClick={() => { setSeasonKey(null); setPeriod("This month"); setCalendarOpen(false); }}>This month</button>
            <button type="button" className="ag-cal-done" onClick={() => setCalendarOpen(false)}>Done</button>
          </footer>
        </div>
      )}
    </span>
  );
  const printListPreview = printPreview && (
    <Modal title="Print list — Sales Invoices" onClose={() => setPrintPreview(false)}
      footer={<>
        <button className="ag-btn ag-btn-soft" onClick={() => setPrintPreview(false)}>Close</button>
        <button className="ag-btn ag-btn-primary" onClick={() => { setPrintPreview(false); ui.print({
          title: "Sales Invoices", date: label,
          meta: [["Invoices", String(visibleRows.length)], ["Received", money(received)], ["Balance", money(balance)]],
          lines: visibleRows.map((r) => ({ product: `${text(r.no)} · ${text(r.customer)} · ${text(customerOf(r)?.village)}`, qty: 1, unit: "", rate: totalsOf(r).total, gst: 0 })),
          total, paid: received,
        }); }}><Printer size={16} /> Print now</button>
      </>}>
      <div className="ag-print-preview">
        <header><div><b>Sales Invoices</b><small>{label} · {visibleRows.length} invoices</small></div>
          <div className="ag-print-totals"><span>Received <b>{money(received)}</b></span><span>Balance <b className="ag-tone-bad">{money(balance)}</b></span></div></header>
        <table className="ag-table"><thead><tr><th>Invoice</th><th>Farmer</th><th>Village</th><th>Date</th><th>Payment</th><th className="ag-r">Amount</th><th className="ag-r">Balance</th><th>Status</th></tr></thead>
          <tbody>{visibleRows.map((r) => (
            <tr key={r.id}><td className="ag-id">{text(r.no)}</td><td>{text(r.customer)}</td>
              <td><span className="ag-village"><span className="ag-village-pin"><MapPin size={11} fill="currentColor" /></span>{text(customerOf(r)?.village) || "—"}</span></td>
              <td>{date(r.date)}</td><td>{text(r.payMode) === "UPI" ? <UpiIcon size={14} /> : text(r.payMode)}</td>
              <td className="ag-r ag-num">{money(totalsOf(r).total)}</td><td className="ag-r ag-num">{dueOf(r) > 0 ? money(dueOf(r)) : "₹0"}</td>
              <td>{text(r.status)}</td></tr>))}
            {visibleRows.length === 0 && <tr><td colSpan={8}>No invoices in this list.</td></tr>}
          </tbody></table>
      </div>
    </Modal>
  );
  const pageHead = (
    <header className="ag-page-head ag-sales-head ag-sales-head-d4">
      <div className="ag-d4-left">
        <div className="ag-d4-title-row">
          <span className="ag-d4-icon" aria-hidden="true"><ReceiptText size={22} /></span>
          <div className="ag-sales-head-main">
            <h1>Sales <span>Invoices</span></h1>
            <p>Home <i /> Sales <i /> Invoices <span className="ag-d4-label">· {label}</span></p>
          </div>
        </div>
        <div className="ag-d4-actions">
          <label className="ag-d4-fy ag-d4-season"><Sprout size={17} /><span><small>Season · Rabi / Kharif</small>
            <select aria-label="Crop season" value={seasonKey ?? ""} onChange={e=>{ const v=e.target.value; if(v==="all"){ setSeasonKey(null); setPeriod("All time"); } else if(v===""){ setSeasonKey(null); } else setSeasonKey(v); }}><option value="">{currentSeason ? `${currentSeason.name} · ${currentSeason.months}` : "Select season"} ▾</option>{seasonOptions.map(o=><option key={o.key} value={o.key}>{o.name} · {o.months}{o.key===currentSeason?.key?" (current)":""}</option>)}<option value="all">All seasons</option></select>
          </span></label>
          <button className="ag-btn ag-btn-soft ag-d4-btn" onClick={() => setPrintPreview(true)}><Printer size={17} /> Print</button>
          <button className="ag-btn ag-btn-soft ag-d4-btn" onClick={exportCsv}><Download size={17}/> Export</button>
          <button className="ag-btn ag-btn-primary ag-new-sale-top ag-d4-btn" onClick={() => go("new-sale")}>+ New Sale</button>
        </div>
      </div>
      <div className="ag-d4-datetime" aria-label="Today date and live time">
        <span className="ag-d4-clock"><Clock3 size={18} /></span>
        <b>{now.toLocaleDateString("en-IN",{timeZone:"Asia/Kolkata",weekday:"short",day:"numeric",month:"short",year:"numeric"})}</b>
        <span>{now.toLocaleTimeString("en-IN",{timeZone:"Asia/Kolkata",hour:"numeric",minute:"2-digit",second:"2-digit"})} · IST</span>
        <span className="ag-d4-live"><i /> Live</span>
      </div>
    </header>
  );
  const toolbarExtra = (
    <div className="ag-sales-filterbar">
      <div className="ag-status-tabs" role="tablist" aria-label="Invoice status">
        {["All","Paid","Partial","Credit","Cancelled"].map(value=>(
          <button key={value} role="tab" aria-selected={status===value} className={`ag-tab-${value.toLowerCase()}${status===value?" ag-on":""}`} onClick={()=>setStatus(value)}>
            {value} <b>{statusCount(value)}</b></button>))}
      </div>
      <label className="ag-grid-search"><Search size={16}/><input aria-label="Search sales invoices" placeholder="Search invoice, farmer, village..." value={query} onChange={e=>setQuery(e.target.value)}/></label>
      <select aria-label="Period" className="ag-filter" value={period} onChange={e=>{setSeasonKey(null);setPeriod(e.target.value);}}>{PERIODS.map(o=><option key={o}>{o}</option>)}</select>
      {smallCalendar}
      <select aria-label="Sale type" className="ag-filter" value={saleType} onChange={e=>setSaleType(e.target.value)}>
        <option value="All">Filters</option><option>Retail</option><option>Wholesale</option></select>
      <span className="ag-modes-wrap">
        <button type="button" className="ag-filter ag-modes-btn" aria-haspopup="listbox" aria-expanded={modesOpen} onClick={()=>setModesOpen(v=>!v)}>
          {payMode==="All" ? "All Modes" : payMode} <span aria-hidden="true">▾</span></button>
        {modesOpen && <span className="ag-modes-menu" role="listbox" aria-label="Payment mode">
          {["All",...PAY_MODES,"Credit"].map(mode=>(
            <button key={mode} type="button" role="option" aria-selected={payMode===mode} className={payMode===mode?"ag-on":""}
              onClick={()=>{setPayMode(mode);setModesOpen(false);}}>
              <span className="ag-mode-icon">{mode==="UPI"?<UpiIcon size={13}/>:mode==="Cash"?<Banknote size={16}/>:mode==="Card"?<CreditCard size={16}/>:mode==="Bank transfer"?<Landmark size={16}/>:mode==="Cheque"?<ReceiptText size={16}/>:mode==="Credit"?<HandCoins size={16}/>:<Wallet size={16}/>}</span>
              {mode==="All"?"All Modes":mode}{payMode===mode?" ✓":""}
            </button>))}
        </span>}
      </span>
      {themeToggle}
      <span className="ag-grid-settings-wrap">
        <button className="ag-grid-settings-btn ag-apple-settings" aria-label="Grid settings" title="Settings — add / remove fields" onClick={()=>setGridSettings(v=>!v)}><Settings size={20}/></button>
        {gridSettingsPanel}
      </span>
    </div>
  );

  if (theme === "A" || theme === "B" || theme === "C") {
    if (editId) return <RecordsScreen {...props} module={moduleById("sales-invoices")} filter={filter} filterLabel={label} above={above} toolbarExtra={toolbarExtra} openEditId={editId} primary={{label:"New sale",onClick:()=>go("new-sale")}} />;
    const balanceFirst = [...visibleRows].sort((a, b) => dueOf(b) - dueOf(a));
    const groups: [string, Row[]][] = [
      ["Today", visibleRows.filter((r) => text(r.date) === today)],
      ["Yesterday", visibleRows.filter((r) => text(r.date) === addDays(today, -1))],
      ["This week", visibleRows.filter((r) => text(r.date) < addDays(today, -1) && text(r.date) >= addDays(today, -7))],
      ["Older", visibleRows.filter((r) => text(r.date) < addDays(today, -7))],
    ];
    const billCard = (row: Row) => {
      const customer = customerOf(row); const due = dueOf(row);
      return (
        <article key={row.id} className={`ag-bill-card${selected?.id === row.id ? " ag-on" : ""}${row.status==="Cancelled" ? " ag-card-cancelled" : ""}`} onClick={() => setSelectedId(row.id)}>
          <span className={`ag-farmer-avatar ag-av-${avatarTone(text(row.customer))}`}>{initialsOf(text(row.customer))}</span>
          <span className="ag-two ag-grow"><b>{text(row.customer)}</b>
            <small className="ag-village"><span className="ag-village-pin"><MapPin size={11} fill="currentColor" /></span>{text(customer?.village) || "—"} · {text(row.no)} · {date(row.date)}</small></span>
          <span className="ag-two ag-invoice-card-money"><b className="ag-num">{money(totalsOf(row).total)}</b>
            <small className={row.status==="Cancelled" ? "ag-cancelled-text" : due > 0 ? "ag-tone-bad" : "ag-tone-good"}>{row.status==="Cancelled" ? "⦸ CANCELLED" : due > 0 ? `${money(due)} due` : "Paid"}</small></span>
          {rowActions(row)}
        </article>
      );
    };
    return (<>
      {pageHead}{above}{toolbarExtra}
      {theme === "A" && salesGrid()}
      {theme === "B" && <section className="ag-bill-cards" aria-label="Farmer balance first">
        {balanceFirst.length === 0 ? <Empty title="No invoices">No bills match these filters.</Empty> : balanceFirst.map(billCard)}
      </section>}
      {theme === "C" && <div className="ag-timeline-layout">
        <section aria-label="Invoice timeline">
          {groups.filter(([, list]) => list.length).map(([name, list]) => (
            <div key={name} className="ag-timeline-group"><h3>{name} <span>{list.length} bills · {money(sum(list, (r) => totalsOf(r).total))}</span></h3>
              <div className="ag-bill-cards">{list.map(billCard)}</div></div>
          ))}
          {visibleRows.length === 0 && <Empty title="No invoices">No bills match these filters.</Empty>}
        </section>
        <aside className="ag-timeline-side">
          <section className="ag-side-panel" aria-label="Calendar">
            <header><button type="button" aria-label="Previous month" onClick={()=>shiftMonth(-1)}><ChevronLeft size={15}/></button>
              <b>{new Date(`${calMonth}-02`).toLocaleDateString("en-IN",{month:"long",year:"numeric"})}</b>
              <button type="button" aria-label="Next month" onClick={()=>shiftMonth(1)}><ChevronRight size={15}/></button></header>
            <div className="ag-small-cal-week">{["Su","Mo","Tu","We","Th","Fr","Sa"].map(d=><span key={d}>{d}</span>)}</div>
            <div className="ag-small-cal-days">{calDays.map(day=>{const dayRows=all.filter(r=>text(r.date)===day);
              const tone=dayRows.some(r=>dueOf(r)>0&&r.status==="Credit")?"ag-day-credit":dayRows.some(r=>dueOf(r)>0)?"ag-day-partial":dayRows.length?"ag-day-paid":"";
              return <button key={day} type="button" className={`${day.slice(0,7)!==calMonth?"ag-dim ":""}${tone} ${day===today?"ag-today":""}`} onClick={()=>pickDay(day)}>{Number(day.slice(8))}</button>;})}</div>
            <footer className="ag-cal-legend"><span><i className="ag-dot ag-dot-paid"/>Paid</span><span><i className="ag-dot ag-dot-credit"/>Pending</span><span><i className="ag-dot ag-dot-partial"/>Partial</span></footer>
          </section>
          <section className="ag-side-panel" aria-label="Collection this week">
            <h3>Collection This Week</h3>
            <div className="ag-collection-bar"><span style={{flex:Math.max(modeReceived("Cash"),1)}} className="ag-bar-cash"/><span style={{flex:Math.max(modeReceived("UPI"),1)}} className="ag-bar-upi"/><span style={{flex:Math.max(balance,1)}} className="ag-bar-credit"/></div>
            <p>Cash {moneyShort(modeReceived("Cash"))} · UPI {moneyShort(modeReceived("UPI"))} · Credit {moneyShort(balance)}</p>
            {[...new Set(rows.map(r=>text(customerOf(r)?.village)).filter(Boolean))].slice(0,4).map(village=>{
              const vrows=rows.filter(r=>text(customerOf(r)?.village)===village); const vtotal=sum(vrows,r=>totalsOf(r).total);
              const vpct=vtotal?Math.round((sum(vrows,r=>Math.min(num(r.paid),totalsOf(r).total))/vtotal)*100):0;
              return <div key={village} className="ag-village-bar"><span>{village}</span><span className="ag-village-track"><i style={{width:`${vpct}%`}}/></span><b>{vpct}%</b><small>{moneyShort(vtotal)}</small></div>;})}
          </section>
          <section className="ag-side-panel ag-reminder-panel" aria-label="WhatsApp reminders">
            <h3><WhatsAppIcon size={18}/> Send reminders on WhatsApp</h3>
            <p>{pendingFarmers} farmers have pending payments.</p>
            <a className="ag-btn ag-btn-primary" target="_blank" rel="noreferrer"
              href={`https://wa.me/?text=${encodeURIComponent(`Namaste, your AgriLedger balance is pending. Total outstanding ${money(balance)}. Please pay when possible.`)}`}>
              <WhatsAppIcon size={17}/> Send Reminders</a>
          </section>
        </aside>
      </div>}
      {printListPreview}
    </>);
  }

  // D Split Receipt and A+D Combination share the summary and filters above;
  // D lists bills as cards, A+D keeps the A table beside the D receipt.
  return (
    <>
      {pageHead}
      {above}
      {toolbarExtra}
      <div className={theme === "D" ? "ag-invoice-split" : "ag-invoice-combo"}>
        {theme === "D" ? (
          <section className="ag-invoice-list" aria-label="Invoices">
            {visibleRows.length === 0 && <Empty title="No invoices">No bills match these filters.</Empty>}
            {visibleRows.map((row) => (
              <button key={row.id} className={`ag-invoice-card${selected?.id === row.id ? " ag-on" : ""}${row.status==="Cancelled" ? " ag-card-cancelled" : ""}`} onClick={() => setSelectedId(row.id)}>
                <span className="ag-avatar ag-avatar-soft">{text(row.customer).slice(0, 1)}</span>
                <span className="ag-two ag-grow">
                  <b>{text(row.customer)}</b>
                  <small>{text(row.no)} · {date(row.date)} · {text(customerOf(row)?.village) || text(row.saleType)}</small>
                </span>
                <span className="ag-two ag-invoice-card-money">
                  <b className="ag-num">{money(totalsOf(row).total)}</b>
                  <small className={row.status==="Cancelled" ? "ag-cancelled-text" : dueOf(row) > 0 ? "ag-tone-bad" : "ag-tone-good"}>{row.status==="Cancelled" ? "⦸ CANCELLED" : dueOf(row) > 0 ? `${money(dueOf(row))} due` : "Paid"}</small>
                </span>
                <Pill value={text(row.status)} />
              </button>
            ))}
          </section>
        ) : salesGrid()}
        {receipt}
      </div>
      {printListPreview}
    </>
  );
}

/* ================================================================== */
/* Customers: overview, then one dashboard per customer                */
/* ================================================================== */

const LEDGER_DESIGNS = [
  { id: "khataPremium", label: "Ledger Premium" },
  { id: "khata", label: "Premium Ledger" },
  { id: "village", label: "Village Command" },
  { id: "collection", label: "Collection First" },
  { id: "pro1", label: "Kisan Ledger" },
  { id: "pro2", label: "Farmer Collection" },
  { id: "pro3", label: "KisanLedger" },
] as const;
type LedgerDesign = (typeof LEDGER_DESIGNS)[number]["id"];

export function Customers(props: PageProps) {
  const { api, go } = props;
  const [openId, setOpenId] = useState(text(props.prefill?.openId));
  const [editId, setEditId] = useState("");
  const [ledgerDesign, setLedgerDesign] = useState<LedgerDesign>(() => {
    try { const saved = window.localStorage.getItem("agriledger-farmer-ledger-design"); return LEDGER_DESIGNS.some((d) => d.id === saved) ? (saved as LedgerDesign) : "khataPremium"; } catch { return "khataPremium"; }
  });
  const [ledgerQuery, setLedgerQuery] = useState("");
  const [ledgerVillage, setLedgerVillage] = useState("All villages");
  const [ledgerPick, setLedgerPick] = useState("");
  const [trendSeason, setTrendSeason] = useState("All seasons");
  const [trendFrom, setTrendFrom] = useState("");
  const [trendTo, setTrendTo] = useState("");
  const [trendView, setTrendView] = useState<"line"|"bars"|"lollipop"|"donut">("line");
  const [firmId, setFirmId] = useState(() => { try { return window.localStorage.getItem("agriledger-active-firm") || "main"; } catch { return "main"; } });
  const [firmMenu, setFirmMenu] = useState(false);
  const [newFirmName, setNewFirmName] = useState("");
  const [villageMore, setVillageMore] = useState(false);
  const [villageSearch, setVillageSearch] = useState("");
  const [ledgerStatus, setLedgerStatus] = useState("All");
  const [ledgerSort, setLedgerSort] = useState("Due first");
  const [ledgerView, setLedgerView] = useState<"grid"|"list">(() => { try { return window.localStorage.getItem("agriledger-ledger-view") === "list" ? "list" : "grid"; } catch { return "grid"; } });
  const [showRangeCal, setShowRangeCal] = useState(false);
  const [farmerForm, setFarmerForm] = useState<""|"new"|string>("");
  useEffect(() => { try { window.localStorage.setItem("agriledger-active-firm", firmId); } catch { /* private mode */ } }, [firmId]);
  useEffect(() => { try { window.localStorage.setItem("agriledger-ledger-view", ledgerView); } catch { /* private mode */ } }, [ledgerView]);
  useEffect(() => { try { window.localStorage.setItem("agriledger-farmer-ledger-design", ledgerDesign); } catch { /* private mode */ } }, [ledgerDesign]);
  // The edit request is used once; clearing it stops the form reopening later.
  useEffect(() => {
    if (!editId) return;
    const timer = window.setTimeout(() => setEditId(""), 0);
    return () => window.clearTimeout(timer);
  }, [editId]);
  // Multiple firms: rows without a firmId belong to the main firm, so existing
  // data stays put; a new firm starts empty with its own farmers/bills/dues.
  const shopRow = (api.store["shop-profile"] ?? [])[0] ?? ({} as Row);
  const firms: Row[] = [{ id: "main", shopName: text(shopRow.shopName) || "Sri Venkateswara Agro", logo: text(shopRow.logo) }, ...(api.store.firms ?? [])];
  const activeFirm = firms.find((f) => f.id === firmId) ?? firms[0];
  const inFirm = (row: Row) => (text(row.firmId) || "main") === activeFirm.id;
  const firmCounts = (id: string) => {
    const mine = (row: Row) => (text(row.firmId) || "main") === id;
    const fc = (api.store.customers ?? []).filter((c) => mine(c) && c.name !== "Walk-in customer");
    return { farmers: fc.length, bills: (api.store["sales-invoices"] ?? []).filter(mine).length,
      products: (api.store.products ?? []).filter(mine).length, due: sum(fc, (c) => num(c.balance)) };
  };
  const customers = (api.store.customers ?? []).filter(inFirm);
  const invoices = live((api.store["sales-invoices"] ?? []).filter(inFirm));
  const today = todayIso();
  const picked = customers.find((row) => row.id === openId);

  const bought = useMemo(() => {
    const map = new Map<string, number>();
    invoices.forEach((row) => map.set(text(row.customer), (map.get(text(row.customer)) ?? 0) + totalsOf(row).total));
    return map;
  }, [invoices]);

  if (farmerForm) {
    const editing = farmerForm === "new" ? undefined : customers.find((c) => c.id === farmerForm);
    return <NewFarmerEntry {...props} customer={editing} firmId={activeFirm.id} shopName={text(activeFirm.shopName)}
      onBack={() => setFarmerForm("")} onSaved={(row) => { setFarmerForm(""); setOpenId(row.id); }} />;
  }
  if (picked) {
    return (
      <CustomerDashboard
        {...props}
        customer={picked}
        onBack={() => setOpenId("")}
        onEdit={() => {
          setEditId(picked.id);
          setOpenId("");
        }}
      />
    );
  }

  const named = customers.filter((c) => c.name !== "Walk-in customer");
  const debtors = named.filter((c) => num(c.balance) > 0).sort((a, b) => num(b.balance) - num(a.balance));
  const topBuyers = [...named].sort((a, b) => (bought.get(text(b.name)) ?? 0) - (bought.get(text(a.name)) ?? 0)).filter((c) => bought.get(text(c.name)));
  const active = named.filter((c) => invoices.some((r) => r.customer === c.name && daysUntil(r.date, today) >= -30)).length;
  const overLimit = named.filter((c) => num(c.creditLimit) > 0 && num(c.balance) > num(c.creditLimit)).length;
  const totalDue = sum(named, (c) => num(c.balance));
  const villages = [...new Set(named.map((c) => text(c.village)).filter(Boolean))].sort();
  const villageDues = villages.map((village) => ({ village, due: sum(named.filter((c) => text(c.village) === village), (c) => num(c.balance)), count: named.filter((c) => text(c.village) === village && num(c.balance) > 0).length })).sort((a, b) => b.due - a.due);
  const ledgerRows = [...named]
    .filter((c) => ledgerVillage === "All villages" || text(c.village) === ledgerVillage)
    .filter((c) => !ledgerQuery.trim() || `${text(c.name)} ${text(c.village)} ${text(c.phone)} ${text(c.crops)}`.toLowerCase().includes(ledgerQuery.trim().toLowerCase()))
    .filter((c) => ledgerStatus === "All" || (ledgerStatus === "Due" && num(c.balance) > 0) || (ledgerStatus === "Clear" && num(c.balance) <= 0)
      || (ledgerStatus === "Over-limit" && num(c.creditLimit) > 0 && num(c.balance) > num(c.creditLimit))
      || (ledgerStatus === "Overdue" && num(c.balance) > 0 && invoices.some((r) => r.customer === c.name && dueOf(r) > 0 && -daysUntil(r.date, today) > 30)))
    .sort((a, b) => ledgerSort === "Name A-Z" ? text(a.name).localeCompare(text(b.name))
      : ledgerSort === "Village" ? text(a.village).localeCompare(text(b.village)) || num(b.balance) - num(a.balance)
      : ledgerSort === "Bought high" ? (bought.get(text(b.name)) ?? 0) - (bought.get(text(a.name)) ?? 0)
      : num(b.balance) - num(a.balance));
  const selectedFarmer = named.find((c) => c.id === ledgerPick) ?? debtors[0] ?? named[0];
  const ageing = [
    { label: "0-30 days", from: 0, to: 30 }, { label: "31-60 days", from: 31, to: 60 },
    { label: "61-90 days", from: 61, to: 90 }, { label: "Over 90 days", from: 91, to: 99999 },
  ].map((bucket) => ({ ...bucket, value: sum(invoices.filter((r) => { const age = -daysUntil(r.date, today); return age >= bucket.from && age <= bucket.to; }), dueOf) }));
  const farmerActions = (c: Row) => (
    <span className="ag-fl-actions">
      {num(c.balance) > 0 && <button className="ag-fl-collect" onClick={() => go("receipts", true, { customer: text(c.name), amount: num(c.balance) })}><HandCoins size={14} /> Collect</button>}
      {text(c.phone) && <a className="ag-fl-icon ag-fl-wa" title="WhatsApp" target="_blank" rel="noreferrer" href={whatsappLink(c.phone, `Namaste ${text(c.name)}, your balance due is ${money(c.balance)}. Please pay when possible.`)}><WhatsAppIcon size={16} /></a>}
      {text(c.phone) && <a className="ag-fl-icon ag-fl-call" title="Call" href={`tel:${text(c.phone).replace(/\s/g, "")}`}><Phone size={14} /></a>}
      <button className="ag-fl-icon ag-fl-ledger" title="Ledger" onClick={() => setOpenId(c.id)}><BookOpen size={14} /> Ledger</button>
      <button className="ag-fl-icon ag-fl-edit" title="Edit farmer" onClick={() => setFarmerForm(c.id)}><Pencil size={14} /></button>
    </span>
  );
  const farmerMeta = (c: Row) => [text(c.phone), text(c.crops), text(c.gstin) ? `GSTIN ${text(c.gstin)}` : ""].filter(Boolean).join(" · ");
  const villageBadge = (c: Row) => text(c.village) ? <span className="ag-fl-village-badge"><MapPin size={13} />{text(c.village)}</span> : <span className="ag-fl-village-badge ag-fl-village-missing"><MapPin size={13} />Village not added</span>;
  const creditMeter = (c: Row) => {
    const used = num(c.creditLimit) > 0 ? Math.min(100, (num(c.balance) / num(c.creditLimit)) * 100) : 0;
    return <span className="ag-fl-meter"><i style={{ width: `${used}%` }} /><small>{num(c.creditLimit) > 0 ? `${Math.round(used)}% of ${money(c.creditLimit)} limit` : "No credit limit"}</small></span>;
  };
  const farmerCard = (c: Row) => (
    <article key={c.id} className={`ag-fl-card ${num(c.balance) > 0 ? "ag-fl-due" : "ag-fl-clear"}`}>
      <button className="ag-fl-card-main" onClick={() => { setLedgerPick(c.id); setOpenId(c.id); }}>
        <span className="ag-avatar ag-avatar-soft">{initialsOf(text(c.name))}</span>
        <span className="ag-grow"><b>{text(c.name)}</b>{villageBadge(c)}<small>{farmerMeta(c) || text(c.type)}</small></span>
        <span className="ag-fl-amount"><b>{money(c.balance)}</b><small>{num(c.balance) > 0 ? "Due" : "Clear"}</small></span>
      </button>
      {creditMeter(c)}
      <div className="ag-fl-card-foot"><small>Bought {moneyShort(bought.get(text(c.name)) ?? 0)}</small>{farmerActions(c)}</div>
    </article>
  );
  const farmerTable = (
    <div className="ag-fl-tablewrap"><table className="ag-fl-table">
      <thead><tr><th>Farmer / Party</th><th>Village</th><th>Phone</th><th>Bought</th><th>Credit limit</th><th>Balance due</th><th>Actions</th></tr></thead>
      <tbody>{ledgerRows.map((c) => (
        <tr key={c.id} className={num(c.balance) > 0 ? "ag-fl-rowdue" : ""}>
          <td><button className="ag-link ag-link-plain" onClick={() => setOpenId(c.id)}><b>{text(c.name)}</b><small>{text(c.type)}{text(c.crops) ? ` · ${text(c.crops)}` : ""}</small></button></td>
          <td>{villageBadge(c)}</td><td>{text(c.phone) || "-"}</td>
          <td className="ag-num">{money(bought.get(text(c.name)) ?? 0)}</td>
          <td>{num(c.creditLimit) > 0 ? money(c.creditLimit) : "-"}</td>
          <td className="ag-num"><b>{money(c.balance)}</b></td><td>{farmerActions(c)}</td>
        </tr>))}</tbody>
    </table>{ledgerRows.length === 0 && <Empty title="No farmer found" />}</div>
  );
  const miniLedger = selectedFarmer ? (
    <section className="ag-card ag-fl-mini">
      <header className="ag-card-head"><h2>{text(selectedFarmer.name)}</h2><b className="ag-num">{money(selectedFarmer.balance)} due</b></header>
      <p className="ag-fl-meta ag-fl-mini-meta">{villageBadge(selectedFarmer)}<span>{farmerMeta(selectedFarmer)}</span></p>
      {creditMeter(selectedFarmer)}
      <ul className="ag-mini">{statementEntries(api.store, "customer", text(selectedFarmer.name)).slice(-6).reverse().map((entry, i) => (
        <li key={i}><span className="ag-two ag-grow"><b>{entry.what}</b><small>{date(entry.date)}</small></span><b className="ag-num">{entry.added ? `+ ${money(entry.added)}` : `- ${money(entry.settled)}`}</b></li>
      ))}</ul>
      {farmerActions(selectedFarmer)}
    </section>
  ) : null;
  const ageingPanel = (
    <section className="ag-card"><header className="ag-card-head"><h2>Ageing</h2></header>
      <ul className="ag-mini">{ageing.map((bucket) => <li key={bucket.label}><span className="ag-grow">{bucket.label}</span><b className="ag-num">{money(bucket.value)}</b></li>)}</ul>
      <header className="ag-card-head"><h2>Top dues</h2></header>
      <ul className="ag-mini">{debtors.slice(0, 5).map((c) => <li key={c.id}><button className="ag-mini-open" onClick={() => setOpenId(c.id)}><span className="ag-grow"><b>{text(c.name)}</b><small>{text(c.village)}</small></span><b className="ag-num">{money(c.balance)}</b></button></li>)}</ul>
    </section>
  );

  const receiptsAll = (api.store.receipts ?? []).filter(inFirm);
  const monthKey = today.slice(0, 7);
  const collectedMonth = sum(receiptsAll.filter((r) => text(r.date).slice(0, 7) === monthKey), (r) => num(r.amount));
  const seasonOf = (iso: string) => { const y = Number(iso.slice(0,4)), m = Number(iso.slice(5,7)); if (m >= 11) return `Rabi ${y}-${String(y+1).slice(2)}`; if (m <= 3) return `Rabi ${y-1}-${String(y).slice(2)}`; if (m <= 5) return `Summer ${y}`; return `Kharif ${y}`; };
  const trendSeasons = [...new Set([...invoices, ...receiptsAll].map((r) => seasonOf(text(r.date))).filter((x) => !x.includes("NaN")))].sort().reverse();
  const inTrend = (iso: string) => (trendSeason === "All seasons" || seasonOf(iso) === trendSeason) && (!trendFrom || iso >= trendFrom) && (!trendTo || iso <= trendTo);
  const trendInvoices = invoices.filter((r) => inTrend(text(r.date)));
  const trendReceipts = receiptsAll.filter((r) => inTrend(text(r.date)));
  const trendTotal = sum(trendInvoices, (r) => totalsOf(r).total);
  const trendCollected = sum(trendReceipts, (r) => num(r.amount));
  const trendDue = Math.max(0, trendTotal - trendCollected);
  const trendMonths = [...new Set([...trendInvoices, ...trendReceipts].map((r) => text(r.date).slice(0,7)).filter(Boolean))].sort().map((mk) => ({ mk, label: new Date(`${mk}-02`).toLocaleDateString("en-IN",{month:"short",year:"2-digit"}), collected: sum(trendReceipts.filter((r) => text(r.date).slice(0,7) === mk), (r) => num(r.amount)), billed: sum(trendInvoices.filter((r) => text(r.date).slice(0,7) === mk), (r) => totalsOf(r).total) }));
  const trendMax = Math.max(1, ...trendMonths.flatMap((m) => [m.collected, m.billed]));
  const trendPts = trendMonths.map((m,i) => `${trendMonths.length === 1 ? 50 : (i/(trendMonths.length-1))*100},${96-(m.collected/trendMax)*88}`).join(" ");
  const trendRate = trendTotal ? Math.round((trendCollected/trendTotal)*100) : 0;
  const overdue60 = ageing[2].value + ageing[3].value;
  const clearCount = named.filter((c) => num(c.balance) <= 0).length;
  const lastPaidOf = (c: Row) => [...receiptsAll.filter((r) => r.customer === c.name)].sort((a, b) => (text(a.date) < text(b.date) ? 1 : -1))[0];
  const dueAgeOf = (c: Row) => { const rows = invoices.filter((r) => r.customer === c.name && dueOf(r) > 0); return rows.length ? Math.max(...rows.map((r) => -daysUntil(r.date, today))) : 0; };
  const agePill = (c: Row) => { const a = dueAgeOf(c); return num(c.balance) <= 0 ? <span className="ag-fl-pill ag-fl-pill-ok">Cleared</span> : <span className={`ag-fl-pill ${a > 60 ? "ag-fl-pill-bad" : a > 30 ? "ag-fl-pill-warn" : "ag-fl-pill-ok"}`}>{a} days overdue</span>; };
  const villageFull = villageDues.map((row) => { const billedV = sum(named.filter((c) => text(c.village) === row.village), (c) => bought.get(text(c.name)) ?? 0); const collectedV = Math.max(0, billedV - row.due); return { ...row, billed: billedV, collected: collectedV, pct: billedV ? Math.round((collectedV / billedV) * 100) : 100, farmers: named.filter((c) => text(c.village) === row.village).length }; });
  const ageingTotal = Math.max(1, sum(ageing, (b) => b.value));
  const ageingColors = ["var(--ag-good)", "var(--ag-warn)", "var(--ag-pesticide)", "var(--ag-bad)"];
  let acc = 0; const donut = `conic-gradient(${ageing.map((b, i) => { const from = acc; acc += (b.value / ageingTotal) * 100; return `${ageingColors[i]} ${from}% ${acc}%`; }).join(",")})`;
  const target = collectedMonth + totalDue; const targetPct = target ? Math.round((collectedMonth / target) * 100) : 0;
  const kpiIcons = [Wallet, Clock3, CheckCircle2, Users];
  const kpiRow = (items: [string, string, string][]) => (<div className="ag-fl-kpis">{items.map(([label, value, sub], i) => { const Icon = kpiIcons[i % kpiIcons.length]; return (<div key={label} className={`ag-fl-kpi ag-fl-kpi-${i}`}><span className="ag-fl-kpi-icon"><Icon size={18} /></span><span className="ag-fl-kpi-text"><span>{label}</span><b>{value}</b><small>{sub}</small></span></div>); })}</div>);
  const ageingDonut = (<section className="ag-card ag-fl-panel"><header className="ag-card-head"><h2>Ageing Summary</h2></header><div className="ag-fl-donutwrap"><div className="ag-fl-donut" style={{ background: donut }}><span><b>{moneyShort(totalDue)}</b><small>Total Due</small></span></div><ul className="ag-mini ag-grow">{ageing.map((b, i) => <li key={b.label}><span className="ag-grow"><i className="ag-fl-dot" style={{ background: ageingColors[i] }} />{b.label}</span><b className="ag-num">{money(b.value)}</b><small>{Math.round((b.value / ageingTotal) * 100)}%</small></li>)}</ul></div>{overdue60 > 0 && <p className="ag-fl-alert">⚠ {money(overdue60)} overdue for more than 60 days. Follow up this week.</p>}</section>);
  const topDues = (<section className="ag-card ag-fl-panel"><header className="ag-card-head"><h2><Trophy size={17} className="ag-fl-icon-gold" /> Top 5 Dues</h2></header><ul className="ag-mini">{debtors.slice(0, 5).map((c, i) => <li key={c.id}><button className="ag-mini-open" onClick={() => { setLedgerPick(c.id); setOpenId(c.id); }}><span className="ag-fl-rank">{i + 1}</span><span className="ag-avatar ag-avatar-soft">{initialsOf(text(c.name))}</span><span className="ag-grow"><b>{text(c.name)}</b>{villageBadge(c)}</span><b className="ag-num ag-fl-red">{money(c.balance)}</b></button></li>)}</ul></section>);
  const targetPanel = (<section className="ag-card ag-fl-panel"><header className="ag-card-head"><h2><Target size={17} className="ag-fl-icon-orange" /> Collection Target</h2></header><div className="ag-fl-target"><b>{targetPct}%</b><span>{money(collectedMonth)} collected<small>of {money(target)} (collected + due)</small></span></div><span className="ag-fl-meter"><i style={{ width: `${targetPct}%` }} /></span><p className="ag-fl-meta">Remaining <b>{money(totalDue)}</b> · {debtors.length} farmers to collect</p></section>);
  const rankedRows = (<div className="ag-fl-ranked">{ledgerRows.filter((c) => num(c.balance) > 0).map((c, i) => { const lp = lastPaidOf(c); return (<article key={c.id} className={`ag-fl-rankrow ${selectedFarmer?.id === c.id ? "ag-fl-selected" : ""}`}><span className="ag-fl-rank">{i + 1}</span><button className="ag-fl-card-main ag-grow" onClick={() => setLedgerPick(c.id)}><span className="ag-avatar ag-avatar-soft">{initialsOf(text(c.name))}</span><span className="ag-grow"><b>{text(c.name)}</b><span className="ag-fl-rank-meta">{villageBadge(c)}{text(c.phone) ? <small>{text(c.phone)}</small> : null}</span></span></button>{agePill(c)}<span className="ag-fl-amount"><small>BALANCE DUE</small><b>{money(c.balance)}</b><small>{lp ? `Last paid: ${money(lp.amount)} · ${date(lp.date)}` : "No payment yet"}</small></span>{farmerActions(c)}</article>); })}{debtors.length === 0 && <Empty title="No customer owes you" />}</div>);

  const above = (
    <>
      <div className="ag-kpis">
        <div className="ag-kpi ag-kpi-blue"><span className="ag-kpi-label">Customers</span><b>{named.length}</b><small>{named.filter((c) => c.type === "Farmer").length} farmers, {named.filter((c) => c.type === "Dealer").length} dealers</small></div>
        <div className="ag-kpi ag-kpi-violet"><span className="ag-kpi-label">Bought in the last 30 days</span><b>{active}</b><small>{named.length - active} have not bought this month</small></div>
        <div className="ag-kpi ag-kpi-green"><span className="ag-kpi-label">Total to collect</span><b>{money(totalDue)}</b><small>{debtors.length} customers owe you</small></div>
        <div className="ag-kpi ag-kpi-amber"><span className="ag-kpi-label">Over their credit limit</span><b>{overLimit}</b><small>{overLimit ? "stop credit until they pay" : "everyone is within limit"}</small></div>
      </div>
      <section className={`ag-fl ag-fl-${ledgerDesign}`}>
        <header className="ag-fl-head ag-fl-headbar">
          <div className="ag-fl-firmwrap">
            <button type="button" className="ag-fl-firm" onClick={() => setFirmMenu((v) => !v)} aria-haspopup="menu" aria-expanded={firmMenu}>
              {text(activeFirm.logo) ? <img src={text(activeFirm.logo)} alt="" /> : <span className="ag-fl-firmlogo"><Sprout size={18} /></span>}
              <span className="ag-fl-firmname"><b>{text(activeFirm.shopName)}</b><small>Fertilizer • Pesticide • Seed</small></span>
              <ChevronDown size={16} />
            </button>
            {firmMenu && (
              <div className="ag-fl-firmmenu" role="menu">
                {firms.map((f) => { const counts = firmCounts(f.id); return (
                  <button key={f.id} type="button" className={f.id === activeFirm.id ? "ag-fl-firm-on" : ""}
                    onClick={() => { setFirmId(f.id); setFirmMenu(false); setLedgerVillage("All villages"); }}>
                    {text(f.logo) ? <img src={text(f.logo)} alt="" /> : <span className="ag-fl-firmlogo">{initialsOf(text(f.shopName))}</span>}
                    <span className="ag-grow"><b>{text(f.shopName)}</b>
                      <small>{counts.farmers} farmers · {counts.bills} bills · {counts.products} products · {money(counts.due)} due</small></span>
                    {f.id === activeFirm.id ? <Check size={16} /> : <small>Use</small>}
                  </button>); })}
                <div className="ag-fl-firmadd">
                  <input value={newFirmName} onChange={(e) => setNewFirmName(e.target.value)} placeholder="New firm name" aria-label="New firm name" />
                  <button type="button" onClick={() => {
                    const name = newFirmName.trim() || "New Firm";
                    const id = uid();
                    api.create("firms", { id, shopName: name, logo: "" });
                    setFirmId(id); setNewFirmName(""); setFirmMenu(false); setLedgerVillage("All villages");
                  }}><Plus size={15} /> Add new firm</button>
                </div>
                <button type="button" className="ag-fl-firmlink" onClick={() => { setFirmMenu(false); go("shop"); }}>Add logo photo in Shop Profile</button>
              </div>
            )}
          </div>
          <nav className="ag-fl-nav" aria-label="Ledger sections">
            <button type="button" onClick={() => go("dashboard")}>Dashboard</button>
            <button type="button" className="ag-fl-nav-on">Ledger</button>
            <button type="button" onClick={() => go("stock")}>Stock</button>
            <button type="button" onClick={() => go("sales-invoices")}>Sales</button>
            <button type="button" onClick={() => go("receipts")}>Payments</button>
            <button type="button" onClick={() => go("reports")}>Reports</button>
          </nav>
          <span className="ag-fl-datepill"><CalendarDays size={14} /> {date(today)} · {seasonOf(today)}</span>
          <label className="ag-fl-design" title="Change Farmers Ledger theme"><LayoutGrid size={15} /><span>Theme</span>
            <select aria-label="Farmers Ledger theme" value={ledgerDesign} onChange={(e) => setLedgerDesign(e.target.value as LedgerDesign)}>
              {LEDGER_DESIGNS.map((d) => <option key={d.id} value={d.id}>{d.label}</option>)}
            </select>
          </label>
          <button type="button" className="ag-fl-bell" title="Notifications" onClick={() => go("dues")}><Bell size={17} />{debtors.length > 0 && <i>{debtors.length}</i>}</button>
          <button type="button" className="ag-fl-newfarmer" onClick={() => setFarmerForm("new")}><Plus size={16} /> New Farmer Entry</button>
        </header>
        <div className="ag-fl-tools ag-fl-toolbar">
          <label className="ag-fl-search"><Search size={15} /><input value={ledgerQuery} onChange={(e) => setLedgerQuery(e.target.value)} placeholder="Search farmer, village, phone, crop..." /></label>
          <span className="ag-fl-statuschips">{["All", "Due", "Overdue", "Clear", "Over-limit"].map((st) => (
            <button key={st} type="button" className={ledgerStatus === st ? "ag-fl-chip-on" : ""} onClick={() => setLedgerStatus(st)}>{st}</button>))}</span>
          <select value={ledgerSort} onChange={(e) => setLedgerSort(e.target.value)} aria-label="Sort farmers">
            {["Due first", "Name A-Z", "Village", "Bought high"].map((o) => <option key={o}>{o}</option>)}
          </select>
          <span className="ag-fl-viewtoggle" role="group" aria-label="Grid or list view">
            <button type="button" title="Grid view" className={ledgerView === "grid" ? "ag-fl-chip-on" : ""} onClick={() => setLedgerView("grid")}><LayoutGrid size={15} /></button>
            <button type="button" title="List view" className={ledgerView === "list" ? "ag-fl-chip-on" : ""} onClick={() => setLedgerView("list")}><List size={15} /></button>
          </span>
          <span className="ag-fl-total">Total due <b>{money(totalDue)}</b></span>
        </div>
        {ledgerDesign === "khataPremium" && (<>
          <div className="ag-fl-vd-top">
            <div className="ag-fl-vd-intro">
              <span className="ag-fl-vd-badge"><Sprout size={14} /> FARMER LEDGER</span>
              <h3>Farmer Ledger.<br />Village Dues.<br /><em>Perfectly in Order.</em></h3>
              <p>Track, collect and reconcile every farmer due in one clean ledger — fertiliser, pesticide and seed bills, village by village.</p>
              <div className="ag-fl-vd-btns">
                <button className="ag-fl-vd-primary" onClick={() => setLedgerDesign("village")}>View Village Dues →</button>
                <button className="ag-fl-vd-ghost" onClick={() => { const csv = ["Farmer,Village,Phone,Bought,Balance Due", ...named.map((c) => [text(c.name), text(c.village), text(c.phone), bought.get(text(c.name)) ?? 0, num(c.balance)].map((v) => `"${String(v).replace(/"/g, '""')}"`).join(","))].join("\n"); const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" })); a.download = "farmer-ledger.csv"; a.click(); URL.revokeObjectURL(a.href); }}><Download size={15} /> Download Ledger</button>
              </div>
              <p className="ag-fl-vd-trust"><Users size={15} /> {named.length} farmers · {villages.length} villages · {clearCount} clear accounts</p>
            </div>
            <section className="ag-fl-vd-overview" aria-label="Village dues overview">
              <header><span className="ag-fl-vd-home"><Building2 size={20} /></span><span className="ag-grow"><b>Village Dues Overview</b><small><MapPin size={12} /> {ledgerVillage === "All villages" ? "All villages" : ledgerVillage} · Updated today</small></span><span className="ag-fl-vd-live">● Live Ledger</span></header>
              <div className="ag-fl-vd-kpis">
                <div className="ag-fl-kpi-total"><span className="ag-fl-vd-ic ag-fl-vd-ic-b">₹</span><small>TOTAL AMOUNT</small><b>{money(trendTotal)}</b><em>{trendInvoices.length} bills · {trendSeason}</em></div>
                <div className="ag-fl-kpi-collected"><span className="ag-fl-vd-ic ag-fl-vd-ic-g"><CheckCircle2 size={16} /></span><small>COLLECTED</small><b>{money(trendCollected)}</b><em>{trendRate}% collected</em></div>
                <div className="ag-fl-kpi-due"><span className="ag-fl-vd-ic ag-fl-vd-ic-o"><Clock3 size={16} /></span><small>DUE</small><b>{money(trendDue)}</b><em>{debtors.length} farmers owing</em></div>
                <div className="ag-fl-kpi-rate"><span className="ag-fl-vd-ic ag-fl-vd-ic-v"><Target size={16} /></span><small>COLLECTION RATE</small><b>{trendRate}%</b><em>{named.length} farmers · {villages.length} villages</em></div>
              </div>
              <section className="ag-fl-trend" aria-label="Collection trend">
                <header><b>Collection Trend</b><span className="ag-fl-trend-views">{(["line","bars","lollipop","donut"] as const).map((v) => <button key={v} type="button" className={trendView===v?"ag-fl-chip-on":""} onClick={() => setTrendView(v)}>{v[0].toUpperCase()+v.slice(1)}</button>)}</span></header>
                <div className="ag-fl-trend-filters">
                  <select aria-label="Season" value={trendSeason} onChange={(e) => setTrendSeason(e.target.value)}><option>All seasons</option>{trendSeasons.map((x) => <option key={x}>{x}</option>)}</select>
                  <span className="ag-fl-rangecalwrap">
                    <button type="button" className="ag-fl-rangebtn" onClick={() => setShowRangeCal((v) => !v)}>
                      <CalendarDays size={14} /> {trendFrom || trendTo ? `${trendFrom ? date(trendFrom) : "…"} – ${trendTo ? date(trendTo) : "…"}` : "Custom Dates"}</button>
                    {showRangeCal && <RangeCalendar from={trendFrom} to={trendTo}
                      onRange={(f, t) => { setTrendFrom(f); setTrendTo(t); }} onClose={() => setShowRangeCal(false)} />}
                  </span>
                  {(trendFrom || trendTo || trendSeason !== "All seasons") && <button type="button" onClick={() => { setTrendFrom(""); setTrendTo(""); setTrendSeason("All seasons"); }}>Clear</button>}
                </div>
                {trendMonths.length === 0 ? <p className="ag-fl-meta">No bills or payments in this period.</p> : trendView === "donut" ? (
                  <div className="ag-fl-donutwrap"><div className="ag-fl-donut" style={{ background: `conic-gradient(var(--ag-good) 0 ${trendRate}%, var(--ag-warn) ${trendRate}% 100%)` }}><span><b>{trendRate}%</b><small>Collected</small></span></div><ul className="ag-mini ag-grow"><li><span className="ag-grow">Collected</span><b>{money(trendCollected)}</b></li><li><span className="ag-grow">Due</span><b>{money(trendDue)}</b></li><li><span className="ag-grow">Total Amount</span><b>{money(trendTotal)}</b></li></ul></div>
                ) : trendView === "lollipop" ? (
                  <div className="ag-fl-trend-lollipop">{trendMonths.map((m) => (
                    <span key={m.mk} title={`${m.label}: collected ${money(m.collected)} of ${money(m.billed)}`}>
                      <b>{moneyShort(m.collected)}</b>
                      <i className="ag-fl-lolli-stem" style={{ height: `${Math.max(8, (m.collected / trendMax) * 100)}%` }}><em /></i>
                      <small>{m.label}</small></span>))}</div>
                ) : trendView === "bars" ? (
                  <div className="ag-fl-trend-bars">{trendMonths.map((m) => <span key={m.mk} title={`${m.label}: collected ${money(m.collected)} of ${money(m.billed)}`}><i className="ag-fl-bar-billed" style={{height:`${Math.max(4,(m.billed/trendMax)*100)}%`}} /><i className="ag-fl-bar-collected" style={{height:`${Math.max(4,(m.collected/trendMax)*100)}%`}} /><small>{m.label}</small></span>)}</div>
                ) : (
                  <><svg className="ag-fl-trend-svg" viewBox="0 0 100 100" preserveAspectRatio="none" role="img" aria-label="Monthly collected trend"><polyline points={trendPts} fill="none" stroke="var(--ag-good)" strokeWidth="2.5" vectorEffect="non-scaling-stroke" /></svg>
                  <div className="ag-fl-trend-labels">{trendMonths.map((m) => <span key={m.mk}>{m.label}<b>{moneyShort(m.collected)}</b></span>)}</div></>
                )}
                <p className="ag-fl-meta"><i className="ag-fl-dot" style={{background:"var(--ag-good)"}} /> Collected · <i className="ag-fl-dot" style={{background:"var(--ag-info)"}} /> Billed · {trendSeason}{trendFrom||trendTo ? ` · ${trendFrom||"…"} to ${trendTo||"…"}` : ""}</p>
              </section>
            </section>
          </div>
          <div className="ag-fl-village-chips" aria-label="Villages">
            <button className={ledgerVillage === "All villages" ? "ag-fl-chip-on" : ""} onClick={() => setLedgerVillage("All villages")}><MapPin size={14} /> All Villages <b>{named.length}</b></button>
            {villageFull.slice(0, 5).map((row) => <button key={row.village} className={ledgerVillage === row.village ? "ag-fl-chip-on" : ""} onClick={() => setLedgerVillage(row.village)}><MapPin size={14} /> {row.village} <b>{row.farmers}</b></button>)}
            {ledgerVillage !== "All villages" && !villageFull.slice(0, 5).some((r) => r.village === ledgerVillage) && (
              <button className="ag-fl-chip-on" onClick={() => setLedgerVillage("All villages")}><MapPin size={14} /> {ledgerVillage} ✕</button>)}
            {villageFull.length > 5 && (
              <span className="ag-fl-villagemorewrap">
                <button type="button" onClick={() => setVillageMore((v) => !v)}>+{villageFull.length - 5} More <ChevronDown size={14} /></button>
                {villageMore && (
                  <span className="ag-fl-villagemore">
                    <label className="ag-fl-search"><Search size={14} /><input value={villageSearch} onChange={(e) => setVillageSearch(e.target.value)} placeholder="Search village..." /></label>
                    <span className="ag-fl-villagelist">
                      {villageFull.slice(5).filter((r) => r.village.toLowerCase().includes(villageSearch.trim().toLowerCase())).map((row) => (
                        <button key={row.village} type="button" className={ledgerVillage === row.village ? "ag-fl-chip-on" : ""}
                          onClick={() => { setLedgerVillage(row.village); setVillageMore(false); }}>
                          <MapPin size={13} /> <span className="ag-grow">{row.village}</span><b>{row.farmers}</b><small>{money(row.due)} due</small>
                        </button>))}
                    </span>
                  </span>
                )}
              </span>
            )}
          </div>
          <p className="ag-fl-meta">Showing {ledgerRows.length} farmers · Sorted: <b>Due first</b>{ledgerVillage !== "All villages" ? <> · Village: <b>{ledgerVillage}</b></> : null}</p>
          {ledgerView === "list" ? farmerTable : (
          <div className="ag-fl-premium-grid ag-fl-premium-grid-small">{ledgerRows.map((c) => { const boughtAmt = bought.get(text(c.name)) ?? 0; const paidAmt = Math.max(0, boughtAmt - num(c.balance)); const usedPct = num(c.creditLimit) > 0 ? Math.min(100, Math.round((num(c.balance) / num(c.creditLimit)) * 100)) : 0; const lp = lastPaidOf(c); const billCount = invoices.filter((r) => r.customer === c.name).length; const creditLeft = Math.max(0, num(c.creditLimit) - num(c.balance)); return (
            <article key={c.id} className="ag-fl-premium-card ag-fl-card-small">
              <div className="ag-fl-premium-top">{text(c.photo) ? <img className="ag-fl-cardphoto" src={text(c.photo)} alt="" /> : <span className="ag-avatar ag-avatar-soft">{initialsOf(text(c.name))}</span>}
                <span className="ag-grow"><b>{text(c.name)}</b>
                  <span className="ag-fl-cardmeta">{villageBadge(c)}{text(c.mandal) ? <small>{text(c.mandal)}</small> : null}<small>{text(c.type)}</small></span>
                  {text(c.phone) ? <a className="ag-fl-cardphone" href={`tel:${text(c.phone).replace(/\s/g, "")}`}><Phone size={12} /> {text(c.phone)}</a> : <small className="ag-fl-cardphone-none">Phone not added</small>}
                  {text(c.crops) ? <small><Sprout size={12} /> {text(c.crops)}</small> : null}</span>{agePill(c)}</div>
              <div className="ag-fl-cardstrip">
                <span><small>Bills</small><b>{billCount}</b></span>
                <span><small>Last Payment</small><b>{lp ? `${moneyShort(lp.amount)} · ${date(lp.date)}` : "—"}</b></span>
                <span><small>Due Age</small><b>{num(c.balance) > 0 ? `${dueAgeOf(c)} days` : "Clear"}</b></span>
              </div>
              <div className="ag-fl-premium-credit"><span>Credit {num(c.creditDays) > 0 ? `· ${num(c.creditDays)} days` : ""}</span>
                <small>{num(c.creditLimit) > 0 ? `${usedPct}% used · ${money(creditLeft)} left of ${money(c.creditLimit)}` : "No credit limit"}</small>
                <span className="ag-fl-meter"><i style={{ width: `${usedPct}%` }} /></span></div>
              <div className="ag-fl-premium-money"><span><small>Bought</small><b>{money(boughtAmt)}</b></span><span><small>Paid</small><b>{money(paidAmt)}</b></span><span><small>Balance Due</small><b className={num(c.balance) > 0 ? "ag-fl-red" : "ag-fl-green"}>{money(c.balance)}</b></span></div>
              {farmerActions(c)}
            </article>); })}{ledgerRows.length === 0 && <Empty title="No farmer found" />}</div>)}
        </>)}
        {ledgerDesign === "khata" && (<>
          {kpiRow([["Total Farmers", String(named.length), `${debtors.length} with dues`], ["Total Dues Outstanding", money(totalDue), `from ${debtors.length} farmers · ${money(overdue60)} overdue`], ["Collected This Month", money(collectedMonth), `${receiptsAll.filter((r) => text(r.date).slice(0, 7) === monthKey).length} payments`], ["Clear Accounts", String(clearCount), `${named.length ? Math.round((clearCount / named.length) * 100) : 0}% of farmers`]])}
          <div className="ag-fl-collection"><section className="ag-card ag-fl-panel"><header className="ag-card-head"><h2>Farmer Cards</h2><small>{debtors.length} with dues</small></header><div className="ag-fl-cards ag-fl-cards-one">{ledgerRows.map((c) => (<article key={c.id} className="ag-fl-khatacard"><button className="ag-fl-card-main ag-grow" onClick={() => setLedgerPick(c.id)}><span className="ag-avatar ag-avatar-soft">{initialsOf(text(c.name))}</span><span className="ag-grow"><b>{text(c.name)}</b>{villageBadge(c)}<small>{farmerMeta(c)}</small></span></button><span className="ag-fl-amount"><small>Balance Due</small><b>{money(c.balance)}</b></span>{agePill(c)}{farmerActions(c)}</article>))}</div></section>
          <div className="ag-fl-side">{miniLedger}{targetPanel}{topDues}</div></div>
        </>)}
        {ledgerDesign === "village" && (<>
          {kpiRow([["Total Due", money(totalDue), `${debtors.length} farmers · ${villages.length} villages`], ["Overdue (60+ days)", money(overdue60), "needs follow-up"], ["Collected (This Month)", money(collectedMonth), `${receiptsAll.filter((r) => text(r.date).slice(0, 7) === monthKey).length} payments`], ["Clear (Zero Balance)", String(clearCount), `${named.length ? Math.round((clearCount / named.length) * 100) : 0}% of farmers`]])}
          <div className="ag-fl-village">
            <section className="ag-card ag-fl-panel"><header className="ag-card-head"><h2><MapPin size={17} className="ag-fl-icon-orange" /> Village Dues</h2><button className="ag-link" onClick={() => setLedgerVillage("All villages")}>All Villages ›</button></header>
              <ul className="ag-mini">{villageFull.map((row) => (<li key={row.village}><button className={`ag-mini-open ag-fl-villagerow ${ledgerVillage === row.village ? "ag-fl-on" : ""}`} onClick={() => setLedgerVillage(ledgerVillage === row.village ? "All villages" : row.village)}><span className="ag-grow"><span className="ag-fl-village-badge"><MapPin size={13} />{row.village}</span><small>{row.farmers} farmers · {row.pct}% collected</small><span className="ag-fl-meter"><i style={{ width: `${row.pct}%` }} /></span><small>{money(row.collected)} / {money(row.billed)}</small></span><b className="ag-num">{money(row.due)}</b></button></li>))}</ul>
              <p className="ag-fl-meta">{villages.length} Villages · {named.length} Farmers · Total <b>{money(totalDue)}</b></p></section>
            <section className="ag-card ag-fl-panel"><header className="ag-card-head"><h2>{ledgerVillage === "All villages" ? "All Villages" : ledgerVillage}</h2><small>{ledgerRows.length} Farmers</small></header>{farmerTable}<p className="ag-fl-meta">Showing {ledgerRows.length} farmers · Village Total Due <b>{money(sum(ledgerRows, (c) => num(c.balance)))}</b></p></section>
            <div className="ag-fl-side">{ageingDonut}{topDues}{targetPanel}</div>
          </div></>)}
        {ledgerDesign === "collection" && (<>
          <div className="ag-fl-hero"><div><small>{date(today)} · COLLECTION</small><h3>Collect today</h3><p>Focus on biggest dues first. Collect, remind, and close the day.</p></div>
            <div><small>COLLECTED SO FAR</small><b>{money(collectedMonth)}</b><p>{targetPct}% of {money(target)}</p></div>
            <div><small>PENDING FARMERS</small><b>{debtors.length}</b><p>{money(totalDue)} total pending</p></div>
            <div className="ag-fl-hero-bar"><span className="ag-fl-meter"><i style={{ width: `${targetPct}%` }} /></span><p>Collected {money(collectedMonth)} of {money(target)}</p></div></div>
          <div className="ag-fl-collection"><section className="ag-card ag-fl-panel"><header className="ag-card-head"><h2>Biggest dues first</h2><small>Ranked by balance</small></header>{rankedRows}<p className="ag-fl-meta">Total pending: <b>{money(totalDue)}</b></p></section>{miniLedger}</div>
        </>)}
        {ledgerDesign === "pro1" && (<>
          {kpiRow([["TOTAL DUES OUTSTANDING", money(totalDue), `Across ${debtors.length} farmers`], ["COLLECTED THIS MONTH", money(collectedMonth), "payments received"], ["OVERDUE (60+ DAYS)", money(overdue60), "Needs follow-up"], ["COLLECTION RATE", `${targetPct}%`, `Target ${money(target)}`]])}
          <div className="ag-fl-collection"><section className="ag-card ag-fl-panel"><header className="ag-card-head"><h2>Ageing Analysis — Collect by Bucket</h2></header><div className="ag-fl-buckets">{ageing.map((b, i) => (<div key={b.label} className="ag-fl-bucket"><span><i className="ag-fl-dot" style={{ background: ageingColors[i] }} />{b.label.toUpperCase()}</span><b>{money(b.value)}</b><small>{Math.round((b.value / ageingTotal) * 100)}% of ageing due</small></div>))}</div>{farmerTable}</section>
          <div className="ag-fl-side">{ageingDonut}{topDues}{targetPanel}</div></div>
        </>)}
        {ledgerDesign === "pro2" && (<>
          {kpiRow([["TOTAL FARMERS", String(named.length), `${debtors.length} with dues`], ["TOTAL LEDGER DUES", money(totalDue), `to collect from ${debtors.length} farmers`], ["COLLECTED THIS MONTH", money(collectedMonth), `Target ${money(target)}`], ["BIGGEST DUE", debtors[0] ? money(debtors[0].balance) : "₹0", debtors[0] ? `${text(debtors[0].name)} · ${text(debtors[0].village)}` : "All clear"]])}
          <div className="ag-fl-collection"><section className="ag-card ag-fl-panel"><header className="ag-card-head"><h2>Farmer Ledger Collection</h2><small>{named.length} Farmers</small></header>{farmerTable}</section>
          <div className="ag-fl-side">{topDues}{miniLedger}</div></div>
        </>)}
        {ledgerDesign === "pro3" && (<>
          {kpiRow([["Total Dues (Balance)", money(totalDue), `${debtors.length} farmers with balance`], ["Overdue (>60 days)", money(overdue60), "farmers overdue"], ["Collected This Month", money(collectedMonth), "transactions"], ["Average Dues / Farmer", money(debtors.length ? Math.round(totalDue / debtors.length) : 0), `Across ${named.length} active ledgers`]])}
          <section className="ag-card ag-fl-panel"><header className="ag-card-head"><h2>Dues Ageing</h2><small>Outstanding by days overdue</small></header>
            <div className="ag-fl-agebar">{ageing.map((b, i) => <span key={b.label} style={{ flex: Math.max(b.value, 1), background: ageingColors[i] }} title={`${b.label}: ${money(b.value)}`} />)}</div>
            <div className="ag-fl-agebar-labels">{ageing.map((b) => <span key={b.label}>{b.label}<b>{money(b.value)}</b></span>)}</div></section>
          <section className="ag-card ag-fl-panel">{farmerTable}</section>
        </>)}
      </section>
    </>
  );

  return (
    <RecordsScreen
      {...props}
      module={moduleById("customers")}
      above={above}
      onRowOpen={(row) => setOpenId(row.id)}
      openEditId={editId}
    />
  );
}

function CustomerDashboard({ customer, onBack, onEdit, api, go, ui }: PageProps & { customer: Row; onBack: () => void; onEdit: () => void }) {
  const { store } = api;
  const today = todayIso();
  const name = text(customer.name);
  const [showCard, setShowCard] = useState(false);
  const invoices = (store["sales-invoices"] ?? []).filter((row) => row.customer === name);
  const billed = live(invoices);
  const receipts = (store.receipts ?? []).filter((row) => row.customer === name);
  const lent = (store["cash-advances"] ?? []).filter((row) => row.customer === name);

  const lifetime = sum(billed, (r) => totalsOf(r).total);
  const paid = sum(receipts, (r) => num(r.amount));
  const cashLent = sum(lent, (r) => num(r.amount));
  const balance = num(customer.balance);
  const limit = num(customer.creditLimit);
  const used = limit > 0 ? Math.min(100, (balance / limit) * 100) : 0;
  const last = [...billed].sort((a, b) => (text(a.date) < text(b.date) ? 1 : -1))[0];
  const firstBill = [...billed].sort((a, b) => (text(a.date) < text(b.date) ? -1 : 1))[0];

  // The ledger: every entry that raised or lowered the due, with the balance after it.
  const entries = statementEntries(store, "customer", name);
  const opening = balance - entries.reduce((s, e) => s + e.added - e.settled, 0);
  let running = opening;
  const ledger = entries.map((entry) => {
    running += entry.added - entry.settled;
    return { ...entry, balance: running };
  });

  // How old the unpaid bills are. Old dues are the ones to chase first.
  const ageing = [
    { label: "0 to 30 days", from: 0, to: 30 },
    { label: "31 to 60 days", from: 31, to: 60 },
    { label: "61 to 90 days", from: 61, to: 90 },
    { label: "Over 90 days", from: 91, to: 99999 },
  ].map((bucket) => ({
    ...bucket,
    value: sum(billed.filter((r) => { const age = -daysUntil(r.date, today); return age >= bucket.from && age <= bucket.to; }), dueOf),
  }));
  const overdue = billed.filter((r) => dueOf(r) > 0 && -daysUntil(r.date, today) > num(customer.creditDays)).length;

  // Season by season: what was bought and what was paid.
  const seasons = [...new Set([...billed.map((r) => seasonOf(text(r.date))), ...receipts.map((r) => seasonOf(text(r.date)))])]
    .map((season) => ({
      season,
      bought: sum(billed.filter((r) => seasonOf(text(r.date)) === season), (r) => totalsOf(r).total),
      paid: sum(receipts.filter((r) => seasonOf(text(r.date)) === season), (r) => num(r.amount)),
      latest: [...billed, ...receipts].filter((r) => seasonOf(text(r.date)) === season).map((r) => text(r.date)).sort().pop() ?? "",
    }))
    .sort((a, b) => (a.latest < b.latest ? 1 : -1));

  const items = new Map<string, { qty: number; value: number }>();
  billed.forEach((row) =>
    linesOf(row).forEach((line) => {
      const entry = items.get(line.product) ?? { qty: 0, value: 0 };
      entry.qty += num(line.qty);
      entry.value += lineTaxable(line) + lineTax(line);
      items.set(line.product, entry);
    }),
  );
  const favourites = [...items.entries()].sort((a, b) => b[1].value - a[1].value).slice(0, 5);
  const favPeak = Math.max(1, ...favourites.map(([, v]) => v.value));

  const details: [string, string][] = [
    ["Mobile", text(customer.phone)],
    ["Father's or husband's name", text(customer.fatherName)],
    ["Village or town", text(customer.village)],
    ["Mandal", text(customer.mandal)],
    ["District", text(customer.district)],
    ["Land held", customer.landAcres ? `${num(customer.landAcres)} acres` : ""],
    ["Main crops", text(customer.crops)],
    ["GSTIN", text(customer.gstin)],
    ["Customer since", firstBill ? date(firstBill.date) : ""],
    ["Last bought", last ? `${date(last.date)} (${-daysUntil(last.date, today)} days ago)` : ""],
    ["Days allowed to pay", num(customer.creditDays) ? `${num(customer.creditDays)} days` : "Cash only"],
    ["Last season settlement", customer.lastSettled ? date(customer.lastSettled) : ""],
  ];

  return (
    <>
      <button className="ag-link ag-back ag-noprint" onClick={onBack}>
        <ArrowLeft size={15} /> All customers
      </button>

      <header className="ag-profile">
        {customer.photo ? <img className="ag-profile-photo" src={text(customer.photo)} alt={`Photo of ${name}`} /> : <span className="ag-avatar ag-avatar-lg">{name.slice(0, 1)}</span>}
        <div className="ag-grow">
          <h1>
            {name} <Pill value={text(customer.type)} tone="plain" />
            {customer.status === "Blocked" && <Pill value="Blocked" />}
          </h1>
          <p>
            {customer.phone ? (
              <span>
                <Phone size={14} /> {text(customer.phone)}
              </span>
            ) : null}
            {customer.village ? (
              <span>
                <MapPin size={14} /> {[customer.village, customer.mandal, customer.district].map(text).filter(Boolean).join(", ")}
              </span>
            ) : null}
            {customer.type === "Farmer" && (customer.landAcres || customer.crops) ? (
              <span>
                <Sprout size={14} /> {customer.landAcres ? `${num(customer.landAcres)} acres` : ""}
                {customer.landAcres && customer.crops ? ", " : ""}
                {text(customer.crops)}
              </span>
            ) : null}
          </p>
        </div>
        <div className="ag-actions ag-noprint">
          <button className="ag-btn ag-btn-primary" onClick={() => go("new-sale", false, { customer: name })}>
            <ShoppingCart size={16} /> New sale
          </button>
          <button className="ag-btn ag-btn-soft" disabled={balance <= 0} onClick={() => go("receipts", true, { customer: name, amount: balance })}>
            <HandCoins size={16} /> Receive payment
          </button>
          <button className="ag-btn ag-btn-soft" onClick={() => go("cash-advances", true, { customer: name })}>
            <Banknote size={16} /> Lend cash
          </button>
          <button className="ag-btn ag-btn-soft" disabled={balance <= 0} onClick={() => go("season", false, { customer: name })}>
            <Sprout size={16} /> Settle season
          </button>
          <button className="ag-btn ag-btn-soft" onClick={() => ui.print(statementDoc(store, "customer", name))}>
            <Printer size={16} /> Statement
          </button>
          <button className="ag-btn ag-btn-soft" onClick={onEdit}>
            <Pencil size={16} /> Edit
          </button>
        </div>
      </header>

      {/* ---------- Money at a glance ---------- */}
      <div className="ag-kpis">
        <div className="ag-kpi ag-kpi-blue">
          <span className="ag-kpi-label">Total bought</span>
          <b>{money(lifetime)}</b>
          <small>
            {billed.length} {billed.length === 1 ? "bill" : "bills"}, average {money(billed.length ? Math.round(lifetime / billed.length) : 0)}
          </small>
        </div>
        <div className="ag-kpi ag-kpi-green">
          <span className="ag-kpi-label">Total paid</span>
          <b>{money(paid)}</b>
          <small>
            {receipts.length} {receipts.length === 1 ? "receipt" : "receipts"}
            {lifetime + cashLent > 0 ? `, ${Math.round((paid / (lifetime + cashLent)) * 100)}% of what was owed` : ""}
          </small>
        </div>
        <div className={`ag-kpi ${balance > 0 ? "ag-kpi-red" : "ag-kpi-green"}`}>
          <span className="ag-kpi-label">Due now</span>
          <b>{money(balance)}</b>
          <small>
            {customer.promiseDate && balance > 0
              ? `promised by ${date(customer.promiseDate)}${daysUntil(customer.promiseDate) < 0 ? `, ${-daysUntil(customer.promiseDate)} days late` : ""}`
              : overdue
                ? `${overdue} ${overdue === 1 ? "bill is" : "bills are"} past ${num(customer.creditDays)} days`
                : balance > 0
                  ? "all within the credit period"
                  : "nothing to collect"}
          </small>
        </div>
        <div className="ag-kpi ag-kpi-amber">
          <span className="ag-kpi-label">Credit limit</span>
          <b>{limit > 0 ? money(limit) : "Cash only"}</b>
          {limit > 0 ? (
            <>
              <span className={`ag-meter ${used >= 100 ? "ag-meter-bad" : "ag-meter-primary"}`}>
                <i style={{ width: `${used}%` }} />
              </span>
              <small>
                {Math.round(used)}% used, {money(Math.max(0, limit - balance))} left
              </small>
            </>
          ) : (
            <small>no credit allowed</small>
          )}
        </div>
      </div>

      {/* ---------- Details and the make-up of the due ---------- */}
      <div className="ag-two-col">
        <section className="ag-card">
          <header className="ag-card-head">
            <h2>Customer details</h2>
          </header>
          <dl className="ag-details">
            {details.map(([label, value]) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>{value || <span className="ag-dim">Not entered</span>}</dd>
              </div>
            ))}
            <div>
              <dt>Aadhaar</dt>
              <dd>
                {maskAadhaar(customer.aadhaarNo) || <span className="ag-dim">Not entered</span>}
                {customer.aadhaarPhoto ? (
                  <button className="ag-link ag-noprint" onClick={() => setShowCard(true)}>
                    View card
                  </button>
                ) : null}
              </dd>
            </div>
          </dl>
          {(!customer.photo || !customer.aadhaarNo) && (
            <button className="ag-link ag-card-foot ag-noprint" onClick={onEdit}>
              Add {!customer.photo ? "photo" : ""}
              {!customer.photo && !customer.aadhaarNo ? " and " : ""}
              {!customer.aadhaarNo ? "Aadhaar" : ""}
            </button>
          )}
        </section>

        <div className="ag-dash-side">
          <section className="ag-card">
            <header className="ag-card-head">
              <h2>How the due of {money(balance)} is made up</h2>
            </header>
            <ul className="ag-ageing">
              {ageing.map((bucket, index) => (
                <li key={bucket.label} className={bucket.value > 0 ? `ag-age-${index}` : ""}>
                  <span>Bills {bucket.label.toLowerCase()} old</span>
                  <b className="ag-num">{money(bucket.value)}</b>
                </li>
              ))}
            </ul>
            <dl className="ag-ledger ag-ledger-tight">
              <div>
                <dt>Cash lent in hand, all time</dt>
                <dd>{money(cashLent)}</dd>
              </div>
              {opening !== 0 && (
                <div>
                  <dt>Opening balance when the account was added</dt>
                  <dd>{money(opening)}</dd>
                </div>
              )}
            </dl>
          </section>
          <section className="ag-card ag-table-card">
            <header className="ag-card-head ag-card-head-pad">
              <h2>Season by season</h2>
            </header>
            {seasons.length === 0 ? (
              <Empty title="No purchases yet" />
            ) : (
              <table className="ag-table">
                <thead>
                  <tr>
                    <th>Season</th>
                    <th className="ag-r">Bought</th>
                    <th className="ag-r">Paid</th>
                    <th className="ag-r">Paid %</th>
                  </tr>
                </thead>
                <tbody>
                  {seasons.map((entry) => (
                    <tr key={entry.season}>
                      <td className="ag-strong">{entry.season}</td>
                      <td className="ag-r ag-num">{money(entry.bought)}</td>
                      <td className="ag-r ag-num ag-tone-good">{money(entry.paid)}</td>
                      <td className="ag-r ag-num">{entry.bought ? `${Math.min(999, Math.round((entry.paid / entry.bought) * 100))}%` : "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>
        </div>
      </div>

      {/* ---------- Ledger ---------- */}
      <section className="ag-card ag-table-card">
        <header className="ag-card-head ag-card-head-pad">
          <div>
            <h2>Ledger</h2>
            <p className="ag-card-sub">Every bill, payment, cash advance and settlement, with the balance after each. Newest first.</p>
          </div>
          <button className="ag-btn ag-btn-soft ag-noprint" onClick={() => ui.print(statementDoc(store, "customer", name))}>
            <Printer size={16} /> Print ledger
          </button>
        </header>
        {ledger.length === 0 ? (
          <Empty title="No entries yet">{balance > 0 ? "The due was entered as an opening balance." : "Bills and payments appear here as you save them."}</Empty>
        ) : (
          <div className="ag-table-scroll ag-table-short">
            <table className="ag-table">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Particulars</th>
                  <th className="ag-r">Added to due</th>
                  <th className="ag-r">Received or reduced</th>
                  <th className="ag-r">Balance</th>
                </tr>
              </thead>
              <tbody>
                {[...ledger].reverse().map((entry, index) => (
                  <tr key={index}>
                    <td>{date(entry.date)}</td>
                    <td className="ag-strong">{entry.what}</td>
                    <td className="ag-r ag-num">{entry.added ? money(entry.added) : ""}</td>
                    <td className="ag-r ag-num ag-tone-good">{entry.settled ? money(entry.settled) : ""}</td>
                    <td className={`ag-r ag-num ag-strong ${entry.balance > 0 ? "ag-tone-bad" : ""}`}>{money(Math.round(entry.balance))}</td>
                  </tr>
                ))}
                {opening !== 0 && (
                  <tr>
                    <td />
                    <td className="ag-dim">Opening balance</td>
                    <td />
                    <td />
                    <td className="ag-r ag-num">{money(Math.round(opening))}</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* ---------- Bills and buying habits ---------- */}
      <div className="ag-two-col">
        <section className="ag-card ag-table-card">
          <header className="ag-card-head ag-card-head-pad">
            <h2>Bills</h2>
            <small>Click a bill to print it</small>
          </header>
          {invoices.length === 0 ? (
            <Empty title="No bills yet" />
          ) : (
            <div className="ag-table-scroll ag-table-short">
              <table className="ag-table">
                <thead>
                  <tr>
                    <th>Invoice</th>
                    <th>Date</th>
                    <th className="ag-r">Amount</th>
                    <th className="ag-r">Balance</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {invoices.map((row) => (
                    <tr key={row.id} className={row.status === "Cancelled" ? "ag-row-void" : ""} onClick={() => ui.print(buildDoc("sales-invoices", row, store)!)}>
                      <td>
                        <span className="ag-id">{text(row.no)}</span>
                      </td>
                      <td>{date(row.date)}</td>
                      <td className="ag-r ag-num ag-strong">{money(totalsOf(row).total)}</td>
                      <td className={`ag-r ag-num ${dueOf(row) > 0 ? "ag-tone-bad" : ""}`}>{dueOf(row) > 0 ? money(dueOf(row)) : "Nil"}</td>
                      <td>
                        <Pill value={text(row.status)} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
        <section className="ag-card">
          <header className="ag-card-head">
            <h2>What they buy most</h2>
          </header>
          {favourites.length === 0 ? (
            <Empty title="No purchases yet" />
          ) : (
            <ul className="ag-split">
              {favourites.map(([product, entry]) => (
                <li key={product}>
                  <span>
                    <b>{product}</b>
                    <small>{entry.qty} bought</small>
                  </span>
                  <span className="ag-meter ag-meter-primary">
                    <i style={{ width: `${(entry.value / favPeak) * 100}%` }} />
                  </span>
                  <b className="ag-num">{moneyShort(entry.value)}</b>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      {showCard && (
        <Modal title={`Aadhaar card of ${name}`} onClose={() => setShowCard(false)}>
          <img className="ag-card-image" src={text(customer.aadhaarPhoto)} alt={`Aadhaar card of ${name}`} />
          <p>Number: {maskAadhaar(customer.aadhaarNo) || "not entered"}</p>
        </Modal>
      )}
    </>
  );
}
