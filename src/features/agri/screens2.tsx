import {shopFarmerIdProblem,shopFarmerIdValue} from "./shop-farmer-id";
import { paddyPurchaseEvents,paddyKgByFarmer,paddyTonnesLabel,paddyWeightTitle } from "./farmer-paddy-tonnes";
import {createInvoiceDatePreference,readInvoiceDatePreference,resolveInvoiceCustomRange,invoiceDatePreferenceKey,type InvoiceDatePreference} from "./invoice-date-filter";
import {historicalSourceCredits} from "./historical-firm-balance";
import {invoiceSearchMatches} from "./invoice-grid-utils";
import {safeCsvCell} from "./spreadsheet-safety";
import { isPaddyReceipt, cropAllocationIndex, CROP_MODE } from "./paddy-settlement";
import { farmerPostingProblem } from "./farmer-safeguards";
import { dailySalesSummary, postedSalesRows } from "./invoice-grid-utils";
import { boundedPage } from "./bulk-performance";
import { ALL_VILLAGES, MISSING_VILLAGE, villageKey, villageLabel, villageMatches, farmerBalances, farmerMatchesSearch, farmerDueStatus, farmerAgeingBucket, farmerLedgerCSV, trendDateMatches, farmerTrendBuckets, isValidLedgerDate } from "./farmer-ledger-analytics";
import { ArrowDownRight, ArrowLeft, ArrowUpRight, Banknote, Bell, Building2, CalendarDays, Check, ChevronDown, ChevronLeft, ChevronRight, Download, Ellipsis, Clock3, HandCoins, Landmark, LayoutGrid, List, MapPin, Pencil, Phone, Plus, Printer, Search, Settings, ShoppingCart, CreditCard, ReceiptText, Sprout, Wallet, Palette, Ban, Contrast, Table2, Wheat, CloudRain, LayoutDashboard, CheckCheck, Split, Timer, CircleX, Filter, BookOpen, CheckCircle2, Trophy, Target, Users, Columns2, Rows3, History, Undo2 } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import { addDays, date, daysUntil, dueOf, lineTax, lineTaxable, linesOf, live, money, moneyShort, nextNumber, num, seasonOf as seasonOfDate, sum, text, todayIso, totalsOf, uid, whatsappLink , displayPartyName } from "./format";
import { FirmSetupDialog } from "./firm-setup";
import { NewFarmerEntry, RangeCalendar } from "./new-farmer";
import { ledgerBill, ledgerBillTotals, invoiceCashReceived, invoiceAccountAfter, invoiceNonCashSettled } from "./farmer-ledger-model";
import "./farmer-ledger-reference.css";
import { InsideLedger, CollectModal } from "./inside-ledger";
import {ledgerBillClass,ledgerLineClass} from "./inside-ledger-ui";
import { PAY_MODES, moduleById } from "./modules";
import { buildDoc, statementDoc, statementEntries, PrintSheet } from "./print";
import { RecordsScreen } from "./record-screen";
import type { ScreenProps } from "./shell";
import type { Row } from "./types";
import {invoicePaymentStatus,importedPaymentLabel} from "./imported-invoice-status";
import { Empty, FitAmount, Modal, Pill, RowMenu } from "./ui";
import { actionsFor } from "./actions";
import { HistoricalCancelModal } from "./historical-cancel-ui";
import { historicalCancellationOf } from "./historical-cancel";
import officialUpiLogo from "./upi-official.svg";
import "./muse-counter.css";
import { MuseSelect, MuseDatePicker } from "./muse-controls";
import { WhatsAppBill } from "./whatsapp-bill";
import { readWaFormat, waRecipient, type WaFormat } from "./whatsapp-bill-model";
import { hasInvoiceReturn, invoiceReturnAmount, matchesInvoiceStatus, countInvoiceStatus } from "./invoice-return-status";
import { matchesInvoiceMode, isSplitPayment, summarizeSelection, receivedByMode, importedVerifiedModeLabel, invoiceModeReceiptIndex, scopedPrintRows, printableGridColumns, readInvoiceGridReturn, invoiceCalendarPlacement } from "./invoice-grid-utils";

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
    case "Yesterday": {
      const yesterday = addDays(today, -1);
      return [yesterday, yesterday];
    }
    case "Last 30 days":
      return [addDays(today, -29), today];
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


type InvoiceColumn = "invoice"|"products"|"farmer"|"village"|"phone"|"date"|"payment"|"amount"|"paid"|"balance"|"status"|"saleType"|"items"|"gst"|"actions";
const INVOICE_COLUMNS: {key:InvoiceColumn;label:string;right?:boolean}[] = [
 {key:"invoice",label:"Invoice"},{key:"products",label:"Products"},{key:"farmer",label:"Farmer"},{key:"phone",label:"Phone"},{key:"village",label:"Village"},
 {key:"date",label:"Date"},{key:"payment",label:"Payment"},{key:"amount",label:"Amount",right:true},{key:"paid",label:"Paid",right:true},
 {key:"balance",label:"Balance",right:true},{key:"status",label:"Status"},{key:"saleType",label:"Sale type"},{key:"items",label:"Items"},
 {key:"gst",label:"GST",right:true},{key:"actions",label:"Actions"}];
const DEFAULT_INVOICE_COLUMNS: InvoiceColumn[] = ["invoice","farmer","village","date","payment","amount","balance","status","actions"];
// Fixed pixel widths: selecting every field in Settings never squeezes or
// re-aligns existing columns — extra fields extend the table and the side
// scrollbar moves across them.
const INVOICE_COLUMN_WIDTHS: Record<InvoiceColumn, number> = {
  invoice:128, products:195, farmer:154, village:132, phone:116, date:106, payment:104,
  amount:98, paid:98, balance:98, status:106, saleType:100, items:78, gst:98, actions:170,
};
const INVOICE_COLUMNS_KEY = "agriledger-sales-grid-columns";
const INVOICE_WIDTHS_KEY = "agriledger-sales-grid-widths";
// Protect the content's legibility, even when loading older saved custom widths.
const INVOICE_MIN_WIDTHS: Record<InvoiceColumn, number> = {
  invoice:118, products:160, farmer:142, village:128, phone:108, date:100, payment:98,
  amount:90, paid:90, balance:92, status:100, saleType:90, items:72, gst:90, actions:170,
};
const clampInvoiceWidth = (key:InvoiceColumn,value:number) => Math.min(600, Math.max(INVOICE_MIN_WIDTHS[key], Math.round(value)));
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

/** Original cash mark: green rupee banknote. */
export function CashIcon({ size = 20 }: { size?: number }) {
  return (
    <svg width={size} height={size * 0.72} viewBox="0 0 40 29" role="img" aria-label="Cash" className="ag-cash-icon">
      <rect x="1.5" y="2.5" width="37" height="24" rx="4" fill="#16a34a" />
      <rect x="5" y="6" width="30" height="17" rx="2.5" fill="none" stroke="#bbf7d0" strokeWidth="1.6" />
      <circle cx="20" cy="14.5" r="6.2" fill="#dcfce7" />
      <text x="20" y="19" textAnchor="middle" fontFamily="Arial, Helvetica, sans-serif" fontSize="11" fontWeight="900" fill="#15803d">₹</text>
      <circle cx="8.5" cy="9.5" r="1.4" fill="#bbf7d0" /><circle cx="31.5" cy="19.5" r="1.4" fill="#bbf7d0" />
    </svg>
  );
}

