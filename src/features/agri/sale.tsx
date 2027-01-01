import {recordedBillTime} from "./invoice-time";
import {historicalWorkingAdvanceBasis} from "./historical-firm-balance";
import {historicalWorkingSaleCatalog,historicalOpenDraftBelongs,historicalDuplicateDraft,planHistoricalWorkingSale,type HistoricalWorkingSaleRequest} from "./historical-working-sale";
import {historicalEditInput,historicalEditPlan,billEditUnitPrice,type BillEditFinancialField,type HistoricalItemField} from "./historical-bill-edit";
import {hasInvoiceReturn} from "./invoice-return-status";
import {historicalInvoiceDoc} from "./historical-invoice-doc";
import {importedPaymentLabel} from "./imported-invoice-status";
import {ledgerBill} from "./farmer-ledger-model";
import {invoiceRateCorrections} from "./format";
import { receiptLinksBill } from "./payment-receipt";
import { saleFarmerPostingProblem } from "./farmer-safeguards";
import { LiveIstClock,useLiveIstMinute } from "./live-clock";
import { invoiceCashReceived, usableAdvance } from "./farmer-ledger-model";
import { linkedReturns } from "./return-plan";
import { invoiceReturnPrefill, dailySalesSummary } from "./invoice-grid-utils";
import { Banknote, CalendarDays, Check, ChevronDown, CloudRain, Sun, Wallet, ReceiptText, Ruler, CalendarClock, Clock3, CreditCard, Minus, ImagePlus, Landmark, NotebookText, Plus, Printer, Save, Search, Settings, Share2, Smartphone, Trash2, UserPlus, X, Bell, BookOpen, Box, Building2, FileText, FlaskConical, IdCard, Layers, LayoutGrid, MapPin, Package, PackagePlus, Palette, PauseCircle, Phone, BadgeCheck, ScanBarcode, Sprout, UserRound, Wheat } from "lucide-react";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { counterSeasonOptions, effectiveCounterSeason, nextCounterInvoiceNumber, farmerInitials, farmerPopupPlacement, farmerSearchMatches, productSearchMatches, invoiceSearchMatches, saleGlobalSearch, saleProductCategory } from "./sale-search";
import { date, daysUntil, inWords, istTime, linesOf, lineTaxable, lineTax, live, maskAadhaar, money, nextNumber, num, text, todayIso, totalsOf, uid , displayPartyName } from "./format";
import { GST_RATES, PAY_MODES, UNITS } from "./modules";
import { buildDoc } from "./print";
import type { PrintDoc } from "./print";
import type { ScreenProps } from "./shell";
import type { Line, Row } from "./types";
import { Empty, FitAmount, Modal, productSubline } from "./ui";
import { FirmSetupDialog } from "./firm-setup";
import { NewFarmerEntry } from "./new-farmer";
import "./muse-sale.css";
import { editedBillAccountBefore, creditOverrideNeeded, saleBillUsesLiveTime, effectiveSaleBillTime, saleInterestProblem, saleInterestAmount, patchSaleDraftAttachment, saleLineValueProblem, digitalTenderProblem, saleMasterProblem, saleBatchSafetyProblem, saleGstinValid, SALE_GRID_FIELDS, normalizedSaleGridFields, standardSaleGridFields, remainingSaleStock, saleBatchStockProblem, lowStockAfterDraft, categoryInvoiceGroups, separateCounterSaleInvoices, allocateCategoryAmount, allocateCategoryPayments, billingWhatsAppNumber, farmerCreditProfile, sellableSaleQuantity, draftSaleLineAmounts, type SaleGridFields, type SaleGridKey } from "./sale-workflow";
import { MuseSelect, MuseDatePicker } from "./muse-controls";
import upiLogo from "./upi-official.svg";

/** One row of a bill while it is being typed. */
interface Item {
  sourceAmount?:number;
  sourceTax?:number;
  product: string;
  cases: number | "";
  batch: string;
  lot: string;
  exp: string;
  mfg: string;
  company: string;
  qty: number;
  unit: string;
  /** Price for one unit with GST. The "without GST" view is worked out from this. */
  price: number;
  gst: number;
  /** Optional columns from the ⊕ menu. */
  description?: string;
  discount?: number;
}

/** One open bill. Several can be open at once, each in its own tab. */
interface Bill {
  id: string;
  historicalSourceFirm?: string;
  date: string;
  dateManuallySelected?:boolean;
  seasonSeries?: string;
  customer: string;
  billTo: string;
  phone: string;
  saleType: string;
  place: string;
  items: Item[];
  /** How Price/unit and Amount are shown and typed in the grid. */
  priceMode: "with" | "without";
  /** GST is optional per bill. Undefined (older open bills) means GST on. */
  gstEnabled?: boolean;
  gstManuallySelected?:boolean;
  /** Same page, two kinds: normal Sale Bill, or shop-to-shop G-Invoice
   *  (GST e-Invoice) with its extra fields and unwanted fields removed. */
  billKind?: "sale" | "g-invoice";
  editingInvoiceId?: string;
  buyerGstin?: string;
  buyerAddress?: string;
  buyerPin?: string;
  supplyType?: string;
  reverseCharge?: boolean;
  poNo?: string;
  transporter?: string;
  transporterId?: string;
  vehicleNo?: string;
  distanceKm?: number | "";
  ewayBillNo?: string;
  shipTo?: string;
  discountKind: "₹" | "%";
  discountValue: number;
  payMode: string;
  /** null means "the full amount". */
  received: number | null;
  /** Split payment: cash + UPI now, rest on credit. Null = not split. */
  payCash?: number | null;
  payUpi?: number | null;
  held?: boolean;
  restrictedOk: boolean;
  creditOverride?: boolean;
  /** Exact fields from the billing software currently in use. */
  biller?: string;
  time?: string;
  timeManuallySelected?: boolean;
  copies?: string;
  description?: string;
  imageName?: string;
  imageData?: string;
  interest?: number;
  interestKind?: string;
  freight?: number;
  roundOffOn?: boolean;
  extraCols?: SaleGridFields;
}

/** One invoice that a bill will be saved as. A mixed bill becomes up to four of these. */
interface Part {
  category: string;
  series: string;
  no: string;
  items: Item[];
  gross: number;
  discount: number;
  freight: number;
  interest: number;
  total: number;
  paid: number;
  credit: number;
  previousBalance: number;
  advanceApplied: number;
  payments?: { cash:number; upi:number; credit:number };
}

/** Where bills that are still open are kept, so they survive moving to another screen. */
const OPEN = "open-bills";
/** Category series F, P, S; combined invoices use FP, FS, PS or FPS.
 *  Existing single-category season series/counters are preserved. */
const SERIES: Record<string, string> = { Fertilizer: "F", Pesticide: "P", Seed: "S" };
const STATES = ["Telangana", "Andhra Pradesh", "Karnataka", "Maharashtra", "Tamil Nadu", "Chhattisgarh", "Odisha", "Other state"];
const round2 = (value: number) => Math.round(value * 100) / 100;
/** All five Kisan Sale Bill designs, kept as remembered themes. */
const SALE_THEMES = [
  { id: "kisansale", name: "Classic", description:"Fresh green · everyday billing", colors:["#17803d","#dcefe1","#174d32"] },
  { id: "kisan-teal", name: "Kisan Teal Orange", description:"Teal and saffron · high contrast", colors:["#0d8079","#bfe5de","#f97316"] },
  { id: "kisanstore", name: "KisanStore", description:"Slate blue · modern storefront", colors:["#215e9f","#d0e0f2","#21476f"] },
  { id: "kisan-cream", name: "Kisan Cream", description:"Warm cream · amber accents", colors:["#ac6b17","#f6e4bb","#754819"] },
  { id: "combined", name: "Combined", description:"Lavender · deep indigo accents", colors:["#7053ad","#e1d9f4","#4e387b"] },
] as const;
type SaleTheme = (typeof SALE_THEMES)[number]["id"];
/** Counter-sale layouts, not just a color palette. Old theme IDs remain valid
 * for the legacy G-Invoice screen and migrate to the nearest counter layout. */
const COUNTER_SALE_THEMES = [
  SALE_THEMES[0],
  { id: "kisanstore", name: "Modern Receipt", description: "Navy receipt · wide, compact payment workspace", colors: ["#173649","#eaf2f8","#168d72"] },
  { id: "combined", name: "Colorful Precision", description: "Indigo · notes, wide payment and bill summary", colors: ["#5743b8","#efeafe","#147d68"] },
] as const;
const counterSaleTheme = (theme: SaleTheme): SaleTheme => theme === "kisan-teal" ? "kisanstore" : theme === "kisan-cream" ? "combined" : theme;


const netOf = (item: Item) => item.sourceAmount!==undefined?item.sourceAmount:num(item.qty) * num(item.price) * (1 - Math.min(100, Math.max(0, num(item.discount))) / 100);
const taxableOf = (item: Item) => netOf(item) / (1 + num(item.gst) / 100);
const grossOf = (items: Item[]) => items.reduce((s, item) => s + netOf(item), 0);

/** What is saved on the invoice: the rate before GST, plus the extra details typed on the line. */
const toLine = (item: Item, gstEnabled = true): Line => ({
  product: item.product,
  batch: item.batch,
  qty: num(item.qty),
  // Kept unrounded so that rate x quantity x tax comes back to exactly the price typed.
  // With GST off, the typed price is the final price and the saved tax rate is 0.
  rate: num(item.price) * (1 - Math.min(100, Math.max(0, num(item.discount))) / 100) / (gstEnabled ? 1 + num(item.gst) / 100 : 1),
  gst: gstEnabled ? num(item.gst) : 0,
  ...(item.exp ? { expiry: item.exp } : {}),
  ...(num(item.cases) ? { cases: num(item.cases) } : {}),
  ...(item.lot ? { lot: item.lot } : {}),
  ...(item.mfg ? { mfg: item.mfg } : {}),
  ...(item.company ? { company: item.company } : {}),
  ...(item.unit ? { unit: item.unit } : {}),
  ...(item.description?.trim()?{description:item.description.trim()}:{}),
  ...(num(item.discount)>0?{discountPercent:Math.min(100,Math.max(0,num(item.discount))),listedUnitPrice:num(item.price)}:{}),
});

