import {importedPayables} from "./imported-payables";
import {ledgerBill} from "./farmer-ledger-model";
import {historicalCashbookEntries,workingCashTotals} from "./historical-cashbook";
import {historicalGstReport} from "./historical-gst-report";
import {historicalSalesReport} from "./historical-sales-report";
import {historicalReceiptSourceLabel} from "./receipt-print-model";
import {historicalCancellationCashbookEntries} from "./historical-cancel";
import {historicalStockRows,HISTORICAL_STOCK_OPENINGS,HISTORICAL_STOCK_MOVEMENTS} from "./historical-stock";
import {HistoricalStockOverview} from "./historical-stock-screen";
import { verifiedProductReceiptAmounts } from "./product-sales-metrics";
import { loanPostingOf } from "./loan-repayment";
import { FinancialReportSheet } from "./financial-report-sheet";
import {safeCsvCell} from "./spreadsheet-safety";
import {cropMillCashbook} from "./crop-logistics-model";
import {cropIntakeCashbook,cropIntakeBalance,INTAKES} from "./crop-intake-model";
import { isPaddyReceipt, paddyCashbookEntries, paddyPendingPayable } from "./paddy-settlement";
import { isHistoricalPaymentIn } from "./vyapar-test-data";
import { buildSalesIndex,boundedPage } from "./bulk-performance";
import { LiveIstClock } from "./live-clock";
import { returnAvailability } from "./return-plan";
import { dailySalesSummary, postedSalesRows } from "./invoice-grid-utils";
import { ArrowDown, ArrowDownRight, ChartColumn, ChartPie, Check, List, LocateFixed, Sunset, TriangleAlert, ArrowRight, ArrowUpRight, Banknote, Bell, CalendarDays, ChevronDown, Cloud, CloudFog, CloudLightning, CloudRain, CloudSun, Droplets, GripVertical, HandCoins, Landmark, Layers, LayoutGrid, MapPin, Minus, PackagePlus, PartyPopper, Plus, Printer, Search, ShoppingBag, Sprout, Store, ArrowUp, Sun, Sunrise, Tags, Trash2, TrendingUp, Truck, Umbrella, Users, Wallet, Zap } from "lucide-react";
import { SmallCalendar } from "./new-farmer";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { addDays, date, daysUntil, dueOf, lineTax, lineTaxable, linesOf, live, money, moneyShort, nextNumber, num, sum, text, todayIso, totalsOf, uid, productInvoiceAmount, netImportedProductInvoiceAmount, invoiceEmbeddedInterest } from "./format";
import { CATEGORIES, PAY_MODES } from "./modules";
import { buildDoc, statementDoc, statementEntries } from "./print";
import type { ScreenProps } from "./shell";
import type { Line, Row } from "./types";
import { Empty, ExpiryCell, Pill, ProductMark, Stats, pickBatch, priceLine, productSubline } from "./ui";

export type { ScreenProps } from "./shell";

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const weekday = (iso: string) => {
  const [y, m, d] = iso.split("-").map(Number);
  return WEEKDAYS[new Date(y, m - 1, d).getDay()];
};
const stockState = (row: Row) => (num(row.stock) === 0 ? "Out of stock" : num(row.stock) <= num(row.reorder) ? "Low" : "In stock");
const due = (row: Row) => Math.max(0, totalsOf(row).total - num(row.paid));

/* ================================================================== */
/* Dashboard                                                           */
/* ================================================================== */

const pageOnly = () => {
  try {
    window.print();
  } catch {
    // Printing can be blocked inside an embedded preview; nothing else to do.
  }
};

/** Prints the page that is on screen, without the menu and top bar. */
export function PrintPageButton() {
  return (
    <button className="ag-btn ag-btn-soft ag-noprint" onClick={pageOnly}>
      <Printer size={17} /> Print
    </button>
  );
}

const istTime=(d=new Date())=>d.toLocaleTimeString("en-IN",{timeZone:"Asia/Kolkata",hour:"numeric",minute:"2-digit",second:"2-digit",hour12:true}).toLowerCase();

function useCallbackPlace(place:{lat:number;lon:number},setWeather:(w:any)=>void,setStatus:(s:{kind:string;msg:string})=>void){
  return useCallback(async(silent?:boolean)=>{
    if(!silent)setStatus({kind:"loading",msg:"Refreshing weather…"});
    const url=`https://api.open-meteo.com/v1/forecast?latitude=${place.lat}&longitude=${place.lon}&current=temperature_2m,relative_humidity_2m,apparent_temperature,precipitation,wind_speed_10m,wind_gusts_10m,wind_direction_10m,weather_code&hourly=dew_point_2m,soil_moisture_0_to_1cm,soil_moisture_1_to_3cm,soil_moisture_3_to_9cm&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max,sunrise,sunset&forecast_days=5&timezone=Asia%2FKolkata&_=${Date.now()}`;
    const ctrl=new AbortController();const timer=setTimeout(()=>ctrl.abort(),12000);
    try{
      const r=await fetch(url,{cache:"no-store",signal:ctrl.signal});
      if(!r.ok)throw new Error("weather "+r.status);
      const j=await r.json();
      if(!j.current)throw new Error("weather empty");
      const hour=Math.min(23,new Date().getHours());
      const layers=[j.hourly?.soil_moisture_0_to_1cm?.[hour],j.hourly?.soil_moisture_1_to_3cm?.[hour],j.hourly?.soil_moisture_3_to_9cm?.[hour]].filter((x:any)=>typeof x==="number");
      const soil=layers.length?Math.round((layers.reduce((a:number,b:number)=>a+b,0)/layers.length)*1000)/10:undefined;
      const time=(iso?:string)=>iso?new Date(iso).toLocaleTimeString("en-IN",{hour:"numeric",minute:"2-digit",hour12:true}).toLowerCase():"";
      setWeather({temp:j.current?.temperature_2m,feels:j.current?.apparent_temperature,humidity:j.current?.relative_humidity_2m,dew:j.hourly?.dew_point_2m?.[hour],wind:j.current?.wind_speed_10m,gust:j.current?.wind_gusts_10m,rain:j.current?.precipitation,rainChance:j.daily?.precipitation_probability_max?.[0]??0,windDir:j.current?.wind_direction_10m,code:j.current?.weather_code,soil,sunrise:time(j.daily?.sunrise?.[0]),sunset:time(j.daily?.sunset?.[0]),updated:istTime(),forecast:(j.daily?.time??[]).map((day:string,i:number)=>({day,max:Math.round(j.daily.temperature_2m_max[i]),min:Math.round(j.daily.temperature_2m_min[i]),rain:j.daily.precipitation_probability_max?.[i]??0}))});
      setStatus({kind:"ok",msg:""});
    }catch{
      if(!silent)setStatus({kind:"error",msg:"Refresh failed — last data shown"});
    }finally{clearTimeout(timer)}
  },[place.lat,place.lon,setWeather,setStatus]);
}

const wxCondition=(c?:number)=>c===undefined?"—":c===0?"Clear Sky":c<=2?"Partly Cloudy":c===3?"Overcast":c===45||c===48?"Fog":c>=51&&c<=57?"Drizzle":c>=61&&c<=67?"Rain":c>=80&&c<=82?"Rain Showers":c>=95?"Thunderstorm":"Cloudy";
const WxIcon=({code,size=22}:{code?:number;size?:number})=>code===0?<Sun size={size}/>:code!==undefined&&code<=2?<CloudSun size={size}/>:code===45||code===48?<CloudFog size={size}/>:code!==undefined&&code>=95?<CloudLightning size={size}/>:code!==undefined&&code>=51?<CloudRain size={size}/>:<Cloud size={size}/>;
const wxCompass=(d?:number)=>d===undefined?"":["N","NE","E","SE","S","SW","W","NW"][Math.round(d/45)%8];

