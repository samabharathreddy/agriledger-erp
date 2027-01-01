import "./new-farmer-muse.css";
import {privateFarmerDraft,privateRasterImage,canUploadPrivateRaster,aadhaarLastFour} from "./private-media";
import { farmerProfileProblem, farmerDeleteProblem, farmerIdentityLocked, farmerDraftKey, readFarmerDraft } from "./farmer-safeguards";
import { ArrowLeft, ArrowRight, BadgeCheck, Bean, CalendarDays, Camera, Carrot, Check,Flower2, Flame, ChevronDown, ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight, Clock, Copy, CreditCard, Droplet, Droplets, ExternalLink, Eye, FilePlus, Handshake, House, Languages, Leaf, LocateFixed, Mail, MapPin, MessageCircle, Phone, QrCode, ScanLine, Search, ShieldCheck, Sparkles, Sprout, Trash2, UserRound, UserPlus, Users, Wheat, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { date as fmtDate, money, num, text, todayIso, uid , displayPartyName } from "./format";
import type { ScreenProps } from "./shell";
import type { Row } from "./types";

/* New Farmer Entry — premium full page (steps, photo & identity, address with
   pincode lookup, farm & land, crops, family/nominee, credit review, live
   Farmer ID preview). Saves into the same customers record billing uses. */

const digits = (v: unknown, max: number) => text(v).replace(/\D/g, "").slice(0, max);
const phone10 = (v: unknown) => { let d = digits(v, 12); if (d.length > 10 && d.startsWith("91")) d = d.slice(2); if (d.length > 10 && d.startsWith("0")) d = d.slice(1); return d.slice(0, 10); };
const phoneFmt = (v: unknown) => { const d = phone10(v); return d.length > 5 ? `${d.slice(0, 5)} ${d.slice(5)}` : d; };

import {aadhaarChecksumOk} from "./aadhaar-format";
export {aadhaarChecksumOk} from "./aadhaar-format";

/* Offline pincode fallback for common Telangana pincodes; the postal API
   fills mandal/district/state for the rest when online. */
const PIN_FALLBACK: Record<string, { mandal: string; district: string; state: string; places: string[] }> = {
  "506001": { mandal: "Hanamkonda", district: "Hanamkonda", state: "Telangana", places: ["Hanamkonda", "Kondapur", "Kazipet", "Subedari", "Naimnagar"] },
  "506165": { mandal: "Eturunagaram", district: "Mulugu", state: "Telangana", places: ["Eturunagaram", "Tupakulagudem", "Kondai", "Alligudem", "Chinnaboinapalli", "Devadula", "Elchil", "Gogupalli", "Kannaigudem", "Kondapur", "Mullakatta", "Ramannagudem", "Sarangapalli", "Shivapuram", "Singaram", "Wazeedu"] },
  "506345": { mandal: "Mulugu", district: "Mulugu", state: "Telangana", places: ["Mulugu", "Ghanpur", "Palampet", "Ramappa", "Venkatapur"] },
  "506002": { mandal: "Warangal", district: "Warangal", state: "Telangana", places: ["Warangal"] },
  "506355": { mandal: "Narsampet", district: "Warangal", state: "Telangana", places: ["Narsampet"] },
  "506142": { mandal: "Dharmasagar", district: "Hanamkonda", state: "Telangana", places: ["Dharmasagar"] },
  "506006": { mandal: "Kazipet", district: "Hanamkonda", state: "Telangana", places: ["Kazipet"] },
  "500001": { mandal: "Hyderabad", district: "Hyderabad", state: "Telangana", places: ["Hyderabad"] },
  "502319": { mandal: "Patancheru", district: "Sangareddy", state: "Telangana", places: ["Patancheru"] },
};

const MONTHS = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];

/** Small modern calendar popover — one clean border, month/year dropdowns. */
export function SmallCalendar({ value, onPick, max, footer, dots, holidays }: { value: string; onPick: (iso: string) => void; max?: string; footer?: "clear" | "yesterday"; dots?: ReadonlySet<string>; holidays?: readonly (readonly [string, string])[] }) {
  const today = todayIso();
  const [view, setView] = useState(() => (value || today).slice(0, 7));
  const [y, m] = view.split("-").map(Number);
  const first = new Date(y, m - 1, 1);
  const startPad = first.getDay();
  const daysInMonth = new Date(y, m, 0).getDate();
  const cells: (string | null)[] = [
    ...Array.from({ length: startPad }, () => null),
    ...Array.from({ length: daysInMonth }, (_, i) => `${y}-${String(m).padStart(2, "0")}-${String(i + 1).padStart(2, "0")}`),
  ];
  const shift = (n: number) => { const d = new Date(y, m - 1 + n, 1); setView(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`); };
  const holidayOf = new Map((holidays ?? []).map(([d, n]) => [d, n]));
  const monthHolidays = (holidays ?? []).filter(([d]) => d.slice(0, 7) === view);
  return (
    <div className="ag-nf-cal" role="dialog" aria-label="Calendar">
      <header>
        <button type="button" aria-label="Previous year" onClick={() => shift(-12)}><ChevronsLeft size={15} /></button>
        <button type="button" aria-label="Previous month" onClick={() => shift(-1)}><ChevronLeft size={15} /></button>
        <select className="ag-nf-cal-month" aria-label="Month" value={m} onChange={(e) => setView(`${y}-${String(Number(e.target.value)).padStart(2, "0")}`)}>
          {MONTHS.map((name, i) => <option key={name} value={i + 1}>{name}</option>)}
        </select>
        <select className="ag-nf-cal-year" aria-label="Year" value={y} onChange={(e) => setView(`${e.target.value}-${String(m).padStart(2, "0")}`)}>
          {Array.from({ length: 91 }, (_, i) => new Date().getFullYear() - 80 + i).map((yy) => <option key={yy} value={yy}>{yy}</option>)}
        </select>
        <button type="button" aria-label="Next month" onClick={() => shift(1)}><ChevronRight size={15} /></button>
        <button type="button" aria-label="Next year" onClick={() => shift(12)}><ChevronsRight size={15} /></button>
      </header>
      <div className="ag-nf-cal-week">{["Su","Mo","Tu","We","Th","Fr","Sa"].map((d) => <span key={d}>{d}</span>)}</div>
      <div className="ag-nf-cal-days">
        {cells.map((iso, i) => iso ? (
          <button key={iso} type="button" disabled={Boolean(max && iso > max)}
            aria-label={`${Number(iso.slice(8))} ${MONTHS[m - 1]} ${y}${holidayOf.has(iso) ? `, ${holidayOf.get(iso)}` : ""}${dots?.has(iso) ? ", bills or collections" : ""}`}
            aria-pressed={iso === value}
            className={`${iso === value ? "ag-nf-cal-on" : ""} ${iso === today ? "ag-nf-cal-today" : ""} ${holidayOf.has(iso) ? "ag-nf-cal-holiday" : ""}`}
            onClick={() => onPick(iso)}>
            <span className="ag-nf-cal-num">{Number(iso.slice(8))}{holidayOf.has(iso) && <sup aria-hidden="true">★</sup>}</span>
            {dots?.has(iso) && <span className="ag-nf-cal-dot" aria-hidden="true" />}
          </button>
        ) : <span key={`pad-${i}`} />)}
      </div>
      {holidays && (
        <div className="ag-nf-cal-holidays">
          <b>Holidays &amp; festivals — {MONTHS[m - 1]} {y}</b>
          {monthHolidays.length ? monthHolidays.map(([d, n]) => (
            <span key={d} className="ag-nf-cal-holiday-row"><small>{Number(d.slice(8))} {MONTHS[Number(d.slice(5, 7)) - 1]}</small><em>{n}</em></span>
          )) : <span className="ag-nf-cal-noholiday">No holidays this month</span>}
          <p>★ holiday/festival · dot = bills or collections. Pick a past date to see that day&rsquo;s sales.</p>
        </div>
      )}
      <footer>
        {footer === "yesterday"
          ? <button type="button" className="ag-nf-cal-yesterday" onClick={() => { const d = new Date(); d.setDate(d.getDate() - 1); onPick(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`); }}>Yesterday</button>
          : <button type="button" onClick={() => onPick("")}>Clear</button>}
        <button type="button" className="ag-nf-cal-today-btn" onClick={() => onPick(today)}>Today</button>
      </footer>
    </div>
  );
}