export function SaleBill(props:ScreenProps) {
  const originalPostedRef=useRef<Row|undefined>(undefined);
  const id=text(props.prefill?.viewHistoricalInvoiceId);
  const row=id?(props.api.store["sales-invoices"]??[]).find(r=>r.id===id&&r.sourceImport===true):undefined;
  if(id&&!row)return <div className="ag-form-alert">Bill not found in this workspace. <button className="ag-btn ag-btn-outline" onClick={()=>props.go("sales-invoices",false,invoiceReturnPrefill(props.prefill))}>Back to Sales Invoices</button></div>;
  const editId=text(props.prefill?.editInvoiceId);
  const scopedPosted=editId?(props.api.store["sales-invoices"]??[]).find(r=>r.id===editId&&r.sourceImport!==true&&r.status!=="Cancelled"):undefined;
  if(scopedPosted)originalPostedRef.current=scopedPosted;
  const posted=scopedPosted??(props.prefill?.identityEdit===true&&originalPostedRef.current?.id===editId?(props.api.allFirmsStore?.["sales-invoices"]??[]).find(r=>r.id===editId&&r.sourceImport!==true&&r.status!=="Cancelled"):undefined);
  const protectedRow=posted&&(props.prefill?.identityEdit===true||receiptLinksBill(props.api.store,posted)||hasInvoiceReturn(posted,props.api.store)||invoiceRateCorrections(posted).length||num(posted.advanceApplied)>0||num(posted.settlementDiscount)+num(posted.settlementWriteOff)>0)?posted:undefined;
  return <SaleBillEditor key={id||protectedRow?.id||text(props.prefill?.historicalDuplicateInvoiceId)||"new-sale"} {...props} historicalRow={row??protectedRow}/>;
}
function SaleBillEditor({ api, go, notify, ui, prefill, historicalRow }: ScreenProps & {historicalRow?:Row}) {
  const returnToInvoices=()=>{if(confirmLeaveHistorical())go("sales-invoices",false,invoiceReturnPrefill(prefill));};
  const { store } = api;
  const shop = (store.shop ?? [])[0];
  const homeState = text(shop?.state) || "Telangana";
  const baseCustomers = store.customers ?? [];
  const gridPreferenceKey = `agriledger-counter-grid-v1:${(api.firmId||"main")==="main"?(text(shop?.id)||"main"):api.firmId}`;
  const savedGridPreferences=()=>{try{return normalizedSaleGridFields(JSON.parse(window.localStorage.getItem(gridPreferenceKey)||"null"))}catch{return standardSaleGridFields()}};
  const invoices = store["sales-invoices"] ?? [];
  const workingSale=!!api.bulkTest&&!historicalRow;
  const workingSources=useMemo(()=>[...new Set(invoices.filter(r=>r.sourceImport===true&&text(r.sourceFirm)).map(r=>text(r.sourceFirm)))].sort((a,b)=>a.localeCompare(b)),[invoices]);
  const defaultWorkingSource=workingSources.find(v=>/sri venkateswara/i.test(v))??workingSources[0]??"";
  const numberSource=useMemo(()=>Object.freeze([...invoices,...(store["sale-number-openings"]??[]),...(store["sale-number-history"]??[])]),[invoices,store["sale-number-openings"],store["sale-number-history"]]);
  const storedDrafts=(store[OPEN]??[]) as unknown as Bill[];
  const hiddenDrafts=workingSale?storedDrafts.filter(b=>!historicalOpenDraftBelongs(store,b)):[];
  let bills=workingSale?storedDrafts.filter(b=>historicalOpenDraftBelongs(store,b)):storedDrafts;
  const latestBills=useRef(bills); latestBills.current=bills;
  const attachmentRequests=useRef(new Map<string,symbol>());
  const mounted=useRef(true);
  useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;attachmentRequests.current.clear();}},[]);

  const [activeId, setActiveId] = useState("");
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("All");
  const [finderOpen, setFinderOpen] = useState(false);
  const [finderLimit,setFinderLimit]=useState(60);
  useEffect(()=>setFinderLimit(60),[query,category,finderOpen]);
  const [batchPick, setBatchPick] = useState<{ name: string; qtys: Record<string, number> } | null>(null);
  const [error, setError] = useState("");
  const savingBill = useRef("");
  const [workingSalePending,setWorkingSalePending]=useState<{id:string;ids:string[];print:boolean;customer:string;total:number}|null>(null);
  const latestWorkingStore=useRef(store); latestWorkingStore.current=store;
  const [farmerOpen, setFarmerOpen] = useState(false);
  const [farmerQuery, setFarmerQuery] = useState("");
  const [farmerLimit,setFarmerLimit]=useState(60);
  useEffect(()=>setFarmerLimit(60),[farmerQuery,farmerOpen]);

  const farmerTrigger = useRef<HTMLButtonElement>(null);
  const [farmerPopupStyle, setFarmerPopupStyle] = useState<CSSProperties>({});
  useEffect(() => {
    if (!farmerOpen) return;
    let frame=0;const place=()=>{if(frame)return;frame=requestAnimationFrame(()=>{frame=0;const rect=farmerTrigger.current?.getBoundingClientRect();if(rect){const pos=farmerPopupPlacement(rect, window.innerWidth, window.innerHeight);const next={...pos,"--sale-popup-height":`${pos.maxHeight}px`} as CSSProperties;setFarmerPopupStyle(old=>JSON.stringify(old)===JSON.stringify(next)?old:next);}});};
    place(); window.addEventListener("resize",place); window.addEventListener("scroll",place,{capture:true,passive:true});
    return ()=>{cancelAnimationFrame(frame);window.removeEventListener("resize",place);window.removeEventListener("scroll",place,true);};
  },[farmerOpen]);
  const [plusOpen, setPlusOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [addFirmOpen,setAddFirmOpen]=useState(false);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [historicalEditing,setHistoricalEditing]=useState(Boolean(historicalRow&&historicalRow.status!=="Cancelled"));
  const [historicalDraft,setHistoricalDraft]=useState(()=>historicalRow?{...historicalEditInput(historicalRow,uid()),...(prefill?.identityEdit===true&&text(prefill?.targetFirmId)?{targetFirmId:text(prefill?.targetFirmId)}:{})}:null);
  const [historicalPending,setHistoricalPending]=useState(false);
  const [historicalError,setHistoricalError]=useState("");
  const historicalGridPreferenceKey=gridPreferenceKey+":edit:"+text(historicalRow?.sourceFirm||"posted");
  const [historicalGridFields,setHistoricalGridFields]=useState<SaleGridFields>(()=>{try{const saved=window.localStorage.getItem(historicalGridPreferenceKey);if(saved)return normalizedSaleGridFields(JSON.parse(saved));}catch{}return {...savedGridPreferences(),description:true,lot:true,expiry:true,mfg:true};});

  const historicalBody=useRef<HTMLDivElement>(null);
  const imported=historicalRow?.sourceImport===true;
  const allStore=api.allFirmsStore??store;
  const destinationFirm=historicalDraft?.targetFirmId||text(historicalRow?.firmId)||api.firmId||"main";
  const destinationSource=historicalDraft?.targetSourceFirm||text(historicalRow?.sourceFirm);
  const customers=historicalRow&&!imported&&destinationFirm!==(api.firmId||"main")?(allStore.customers??[]).filter(c=>(text(c.firmId)||"main")===destinationFirm&&c.sourceImport!==true):baseCustomers;
  const farmerResults=useMemo(()=>farmerOpen?customers.filter(c=>text(c.name)!=="Walk-in customer"&&farmerSearchMatches(farmerQuery,c)):[],[customers,farmerOpen,farmerQuery]);
  const historicalLocked=Boolean(historicalRow&&(!imported||hasInvoiceReturn(historicalRow,store)));
  const canEditHistorical=historicalEditing&&!historicalPending;
  const historicalItemEditable=(field:HistoricalItemField,index?:number)=>canEditHistorical&&(!historicalLocked||field==="description")&&!(field==="batch"&&index!==undefined&&historicalDraft?.items[index]?.newProduct);
  const historicalQuote=useMemo(()=>historicalRow&&historicalEditing&&historicalDraft?historicalEditPlan(allStore,{...historicalDraft,reason:"Draft preview"}):null,[historicalRow,historicalEditing,historicalDraft?.id,historicalDraft?.items,historicalDraft?.date,historicalDraft?.biller,historicalDraft?.time,historicalDraft?.notes,historicalDraft?.targetCustomerId,historicalDraft?.targetSourceFirm,historicalDraft?.targetFirmId,historicalDraft?.saleType,historicalDraft?.placeOfSupply,historicalDraft?.copies,historicalDraft?.billImage,historicalDraft?.billImageName,allStore]);
  const projectedRow=historicalQuote?.updated??historicalRow;
  const confirmLeaveHistorical=()=>{if(!historicalRow||!historicalEditing||!historicalDraft)return true;if(historicalPending)return false;const baseline=historicalEditInput(historicalRow,historicalDraft.id);return JSON.stringify({...historicalDraft,reason:""})===JSON.stringify(baseline)||window.confirm("Leave this bill without saving changes?");};
  const editFinancialField=(index:number,field:BillEditFinancialField,value:string)=>{
    if(!canEditHistorical)return;
    setHistoricalError("");setHistoricalDraft(d=>d?{...d,items:d.items.map((v,i)=>i===index?{...v,[field]:value}:v)}:d);
  };
  const editHistoricalItem=(index:number,field:HistoricalItemField,value:string)=>{
    if(!historicalItemEditable(field,index))return;
    setHistoricalError("");setHistoricalDraft(d=>d?{...d,items:d.items.map((v,i)=>i===index?{...v,[field]:value}:v)}:d);
  };
  const startHistoricalEditing=()=>{if(!historicalRow||historicalRow.status==="Cancelled")return;setHistoricalDraft(historicalEditInput(historicalRow,uid()));setHistoricalError("");setHistoricalEditing(true);};
  const stopHistoricalEditing=()=>{if(historicalPending)return;if(historicalRow)attachmentRequests.current.delete(historicalRow.id);setHistoricalEditing(false);setHistoricalDraft(historicalRow?historicalEditInput(historicalRow,uid()):null);setHistoricalError("");};
  const saveHistorical=()=>{
    if(!historicalRow||!historicalDraft||!canEditHistorical)return;
    const plan=historicalEditPlan(allStore,historicalDraft);if(plan.problem){setHistoricalError(plan.problem);requestAnimationFrame(()=>{const reason=document.getElementById("ag-historical-edit-reason");reason?.scrollIntoView({block:"center",behavior:"smooth"});if(!text(historicalDraft.reason).trim())reason?.focus({preventScroll:true});});return;}
    setHistoricalPending(true);api.update("sales-invoices",{...historicalRow,historicalEditRequest:historicalDraft},imported?"Historical bill details edited":"Posted bill details edited");
  };
  useEffect(()=>{
    if(!historicalPending)return;
    if(historicalRow?.historicalLastEditId===historicalDraft?.id){
      setHistoricalPending(false);setHistoricalEditing(false);setHistoricalError("");setHistoricalDraft(historicalRow?historicalEditInput(historicalRow,uid()):null);notify("Bill updated. Payment retained; audit recorded.");if(historicalDraft?.targetFirmId&&historicalDraft.targetFirmId!==(api.firmId||"main")){api.selectFirm?.(historicalDraft.targetFirmId);go("sales-invoices",false,{query:text(historicalRow?.no)});}else go("sales-invoices",false,invoiceReturnPrefill(prefill));return;
    }
    const timer=window.setTimeout(()=>{setHistoricalPending(false);setHistoricalError("Changes not saved. Reopen the bill to check its latest details.");},1200);return()=>window.clearTimeout(timer);
  },[historicalPending,historicalRow?.historicalLastEditId,historicalDraft?.id,notify,api.firmId]);
  // Restrict only transaction-changing controls. Product search, grid settings and normal scrolling remain available.
  useLayoutEffect(()=>{
    if(!historicalRow||!historicalBody.current)return;
    const root=historicalBody.current;
    const selector="button,input,textarea,select,a,[tabindex],[contenteditable]";
    const lock=(control:HTMLElement)=>{const locked=!control.closest("[data-historical-nav]")&&(!canEditHistorical||!control.closest("[data-historical-edit],[data-historical-tools]"));if(control.inert!==locked)control.inert=locked;};
    const scan=(node:HTMLElement)=>{if(node.matches(selector))lock(node);node.querySelectorAll<HTMLElement>(selector).forEach(lock);};
    scan(root);const observer=new MutationObserver(records=>{for(const record of records)for(const node of record.addedNodes)if(node instanceof HTMLElement&&root.contains(node))scan(node);});observer.observe(root,{childList:true,subtree:true});return()=>observer.disconnect();
  },[historicalRow?.id,canEditHistorical,historicalDraft?.items.length,historicalGridFields,destinationFirm,destinationSource]);
  const [heldOpen, setHeldOpen] = useState(false);
  const [globalOpen, setGlobalOpen] = useState(false);
  const [globalQuery, setGlobalQuery] = useState("");
  useEffect(()=>{const down=(e:MouseEvent)=>{const t=e.target as HTMLElement;if(!t.closest(".ag-bl-farmer-pick,.ag-bl-party h2"))setFarmerOpen(false);if(!t.closest(".ag-muse-held"))setHeldOpen(false);if(!t.closest(".ag-muse-title-tools"))setGlobalOpen(false);if(!t.closest(".ag-bl-pluswrap"))setPlusOpen(false);if(!t.closest(".ag-bl-sharewrap"))setShareOpen(false);};const key=(e:KeyboardEvent)=>{if(e.key==="Escape"){setFarmerOpen(false);setHeldOpen(false);setGlobalOpen(false);setPlusOpen(false);setShareOpen(false);}};document.addEventListener("mousedown",down);document.addEventListener("keydown",key);return()=>{document.removeEventListener("mousedown",down);document.removeEventListener("keydown",key)}},[]);
  const liveMinute=useLiveIstMinute();
  // Search popup stays centred in the viewport; the background page is
  // deliberately NOT scroll-locked, so it can still be scrolled to the top
  // while the popup is open.
  const [shareOpen, setShareOpen] = useState(false);
  const [descOpen, setDescOpen] = useState(false);
  const [adding, setAdding] = useState(false);
  const saleThemeKey=api.firmId&&api.firmId!=="main"?`agriledger-sale-theme:${api.firmId}`:"agriledger-sale-theme";
  const [saleTheme, setSaleTheme] = useState<SaleTheme>(() => {
    try { const saved = window.localStorage.getItem(saleThemeKey); return saved === "classic" ? "kisansale" : SALE_THEMES.some((t) => t.id === saved) ? (saved as SaleTheme) : "kisansale"; } catch { return "kisansale"; }
  });
  useEffect(() => { try { window.localStorage.setItem(saleThemeKey, saleTheme); } catch { /* private mode */ } }, [saleTheme,saleThemeKey]);
  const searchRef = useRef<HTMLInputElement>(null);

  const blank = (customer = "Walk-in customer"): Bill => ({
    id: uid(),
    ...(workingSale?{historicalSourceFirm:defaultWorkingSource}:{}),
    date: todayIso(),
    customer,
    billTo: "",
    phone: "",
    saleType: "Retail",
    place: homeState,
    items: [],
    priceMode: "with",
    gstEnabled: saleGstinValid(shop?.gstin),
    billKind: "sale",
    buyerGstin: "", buyerAddress: "", buyerPin: "", supplyType: "B2B",
    reverseCharge: false, poNo: "", transporter: "", transporterId: "",
    vehicleNo: "", distanceKm: "", ewayBillNo: "", shipTo: "",
    discountKind: "₹",
    discountValue: 0,
    payMode: "Cash",
    received: null,
    payCash: null,
    payUpi: null,
    held: false,
    restrictedOk: false,
    biller: "",
    time: istTime(),
    timeManuallySelected:false,
    copies: "Original",
    description: "",
    imageName: "",
    interest: 0,
    interestKind: "NONE",
    freight: 0,
    roundOffOn: true,
    extraCols: savedGridPreferences(),
  });
  if(historicalRow){
    const row=projectedRow??historicalRow,draft=historicalEditing?historicalDraft:null;
    const selectedFarmer=draft?.targetCustomerId?customers.find(c=>c.id===draft.targetCustomerId):undefined;
    const shownLines=linesOf(row);
    const displayedLines=draft&&draft.items.length>shownLines.length?[...shownLines,...draft.items.slice(shownLines.length).map((i):Line=>({product:text(i.newProduct),unit:text(i.newUnit),batch:i.batch,lot:i.lot,mfg:i.mfg,expiry:i.expiry,company:i.company,description:i.description,qty:num(i.qty),rate:num(i.rate),gst:0,sourceAmount:round2(num(i.qty)*num(i.rate)),sourceTax:0}))]:shownLines;
    bills=[{...blank(text(selectedFarmer?.name)||(!imported&&draft?.targetFirmId&&draft.targetFirmId!==(text(historicalRow.firmId)||"main")?"Walk-in customer":text(row.customer)||text(row.sourceName))),id:row.id,editingInvoiceId:row.id,date:(draft?.date??text(row.date)).slice(0,10),time:draft?.time??text(row.time),timeManuallySelected:true,phone:selectedFarmer?text(selectedFarmer.phone):text(row.phone),billTo:selectedFarmer?"":text(row.billTo),biller:draft?.biller??text(row.biller),saleType:draft?.saleType??(text(row.saleType)||"Not recorded"),place:draft?.placeOfSupply??text(row.placeOfSupply),copies:draft?.copies??(text(row.copies)||"Original"),imageName:draft?.billImageName??text(row.billImageName),imageData:draft?.billImage??text(row.billImage),description:draft?.notes??text(row.notes),gstEnabled:imported?num(row.sourceTax)>0:row.gstEnabled!==false,roundOffOn:imported?false:row.roundOffOn!==false,discountValue:imported?0:num(row.discount),freight:imported?0:num(row.freight),interest:imported?0:row.interestIncluded===true?num(row.interest):0,interestKind:!imported&&row.interestIncluded===true?"₹":"NONE",payMode:imported?importedPaymentLabel(row):text(row.payMode)||"Not recorded",received:ledgerBill(row).settled,items:displayedLines.map((line,index)=>({product:line.product,cases:num(line.cases)||"",batch:draft?.items[index]?.batch??text(line.batch),lot:draft?.items[index]?.lot??text(line.lot),exp:draft?.items[index]?.expiry??text(line.expiry),mfg:draft?.items[index]?.mfg??text(line.mfg),company:draft?.items[index]?.company??text(line.company),qty:draft?.items[index]?.qty!==undefined?num(draft.items[index].qty):num(line.qty),unit:text(line.unit),price:draft?.items[index]?.rate!==undefined?num(draft.items[index].rate):billEditUnitPrice(row,line),discount:imported?0:num(line.discountPercent),gst:num(line.gst),sourceAmount:imported?line.sourceAmount:lineTaxable(line)+lineTax(line),sourceTax:imported?line.sourceTax:lineTax(line),description:draft?.items[index]?.description??text(line.description)}))}];
    latestBills.current=bills;
  }
  const write = (next: Bill[]) => {if(historicalRow)return;latestBills.current=next;api.replace(OPEN, [...hiddenDrafts,...next] as unknown as Row[]);};

  // There is always at least one bill open. Coming from a customer's page starts a bill for them.
  const started = useRef(false);
  useEffect(() => {
    if (started.current||historicalRow) return;
    started.current = true;
    const wanted = text(prefill?.customer);
    const editing = invoices.find(row=>row.id===text(prefill?.editInvoiceId)&&row.sourceImport!==true&&row.status!=="Cancelled"&&!num(row.returnedAmount));
    const duplicateId=text(prefill?.historicalDuplicateInvoiceId);
    if(duplicateId&&workingSale){
      const copy=historicalDuplicateDraft(store,duplicateId,api.firmId||"main");
      if(!copy||!copy.items.length){notify("No recorded items to copy to a new bill.");if(!bills.length){const first=blank();write([first]);setActiveId(first.id);}return;}
      const draft:Bill={...blank(copy.customer),...copy};
      const rest=bills.filter(b=>b.items.length||b.editingInvoiceId||b.held);
      write([...rest,draft]);setActiveId(draft.id);
      notify("Duplicate draft opened. Review current batches, price and stock before saving.");
    } else if (editing) {
      const existing=bills.find(entry=>entry.editingInvoiceId===editing.id);
      if(existing){if(existing.held)write(bills.map(entry=>entry.id===existing.id?{...entry,held:false}:entry));setActiveId(existing.id);return;}
      const draft:Bill={...blank(text(editing.customer)||undefined),editingInvoiceId:editing.id,date:text(editing.date).slice(0,10)||todayIso(),time:text(editing.time)||istTime(),timeManuallySelected:true,phone:text(editing.phone),billTo:text(editing.billTo),biller:text(editing.biller),copies:text(editing.copies)||"Original",saleType:text(editing.saleType)||"Retail",place:text(editing.placeOfSupply)||homeState,description:text(editing.notes),imageName:text(editing.billImageName),imageData:text(editing.billImage),gstEnabled:editing.gstEnabled!==false,discountKind:"₹",discountValue:num(editing.discount),freight:num(editing.freight),interest:editing.interestIncluded===true?num(editing.interest):0,interestKind:editing.interestIncluded===true?"₹":"NONE",roundOffOn:editing.roundOffOn!==false,payMode:text(editing.payMode)||"Cash",received:num(editing.paid),items:linesOf(editing).map(line=>({product:line.product,cases:num(line.cases)||"",batch:text(line.batch),lot:text(line.lot),exp:text(line.expiry),mfg:text(line.mfg),company:text(line.company),qty:num(line.qty),unit:text(line.unit)||"Piece",price:typeof line.listedUnitPrice==="number"&&typeof line.discountPercent==="number"?line.listedUnitPrice:num(line.rate)*(1+(editing.gstEnabled===false?0:num(line.gst))/100),discount:typeof line.listedUnitPrice==="number"?num(line.discountPercent):0,description:text(line.description),gst:num(line.gst)}))};
      write([...bills,draft]);setActiveId(draft.id);
    } else if (prefill?.billKind === "g-invoice") {
      // G-Invoice screen comes only when G-Invoice is opened on purpose.
      const g = { ...blank(wanted || undefined), billKind: "g-invoice" as const, gstEnabled: true, saleType: "Wholesale", buyerGstin: text(prefill?.buyerGstin), extraCols: {} };
      write([...bills, g]);
      setActiveId(g.id);
    } else if (bills.length === 0 || bills.every(entry=>entry.editingInvoiceId||entry.held)) {
      const first = blank(wanted || undefined);
      write([...bills,first]);
      setActiveId(first.id);
    } else if (wanted) {
      const empty = bills.find((entry) => !entry.held && !entry.editingInvoiceId && entry.billKind!=="g-invoice" && entry.items.length === 0);
      if (empty) {
        write(bills.map((entry) => (entry.id === empty.id ? { ...entry, customer: wanted } : entry)));
        setActiveId(empty.id);
      } else {
        const extra = blank(wanted);
        write([...bills, extra]);
        setActiveId(extra.id);
      }
    }
    // Runs once when the screen opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // New Sale always opens on the old Sale Bill screen. A G-Invoice tab kept
  // open in the background never becomes the default screen.
  const bill = bills.find((entry) => entry.id === activeId && !entry.held) ?? bills.find((entry) => !entry.held && entry.billKind !== "g-invoice" && !entry.editingInvoiceId) ?? bills.find(entry=>!entry.held) ?? bills[0];
  const selectedWorkingSource=workingSources.includes(text(bill?.historicalSourceFirm))?text(bill?.historicalSourceFirm):defaultWorkingSource;
  const workingCatalogStore=workingSale?store:allStore;
  const workingCatalog=useMemo(()=>workingSale?historicalWorkingSaleCatalog(store,api.firmId||"main",selectedWorkingSource):imported&&historicalRow?historicalWorkingSaleCatalog(allStore,destinationFirm,destinationSource,historicalDraft?.date||text(historicalRow.date)||todayIso()):historicalRow&&destinationFirm!==(api.firmId||"main")?{products:(allStore.products??[]).filter(p=>(text(p.firmId)||"main")===destinationFirm),batches:(allStore.batches??[]).filter(b=>(text(b.firmId)||"main")===destinationFirm)}:null,[workingSale,workingCatalogStore["sales-invoices"],workingCatalogStore["historical-test-stock-openings"],workingCatalogStore["vyapar-shared-stock-items"],workingCatalogStore["vyapar-shared-stock-batches"],workingCatalogStore["vyapar-shared-stock-meta"],workingCatalogStore["historical-test-stock-movements"],workingCatalogStore.products,workingCatalogStore.batches,api.firmId,selectedWorkingSource,imported,historicalRow?.id,historicalRow?.date,historicalDraft?.date,destinationFirm,destinationSource]);
  const products=useMemo(()=>workingCatalog?.products??(store.products??[]).filter(p=>p.status!=="Stopped"),[workingCatalog,store.products]);
  const saleBatches=workingCatalog?.batches??(store.batches??[]);
  const set = (change: Partial<Bill>) => {
    if(historicalRow){
      if(!canEditHistorical)return;
      setHistoricalDraft(d=>d?{...d,...(change.date!==undefined?{date:change.date}:{}),...(change.biller!==undefined?{biller:change.biller}:{}),...(change.description!==undefined?{notes:change.description}:{}),...(change.time!==undefined?{time:change.time}:{}),...(change.saleType!==undefined?{saleType:change.saleType}:{}),...(change.place!==undefined?{placeOfSupply:change.place}:{}),...(change.copies!==undefined?{copies:change.copies}:{}),...(change.imageName!==undefined?{billImageName:change.imageName}:{}),...(change.imageData!==undefined?{billImage:change.imageData}:{})}:d);setHistoricalError("");return;
    }
    if (!bill) return;
    if(change.items?.length&&!bill.items?.length&&!bill.editingInvoiceId&&!bill.gstManuallySelected&&bill.billKind!=="g-invoice")change={...change,gstEnabled:saleGstinValid(shop?.gstin)};
    if(change.items?.length&&!bill.items?.length&&!bill.editingInvoiceId&&!bill.dateManuallySelected&&bill.date!==todayIso()){
      change={...change,date:todayIso(),time:bill.timeManuallySelected?bill.time:istTime()};notify(`New bill date updated to ${date(todayIso())}`);
    }
    if(change.date!==undefined&&change.date!==bill.date&&change.time===undefined&&saleBillUsesLiveTime(bill,todayIso()))change={...change,time:istTime()};
    // Sign-offs are tied to the actual customer, restricted products and approved money.
    const buyerChanged=change.customer!==undefined&&change.customer!==bill.customer;
    const restrictedSignature=(list:Item[])=>JSON.stringify(list.filter(i=>products.find(p=>p.name===i.product)?.restricted).map(i=>[i.product,i.batch,i.qty]).sort());
    if(buyerChanged||(change.items&&restrictedSignature(change.items)!==restrictedSignature(bill.items)))change={...change,restrictedOk:false};
    if(buyerChanged||["items","payMode","received","payCash","payUpi","discountKind","discountValue","freight","interest","interestKind","gstEnabled","roundOffOn"].some(k=>Object.prototype.hasOwnProperty.call(change,k)))change={...change,creditOverride:false};
    setError("");
    write(bills.map((entry) => (entry.id === bill.id ? { ...entry, ...change } : entry)));
  };

  const productIndex=useMemo(()=>new Map(products.map(p=>[text(p.name),p])),[products]);
  const batchByProduct=useMemo(()=>{const map=new Map<string,Row[]>();for(const b of saleBatches){const key=text(b.product);const list=map.get(key)??[];list.push(b);map.set(key,list);}return map;},[saleBatches]);
  const searchBatchIndex=useMemo(()=>{const map=new Map<string,unknown[]>();for(const [key,rows] of batchByProduct)map.set(key,rows.flatMap(b=>[b.batchNo,b.lotNo,b.expiryDate,b.mfgDate,b.rack,b.barcode,b.brand,b.company]));return map;},[batchByProduct]);
  const find = (name: string) => productIndex.get(name);
  const kindOf = (name: string) => saleProductCategory(find(name)?.category);
  const categoryOptions = [
    {key:"All", label:"All", icon:LayoutGrid},
    {key:"Fertilizer", label:"Fertilizers", icon:Sprout},
    {key:"Pesticide", label:"Pesticides", icon:FlaskConical},
    {key:"Seed", label:"Seeds", icon:Wheat},
    {key:"Other", label:"Others", icon:Box},
  ];
  const categoryCounts=useMemo(()=>{const counts=new Map<string,number>();for(const p of products){const key=saleProductCategory(p.category);counts.set(key,(counts.get(key)??0)+1);}return counts;},[products]);
  const categoryCount=(key:string)=>key==="All"?products.length:categoryCounts.get(key)??0;
  const categoryCards=(popup:boolean)=>categoryOptions.map(({key,label,icon:Icon})=>(
    <button type="button" key={key} role={popup?"tab":undefined} aria-selected={popup?category===key:undefined} aria-pressed={popup?undefined:category===key}
      className={`ag-sale-category-card ${category===key?"ag-on":""}`} data-category={key.toLowerCase()} onClick={()=>{setCategory(key);if(!popup)setFinderOpen(true);}}>
      <span className="ag-sale-card-icon"><Icon size={17}/></span><span className="ag-sale-card-label">{label}</span><b className="ag-sale-card-count">{categoryCount(key)}</b>
    </button>
  ));
  const batchesOf = (name: string) =>
    (batchByProduct.get(name)??[])
      .filter((b) => num(b.qty) > 0 && daysUntil(b.expiryDate) >= 0)
      .sort((a, b) => daysUntil(a.expiryDate) - daysUntil(b.expiryDate));

  const shown = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if(!finderOpen&&!needle)return [];
    return products.filter(p => (category === "All" || saleProductCategory(p.category) === category) && productSearchMatches(needle,p,searchBatchIndex.get(text(p.name))));
  }, [products, query, category, searchBatchIndex,finderOpen]);

  const today = todayIso();
  const billTimeLive = Boolean(bill)&&saleBillUsesLiveTime(bill,today);
  const billTimeValue = historicalRow?(historicalEditing?recordedBillTime(historicalDraft?.time,historicalRow.sourceDate):recordedBillTime(historicalRow.time,historicalRow.sourceDate)):bill?effectiveSaleBillTime(bill,today,liveMinute):liveMinute;
  const changeBillTime = (value:string) => set({time:value||istTime(),timeManuallySelected:true});
  const resumeBillTime = () => set({time:istTime(),timeManuallySelected:!!bill.editingInvoiceId||bill.date!==today});
  const todays = useMemo(() => dailySalesSummary(invoices,today,api.firmId||"main"), [invoices,today,api.firmId]);
  const history = useMemo(() => live(invoices).filter((row) => row.customer === bill?.customer).sort((a,b)=>text(b.date).localeCompare(text(a.date))), [invoices, bill?.customer]);
  const usual = useMemo(() => {
    const count = new Map<string, number>();
    history.forEach((row) => linesOf(row).forEach((line) => count.set(line.product, (count.get(line.product) ?? 0) + num(line.qty))));
    return [...count.entries()].sort((a, b) => b[1] - a[1]).map(([name]) => name).filter((name) => products.some((p) => p.name === name)).slice(0, 5);
  }, [history, products]);

  // Keyboard: F2 product search, F4 new bill, F9 save.
  const keys = useRef({ save: (_print: boolean) => {}, newBill: () => {} });
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") { event.preventDefault(); setGlobalOpen(true); return; }
      if(historicalRow){if(event.key==="F2"&&searchRef.current&&!searchRef.current.inert){event.preventDefault();searchRef.current.focus();searchRef.current.select();}return;}
      if (event.key === "F2") {
        event.preventDefault();
        searchRef.current?.focus();
        searchRef.current?.select();
      } else if (event.key === "F4") {
        event.preventDefault();
        keys.current.newBill();
      } else if (event.key === "F9" || ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "s")) {
        event.preventDefault();
        keys.current.save(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(()=>{
    if(!workingSalePending)return;
    const posted=workingSalePending.ids.map(id=>(store["sales-invoices"]??[]).find(r=>r.id===id&&r.historicalWorkingSale===true));
    if(posted.every(Boolean)){
      const rest=latestBills.current.filter(b=>b.id!==workingSalePending.id);const next=rest.some(b=>!b.held)?rest:[...rest,blank()];
      write(next);setActiveId(next.find(b=>!b.held)!.id);setWorkingSalePending(null);savingBill.current="";
      notify(posted.length+" bill(s) saved · "+workingSalePending.customer+" · "+money(workingSalePending.total));
      go("sales-invoices",false,invoiceReturnPrefill(prefill));
      if(workingSalePending.print){const docs=posted.flatMap(r=>r?[historicalInvoiceDoc(r,store)]:[]).filter((d):d is PrintDoc=>Boolean(d));if(docs.length)ui.print(docs);}
      return;
    }
    const timer=window.setTimeout(()=>{const exists=workingSalePending.ids.every(id=>(latestWorkingStore.current["sales-invoices"]??[]).some(r=>r.id===id&&r.historicalWorkingSale===true));if(!exists){savingBill.current="";setWorkingSalePending(null);setError("Bill not saved. Review the latest farmer balance and stock.");notify("Bill not saved. Review the latest farmer balance and stock.");}},2500);
    return ()=>window.clearTimeout(timer);
  },[store,workingSalePending]);

  if (!bill) return <p className="ag-loading">Opening a new bill…</p>;

  const items = bill.items;
  const editingRow = bill.editingInvoiceId ? invoices.find(row=>row.id===bill.editingInvoiceId) : undefined;
  const originalLines = editingRow ? linesOf(editingRow) : [];
  const productRemaining=(name:string)=>remainingSaleStock(find(name)?.stock,name,items,originalLines);
  const batchRemaining=(batch:Row)=>Math.min(productRemaining(text(batch.product)),remainingSaleStock(batch.qty,text(batch.product),items,originalLines,text(batch.batchNo)));
  const availableBatches=(name:string)=>batchesOf(name).filter(b=>batchRemaining(b)>0);
  const historicalBatchRemaining=(batch:Row)=>batch.openingRequired===true?1000000:Math.max(0,num(batch.qty)-(historicalDraft?.items??[]).filter(i=>i.catalogBatchId===batch.id).reduce((n,i)=>n+num(i.qty),0));
  const historicalBatchesFor=(name:string)=>(batchByProduct.get(name)??[]).filter(b=>(!text(b.expiryDate)||text(b.expiryDate)>=bill.date)&&(!text(b.mfgDate)||text(b.mfgDate)<=bill.date)&&(historicalBatchRemaining(b)>0)).sort((a,b)=>(text(a.expiryDate)||"9999-12-31").localeCompare(text(b.expiryDate)||"9999-12-31"));
  const pickerBatches=(name:string)=>imported&&historicalRow?historicalBatchesFor(name):availableBatches(name);
  const pickerRemaining=(batch:Row)=>imported&&historicalRow?historicalBatchRemaining(batch):batchRemaining(batch);
  const pickerRate=(batch:Row,product?:Row)=>imported||workingSale?num(batch.sellPrice):num(product?.sellPrice);
  const pickerAvailable=(name:string,list:Row[])=>imported&&historicalRow?list.reduce((n,b)=>n+(b.openingRequired===true?0:pickerRemaining(b)),0):productRemaining(name);
  const hasBatchMaster=(name:string)=>batchByProduct.has(name);
  const sellableRemaining=(name:string)=>sellableSaleQuantity(productRemaining(name),availableBatches(name).map(batchRemaining),hasBatchMaster(name));
  const draftLowStock=products.filter(p=>items.some(i=>i.product===p.name)&&num(p.reorder)>0).map(p=>({name:text(p.name),remaining:sellableRemaining(text(p.name)),reorder:num(p.reorder),unit:text(p.unit)||"units"})).filter(p=>p.remaining<=p.reorder);
  const party = historicalDraft?.targetCustomerId?customers.find(c=>c.id===historicalDraft.targetCustomerId):customers.find((c) => c.name === bill.customer);
  const walkIn = bill.customer === "Walk-in customer";
  const seasonSeries = effectiveCounterSeason(bill.date, bill.seasonSeries);
  const hasWalkIn = !historicalRow&&farmerSearchMatches(farmerQuery, {id:"walk-in",name:"Walk-in customer",type:"Counter sale, no ledger"});
  const kycVerified = party?.kycVerified === true || text(party?.kycStatus) === "Verified";
  const chooseFarmer=(name:string,phone:string,id?:string)=>{const changed=name!==bill.customer;if(historicalRow){if(!canEditHistorical||!id){notify("Select an existing farmer.");return;}setHistoricalDraft(d=>d?{...d,targetCustomerId:id}:d);setHistoricalError("");}else set({customer:name,phone,billTo:""});setFarmerOpen(false);farmerTrigger.current?.focus();if(changed)notify(name==="Walk-in customer"?"Walk-in customer selected":`${name} selected for this bill`);};
  const gInvoice = bill.billKind === "g-invoice";
  const activeSaleTheme = gInvoice ? saleTheme : counterSaleTheme(saleTheme);
  const accountCheckout = !gInvoice && activeSaleTheme === "kisansale";
  const split = separateCounterSaleInvoices(gInvoice, shop?.splitInvoices);
  const gstEnabled = gInvoice || bill.gstEnabled !== false;
  const withTax = gstEnabled && bill.priceMode === "with";
  const effectiveGst = (item: Item) => (gstEnabled ? num(item.gst) : 0);
  const taxableItem = (item: Item) => item.sourceAmount!==undefined?item.sourceAmount-num(item.sourceTax):netOf(item) / (1 + effectiveGst(item) / 100);
  const interState = bill.place !== homeState;

  /* ---------- Money ---------- */
  const gross = imported&&projectedRow?totalsOf(projectedRow).total:grossOf(items);
  const subtotal = projectedRow?totalsOf(projectedRow).taxable:items.reduce((s, item) => s + taxableItem(item), 0);
  const gst = projectedRow?totalsOf(projectedRow).tax:gross - subtotal;
  const billDiscount = Math.min(gross, bill.discountKind === "%" ? (gross * Math.min(100, num(bill.discountValue))) / 100 : num(bill.discountValue));

  /**
   * The invoices this bill will be saved as. With separate invoices switched on,
   * fertilizer, pesticide and seed lines each go to their own invoice and number
   * series; the bill discount is shared between them in proportion to value.
   */
  const freightAmt=Math.max(0,num(bill.freight));
  const interestAmt = saleInterestAmount(gross-billDiscount,bill.interestKind,Number(bill.interest??0));
  // Ordinary counter sales always create independent category invoices, even when
  // the shop's previous combined-invoice preference is still stored.
  const {present,groups}=categoryInvoiceGroups(items,item=>kindOf(item.product),split,!!editingRow);
  const reserved:Row[]=[];
  const weights=groups.map(group=>grossOf(group.items));
  const discounts=allocateCategoryAmount(billDiscount,weights);
  const interestShares=allocateCategoryAmount(interestAmt,weights);
  const freightShares=allocateCategoryAmount(freightAmt,weights);
  const partsBase = groups.map(({kind,items:own}, groupIndex) => {
    const mixed = (!split || !!editingRow) && present.length > 1;
    const letterCode = mixed ? present.map(category => SERIES[category]).join("") : SERIES[kind];
    // Compact mixed season identifiers keep tax invoice numbers within 16 characters.
    // e.g. RAB2627-FPS-0001. Each mixed series has its own consecutive counter.
    const season = mixed ? seasonSeries.replace(/-/g, "") : seasonSeries;
    const series = `${season}-${letterCode}`;
    const prior=reserved.filter(r=>r.series===series);
    const no=editingRow?text(editingRow.no):nextCounterInvoiceNumber(prior.length?[...numberSource,...prior]:numberSource,seasonSeries,letterCode);
    reserved.push({id:no,no,series});
    const partGross = grossOf(own);
    const discount = discounts[groupIndex];
    const interestShare = interestShares[groupIndex];
    const freightShare=freightShares[groupIndex];
    const raw = Math.max(0, partGross - discount + interestShare + freightShare);
    return { category: mixed ? present.join(" + ") : kind, series, no, items: own, gross: partGross, discount, freight:freightShare, interest:interestShare, total: bill.roundOffOn === false ? round2(raw) : Math.round(raw+1e-6) };
  });
  const total = projectedRow?totalsOf(projectedRow).total:round2(partsBase.reduce((s, part) => s + part.total, 0));
  const roundOff = round2(total - (gross - billDiscount + interestAmt + freightAmt));
  const splitPay = bill.payCash != null || bill.payUpi != null;
  const recordedAccount=walkIn?0:num(party?.balance);
  const sameEditedFarmer=!!editingRow&&text(editingRow.customer)===bill.customer&&(!historicalDraft?.targetFirmId||historicalDraft.targetFirmId===(text(editingRow.firmId)||"main"));
  const priorAccount=editedBillAccountBefore(recordedAccount,editingRow?ledgerBill(editingRow).due:0,sameEditedFarmer);
  const advanceBasis=workingSale?historicalWorkingAdvanceBasis(store,party,selectedWorkingSource):priorAccount;
  const defaultTender=Math.max(0,total-Math.max(0,-advanceBasis));
  const tendered = projectedRow?ledgerBill(projectedRow).settled:editingRow ? invoiceCashReceived(editingRow) : splitPay ? round2(num(bill.payCash) + num(bill.payUpi)) : bill.payMode === "Credit" ? 0 : round2(bill.received ?? defaultTender);
  const paid = Math.min(total, Math.max(0,tendered));
  const advanceApplied=editingRow?num(editingRow.advanceApplied):usableAdvance(advanceBasis,total,paid);
  const balance = projectedRow?ledgerBill(projectedRow).due:round2(Math.max(0,total-paid-advanceApplied-(editingRow?num(editingRow.settlementDiscount)+num(editingRow.settlementWriteOff)+num(editingRow.returnedAmount):0)));
  const accountAfter=editingRow?round2(priorAccount+balance):round2(priorAccount+total-paid);
  const tenderProblem=editingRow?"":digitalTenderProblem(total,bill.payMode,tendered,splitPay?num(bill.payUpi):null);
  const change = tenderProblem?0:Math.max(0, round2(tendered - total));
  // Allocate every payment and every paise of credit only once across the invoices.
  const allocated=allocateCategoryPayments(partsBase.map(part=>part.total),paid,splitPay&&!editingRow?num(bill.payCash):null,splitPay&&!editingRow?num(bill.payUpi):null,editingRow?0:advanceBasis);
  const parts: Part[] = partsBase.map((part,index)=>({...part,...allocated[index]}));

  /* ---------- Checks ---------- */
  const restricted = items.filter((item) => find(item.product)?.restricted);
  const overStock = items.filter(item=>items.filter(x=>x.product===item.product).reduce((n,x)=>n+num(x.qty),0)>num(find(item.product)?.stock)+originalLines.filter(l=>l.product===item.product).reduce((n,l)=>n+num(l.qty),0));
  const aboveMrp = items.filter((item) => num(find(item.product)?.mrp) > 0 && round2(num(item.price)) > num(find(item.product)?.mrp));
  const expiredLine = items.find(item=>item.exp&&daysUntil(item.exp)<0&&!originalLines.some(line=>line.product===item.product&&line.batch===item.batch&&num(line.qty)>=num(item.qty)&&text(line.expiry)===item.exp));
  const overLimit = !historicalRow&&!!party&&creditOverrideNeeded(recordedAccount,accountAfter,num(party.creditLimit),balance,Boolean(editingRow&&sameEditedFarmer));

  /* ---------- Editing ---------- */
  /** Batch details that fill in on their own when a batch is picked. */
  const fromBatch = (name: string, batchNo: string) => {
    const batch = saleBatches.find((b) => b.product === name && b.batchNo === batchNo);
    return batch ? { exp: text(batch.expiryDate), mfg: text(batch.mfgDate), lot: text(batch.lotNo) } : {exp:"",mfg:"",lot:""};
  };
  const finishProductAdd = () => { setFinderOpen(false); setQuery(""); searchRef.current?.blur(); };
  const addBatchRows = (name: string, picks: { batch: Row; qty: number }[]) => {
    const product = find(name);
    if (!product || !picks.length) return false;
    if(historicalRow){if(!canEditHistorical||historicalLocked||!imported)return false;if(picks.some(p=>p.qty>historicalBatchRemaining(p.batch)+1e-6)){notify("Quantity exceeds available batch stock.");return false;}setHistoricalDraft(d=>d?{...d,items:[...d.items,...picks.map(({batch,qty})=>({newProduct:name,newUnit:text(batch.unit),catalogBatchId:batch.id,batch:text(batch.batchNo),lot:text(batch.lotNo),mfg:text(batch.mfgDate),expiry:text(batch.expiryDate),company:text(product.brand),description:"",qty:String(qty),rate:String(pickerRate(batch,product))}))]}:d);setHistoricalError("");finishProductAdd();notify(name+" added to bill");return true;}
    const totalPicked=picks.reduce((sum,pick)=>sum+pick.qty,0);
    if(totalPicked>productRemaining(name)+1e-6 || picks.some(pick=>pick.qty>batchRemaining(pick.batch)+1e-6)){notify("Quantity exceeds available stock. Reduce the batch quantities.");return false;}
    const next = [...items];
    picks.forEach(({ batch, qty }) => {
      const batchNo = text(batch.batchNo);
      const index = next.findIndex((item) => item.product === name && item.batch === batchNo&&(!workingSale||item.unit===text(batch.unit)));
      if (index >= 0) next[index] = { ...next[index], qty: num(next[index].qty) + qty };
      else next.push({ product: name, cases: "", batch: batchNo, company: text(product.brand), qty, unit: workingSale?text(batch.unit):text(product.unit)||"Piece", price: workingSale?num(batch.sellPrice):num(product.sellPrice), gst: workingSale?num(batch.gst):num(product.gst), ...fromBatch(name, batchNo) });
    });
    set({ items: next });
    finishProductAdd();
    notify(`${name} added · Qty ${totalPicked}${picks.length>1?` · ${picks.length} batches`:text(picks[0].batch.batchNo)?` · Batch ${text(picks[0].batch.batchNo)}`:""}`);
    return true;
  };
  const add = (name: string) => {
    if(historicalRow){if(canEditHistorical&&imported&&!historicalLocked){const batches=historicalBatchesFor(name);if(!batches.length){notify("No eligible batch for this bill date.");return;}setBatchPick({name,qtys:Object.fromEntries(batches.map((b,i)=>[text(b.id),i===0?Math.min(1,pickerRemaining(b)):0]))});setFinderOpen(false);}return;}
    const product = find(name);
    if (!product) {notify("Product unavailable. Search again.");return;}
    if(productRemaining(name)<=0){notify(`${name}: no additional stock is available.`);return;}
    const batches = availableBatches(name);
    if(!batches.length&&saleBatches.some(b=>b.product===name)){notify(`${name}: no unexpired batch stock remains for this bill.`);return;}
    // One product can sit in several batches with different Mfg/Exp dates:
    // open the batch popup so each batch and its qty is chosen separately.
    if (batches.length > 1) {
      setBatchPick({ name, qtys: Object.fromEntries(batches.map((b, i) => [text(b.id), i === 0 ? Math.min(1,batchRemaining(b)) : 0])) });
      return;
    }
    if (batches.length === 1) return addBatchRows(name, [{ batch: batches[0], qty: Math.min(1,batchRemaining(batches[0])) }]);
    const index = items.findIndex((item) => item.product === name);
    if(productRemaining(name)<1){notify(`${name}: less than one unit remains.`);return;}
    if (index >= 0) set({ items: items.map((item, i) => (i === index ? { ...item, qty: num(item.qty) + 1 } : item)) });
    else set({ items: [...items, { product: name, cases: "", batch: "", lot: "", exp: "", mfg: "", company: text(product.brand), qty: 1, unit: text(product.unit) || "Piece", price: num(product.sellPrice), gst: num(product.gst) }] });
    finishProductAdd();
    notify(`${name} added · Qty 1`);
  };
  const patch = (index: number, changeTo: Partial<Item>) => set({ items: items.map((item, i) => (i === index ? { ...item, ...changeTo } : item)) });
  const removeProduct=(index:number)=>{
    const item=items[index];if(!item)return;
    if(historicalRow){if(canEditHistorical&&historicalDraft?.items[index]?.newProduct){setHistoricalDraft(d=>d?{...d,items:d.items.filter((_,i)=>i!==index)}:d);setHistoricalError("");notify("Added draft product removed");}else notify("Use Sale Return to remove an already saved product.");return;}
    set({items:items.filter((_,i)=>i!==index)});setFinderOpen(false);
    notify(`${item.product} removed from draft · Qty ${item.qty}`);
  };
  const changeQuantity=(index:number,quantity:number)=>{
    const item=items[index];if(!item)return;
    const maxProduct=productRemaining(item.product)+num(item.qty);
    const batch=saleBatches.find(b=>b.product===item.product&&b.batchNo===item.batch&&(!workingSale||text(b.unit)===item.unit));
    const maxBatch=batch?remainingSaleStock(batch.qty,item.product,items,originalLines,item.batch)+num(item.qty):maxProduct;
    const max=Math.min(maxProduct,maxBatch);
    if(quantity>max+1e-6){notify(`Only ${max} available for ${item.product}${item.batch?` · Batch ${item.batch}`:""}. Reduce quantity.`);return;}
    patch(index,{qty:Math.max(0,quantity)});
    notify(`${item.product} quantity updated to ${Math.max(0,quantity)}`);
  };
  const shownPrice = (item: Item) => round2(!gstEnabled || withTax ? num(item.price) : num(item.price) / (1 + num(item.gst) / 100));
  const typedPrice = (item: Item, value: number) => (!gstEnabled || withTax ? value : value * (1 + num(item.gst) / 100));

  const newBill = () => {
    const extra = blank();
    write([...bills, extra]);
    setActiveId(extra.id);
    setError("");
    setQuery("");
    notify("New bill draft opened");
  };
  const holdBill = () => { if(!bill.items.length){notify("Add at least one product before holding a bill.");return;} const extra = blank(); write([...bills.map((e)=>e.id===bill.id?{...e,held:true}:e), extra]); setActiveId(extra.id); setError(""); setQuery(""); setHeldOpen(false); notify("Bill held. Resume it from Held bills above."); };
  /** Closes a tab. The last tab is emptied instead, so one bill is always open. */
  const closeBill = (id: string) => {
    const rest = bills.filter((entry) => entry.id !== id);
    if (!rest.some(entry=>!entry.held)) {
      const fresh = blank();
      write([...rest, fresh]);
      setActiveId(fresh.id);
    } else {
      write(rest);
      if (id === bill.id) {
        const nearby=rest.slice(0,Math.max(0,bills.findIndex(entry=>entry.id===id))).reverse().find(entry=>!entry.held);
        setActiveId((nearby??rest.find(entry=>!entry.held)!).id);
      }
    }
    setError("");
    notify("Bill draft closed · No stock or dues changed");
  };
  const askClose = (entry: Bill, label: string) =>
    entry.items.length === 0
      ? closeBill(entry.id)
      : ui.confirm({ title: `Discard ${label}?`, body: `${entry.items.length} items typed on this bill will be lost. Nothing has been saved, so stock and dues are not affected.`, action: "Discard bill", danger: true, onConfirm: () => closeBill(entry.id) });

  const check = (): string => {
    if(historicalRow)return historicalEditing?(historicalQuote?.problem&&historicalQuote.problem!=="No bill details changed."?historicalQuote.problem:"Ready to edit · Changes are saved in bill history"):"Bill · view only";
    if (items.length === 0) return "Add at least one product to the bill.";
    if (bill.editingInvoiceId&&!editingRow) return "Original invoice is no longer available.";
    if(editingRow&&invoiceRateCorrections(editingRow).length)return "This bill has an immutable price correction history. Review corrections in Collect Payment before editing.";
    if(editingRow&&editingRow.status==="Cancelled")return "Cancelled invoices cannot be edited.";
    if(editingRow&&receiptLinksBill(store,editingRow))return "This bill has linked receipts. Reverse the relevant receipt before editing its financial details.";
    if(editingRow&&(num(editingRow.returnedAmount)>0||linkedReturns(store,editingRow).length>0))return "This invoice has linked returns. Open the original invoice and review its returns before making changes.";
    const masterProblem=saleMasterProblem(products,customers,bill.customer,items);if(masterProblem)return masterProblem;
    const postingIssue=workingSale?(party?.sourceImport!==true?"Select an existing farmer for this working account.":gInvoice?"Use the normal Sale Bill for this working account.":num(interestAmt)>0?"Record interest separately in Collect Payment.":""):saleFarmerPostingProblem(store,bill.customer,api.firmId||"main")||(editingRow?saleFarmerPostingProblem(store,editingRow.customer,api.firmId||"main"):null);
    if(postingIssue)return postingIssue;
    const valueProblem=saleLineValueProblem(items,num(bill.discountValue),bill.discountKind,gross);if(valueProblem)return valueProblem;
    const interestProblem=saleInterestProblem(bill.interestKind,Number(bill.interest??0));if(interestProblem)return interestProblem;
    if(tenderProblem)return tenderProblem;
    if(!editingRow&&gstEnabled&&!saleGstinValid(shop?.gstin))return "Shop GSTIN is missing or invalid. Turn off GST for a non-GST bill or complete Shop Profile.";
    const batchSafety=saleBatchSafetyProblem(saleBatches,items,originalLines,today);if(batchSafety)return batchSafety;
    if(editingRow&&total<num(editingRow.paid))return "The new total is less than the amount already paid. Record a refund or return first.";
    if(editingRow&&bill.customer!==text(editingRow.customer)&&(num(editingRow.paid)>0||(store.receipts??[]).some(r=>r.againstInvoice===editingRow.no)))return "This bill has payments. Keep the original farmer to preserve payment history.";
    if (!editingRow && parts.some(part => part.no.length > 16)) return "Invoice numbering series has reached its 16-character limit. Contact the shop administrator before saving.";
    if (items.some((item) => num(item.qty) <= 0)) return "Quantity must be more than zero on every line.";
    const noBatch = items.find((item) => !text(item.batch).trim());
    if (noBatch&&!workingSale) return `Batch no. is missing for ${noBatch.product}. Select or type the batch no. in its row.`;
    if (overStock.length && (api.store.settings ?? [])[0]?.stopNegativeStock !== false) return `Only ${num(find(overStock[0].product)?.stock)} of ${overStock[0].product} in stock. Reduce the quantity.`;
    if((api.store.settings??[])[0]?.stopNegativeStock!==false){const batchProblem=saleBatchStockProblem(saleBatches,items,originalLines);if(batchProblem)return batchProblem;}
    if (expiredLine) return `${expiredLine.product} has an expiry date in the past. Expired stock cannot be sold.`;
    if (aboveMrp.length) return `${aboveMrp[0].product} is priced above its MRP of ${money(find(aboveMrp[0].product)?.mrp)}. Selling above MRP is not allowed.`;
    if (balance > 0 && walkIn) return "Choose a named customer to leave a balance on credit.";
    if (gInvoice && walkIn) return "G-Invoice is shop to shop — select the buyer shop / dealer.";
    if (gInvoice && (bill.supplyType || "B2B") === "B2B" && !/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][0-9A-Z]{3}$/i.test((bill.buyerGstin || text(party?.gstin)).trim()))
      return "Enter the buyer shop GSTIN (15 characters) for a B2B G-Invoice.";
    if (restricted.length && !bill.restrictedOk) return "Tick the restricted product check before saving.";
    if (overLimit && !bill.creditOverride) return `${displayPartyName(bill.customer)} will cross the credit limit of ${money(party?.creditLimit)}. Tick the credit-limit override to save anyway.`;
    return "";
  };

  const save = (thenPrint: boolean) => {
    if(historicalRow)return;
    const problem = check();
    setError(problem);
    if (problem){notify(problem);return;}
    if (savingBill.current===bill.id) return;
    savingBill.current=bill.id;
    const rows: Row[] = parts.map((part) => ({
      ...(editingRow??{}),
      id: editingRow?.id??uid(),
      firmId:api.firmId||"main",
      no: part.no,
      date: bill.date,
      time: effectiveSaleBillTime(bill,todayIso(),istTime()),
      biller: (bill.biller ?? "").trim(),
      copies: bill.copies || "Original",
      interest: part.interest,
      interestIncluded: true,
      freight: part.freight,
      roundOffOn: bill.roundOffOn !== false,
      customer: bill.customer,
      billTo: text(bill.billTo).trim(),
      phone: text(bill.phone).trim(),
      saleType: bill.saleType,
      placeOfSupply: bill.place,
      payMode: part.paid === 0 && part.total > 0 ? "Credit" : part.payments ? `Split (Cash ${money(part.payments.cash)} + UPI ${money(part.payments.upi)}${part.credit > 0 ? ` + Credit ${money(part.credit)}` : ""})` : bill.payMode,
      payments: part.payments,
      previousBalance: editingRow ? num(editingRow.previousBalance) : part.previousBalance,
      lines: part.items.map((item) => toLine(item, gstEnabled)),
      gstEnabled,
      discount: part.discount,
      paid: part.paid+part.advanceApplied,
      cashAtBilling:part.paid, advanceApplied:part.advanceApplied, accountingVersion:1,
      status: part.credit===0 ? "Paid" : part.paid+part.advanceApplied===0 ? "Credit" : "Partial",
      // Invoices saved from one bill share this id, so they can be traced back together.
      billGroup: editingRow?.billGroup??bill.id,
      billType: part.category,
      ...(gInvoice ? {
        billKind: "g-invoice",
        buyerGstin: (bill.buyerGstin || text(party?.gstin)).trim().toUpperCase(),
        sellerGstin: text(shop?.gstin).trim().toUpperCase(),
        buyerAddress: (bill.buyerAddress ?? "").trim(), buyerPin: (bill.buyerPin ?? "").trim(),
        supplyType: bill.supplyType || "B2B", reverseCharge: Boolean(bill.reverseCharge),
        poNo: (bill.poNo ?? "").trim(), transporter: (bill.transporter ?? "").trim(),
        transporterId: (bill.transporterId ?? "").trim(), vehicleNo: (bill.vehicleNo ?? "").trim().toUpperCase(),
        distanceKm: bill.distanceKm === "" || bill.distanceKm == null ? "" : num(bill.distanceKm),
        ewayBillNo: (bill.ewayBillNo ?? "").trim(), shipTo: (bill.shipTo ?? "").trim(),
        eInvoiceStatus: "Draft",
      } : {}),
      notes: (bill.description ?? "").trim(),
      billImage: bill.imageData||"", billImageName: bill.imageName||"",
    }));
    if(workingSale){
      const req:HistoricalWorkingSaleRequest={id:bill.id,customerId:party!.id,firmId:api.firmId||"main",sourceFirm:selectedWorkingSource,rows};
      const plan=planHistoricalWorkingSale(store,req);
      if(plan.problem){savingBill.current="";setError(plan.problem);notify(plan.problem);return;}
      setWorkingSalePending({id:bill.id,ids:rows.map(r=>r.id),print:thenPrint,customer:bill.customer,total});
      api.create("historical-working-sale",{...req});
      return;
    }
    if(editingRow&&(num(editingRow.advanceApplied)>0||num(editingRow.settlementDiscount)+num(editingRow.settlementWriteOff)>0)&&(text(editingRow.customer)!==bill.customer||totalsOf(editingRow).total!==total)){notify("Bill has applied advance or settlement adjustments. Reverse the relevant transaction before changing amounts or farmer.");return;}
    if(editingRow){const updated={...rows[0],id:editingRow.id,no:editingRow.no,paid:num(editingRow.paid),cashAtBilling:editingRow.cashAtBilling,advanceApplied:editingRow.advanceApplied,settlementDiscount:editingRow.settlementDiscount,settlementWriteOff:editingRow.settlementWriteOff,payMode:editingRow.payMode,payments:editingRow.payments,previousBalance:sameEditedFarmer?editingRow.previousBalance:priorAccount,status:total<=num(editingRow.paid)?"Paid":num(editingRow.paid)>0?"Partial":"Credit"};api.update("sales-invoices",updated,"Invoice edited");rows[0]=updated;}else rows.forEach((row) => api.create("sales-invoices", row));
    if (gInvoice && !editingRow) {
      // Linked e-Invoice record(s) for the GST portal JSON / IRN, same bill.
      const existing = [...(store["e-invoices"] ?? [])];
      rows.forEach((row) => {
        const no = nextNumber(existing, "no", "EI");
        existing.push({ id: no, no });
        api.create("e-invoices", {
          id: uid(), no, invoiceNo: row.no, date: bill.date, customer: bill.customer,
          buyerGstin: row.buyerGstin, sellerGstin: row.sellerGstin,
          supplyType: row.supplyType, placeOfSupply: bill.place, reverseCharge: row.reverseCharge,
          transporter: row.transporter, transporterId: row.transporterId, vehicleNo: row.vehicleNo,
          distanceKm: row.distanceKm, ewayBillNo: row.ewayBillNo,
          lines: row.lines, discount: row.discount, freight: 0, paid: row.paid,
          status: "Draft", notes: row.notes,
        });
      });
    }
    // The saved bill leaves its tab. With other bills open you land on the next one.
    const rest = bills.filter((entry) => entry.id !== bill.id);
    const next = rest.some(entry=>!entry.held) ? rest : [...rest, blank()];
    write(next);
    setActiveId(next.find(entry=>!entry.held)!.id);
    const lowAfter=draftLowStock.map(prod=>prod.name);
    notify(
      rows.length === 1
        ? `${gInvoice ? "G-Invoice" : "Bill"} saved successfully · ${text(rows[0].no)} · ${displayPartyName(bill.customer)} · ${money(total)}${balance > 0 ? ` · Balance ${money(balance)}` : " · Paid"}`
        : `${rows.length} bills saved successfully · ${rows.map((row) => text(row.no)).join(" + ")} · ${displayPartyName(bill.customer)} · ${money(total)}${balance > 0 ? ` · Balance ${money(balance)}` : " · Paid"}`);
    if(!editingRow&&bill.date!==today)notify(`Bill saved for ${date(bill.date)} · excluded from today’s sales`);
    if(lowAfter.length)notify(`Low stock: ${lowAfter.join(", ")}`);
    if (editingRow) returnToInvoices();
    if (thenPrint) {
      const docs = rows.map((row) => buildDoc("sales-invoices", row, store)).filter((doc): doc is PrintDoc => Boolean(doc));
      if (docs.length) ui.print(docs);
    }
  };
  keys.current = { save, newBill };


  const tabTotal = (entry: Bill) => {
    if(!entry.items.length)return 0;
    const g=grossOf(entry.items);
    const d=Math.min(g,entry.discountKind==="%"?g*Math.min(100,num(entry.discountValue))/100:num(entry.discountValue));
    const interest=saleInterestAmount(g-d,entry.interestKind,Number(entry.interest??0));
    const grouped=categoryInvoiceGroups(entry.items,item=>kindOf(item.product),separateCounterSaleInvoices(entry.billKind==="g-invoice",shop?.splitInvoices),!!entry.editingInvoiceId).groups;
    const weights=grouped.map(group=>grossOf(group.items));
    const discounts=allocateCategoryAmount(d,weights), interests=allocateCategoryAmount(interest,weights), freight=allocateCategoryAmount(Math.max(0,num(entry.freight)),weights);
    return round2(weights.reduce((sum,value,index)=>{const raw=Math.max(0,value-discounts[index]+interests[index]+freight[index]);return sum+(entry.roundOffOn===false?round2(raw):Math.round(raw+1e-6));},0));
  };

  const extra = gInvoice ? (bill.extraCols??{}) : historicalRow?normalizedSaleGridFields(historicalGridFields):normalizedSaleGridFields(bill.extraCols);
  const changeGridFields=(next:SaleGridFields)=>{
    const normalized=gInvoice?next:normalizedSaleGridFields(next);
    if(!gInvoice){try{window.localStorage.setItem(historicalRow?historicalGridPreferenceKey:gridPreferenceKey,JSON.stringify(normalized))}catch{/* storage disabled */}}
    if(historicalRow){setHistoricalGridFields(normalized);return;}
    set({extraCols:normalized});
  };
  const changeGridField=(key:SaleGridKey,value:boolean)=>{changeGridFields({...extra,[key]:value});notify(`${SALE_GRID_FIELDS.find(([k])=>k===key)?.[1]??key} column ${value?"shown":"hidden"}`);};
  const showBatchColumn=gInvoice||extra.batch!==false||items.some(item=>!text(item.batch).trim());
  const showBrandColumn=!gInvoice&&extra.brand!==false;
  const showPackColumn=!gInvoice&&extra.packSize!==false;
  const showDiscountColumn=gInvoice?Boolean(extra.discount):extra.discount!==false;
  const gridFields=gInvoice?SALE_GRID_FIELDS.filter(([key])=>key!=="batch"):SALE_GRID_FIELDS;
  const gridFieldCount=gridFields.filter(([key])=>key==="batch"?showBatchColumn:Boolean(extra[key])).length;
  const selectMode = (mode: string) => {
    if(editingRow){notify("Existing payments are preserved. Use Collect Payment for additional receipts.");return;}
    const previous=splitPay?"Split":bill.payMode;if(mode===previous)return;
    if(mode==="Split")set({payMode:"Cash",payCash:0,payUpi:0,received:null});
    else set({payMode:mode,payCash:null,payUpi:null,received:mode==="Credit"?0:null});
    notify(`Payment type changed to ${mode}`);
  };
  const currentMode = splitPay ? "Split" : bill.payMode;
  const modes = [["Cash","At counter"],["UPI",""],["Credit","Udhar Khata"],["Split","Cash + UPI"]] as const;
  const modeIcon = (mode: string) => mode === "Cash" ? <Banknote size={17}/> : mode === "UPI" ? <img className="ag-muse-upi" src={upiLogo} alt=""/> : mode === "Credit" ? <BookOpen size={17} className="ag-muse-credit-symbol"/> : <Layers size={17}/>;
  const extraPaymentModes=PAY_MODES.filter(mode=>!modes.some(([known])=>known===mode));
  const isOtherMode=extraPaymentModes.includes(currentMode);
  const renderPaymentModes=(compact:boolean)=>modes.map(([mode,sub])=>{
    const selected=currentMode===mode;
    return <button key={mode} type="button" aria-pressed={selected} disabled={!!editingRow} className={`ag-payment-choice ag-payment-${mode.toLowerCase()} ${selected?"ag-on":""}`} title={sub?`${mode} · ${sub}`:mode} onClick={()=>selectMode(mode)}><span className="ag-pay-choice-icon">{modeIcon(mode)}</span><span className="ag-pay-choice-text"><b>{mode}</b>{sub&&<small>{compact?(mode==="Split"?"Mixed payment":mode==="Credit"?"Khata / due":"At counter"):sub}</small>}</span><span className="ag-pay-choice-check" aria-hidden="true">{selected?"✓":""}</span></button>;
  });
  const seriesChips = ["F","P","S"].map(letter=>{
    const part=parts.find(p=>p.series.split("-").at(-1)===letter);
    const full=part?.no??nextCounterInvoiceNumber(numberSource,seasonSeries,letter);
    return {letter,short:full.split("-").slice(-2).join("-"),full,active:!!part,amount:part?.total};
  });
  const seriesCaption=historicalRow?(historicalEditing?"Edit mode":"View only"):editingRow?"Edit mode":present.length===1?`${SERIES[present[0]]} · ${present[0]} series`:present.length>1?`${present.map(k=>SERIES[k]).join(" / ")} · ${parts.length} invoices`:"Select product";
  const seasonOptions=counterSeasonOptions(bill.date,bill.seasonSeries).map(option=>{
    const auto=option.value==="auto", kind=auto?"auto":option.value.startsWith("RAB")?"rabi":option.value.startsWith("KHA")?"kharif":"summer";
    const SeasonIcon=kind==="auto"?CalendarClock:kind==="rabi"?Wheat:kind==="kharif"?CloudRain:Sun;
    return {value:option.value,label:auto?"Automatic":option.value,description:auto?`By bill date · ${effectiveCounterSeason(bill.date)}`:option.label,icon:<span className={`ag-sale-season-icon ag-season-${kind}`}><SeasonIcon size={19}/></span>};
  });
  const farmerPhone=billingWhatsAppNumber(bill.phone||party?.phone);
  const creditInfo=farmerCreditProfile(walkIn||!party?undefined:{...party,balance:priorAccount},balance);
  const farmArea=!walkIn&&num(party?.landAcres)>0?`${num(party?.landAcres).toLocaleString("en-IN",{maximumFractionDigits:2})} ${text(party?.landUnit)||"acres"}`:"";

  const totalQty = items.reduce((sum, i) => sum + num(i.qty), 0);
  const attachImage=(file?:File)=>{
    if(!file)return;
    if(!/^image\/(png|jpeg|webp|gif)$/.test(file.type)||file.size>2*1024*1024){notify("Choose a PNG, JPEG, WebP or GIF image under 2 MB.");return;}
    const id=bill.id, reqId=historicalDraft?.id, token=Symbol();attachmentRequests.current.set(id,token);
    const current=()=>mounted.current&&attachmentRequests.current.get(id)===token;
    const fail=(message:string)=>{if(current()){attachmentRequests.current.delete(id);notify(message);}};
    const reader=new FileReader();
    reader.onload=()=>{
      if(!current()||typeof reader.result!=="string")return;
      const img=new Image();
      img.onload=()=>{
        if(!current())return;
        const scale=Math.min(1,1100/Math.max(img.width,img.height));
        const canvas=document.createElement("canvas");canvas.width=Math.max(1,Math.round(img.width*scale));canvas.height=Math.max(1,Math.round(img.height*scale));
        const ctx=canvas.getContext("2d");if(!ctx){fail("Unable to prepare the attachment");return;}
        ctx.fillStyle="#fff";ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(img,0,0,canvas.width,canvas.height);
        const imageData=canvas.toDataURL("image/jpeg",.78);
        if(historicalRow){if(canEditHistorical){setHistoricalDraft(d=>d&&d.id===reqId?{...d,billImageName:file.name,billImage:imageData}:d);setHistoricalError("");notify("Bill image attached");}attachmentRequests.current.delete(id);return;}
        const next=patchSaleDraftAttachment(latestBills.current,id,{imageName:file.name,imageData});
        attachmentRequests.current.delete(id);
        if(next){write(next);notify("Bill image attached");}
      };
      img.onerror=()=>fail("Unable to decode the image");img.src=reader.result;
    };
    reader.onerror=()=>fail("Unable to read the image");reader.readAsDataURL(file);
  };
  const removeBillAttachment=()=>{
    attachmentRequests.current.delete(bill.id);
    set({imageName:"",imageData:""});notify("Bill image removed");
  };
  const weightKg = items.reduce((sum,i)=>{const pack=text(find(i.product)?.packSize).match(/([\d.]+)\s*(kg|g)\b/i);return sum+(pack?num(pack[1])*num(i.qty)*(pack[2].toLowerCase()==="g"?.001:1):0)},0);
  const globalNeedle=globalQuery.trim().toLowerCase();
  const searchInvoices=historicalRow&&imported?invoices.filter(r=>text(r.sourceFirm)===destinationSource):historicalRow&&destinationFirm!==(api.firmId||"main")?(allStore["sales-invoices"]??[]).filter(r=>(text(r.firmId)||"main")===destinationFirm):invoices;
  const {products:globalProducts,farmers:globalFarmers,invoices:globalInvoices}=saleGlobalSearch(globalNeedle,products,customers,searchInvoices,saleBatches);
  const gridExtras = !showBrandColumn || !showPackColumn || !showBatchColumn || !showDiscountColumn || ["cases","lot","expiry","mfg","unit","tax","category","code","description","hsn","stock","purchaseRate"].some(key => Boolean(extra[key as keyof typeof extra]));
  const blankCells = (number: number) => <><td className="ag-bl-no">{number}</td>{!gInvoice && !gridExtras ? <><td><button className="ag-muse-empty-input" type="button" onClick={()=>{setFinderOpen(true);searchRef.current?.focus()}}>Search item…</button></td><td><input placeholder="Company" disabled/></td><td>—</td><td><input placeholder="Batch" disabled/></td><td><span className="ag-muse-empty-qty">− &nbsp; 0 &nbsp; +</span></td><td><input value="0" disabled readOnly/></td><td><input value="0" disabled readOnly/></td><td></td></> : <td colSpan={20} className="ag-bl-empty"><button type="button" className="ag-muse-empty-input" onClick={()=>{setFinderOpen(true);searchRef.current?.focus()}}>Search item…</button></td>}</>;
  const seasonPrefix = parts.map((part) => part.no).join(", ") || "F/P/S by category";
  const shopTitle=imported?destinationSource:(text(shop?.shopName||shop?.name)||text((store.firms??[]).find(f=>f.id===api.firmId)?.shopName)||"Your shop").toUpperCase();
  // Select the billing firm without moving any existing draft or invoice.
  const billingFirmId=api.firmId||"main";
  const allFirmProfiles=(api.allFirmsStore??store).shop??[];
  const billingFirms=[{id:"main",shopName:"Main firm"},...(store.firms??[])].map((f,index)=>{
    const profile=allFirmProfiles.find(r=>(text(r.firmId)||"main")===f.id);
    const logo=profile?text(profile.logo):text((f as Row).logo);
    return {value:f.id,label:text(profile?.shopName||profile?.name)||text(f.shopName)||"Unnamed firm",
      logo,location:[text(profile?.town),text(profile?.state)].filter(Boolean).join(" · "),
      description:[f.id===billingFirmId?"Currently billing here":"Switch billing firm",text(profile?.town),text(profile?.state)].filter(Boolean).join(" · "),icon:<span className={`ag-billing-firm-icon ag-billing-firm-tone-${index%4}`}><Building2 size={16}/>{logo&&<img src={logo} alt="" onError={e=>{e.currentTarget.style.visibility="hidden"}}/>}</span>};
  });
  const selectedSourceLabel=workingSale?selectedWorkingSource:destinationSource;
  const sourceProfiles=allFirmProfiles.filter(p=>[text(p.sourceFirm),text(p.shopName||p.name)].some(name=>name.trim().toLowerCase()===selectedSourceLabel.trim().toLowerCase()));
  const exactSourceProfile=sourceProfiles.length===1?sourceProfiles[0]:undefined;
  const currentBillingFirm=workingSale||imported?{value:selectedSourceLabel,label:selectedSourceLabel||"Select billing firm",location:[text(exactSourceProfile?.town),text(exactSourceProfile?.state)].filter(Boolean).join(" · "),logo:text(exactSourceProfile?.logo)}:billingFirms.find(f=>f.value===(historicalRow?destinationFirm:billingFirmId));
  const switchBillingFirm=(id:string)=>{
    if(historicalRow){if(!canEditHistorical)return;if(imported){if(!workingSources.includes(id)||id===destinationSource)return;setHistoricalDraft(d=>d?{...d,targetSourceFirm:id}:d);}else{if(!billingFirms.some(f=>f.value===id)||id===destinationFirm)return;setHistoricalDraft(d=>d?{...d,targetFirmId:id,targetCustomerId:undefined}:d);}setBatchPick(null);setFinderOpen(false);setQuery("");setHistoricalError("");notify("Billing firm changed in this draft. Review the farmer and products before saving.");return;}
    if(workingSale){if(!workingSources.includes(id)||id===selectedWorkingSource)return;if(bill.items.length){const fresh={...blank(bill.customer),historicalSourceFirm:id};write([...bills,fresh]);setActiveId(fresh.id);notify("New bill opened for "+id);}else set({historicalSourceFirm:id});return;}
    if(id==="manage-firms"){go("customers");return;}
    if(id==="add-firm"){setAddFirmOpen(true);return;}
    const target=billingFirms.find(f=>f.value===id);
    if(!target||id===billingFirmId)return;
    if(editingRow){ui.confirm({title:`Change billing firm to ${target.label}?`,body:"The current unsaved draft is kept. Firm changes are saved separately with an audit reason, then products can be edited.",action:"Change firm",onConfirm:()=>go("new-sale",false,{...prefill,editInvoiceId:editingRow.id,identityEdit:true,targetFirmId:id})});return;}
    const switchFirm=()=>{
      if(!api.selectFirm){notify("Unable to switch firm. Please reopen the sale screen.");return;}
      // Clear all old source invoice/customer prefill before the firm remount.
      api.selectFirm(id);go("new-sale");
      notify(`Switched to ${target.label} · Previous firm's drafts retained`);
    };
    if(bills.some(b=>b.items.length>0||b.editingInvoiceId)){
      ui.confirm({title:`Switch to ${target.label}?`,body:"Current firm's open and held drafts stay with that firm. The selected firm's separate products, farmers and invoices will load.",action:"Switch firm",onConfirm:switchFirm});
    }else switchFirm();
  };
  const addBillingFirm=(profile:Record<string,string>)=>{
    const id=uid();
    if(!api.selectFirm){notify("Unable to add firm. Please reopen the sale screen.");return;}
    api.create("firms",{...profile,id});
    setAddFirmOpen(false);api.selectFirm(id);go("new-sale");
    notify(`${text(profile.shopName)} firm added successfully · Shop profile saved`);
  };
  const shareText = [
    `*${shopTitle}*`,`Namaste ${displayPartyName(bill.customer)},`,`Bill: *${seasonPrefix}* · ${date(bill.date)} · ${billTimeValue} IST`,
    ...items.map((item,index)=>{const line=draftSaleLineAmounts({...item,qty:num(item.qty),price:num(item.price)});return `${index+1}. ${item.product}${item.batch?` (${item.batch})`:""} × ${num(item.qty)} = ${money(line.net)}${line.percent>0?` (${line.percent}% discount on ${money(line.gross)})`:""}`;}),
    ...(billDiscount>0?[`Bill discount: −${money(round2(billDiscount))}`]:[]),
    ...(freightAmt>0?[`Delivery: ${money(round2(freightAmt))}`]:[]),
    ...(interestAmt>0?[`Interest: ${money(round2(interestAmt))}`]:[]),
    ...(roundOff!==0?[`Round off: ${roundOff>0?"+":"−"}${money(Math.abs(roundOff))}`]:[]),
    `Current bill: *${money(total)}*`,`Previous due: ${money(priorAccount)}`,`Paid now: ${money(paid)}`,`Current balance: ${money(balance)}`,`${accountAfter<0?"Advance credit":"Total due"}: *${money(Math.abs(accountAfter))}*`,"Thank you 🙏"
  ].filter(Boolean).join("\n");

  const productSearch = (<label className="ag-search" data-historical-tools={imported&&!historicalLocked?true:undefined}>
            <Search size={17} />
            <input
              ref={searchRef}
              value={query}
              placeholder={gInvoice?"Add an item: type a name, brand, HSN, or scan a barcode":"Search product or scan barcode..."}
              aria-label="Search products to add"
              onFocus={() => setFinderOpen(true)}
              onChange={(event) => {
                setQuery(event.target.value);
                setFinderOpen(true);
              }}
              onKeyDown={(event) => {
                // Enter adds the first match, which is also what a barcode scanner sends.
                if (event.key === "Enter" && shown[0] && (imported||num(shown[0].stock) > 0)) {
                  add(text(shown[0].name));
                  event.preventDefault();
                }
                if (event.key === "Escape") setFinderOpen(false);
              }}
            />
            {gInvoice?<kbd>F2</kbd>:<ScanBarcode size={18} className="ag-muse-scan-symbol"/>}
          </label>);

  if (adding) return <NewFarmerEntry api={api} go={go} notify={notify} ui={ui} firmId={api.firmId||"main"} shopName={text(shop?.shopName)||text((store.firms??[]).find(f=>f.id===api.firmId)?.shopName)||"Your firm"} onBack={() => setAdding(false)} onSaved={(row) => { setAdding(false); set({ customer: text(row.name), phone: text(row.phone), billTo: "" }); }} />;
  const accountLedger = <>
<div className="ag-muse-ledger">{[[priorAccount<0?(workingSale?"ALL-FIRM ADVANCE":"PREVIOUS ADVANCE"):(workingSale?"ALL-FIRM PREVIOUS":"PREVIOUS BALANCE"),Math.abs(priorAccount)],["CURRENT BILL",total],["RECEIVED NOW",paid],[accountAfter<0?"ACCOUNT CREDIT":workingSale?"ALL-FIRM ACCOUNT DUE":"TOTAL ACCOUNT DUE",Math.abs(accountAfter)]].map(([label,amount])=><div key={String(label)}><small>{label}</small><FitAmount value={Number(amount)}/></div>)}</div><p className="ag-muse-ledger-note">{advanceApplied>0?`✓ ${money(advanceApplied)} ${workingSale?"selected firm credit":"existing advance"} applied · ${money(balance)} bill due.`:historicalRow?"Recorded bill balance · no new posting.":balance>0?"✓ Balance will be added to the farmer’s khata when saved.":"✓ Payment totals update as you enter the amounts."}</p>
  </>;
  const notesPanel = <section className="ag-muse-notes"><h2><span className="ag-muse-icon amber"><NotebookText size={16}/></span> {accountCheckout?"Notes / Remarks":"NOTES / REMARKS"} <small>Optional</small></h2><textarea maxLength={200} aria-label="Notes or remarks" data-historical-edit={canEditHistorical?true:undefined} value={bill.description??""} placeholder="Add note for farmer (optional)..." onChange={e=>set({description:e.target.value})}/><div className="ag-muse-notechips">{["Delivery tomorrow","Balance next visit","Spray advice given"].map(note=><button type="button" key={note} onClick={()=>set({description:[bill.description,note].filter(Boolean).join("\n").slice(0,200)})}>+ {note}</button>)}</div><small>{(bill.description??"").length}/200</small></section>;
  const paymentPanel = <section className="ag-muse-payment"><h2><span className="ag-muse-icon green"><Banknote size={17}/></span> {accountCheckout?"Payment Method":"Payment & Discount"} <small>{currentMode}</small></h2><div className="ag-muse-payment-cards" role="group" aria-label="Payment and discount method">{renderPaymentModes(false)}</div>{isOtherMode&&<div className="ag-pay-other-selected"><CreditCard size={15}/> <b>{currentMode}</b><small>Selected payment method</small></div>}{editingRow&&<p className="ag-pay-lock-note">Existing payment is preserved. Use Collect Payment for further receipts.</p>}{splitPay && <div className="ag-pay-split-panel"><div className="ag-pay-split-title"><Layers size={17}/><b>Split this payment</b><small>Cash + UPI + Credit</small></div><div className="ag-muse-split"><label><Banknote size={14}/> Cash (₹)<input aria-label="Split cash amount" type="number" min="0" disabled={!!editingRow} value={bill.payCash??0} onChange={e=>set({payCash:Math.max(0,num(e.target.value))})}/></label><label><CreditCard size={14}/> UPI (₹)<input aria-label="Split UPI amount" type="number" min="0" disabled={!!editingRow} value={bill.payUpi??0} onChange={e=>set({payUpi:Math.max(0,num(e.target.value))})}/></label></div><div className="ag-pay-split-total"><span>Paid now <b>{money(paid)}</b></span><span>Credit balance <b>{money(balance)}</b></span></div>{tenderProblem?<small className="ag-pay-change">{tenderProblem}</small>:change>0&&<small className="ag-pay-change">Return cash change {money(change)}</small>}</div>}<div className="ag-muse-received"><label>AMOUNT RECEIVED (₹) {!editingRow && !splitPay && currentMode!=="Credit" && <span className="ag-sale-required" aria-hidden="true">*</span>}<input type="number" min="0" disabled={!!editingRow||splitPay||currentMode==="Credit"} value={editingRow?tendered:splitPay?tendered:currentMode==="Credit"?0:bill.received??defaultTender} onChange={e=>set({received:Math.max(0,num(e.target.value))})}/></label><label className={balance>0?"ag-pay-has-due":"ag-pay-cleared"}>BALANCE DUE (₹)<input aria-label="Balance due" readOnly value={balance}/></label></div>{accountCheckout ? <> <div className="ag-classic-quick"><label>QUICK AMOUNT</label><div className="ag-muse-quick"><button type="button" disabled={!!editingRow||splitPay||currentMode==="Credit"} onClick={()=>set({received:null})}>Exact</button>{[["Half",total/2],["₹500",500],["₹1,000",1000],["₹2,000",2000]].map(([label,amount])=><button type="button" key={String(label)} disabled={!!editingRow||splitPay||currentMode==="Credit"} onClick={()=>set({received:Number(amount)})}>{label}</button>)}</div></div><div className="ag-muse-exact ag-classic-payment-status"><small className={balance>0?"ag-pay-due-badge":change>0?"ag-pay-change-badge":"ag-pay-ok-badge"}>{tenderProblem?"Check payment amount":balance>0?`${money(balance)} due`:change>0?`Return ${money(change)}`:total>0?"Paid in full":"Add items"}</small><small className="ag-classic-payment-hint">{balance>0?"Balance saves to farmer khata.":"Payment totals update automatically."}</small></div> </> : <><div className="ag-muse-exact"><button type="button" disabled={!!editingRow||splitPay||currentMode==="Credit"} onClick={()=>set({received:null})}>Exact</button><small className={balance>0?"ag-pay-due-badge":change>0?"ag-pay-change-badge":"ag-pay-ok-badge"}>{tenderProblem?"Check payment amount":balance>0?`${money(balance)} due`:change>0?`Return ${money(change)}`:total>0?"Paid in full":"Add items"}</small></div><div className="ag-muse-quick"><small>QUICK:</small>{[["Half",total/2],["₹500",500],["₹1,000",1000],["₹2,000",2000]].map(([label,amount])=><button type="button" key={String(label)} disabled={!!editingRow||splitPay||currentMode==="Credit"} onClick={()=>set({received:Number(amount)})}>{label}</button>)}</div></>}{!accountCheckout && accountLedger}{restricted.length>0 && <label className="ag-notice ag-notice-bad"><input type="checkbox" checked={bill.restrictedOk} onChange={e=>set({restrictedOk:e.target.checked})}/> I checked the buyer is allowed to buy {restricted.map(i=>i.product).join(", ")}.</label>}{overLimit && <label className="ag-notice ag-notice-warn"><input type="checkbox" checked={Boolean(bill.creditOverride)} onChange={e=>set({creditOverride:e.target.checked})}/> Owner approved credit-limit override.</label>}</section>;
  const summaryPanel = <section className="ag-muse-summary"><h2><span className="ag-muse-icon purple"><NotebookText size={17}/></span> Bill Summary <small>{items.length} items</small></h2><dl><div><dt>Sub Total</dt><dd>{money(gross)}</dd></div><div className="ag-sale-summary-discount"><dt>Discount</dt><dd><input aria-label="Bill discount" type="number" min="0" placeholder="0" value={bill.discountValue||""} onChange={e=>set({discountValue:Math.max(0,num(e.target.value))})}/><MuseSelect label="Discount type" value={bill.discountKind} options={[{value:"₹",label:"₹"},{value:"%",label:"%"}]} compact onChange={v=>set({discountKind:v as Bill["discountKind"]})}/></dd></div><div className="ag-sale-summary-freight"><dt>Transport / Delivery</dt><dd><input aria-label="Transport / delivery charge" type="number" min="0" step=".01" value={bill.freight||""} placeholder="0" onChange={e=>set({freight:Math.max(0,num(e.target.value))})}/></dd></div><div><dt>Taxable Amount</dt><dd>{money(round2(subtotal))}</dd></div>{historicalRow&&num(historicalRow.returnedAmount)>0&&<><div><dt>Returned items / credit</dt><dd>{money(historicalRow.returnedAmount)}</dd></div><div><dt>Net bill after returns</dt><dd>{money(ledgerBill(historicalRow).billed)}</dd></div><div><dt>Paid / settled</dt><dd>{money(paid)}</dd></div><div><dt>Pending after returns</dt><dd>{money(balance)}</dd></div></>}<div><dt>GST {withTax?"(Included)":""} <button type="button" className="ag-bl-gst-small" aria-pressed={gstEnabled} onClick={()=>set({gstEnabled:!gstEnabled,gstManuallySelected:true,...(gstEnabled?{priceMode:"with" as const}:{})})}>GST {gstEnabled?"ON":"OFF"}</button></dt><dd>{money(round2(gst))}</dd></div>{interestAmt!==0 && <div><dt>Interest</dt><dd>{money(interestAmt)}</dd></div>}{roundOff!==0 && <div><dt>Round Off</dt><dd>{money(roundOff)}</dd></div>}</dl><div className="ag-muse-grand"><span><b>Grand Total</b><small>{items.length} items · {gstEnabled?"incl. GST":"no GST"}</small></span><span className="ag-sale-grand-money"><FitAmount as="strong" value={total}/></span></div><div className="ag-muse-words"><small>AMOUNT IN WORDS</small><b>{inWords(total)}</b></div><div className="ag-muse-save">{!editingRow&&bill.date!==today&&items.length>0&&<p className="ag-sale-save-validation ag-sale-date-warning"><CalendarDays size={15}/><span>Bill date {date(bill.date)}. It won’t count in today’s sales.</span><button type="button" onClick={()=>set({date:today,time:istTime()})}>Use today</button></p>}{overLimit&&<label className="ag-sale-save-validation ag-sale-credit-override"><input type="checkbox" aria-label="Approve credit limit override" checked={Boolean(bill.creditOverride)} onChange={e=>set({creditOverride:e.target.checked})}/><span>Owner approved — save over the credit limit.</span></label>}{check()&&<p id="sale-save-validation" className="ag-sale-save-validation" role="status"><span>!</span>{check()}</p>}<button className="ag-btn ag-btn-primary" type="button" aria-describedby={check()?"sale-save-validation":undefined} data-historical-edit={canEditHistorical?true:undefined} onClick={()=>historicalRow?saveHistorical():save(true)}><Save size={17}/> {historicalRow?"Save changes":editingRow?"Update Bill":parts.length>1?`Save ${parts.length} Bills`:"Save Bill"} <small>(Ctrl+S) · Preview</small></button><div><button className="ag-btn ag-btn-outline" type="button" aria-describedby={check()?"sale-save-validation":undefined} onClick={()=>save(false)}><Save size={17}/> Save only</button><button className="ag-btn ag-btn-outline" onClick={()=>askClose(bill,"bill")}><Trash2 size={17}/> Clear</button></div></div></section>;
  return (<>
    {historicalRow&&<style>{".ag-historical-inline input[data-historical-edit],.ag-historical-inline textarea[data-historical-edit]{border-color:#b9d7d1;background:#fff;outline:none;} .ag-historical-inline input[data-historical-edit]:focus,.ag-historical-inline textarea[data-historical-edit]:focus{outline:2px solid #0d9488;outline-offset:1px;} .ag-historical-inline [inert]{cursor:default;} .ag-historical-inline .ag-bl-scroll{scroll-behavior:auto!important;overscroll-behavior-x:contain;overscroll-behavior-y:auto;} "}</style>}
    {historicalRow&&<div className="ag-muse-edit-banner ag-history-edit-header"><span className="ag-muse-icon blue"><NotebookText size={17}/></span><div><b><span className="ag-history-edit-badge">{historicalEditing?"EDITING":"VIEW"}</span> Sale Bill · {text(historicalRow.no)}</b><small>{historicalEditing?"Update bill details. Save with a reason.":imported?"Imported bill":"Posted invoice"}</small></div><span className="ag-grow"/><button type="button" className="ag-btn ag-btn-outline" onClick={()=>{setDetailsOpen(true);requestAnimationFrame(()=>document.querySelector(".ag-sale-advanced")?.scrollIntoView({block:"nearest",behavior:"smooth"}));}}>Bill details</button>{historicalEditing?<><button type="button" className="ag-btn ag-btn-outline" disabled={historicalPending} onClick={stopHistoricalEditing}>Cancel edit</button><button type="button" className="ag-btn ag-btn-primary" disabled={historicalPending} onClick={saveHistorical}><Save size={16}/> {historicalPending?"Saving…":"Save changes"}</button></>:<button type="button" className="ag-btn ag-btn-primary" disabled={historicalRow.status==="Cancelled"} onClick={startHistoricalEditing}>Edit Bill</button>}<button className="ag-btn ag-btn-outline ag-invoice-edit-back" type="button" onClick={returnToInvoices}>Back to Sales Invoices</button><button type="button" className="ag-btn ag-btn-primary" onClick={()=>(()=>{const doc=imported?historicalInvoiceDoc(historicalRow,store):buildDoc("sales-invoices",historicalRow,store);if(doc)ui.print(doc);})()}><Printer size={16}/> Print</button></div>}

    <div ref={historicalBody} onClickCapture={e=>{if(historicalRow&&e.target instanceof Element&&historicalBody.current?.contains(e.target)&&!e.target.closest("[data-historical-nav]")&&(!canEditHistorical||!e.target.closest("[data-historical-edit],[data-historical-tools]"))){e.preventDefault();e.stopPropagation();}}} inert={false} className={`ag-sb ag-bl ${historicalEditing?"ag-historical-inline":""} ${imported||workingSale?"ag-imported-workspace":""} ag-bl-theme-${activeSaleTheme} ag-bl-kisan ${gInvoice ? "" : "ag-muse-sale"}`}>
      {/* ---------- Open bills ---------- */}
      <div className="ag-bl-tabs" role="tablist" aria-label="Open bills">
        {(imported||workingSale)&&<button type="button" className={`ag-sale-back-link${historicalRow?" ag-invoice-edit-back":""}`} data-historical-nav aria-label="Back to sales invoices" onClick={returnToInvoices}>‹ Back</button>}
        <div className={gInvoice?"ag-bl-top-legacy":"ag-muse-tab-left"}>
        {bills.filter(entry => gInvoice || !entry.held).map((entry, index) => (
          <div key={entry.id} className={`ag-bl-tab ${entry.id === bill.id ? "ag-on" : ""}`}>
            <button role="tab" aria-selected={entry.id === bill.id} onClick={() => { write(bills.map((e)=>e.id===entry.id?{...e,held:false}:e)); setActiveId(entry.id); setError(""); }}>
              <b>{entry.held ? "HELD" : entry.billKind === "g-invoice" ? "G-INVOICE" : "SALE"} #{index + 1}</b>
              <span>{entry.billTo || (entry.customer === "Walk-in customer" ? (entry.items.length?"Counter sale":"New bill") : entry.customer)}</span>
              <em className="ag-num">{money(tabTotal(entry))}</em>
            </button>
            <button className="ag-bl-tab-close" data-historical-nav={historicalRow?true:undefined} aria-label={`Close bill ${index + 1}`} onClick={() => imported?returnToInvoices():askClose(entry, `bill ${index + 1}`)}>
              <X size={14} />
            </button>
          </div>
        ))}
        <button type="button" className="ag-bl-tab-new ag-sale-new-action" data-historical-nav={imported?true:undefined} onClick={()=>{if(imported){if(confirmLeaveHistorical())go("sales-invoices",true);}else newBill();}}>
          <Plus size={16} /> New bill {gInvoice && <kbd>F4</kbd>}
        </button>
        {!gInvoice && !imported && <><button type="button" className="ag-bl-tab-new ag-sale-hold-action" onClick={holdBill}><PauseCircle size={17}/> Hold bill</button><div className="ag-muse-held"><button type="button" className="ag-bl-tab-new ag-sale-held-action" aria-expanded={heldOpen} aria-haspopup="true" onClick={() => setHeldOpen(!heldOpen)}><Clock3 size={17}/> Held bills <span className="ag-sale-held-count">{bills.filter(e=>e.held).length}</span><ChevronDown size={14}/></button>{heldOpen && <div className="ag-muse-held-menu"><header><b>Held bills</b><small>{bills.filter(e=>e.held).length} unsaved drafts</small></header>{bills.filter(e=>e.held).map(e=><button type="button" className="ag-sale-resume" key={e.id} onClick={()=>{write(bills.map(x=>x.id===e.id?{...x,held:false}:x));setActiveId(e.id);setHeldOpen(false);setError("");setQuery("");notify("Held bill resumed");}}><span><b>{e.billTo||e.customer}</b><small>{e.items.length} {e.items.length===1?"item":"items"} · {date(e.date)}</small></span><span><strong>{money(tabTotal(e))}</strong><small>Resume ›</small></span></button>)}{!bills.some(e=>e.held) && <p className="ag-sale-held-empty">No held bills yet. Hold a bill to resume it later.</p>}</div>}</div></>}
        </div>
        {gInvoice&&<span className="ag-grow" />}
        <div className={gInvoice?"ag-bl-top-legacy":"ag-muse-tab-right"} data-historical-nav={imported?true:undefined}>
        {gInvoice?<label className="ag-bl-theme-pick">Theme<select aria-label="Sale Bill theme" value={saleTheme} onChange={e=>setSaleTheme(e.target.value as SaleTheme)}>{SALE_THEMES.map(t=><option key={t.id} value={t.id}>{t.name}</option>)}</select></label>:<div className="ag-muse-theme"><MuseSelect label="Sale Bill theme" title="SALE THEME" value={activeSaleTheme} options={COUNTER_SALE_THEMES.map(t=>({value:t.id,label:t.name,description:t.description,icon:<span className={`ag-sale-theme-swatch ag-swatch-${t.id}`} style={{"--theme-bar":t.colors[0],"--theme-paper":t.colors[1],"--theme-ink":t.colors[2]} as CSSProperties}><i/><i/><i/><i/></span>}))} popupClassName="ag-sale-theme-pop" displayLabel="Themes" onChange={v=>{setSaleTheme(v as SaleTheme);notify(`Sale Bill theme changed to ${COUNTER_SALE_THEMES.find(t=>t.id===v)?.name||v}`);}} width={300}/></div>}
        <button type="button" className="ag-bl-today ag-today-sales-link" title="View today's posted sales" onClick={()=>{if(confirmLeaveHistorical())go("sales-invoices",false,{today:true});}}>
          {!gInvoice&&<i className="ag-muse-live-dot"/>} Today · {date(today).slice(0,6)} <b>{todays.count}</b> {todays.count === 1 ? "invoice" : "invoices"} <b>{money(todays.amount)}</b>
        </button>
        <button className="ag-link" onClick={returnToInvoices}>
          {!gInvoice&&<FileText size={15} className="ag-muse-saved-icon"/>} Saved invoices
        </button>
        </div>
      </div>

      {editingRow && !historicalRow && <div className="ag-muse-edit-banner"><span className="ag-muse-icon blue"><NotebookText size={17}/></span><div><b><span style={{background:"#b45309",color:"#fff",borderRadius:5,padding:"3px 7px",marginRight:8,fontSize:11}}>EDIT MODE</span> Editing invoice {text(editingRow.no)}</b><small>Same invoice number and existing payments stay. Every change is saved in View History.</small></div><button type="button" className="ag-invoice-edit-back" onClick={returnToInvoices}>‹ Back to Sales Invoices</button></div>}
      <section className="ag-bl-sheet">
        {/* ---------- Exact fields from the current billing software ---------- */}
        {!gInvoice && <div className="ag-muse-title"><span className="ag-muse-title-icon"><NotebookText size={23}/></span><div><small>Home › Sale Bill</small><h2>{historicalRow?(historicalEditing?"Edit Sale Bill":"View Sale Bill"):editingRow?"Edit Sale Bill":"New Sale Bill"} <em>{editingRow?text(editingRow.no):"Create fertilizer bill for farmer"}</em></h2></div><div className="ag-muse-title-tools" data-historical-nav={historicalRow?true:undefined}><button type="button" onClick={()=>{setGlobalOpen(!globalOpen);setGlobalQuery("")}}><Search size={16}/> Search product, farmer, bill no… <kbd>Ctrl K</kbd></button>{globalOpen && <div className="ag-muse-global" role="dialog" aria-label="Global sale search"><div className="ag-sale-global-search"><Search size={17}/><input autoFocus aria-label="Search product, farmer, bill number" placeholder="Search products, farmers, invoices…" value={globalQuery} onChange={e=>setGlobalQuery(e.target.value)} onKeyDown={e=>{if(e.key==="Escape")setGlobalOpen(false)}}/><button type="button" aria-label="Close search" onClick={()=>setGlobalOpen(false)}><X size={16}/></button></div>{!globalNeedle?<p className="ag-sale-search-hint">Search by name, phone, village, product code or invoice number.</p>:<>{globalProducts.length>0&&<><h4>PRODUCTS</h4>{globalProducts.map(p=><button type="button" key={p.id} disabled={!!historicalRow&&(!canEditHistorical||historicalLocked||!imported)} onClick={()=>{add(text(p.name));setGlobalOpen(false)}}><Package size={15}/><span><b>{text(p.name)}</b><small>{[text(p.brand),text(p.category)].filter(Boolean).join(" · ")}</small></span></button>)}</>}{globalFarmers.length>0&&<><h4>FARMERS &amp; SHOPS</h4>{globalFarmers.map(c=><button type="button" key={c.id} disabled={!!historicalRow&&!canEditHistorical} onClick={()=>{chooseFarmer(text(c.name),text(c.phone),c.id);setGlobalOpen(false)}}><UserRound size={15}/><span><b>{displayPartyName(c.name)}</b><small>{[text(c.village),text(c.phone)].filter(Boolean).join(" · ")}</small></span></button>)}</>}{globalInvoices.length>0&&<><h4>INVOICES</h4>{globalInvoices.map(i=><button type="button" key={i.id} onClick={()=>{if(confirmLeaveHistorical()){setGlobalOpen(false);go("sales-invoices",false,{query:text(i.no)})}}}><FileText size={15}/><span><b>{text(i.no)}</b><small>{displayPartyName(i.customer)}</small></span></button>)}</>}{!(globalProducts.length||globalFarmers.length||globalInvoices.length)&&<p className="ag-sale-search-hint">No matching products, farmers or invoices.</p>}</>}</div>}<button type="button" onClick={()=>{if(confirmLeaveHistorical())go("sales-invoices",false,{today:true})}} title="Today’s invoices"><Bell size={18}/></button><div className="ag-muse-clock"><CalendarDays size={18}/><span><b>{date(today)}</b><small><LiveIstClock seconds/></small></span></div></div></div>}
        <div className="ag-bl-exact-top">
          {gInvoice ? (
            <div className="ag-bl-kindpick" aria-label="G-Invoice">
              <span className="ag-on">G-Invoice</span>
              <button type="button" onClick={newBill}>New Sale Bill</button>
            </div>
          ) : null}
          {gInvoice ? null : (
          <div className="ag-bl-creditcash">
            <b>Sale</b>
            <span className={bill.payMode === "Credit" ? "ag-on" : ""}>Credit</span>
            <button
              type="button"
              role="switch"
              aria-checked={bill.payMode !== "Credit"}
              aria-label="Credit or Cash"
              className={`ag-bl-switch ${bill.payMode !== "Credit" ? "ag-cash" : ""}`}
              onClick={() => set({ payMode: bill.payMode === "Credit" ? "Cash" : "Credit" })}
            >
              <i />
            </button>
            <span className={bill.payMode !== "Credit" ? "ag-on" : ""}>Cash</span>
          </div>
          )}
          <div className="ag-bl-shopname" title={shopTitle}>
            <i>{shopTitle.slice(0, 1)}</i>
            <b>{shopTitle}</b>
            <ChevronDown size={16} />
          </div>
        </div>
        {/* ---------- Who and when ---------- */}
        <div className="ag-bl-head">
          <div className="ag-bl-party">
            <h2>{gInvoice ? "Buyer shop" : <><span className="ag-muse-icon blue"><UserPlus size={17}/></span> Farmer Details <span className="ag-sale-required" aria-hidden="true">*</span><span className="ag-grow"/><button type="button" data-historical-tools={canEditHistorical?true:undefined} onClick={()=>{setFarmerOpen(true);setFarmerQuery("")}}><Search size={14}/> Find Farmer</button><button type="button" onClick={()=>{setFarmerOpen(false);setFinderOpen(false);setAdding(true)}}><UserPlus size={14}/> Add New Farmer</button></>}</h2>
            <div className="ag-sb-row">
              {/* Farmer name is dropdown-only: pick from the list, no free typing. */}
              <div className="ag-bl-farmer-pick" data-historical-tools={canEditHistorical?true:undefined}>{!gInvoice && <label><UserRound size={13} className="ag-muse-label-ic blue"/>Farmer Name <span className="ag-sale-required" aria-hidden="true">*</span></label>}
                <button
                  type="button"
                  ref={farmerTrigger}
                  aria-label={gInvoice ? "Select buyer shop" : "Select farmer"}
                  aria-haspopup="listbox"
                  aria-expanded={farmerOpen}
                  className="ag-bl-farmer-btn"
                  onClick={() => { setPlusOpen(false); setMoreOpen(false); setShareOpen(false); setFinderOpen(false); setFarmerOpen((open) => !open); setFarmerQuery(""); }}
                >
                  <span className={walkIn ? "ag-bl-farmer-placeholder" : ""}>{!gInvoice && <span className="ag-bl-farmer-avatar ag-sale-selected-avatar">{!walkIn && text(party?.photo) ? <img src={text(party?.photo)} alt=""/> : walkIn ? <UserRound size={16}/> : farmerInitials(bill.customer)}</span>}<span><b>{walkIn ? (gInvoice ? "Select buyer shop *" : "Select farmer") : displayPartyName(bill.customer)}</b>{!gInvoice && <small>{walkIn ? "Search and select" : [text(party?.village),text(party?.phone)].filter(Boolean).join(" · ")}</small>}</span></span>
                  <span className="ag-muse-chevron"><ChevronDown size={15}/></span>
                </button>
                {farmerOpen ? (
                  <div className="ag-bl-farmer-menu" style={!gInvoice ? farmerPopupStyle : undefined} role="listbox" aria-label="Farmers">
                    <label className="ag-muse-farmer-search"><Search size={16}/><input
                      autoFocus
                      aria-label="Search farmers"
                      placeholder="Search any farmer detail…"
                      value={farmerQuery}
                      onChange={(event) => setFarmerQuery(event.target.value)}
                      onKeyDown={e=>{if(e.key==="Enter" && farmerResults.length===1){e.preventDefault();chooseFarmer(text(farmerResults[0].name),text(farmerResults[0].phone),farmerResults[0].id);}else if(e.key==="Escape"){e.preventDefault();setFarmerOpen(false);farmerTrigger.current?.focus();}}}
                    />{farmerQuery && <button type="button" className="ag-sale-search-clear" aria-label="Clear farmer search" onClick={()=>setFarmerQuery("")}><X size={14}/></button>}</label><div className="ag-muse-farmer-count">{farmerResults.length} {farmerResults.length===1?"FARMER":"FARMERS"} {farmerQuery.trim()?"FOUND":"IN LIST"}</div>
                    {hasWalkIn && <button
                      type="button"
                      role="option"
                      aria-selected={walkIn}
                      className="ag-bl-farmer-option"
                      onClick={() => chooseFarmer("Walk-in customer","")}
                    >
                      <span className="ag-bl-farmer-avatar">W</span>
                      <span className="ag-bl-farmer-meta"><b>Walk-in customer</b><small>Counter sale, no ledger</small></span>
                    </button>}
                    {farmerResults.slice(0,farmerLimit).map((c) => (
                        <button
                          key={c.id}
                          type="button"
                          role="option"
                          aria-selected={historicalDraft?.targetCustomerId?c.id===historicalDraft.targetCustomerId:bill.customer === text(c.name)}
                          className="ag-bl-farmer-option"
                          onClick={() => chooseFarmer(text(c.name),text(c.phone),c.id)}
                        >
                          {text(c.photo) ? <img src={text(c.photo)} alt="" /> : <span className="ag-bl-farmer-avatar">{farmerInitials(text(c.name))}</span>}
                          <span className="ag-bl-farmer-meta">
                            <b>{displayPartyName(c.name)}</b>
                            <small>{[text(c.village), text(c.type)].filter(Boolean).join(" · ") || "No village saved"}</small>
                          </span>
                          <span className="ag-muse-farmer-right"><b>{text(c.phone)||"—"}</b><em className={num(c.balance) > 0 ? "ag-bl-due" : ""}>{num(c.balance) > 0 ? `Due ${money(c.balance)}` : "No due"}</em></span>
                        </button>
                      ))}
                    {farmerResults.length>farmerLimit&&<button type="button" className="ag-btn ag-btn-soft" onClick={()=>setFarmerLimit(n=>n+60)}>Show more ({farmerResults.length-farmerLimit} remaining)</button>}{farmerResults.length===0&&!hasWalkIn && <p className="ag-bl-farmer-empty">No matching farmers. Try name, phone, village, district or GSTIN.</p>}
                  </div>
                ) : null}
              </div>
              <button className="ag-btn ag-btn-outline ag-btn-icon ag-muse-hide-add" title="Add a new customer" aria-label="Add a new customer" onClick={() => { setFarmerOpen(false); setFinderOpen(false); setAdding(true); }}>
                <UserPlus size={17} />
              </button>
            </div>
            {!gInvoice && <div className="ag-muse-farmer-data"><label><Phone size={13} className="ag-muse-label-ic blue"/>Mobile Number <span className="ag-sale-required" aria-hidden="true">*</span><input aria-label="Mobile number" type="tel" value={bill.phone || text(party?.phone)} placeholder="—" onChange={e=>set({phone:e.target.value})}/></label><label><MapPin size={13} className="ag-muse-label-ic red"/>Village<input value={text(party?.village)} readOnly placeholder="—"/></label><label><Building2 size={13} className="ag-muse-label-ic purple"/>Taluka / District<input value={[text(party?.mandal||party?.taluka),text(party?.district)].filter(Boolean).join(", ")} readOnly placeholder="—"/></label><label><IdCard size={13} className="ag-muse-label-ic amber"/>Aadhaar / ID (Optional)<input value={maskAadhaar(party?.aadhaarNo||party?.aadhaar)} readOnly placeholder="XXXX XXXX 0000"/></label><label><Sprout size={13} className="ag-muse-label-ic green"/>Crop Type<input value={text(party?.crops||party?.crop)} readOnly placeholder="—"/></label></div>}
            <div className="ag-sb-pair">
              <input aria-label="Phone No." type="tel" value={bill.phone || text(party?.phone)} placeholder="Phone No." onChange={(event) => set({ phone: event.target.value })} />
              {gInvoice ? null : <input aria-label="Biller's Name" data-historical-edit={canEditHistorical?true:undefined} maxLength={100} value={bill.biller ?? ""} placeholder="BILLER'S NAME" onChange={(event) => set({ biller: event.target.value })} />}
            </div>
            {!gInvoice && <section className="ag-sale-farmer-insights" aria-label="Farmer contact and account">
              <div className="ag-sale-insights-head"><span><Wallet size={16}/> Contact &amp; account</span><small>{walkIn?"Select a farmer for credit details":"Live farmer ledger"}</small></div>
              <div className="ag-sale-insight-cards">
                <article className="ag-sale-insight ag-sale-insight-contact">
                  {farmerPhone&&!imported ? <a className="ag-sale-whatsapp-link" href={`https://wa.me/${farmerPhone.digits}`} target="_blank" rel="noopener noreferrer" title="Open a WhatsApp chat; no message sent" aria-label="Open farmer WhatsApp chat"><svg width={24} height={24} viewBox="0 0 32 32" aria-hidden="true" className="ag-sale-wa-mark">
      <path fill="mediumseagreen" d="M16 2a13.9 13.9 0 0 0-12 21.1L2.6 30l7.1-1.9A14 14 0 1 0 16 2Z"/>
      <path fill="white" d="M23.6 19.4c-.3-.2-1.9-1-2.2-1.1-.3-.1-.5-.2-.7.2-.2.3-.8 1.1-1 1.3-.2.2-.3.2-.6.1a9.6 9.6 0 0 1-4.7-4.1c-.4-.6.3-.6 1-2 .1-.2 0-.4 0-.5l-1-2.4c-.3-.6-.5-.5-.7-.5h-.6c-.2 0-.5.1-.8.4-.3.3-1 1-1 2.5s1.1 2.9 1.2 3.1c.2.2 2.1 3.3 5.2 4.6.7.3 1.3.5 1.7.7.7.2 1.4.2 1.9.1.6-.1 1.9-.8 2.1-1.5.3-.8.3-1.4.2-1.5-.1-.2-.3-.3-.6-.4Z"/>
    </svg></a> : <span className="ag-sale-whatsapp-link ag-sale-wa-unavailable"><svg width={24} height={24} viewBox="0 0 32 32" aria-hidden="true" className="ag-sale-wa-mark">
      <path fill="mediumseagreen" d="M16 2a13.9 13.9 0 0 0-12 21.1L2.6 30l7.1-1.9A14 14 0 1 0 16 2Z"/>
      <path fill="white" d="M23.6 19.4c-.3-.2-1.9-1-2.2-1.1-.3-.1-.5-.2-.7.2-.2.3-.8 1.1-1 1.3-.2.2-.3.2-.6.1a9.6 9.6 0 0 1-4.7-4.1c-.4-.6.3-.6 1-2 .1-.2 0-.4 0-.5l-1-2.4c-.3-.6-.5-.5-.7-.5h-.6c-.2 0-.5.1-.8.4-.3.3-1 1-1 2.5s1.1 2.9 1.2 3.1c.2.2 2.1 3.3 5.2 4.6.7.3 1.3.5 1.7.7.7.2 1.4.2 1.9.1.6-.1 1.9-.8 2.1-1.5.3-.8.3-1.4.2-1.5-.1-.2-.3-.3-.6-.4Z"/>
    </svg></span>}
                  <div><small>WhatsApp Number</small><b className="ag-sale-whatsapp-number">{farmerPhone?.display??"Not available"}</b><span>{imported?"Sending unavailable":farmerPhone?"Billing mobile · not verified":"Enter a valid mobile number"}</span></div>
                </article>
                <article className="ag-sale-insight ag-sale-insight-credit">
                  <span className="ag-sale-insight-icon"><Wallet size={19}/></span>
                  <div><small>Available credit</small><b>{creditInfo.available!==null?money(creditInfo.available):"—"}</b><span>{creditInfo.limit!==null?`Limit ${money(creditInfo.limit)}`:walkIn?"Select farmer":"Credit limit not set"}</span></div>
                  {creditInfo.percent!==null&&<div className="ag-sale-credit-meter" role="progressbar" aria-label="Credit limit used" aria-valuemin={0} aria-valuemax={100} aria-valuenow={creditInfo.percent}><span style={{width:`${creditInfo.percent}%`}}/></div>}
                  {!historicalRow&&creditInfo.after!==null&&balance>0&&<small className="ag-sale-credit-after">After this bill: {money(creditInfo.after)}</small>}
                </article>
                <article className="ag-sale-insight ag-sale-insight-terms">
                  <span className="ag-sale-insight-icon"><CalendarClock size={19}/></span>
                  <div><small>Credit terms</small><b>{creditInfo.days!==null?`${creditInfo.days} days`:"—"}</b><span>{farmArea?<><Ruler size={12}/>{farmArea} farm area</>:walkIn?"Select farmer":"Farm area not recorded"}</span></div>
                </article>
              </div>
              {!walkIn&&usual.length>0&&<div className="ag-sale-usual-products"><span><Package size={14}/> Usually buys</span>{usual.slice(0,2).map(name=><button type="button" key={name} title={`Add ${name} to bill`} onClick={()=>add(name)}><Plus size={13}/>{name}</button>)}</div>}
            </section>}
            {!gInvoice && <div className="ag-muse-facts ag-sale-farmer-stats" aria-label="Farmer account summary">
              <div className={`ag-sale-stat ag-sale-stat-balance ${!walkIn&&num(party?.balance)>0?"ag-stat-has-due":""}`}>
                <span className="ag-sale-stat-icon"><Wallet size={19}/></span><div className="ag-sale-stat-content"><small>Previous balance</small><span className="ag-sale-stat-value">{walkIn?<b>—</b>:<FitAmount value={party?.balance}/>}{!walkIn&&num(party?.balance)>0&&<em>Credit</em>}</span></div>
              </div>
              <div className="ag-sale-stat ag-sale-stat-purchases">
                <span className="ag-sale-stat-icon"><ReceiptText size={19}/></span><div className="ag-sale-stat-content"><small>Total purchases</small><span className="ag-sale-stat-value"><b>{walkIn?"—":history.length}</b>{!walkIn&&<em>{history.length===1?"Bill":"Bills"}</em>}</span></div>
              </div>
              <div className="ag-sale-stat ag-sale-stat-last">
                <span className="ag-sale-stat-icon"><CalendarDays size={19}/></span><div className="ag-sale-stat-content"><small>Last purchase</small><span className="ag-sale-stat-value"><b>{walkIn?"—":history[0]?date(history[0].date):"—"}</b></span></div>
              </div>
              <div className={`ag-sale-stat ag-sale-stat-verify ag-muse-farmer-status ${kycVerified?"ag-sale-kyc-ok":"ag-sale-kyc-pending"}`}>{walkIn?<button type="button" onClick={()=>{setFarmerOpen(true);setFarmerQuery("")}}><span className="ag-sale-select-farmer-icon"><UserPlus size={17}/></span><span className="ag-sale-select-farmer-label">Select farmer</span></button>:<><span className="ag-sale-stat-icon"><BadgeCheck size={19}/></span><div className="ag-sale-stat-content"><small>KYC status</small><span className="ag-sale-stat-value"><b>{kycVerified?"Verified":party?.aadhaarVerified===true?"ID verified":text(party?.aadhaarNo)?"ID on file":"Not verified"}</b></span></div></>}</div>
            </div>}
            {walkIn || gInvoice ? null : (
              <>
                <div className="ag-bl-farmer">
                  {text(party?.photo) ? <img src={text(party?.photo)} alt={`Photo of ${displayPartyName(bill.customer)}`} /> : <span>{bill.customer.split(" ").map((w) => w[0]).slice(0, 2).join("").toUpperCase()}</span>}
                  <div><b>{displayPartyName(bill.customer)}</b><small>{[party?.village, party?.phone, party?.type].map(text).filter(Boolean).join(" · ") || "No contact details saved"}</small></div>
                  <em className={num(party?.balance) > 0 ? "ag-bl-due" : ""}>{num(party?.balance) > 0 ? `Due ${money(party?.balance)}` : "No dues"}</em>
                </div>
                <dl className="ag-bl-facts">
                  <div className={num(party?.balance) > 0 ? "ag-bl-fact-bad" : ""}>
                    <dt>Owes now</dt>
                    <dd>{money(party?.balance)}</dd>
                  </div>
                  <div>
                    <dt>Credit limit</dt>
                    <dd>{num(party?.creditLimit) > 0 ? money(party?.creditLimit) : "Cash only"}</dd>
                  </div>
                  <div>
                    <dt>Last bought</dt>
                    <dd>{history[0] ? date(history[0].date) : "Never"}</dd>
                  </div>
                </dl>
              </>
            )}
          </div>

          {!gInvoice && <div className="ag-muse-invoice">
            <h2><span className="ag-muse-icon purple"><NotebookText size={17}/></span> Invoice Details <span className="ag-grow"/><small title={seriesCaption}>{seriesCaption}</small></h2>
            <div className="ag-sale-firm-picker"><button type="button" className="ag-sale-firm-avatar" title={currentBillingFirm?.logo?"Open shop profile":"Add shop logo in Shop Profile"} aria-label="Open shop profile for firm logo" onClick={()=>go("shop")}><Building2 size={24}/>{currentBillingFirm?.logo&&<img src={currentBillingFirm.logo} alt={`${currentBillingFirm.label} logo`} onError={e=>{e.currentTarget.style.visibility="hidden"}}/>}</button><div className="ag-sale-firm-copy" data-historical-tools={canEditHistorical?true:undefined}><div className="ag-sale-firm-kicker"><small>Billing firm <span className="ag-sale-required" aria-hidden="true">*</span></small><div className="ag-sale-firm-location" title={currentBillingFirm?.location||"Set shop address in Shop Profile"}><MapPin size={11}/><span>{currentBillingFirm?.location||"Address not set"}</span></div><span><i/> Active</span></div><MuseSelect label="Select billing firm" title="Choose billing firm" value={workingSale?selectedWorkingSource:imported?destinationSource:historicalRow?destinationFirm:billingFirmId} displayLabel={imported?destinationSource||"Firm not recorded":undefined} options={workingSale||imported?workingSources.map(value=>({value,label:value})):historicalRow?billingFirms:[...billingFirms,{value:"add-firm",label:"Add new firm",description:"Create a separate shop and start billing there",icon:<Plus size={16}/>},{value:"manage-firms",label:"Manage firms",description:"Add or manage your shops in Farmers Ledger",icon:<Settings size={16}/>}]} width={340} popupClassName="ag-sale-firm-pop" showOptionIconInTrigger={false} onChange={switchBillingFirm}/></div></div><label>Invoice number <span className="ag-sale-required" aria-hidden="true">*</span></label>
            {editingRow?<div className="ag-muse-number ag-sale-saved-number"><b title="Existing saved invoice number">{text(editingRow.no)}</b></div>:<div className="ag-muse-number ag-sale-invoice-chip-row" role="group" aria-label="Invoice series and category numbers">
              <div className="ag-sale-season-select"><MuseSelect label="Invoice season" title="Invoice numbering season" value={bill.seasonSeries||"auto"} options={seasonOptions} displayLabel={seasonSeries} showOptionIconInTrigger={false} popupClassName="ag-sale-season-pop" onChange={v=>{set({seasonSeries:v==="auto"?undefined:v});notify(`Invoice season changed to ${v==="auto"?effectiveCounterSeason(bill.date):v}`);}} width={300}/></div>
              {seriesChips.map(chip=><b key={chip.letter} className={`ag-sale-series-chip ag-series-${chip.letter} ${chip.active?"ag-series-active":""}`} aria-label={`${chip.full}${chip.active?", selected for this sale":", next invoice number"}`} title={`${chip.full}${chip.active&&chip.amount!==undefined?" · "+money(chip.amount):" · Next available number"}`}>
                {chip.active&&<Check size={14} strokeWidth={2.8}/>}<span>{chip.short}</span>
              </b>)}
            </div>}
            {parts.length>1&&<div className="ag-sale-split-hint"><Layers size={15}/><span><b>{parts.length} separate invoices</b> · One sale, individual category bills</span></div>}
            <div className="ag-muse-invoice-pair"><label data-historical-tools={canEditHistorical?true:undefined}>Bill Date <span className="ag-sale-required" aria-hidden="true">*</span><MuseDatePicker label="Bill date" value={bill.date} max={today} onChange={v=>set({date:v,dateManuallySelected:true})}/></label><label>Sales Person<input data-historical-edit={canEditHistorical?true:undefined} maxLength={100} value={bill.biller??""} placeholder="Sales person" onChange={e=>set({biller:e.target.value})}/></label></div><div className="ag-pay-type-head"><label>Payment Type <span className="ag-sale-required" aria-hidden="true">*</span></label><span className="ag-pay-status">{currentMode==="Split"?"Split payment":currentMode}</span></div><div className="ag-muse-mode-top" role="group" aria-label="Payment type">{renderPaymentModes(true)}</div><div className="ag-pay-other"><span>Other payment</span><MuseSelect label="Other payment methods" title="Other payment methods" value={isOtherMode?currentMode:"other"} disabled={!!editingRow} options={[{value:"other",label:"Choose method"},...extraPaymentModes.map(value=>({value,label:value}))]} onChange={v=>{if(v!=="other")selectMode(v)}} compact width={210}/></div></div>}
          <dl className="ag-bl-meta">
            <div>
              <dt>Invoice Number</dt>
              <dd><b>{parts[0]?.no || "Auto"}</b></dd>
            </div>
            <div>
              <dt>
                <label htmlFor="bl-date"><CalendarDays size={14} /> Invoice Date</label>
              </dt>
              <dd>
                <input id="bl-date" className="ag-bl-date" type="date" value={bill.date} max={today} onChange={(event) => set({ date: event.target.value,dateManuallySelected:true })} />
              </dd>
            </div>
            <div>
              <dt>
                <label htmlFor="bl-time"><Clock3 size={14} /> Time</label>
              </dt>
              <dd>
                <span className="ag-bl-timewrap"><input id="bl-time" type="time" value={billTimeValue} onChange={(event) => changeBillTime(event.target.value)} /><button type="button" className="ag-link" onClick={resumeBillTime}>Now</button></span>
              </dd>
            </div>
            {gInvoice ? null : (
            <div>
              <dt>
                <label htmlFor="bl-type">Sale type</label>
              </dt>
              <dd>
                <select id="bl-type" value={bill.saleType} onChange={(event) => set({ saleType: event.target.value })}>
                  <option>Retail</option>
                  <option>Wholesale</option>
                </select>
              </dd>
            </div>
            )}
            <div>
              <dt>
                <label htmlFor="bl-place">Place of supply</label>
              </dt>
              <dd>
                <select id="bl-place" value={bill.place} onChange={(event) => set({ place: event.target.value })}>
                  {[...new Set([homeState, ...STATES])].map((state) => (
                    <option key={state}>{state}</option>
                  ))}
                </select>
              </dd>
            </div>
          </dl>
        </div>

        {gInvoice && (
          <div className="ag-bl-gfields" aria-label="G-Invoice additional fields">
            <label><span>Buyer GSTIN *</span><input value={bill.buyerGstin ?? ""} placeholder="15-character GSTIN" maxLength={15} onChange={(e) => set({ buyerGstin: e.target.value.toUpperCase() })} /></label>
            <label><span>Seller GSTIN (our shop)</span><input value={text(shop?.gstin)} placeholder="Add in Shop Profile" readOnly /></label>
            <label><span>Supply type</span><select value={bill.supplyType || "B2B"} onChange={(e) => set({ supplyType: e.target.value })}><option>B2B</option><option>B2C</option><option>SEZ</option><option>Export</option></select></label>
            <label className="ag-bl-gwide"><span>Buyer address</span><input value={bill.buyerAddress ?? ""} placeholder="Shop address" onChange={(e) => set({ buyerAddress: e.target.value })} /></label>
            <label><span>PIN code</span><input value={bill.buyerPin ?? ""} placeholder="506001" maxLength={6} onChange={(e) => set({ buyerPin: e.target.value })} /></label>
            <label><span>PO number</span><input value={bill.poNo ?? ""} placeholder="Optional" onChange={(e) => set({ poNo: e.target.value })} /></label>
            <label><span>Transporter</span><input value={bill.transporter ?? ""} placeholder="Transport name" onChange={(e) => set({ transporter: e.target.value })} /></label>
            <label><span>Transporter GSTIN / ID</span><input value={bill.transporterId ?? ""} onChange={(e) => set({ transporterId: e.target.value.toUpperCase() })} /></label>
            <label><span>Vehicle number</span><input value={bill.vehicleNo ?? ""} placeholder="TS 03 AB 1234" onChange={(e) => set({ vehicleNo: e.target.value.toUpperCase() })} /></label>
            <label><span>Distance (km)</span><input type="number" min="0" value={bill.distanceKm ?? ""} onChange={(e) => set({ distanceKm: e.target.value === "" ? "" : num(e.target.value) })} /></label>
            <label><span>e-Way bill number</span><input value={bill.ewayBillNo ?? ""} placeholder="If generated" onChange={(e) => set({ ewayBillNo: e.target.value })} /></label>
            <label><span>Ship to</span><input value={bill.shipTo ?? ""} placeholder="If different from buyer" onChange={(e) => set({ shipTo: e.target.value })} /></label>
            <label className="ag-bl-gcheck"><input type="checkbox" checked={Boolean(bill.reverseCharge)} onChange={(e) => set({ reverseCharge: e.target.checked })} /><span>Reverse charge</span></label>
          </div>
        )}

        {/* ---------- Add items ---------- */}
        <div className={gInvoice?"":"ag-muse-productsection"}>
        <div className="ag-bl-productsbar" data-historical-tools={imported&&!historicalLocked?true:undefined}>
          <b>{!gInvoice && <span className="ag-muse-title-icon"><Package size={19}/></span>}Products</b><span>{items.length} {items.length === 1 ? "Item" : "Items"}</span>
          <span className="ag-grow" />
          {!gInvoice && productSearch}
          <button type="button" className="ag-btn ag-btn-outline" onClick={() => { setFinderOpen(true); searchRef.current?.focus(); }}>{!gInvoice&&<ScanBarcode size={17}/>} Scan Barcode</button>
          <button type="button" className="ag-btn ag-btn-primary" onClick={() => { setFinderOpen(true); searchRef.current?.focus(); }}>{!gInvoice&&<PackagePlus size={17}/>} Add Product</button>
          <div className="ag-sale-grid-header-settings">
            <button type="button" className="ag-sale-grid-settings-btn" title="Manage visible grid fields" aria-label="Add columns" data-historical-edit={canEditHistorical?true:undefined} aria-haspopup="dialog" aria-expanded={moreOpen} onClick={()=>{setFarmerOpen(false);setFinderOpen(false);setShareOpen(false);setPlusOpen(false);setMoreOpen(true);}}>
            <Settings size={16}/><span>Grid fields</span><b>{gridFieldCount}/{gridFields.length}</b>
          </button>
          </div>
        </div>
        <div className="ag-sb-finder ag-bl-finder">
          {gInvoice && productSearch}
          {usual.length > 0 && !walkIn && (
            <span className="ag-bl-usual">
              Usually buys
              {usual.slice(0, 3).map((name) => (
                <button key={name} onClick={() => add(name)}>
                  <Plus size={12} /> {name}
                </button>
              ))}
            </span>
          )}
          <span className="ag-sb-mode">
            Show prices
            <span className="ag-segment">
              {(["with", "without"] as const).map((mode) => (
                <label key={mode} className={bill.priceMode === mode ? "ag-on" : ""}>
                  <input type="radio" name="sb-price-mode" disabled={!gstEnabled} checked={bill.priceMode === mode} onChange={() => set({ priceMode: mode })} />
                  {mode === "with" ? "With GST" : "Without GST"}
                </label>
              ))}
            </span>
          </span>
          {finderOpen && (
            <>
              <button className="ag-sb-shade" data-historical-tools={imported?true:undefined} aria-label="Close product list" onClick={() => setFinderOpen(false)} />
              <div className="ag-sb-drop ag-bl-productdrop" data-historical-tools={imported?true:undefined}>
                <div className="ag-bl-productdrop-head">
                  <div className="ag-sale-product-heading"><span className="ag-sale-product-icon"><Search size={21}/></span><div><b>SEARCH PRODUCTS</b><small>{Math.min(shown.length,finderLimit)} of {shown.length} shown · tap to add to bill</small></div></div>
                  <button type="button" className="ag-bl-productdrop-close" aria-label="Close product search" onClick={() => setFinderOpen(false)}><X size={16}/> Close</button>
                </div>
                <label className="ag-search ag-bl-productsearch">
                  <Search size={17} />
                  <input value={query} placeholder="Search product, company, batch or barcode…" aria-label="Search products" onChange={(event) => setQuery(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter" && shown[0] && (imported||num(shown[0].stock) > 0)) { add(text(shown[0].name)); setQuery(""); } if (event.key === "Escape") setFinderOpen(false); }} />
                  {query ? <button type="button" aria-label="Clear product search" onClick={() => setQuery("")}><X size={15} /></button>:<ScanBarcode size={18} className="ag-muse-scan-symbol"/>}
                </label>
                <div className="ag-tabs ag-sale-category-cards" role="tablist" aria-label="Filter products by category">
                  {categoryCards(true)}
                </div>
                {shown.length === 0 ? (
                  <Empty title="No product matches">Check the spelling, or add it under Stock, then Products.</Empty>
                ) : (
                  <ul className="ag-sb-list ag-bl-productlist">
                    <li className="ag-bl-productlist-head" aria-hidden="true"><span>Product</span><span>Company</span><span>Batch · Expiry</span><span>Stock</span><span>Purchase rate</span><span>Sale rate</span></li>
                    {shown.slice(0,finderLimit).map((product) => {
                      const name=text(product.name), kind=kindOf(name), batches=imported?(batchByProduct.get(name)??[]).filter(b=>(!text(b.expiryDate)||text(b.expiryDate)>=bill.date)&&(!text(b.mfgDate)||text(b.mfgDate)<=bill.date)&&(num(b.qty)>0||b.openingRequired===true)):availableBatches(name), available=imported?batches.reduce((n,b)=>n+Math.max(0,num(b.qty)),0):sellableRemaining(name),firstBatch=batches[0];
                      const hasBatchRecords=batchByProduct.has(name);
                      const pendingStock=imported&&product.openingRequired===true;
                      const none=imported?!(batchByProduct.get(name)??[]).some(b=>(!text(b.expiryDate)||text(b.expiryDate)>=bill.date)&&(!text(b.mfgDate)||text(b.mfgDate)<=bill.date)&&(num(b.qty)>0||b.openingRequired===true)):available<=0||(hasBatchRecords&&!batches.length);
                      const inBillQty=items.filter(item=>item.product===name).reduce((sum,item)=>sum+num(item.qty),0);
                      const batchText=firstBatch?date(firstBatch.expiryDate):"—";
                      const expiryDays=firstBatch?daysUntil(firstBatch.expiryDate):Infinity;
                      return <li key={product.id}><button type="button" disabled={none} className={inBillQty>0?"ag-on":""} onClick={()=>add(name)}>
                        <span className="ag-sale-product-name"><span className={`ag-sale-category-icon ag-sale-category-${kind.toLowerCase()}`}>{kind==="Fertilizer"?<Sprout size={17}/>:kind==="Pesticide"?<FlaskConical size={17}/>:kind==="Seed"?<Wheat size={17}/>:<Box size={17}/>}</span><span className="ag-two"><b>{name}</b><small>{[text(product.packSize),kind].filter(Boolean).join(" · ")}</small></span></span>
                        <span className="ag-two ag-sale-picker-company"><b>{text(product.brand)||"—"}</b><small>{kind}</small></span>
                        <span className="ag-two ag-sale-picker-batch">{batches.length>1?<><b className="ag-sale-batch-count"><Layers size={15}/> {batches.length} batches</b><small className={expiryDays<=60?"ag-tone-warn":""}>Exp from {batchText} · tap to choose</small></>:firstBatch?<><b>{text(firstBatch.batchNo)}</b><small className={expiryDays<=60?"ag-tone-warn":""}>Exp {batchText}</small></>:<><b>{hasBatchRecords?"No eligible batch":"Enter batch"}</b><small>{hasBatchRecords?"Expired / used":"In bill grid"}</small></>}</span>
                        <span className={`ag-sale-stock-pill ${pendingStock?"ag-stock-unknown":none?"ag-stock-none":available<=num(product.reorder)?"ag-stock-low":"ag-stock-ok"}`} title={pendingStock?"Stock quantity not entered":none?"No stock available to sell":available<=num(product.reorder)?"At or below reorder level":"Stock available"}>
                          <strong className="ag-sale-stock-number">{pendingStock&&available<=0?"—":none?0:available}</strong><span className="ag-sale-stock-caption">{pendingStock?"Stock not entered":none?(workingSale&&product.openingRequired?"Opening stock needed":"Unavailable"):available<=num(product.reorder)?"Low stock":"In stock"}</span>
                        </span>
                        <span className="ag-two ag-r ag-bl-rate-purchase"><b className="ag-num">{(imported||workingSale)&&product.purchasePrice==null?"—":money(product.purchasePrice)}</b></span>
                        <span className="ag-two ag-r ag-bl-rate-sale"><b className="ag-num">{money(product.sellPrice)}</b>{inBillQty>0&&<small>{inBillQty} in draft</small>}</span>
                      </button></li>;
                    })}
                    {shown.length>finderLimit&&<li className="ag-sale-finder-more"><button type="button" className="ag-btn ag-btn-outline" onClick={()=>setFinderLimit(n=>n+60)}>Show more products ({shown.length-finderLimit} remaining)</button></li>}
                  </ul>
                )}
              </div>
            </>
          )}
        </div>

        {/* ---------- The grid ---------- */}
        {!gInvoice && <div className="ag-sale-grid-toolbar">
          <div className="ag-muse-categories ag-sale-category-cards" data-historical-tools={imported&&!historicalLocked?true:undefined} aria-label="Product categories">{categoryCards(false)}</div>
        </div>}
        <div className="ag-table-scroll ag-bl-scroll">
          <table className={`ag-bl-grid ${!gInvoice && !gridExtras ? "ag-muse-basic-grid" : ""}`}>
            <thead>
              <tr>
                <th>#</th>
                <th>Product Name {!gInvoice&&<span className="ag-sale-required" aria-hidden="true">*</span>}</th>{showBrandColumn&&<th>{historicalEditing&&imported?"Company":"Brand"}</th>}{showPackColumn&&<th>Pack Size</th>}
                {extra.category && <th>Item Category</th>}
                {extra.code && <th>Item Code</th>}
                {extra.description && <th>Description</th>}
                {gInvoice ? <th>HSN</th> : extra.cases && <th>Cases</th>}
                {showBatchColumn&&<th>Batch no. {!gInvoice&&<span className="ag-sale-required" aria-hidden="true">*</span>}</th>}
                {!gInvoice && extra.lot && <th>Lot no.</th>}
                {(gInvoice || extra.expiry) && <th>Exp. date</th>}
                {(gInvoice || extra.mfg) && <th>Mfg. date</th>}
                {gInvoice && <th>Company</th>}
                <th>Qty {!gInvoice&&<span className="ag-sale-required" aria-hidden="true">*</span>}</th>
                {(gInvoice || extra.unit) && <th>Unit</th>}
                <th>
                  Price/Unit (₹) {!gInvoice&&<span className="ag-sale-required" aria-hidden="true">*</span>}
                  {gInvoice?<select className="ag-bl-taxmode" aria-label="Price includes tax or not" disabled={!gstEnabled} value={bill.priceMode} onChange={e=>set({priceMode:e.target.value as Bill["priceMode"]})}><option value="with">With Tax</option><option value="without">Without Tax</option></select>:<MuseSelect label="Price includes tax or not" title="PRICE WITH OR WITHOUT TAX" value={bill.priceMode} options={[{value:"with",label:"With Tax"},{value:"without",label:"Without Tax"}]} disabled={!gstEnabled} compact onChange={v=>set({priceMode:v as Bill["priceMode"]})}/> }
                </th>
                {(gInvoice || extra.tax) && <><th>Tax %</th><th>Tax Amount</th></>}
                {gInvoice && extra.brand && <th>Brand</th>}{gInvoice && extra.packSize && <th>Pack Size</th>}{extra.hsn && <th>HSN</th>}{extra.stock && <th>Stock</th>}{extra.purchaseRate && <th>Purchase Rate</th>}{showDiscountColumn && <th>Dis %</th>}
                <th className="ag-bl-amount-head">
                  Amount (₹) <small>{!gstEnabled ? "No GST" : withTax ? "with GST" : "without GST"}</small>
                </th>
                {gInvoice && <th aria-label="Remove" />}
              </tr>
            </thead>
            <tbody>
              {items.map((item, index) => {
                const product = find(item.product);
                const kind = kindOf(item.product);
                const short = !imported&&items.filter(entry=>entry.product===item.product).reduce((sum,entry)=>sum+num(entry.qty),0)>num(product?.stock)+originalLines.filter(line=>line.product===item.product).reduce((sum,line)=>sum+num(line.qty),0);
                const listId = `bl-batches-${index}`;
                return (
                  <tr key={historicalRow?index:`${item.product}-${item.batch}-${index}`}>
                    <td className="ag-bl-no">{index + 1}</td>
                    <td className="ag-bl-item" onClick={() => { setFinderOpen(true); searchRef.current?.focus(); }} title="Search products">
                      <div className="ag-sale-grid-product">
                      {!gInvoice&&<span className={`ag-sale-category-icon ag-sale-category-${kind.toLowerCase()}`}>{kind==="Fertilizer"?<Sprout size={15}/>:kind==="Pesticide"?<FlaskConical size={15}/>:kind==="Seed"?<Wheat size={15}/>:<Box size={15}/>}</span>}
                      <span className="ag-sale-grid-product-text">
                        <b>{item.product}</b>
                        <small>
                          {[!gInvoice?kind:"",text(product?.packSize),!gInvoice&&!historicalRow?`${sellableRemaining(item.product)} sellable left`:""].filter(Boolean).join(" · ")}
                          {Boolean(product?.restricted) && ", restricted"}
                          {short && <em className="ag-tone-bad">, only {num(product?.stock)} in stock</em>}
                        </small>
                      </span>
                      {!gInvoice&&<button type="button" className="ag-sale-inline-remove" data-historical-edit={canEditHistorical&&historicalDraft?.items[index]?.newProduct?true:undefined} title={historicalRow&&!historicalDraft?.items[index]?.newProduct?"Use Sale Return to remove saved item":`Remove ${item.product}`} aria-label={`Remove ${item.product}`} onClick={event=>{event.stopPropagation();removeProduct(index);}}><Trash2 size={15}/></button>}
                      </div>
                    </td>
                    {showBrandColumn&&<td>{historicalEditing&&imported?<input aria-label={`Company of ${item.product}`} data-historical-edit={historicalItemEditable("company")?true:undefined} maxLength={150} value={item.company} placeholder="Company" onChange={e=>editHistoricalItem(index,"company",e.target.value)}/>:text(product?.brand)||item.company||"—"}</td>}{showPackColumn&&<td>{text(product?.packSize)||"—"}</td>}
                    {extra.category && <td>{text(product?.category) || kind}</td>}
                    {extra.code && <td>{text(product?.barcode) || text(product?.hsn) || "-"}</td>}
                    {extra.description && (
                      <td>
                        <input aria-label={`Description of ${item.product}`} value={item.description ?? ""} data-historical-edit={historicalItemEditable("description")?true:undefined} maxLength={150} placeholder="Description" onChange={(event) => historicalRow?editHistoricalItem(index,"description",event.target.value):patch(index, { description: event.target.value })} />
                      </td>
                    )}
                    {gInvoice ? <td>{text(product?.hsn) || "-"}</td> : extra.cases && (
                    <td>
                      <input
                        aria-label={`Cases of ${item.product}`}
                        className="ag-r"
                        type="number"
                        min="0"
                        value={item.cases}
                        placeholder="0"
                        onChange={(event) => {
                          const cases = event.target.value === "" ? "" : num(event.target.value);
                          const perCase = num(product?.perCase);
                          // When the product has a case size, cases set the quantity.
                          patch(index, { cases, ...(perCase > 0 && cases !== "" ? { qty: cases * perCase } : {}) });
                        }}
                      />
                    </td>
                    )}
                    {showBatchColumn&&<td>
                      <input aria-label={`Batch number of ${item.product}`} list={historicalRow?undefined:listId} value={item.batch} data-historical-edit={historicalItemEditable("batch",index)?true:undefined} maxLength={150} placeholder="Batch no." onChange={(event) => historicalRow?editHistoricalItem(index,"batch",event.target.value):patch(index, { batch: event.target.value, ...fromBatch(item.product, event.target.value) })} />
                      <datalist id={listId}>
                        {batchesOf(item.product).map((b) => (
                          <option key={b.id} value={text(b.batchNo)}>
                            {num(b.qty)} left, expires {date(b.expiryDate)}
                          </option>
                        ))}
                      </datalist>
                    </td>}
                    {!gInvoice && extra.lot && (
                    <td>
                      <input aria-label={`Lot number of ${item.product}`} value={item.lot} data-historical-edit={historicalItemEditable("lot")?true:undefined} maxLength={150} placeholder="Lot" onChange={(event) => historicalRow?editHistoricalItem(index,"lot",event.target.value):patch(index, { lot: event.target.value })} />
                    </td>
                    )}
                    {(gInvoice || extra.expiry) && <td className={item.exp && daysUntil(item.exp) < 0 ? "ag-bl-cell-bad" : item.exp && daysUntil(item.exp) <= 60 ? "ag-bl-cell-warn" : ""}>
                      {historicalEditing?<div data-historical-tools={historicalItemEditable("expiry",index)?true:undefined}><MuseDatePicker label={`Expiry date of ${item.product}`} value={item.exp||""} max={null} allowClear className="ag-sale-grid-calendar" onChange={v=>editHistoricalItem(index,"expiry",v)}/></div>:gInvoice ? <input className="ag-bl-date" aria-label={`Expiry date of ${item.product}`} type="date" value={item.exp} onChange={(event) => patch(index, { exp: event.target.value })} /> : <MuseDatePicker label={`Expiry date of ${item.product}`} value={item.exp||""} max={null} allowClear className="ag-sale-grid-calendar" onChange={v=>patch(index,{exp:v})}/>}
                    </td>}
                    {(gInvoice || extra.mfg) && <td>
                      {historicalEditing?<div data-historical-tools={historicalItemEditable("mfg",index)?true:undefined}><MuseDatePicker label={`Manufacturing date of ${item.product}`} value={item.mfg||""} max={bill.date||today} allowClear className="ag-sale-grid-calendar" onChange={v=>editHistoricalItem(index,"mfg",v)}/></div>:gInvoice ? <input className="ag-bl-date" aria-label={`Manufacturing date of ${item.product}`} type="date" max={today} value={item.mfg} onChange={(event) => patch(index, { mfg: event.target.value })} /> : <MuseDatePicker label={`Manufacturing date of ${item.product}`} value={item.mfg||""} max={today} allowClear className="ag-sale-grid-calendar" onChange={v=>patch(index,{mfg:v})}/>}
                    </td>}
                    {gInvoice && <td>
                      <input aria-label={`Company of ${item.product}`} value={item.company} placeholder="Company" onChange={(event) => patch(index, { company: event.target.value })} />
                    </td>}
                    <td className={short ? "ag-bl-cell-bad" : ""}>
                      <span className="ag-qty-stepper" onClick={() => setFinderOpen(false)} onFocus={() => setFinderOpen(false)}>
                        <button type="button" aria-label={`Decrease qty of ${item.product}`} data-historical-edit={canEditHistorical?true:undefined} onClick={() => historicalRow?editFinancialField(index,"qty",String(Math.max(1,num(item.qty)-1))):changeQuantity(index, Math.max(0,num(item.qty)-1))}><Minus size={12} /></button>
                        <input aria-label={`Qty of ${item.product}`} className="ag-bl-strong" type="number" inputMode="decimal" min="0" value={historicalEditing?historicalDraft?.items[index]?.qty??item.qty:item.qty} data-historical-edit={canEditHistorical?true:undefined} onFocus={event=>{event.currentTarget.dataset.prevQty=event.currentTarget.value;}} onChange={(event) => historicalRow?editFinancialField(index,"qty",event.target.value):patch(index, { qty: num(event.target.value) })} onBlur={event=>{if(!historicalRow&&event.currentTarget.dataset.prevQty!==event.currentTarget.value){const problem=saleBatchStockProblem(saleBatches,items,originalLines);if(problem)notify(problem);else if(num(event.currentTarget.value)<=0)notify("Quantity must be greater than zero.");else if(items.filter(i=>i.product===item.product).reduce((n,i)=>n+num(i.qty),0)>num(find(item.product)?.stock)+originalLines.filter(l=>l.product===item.product).reduce((n,l)=>n+num(l.qty),0))notify(`Quantity exceeds available stock for ${item.product}. Reduce quantity.`);else notify(`${item.product} quantity updated to ${event.currentTarget.value}`);}}} />
                        <button type="button" aria-label={`Increase qty of ${item.product}`} data-historical-edit={canEditHistorical?true:undefined} onClick={() => historicalRow?editFinancialField(index,"qty",String(num(item.qty)+1)):changeQuantity(index,num(item.qty)+1)}><Plus size={12} /></button>
                      </span>
                    </td>
                    {(gInvoice || extra.unit) && <td>
                      {gInvoice?<select aria-label={`Unit of ${item.product}`} value={item.unit} onChange={(event) => patch(index, { unit: event.target.value })}>
                        {[...new Set([item.unit, ...UNITS])].map((unit) => (
                          <option key={unit}>{unit}</option>
                        ))}
                      </select>:<MuseSelect label={`Unit of ${item.product}`} value={item.unit} options={[...new Set([item.unit,...UNITS])]} compact onChange={v=>patch(index,{unit:v})}/>}
                    </td>}
                    <td>
                      <input aria-label={`Price of ${item.product}`} className="ag-r" type="number" min="0" step="0.01" value={historicalEditing?historicalDraft?.items[index]?.rate??shownPrice(item):shownPrice(item)} data-historical-edit={canEditHistorical?true:undefined} onChange={(event) => historicalRow?editFinancialField(index,"rate",event.target.value):patch(index, { price: typedPrice(item, num(event.target.value)) })} />
                    </td>
                    {(gInvoice || extra.tax) && <><td>
                      {gInvoice?<select aria-label={`Tax rate of ${item.product}`} disabled={!gstEnabled} value={String(effectiveGst(item))} onChange={(event) => patch(index, { gst: num(event.target.value) })}>
                        {[...new Set([String(effectiveGst(item)), ...GST_RATES])].map((rate) => (
                          <option key={rate} value={rate}>
                            {rate}%
                          </option>
                        ))}
                      </select>:<MuseSelect label={`Tax rate of ${item.product}`} disabled={!gstEnabled} value={String(effectiveGst(item))} options={[...new Set([String(effectiveGst(item)),...GST_RATES])].map(rate=>({value:rate,label:rate+"%"}))} compact onChange={v=>patch(index,{gst:num(v)})}/>}
                    </td>
                    <td className="ag-r ag-num">{money(round2(netOf(item) - taxableItem(item)))}</td></>}
                    {gInvoice && extra.brand && <td>{text(product?.brand) || "-"}</td>}
                    {gInvoice && extra.packSize && <td>{text(product?.packSize) || "-"}</td>}
                    {extra.hsn && <td>{text(product?.hsn) || "-"}</td>}
                    {extra.stock && <td className="ag-r">{num(product?.stock)}</td>}
                    {extra.purchaseRate && <td className="ag-r ag-num">{money(product?.purchasePrice)}</td>}
                    {showDiscountColumn && (
                      <td>
                        <input aria-label={`Discount of ${item.product}`} className="ag-r" type="number" min="0" max="100" value={item.discount ?? ""} placeholder="0" onChange={(event) => patch(index, { discount: num(event.target.value) })} />
                      </td>
                    )}
                    <td className="ag-bl-amount ag-num">{money(round2(!gstEnabled || withTax ? netOf(item) : taxableItem(item)))}</td>
                    {gInvoice&&<td className="ag-bl-del">
                      <button type="button" aria-label={`Remove ${item.product}`} onClick={() => removeProduct(index)}>
                        <Trash2 size={15} />
                      </button>
                    </td>}
                  </tr>
                );
              })}
              {items.length > 0 && (
                <tr className="ag-bl-blankrow">
                  {blankCells(items.length+1)}
                </tr>
              )}
              {items.length === 0 &&
                [1, 2].map((n) => (
                  <tr key={n} className="ag-bl-blankrow">
                    {blankCells(n)}
                  </tr>
                ))}
            </tbody>
            {gInvoice && items.length > 0 && (
              <tfoot>
                <tr>
                  <td colSpan={2 + Number(Boolean(extra.category)) + Number(Boolean(extra.code)) + Number(Boolean(extra.description))}>
                    <button type="button" className="ag-bl-addrow" onClick={() => { setFinderOpen(true); searchRef.current?.focus(); }}>
                      ADD ROW
                    </button>
                    <span className="ag-bl-totalword">TOTAL</span>
                  </td>
                  <td className="ag-r">{gInvoice ? "" : items.reduce((s, item) => s + num(item.cases), 0) || ""}</td>
                  <td colSpan={gInvoice ? 4 : 5} />
                  <td className="ag-r">{items.reduce((s, item) => s + num(item.qty), 0)}</td>
                  <td colSpan={3} />
                  <td className="ag-r ag-num">{money(round2(gst))}</td>
                  {extra.brand && <td />}{extra.packSize && <td />}{extra.hsn && <td />}{extra.stock && <td />}{extra.purchaseRate && <td />}{extra.discount && <td />}
                  <td className="ag-bl-amount ag-num">{money(round2(withTax ? gross : subtotal))}</td>
                  <td />
                </tr>
              </tfoot>
            )}
          </table>
        </div>

        {(items.length === 0 || !gInvoice) && (
          <div className="ag-bl-addrowbar" data-historical-tools={imported&&!historicalLocked?true:undefined}>
            <button type="button" className="ag-bl-addrow" onClick={() => { setFinderOpen(true); searchRef.current?.focus(); }}>
              {gInvoice ? "ADD ROW" : "+ Click to add another product or press Enter"}
            </button>
            <span className="ag-grow"/><b className="ag-num">{gInvoice?"0":`Total Qty: ${totalQty} | Total Weight: ${weightKg?`${weightKg.toLocaleString("en-IN",{maximumFractionDigits:2})} kg`:"—"}`}</b>
          </div>
        )}

        </div>
        {/* ---------- Payment and totals ---------- */}
        {!gInvoice && <div className="ag-muse-bottom">
          {accountCheckout ? <>
            {paymentPanel}
            <section className="ag-muse-account-notes">
              <div className="ag-muse-account"><h2><span className="ag-muse-icon blue"><BookOpen size={16}/></span> Farmer Account</h2>{accountLedger}</div>
              {notesPanel}
            </section>
            {summaryPanel}
          </> : activeSaleTheme === "combined" ? <>{notesPanel}{paymentPanel}{summaryPanel}</> : <>{paymentPanel}{notesPanel}{summaryPanel}</>}
        </div>}
        <div className="ag-bl-foot">
          <div className="ag-bl-pay">
            <div className="ag-bl-exact-bottom">
              <button type="button" className="ag-btn ag-btn-outline" onClick={() => setDescOpen(!descOpen)}>
                <Plus size={15} /> ADD DESCRIPTION
              </button>
              {gInvoice ? null : (
              <label className="ag-btn ag-btn-outline ag-bl-image">
                <ImagePlus size={15} /> {bill.imageName ? bill.imageName : "ADD IMAGE"}
                <input type="file" accept="image/*" hidden onChange={(event) => set({ imageName: event.target.files?.[0]?.name ?? "" })} />
              </label>
              )}
              {gInvoice ? null : (
              <label className="ag-bl-copies">
                <span>No. of copies</span>
                <select value={bill.copies || "Original"} onChange={(event) => set({ copies: event.target.value })}>
                  <option>Original</option>
                  <option>Duplicate</option>
                  <option>Triplicate</option>
                  <option>Original + Duplicate</option>
                </select>
              </label>
              )}
            </div>
            {descOpen && (
              <textarea aria-label="Description" rows={2} value={bill.description ?? ""} placeholder="Description / notes on the bill" onChange={(event) => set({ description: event.target.value })} />
            )}
            <h2>Payment</h2>
            <div className="ag-segment ag-segment-wrap">
              {[...PAY_MODES.slice(0, 4), "Credit"].map((option) => (
                <label key={option} className={bill.payMode === option ? "ag-on" : ""}>
                  <input type="radio" name="sb-pay" checked={bill.payMode === option} onChange={() => set({ payMode: option })} />
                  {option === "Cash" ? <Banknote size={16} /> : option === "UPI" ? <Smartphone size={16} /> : option === "Card" ? <CreditCard size={16} /> : option === "Bank transfer" ? <Landmark size={16} /> : <NotebookText size={16} />}
                  {option === "Credit" ? "Credit" : option}
                </label>
              ))}
            </div>
            {bill.payMode === "Credit" ? (
              <p className="ag-sb-result ag-tone-warn">The full {money(total)} goes to the customer's ledger as due.</p>
            ) : (
              <>
                <div className="ag-bl-received">
                  <label htmlFor="bl-received">Amount received</label>
                  <input id="bl-received" type="number" min="0" value={bill.received ?? defaultTender} onChange={(event) => set({ received: event.target.value === "" ? 0 : num(event.target.value) })} />
                  <div className="ag-sb-quick">
                    <button onClick={() => set({ received: null })}>Exact</button>
                    {[...new Set([100, 500, 2000].map((note) => Math.ceil(total / note) * note))].filter((amount) => amount > total).slice(0, 2).map((amount) => (
                      <button key={amount} onClick={() => set({ received: amount })}>
                        {money(amount)}
                      </button>
                    ))}
                  </div>
                </div>
                <p className={`ag-sb-result ${balance > 0 ? "ag-tone-warn" : "ag-tone-good"}`}>
                  {balance > 0 ? `${money(balance)} goes to the customer's ledger as due.` : change > 0 ? `Return ${money(change)} to the customer.` : "Paid in full."}
                </p>
              </>
            )}
            {gInvoice ? null : (
            <div className="ag-bl-splitpay">
              <span>Split payment</span>
              <label>Cash<input type="number" min="0" value={bill.payCash ?? ""} placeholder="0" onChange={(e)=>set({payCash:e.target.value===""?null:num(e.target.value)})} /></label>
              <label>UPI<input type="number" min="0" value={bill.payUpi ?? ""} placeholder="0" onChange={(e)=>set({payUpi:e.target.value===""?null:num(e.target.value)})} /></label>
              <b>Credit {money(balance)}</b>
              {splitPay && <button type="button" onClick={()=>set({payCash:null,payUpi:null})}>Clear split</button>}
            </div>
            )}
            {restricted.length > 0 && (
              <label className="ag-notice ag-notice-bad">
                <input type="checkbox" checked={bill.restrictedOk} onChange={(event) => set({ restrictedOk: event.target.checked })} />
                <span>
                  <b>{restricted.map((item) => item.product).join(", ")} is a restricted product.</b> I have checked that this buyer is allowed to buy it.
                </span>
              </label>
            )}
            {overLimit && (
              <p className="ag-notice ag-notice-warn">
                This bill takes {displayPartyName(bill.customer)} over the credit limit of {money(party?.creditLimit)}.
                <label style={{ display: "flex", gap: 8, marginTop: 6 }}>
                  <input type="checkbox" checked={Boolean(bill.creditOverride)} onChange={(e) => set({ creditOverride: e.target.checked })} />
                  Owner approved — save over the credit limit
                </label>
              </p>
            )}
          </div>

          <div className="ag-bl-totals">
            <dl>
              <div>
                <dt>{gstEnabled ? "Subtotal without GST" : "Subtotal (No GST)"}</dt>
                <dd>{money(round2(subtotal))}</dd>
              </div>
              <div>
                <dt>
                  {!gstEnabled ? "GST (optional, off)" : interState ? "IGST" : "GST (CGST and SGST)"}{" "}
                  <button
                    type="button"
                    className={`ag-bl-gst-small${gstEnabled ? " ag-on" : ""}`}
                    aria-pressed={gstEnabled}
                    title="GST optional — tap to turn GST on or off for this bill"
                    disabled={gInvoice}
                    onClick={() => set({ gstEnabled: !gstEnabled,gstManuallySelected:true, ...(gstEnabled ? { priceMode: "with" as const } : {}) })}
                  >
                    GST {gstEnabled ? "ON" : "OFF"}
                  </button>
                </dt>
                <dd>{money(round2(gst))}</dd>
              </div>
              <div>
                <dt>
                  <label htmlFor="sb-discount">Discount</label>
                </dt>
                <dd className="ag-sb-discount">
                  <span className="ag-segment">
                    {(["₹", "%"] as const).map((kind) => (
                      <label key={kind} className={bill.discountKind === kind ? "ag-on" : ""}>
                        <input type="radio" name="sb-disc-kind" checked={bill.discountKind === kind} onChange={() => set({ discountKind: kind })} />
                        {kind}
                      </label>
                    ))}
                  </span>
                  <input id="sb-discount" type="number" min="0" value={bill.discountValue || ""} placeholder="0" onChange={(event) => set({ discountValue: num(event.target.value) })} />
                </dd>
              </div>
              {gInvoice ? null : (
              <div>
                <dt>
                  <label htmlFor="bl-interest">Interest</label>
                </dt>
                <dd className="ag-bl-interest">
                  <input id="bl-interest" type="number" min="0" value={bill.interest || ""} placeholder="0" onChange={(event) => set({ interest: num(event.target.value) })} />
                  <select aria-label="Interest type" value={bill.interestKind || "NONE"} onChange={(event) => set({ interestKind: event.target.value })}>
                    <option>NONE</option>
                    <option value="₹">₹ Amount</option>
                    <option value="%">% Percent</option>
                  </select>
                  <b className="ag-num">{money(interestAmt)}</b>
                </dd>
              </div>
              )}
              <div>
                <dt>
                  <label className="ag-bl-roundoff">
                    <input type="checkbox" checked={bill.roundOffOn !== false} onChange={(event) => set({ roundOffOn: event.target.checked })} /> Round Off
                  </label>
                </dt>
                <dd>{roundOff > 0 ? `+ ${money(roundOff)}` : roundOff < 0 ? `− ${money(-roundOff)}` : money(0)}</dd>
              </div>
            </dl>
            
            <div className="ag-sb-grand">
              <span>Total</span>
              <b>{money(total)}</b>
            </div>
          </div>
        </div>
      </section>
      {!gInvoice && <section className="ag-muse-details ag-sale-advanced" data-historical-tools={canEditHistorical?true:undefined}>
        <button type="button" data-historical-nav={historicalRow?true:undefined} aria-expanded={detailsOpen} onClick={()=>setDetailsOpen(!detailsOpen)}>
          <span className="ag-muse-icon amber"><Settings size={17}/></span> Bill Details &amp; Settings
          <small>Time · Sale type · Interest · Print copies · Attachment</small><span className="ag-grow"/><ChevronDown size={16}/>
        </button>
        {detailsOpen && <div className="ag-muse-settings">
          <div className="ag-muse-settings-grid">
            <label><Clock3 size={14}/> Bill time (IST){imported&&!canEditHistorical?<span><b>{billTimeValue||"Not recorded"}</b></span>:<><span><input aria-label="Bill time (IST)" type="time" value={billTimeValue} onChange={e=>changeBillTime(e.target.value)}/><button type="button" onClick={resumeBillTime}>{billTimeLive?"Now IST":bill.date===today&&!editingRow?"Use live":"Now IST"}</button></span><small className={billTimeLive?"ag-sale-time-live":"ag-sale-time-fixed"}>{billTimeLive?<><i/> Live · <LiveIstClock seconds/></>:editingRow?"Saved / manually selected time":bill.date!==today?"Historical bill time":"Manual time · use live to resume"}</small></>}</label>
            <label><Package size={14}/> Sale type<MuseSelect label="Sale type" value={bill.saleType} options={["Retail","Wholesale"]} onChange={v=>set({saleType:v})}/></label>
            <label><MapPin size={14}/> Place of supply<MuseSelect label="Place of supply" value={bill.place} options={[...new Set([homeState,...STATES])]} onChange={v=>set({place:v})}/></label>
            <label><Banknote size={14}/> Interest <span>
              <input aria-label="Interest amount" type="number" min="0" max={bill.interestKind==="%"?100:undefined} step="0.01" disabled={!!historicalRow||!bill.interestKind||bill.interestKind==="NONE"} value={bill.interestKind==="NONE"?0:bill.interest??0} onChange={e=>set({interest:Number(e.target.value)})}/>
              <MuseSelect label="Interest type" disabled={!!historicalRow} value={bill.interestKind||"NONE"} options={[{value:"NONE",label:"None"},{value:"₹",label:"₹ fixed"},{value:"%",label:"% rate"}]} compact onChange={v=>{if(v!==bill.interestKind)set({interestKind:v,interest:0});}}/>
            </span>{saleInterestProblem(bill.interestKind,Number(bill.interest??0))?<small role="status" className="ag-advanced-error">{saleInterestProblem(bill.interestKind,Number(bill.interest??0))}</small>:<small>{historicalRow?"Add interest in Collect Payment.":`Interest charge: ${money(interestAmt)}`}</small>}</label>
            <label><ReceiptText size={14}/> Round off<button type="button" className="ag-muse-toggle" disabled={!!historicalRow} aria-pressed={bill.roundOffOn!==false} onClick={()=>set({roundOffOn:bill.roundOffOn===false})}>{bill.roundOffOn!==false?`On (${roundOff.toFixed(2)})`:"Off — exact paise"}</button></label>
            <label><Printer size={14}/> Print copies<MuseSelect label="No. of copies" value={bill.copies||"Original"} options={[{value:"Original",label:"Original · 1 copy"},{value:"Duplicate",label:"Duplicate · 1 copy"},{value:"Original + Duplicate",label:"Original + Duplicate · 2 copies"},{value:"Triplicate",label:"Triplicate · 3 copies"}]} onChange={v=>set({copies:v})}/></label>
          </div>
          <div className="ag-muse-settings-actions">
            <label className="ag-btn ag-btn-outline ag-advanced-attach"><ImagePlus size={17}/> {bill.imageName||"Attach image"}<input type="file" aria-label="Attach bill image" accept="image/*" hidden onChange={e=>{attachImage(e.target.files?.[0]);e.currentTarget.value="";}}/></label>
            {bill.imageData&&<div className="ag-muse-attachment"><img src={bill.imageData} alt="Bill attachment"/><button type="button" className="ag-btn ag-btn-outline" onClick={removeBillAttachment}><X size={14}/> Remove</button></div>}
            <span className="ag-grow"/>
            <button type="button" className="ag-btn ag-btn-outline ag-advanced-copy" onClick={async()=>{try{await navigator.clipboard.writeText(shareText);notify("Draft summary copied");}catch{notify("Unable to copy the draft summary. Try again.");}}}><FileText size={16}/> Copy draft summary</button>
            {farmerPhone&&!imported?<a className="ag-btn ag-btn-outline ag-advanced-share" href={`https://wa.me/${farmerPhone.digits}?text=${encodeURIComponent(shareText)}`} target="_blank" rel="noopener noreferrer"><Share2 size={16}/> WhatsApp draft</a>:<button type="button" className="ag-btn ag-btn-outline ag-advanced-share" disabled title="Enter a valid mobile number to share"><Share2 size={16}/> WhatsApp draft</button>}
          </div>
        </div>}
      </section>}
      {!gInvoice&&draftLowStock.length>0&&<div className="ag-sale-low-stock" role="status"><b>Low stock after this bill</b><span>{draftLowStock.map(p=>`${p.name} — ${p.remaining} ${p.unit} left (reorder ${p.reorder})`).join(" · ")}</span></div>}
      {addFirmOpen&&<FirmSetupDialog existingNames={billingFirms.map(f=>f.label)} onClose={()=>setAddFirmOpen(false)} onSave={addBillingFirm}/>}
      {moreOpen&&<Modal title="Configure grid fields" onClose={()=>setMoreOpen(false)} footer={<><button type="button" className="ag-btn ag-btn-outline" onClick={()=>{changeGridFields(gInvoice?{}:standardSaleGridFields());notify("Standard grid fields restored");}}>Reset to standard fields</button><button type="button" className="ag-btn ag-btn-primary" onClick={()=>setMoreOpen(false)}>Done</button></>}><div className="ag-sale-field-settings"><div className="ag-sale-fields-head"><span><Layers size={19}/></span><div><b>Make your billing grid work for you</b><small>Choose fields to display. Preferences are saved for this firm.</small></div><strong>{gridFieldCount}/{gridFields.length} on</strong></div><div className="ag-sale-field-options">{gridFields.map(([key,label])=>{const checked=key==="batch"?showBatchColumn:Boolean(extra[key]);const required=key==="batch"&&items.some(item=>!text(item.batch).trim());return <label className={checked?"ag-on":""} key={key}><input type="checkbox" checked={checked} disabled={required} onChange={e=>changeGridField(key,e.target.checked)}/><b>{label}</b><small>{required?"Required":checked?"In grid":"Add"}</small></label>})}</div></div></Modal>}
      {!gInvoice && <div className="ag-muse-page-foot"><span>{check()||"Ready to save · Stock updates when bill is saved"}</span><b>Items: {items.length} | Farmer: {walkIn?"—":bill.customer} | Total: {money(total)}</b></div>}

      {!editingRow && bill.date < today && items.length > 0 && !bill.held && (
        <p className="ag-form-alert" role="alert">
          Old draft from {date(bill.date)} — check items before saving.{" "}
          <button type="button" className="ag-link" onClick={() => set({ date: today, time: istTime(),timeManuallySelected:false })}>Use today {date(today)}</button>{" "}
          <button type="button" className="ag-link" onClick={() => askClose(bill, "old draft")}>Discard draft</button>
        </p>
      )}
      {error && (
        <p className="ag-form-alert" role="alert">
          {error}
        </p>
      )}

      {/* ---------- Required audit reason, at the end of the bill ---------- */}
      {historicalRow&&historicalEditing&&<div className="ag-muse-edit-banner ag-history-edit-form ag-history-edit-final" data-historical-edit><label style={{flex:"1 1 260px",display:"grid",gap:3}}><b>Reason for change <span style={{color:"#c52222"}}>*</span></b><input id="ag-historical-edit-reason" aria-label="Reason for correction" maxLength={240} value={historicalDraft?.reason??""} disabled={historicalPending} onChange={e=>{setHistoricalDraft(d=>d?{...d,reason:e.target.value}:d);setHistoricalError("");}} placeholder="Why are you editing this bill?"/></label><button className="ag-btn ag-btn-primary" type="button" disabled={historicalPending} onClick={saveHistorical}><Save size={16}/> {historicalPending?"Saving…":"Save changes"}</button>{historicalLocked&&<small>For saved returns, use the return screen to correct quantities.</small>}{historicalQuote?.financial&&<div className="ag-history-edit-totals"><span><small>Bill amount</small><b>{money(totalsOf(historicalRow).total)} → {money(totalsOf(projectedRow??historicalRow).total)}</b></span><span><small>Amount due</small><b>{money(ledgerBill(historicalRow).due)} → {money(ledgerBill(projectedRow??historicalRow).due)}</b></span></div>}{(historicalError||historicalQuote?.problem&&historicalQuote.problem!=="No bill details changed.")&&<p role="alert" className="ag-form-alert" style={{flexBasis:"100%"}}>{historicalError||historicalQuote?.problem}</p>}</div>}
      {/* ---------- Actions ---------- */}
      <footer className="ag-sb-bar ag-bl-bar">
        <span className="ag-bl-will ag-grow">
          {parts.length === 0 ? "Add items to start the bill." : check() || (walkIn ? "Counter sale — select farmer for credit." : "Ready to save.")}
        </span>
        <button className="ag-btn ag-btn-outline" onClick={holdBill}>Hold bill</button>
        <button className="ag-btn ag-btn-outline" type="button" data-historical-edit={canEditHistorical?true:undefined} onClick={() => historicalRow?saveHistorical():save(false)}>
          <Save size={17} /> {historicalRow?(historicalEditing?"Save changes":"View only"):editingRow?"Save changes":"Save only"}
        </button>
        <div className="ag-bl-sharewrap">
          <button type="button" className="ag-btn ag-btn-outline" aria-expanded={shareOpen} onClick={() => { setFarmerOpen(false); setPlusOpen(false); setMoreOpen(false); setShareOpen(!shareOpen); }}>
            <Share2 size={16} /> Share <ChevronDown size={15} />
          </button>
          {shareOpen && (
            <div className="ag-bl-sharemenu" role="menu">
              <a href={farmerPhone?`https://wa.me/${farmerPhone.digits}?text=${encodeURIComponent(shareText)}`:undefined} aria-disabled={!farmerPhone} target="_blank" rel="noreferrer" onClick={() => setShareOpen(false)}>
                WhatsApp
              </a>
              <button
                type="button"
                onClick={() => {
                  void navigator.clipboard?.writeText(shareText);
                  notify("Bill summary copied");
                  setShareOpen(false);
                }}
              >
                Copy summary
              </button>
              <button type="button" onClick={() => { setShareOpen(false); save(true); }}>
                Save and print
              </button>
            </div>
          )}
        </div>
        <button className="ag-btn ag-btn-primary ag-sb-save" type="button" onClick={() => save(true)}>
          <Save size={17} /> {gInvoice ? "Save G-Invoice" : "Save"} <kbd>F9</kbd>
        </button>
      </footer>

      {batchPick && (() => {
        const batches = pickerBatches(batchPick.name);
        const product=find(batchPick.name), price=num(product?.sellPrice);
        const picked = batches.map(batch=>({batch,qty:Math.min(pickerRemaining(batch),Math.max(0,num(batchPick.qtys[text(batch.id)])))})).filter(pick=>pick.qty>0);
        const selectedQty=picked.reduce((sum,pick)=>sum+pick.qty,0), available=pickerAvailable(batchPick.name,batches),unknownStock=imported&&batches.some(b=>b.openingRequired===true);
        const selectedAmount=round2(picked.reduce((sum,p)=>sum+p.qty*pickerRate(p.batch,product),0)), exceeds=!unknownStock&&selectedQty>available+1e-6;
        const setQty=(batch:Row,quantity:number)=>setBatchPick({...batchPick,qtys:{...batchPick.qtys,[text(batch.id)]:Math.max(0,Math.min(pickerRemaining(batch),quantity))}});
        const selectAll=()=>{let remaining=available;const qtys:Record<string,number>={};for(const b of batches){const q=Math.max(0,Math.min(1,pickerRemaining(b),b.openingRequired===true?1:remaining));qtys[text(b.id)]=q;if(b.openingRequired!==true)remaining-=q;}setBatchPick({...batchPick,qtys});};
        return <Modal title="Select batches" onClose={()=>setBatchPick(null)} footer={<><span className="ag-bl-batchpick-total">{picked.length} {picked.length===1?"batch":"batches"} · Total qty {selectedQty} · {money(selectedAmount)}</span><button type="button" className="ag-btn ag-btn-cancel" onClick={()=>{setBatchPick(null);setFinderOpen(true)}}>Back to products</button><button type="button" className="ag-btn ag-btn-primary" disabled={selectedQty===0||exceeds} onClick={()=>{if(!addBatchRows(batchPick.name,picked))return;setBatchPick(null)}}><Plus size={16}/> Add to Bill ({picked.length} {picked.length===1?"row":"rows"})</button></>}>
        <div className="ag-sale-batch-panel"><div className="ag-sale-batch-product">{text(product?.photo)?<img src={text(product?.photo)} alt="" className="ag-sale-batch-photo"/>:<Layers size={18}/>}<span><b>{batchPick.name}</b><small>{[text(product?.brand),text(product?.packSize),kindOf(batchPick.name)].filter(Boolean).join(" · ")}</small></span></div><div className="ag-sale-batch-toolbar"><span><b>{batches.length} batches · {unknownStock?`${available} recorded · some stock not entered`:`${available} available`} · {imported||workingSale?"Batch-wise rate":`Sale rate ${money(price)}`}</b><small>Earliest expiry first — sell the oldest valid batch first.</small></span><button type="button" onClick={selectAll}>Select all</button><button type="button" onClick={()=>setBatchPick({...batchPick,qtys:{}})}>Clear</button></div>{exceeds&&<p role="alert" className="ag-sale-batch-error">Only {available} units remain across all batches. Reduce your selection.</p>}<div className="ag-sale-batch-scroll"><table className="ag-sale-batch-table"><thead><tr><th aria-label="Select"/><th>Batch no.</th><th>Mfg. date</th><th>Exp. date</th><th>Stock</th><th>Rate</th><th>Qty</th><th>Amount</th></tr></thead><tbody>{batches.map((batch,index)=>{const max=pickerRemaining(batch),quantity=Math.min(max,Math.max(0,num(batchPick.qtys[text(batch.id)]))),left=text(batch.expiryDate)?daysUntil(batch.expiryDate):null,batchPrice=pickerRate(batch,product);return <tr key={batch.id} className={quantity>0?"ag-on":""}><td><input type="checkbox" aria-label={`Select batch ${text(batch.batchNo)}`} checked={quantity>0} onChange={event=>setQty(batch,event.target.checked?Math.min(1,max):0)}/></td><td><b>{text(batch.batchNo)||"Batch not recorded"}</b><small className={index===0&&left!==null?"ag-earliest":""}>{index===0&&left!==null?"Sell first · earliest expiry":text(batch.rack)||""}</small></td><td><b>{batch.mfgDate?date(batch.mfgDate):"—"}</b></td><td><b>{text(batch.expiryDate)?date(batch.expiryDate):"Not recorded"}</b>{left!==null&&<small className={left<=60?"ag-tone-warn":"ag-sale-days-ok"}>{left} days left</small>}</td><td><b>{batch.openingRequired===true?"—":max}</b><small>{batch.openingRequired===true?"Stock not entered":`of ${num(batch.qty)} on hand`}</small></td><td><b>{money(batchPrice)}</b><small>{batch.mrp?`MRP ${money(batch.mrp)}`:""}{batch.purchaseRate?` · Buy ${money(batch.purchaseRate)}`:""}</small></td><td><span className="ag-bl-batchpick-qty"><button type="button" aria-label={`Less qty batch ${text(batch.batchNo)}`} disabled={quantity===0} onClick={()=>setQty(batch,quantity-1)}><Minus size={13}/></button><input type="number" min="0" max={max} value={quantity} aria-label={`Qty batch ${text(batch.batchNo)}`} onChange={event=>setQty(batch,num(event.target.value))}/><button type="button" aria-label={`More qty batch ${text(batch.batchNo)}`} disabled={quantity>=max} onClick={()=>setQty(batch,quantity+1)}><Plus size={13}/></button></span></td><td><b>{quantity?money(round2(quantity*batchPrice)):"—"}</b></td></tr>})}</tbody></table></div></div></Modal>;
      })()}

    </div></>
  );
}