type WeatherPlace={name:string;lat:number;lon:number;source?:"gps"|"manual"};
const DEFAULT_PLACE:WeatherPlace={name:"Hanamkonda, Warangal",lat:18.0059,lon:79.5582,source:"manual"};
const NEARBY_TOWNS:WeatherPlace[]=[
 {name:"Hanamkonda, Warangal",lat:18.0059,lon:79.5582},{name:"Warangal, Warangal",lat:17.9689,lon:79.5941},
 {name:"Kazipet, Hanamkonda",lat:17.974,lon:79.518},{name:"Dharmasagar, Hanamkonda",lat:17.986,lon:79.448},
 {name:"Parkal, Hanamkonda",lat:18.195,lon:79.703},{name:"Narsampet, Warangal",lat:17.931,lon:79.894},
 {name:"Mulugu, Mulugu",lat:18.19,lon:79.94},{name:"Jangaon, Jangaon",lat:17.723,lon:79.152},
 {name:"Bhupalpally, Jayashankar Bhupalpally",lat:18.432,lon:79.868},{name:"Patancheru, Sangareddy",lat:17.53,lon:78.265},
 {name:"Sangareddy, Sangareddy",lat:17.625,lon:78.091},{name:"Hyderabad, Hyderabad",lat:17.385,lon:78.487},
];
const kmBetween=(a:{lat:number;lon:number},b:{lat:number;lon:number})=>{const r=(d:number)=>d*Math.PI/180;const h=Math.sin(r(b.lat-a.lat)/2)**2+Math.cos(r(a.lat))*Math.cos(r(b.lat))*Math.sin(r(b.lon-a.lon)/2)**2;return 6371*2*Math.asin(Math.sqrt(h))};
const fmtKm=(km:number)=>km<1?`${Math.max(0.1,Math.round(km*10)/10)} km`:km<10?`${Math.round(km*10)/10} km`:`${Math.round(km)} km`;
const loadSavedPlace=():{place:WeatherPlace;saved:boolean}=>{try{if(typeof window==="undefined")return{place:DEFAULT_PLACE,saved:false};const raw=window.localStorage.getItem("agriledger-weather-place");if(!raw)return{place:DEFAULT_PLACE,saved:false};const j=JSON.parse(raw);if(typeof j?.name==="string"&&Number.isFinite(j.lat)&&Number.isFinite(j.lon))return{place:{name:j.name,lat:j.lat,lon:j.lon,source:j.source==="gps"?"gps":"manual"},saved:true}}catch{}return{place:DEFAULT_PLACE,saved:false}};
const savePlace=(p:WeatherPlace)=>{try{window.localStorage.setItem("agriledger-weather-place",JSON.stringify(p))}catch{}};
async function reversePlaceName(lat:number,lon:number):Promise<string|null>{
  const timed=async(url:string)=>{const c=new AbortController();const t=setTimeout(()=>c.abort(),6000);try{const r=await fetch(url,{signal:c.signal});return r.ok?await r.json():null}catch{return null}finally{clearTimeout(t)}};
  const b=await timed(`https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${lat}&longitude=${lon}&localityLanguage=en`);
  const bTown=b?.locality||b?.city; const bDistrict=(b?.localityInfo?.administrative??[]).find((x:any)=>/district/i.test(x?.description??""))?.name;
  if(bTown)return bDistrict&&bDistrict!==bTown?`${bTown}, ${bDistrict}`:bTown;
  const n=await timed(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lon}&zoom=12&addressdetails=1`);
  const a=n?.address; const town=a?.city||a?.town||a?.village||a?.suburb||a?.hamlet||a?.county;
  const district=(a?.state_district||a?.district||a?.county||"").replace(/\s+district$/i,"");
  if(town)return district&&district!==town?`${town}, ${district}`:town;
  const near=[...NEARBY_TOWNS].sort((x,y)=>kmBetween({lat,lon},x)-kmBetween({lat,lon},y))[0];
  return near&&kmBetween({lat,lon},near)<=75?near.name:null;
}

export function Dashboard({ api, go }: ScreenProps) {
  const { store } = api;
  const today = todayIso();
  const [span, setSpan] = useState(7);
  const [viewDate,setViewDate]=useState(todayIso());
  const [cropView,setCropView]=useState<"donut"|"bars"|"trend"|"top">("donut");
  const [seasonView,setSeasonView]=useState<"current"|"prev">("current");
  const [getFilter,setGetFilter]=useState("All"); const [payFilter,setPayFilter]=useState("All");
  const [weather,setWeather]=useState<{temp?:number;feels?:number;humidity?:number;dew?:number;wind?:number;gust?:number;rain?:number;rainChance?:number;windDir?:number;code?:number;soil?:number;sunrise?:string;sunset?:string;updated?:string;forecast:{day:string;max:number;min:number;rain:number}[]}>({forecast:[]});
  const [initialPlace]=useState(loadSavedPlace);
  const [place,setPlace]=useState<WeatherPlace>(initialPlace.place);
  const [placeOpen,setPlaceOpen]=useState(false); const [placeQuery,setPlaceQuery]=useState("");
  const [placeResults,setPlaceResults]=useState<WeatherPlace[]>([]);
  const [placeSearching,setPlaceSearching]=useState(false);
  const [placeStatus,setPlaceStatus]=useState<{kind:""|"loading"|"error"|"ok";msg:string}>({kind:"",msg:""});
  const [weatherStatus,setWeatherStatus]=useState<{kind:string;msg:string}>({kind:"",msg:""});

  const placeAutoTried=useRef(false);
  const placeWrapRef=useRef<HTMLSpanElement>(null);
  const placePopRef=useRef<HTMLSpanElement>(null);
  const placeInputRef=useRef<HTMLInputElement>(null);
  const [placePopStyle]=useState<React.CSSProperties>({visibility:"hidden"});
  useEffect(()=>{
    if(!placeOpen)return;
    const placePop=()=>{
      const wrap=placeWrapRef.current,pop=placePopRef.current;if(!wrap||!pop)return;
      const pill=wrap.getBoundingClientRect();
      const width=Math.min(300,window.innerWidth-24);
      const left=Math.max(12,Math.min(pill.left,window.innerWidth-width-12));
      const height=pop.offsetHeight||320;
      let top=pill.bottom+6;
      if(top+height>window.innerHeight-12)top=Math.max(12,pill.top-height-6);
      pop.style.setProperty("position","fixed","important");pop.style.setProperty("left",left+"px","important");pop.style.setProperty("top",top+"px","important");pop.style.setProperty("width",width+"px","important");pop.style.setProperty("max-height",Math.min(360,Math.max(180,window.innerHeight-top-12))+"px","important");pop.style.setProperty("overflow-y","auto","important");pop.style.setProperty("visibility","visible","important");
    };
    const raf=requestAnimationFrame(()=>{placePop();placeInputRef.current?.focus({preventScroll:true})});
    window.addEventListener("resize",placePop);
    window.addEventListener("scroll",placePop,true);
    return()=>{cancelAnimationFrame(raf);window.removeEventListener("resize",placePop);window.removeEventListener("scroll",placePop,true)};
  },[placeOpen,placeQuery,placeResults,placeStatus]);
  const choosePlace=(p:WeatherPlace,close=true)=>{setPlace(p);savePlace(p);setPlaceQuery("");setPlaceResults([]);if(close)setPlaceOpen(false)};
  const useMyLocation=(auto=false)=>{
    if(!navigator.geolocation){setPlace(DEFAULT_PLACE);savePlace(DEFAULT_PLACE);setPlaceStatus({kind:"error",msg:"Location is not available in this browser. Showing Hanamkonda — search your town below."});return}
    setPlaceStatus({kind:"loading",msg:"Finding your current location…"});
    navigator.geolocation.getCurrentPosition(async(pos)=>{
      const lat=pos.coords.latitude,lon=pos.coords.longitude;
      const gps:WeatherPlace={name:"Current location",lat,lon,source:"gps"};
      setPlace(gps);savePlace(gps);
      const name=await reversePlaceName(lat,lon);
      const named={...gps,name:name||"Current location"};
      setPlace(named);savePlace(named);
      setPlaceStatus({kind:"ok",msg:`Weather loaded for ${named.name}.`});
      if(!auto)setPlaceOpen(false);
    },(err)=>{
      setPlace(DEFAULT_PLACE);savePlace(DEFAULT_PLACE);
      setPlaceStatus({kind:"error",msg:err.code===err.PERMISSION_DENIED?"Location permission denied. Showing Hanamkonda — allow location or search your town below.":"Could not get your location. Showing Hanamkonda — search your town below."});
    },{enableHighAccuracy:true,timeout:10000,maximumAge:60000});
  };
  const [dashQuery,setDashQuery]=useState(""); const [searchOpen,setSearchOpen]=useState(false); const [calOpen,setCalOpen]=useState(false); const [asofCal,setAsofCal]=useState("");
  const [widgetsOpen,setWidgetsOpen]=useState(false); const [bellOpen,setBellOpen]=useState(false); const [firmOpen,setFirmOpen]=useState(false);
  const [celebrationDismissed,setCelebrationDismissed]=useState(()=>{try{return window.localStorage.getItem("agriledger-celebration-dismissed")||""}catch{return""}}); const [celebrationLater,setCelebrationLater]=useState(false);
  const [widgets,setWidgets]=useState<Record<string,boolean>>(()=>{try{return JSON.parse(window.localStorage.getItem("agriledger-dash-widgets")||"{}")}catch{return{}}});
  /* Core widgets are FIXED (always on). Remaining widgets are optional:
     they appear only when selected in Widgets (remembered choice). */
  const FIXED_WIDGETS=new Set(["quick","hero","kpi"]);
  const widgetOn=(k:string)=>FIXED_WIDGETS.has(k)||widgets[k]===true;
  const toggleWidget=(k:string)=>{if(FIXED_WIDGETS.has(k))return;setWidgets(w=>{const next={...w,[k]:w[k]!==true};try{window.localStorage.setItem("agriledger-dash-widgets",JSON.stringify(next))}catch{}return next})};
  const WIDGET_DEFS:[string,string,string][]=[["quick","Quick Actions","Collect, add farmer/product, day report"],["hero","Live Season + Weather","Season hero, forecast and advisory"],["kpi","KPI Cards (by date)","Sales, collections, farmers for the calendar date"],["amountGet","Amount to Get","Money farmers owe you — collect first"],["amountPay","Amount to Pay","Money you owe suppliers — due dates"],["season","Season Progress","Kharif vs Rabi sales and target"],["category","Category-wise Sales","Fertilizer, pesticide, seed share"],["village","Village Dues","Village-wise outstanding and map"],["expiry","Stock Expiry Timeline","Batches expiring soon"],["counter","Today's Counter Sales","Today at the counter"],["profit","Profit This Month","Sales minus purchase cost"],["efficiency","Collection Efficiency","Collected vs billed"],["aging","Credit Aging","Due age buckets"],["cashflow","Cash Flow","Next 7 days"],["balances","Cash / Bank / UPI Balance","Balances"],["gst","GST to Pay","GST collected minus paid"],["attention","Needs Attention","Alerts and actions"],["holidays","Holiday Calendar","Upcoming holidays"]];
  const [widgetOrder,setWidgetOrder]=useState<string[]>(()=>{const keys=WIDGET_DEFS.map(d=>d[0]);try{const saved=JSON.parse(window.localStorage.getItem("agriledger-dash-widget-order")||"[]") as string[];return [...saved.filter(k=>keys.includes(k)),...keys.filter(k=>!saved.includes(k))]}catch{return keys}});
  const [dragWidget,setDragWidget]=useState("");
  const saveWidgetOrder=(next:string[])=>{setWidgetOrder(next);try{window.localStorage.setItem("agriledger-dash-widget-order",JSON.stringify(next))}catch{}};
  const moveWidget=(k:string,dir:number)=>{const i=widgetOrder.indexOf(k),j=i+dir;if(i<0||j<0||j>=widgetOrder.length)return;const next=[...widgetOrder];[next[i],next[j]]=[next[j],next[i]];saveWidgetOrder(next)};
  const dropWidget=(target:string)=>{if(!dragWidget||dragWidget===target)return;const next=widgetOrder.filter(k=>k!==dragWidget);next.splice(next.indexOf(target),0,dragWidget);saveWidgetOrder(next);setDragWidget("")};
  const orderOf=(k:string)=>widgetOrder.indexOf(k)+1;
  const loadWeather=useCallbackPlace(place,setWeather,setWeatherStatus);
  useEffect(()=>{loadWeather();const id=setInterval(()=>{if(!document.hidden)loadWeather(true)},300000);const onFocus=()=>loadWeather(true);const onVis=()=>{if(!document.hidden)loadWeather(true)};window.addEventListener("focus",onFocus);document.addEventListener("visibilitychange",onVis);return()=>{clearInterval(id);window.removeEventListener("focus",onFocus);document.removeEventListener("visibilitychange",onVis)}},[loadWeather]);
  /* Load weather from the current location: first visit (nothing saved)
     or a saved GPS choice refreshes coordinates; a manual town is kept. */
  useEffect(()=>{if(placeAutoTried.current)return;placeAutoTried.current=true;if(!initialPlace.saved||initialPlace.place.source==="gps")useMyLocation(true)},[]);
  /* Escape closes every dashboard popover (Widgets, calendar, bell, firm, place). */
  useEffect(()=>{if(!widgetsOpen&&!calOpen&&!bellOpen&&!firmOpen&&!placeOpen&&!asofCal)return;const key=(e:KeyboardEvent)=>{if(e.key==="Escape"){setWidgetsOpen(false);setCalOpen(false);setBellOpen(false);setFirmOpen(false);setPlaceOpen(false);setSearchOpen(false);setAsofCal("")}};document.addEventListener("keydown",key);return()=>document.removeEventListener("keydown",key)},[widgetsOpen,calOpen,bellOpen,firmOpen,placeOpen,asofCal]);
  useEffect(()=>{const close=()=>{setWidgetsOpen(false);setCalOpen(false);setBellOpen(false);setFirmOpen(false);setPlaceOpen(false)};window.addEventListener("ag-close-dashboard-pops",close);return()=>window.removeEventListener("ag-close-dashboard-pops",close)},[]);
  /* Outside click closes EVERY dashboard dropdown (calendar, widgets,
     bell/notifications, Main Shop, location). Trigger+panel live inside
     .ag-dashd-rel, so any mousedown outside that wrapper closes all.
     Calendar month/year menu (.ag-dd-menu) is portalled to body: keep open. */
  useEffect(()=>{if(!calOpen&&!widgetsOpen&&!bellOpen&&!firmOpen&&!placeOpen&&!searchOpen&&!asofCal)return;const down=(e:MouseEvent)=>{const t=e.target as HTMLElement;if(t.closest(".ag-dd-menu"))return;if(!t.closest(".ag-dashd-rel")){setCalOpen(false);setWidgetsOpen(false);setBellOpen(false);setFirmOpen(false);setPlaceOpen(false);setAsofCal("")}if(!t.closest(".ag-dashd-search"))setSearchOpen(false)};document.addEventListener("mousedown",down);return()=>document.removeEventListener("mousedown",down)},[calOpen,widgetsOpen,bellOpen,firmOpen,placeOpen,searchOpen,asofCal]);
  useEffect(()=>{const q=placeQuery.trim();if(q.length<2){setPlaceResults([]);setPlaceSearching(false);return}setPlaceSearching(true);const t=window.setTimeout(()=>{fetch(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(q)}&count=8&language=en&format=json&countryCode=IN`).then(r=>r.json()).then(j=>{const rows:WeatherPlace[]=(j.results??[]).map((x:any)=>({name:[x.name,x.admin2||x.admin1].filter(Boolean).join(", "),lat:x.latitude,lon:x.longitude,source:"manual" as const}));rows.sort((a,b)=>{const ea=a.name.split(",")[0].toLowerCase()===q.toLowerCase()?0:1;const eb=b.name.split(",")[0].toLowerCase()===q.toLowerCase()?0:1;return ea-eb||kmBetween(place,a)-kmBetween(place,b)});setPlaceResults(rows)}).catch(()=>setPlaceResults([])).finally(()=>setPlaceSearching(false))},300);return()=>window.clearTimeout(t)},[placeQuery,place.lat,place.lon]);
  const invoices = useMemo(()=>postedSalesRows((store["sales-invoices"]??[]).filter(r=>!api.bulkTest||r.sourceImport===true)),[store["sales-invoices"],api.bulkTest]);
  const products = store.products ?? [];
  const batches = store.batches ?? [];
  const importedStock=useMemo(()=>api.bulkTest?historicalStockRows(store):[],[api.bulkTest,store["sales-invoices"],store[HISTORICAL_STOCK_OPENINGS],store[HISTORICAL_STOCK_MOVEMENTS]]);
  const importedStockKnown=importedStock.filter(r=>r.balance!==null).length;
  const importedStockMissing=importedStock.length-importedStockKnown;
  const importedStockZero=importedStock.filter(r=>r.balance===0).length;
  const importedStockPendingMovement=importedStock.filter(r=>r.balance===null&&r.movementCount>0).length;
  const importedStockCoverage=importedStock.length?Math.round(importedStockKnown/importedStock.length*100):0;
  const bills = (store["purchase-bills"]??[]).filter(r=>!api.bulkTest||r.sourceImport===true);
  const licences = store.licences ?? [];
  const customers = (store.customers??[]).filter(r=>!api.bulkTest||r.sourceImport===true);
  const allPaymentRecords=(store.receipts??[]).filter(r=>!api.bulkTest||r.historicalTest===true&&!r.sourceImport);
  const receipts=allPaymentRecords.filter(r=>!isPaddyReceipt(r)&&r.status!=="Cancelled"&&r.status!=="Reversed");
  const monetaryOperationalReceipts=receipts.filter(r=>!isHistoricalPaymentIn(r)&&r.sourceImport!==true);
  const productReceiptAmounts=useMemo(()=>verifiedProductReceiptAmounts(invoices,receipts,api.firmId||"main"),[invoices,receipts,api.firmId]);
  const productReceiptAmount=(r:Row)=>productReceiptAmounts.get(r.id)??0;
  const paddyReceipts=allPaymentRecords.filter(isPaddyReceipt);
  const paddyPayouts=[...paddyCashbookEntries(paddyReceipts),...cropIntakeCashbook(store,api.bulkTest)];
  const index=useMemo(()=>buildSalesIndex(invoices,customers),[invoices,customers]);

  const inRange = (row: Row, from: number, to: number) => {
    const age = -daysUntil(row.date, today);
    return age >= from && age <= to;
  };
  const salesIn = (from: number, to: number) => {let total=0;for(let age=from;age<=to;age++)total+=index.salesByDay.get(addDays(today,-age))??0;return total;};
  const change = (now: number, before: number) => (before > 0 ? Math.round(((now - before) / before) * 100) : null);

  /* Dash D — Season Command: current crop season from the calendar. */
  const [year, month] = (api.bulkTest?viewDate:today).split("-").map(Number);
  const rabiStart=api.bulkTest?"11-01":"10-01",kharifEnd=api.bulkTest?"10-31":"09-30";
  const season =
    month >= (api.bulkTest?11:10)
      ? { name: `Rabi ${year}–${String(year + 1).slice(2)}`, start: `${year}-${rabiStart}`, end: `${year + 1}-03-31` }
      : month <= 3
        ? { name: `Rabi ${year - 1}–${String(year).slice(2)}`, start: `${year - 1}-${rabiStart}`, end: `${year}-03-31` }
        : month <= 5
          ? { name: `Summer ${year}`, start: `${year}-04-01`, end: `${year}-05-31` }
          : { name: `Kharif ${year}`, start: `${year}-06-01`, end: `${year}-${kharifEnd}` };
  /* Previous season for the Season Progress toggle (Kharif <-> Rabi). */
  const prevSeason = season.name.startsWith("Rabi")
    ? { name: `Kharif ${Number(season.start.slice(0,4))}`, start: `${season.start.slice(0,4)}-06-01`, end: `${season.start.slice(0,4)}-${kharifEnd}` }
    : season.name.startsWith("Kharif")
      ? { name: `Rabi ${year-1}–${String(year).slice(2)}`, start: `${year-1}-${rabiStart}`, end: `${year}-03-31` }
      : { name: `Rabi ${year-1}–${String(year).slice(2)}`, start: `${year-1}-${rabiStart}`, end: `${year}-03-31` };
  const selSeason = seasonView==="prev" ? prevSeason : season;
  const seasonTargetOf = (name:string)=>name.startsWith("Kharif")?6000000:name.startsWith("Summer")?2000000:3800000;
  const seasonDays = Math.max(1, -daysUntil(selSeason.start, selSeason.end));
  const seasonDone = Math.min(100, Math.max(0, Math.round((-daysUntil(selSeason.start, viewDate) / seasonDays) * 100)));
  const inSel = (row: Row) => text(row.date) >= selSeason.start && text(row.date) <= selSeason.end;
  const seasonSales = sum(invoices.filter(inSel), api.bulkTest?r=>ledgerBill(r).billed:productInvoiceAmount);
  const seasonCollected = sum(receipts.filter(inSel), productReceiptAmount);

  const salesToday = salesIn(0, 0);
  const salesMonth = salesIn(0, 29);
  const collectedToday = sum(receipts.filter((r) => r.date === today), (r) => num(r.amount));
  const cashToday = sum(receipts.filter((r) => r.date === today && r.mode === "Cash"), (r) => num(r.amount));
  const upiToday = sum(receipts.filter((r) => r.date === today && r.mode !== "Cash"), (r) => num(r.amount));
  /* Account due is the recorded farmer balance, including non-invoice debit.
     Never add lifetime cash disbursements again after a farmer repays them. */
  const invoiceDueOf=(name:string)=>index.dueByParty.get(name)??0;
  const receivable = sum(customers, (c) => invoiceDueOf(text(c.name)));
  const accountReceivable=sum(customers,c=>Math.max(0,num(c.balance)));
  const nonInvoiceDue=sum(customers,c=>Math.max(0,num(c.balance)-invoiceDueOf(text(c.name))));
  const payable = sum((store.suppliers??[]).filter(r=>!api.bulkTest||r.sourceImport===true), (s) => num(s.balance));
  const sourcePayables=useMemo(()=>api.bulkTest?importedPayables((api.allFirmsStore??store).customers??[]):null,[api.bulkTest,api.allFirmsStore?.customers,store.customers]);
  const paddyPayable=paddyPendingPayable(paddyReceipts)+(store[INTAKES]??[]).filter(r=>api.bulkTest?r.historicalTest===true:r.historicalTest!==true).reduce((n,r)=>n+Math.max(0,cropIntakeBalance(store,r).available),0);
  /* Amount to Get/Pay calendar filters: due date = promise/due date on the
     bill, else bill date + farmer credit days. Filters really filter. */
  const invDueDate=(r:Row)=>index.dueDates.get(r.id)||text(r.date);
  const invDueAmt=dueOf;
  const inDueFilter = (dueIso: string, f: string) => f === "All" ? true : f === "Overdue" ? dueIso < viewDate : f === "Today due" ? dueIso === viewDate : dueIso >= viewDate && dueIso <= addDays(viewDate, 6);
  const getRows = invoices.filter((r) => invDueAmt(r) > 0 && inDueFilter(invDueDate(r), getFilter));
  const getAmount = getFilter === "All" ? accountReceivable : sum(getRows, invDueAmt);
  const payRows = bills.filter((b) => Math.max(0, totalsOf(b).total - num(b.paid)) > 0 && inDueFilter(text(b.dueDate) || text(b.date), payFilter));
  const payAmount = payFilter === "All" ? payable : sum(payRows, (b) => Math.max(0, totalsOf(b).total - num(b.paid)));
  const HOLIDAYS: [string, string][] = [["2026-12-24","Christmas Eve"],["2026-12-25","Christmas"],["2026-12-31","New Year Eve"],["2027-01-01","New Year"],["2027-01-14","Sankranti"],["2027-01-15","Kanuma"],["2027-01-26","Republic Day"],["2027-03-03","Holi"],["2027-03-26","Sri Rama Navami"],["2027-04-14","Ambedkar Jayanti"],["2027-05-01","May Day"],["2027-06-02","Telangana Formation Day"],["2027-08-15","Independence Day"],["2027-09-05","Teachers Day"],["2027-10-02","Gandhi Jayanti"],["2027-10-20","Dussehra"],["2027-11-08","Diwali"],["2027-11-14","Childrens Day"],["2027-12-24","Christmas Eve"],["2027-12-25","Christmas"],["2027-12-31","New Year Eve"]];
  const nextHolidays = HOLIDAYS.filter(([d]) => d >= viewDate).slice(0, 8);
  const calDotDates = new Set([...invoices, ...receipts].map((r) => text(r.date)).filter(Boolean));

  const series = Array.from({ length: span }, (_, dayIndex) => {
    const day = addDays(today, dayIndex - (span - 1));
    return {day,total:index.salesByDay.get(day)??0};
  });
  const peak = Math.max(1, ...series.map((entry) => entry.total));
  const seriesTotal = series.reduce((s, e) => s + e.total, 0);
  const seriesChange = change(seriesTotal, salesIn(span, span * 2 - 1));

  const expired = (api.bulkTest?[]:batches).filter((b) => num(b.qty) > 0 && daysUntil(b.expiryDate) < 0);
  const expiring = (api.bulkTest?[]:batches).filter((b) => num(b.qty) > 0 && daysUntil(b.expiryDate) >= 0 && daysUntil(b.expiryDate) <= 60).sort((a, b) => daysUntil(a.expiryDate) - daysUntil(b.expiryDate));
  const low = (api.bulkTest?[]:products).filter((p) => num(p.stock) <= num(p.reorder)).sort((a, b) => num(a.stock) - num(b.stock));
  const overdueBills = bills.filter((b) => b.status !== "Paid" && daysUntil(b.dueDate) < 0);
  const licenceIssues = licences.filter((l) => l.expiryDate && daysUntil(l.expiryDate) <= 60).sort((a, b) => daysUntil(a.expiryDate) - daysUntil(b.expiryDate));
  const debtorAmount=(c:Row)=>api.bulkTest?Math.max(0,num(c.balance)):invoiceDueOf(text(c.name));
  const debtors=customers.filter(c=>debtorAmount(c)>0).sort((a,b)=>debtorAmount(b)-debtorAmount(a));

  /* Category share from this season's bill lines, matched to product category. */
  const categoryOf = new Map(products.map((p) => [text(p.name), text(p.category) || "Other"]));
  const catTotals = new Map<string, number>();
  invoices.filter(inSel).forEach((row) =>
    linesOf(row).forEach((line) => {
      const cat = categoryOf.get(line.product) ?? "Other";
      catTotals.set(cat, (catTotals.get(cat) ?? 0) + lineTaxable(line) + lineTax(line));
    }),
  );
  const importedSeasonReport=api.bulkTest?historicalSalesReport({...store,"sales-invoices":invoices.filter(inSel)},api.firmId||"main"):null;
  const catRaw = (importedSeasonReport?importedSeasonReport.categories.map(x=>({cat:x.category,value:x.value})):CATEGORIES.map((cat) => ({ cat, value: catTotals.get(cat) ?? 0 }))).filter(r=>r.value>0);
  const catRawSum = catRaw.reduce((s, r) => s + r.value, 0);
  /* Scale category lines (before discount/freight) so crop mix sums
     exactly to season sales. */
  const catRows = catRaw.map((r, i) => ({ ...r, value: !api.bulkTest&&catRawSum && seasonSales ? Math.round((r.value / catRawSum) * seasonSales) : r.value }));
  if (!api.bulkTest&&catRows.length && seasonSales) catRows[catRows.length - 1].value += seasonSales - catRows.reduce((s, r) => s + r.value, 0);
  catRows.sort((a,b)=>b.value-a.value);
  const catSum = Math.max(1, catRows.reduce((s, r) => s + r.value, 0));
  const catTotal = catRows.reduce((s, r) => s + r.value, 0);
  /* Category trend: month-wise sales inside the selected season. */
  const selMonths:string[]=[];{let cur=selSeason.start.slice(0,7);const last=selSeason.end.slice(0,7);while(cur<=last){selMonths.push(cur);const [yy,mm]=cur.split('-').map(Number);cur=mm===12?`${yy+1}-01`:`${yy}-${String(mm+1).padStart(2,'0')}`}}
  const catTrend=selMonths.map(m=>({month:m,total:sum(invoices.filter(r=>inSel(r)&&text(r.date).startsWith(m)),api.bulkTest?r=>ledgerBill(r).billed:productInvoiceAmount)}));
  const catTrendPeak=Math.max(1,...catTrend.map(t=>t.total));
  /* Top products in the selected season by bill value. */
  const prodTotals=new Map<string,{value:number;qty:number;cat:string}>();invoices.filter(inSel).forEach(r=>linesOf(r).forEach(l=>{const e=prodTotals.get(l.product)??{value:0,qty:0,cat:categoryOf.get(l.product)??'Other'};e.value+=lineTaxable(l)+lineTax(l);e.qty+=num(l.qty);prodTotals.set(l.product,e)}));
  const topProducts=(importedSeasonReport?[...importedSeasonReport.sold.entries()].map(([name,v])=>[name,{...v,cat:"Recorded items"}] as const):[...prodTotals.entries()]).map(([name,v])=>({name,...v})).sort((a,b)=>b.value-a.value).slice(0,5);
  const catVars = ["var(--ag-season-teal)", "var(--ag-season-clay)", "var(--ag-p)", "var(--ag-season-sage)"];
  let cursor = 0;
  const donut = catRows
    .map((r, i) => {
      const from = cursor;
      cursor += (r.value / catSum) * 100;
      return `${catVars[i % catVars.length]} ${from}% ${cursor}%`;
    })
    .join(", ");

  /* Dues grouped by village. */
  const villageMap = new Map<string, { due: number; farmers: number }>();
  const lentByCustomer = new Map<string, number>();
  (store["cash-advances"] ?? []).forEach((r) => lentByCustomer.set(text(r.customer), (lentByCustomer.get(text(r.customer)) ?? 0) + num(r.amount)));
  customers.forEach((c) => {
    const due = api.bulkTest?Math.max(0,num(c.balance)):invoiceDueOf(text(c.name)) + (lentByCustomer.get(text(c.name)) ?? 0);
    if (due <= 0) return;
    const village = text(c.village) || "No village";
    const entry = villageMap.get(village) ?? { due: 0, farmers: 0 };
    entry.due += due;
    entry.farmers += 1;
    villageMap.set(village, entry);
  });
  const villages = [...villageMap.entries()].sort((a, b) => b[1].due - a[1].due).slice(0, 5);
  const villagePeak = Math.max(1, ...villages.map(([, v]) => v.due));

  const alerts: { tone: "bad" | "warn"; label: string; to: string }[] = [];
  if (licenceIssues.length) alerts.push({ tone: licenceIssues.some((l) => daysUntil(l.expiryDate) < 0) ? "bad" : "warn", label: `${licenceIssues.length} licence${licenceIssues.length === 1 ? "" : "s"} due — ${text(licenceIssues[0].name)}${daysUntil(licenceIssues[0].expiryDate) < 0 ? ` expired on ${date(licenceIssues[0].expiryDate)}` : ` expires in ${daysUntil(licenceIssues[0].expiryDate)} days`}`, to: "licences" });
  if (expired.length) alerts.push({ tone: "bad", label: `${expired.length} expired ${expired.length === 1 ? "batch is" : "batches are"} still in stock`, to: "batches" });
  if (overdueBills.length) alerts.push({ tone: "bad", label: `${overdueBills.length} supplier ${overdueBills.length === 1 ? "bill is" : "bills are"} past the pay-by date`, to: "purchase-bills" });
  if (low.length) alerts.push({ tone: "warn", label: `${low.length} products at or below reorder level`, to: "products" });
  if(api.bulkTest&&importedStockPendingMovement)alerts.push({tone:"warn",label:`${importedStockPendingMovement} imported stock combinations with pending opening quantity`,to:"stock"});
  if (debtors.length) alerts.push({ tone: "warn", label: `${money(receivable)} due from ${debtors.length} customers`, to: "dues" });

  const shop=(store.shop??[])[0]??{};
  const daySummary=dailySalesSummary(store["sales-invoices"]??[],viewDate,api.firmId||"main");
  const dayInvoices=daySummary.rows;
  const daySales=daySummary.amount;
  const dayQty=dayInvoices.reduce((s,r)=>s+(api.bulkTest?returnAvailability(store,r).reduce((n,l)=>n+l.remaining,0):linesOf(r).reduce((a,l)=>a+num(l.qty),0)),0);
  const dayReceipts=receipts.filter(r=>r.date===viewDate);
  const workingCash=api.bulkTest?historicalCashbookEntries(store,api.firmId||"main"):null;
  const dayCashTotals=workingCash?workingCashTotals(workingCash.filter(r=>r.date===viewDate)):null;
  const dayCollected=dayCashTotals?.moneyIn??sum(dayReceipts,r=>num(r.amount));
  const dayCash=dayCashTotals?.cashIn??sum(dayReceipts.filter(r=>r.mode==="Cash"),r=>num(r.amount));
  const dayUpi=dayCashTotals?.upiIn??sum(dayReceipts.filter(r=>r.mode==="UPI"),r=>num(r.amount));
  const dayBank=dayCashTotals?.bankOtherIn??Math.max(0,dayCollected-dayCash-dayUpi);
  const dayFarmers=new Set(dayInvoices.map(r=>text(r.customer))).size;
  const dayNewFarmers=customers.filter(c=>text(c.createdAt).slice(0,10)===viewDate).length;
  const stockUnits=sum(products,p=>num(p.stock));
  const stockValue=sum(products,p=>num(p.stock)*num(p.purchasePrice));
  const healthy=products.length?Math.round(products.filter(p=>num(p.stock)>num(p.reorder)).length/products.length*100):0;
  const expiring30=(api.bulkTest?[]:batches).filter(b=>num(b.qty)>0&&daysUntil(b.expiryDate)>=0&&daysUntil(b.expiryDate)<=30);
  const istHour=Number(new Intl.DateTimeFormat("en-GB",{hour:"numeric",hour12:false,timeZone:"Asia/Kolkata"}).format(new Date())); const greeting=istHour<5?"Good night":istHour<12?"Good morning":istHour<17?"Good afternoon":istHour<21?"Good evening":"Good night";
  /* Celebration D+E (Bharath approved, present UI unchanged):
     D = morning greeting card on the festival day first open
     (Start Day dismisses, remembered that day; Remind me later
     hides it for this session only). E = subtle garland + lights
     fixed along the very top edge all festival day. Non-holiday:
     nothing renders, dashboard is exactly the present UI.
     ?celebrate=Christmas|Diwali|Sankranti previews any event. */
  const forcedCelebration=typeof window!=="undefined"?new URLSearchParams(window.location.search).get("celebrate"):"";
  const todayEvent=HOLIDAYS.find(([d])=>d===today)?.[1];
  const celebrationName=forcedCelebration||todayEvent||"";
  const celebrationKey=celebrationName?`${today}|${celebrationName}`:"";
  const showGarland=!!celebrationName;
  const showCelebrationCard=!!celebrationName&&celebrationDismissed!==celebrationKey&&!celebrationLater&&(!!forcedCelebration||istHour<12);
  const dismissCelebration=()=>{setCelebrationDismissed(celebrationKey);try{window.localStorage.setItem("agriledger-celebration-dismissed",celebrationKey)}catch{}};
  const celebrationKind=/christmas/i.test(celebrationName)?"christmas":/sankranti|kanuma/i.test(celebrationName)?"sankranti":/new year/i.test(celebrationName)?"newyear":"diwali";
  const celebrationWish=celebrationKind==="christmas"?"May your shop, your family and your farmers be filled with peace, health and prosperity.":celebrationKind==="sankranti"?"May the harvest bring abundance to your shop, your family and your farmers.":celebrationKind==="newyear"?"Wishing your shop, your family and your farmers a healthy and prosperous year ahead.":"May your shop, your family and your farmers shine with health, harvest and prosperity.";
  const dashTokens=dashQuery.toLowerCase().split(/\s+/).filter(Boolean);
  const dashMatch=(hay:string)=>{const h=hay.toLowerCase().replace(/\s+/g," ");const flat=h.replace(/\s/g,"");return dashTokens.every(t=>h.includes(t)||flat.includes(t))};
  const searchHits=dashTokens.length?[...customers.filter(c=>dashMatch(`${text(c.name)} ${text(c.village)} ${text(c.phone)}`)).slice(0,4).map(c=>({label:text(c.name),sub:`Farmer · ${text(c.village)}`,to:"customers"})),...invoices.filter(r=>dashMatch(`${text(r.no)} ${text(r.customer)}`)).slice(0,4).map(r=>({label:text(r.no),sub:`Bill · ${text(r.customer)} · ${money(totalsOf(r).total)}`,to:"sales-invoices"}))]:[];
  const spark=(values:number[])=>{const max=Math.max(1,...values);return values.map((v,i)=>`${(3+i*(66/Math.max(1,values.length-1))).toFixed(1)},${(24-(v/max)*19).toFixed(1)}`).join(" ")};
  const last7Sales=Array.from({length:7},(_,i)=>{const day=addDays(viewDate,i-6);return api.bulkTest?dailySalesSummary(store["sales-invoices"]??[],day,api.firmId||"main").amount:sum(invoices.filter(r=>r.date===day),productInvoiceAmount)});
  const last7Coll=Array.from({length:7},(_,i)=>{const day=addDays(viewDate,i-6);return workingCash?workingCashTotals(workingCash.filter(r=>r.date===day)).moneyIn:sum(receipts.filter(r=>r.date===day),r=>num(r.amount))});
  const last7Farmers=Array.from({length:7},(_,i)=>{const day=addDays(viewDate,i-6);return new Set((index.rowsByDay.get(day)??[]).map(r=>text(r.customer))).size});


  const monthStart = viewDate.slice(0,8)+"01";
  const inMonth = (r:Row)=>text(r.date)>=monthStart && text(r.date)<=viewDate;
  const monthInvoices=invoices.filter(inMonth);
  const monthSales=sum(monthInvoices,api.bulkTest?netImportedProductInvoiceAmount:productInvoiceAmount);
  const monthSalesNoGst=sum(monthInvoices,r=>productInvoiceAmount(r)-totalsOf(r).tax);
  const monthReceipts=receipts.filter(inMonth);
  const monthCollected=sum(monthReceipts,productReceiptAmount);
  const monthCash=workingCash?workingCashTotals(workingCash.filter(r=>r.date>=monthStart&&r.date<=viewDate)):null;
  const allWorkingCash=workingCash?workingCashTotals(workingCash.filter(r=>r.date<=viewDate)):null;
  const monthMoneyReceived=monthCash?.moneyIn??sum(monetaryOperationalReceipts.filter(inMonth),r=>num(r.amount));
  const costOfGoods=sum(monthInvoices,r=>linesOf(r).reduce((a,l)=>{const pr=products.find(x=>text(x.name)===l.product);return a+num(l.qty)*num(pr?.purchasePrice)},0));
  const grossProfit=Math.max(0,monthSalesNoGst-costOfGoods);
  const monthExpenses=sum((store.expenses??[]).filter(inMonth),r=>num(r.amount));
  const netProfit=grossProfit-monthExpenses;
  const stillCredit=sum(monthInvoices,dueOf);
  const effPct=monthSales?Math.round(monthCollected/monthSales*100):0;
  const unpaidInvoices=invoices.filter(r=>invDueAmt(r)>0);
  const aging=[["0–30 days",0,30],["31–60 days",31,60],["60+ days",61,99999]].map(([label,lo,hi])=>{const rows=unpaidInvoices.filter(r=>{const age=-daysUntil(r.date,viewDate);return age>=Number(lo)&&age<=Number(hi)});return{label:String(label),count:rows.length,amt:sum(rows,invDueAmt)}});
  const totalUnpaid=sum(unpaidInvoices,invDueAmt);
  const allReceipts=monetaryOperationalReceipts;
  const balBy=(modes:string[])=>sum(allReceipts.filter(r=>modes.includes(text(r.mode))),r=>num(r.amount));
  const cashBal=allWorkingCash?.cashIn??balBy(["Cash"]), upiBal=allWorkingCash?.upiIn??balBy(["UPI"]), bankBal=allWorkingCash?.bankOtherIn??Math.max(0,sum(allReceipts,r=>num(r.amount))-cashBal-upiBal);
  const totalBal=cashBal+upiBal+bankBal;
  const postedReturnRefunds=(store["sales-returns"]??[]).filter(r=>r.status==="Refunded"&&num(r.refundAmount)>0);
  const postedCancellationRefunds=api.bulkTest?historicalCancellationCashbookEntries(store):[];
  const recordedLoans=(store["cash-advances"]??[]).filter(r=>r.sourceImport!==true&&r.status!=="Cancelled"&&r.status!=="Reversed");
  const moneyOutMonth=monthCash?.moneyOut??(sum(bills.filter(inMonth),r=>num(r.paid))+sum(recordedLoans.filter(inMonth),r=>num(r.amount))+monthExpenses+sum(postedReturnRefunds.filter(inMonth),r=>num(r.refundAmount))+postedCancellationRefunds.filter(r=>r.date>=monthStart&&r.date<=viewDate).reduce((n,r)=>n+r.moneyOut,0)+paddyPayouts.filter(r=>r.date>=monthStart&&r.date<=viewDate).reduce((n,r)=>n+r.moneyOut,0));
  const moneyOutAll=allWorkingCash?.moneyOut??(sum(bills,r=>num(r.paid))+sum(recordedLoans,r=>num(r.amount))+sum(store.expenses??[],r=>num(r.amount))+sum(postedReturnRefunds,r=>num(r.refundAmount))+postedCancellationRefunds.reduce((n,r)=>n+r.moneyOut,0)+paddyPayouts.reduce((n,r)=>n+r.moneyOut,0));
  const netBal=allWorkingCash?.net??Math.max(0,totalBal-moneyOutAll);
  const gstCollected=sum(monthInvoices,r=>totalsOf(r).tax);
  const gstPaid=sum(bills.filter(inMonth),r=>totalsOf(r).tax);
  const gstPay=Math.max(0,gstCollected-gstPaid);
  const weekGet=sum(invoices.filter(r=>invDueAmt(r)>0&&inDueFilter(invDueDate(r),"This week")),invDueAmt);
  const weekPay=sum(bills.filter(b=>Math.max(0,totalsOf(b).total-num(b.paid))>0&&inDueFilter(text(b.dueDate)||text(b.date),"This week")),b=>Math.max(0,totalsOf(b).total-num(b.paid)));
  const ledgerBalance=accountReceivable;
  const billsTotal=sum(invoices,r=>totalsOf(r).total), billsPaid=sum(invoices,r=>num(r.paid)), returnsTotal=sum(invoices,r=>num(r.returnedAmount));
  const purchTotal=sum(bills,r=>totalsOf(r).total), purchPaid=sum(bills,r=>num(r.paid));
  const supplierDue=(name:string)=>bills.filter(b=>text(b.supplier)===name&&Math.max(0,totalsOf(b).total-num(b.paid))>0).map(b=>text(b.dueDate)||text(b.date)).sort()[0]||"9999-12-31";
  const supplierRows=(store.suppliers??[]).filter(x=>(!api.bulkTest||x.sourceImport===true)&&num(x.balance)>0).sort((a,b)=>supplierDue(text(a.name)).localeCompare(supplierDue(text(b.name))));
  const debtorDueDate=(name:string)=>index.firstDueByParty.get(name)||viewDate;
  const oldestGet=debtors.length?debtors.map(c=>debtorDueDate(text(c.name))).sort()[0]:viewDate;
  const overdueGetCount=debtors.filter(c=>debtorDueDate(text(c.name))<viewDate).length;
  const seasonTarget=seasonTargetOf(selSeason.name);
  const seasonPct=Math.min(100,Math.round(seasonSales/seasonTarget*100));
  const seasonDue=sum(invoices.filter(inSel),dueOf);
  const daysLeft=Math.max(0,daysUntil(selSeason.end,viewDate));
  const seasonStages=selSeason.name.startsWith("Kharif")?[["Sowing","Jun"],["Vegetative","Jul-Aug"],["Flowering","Sep"],["Harvest","Sep-Oct"]]:selSeason.name.startsWith("Summer")?[["Sowing","Apr"],["Vegetative","Apr-May"],["Flowering","May"],["Harvest","May-Jun"]]:[["Sowing","Oct-Nov"],["Vegetative","Dec-Jan"],["Flowering","Feb"],["Harvest","Mar"]];
  const stageNow=viewDate<selSeason.start?-1:viewDate>selSeason.end?4:Math.min(3,Math.floor(seasonDone/25));
  const expiryCards=[...expired,...expiring,...(api.bulkTest?[]:batches).filter(b=>num(b.qty)>0&&daysUntil(b.expiryDate)>60).sort((a,b)=>daysUntil(a.expiryDate)-daysUntil(b.expiryDate))].slice(0,12);
  const counterRows=(dayInvoices.length?dayInvoices:invoices).slice(0,10);
  const attentionItems=[
    api.bulkTest?{label:`${importedStockZero} zero-stock test items`,sub:`${importedStockKnown} item / batch openings entered`,to:"stock"}:{label:`${low.length} low-stock products`,sub:low.length?`${text(low[0].name)} — ${num(low[0].stock)===0?"out of stock":`${num(low[0].stock)} left`}`:"Stock healthy",to:"products"},
    api.bulkTest?{label:`${importedStockMissing} openings not entered`,sub:`${importedStockPendingMovement} have pending test movements`,to:"stock"}:expired.length?{label:`${expired.length} expired batch${expired.length===1?"":"es"} in stock`,sub:`${text(expired[0].product)} — remove from sale / quarantine now`,to:"batches"}:{label:`${expiring30.length} batch${expiring30.length===1?"":"es"} expiring in 30 days`,sub:"Discount or transfer to high-use farmers",to:"batches"},
    {label:licenceIssues.some(l=>daysUntil(l.expiryDate)<0)?`${licenceIssues.filter(l=>daysUntil(l.expiryDate)<0).length} licence expired`:`${licenceIssues.length} licences due in 60 days`,sub:licenceIssues.length?licenceIssues.slice(0,2).map(l=>`${text(l.name)} · ${daysUntil(l.expiryDate)<0?"expired":"expires"} ${date(l.expiryDate)}`).join("  |  "):"All licences valid",to:"licences"},
    {label:`${money(ledgerBalance)} total dues`,sub:villages.length?`${villages[0][0]} highest at ${money(villages[0][1].due)}`:"No dues",to:"dues"},
  ];
  const fmtDay=(iso:string)=>{const d=date(iso).split(" ");return `${Number(d[0])} ${d[1]}`};

  const Delta = ({ value, label }: { value: number | null; label: string }) =>
    value === null ? (
      <small>{label}</small>
    ) : (
      <small className={value >= 0 ? "ag-tone-good" : "ag-tone-bad"}>
        {value >= 0 ? <ArrowUpRight size={13} /> : <ArrowDownRight size={13} />} {Math.abs(value)}% {label}
      </small>
    );

  return (
    <div className="ag-season ag-dashd">
      <header className="ag-dashd-top">
        <div className="ag-dashd-shop" style={{fontSize:(text(shop.shopName)||"Sri Venkateswara Agro").length>34?14:(text(shop.shopName)||"Sri Venkateswara Agro").length>26?16.5:20}}>
          <h1 title={text(shop.shopName) || "Sri Venkateswara Agro"}>{text(shop.shopName) || "Sri Venkateswara Agro"}</h1>
          <p>{greeting}, {text(shop.owner) || "B. Ravinder"}</p>
        </div>
        <div className="ag-dashd-search">
          <Search size={17} />
          <input value={dashQuery} onFocus={()=>setSearchOpen(true)} onChange={(e)=>{setDashQuery(e.target.value);setSearchOpen(true)}} onKeyDown={(e)=>{if(e.key==="Escape")setDashQuery("")}} placeholder="Search farmer / bill" aria-label="Search farmer or bill" />
          {searchOpen&&searchHits.length>0 && <div className="ag-dashd-pop ag-dashd-search-pop">{searchHits.map((h,i)=><button key={i} onClick={()=>go(h.to)}><b>{h.label}</b><small>{h.sub}</small></button>)}</div>}
        </div>
        <div className="ag-dashd-rel">
          <button className="ag-dashd-pill" data-cal-trigger aria-expanded={calOpen} onClick={()=>{setCalOpen(!calOpen);setWidgetsOpen(false);setBellOpen(false);setFirmOpen(false);setPlaceOpen(false)}}>
            <CalendarDays size={16} /> {weekday(viewDate)}, {Number(viewDate.slice(8))} {["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"][Number(viewDate.slice(5,7))-1]} <ChevronDown size={14} />
          </button>
          {calOpen && <div className="ag-dashd-pop ag-dashd-cal-pop"><SmallCalendar footer="yesterday" value={viewDate} max={today} dots={calDotDates} holidays={HOLIDAYS} onPick={(iso)=>{if(iso)setViewDate(iso);setCalOpen(false)}} /></div>}
        </div>
        <div className="ag-dashd-rel">
          <button className="ag-dashd-pill ag-dashd-widgets-btn" onClick={()=>{setWidgetsOpen(!widgetsOpen);setCalOpen(false);setBellOpen(false);setFirmOpen(false);setPlaceOpen(false)}}>
            <LayoutGrid size={16} /> Widgets <ChevronDown size={14} />
          </button>
          {widgetsOpen && <div className="ag-dashd-pop ag-dashd-widgets-pop"><div className="ag-widgets-head"><b>Add Widgets</b><small>Fixed widgets always show. Tick to add, drag or use arrows to move any widget — order is saved.</small></div><div className="ag-widgets-list">{[...WIDGET_DEFS].sort((a,b)=>orderOf(a[0])-orderOf(b[0])).map(([k,label,hint])=>{const fixed=FIXED_WIDGETS.has(k);return <div key={k} draggable onDragStart={()=>setDragWidget(k)} onDragEnd={()=>setDragWidget("")} onDragOver={e=>e.preventDefault()} onDrop={e=>{e.preventDefault();dropWidget(k)}} className={"ag-widget-row "+(widgetOn(k)?"ag-widget-on":"")+(fixed?" ag-widget-fixed":"")+(dragWidget===k?" ag-widget-dragging":"")}><span className="ag-widget-grip" title="Drag to move" aria-hidden="true"><GripVertical size={16}/></span><label className="ag-widget-toggle"><input type="checkbox" checked={widgetOn(k)} disabled={fixed} onChange={()=>toggleWidget(k)} /><span className="ag-widget-check" aria-hidden="true">{widgetOn(k)&&<Check size={17} strokeWidth={3.2}/>}</span><span><b>{label}</b><small>{hint}</small></span></label><span className="ag-widget-move"><button type="button" aria-label={`Move ${label} up`} title="Move up" onClick={()=>moveWidget(k,-1)}><ArrowUp size={14}/></button><button type="button" aria-label={`Move ${label} down`} title="Move down" onClick={()=>moveWidget(k,1)}><ArrowDown size={14}/></button></span><em>{fixed?"Fixed":widgetOn(k)?"On":"Add"}</em></div>})}</div><button type="button" className="ag-widgets-done" onClick={()=>setWidgetsOpen(false)}>Done</button></div>}
        </div>
        <button className="ag-dashd-counter" onClick={()=>go("new-sale")}><Plus size={17} /> Counter Bill</button>
        <button className="ag-dashd-purchase" onClick={()=>go("purchase-bills",true)}><Truck size={17} /> Purchase Bill</button>
        <div className="ag-dashd-rel">
          <button className="ag-dashd-pill" onClick={()=>{setFirmOpen(!firmOpen);setCalOpen(false);setWidgetsOpen(false);setBellOpen(false);setPlaceOpen(false)}}>
            <Store size={16} /> Main Shop <ChevronDown size={14} />
          </button>
          {firmOpen && <div className="ag-dashd-pop"><button onClick={()=>setFirmOpen(false)}><b>Main Shop</b><small>{text(shop.shopName) || "Sri Venkateswara Agro"} <Check size={14} strokeWidth={3} /></small></button><button onClick={()=>go("shop")}><b>Shop Profile</b><small>Firms, logo and shop details</small></button></div>}
        </div>
        <div className="ag-dashd-rel ag-dashd-bell-wrap">
          <button className="ag-dashd-bell" aria-label="Notifications" onClick={()=>{setBellOpen(!bellOpen);setCalOpen(false);setWidgetsOpen(false);setFirmOpen(false);setPlaceOpen(false)}}>
            <Bell size={19} />{alerts.length>0 && <em>{alerts.length}</em>}
          </button>
          {bellOpen && <div className="ag-dashd-pop ag-dashd-bell-pop"><b>Notifications</b>{alerts.length===0?<small>All clear</small>:alerts.slice(0,6).map(a=><button key={a.label} onClick={()=>go(a.to)}><span>{a.label}</span><small>Open</small></button>)}</div>}
        </div>
      </header>

      {showGarland && <div className="ag-garland" aria-hidden="true"><svg viewBox="0 0 1200 28" preserveAspectRatio="none"><path className="ag-garland-wire" d="M0 2 Q75 26 150 2 T300 2 T450 2 T600 2 T750 2 T900 2 T1050 2 T1200 2" fill="none"/>{Array.from({length:49},(_,i)=>{const x=12+i*24.5;const y=6+Math.abs(Math.sin(i*1.7))*13;return <g key={i}><circle className={`ag-garland-flower ag-garland-f${i%4}`} cx={x} cy={y} r={i%3===0?5:4}/><circle className="ag-garland-light" cx={x+9} cy={y+5} r="2.2"/></g>})}</svg></div>}
      {showCelebrationCard && <div className="ag-celebration-overlay" onClick={()=>setCelebrationLater(true)}>
        <div className="ag-celebration-card" role="dialog" aria-modal="true" aria-label={`Happy ${celebrationName}`} onClick={(e)=>e.stopPropagation()} onKeyDown={(e)=>{if(e.key==="Escape")setCelebrationLater(true)}}>
          <div className={`ag-celebration-art ag-celebration-art-${celebrationKind}`} aria-hidden="true">
            <svg viewBox="0 0 640 240" preserveAspectRatio="xMidYMid slice">
              {Array.from({length:34},(_,i)=><circle key={i} className="ag-celebration-star" cx={(i*83)%640} cy={(i*47)%150} r={i%4===0?2.4:1.5}/>)}
              {celebrationKind==="christmas" ? <g><polygon className="ag-celebration-tree" points="320,28 386,150 254,150"/><polygon className="ag-celebration-tree" points="320,78 404,196 236,196"/><rect className="ag-celebration-trunk" x="306" y="196" width="28" height="30" rx="4"/>{[0,1,2,3,4,5,6,7].map(i=><circle key={i} className={`ag-garland-f${i%4}`} cx={282+(i%4)*26} cy={108+Math.floor(i/4)*52+(i%2)*14} r="7"/>) }<polygon className="ag-celebration-moon" points="320,8 326,24 343,24 329,34 334,50 320,40 306,50 311,34 297,24 314,24"/></g>
              : celebrationKind==="sankranti" ? <g><circle className="ag-celebration-moon" cx="528" cy="62" r="34"/>{[[150,86],[320,58],[468,118]].map(([x,y],i)=><g key={i}><polygon className={`ag-celebration-kite ag-celebration-kite-${i}`} points={`${x},${y-42} ${x+34},${y} ${x},${y+48} ${x-34},${y}`}/><path className="ag-celebration-string" d={`M${x} ${y+48} Q${x-24} ${y+92} ${x+8} 238`} fill="none"/></g>)}</g>
              : celebrationKind==="newyear" ? <g>{[[150,82],[330,58],[500,96]].map(([x,y],i)=><g key={i} className={`ag-celebration-burst ag-celebration-burst-${i}`}>{Array.from({length:12},(_,j)=>{const a=j*Math.PI/6;return <line key={j} x1={x+Math.cos(a)*14} y1={y+Math.sin(a)*14} x2={x+Math.cos(a)*52} y2={y+Math.sin(a)*52}/>})}<circle cx={x} cy={y} r="6"/></g>)}</g>
              : <g><circle className="ag-celebration-moon" cx="528" cy="62" r="34"/>{[[150,178,1],[320,190,1.25],[490,178,1]].map(([x,y,k],i)=><g key={i}><ellipse className="ag-celebration-diya-glow" cx={x} cy={y-26*k} rx={34*k} ry={30*k}/><path className="ag-celebration-flame" d={`M${x} ${y-58*k} Q${x+13*k} ${y-30*k} ${x} ${y-14*k} Q${x-13*k} ${y-30*k} ${x} ${y-58*k}`}/><path className="ag-celebration-diya" d={`M${x-58*k} ${y-8*k} Q${x} ${y+42*k} ${x+58*k} ${y-8*k} Q${x} ${y+8*k} ${x-58*k} ${y-8*k}`}/></g>)}</g>}
            </svg>
          </div>
          <div className="ag-celebration-body">
            <small>{(text(shop.shopName)||"Sri Venkateswara Agro").toUpperCase()}</small>
            <h2>Happy {celebrationName}!</h2>
            <p><b>{greeting}, {text(shop.owner) || "B. Ravinder"}.</b><br/>{celebrationWish}</p>
            <button type="button" autoFocus className="ag-celebration-start" onClick={dismissCelebration}>Start Day <ArrowRight size={17}/></button>
            <button type="button" className="ag-celebration-later" onClick={()=>setCelebrationLater(true)}>Remind me later</button>
          </div>
        </div>
      </div>}

      <div className="ag-dashd-quick" data-widget="quick" style={{display:widgetOn("quick")?undefined:"none",order:orderOf("quick")}} >
        <span className="ag-dashd-quick-label"><Zap size={16} /> Quick:</span>
        <button className="ag-collect-action" onClick={()=>go("dues")}><HandCoins size={15}/>Collect Due</button>
        <button onClick={()=>go("purchase-bills")}><Truck size={15}/>Pay Supplier</button>
        <button onClick={()=>go("customers")}><Users size={15}/>Add Farmer</button>
        <button onClick={()=>api.bulkTest?go("stock"):go("products",true)}><PackagePlus size={15}/>{api.bulkTest?"Working Stock":"Add Product"}</button>
        <button onClick={()=>go("expenses",true)}><Wallet size={15}/>Add Expense</button>
        <button onClick={()=>api.bulkTest?go("cashbook",false,{cashbookDay:viewDate}):go("reports")}><ChartColumn size={15}/>Day Report</button>
      </div>

      <section className="ag-dashd-hero" data-widget="hero" style={{display:widgetOn("hero")?undefined:"none",order:orderOf("hero")}} >
        <div className="ag-dashd-hero-main">
          <div className="ag-dashd-hero-meta">
            <span className="ag-dashd-live"><i /> LIVE SEASON <b>{season.name.split(" ")[0].toUpperCase()}</b></span>
            <span className="ag-dashd-rel ag-place-wrap" ref={placeWrapRef}>
              <button className="ag-dashd-place" title={place.name} aria-label={`Weather place: ${place.name}. Change place`} onClick={()=>{if(placeStatus.kind==="ok")setPlaceStatus({kind:"",msg:""});setPlaceOpen(!placeOpen);setCalOpen(false);setWidgetsOpen(false);setBellOpen(false);setFirmOpen(false)}}><MapPin size={14} /><span className="ag-dashd-place-name" style={{fontSize:place.name.length>36?11:place.name.length>27?12:13}}>{place.name}</span><ChevronDown size={13} /></button>
              {placeOpen && <span className="ag-dashd-pop ag-dashd-place-pop" ref={placePopRef} style={placePopStyle}>
                <button type="button" className="ag-place-gps" disabled={placeStatus.kind==="loading"} onClick={()=>useMyLocation(false)}><LocateFixed size={16} strokeWidth={2.2} aria-hidden="true" /> {placeStatus.kind==="loading"?"Finding your location…":"Use my location"}</button>
                {placeStatus.msg && placeStatus.kind!=="ok" && <span className={`ag-place-status ag-place-status-${placeStatus.kind}`} role="status" aria-live="polite">{placeStatus.msg}</span>}
                <span className="ag-place-search"><Search size={14}/><input ref={placeInputRef} value={placeQuery} onChange={(e)=>setPlaceQuery(e.target.value)} placeholder="Search town / village..." aria-label="Search weather place" /></span>
                {placeQuery.trim().length>=2 && <span className="ag-place-list">
                {placeSearching && <span className="ag-place-empty">Searching towns…</span>}
                {!placeSearching && [...new Map([...NEARBY_TOWNS.filter(p=>p.name.toLowerCase().includes(placeQuery.trim().toLowerCase())),...placeResults].map(p=>[`${p.name}|${p.lat.toFixed(3)}|${p.lon.toFixed(3)}`,p])).values()].slice(0,8).map((p)=><button key={`${p.name}-${p.lat}-${p.lon}`} className={p.name===place.name?"ag-place-on":""} onClick={()=>choosePlace({...p,source:"manual"})}><MapPin size={13}/><span className="ag-place-rowtext"><b>{p.name.split(",")[0]}</b><small>{p.name.split(",").slice(1).join(",").trim()||"Telangana"} · {fmtKm(kmBetween(place,p))}</small></span>{p.name===place.name&&<Check size={14}/>}</button>)}
                {!placeSearching && placeResults.length===0 && !NEARBY_TOWNS.some(p=>p.name.toLowerCase().includes(placeQuery.trim().toLowerCase())) && <span className="ag-place-empty">No town found. Try the full village name.</span>}
                </span>}
                <span className="ag-place-nearby"><small>Nearby towns · near {place.name.split(",")[0]}</small><span className="ag-place-chips">{[...NEARBY_TOWNS].sort((a,b)=>kmBetween(place,a)-kmBetween(place,b)).slice(0,5).map((p)=><button key={p.name} type="button" className={p.name===place.name?"ag-place-chip-on":""} onClick={()=>choosePlace({...p,source:"manual"})}>{p.name.split(",")[0]} <span>{fmtKm(kmBetween(place,p))}</span></button>)}</span></span>
              </span>}
            </span>
            <span className="ag-dashd-updated" role="timer" aria-label="Live India time" title={weather.updated?`Weather last refreshed ${weather.updated} IST`:"Weather loading"}><span className="ag-dashd-live-line"><i aria-hidden="true" /><b>Live</b><LiveIstClock seconds/></span><small>{weatherStatus.kind==="loading"?"Refreshing weather…":weatherStatus.kind==="error"?"· Weather retry":`· Weather ${weather.updated || "…"}`}</small></span>
          </div>
          <h2>{season.name.split(" ")[0]} Season in <em>Full Swing</em></h2>
          <p className="ag-dashd-hero-sub">Wheat • Gram • Mustard • Vegetables thriving — irrigation on track.</p>
          <div className="ag-dashd-weather-row">
            <span><WxIcon code={weather.code} size={18} /><span><b>{weather.temp!==undefined?`${weather.temp.toFixed(1)}°C`:"—"}</b><small>{wxCondition(weather.code)} · Feels {weather.feels!==undefined?`${weather.feels.toFixed(1)}°C`:"—"}<br />Rain {weather.rainChance??0}% today · {(weather.rain??0).toFixed(1)} mm now</small></span></span>
            <span><Droplets size={18} /><span><b>{weather.humidity??"—"}%</b><small>Humidity · Dew {weather.dew!==undefined?`${weather.dew.toFixed(1)}°C`:"—"}<br />Wind {wxCompass(weather.windDir)} {weather.wind?.toFixed(1)??"—"} km/h · Gusts {weather.gust?Math.round(weather.gust):"—"}</small></span></span>
            <span><Sprout size={18} /><span><b>{weather.soil!==undefined?`${weather.soil}%`:"—"}</b><small>Soil Moisture<br />{weather.soil===undefined?"Loading":weather.soil<15?"Dry · Irrigate first":weather.soil<25?"Medium":"Good"}</small></span></span>
          </div>
          <p className="ag-dashd-sun"><Sunrise size={16} /> Sunrise {weather.sunrise||"—"} • Sunset {weather.sunset||"—"}</p>
        </div>
        <div className="ag-dashd-hero-side">
          <div className="ag-dashd-forecast">
            {(weather.forecast.length?weather.forecast:Array.from({length:5},(_,i)=>({day:addDays(today,i),max:0,min:0,rain:0}))).map((f,i)=>(
              <span key={f.day} className={i===0?"ag-dashd-fc-on":""}>
                <small>{i===0?"TODAY":weekday(f.day)}</small>
                <small>{Number(f.day.slice(8))} {["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"][Number(f.day.slice(5,7))-1]}</small>
                <CloudSun size={16} />
                <b>{weather.forecast.length?`${f.max}° /${f.min}°`:"—°"}</b>
                <small><Umbrella size={11} /> {f.rain}%</small>
              </span>
            ))}
          </div>
          <button className="ag-dashd-advisory" onClick={()=>go(api.bulkTest?"stock":"batches")}>
            <Sprout size={18} />
            <span><b>Advisory:</b> {api.bulkTest&&importedStockPendingMovement?`${importedStockPendingMovement} imported stock items have test movements waiting for an opening quantity.`:expired.length?`${expired.length} expired batch${expired.length===1?" is":"es are"} still in stock — remove from sale first.`:expiring30.length?`${expiring30.length} batch${expiring30.length===1?" expires":"es expire"} within 30 days — push to other farmers first.`:(weather.rainChance??0)>=50?"Rain likely today — delay spraying and fertilizer top-dress.":weather.soil!==undefined&&weather.soil<15?"Soil is dry — irrigate first, then top-dress Urea + DAP.":"Soil moisture is okay — continue regular crop care and watch the forecast."}</span>
            <ArrowRight size={17} />
          </button>
        </div>
      </section>

      <div className="ag-dashd-kpis" data-widget="kpi" style={{display:widgetOn("kpi")?undefined:"none",order:orderOf("kpi")}} >
        <button onClick={()=>go("sales-invoices",false,viewDate===today?{today:true}:{salesDay:viewDate})}>
          <span className="ag-dashd-kpi-head"><span className="ag-dashd-kpi-icon ag-dashd-kpi-peach"><ShoppingBag size={18} /></span><small>{viewDate===today?"TODAY COUNTER SALES":"SELECTED DAY SALES"}</small></span><b>{money(daySales)}</b>
          <span className="ag-dashd-kpi-foot"><span>{dayInvoices.length} bills · avg {money(dayInvoices.length?daySales/dayInvoices.length:0)} / bill · {dayQty} qty</span><svg viewBox="0 0 72 28" aria-hidden="true"><polyline points={spark(last7Sales)} /></svg></span>
          <em>{api.bulkTest&&daySummary.returned>0?money(daySummary.returned)+" returns excluded"+(daySummary.fullyReturned?" · "+daySummary.fullyReturned+" fully returned":""):daySales?"Counter active today":"No sales yet today"}</em>
        </button>
        <button onClick={()=>api.bulkTest?go("cashbook",false,{cashbookDay:viewDate}):go("receipts")}>
          <span className="ag-dashd-kpi-head"><span className="ag-dashd-kpi-icon ag-dashd-kpi-peach"><Wallet size={18} /></span><small>{viewDate===today?"TODAY MONEY RECEIVED":"SELECTED DAY MONEY RECEIVED"}</small></span><b>{money(dayCollected)}</b>
          <span className="ag-dashd-kpi-foot"><span>Cash {money(dayCash)} · UPI {money(dayUpi)} · {api.bulkTest?"Bank / other":"Bank"} {money(dayBank)}</span><svg viewBox="0 0 72 28" aria-hidden="true"><polyline points={spark(last7Coll)} /></svg></span>
          <em>{dayCollected?(api.bulkTest?"All working cash receipts · includes mill payments":"All receipts · includes loan/interest collections"):"No money collections yet"}{paddyReceipts.some(r=>r.date===viewDate)?` · Crop adjusted ${money(sum(paddyReceipts.filter(r=>r.date===viewDate),r=>num(r.amount)))}`:""}</em>
        </button>
        <button onClick={()=>go("customers")}>
          <span className="ag-dashd-kpi-head"><span className="ag-dashd-kpi-icon ag-dashd-kpi-peach"><Users size={18} /></span><small>FARMERS SERVED TODAY</small></span><b>{dayFarmers}</b>
          <span className="ag-dashd-kpi-foot"><span>{dayNewFarmers} new · {Math.max(0,dayFarmers-dayNewFarmers)} repeat</span><svg viewBox="0 0 72 28" aria-hidden="true"><polyline points={spark(last7Farmers)} /></svg></span>
          <em>at the counter today</em>
        </button>
        <button onClick={()=>go("stock")}>
          <span className="ag-dashd-kpi-head"><span className="ag-dashd-kpi-icon ag-dashd-kpi-peach"><Layers size={18} /></span><small>{api.bulkTest?"IMPORTED TEST STOCK":"STOCK VALUE (READY)"}</small></span><b>{api.bulkTest?importedStockKnown:moneyShort(stockValue)}</b>
          <span className="ag-dashd-kpi-foot"><span>{api.bulkTest?`${importedStockKnown} openings entered · ${importedStockMissing} not entered`:`${stockUnits} units · ${products.length} products${expired.length?` · ${expired.length} expired batch${expired.length===1?"":"es"}`:""}`}</span></span>
          <span className="ag-dashd-health"><span className="ag-dashd-health-track"><i style={{width:`${api.bulkTest?importedStockCoverage:healthy}%`}} /></span><small>{api.bulkTest?`${importedStockCoverage}% openings entered · cost not imported`:`${healthy}% healthy stock`}</small></span>
        </button>
      </div>


      <div className="ag-widget-stack ag-widget-group-contents" style={{display:(widgetOn("amountGet")||widgetOn("amountPay"))?undefined:"none"}}>
        <section className="ag-muse-card ag-widget-amount" data-widget="amountGet" style={{display:widgetOn("amountGet")?undefined:"none",order:orderOf("amountGet")}}>
          <div className="ag-muse-head"><div><h2>Amount to Get</h2><p>Farmers owe you this money</p></div><span className="ag-muse-ic ag-muse-ic-green"><HandCoins size={20}/></span></div>
          <b className="ag-muse-big ag-muse-green">{money(getAmount)}</b>
          <p className="ag-muse-sub">{debtors.length} farmers · bills {money(receivable)}{nonInvoiceDue?` · other account dues ${money(nonInvoiceDue)}`:""} · {overdueGetCount?`${overdueGetCount} overdue`:"Nothing overdue"} · Oldest due {date(oldestGet)}</p>
          <div className="ag-muse-filterrow"><div className="ag-muse-seg">{["All","Today due","This week","Overdue"].map(f=><button key={f} className={getFilter===f?"ag-on":""} onClick={()=>setGetFilter(f)}>{f}</button>)}</div><span className="ag-muse-asof ag-dashd-rel">As of <button data-cal-trigger aria-expanded={asofCal==="get"} aria-label="Choose as-of date" onClick={()=>{setAsofCal(asofCal==="get"?"":"get");setCalOpen(false)}}><CalendarDays size={14}/> {date(viewDate)} <ChevronDown size={13}/></button>{asofCal==="get" && <span className="ag-dashd-pop ag-dashd-cal-pop ag-asof-cal-pop"><SmallCalendar footer="yesterday" value={viewDate} max={today} dots={calDotDates} holidays={HOLIDAYS} onPick={(iso)=>{if(iso)setViewDate(iso);setAsofCal("")}} /></span>}</span></div>
          <ul className="ag-muse-rows">{debtors.slice(0,8).map(c=>{const dd=debtorDueDate(text(c.name));const dleft=daysUntil(dd,viewDate);return <li key={text(c.name)}><span><b>{text(c.name)}</b><small>{text(c.village)} · {dleft<0?`${-dleft} days overdue`:`Due in ${dleft} days`}</small></span><b className="ag-muse-green">{money(debtorAmount(c))}</b></li>})}</ul>
          <div className="ag-muse-foot"><button className="ag-muse-collect ag-collect-action" onClick={()=>go("dues")}>Collect</button><button className="ag-muse-link orange" onClick={()=>go("dues")}>All Dues <ArrowRight size={15}/></button></div>
        </section>
        <section className="ag-muse-card ag-widget-amount" data-widget="amountPay" style={{display:widgetOn("amountPay")?undefined:"none",order:orderOf("amountPay")}}>
          {api.bulkTest&&!supplierRows.length&&sourcePayables?<>
            <div className="ag-muse-head"><div><h2>Amount to Pay</h2><p>All parties · Vyapar balance report{paddyPayable>0?` · Farmer crop payout pending ${money(paddyPayable)} (separate)`:""}</p></div><span className="ag-muse-ic ag-muse-ic-peach"><Truck size={20}/></span></div>
            <b className="ag-muse-big ag-muse-orange">{money(sourcePayables.total)}</b>
            <p className="ag-muse-sub">{sourcePayables.balances.length} payable accounts · Firm-wise balances not available</p>
            <ul className="ag-muse-rows">{sourcePayables.balances.slice(0,8).map(x=><li key={x.id}><span><b>{x.name}</b><small>Recorded payable balance</small></span><b className="ag-muse-orange">{money(x.amount)}</b></li>)}</ul>
            <div className="ag-muse-note">From the imported Party Report. Purchase bills, payment dates and current supplier dues still need verification.</div>
            <div className="ag-muse-foot"><button className="ag-muse-pay" onClick={()=>go("vyapar-archive")}>View balances</button><button className="ag-muse-link" onClick={()=>go("purchase-bills")}>Purchases &amp; Suppliers <ArrowRight size={15}/></button></div>
          </>:<>
          <div className="ag-muse-head"><div><h2>Amount to Pay</h2><p>You owe suppliers this money{paddyPayable>0?` · Farmer crop payout pending ${money(paddyPayable)} (separate)`:""}</p></div><span className="ag-muse-ic ag-muse-ic-peach"><Truck size={20}/></span></div>
          <b className="ag-muse-big ag-muse-orange">{api.bulkTest&&!supplierRows.length?"Not verified":money(payAmount)}</b>
          <p className="ag-muse-sub">{supplierRows.length} of {supplierRows.length} suppliers · {overdueBills.length?`${overdueBills.length} overdue`:"Nothing overdue"} · Oldest due {supplierRows.length?date(text(bills.filter(b=>Math.max(0,totalsOf(b).total-num(b.paid))>0).map(b=>text(b.dueDate)||text(b.date)).sort()[0]||viewDate)):date(viewDate)}</p>
          <div className="ag-muse-filterrow"><div className="ag-muse-seg">{["All","Today due","This week","Overdue"].map(f=><button key={f} className={payFilter===f?"ag-on":""} onClick={()=>setPayFilter(f)}>{f}</button>)}</div><span className="ag-muse-asof ag-dashd-rel">As of <button data-cal-trigger aria-expanded={asofCal==="pay"} aria-label="Choose as-of date" onClick={()=>{setAsofCal(asofCal==="pay"?"":"pay");setCalOpen(false)}}><CalendarDays size={14}/> {date(viewDate)} <ChevronDown size={13}/></button>{asofCal==="pay" && <span className="ag-dashd-pop ag-dashd-cal-pop ag-asof-cal-pop"><SmallCalendar footer="yesterday" value={viewDate} max={today} dots={calDotDates} holidays={HOLIDAYS} onPick={(iso)=>{if(iso)setViewDate(iso);setAsofCal("")}} /></span>}</span></div>
          <ul className="ag-muse-rows">{supplierRows.slice(0,8).map(x=>{const bb=bills.filter(b=>text(b.supplier)===text(x.name)&&Math.max(0,totalsOf(b).total-num(b.paid))>0).map(b=>text(b.dueDate)||text(b.date)).sort()[0]||viewDate;const dleft=daysUntil(bb,viewDate);return <li key={text(x.name)}><span><b>{text(x.name)}</b><small>{dleft<0?`${-dleft} days overdue`:`Due in ${dleft} days`} · {fmtDay(bb)}</small></span><b className="ag-muse-orange">{money(num(x.balance))}</b></li>})}</ul>
          <div className="ag-muse-note">{supplierRows.length?`Next payment: ${money(num(supplierRows[0].balance))} to ${text(supplierRows[0].name)} — pay in due-date order to keep supply running.`:api.bulkTest?"Supplier purchase and payable source data not verified.":"No supplier dues. Purchases are fully paid."}</div>
          <div className="ag-muse-foot"><button className="ag-muse-pay" onClick={()=>go("purchase-bills")}>Pay</button><button className="ag-muse-link" onClick={()=>go("purchase-bills")}>All Suppliers <ArrowRight size={15}/></button></div>
          </>}
        </section>
      </div>

      <div className="ag-muse-two ag-widget-group-contents" style={{display:(widgetOn("season")||widgetOn("category"))?undefined:"none"}}>
        <section className="ag-muse-card" data-widget="season" style={{display:widgetOn("season")?undefined:"none",order:orderOf("season")}}>
          <div className="ag-muse-head"><div><h2>Season Progress</h2><p>{selSeason.name.replace("–","-")} · {date(selSeason.start)} – {date(selSeason.end)}</p></div><div className="ag-muse-seg ag-muse-seasonseg"><button className={seasonView==="prev"?"ag-on":""} onClick={()=>setSeasonView("prev")}>{prevSeason.name.replace("–","-")}</button><button className={seasonView==="current"?"ag-on":""} onClick={()=>setSeasonView("current")}>{season.name.replace("–","-")}</button></div></div>
          <div className="ag-muse-seasonbody">
            <div className="ag-muse-ring" style={{background:`conic-gradient(var(--ag-season-teal) ${seasonPct}%,var(--ag-line) 0)`}}><span><b>{seasonPct}%</b><small>of target</small></span></div>
            <div><small className="ag-muse-label">SALES</small><b className="ag-muse-mid">{moneyShort(seasonSales)}</b><p>of {moneyShort(seasonTarget)} target</p><small className="ag-muse-label">PRODUCT BILL RECEIPTS</small><b className="ag-muse-mid ag-muse-green">{moneyShort(seasonCollected)}</b><p>{seasonSales?Math.round(seasonCollected/seasonSales*100):0}% receipt-to-billing · {money(seasonDue)} season bills due{nonInvoiceDue?` · other account dues (all seasons) ${money(nonInvoiceDue)}`:""}</p>
            <div className="ag-muse-pills">{daysLeft===0?<span className="ag-muse-pill-green">Season complete · {seasonPct}% of target</span>:seasonDone>seasonPct?<span className="ag-muse-pill-red" title={`Season is ${seasonDone}% over but sales are ${seasonPct}% of target`}>▼ {seasonDone-seasonPct}% behind pace · need {money(Math.round(daysLeft?Math.max(0,(seasonTarget-seasonSales)/daysLeft):0))}/day</span>:<span className="ag-muse-pill-green" title={`Season is ${seasonDone}% over and sales are ${seasonPct}% of target`}>▲ On pace · {seasonPct}% of target</span>}<span className="ag-muse-pill-green">{daysLeft} days left</span></div></div>
          </div>
          <ol className="ag-muse-stages">{seasonStages.map(([st,when],i)=><li key={st} className={i===stageNow?"ag-now":i<stageNow?"ag-done":""}><span>{i<stageNow?<Check size={13} strokeWidth={3.2}/>:i+1}</span><b>{st}</b><small>{when}{i===stageNow?" · Now":""}</small></li>)}</ol>
          <div className="ag-muse-next"><div><small>NEXT ACTION</small><p>{stageNow>=4?"Season complete — collect the balance due and plan the next season.":`${seasonStages[Math.max(0,stageNow)][0]} stage — keep inputs ready and collect ${money(accountReceivable)} account due.`}</p></div><button className="ag-muse-outline ag-collect-action" onClick={()=>go("dues")}>Collect Dues <ArrowRight size={14}/></button></div>
        </section>
        <section className="ag-muse-card" data-widget="category" style={{display:widgetOn("category")?undefined:"none",order:orderOf("category")}}>
          <div className="ag-muse-head"><div><h2>Category-wise Sales</h2><p>{selSeason.name.replace("–","-")} · {api.bulkTest?"recorded item taxable values":moneyShort(seasonSales)}</p></div><div className="ag-muse-seg ag-muse-iconseg">{([["donut","Donut chart"],["bars","Bar chart"],["trend","Month trend"],["top","Top products"]] as const).map(([v,label],i)=><button key={v} className={cropView===v?"ag-on":""} onClick={()=>setCropView(v)} aria-label={label} title={label}>{[<ChartPie key="d" size={15}/>,<ChartColumn key="b" size={15}/>,<TrendingUp key="t" size={15}/>,<List key="l" size={15}/>][i]}</button>)}</div></div>
          {catRows.length===0?<div className="ag-muse-note">No category sales yet in {selSeason.name.replace("–","-")}. Bills you make will appear here category-wise.</div>:
          cropView==="donut"?<div className="ag-muse-cropbody">
            <div className="ag-muse-donut" title={catRows.map(r=>`${r.cat}: ${money(r.value)} (${Math.round(r.value/catSum*100)}%)`).join(" · ")} style={{background:`conic-gradient(${donut})`}}><span><b>{moneyShort(catTotal)}</b><small>{api.bulkTest?"Recorded item value":"Total Sales"}</small></span></div>
            <ul className="ag-muse-croplist">{catRows.map((r,i)=><li key={r.cat} title={`${r.cat}: ${money(r.value)} of ${money(catTotal)}`}><span><i style={{background:catVars[i%4]}}/><b>{r.cat}</b></span><span><b>{Math.round(r.value/catSum*100)}%</b> {moneyShort(r.value)}</span></li>)}</ul>
          </div>:
          cropView==="bars"?<ul className="ag-muse-catbars">{catRows.map((r,i)=><li key={r.cat} title={`${r.cat}: ${money(r.value)} (${Math.round(r.value/catSum*100)}%)`}><span><b>{r.cat}</b><small>{moneyShort(r.value)} · {Math.round(r.value/catSum*100)}%</small></span><div className="ag-muse-bar"><i style={{width:`${Math.max(3,r.value/catSum*100)}%`,background:catVars[i%4]}}/></div></li>)}</ul>:
          cropView==="trend"?<div className="ag-muse-cattrend">{catTrend.map(t=><span key={t.month} title={`${t.month}: ${money(t.total)}`}><i style={{height:`${Math.max(4,t.total/catTrendPeak*100)}%`}}/><small>{["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"][Number(t.month.slice(5,7))-1]}</small><small>{t.total?moneyShort(t.total):"—"}</small></span>)}</div>:
          <ul className="ag-muse-cattop">{topProducts.map((r,i)=><li key={r.name} title={`${r.name} (${r.cat}): ${money(Math.round(r.value))}`}><span><em>{i+1}</em><span><b>{r.name}</b><small>{r.cat} · {r.qty} qty</small></span></span><b>{moneyShort(Math.round(r.value))}</b></li>)}</ul>}
          <div className="ag-muse-note">↑ {catRows[0]?`${catRows[0].cat} leads at ${Math.round(catRows[0].value/catSum*100)}% — keep its inputs ready at the counter.`:"No category sales yet this season."}</div>
        </section>
      </div>

      <section className="ag-muse-card ag-muse-village ag-widget-full" data-widget="village" style={{display:widgetOn("village")?undefined:"none",order:orderOf("village")}}>
        <div className="ag-muse-head"><div><h2>Village Dues</h2><p>Map area: Hanamkonda, Warangal · Collections due</p></div><button className="ag-muse-link orange" onClick={()=>go("dues")}>View All <ArrowRight size={15}/></button></div>
        <div className="ag-muse-villagebody">
          <div className="ag-muse-map"><iframe title="Village dues map" src="https://www.openstreetmap.org/export/embed.html?bbox=79.44%2C17.92%2C79.68%2C18.09&layer=mapnik&marker=18.0059%2C79.5582" loading="lazy"/><span className="ag-muse-mapnote">Hanamkonda, Warangal area</span><span className="ag-muse-maplegend"><i className="d"/> Your area <i className="o"/> High Due <i className="t"/> Medium Due</span>{villages.slice(0,3).map(([v,x],i)=><span key={v} className={`ag-muse-mappin pin${i}`}><i aria-hidden="true"/><span><b>{v}</b><small>{money(x.due)} due</small></span></span>)}</div>
          <ul className="ag-muse-villagerows">{villages.slice(0,5).map(([v,x],i)=>{const dd=debtors.filter(c=>text(c.village)===v).map(c=>debtorDueDate(text(c.name))).sort()[0]||viewDate;const dleft=daysUntil(dd,viewDate);return <li key={v}><span className="ag-muse-pin"><MapPin size={16}/></span><div><div className="ag-muse-vrow"><span><b>{v}</b><small>{x.farmers} farmer · {dleft<0?`${-dleft} days overdue`:`Due in ${dleft} days`}</small></span><span className="ag-muse-vamt"><b>{money(x.due)}</b><small>{ledgerBalance?Math.round(x.due/ledgerBalance*100):0}% of total</small></span></div><div className="ag-muse-bar"><i style={{width:`${ledgerBalance?Math.max(4,x.due/ledgerBalance*100):0}%`,background:i===1?"var(--ag-p)":"var(--ag-season-clay)"}}/></div></div></li>})}</ul>
        </div>
        <div className="ag-muse-outstanding"><span>Total Outstanding <b>{money(ledgerBalance)}</b></span>{villages.length>0&&<button className="ag-collect-action" onClick={()=>go("dues")}>Collect {money(villages[0][1].due)} first — {villages[0][0]} <ArrowRight size={15}/></button>}</div>
      </section>

      <section className="ag-muse-card ag-widget-full" data-widget="expiry" style={{display:widgetOn("expiry")?undefined:"none",order:orderOf("expiry")}}>
          <div className="ag-muse-head"><div><h2>Stock Expiry Timeline</h2><p>Batches expiring · Act before it blocks</p></div><button className="ag-muse-link" onClick={()=>go(api.bulkTest?"stock":"batches")}>Manage Stock <ArrowRight size={15}/></button></div>
          {api.bulkTest&&<div className="ag-muse-note">Opening stock and expiry details need to be verified. Open Stock to review quantities.</div>}
          <div className="ag-muse-expirygrid">{expiryCards.map(b=>{const d=daysUntil(b.expiryDate);return <div key={text(b.id)} className="ag-muse-expirycard"><small>{date(b.expiryDate).slice(3).toUpperCase()}</small><b>{text(b.product)}</b><p>Batch {text(b.batchNo)} · {num(b.qty)} in stock</p><span className={d<0?"bad":d<=30?"warn":"safe"}>{d<0?`Expired ${-d} days ago`:d<=30?`Expires in ${d} days`:`Safe · ${d} days`}</span></div>})}</div>
        </section>
        <section className="ag-muse-card ag-widget-full" data-widget="counter" style={{display:widgetOn("counter")?undefined:"none",order:orderOf("counter")}}>
          <div className="ag-muse-head"><div><h2>Today's Counter Sales</h2><p>Live billing · Main Counter 01</p></div><span className="ag-muse-live2">● LIVE</span><button className="ag-muse-link" onClick={()=>go("new-sale")}>Open POS <ArrowRight size={15}/></button></div>
          {dayInvoices.length===0&&<div className="ag-muse-note">No bills yet today — showing your recent bills. Tap Counter Bill to start billing.</div>}
          <div className="ag-muse-tablewrap"><table className="ag-muse-table"><thead><tr><th>BILL</th><th>FARMER</th><th>PRODUCTS</th><th>AMOUNT</th><th>PAYMENT</th></tr></thead><tbody>{counterRows.map(r=><tr key={text(r.id)} onClick={()=>go("sales-invoices")}><td>{text(r.no)}<small className="ag-bill-time">{text(r.time)||text(r.createdAt).slice(11,16)||"—"} · {text(r.status)||"—"}</small></td><td><b>{text(r.customer)}</b></td><td title={linesOf(r).map(l=>`${l.product} x${num(l.qty)}`).join(", ")}>{linesOf(r).slice(0,2).map(l=>`${l.product} x${num(l.qty)}`).join(", ")}{linesOf(r).length>2?` +${linesOf(r).length-2} more`:""}</td><td><b>{money(totalsOf(r).total)}</b></td><td>{text(r.payMode)||text(r.status)}</td></tr>)}</tbody></table></div>
      </section>

      <div className="ag-muse-three ag-widget-group-contents">
        <section className="ag-muse-card" data-widget="profit" style={{display:widgetOn("profit")?undefined:"none",order:orderOf("profit")}}>
          <div className="ag-muse-head"><div><h2>Profit This Month</h2><p>Estimate from purchase prices</p></div><span className="ag-muse-ic ag-muse-ic-green"><TrendingUp size={20}/></span></div>
          <b className="ag-muse-big">{api.bulkTest?"Not verified":money(Math.round(grossProfit))}</b>
          <p className="ag-muse-sub">{api.bulkTest?"Source purchase costs and expenses not verified":`Gross profit · ${monthSalesNoGst?Math.round(grossProfit/monthSalesNoGst*100):0}% margin on ${money(Math.round(monthSalesNoGst))} sales (without GST)`}</p>
          <ul className="ag-muse-kv"><li><span><b>Cost of goods sold</b><small>Estimate at purchase price</small></span><b>{api.bulkTest?"Not verified":money(Math.round(costOfGoods))}</b></li><li><span><b>Expenses this month</b><small>Shop running costs</small></span><b>{api.bulkTest?"Not verified":money(Math.round(monthExpenses))}</b></li><li><span><b>Net profit (estimate)</b><small>Gross profit minus expenses</small></span><b className="ag-muse-green">{api.bulkTest?"Not verified":money(Math.round(netProfit))}</b></li></ul>
          <button className="ag-muse-link" onClick={()=>go("reports")}>Reports <ArrowRight size={15}/></button>
        </section>
        <section className="ag-muse-card" data-widget="efficiency" style={{display:widgetOn("efficiency")?undefined:"none",order:orderOf("efficiency")}}>
          <div className="ag-muse-head"><div><h2>Collection Activity</h2><p>Verified product receipts ÷ product bills this month</p></div><span className="ag-muse-ic ag-muse-ic-blue"><HandCoins size={20}/></span></div>
          <b className="ag-muse-big">{effPct}%</b>
          <div className="ag-muse-bar big"><i style={{width:`${Math.min(100,effPct)}%`,background:"var(--ag-p)"}}/></div>
          <ul className="ag-muse-kv"><li><span><b>Product receipts this month</b><small>Excludes loans, interest and unverified allocations</small></span><b>{money(monthCollected)}</b></li><li><span><b>Sold this month</b><small>{monthInvoices.length} bills</small></span><b>{money(monthSales)}</b></li><li><span><b>Original bill due</b><small>Includes any charges recorded on invoices</small></span><b className="ag-muse-orange">{money(stillCredit)}</b></li></ul>
          <button className="ag-muse-collect ag-collect-action" onClick={()=>go("dues")}>Collect</button>
        </section>
        <section className="ag-muse-card" data-widget="aging" style={{display:widgetOn("aging")?undefined:"none",order:orderOf("aging")}}>
          <div className="ag-muse-head"><div><h2>Credit Aging</h2><p>Unpaid bills by age — chase the oldest</p></div><span className="ag-muse-ic ag-muse-ic-peach"><Wallet size={20}/></span></div>
          <ul className="ag-muse-aging">{aging.filter(a=>a.count>0).map(a=><li key={a.label}><div><b>{a.label}</b><small>{a.count} bills</small><b>{money(a.amt)}</b></div><div className="ag-muse-bar"><i style={{width:`${totalUnpaid?a.amt/totalUnpaid*100:0}%`,background:"var(--ag-p)"}}/></div></li>)}</ul>
          {aging.every(a=>a.count===0)&&<div className="ag-muse-note">No unpaid bills. All credit is collected.</div>}<div className="ag-muse-foot"><b>Total unpaid bills {money(totalUnpaid)}{nonInvoiceDue?` · other account dues ${money(nonInvoiceDue)}`:""}</b><button className="ag-muse-link orange" onClick={()=>go("dues")}>All Dues <ArrowRight size={15}/></button></div>
        </section>
      </div>

      <div className="ag-muse-three ag-widget-group-contents">
        <section className="ag-muse-card" data-widget="cashflow" style={{display:widgetOn("cashflow")?undefined:"none",order:orderOf("cashflow")}}>
          <div className="ag-muse-head"><div><h2>Cash Flow — Next 7 Days</h2><p>Due this week, including overdue</p></div><span className="ag-muse-ic ag-muse-ic-blue"><CalendarDays size={20}/></span></div>
          <div className="ag-muse-cashboxes"><div><small>TO GET</small><b className="ag-muse-green">{money(weekGet)}</b><p>of {money(ledgerBalance)} total dues</p></div><div><small>TO PAY</small><b className="ag-muse-orange">{money(weekPay)}</b><p>of {money(payable)} to suppliers</p></div></div>
          {weekGet===0&&weekPay===0&&<div className="ag-muse-note">Nothing due this week. Next to collect {money(ledgerBalance)} · next to pay {money(payable)} — see Amount to Get / Pay above.</div>}<div className="ag-muse-foot"><b>Net this week <span className="ag-muse-green">{money(weekGet-weekPay)}</span></b><button className="ag-muse-link" onClick={()=>go("cashbook")}>Cashbook <ArrowRight size={15}/></button></div>
        </section>
        <section className="ag-muse-card" data-widget="balances" style={{display:widgetOn("balances")?undefined:"none",order:orderOf("balances")}}>
          <div className="ag-muse-head"><div><h2>{api.bulkTest?"Working cash movement":"Cash / Bank / UPI Balance"}</h2><p>From your records · no opening balance added</p></div><span className="ag-muse-ic ag-muse-ic-blue"><Landmark size={20}/></span></div>
          <b className="ag-muse-big">{money(netBal)}</b>
          <p className="ag-muse-sub">Net balance = received {money(totalBal)} − money out {money(moneyOutAll)} (supplier payments, cash lent, expenses and payouts)</p>
          <div className="ag-muse-stackbar"><i style={{width:`${totalBal?cashBal/totalBal*100:0}%`,background:"var(--ag-season-sage)"}}/><i style={{width:`${totalBal?upiBal/totalBal*100:0}%`,background:"var(--ag-p)"}}/><i style={{width:`${totalBal?bankBal/totalBal*100:0}%`,background:"var(--ag-season-teal)"}}/></div>
          <ul className="ag-muse-kv"><li><span><b>{api.bulkTest?"Cash received":"Cash balance"}</b><small>{totalBal?Math.round(cashBal/totalBal*100):0}% of {api.bulkTest?"money received":"balance · in hand"}</small></span><b>{money(cashBal)}</b></li><li><span><b>{api.bulkTest?"UPI received":"UPI balance"}</b><small>{totalBal?Math.round(upiBal/totalBal*100):0}% of balance</small></span><b>{money(upiBal)}</b></li><li><span><b>{api.bulkTest?"Bank / other received":"Bank / card balance"}</b><small>{totalBal?Math.round(bankBal/totalBal*100):0}% of balance</small></span><b>{money(bankBal)}</b></li><li><span><b>Money out (all records)</b><small>Supplier payments, cash lent, expenses and payouts</small></span><b>{money(moneyOutAll)}</b></li></ul>
          <div className="ag-muse-foot"><b>Net this month {money(monthMoneyReceived-moneyOutMonth)}</b><button className="ag-muse-link" onClick={()=>go("cashbook")}>Cashbook <ArrowRight size={15}/></button></div>
        </section>
        <section className="ag-muse-card" data-widget="gst" style={{display:widgetOn("gst")?undefined:"none",order:orderOf("gst")}}>
          {api.bulkTest?<><div className="ag-muse-head"><div><h2>GST source review</h2><p>Tax documents and source firm need verification</p></div><span className="ag-muse-ic ag-muse-ic-peach"><Tags size={20}/></span></div><b className="ag-muse-big">Not verified</b><p>Purchase tax, payable tax and tax split cannot be confirmed from imported records.</p><button className="ag-muse-gstbtn" onClick={()=>go("gst")}>Open GST Summary</button></>:<><div className="ag-muse-head"><div><h2>GST to Pay</h2><p>Estimate · file by 20 Jan ({Math.max(0,daysUntil(`${Number(viewDate.slice(0,4))+(Number(viewDate.slice(5,7))===12?1:0)}-${Number(viewDate.slice(5,7))===12?"01":String(Number(viewDate.slice(5,7))+1).padStart(2,"0")}-20`,viewDate))} days)</p></div><span className="ag-muse-ic ag-muse-ic-peach"><Tags size={20}/></span></div>
          <b className="ag-muse-big">{money(Math.round(gstPay))}</b>
          <ul className="ag-muse-kv"><li><span><b>GST collected</b><small>On this month sales</small></span><b>{money(Math.round(gstCollected))}</b></li><li><span><b>GST paid on purchases</b><small>Input credit this month</small></span><b>{money(Math.round(gstPaid))}</b></li><li><span><b>Net GST to pay</b><small>Collected minus input credit</small></span><b className="ag-muse-orange">{money(Math.round(gstPay))}</b></li></ul>
          <div className="ag-muse-note">File GSTR-3B by the 20th. Input credit already reduced above.</div><button className="ag-muse-gstbtn" onClick={()=>go("gst")}>Open GST Summary</button></>}
        </section>
      </div>

      <section className="ag-muse-card ag-muse-attention ag-widget-full" data-widget="attention" style={{display:widgetOn("attention")?undefined:"none",order:orderOf("attention")}}>
        <div className="ag-muse-head"><div><h2>Needs Attention</h2><p>Low stock, expiry, licences and dues — tap any item to act</p></div><span className="ag-muse-count">{attentionItems.length}</span></div>
        <div className="ag-muse-attgrid">{attentionItems.map(a=><button key={a.label} onClick={()=>go(a.to)}><span className="ag-muse-warn"><TriangleAlert size={17}/></span><span><b>{a.label}</b><small>{a.sub}</small></span><ArrowRight size={16}/></button>)}</div>
      </section>
      <section className="ag-card ag-dashd-holiday-card ag-widget-full" data-widget="holidays" style={{display:widgetOn("holidays")?undefined:"none",order:orderOf("holidays")}}>
        <header className="ag-card-head"><h2><PartyPopper size={17} /> Holiday Calendar</h2><span className="ag-count">{nextHolidays.length}</span></header>
        <ul className="ag-dashd-holiday-list">{nextHolidays.map(([d,n])=><li key={d}><span><b>{n}</b><small>{weekday(d)}, {date(d)}</small></span><em>{daysUntil(d, viewDate)===0?"Today":`in ${daysUntil(d, viewDate)} days`}</em></li>)}</ul>
      </section>
      <div className="ag-dashd-end"><span>Dashboard · updated {weather.updated||"today"} IST · {api.bulkTest?"Bulk test data":"Sample data until your real shop data is added"}</span><button className="ag-dashd-backtop" onClick={(e)=>{(e.currentTarget.closest(".ag-content") as HTMLElement|null)?.scrollTo({top:0,behavior:"smooth"})}}><ArrowUp size={15}/> Back to top</button></div>
    </div>
  );
}

