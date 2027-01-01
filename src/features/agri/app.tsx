import {historicalStockRows} from "./historical-stock";
import { AuditHistory } from "./audit-history";
import "./audit-history.css";
import { CropLogistics } from "./crop-logistics";
import { CropPurchases } from "./crop-purchases";
import { preferredFirm, workspaceFirmKey, workspaceLocation, type WorkspaceMode } from "./workspace-mode";
import { firmScopedRows } from "./bulk-performance";
import { VyaparArchive } from "./vyapar-archive-screen";
import { invoiceReturnPrefill, dailySalesSummary } from "./invoice-grid-utils";
import { Archive, FilePlus2, ArrowLeftRight, BadgeCheck, Banknote, BookOpenText, Building2, Calculator, ClipboardList, FileCheck, FileSpreadsheet, HandCoins, MessageCircle, PackageCheck, PackageMinus, PackagePlus, Percent, ReceiptIndianRupee, ReceiptText, SlidersHorizontal, Tags, Undo2, UserCog, Wallet, Ban, ChartColumn, Check, ChevronDown, Clock, Home, Info, Lock, MapPin, Menu, Package, Palette, PanelLeftClose, PanelLeftOpen, Pencil, RefreshCw, Settings as SettingsIcon, ShoppingCart, Sprout, Store, Trash2, TriangleAlert, Truck, Users, X } from "lucide-react";
import { memo,useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { notificationKind,notificationDuration } from "./notifications";
import { date, daysUntil, money, num, stampText, text, todayIso } from "./format";
import { moduleById } from "./modules";
import { PrintSheet } from "./print";
import type { PrintDoc } from "./print";
import { FormScreen, RecordsScreen } from "./record-screen";
import { SaleBill } from "./sale";
import { GInvoiceScreen } from "./ginvoice-screen";
import { Cashbook, Dashboard, Dues, GstSummary, Reports, StockOverview } from "./screens";
import { Customers, SalesInvoices } from "./screens2";
import { SeasonSettlement } from "./screens3";
import { InstallApp } from "./install-app";
import { TaxSettings } from "./tax-settings";
import { Settings } from "./settings";
import type { Go, ScreenProps, Ui } from "./shell";
import type { HistoryEntry, SettlementInput } from "./store";
import { useAgriStore } from "./store";
import { databaseOverview,hasDatabaseSession } from "./database-connection";
import type { Row } from "./types";
import { Modal } from "./ui";
import "./mobile-tablet-responsive.css";

type PageProps = ScreenProps & { openNew?: boolean; onOpened?: () => void };

/** Screens that are hand-built instead of being drawn from a module's field list. */
const CUSTOM: Partial<Record<string, (props: PageProps) => React.ReactNode>> = {
  dashboard: Dashboard,
  "new-sale": SaleBill,
  "sales-invoices": SalesInvoices,
  "e-invoices": GInvoiceScreen,
  customers: Customers,
  season: SeasonSettlement,
  "crop-purchases": CropPurchases,
  "crop-logistics": CropLogistics,
  stock: StockOverview,
  dues: Dues,
  cashbook: Cashbook,
  gst: GstSummary,
  "tax-settings": TaxSettings,
  settings: Settings,
  reports: Reports,
  "audit-history": AuditHistory,
  "vyapar-archive": VyaparArchive,
};

const ModuleContent=memo(function ModuleContent({id,page,allowed,userLabel}:{id:string;page:PageProps;allowed:boolean;userLabel:string}){
 const active=moduleById(id),Custom=CUSTOM[active.id];
 if(!allowed)return <p className="ag-loading">No permission for {userLabel}. Ask the owner to enable it under Staff and access.</p>;
 return Custom?<Custom {...page}/>:active.kind==="form"?<FormScreen module={active} api={page.api} notify={page.notify}/>:<RecordsScreen module={active} {...page}/>;
});
/** 7 distinct side-menu designs; dashboard colours stay fixed. */
const THEMES=[
 {"id":"classic","label":"Classic Teal","description":"Pill rows, round icons","dots":["var(--muse-color-0b656c)","var(--muse-color-c26b30)","var(--muse-color-fff4e0)"]},
 {"id":"white","label":"White Clean","description":"Minimal line · dot","dots":["var(--muse-color-ffffff)","var(--muse-color-0c848c)","var(--muse-color-d17c45)"]},
 {"id":"dark","label":"Dark Premium","description":"Gold glow cards","dots":["var(--muse-color-121a23)","var(--muse-color-c29a50)","var(--muse-color-bb6733)"]},
 {"id":"glass","label":"Glass Gradient","description":"Blur glass menu cards","dots":["var(--muse-color-2f8f92)","var(--muse-color-1d7e70)","var(--muse-color-c8eee6)"]},
 {"id":"floating","label":"Floating Command","description":"Detached panel · New Bill","dots":["var(--muse-color-123c47)","var(--muse-color-ca6b36)","var(--muse-color-fff1d4)"]},
 {"id":"crop","label":"Crop Field","description":"Earthy greens · crop accents","dots":["var(--muse-color-426731)","var(--muse-color-b99741)","var(--muse-color-ac6d35)"]},
 {"id":"dual","label":"Dual Panel","description":"Icon rail + cream panel","dots":["var(--muse-color-063d45)","var(--muse-color-f9f1df)","var(--muse-color-c66e42)"]},
];
const THEME_KEY="agriledger-side-theme-v1";
/* Space sidebar exactly: main fields top, compact groups, remaining
   modules inside the All modules panel (not expanded in the rail). */
const SIDE_GROUPS=[
 {label:"MAIN",modules:["dashboard","sales-invoices","customers","dues"]},
 {label:"STOCK & PURCHASE",modules:["stock","purchase-bills","crop-purchases","crop-logistics","batches"]},
 {label:"MORE",modules:["reports","audit-history","vyapar-archive","shop"]},
 {label:"SETUP",modules:["settings"]},
];
const ALL_MODULE_GROUPS=[
 {label:"SALES",modules:["new-sale","estimates","sales-returns","receipts"]},
 {label:"PURCHASE & PRODUCTS",modules:["products","purchase-orders","goods-receipts","purchase-returns","suppliers","stock-adjustments"]},
 {label:"MONEY",modules:["cash-advances","season","supplier-payments","expenses","cashbook","whatsapp-queue"]},
 {label:"COMPLIANCE & REPORTS",modules:["e-invoices","licences","gst"]},
 {label:"MORE SETUP",modules:["users","brands","tax-rates","tax-settings"]},
];
const SIDE_LABELS:Record<string,string>={dashboard:"Dashboard","sales-invoices":"Counter Sales",customers:"Farmers Ledger",dues:"Collection Planner",stock:"Inventory / Stock","purchase-bills":"Purchase & Suppliers","crop-purchases":"Crop Purchases","crop-logistics":"Crop Dispatch / Receiving",batches:"Expiry Watch",reports:"Reports",shop:"Shop Profile",settings:"Settings","new-sale":"Sale Bill","e-invoices":"G-Invoice","whatsapp-queue":"WhatsApp","customers2":""};
const NAV_COLORS:Record<string,string>={dashboard:"var(--muse-color-28a29b)","sales-invoices":"var(--muse-color-f17832)",customers:"var(--muse-color-2ba964)",dues:"var(--muse-color-ef3d47)",stock:"var(--muse-color-3477f1)","purchase-bills":"var(--muse-color-8f52e8)","crop-purchases":"#b18231","crop-logistics":"#6b59b0",batches:"var(--muse-color-ef9326)",reports:"var(--muse-color-725ee7)",shop:"var(--muse-color-35a978)",settings:"var(--muse-color-8872e6)","new-sale":"darkorange",estimates:"steelblue","sales-returns":"indianred",receipts:"seagreen",products:"royalblue","purchase-orders":"mediumpurple","goods-receipts":"teal","purchase-returns":"sienna",suppliers:"slateblue","stock-adjustments":"darkgoldenrod","cash-advances":"forestgreen",season:"limegreen","supplier-payments":"mediumvioletred",expenses:"tomato",cashbook:"darkcyan","whatsapp-queue":"limegreen","e-invoices":"dodgerblue",licences:"darkgoldenrod",gst:"crimson",users:"mediumslateblue",brands:"darkmagenta","tax-rates":"chocolate","tax-settings":"darkcyan"};
/* Sidebar icons exactly as the Muse photo, whatever the module icon is. */
const NAV_ICONS:Record<string,typeof Home>={dashboard:Home,"sales-invoices":ShoppingCart,customers:Users,dues:MapPin,stock:Package,"purchase-bills":Truck,"crop-purchases":Sprout,"crop-logistics":Truck,batches:Clock,reports:ChartColumn,shop:Store,settings:SettingsIcon,"new-sale":ReceiptText,estimates:FileSpreadsheet,"sales-returns":Undo2,receipts:HandCoins,products:PackagePlus,"purchase-orders":ClipboardList,"goods-receipts":PackageCheck,"purchase-returns":PackageMinus,suppliers:Building2,"stock-adjustments":ArrowLeftRight,"cash-advances":Banknote,season:Sprout,"supplier-payments":Wallet,expenses:ReceiptIndianRupee,cashbook:BookOpenText,"whatsapp-queue":MessageCircle,"e-invoices":FileCheck,licences:BadgeCheck,gst:Percent,users:UserCog,brands:Tags,"tax-rates":Calculator,"tax-settings":SlidersHorizontal};

interface Confirm {
  title: string;
  body: string;
  action: string;
  danger?: boolean;
  onConfirm: () => void;
}

export function AgriApp() {
  const api = useAgriStore();
  const [cloudConnected,setCloudConnected]=useState(false);
  useEffect(()=>{const changed=()=>setCloudConnected(hasDatabaseSession());window.addEventListener("agri-cloud-connection",changed);void databaseOverview().catch(()=>{});return()=>window.removeEventListener("agri-cloud-connection",changed)},[]);
  const [activeId, setActiveId] = useState("dashboard");
  useEffect(() => { try { const q = new URLSearchParams(window.location.search).get("screen"); if (q && moduleById(q).id===q) setActiveId(q); } catch {} }, []);
  const [visit, setVisit] = useState(0);
  const [workspaceSwitching,setWorkspaceSwitching]=useState(false);
  useEffect(()=>{if(api.ready&&(api.oldWorkspaceUnavailable||api.newWorkspaceUnavailable)){setActiveId("vyapar-archive");try{window.history.replaceState(window.history.state,"",workspaceLocation(window.location.href,"vyapar-archive",api.workspaceMode??"old"))}catch{}}},[api.ready,api.oldWorkspaceUnavailable,api.newWorkspaceUnavailable,api.workspaceMode]);
  const [openNew, setOpenNew] = useState(false);
  const [prefill, setPrefill] = useState<Record<string, unknown> | undefined>();
  const [menuOpen, setMenuOpen] = useState(false);
  const [notices,setNotices]=useState<{id:number;message:string;expiresAt:number}[]>([]);
  const noticeId=useRef(0);
  const [theme, setTheme] = useState("classic");
  const [collapsed,setCollapsed]=useState(false);
  const [themeOpen, setThemeOpen] = useState(false);
  const [allOpen, setAllOpen] = useState(false);
  const [userId, setUserId] = useState(() => { try { return window.localStorage.getItem("agriledger-user") || ""; } catch { return ""; } });
  const staff = api.store.users ?? [];
  const settingsZoom = Number((api.store.settings ?? [])[0]?.zoom ?? 100);
  const currentUser = staff.find((u) => u.id === userId && u.status !== "Inactive") ?? staff.find((u) => u.role === "Owner") ?? staff[0];
  const isOwner = !currentUser || currentUser.role === "Owner";
  const can = (id: string) => {
    if (isOwner) return true;
    if(id==="vyapar-archive"||id==="audit-history")return false;
    if(id==="crop-purchases"||id==="crop-logistics")return Boolean(currentUser?.canPurchase)&&Boolean(currentUser?.canBill);
    if (["new-sale", "sales-invoices", "customers", "dues", "receipts", "sales-returns", "estimates", "e-invoices"].includes(id)) return Boolean(currentUser?.canBill);
    if (["purchase-bills", "purchase-orders", "goods-receipts", "suppliers", "supplier-payments", "purchase-returns"].includes(id)) return Boolean(currentUser?.canPurchase);
    if (["stock", "products", "batches", "stock-adjustments"].includes(id)) return Boolean(currentUser?.canEditStock) || Boolean(currentUser?.canBill);
    if (["gst", "reports", "cashbook", "season"].includes(id)) return Boolean(currentUser?.canSeeReports);
    if (["settings", "shop", "users", "tax-settings", "tax-rates", "brands", "licences"].includes(id)) return false;
    return true;
  };
  const [sheet, setSheet] = useState<PrintDoc[] | null>(null);
  const [confirm, setConfirm] = useState<Confirm | null>(null);
  const [history, setHistory] = useState<{ row: Row; title: string } | null>(null);
  const mainRef = useRef<HTMLElement>(null);
  const navRef = useRef<HTMLElement>(null);
  useEffect(() => {
    const nav = navRef.current;
    const current = nav?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!nav || !current) return;
    const panel = nav.getBoundingClientRect(), item = current.getBoundingClientRect();
    if (item.top < panel.top || item.bottom > panel.bottom) {
      nav.scrollBy({ top: item.top < panel.top ? item.top - panel.top - 8 : item.bottom - panel.bottom + 8, behavior: "smooth" });
    }
  }, [activeId, allOpen, collapsed]);

  const go = useCallback<Go>((moduleId, startNew = false, values) => {
    if(api.bulkTest&&["products","batches","stock-adjustments"].includes(moduleId)){moduleId="stock";startNew=false;values=undefined;}
    setActiveId(moduleId);
    try{window.history.replaceState(window.history.state,"",workspaceLocation(window.location.href,moduleId))}catch{}
    setOpenNew(startNew);
    setPrefill(previous=>values??(moduleId==="sales-invoices"?invoiceReturnPrefill(previous):undefined));
    // A new visit number remounts the screen, so a prefilled form always opens fresh.
    setVisit((count) => count + 1);
    setMenuOpen(false);
    setThemeOpen(false);
    mainRef.current?.scrollTo({ top: 0,behavior:"instant" });
  }, [api.bulkTest]);
  useEffect(()=>{if(api.ready&&api.bulkTest&&["products","batches","stock-adjustments"].includes(activeId))go("stock");},[api.ready,api.bulkTest,activeId,go]);

  const notify=useCallback((message:string)=>{const value=message.trim();if(value){const notice={id:++noticeId.current,message:value,expiresAt:Date.now()+notificationDuration(value)};setNotices(items=>[...items,notice].slice(-6));}},[]);
  const dismissNotice=useCallback((id:number)=>setNotices(items=>items.filter(n=>n.id!==id)),[]);
  useEffect(()=>{if(!notices.length)return;const deadline=Math.min(...notices.map(n=>n.expiresAt));const timer=window.setTimeout(()=>setNotices(items=>items.filter(n=>n.expiresAt>Date.now())),Math.max(1,deadline-Date.now()+5));return()=>window.clearTimeout(timer);},[notices]);

  // The theme is remembered per browser and applied on the page root, so
  // pop-ups drawn outside the app frame (print sheet, menus) follow it too.
  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(THEME_KEY);
      if (saved && THEMES.some((option) => option.id === saved)) setTheme(saved);
    } catch {
      // Storage can be blocked; the default theme is used.
    }
  }, []);
  useEffect(() => {
    document.documentElement.setAttribute("data-ag-theme", "leaf"); (document.documentElement.style as CSSStyleDeclaration & {zoom:string}).zoom = `${settingsZoom}%`; document.documentElement.setAttribute("data-ag-side-theme", theme);
    try {
      window.localStorage.setItem(THEME_KEY, theme);
    } catch {
      // Not saved; the choice still applies for this visit.
    }
  }, [theme, settingsZoom]);

  /* Every dropdown in the app is a custom search + scroll menu (no native
     blue list). Native <select> elements stay in the DOM hidden so all
     existing form logic keeps working; a styled button + popover mirror
     them and write the chosen value back with input/change events. */
  useEffect(() => {
    let menu: HTMLDivElement | null = null;
    let openFor: HTMLSelectElement | null = null;
    const closeMenu = () => { menu?.remove(); menu = null; openFor = null; };
    document.addEventListener("mousedown", (e) => { const t = e.target as HTMLElement; if (menu && !t.closest(".ag-dd-menu,.ag-dd-btn")) closeMenu(); });
    const labelOf = (sel: HTMLSelectElement) => sel.selectedOptions[0]?.textContent?.trim() || sel.options[0]?.textContent?.trim() || "Select";
    const sync = (sel: HTMLSelectElement) => {
      const btn = sel.parentElement?.querySelector<HTMLButtonElement>(`:scope > .ag-dd-btn[data-for="${sel.dataset.ddId}"]`);
      if (btn) {
        const span = btn.querySelector(".ag-dd-label");
        if (span && span.textContent !== labelOf(sel)) span.textContent = labelOf(sel);
        btn.disabled = sel.disabled;
        btn.classList.toggle("ag-dd-disabled", sel.disabled);
      }
    };
    const openMenu = (sel: HTMLSelectElement, btn: HTMLButtonElement) => {
      if (openFor === sel) { closeMenu(); return; }
      closeMenu();
      openFor = sel;
      menu = document.createElement("div");
      menu.className = "ag-dd-menu";
      menu.setAttribute("role", "listbox");
      const rect = btn.getBoundingClientRect();
      menu.style.left = `${Math.max(8, Math.min(rect.left, window.innerWidth - 348))}px`;
      const menuH=Math.min(360, 70+sel.options.length*42); menu.style.top = `${rect.bottom+menuH>window.innerHeight?Math.max(8,rect.top-menuH-6):rect.bottom+6}px`;
      menu.style.minWidth = `${Math.max(rect.width, 220)}px`;
      const options = [...sel.options];
      const head = document.createElement("div");
      head.className = "ag-dd-head";
      head.textContent = (sel.getAttribute("aria-label") || "Select").toUpperCase();
      menu.appendChild(head);
      if (options.length > 5) {
        const search = document.createElement("input");
        search.className = "ag-dd-search";
        search.placeholder = "Search…";
        search.setAttribute("aria-label", "Search options");
        search.addEventListener("input", () => {
          const q = search.value.trim().toLowerCase();
          let count = 0;
          menu?.querySelectorAll<HTMLButtonElement>(".ag-dd-option").forEach((el) => {
            el.hidden = !(el.textContent ?? "").toLowerCase().includes(q);
            if (!el.hidden) count++;
          });
          const foot = menu?.querySelector(".ag-dd-foot");
          if (foot) foot.textContent = count === 0 ? "No matching options" : `${count} of ${options.length} options`;
        });
        menu.appendChild(search);
        window.setTimeout(() => search.focus(), 30);
      }
      const list = document.createElement("div");
      list.className = "ag-dd-list";
      options.forEach((opt) => {
        const item = document.createElement("button");
        item.type = "button";
        item.className = `ag-dd-option${opt.value === sel.value ? " ag-dd-on" : ""}`;
        item.disabled = opt.disabled;
        const main = document.createElement("span");
        main.textContent = opt.textContent?.trim() || opt.value;
        item.appendChild(main);
        if (opt.dataset.sub) { const sub = document.createElement("small"); sub.textContent = opt.dataset.sub; item.appendChild(sub); }
        if (opt.value === sel.value) { const tick = document.createElement("b"); tick.textContent = "✓"; item.appendChild(tick); }
        item.addEventListener("click", () => {
          const setter = Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype, "value")?.set;
          setter?.call(sel, opt.value);
          sel.dispatchEvent(new Event("input", { bubbles: true }));
          sel.dispatchEvent(new Event("change", { bubbles: true }));
          sync(sel);
          closeMenu();
          btn.focus();
        });
        list.appendChild(item);
      });
      menu.appendChild(list);
      const foot = document.createElement("div");
      foot.className = "ag-dd-foot";
      foot.textContent = `${options.length} options`;
      menu.appendChild(foot);
      document.body.appendChild(menu);
    };
    let seq = 0;
    const enhance = (root: ParentNode) => {
      // Calendar jumpers are controlled by React; keep their native selected labels synchronized.
      root.querySelectorAll<HTMLSelectElement>("select:not([data-dd-id]):not([data-dd-skip])").forEach((sel) => {
        if (sel.closest(".ag-dd-menu")) return;
        seq += 1;
        sel.dataset.ddId = String(seq);
        sel.classList.add("ag-dd-native");
        sel.tabIndex = -1;
        sel.setAttribute("aria-hidden", "true");
        const btn = document.createElement("button");
        btn.type = "button";
        btn.dataset.for = sel.dataset.ddId;
        btn.className = `ag-dd-btn ${sel.className.replace("ag-dd-native", "").trim()}`;
        btn.setAttribute("aria-haspopup", "listbox");
        btn.setAttribute("aria-label", sel.getAttribute("aria-label") || labelOf(sel));
        const span = document.createElement("span");
        span.className = "ag-dd-label";
        span.textContent = labelOf(sel);
        const chev = document.createElement("i");
        chev.className = "ag-dd-chev";
        chev.textContent = "⌄";
        btn.append(span, chev);
        btn.addEventListener("click", (e) => { e.preventDefault(); e.stopPropagation(); openMenu(sel, btn); });
        sel.after(btn);
        sync(sel);
      });
      root.querySelectorAll<HTMLSelectElement>("select[data-dd-id]").forEach(sync);
    };
    enhance(document.body);
    /* Cursor-freeze fix 2026-12-22: the old observer rescanned the
       whole body on every DOM mutation and a 700ms timer re-synced
       every select forever — constant main-thread work while moving
       the cursor/hovering. Now: only newly added nodes are scanned,
       batched per animation frame, and there is no polling timer. */
    let queued: ParentNode[] = [];
    let raf = 0;
    const flush = () => {
      raf = 0;
      const roots = queued; queued = [];
      observer.disconnect();
      roots.forEach((root) => enhance(root));
      observer.observe(document.body, { childList: true, subtree: true });
    };
    const observer = new MutationObserver((records) => {
      for (const record of records) {
        record.addedNodes.forEach((node) => {
          if (node instanceof HTMLElement && !node.classList.contains("ag-dd-btn") && !node.classList.contains("ag-dd-menu")) queued.push(node);
        });
      }
      if (queued.length && !raf) raf = window.requestAnimationFrame(flush);
    });
    observer.observe(document.body, { childList: true, subtree: true });
    const onDoc = (e: MouseEvent) => { if (menu && !menu.contains(e.target as Node)) closeMenu(); };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") closeMenu(); };
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onKey);
    window.addEventListener("resize", closeMenu);
    return () => { observer.disconnect(); if (raf) window.cancelAnimationFrame(raf); document.removeEventListener("mousedown", onDoc); document.removeEventListener("keydown", onKey); window.removeEventListener("resize", closeMenu); closeMenu(); };
  }, []);

  useEffect(()=>{if(!themeOpen)return;const down=(e:MouseEvent)=>{if(!(e.target as HTMLElement).closest(".ag-theme"))setThemeOpen(false)};const key=(e:KeyboardEvent)=>{if(e.key==="Escape")setThemeOpen(false)};document.addEventListener("mousedown",down);document.addEventListener("keydown",key);return()=>{document.removeEventListener("mousedown",down);document.removeEventListener("keydown",key)}},[themeOpen]);
  const ui = useMemo<Ui>(
    () => ({
      print: (doc) => setSheet(Array.isArray(doc) ? doc : [doc]),
      confirm: (options) => setConfirm(options),
      history: (row, title) => setHistory({ row, title }),
    }),
    [],
  );

  const requestWorkspace=(mode:"old"|"new")=>{
    if(!api.ready||workspaceSwitching||!api.switchWorkspace||(mode===api.workspaceMode&&!api.oldWorkspaceUnavailable&&!api.newWorkspaceUnavailable))return;
    setConfirm({title:mode==="old"?"Open Old Data?":"Open New Data?",
      body:mode==="old"?"Open Old Data. New Data records remain separate.":"Open New Data. Old Data records remain separate.",
      action:"Switch workspace",onConfirm:()=>{
        setWorkspaceSwitching(true);
        void api.switchWorkspace!(mode,activeId==="vyapar-archive"?"dashboard":activeId).catch(()=>{setWorkspaceSwitching(false);notify("Unable to save or switch workspace. Please try again.");});
      }});
  };
  const [activeFirmId,setActiveFirmId]=useState("main");
  const activeWorkspace:WorkspaceMode=api.workspaceMode??(api.bulkTest||api.oldWorkspaceUnavailable?"old":"new");
  const [firmReady,setFirmReady]=useState(false);
  useEffect(()=>{
    if(!api.ready)return;
    let id="main";
    try{id=preferredFirm(activeWorkspace,window.sessionStorage,window.localStorage)}catch{}
    if(id!=="main"&&!(api.store.firms??[]).some(f=>f.id===id))id="main";
    try{window.sessionStorage.setItem(workspaceFirmKey(activeWorkspace),id)}catch{}
    setActiveFirmId(id);setFirmReady(true);
  },[api.ready,activeWorkspace]);
  const persistFirm=(mode:WorkspaceMode,id:string)=>{
    // Session storage isolates open tabs. Shared mode-specific values provide only
    // initial defaults for newly opened tabs, never override an existing tab.
    try{window.sessionStorage.setItem(workspaceFirmKey(mode),id)}catch{}
    try{window.localStorage.setItem(workspaceFirmKey(mode),id)}catch{}
  };
  const selectFirm=useCallback((id:string)=>{
    if(!id)return;
    // Active firm is owned by this app instance, not rewritten by child screens or other tabs.
    setActiveFirmId(id);setPrefill(undefined);setOpenNew(false);
    persistFirm(activeWorkspace,id);
  },[activeWorkspace]);
  useEffect(()=>{if(api.ready&&firmReady&&activeFirmId!=="main"&&!(api.store.firms??[]).some(f=>f.id===activeFirmId)){setActiveFirmId("main");persistFirm(activeWorkspace,"main");}},[api.ready,api.store.firms,activeFirmId,activeWorkspace,firmReady]);
  const [todayKey,setTodayKey]=useState(todayIso);
  useEffect(()=>{const id=window.setInterval(()=>setTodayKey(todayIso()),30000);return()=>window.clearInterval(id);},[]);
  const todaySales=useMemo(()=>dailySalesSummary(api.store["sales-invoices"]??[],todayKey,activeFirmId),[api.store["sales-invoices"], todayKey, activeFirmId]);
  const importedWorkingStock=useMemo(()=>api.bulkTest?historicalStockRows(api.store).filter(r=>r.firmId===activeFirmId):[],[api.bulkTest,api.store["sales-invoices"],api.store["historical-test-stock-openings"],api.store["historical-test-stock-movements"],activeFirmId]);
  // Small counts beside menu items, so problems are visible from any screen.
  const badges = useMemo(() => {
    const mine=(r:Row)=>(text(r.firmId)||"main")===activeFirmId;
    const batches = (api.store.batches ?? []).filter(mine);
    const products = (api.store.products ?? []).filter(mine);
    const licences = (api.store.licences ?? []).filter(mine);
    return {
      "sales-invoices":todaySales.count,
      batches: api.bulkTest?0:batches.filter((b) => num(b.qty) > 0 && daysUntil(b.expiryDate) <= 30).length,
      stock: api.bulkTest?importedWorkingStock.filter(p=>p.balance!==null&&p.balance<=0).length:products.filter((p) => num(p.stock) <= num(p.reorder)).length,
      licences: licences.filter((l) => l.expiryDate && daysUntil(l.expiryDate) <= 60).length,
      estimates: (api.store.estimates ?? []).filter((e) => mine(e)&&e.status === "Open").length, batches2:0,
    } as Record<string, number>;
  }, [api.store,todayKey,activeFirmId,todaySales.count,api.bulkTest,importedWorkingStock]);

  const firmApi = useMemo(() => {
    const keep = new Set(["settings","users","firms"]);
    const store = Object.fromEntries(Object.entries(api.store).map(([k,v]) => [k, Array.isArray(v) && !keep.has(k) ? firmScopedRows(v as Row[],activeFirmId) : v]));
    return { ...api, store, firmId:activeFirmId, selectFirm, allFirmsStore:api.store,
      create: (m: string, row: Row) => api.create(m, keep.has(m) ? row : { ...row, firmId: text(row.firmId) || activeFirmId }),
      replace: (m:string,rows:Row[]) => api.replace(m,rows,keep.has(m)?undefined:activeFirmId),
      settleSeason: (input:SettlementInput) => api.settleSeason({...input,firmId:activeFirmId}),
    };
  }, [api, activeFirmId, selectFirm]);
  const active = moduleById(activeId);
  const shop = (firmApi.store.shop ?? [])[0];
  const Custom = CUSTOM[active.id];
  const onOpened=useCallback(()=>setOpenNew(false),[]);
  const page: PageProps = useMemo(()=>({api:firmApi,go,notify,ui,prefill,openNew,onOpened}),[firmApi,go,notify,ui,prefill,openNew,onOpened]);
  const entries = history && Array.isArray(history.row.history) ? (history.row.history as HistoryEntry[]) : [];

  return (
    <div className="ag-app">
      <aside id="ag-navigation" data-side-theme={theme} className={`ag-side ag-side-${theme} ${collapsed&&!menuOpen?"ag-side-collapsed":""} ${menuOpen ? "ag-side-open" : ""}`}>
        <div className="ag-brand">
          <span className="ag-brand-mark" aria-hidden="true"><Sprout size={21} /></span>
          <span className="ag-two">
            <b>AgriLedger</b>
            <small>FERTILIZER SHOP ERP</small>
          </span>
          <button className="ag-icon-btn ag-collapse-btn" aria-label={collapsed?"Expand sidebar":"Collapse sidebar"} title={collapsed?"Expand sidebar":"Collapse sidebar"} aria-expanded={!collapsed} onClick={() => { setThemeOpen(false); setCollapsed(v=>!v); }}>
            {collapsed ? <PanelLeftOpen size={17} /> : <PanelLeftClose size={17} />}
          </button>
          <button className="ag-icon-btn ag-side-close" aria-label="Close menu" onClick={() => setMenuOpen(false)}>
            <X size={18} />
          </button>
        </div>
        <button type="button" className="ag-active-firm-badge" title={`Active firm: ${text(shop?.shopName)||"Your firm"}. Open Farmers Ledger to manage firms.`} aria-label={`Active firm: ${text(shop?.shopName)||"Your firm"}`} disabled={!can("customers")} onClick={()=>go("customers")}><span className="ag-active-firm-avatar"><Building2 size={17}/>{text(shop?.logo)&&<img src={text(shop?.logo)} alt="" onError={e=>{e.currentTarget.style.visibility="hidden"}}/>}</span><span><small>{activeWorkspace==="old"?"OLD DATA · ACTIVE FIRM":"NEW DATA · ACTIVE FIRM"}</small><b>{text(shop?.shopName)||"Your firm"}</b></span><ChevronDown size={13}/></button>
        {isOwner&&<div className="ag-workspace-switch" role="group" aria-label="Data workspace">
          <button type="button" title="Old Data" aria-label="Old Data workspace" aria-pressed={activeWorkspace==="old"} disabled={!api.ready||workspaceSwitching} onClick={()=>requestWorkspace("old")}><Archive size={16}/><span>Old Data</span></button>
          <button type="button" title="New Data · independent working records" aria-label="New Data workspace" aria-pressed={api.ready&&activeWorkspace==="new"&&!api.newWorkspaceUnavailable} disabled={!api.ready||workspaceSwitching} onClick={()=>requestWorkspace("new")}><FilePlus2 size={16}/><span>New Data</span></button>
        </div>}
        <nav ref={navRef} aria-label="Screens">
          {SIDE_GROUPS.map((group) => (
            <div className="ag-nav-group" key={group.label}>
              <h2>{group.label}</h2>
              {group.modules.filter(can).map((id) => { const module=moduleById(id); const Icon=NAV_ICONS[id]||module.icon; return (
                  <button key={id} data-id={id} title={id==="sales-invoices"?`Counter Sales · ${badges[id]??0} sales today (${date(todayKey).slice(0,6)}) · ${money(todaySales.amount)}`:SIDE_LABELS[id]||module.title} aria-label={`${SIDE_LABELS[id]||module.title}${id==="sales-invoices"?`, ${badges[id]??0} sales today (${date(todayKey).slice(0,6)}) · ${money(todaySales.amount)}`:badges[id]>0?`, ${badges[id]} alerts`:""}`} className={activeId===id?"ag-on":""} aria-current={activeId===id?"page":undefined} onClick={()=>go(id)}>
                    <span className="ag-nav-icon" style={{"--nav-c":NAV_COLORS[id]||"darkcyan"} as React.CSSProperties}><Icon size={17}/></span>
                    <span>{SIDE_LABELS[id] || module.title}</span>{id==="sales-invoices"?<em className="ag-sale-today-count" title={`Today (${date(todayKey).slice(0,6)}): ${todaySales.count} invoices · ${money(todaySales.amount)}`}>{badges[id]??0}</em>:badges[id]>0&&<em>{id==="batches"?String(badges[id]).padStart(2,"0"):badges[id]}</em>}
                  </button>);})}
            </div>))}
          <button className="ag-all-modules" aria-label="All modules" aria-expanded={allOpen} onClick={()=>setAllOpen(v=>!v)}>
            <span className="ag-nav-icon" style={{"--nav-c":"darkcyan"} as React.CSSProperties}><Menu size={16}/></span>
            <span>All modules</span><ChevronDown size={15} className={allOpen?"ag-rot":""}/>
          </button>
          {allOpen && ALL_MODULE_GROUPS.map((group)=>(
            <div className="ag-nav-group ag-nav-children" key={group.label}>
              <h2>{group.label}</h2>
              {group.modules.filter(can).map((id)=>{const module=moduleById(id);const Icon=NAV_ICONS[id]||module.icon;return(
                <button key={id} data-id={id} title={id==="sales-invoices"?`Counter Sales · ${badges[id]??0} sales today (${date(todayKey).slice(0,6)}) · ${money(todaySales.amount)}`:SIDE_LABELS[id]||module.title} aria-label={`${SIDE_LABELS[id]||module.title}${id==="sales-invoices"?`, ${badges[id]??0} sales today (${date(todayKey).slice(0,6)}) · ${money(todaySales.amount)}`:badges[id]>0?`, ${badges[id]} alerts`:""}`} className={activeId===id?"ag-on":""} aria-current={activeId===id?"page":undefined} onClick={()=>go(id)}>
                  <span className="ag-nav-icon" style={{"--nav-c":NAV_COLORS[id]||"darkcyan"} as React.CSSProperties}><Icon size={17}/></span>
                  <span>{SIDE_LABELS[id]||module.title}</span>{id==="sales-invoices"?<em className="ag-sale-today-count" title={`Today (${date(todayKey).slice(0,6)}): ${todaySales.count} invoices · ${money(todaySales.amount)}`}>{badges[id]??0}</em>:badges[id]>0&&<em>{id==="batches"?String(badges[id]).padStart(2,"0"):badges[id]}</em>}
                </button>);})}
            </div>))}
        </nav>

        <div className="ag-side-foot">
          <InstallApp />
          <div className="ag-owner-row">
            <span className="ag-avatar ag-owner-avatar">{text(currentUser?.name || shop?.owner).slice(0, 1) || "A"}</span>
            <span className="ag-two ag-grow">
              <b>{text(currentUser?.name) || text(shop?.owner) || "Shop owner"}</b>
              <small>{text(currentUser?.role) || "Owner"} · {cloudConnected?"Cloud connected":"Local workspace"}</small>
            </span>
            <Lock size={15} className="ag-owner-icon" />
            <button className="ag-icon-btn" disabled={api.bulkTest} title={api.bulkTest?"Original test copy is preserved":"Restore the sample data"} aria-label="Restore the sample data" onClick={() => setConfirm({ title: "Restore the sample data?", body: "Everything you have entered in this browser is replaced by the sample shop.", action: "Restore", danger: true, onConfirm: () => { api.resetToSample(); notify("Sample data restored"); } })}><RefreshCw size={15} /></button>
          </div>
          {isOwner&&<button type="button" className="ag-all-modules" title="Cloud shop sign-in" onClick={()=>go("settings",false,{database:true})}><Lock size={14}/>{cloudConnected?"Cloud database":"Shop login"}</button>}
          <div className="ag-build-stamp" title="App version">Build 25 Dec · Sidebar update</div>
          <div className="ag-theme">
            <button className="ag-theme-card" aria-label={`Theme: ${THEMES.find(t=>t.id===theme)?.label}. Change side menu design`} title="Change side menu design" aria-expanded={themeOpen} onClick={() => { setAllOpen(false); window.dispatchEvent(new Event("ag-close-dashboard-pops")); setThemeOpen((open) => !open); }}>
              <span className="ag-theme-palette"><Palette size={14} /></span>
              <span className="ag-grow ag-theme-pill-label ag-two"><b>Theme</b><small>{THEMES.find(t=>t.id===theme)?.label}</small></span>
              <span className="ag-theme-dots">{THEMES.find(t=>t.id===theme)?.dots.map(d=><i key={d} style={{background:d}}/>)}</span>
              <ChevronDown size={14} />
            </button>
            {themeOpen && (
              <ul className="ag-theme-list"><li className="ag-theme-now"><b>Side menu design</b><span>Now: {THEMES.find(t=>t.id===theme)?.label}</span></li>
                {THEMES.map((option) => (
                  <li key={option.id}>
                    <button
                      className={theme === option.id ? "ag-on" : ""}
                      onClick={() => {
                        setTheme(option.id); setThemeOpen(false);
                      }}
                    >
                      <span className="ag-theme-dots">{option.dots.map(d=><i key={d} style={{background:d}}/>)}</span>
                      <span className="ag-theme-option-copy"><b>{option.label}</b><small>{option.description}</small></span>
                      {theme === option.id && <Check size={15} />}
                    </button>
                  </li>
                ))}
                <li className="ag-theme-help">Changes only the side menu. Dashboard and data stay the same. Your choice is remembered.</li>
              </ul>
            )}
          </div>
        </div>
      </aside>
      {menuOpen && <button className="ag-scrim ag-scrim-menu" aria-label="Close menu" onClick={() => setMenuOpen(false)} />}

      <div className="ag-main">
        <header className={`ag-top ${Custom ? "ag-responsive-top" : ""}`}>
          <button className="ag-icon-btn ag-menu-btn" aria-label="Open menu" aria-controls="ag-navigation" aria-expanded={menuOpen} onClick={() => setMenuOpen(true)}>
            <Menu size={20} />
          </button>
          <b className="ag-top-title">{active.title}</b>
          <span className="ag-grow" />
          {!Custom && activeId !== "new-sale" && (
            <button className="ag-btn ag-btn-primary ag-top-sale" onClick={() => go("new-sale")}>
              <ShoppingCart size={17} /> <span>New sale</span>
            </button>
          )}
        </header>

        <main className="ag-content" ref={mainRef}>
          {!api.ready||!firmReady ? (
            <p className="ag-loading">Opening your shop…</p>
          ) : (
            <div className="ag-page" key={`${active.id}-${visit}-${activeFirmId}`}>
              <ModuleContent id={active.id} page={page} allowed={can(active.id)} userLabel={`${text(currentUser?.name)} (${text(currentUser?.role)})`}/>
            </div>
          )}
        </main>
      </div>

      {sheet && sheet.length > 0 && <PrintSheet docs={sheet} store={firmApi.store} notify={notify} onClose={() => setSheet(null)} />}

      {confirm && (
        <Modal
          title={confirm.title}
          onClose={() => setConfirm(null)}
          footer={
            <>
              <button className="ag-btn ag-btn-soft" onClick={() => setConfirm(null)}>
                Keep it
              </button>
              <button
                className={`ag-btn ${confirm.danger ? "ag-btn-danger" : "ag-btn-primary"}`}
                onClick={() => {
                  confirm.onConfirm();
                  setConfirm(null);
                }}
              >
                {confirm.action}
              </button>
            </>
          }
        >
          <p>{confirm.body}</p>
        </Modal>
      )}

      {history && (
        <Modal title={`History of ${history.title}`} onClose={() => setHistory(null)}>
          {entries.length === 0 ? (
            <p>Nothing has been recorded for this entry yet. Changes made from now on are listed here.</p>
          ) : (
            <ol className="ag-history">
              {[...entries].reverse().map((entry, index) => (
                <li key={index}>
                  <b>{entry.what}</b>
                  <small>{stampText(entry.at)}{entry.by ? ` · by ${entry.by}` : ""}</small>
                  {entry.details && entry.details.length > 0 && (
                    <ul className="ag-history-details">
                      {entry.details.map((detail, i) => <li key={i}>{detail}</li>)}
                    </ul>
                  )}
                </li>
              ))}
            </ol>
          )}
        </Modal>
      )}

      {notices.length>0&&typeof document!=="undefined"&&createPortal(
        <div className="ag-toast-stack" aria-label="Recent notifications">
          {notices.slice(-4).reverse().map(toast=>{
            const kind=notificationKind(toast.message);
            const isError=kind==="warning"&&/\b(?:failed|error|unable|not saved)\b/i.test(toast.message);
            const Icon=kind==="cancelled"?Ban:kind==="deleted"?Trash2:kind==="edited"?Pencil:kind==="warning"?TriangleAlert:kind==="saved"?Check:Info;
            const title=kind==="cancelled"?"Cancelled":kind==="deleted"?(/removed/i.test(toast.message)?"Removed":"Deleted"):kind==="edited"?"Updated":kind==="warning"?(isError?"Action failed":"Attention needed"):kind==="saved"?(/\badded\b/i.test(toast.message)?"Added":/\bsaved\b/i.test(toast.message)?"Saved":"Done"):"Information";
            return <div key={toast.id} className={`ag-toast ag-notice-portal ag-toast-${kind}${isError?" ag-toast-error":""}`} role={kind==="warning"?"alert":"status"} aria-live={kind==="warning"?"assertive":"polite"} aria-atomic="true">
              <span className="ag-toast-icon"><Icon size={18}/></span>
              <span className="ag-toast-text"><b>{title}</b><small>{toast.message}</small></span>
              <button type="button" className="ag-toast-close" aria-label="Close notification" onClick={()=>dismissNotice(toast.id)}><X size={15}/></button>
              <i className="ag-toast-bar" style={{animationDuration:Math.max(1,toast.expiresAt-Date.now())+"ms"}}/>
            </div>;
          })}
        </div>,document.body
      )}
    </div>
  );
}