/** Custom date-range calendar for Collection Trend: presets + tap start/end. */
export function RangeCalendar({ from, to, onRange, onClose }: { from: string; to: string; onRange: (from: string, to: string) => void; onClose: () => void }) {
  const today = todayIso();
  const [start, setStart] = useState(from);
  const pick = (iso: string) => {
    if (!iso) { setStart(""); onRange("", ""); return; }
    if (!start || iso < start) { setStart(iso); onRange(iso, ""); }
    else { onRange(start, iso); onClose(); }
  };
  const preset = (months: number) => {
    const d = new Date(); d.setMonth(d.getMonth() - months + 1); d.setDate(1);
    const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-01`;
    onRange(iso, today); onClose();
  };
  return (
    <div className="ag-nf-range">
      <div className="ag-nf-range-presets">
        <button type="button" onClick={() => preset(1)}>This Month</button>
        <button type="button" onClick={() => preset(3)}>Last 3 Months</button>
        <button type="button" onClick={() => { onRange("", ""); onClose(); }}>All Dates</button>
      </div>
      <p className="ag-nf-hint">{start && !to ? `From ${fmtDate(start)} — now tap the To date` : "Tap From date, then To date"}</p>
      <SmallCalendar value={to || start} onPick={pick} max={today} />
    </div>
  );
}

const CROPS = ["Paddy", "Cotton", "Chilli", "Maize", "Turmeric", "Groundnut", "Soybean", "Vegetables"];
const INTERESTS = ["Seeds", "Fertilizers", "Pesticides", "Equipment", "Advisory", "Loans"];
const CROP_ICONS=[Wheat,Flower2,Flame,Wheat,Carrot,Bean,Bean,Leaf];
const CROP_COLORS=["#078c88","#738489","#c54451","#d68b17","#e4872f","#aa7956","#75a234","#149d82"];
const STEPS = ["Personal", "Farm", "Crops", "Family", "Review"];

type Form = Record<string, string>;
const blankForm = (): Form => ({
  type: "Farmer", name: "", fatherName: "", gender: "Male", dob: "", phone: "", altPhone: "", email: "",
  language: "Telugu", aadhaarNo: "", aadhaarLast4:"", photo: "", aadhaarPhoto: "", village: "", mandal: "", district: "",
  state: "Telangana", pin: "", address: "", gps: "", landAcres: "", landUnit: "Acres", irrigated: "",
  rainfed: "", soil: "", irrigation: "", ownership: "Owner", crops: "", farmingType: "Conventional", interests: "Seeds,Fertilizers,Pesticides",
  spouse: "", nominee: "", nomineeRelation: "", nomineeMobile: "", consentOffers: "", consentShare: "",
  gstin: "", creditLimit: "", creditDays: "0", balance: "", status: "Active",
});

const IndiaFlag = () => (
  <svg className="ag-india-flag" viewBox="0 0 30 20" role="img" aria-label="India flag"><rect width="30" height="6.67" fill="darkorange"/><rect y="6.67" width="30" height="6.67" fill="white"/><rect y="13.33" width="30" height="6.67" fill="green"/><circle cx="15" cy="10" r="2.7" fill="none" stroke="navy" strokeWidth=".7"/><g stroke="navy" strokeWidth=".45">{Array.from({length:24},(_,i)=>{const a=i*Math.PI/12;return <line key={i} x1="15" y1="10" x2={15+2.6*Math.cos(a)} y2={10+2.6*Math.sin(a)}/>})}</g></svg>
);
type FarmerEntryProps=ScreenProps & {customer?:Row;firmId:string;shopName:string;onBack:()=>void;onSaved:(row:Row)=>void};
function farmerBase(customer?:Row):Form{
  const base=blankForm();
  if(customer){
    Object.keys(base).forEach(k=>{if(customer[k]!=null)base[k]=text(customer[k]);});
    base.phone=phone10(customer.phone);base.altPhone=phone10(customer.altPhone);
    base.aadhaarNo="";base.aadhaarPhoto="";base.aadhaarLast4=aadhaarLastFour(customer.aadhaarLast4)||aadhaarLastFour(text(customer.aadhaarNo).replace(/\D/g,"").slice(-4));base.pin=digits(customer.pin,6);
    base.consentOffers=customer.consentOffers===true?"yes":base.consentOffers;
    base.consentShare=customer.consentShare===true?"yes":base.consentShare;
  }
  return base;
}
export function NewFarmerEntry(props:FarmerEntryProps){
  // A change of firm, workspace, or edit target remounts the local form.
  const key=farmerDraftKey(props.firmId,props.api.workspaceMode ? props.api.workspaceMode === "old" : !!props.api.bulkTest,props.customer?.id);
  return <FarmerEntryForm key={key} {...props} draftKey={key}/>;
}
function FarmerEntryForm({ api, go, notify, ui, customer, firmId, shopName, onBack, onSaved, draftKey }:FarmerEntryProps&{draftKey:string}){
  const [restored]=useState(()=>{
    try{return readFarmerDraft(window.localStorage.getItem(draftKey),farmerBase(customer));}catch{return null;}
  });
  const [step, setStep] = useState(restored?.step??0);
  const [customCrop,setCustomCrop]=useState("");
  const [importOpen,setImportOpen]=useState(false);const [importQuery,setImportQuery]=useState("");
  const panel=useRef<HTMLElement>(null);
  const sections=useRef<(HTMLElement|null)[]>([]);
  const goStep=(i:number)=>{setStep(i);if(i===0){panel.current?.scrollTo({top:0,behavior:"smooth"});return;}sections.current[i]?.scrollIntoView({block:"start",behavior:"smooth"});};
  const [pinPlaces, setPinPlaces] = useState<string[]>([]);
  const [pinNote, setPinNote] = useState("");
  const [showCal, setShowCal] = useState(false);
  const [draftSaved, setDraftSaved] = useState(!!restored);
  const [villageOpen, setVillageOpen] = useState(false); const [villageQuery, setVillageQuery] = useState("");
  const [mapPoint, setMapPoint] = useState<{lat:number;lon:number;label:string;exact:boolean}>({lat:18.0059,lon:79.5582,label:"Hanamkonda",exact:false});
  const [form, setForm] = useState<Form>(()=>{const f=privateFarmerDraft(restored?.form??farmerBase(customer));if(customer&&farmerIdentityLocked(api.store,customer))return {...f,name:text(customer.name)};return f;});
  // Full Aadhaar is transient input only, never part of form or draft storage.
  const [aadhaarTyping,setAadhaarTyping]=useState("");
  const [aadhaarFormat,setAadhaarFormat]=useState<"unchecked"|"valid"|"invalid">("unchecked");

  const [pending,setPending]=useState<{kind:"save";row:Row}|{kind:"delete";row:Row}|null>(null);
  const liveCustomer=customer?(api.store.customers??[]).find(c=>c.id===customer.id):undefined;
  const deleteIssue=liveCustomer?farmerDeleteProblem(api.store,liveCustomer):null;
  const lockedName=Boolean(liveCustomer&&farmerIdentityLocked(api.store,liveCustomer));
  useEffect(()=>{
    if(!pending)return;
    const current=(api.store.customers??[]).find(c=>c.id===pending.row.id);
    setPending(null);
    if(pending.kind==="delete"){
      if(current){notify(farmerDeleteProblem(api.store,current)||"Farmer not deleted. Review the current record.");return;}
      try{window.localStorage.removeItem(draftKey);}catch{}
      notify("Farmer deleted");onBack();return;
    }
    if(!current||Object.keys(blankForm()).some(k=>k!=="balance"&&current[k]!==pending.row[k])){
      notify("Farmer not saved. The account or linked financial records may have changed.");return;
    }
    try{window.localStorage.removeItem(draftKey);}catch{}
    notify(customer?"Farmer updated":"Farmer saved");
    onSaved(current);
  },[pending,api.store]);
  const set = (key: string, value: string) => { setDraftSaved(false); setForm((f) => ({ ...f, [key]: value })); };
  const [mapRequested,setMapRequested]=useState(false);
  const mapRequestVersion=useRef(0), pinRequestVersion=useRef(0);
  const loadVillageMap=async()=>{
    const village=form.village.trim();if(!village){notify("Enter village first.");return;}
    const request=++mapRequestVersion.current;
    const q=[village,form.mandal,form.district,form.state,form.pin].filter(Boolean).join(", ");
    try{
      const reply=await fetch(`https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(q)}`,{referrerPolicy:"no-referrer"});
      const rows=await reply.json() as {lat:string;lon:string}[];
      if(request!==mapRequestVersion.current)return;
      if(rows[0]&&Number.isFinite(Number(rows[0].lat))&&Number.isFinite(Number(rows[0].lon))){setMapPoint({lat:Number(rows[0].lat),lon:Number(rows[0].lon),label:village,exact:true});setMapRequested(true);}
      else notify("Village map not found. Address can still be saved.");
    }catch{notify("Map unavailable. Address can still be saved.");}
  };
  useEffect(()=>{mapRequestVersion.current++;setMapRequested(false);},[form.village,form.mandal,form.district,form.state,form.pin]);
  const crops = form.crops.split(",").map((c) => c.trim()).filter(Boolean);
  const cropChoices=[...new Set([...CROPS,...crops])];
  const irrigationSources=form.irrigation.split(",").map(x=>x.trim()).filter(Boolean);
  const landFactor=form.landUnit==="Hectares"?2.47105381:form.landUnit==="Guntha"?0.025:1;
  const landInAcres=num(form.landAcres)*landFactor;
  const landSplit=num(form.irrigated)+num(form.rainfed);
  const splitInvalid=landSplit>landInAcres+0.005;
  const changeLandUnit=(unit:string)=>{
    const factor=unit==="Hectares"?2.47105381:unit==="Guntha"?0.025:1;
    setDraftSaved(false);setForm(f=>({...f,landUnit:unit,landAcres:f.landAcres?String(Number((landInAcres/factor).toFixed(4))):""}));
  };
  const interests = [...new Set(form.interests.split(",").map(c=>c.trim()==="Loans & Finance"?"Loans":c.trim()).filter(Boolean))];
  const toggleList = (key: "crops" | "interests", value: string, max: number) => {
    const list = key === "crops" ? crops : interests;
    const next = list.includes(value) ? list.filter((x) => x !== value) : list.length >= max ? list : [...list, value];
    set(key, next.join(","));
  };

  const readPhoto = (key: "photo" | "aadhaarPhoto", file: File | undefined) => {
    if (!file) return;
    if(key==="aadhaarPhoto"){notify("Government ID upload requires secure private storage. Do not upload Aadhaar to the demo.");return;}
    if(!canUploadPrivateRaster(file)){notify("Choose a JPG, PNG or WebP photo up to 2 MB.");return;}
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        if(!img.width||!img.height||img.width*img.height>40_000_000){notify("Photo dimensions are too large.");return;}
        const scale = Math.min(1, 480 / Math.max(img.width, img.height));
        const canvas = document.createElement("canvas");
        canvas.width = Math.round(img.width * scale); canvas.height = Math.round(img.height * scale);
        canvas.getContext("2d")?.drawImage(img, 0, 0, canvas.width, canvas.height);
        set(key, canvas.toDataURL("image/jpeg", 0.82));
      };
      img.src = text(reader.result);
    };
    reader.readAsDataURL(file);
  };

  const lookupPin = async (pin: string) => {
    const request=++pinRequestVersion.current;
    set("pin", pin);
    if (pin.length !== 6) { setPinPlaces([]); setPinNote(""); return; }
    const local = PIN_FALLBACK[pin];
    if (local) {
      setForm((f) => ({ ...f, pin, mandal: local.mandal, district: local.district, state: local.state, village: f.village || local.places[0] }));
      setPinPlaces(local.places); setPinNote(`${local.mandal} mandal · ${local.district} · ${local.state}`);
    }
    try {
      const res = await fetch(`https://api.postalpincode.in/pincode/${pin}`);
      const data = (await res.json()) as { Status: string; PostOffice?: { Name: string; Block: string; District: string; State: string }[] }[];
      if(request!==pinRequestVersion.current)return;
      const offices = data?.[0]?.PostOffice ?? [];
      if (data?.[0]?.Status === "Success" && offices.length) {
        const first = offices[0]; const latestDistrict: Record<string,string> = { Eturunagaram:"Mulugu", Mulugu:"Mulugu", Wazeedu:"Mulugu", Venkatapur:"Mulugu", Govindaraopet:"Mulugu", Tadvai:"Mulugu", Mangapet:"Mulugu", Hanamkonda:"Warangal", Kazipet:"Warangal", Dharmasagar:"Warangal", Narsampet:"Warangal" }; const district = latestDistrict[first.Block] || first.District;
        const places = [...new Set(offices.map((o) => o.Name))];
        setForm((f) => ({ ...f, pin, mandal: first.Block && first.Block !== "NA" ? first.Block : f.mandal, district, state: first.State, village: f.village || places[0] }));
        setPinPlaces(places);
        setPinNote(`${first.Block && first.Block !== "NA" ? `${first.Block} mandal · ` : ""}${district} · ${first.State}`);
      } else if (!local) setPinNote("Pincode not found — type mandal, district and state.");
    } catch { if (request===pinRequestVersion.current&&!local) setPinNote("Could not load pincode — type mandal, district and state."); }
  };

  const saveDraft=()=>{try{window.localStorage.setItem(draftKey,JSON.stringify({form:privateFarmerDraft(form),step}));setDraftSaved(true);notify("Draft saved for this firm and farmer");}catch{notify("Draft could not be saved in this browser");}};
  const clearForm=()=>{setForm(farmerBase(liveCustomer));setStep(0);panel.current?.scrollTo({top:0});pinRequestVersion.current++;setPinPlaces([]);setPinNote("");setVillageOpen(false);setCustomCrop("");setImportOpen(false);setImportQuery("");setDraftSaved(false);try{window.localStorage.removeItem(draftKey);}catch{}};
  const removeFarmer=()=>{
    if(!liveCustomer||pending)return;
    const issue=farmerDeleteProblem(api.store,liveCustomer);if(issue){notify(issue);return;}
    ui.confirm({title:"Delete this farmer?",body:"Only an unlinked farmer with no balance can be deleted. This permanently removes the profile.",action:"Delete farmer",danger:true,onConfirm:()=>{
      setPending({kind:"delete",row:liveCustomer});api.remove("customers",liveCustomer.id);
    }});
  };

  const save = () => {
    if(pending)return;
    if(customer&&!liveCustomer){notify("This farmer no longer exists in the current firm.");return;}
    if(form.aadhaarLast4&& !aadhaarLastFour(form.aadhaarLast4)){notify("Enter exactly the last four Aadhaar digits, or leave blank.");goStep(0);return;}
    if (!form.name.trim()) { notify("Farmer name is required"); goStep(0); return; }
    if (form.phone.length !== 10) { notify("Mobile number must be 10 digits"); goStep(0); return; }
    if (!form.village.trim()) { notify("Village is required"); goStep(0); return; }
    if(splitInvalid){notify("Irrigated and rainfed acres cannot exceed total land.");goStep(1);return;}
    const row: Row = {
      ...(customer ?? {}),
      id: customer?.id ?? uid(),
      firmId: text(customer?.firmId) || firmId,
      type: form.type, name: customer&&form.name===text(customer.name)?text(customer.name):form.name.trim(), fatherName: form.fatherName, gender: form.gender, dob: form.dob,
      phone: phoneFmt(form.phone), altPhone: phoneFmt(form.altPhone), email: form.email, language: form.language,
      aadhaarNo: liveCustomer?.aadhaarNo??"", aadhaarLast4:aadhaarLastFour(form.aadhaarLast4), aadhaarVerified: liveCustomer?.aadhaarVerified??false, photo: privateRasterImage(form.photo), aadhaarPhoto: liveCustomer?.aadhaarPhoto??"",
      village: form.village, mandal: form.mandal, district: form.district, state: form.state, pin: form.pin,
      address: form.address, gps: form.gps, landAcres: num(form.landAcres), landUnit: form.landUnit,
      irrigated: num(form.irrigated), rainfed: num(form.rainfed), soil: form.soil, irrigation: form.irrigation,
      ownership: form.ownership, crops: crops.join(", "), farmingType: form.farmingType, interests: interests.join(", "),
      spouse: form.spouse, nominee: form.nominee, nomineeRelation: form.nomineeRelation,
      nomineeMobile: phoneFmt(form.nomineeMobile), consentOffers: form.consentOffers === "yes",
      consentShare: form.consentShare === "yes", gstin: form.gstin.toUpperCase(),
      creditLimit: num(form.creditLimit), creditDays: num(form.creditDays),
      balance: liveCustomer ? num(liveCustomer.balance) : num(form.balance), status: form.status,
    };
    const issue=farmerProfileProblem(api.store,row,liveCustomer);
    if(issue){notify(issue);goStep(0);return;}
    setPending({kind:"save",row});
    if(customer)api.update("customers",row,"Farmer details updated");else api.create("customers",row);
  };

  const field = (label: string, key: string, opts: { required?: boolean; placeholder?: string; inputMode?: string; maxLength?: number; transform?: (v: string) => string; type?: string; readOnly?:boolean } = {}) => {
    const input = <input aria-label={label+(opts.required?" *":"")} type={opts.type ?? "text"} inputMode={opts.inputMode as never} maxLength={opts.maxLength}
        placeholder={opts.placeholder} value={form[key]} readOnly={opts.readOnly}
        onChange={(e) => set(key, opts.transform ? opts.transform(e.target.value) : e.target.value)} />;
    const isPhone = ["phone","altPhone","nomineeMobile"].includes(key);
    const Icon=({name:UserRound,fatherName:Users,email:Mail,spouse:Users,nominee:UserRound,irrigated:Droplets,rainfed:Droplet,creditDays:CalendarDays} as Record<string,typeof UserRound>)[key];
    const isMoney=key==="creditLimit"||key==="balance";
    const hint=key==="creditLimit"?"0 means cash sales only.":key==="balance"?"Opening balance when adding.":undefined;
    return (
    <label className={"ag-nf-field ag-nf-field-"+key}><span>{label}{opts.required && <em className="ag-nf-required">*</em>}</span>
      {isPhone ? <span className="ag-phone-wrap"><IndiaFlag /><b>+91</b>{input}</span> : Icon||isMoney?<span className="ag-nf-input-icon">{isMoney?<b>₹</b>:Icon&&<Icon size={15}/>} {input}{key==="creditDays"&&<small>days</small>}</span>:input}
      {hint&&<small className="ag-nf-field-hint">{hint}</small>}
    </label>
  );};
  const select = (label: string, key: string, options: string[]) => {
    const Icon=key==="language"?Languages:key==="soil"?Sprout:key==="nomineeRelation"?Handshake:undefined;
    return <label className={"ag-nf-field ag-nf-field-"+key}><span>{label}{key==="language"&&<em className="ag-nf-required">*</em>}</span>
      <span className="ag-nf-select-icon">{Icon&&<Icon size={15}/>}<select aria-label={label} value={form[key]} onChange={(e) => set(key, e.target.value)}>{options.map((o) => <option key={o} value={o}>{o || (key==="soil"?"Select":"Select…")}</option>)}</select></span>
      {key==="language"&&<small className="ag-nf-field-hint">Bills &amp; WhatsApp messages in {form.language}.</small>}
    </label>;
  };
  const existing = useMemo(()=>(api.store.customers ?? []).filter((c) => c.name !== "Walk-in customer" && c.id !== customer?.id && (text(c.firmId)||"main")===(firmId||"main")),[api.store.customers,firmId,customer?.id]);

  const initials=form.name.trim()?form.name.trim().split(/\s+/).slice(0,2).map(w=>w[0]).join("").toUpperCase():"NF";
  const missingChecks=[["full name",!!form.name.trim()],["mobile number",form.phone.length===10],["photo",!!form.photo],["village",!!form.village],["mandal",!!form.mandal],["pincode",form.pin.length===6],["land",num(form.landAcres)>0],["crops",crops.length>0],["nominee",!!form.nominee],["address",!!form.address]] as const;
  const missing=missingChecks.filter(([,ok])=>!ok).map(([name])=>name);
  const completion=Math.round((missingChecks.length-missing.length)/missingChecks.length*100);
  const mapQuery=[form.village,form.mandal,form.district,form.state,form.pin].filter(Boolean).join(", ");
  const villageTitle=[form.village||"Village",form.district].filter(Boolean).join(", ");
  const creditLabel=num(form.creditLimit)>0?money(num(form.creditLimit))+" limit":"Cash only";
  const StepIcons=[UserRound,House,Wheat,Users,Check];
  return (
    <section className="ag-nf ag-nf-muse" ref={panel} role="dialog" aria-label={customer?"Edit Farmer":"New Farmer Entry"}>
      <header className="ag-nf-crumbbar">
        <nav aria-label="Breadcrumb"><button type="button" onClick={onBack}>Customers</button> › <button type="button" onClick={onBack}>Farmers</button> › <b>{customer ? "Edit Farmer" : "Add New Farmer"}</b></nav>
        <span className="ag-grow" />
        <button type="button" className="ag-nf-clearpill" onClick={clearForm}><Trash2 size={13} /> Clear Form</button>
        <span className="ag-nf-savedpill"><Clock size={13}/>{draftSaved?"Draft saved":"Not saved yet"}<i/></span>
        <button type="button" className="ag-nf-x" aria-label="Close" onClick={onBack}><X size={16} /></button>
      </header>
      <div className="ag-nf-layout">
        <div className="ag-nf-main">
      <div className="ag-nf-intro">
      <div className="ag-nf-titlebar">
        <div className="ag-grow"><h2>{customer ? "Edit Farmer" : "New Farmer Entry"} <Leaf size={18} className="ag-nf-leaf" /></h2>
          <p>Create a complete farmer profile to start billing, credit, advisory & reminders.</p></div>
        <span className="ag-nf-typetabs" role="tablist" aria-label="Customer type">
          {([["Farmer", "Farmer"], ["Retail customer", "Retail customer"], ["Dealer", "Dealer"]] as const).map(([value, label]) => (
            <button key={value} type="button" role="tab" aria-selected={form.type === value}
              className={form.type === value ? "ag-nf-typetab-on" : ""} onClick={() => set("type", value)}>{label}</button>))}
        </span>
      </div>
      <ol className="ag-nf-steps ag-nf-steps-slim">
        {STEPS.map((label, i) => {const Icon=StepIcons[i];return (
          <li key={label}><button type="button" aria-label={`Go to ${label} step`} className={i === step ? "ag-nf-step-on" : i < step ? "ag-nf-step-done" : ""} onClick={() => goStep(i)}>
            <i><Icon size={15}/></i><span>{i+1} {label}<small>{["Basic Details", "Farm & Land", "Crops & Interest", "Family & Contact", "Credit & Save"][i]}</small></span>
            <em style={{ width: `${i < step ? 100 : i === step ? 32 : 0}%` }} /></button></li>
        );})}
      </ol>
      </div>
            <section ref={el=>{sections.current[0]=el;}} className="ag-nf-card ag-nf-identity">
              <header className="ag-nf-identity-head">
                <span><UserPlus size={18} /></span>
                <div className="ag-grow"><h3>Farmer Photo &amp; Identity</h3><p>Photo and identity details</p></div>
                <em>{[!!form.photo,!!liveCustomer?.aadhaarPhoto,!!(form.aadhaarLast4||liveCustomer?.aadhaarNo)].filter(Boolean).length} of 3 done</em>
              </header>
              <div className="ag-nf-photo-center">
                <label className="ag-nf-identity-photo" aria-label="Upload farmer photo">
                  {privateRasterImage(form.photo) ? <img src={privateRasterImage(form.photo)} alt="Farmer" /> : <UserRound size={54}/>}
                  {form.photo && <span className="ag-nf-photo-check"><Check size={14} /></span>}
                  <input type="file" accept="image/*" hidden onChange={(e) => readPhoto("photo", e.target.files?.[0])} />
                </label>
                <b className="ag-nf-identity-name">{form.name || "New Farmer"}</b>
                <small>Tap the frame to upload photo · JPG, PNG up to 2MB</small>
                <div className="ag-nf-identity-chips">
                  <span className={form.photo?"ag-nf-chip-ok":""}><Camera size={12}/> Photo</span>
                  <span><ScanLine size={12}/> Aadhaar card</span><span><ShieldCheck size={12}/> Format</span>
                </div>
              </div>
              <div className="ag-nf-identity-bottom">
                <div className="ag-nf-identity-actions">
                  <label><i><Camera size={16}/></i><span><b>Farmer Photo</b><small>{form.photo?"Change photo":"Add photo"}</small></span><ChevronRight size={14}/><input type="file" accept="image/*" hidden onChange={e=>readPhoto("photo",e.target.files?.[0])}/></label>
                  <button type="button" title="Requires secure private document storage" onClick={()=>notify("Aadhaar card upload requires secure private storage.")}><i><ScanLine size={16}/></i><span><b>Aadhaar Card</b><small>Secure upload not available yet</small></span><ChevronRight size={14}/></button>
                </div>
                {form.photo && <button type="button" className="ag-nf-remove-photo" onClick={()=>set("photo","")}>Remove photo</button>}
                <div className="ag-nf-identity-strip"><i><ShieldCheck size={16}/></i><span><b>Aadhaar verification</b><small>{form.aadhaarLast4?"Last four digits recorded • identity not verified":"Optional last four digits • full verification not connected"}</small></span><span className="ag-nf-minidots"><i/><i/><i/></span><em>{form.aadhaarLast4?"Not verified":"Not added"}</em></div>
              </div>
            </section>
            <section className="ag-nf-card ag-nf-personal">
              <header><i className="ag-nf-num">01</i><div className="ag-grow"><h3>Personal Information</h3><p>Name, mobile & language for bills, credit and reminders</p></div><small className="ag-nf-required-pill">{[form.name.trim(),form.phone.length===10,form.gender,form.language].filter(Boolean).length} of 4 required</small></header>
              <div className="ag-nf-grid ag-nf-grid-2">
                {field("Full Name", "name", { required: true, placeholder: "e.g. Ramesh Reddy",readOnly:lockedName })}{lockedName&&<small role="note">Farmer name is locked to preserve existing financial history.</small>}
                {field("Father / Spouse Name", "fatherName", { placeholder: "Father’s or husband’s name" })}
                <label className="ag-nf-field"><span>Gender *</span><span className="ag-nf-seg">
                  {["Male", "Female", "Other"].map((g) => <button key={g} type="button" className={form.gender === g ? "ag-nf-seg-on" : ""} onClick={() => set("gender", g)}>{g}</button>)}
                </span></label>
                <label className="ag-nf-field ag-nf-calwrap"><span>Date of Birth</span>
                  <button type="button" className="ag-nf-datebtn" onClick={() => setShowCal((v) => !v)}>
                    <CalendarDays size={15} /> {form.dob ? fmtDate(form.dob) : "DD MMM YYYY"}<ChevronDown size={14}/></button>
                  {showCal && <SmallCalendar value={form.dob} max={todayIso()} onPick={(iso) => { set("dob", iso); setShowCal(false); }} />}
                </label>
                {field("Mobile Number", "phone", { required: true, placeholder: "98765 43210", inputMode: "numeric", maxLength: 13, transform: phone10 })}
                {field("Alternate Mobile", "altPhone", { placeholder: "Optional", inputMode: "numeric", maxLength: 13, transform: phone10 })}
                {field("Email Address", "email", { placeholder: "farmer@example.com", type: "email" })}
                {select("Preferred Language", "language", ["Telugu", "Hindi", "English", "Urdu"])}
                <div className="ag-nf-field ag-nf-aadhaar">
                  <label htmlFor="ag-nf-aadhaar-check">Aadhaar format check (optional)</label>
                  <span className="ag-nf-aadhaar-line"><span className="ag-nf-input-icon"><CreditCard size={16}/><input id="ag-nf-aadhaar-check" aria-label="Aadhaar number for temporary format check" inputMode="numeric" autoComplete="off" placeholder="Enter 12 digits" value={aadhaarTyping} onChange={e=>{if(/^\d{0,12}$/.test(e.target.value)){setAadhaarTyping(e.target.value);setAadhaarFormat("unchecked");}}}/></span><button type="button" className="ag-nf-aadhaar-check" disabled={aadhaarTyping.length!==12} onClick={()=>{if(aadhaarChecksumOk(aadhaarTyping)){set("aadhaarLast4",aadhaarTyping.slice(-4));setAadhaarFormat("valid");}else{setAadhaarFormat("invalid");}setAadhaarTyping("");}}>Check format</button></span>
                  {aadhaarFormat!=="unchecked"&&<small role="status" className={`ag-nf-aadhaar-result ${aadhaarFormat==="valid"?"ag-nf-aadhaar-valid":"ag-nf-aadhaar-invalid"}`}>{aadhaarFormat==="valid"?"Format valid • identity not verified. Last four digits ready to save.":"Invalid Aadhaar format. Check the digits and try again."}</small>}
                  <label htmlFor="ag-nf-aadhaar-last4">Last 4 digits to save</label>
                  <span className="ag-nf-aadhaar-line"><span className="ag-nf-input-icon"><input id="ag-nf-aadhaar-last4" aria-label="Aadhaar last four digits" inputMode="numeric" autoComplete="off" placeholder="Optional" value={form.aadhaarLast4??""} onChange={e=>{if(/^\d{0,4}$/.test(e.target.value)){set("aadhaarLast4",e.target.value);setAadhaarFormat("unchecked");}}}/></span></span>
                  <small className="ag-nf-aadhaar-note">The 12-digit input is checked on this device and cleared. Only the last four digits are saved; official identity verification is not enabled.</small>
                </div>
                
                {form.type === "Dealer" && field("GSTIN", "gstin", { placeholder: "15-character GSTIN", maxLength: 15, transform: (v) => v.toUpperCase().replace(/[^A-Z0-9]/g, "") })}
              </div>
              <footer className="ag-nf-whatsapp-foot"><span><MessageCircle size={16}/>{form.phone.length===10?<b>WhatsApp-ready · +91 {phoneFmt(form.phone)}</b>:<>Add the 10-digit mobile — WhatsApp bills go in <b>{form.language}</b></>}</span><span><i className="ag-nf-minidots"><i/><i/><i/><i/></i><span><ShieldCheck size={14}/> Aadhaar shown as last 4 digits only</span></span></footer>
            </section>
            <section className="ag-nf-card ag-nf-address">
              <header><MapPin size={18} /><h3>Address &amp; Location</h3>
                <button type="button" className="ag-nf-detect" onClick={() => {
                  if (!navigator.geolocation) { notify("Location is not available in this browser"); return; }
                  navigator.geolocation.getCurrentPosition(
                    (pos) => { set("gps", `${pos.coords.latitude.toFixed(5)}, ${pos.coords.longitude.toFixed(5)}`); notify("Location detected"); },
                    () => notify("Could not detect location — allow location permission"));
                }}><LocateFixed size={15}/> Detect Location</button></header>
              <div className="ag-nf-address-layout">
              <div className="ag-nf-grid ag-nf-grid-2">
                <label className="ag-nf-field"><span>Pincode</span><span className="ag-nf-pin-icon">
                  <input inputMode="numeric" maxLength={6} placeholder="506001" value={form.pin}
                    onChange={(e) => void lookupPin(digits(e.target.value, 6))} /><Search size={16}/></span>
                  <small>{pinNote || "Type 6 digits — state, district & mandal load automatically."}</small>
                </label>
                <label className="ag-nf-field ag-nf-village-field"><span>Village *</span>
                  <span className="ag-nf-village-box">
                    <input placeholder={pinPlaces.length?"Select village":"Village or town"} value={villageOpen?villageQuery:form.village}
                      onFocus={()=>{setVillageOpen(true);setVillageQuery("")}}
                      onChange={(e)=>{setVillageQuery(e.target.value);set("village",e.target.value);setVillageOpen(true)}} />
                    <button type="button" aria-label="Open village dropdown" onClick={()=>setVillageOpen(!villageOpen)}>⌄</button>
                  </span>
                  {villageOpen && <span className="ag-nf-village-menu">
                    <span className="ag-nf-village-search"><Search size={14} /><input autoFocus placeholder="Search village" value={villageQuery} onChange={(e)=>setVillageQuery(e.target.value)} /></span>
                    <span className="ag-nf-village-list">
                      {pinPlaces.filter(v=>v.toLowerCase().includes(villageQuery.toLowerCase())).map(v=>(
                        <button key={v} type="button" className={form.village===v?"ag-nf-village-on":""} onClick={()=>{set("village",v);setVillageOpen(false);setVillageQuery("")}}>
                          <span><b>{v}</b><small>{form.mandal} mandal · {form.district} · PIN {form.pin}</small></span>{form.village===v&&<Check size={15} />}
                        </button>))}
                      {pinPlaces.length===0 && <small className="ag-nf-village-empty">Enter 6-digit PIN to load all villages</small>}
                      <button type="button" onClick={()=>setVillageOpen(false)}><span><b>Other village — type manually</b><small>Use the village box above</small></span></button>
                    </span>
                  </span>}
                  <small className="ag-nf-field-hint">Enter PIN first — all its villages load in this dropdown.</small>
                </label>
                {field("Mandal", "mandal", { placeholder: "Mandal",required:true })}
                {field("District", "district", { placeholder: "District",required:true })}
                {field("State", "state", { placeholder: "State",required:true })}
                <label className="ag-nf-field"><span>GPS Location</span><span className="ag-nf-input-icon"><LocateFixed size={16}/><input readOnly value={form.gps} placeholder="Not detected yet"/></span><small className="ag-nf-field-hint">Tap Detect Location above to add the farmer's GPS pin.</small></label>
                {field("Full Address", "address", { placeholder: "House no., landmark, near main road…" })}
              </div>
              <div className="ag-nf-map-panel">
                <div className="ag-nf-map-head"><b><MapPin size={16}/> Village Map</b><span><button type="button" className="ag-nf-map-on" onClick={loadVillageMap}>Map</button><a target="_blank" rel="noreferrer" href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(mapQuery)}`}> <LocateFixed size={13}/> Satellite <ExternalLink size={11}/></a></span></div>
                <em className="ag-nf-map-badge">{form.village||"Select village"}</em>
                {mapRequested?<iframe className="ag-nf-map-frame" title={`Map of ${mapPoint.label}`} loading="lazy" referrerPolicy="no-referrer" tabIndex={0} src={`https://www.openstreetmap.org/export/embed.html?bbox=${mapPoint.lon-0.035}%2C${mapPoint.lat-0.025}%2C${mapPoint.lon+0.035}%2C${mapPoint.lat+0.025}&layer=mapnik&marker=${mapPoint.lat}%2C${mapPoint.lon}`}/>:<button type="button" className="ag-nf-map-empty" onClick={loadVillageMap}><i><MapPin size={24}/></i><b>{form.village?form.village+" — load map":"Select a village — its map loads here"}</b><small>Enter PIN, pick the village, and open its map.</small></button>}
                <div className="ag-nf-map-bottom"><b>{villageTitle}</b><small>Map loads based on the selected village · Satellite opens in Google Maps</small><div className="ag-nf-map-actions"><a target="_blank" rel="noreferrer" href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(mapQuery)}`}><LocateFixed size={14}/> Satellite View <ExternalLink size={12}/></a><button type="button" onClick={loadVillageMap}><LocateFixed size={14}/> Open Map</button></div></div>
              </div>
              </div>
            </section>
            <div className="ag-nf-farm-row"><section ref={el=>{sections.current[1]=el;}} className="ag-nf-card ag-nf-farm">
              <header><Sprout size={18} /><div className="ag-grow"><h3>Farm &amp; Land Details</h3><p>Land, soil & water</p></div><small>{form.landAcres?"Land added":"Land pending"}</small></header>
              <div className="ag-nf-land">
                <span className="ag-nf-label">TOTAL LAND HOLDING <em className="ag-nf-required">*</em></span>
                <span className="ag-nf-seg">{["Acres", "Hectares", "Guntha"].map((u) => <button key={u} type="button" className={form.landUnit === u ? "ag-nf-seg-on" : ""} onClick={() => changeLandUnit(u)}>{u}</button>)}</span>
                <label className="ag-nf-land-value"><input aria-label={`Total land in ${form.landUnit.toLowerCase()}`} inputMode="decimal" placeholder="0" value={form.landAcres} onChange={e=>{if(/^\d*(\.\d*)?$/.test(e.target.value))set("landAcres",e.target.value);}}/><b>{form.landUnit}</b></label>
                <input type="range" min="0" max={Math.max(50,num(form.landAcres))} step="0.5" value={num(form.landAcres)} onChange={(e) => set("landAcres", e.target.value)} aria-label="Total land" />
                <div className="ag-nf-land-split" role="status"><span><Droplets size={14}/> Irrigated <b>{num(form.irrigated)} ac</b></span><span><Droplet size={14}/> Rainfed <b>{num(form.rainfed)} ac</b></span><small>{splitInvalid?"Split exceeds total land":form.landAcres?"Land split":"Enter land to see split"}</small></div>
                <p className="ag-nf-label">OWNERSHIP TYPE <em className="ag-nf-required">*</em></p>
                <div className="ag-nf-chips ag-nf-ownership">{[...new Set(["Owner","Tenant","Lease","Shared",form.ownership].filter(Boolean))].map(o=><button key={o} type="button" aria-pressed={form.ownership===o} className={form.ownership===o?"ag-nf-chip-on":""} onClick={()=>set("ownership",o)}>{form.ownership===o&&<Check size={12}/>} {o}</button>)}</div>
              </div>
              <div className="ag-nf-grid">
                {field("Irrigated (Acres)", "irrigated", { placeholder:"0",inputMode: "decimal", transform: (v) => v.replace(/[^0-9.]/g, "") })}
                {field("Rainfed (Acres)", "rainfed", { placeholder:"0",inputMode: "decimal", transform: (v) => v.replace(/[^0-9.]/g, "") })}
                {select("Soil Type", "soil", ["", "Black Cotton", "Red Soil", "Sandy Loam", "Clay", "Laterite"])}
              </div>
              <p className="ag-nf-label">Irrigation Source</p>
              <div className="ag-nf-chips">{["Borewell", "Canal", "River", "Drip / Sprinkler", "Rainfed Only"].map((s) => (
                <button key={s} type="button" aria-pressed={irrigationSources.includes(s)} className={irrigationSources.includes(s) ? "ag-nf-chip-on" : ""} onClick={() => set("irrigation",irrigationSources.includes(s)?irrigationSources.filter(x=>x!==s).join(","):s==="Rainfed Only"?s:[...irrigationSources.filter(x=>x!=="Rainfed Only"),s].join(","))}>{irrigationSources.includes(s)?<Check size={13}/>:<Droplets size={13}/>} {s}</button>))}</div>
                <div className="ag-nf-statusstrip"><Leaf size={15}/><span>Add total land — irrigated &amp; rainfed split shows here</span><b>{form.soil&&form.irrigation?"Soil & source added":"Soil & source pending"}</b></div>
            </section>
            <section ref={el=>{sections.current[2]=el;}} className="ag-nf-card ag-nf-crops">
              <header><Wheat size={18} /><div className="ag-grow"><h3>Primary Crops</h3><p>Pick up to 5 main crops</p></div><small>{crops.length?crops.length+" of 5 selected":"Select up to 5"}</small></header>
              <div className="ag-nf-crop-tiles">{cropChoices.map((c,idx) => {const CropIcon=CROP_ICONS[idx%8];return (
                <button key={c} type="button" className={crops.includes(c) ? "ag-nf-chip-on" : ""} onClick={() => toggleList("crops", c, 5)}>
                  <i style={{color:CROP_COLORS[idx%8],background:CROP_COLORS[idx%8]+"18"}}>{crops.includes(c)?<Check size={14}/>:<CropIcon size={14}/>}</i><b title={c}>{c}</b></button>);})}</div>
              <div className="ag-nf-inline"><input aria-label="Add another crop" placeholder="Add another crop…" value={customCrop} onChange={e=>setCustomCrop(e.target.value)} /><button type="button" disabled={!customCrop.trim()||crops.length>=5||customCrop.includes(",")} onClick={()=>{const c=customCrop.trim();if(!crops.some(x=>x.toLowerCase()===c.toLowerCase()))toggleList("crops",c,5);setCustomCrop("");}}>Add Crop</button></div>
              <p className="ag-nf-label">Farming Type</p>
              <div className="ag-nf-seg">{["Organic","Conventional"].map(t=><button key={t} type="button" aria-pressed={form.farmingType===t} className={form.farmingType===t?"ag-nf-seg-on":""} onClick={()=>set("farmingType",t)}>{t}</button>)}</div>
              <p className="ag-nf-label">Interested In</p>
              <div className="ag-nf-chips">{INTERESTS.map((c) => (
                <button key={c} type="button" className={interests.includes(c) ? "ag-nf-chip-on" : ""} onClick={() => toggleList("interests", c, 6)}>
                  {interests.includes(c) && <Check size={12}/>} {c}</button>))}</div>
              <div className="ag-nf-statusstrip"><Sprout size={15}/><span>Pick the main crops — advisory &amp; reminders follow them</span><span className="ag-nf-minidots">{[0,1,2,3,4].map(i=><i key={i} className={i<crops.length?"ag-nf-progress-on":""}/>)}</span></div>
            </section>
            </div><section ref={el=>{sections.current[3]=el;}} className="ag-nf-card ag-nf-family">
              <header><Users size={18} /><div className="ag-grow"><h3>Family, Nominee &amp; Consent</h3><p>Nominee for dues, delivery & emergency contact</p></div><small>{form.nominee?"Nominee added":"Nominee pending"}</small></header>
              <div className="ag-nf-grid">
                {field("Spouse Name", "spouse", { placeholder: "Optional" })}
                {field("Nominee Name", "nominee", { placeholder: "Nominee full name" })}
                {select("Relation with Farmer", "nomineeRelation", [...new Set(["","Spouse","Son","Daughter","Father","Mother","Brother","Sister","Other",form.nomineeRelation])])}
                {field("Nominee Mobile", "nomineeMobile", { placeholder: "98765 00000", inputMode: "numeric", maxLength: 13, transform: phone10 })}
              </div>
              <div className="ag-nf-consent-row"><label className="ag-nf-consent"><i><MessageCircle size={18}/></i><input type="checkbox" checked={form.consentOffers === "yes"} onChange={(e) => set("consentOffers", e.target.checked ? "yes" : "")} />
                <span><b>Offers, orders &amp; crop advisory on WhatsApp / SMS</b><small>I agree to receive them. You can opt-out anytime.</small></span></label>
              <label className="ag-nf-consent"><i><ShieldCheck size={18}/></i><input type="checkbox" checked={form.consentShare === "yes"} onChange={(e) => set("consentShare", e.target.checked ? "yes" : "")} />
                <span><b>Share my details with {shopName} field partners</b><small>For delivery, finance &amp; insurance support.</small></span></label></div>
              <div className="ag-nf-statusstrip"><Users size={15}/><span>Add a nominee — dues &amp; delivery updates can reach family too</span><span className="ag-nf-minidots"><i/><i/></span><b><ShieldCheck size={14}/> Private profile</b></div>
            </section>
            <section ref={el=>{sections.current[4]=el;}} className="ag-nf-card ag-nf-credit">
              <header><CreditCard size={18} /><div className="ag-grow"><h3>Credit Terms &amp; Review</h3><p>Credit limit, days to pay & final check before saving</p></div><small>{completion}% profile complete</small></header>
              <div className="ag-nf-grid">
                {field("Credit Limit", "creditLimit", { placeholder:"0",inputMode: "numeric", transform: (v) => digits(v, 9) })}
                {field("Days to Pay", "creditDays", { inputMode: "numeric", transform: (v) => digits(v, 4) })}
                {!customer && field("Due Now (Opening)", "balance", { placeholder:"0",inputMode: "numeric", transform: (v) => digits(v, 9) })}
                <label className="ag-nf-field"><span>Status</span><span className="ag-nf-seg">{["Active","Blocked"].map(t=><button type="button" key={t} aria-pressed={form.status===t} className={form.status===t?"ag-nf-seg-on":""} onClick={()=>set("status",t)}>{t}</button>)}</span></label>
              </div>
              <div className="ag-nf-chips ag-nf-quicklimits"><b>Quick limit</b>{[0,10000,25000,50000,100000].map(n=><button type="button" key={n} aria-pressed={num(form.creditLimit)===n} className={num(form.creditLimit)===n?"ag-nf-chip-on":""} onClick={()=>set("creditLimit",String(n))}>{n===0?"Cash only · ₹0":money(n)}</button>)}<small>{num(form.creditLimit)>0?creditLabel:"Cash sales only — no credit for this farmer"}</small></div>
              <ul className="ag-nf-review">
                <li className={form.name&&form.phone.length===10?"ag-nf-reviewed":""}><i><UserRound size={17}/></i><div><span>Farmer</span><b>{form.name||"Name pending"}</b><small>{form.phone?phoneFmt(form.phone):"Mobile pending"}</small></div><Clock size={13}/></li>
                <li className={form.village?"ag-nf-reviewed":""}><i><MapPin size={17}/></i><div><span>Village</span><b>{form.village||"Village pending"}</b><small>{form.district||form.state}</small></div><Clock size={13}/></li>
                <li className={form.landAcres&&crops.length?"ag-nf-reviewed":""}><i><Wheat size={17}/></i><div><span>Land &amp; Crops</span><b>{form.landAcres?form.landAcres+" "+form.landUnit:"Land pending"}</b><small>{crops.join(", ")||"Crops pending"}</small></div><Clock size={13}/></li>
                <li className="ag-nf-reviewed"><i><CreditCard size={17}/></i><div><span>Credit</span><b>{creditLabel}</b><small>{form.status}</small></div><Check size={15}/></li>
              </ul>
              <div className="ag-nf-completion"><div><span><ShieldCheck size={15}/> {missing.length?"Still missing:":"Profile complete"} <b>{missing.slice(0,3).join(", ")}</b></span><small>{missing.length>3?`+${missing.length-3} more — `:""}{missing.length?"you can still save and complete later":""}</small></div><div><span className="ag-nf-progressbar"><i style={{width:`${completion}%`}}/></span><b>{completion}%</b></div></div>
            </section>
          <footer className="ag-nf-foot ag-nf-foot-slim">
            <span className="ag-nf-foot-note"><i><FilePlus size={15}/></i><span><b>{draftSaved?"Draft saved":"Save as draft and continue later"}</b><small>* Fields marked are required for billing &amp; credit.</small></span></span>
            <span className="ag-grow" />
            <button type="button" className="ag-btn ag-btn-cancel" onClick={onBack}><X size={15} /> Cancel</button>
            {deleteIssue&&<small role="note" title={deleteIssue}>Deletion locked: linked history or balance.</small>}{customer && <button type="button" className="ag-btn ag-btn-danger" onClick={removeFarmer} disabled={!!deleteIssue||!!pending} title={deleteIssue??"Delete unlinked farmer"}><Trash2 size={15} /> Delete</button>}
            <button type="button" className="ag-btn ag-nf-draftbtn" onClick={saveDraft}><Clock size={15}/> Save Draft</button>
            {step > 0 && <button type="button" className="ag-btn ag-btn-soft" onClick={() => goStep(step - 1)}>Back</button>}
            {step < 4 && <button type="button" className="ag-btn ag-nf-continue" onClick={() => goStep(step + 1)}>Continue to {["Farm Details","Crops","Family Details","Review"][step]} <ArrowRight size={15}/></button>}
            <button type="button" className="ag-btn ag-nf-savenow" disabled={!!pending} onClick={save}><Check size={15} /> {pending?"Saving…":"Save Farmer Now"}</button>
          </footer>
        </div>
        <aside className="ag-nf-side">
          <section className="ag-nf-idcard ag-nf-idcard-slim">
            <header><b>Farmer ID Preview</b><small className="ag-nf-livepill"><span/><Eye size={13}/> Live Preview</small></header>
            <div className="ag-nf-id-inner">
              <div className="ag-nf-idshop"><i><Sprout size={22}/></i><span><b>{shopName}</b><small>Fertilizer • Pesticide • Seed</small></span>{privateRasterImage(form.photo)?<img className="ag-nf-idphoto" src={privateRasterImage(form.photo)} alt="Farmer"/>:<span className="ag-nf-idphoto ag-nf-idphoto-empty">{initials}</span>}</div>
              <div className="ag-nf-idbody"><div className="ag-nf-idline"><span className="ag-nf-idkind">FARMER ID · {form.type.toUpperCase()}</span><span className="ag-nf-idcode">FMR-{new Date().getFullYear()}-{String(existing.length+1).padStart(4,"0")}</span></div><h3>{form.name||"Farmer Name"}</h3><div className="ag-nf-idbottom"><ul><li><MapPin size={14}/>{[form.village,form.district,form.state].filter(Boolean).join(", ")||"Village"}</li><li><Phone size={14}/> +91 {form.phone?phoneFmt(form.phone):"Mobile number"}</li><li><Wheat size={14}/> {form.landAcres?form.landAcres+" "+form.landUnit:"Land"}</li></ul><span title="Farmer ID scan preview; scanning is not enabled" className="ag-nf-qrwrap"><QrCode size={50}/><small>Scan ID</small></span></div></div>
            </div>
          </section>
          <section className="ag-nf-card ag-nf-strength">
            <span className="ag-nf-ring" style={{ background: `conic-gradient(#0b7559 ${Math.max(completion,2)}%, #e6dfca ${Math.max(completion,2)}%)` }}><b>{completion}%</b></span>
            <div><h3>Profile Strength</h3><b>{completion>=90?"Complete profile!":completion>=60?"Almost there!":"Good start!"}</b><p>{completion===100?"All profile details added.":"Add full name & mobile number to reach 100%."}</p><span className="ag-nf-progressbar"><i style={{width:`${completion}%`}}/></span></div>
          </section>
          <section className="ag-nf-card ag-nf-quick-card">
            <header><Sparkles size={18}/><h3>Quick Add</h3></header>
            <button type="button" className="ag-nf-quick" onClick={()=>notify("Aadhaar scan requires secure private storage.")}><i><ScanLine size={18}/></i><span><b>Scan Aadhaar / Farmer ID</b><small>Secure scanning not available yet</small></span><ChevronRight size={15}/></button>
            <button type="button" className="ag-nf-quick" onClick={()=>{setImportOpen(v=>!v);setImportQuery("");}} aria-expanded={importOpen}><i><Search size={18}/></i><span><b>Import from Existing Customer</b><small>Copy village, farm & credit</small></span><ChevronRight size={15}/></button>
            {importOpen&&<div className="ag-nf-import-menu"><input autoFocus aria-label="Search existing customer" placeholder="Search farmer" value={importQuery} onChange={e=>setImportQuery(e.target.value)}/><div>{existing.filter(c=>`${displayPartyName(c.name)} ${text(c.village)}`.toLowerCase().includes(importQuery.toLowerCase())).slice(0,50).map(src=><button type="button" key={src.id} onClick={()=>{setForm(f=>({...f,village:text(src.village),mandal:text(src.mandal),district:text(src.district),state:text(src.state)||f.state,pin:text(src.pin),landAcres:text(src.landAcres),landUnit:text(src.landUnit)||f.landUnit,irrigated:text(src.irrigated),rainfed:text(src.rainfed),soil:text(src.soil),irrigation:text(src.irrigation),ownership:text(src.ownership)||f.ownership,crops:text(src.crops),creditDays:text(src.creditDays)||f.creditDays,creditLimit:text(src.creditLimit)||f.creditLimit}));setDraftSaved(false);setImportOpen(false);notify(`Copied details from ${displayPartyName(src.name)}`);}}><b>{displayPartyName(src.name)}</b><small>{text(src.village)}</small></button>)}</div></div>}
            <button type="button" className="ag-nf-quick" onClick={()=>{const textCopy=`New farmer entry for ${shopName}: ${form.name||"—"}, ${phoneFmt(form.phone)}, ${form.village}`;void navigator.clipboard?.writeText(textCopy).then(()=>notify("Farmer entry copied for field agent"),()=>notify("Could not copy request"));}}><i><Users size={18}/></i><span><b>Add via Field Agent</b><small>Copy request to share</small></span><ChevronRight size={15}/></button>
          </section>
          <p className="ag-nf-hint"><ShieldCheck size={14}/> Your data is saved in this shop only.</p>
        </aside>
      </div>
    </section>
  );
}