/** Original bank mark: blue bank building with columns. */
export function BankIcon({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 36 36" role="img" aria-label="Bank" className="ag-bank-icon">
      <path d="M18 3 33 12H3Z" fill="#2563eb" />
      <circle cx="18" cy="9" r="2" fill="#dbeafe" />
      <rect x="5" y="14" width="4" height="12" rx="1" fill="#3b82f6" />
      <rect x="12" y="14" width="4" height="12" rx="1" fill="#3b82f6" />
      <rect x="20" y="14" width="4" height="12" rx="1" fill="#3b82f6" />
      <rect x="27" y="14" width="4" height="12" rx="1" fill="#3b82f6" />
      <rect x="3" y="28" width="30" height="3.5" rx="1.5" fill="#1d4ed8" />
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
const INVOICE_THEMES: { value: InvoiceTheme; name: string; desc: string }[] = [
  { value: "A", name: "Table", desc: "Full grid, all columns" },
  { value: "D", name: "Split Receipt", desc: "Bill list + full receipt side" },
  { value: "AD", name: "Table+Receipt", desc: "Table top, receipt below" },
  { value: "B", name: "Farmer First", desc: "One card per farmer, balance first" },
  { value: "C", name: "Timeline", desc: "Bills day by day, newest first" },
];
const invoiceThemeIcon = (value: InvoiceTheme, size = 20) =>
  value === "A" ? <Table2 size={size} /> : value === "D" ? <Columns2 size={size} /> : value === "AD" ? <ReceiptText size={size} /> : value === "B" ? <Users size={size} /> : <History size={size} />;
const INVOICE_THEME_KEY = "agriledger-sales-invoice-theme";

function SalesLiveClock({onDayChange}:{onDayChange:(date:string)=>void}){
 const [now,setNow]=useState(()=>new Date());const dayRef=useRef(todayIso());
 useEffect(()=>{const timer=window.setInterval(()=>{setNow(new Date());const day=todayIso();if(day!==dayRef.current){dayRef.current=day;onDayChange(day);}},1000);return()=>window.clearInterval(timer);},[onDayChange]);
 return <div className="ag-d4-datetime" aria-label="Today date and live time"><span className="ag-d4-clock"><Clock3 size={20}/></span><b>{now.toLocaleDateString("en-IN",{timeZone:"Asia/Kolkata",weekday:"short",day:"numeric",month:"short",year:"numeric"})}</b><span>{now.toLocaleTimeString("en-IN",{timeZone:"Asia/Kolkata",hour:"numeric",minute:"2-digit",second:"2-digit"})} · IST</span><span className="ag-d4-live"><i/> Live</span></div>;
}

export function SalesInvoices(props: PageProps) {
  const { api, go, ui } = props;
  const [restore] = useState(()=>readInvoiceGridReturn(props.prefill?.invoiceGridRestore));
  const [theme, setTheme] = useState<InvoiceTheme>(() => {
    if (typeof window === "undefined") return "A";
    const saved = window.localStorage.getItem(INVOICE_THEME_KEY);
    return INVOICE_THEMES.some((t) => t.value === saved) ? (saved as InvoiceTheme) : "A";
  });
  const [selectedId, setSelectedId] = useState(restore?.selectedId??"");
  const [editId, setEditId] = useState("");
  const [previewId, setPreviewId] = useState(text(props.prefill?.previewInvoiceId));
  const [collectId, setCollectId] = useState("");
  const [historicalCancelId,setHistoricalCancelId]=useState(text(props.prefill?.historicalCancelInvoiceId));
  const [artHeader, setArtHeader] = useState(()=>{try{return localStorage.getItem("agri-sales-art-header-v2")!=="false"}catch{return true}});
  const [query, setQuery] = useState(restore?.query??text(props.prefill?.query));
  const [columns, setColumns] = useState<InvoiceColumn[]>(() => {
    if (typeof window === "undefined") return DEFAULT_INVOICE_COLUMNS;
    try { const saved = JSON.parse(window.localStorage.getItem(INVOICE_COLUMNS_KEY) ?? "[]") as string[];
      const valid = saved.filter((c): c is InvoiceColumn => INVOICE_COLUMNS.some(d=>d.key===c));
      return valid.length ? [...valid.filter(c=>c!=="actions"), ...(valid.includes("actions")?["actions" as InvoiceColumn]:[])] : DEFAULT_INVOICE_COLUMNS; } catch { return DEFAULT_INVOICE_COLUMNS; }
  });
  const [columnWidths, setColumnWidths] = useState<Partial<Record<InvoiceColumn,number>>>(() => {
    if (typeof window === "undefined") return {};
    try {
      const raw = JSON.parse(window.localStorage.getItem(INVOICE_WIDTHS_KEY) ?? "{}") as Record<string,unknown>;
      if (!raw || typeof raw !== "object") return {};
      const widths: Partial<Record<InvoiceColumn,number>> = {};
      for (const col of INVOICE_COLUMNS) {
        const val = raw[col.key];
        if (col.key !== "actions" && typeof val === "number" && Number.isFinite(val)) widths[col.key] = clampInvoiceWidth(col.key,val);
      }
      return widths;
    } catch { return {}; }
  });
  const resizeColumn = useRef<{ key: InvoiceColumn; x: number; width: number } | null>(null);
  const widthOfColumn = (key:InvoiceColumn) => key === "actions" ? INVOICE_COLUMN_WIDTHS.actions : columnWidths[key] ?? INVOICE_COLUMN_WIDTHS[key];
  const setInvoiceColumnWidth = (key:InvoiceColumn, value:number) => {
    if (key !== "actions" && Number.isFinite(value)) setColumnWidths(prev => ({...prev,[key]:clampInvoiceWidth(key,value)}));
  };
  useEffect(() => { window.localStorage.setItem(INVOICE_WIDTHS_KEY, JSON.stringify(columnWidths)); }, [columnWidths]);
  const [gridSettings, setGridSettings] = useState(false);
  const [dragCol, setDragCol] = useState<InvoiceColumn|null>(null);
  const [calendarOpen, setCalendarOpen] = useState(false);
  const calendarTrigger = useRef<HTMLButtonElement>(null);
  const [calendarPlacement,setCalendarPlacement]=useState({left:12,top:12,maxHeight:420,width:352});
  const positionCalendar=useCallback(()=>{
    const trigger=calendarTrigger.current;if(!trigger)return;
    const rect=trigger.getBoundingClientRect();
    const rawZoom=getComputedStyle(document.documentElement).zoom||"1";
    const zoom=(Number.parseFloat(rawZoom)||1)/(rawZoom.endsWith("%")?100:1);
    const next=invoiceCalendarPlacement(rect,window.innerWidth,window.innerHeight,zoom);
    setCalendarPlacement(prev=>Object.keys(next).every(k=>prev[k as keyof typeof prev]===next[k as keyof typeof next])?prev:next);
  },[]);
  useEffect(() => {
    if (!calendarOpen) return;
    positionCalendar();
    window.addEventListener("resize", positionCalendar);
    window.addEventListener("scroll", positionCalendar, true);
    return () => { window.removeEventListener("resize", positionCalendar); window.removeEventListener("scroll", positionCalendar, true); };
  }, [calendarOpen, positionCalendar]);
  const [printPreview, setPrintPreview] = useState(false);
  const [printScope,setPrintScope]=useState<"selected"|"page"|"filtered">("filtered");
  const [waFormatOpen, setWaFormatOpen] = useState(() => typeof window !== "undefined" && new URLSearchParams(window.location.search).get("wa") === "1");
  const [waFormat, setWaFormat] = useState<WaFormat>(() => { try { return readWaFormat(localStorage.getItem("agri-wa-format")); } catch { return "Photo Bill"; } });
  const [waBillId, setWaBillId] = useState("");
  const [waAsk, setWaAsk] = useState(()=>{try{return localStorage.getItem("agri-wa-ask")!=="false"}catch{return true}});
  const [modesOpen, setModesOpen] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [seasonOpen, setSeasonOpen] = useState(false);
  const [viewOpen, setViewOpen] = useState(false);
  const [villageFilter, setVillageFilter] = useState(restore?.villageFilter??"All");
  const closeSalesDropdowns = (except = "") => { if(except!=="calendar")setCalendarOpen(false); if(except!=="modes")setModesOpen(false); if(except!=="filters")setFiltersOpen(false); if(except!=="settings")setGridSettings(false); if(except!=="season")setSeasonOpen(false); if(except!=="view")setViewOpen(false); };
  useEffect(()=>{ const down=(e:MouseEvent)=>{ const t=e.target as HTMLElement; if(!t.closest(".ag-small-cal-wrap,.ag-invoice-cal,.ag-modes-wrap,.ag-filters-wrap,.ag-grid-settings-wrap,.ag-dd-menu,.ag-season-wrap,.ag-view-wrap,.ag-muse-pop")) closeSalesDropdowns(); }; const esc=(e:KeyboardEvent)=>{ if(e.key==="Escape"&&!document.querySelector(".ag-muse-pop")) closeSalesDropdowns(); }; document.addEventListener("mousedown",down); document.addEventListener("keydown",esc); return ()=>{document.removeEventListener("mousedown",down);document.removeEventListener("keydown",esc);}; },[]);

  useEffect(()=>{ const key=(e:KeyboardEvent)=>{ if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==="k"){ e.preventDefault(); document.getElementById("ag-sales-search")?.focus(); } }; document.addEventListener("keydown",key); return ()=>document.removeEventListener("keydown",key); },[]);
  const [sort, setSort] = useState<{key:InvoiceColumn;dir:1|-1}>(()=>restore&&INVOICE_COLUMNS.some(c=>c.key===restore.sort.key)?{key:restore.sort.key as InvoiceColumn,dir:restore.sort.dir}:{key:"date",dir:-1});
  const [page, setPage] = useState(restore?.page??1);
  const [perPage, setPerPage] = useState(restore?.perPage??8);
  const [checked, setChecked] = useState<string[]>(restore?.checked??[]);
  const [remindersOpen, setRemindersOpen] = useState(false);
  useEffect(()=>{ window.localStorage.setItem(INVOICE_COLUMNS_KEY, JSON.stringify(columns)); },[columns]);
  useEffect(() => {
    window.localStorage.setItem(INVOICE_THEME_KEY, theme);
  }, [theme]);
  useEffect(() => {
    if (!editId) return;
    const timer = window.setTimeout(() => setEditId(""), 0);
    return () => window.clearTimeout(timer);
  }, [editId]);
  const [today,setToday]=useState(todayIso);
  const datePrefKey=invoiceDatePreferenceKey(api,api.firmId||"main");
  const loadDatePreference=():InvoiceDatePreference=>{
    try {const saved=readInvoiceDatePreference(JSON.parse(localStorage.getItem(datePrefKey)||"null"));if(saved)return saved;}catch{}
    return createInvoiceDatePreference("Today",null,[today,today],today);
  };
  const [datePref,setDatePref]=useState<InvoiceDatePreference>(()=>restore?
    readInvoiceDatePreference(restore)??createInvoiceDatePreference(restore.period,restore.seasonKey,restore.custom,today,false):
    props.prefill?.query?createInvoiceDatePreference("All time",null,[today,today],today):
    props.prefill?.today?createInvoiceDatePreference("Today",null,[today,today],today):
    props.prefill?.salesDay?createInvoiceDatePreference("Custom",null,[text(props.prefill.salesDay),text(props.prefill.salesDay)],today,false):
    loadDatePreference());
  const {period,seasonKey,custom}=datePref;
  const datePrefKeyRef=useRef(datePrefKey);
  useEffect(()=>{if(datePrefKeyRef.current!==datePrefKey){datePrefKeyRef.current=datePrefKey;setDatePref(loadDatePreference());}},[datePrefKey]);
  useEffect(()=>{const refresh=()=>setToday(todayIso());const timer=window.setInterval(refresh,1000);window.addEventListener("focus",refresh);document.addEventListener("visibilitychange",refresh);return()=>{window.clearInterval(timer);window.removeEventListener("focus",refresh);document.removeEventListener("visibilitychange",refresh);}},[]);
  const applyDatePreference=(value:InvoiceDatePreference)=>{setDatePref(value);try{localStorage.setItem(datePrefKey,JSON.stringify(value));}catch{}};

  const [payMode, setPayMode] = useState(restore?.payMode??"All");
  const [saleType, setSaleType] = useState(restore?.saleType??"All"); const [status,setStatus]=useState(restore?.status??"All");
  const [ageBucket,setAgeBucket]=useState<number|null>(restore?.ageBucket??null);
  const ageRanges:[[number,number],[number,number],[number,number],[number,number]]=[[0,7],[8,30],[31,60],[61,9999]];
  const matchesAge=(row:Row)=>{if(ageBucket===null)return true;const [a,b]=ageRanges[ageBucket];const age=daysUntil(today,text(row.date));return row.status!=="Cancelled"&&dueOf(row)>0&&age>=a&&age<=b};
  const filterSignature=JSON.stringify([query,period,seasonKey,custom,payMode,saleType,villageFilter,status,ageBucket,theme]);
  const pageSignature=JSON.stringify([filterSignature,perPage,datePref.followToday||period==="Today"?today:""]);
  const lastPageSignature=useRef(pageSignature);
  useEffect(()=>{if(lastPageSignature.current!==pageSignature){lastPageSignature.current=pageSignature;setPage(1);}},[pageSignature]);
  useEffect(()=>{if(!restore)return;const frame=requestAnimationFrame(()=>{const main=document.querySelector(".ag-content");const grid=document.querySelector(".ag-grid-scroll");main?.scrollTo({top:restore.mainScroll});grid?.scrollTo({top:restore.gridScroll,left:restore.gridScrollLeft});});return()=>cancelAnimationFrame(frame);},[restore]);

  // Crop seasons replace FY: Kharif Jun–Oct, Rabi Nov–Mar, Summer Apr–May
  // (same ranges as seasonOf in format.ts). Current season first, then previous.
  const all = api.store["sales-invoices"] ?? [];
  const todaySales=useMemo(()=>dailySalesSummary(all,today,api.firmId||"main"),[all,today,api.firmId]);
  const {seasonOptions,earliestYear,latestYear} = useMemo(()=>{
    const y=Number(today.slice(0,4));let earliestYear=y-3,latestYear=y+1,latestDate=today;
    for(const row of all){const date=text(row.date).slice(0,10);if(!/^\d{4}-\d{2}-\d{2}$/.test(date))continue;const year=Number(date.slice(0,4));earliestYear=Math.min(earliestYear,year);latestYear=Math.max(latestYear,year);if(date>latestDate)latestDate=date;}
    const list: { key: string; name: string; from: string; to: string; months: string }[] = [];
    for (let yr = latestYear; yr >= earliestYear - 1; yr--) {
      list.push({ key: `rabi-${yr}`, name: `Rabi ${yr}–${String(yr + 1).slice(2)}`, from: `${yr}-11-01`, to: `${yr + 1}-03-31`, months: `Nov ${yr} – Mar ${yr + 1}` });
      list.push({ key: `kharif-${yr}`, name: `Kharif ${yr}`, from: `${yr}-06-01`, to: `${yr}-10-31`, months: `Jun – Oct ${yr}` });
      list.push({ key: `summer-${yr}`, name: `Summer ${yr}`, from: `${yr}-04-01`, to: `${yr}-05-31`, months: `Apr – May ${yr}` });
    }
    return {seasonOptions:list.filter((o) => o.from <= latestDate).sort((a, b) => b.from.localeCompare(a.from)),earliestYear,latestYear};
  },[all,today]);
  const currentSeason = seasonOptions.find(o => o.from <= today && o.to >= today);
  const selectedSeason = seasonOptions.find((o) => o.key === seasonKey) ?? null;
  const shownSeason = selectedSeason;
  const [from, to] = period === "Season" && selectedSeason ? [selectedSeason.from, selectedSeason.to] as [string, string] : period === "Custom" ? resolveInvoiceCustomRange(datePref,today) : rangeOf(period, today);
  const seasonForRange = (start: string, end: string) => seasonOptions.find(o => start >= o.from && end <= o.to)?.key ?? null;
  const dateScopeLabel = period === "Season" ? selectedSeason?.name ?? "All seasons" : period === "Custom" ? "Custom dates" : period === "All time" ? "All seasons" : period;
  const cropLinks=useMemo(()=>cropAllocationIndex(all,api.store.receipts??[]),[all,api.store.receipts]);
  const cropPaid=(row:Row)=>cropLinks.get(row.id)?.amount??0;
  const modeReceiptIndex=useMemo(()=>invoiceModeReceiptIndex(api.store.receipts??[]),[api.store.receipts]);
  const directByInvoice=useMemo(()=>new Map((api.store["vyapar-direct-payments"]??[]).filter(r=>r.billId).map(r=>[text(r.billId),r])),[api.store["vyapar-direct-payments"]]);
  const matchesMode=useCallback((row:Row,mode:string)=>mode===CROP_MODE?(cropLinks.get(row.id)?.amount??0)>0:matchesInvoiceMode(row,mode,row.sourceImport===true?modeReceiptIndex(row):[],directByInvoice.get(row.id)),[cropLinks,modeReceiptIndex,directByInvoice]);
  const customerLookup=useMemo(()=>new Map((api.store.customers??[]).map(c=>[text(c.name),c])),[api.store.customers]);
  const customerOfEarly = (row: Row) => customerLookup.get(text(row.customer));
  const filter = useCallback(
    (row: Row) =>
      text(row.date).slice(0,10) >= from && text(row.date).slice(0,10) <= to && matchesMode(row,payMode) && (saleType === "All" || row.saleType === saleType) && (villageFilter === "All" || (villageFilter === "__none" ? !text(customerOfEarly(row)?.village) : text(customerOfEarly(row)?.village) === villageFilter)) && matchesInvoiceStatus(row,status,api.store) && matchesAge(row),
    [from, to, payMode, saleType, villageFilter, status, ageBucket, today, api.store,matchesMode],
  );

  type InvoiceCategory = "F" | "P" | "S" | "Other" | "Unknown";
  const categoryLabels: Record<InvoiceCategory,string> = { F: "Fertilizer", P: "Pesticide", S: "Seed", Other: "Other", Unknown: "Category not available" };
  const normalizeCategory = (value: unknown): InvoiceCategory => {
    const key = text(value).trim().toLowerCase();
    if (["f","fertilizer","fertilizers","fertiliser","fertilisers"].includes(key)) return "F";
    if (["p","pesticide","pesticides"].includes(key)) return "P";
    if (["s","seed","seeds"].includes(key)) return "S";
    return key === "other" || key === "others" ? "Other" : "Unknown";
  };
  const productCategoryByName = useMemo(() => {
    const map = new Map<string,InvoiceCategory>();
    for (const product of api.store.products ?? []) {
      const category = normalizeCategory(product.category);
      for (const raw of [product.id, product.name]) {
        const key = text(raw).trim().toLowerCase();
        if (!key) continue;
        map.set(key, map.has(key) && map.get(key) !== category ? "Unknown" : category);
      }
    }
    return map;
  }, [api.store.products]);
  const invoiceCategories = (row: Row): InvoiceCategory[] => {
    if(row.sourceImport===true){
      const kind=ledgerBillClass(row,api.store.products??[]);
      if(kind==="Mixed")return Array.from(new Set(linesOf(row).map(line=>normalizeCategory(ledgerLineClass(line,api.store.products??[],row)))));
      return [normalizeCategory(kind)];
    }
    const codes = linesOf(row).map(line => {
      const captured = normalizeCategory((line as typeof line & {category?: unknown}).category);
      return captured !== "Unknown" ? captured : productCategoryByName.get(text(line.product).trim().toLowerCase()) ?? "Unknown";
    });
    return (["F","P","S","Other","Unknown"] as InvoiceCategory[]).filter(code => codes.includes(code) || (!codes.length && code === "Unknown"));
  };
  const matchesInvoiceSearch=(r:Row)=>invoiceSearchMatches(r,query,[r.sourceImport===true?importedPaymentLabel(r):r.payMode,...(r.sourceImport===true?[importedVerifiedModeLabel(r,modeReceiptIndex(r),directByInvoice.get(r.id))]:[r.sourcePaymentType]),customerOfEarly(r)?.village,...invoiceCategories(r).map(code=>categoryLabels[code])],customerOfEarly(r)?.phone);
  const modeBase = useMemo(()=>all.filter((row)=>(!api.bulkTest||matchesInvoiceSearch(row)) && ((period==="All time"&&row.sourceImport===true&&!row.date)||(text(row.date).slice(0,10)>=from && text(row.date).slice(0,10)<=to)) && (saleType==="All"||row.saleType===saleType) && (villageFilter==="All" || (villageFilter==="__none" ? !text(customerOfEarly(row)?.village) : text(customerOfEarly(row)?.village)===villageFilter))),[all,period,from,to,saleType,villageFilter,customerLookup,api.bulkTest,query,productCategoryByName,modeReceiptIndex,directByInvoice]);
  const modeOptionRows=api.bulkTest?modeBase.filter(r=>matchesAge(r)&&matchesInvoiceStatus(r,status,api.store)):modeBase;
  const rowsBase=useMemo(()=>modeBase.filter(row=>matchesMode(row,payMode)),[modeBase,payMode,matchesMode]);
  const agedRows=useMemo(()=>rowsBase.filter(matchesAge),[rowsBase,ageBucket,today]);
  const statusRows=useMemo(()=>agedRows.filter(row=>matchesInvoiceStatus(row,status,api.store)),[agedRows,status,api.store["sales-returns"]]);
  const rows=useMemo(()=>postedSalesRows(statusRows),[statusRows]);
  const statusCounts=useMemo(()=>new Map(["All","Paid","Partial","Credit","Returns","Cancelled"].map(value=>[value,countInvoiceStatus(agedRows,value,api.store)])),[agedRows,api.store["sales-returns"]]);
  const statusCount=(value:string)=>statusCounts.get(value)??0;
  const {total,returnedTotal,received,cropTotal,balance,pendingCount,pendingFarmers,creditRows,creditBalance,overdueCount}=useMemo(()=>{
    let total=0,returnedTotal=0,received=0,cropTotal=0,balance=0,pendingCount=0,creditBalance=0,overdueCount=0;const farmers=new Set<string>(),creditRows:Row[]=[];const overdueBefore=addDays(today,-30);
    for(const r of rows){const {billed,returned,due}=ledgerBill(r);total+=billed;returnedTotal+=returned;received+=Math.min(invoiceCashReceived(r),billed);cropTotal+=cropLinks.get(r.id)?.amount??0;balance+=due;if(due>0){pendingCount++;farmers.add(text(r.customer));if(invoicePaymentStatus(r)==="Credit"){creditRows.push(r);creditBalance+=due;}if(text(r.date)<overdueBefore)overdueCount++;}}
    return {total,returnedTotal,received,cropTotal,balance,pendingCount,pendingFarmers:farmers.size,creditRows,creditBalance,overdueCount};
  },[rows,cropLinks,today]);

  // Compare with the period of the same length just before this one.
  const length = period === "All time" ? 0 : daysUntil(to, from) + 1;
  const before=useMemo(()=>length?sum(live(all).filter(r=>text(r.date)>=addDays(from,-length)&&text(r.date)<from&&matchesMode(r,payMode)&&(saleType==="All"||r.saleType===saleType)),r=>ledgerBill(r).billed):0,[all,length,from,matchesMode,payMode,saleType]);
  const change = api.bulkTest&&query.trim()?null:before > 0 ? Math.round(((total - before) / before) * 100) : null;

  const label = period === "All time" ? "All time" : `${dateScopeLabel}, ${date(from)} to ${date(to)}`;


  const searchedRows=useMemo(()=>api.bulkTest?statusRows:statusRows.filter(matchesInvoiceSearch),[statusRows,query,customerLookup,productCategoryByName,api.bulkTest]);
  const sortValue = (row:Row,key:InvoiceColumn):string|number => {
    switch(key){ case "amount": return totalsOf(row).total; case "paid": return api.bulkTest?ledgerBill(row).settled:invoiceCashReceived(row); case "balance": return dueOf(row);
      case "gst": return totalsOf(row).tax; case "farmer": return text(row.customer); case "village": return text(customerOfEarly(row)?.village);
      case "invoice": return text(row.no); case "products": return itemsSummary(row); case "payment": return row.sourceImport===true?importedPaymentLabel(row):text(row.payMode); case "status": return invoicePaymentStatus(row);
      case "saleType": return text(row.saleType); case "items": return linesOf(row).length; default: return text(row.date); } };
  const visibleRows=useMemo(()=>searchedRows.map(row=>({row,value:sortValue(row,sort.key)})).sort((a,b)=>{const x=a.value,y=b.value;return (typeof x==="number"&&typeof y==="number"?x-y:String(x).localeCompare(String(y)))*sort.dir}).map(x=>x.row),[searchedRows,sort.key,sort.dir,customerLookup]);
  // The same filtered rows feed the grid, print and export; cancelled bills stay excluded from financial totals.
  const pageCount = Math.max(1, Math.ceil(visibleRows.length/perPage));
  const safePage = Math.min(page,pageCount);
  const pageRows = visibleRows.slice((safePage-1)*perPage, safePage*perPage);
  const {bills:selectedBills,active:selectedLive,total:selectedTotal,balance:selectedBalance}=useMemo(()=>summarizeSelection(visibleRows,checked),[visibleRows,checked]);
  const printRows=printPreview?scopedPrintRows(visibleRows,checked,safePage,perPage,printScope):[];
  const printScopeLabel=printScope==="selected"?"Selected invoices":printScope==="page"?"Current grid page":"All filtered invoices";
  const printColumns=printableGridColumns(columns,"invoice" as InvoiceColumn);
  const printActive=live(printRows),printTotal=sum(printActive,r=>totalsOf(r).total),printNet=ledgerBillTotals(printActive),printPaid=api.bulkTest?printNet.settled:sum(printActive,r=>Math.min(invoiceCashReceived(r),totalsOf(r).total)),printBalance=sum(printActive,dueOf);
  const printCancelled=printRows.length-printActive.length;
  const pageAllSelected = pageRows.length>0 && pageRows.every(row=>checked.includes(row.id));
  const pageSomeSelected = pageRows.some(row=>checked.includes(row.id)) && !pageAllSelected;
  const lastFilterSignature=useRef(filterSignature);
  useEffect(()=>{if(lastFilterSignature.current!==filterSignature){lastFilterSignature.current=filterSignature;setChecked([]);setRemindersOpen(false);}},[filterSignature]);
  const selected = visibleRows.find((r) => r.id === selectedId) ?? pageRows[0];
  const customerOf = (row: Row) => customerLookup.get(text(row.customer));
  const openCollect=(row:Row)=>{if(row.sourceImport===true){const farmer=customerOf(row);if(farmer?.sourceImport===true){setCollectId(row.id);return;}props.notify("Imported farmer account not found.");return;}const problem=farmerPostingProblem(api.store,row.customer,text(row.firmId)||api.firmId||"main");if(problem){props.notify(problem);return;}if(!customerOf(row)){props.notify("Farmer account not found.");return;}setCollectId(row.id);};
  const openWhatsapp=(row:Row)=>{setSelectedId(row.id);setWaBillId(row.id);setWaFormatOpen(true);};
  const openEdit=(row:Row)=>{if(row.sourceImport===true){go("new-sale",false,{viewHistoricalInvoiceId:row.id,invoiceGridReturn:{query,period,seasonKey,custom,followToday:datePref.followToday,followStart:datePref.followStart,payMode,saleType,status,villageFilter,ageBucket,sort,page:safePage,perPage,checked,selectedId:row.id}});return;}if(row.status!=="Cancelled"&&!hasInvoiceReturn(row,api.store)&&row.billKind!=="g-invoice"&&!(num(row.interest)>0&&row.interestIncluded!==true)){const main=document.querySelector(".ag-content"),grid=document.querySelector(".ag-grid-scroll");go("new-sale",false,{editInvoiceId:row.id,invoiceGridReturn:{query,period,seasonKey,custom,followToday:datePref.followToday,followStart:datePref.followStart,payMode,saleType,status,villageFilter,ageBucket,sort,page:safePage,perPage,checked,selectedId:row.id,mainScroll:main?.scrollTop??0,gridScroll:grid?.scrollTop??0,gridScrollLeft:grid?.scrollLeft??0}});return;}setSelectedId(row.id);setEditId(row.id);if(theme==="D"||theme==="AD")setTheme("A");};
  const openInvoiceRow=(row:Row)=>{if(row.sourceImport===true){openEdit(row);return;}if(row.status==="Cancelled"||hasInvoiceReturn(row,api.store)){setPreviewId(row.id);return;}openEdit(row);};
  const invoiceActions=(row:Row)=>actionsFor("sales-invoices",row,{...props,go:(id,startNew,values)=>{
    if(id==="sales-returns"||id==="e-invoices"){
      const main=document.querySelector(".ag-content"),grid=document.querySelector(".ag-grid-scroll");
      go(id,startNew,{...values,invoiceGridReturn:{query,period,seasonKey,custom,followToday:datePref.followToday,followStart:datePref.followStart,payMode,saleType,status,villageFilter,ageBucket,sort,page:safePage,perPage,checked,selectedId:row.id,mainScroll:main?.scrollTop??0,gridScroll:grid?.scrollTop??0,gridScrollLeft:grid?.scrollLeft??0}});
    }else go(id,startNew,values);
  },edit:()=>openEdit(row),previewInvoice:()=>setPreviewId(row.id),whatsappInvoice:()=>openWhatsapp(row),cancelHistoricalInvoice:()=>setHistoricalCancelId(row.id)});
  const themeToggle = (
    <span className="ag-theme-dropdown ag-view-wrap">
      <button type="button" className="ag-view-btn" aria-haspopup="listbox" aria-expanded={viewOpen} aria-label="Sales invoice theme"
        onClick={() => { closeSalesDropdowns("view"); setViewOpen((v) => !v); }}>
        {invoiceThemeIcon(theme, 18)}
        <span>{INVOICE_THEMES.find((t) => t.value === theme)?.name ?? "Table"}</span>
        <ChevronDown size={15} className={viewOpen ? "ag-rot" : ""} />
      </button>
      {viewOpen && (
        <span className="ag-view-panel" role="listbox" aria-label="Sales view">
          <span className="ag-view-head">SALES VIEW</span>
          <button type="button" className="ag-view-opt" onClick={()=>{setArtHeader(!artHeader);try{localStorage.setItem("agri-sales-art-header-v2",String(!artHeader))}catch{}setViewOpen(false)}}><span className="ag-view-ic"><Palette size={20}/></span><span className="ag-view-text"><b>{artHeader?"Muse header":"Artwork header"}</b><small>Switch header style</small></span></button>
          {INVOICE_THEMES.map((t) => (
            <button key={t.value} type="button" role="option" aria-selected={theme === t.value}
              className={`ag-view-opt${theme === t.value ? " ag-on" : ""}`}
              onClick={() => { setTheme(t.value); setViewOpen(false); }}>
              <span className="ag-view-ic">{invoiceThemeIcon(t.value, 20)}</span>
              <span className="ag-view-text"><b>{t.name}</b><small>{t.desc}</small></span>
              {theme === t.value && <Check size={19} className="ag-view-check" />}
            </button>
          ))}
        </span>
      )}
    </span>
  );
  const receipt = selected ? (() => {
    const totals = totalsOf(selected);
    const due = dueOf(selected);
    const customer = customerOf(selected);
    const waPhone = waRecipient(selected,api.store).phone;
    return (
      <section className={`ag-receipt${selected.status==="Cancelled" ? " ag-receipt-cancelled" : ""}`} aria-label={`Invoice ${text(selected.no)} detail`}>{selected.status==="Cancelled" && <div className="ag-cancelled-banner">⦸ CANCELLED BILL — stock &amp; due removed</div>}
        <header>
          <div>
            <span className="ag-id">{text(selected.no)}</span>
            <h2>{displayPartyName(selected.customer)}</h2>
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
          <div><dt>Received ({text(selected.payMode) || "—"})</dt><dd className="ag-tone-good">{money(invoiceCashReceived(selected))}</dd>
          {invoiceNonCashSettled(selected)>0&&<div><dt>Non-cash settlement</dt><dd>{money(invoiceNonCashSettled(selected))}</dd></div>}</div>
          <div><dt>Balance</dt><dd className={due > 0 ? "ag-tone-bad" : ""}>{due > 0 ? money(due) : "Nil"}</dd></div>
        </dl>
        <div className="ag-receipt-actions">
          <button className="ag-btn ag-btn-primary ag-collect-action" disabled={due <= 0} onClick={() => openCollect(selected)}>₹ Collect money</button>
          <button className="ag-btn ag-btn-soft" onClick={() => { const doc = buildDoc("sales-invoices", selected, api.store); if (doc) ui.print(doc); }}>Print</button>
          {waPhone ? (
            <button type="button" className="ag-btn ag-btn-soft" onClick={() => openWhatsapp(selected)}><WhatsAppIcon size={18}/> WhatsApp bill</button>
          ) : null}
          <button className="ag-btn ag-btn-soft" onClick={() => openEdit(selected)}>Edit</button>
        </div>
      </section>
    );
  })() : <section className="ag-receipt"><Empty title="No invoice selected">Change the filters to see bills here.</Empty></section>;

  const modeAmounts=useMemo(()=>new Map(["Cash","UPI","Bank transfer"].map(mode=>[mode,sum(rows,row=>receivedByMode(row,modeReceiptIndex(row),mode,directByInvoice.get(row.id)))])),[rows,modeReceiptIndex,directByInvoice]);
  const modeReceived=(mode:string)=>modeAmounts.get(mode)??0;
  const pct = (v:number) => received ? `${((v/received)*100).toFixed(1)}% of received` : "—";
  const recordedSettled=api.bulkTest?ledgerBillTotals(rows).settled:received;
  const nonCashSettled=api.bulkTest?Math.max(0,Math.round((recordedSettled-received)*100)/100):0;
  const allKpis = [
    {label:"NET SALES",value:total,icon:ReceiptText,tone:"deep",note:`${rows.length} invoice${rows.length===1?"":"s"}`,sub:"After returns"},
    {label:api.bulkTest?"TOTAL BILLS SETTLED":"TOTAL RECEIVED",value:recordedSettled,icon:Wallet,tone:"teal",note:`${rows.length} invoice${rows.length===1?"":"s"}`,sub:api.bulkTest&&nonCashSettled>0?"Non-cash "+money(nonCashSettled)+" · recorded money "+money(received):cropTotal>0?"Crop adjusted separately "+money(cropTotal):change!==null?`${change>=0?"↑":"↓"} ${Math.abs(change)}% vs period before`:""},
    {label:"BALANCE DUE",value:balance,icon:HandCoins,tone:"orange",note:`${pendingFarmers} farmer${pendingFarmers===1?"":"s"} pending`,sub:`${pendingCount} bills due`},
    {label:"CASH COLLECTED",value:modeReceived("Cash"),icon:Banknote,tone:"green",note:pct(modeReceived("Cash")),sub:""},
    {label:"UPI COLLECTED",value:modeReceived("UPI"),icon:null,tone:"violet",note:pct(modeReceived("UPI")),sub:""},
    {label:"BANK TRANSFER",value:modeReceived("Bank transfer"),icon:Landmark,tone:"blue",note:pct(modeReceived("Bank transfer")),sub:""},
    {label:"CREDIT SALES",value:creditBalance,icon:Building2,tone:"amber",note:`${creditRows.length} invoice${creditRows.length===1?"":"s"} • Balance due`,sub:"View all →"},
  ];
  /* Largest-remainder percents so payment split always sums to 100. */
  const splitPct = (parts: { value: number }[], total: number) => {
    if (!total) return parts.map(() => 0);
    const raw = parts.map((p) => (p.value / total) * 100);
    const base = raw.map(Math.floor);
    let left = 100 - base.reduce((s, v) => s + v, 0);
    raw.map((v, i) => [v - base[i], i] as const).sort((a, b) => b[0] - a[0]).forEach(([, i]) => { if (left > 0) { base[i] += 1; left -= 1; } });
    return base;
  };
  // Design 4: only 4 cards in the same row/place — Cash/UPI/Bank live
  // inside one Payment Split card instead of three separate cards.
  const paymentSplit = {
    label:"PAYMENT SPLIT",value:received,icon:Wallet,tone:"split",note:"",sub:cropTotal>0?"Crop adjusted separately "+money(cropTotal):"",
    split:[
      {label:"Cash",value:modeReceived("Cash"),tone:"green"},
      {label:"UPI",value:modeReceived("UPI"),tone:"violet"},
      {label:"Bank",value:modeReceived("Bank transfer"),tone:"blue"},
      {label:"Other",value:Math.max(0,received-modeReceived("Cash")-modeReceived("UPI")-modeReceived("Bank transfer")),tone:"amber"},
    ],
  };
  // Whole theme changes: top cards change with the selected view too.
  const kpis = theme === "C" ? [allKpis[0], allKpis[3], allKpis[4], allKpis[6],
      {label:"TOTAL RECEIVABLE",value:balance,icon:ReceiptText,tone:"deep",note:`${rows.length} invoices • ${pendingCount} pending`,sub:total?`${Math.round((received/total)*100)}% collected`:""}]
    : theme === "B" ? [allKpis[0], allKpis[2], allKpis[6], allKpis[1]]
    : theme === "D" ? [allKpis[0], allKpis[1], allKpis[2], allKpis[3]]
    : [allKpis[0], allKpis[1], allKpis[2], paymentSplit, allKpis[6]];
  const collectedPct = total ? Math.round((recordedSettled / total) * 100) : 0;

  const splitParts = paymentSplit.split.filter(x => !["Other","Crop"].includes(x.label) || x.value > 0);
  const splitPcts = splitPct(paymentSplit.split, received);
  const above = (
    <section className="ag-sales-kpis ag-sales-kpis-ref" aria-label="Sales summary">
      <article className="ag-ref-kpi ag-ref-kpi-first">
        <span className="ag-ref-kpi-icon ag-ref-icon-green"><ReceiptText size={20} /></span>
        <span className="ag-ref-kpi-text"><small>NET SALES INVOICE AMOUNT</small><FitAmount value={total}/><em>{rows.length} invoice{rows.length===1?"":"s"} · {dateScopeLabel}</em></span>
        <span className="ag-ref-kpi-foot"><b>{collectedPct}% {api.bulkTest?"settled":"collected"}</b><em>{returnedTotal>0?`Returns ${money(returnedTotal)} excluded`:"Cancelled excluded"}</em></span>
      </article>
      <article className="ag-ref-kpi ag-ref-kpi-received">
        <span className="ag-ref-kpi-icon ag-ref-icon-blue">₹</span>
        <span className="ag-ref-kpi-text"><small>{api.bulkTest?"TOTAL BILLS SETTLED":"TOTAL RECEIVED"}</small><FitAmount value={recordedSettled}/><em>{api.bulkTest&&nonCashSettled>0?"Recorded money "+money(received)+" · non-cash "+money(nonCashSettled):cropTotal>0?"Crop adjusted "+money(cropTotal)+" separately":`${rows.length} invoice${rows.length===1?"":"s"} · ${dateScopeLabel}`}</em></span>
        <span className="ag-ref-kpi-foot"><span className="ag-ref-pill-green">{change !== null ? `${change >= 0 ? "↗" : "↘"} ${Math.abs(change)}% vs before` : "— vs before"}</span><span className="ag-ref-dots">·······</span></span>
      </article>
      <article className="ag-ref-kpi">
        <span className="ag-ref-kpi-icon ag-ref-icon-orange"><Wallet size={20} /></span>
        <span className="ag-ref-kpi-text"><small>BALANCE DUE</small><FitAmount className="ag-ref-orange" value={balance}/><em>{pendingFarmers} farmer{pendingFarmers===1?"":"s"} pending</em></span>
        <span className="ag-ref-kpi-foot"><span className="ag-ref-pill-peach">{overdueCount ? `${overdueCount} overdue` : "Nothing overdue"}</span></span>
      </article>
      <article className="ag-ref-kpi ag-ref-kpi-split">
        <span className="ag-ref-split-head"><small>PAYMENT SPLIT</small><em>{api.bulkTest?"money / recorded settlement":"of received"}</em></span>
        <span className="ag-ref-split-cols" data-parts={splitParts.length}>
          {splitParts.map(part => (
            <span key={part.label} className="ag-ref-split-col">
              <span className={`ag-ref-split-chip ag-split-${part.tone}`}><span className="ag-split-ic">{part.label === "Cash" ? <CashIcon size={20} /> : part.label === "UPI" ? <UpiIcon size={13} /> : part.label === "Bank" ? <BankIcon size={17} /> : null}</span>{part.label !== "UPI" ? <span className="ag-split-label">{part.label}</span> : null}<em>{received ? `${(part.value / received * 100).toFixed(1)}%` : "—"}</em></span>
              <FitAmount value={part.value}/>
            </span>))}
        </span>
        <span className="ag-ref-split-bar">{splitParts.map(part => <i key={part.label} className={`ag-split-${part.tone}`} style={{ width: `${received ? (part.value / received) * 100 : 0}%` }} />)}</span>
      </article>
      <article className="ag-ref-kpi">
        <span className="ag-ref-kpi-icon ag-ref-icon-red"><CreditCard size={20} /></span>
        <span className="ag-ref-kpi-text"><small>CREDIT SALES</small><FitAmount value={creditBalance}/><em>{creditRows.length} invoice{creditRows.length===1?"":"s"} · Balance due</em></span>
        <span className="ag-ref-kpi-foot"><button type="button" className="ag-ref-viewall" onClick={() => {setAgeBucket(null);setStatus("Credit")}}>View all →</button></span>
      </article>
    </section>
  );

  const exportCsv = (bills:Row[]=visibleRows, filename="sales-invoices.csv") => { const csv=api.bulkTest?["Invoice,Source Firm,Farmer,Village,Date,Status,Verified Payment Modes,Gross Bill,Returned,Net Billed,Recorded Settled,Recorded Monetary Settlement,Non-cash Settlement,Balance Due",...bills.map(r=>{const b=ledgerBill(r),cash=Math.min(b.settled,invoiceCashReceived(r));return [r.no,r.sourceFirm,r.customer,customerOf(r)?.village??"",r.date,invoicePaymentStatus(r),importedVerifiedModeLabel(r,modeReceiptIndex(r),directByInvoice.get(r.id)),totalsOf(r).total,b.returned,b.billed,b.settled,cash,Math.round((b.settled-cash)*100)/100,b.due].map(safeCsvCell).join(",");})].join("\n"):["Invoice,Farmer,Village,Date,Payment,Amount,Paid,Crop Adjusted,Money Received,Balance,Status",...bills.map(r=>[r.no,r.customer,customerOf(r)?.village??"",r.date,r.payMode,totalsOf(r).total,r.paid,cropPaid(r),Math.max(0,invoiceCashReceived(r)-cropPaid(r)),dueOf(r),r.status].map(safeCsvCell).join(","))].join("\n");
    const a=document.createElement("a"); a.href=URL.createObjectURL(new Blob([csv],{type:"text/csv"})); a.download=filename; a.click(); URL.revokeObjectURL(a.href); };
  const reminderPhone=(row:Row)=>{const digits=text(customerOf(row)?.phone||row.phone).replace(/\D/g,"");return digits.length===10?`91${digits}`:digits.length>=11&&digits.length<=15?digits:"";};
  const reminderRows=selectedLive.filter(row=>!api.bulkTest&&row.sourceImport!==true&&dueOf(row)>0&&reminderPhone(row));
  const printSelected=()=>{const docs=selectedBills.map(row=>buildDoc("sales-invoices",row,api.store)).filter((doc):doc is NonNullable<typeof doc>=>!!doc);if(docs.length)ui.print(docs);};
  const selectionBar=selectedBills.length>0&&<div className="ag-grid-selection-bar" role="region" aria-label="Selected invoice actions"><div className="ag-grid-selection-summary"><b>{selectedBills.length} selected</b><span>Total <strong>{money(selectedTotal)}</strong></span><span>Balance <strong>{money(selectedBalance)}</strong></span></div><div className="ag-grid-selection-actions"><button type="button" onClick={()=>exportCsv(selectedBills,"selected-sales-invoices.csv")}><Download size={15}/> Export CSV</button><button type="button" onClick={printSelected}><Printer size={15}/> Print bills</button><button type="button" disabled={!reminderRows.length} onClick={()=>setRemindersOpen(true)}><WhatsAppIcon size={16}/> WhatsApp reminders</button><button type="button" className="ag-selection-clear" onClick={()=>setChecked([])}>Clear</button></div></div>;
  const reminderModal=remindersOpen&&<Modal title="WhatsApp payment reminders" onClose={()=>setRemindersOpen(false)} footer={<button type="button" className="ag-btn ag-btn-outline" onClick={()=>setRemindersOpen(false)}>Close</button>}><div className="ag-grid-reminder-list"><p>Review each outstanding invoice. Open WhatsApp to send its individual reminder.</p>{reminderRows.map(row=><article key={row.id}><div><b>{displayPartyName(row.customer)}</b><small>{text(row.no)} · {money(dueOf(row))} due</small></div><a className="ag-btn ag-btn-primary" href={whatsappLink(reminderPhone(row),`Namaste ${displayPartyName(row.customer)}, payment of ${money(dueOf(row))} is pending for invoice ${text(row.no)}. Please pay when possible. Thank you.`)} target="_blank" rel="noreferrer"><WhatsAppIcon size={16}/> Open WhatsApp</a></article>)}</div></Modal>;
  const toggleColumn = (key:InvoiceColumn) => setColumns(prev=>prev.includes(key) ? (prev.length>1?prev.filter(c=>c!==key):prev) : key==="actions"?[...prev,"actions"]:[...prev.filter(c=>c!=="actions"),key,...(prev.includes("actions")?["actions" as InvoiceColumn]:[])]);
  const moveColumn = (key: InvoiceColumn, dir: -1 | 1) => setColumns((prev) => {
    if (key === "actions" || !prev.includes(key)) return prev;
    const next = prev.filter((c) => c !== "actions");
    const i = next.indexOf(key); const j = i + dir;
    if (j < 0 || j >= next.length) return prev;
    [next[i], next[j]] = [next[j], next[i]];
    return prev.includes("actions") ? [...next, "actions"] : next;
  });
  const gridSettingsPanel = gridSettings && (
    <div className="ag-grid-settings ag-columns-panel" role="dialog" aria-label="Columns">
      <header><b>Columns</b><span><button onClick={()=>setColumns(INVOICE_COLUMNS.map(c=>c.key))}>Select all</button><button onClick={()=>{setColumns(DEFAULT_INVOICE_COLUMNS);setColumnWidths({});}}>Reset</button></span></header>
      <p>Tick fields to show. Extra columns scroll horizontally without squeezing existing fields. Drag a heading to reorder or its right edge to resize. Actions stays frozen at the right. Minimum widths protect text readability. Saved automatically.</p>
      <div className="ag-grid-field-list">
        {INVOICE_COLUMNS.map(col=>(
          <label key={col.key}><input type="checkbox" checked={columns.includes(col.key)} onChange={()=>toggleColumn(col.key)}/> <span>{col.label}</span>
            <button type="button" className="ag-col-move" aria-label={`Move ${col.label} left`} onClick={e=>{e.preventDefault();moveColumn(col.key,-1);}}>‹</button>
            <button type="button" className="ag-col-move" aria-label={`Move ${col.label} right`} onClick={e=>{e.preventDefault();moveColumn(col.key,1);}}>›</button></label>
        ))}
      </div>
    </div>
  );
  // Row actions: Collect + WhatsApp (icon only, no name) + Print + ⋮ more.
  const rowActions = (row:Row) => {
    const due=dueOf(row);
    return <span className="ag-row-actions" onClick={e=>e.stopPropagation()}>{due>0 && row.status!=="Cancelled" && <button type="button" className="ag-collect-btn ag-collect-action" aria-label={`Collect payment ${money(due)}`} title={`Collect payment ${money(due)}`} onClick={()=>openCollect(row)}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9.2" strokeWidth="1.7"/><path d="M8.2 7.3h7.6M8.2 10.2h7.6M9 7.3h2.2c3.9 0 3.9 5.7 0 5.7H8.7l6.2 4.1" strokeWidth="1.8"/></svg><span>Collect</span></button>}
      <button type="button" className="ag-wa-only" aria-label="WhatsApp bill" title={waRecipient(row,api.store).phone?"WhatsApp bill":"Preview / download bill (phone missing)"} onClick={() => openWhatsapp(row)}><WhatsAppIcon size={20}/></button>
      <button type="button" aria-label={`Print ${text(row.no)}`} title="Print"
        onClick={()=>{const doc=buildDoc("sales-invoices",row,api.store);if(doc)ui.print(doc);else props.notify("Print preview is not available");}}><Printer size={16}/></button>
      <RowMenu label={`More actions for ${text(row.no)}`} actions={()=>invoiceActions(row)} />
    </span>;
  };
  const cellFor = (row:Row,key:InvoiceColumn) => {
    const customer=customerOf(row), due=dueOf(row), totals=totalsOf(row);
    switch(key){
      case "invoice": {
        const categories = invoiceCategories(row);
        return <div className="ag-invoice-ref-cell">
          {row.status==="Cancelled" ? <span className="ag-id ag-invoice-cancelled"><s>{text(row.no)}</s><em>⦸ Cancelled</em></span> : <button type="button" className="ag-id ag-grid-invoice-link" title="View / edit invoice" onClick={e=>{e.stopPropagation();openInvoiceRow(row);}}>{text(row.no)||"—"}</button>}
          {row.sourceImport===true&&<small title={text(row.sourceFirm)}>{text(row.sourceFirm)}</small>}
          <span className="ag-invoice-categories" aria-label={categories.map(code=>categoryLabels[code]).join(", ")}>
            {categories.map(code => <span key={code} className={`ag-invoice-category ag-invoice-category-${code.toLowerCase()}`} title={categoryLabels[code]}>{code === "Unknown" ? "?" : code}</span>)}
          </span>
          {hasInvoiceReturn(row,api.store)&&<small className="ag-invoice-return-mark" title={`Return value ${money(invoiceReturnAmount(row,api.store))}`}><Undo2 size={13}/> Returned</small>}
        </div>;
      }
      case "products": { const summary=itemsSummary(row)||"—"; return <span className="ag-products-cell" title={summary}>{summary.replace(/ • Qty (\d+(?:\.\d+)?)/g," •\u00a0Qty\u00a0$1")}</span>; }
      case "farmer": return <span className="ag-farmer-cell"><span className={`ag-farmer-avatar ag-av-${avatarTone(text(row.customer))}`}>{initialsOf(text(row.customer))}</span><span className="ag-two"><b title={displayPartyName(row.customer)}>{displayPartyName(row.customer)}</b><small title={maskedPhone(customer?.phone)}>{maskedPhone(customer?.phone)}</small></span></span>;
      case "village": return <span className="ag-village"><span className="ag-village-pin"><MapPin size={16} strokeWidth={2.6} fill="currentColor"/></span><span className="ag-village-name" title={text(customer?.village)||"—"}>{text(customer?.village)||"—"}</span></span>;
      case "phone": return <span className="ag-masked-phone" title={maskedPhone(customer?.phone)||"—"}>{maskedPhone(customer?.phone)||"—"}</span>;
      case "date": return <span>{date(row.date)}</span>;
      case "payment": if(row.sourceImport===true){const label=importedPaymentLabel(row),status=invoicePaymentStatus(row);const direct=directByInvoice.get(row.id),details=importedVerifiedModeLabel(row,modeReceiptIndex(row),direct);return <span className="ag-two"><span className={`ag-status-pill ag-status-${status.toLowerCase()}`} title={`Source payment type: ${text(row.sourcePaymentType||row.payMode)||"Not recorded"}. State derived from actual paid and due amounts.`}>{label}</span>{details?<small>{details}</small>:null}</span>;}if(cropPaid(row)>0&&row.status!=="Cancelled")return <span className="ag-two"><span className="ag-crop-chip"><Wheat size={12}/> Crop adjusted</span><small>Original: {text(row.payMode)||"—"}</small></span>; return row.status==="Cancelled" ? <span className="ag-pay-pill ag-pay-cancelled">⦸ Cancelled</span> : /^split(?:\s|\(|$)/i.test(text(row.payMode)) ? <span title={text(row.payMode)} className="ag-pay-pill ag-pay-split"><Split size={16}/>Split</span> : text(row.payMode)==="UPI" ? <span className="ag-pay-pill ag-pay-upi"><img className="ag-upi-official-logo" src={officialUpiLogo} alt="UPI" /></span> : <span className={`ag-pay-pill ag-pay-${text(row.payMode).toLowerCase().replace(/\s+/g,"-")||"none"}`}>{text(row.payMode)==="Cash"?<CashIcon size={20}/>:text(row.payMode)==="Card"?<CreditCard size={16}/>:text(row.payMode)==="Bank transfer"?<BankIcon size={18}/>:text(row.payMode)==="Credit"?<HandCoins size={16}/>:null}{text(row.payMode)==="Bank transfer"?"Bank":text(row.payMode)||"—"}</span>;
      case "amount": return <span className="ag-grid-money-slot">{row.status==="Cancelled"?<FitAmount as="s" className="ag-num ag-amount-cancelled" value={totals.total}/>:<FitAmount className="ag-num" value={totals.total}/>}</span>;
      case "paid": if(row.sourceImport===true)return <span className="ag-num" title="Recorded bill settlement; includes non-cash adjustments">{money(ledgerBill(row).settled)}</span>;if(cropPaid(row)>0)return <span className="ag-two ag-num" title={`Crop adjustment ${money(cropPaid(row))} · monetary receipts ${money(invoiceCashReceived(row))}`}><b>{money(invoiceCashReceived(row))}</b><small className="ag-crop-green">Crop {money(cropPaid(row))}</small></span>;return <span title={invoiceNonCashSettled(row)>0?`Received ${money(invoiceCashReceived(row))}; non-cash settled ${money(invoiceNonCashSettled(row))}`:"Actual money received"} className="ag-num">{money(invoiceCashReceived(row))}{invoiceNonCashSettled(row)>0&&<small> + {money(invoiceNonCashSettled(row))} adj.</small>}</span>;
      case "balance": return row.status==="Cancelled" ? row.sourceImport===true?<span className="ag-two ag-cancelled-balance"><b>{money(0)}</b><small>{historicalCancellationOf(row)?money(historicalCancellationOf(row)?.dueBefore)+" removed":"Cancelled"}</small></span>:<span className="ag-two ag-cancelled-balance"><s>{money(totals.total - num(row.paid))}</s><small>not due</small></span> : <span className="ag-grid-money-slot"><FitAmount as="span" className={`ag-num ${due>0?"ag-tone-bad":""}`} value={due}/></span>;
      case "status": return invoicePaymentStatus(row)==="Cancelled" ? <span className="ag-status-pill ag-status-cancelled ag-cancelled-stamp">⦸ Cancelled</span> : <span className={`ag-status-pill ag-status-${invoicePaymentStatus(row).toLowerCase()}`}>{invoicePaymentStatus(row)}</span>;
      case "saleType": return text(row.saleType)||"—";
      case "items": return `${linesOf(row).length} items`;
      case "gst": return <span className="ag-grid-money-slot"><FitAmount as="span" className="ag-num" value={totals.tax}/></span>;
      case "actions": return rowActions(row);
    }
  };
  const salesGrid = () => (
    <section className="ag-sales-grid-card" aria-label="Sales invoices grid">
      <div className="ag-grid-scroll"><table className="ag-sales-grid" style={{width:"100%",minWidth:30+columns.reduce((a,c)=>a+widthOfColumn(c),0)}}>
        <colgroup><col className="ag-col-check" style={{width:30}}/>{columns.map(k=>INVOICE_COLUMNS.find(c=>c.key===k)!).filter(Boolean).map(c=><col key={c.key} className={`ag-col-${c.key}`} style={{width:widthOfColumn(c.key),"--ag-invoice-col-width":`${widthOfColumn(c.key)}px`} as CSSProperties}/>)}</colgroup>
        <thead><tr>
          <th className="ag-check-col"><input type="checkbox" aria-label="Select all on page" checked={pageAllSelected} ref={el=>{if(el)el.indeterminate=pageSomeSelected;}}
            onChange={e=>setChecked(e.target.checked?[...new Set([...checked,...pageRows.map(r=>r.id)])]:checked.filter(id=>!pageRows.some(r=>r.id===id)))}/></th>
          {columns.map(k=>INVOICE_COLUMNS.find(c=>c.key===k)!).filter(Boolean).map(col=>(
            <th key={col.key} draggable={col.key!=="actions"} title={col.key==="actions"?"Actions frozen at the right":"Drag to reorder column · drag right edge to resize"} onDragStart={e=>{if(col.key==="actions"||resizeColumn.current){e.preventDefault();return;}setDragCol(col.key);e.dataTransfer.effectAllowed="move";}} onDragOver={e=>{if(dragCol&&col.key!=="actions")e.preventDefault();}} onDrop={e=>{e.preventDefault(); if(!dragCol||dragCol===col.key||col.key==="actions")return; setColumns(prev=>{const rest=prev.filter(c=>c!=="actions"&&c!==dragCol); const i=rest.indexOf(col.key); rest.splice(i,0,dragCol); return prev.includes("actions")?[...rest,"actions" as InvoiceColumn]:rest;}); setDragCol(null);}} onDragEnd={()=>setDragCol(null)} className={`${col.right?"ag-r ":""}ag-th-${col.key}${dragCol===col.key?" ag-th-dragging":""}`}><button className="ag-sort-btn" onClick={()=>setSort(prev=>({key:col.key,dir:prev.key===col.key?(prev.dir===1?-1:1):1}))}>
              {col.label}{sort.key===col.key?<i className="ag-sort-arrow" aria-hidden="true">{sort.dir===1?"▲":"▼"}</i>:null}</button>
              {col.key!=="actions" && <span className="ag-invoice-resize-handle" role="separator" aria-label={`Resize ${col.label} column`} aria-orientation="vertical" aria-valuemin={INVOICE_MIN_WIDTHS[col.key]} aria-valuemax={600} aria-valuenow={widthOfColumn(col.key)} tabIndex={0} title="Drag to resize"
                draggable={false}
                onDragStart={e=>{e.preventDefault();e.stopPropagation();}}
                onClick={e=>e.stopPropagation()}
                onPointerDown={e=>{e.preventDefault();e.stopPropagation();setDragCol(null);const th=e.currentTarget.closest("th");resizeColumn.current={key:col.key,x:e.clientX,width:th?.getBoundingClientRect().width??widthOfColumn(col.key)};e.currentTarget.setPointerCapture(e.pointerId);}}
                onPointerMove={e=>{const state=resizeColumn.current;if(state?.key===col.key&&e.currentTarget.hasPointerCapture(e.pointerId))setInvoiceColumnWidth(state.key,state.width+e.clientX-state.x);}}
                onPointerUp={e=>{e.stopPropagation();resizeColumn.current=null;if(e.currentTarget.hasPointerCapture(e.pointerId))e.currentTarget.releasePointerCapture(e.pointerId);}}
                onPointerCancel={()=>{resizeColumn.current=null;}} onLostPointerCapture={()=>{resizeColumn.current=null;}}
                onDoubleClick={e=>{e.stopPropagation();setColumnWidths(prev=>{const next={...prev};delete next[col.key];return next;});}}
                onKeyDown={e=>{if(e.key==="ArrowLeft"||e.key==="ArrowRight"){e.preventDefault();e.stopPropagation();setInvoiceColumnWidth(col.key,widthOfColumn(col.key)+(e.key==="ArrowLeft"?-8:8));}}}/>}
            </th>))}
        </tr></thead>
        <tbody>
          {pageRows.map(row=>(
            <tr key={row.id} className={`${selected?.id===row.id?"ag-row-on":""} ${checked.includes(row.id)?"ag-row-checked":""} ${row.status==="Cancelled"?"ag-row-cancelled":""}`} onClick={e=>{if((e.target as HTMLElement).closest("button,a,input,select,textarea,label,[role=menuitem],.ag-cell-actions"))return;openInvoiceRow(row);}} title={row.status==="Cancelled"||num(row.returnedAmount)?"View invoice":"Open existing sale bill"}>
              <td className="ag-check-col" onClick={e=>e.stopPropagation()}><input type="checkbox" aria-label={`Select ${text(row.no)}`} checked={checked.includes(row.id)}
                onChange={e=>setChecked(e.target.checked?[...checked,row.id]:checked.filter(id=>id!==row.id))}/></td>
              {columns.map(k=>INVOICE_COLUMNS.find(c=>c.key===k)!).filter(Boolean).map(col=>(
                <td key={col.key} className={`ag-cell-${col.key}${col.right?" ag-r":""}`}>{cellFor(row,col.key)}</td>))}
            </tr>))}
          {pageRows.length===0 && <tr><td colSpan={columns.length+1}><Empty title="No invoices">No bills match these filters.</Empty></td></tr>}
        </tbody></table></div>
      <footer className="ag-grid-foot">
        <span>Showing {visibleRows.length?((safePage-1)*perPage+1):0} to {Math.min(safePage*perPage,visibleRows.length)} of {visibleRows.length} invoices{selectedBills.length?` • ${selectedBills.length} selected`:""}</span>
        
        <span className="ag-grid-pages">
          <button disabled={safePage<=1} onClick={()=>setPage(safePage-1)} aria-label="Previous page"><ChevronLeft size={16}/></button>
          {Array.from({length:pageCount},(_,i)=>i+1).filter(n=>n===1||n>=pageCount-1||Math.abs(n-safePage)<=1).map((n,i,arr)=>(
            <span key={n}>{i>0&&n-arr[i-1]>1?"…":""}<button className={n===safePage?"ag-on":""} onClick={()=>setPage(n)}>{n}</button></span>))}
          <button disabled={safePage>=pageCount} onClick={()=>setPage(safePage+1)} aria-label="Next page"><ChevronRight size={16}/></button>
        </span>
        <div className="ag-per-page"><span>Per page</span><span className="ag-per-page-segments" role="group" aria-label="Invoices per page">{[8,15,25,50].map(n=><button type="button" key={n} className={perPage===n?"ag-on":""} aria-pressed={perPage===n} onClick={()=>setPerPage(n)}>{n}</button>)}</span></div>
        <span>Net in view: <b>{money(ledgerBillTotals(visibleRows).billed)}</b> <b className="ag-tone-bad">{money(sum(visibleRows,dueOf))} outstanding</b></span>
      </footer>
      {selectionBar}{reminderModal}
    </section>
  );
  const cardPager=<footer className="ag-grid-foot"><span>Showing {visibleRows.length?(safePage-1)*perPage+1:0} to {Math.min(safePage*perPage,visibleRows.length)} of {visibleRows.length} invoices</span><span className="ag-grid-pages"><button disabled={safePage<=1} onClick={()=>setPage(safePage-1)} aria-label="Previous page"><ChevronLeft size={16}/></button><b>Page {safePage} of {pageCount}</b><button disabled={safePage>=pageCount} onClick={()=>setPage(safePage+1)} aria-label="Next page"><ChevronRight size={16}/></button></span></footer>;
  const [calMonth, setCalMonth] = useState(() => today.slice(0, 7));
  const [rangeAnchor, setRangeAnchor] = useState<string | null>(null);
  const focusCalendar = (start: string, end: string) => setCalMonth((today >= start && today <= end ? today : start).slice(0,7));
  const selectSeason = (key: string | null) => {
    const chosen = seasonOptions.find(o => o.key === key);
    applyDatePreference(createInvoiceDatePreference(chosen?"Season":"All time",key,chosen?[chosen.from,chosen.to]:[today,today],today)); setRangeAnchor(null); setSeasonOpen(false);
    if (chosen) focusCalendar(chosen.from, chosen.to); else setCalMonth(today.slice(0,7));
  };
  const choosePreset = (name: string) => {
    setRangeAnchor(null);
    if (name === "Custom") {
      const next: [string,string] = period === "All time" ? [today,today] : [from,to];
      applyDatePreference(createInvoiceDatePreference("Custom",seasonForRange(...next),next,today)); focusCalendar(...next);
    } else {
      const next = rangeOf(name,today);
      applyDatePreference(createInvoiceDatePreference(name,name === "All time" ? null : seasonForRange(...next),next,today));
      focusCalendar(...next); setCalendarOpen(false);
    }
  };
  const calDays = (() => {
    const [y, m] = calMonth.split("-").map(Number);
    const first = new Date(y, m - 1, 1);
    const start = addDays(`${calMonth}-01`, -first.getDay());
    return Array.from({ length: 42 }, (_, i) => addDays(start, i));
  })();
  const shiftMonth = (n: number) => {
    const [y, m] = calMonth.split("-").map(Number);
    const d = new Date(y, m - 1 + n, 1);
    setCalMonth(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`);
  };
  const pickDay = (day: string) => {
    const next: [string,string] = rangeAnchor ? (rangeAnchor <= day ? [rangeAnchor,day] : [day,rangeAnchor]) : [day,day];
    applyDatePreference(createInvoiceDatePreference("Custom",seasonForRange(...next),next,today));
    setRangeAnchor(rangeAnchor ? null : day);
    if (rangeAnchor) setCalendarOpen(false);
  };
  const smallCalendar = (
    <span className="ag-small-cal-wrap">
      <button type="button" ref={calendarTrigger} className="ag-small-cal-btn" aria-label="Choose dates" aria-expanded={calendarOpen} title={period === "All time" ? "All seasons" : `${date(from)} – ${date(to)}`} onClick={() => { closeSalesDropdowns("calendar"); if (!calendarOpen) { setRangeAnchor(null); focusCalendar(from,to); positionCalendar(); } setCalendarOpen(v => !v); }}>
        <CalendarDays size={16} /> {period === "Season" && selectedSeason ? selectedSeason.name.replace("–","-") : period==="All time" ? "All Seasons" : from === to ? date(from) : `${date(from).replace(/ 20(\d{2})$/, " '$1")} – ${date(to).replace(/ 20(\d{2})$/, " '$1")}`} <ChevronDown size={14} />
      </button>
      {calendarOpen && typeof document!=="undefined" && createPortal(
        <div className="ag-small-cal ag-ref-cal ag-invoice-cal ag-invoice-cal-portal" style={{"--ag-cal-left":`${calendarPlacement.left}px`,"--ag-cal-top":`${calendarPlacement.top}px`,"--ag-cal-height":`${calendarPlacement.maxHeight}px`,"--ag-cal-width":`${calendarPlacement.width}px`} as CSSProperties} role="dialog" aria-label="Choose dates">
          <div className="ag-ref-cal-presets">{["Today","Yesterday","This week","This month","Last month","Last 30 days","This year","All time","Custom"].map(x=><button key={x} type="button" className={period===x?"ag-on":""} onClick={()=>choosePreset(x)}>{x}</button>)}</div>
          <header>
            <button type="button" aria-label="Previous year" onClick={() => shiftMonth(-12)}>«</button>
            <button type="button" aria-label="Previous month" onClick={() => shiftMonth(-1)}>‹</button>
            <MuseSelect label="Month" title="MONTH" compact value={calMonth.slice(5)} options={["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"].map((m,i)=>({label:m,value:String(i+1).padStart(2,"0")}))} onChange={v=>setCalMonth(`${calMonth.slice(0,4)}-${v}`)} width={180}/>
            <MuseSelect label="Year" title="YEAR" compact value={calMonth.slice(0,4)} options={Array.from({length:Math.max(latestYear,Number(calMonth.slice(0,4)))-Math.min(earliestYear-1,Number(calMonth.slice(0,4)))+1},(_,i)=>String(Math.min(earliestYear-1,Number(calMonth.slice(0,4)))+i))} onChange={v=>setCalMonth(`${v}-${calMonth.slice(5)}`)} width={180}/>
            <button type="button" aria-label="Next month" onClick={() => shiftMonth(1)}>›</button>
            <button type="button" aria-label="Next year" onClick={() => shiftMonth(12)}>»</button>
          </header>
          <div className="ag-small-cal-week">{["Su","Mo","Tu","We","Th","Fr","Sa"].map((d) => <span key={d}>{d}</span>)}</div>
          <div className="ag-small-cal-days">
            {calDays.map((day) => (
              <button key={day} type="button"
                className={`${day.slice(0,7) !== calMonth ? "ag-dim " : ""}${period !== "All time" && day >= from && day <= to ? "ag-in-range " : ""}${period !== "All time" && (day===from||day===to) ? "ag-range-edge " : ""}${day === today ? "ag-today" : ""}`}
                aria-label={date(day)} aria-pressed={period !== "All time" && day >= from && day <= to} onClick={() => pickDay(day)}>{Number(day.slice(8))}{all.some(r=>text(r.date)===day)?<i/>:null}</button>
            ))}
          </div>
          <div className="ag-ref-cal-holidays"><b>{rangeAnchor ? `From ${date(rangeAnchor)} selected` : "Select a date or date range"}</b><small>{rangeAnchor ? "Select the end date to apply the range." : "Tap a start date, then an end date. Dot = invoice on that date."}</small>{calMonth.endsWith("-12") && <span><em>25 Dec</em> Christmas</span>}</div>
        </div>,document.body
      )}
    </span>
  );
  const printColName=(key:InvoiceColumn)=>INVOICE_COLUMNS.find(c=>c.key===key)?.label||key;
  const printNumeric=(key:InvoiceColumn)=>["amount","paid","balance","gst"].includes(key);
  const printCell=(r:Row,key:InvoiceColumn):string=>{
    const customer=customerOf(r),t=totalsOf(r),cancelled=r.status==="Cancelled";
    switch(key){
      case "invoice": return [text(r.no),invoiceCategories(r).map(c=>c==="Unknown"?"?":c).join("/"),cancelled?"Cancelled":""].filter(Boolean).join(" · ");
      case "products":return itemsSummary(r)||"—";
      case "farmer":return [text(r.customer),!printColumns.includes("phone")?maskedPhone(customer?.phone):""].filter(Boolean).join(" · ");
      case "phone":return maskedPhone(customer?.phone)||"—";
      case "village":return text(customer?.village)||"—";
      case "date":return date(r.date);
      case "payment":return r.sourceImport===true?importedPaymentLabel(r):cancelled?"Cancelled":cropPaid(r)>0?`${text(r.payMode)||"—"} · Crop adjusted ${money(cropPaid(r))}`:text(r.payMode)||"—";
      case "amount":return money(t.total);
      case "paid":return cancelled?"—":money(api.bulkTest?ledgerBill(r).settled:invoiceCashReceived(r));
      case "balance":return cancelled?"Not due":money(dueOf(r));
      case "gst":return money(t.tax);
      case "status":return invoicePaymentStatus(r)||"—";
      case "saleType":return text(r.saleType)||"—";
      case "items":return linesOf(r).length+" items";
      default:return "—";
    }
  };
  const printHead=printColumns.map(printColName);
  const previewRows=printPreview?printRows.slice(0,100):[];
  const printData=previewRows.map(r=>printColumns.map(key=>printCell(r,key)));
  const fullPrintData=()=>printRows.map(r=>printColumns.map(key=>printCell(r,key)));
  const printPreviewCsv=()=>{const csv=[printHead,...fullPrintData()].map(row=>row.map(safeCsvCell).join(",")).join("\n");const a=document.createElement("a");a.href=URL.createObjectURL(new Blob([csv],{type:"text/csv;charset=utf-8"}));a.download="sales-invoices-grid.csv";a.click();URL.revokeObjectURL(a.href);};
  const printListPreview = printPreview && (
    <Modal title="Print grid — preview" onClose={() => setPrintPreview(false)}
      footer={<>
        <button className="ag-btn ag-btn-soft" onClick={printPreviewCsv} disabled={!printRows.length}>Export CSV</button>
        <button className="ag-btn ag-btn-soft" onClick={() => setPrintPreview(false)}>Close</button>
        <button className="ag-btn ag-btn-primary" disabled={!printRows.length} onClick={() => {if(printRows.length>500){props.notify("For a large report, export all to CSV or print a selected grid page to keep the browser responsive.");return;}setPrintPreview(false);ui.print({
          title:"Sales Invoices",date:today,meta:[["Scope",printScopeLabel],["Showing",label.replace(" to "," – ")]],
          table:{head:printHead,rows:fullPrintData(),right:printColumns.map((key,i)=>printNumeric(key)?i:-1).filter(i=>i>=0),
            foot:printColumns.map((key,i)=>key==="amount"?money(printTotal):key==="paid"?money(printPaid):key==="balance"?money(printBalance):key==="gst"?money(sum(printActive,row=>totalsOf(row).tax)):i===0?"Total (active invoices)":"")},
          summary:[["Invoices",String(printActive.length)],...(printCancelled?[["Cancelled (excluded)",String(printCancelled)] as [string,string]]:[]),["Gross invoice amount",money(printTotal)],...(printNet.returned>0?[["Returns",money(printNet.returned)] as [string,string]]:[]),["Net billed",money(printNet.billed)],[api.bulkTest?"Recorded settled":"Total paid",money(printPaid)],["Balance due",money(printBalance)]],receiver:"Prepared by",
        });}}><Printer size={16}/> Print {printRows.length} invoices</button>
      </>}>
      <div className="ag-print-preview">
        <div className="ag-print-shop"><div><b>{text((api.store.shop??[])[0]?.shopName)||"Your shop"}</b><small>Sales Invoices list · {label}</small></div><span>{date(today)}</span></div>
        <div className="ag-print-grid-scope"><label>Print scope<select aria-label="Print scope" value={printScope} onChange={e=>setPrintScope(e.target.value as typeof printScope)}><option value="selected" disabled={!selectedBills.length}>Selected invoices ({selectedBills.length})</option><option value="page">Current grid page ({pageRows.length})</option><option value="filtered">All filtered invoices ({visibleRows.length})</option></select></label><small>{printColumns.length} visible columns · Same grid order and filters</small></div>
        <div className="ag-print-cards">
          <span><small>INVOICES</small><b>{printRows.length}</b></span>
          <span><small>NET BILLED</small><b>{money(printNet.billed)}</b></span>
          <span><small>{api.bulkTest?"SETTLED":"RECEIVED"}</small><b className="ag-tone-good">{money(printPaid)}</b></span>
          <span><small>BALANCE</small><b className="ag-tone-bad">{money(printBalance)}</b></span>
        </div>
        {printRows.length>previewRows.length&&<p className="ag-fl-meta">Preview: first {previewRows.length} of {printRows.length} invoices. CSV includes every selected row.</p>}<div className="ag-print-grid-scroll"><table className="ag-table"><thead><tr>{printColumns.map(key=><th key={key} className={printNumeric(key)?"ag-r":""}>{printColName(key)}</th>)}</tr></thead>
          <tbody>{previewRows.map((r,index)=><tr key={r.id} className={r.status==="Cancelled"?"ag-print-cancelled":""}>{printColumns.map((key,i)=><td key={key} className={printNumeric(key)?"ag-r ag-num":key==="invoice"?"ag-id":""}>{printData[index][i]}</td>)}</tr>)}
          {!printRows.length&&<tr><td colSpan={printColumns.length}>No invoices in this list.</td></tr>}</tbody></table></div>
      </div>
    </Modal>
  );
  const previewRow = all.find(row=>row.id===previewId);
  const collectRow = all.find(row=>row.id===collectId);
  const collectCustomer=collectRow?customerOf(collectRow):undefined;
  const historicalCancelRow=(api.store["sales-invoices"]??[]).find(r=>r.id===historicalCancelId&&r.sourceImport===true);
  const historicalCancelModal=historicalCancelRow&&<HistoricalCancelModal key={historicalCancelRow.id} row={historicalCancelRow} api={api} notify={props.notify} onClose={()=>setHistoricalCancelId("")}/>;
  const collectModal=collectRow&&collectCustomer&&<CollectModal key={collectRow.id} {...props} customer={collectCustomer} balance={num(collectCustomer.balance)} invoice={collectRow} onClose={()=>setCollectId("")}/>;
  const invoicePreview=previewRow&&(()=>{const doc=buildDoc("sales-invoices",previewRow,api.store);return doc?<PrintSheet key={previewRow.id} docs={[doc]} store={api.store} notify={props.notify} onClose={()=>setPreviewId("")}/>:null;})();
  const waRow = waBillId ? all.find(r=>r.id===waBillId) : selected;
  const waFormatModal = waFormatOpen && waRow && (
    <WhatsAppBill key={waRow.id} previewOnly={!!api.bulkTest||waRow.sourceImport===true} row={waRow} store={api.store} format={waFormat}
      choose={value=>{setWaFormat(value);try{localStorage.setItem("agri-wa-format",value)}catch{}}}
      ask={waAsk} setAsk={value=>{setWaAsk(value);try{localStorage.setItem("agri-wa-ask",String(value))}catch{}}}
      onClose={()=>{setWaFormatOpen(false);setWaBillId("");}} notify={props.notify}/>
  );
  const seasonMonthsShort = shownSeason ? shownSeason.months.replace(/\s*\d{4}/g, "") : "";
  const pageHead = (
    <header className={`ag-page-head ag-sales-head ag-sales-head-d4${artHeader?"":" ag-muse-counter-header"}`}>
      <div className="ag-d4-left">
        <div className="ag-d4-title-row">
          <span className="ag-d4-icon" aria-hidden="true"><ReceiptText size={24} /></span>
          <div className="ag-sales-head-main">
            <h1>Sales <span>Invoices</span></h1>
            <p>Home <i /> Sales <i /> Invoices</p>
            <button type="button" className="ag-invoice-today-summary" onClick={()=>choosePreset("Today")}><CalendarDays size={15}/><strong>Today · {date(today).slice(0,6)}</strong><span>{todaySales.count} invoices</span><b>{money(todaySales.amount)}</b></button>
          </div>
        </div>
        <div className="ag-d4-actions">
          <span className="ag-season-wrap">
            <button type="button" className="ag-d4-fy ag-d4-season ag-season-btn" aria-haspopup="listbox" aria-expanded={seasonOpen} aria-label="Crop season" onClick={()=>{closeSalesDropdowns("season");setSeasonOpen(v=>!v);}}>
              <Sprout size={17} />
              <span className="ag-d4-season-main"><small>SEASON</small><b>{seasonKey ? shownSeason?.name : "All Seasons"}</b></span>
              <span className="ag-d4-season-months">{seasonKey ? seasonMonthsShort : "Every season"} <ChevronDown size={15} className={seasonOpen?"ag-rot":""} /></span>
            </button>
            {seasonOpen && <span className="ag-season-panel" role="listbox" aria-label="Season">
              <b className="ag-season-title">Season</b>
              <small className="ag-season-sub">Rabi Nov–Mar · Kharif Jun–Oct · Summer Apr–May</small>
              {seasonOptions.map(o=>{ const list=live(all.filter(r=>text(r.date)>=o.from&&text(r.date)<=o.to)); const active=seasonKey===o.key; return (
                <button key={o.key} type="button" role="option" aria-selected={active} className={`ag-season-opt${active?" ag-on":""}`} onClick={()=>selectSeason(o.key)}>
                  <span className={`ag-season-ic${o.key.startsWith("kharif")?" ag-season-ic-rain":""}`}>{o.key.startsWith("kharif")?<CloudRain size={19}/>:<Wheat size={19}/>}</span>
                  <span className="ag-season-main"><b>{o.name.replace("–","-")}{o.key===currentSeason?.key && <em>CURRENT</em>}</b><small>{date(o.from)} – {date(o.to)} · {o.key.startsWith("kharif")?"Monsoon season":o.key.startsWith("summer")?"Summer season":"Winter season"}</small></span>
                  <span className="ag-season-amt"><b>{list.length} bills</b><small>{moneyShort(sum(list,r=>totalsOf(r).total))}</small></span>
                  <span className="ag-season-radio">{active?<Check size={14}/>:null}</span>
                </button>);})}
              <button type="button" role="option" aria-selected={!seasonKey} className={`ag-season-opt${!seasonKey?" ag-on":""}`} onClick={()=>selectSeason(null)}>
                <span className="ag-season-ic ag-season-ic-all"><LayoutGrid size={19}/></span>
                <span className="ag-season-main"><b>All Seasons</b><small>Every season together</small></span>
                <span className="ag-season-amt"><b>{live(all).length} bills</b><small>{moneyShort(sum(live(all),r=>totalsOf(r).total))}</small></span>
                <span className="ag-season-radio">{!seasonKey?<Check size={14}/>:null}</span>
              </button>
            </span>}
          </span>
          <button className="ag-btn ag-wa-format-btn" onClick={() => selected ? openWhatsapp(selected) : props.notify("Select an invoice to preview its WhatsApp bill")}><WhatsAppIcon size={17} /> WhatsApp format</button>
          <button className="ag-btn ag-btn-soft ag-d4-btn" onClick={() => {setPrintScope(selectedBills.length?"selected":"filtered");setPrintPreview(true);}}><Printer size={17} /> Print</button>
          <button className="ag-btn ag-btn-soft ag-d4-btn" onClick={()=>exportCsv()}><Download size={17}/> Export</button>
          <button className="ag-btn ag-btn-primary ag-new-sale-top ag-d4-btn" onClick={() => go("new-sale")}><span className="ag-d4-plus"><Plus size={15} /></span> New Sale</button>
        </div>
      </div>
      <SalesLiveClock onDayChange={setToday}/>
    </header>
  );
  const toolbarExtra = (
    <div className="ag-sales-filterbar ag-sales-filterbar-ref ag-sales-overview">
      <div className="ag-ref-filter-row ag-overview-status-row">
        <div className="ag-status-tabs ag-invoice-status-compact" role="tablist" aria-label="Invoice status">
          {["All","Paid","Partial","Credit","Cancelled","Returns"].map(value=>(
            <button key={value} role="tab" aria-selected={status===value} className={`ag-tab-${value.toLowerCase()}${status===value?" ag-on":""}`} onClick={()=>{setAgeBucket(null);setStatus(value);}}>
              {value === "All" ? <LayoutDashboard size={19} /> : value === "Paid" ? <CheckCheck size={20} /> : value === "Partial" ? <Split size={19} /> : value === "Credit" ? <Timer size={19} /> : value === "Returns" ? <Undo2 size={18} /> : <CircleX size={20} />}{value} <b>{statusCount(value)}</b></button>))}
        </div>
        {themeToggle}
        
      </div>
      <div className="ag-ref-filter-row ag-ref-grid-toolbar">
        <label className="ag-grid-search"><Search size={17}/><input id="ag-sales-search" aria-label="Search sales invoices" placeholder="Search farmer, village or invoice no..." value={query} onChange={e=>setQuery(e.target.value)}/><kbd>⌘K</kbd></label>
        {smallCalendar}
        <span className="ag-filters-wrap">
          <button type="button" className="ag-ref-filters" aria-expanded={filtersOpen} onClick={()=>{closeSalesDropdowns("filters");setFiltersOpen(v=>!v);}}><Filter size={17} /> Filters {([saleType,villageFilter].filter(v=>v!=="All").length+(ageBucket!==null?1:0))>0 && <b className="ag-filters-badge">{[saleType,villageFilter].filter(v=>v!=="All").length+(ageBucket!==null?1:0)}</b>} <ChevronDown size={15} /></button>
          {filtersOpen && <span className="ag-filters-panel" role="dialog" aria-label="Filters">
            <span className="ag-filters-cols">
              <label>SALE TYPE<MuseSelect label="Sale type" value={saleType} options={[{value:"All",label:"Retail and wholesale"},"Retail","Wholesale"]} onChange={setSaleType}/></label>
              <label>VILLAGE<MuseSelect label="Village" value={villageFilter} options={[{value:"All",label:"All villages"},...[...new Set(all.map(r=>text(customerOfEarly(r)?.village)).filter(Boolean))].sort(),{value:"__none",label:"No village"}]} onChange={setVillageFilter}/></label>
              <label>SORT<MuseSelect label="Sort" value={`${sort.key}:${sort.dir}`} options={[{value:"date:-1",label:"Newest first"},{value:"date:1",label:"Oldest first"},{value:"amount:-1",label:"Amount high"},{value:"balance:-1",label:"Balance high"}]} onChange={v=>{const [k,d]=v.split(":");setSort({key:k as InvoiceColumn,dir:Number(d) as 1|-1});}}/></label>
            </span>
            <b className="ag-aging-title">Balance aging <em>tap a bucket to filter</em></b>
            <span className="ag-aging-row">{ageRanges.map(([a,b],i)=>{const list=live(rowsBase).filter(r=>dueOf(r)>0&&daysUntil(today,text(r.date))>=a&&daysUntil(today,text(r.date))<=b);return <button key={i} type="button" className={`ag-aging-${i}`} aria-pressed={ageBucket===i} style={ageBucket===i?{outline:"2px solid #16835c",outlineOffset:2}:undefined} onClick={()=>{setStatus("All");setAgeBucket(v=>v===i?null:i)}}><small>{b>9000?"60+ days":`${a}–${b} days`}</small><b>{money(sum(list,dueOf))}</b><em>{list.length} bills</em></button>})}</span>
            <span className="ag-filters-stats"><span>Total sales<b>{money(total)}</b></span><span>Average bill<b>{money(rows.length?Math.round(total/rows.length):0)}</b></span><span>GST in bills<b>{money(sum(rows,r=>totalsOf(r).tax))}</b></span><span>Discount given<b>{money(sum(rows,r=>num((r as Row).discount)))}</b></span><span>Retail · Wholesale<b>{money(sum(rows.filter(r=>r.saleType!=="Wholesale"),r=>totalsOf(r).total))} · {money(sum(rows.filter(r=>r.saleType==="Wholesale"),r=>totalsOf(r).total))}</b></span></span>
            <button type="button" className="ag-filters-clear" onClick={()=>{setSaleType("All");setVillageFilter("All");setStatus("All");setAgeBucket(null);setQuery("");}}>× Clear filters</button>
          </span>}
        </span>
        <span className="ag-modes-wrap">
          <button type="button" className="ag-filter ag-modes-btn" aria-haspopup="listbox" aria-expanded={modesOpen} onClick={()=>{closeSalesDropdowns("modes");setModesOpen(v=>!v);}}>
            <LayoutGrid size={16} /> {payMode==="All" ? "All Modes" : payMode} <ChevronDown size={14} /></button>
          {modesOpen && <span className="ag-modes-menu ag-modes-rich" role="listbox" aria-label="Payment mode"><span className="ag-modes-head">PAID BY — PAYMENT MODE</span>
            {["All",...PAY_MODES,"Credit","Split",CROP_MODE].map(mode=>(
              <button key={mode} type="button" role="option" aria-selected={payMode===mode} className={payMode===mode?"ag-on":""}
                onClick={()=>{setPayMode(mode);setModesOpen(false);}}>
                <span className="ag-mode-icon">{mode==="UPI"?<UpiIcon size={13}/>:mode==="Cash"?<Banknote size={16}/>:mode==="Card"?<CreditCard size={16}/>:mode==="Bank transfer"?<Landmark size={16}/>:mode==="Cheque"?<ReceiptText size={16}/>:mode==="Credit"?<HandCoins size={16}/>:mode==="Split"?<Split size={16}/>:<LayoutGrid size={16}/>}</span>
                <span className="ag-mode-main"><b>{mode==="All"?"All Modes":mode}</b><small>{mode==="All"?"Everything together":mode==="Credit"?"Given on credit":mode===CROP_MODE?"Automatically linked crop purchases":`Paid by ${mode.toLowerCase()}`}</small></span>
                <span className="ag-mode-count"><b>{live(modeOptionRows).filter(r=>matchesMode(r,mode)).length}</b><small>bills · {money(mode==="All"?ledgerBillTotals(modeOptionRows).billed:mode==="Credit"?sum(live(modeOptionRows),dueOf):mode===CROP_MODE?sum(live(modeOptionRows),cropPaid):sum(live(modeOptionRows).filter(r=>matchesMode(r,mode)),r=>r.sourceImport===true?receivedByMode(r,modeReceiptIndex(r),mode,directByInvoice.get(r.id)):Math.min(invoiceCashReceived(r),totalsOf(r).total)))}</small></span>{payMode===mode?" ✓":""}
              </button>))}
          </span>}
        </span>
        <span className="ag-grid-settings-wrap">
          <button className="ag-grid-settings-btn ag-apple-settings" aria-label="Grid settings" title="Settings — add / remove fields" onClick={()=>{closeSalesDropdowns("settings");setGridSettings(v=>!v);}}><Settings size={20}/></button>
          {gridSettingsPanel}
        </span>
      </div>
    </div>
  );

  if (theme === "A" || theme === "B" || theme === "C") {
    if (editId) return <RecordsScreen {...props} module={moduleById("sales-invoices")} filter={filter} filterLabel={label} above={above} toolbarExtra={toolbarExtra} openEditId={editId} primary={{label:"New sale",onClick:()=>go("new-sale")}} />;
    const balanceFirst=theme==="B"?[...visibleRows].sort((a,b)=>dueOf(b)-dueOf(a)).slice((safePage-1)*perPage,safePage*perPage):[];
    const yesterday=addDays(today,-1),weekStart=addDays(today,-7);
    const groups: [string, Row[]][] = theme==="C"?[
      ["Today", pageRows.filter((r) => text(r.date) === today)],
      ["Yesterday", pageRows.filter((r) => text(r.date) === yesterday)],
      ["This week", pageRows.filter((r) => text(r.date) < yesterday && text(r.date) >= weekStart)],
      ["Older", pageRows.filter((r) => text(r.date) < weekStart)],
    ]:[];
    const billCard = (row: Row) => {
      const customer = customerOf(row); const due = dueOf(row);
      return (
        <article key={row.id} className={`ag-bill-card${selected?.id === row.id ? " ag-on" : ""}${row.status==="Cancelled" ? " ag-card-cancelled" : ""}`} onClick={() => setSelectedId(row.id)}>
          <span className={`ag-farmer-avatar ag-av-${avatarTone(text(row.customer))}`}>{initialsOf(text(row.customer))}</span>
          <span className="ag-two ag-grow"><b>{displayPartyName(row.customer)}</b>
            <small className="ag-village"><span className="ag-village-pin"><MapPin size={11} fill="currentColor" /></span>{text(customer?.village) || "—"} · {text(row.no)} · {date(row.date)}</small></span>
          <span className="ag-two ag-invoice-card-money"><b className="ag-num">{money(totalsOf(row).total)}</b>
            <small className={row.status==="Cancelled" ? "ag-cancelled-text" : due > 0 ? "ag-tone-bad" : "ag-tone-good"}>{row.status==="Cancelled" ? "⦸ CANCELLED" : due > 0 ? `${money(due)} due` : "Paid"}</small></span>
          {rowActions(row)}
        </article>
      );
    };
    return (<>
      {pageHead}{waFormatModal}{collectModal}{historicalCancelModal}{invoicePreview}{above}{toolbarExtra}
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
              const vrows=rows.filter(r=>text(customerOf(r)?.village)===village); const vtotal=ledgerBillTotals(vrows).billed;
              const vpct=vtotal?Math.round((sum(vrows,r=>Math.min(invoiceCashReceived(r),ledgerBill(r).billed))/vtotal)*100):0;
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
      {theme!=="A"&&cardPager}{printListPreview}
    </>);
  }

  // D Split Receipt and A+D Combination share the summary and filters above;
  // D lists bills as cards, A+D keeps the A table beside the D receipt.
  return (
    <>
      {pageHead}{waFormatModal}{collectModal}{historicalCancelModal}{invoicePreview}
      {above}
      {toolbarExtra}
      <div className={theme === "D" ? "ag-invoice-split" : "ag-invoice-combo"}>
        {theme === "D" ? (
          <section className="ag-invoice-list" aria-label="Invoices">
            {visibleRows.length === 0 && <Empty title="No invoices">No bills match these filters.</Empty>}
            {pageRows.map((row) => (
              <button key={row.id} className={`ag-invoice-card${selected?.id === row.id ? " ag-on" : ""}${row.status==="Cancelled" ? " ag-card-cancelled" : ""}`} onClick={() => setSelectedId(row.id)}>
                <span className="ag-avatar ag-avatar-soft">{text(row.customer).slice(0, 1)}</span>
                <span className="ag-two ag-grow">
                  <b>{displayPartyName(row.customer)}</b>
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
      {theme==="D"&&cardPager}{printListPreview}
    </>
  );
}

/* ================================================================== */
/* Customers: overview, then one dashboard per customer                */
/* ================================================================== */

const LEDGER_DESIGNS = [
  { id: "khataPremium", label: "Ledger Premium" },
  { id: "khata", label: "Premium Cards" },
  { id: "village", label: "Village Command" },
  { id: "collection", label: "Collection First" },
  { id: "pro1", label: "Ageing Ledger" },
  { id: "pro2", label: "Collection Ledger" },
  { id: "pro3", label: "Dues Ledger" },
] as const;
type LedgerDesign = (typeof LEDGER_DESIGNS)[number]["id"];
const LEDGER_PAGE_SIZES=[12,20,30,50] as const;
const LEDGER_PAGE_SIZE_KEY="agriledger-ledger-page-size";
const ledgerPageSizeOf=(value:unknown):number=>LEDGER_PAGE_SIZES.some(size=>size===Number(value))?Number(value):12;
const LEDGER_CHART_MODES=["line","bars","area","donut"] as const;
type LedgerChartMode=(typeof LEDGER_CHART_MODES)[number];
const LEDGER_CHART_KEY="agriledger-ledger-chart-mode";
const ledgerChartModeOf=(value:unknown):LedgerChartMode=>LEDGER_CHART_MODES.some(mode=>mode===value)?value as LedgerChartMode:"line";
const LEDGER_SORT_MODES=["Due first","Name A-Z","Village","Bought high"] as const;
const LEDGER_SORT_KEY="agriledger-ledger-sort";
const ledgerSortOf=(value:unknown):string=>LEDGER_SORT_MODES.some(mode=>mode===value)?String(value):"Due first";

const HISTORICAL_PROFILE_FIELDS=[["shopFarmerId","Farmer ID"],["phone","Mobile number"],["altPhone","Alternate mobile"],["email","Email"],["village","Village"],["mandal","Mandal"],["district","District"],["state","State"],["pin","PIN code"],["address","Address"],["crops","Crops"]] as const;

function HistoricalFarmerProfile({customer,api,notify,onBack}: Pick<ScreenProps,"api"|"notify"> & {customer:Row;onBack:()=>void}) {
  const [form,setForm]=useState<Record<string,string>>(()=>Object.fromEntries(HISTORICAL_PROFILE_FIELDS.map(([key])=>[key,text(customer[key])])));
  const save=()=>{
    const changed:Row={id:customer.id,firmId:customer.firmId};
    for(const [key] of HISTORICAL_PROFILE_FIELDS){
      const value=key==="shopFarmerId"?form[key]:form[key].trim();
      if(key==="shopFarmerId"){const issue=shopFarmerIdProblem(value);if(issue){notify(issue);return;}if(value&&(api.store.customers??[]).some(c=>c.id!==customer.id&&(text(c.firmId)||"main")===(text(customer.firmId)||"main")&&shopFarmerIdValue(c.shopFarmerId).toLowerCase()===value.toLowerCase())){notify("This shop ID already belongs to another farmer.");return;}}
      if(value===text(customer[key]))continue;
      if((key==="phone"||key==="altPhone")&&value&&!/^(?:91)?[6-9][0-9]{9}$/.test(value.replace(/[+\s()-]/g,""))){notify("Enter a valid 10-digit mobile number");return;}
      if(key==="pin"&&value&&!/^\d{6}$/.test(value)){notify("Enter a valid 6-digit PIN code");return;}
      changed[key]=value;
    }
    if(Object.keys(changed).length===2){notify("No profile changes to save");onBack();return;}
    api.update("customers",changed,"Historical farmer profile edited");
    notify("Farmer profile updated");
    onBack();
  };
  return <Modal title="Edit farmer profile" onClose={onBack} footer={<div className="ag-muse-collect-foot"><button type="button" className="ag-btn ag-btn-outline" onClick={onBack}>Cancel</button><button type="button" className="ag-btn ag-btn-primary" onClick={save}><Check size={16}/> Save changes</button></div>}>
    <div className="ag-muse-collect"><div className="ag-muse-collect-cards"><div><small>Farmer / party</small><b>{displayPartyName(customer.name)}</b></div><div><small>Historical balance (protected)</small><b>{money(customer.balance)}</b></div></div>
    <p className="ag-muse-collect-notice">Edit contact and farming details here. Imported bills, balances, party name and original source data are protected.</p>
    <div className="ag-muse-collect-fields">{HISTORICAL_PROFILE_FIELDS.map(([key,label])=><label key={key} className={key==="address"||key==="crops"?"ag-muse-wide":undefined}>{label}<input value={form[key]} onChange={e=>setForm(prev=>({...prev,[key]:e.target.value}))} inputMode={key==="phone"||key==="altPhone"?"tel":key==="pin"?"numeric":undefined}/></label>)}</div></div>
  </Modal>;
}

export function Customers(props: PageProps) {
  const { api, go } = props;
  const [openId, setOpenId] = useState(text(props.prefill?.openId));
  const [collectId,setCollectId]=useState("");
  const [editId, setEditId] = useState("");
  const [ledgerDesign, setLedgerDesign] = useState<LedgerDesign>(() => {
    try { const saved = window.localStorage.getItem("agriledger-farmer-ledger-design"); return LEDGER_DESIGNS.some((d) => d.id === saved) ? (saved as LedgerDesign) : "khataPremium"; } catch { return "khataPremium"; }
  });
  const [ledgerQuery, setLedgerQuery] = useState("");
  const [bulkPage,setBulkPage]=useState(1);
  const [farmerPageSize,setFarmerPageSize]=useState(()=>{try{return ledgerPageSizeOf(window.localStorage.getItem(LEDGER_PAGE_SIZE_KEY));}catch{return 12}});
  const ledgerCardsStart=useRef<HTMLParagraphElement>(null);
  const [ledgerVillage, setLedgerVillage] = useState("All villages");
  const [ledgerPick, setLedgerPick] = useState("");
  const [trendSeason, setTrendSeason] = useState(() => seasonOfDate(todayIso()));
  const [trendFrom, setTrendFrom] = useState("");
  const [trendTo, setTrendTo] = useState("");
  const [trendView, setTrendView] = useState<LedgerChartMode>(()=>{try{return ledgerChartModeOf(window.localStorage.getItem(LEDGER_CHART_KEY))}catch{return "line"}});
  const firmId=api.firmId||"main";
  const setFirmId=(id:string)=>api.selectFirm?.(id);
  const [firmMenu, setFirmMenu] = useState(false);
  const [firmQuery,setFirmQuery]=useState("");
  const firmMenuRef=useRef<HTMLDivElement>(null);
  const firmTriggerRef=useRef<HTMLButtonElement>(null);
  const [addFirmOpen,setAddFirmOpen]=useState(false);
  useEffect(()=>{
    if(!firmMenu){setFirmQuery("");return;}
    const outside=(event:MouseEvent)=>{if(event.target instanceof Node&&!firmMenuRef.current?.contains(event.target))setFirmMenu(false);};
    const escape=(event:KeyboardEvent)=>{if(event.key==="Escape"){setFirmMenu(false);firmTriggerRef.current?.focus();}};
    document.addEventListener("mousedown",outside);
    document.addEventListener("keydown",escape);
    return()=>{document.removeEventListener("mousedown",outside);document.removeEventListener("keydown",escape);};
  },[firmMenu]);
  const [villageMore, setVillageMore] = useState(false);
  const [villageMorePosition, setVillageMorePosition] = useState<CSSProperties>({visibility:"hidden"});
  const villageMoreRef = useRef<HTMLSpanElement>(null);
  const villagePanelRef = useRef<HTMLDivElement>(null);
  const villageInputRef = useRef<HTMLInputElement>(null);
  const placeVillageMore = useCallback(() => {
    const el = villageMoreRef.current; if (!el) return;
    const rect = el.getBoundingClientRect();
    const margin = 10, gap = 6;
    const width = Math.min(420, Math.max(0, window.innerWidth - margin * 2));
    const left = Math.max(margin, Math.min(rect.left, window.innerWidth - width - margin));
    const above = rect.top - margin - gap, below = window.innerHeight - rect.bottom - margin - gap;
    const openUp = below < 320 && above > below;
    const available = openUp ? above : below;
    const height = Math.min(342, Math.max(0, available));
    const style: CSSProperties = available < 180
      ? {left, width, top: Math.max(margin, Math.min(rect.top, window.innerHeight - 342 - margin)), maxHeight:Math.min(342,window.innerHeight-margin*2)}
      : {left, width, maxHeight:height, ...(openUp ? {bottom:window.innerHeight-rect.top+gap} : {top:rect.bottom+gap})};
    setVillageMorePosition(style);
  }, []);
  const closeVillageMore = useCallback((restoreFocus = true) => {
    setVillageMore(false);
    if (restoreFocus) villageMoreRef.current?.querySelector("button")?.focus({preventScroll:true});
  }, []);
  useEffect(() => {
    if (!villageMore) return;
    placeVillageMore();
    villageInputRef.current?.focus({preventScroll:true});
    // Keep the inner list scrollable; close the dropdown when the page or sidebar scrolls.
    const scroll = (event: Event) => { if (!(event.target instanceof Node) || !villagePanelRef.current?.contains(event.target)) closeVillageMore(false); };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") closeVillageMore(); };
    const down = (e: MouseEvent) => {
      if (!villageMoreRef.current?.contains(e.target as Node) && !villagePanelRef.current?.contains(e.target as Node)) closeVillageMore(false);
    };
    window.addEventListener("resize", placeVillageMore);
    window.addEventListener("scroll", scroll, true);
    document.addEventListener("keydown", key);
    document.addEventListener("mousedown", down);
    return () => {
      window.removeEventListener("resize", placeVillageMore);
      window.removeEventListener("scroll", scroll, true);
      document.removeEventListener("keydown", key);
      document.removeEventListener("mousedown", down);
    };
  }, [villageMore, placeVillageMore, closeVillageMore]);
  const [villageSearch, setVillageSearch] = useState("");
  const [ledgerStatus, setLedgerStatus] = useState("All");
  const [ledgerSort, setLedgerSort] = useState(()=>{try{return ledgerSortOf(window.localStorage.getItem(LEDGER_SORT_KEY))}catch{return "Due first"}});
  const [ledgerView, setLedgerView] = useState<"grid"|"list">(() => { try { return window.localStorage.getItem("agriledger-ledger-view") === "list" ? "list" : "grid"; } catch { return "grid"; } });
  const [showRangeCal, setShowRangeCal] = useState(false);
  const [farmerForm, setFarmerForm] = useState<""|"new"|string>("");
  useEffect(()=>setBulkPage(1),[ledgerQuery,ledgerVillage,ledgerStatus,ledgerSort,ledgerDesign,ledgerView,firmId,farmerPageSize]);
  useEffect(() => { try { window.localStorage.setItem("agriledger-ledger-view", ledgerView); } catch { /* private mode */ } }, [ledgerView]);
  useEffect(() => { try { window.localStorage.setItem("agriledger-farmer-ledger-design", ledgerDesign); } catch { /* private mode */ } }, [ledgerDesign]);
  useEffect(()=>{try{window.localStorage.setItem(LEDGER_PAGE_SIZE_KEY,String(farmerPageSize));}catch{/* private mode */}},[farmerPageSize]);
  useEffect(()=>{try{window.localStorage.setItem(LEDGER_CHART_KEY,trendView)}catch{/* private mode */}},[trendView]);
  useEffect(()=>{try{window.localStorage.setItem(LEDGER_SORT_KEY,ledgerSort)}catch{/* private mode */}},[ledgerSort]);
  // Synchronize only display preferences between browser tabs, never transactions or firm selection.
  useEffect(()=>{
    const sync=(event:StorageEvent)=>{
      if(event.key===LEDGER_PAGE_SIZE_KEY)setFarmerPageSize(ledgerPageSizeOf(event.newValue));
      if(event.key===LEDGER_CHART_KEY)setTrendView(ledgerChartModeOf(event.newValue));
      if(event.key===LEDGER_SORT_KEY)setLedgerSort(ledgerSortOf(event.newValue));
      if(event.key==="agriledger-ledger-view")setLedgerView(event.newValue==="list"?"list":"grid");
      if(event.key==="agriledger-farmer-ledger-design")setLedgerDesign(LEDGER_DESIGNS.some(d=>d.id===event.newValue)?event.newValue as LedgerDesign:"khataPremium");
    };
    window.addEventListener("storage",sync);return()=>window.removeEventListener("storage",sync);
  },[]);
  // The edit request is used once; clearing it stops the form reopening later.
  useEffect(() => {
    if (!editId) return;
    const timer = window.setTimeout(() => setEditId(""), 0);
    return () => window.clearTimeout(timer);
  }, [editId]);
  // Multiple firms: rows without a firmId belong to the main firm, so existing
  // data stays put; a new firm starts empty with its own farmers/bills/dues.
  const shopRow = ((api.allFirmsStore??api.store).shop??[]).find(r=>(text(r.firmId)||"main")==="main") ?? ({} as Row);
  const firms: Row[] = [{ id: "main", shopName: text(shopRow.shopName) || "Main firm", logo: text(shopRow.logo) }, ...(api.store.firms ?? [])].map(f=>{const profile=((api.allFirmsStore??api.store).shop??[]).find(r=>(text(r.firmId)||"main")===f.id);return {...f,shopName:text(profile?.shopName)||text(f.shopName),logo:text(profile?.logo)||text(f.logo)}});
  const activeFirm = firms.find((f) => f.id === firmId) ?? firms[0];
  const inFirm = (row: Row) => (text(row.firmId) || "main") === activeFirm.id;
  const allFirmRecords=api.allFirmsStore??api.store;
  const firmStats=useMemo(()=>{
    type Counts={farmers:number;bills:number;products:number;due:number;advance:number};
    const map=new Map<string,Counts>();
    const get=(row:Row)=>{const key=text(row.firmId)||"main";let counts=map.get(key);if(!counts){counts={farmers:0,bills:0,products:0,due:0,advance:0};map.set(key,counts);}return counts;};
    if(!firmMenu)return map;
    for(const row of allFirmRecords.customers??[])if(row.name!=="Walk-in customer"){const c=get(row);c.farmers++;const bal=num(row.balance);c.due+=Math.max(0,bal);c.advance+=Math.max(0,-bal);}
    for(const row of allFirmRecords["sales-invoices"]??[])get(row).bills++;
    for(const row of allFirmRecords.products??[])get(row).products++;
    return map;
  },[firmMenu,allFirmRecords]);
  const firmCounts=(id:string)=>firmStats.get(id)??{farmers:0,bills:0,products:0,due:0,advance:0};
  const customers = (api.store.customers ?? []).filter(inFirm);
  const paddyWeights=useMemo(()=>paddyKgByFarmer(paddyPurchaseEvents(api.store,{workspace:api.workspaceMode??(api.bulkTest?"old":"new"),bulkTest:api.bulkTest,firmId:activeFirm.id})),[api.store,api.bulkTest,api.workspaceMode,activeFirm.id]);
  const farmerPaddyKg=(c:Row)=>paddyWeights.get(c.id)??0;
  const invoices = useMemo(()=>live((api.store["sales-invoices"] ?? []).filter(r=>(text(r.firmId)||"main")===activeFirm.id)),[api.store["sales-invoices"],activeFirm.id]);
  const invoicesByParty=useMemo(()=>{const m=new Map<string,Row[]>();for(const r of invoices){const k=text(r.customer),a=m.get(k)??[];a.push(r);m.set(k,a)}return m},[invoices]);
  const today = todayIso();
  const picked = customers.find((row) => row.id === openId);

  const bought = useMemo(() => {
    const map = new Map<string, number>();
    invoices.forEach((row) => map.set(text(row.customer), (map.get(text(row.customer)) ?? 0) + ledgerBill(row).billed));
    return map;
  }, [invoices]);
  const paidMap = useMemo(() => {
    const map = new Map<string, number>();
    invoices.forEach((row) => map.set(text(row.customer), (map.get(text(row.customer)) ?? 0) + ledgerBill(row).settled));
    return map;
  }, [invoices]);
  const billCountMap = useMemo(() => {
    const map = new Map<string, number>();
    invoices.forEach((row) => map.set(text(row.customer), (map.get(text(row.customer)) ?? 0) + 1));
    return map;
  }, [invoices]);
  const cashMap = useMemo(() => {
    const map = new Map<string, number>();
    (api.store["cash-advances"] ?? []).filter(r=>inFirm(r)&&r.status!=="Reversed"&&r.status!=="Cancelled"&&(api.bulkTest?r.historicalTest===true||r.sourceImport===true:r.historicalTest!==true&&r.sourceImport!==true)).forEach((row) => map.set(text(row.customer), (map.get(text(row.customer)) ?? 0) + num(row.amount)));
    return map;
  }, [api.store["cash-advances"]]);

  const editing=farmerForm&&farmerForm!=="new"?customers.find(c=>c.id===farmerForm):undefined;
  const historicalEdit=editing?.sourceImport===true?<HistoricalFarmerProfile key={editing.id} customer={editing} api={api} notify={props.notify} onBack={()=>setFarmerForm("")}/>:null;
  if (farmerForm&&!historicalEdit) {
    if(farmerForm!=="new"&&!editing)return <><Empty title="Farmer not found"/><button className="ag-btn ag-btn-outline" onClick={()=>setFarmerForm("")}>Back to farmers</button></>;
    return <NewFarmerEntry {...props} customer={editing} firmId={activeFirm.id} shopName={text(activeFirm.shopName)}
      onBack={() => setFarmerForm("")} onSaved={(row) => { setFarmerForm(""); setOpenId(row.id); }} />;
  }
  if (picked) {
    return (
      <><InsideLedger
        {...props}
        customer={picked}
        onBack={() => setOpenId("")}
        onEdit={() => setFarmerForm(picked.id)}
      />{historicalEdit}</>
    );
  }

  const firmNamed = customers.filter((c) => c.name !== "Walk-in customer");
  const creditByParty=new Map<string,number>();
  if(api.bulkTest){
    const invoiceGroups=new Map<string,Row[]>(),returnGroups=new Map<string,Row[]>();
    for(const r of api.store["sales-invoices"]??[]){if(r.sourceImport!==true)continue;const k=text(r.customer),g=invoiceGroups.get(k)??[];g.push(r);invoiceGroups.set(k,g);}
    for(const r of api.store["sales-returns"]??[]){if(r.historicalReturn!==true)continue;const k=text(r.customer),g=returnGroups.get(k)??[];g.push(r);returnGroups.set(k,g);}
    for(const c of firmNamed){if(c.sourceImport!==true)continue;const st={...api.store,"sales-invoices":invoiceGroups.get(text(c.name))??[],"sales-returns":returnGroups.get(text(c.name))??[]};const credit=historicalSourceCredits(st,c);if(!credit.problem&&credit.total>0)creditByParty.set(c.id,credit.total);}
  }
  const firmCredit=(c:Row)=>creditByParty.get(c.id)??0;
  const displayBalance=(c:Row)=>firmCredit(c)>0?Math.round((num(c.balance)+firmCredit(c))*100)/100:num(c.balance);
  const displayBalances=(list:Row[])=>{const v=farmerBalances(list.map(c=>({...c,balance:displayBalance(c)})));return {...v,advance:v.advance+list.reduce((n,c)=>n+firmCredit(c),0)};};
  const displayDueRow=(c:Row)=>({...c,balance:displayBalance(c)===0&&firmCredit(c)>0?-firmCredit(c):displayBalance(c)});
  const named = firmNamed.filter(c=>villageMatches(c,ledgerVillage));
  const namedNames=new Set(named.map(c=>text(c.name)));
  const scopedInvoices=invoices.filter(r=>namedNames.has(text(r.customer)));
  const dueStates=new Map(named.map(c=>[c.id,farmerDueStatus(displayDueRow(c),invoicesByParty.get(text(c.name))??[],today)]));
  const debtors = named.filter((c) => displayBalance(c) > 0).sort((a, b) => displayBalance(b) - displayBalance(a));
  const topBuyers = [...named].sort((a, b) => (bought.get(text(b.name)) ?? 0) - (bought.get(text(a.name)) ?? 0)).filter((c) => bought.get(text(c.name)));
  const active = named.filter((c) => (invoicesByParty.get(text(c.name))??[]).some(r=>daysUntil(r.date,today)>=-30)).length;
  const overLimit = named.filter((c) => num(c.creditLimit) > 0 && displayBalance(c) > num(c.creditLimit)).length;
  const {due:totalDue,advance:totalAdvance}=displayBalances(named);
  const firmBalances=displayBalances(firmNamed);
  const villages = [...new Set(named.map(villageKey).filter(v=>v!==MISSING_VILLAGE))].sort();
  const firmVillages = [...new Set(firmNamed.map(villageKey))].sort();
  const missingVillageCount=firmNamed.filter(c=>villageKey(c)===MISSING_VILLAGE).length;
  const villageDues = firmVillages.map(village=>{
    const members=firmNamed.filter(c=>villageKey(c)===village);
    return {village,due:displayBalances(members).due,count:members.filter(c=>displayBalance(c)>0).length};
  }).sort((a,b)=>b.due-a.due);
  const ledgerRows = [...named]
    .filter(c=>farmerMatchesSearch(c,ledgerQuery))
    .filter((c) => ledgerStatus === "All" || (ledgerStatus === "Due" && displayBalance(c) > 0) || (ledgerStatus === "Clear" && displayBalance(c) === 0 && firmCredit(c)===0) || (ledgerStatus==="Advance" && (displayBalance(c)<0||firmCredit(c)>0))
      || (ledgerStatus === "Over-limit" && num(c.creditLimit) > 0 && displayBalance(c) > num(c.creditLimit))
      || (ledgerStatus === "Overdue" && dueStates.get(c.id)?.status==="overdue"))
    .sort((a, b) => ledgerSort === "Name A-Z" ? text(a.name).localeCompare(text(b.name))
      : ledgerSort === "Village" ? text(a.village).localeCompare(text(b.village)) || displayBalance(b) - displayBalance(a)
      : ledgerSort === "Bought high" ? (bought.get(text(b.name)) ?? 0) - (bought.get(text(a.name)) ?? 0)
      : displayBalance(b) - displayBalance(a));
  const rankedFarmers=ledgerRows.filter(c=>displayBalance(c)>0);
  const listTotals=displayBalances(ledgerDesign==="collection"?rankedFarmers:ledgerRows);
  const isListFiltered=ledgerVillage!==ALL_VILLAGES||!!ledgerQuery.trim()||ledgerStatus!=="All"||ledgerDesign==="collection";
  const displayedFarmers=ledgerDesign==="collection"?rankedFarmers:ledgerRows;
  const farmerPage=boundedPage(displayedFarmers,bulkPage,farmerPageSize);
  const boundedFarmers=farmerPage.rows;
  const pageNumbers=[...new Set([1,farmerPage.page-1,farmerPage.page,farmerPage.page+1,farmerPage.pages].filter(n=>n>=1&&n<=farmerPage.pages))].sort((a,b)=>a-b);
  const goFarmerPage=(page:number)=>{
    setBulkPage(Math.max(1,Math.min(farmerPage.pages,page)));
    if(ledgerDesign==="khataPremium")window.requestAnimationFrame(()=>ledgerCardsStart.current?.scrollIntoView({block:"start",behavior:"auto"}));
  };
  const selectedFarmer = ledgerRows.find((c) => c.id === ledgerPick) ?? rankedFarmers[0] ?? ledgerRows[0];
  const ageBuckets=[{key:"not-due",label:"Not overdue",value:0},{key:"1-30",label:"1-30 days overdue",value:0},{key:"31-60",label:"31-60 days overdue",value:0},{key:"61-90",label:"61-90 days overdue",value:0},{key:"90+",label:"Over 90 days overdue",value:0},{key:"unknown",label:"Terms not recorded",value:0}];
  const farmerByName=new Map(named.map(c=>[text(c.name),c]));
  for(const invoice of scopedInvoices){
    const c=farmerByName.get(text(invoice.customer));if(!c)continue;
    const bucket=ageBuckets.find(b=>b.key===farmerAgeingBucket(c,invoice,today));
    if(bucket)bucket.value+=ledgerBill(invoice).due;
  }
  const ageing=ageBuckets.map(b=>({...b,value:Math.round(b.value*100)/100}));
  const farmerActions = (c: Row) => c.sourceImport===true?<span className="ag-fl-actions"><button className="ag-fl-collect ag-collect-action" disabled={displayBalance(c)<=0} title="Collect payment" onClick={()=>setCollectId(c.id)}><HandCoins size={14}/> Collect</button><button className="ag-fl-icon ag-fl-ledger" title="Ledger" onClick={()=>setOpenId(c.id)}><BookOpen size={14}/> Ledger</button><button className="ag-fl-icon ag-fl-edit" title="Edit farmer" onClick={()=>setFarmerForm(c.id)}><Pencil size={14}/></button></span>:(
    <span className="ag-fl-actions">
      <button className="ag-fl-collect ag-collect-action" disabled={displayBalance(c)<=0} onClick={() => setCollectId(c.id)}><HandCoins size={14} /> Collect</button>
      {text(c.phone) && <a className="ag-fl-icon ag-fl-wa" title="WhatsApp" target="_blank" rel="noreferrer" href={whatsappLink(c.phone, `Namaste ${displayPartyName(c.name)}, your balance due is ${money(displayBalance(c))}. Please pay when possible.`)}><WhatsAppIcon size={16} /></a>}
      {text(c.phone) && <a className="ag-fl-icon ag-fl-call" title="Call" href={`tel:${text(c.phone).replace(/\s/g, "")}`}><Phone size={14} /></a>}
      <button className="ag-fl-icon ag-fl-ledger" title="Ledger" onClick={() => setOpenId(c.id)}><BookOpen size={14} /> Ledger</button>
      <button className="ag-fl-icon ag-fl-edit" title="Edit farmer" onClick={() => setFarmerForm(c.id)}><Pencil size={14} /></button>
    </span>
  );
  const farmerMeta = (c: Row) => [text(c.phone), text(c.crops), text(c.gstin) ? `GSTIN ${text(c.gstin)}` : "",`Paddy purchased: ${paddyTonnesLabel(farmerPaddyKg(c))}`].filter(Boolean).join(" · ");
  const villageBadge = (c: Row) => villageKey(c)!==MISSING_VILLAGE ? <span className="ag-fl-village-badge"><MapPin size={13} />{villageLabel(villageKey(c))}</span> : <span className="ag-fl-village-badge ag-fl-village-missing"><MapPin size={13} />Village not added</span>;
  const creditMeter = (c: Row) => {
    const used = num(c.creditLimit) > 0 ? Math.max(0,Math.min(100, (displayBalance(c) / num(c.creditLimit)) * 100)) : 0;
    return <span className="ag-fl-meter"><i style={{ width: `${used}%` }} /><small>{num(c.creditLimit) > 0 ? `${Math.round(used)}% of ${money(c.creditLimit)} limit` : "No credit limit"}</small></span>;
  };
  const farmerCard = (c: Row) => (
    <article key={c.id} className={`ag-fl-card ${displayBalance(c) > 0 ? "ag-fl-due" : "ag-fl-clear"}`}>
      <button className="ag-fl-card-main" onClick={() => { setLedgerPick(c.id); setOpenId(c.id); }}>
        <span className="ag-avatar ag-avatar-soft">{initialsOf(text(c.name))}</span>
        <span className="ag-grow"><b>{displayPartyName(c.name)}</b>{villageBadge(c)}<small>{farmerMeta(c) || text(c.type)}</small></span>
        <span className="ag-fl-amount"><b>{money(displayBalance(c))}</b>{firmCredit(c)>0&&<small>Firm credit {money(firmCredit(c))}</small>}<small>{displayBalance(c) > 0 ? "Due" : displayBalance(c)<0?"Advance":"Clear"}</small></span>
      </button>
      {creditMeter(c)}
      <div className="ag-fl-card-foot"><small>Bought {money(bought.get(text(c.name)) ?? 0)} · Paid {money(paidMap.get(text(c.name)) ?? 0)} · {billCountMap.get(text(c.name)) ?? 0} bills{(cashMap.get(text(c.name)) ?? 0) > 0 ? ` · principal lent ${money(cashMap.get(text(c.name)) ?? 0)}` : ""}</small>{farmerActions(c)}</div>
    </article>
  );
  const miniLedger = () => selectedFarmer ? (
    <section className="ag-card ag-fl-mini">
      <header className="ag-card-head"><h2>{displayPartyName(selectedFarmer.name)}</h2><b className="ag-num">{money(displayBalance(selectedFarmer))} due</b></header>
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
      <ul className="ag-mini">{debtors.slice(0, 5).map((c) => <li key={c.id}><button className="ag-mini-open" onClick={() => setOpenId(c.id)}><span className="ag-grow"><b>{displayPartyName(c.name)}</b><small>{[text(c.village),text(c.phone)].filter(Boolean).join(" · ")}</small></span><b className="ag-num">{money(displayBalance(c))}</b></button></li>)}</ul>
    </section>
  );

  const receiptsAll = (api.store.receipts ?? []).filter(r=>inFirm(r)&&namedNames.has(text(r.customer))&&!["cancelled","reversed","void"].includes(text(r.status).toLowerCase()));
  const monthKey = today.slice(0, 7);
  const collectedMonth = sum(receiptsAll.filter((r) => !isPaddyReceipt(r)&&text(r.date).slice(0, 7) === monthKey), (r) => num(r.amount));
  const paddyMonth=sum(receiptsAll.filter(r=>isPaddyReceipt(r)&&text(r.date).slice(0,7)===monthKey),r=>num(r.amount));
  const seasonOf = (iso: string) => { const y = Number(iso.slice(0,4)), m = Number(iso.slice(5,7)); if (m >= 11) return `Rabi ${y}-${String(y+1).slice(2)}`; if (m <= 3) return `Rabi ${y-1}-${String(y).slice(2)}`; if (m <= 5) return `Summer ${y}`; return `Kharif ${y}`; };
  const trendSeasons = [...new Set([seasonOf(today), ...[...scopedInvoices,...receiptsAll].map(r=>r.date).filter(isValidLedgerDate).map(seasonOf)])].sort().reverse();
  const trendOptions={season:trendSeason,from:trendFrom,to:trendTo,today};
  const hasCustomRange=!!(trendFrom||trendTo);
  const overviewSummary=ledgerBillTotals(scopedInvoices);
  const overviewBought=overviewSummary.billed;
  const overviewCollected=overviewSummary.settled;
  const overviewReceipts=sum(receiptsAll.filter(r=>!isPaddyReceipt(r)),r=>num(r.amount));
  const overviewCrop=sum(receiptsAll.filter(isPaddyReceipt),r=>num(r.amount));
  const trendInvoices=scopedInvoices.filter(r=>trendDateMatches(r.date,trendOptions));
  const trendReceipts=receiptsAll.filter(r=>trendDateMatches(r.date,trendOptions));
  const trendSummary=ledgerBillTotals(trendInvoices);
  const trendTotal=trendSummary.billed,trendCollected=trendSummary.settled,trendDue=trendSummary.due;
  const trendMonths=farmerTrendBuckets(trendInvoices,trendReceipts,trendOptions);
  const trendGrouped=trendMonths.some(b=>b.fromMonth&&b.fromMonth!==b.toMonth);
  const trendRangeLabel=hasCustomRange?(trendFrom||"…")+" to "+(trendTo||"…"):trendSeason;
  // Nice axis scale: round the peak up to a 1/2/5 step so gridlines land on
  // readable amounts (e.g. peak 4,40,877 -> axis 0..5,00,000 in 1,25,000s
  // is avoided; step 1,00,000, top 5,00,000).
  const trendRawMax = Math.max(1, ...trendMonths.flatMap((m) => [m.collected, m.billed]));
  const trendStep = (() => { const rough = trendRawMax / 4; const pow = Math.pow(10, Math.floor(Math.log10(rough))); const n = rough / pow; return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * pow; })();
  const trendMax = Math.ceil(trendRawMax / trendStep) * trendStep;
  const trendTicks = Array.from({ length: Math.round(trendMax / trendStep) + 1 }, (_, i) => i * trendStep);
  const trendX = (i: number) => trendMonths.length === 1 ? 50 : 4 + (i / (trendMonths.length - 1)) * 92;
  const trendY = (v: number) => 96 - (v / trendMax) * 90;
  const trendPts = trendMonths.map((m,i) => `${trendX(i)},${trendY(m.collected)}`).join(" ");
  const trendBilledPts = trendMonths.map((m,i) => `${trendX(i)},${trendY(m.billed)}`).join(" ");
  const trendRate = trendTotal ? Math.round((trendCollected/trendTotal)*100) : 0;
  const overdue60 = ageing.filter(b=>b.key==="61-90"||b.key==="90+").reduce((total,b)=>total+b.value,0);
  const clearCount = named.filter((c) => displayBalance(c) === 0&&firmCredit(c)===0).length;
  const advanceCount = named.filter(c=>displayBalance(c)<0||firmCredit(c)>0).length;
  const latestReceiptByParty=new Map<string,Row>();for(const r of receiptsAll.filter(r=>!isPaddyReceipt(r))){const key=text(r.customer),prev=latestReceiptByParty.get(key);if(!prev||text(r.date)>text(prev.date))latestReceiptByParty.set(key,r)}
  const lastPaidOf=(c:Row)=>latestReceiptByParty.get(text(c.name));
  const latestLedgerReceipt=receiptsAll.filter(r=>!isPaddyReceipt(r)).reduce<Row|undefined>((latest,r)=>namedNames.has(text(r.customer))&&num(r.amount)>0&&!["cancelled","reversed","void"].includes(text(r.status).toLowerCase())&&(!latest||text(r.date)>text(latest.date))?r:latest,undefined);
  const settlementRate=overviewBought?Math.round(overviewCollected/overviewBought*100):0;
  const statusInfo=(c:Row)=>dueStates.get(c.id)??farmerDueStatus(displayDueRow(c),invoicesByParty.get(text(c.name))??[],today);
  const statusLabel=(c:Row)=>{const d=statusInfo(c);return d.status==="overdue"?"OVERDUE":d.status==="unknown"?"UNKNOWN":d.status==="clear"?"CLEAR":d.status==="advance"?"ADVANCE":"DUE";};
  const statusTitle=(c:Row)=>{const d=statusInfo(c);return d.status==="overdue"?`${d.overdueDays} days overdue`:d.status==="unknown"?"Payment due; credit terms or due date not recorded":d.status==="advance"?"Advance credit":d.status==="clear"?"Clear account":d.nextDue?`Payment due ${date(d.nextDue)}`:"Payment due";};
  const statusTone=(c:Row)=>{const d=statusInfo(c);return d.status==="clear"||d.status==="advance"?"is-clear":d.status==="overdue"?"is-overdue":"is-due";};
  const dueAgeLabel=(c:Row)=>{const d=statusInfo(c);return d.status==="overdue"?`${d.overdueDays} days late`:d.status==="unknown"?"Unknown":d.status==="clear"?"Clear":d.status==="advance"?"Advance":d.nextDue&&d.nextDue>today?`In ${daysUntil(d.nextDue,today)} days`:"Due today";};
  const agePill = (c: Row) => {const d=statusInfo(c);return <span title={statusTitle(c)} className={`ag-fl-pill ${d.status==="clear"||d.status==="advance"?"ag-fl-pill-ok":d.overdueDays>60?"ag-fl-pill-bad":"ag-fl-pill-warn"}`}>{d.status==="overdue"?`${d.overdueDays} days overdue`:d.status==="unknown"?"Terms unknown":d.status==="advance"?"Advance":d.status==="clear"?"Cleared":dueAgeLabel(c)}</span>;};
  const villageFull = villageDues.map((row) => { const mine = firmNamed.filter((c) => villageKey(c) === row.village); const billedV = sum(mine, (c) => bought.get(text(c.name)) ?? 0); const collectedV = sum(mine, (c) => paidMap.get(text(c.name)) ?? 0); const cashV = sum(mine, (c) => cashMap.get(text(c.name)) ?? 0); return { ...row, billed: billedV, collected: collectedV, cash: cashV, pct: billedV ? Math.round((collectedV / billedV) * 100) : 100, farmers: mine.length }; });
  const recordedVillageFull=villageFull.filter(r=>r.village!==MISSING_VILLAGE);
  const ageingActual=ageing.reduce((s,b)=>s+b.value,0);
  const ageingTotal = Math.max(1, ageingActual);
  const ageingColors = ["var(--ag-good)", "var(--ag-info)", "var(--ag-warn)", "var(--ag-pesticide)", "var(--ag-bad)", "var(--ag-muted)"];
  let acc = 0; const donut = `conic-gradient(${ageing.map((b, i) => { const from = acc; acc += (b.value / ageingTotal) * 100; return `${ageingColors[i]} ${from}% ${acc}%`; }).join(",")})`;
  const target = collectedMonth + totalDue; const targetPct = target ? Math.round((collectedMonth / target) * 100) : 0;
  const kpiIcons = [Wallet, Clock3, CheckCircle2, Users];
  const kpiRow = (items: [string, string, string][]) => (<div className="ag-fl-kpis">{items.map(([label, value, sub], i) => { const Icon = kpiIcons[i % kpiIcons.length]; return (<div key={label} className={`ag-fl-kpi ag-fl-kpi-${i}`}><span className="ag-fl-kpi-icon"><Icon size={18} /></span><span className="ag-fl-kpi-text"><span>{label}</span><b>{value}</b><small>{sub}</small></span></div>); })}</div>);
  const ageingDonut = (<section className="ag-card ag-fl-panel"><header className="ag-card-head"><h2>Ageing Summary</h2></header><div className="ag-fl-donutwrap"><div className="ag-fl-donut" style={{ background: donut }}><span><b>{moneyShort(ageingActual)}</b><small>Bill due</small></span></div><ul className="ag-mini ag-grow">{ageing.map((b, i) => <li key={b.label}><span className="ag-grow"><i className="ag-fl-dot" style={{ background: ageingColors[i] }} />{b.label}</span><b className="ag-num">{money(b.value)}</b><small>{Math.round((b.value / ageingTotal) * 100)}%</small></li>)}</ul></div>{overdue60 > 0 && <p className="ag-fl-alert">⚠ {money(overdue60)} overdue for more than 60 days. Follow up this week.</p>}</section>);
  const topDues = (<section className="ag-card ag-fl-panel"><header className="ag-card-head"><h2><Trophy size={17} className="ag-fl-icon-gold" /> Top 5 Dues</h2></header><ul className="ag-mini">{debtors.slice(0, 5).map((c, i) => <li key={c.id}><button className="ag-mini-open" onClick={() => { setLedgerPick(c.id); setOpenId(c.id); }}><span className="ag-fl-rank">{i + 1}</span><span className="ag-avatar ag-avatar-soft">{initialsOf(text(c.name))}</span><span className="ag-grow"><b>{displayPartyName(c.name)}</b>{villageBadge(c)}</span><b className="ag-num ag-fl-red">{money(displayBalance(c))}</b></button></li>)}</ul></section>);
  const targetPanel = (<section className="ag-card ag-fl-panel"><header className="ag-card-head"><h2><Target size={17} className="ag-fl-icon-orange" /> Collection Target</h2></header><div className="ag-fl-target"><b>{targetPct}%</b><span>{money(collectedMonth)} collected<small>of {money(target)} (collected + due)</small></span></div><span className="ag-fl-meter"><i style={{ width: `${targetPct}%` }} /></span><p className="ag-fl-meta">Remaining <b>{money(totalDue)}</b> · {debtors.length} farmers to collect</p></section>);
  const rankedRows = ()=>(<div className="ag-fl-ranked">{boundedFarmers.map((c, i) => { const lp = lastPaidOf(c); return (<article key={c.id} className={`ag-fl-rankrow ${selectedFarmer?.id === c.id ? "ag-fl-selected" : ""}`}><span className="ag-fl-rank">{(farmerPage.page-1)*farmerPageSize+i+1}</span><button className="ag-fl-card-main ag-grow" onClick={() => setLedgerPick(c.id)}><span className="ag-avatar ag-avatar-soft">{initialsOf(text(c.name))}</span><span className="ag-grow"><b>{displayPartyName(c.name)}</b><span className="ag-fl-rank-meta">{villageBadge(c)}{text(c.phone) ? <small>{text(c.phone)}</small> : null}<small title={paddyWeightTitle(farmerPaddyKg(c))}>Paddy purchased: {paddyTonnesLabel(farmerPaddyKg(c))}</small></span></span></button>{agePill(c)}<span className="ag-fl-amount"><small>BALANCE DUE</small><b>{money(displayBalance(c))}</b><small>{lp ? `Last paid: ${money(lp.amount)} · ${date(lp.date)}` : "No payment yet"}</small></span>{farmerActions(c)}</article>); })}{debtors.length === 0 && <Empty title="No customer owes you" />}</div>);

  const above = (
    <>
      <section className={`ag-fl ag-fl-${ledgerDesign}`}>
        <header className="ag-fl-head ag-fl-headbar">
          <div className="ag-fl-firmwrap" ref={firmMenuRef}>
            <button ref={firmTriggerRef} type="button" className="ag-fl-firm" onClick={() => setFirmMenu((v) => !v)} aria-haspopup="dialog" aria-expanded={firmMenu} aria-label={`Switch firm, current firm ${text(activeFirm.shopName)}`}>
              {text(activeFirm.logo) ? <img src={text(activeFirm.logo)} alt="" /> : <span className="ag-fl-firmlogo"><Sprout size={20} /></span>}
              <span className="ag-fl-firmname"><b>{text(activeFirm.shopName)}</b><small>Fertilizer • Pesticide • Seed</small></span>
              <ChevronDown size={16} />
            </button>
            {firmMenu && (
              <div className="ag-fl-firmmenu ag-fl-firmmenu-v2" role="dialog" aria-label="Switch billing firm">
                <div className="ag-fl-fm-header"><span className="ag-fl-fm-headicon"><Building2 size={19}/></span><span><b>Switch billing firm</b><small>Choose the shop you want to work in</small></span><span className="ag-fl-fm-count">{firms.length} {firms.length===1?"firm":"firms"}</span></div>
                {firms.length>5&&<label className="ag-fl-fm-search"><Search size={16}/><input autoFocus value={firmQuery} onChange={e=>setFirmQuery(e.target.value)} placeholder="Search firms" aria-label="Search firms"/></label>}
                <div className="ag-fl-fm-list">
                  {firms.filter(f=>text(f.shopName).toLowerCase().includes(firmQuery.trim().toLowerCase())).map((f) => { const counts = firmCounts(f.id); const active=f.id===activeFirm.id; return (
                    <button key={f.id} type="button" className={`ag-fl-fm-card ${active?"ag-fl-firm-on":""}`} aria-pressed={active}
                      onClick={() => { setFirmId(f.id); setFirmMenu(false); setLedgerVillage("All villages"); firmTriggerRef.current?.focus(); }}>
                      <span className="ag-fl-fm-identity">
                        {text(f.logo) ? <img src={text(f.logo)} alt="" /> : <span className="ag-fl-firmlogo">{initialsOf(text(f.shopName))||<Building2 size={20}/>}</span>}
                        <span className="ag-fl-fm-name"><b>{text(f.shopName)}</b><small>{active?"Current billing firm":"Available firm"}</small></span>
                        <span className={`ag-fl-fm-status ${active?"is-active":""}`}>{active?<><CheckCircle2 size={13}/> Active</>:<>Switch <ChevronRight size={13}/></>}</span>
                      </span>
                      <span className="ag-fl-fm-metrics">
                        <span><Users size={14}/><span><b>{counts.farmers.toLocaleString("en-IN")}</b><small>Farmers</small></span></span>
                        <span><ReceiptText size={14}/><span><b>{counts.bills.toLocaleString("en-IN")}</b><small>Bills</small></span></span>
                        <span><ShoppingCart size={14}/><span><b>{counts.products.toLocaleString("en-IN")}</b><small>Products</small></span></span>
                      </span>
                      <span className={`ag-fl-fm-due ${counts.due>0?"is-due":"is-clear"}`} title={`Outstanding ${money(counts.due)}; advance credit ${money(counts.advance)} (separate)`}><span><Wallet size={14}/> Balance due</span><b>{money(counts.due)}</b></span>
                    </button>); })}
                  {!firms.some(f=>text(f.shopName).toLowerCase().includes(firmQuery.trim().toLowerCase()))&&<small className="ag-fl-fm-empty">No matching firm</small>}
                </div>
                <div className="ag-fl-fm-footer">
                  <button type="button" className="ag-fl-fm-create" onClick={()=>{setFirmMenu(false);setAddFirmOpen(true);}}><Plus size={17}/> Add new firm</button>
                  <button type="button" className="ag-fl-fm-profile" onClick={() => { setFirmMenu(false); go("shop"); }}><Settings size={16}/> Shop profile</button>
                </div>
              </div>
            )}
          </div>
          {addFirmOpen&&<FirmSetupDialog existingNames={firms.map(f=>text(f.shopName))} onClose={()=>setAddFirmOpen(false)} onSave={profile=>{const id=uid();api.create("firms",{...profile,id});setAddFirmOpen(false);setFirmId(id);props.notify(`${text(profile.shopName)} firm added successfully · Shop profile saved`);}}/>}

          <span className="ag-fl-datepill"><CalendarDays size={14} /> {date(today)} · {seasonOf(today)}</span>
          <div className="ag-fl-design" title="Change Farmers Ledger theme"><LayoutGrid size={15} /><span>Theme</span>
            <MuseSelect label="Farmers Ledger theme" value={ledgerDesign} options={LEDGER_DESIGNS.map(d=>({value:d.id,label:d.label}))} onChange={value=>setLedgerDesign(value as LedgerDesign)} compact width={205}/>
          </div>
          <button type="button" className="ag-fl-bell" title="Notifications" onClick={() => go("dues")}><Bell size={17} />{debtors.length > 0 && <i>{debtors.length}</i>}</button>
          <button type="button" className="ag-fl-newfarmer" onClick={() => setFarmerForm("new")}><Plus size={16} /> New Farmer Entry</button>
        </header>
        {collectId && customers.find(c=>c.id===collectId) && <CollectModal {...props} customer={customers.find(c=>c.id===collectId)!} balance={num(customers.find(c=>c.id===collectId)!.balance)} onClose={()=>setCollectId("")}/>}
          <nav className="ag-fl-nav" aria-label="Ledger sections">
            <button type="button" onClick={() => go("dashboard")}><LayoutDashboard size={16}/>Dashboard</button>
            <button type="button" className="ag-fl-nav-on" aria-current="page"><BookOpen size={16}/>Ledger</button>
            <button type="button" onClick={() => go("stock")}><Sprout size={16}/>Stock</button>
            <button type="button" onClick={() => go("sales-invoices")}><ShoppingCart size={16}/>Sales</button>
            <button type="button" onClick={() => go("receipts")}><HandCoins size={16}/>Payments</button>
            <button type="button" onClick={() => go("reports")}><Table2 size={16}/>Reports</button>
          </nav>
        {ledgerDesign !== "khataPremium" && (<div className="ag-fl-tools ag-fl-toolbar">
          <label className="ag-fl-search"><Search size={15} /><input value={ledgerQuery} onChange={(e) => setLedgerQuery(e.target.value)} placeholder="Search farmer, village, phone, crop..." /></label>
          <span className="ag-fl-statuschips">{["All", "Due", "Overdue", "Clear", ...(totalAdvance>0||ledgerStatus==="Advance"?["Advance"]:[]), "Over-limit"].map((st) => (
            <button key={st} type="button" className={ledgerStatus === st ? "ag-fl-chip-on" : ""} onClick={() => setLedgerStatus(st)}>{st}</button>))}</span>
          <select value={ledgerSort} onChange={(e) => setLedgerSort(e.target.value)} aria-label="Sort farmers">
            {["Due first", "Name A-Z", "Village", "Bought high"].map((o) => <option key={o}>{o}</option>)}
          </select>
          <span className="ag-fl-viewtoggle" role="group" aria-label="Grid or list view">
            <button type="button" title="Grid view" className={ledgerView === "grid" ? "ag-fl-chip-on" : ""} onClick={() => setLedgerView("grid")}><LayoutGrid size={15} /></button>
            <button type="button" title="List view" className={ledgerView === "list" ? "ag-fl-chip-on" : ""} onClick={() => setLedgerView("list")}><List size={15} /></button>
          </span>
          <select aria-label="Filter village" value={ledgerVillage} onChange={e=>setLedgerVillage(e.target.value)}><option value={ALL_VILLAGES}>All villages</option>{villageFull.map(row=><option key={row.village} value={row.village}>{villageLabel(row.village)}</option>)}</select>
          <span className="ag-fl-total">{isListFiltered?"Filtered due":"Total due"} <b>{money(listTotals.due)}</b></span>
        </div>)}
        {ledgerDesign !== "khataPremium"&&<p className="ag-fl-meta">Overview: {villageLabel(ledgerVillage)} · List: {ledgerRows.length} filtered farmers · Due {money(listTotals.due)}{listTotals.advance>0?` · Advance ${money(listTotals.advance)}`:""}</p>}
        {ledgerDesign === "khataPremium" && (<>
          <div className="ag-fl-vd-top">
            <div className="ag-fl-vd-intro">
              <span className="ag-fl-vd-badge"><Sprout size={14} /> FARMER LEDGER · {seasonOf(today)}</span>
              <h3>Farmer Ledger.<br />Village Dues.<br /><em>Perfectly in Order.</em></h3>
              <p>Track, collect and reconcile every farmer due in one clean ledger — fertiliser, pesticide and seed bills, village by village.</p>
              <div className="ag-fl-vd-btns">
                <button className="ag-fl-vd-primary" onClick={() => go("dues")}>View Village Dues →</button>
                <button className="ag-fl-vd-ghost" title={`Download ${ledgerRows.length} ${isListFiltered?"filtered":"all"} farmers across all pages`} onClick={()=>{const csv=farmerLedgerCSV(ledgerRows,bought,creditByParty);const url=URL.createObjectURL(new Blob(["\uFEFF",csv],{type:"text/csv;charset=utf-8;"}));const a=document.createElement("a");a.href=url;a.download=isListFiltered?"farmer-ledger-filtered.csv":"farmer-ledger-all.csv";a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}}><Download size={15}/> {isListFiltered?`Download filtered (${ledgerRows.length})`:`Download Ledger (${ledgerRows.length})`}</button>
              </div>
              <div className="ag-fl-vd-hero-foot"><div className="ag-fl-vd-trust"><span className="ag-fl-trust-icon"><Users size={20}/></span><span><b>{ledgerVillage===MISSING_VILLAGE?"Village not added":`${villages.length} villages`} · {named.length} farmers</b><small>{text(activeFirm.shopName)} · {clearCount} clear accounts{advanceCount>0?` · ${advanceCount} with advance`:""}</small></span></div>
                <div className="ag-fl-vd-recent"><Wallet size={19}/><span><b>Latest Payment</b><small>{latestLedgerReceipt ? `${money(latestLedgerReceipt.amount)} · ${displayPartyName(latestLedgerReceipt.customer)}` : "No receipt recorded"}</small></span><time>{latestLedgerReceipt?date(latestLedgerReceipt.date):"—"}</time></div></div>
            </div>
            <section className="ag-fl-vd-overview" aria-label="Village dues overview">
              <header><span className="ag-fl-vd-home"><Building2 size={20} /></span><span className="ag-grow"><b>Village Dues Overview</b><small><MapPin size={12} /> {villageLabel(ledgerVillage)} · Updated today</small></span><span className="ag-fl-vd-live">● Live Ledger</span></header>
              <div className="ag-fl-vd-kpis">
                <div className="ag-fl-kpi-total"><div className="ag-fl-vd-kpi-head"><span className="ag-fl-vd-ic ag-fl-vd-ic-b"><Wallet size={16}/></span><small>NET BILLED</small></div><FitAmount value={overviewBought}/><em>{scopedInvoices.length} bills · excluding returns</em></div>
                <div className="ag-fl-kpi-collected"><div className="ag-fl-vd-kpi-head"><span className="ag-fl-vd-ic ag-fl-vd-ic-g"><CheckCircle2 size={16} /></span><small>BILLS SETTLED</small></div><FitAmount value={overviewCollected}/><em>Money receipts: {money(overviewReceipts)}{overviewCrop>0?" · Crop settled "+money(overviewCrop):""}</em></div>
                <div className="ag-fl-kpi-due"><div className="ag-fl-vd-kpi-head"><span className="ag-fl-vd-ic ag-fl-vd-ic-o"><Clock3 size={16} /></span><small>ACCOUNT DUE</small></div><FitAmount value={totalDue}/><em>{debtors.length} farmers owing · principal lent {money(sum(named,(c)=>cashMap.get(text(c.name))??0))}{totalAdvance>0?` · advances ${money(totalAdvance)} separate`:""}</em></div>
                <div className="ag-fl-kpi-rate"><div className="ag-fl-vd-kpi-head"><span className="ag-fl-vd-ic ag-fl-vd-ic-v"><Target size={16} /></span><small>SETTLEMENT RATE</small></div><b>{settlementRate}%</b><em>{clearCount} clear of {named.length} farmers{advanceCount>0?` · ${advanceCount} advance`:""}</em><span className="ag-fl-vd-rate-ring" aria-hidden="true" style={{"--fl-rate":Math.max(0,Math.min(100,settlementRate))+"%"} as CSSProperties}><span>{settlementRate}%</span></span></div>
              </div>
              <section className="ag-fl-trend" aria-label="Collection trend">
                <header><b>Bill Settlement by Invoice Date</b><span className="ag-fl-trend-views" role="group" aria-label="Chart type">{(["line","bars","area","donut"] as const).map((v) => <button key={v} type="button" data-chart={v} aria-pressed={trendView===v} className={trendView===v?"ag-fl-chip-on":""} title={v==="area"?"Compare billed and settled amounts as filled trends":v==="donut"?"Settlement share for selected period":v==="bars"?"Compare monthly billed and settled amounts":"Monthly billed and settled trends"} onClick={() => setTrendView(v)}><svg className="ag-fl-charttype-icon" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{v==="line"?<><path d="M3 3v14h14"/><path d="m5 13 4-4 3 2 5-6"/></>:v==="bars"?<><path d="M3 17h14"/><rect x="4" y="10" width="3" height="5" rx=".5"/><rect x="9" y="5" width="3" height="10" rx=".5"/><rect x="14" y="8" width="3" height="7" rx=".5"/></>:v==="area"?<><path d="M3 3v14h14"/><path d="M5 15v-3l4-5 4 3 4-5v10Z" fill="currentColor" fillOpacity=".24"/><path d="m5 12 4-5 4 3 4-5"/></>:<><circle cx="10" cy="10" r="6.5"/><path d="M10 3.5v4M16.5 10h-4"/><circle cx="10" cy="10" r="2.6"/></>}</svg>{v[0].toUpperCase()+v.slice(1)}</button>)}</span></header>
                <div className="ag-fl-trend-filters">
                  <select aria-label="Season" value={trendSeason} onChange={(e) => {setTrendSeason(e.target.value);setTrendFrom("");setTrendTo("");}}><option>All seasons</option>{trendSeasons.map((x) => <option key={x}>{x}</option>)}</select>
                  <span className="ag-fl-rangecalwrap">
                    <button type="button" className="ag-fl-rangebtn" onClick={() => setShowRangeCal((v) => !v)}>
                      <CalendarDays size={14} /> {trendFrom || trendTo ? `${trendFrom ? date(trendFrom) : "…"} – ${trendTo ? date(trendTo) : "…"}` : "Custom Dates"}</button>
                    {showRangeCal && <RangeCalendar from={trendFrom} to={trendTo}
                      onRange={(f, t) => { setTrendFrom(f); setTrendTo(t); if(f||t)setTrendSeason("All seasons"); }} onClose={() => setShowRangeCal(false)} />}
                  </span>
                  {(trendFrom || trendTo || trendSeason !== seasonOf(today)) && <button type="button" onClick={() => { setTrendFrom(""); setTrendTo(""); setTrendSeason(seasonOf(today)); }}>Clear</button>}
                </div>
                {trendMonths.length === 0 ? <p className="ag-fl-meta">No bills or payments in this period.</p> : trendView === "donut" ? (
                  <div className="ag-fl-donutwrap"><div className="ag-fl-donut" style={{ background: `conic-gradient(var(--ag-good) 0 ${trendRate}%, var(--ag-warn) ${trendRate}% 100%)` }}><span><b>{trendRate}%</b><small>Collected</small></span></div><ul className="ag-mini ag-grow"><li><span className="ag-grow">Collected</span><b>{money(trendCollected)}</b></li><li><span className="ag-grow">Due</span><b>{money(trendDue)}</b></li><li><span className="ag-grow">Total Amount</span><b>{money(trendTotal)}</b></li></ul></div>
                ) : trendView === "bars" ? (
                  <div className="ag-fl-trend-bars">{trendMonths.map((m) => <span key={m.mk} title={`${m.label}: collected ${money(m.collected)} of ${money(m.billed)}`}><i className="ag-fl-bar-billed" style={{height:`${Math.max(4,(m.billed/trendMax)*100)}%`}} /><i className="ag-fl-bar-collected" style={{height:`${Math.max(4,(m.collected/trendMax)*100)}%`}} /><small>{m.label}</small></span>)}</div>
                ) : (
                  <div className="ag-fl-trend-chart">
                    <div className="ag-fl-trend-yaxis" aria-hidden="true" style={{position:"relative",minWidth:46}}>{[...trendTicks].reverse().map((t) => <span key={t} style={{position:"absolute",right:4,top:`${trendY(t)}%`,transform:"translateY(-50%)",lineHeight:1,whiteSpace:"nowrap"}}>{moneyShort(t)}</span>)}</div>
                    <div className="ag-fl-trend-plot">
                      <svg className="ag-fl-trend-svg" viewBox="0 0 100 100" preserveAspectRatio="none" role="img" aria-label={`${trendGrouped?"Grouped periods":"Monthly"} billed and collected, axis 0 to ${money(trendMax)}`}>
                        {trendTicks.map((t) => <line key={t} x1="0" y1={trendY(t)} x2="100" y2={trendY(t)} stroke="currentColor" strokeWidth="0.4" opacity={t === 0 ? 0.45 : 0.16} vectorEffect="non-scaling-stroke" />)}
                        {trendView==="area"&&trendMonths.length>1&&<><polygon points={`${trendX(0)},${trendY(0)} ${trendBilledPts} ${trendX(trendMonths.length-1)},${trendY(0)}`} fill="var(--ag-info)" fillOpacity=".20"/><polygon points={`${trendX(0)},${trendY(0)} ${trendPts} ${trendX(trendMonths.length-1)},${trendY(0)}`} fill="var(--ag-good)" fillOpacity=".32"/></>}
                        <polyline points={trendBilledPts} fill="none" stroke="var(--ag-info)" strokeWidth="2" strokeDasharray="4 3" vectorEffect="non-scaling-stroke" />
                        <polyline points={trendPts} fill="none" stroke="var(--ag-good)" strokeWidth="2.5" vectorEffect="non-scaling-stroke" />
                        {trendMonths.map((m,i)=><circle key={`b-${m.mk}`} cx={trendX(i)} cy={trendY(m.billed)} r="1.6" fill="var(--ag-info)"><title>{m.label}: billed {money(m.billed)}</title></circle>)}
                        {trendMonths.map((m,i)=><circle key={`c-${m.mk}`} cx={trendX(i)} cy={trendY(m.collected)} r="1.8" fill="var(--ag-good)"><title>{m.label}: collected {money(m.collected)} of billed {money(m.billed)}</title></circle>)}
                      </svg>
                      <div className="ag-fl-trend-labels">{trendMonths.map((m) => <span key={m.mk}>{m.label}<b>{moneyShort(m.collected)}</b><small>of {moneyShort(m.billed)}</small></span>)}</div>
                    </div>
                  </div>
                )}
                <p className="ag-fl-meta"><i className="ag-fl-dot" style={{background:"var(--ag-good)"}} /> Settled · <i className="ag-fl-dot" style={{background:trendView==="donut"?"var(--ag-warn)":"var(--ag-info)"}} /> {trendView==="donut"?"Due":"Billed"} · {trendRangeLabel}{trendGrouped?" · Grouped periods (all months included)":""} · {villageLabel(ledgerVillage)} · Named farmers only</p>
                <div className="ag-fl-trend-totals" aria-label="Collection trend totals">
                  <span><small>Billed ({hasCustomRange?"custom dates":trendSeason})</small><FitAmount value={trendTotal}/></span>
                  <span><small>Settled</small><FitAmount value={trendCollected}/></span>
                  <span><small>Bill due in period</small><FitAmount value={trendDue}/></span>
                  <span><small>Settlement rate</small><b>{trendRate}%</b></span>
                </div>
                <p className="ag-fl-meta ag-fl-trend-recon">{trendSeason === "All seasons" && !trendFrom && !trendTo
                  ? <>Matches village overview (all seasons): Bought {money(overviewBought)} · Settled {money(overviewCollected)}.</>
                  : <>Village overview is all seasons: Bought {money(overviewBought)} · Settled {money(overviewCollected)}. Difference is other periods: Bought {money(overviewBought - trendTotal)} · Collected {money(overviewCollected - trendCollected)}. Trend + difference = overview. Search/status filters affect the list and export only.</>}</p>
              </section>
            </section>
          </div>
        <div className="ag-fl-reference-filters">
        <div className="ag-fl-tools ag-fl-toolbar">
          <label className="ag-fl-search"><Search size={20} /><input aria-label="Search farmer, village or mobile" value={ledgerQuery} onChange={(e) => setLedgerQuery(e.target.value)} placeholder="Search farmer / village / mobile" /></label>
          <span className="ag-fl-statuschips">{["All", "Due", "Overdue", "Clear", ...(totalAdvance>0||ledgerStatus==="Advance"?["Advance"]:[])].map((st) => (
            <button key={st} type="button" className={ledgerStatus === st ? "ag-fl-chip-on" : ""} aria-pressed={ledgerStatus === st} onClick={() => setLedgerStatus(st)}>{st === "All" ? <LayoutGrid className="ag-fl-filter-icon ag-fl-filter-all" size={15} aria-hidden="true"/> : st === "Due" ? <Clock3 className="ag-fl-filter-icon ag-fl-filter-due" size={15} aria-hidden="true"/> : st === "Overdue" ? <Timer className="ag-fl-filter-icon ag-fl-filter-overdue" size={15} aria-hidden="true"/> : st==="Advance"?<Wallet className="ag-fl-filter-icon ag-fl-filter-clear" size={15} aria-hidden="true"/>:<CheckCircle2 className="ag-fl-filter-icon ag-fl-filter-clear" size={15} aria-hidden="true"/>}{st}</button>))}</span>
          <MuseSelect label="Sort farmers" value={ledgerSort} options={[{value:"Due first",label:"Highest due"},{value:"Name A-Z",label:"Name A-Z"},{value:"Village",label:"Village"},{value:"Bought high",label:"Highest purchases"}]} onChange={setLedgerSort} compact width={136}/>
          <span className="ag-fl-viewtoggle" role="group" aria-label="Grid or list view">
            <button type="button" title="Grid view" className={ledgerView === "grid" ? "ag-fl-chip-on" : ""} onClick={() => setLedgerView("grid")}><LayoutGrid size={18} /></button>
            <button type="button" title="List view" className={ledgerView === "list" ? "ag-fl-chip-on" : ""} onClick={() => setLedgerView("list")}><List size={18} /></button>
          </span>
        </div>
          <div className="ag-fl-village-chips" aria-label="Villages">
            <button className={ledgerVillage === "All villages" ? "ag-fl-chip-on" : ""} onClick={() => setLedgerVillage("All villages")}><MapPin size={14} /> All Villages <b>{firmNamed.length}</b></button>
            {missingVillageCount>0&&<button className={ledgerVillage===MISSING_VILLAGE?"ag-fl-chip-on":""} onClick={()=>setLedgerVillage(MISSING_VILLAGE)}><MapPin size={14}/> Village not added <b>{missingVillageCount}</b></button>}
            {recordedVillageFull.slice(0, 5).map((row) => <button key={row.village} className={ledgerVillage === row.village ? "ag-fl-chip-on" : ""} onClick={() => setLedgerVillage(row.village)}><MapPin size={14} /> {row.village} <b>{row.farmers}</b></button>)}
            {ledgerVillage !== ALL_VILLAGES && ledgerVillage!==MISSING_VILLAGE && !recordedVillageFull.slice(0, 5).some((r) => r.village === ledgerVillage) && (
              <button className="ag-fl-chip-on" onClick={() => setLedgerVillage("All villages")}><MapPin size={14} /> {villageLabel(ledgerVillage)} ✕</button>)}
            {recordedVillageFull.length > 5 && (
              <span className="ag-fl-villagemorewrap" ref={villageMoreRef}>
                <button type="button" aria-label={`Browse all ${recordedVillageFull.length} villages`} aria-expanded={villageMore} aria-haspopup="dialog" aria-controls={villageMore ? "ag-fl-village-picker" : undefined} onClick={() => {if(villageMore){closeVillageMore();return;}setVillageSearch("");placeVillageMore();setVillageMore(true)}}><MapPin size={14}/><span>+{recordedVillageFull.length - 5} Villages</span><ChevronDown size={14} /></button>
                {villageMore && createPortal(
                  <div id="ag-fl-village-picker" className="ag-village-picker" ref={villagePanelRef} role="dialog" aria-label="Choose a village" style={villageMorePosition}>
                    <div className="ag-village-picker-head">
                      <MapPin className="ag-village-picker-pin" size={15}/>
                      <div className="ag-village-picker-title"><strong>All {recordedVillageFull.length} villages</strong></div>
                      <button type="button" className="ag-village-picker-close" aria-label="Close village selector" onClick={()=>closeVillageMore()}><CircleX size={16}/></button>
                    </div>
                    <div className="ag-village-picker-search"><Search size={18}/><input ref={villageInputRef} aria-label="Search all villages" value={villageSearch} onChange={e=>setVillageSearch(e.target.value)} placeholder="Search villages..."/>{villageSearch&&<button type="button" aria-label="Clear village search" onClick={()=>{setVillageSearch("");villageInputRef.current?.focus()}}><CircleX size={16}/></button>}</div>
                    <div className="ag-village-picker-tablehead"><span>Village name</span><span>Farmers</span><span>Total due</span></div>
                    <div className="ag-village-picker-rows">
                      {recordedVillageFull.filter(r=>r.village.toLowerCase().includes(villageSearch.trim().toLowerCase())).map(row=>(
                        <button key={row.village} type="button" className={`ag-village-picker-row${ledgerVillage===row.village?" is-selected":""}`} aria-pressed={ledgerVillage===row.village} onClick={()=>{setLedgerVillage(row.village);closeVillageMore();}}>
                          <span className="ag-village-picker-name"><span className="ag-village-picker-rowicon">{ledgerVillage===row.village?<Check size={15}/>:<MapPin size={15}/>}</span><span>{row.village}</span></span>
                          <span className="ag-village-picker-count"><span className="ag-village-picker-mobilelabel">Farmers </span><b>{row.farmers}</b></span>
                          <span className="ag-village-picker-due"><span className="ag-village-picker-mobilelabel">Due </span><b>{money(row.due)}</b>{row.cash>0&&<small>Principal lent {money(row.cash)}</small>}</span>
                        </button>))}
                      {!recordedVillageFull.some(r=>r.village.toLowerCase().includes(villageSearch.trim().toLowerCase()))&&<div className="ag-village-picker-empty">No villages match your search.</div>}
                    </div>
                    <div className="ag-village-picker-foot"><span>{recordedVillageFull.filter(r=>r.village.toLowerCase().includes(villageSearch.trim().toLowerCase())).length} of {recordedVillageFull.length} villages</span><button type="button" onClick={()=>{setLedgerVillage(ALL_VILLAGES);closeVillageMore();}}>Show all farmers</button></div>
                  </div>, document.body
                )}

              </span>
            )}
          </div>
        </div>
          <p ref={ledgerCardsStart} className="ag-fl-meta">Showing {ledgerRows.length} farmers · Sorted: <b>{ledgerSort}</b> · {ledgerView==="grid"?"Grid":"List"} view · {isListFiltered?"Filtered due":"Total due"} <b>{money(listTotals.due)}</b>{listTotals.advance>0?<> · Advance <b>{money(listTotals.advance)}</b></>:null}{isListFiltered?<> · Overview due <b>{money(totalDue)}</b></>:null}{(overLimit > 0 || ledgerStatus === "Over-limit") && <> · <button type="button" className="ag-fl-overlimit-filter" aria-pressed={ledgerStatus === "Over-limit"} onClick={() => setLedgerStatus(ledgerStatus === "Over-limit" ? "All" : "Over-limit")}>Over-limit ({overLimit})</button></>}{ledgerVillage !== "All villages" ? <> · Village: <b>{villageLabel(ledgerVillage)}</b></> : null}</p>
          {(
          <div className={`ag-fl-premium-grid ag-fl-premium-grid-small ${ledgerView==="list"?"ag-fl-horizontal":""}`}>{boundedFarmers.map((c) => { const boughtAmt = bought.get(text(c.name)) ?? 0; const paidAmt = paidMap.get(text(c.name)) ?? 0; const usedPct = num(c.creditLimit) > 0 ? Math.max(0,Math.min(100, Math.round((displayBalance(c) / num(c.creditLimit)) * 100))) : 0; const lp = lastPaidOf(c); const billCount = billCountMap.get(text(c.name))??0; const creditLeft = Math.max(0, num(c.creditLimit) - displayBalance(c)); return (
            <article key={c.id} className={`ag-fl-premium-card ag-fl-card-small ${displayBalance(c)>0?"ag-fl-due":"ag-fl-clear"}`}>
              <div className="ag-fl-premium-top">
                <div className="ag-fl-p-card-identity">{text(c.photo) ? <img className="ag-fl-cardphoto" src={text(c.photo)} alt="" /> : <span className="ag-avatar ag-avatar-soft">{initialsOf(text(c.name))}</span>}
                  <div className="ag-grow"><b title={displayPartyName(c.name)}>{displayPartyName(c.name)}</b><small className="ag-fl-card-subline">{text(c.type)||"Party"} · {billCount} bills</small></div>
                  {ledgerView!=="list"&&<span className={`ag-fl-p-card-status ${statusTone(c)}`} title={statusTitle(c)}>{displayBalance(c)<=0?<CheckCircle2 size={13}/>:<Clock3 size={13}/>}{statusLabel(c)}</span>}
                </div>
                <div className="ag-fl-p-contact-row">
                  <span className="ag-fl-p-village"><span className="ag-fl-p-contact-icon"><MapPin size={15}/></span><span><b>{villageLabel(villageKey(c))}</b>{text(c.mandal)&&text(c.mandal)!==text(c.village)&&<small>{text(c.mandal)}</small>}</span></span>
                  <span className="ag-fl-p-phone"><span className="ag-fl-p-contact-icon"><Phone size={14}/></span>{text(c.phone)?c.sourceImport===true?<b>{text(c.phone)}</b>:<a href={`tel:${text(c.phone).replace(/\s/g,"")}`}>{text(c.phone)}</a>:<small>Phone not added</small>}</span>
                </div>
                <div className="ag-fl-p-crops"><span className="ag-fl-p-contact-icon"><CreditCard size={14}/></span><b>ID: {shopFarmerIdValue(c.shopFarmerId)||"Not added"}</b></div>
                <div className="ag-fl-p-crops"><span className="ag-fl-p-contact-icon"><Wheat size={15}/></span><b>{text(c.crops)||"No crop set"}</b>{c.creditDays!=null&&text(c.creditDays).trim()!==""&&<small>· {num(c.creditDays)} days credit</small>}<small title={paddyWeightTitle(farmerPaddyKg(c))} aria-label={`Paddy purchased: ${paddyTonnesLabel(farmerPaddyKg(c))}`}>· Paddy purchased: {paddyTonnesLabel(farmerPaddyKg(c))}</small></div>
              </div>
              <div className="ag-fl-cardstrip">
                <span><small><ReceiptText size={11}/> Bills</small><b>{billCount}</b></span>
                <span><small><Wallet size={11}/> Last Payment</small><b title={lp ? `${money(lp.amount)} · ${date(lp.date)}` : "No receipt"}>{lp ? `${moneyShort(lp.amount)} · ${date(lp.date).slice(0,6)}` : "—"}</b></span>
                <span><small><Clock3 size={11}/> Due Age</small><b title={statusTitle(c)}>{dueAgeLabel(c)}</b></span>
              </div>
              <div className="ag-fl-premium-credit"><span><CreditCard size={12}/> Credit Limit</span>
                <small>{num(c.creditLimit)>0? <>Used {money(displayBalance(c))} of {money(c.creditLimit)} <b>{usedPct}%</b></>:"No credit limit"}</small>
                <span className="ag-fl-meter"><i style={{ width: `${usedPct}%` }} /></span><small className="ag-fl-credit-left">{num(c.creditLimit)>0 ? `${money(creditLeft)} credit left` : c.sourceImport===true ? "Credit limit not recorded" : "No credit limit set"}</small></div>
              {(cashMap.get(text(c.name)) ?? 0) > 0 && <small className="ag-fl-cashnote">Principal lent {money(cashMap.get(text(c.name)) ?? 0)} (not in Bought)</small>}<div className="ag-fl-premium-money"><span><small>Bought</small><FitAmount value={boughtAmt}/></span><span><small>Bill settled</small><FitAmount value={paidAmt}/></span><span><small>{displayBalance(c)<0?"Advance Credit":"Balance Due"}</small><FitAmount className={displayBalance(c)>0?"ag-fl-red":"ag-fl-green"} value={Math.abs(displayBalance(c))}/>{firmCredit(c)>0&&<small>Separate firm credit {money(firmCredit(c))}</small>}</span></div>
              <div className="ag-fl-p-actions">
                <button type="button" className="ag-fl-collect ag-collect-action" disabled={displayBalance(c)<=0} title={c.sourceImport===true?"Collect payment":"Collect payment"} aria-label="Collect payment" onClick={()=>setCollectId(c.id)}><HandCoins size={ledgerView==="list"?22:16}/>{ledgerView!=="list"&&" Collect"}</button>
                {c.sourceImport===true||!text(c.phone)?<button type="button" className="ag-fl-wa" disabled title={c.sourceImport===true?"WhatsApp unavailable":"Phone not added"} aria-label="WhatsApp unavailable"><WhatsAppIcon size={ledgerView==="list"?23:19}/></button>:<a className="ag-fl-wa" title="WhatsApp" aria-label="WhatsApp" target="_blank" rel="noreferrer" href={whatsappLink(c.phone,`Namaste ${displayPartyName(c.name)}, your balance due is ${money(displayBalance(c))}. Please pay when possible.`)}><WhatsAppIcon size={ledgerView==="list"?23:19}/></a>}
                {c.sourceImport===true||!text(c.phone)?<button type="button" className="ag-fl-call" disabled title={c.sourceImport===true?"Calling unavailable":"Phone not added"} aria-label="Call unavailable"><Phone size={ledgerView==="list"?21:15}/>{ledgerView!=="list"&&" Call"}</button>:<a className="ag-fl-call" title="Call" aria-label="Call" href={`tel:${text(c.phone).replace(/\s/g,"")}`}><Phone size={ledgerView==="list"?21:15}/>{ledgerView!=="list"&&" Call"}</a>}
                <button type="button" className="ag-fl-ledger" title="Ledger" onClick={()=>setOpenId(c.id)}><BookOpen size={15}/> Ledger</button>
              </div>
              {ledgerView==="list"&&<div className="ag-fl-p-list-endstatus"><span className={`ag-fl-p-card-status ${statusTone(c)}`} title={statusTitle(c)}>{displayBalance(c)<=0?<CheckCircle2 size={13}/>:<Clock3 size={13}/>}{statusLabel(c)}</span></div>}
              <button type="button" className="ag-fl-p-edit" title="Edit farmer" aria-label="Edit farmer" onClick={()=>setFarmerForm(c.id)}><Pencil size={13}/></button>

            </article>); })}{ledgerRows.length === 0 && <Empty title="No farmer found" />}</div>)}
        </>)}
        {ledgerDesign === "khata" && (<>
          {kpiRow([["Total Farmers", String(named.length), `${debtors.length} with dues`], ["Total Dues Outstanding", money(totalDue), `from ${debtors.length} farmers · ${money(overdue60)} overdue`], ["Collected This Month", money(collectedMonth), `${receiptsAll.filter((r) => !isPaddyReceipt(r)&&text(r.date).slice(0, 7) === monthKey).length} money payments${paddyMonth?" · Crop adjusted "+money(paddyMonth):""}`], ["Clear Accounts", String(clearCount), `${named.length ? Math.round((clearCount / named.length) * 100) : 0}% of farmers`]])}
          <div className="ag-fl-collection"><section className="ag-card ag-fl-panel"><header className="ag-card-head"><h2>Farmer Cards</h2><small>{debtors.length} with dues</small></header><div className="ag-fl-cards ag-fl-cards-one">{boundedFarmers.map((c) => (<article key={c.id} className="ag-fl-khatacard"><button className="ag-fl-card-main ag-grow" onClick={() => setLedgerPick(c.id)}><span className="ag-avatar ag-avatar-soft">{initialsOf(text(c.name))}</span><span className="ag-grow"><b>{displayPartyName(c.name)}</b>{villageBadge(c)}<small>{farmerMeta(c)}</small></span></button><span className="ag-fl-amount"><small>Balance Due</small><b>{money(displayBalance(c))}</b></span>{agePill(c)}{farmerActions(c)}</article>))}</div></section>
          <div className="ag-fl-side">{miniLedger()}{targetPanel}{topDues}</div></div>
        </>)}
        {ledgerDesign === "village" && (<>
          {kpiRow([["Total Due", money(totalDue), `${debtors.length} farmers · ${villages.length} villages`], ["Overdue (60+ days)", money(overdue60), "needs follow-up"], ["Collected (This Month)", money(collectedMonth), `${receiptsAll.filter((r) => !isPaddyReceipt(r)&&text(r.date).slice(0, 7) === monthKey).length} money payments${paddyMonth?" · Crop adjusted "+money(paddyMonth):""}`], ["Clear (Zero Balance)", String(clearCount), `${named.length ? Math.round((clearCount / named.length) * 100) : 0}% of farmers`]])}
          <div className="ag-fl-village">
            <section className="ag-card ag-fl-panel"><header className="ag-card-head"><h2><MapPin size={17} className="ag-fl-icon-orange" /> Village Dues</h2><button className="ag-link" onClick={() => setLedgerVillage("All villages")}>All Villages ›</button></header>
              <ul className="ag-mini">{villageFull.map((row) => (<li key={row.village}><button className={`ag-mini-open ag-fl-villagerow ${ledgerVillage === row.village ? "ag-fl-on" : ""}`} onClick={() => setLedgerVillage(ledgerVillage === row.village ? "All villages" : row.village)}><span className="ag-grow"><span className="ag-fl-village-badge"><MapPin size={13} />{villageLabel(row.village)}</span><small>{row.farmers} farmers · {row.pct}% collected</small><span className="ag-fl-meter"><i style={{ width: `${row.pct}%` }} /></span><small>Collected {money(row.collected)} / Bought {money(row.billed)}{row.cash>0?` · principal lent ${money(row.cash)}`:""}</small></span><b className="ag-num">{money(row.due)}</b></button></li>))}</ul>
              <p className="ag-fl-meta">{recordedVillageFull.length} Villages · {firmNamed.length} Farmers · Firm total <b>{money(firmBalances.due)}</b></p></section>
            <section className="ag-card ag-fl-panel"><header className="ag-card-head"><h2>{ledgerVillage === ALL_VILLAGES ? "All Villages" : villageLabel(ledgerVillage)}</h2><small>{ledgerRows.length} Farmers</small></header>{<div className="ag-fl-cards">{boundedFarmers.map(farmerCard)}</div>}<p className="ag-fl-meta">Showing {ledgerRows.length} farmers · Filtered Due <b>{money(listTotals.due)}</b></p></section>
            <div className="ag-fl-side">{ageingDonut}{topDues}{targetPanel}</div>
          </div></>)}
        {ledgerDesign === "collection" && (<>
          <div className="ag-fl-hero"><div><small>{date(today)} · COLLECTION</small><h3>Collect today</h3><p>Focus on biggest dues first. Collect, remind, and close the day.</p></div>
            <div><small>COLLECTED SO FAR</small><b>{money(collectedMonth)}</b><p>{targetPct}% of {money(target)}</p></div>
            <div><small>PENDING FARMERS</small><b>{debtors.length}</b><p>{money(totalDue)} total pending</p></div>
            <div className="ag-fl-hero-bar"><span className="ag-fl-meter"><i style={{ width: `${targetPct}%` }} /></span><p>Collected {money(collectedMonth)} of {money(target)}</p></div></div>
          <div className="ag-fl-collection"><section className="ag-card ag-fl-panel"><header className="ag-card-head"><h2>Biggest dues first</h2><small>Ranked by balance</small></header>{rankedRows()}<p className="ag-fl-meta">Filtered pending: <b>{money(listTotals.due)}</b></p></section>{miniLedger()}</div>
        </>)}
        {ledgerDesign === "pro1" && (<>
          {kpiRow([["TOTAL DUES OUTSTANDING", money(totalDue), `Across ${debtors.length} farmers`], ["COLLECTED THIS MONTH", money(collectedMonth), "payments received"], ["OVERDUE (60+ DAYS)", money(overdue60), "Needs follow-up"], ["COLLECTION RATE", `${targetPct}%`, `Target ${money(target)}`]])}
          <div className="ag-fl-collection"><section className="ag-card ag-fl-panel"><header className="ag-card-head"><h2>Ageing Analysis — Collect by Bucket</h2></header><div className="ag-fl-buckets">{ageing.map((b, i) => (<div key={b.label} className="ag-fl-bucket"><span><i className="ag-fl-dot" style={{ background: ageingColors[i] }} />{b.label.toUpperCase()}</span><b>{money(b.value)}</b><small>{Math.round((b.value / ageingTotal) * 100)}% of ageing due</small></div>))}</div>{<div className="ag-fl-cards">{boundedFarmers.map(farmerCard)}</div>}</section>
          <div className="ag-fl-side">{ageingDonut}{topDues}{targetPanel}</div></div>
        </>)}
        {ledgerDesign === "pro2" && (<>
          {kpiRow([["TOTAL FARMERS", String(named.length), `${debtors.length} with dues`], ["TOTAL LEDGER DUES", money(totalDue), `to collect from ${debtors.length} farmers`], ["COLLECTED THIS MONTH", money(collectedMonth), `Target ${money(target)}`], ["BIGGEST DUE", debtors[0] ? money(displayBalance(debtors[0])) : "₹0", debtors[0] ? `${text(debtors[0].name)} · ${text(debtors[0].village)}` : "All clear"]])}
          <div className="ag-fl-collection"><section className="ag-card ag-fl-panel"><header className="ag-card-head"><h2>Farmer Ledger Collection</h2><small>{named.length} Farmers</small></header>{<div className="ag-fl-cards">{boundedFarmers.map(farmerCard)}</div>}</section>
          <div className="ag-fl-side">{topDues}{miniLedger()}</div></div>
        </>)}
        {ledgerDesign === "pro3" && (<>
          {kpiRow([["Total Dues (Balance)", money(totalDue), `${debtors.length} farmers with balance`], ["Overdue (>60 days)", money(overdue60), "farmers overdue"], ["Collected This Month", money(collectedMonth), "transactions"], ["Average Dues / Farmer", money(debtors.length ? Math.round(totalDue / debtors.length) : 0), `Across ${named.length} active ledgers`]])}
          <section className="ag-card ag-fl-panel"><header className="ag-card-head"><h2>Dues Ageing</h2><small>Outstanding by days overdue</small></header>
            <div className="ag-fl-agebar">{ageing.map((b, i) => <span key={b.label} style={{ flex: Math.max(b.value, 1), background: ageingColors[i] }} title={`${b.label}: ${money(b.value)}`} />)}</div>
            <div className="ag-fl-agebar-labels">{ageing.map((b) => <span key={b.label}>{b.label}<b>{money(b.value)}</b></span>)}</div></section>
          <section className="ag-card ag-fl-panel">{<div className="ag-fl-cards">{boundedFarmers.map(farmerCard)}</div>}</section>
        </>)}
        <footer className="ag-grid-foot ag-fl-page-footer" aria-label="Farmer pagination" style={{display:"flex",alignItems:"center",justifyContent:"space-between",gap:10,flexWrap:"wrap",marginTop:12,padding:10}}>
          <span>Showing <b>{farmerPage.total?(farmerPage.page-1)*farmerPageSize+1:0}–{Math.min(farmerPage.page*farmerPageSize,farmerPage.total)}</b> of <b>{farmerPage.total}</b> farmers</span>
          <nav aria-label="Farmer pages" style={{display:"flex",alignItems:"center",gap:5,flexWrap:"wrap"}}>
            <button type="button" className="ag-btn ag-btn-soft" disabled={farmerPage.page<=1} onClick={()=>goFarmerPage(farmerPage.page-1)}><ChevronLeft size={14}/> Previous</button>
            {pageNumbers.map((p,index)=><span key={p} style={{display:"inline-flex",gap:5,alignItems:"center"}}>{index>0&&p>pageNumbers[index-1]+1&&<span aria-hidden="true">…</span>}<button type="button" className={`ag-btn ${p===farmerPage.page?"ag-btn-primary":"ag-btn-soft"}`} aria-label={`Farmer page ${p}`} aria-current={p===farmerPage.page?"page":undefined} onClick={()=>goFarmerPage(p)}>{p}</button></span>)}
            <button type="button" className="ag-btn ag-btn-soft" disabled={farmerPage.page>=farmerPage.pages} onClick={()=>goFarmerPage(farmerPage.page+1)}>Next <ChevronRight size={14}/></button>
          </nav>
          <div style={{display:"flex",alignItems:"center",gap:10,flexWrap:"wrap"}}>
            <span>Page {farmerPage.page} of {farmerPage.pages}</span>
            <label style={{display:"flex",alignItems:"center",gap:6,whiteSpace:"nowrap"}}>Per page <MuseSelect label="Farmers per page" value={String(farmerPageSize)} options={LEDGER_PAGE_SIZES.map(String)} onChange={value=>{setBulkPage(1);setFarmerPageSize(ledgerPageSizeOf(value));}} compact width={140}/></label>
          </div>
        </footer>
      </section>
    </>
  );

  return <>{above}{historicalEdit}</>;
}

