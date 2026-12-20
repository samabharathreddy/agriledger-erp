import { Ban, Check, ChevronDown, Download, Info, Menu, Palette, PanelLeftClose, PanelLeftOpen, Pencil, RotateCcw, ShoppingCart, Trash2, TriangleAlert, Upload, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { daysUntil, num, stampText, text } from "./format";
import { NAV, moduleById } from "./modules";
import { PrintSheet } from "./print";
import type { PrintDoc } from "./print";
import { FormScreen, RecordsScreen } from "./record-screen";
import { SaleBill } from "./sale";
import { Cashbook, Dashboard, Dues, GstSummary, Reports, StockOverview } from "./screens";
import { Customers, SalesInvoices } from "./screens2";
import { SeasonSettlement } from "./screens3";
import { TaxSettings } from "./tax-settings";
import { Settings } from "./settings";
import type { Go, ScreenProps, Ui } from "./shell";
import type { HistoryEntry } from "./store";
import { useAgriStore } from "./store";
import type { Row } from "./types";
import { Modal } from "./ui";

type PageProps = ScreenProps & { openNew?: boolean; onOpened?: () => void };

/** Screens that are hand-built instead of being drawn from a module's field list. */
const CUSTOM: Record<string, (props: PageProps) => React.ReactNode> = {
  dashboard: Dashboard,
  "new-sale": SaleBill,
  "sales-invoices": SalesInvoices,
  customers: Customers,
  season: SeasonSettlement,
  stock: StockOverview,
  dues: Dues,
  cashbook: Cashbook,
  gst: GstSummary,
  "tax-settings": TaxSettings,
  settings: Settings,
  reports: Reports,
};

/** 7 distinct side-menu designs; dashboard colours stay fixed. */
const THEMES=[
 {id:"classic",label:"Classic Teal",dots:["teal","sienna","oldlace"]},
 {id:"white",label:"White Clean",dots:["white","teal","sienna"]},
 {id:"dark",label:"Dark Premium",dots:["black","goldenrod","sienna"]},
 {id:"glass",label:"Glass Gradient",dots:["darkcyan","limegreen","paleturquoise"]},
 {id:"floating",label:"Floating Command",dots:["darkslategray","darkorange","cornsilk"]},
 {id:"crop",label:"Crop Field",dots:["darkolivegreen","gold","saddlebrown"]},
 {id:"dual",label:"Dual Panel",dots:["darkslategray","oldlace","sienna"]},
];
const THEME_KEY="agriledger-side-theme-v1";
const SIDE_GROUPS=[
 {label:"Main",modules:["dashboard","new-sale","sales-invoices","customers","dues"]},
 {label:"Stock & Purchase",modules:["stock","products","batches","purchase-bills","suppliers"]},
 {label:"More",modules:["cashbook","gst","reports","licences","shop"]},
];
const NAV_COLORS:Record<string,string>={dashboard:"darkcyan","new-sale":"orangered","sales-invoices":"deeppink",customers:"green",dues:"red",stock:"royalblue",products:"darkcyan",batches:"darkorange","purchase-bills":"blueviolet",suppliers:"darkorchid",cashbook:"seagreen",gst:"indigo",reports:"slateblue",licences:"darkgoldenrod",shop:"slategray"};

interface Confirm {
  title: string;
  body: string;
  action: string;
  danger?: boolean;
  onConfirm: () => void;
}

export function AgriApp() {
  const api = useAgriStore();
  const [activeId, setActiveId] = useState("dashboard");
  const [visit, setVisit] = useState(0);
  const [openNew, setOpenNew] = useState(false);
  const [prefill, setPrefill] = useState<Record<string, unknown> | undefined>();
  const [menuOpen, setMenuOpen] = useState(false);
  const [toast, setToast] = useState("");
  const [theme, setTheme] = useState("classic");
  const [collapsed,setCollapsed]=useState(false);
  const [allOpen,setAllOpen]=useState(false);
  const [themeOpen, setThemeOpen] = useState(false);
  const [userId, setUserId] = useState(() => { try { return window.localStorage.getItem("agriledger-user") || ""; } catch { return ""; } });
  const staff = api.store.users ?? [];
  const settingsZoom = Number((api.store.settings ?? [])[0]?.zoom ?? 100);
  const currentUser = staff.find((u) => u.id === userId && u.status !== "Inactive") ?? staff.find((u) => u.role === "Owner") ?? staff[0];
  const isOwner = !currentUser || currentUser.role === "Owner";
  const can = (id: string) => {
    if (isOwner) return true;
    if (["new-sale", "sales-invoices", "customers", "dues", "receipts", "sales-returns", "estimates"].includes(id)) return Boolean(currentUser?.canBill);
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

  const go = useCallback<Go>((moduleId, startNew = false, values) => {
    setActiveId(moduleId);
    setOpenNew(startNew);
    setPrefill(values);
    // A new visit number remounts the screen, so a prefilled form always opens fresh.
    setVisit((count) => count + 1);
    setMenuOpen(false);
    mainRef.current?.scrollTo({ top: 0 });
  }, []);

  const notify = useCallback((message: string) => setToast(message), []);
  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(""), /saved successfully/i.test(toast) ? 6000 : 3200);
    return () => window.clearTimeout(timer);
  }, [toast]);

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

  const ui = useMemo<Ui>(
    () => ({
      print: (doc) => setSheet(Array.isArray(doc) ? doc : [doc]),
      confirm: (options) => setConfirm(options),
      history: (row, title) => setHistory({ row, title }),
    }),
    [],
  );

  // Small counts beside menu items, so problems are visible from any screen.
  const badges = useMemo(() => {
    const batches = api.store.batches ?? [];
    const products = api.store.products ?? [];
    const licences = api.store.licences ?? [];
    return {
      batches: batches.filter((b) => num(b.qty) > 0 && daysUntil(b.expiryDate) <= 60).length,
      stock: products.filter((p) => num(p.stock) <= num(p.reorder)).length,
      licences: licences.filter((l) => l.expiryDate && daysUntil(l.expiryDate) <= 60).length,
      estimates: (api.store.estimates ?? []).filter((e) => e.status === "Open").length, dues:(api.store.customers??[]).filter(c=>num(c.balance)>0).length, batches2:0,
    } as Record<string, number>;
  }, [api.store]);

  const active = moduleById(activeId);
  const shop = (api.store.shop ?? [])[0];
  const Custom = CUSTOM[active.id];
  const page: PageProps = { api, go, notify, ui, prefill, openNew, onOpened: () => setOpenNew(false) };
  const entries = history && Array.isArray(history.row.history) ? (history.row.history as HistoryEntry[]) : [];

  return (
    <div className="ag-app">
      <aside data-side-theme={theme} className={`ag-side ag-side-${theme} ${collapsed?"ag-side-collapsed":""} ${menuOpen ? "ag-side-open" : ""}`}>
        <div className="ag-brand">
          <span className="ag-brand-mark" aria-hidden="true">
            <i />
            <i />
            <i />
          </span>
          <span className="ag-two">
            <b>AgriLedger</b>
            <small>{text(shop?.shopName) || "Your shop"}</small>
          </span>
          <button className="ag-icon-btn ag-side-close" aria-label="Close menu" onClick={() => setMenuOpen(false)}>
            <X size={18} />
          </button>
        </div>

        <button className="ag-collapse" aria-label="Collapse menu" onClick={()=>setCollapsed(!collapsed)}>{collapsed?<PanelLeftOpen size={17}/>:<><PanelLeftClose size={17}/><span>Collapse</span></>}</button>
        <nav aria-label="Screens">
          {[...SIDE_GROUPS, ...(allOpen?NAV.map(g=>({label:g.label||"Home",modules:g.modules.filter(id=>!SIDE_GROUPS.some(sg=>sg.modules.includes(id)))})).filter(g=>g.modules.length):[])].map((group) => (
            <div className="ag-nav-group" key={group.label}>
              <h2>{group.label}</h2>
              {group.modules.filter(can).map((id) => { const module=moduleById(id); const Icon=module.icon; return (
                  <button key={id} title={module.title} className={activeId===id?"ag-on":""} aria-current={activeId===id?"page":undefined} onClick={()=>go(id)}>
                    <span className="ag-nav-icon" style={{"--nav-c":NAV_COLORS[id]||"darkcyan"} as React.CSSProperties}><Icon size={17}/></span>
                    <span>{module.title}</span>{badges[id]>0&&<em>{badges[id]}</em>}
                  </button>);})}
            </div>))}
          <button className="ag-all-modules" onClick={()=>setAllOpen(!allOpen)}><span>{allOpen?"Hide all modules":"All modules"}</span><ChevronDown size={16}/></button>
        </nav>

        <div className="ag-side-foot">
          <span className="ag-avatar">{text(shop?.owner).slice(0, 1) || "A"}</span>
          <span className="ag-two ag-grow">
            <b>{text(currentUser?.name) || text(shop?.owner) || "Shop owner"}</b>
            <small>{text(currentUser?.role) || "Owner"}</small>
          </span>
          <select aria-label="Current staff" value={text(currentUser?.id)} onChange={(e) => { setUserId(e.target.value); try { window.localStorage.setItem("agriledger-user", e.target.value); } catch { /* ignore */ } notify("Staff switched"); }} style={{ maxWidth: 130 }}>
            {staff.map((u) => <option key={text(u.id)} value={text(u.id)}>{text(u.name)} · {text(u.role)}</option>)}
          </select>
          <button className="ag-icon-btn" title="Download backup (JSON)" aria-label="Download backup" onClick={() => {
            const blob = new Blob([JSON.stringify({ app: "agriledger-erp", version: 1, exportedAt: new Date().toISOString(), data: api.store }, null, 2)], { type: "application/json" });
            const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = `agriledger-backup-${new Date().toISOString().slice(0, 10)}.json`; a.click(); URL.revokeObjectURL(a.href); notify("Backup downloaded");
          }}><Download size={17} /></button>
          <label className="ag-icon-btn" title="Restore backup (JSON)" aria-label="Restore backup" style={{ cursor: "pointer" }}>
            <Upload size={17} />
            <input type="file" accept="application/json" hidden onChange={(e) => {
              const file = e.target.files?.[0]; e.target.value = ""; if (!file) return;
              file.text().then((raw) => {
                const parsed = JSON.parse(raw) as { data?: unknown };
                const data = (parsed && typeof parsed === "object" && parsed.data && typeof parsed.data === "object" ? parsed.data : parsed) as Record<string, unknown>;
                if (!data || typeof data !== "object" || !Object.values(data).some(Array.isArray)) throw new Error("bad backup");
                setConfirm({ title: "Restore this backup?", body: "Current shop data in this browser will be replaced by the backup file.", action: "Restore backup", danger: true, onConfirm: () => { api.restoreBackup(data as never); notify("Backup restored"); } });
              }).catch(() => notify("That file is not a valid AgriLedger backup"));
            }} />
          </label>
          <div className="ag-theme">
            <button className="ag-icon-btn" aria-label="Change side theme" title="Side theme" aria-expanded={themeOpen} onClick={() => setThemeOpen((open) => !open)}>
              <Palette size={19} /><span className="ag-theme-label">Theme · {THEMES.find(t=>t.id===theme)?.label}</span>
            </button>
            {themeOpen && (
              <ul className="ag-theme-list"><li className="ag-theme-now">Now: {THEMES.find(t=>t.id===theme)?.label}</li>
                {THEMES.map((option) => (
                  <li key={option.id}>
                    <button
                      className={theme === option.id ? "ag-on" : ""}
                      onClick={() => {
                        setTheme(option.id);
                      }}
                    >
                      <span className="ag-theme-dots">{option.dots.map(d=><i key={d} style={{background:d}}/>)}</span>
                      {option.label}
                      {theme === option.id && <Check size={15} />}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <button
            className="ag-icon-btn"
            title="Restore the sample data"
            aria-label="Restore the sample data"
            onClick={() =>
              setConfirm({
                title: "Restore the sample data?",
                body: "Everything you have entered in this browser is replaced by the sample shop.",
                action: "Restore",
                danger: true,
                onConfirm: () => {
                  api.resetToSample();
                  notify("Sample data restored");
                },
              })
            }
          >
            <RotateCcw size={16} />
          </button>
        </div>
      </aside>
      {menuOpen && <button className="ag-scrim ag-scrim-menu" aria-label="Close menu" onClick={() => setMenuOpen(false)} />}

      <div className="ag-main">
        <header className="ag-top">
          <button className="ag-icon-btn ag-menu-btn" aria-label="Open menu" onClick={() => setMenuOpen(true)}>
            <Menu size={20} />
          </button>
          <b className="ag-top-title">{active.title}</b>
          <span className="ag-grow" />
          {activeId !== "new-sale" && (
            <button className="ag-btn ag-btn-primary ag-top-sale" onClick={() => go("new-sale")}>
              <ShoppingCart size={17} /> <span>New sale</span>
            </button>
          )}
        </header>

        <main className="ag-content" ref={mainRef}>
          {!api.ready ? (
            <p className="ag-loading">Opening your shop…</p>
          ) : (
            <div className="ag-page" key={`${active.id}-${visit}`}>
              {!can(active.id) ? (<p className="ag-loading">No permission for {text(currentUser?.name)} ({text(currentUser?.role)}). Ask the owner to enable it under Staff and access.</p>) : Custom ? (
                <Custom {...page} />
              ) : active.kind === "form" ? (
                <FormScreen module={active} api={api} notify={notify} />
              ) : (
                <RecordsScreen module={active} {...page} />
              )}
            </div>
          )}
        </main>
      </div>

      {sheet && sheet.length > 0 && <PrintSheet docs={sheet} store={api.store} notify={notify} onClose={() => setSheet(null)} />}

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

      {toast && (() => {
        const kind = /cancel/i.test(toast) ? "cancelled" : /delet|removed/i.test(toast) ? "deleted" : /updat|edit|changed/i.test(toast) ? "edited" : /low stock|valid|blocked|not |failed|error/i.test(toast) ? "warning" : /saved|added|restored|downloaded|copied|switched/i.test(toast) ? "saved" : "info";
        const Icon = kind === "cancelled" ? Ban : kind === "deleted" ? Trash2 : kind === "edited" ? Pencil : kind === "warning" ? TriangleAlert : kind === "saved" ? Check : Info;
        const title = kind === "cancelled" ? "Cancelled" : kind === "deleted" ? "Deleted" : kind === "edited" ? "Updated" : kind === "warning" ? "Check this" : kind === "saved" ? "Saved" : "Done";
        return (
          <div className={`ag-toast ag-toast-${kind}`} role="status" aria-live="polite">
            <span className="ag-toast-icon"><Icon size={18} /></span>
            <span className="ag-toast-text"><b>{title}</b><small>{toast}</small></span>
            <button type="button" className="ag-toast-close" aria-label="Close notification" onClick={() => setToast("")}><X size={15} /></button>
            <i className="ag-toast-bar" />
          </div>
        );
      })()}
    </div>
  );
}