/* ================================================================== */
/* Stock overview                                                      */
/* ================================================================== */

export function StockOverview(props:ScreenProps){return props.api.bulkTest?<HistoricalStockOverview {...props}/>:<NormalStockOverview {...props}/>;}
function NormalStockOverview({ api, go }: ScreenProps) {
  const { store } = api;
  const products = store.products ?? [];
  const [tab, setTab] = useState("All");
  const [query, setQuery] = useState("");
  const order = { "Out of stock": 0, Low: 1, "In stock": 2 } as Record<string, number>;
  const rows = products
    .filter((p) => (tab === "All" || stockState(p) === tab) && text(p.name).toLowerCase().includes(query.trim().toLowerCase()))
    .sort((a, b) => order[stockState(a)] - order[stockState(b)]);

  return (
    <>
      <header className="ag-page-head">
        <div>
          <h1>Stock overview</h1>
          <p>Stock in hand for every product, with low and zero stock on top.</p>
        </div>
        <div className="ag-actions ag-noprint">
          <PrintPageButton />
          <button className="ag-btn ag-btn-soft" onClick={() => go("stock-adjustments", true)}>
            Adjust stock
          </button>
          <button className="ag-btn ag-btn-primary" onClick={() => go("purchase-orders", true)}>
            <Plus size={17} /> New purchase order
          </button>
        </div>
      </header>
      <Stats
        stats={[
          { label: "Stock value at cost", value: moneyShort(sum(products, (p) => num(p.stock) * num(p.purchasePrice))) },
          { label: "At reorder level", value: String(products.filter((p) => stockState(p) === "Low").length), tone: "warn" },
          { label: "Out of stock", value: String(products.filter((p) => stockState(p) === "Out of stock").length), tone: "bad" },
        ]}
      />
      <section className="ag-card ag-table-card">
        <div className="ag-toolbar">
          <div className="ag-tabs" role="tablist" aria-label="Filter by stock level">
            {["All", "Out of stock", "Low", "In stock"].map((value) => (
              <button key={value} role="tab" aria-selected={tab === value} className={tab === value ? "ag-on" : ""} onClick={() => setTab(value)}>
                {value} <span>{value === "All" ? products.length : products.filter((p) => stockState(p) === value).length}</span>
              </button>
            ))}
          </div>
          <label className="ag-search">
            <Search size={16} />
            <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search stock" aria-label="Search stock" />
          </label>
        </div>
        {rows.length === 0 ? (
          <Empty title="Nothing matches">Try a different word, or choose another filter.</Empty>
        ) : (
          <div className="ag-table-scroll">
            <table className="ag-table">
              <thead>
                <tr>
                  <th>Product</th>
                  <th>Kept at</th>
                  <th className="ag-r">In stock</th>
                  <th className="ag-r">Reorder level</th>
                  <th>Next expiry</th>
                  <th className="ag-r">Value at cost</th>
                  <th>Level</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((product) => {
                  const next = pickBatch(store, text(product.name));
                  return (
                    <tr key={product.id} onClick={() => go("products")}>
                      <td>
                        <span className="ag-product">
                          <ProductMark product={product} />
                          <span className="ag-two">
                            <span className="ag-strong">{text(product.name)}</span>
                            <small>
                              {productSubline(product)}, {text(product.packSize)}
                            </small>
                          </span>
                        </span>
                      </td>
                      <td>{text(product.rack) || "—"}</td>
                      <td className="ag-r ag-num ag-strong">
                        {num(product.stock)} <small className="ag-dim">{text(product.unit).toLowerCase()}s</small>
                      </td>
                      <td className="ag-r ag-num">{num(product.reorder)}</td>
                      <td>{next ? <ExpiryCell value={next.expiryDate} /> : <span className="ag-dim">No live batch</span>}</td>
                      <td className="ag-r ag-num">{money(num(product.stock) * num(product.purchasePrice))}</td>
                      <td>
                        <Pill value={stockState(product)} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}

/* ================================================================== */
/* Dues and ledger                                                     */
/* ================================================================== */

export function Dues({ api, go, ui }: ScreenProps) {
  const { store } = api;
  const customers = (store.customers ?? []).filter((c) => num(c.balance) > 0).sort((a, b) => num(b.balance) - num(a.balance));
  const suppliers = (store.suppliers ?? []).filter((s) => num(s.balance) > 0).sort((a, b) => num(b.balance) - num(a.balance));
  const [duePage,setDuePage]=useState(1);
  const customerPage=boundedPage(customers,duePage,50);
  const [picked, setPicked] = useState<{ side: "customer" | "supplier"; name: string } | null>(
    customers[0] ? { side: "customer", name: text(customers[0].name) } : null,
  );

  const statement = useMemo(
    () => (picked ? [...statementEntries(store, picked.side, picked.name)].reverse() : []),
    [picked, store],
  );

  const list = (side: "customer" | "supplier", rows: Row[]) =>
    rows.length === 0 ? (
      <Empty title="No dues">{side === "customer" ? "Every customer has paid in full." : "You have paid every supplier in full."}</Empty>
    ) : (
      <ul className="ag-party-list">
        {rows.map((row) => {
          const over = side === "customer" && num(row.creditLimit) > 0 && num(row.balance) > num(row.creditLimit);
          return (
            <li key={row.id}>
              <button className={picked?.side === side && picked.name === row.name ? "ag-on" : ""} onClick={() => setPicked({ side, name: text(row.name) })}>
                <span className="ag-two ag-grow">
                  <span className="ag-strong">{text(row.name)}</span>
                  <small>{side === "customer" ? `${text(row.village) || text(row.type)}, ${num(row.creditDays)} days credit` : `${text(row.city)}, ${num(row.creditDays)} days credit`}</small>
                </span>
                {over && <Pill value="Over limit" tone="bad" />}
                <b className="ag-num">{money(row.balance)}</b>
              </button>
            </li>
          );
        })}
      </ul>
    );

  return (
    <>
      <header className="ag-page-head">
        <div>
          <h1>Dues and ledger</h1>
          <p>Who owes you, and whom you owe. Choose a name to see its statement.</p>
        </div>
        <div className="ag-actions">
          <button className="ag-btn ag-btn-soft" onClick={() => go("supplier-payments", true)}>
            Pay a supplier
          </button>
          <button className="ag-btn ag-btn-primary" onClick={() => go("receipts", true)}>
            <Plus size={17} /> Record a receipt
          </button>
        </div>
      </header>
      <div className="ag-two-col">
        <section className="ag-card">
          <header className="ag-card-head">
            <h2>Customers owe you</h2>
            <b className="ag-num ag-tone-good">{money(sum(customers, (c) => num(c.balance)))}</b>
          </header>
          {list("customer",api.bulkTest?customerPage.rows:customers)}
          {api.bulkTest&&customerPage.pages>1&&<footer className="ag-grid-foot"><button className="ag-btn ag-btn-soft" disabled={customerPage.page<=1} onClick={()=>setDuePage(customerPage.page-1)}>Previous</button><span>Page {customerPage.page} of {customerPage.pages} · {customerPage.total} customers</span><button className="ag-btn ag-btn-soft" disabled={customerPage.page>=customerPage.pages} onClick={()=>setDuePage(customerPage.page+1)}>Next</button></footer>}
        </section>
        <section className="ag-card">
          <header className="ag-card-head">
            <h2>You owe suppliers</h2>
            <b className="ag-num ag-tone-warn">{money(sum(suppliers, (s) => num(s.balance)))}</b>
          </header>
          {list("supplier", suppliers)}
        </section>
      </div>
      {picked && (
        <section className="ag-card ag-table-card">
          <header className="ag-card-head ag-card-head-pad">
            <h2>Statement for {picked.name}</h2>
            <button className="ag-btn ag-btn-soft" onClick={() => ui.print(statementDoc(store, picked.side, picked.name))}>
              <Printer size={16} /> Print statement
            </button>
          </header>
          {statement.length === 0 ? (
            <Empty title="No entries yet">This balance was entered as an opening balance.</Empty>
          ) : (
            <div className="ag-table-scroll">
              <table className="ag-table">
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>Entry</th>
                    <th className="ag-r">{picked.side === "customer" ? "Billed" : "Bill amount"}</th>
                    <th className="ag-r">{picked.side === "customer" ? "Received or returned" : "Paid or returned"}</th>
                  </tr>
                </thead>
                <tbody>
                  {statement.map((entry, index) => (
                    <tr key={index}>
                      <td>{date(entry.date)}</td>
                      <td className="ag-strong">{entry.what}</td>
                      <td className="ag-r ag-num">{entry.added ? money(entry.added) : ""}</td>
                      <td className="ag-r ag-num ag-tone-good">{entry.settled ? money(entry.settled) : ""}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}
    </>
  );
}

/* ================================================================== */
/* Cash and bank book                                                  */
/* ================================================================== */

export function Cashbook({ api, go, prefill }: ScreenProps) {
  const { store } = api;
  const [tab, setTab] = useState("All");
  const [cashbookDay,setCashbookDay]=useState(api.bulkTest?text(prefill?.cashbookDay):"");
  const entries = useMemo(
    () =>
      (api.bulkTest?historicalCashbookEntries(store,api.firmId||"main"):[
        ...(store.receipts ?? []).filter(r=>!isHistoricalPaymentIn(r)&&r.sourceImport!==true&&(!api.bulkTest||r.historicalTest===true)&&!isPaddyReceipt(r)&&r.status!=="Cancelled"&&r.status!=="Reversed").map((r) => ({ id: r.id, date: text(r.date), what: loanPostingOf(r)?`Loan repayment from ${text(r.customer)} · principal ${money(loanPostingOf(r)!.principalPaid)}, interest ${money(loanPostingOf(r)!.interestPaid)}${r.historicalTest===true?" · "+historicalReceiptSourceLabel(r):""}`:r.historicalTest===true?`Payment received from ${text(r.customer)} · ${historicalReceiptSourceLabel(r)}`:`Received from ${text(r.customer)}`, ref: text(r.no), mode: text(r.mode), moneyIn: num(r.amount), moneyOut: 0 })),
        ...(api.bulkTest?[]:paddyCashbookEntries(store.receipts??[])),
        ...cropIntakeCashbook(store,api.bulkTest),
        ...cropMillCashbook(store,api.bulkTest),
        ...(api.bulkTest?historicalCancellationCashbookEntries(store):[]),
        ...(api.bulkTest?[]:store["supplier-payments"]??[]).map((r) => ({ id: r.id, date: text(r.date), what: `Paid to ${text(r.supplier)}`, ref: text(r.no), mode: text(r.mode), moneyIn: 0, moneyOut: num(r.amount) })),
        ...(store["sales-returns"]??[]).filter(r=>r.status==="Refunded"&&num(r.refundAmount)>0&&(!api.bulkTest||r.historicalReturn===true)).map(r=>({id:`refund-${r.id}`,date:text(r.date),what:`Recorded return refund to ${text(r.customer)}${r.historicalReturn===true?" · "+(text(r.sourceFirm)||"Source firm not recorded"):""}`,ref:`${text(r.no)} · ${text(r.invoiceNo)}`,mode:r.refundMode==="Cash refund"?"Cash":r.refundMode==="UPI refund"?"UPI":"Bank transfer",moneyIn:0,moneyOut:num(r.refundAmount)})),
        ...(store["cash-advances"]??[]).filter(r=>(!api.bulkTest||r.historicalTest===true)&&r.sourceImport!==true&&r.status!=="Cancelled"&&r.status!=="Reversed").map((r) => ({ id: r.id, date: text(r.date), what: `Cash lent to ${text(r.customer)}${r.historicalTest===true?" · "+text(r.sourceFirm):""}`, ref: text(r.no), mode: text(r.mode), moneyIn: 0, moneyOut: num(r.amount) })),
        ...(api.bulkTest?[]:store.expenses??[]).map((r) => ({ id: r.id, date: text(r.date), what: `${text(r.category)}${r.paidTo ? `, ${text(r.paidTo)}` : ""}`, ref: text(r.no), mode: text(r.mode), moneyIn: 0, moneyOut: num(r.amount) })),
      ])
        .filter((e) => (!cashbookDay||e.date===cashbookDay)&&(tab === "All" || (tab === "Cash" ? e.mode === "Cash" : e.mode !== "Cash")))
        .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0)),
    [store, tab, api.bulkTest, api.firmId, cashbookDay],
  );
  const totalIn = entries.reduce((s, e) => s + e.moneyIn, 0);
  const totalOut = entries.reduce((s, e) => s + e.moneyOut, 0);

  return (
    <>
      <header className="ag-page-head">
        <div>
          <h1>Cash and bank book</h1>
          <p>{api.bulkTest?"Operational working-copy cash movement only. Historical Payment-In source records are not posted to this cashbook; see Vyapar History for complete source transactions.":"Built from monetary receipts, supplier payments, return refunds, actual crop payouts, actual mill receipts and expenses. Crop debt offsets are not cash in."}</p>
        </div>
        <div className="ag-actions ag-noprint">
          {api.bulkTest&&<><input aria-label="Cashbook date" type="date" value={cashbookDay} onChange={e=>setCashbookDay(e.target.value)}/><button className="ag-btn ag-btn-soft" onClick={()=>setCashbookDay(todayIso())}>Today</button><button className="ag-btn ag-btn-soft" onClick={()=>setCashbookDay("")}>All dates</button></>}
          <PrintPageButton />
          {!api.bulkTest&&<button className="ag-btn ag-btn-primary" onClick={() => go("expenses", true)}>
            <Plus size={17} /> New expense
          </button>}
        </div>
      </header>
      {api.bulkTest&&cashbookDay&&<p className="ag-footnote">Day report · {date(cashbookDay)} · counter sales {money(dailySalesSummary(store["sales-invoices"]??[],cashbookDay,api.firmId||"main").amount)}. Cash received and sales revenue are separate.</p>}
      <Stats
        stats={[
          { label: "Money in", value: money(totalIn), tone: "good" },
          { label: "Money out", value: money(totalOut), tone: "warn" },
          { label: "Net movement", value: money(totalIn - totalOut), note: totalIn - totalOut < 0 ? "More went out than came in" : "More came in than went out" },
        ]}
      />
      <section className="ag-card ag-table-card">
        <div className="ag-toolbar">
          <div className="ag-tabs" role="tablist" aria-label="Filter by cash or bank">
            {["All", "Cash", "Bank and UPI"].map((value) => (
              <button key={value} role="tab" aria-selected={tab === value} className={tab === value ? "ag-on" : ""} onClick={() => setTab(value)}>
                {value}
              </button>
            ))}
          </div>
        </div>
        {entries.length === 0 ? (
          <Empty title="No entries">Receipts, payments and expenses appear here as you save them.</Empty>
        ) : (
          <div className="ag-table-scroll">
            <table className="ag-table">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Entry</th>
                  <th>Number</th>
                  <th>Mode</th>
                  <th className="ag-r">Money in</th>
                  <th className="ag-r">Money out</th>
                </tr>
              </thead>
              <tbody>
                {entries.map((entry) => (
                  <tr key={entry.id}>
                    <td>{date(entry.date)}</td>
                    <td className="ag-strong">{entry.what}</td>
                    <td>
                      <span className="ag-id">{entry.ref}</span>
                    </td>
                    <td>{entry.mode}</td>
                    <td className="ag-r ag-num ag-tone-good">{entry.moneyIn ? money(entry.moneyIn) : ""}</td>
                    <td className="ag-r ag-num">{entry.moneyOut ? money(entry.moneyOut) : ""}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}

/* ================================================================== */
/* GST summary                                                         */
/* ================================================================== */

const byRate = (rows: Row[]) => {
  const map = new Map<number, { taxable: number; tax: number }>();
  rows.forEach((row) =>
    linesOf(row).forEach((line) => {
      const slab = map.get(num(line.gst)) ?? { taxable: 0, tax: 0 };
      slab.taxable += lineTaxable(line);
      slab.tax += lineTax(line);
      map.set(num(line.gst), slab);
    }),
  );
  return map;
};

function ImportedGstSummary({api}:ScreenProps){
 const [month,setMonth]=useState("all"),[source,setSource]=useState("");
 const report=historicalGstReport(api.store,api.firmId||"main",source,month);
 const amount=(n:number|null)=>n===null?"Not recorded":money(n);
 const exportCsv=()=>{const rows=[["Imported source review only — not a GST filing"],["Source firm","Date","Document","Type","Taxable value","Recorded GST","Invoice value","Unexplained source difference"],...report.records.map(r=>[r.firm,r.date,r.no,r.type,r.taxable??"Not recorded",r.tax??"Not recorded",r.total,r.difference??"Not recorded"])];const blob=new Blob([rows.map(row=>row.map(safeCsvCell).join(",")).join("\n")],{type:"text/csv"});const a=document.createElement("a");a.href=URL.createObjectURL(blob);a.download="imported-gst-review-"+month+".csv";a.click();URL.revokeObjectURL(a.href);};
 return <><header className="ag-page-head"><div><h1>GST summary</h1><p>Imported source GST review · invoice and return totals, not a GST return.</p></div><span style={{display:"flex",gap:8,flexWrap:"wrap"}}><input type="month" aria-label="GST month" value={month==="all"?"":month} onChange={e=>setMonth(e.target.value||"all")}/><button className="ag-btn ag-btn-soft" onClick={()=>setMonth("all")}>All months</button><select aria-label="GST source firm" value={source} onChange={e=>setSource(e.target.value)}><option value="">All source firms</option>{report.firms.map(f=><option key={f} value={f}>{f}</option>)}</select><button className="ag-btn ag-btn-soft" onClick={exportCsv}>Export CSV</button><PrintPageButton/></span></header>
 <Stats stats={[{label:"Recorded sales GST · net",value:money(report.tax),note:report.unknown?report.unknown+" records have missing source tax values":"After recorded returns"},{label:"Purchase GST / input credit",value:"Not verified",note:"Requires source purchase and tax records"},{label:"GST payable / credit",value:"Not verified",note:"Source firm and tax split need confirmation"}]}/>
 <section className="ag-card"><p className="ag-footnote">Original invoice GST is shown as recorded, not assumed to be CGST/SGST or IGST. Returns appear on their actual return dates. Purchase GST and payable tax are not calculated from unrelated demo records. Verify tax documents and firm GSTIN before filing.</p>{report.differenceCount>0&&<p className="ag-form-alert" role="status">{report.differenceCount} source documents have a difference between recorded taxable + GST and bill amount: {money(report.difference)} net difference. This is not automatically GST or a payment difference. Verify source documents.</p>}</section>
 <section className="ag-card ag-table-card"><header className="ag-card-head ag-card-head-pad"><h2>Source invoice and return tax values · {report.records.length}</h2></header><div className="ag-table-scroll"><table className="ag-table"><thead><tr><th>Firm</th><th>Date</th><th>Document</th><th>Type</th><th className="ag-r">Recorded taxable value</th><th className="ag-r">Recorded GST</th><th className="ag-r">Bill amount</th><th className="ag-r">Source difference</th></tr></thead><tbody>{report.records.map(r=><tr key={r.id}><td>{r.firm}</td><td>{date(r.date)}</td><td>{r.no}</td><td>{r.type}</td><td className="ag-r ag-num">{amount(r.taxable)}</td><td className="ag-r ag-num">{amount(r.tax)}</td><td className="ag-r ag-num">{money(r.total)}</td><td className="ag-r ag-num">{amount(r.difference)}</td></tr>)}</tbody><tfoot><tr><th colSpan={4}>Recorded totals</th><th className="ag-r">{money(report.taxable)}</th><th className="ag-r">{money(report.tax)}</th><th className="ag-r">{money(report.total)}</th><th className="ag-r">{money(report.difference)}</th></tr></tfoot></table></div></section></>;
}
export function GstSummary(props:ScreenProps) {return props.api.bulkTest?<ImportedGstSummary {...props}/>:<NativeGstSummary {...props}/>;}
function NativeGstSummary({ api }: ScreenProps) {
  const { store } = api;
  const [month, setMonth] = useState("all");
  const inMonth = (row: Row) => month === "all" || text(row.date).startsWith(month);
  const sales = byRate(live(store["sales-invoices"] ?? []).filter(inMonth));
  const purchases = byRate((store["purchase-bills"] ?? []).filter(inMonth));
  const rates = [...new Set([...sales.keys(), ...purchases.keys()])].sort((a, b) => a - b);
  const output = [...sales.values()].reduce((s, v) => s + v.tax, 0);
  const input = [...purchases.values()].reduce((s, v) => s + v.tax, 0);
  const net = output - input;

  return (
    <>
      <header className="ag-page-head">
        <div>
          <h1>GST summary</h1>
          <p>Worked out from your sales invoices and purchase bills. Share it with your accountant when filing.</p>
        </div>
        <span style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <input type="month" aria-label="GST month" value={month === "all" ? "" : month} onChange={(e) => setMonth(e.target.value || "all")} />
          <button className="ag-btn ag-btn-soft" onClick={() => setMonth("all")}>All months</button>
          <button className="ag-btn ag-btn-soft" onClick={() => {
            const rows = [["GST rate","Taxable sales","CGST","SGST","Taxable purchases","Input GST"], ...rates.map((rate) => { const sv = sales.get(rate) ?? {taxable:0,tax:0}; const pv = purchases.get(rate) ?? {taxable:0,tax:0}; return [rate+"%", Math.round(sv.taxable), Math.round(sv.tax/2), Math.round(sv.tax/2), Math.round(pv.taxable), Math.round(pv.tax)]; })];
            const blob = new Blob([rows.map((r) => r.map(safeCsvCell).join(",")).join("\n")], { type: "text/csv" });
            const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = `gst-${month}.csv`; a.click(); URL.revokeObjectURL(a.href);
          }}>Export CSV</button>
          <PrintPageButton />
        </span>
      </header>
      <Stats
        stats={[
          { label: "GST collected on sales", value: money(Math.round(output)) },
          { label: "GST paid on purchases", value: money(Math.round(input)), note: "Input tax credit" },
          net >= 0
            ? { label: "GST to pay", value: money(Math.round(net)), tone: "warn" }
            : { label: "Credit carried forward", value: money(Math.round(-net)), tone: "good" },
        ]}
      />
      <section className="ag-card ag-table-card">
        <div className="ag-table-scroll">
          <table className="ag-table">
            <thead>
              <tr>
                <th>GST rate</th>
                <th className="ag-r">Taxable sales</th>
                <th className="ag-r">CGST</th>
                <th className="ag-r">SGST</th>
                <th className="ag-r">Taxable purchases</th>
                <th className="ag-r">Input GST</th>
              </tr>
            </thead>
            <tbody>
              {rates.map((rate) => {
                const s = sales.get(rate) ?? { taxable: 0, tax: 0 };
                const p = purchases.get(rate) ?? { taxable: 0, tax: 0 };
                return (
                  <tr key={rate}>
                    <td className="ag-strong">{rate}%</td>
                    <td className="ag-r ag-num">{money(Math.round(s.taxable))}</td>
                    <td className="ag-r ag-num">{money(Math.round(s.tax / 2))}</td>
                    <td className="ag-r ag-num">{money(Math.round(s.tax / 2))}</td>
                    <td className="ag-r ag-num">{money(Math.round(p.taxable))}</td>
                    <td className="ag-r ag-num">{money(Math.round(p.tax))}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <footer className="ag-table-foot">Sales are treated as within the state, so tax is split equally into CGST and SGST.</footer>
      </section>
    </>
  );
}

/* ================================================================== */
/* Reports                                                             */
/* ================================================================== */

export function Reports({ api }: ScreenProps) {
  const { store } = api;
  const [reportTab,setReportTab]=useState<"sales"|"finance">("sales");
  const [reportSource,setReportSource]=useState("");
  const oldReport=api.bulkTest?historicalSalesReport(store,api.firmId||"main",reportSource):null;
  const invoices = oldReport?.invoices??postedSalesRows(store["sales-invoices"] ?? []);
  const products = store.products ?? [];
  const find = (name: string) => products.find((p) => p.name === name);

  const sold = oldReport?.sold??new Map<string, { qty: number; value: number; cost: number }>();
  if(!oldReport)invoices.forEach((row) =>
    linesOf(row).forEach((line) => {
      const entry = sold.get(line.product) ?? { qty: 0, value: 0, cost: 0 };
      entry.qty += num(line.qty);
      entry.value += lineTaxable(line);
      entry.cost += num(line.qty) * num(find(line.product)?.purchasePrice);
      sold.set(line.product, entry);
    }),
  );
  const salesValue = oldReport?.salesValue??[...sold.values()].reduce((s, v) => s + v.value, 0);
  const cost = [...sold.values()].reduce((s, v) => s + v.cost, 0);
  const discounts = sum(invoices, (r) => num(r.discount));
  const expenses = sum(store.expenses ?? [], (r) => num(r.amount));
  const gross = salesValue - discounts - cost;
  const netProfit = gross - expenses;

  const categories = oldReport?.categories??CATEGORIES.slice(0, 3).map((category) => ({
    category,
    value: [...sold.entries()].filter(([name]) => find(name)?.category === category).reduce((s, [, v]) => s + v.value, 0),
  }));
  const top = [...sold.entries()].sort((a, b) => b[1].value - a[1].value).slice(0, 6);
  const modes = oldReport?.modes??new Map<string, number>();
  if(!oldReport)invoices.forEach((row) => modes.set(text(row.payMode), (modes.get(text(row.payMode)) ?? 0) + totalsOf(row).total));
  const modeTotal = Math.max(1, [...modes.values()].reduce((s, v) => s + v, 0));
  const repTotal = oldReport?.totals.billed??sum(invoices, productInvoiceAmount);
  const originalBills = oldReport?.totals.billed??sum(invoices, (r) => totalsOf(r).total);
  const repCollected = oldReport?.totals.settled??sum(invoices, (r) => Math.min(num(r.paid), totalsOf(r).total));
  const repDue = oldReport?.totals.due??sum(invoices,dueOf);
  const categoryTotal=oldReport?.lineValue??salesValue;
  const embedded = sum(invoices,invoiceEmbeddedInterest);

  return (
    <>
      <header className="ag-page-head">
        <div>
          <h1>Reports</h1>
          <p>Worked out from every invoice, purchase price and expense saved so far.</p>
        </div>
        <PrintPageButton />
      </header>
      <nav className="ag-tabs ag-fin-tabs ag-noprint" aria-label="Report type" style={{marginBottom:12}}>
        <button type="button" aria-pressed={reportTab==="sales"} className={reportTab==="sales"?"ag-on":""} onClick={()=>setReportTab("sales")}> <ChartColumn size={15}/> Product sales</button>
        <button type="button" aria-pressed={reportTab==="finance"} className={reportTab==="finance"?"ag-on":""} onClick={()=>setReportTab("finance")}><Landmark size={15}/> Cash loans &amp; interest</button>
      </nav>
      {reportTab==="finance"?<FinancialReportSheet key={api.firmId||"main"} store={store} firm={api.firmId||"main"} shop={text((store.shop??[])[0]?.shopName)} history={!!api.bulkTest}/>:<>
      <section className="ag-rep-hero"><h2>Product sales reports</h2><p>Only product bills, costs and shop expenses. Loan principal and separately collected interest are reported in Cash loans &amp; interest.</p>{oldReport&&<label>Source firm <select aria-label="Report source firm" value={reportSource} onChange={e=>setReportSource(e.target.value)}><option value="">All source firms</option>{oldReport.sourceFirms.map(f=><option key={f} value={f}>{f}</option>)}</select></label>}</section>
      <div className="ag-rep-kpis">
        <div className="ag-rep-kpi ag-rep-kpi-0"><small>Product Sales</small><b>{money(repTotal)}</b><span>{invoices.length} invoices · {oldReport?"returns and cancellations excluded":"interest excluded"}</span></div>
        <div className="ag-rep-kpi ag-rep-kpi-1"><small>{oldReport?"Net Bills Settled":"Original Bills Settled"}</small><b>{money(repCollected)}</b><span>{originalBills ? Math.round((repCollected / originalBills) * 100) : 0}% of {oldReport?"net":"original"} bills · includes non-cash settlement</span></div>
        <div className="ag-rep-kpi ag-rep-kpi-2"><small>{oldReport?"Net Bill Due":"Original Bill Due"}</small><b>{money(repDue)}</b><span>Includes invoice charges · excludes separate loans</span></div>
        <div className="ag-rep-kpi ag-rep-kpi-3"><small>{oldReport?"Net Profit":netProfit < 0 ? "Net Loss" : "Net Profit"}</small><b>{oldReport?"Not verified":money(Math.abs(Math.round(netProfit)))}</b><span>{oldReport?"Purchase costs not verified":"after cost and expenses"}</span></div>
      </div>
      <div className="ag-two-col">
        <section className="ag-card">
          <header className="ag-card-head">
            <h2>Product profit and loss</h2>
          </header>
          <dl className="ag-ledger">
            <div>
              <dt>{oldReport?"Recorded taxable sales":"Sales before GST"}</dt>
              <dd>{oldReport&&oldReport.unverifiedReturns?"Not verified":money(Math.round(salesValue))}</dd>
            </div>
            <div>
              <dt>Less discounts given</dt>
              <dd>{oldReport?"Already in recorded sales":money(discounts)}</dd>
            </div>
            <div>
              <dt>Less cost of goods sold</dt>
              <dd>{oldReport?"Not verified":money(Math.round(cost))}</dd>
            </div>
            <div className="ag-ledger-sub">
              <dt>Gross profit</dt>
              <dd>{oldReport?"Not verified":money(Math.round(gross))}</dd>
            </div>
            <div>
              <dt>Less shop expenses</dt>
              <dd>{oldReport?"Not verified":money(expenses)}</dd>
            </div>
            <div className={`ag-ledger-total ${netProfit < 0 ? "ag-tone-bad" : "ag-tone-good"}`}>
              <dt>{netProfit < 0 ? "Net loss" : "Net profit"}</dt>
              <dd>{oldReport?"Not verified":money(Math.abs(Math.round(netProfit)))}</dd>
            </div>
          </dl>
          <p className="ag-footnote">{oldReport?"Imported purchase costs and source-firm expenses are not verified. A missing cost is not zero; profit and margins will appear only after cost history is reconciled. Item breakdown uses recorded source items minus linked returns.":"Cost of goods uses each product's current purchase price."} Original invoice interest excluded from sales: {money(embedded)}. Loan/interest receipts and income are not product profit.</p>
        </section>
        <div className="ag-dash-side">
          <section className="ag-card">
            <header className="ag-card-head">
              <h2>Sales by category</h2>
            </header>
            <ul className="ag-split">
              {categories.map((entry) => (
                <li key={entry.category}>
                  <span>
                    <b>{entry.category}</b>
                    <small>{categoryTotal ? Math.round((entry.value / categoryTotal) * 100) : 0}% of {oldReport?"recorded item sales":"sales"}</small>
                  </span>
                  <span className={`ag-meter ag-meter-${entry.category.toLowerCase()}`}>
                    <i style={{ width: `${categoryTotal ? (entry.value / categoryTotal) * 100 : 0}%` }} />
                  </span>
                  <b className="ag-num">{moneyShort(entry.value)}</b>
                </li>
              ))}
            </ul>
          </section>
          <section className="ag-card">
            <header className="ag-card-head">
              <h2>{oldReport?"Invoice payment status":"Original invoice modes"}</h2>
            </header>
            <ul className="ag-split">
              {[...modes.entries()].sort((a, b) => b[1] - a[1]).map(([mode, value]) => (
                <li key={mode}>
                  <span>
                    <b>{mode}</b>
                    <small>{Math.round((value / modeTotal) * 100)}% of billing</small>
                  </span>
                  <span className="ag-meter">
                    <i style={{ width: `${(value / modeTotal) * 100}%` }} />
                  </span>
                  <b className="ag-num">{moneyShort(value)}</b>
                </li>
              ))}
            </ul>
          </section>
        </div>
      </div>
      <section className="ag-card ag-table-card">
        <header className="ag-card-head ag-card-head-pad">
          <h2>Best sellers</h2>
        </header>
        <div className="ag-table-scroll">
          <table className="ag-table">
            <thead>
              <tr>
                <th>Product</th>
                <th className="ag-r">Quantity sold</th>
                <th className="ag-r">Sales before GST</th>
                <th className="ag-r">Margin</th>
              </tr>
            </thead>
            <tbody>
              {top.map(([name, entry]) => (
                <tr key={name}>
                  <td>
                    <span className="ag-product">
                      <ProductMark product={find(name)} />
                      <span className="ag-strong">{name}</span>
                    </span>
                  </td>
                  <td className="ag-r ag-num">{entry.qty}</td>
                  <td className="ag-r ag-num">{money(Math.round(entry.value))}</td>
                  <td className="ag-r ag-num">{oldReport?"Not verified":entry.value ? `${Math.round(((entry.value - entry.cost) / entry.value) * 100)}%` : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </>}
    </>
  );
}
