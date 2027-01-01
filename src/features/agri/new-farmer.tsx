import "./new-farmer-muse.css";
import {privateFarmerDraft,privateRasterImage,canUploadPrivateRaster} from "./private-media";
import { farmerProfileProblem, farmerDeleteProblem, farmerIdentityLocked, farmerDraftKey, readFarmerDraft } from "./farmer-safeguards";
import { ArrowLeft, BadgeCheck, CalendarDays, Camera, Check, ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight, Copy, MapPin, ScanLine, Search, ShieldCheck, Sprout, Trash2, UserPlus, Users, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { date as fmtDate, money, num, text, todayIso, uid } from "./format";
import type { ScreenProps } from "./shell";
import type { Row } from "./types";

/* New Farmer Entry — premium full page (steps, photo & identity, address with
   pincode lookup, farm & land, crops, family/nominee, credit review, live
   Farmer ID preview). Saves into the same customers record billing uses. */

const digits = (v: unknown, max: number) => text(v).replace(/\D/g, "").slice(0, max);
const phone10 = (v: unknown) => { let d = digits(v, 12); if (d.length > 10 && d.startsWith("91")) d = d.slice(2); if (d.length > 10 && d.startsWith("0")) d = d.slice(1); return d.slice(0, 10); };
const phoneFmt = (v: unknown) => { const d = phone10(v); return d.length > 5 ? `${d.slice(0, 5)} ${d.slice(5)}` : d; };

/** Verhoeff checksum — typing check only, never a UIDAI verification. */
const VERHOEFF_D = [[0,1,2,3,4,5,6,7,8,9],[1,2,3,4,0,6,7,8,9,5],[2,3,4,0,1,7,8,9,5,6],[3,4,0,1,2,8,9,5,6,7],[4,0,1,2,3,9,5,6,7,8],[5,9,8,7,6,0,4,3,2,1],[6,5,9,8,7,1,0,4,3,2],[7,6,5,9,8,2,1,0,4,3],[8,7,6,5,9,3,2,1,0,4],[9,8,7,6,5,4,3,2,1,0]];
const VERHOEFF_P = [[0,1,2,3,4,5,6,7,8,9],[1,5,7,6,2,8,3,0,9,4],[5,8,0,3,7,9,6,1,4,2],[8,9,1,6,0,4,3,5,2,7],[9,4,5,3,1,2,6,8,7,0],[4,2,8,6,5,7,3,9,0,1],[2,7,9,3,8,0,6,4,1,5],[7,0,4,6,9,1,3,2,5,8]];
export const aadhaarChecksumOk = (v: unknown) => {
  const d = digits(v, 12);
  if (d.length !== 12 || /^[01]/.test(d)) return false;
  let c = 0;
  d.split("").reverse().forEach((ch, i) => { c = VERHOEFF_D[c][VERHOEFF_P[i % 8][Number(ch)]]; });
  return c === 0;
};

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

const CROPS = ["Paddy", "Cotton", "Chilli", "Maize", "Turmeric", "Soybean", "Groundnut", "Vegetables", "Fruits", "Sugarcane"];
const INTERESTS = ["Seeds", "Fertilizers", "Pesticides", "Equipment", "Advisory", "Loans & Finance"];
const STEPS = ["Personal", "Farm", "Crops", "Family", "Review"];

type Form = Record<string, string>;
const blankForm = (): Form => ({
  type: "Farmer", name: "", fatherName: "", gender: "Male", dob: "", phone: "", altPhone: "", email: "",
  language: "Telugu", aadhaarNo: "", photo: "", aadhaarPhoto: "", village: "", mandal: "", district: "",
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
    base.aadhaarNo="";base.aadhaarPhoto="";base.pin=digits(customer.pin,6);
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
  const panel=useRef<HTMLElement>(null);
  const sections=useRef<(HTMLElement|null)[]>([]);
  const goStep=(i:number)=>{setStep(i);sections.current[i]?.scrollIntoView({block:"start",behavior:"smooth"});};
  const [pinPlaces, setPinPlaces] = useState<string[]>([]);
  const [pinNote, setPinNote] = useState("");
  const [showCal, setShowCal] = useState(false);
  const [draftSaved, setDraftSaved] = useState(!!restored);
  const [villageOpen, setVillageOpen] = useState(false); const [villageQuery, setVillageQuery] = useState("");
  const [mapPoint, setMapPoint] = useState<{lat:number;lon:number;label:string;exact:boolean}>({lat:18.0059,lon:79.5582,label:"Hanamkonda",exact:false});
  const [form, setForm] = useState<Form>(()=>{const f=privateFarmerDraft(restored?.form??farmerBase(customer));if(customer&&farmerIdentityLocked(api.store,customer))return {...f,name:text(customer.name)};return f;});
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
  const interests = form.interests.split(",").map((c) => c.trim()).filter(Boolean);
  const toggleList = (key: "crops" | "interests", value: string, max: number) => {
    const list = key === "crops" ? crops : interests;
    const next = list.includes(value) ? list.filter((x) => x !== value) : list.length >= max ? list : [...list, value];
    set(key, next.join(","));
  };

  const strength = useMemo(() => {
    const checks = [form.name, form.phone.length === 10, form.village, form.photo,
      form.mandal, form.pin.length === 6, num(form.landAcres)>0, crops.length > 0, form.nominee, num(form.creditLimit)>0, form.address];
    return Math.round((checks.filter(Boolean).length / checks.length) * 100);
  }, [form, crops.length]);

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
  const clearForm=()=>{setForm(farmerBase(liveCustomer));setStep(0);panel.current?.scrollTo({top:0});pinRequestVersion.current++;setPinPlaces([]);setPinNote("");setVillageOpen(false);setCustomCrop("");setDraftSaved(false);try{window.localStorage.removeItem(draftKey);}catch{}};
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
      aadhaarNo: liveCustomer?.aadhaarNo??"", aadhaarVerified: liveCustomer?.aadhaarVerified??false, photo: privateRasterImage(form.photo), aadhaarPhoto: liveCustomer?.aadhaarPhoto??"",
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
    const input = <input type={opts.type ?? "text"} inputMode={opts.inputMode as never} maxLength={opts.maxLength}
        placeholder={opts.placeholder} value={form[key]} readOnly={opts.readOnly}
        onChange={(e) => set(key, opts.transform ? opts.transform(e.target.value) : e.target.value)} />;
    const isPhone = ["phone","altPhone","nomineeMobile"].includes(key);
    return (
    <label className="ag-nf-field"><span>{label}{opts.required ? " *" : ""}</span>
      {isPhone ? <span className="ag-phone-wrap"><IndiaFlag /><b>+91</b>{input}</span> : input}
    </label>
  );};
  const select = (label: string, key: string, options: string[]) => (
    <label className="ag-nf-field"><span>{label}</span>
      <select value={form[key]} onChange={(e) => set(key, e.target.value)}>{options.map((o) => <option key={o} value={o}>{o || "Select…"}</option>)}</select>
    </label>
  );
  const existing = useMemo(()=>(api.store.customers ?? []).filter((c) => c.name !== "Walk-in customer" && c.id !== customer?.id && (text(c.firmId)||"main")===(firmId||"main")),[api.store.customers,firmId,customer?.id]);

  return (
    <section className="ag-nf ag-nf-muse" ref={panel} role="dialog" aria-label={customer?"Edit Farmer":"New Farmer Entry"}>
      <header className="ag-nf-crumbbar">
        <nav aria-label="Breadcrumb"><button type="button" onClick={onBack}>Customers</button> › <button type="button" onClick={onBack}>Farmers</button> › <b>{customer ? "Edit Farmer" : "Add New Farmer"}</b></nav>
        <span className="ag-grow" />
        <button type="button" className="ag-nf-clearpill" onClick={clearForm}><Trash2 size={13} /> Clear Form</button>
        <span className="ag-nf-savedpill">{draftSaved ? "● Draft saved" : "● Not saved yet"}</span>
        <button type="button" className="ag-nf-x" aria-label="Close" onClick={onBack}><X size={16} /></button>
      </header>
      <div className="ag-nf-layout">
        <div className="ag-nf-main">
      <div className="ag-nf-intro">
      <div className="ag-nf-titlebar">
        <div className="ag-grow"><h2>{customer ? "Edit Farmer" : "New Farmer Entry"} <Sprout size={16} className="ag-nf-leaf" /></h2>
          <p>Create a complete farmer profile to start billing, credit, advisory & reminders.</p></div>
        <span className="ag-nf-typetabs" role="tablist" aria-label="Customer type">
          {([["Farmer", "Farmer"], ["Retail customer", "Retail customer"], ["Dealer", "Dealer"]] as const).map(([value, label]) => (
            <button key={value} type="button" role="tab" aria-selected={form.type === value}
              className={form.type === value ? "ag-nf-typetab-on" : ""} onClick={() => set("type", value)}>{label}</button>))}
        </span>
      </div>
      <ol className="ag-nf-steps ag-nf-steps-slim">
        {STEPS.map((label, i) => (
          <li key={label}><button type="button" className={i === step ? "ag-nf-step-on" : i < step ? "ag-nf-step-done" : ""} onClick={() => goStep(i)}>
            <i>{i < step ? <Check size={13} /> : i + 1}</i><span>{label}<small>{["Basic Details", "Farm & Land", "Crops & Interest", "Family & Contact", "Credit & Save"][i]}</small></span>
            <em style={{ width: `${i < step ? 100 : i === step ? 55 : 0}%` }} /></button></li>
        ))}
      </ol>
      </div>
            <section ref={el=>{sections.current[0]=el;}} className="ag-nf-card ag-nf-identity">
              <header className="ag-nf-identity-head">
                <span><ShieldCheck size={18} /></span>
                <div className="ag-grow"><h3>Farmer Photo &amp; Identity</h3><p>Photo, ID & verification</p></div>
                <em>{form.photo?"Photo added":"Photo optional"}</em>
              </header>
              <label className="ag-nf-identity-photo">
                {privateRasterImage(form.photo) ? <img src={privateRasterImage(form.photo)} alt="Farmer" /> : <><UserPlus size={55} /><b>Tap to upload photo</b><small>JPG, PNG up to 2MB</small></>}
                <span className="ag-nf-camera-badge"><Camera size={15} /></span>
                {form.photo && <span className="ag-nf-photo-check"><Check size={14} /></span>}
                <input type="file" accept="image/*" hidden onChange={(e) => readPhoto("photo", e.target.files?.[0])} />
              </label>
              <b className="ag-nf-identity-name">{form.name || "Farmer Name"}</b>
              <div className="ag-nf-identity-chips">
                <span className={form.photo?"ag-nf-chip-ok":""}>{form.photo?"✓":"○"} Farmer photo</span>
                <span>Private ID</span><span>Format</span>
              </div>
              <div className="ag-nf-identity-actions">
                <label><Camera size={16} /> {form.photo?"Change Farmer Photo":"Farmer Photo"}<input type="file" accept="image/*" hidden onChange={(e)=>readPhoto("photo",e.target.files?.[0])} /></label>
                <button type="button" disabled title="Requires private document storage"><ShieldCheck size={16}/> Aadhaar Card • Private storage required</button>
              </div>
              {form.photo && <button type="button" className="ag-nf-remove-photo" onClick={()=>set("photo","")}>Remove photo</button>}
              <div className="ag-nf-identity-strip"><span>Privacy protection</span><small>Government ID upload requires secure private storage.</small></div>
            </section>
            <section className="ag-nf-card ag-nf-personal">
              <header><i className="ag-nf-num">01</i><div className="ag-grow"><h3>Personal Information</h3><p>Name, mobile & language for bills and reminders</p></div><small className="ag-nf-required-pill">{[form.name,form.phone.length===10,form.village].filter(Boolean).length} of 3 required done</small></header>
              <div className="ag-nf-grid ag-nf-grid-2">
                {field("Full Name", "name", { required: true, placeholder: "e.g. Ramesh Reddy",readOnly:lockedName })}{lockedName&&<small role="note">Farmer name is locked to preserve existing financial history.</small>}
                {field("Father / Spouse Name", "fatherName", { placeholder: "Father’s or spouse’s name" })}
                <label className="ag-nf-field"><span>Gender *</span><span className="ag-nf-seg">
                  {["Male", "Female", "Other"].map((g) => <button key={g} type="button" className={form.gender === g ? "ag-nf-seg-on" : ""} onClick={() => set("gender", g)}>{g}</button>)}
                </span></label>
                <label className="ag-nf-field ag-nf-calwrap"><span>Date of Birth</span>
                  <button type="button" className="ag-nf-datebtn" onClick={() => setShowCal((v) => !v)}>
                    <CalendarDays size={15} /> {form.dob ? fmtDate(form.dob) : "DD / MM / YYYY"}</button>
                  {showCal && <SmallCalendar value={form.dob} max={todayIso()} onPick={(iso) => { set("dob", iso); setShowCal(false); }} />}
                </label>
                {field("Mobile Number", "phone", { required: true, placeholder: "98765 43210", inputMode: "numeric", maxLength: 13, transform: phone10 })}
                {field("Alternate Mobile", "altPhone", { placeholder: "Optional", inputMode: "numeric", maxLength: 13, transform: phone10 })}
                {field("Email Address", "email", { placeholder: "farmer@email.com", type: "email" })}
                {select("Preferred Language", "language", ["Telugu", "Hindi", "English", "Urdu"])}
                <label className="ag-nf-field"><span>Aadhaar (protected)</span><input readOnly value={liveCustomer?.aadhaarNo?"XXXX XXXX "+text(liveCustomer.aadhaarNo).slice(-4):"Not collected"} /><small>Secure private storage required for new identity information.</small></label>
                
                {form.type === "Dealer" && field("GSTIN", "gstin", { placeholder: "15-character GSTIN", maxLength: 15, transform: (v) => v.toUpperCase().replace(/[^A-Z0-9]/g, "") })}
              </div>
              <footer className="ag-nf-whatsapp-foot">{form.phone.length===10?`✓ WhatsApp-ready · +91 ${phoneFmt(form.phone)}`:"Add 10-digit mobile for WhatsApp bills and reminders"}</footer>
            </section>
            <section className="ag-nf-card ag-nf-address">
              <header><MapPin size={18} /><h3>Address &amp; Location</h3>
                <button type="button" className="ag-nf-detect" onClick={() => {
                  if (!navigator.geolocation) { notify("Location is not available in this browser"); return; }
                  navigator.geolocation.getCurrentPosition(
                    (pos) => { set("gps", `${pos.coords.latitude.toFixed(5)}, ${pos.coords.longitude.toFixed(5)}`); notify("Location detected"); },
                    () => notify("Could not detect location — allow location permission"));
                }}>◎ Detect Location</button></header>
              <div className="ag-nf-address-layout">
              <div className="ag-nf-grid ag-nf-grid-2">
                <label className="ag-nf-field"><span>Pincode *</span>
                  <input inputMode="numeric" maxLength={6} placeholder="6-digit PIN" value={form.pin}
                    onChange={(e) => void lookupPin(digits(e.target.value, 6))} />
                  <small>{pinNote || "Type PIN — all villages, mandal, district and state load"}</small>
                </label>
                <label className="ag-nf-field ag-nf-village-field"><span>Village *</span>
                  <span className="ag-nf-village-box">
                    <input placeholder={pinPlaces.length?"Select village":"Village"} value={villageOpen?villageQuery:form.village}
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
                </label>
                {field("Mandal", "mandal", { placeholder: "From PIN" })}
                {field("District", "district", { placeholder: "From PIN" })}
                {field("State", "state", { placeholder: "From PIN" })}
                {field("Full Address", "address", { placeholder: "House No, Landmark, Near Main Road..." })}
                <div className="ag-nf-gps-box"><MapPin size={17} /><span><b>GPS Location</b><small>{form.gps || "Not detected yet — tap Detect Location"}</small></span></div>
              </div>
              <div className="ag-nf-map-panel">
                <div className="ag-nf-map-head"><span><b>Village Map</b><small>{mapPoint.exact?`${mapPoint.label} loaded`:`${mapPoint.label} — village not mapped yet`}</small></span><em>{form.pin||"PIN"}</em></div>
                {mapRequested?<><iframe className="ag-nf-map-frame" title={`Map of ${mapPoint.label}`} loading="lazy" referrerPolicy="no-referrer" tabIndex={0} src={`https://www.openstreetmap.org/export/embed.html?bbox=${mapPoint.lon-0.035}%2C${mapPoint.lat-0.025}%2C${mapPoint.lon+0.035}%2C${mapPoint.lat+0.025}&layer=mapnik&marker=${mapPoint.lat}%2C${mapPoint.lon}`}/><div className="ag-nf-map-actions"><a target="_blank" rel="noreferrer" href={`https://www.google.com/maps/@${mapPoint.lat},${mapPoint.lon},16z/data=!3m1!1e3`}>Satellite View</a><a target="_blank" rel="noreferrer" href={`https://www.openstreetmap.org/?mlat=${mapPoint.lat}&mlon=${mapPoint.lon}#map=15/${mapPoint.lat}/${mapPoint.lon}`}>Open Map</a></div></>:<div className="ag-nf-map-empty"><MapPin size={28}/><b>{form.village||"Select a village"}</b><small>Choose a village and load its map.</small><button type="button" className="ag-nf-detect" onClick={loadVillageMap}><MapPin size={16}/> Load village map</button></div>}
                <small className="ag-nf-map-note">Map provider receives only the village/postcode when you request the map. No farmer name or phone is sent.</small>
              </div>
              </div>
            </section>
            <section ref={el=>{sections.current[1]=el;}} className="ag-nf-card ag-nf-farm">
              <header><Sprout size={18} /><div className="ag-grow"><h3>Farm &amp; Land Details</h3><p>Land, soil & water</p></div><small>{form.landAcres?"Land added":"Land pending"}</small></header>
              <div className="ag-nf-land">
                <span className="ag-nf-label">TOTAL LAND HOLDING</span>
                <span className="ag-nf-seg">{["Acres", "Hectares", "Guntha"].map((u) => <button key={u} type="button" className={form.landUnit === u ? "ag-nf-seg-on" : ""} onClick={() => changeLandUnit(u)}>{u}</button>)}</span>
                {field(`Total Land (${form.landUnit})`, "landAcres", { inputMode: "decimal", transform: (v) => /^\d*(\.\d*)?$/.test(v)?v:form.landAcres })}
                <input type="range" min="0" max={Math.max(50,num(form.landAcres))} step="0.5" value={num(form.landAcres)} onChange={(e) => set("landAcres", e.target.value)} aria-label="Total land" />
              </div>
              <div className="ag-nf-hint" role="status">Irrigated {num(form.irrigated)} ac · Rainfed {num(form.rainfed)} ac {splitInvalid?" — split exceeds total land":""}</div>
              <p className="ag-nf-label">OWNERSHIP TYPE</p>
              <div className="ag-nf-chips">{[...new Set(["Owner","Tenant","Lease","Shared",form.ownership].filter(Boolean))].map(o=><button key={o} type="button" aria-pressed={form.ownership===o} className={form.ownership===o?"ag-nf-chip-on":""} onClick={()=>set("ownership",o)}>{o}</button>)}</div>
              <div className="ag-nf-grid">
                {field("Irrigated (Acres)", "irrigated", { inputMode: "decimal", transform: (v) => v.replace(/[^0-9.]/g, "") })}
                {field("Rainfed (Acres)", "rainfed", { inputMode: "decimal", transform: (v) => v.replace(/[^0-9.]/g, "") })}
                {select("Soil Type", "soil", ["", "Black Cotton", "Red Soil", "Sandy Loam", "Clay", "Laterite"])}
              </div>
              <p className="ag-nf-label">Irrigation Source</p>
              <div className="ag-nf-chips">{["Borewell", "Canal", "River", "Drip / Sprinkler", "Rainfed Only"].map((s) => (
                <button key={s} type="button" aria-pressed={irrigationSources.includes(s)} className={irrigationSources.includes(s) ? "ag-nf-chip-on" : ""} onClick={() => set("irrigation",irrigationSources.includes(s)?irrigationSources.filter(x=>x!==s).join(","):s==="Rainfed Only"?s:[...irrigationSources.filter(x=>x!=="Rainfed Only"),s].join(","))}>{s}</button>))}</div>
            </section>
            <section ref={el=>{sections.current[2]=el;}} className="ag-nf-card ag-nf-crops">
              <header><Sprout size={18} /><h3>Primary Crops</h3><small>Select up to 5 crops</small></header>
              <div className="ag-nf-chips">{cropChoices.map((c) => (
                <button key={c} type="button" className={crops.includes(c) ? "ag-nf-chip-on" : ""} onClick={() => toggleList("crops", c, 5)}>
                  {crops.includes(c) ? "✓ " : ""}{c}</button>))}</div>
              <div className="ag-nf-inline"><input aria-label="Add another crop" placeholder="Add another crop…" value={customCrop} onChange={e=>setCustomCrop(e.target.value)} /><button type="button" disabled={!customCrop.trim()||crops.length>=5||customCrop.includes(",")} onClick={()=>{const c=customCrop.trim();if(!crops.some(x=>x.toLowerCase()===c.toLowerCase()))toggleList("crops",c,5);setCustomCrop("");}}>Add Crop</button></div>
              <p className="ag-nf-label">Farming Type</p>
              <div className="ag-nf-seg">{["Organic","Conventional"].map(t=><button key={t} type="button" aria-pressed={form.farmingType===t} className={form.farmingType===t?"ag-nf-seg-on":""} onClick={()=>set("farmingType",t)}>{t}</button>)}</div>
              <p className="ag-nf-label">Interested In</p>
              <div className="ag-nf-chips">{INTERESTS.map((c) => (
                <button key={c} type="button" className={interests.includes(c) ? "ag-nf-chip-on" : ""} onClick={() => toggleList("interests", c, 6)}>
                  {interests.includes(c) ? "✓ " : ""}{c}</button>))}</div>
            </section>
            <section ref={el=>{sections.current[3]=el;}} className="ag-nf-card ag-nf-family">
              <header><Users size={18} /><div className="ag-grow"><h3>Family, Nominee &amp; Consent</h3><p>Nominee for dues, delivery & emergency contact</p></div><small>{form.nominee?"Nominee added":"Nominee pending"}</small></header>
              <div className="ag-nf-grid">
                {field("Spouse Name", "spouse", { placeholder: "Optional" })}
                {field("Nominee Name", "nominee", { placeholder: "e.g. Sunita Reddy" })}
                {select("Relation with Farmer", "nomineeRelation", [...new Set(["","Spouse","Son","Daughter","Father","Mother","Brother","Sister","Other",form.nomineeRelation])])}
                {field("Nominee Mobile", "nomineeMobile", { placeholder: "10-digit mobile", inputMode: "numeric", maxLength: 13, transform: phone10 })}
              </div>
              <label className="ag-nf-consent"><input type="checkbox" checked={form.consentOffers === "yes"} onChange={(e) => set("consentOffers", e.target.checked ? "yes" : "")} />
                <span><b>I agree to receive offers, orders &amp; crop advisory on WhatsApp / SMS</b><small>You can opt-out anytime.</small></span></label>
              <label className="ag-nf-consent"><input type="checkbox" checked={form.consentShare === "yes"} onChange={(e) => set("consentShare", e.target.checked ? "yes" : "")} />
                <span><b>Share my details with shop field partners for better service</b><small>For delivery, finance &amp; insurance support.</small></span></label>
            </section>
            <section ref={el=>{sections.current[4]=el;}} className="ag-nf-card ag-nf-credit">
              <header><BadgeCheck size={18} /><div className="ag-grow"><h3>Credit Terms &amp; Review</h3><p>Credit limit, days to pay & final check before saving</p></div><small>{strength}% profile complete</small></header>
              <div className="ag-nf-grid">
                {field("Credit Limit (₹)", "creditLimit", { inputMode: "numeric", transform: (v) => digits(v, 9) })}
                {field("Days to Pay", "creditDays", { inputMode: "numeric", transform: (v) => digits(v, 4) })}
                {!customer && field("Opening Due (₹)", "balance", { inputMode: "numeric", transform: (v) => digits(v, 9) })}
                <label className="ag-nf-field"><span>Status</span><span className="ag-nf-seg">{["Active","Blocked"].map(t=><button type="button" key={t} aria-pressed={form.status===t} className={form.status===t?"ag-nf-seg-on":""} onClick={()=>set("status",t)}>{t}</button>)}</span></label>
              </div>
              <div className="ag-nf-chips ag-nf-quicklimits"><b>Quick limit</b>{[0,10000,25000,50000,100000].map(n=><button type="button" key={n} aria-pressed={num(form.creditLimit)===n} className={num(form.creditLimit)===n?"ag-nf-chip-on":""} onClick={()=>set("creditLimit",String(n))}>{n===0?"Cash only · ₹0":money(n)}</button>)}</div>
              <ul className="ag-nf-review">
                <li><span>Farmer</span><b>{form.name || "—"} · {phoneFmt(form.phone) || "no phone"}</b></li>
                <li><span>Village</span><b>{form.village || "—"}{form.mandal ? `, ${form.mandal}` : ""}{form.pin ? ` · ${form.pin}` : ""}</b></li>
                <li><span>Land &amp; crops</span><b>{form.landAcres || 0} {form.landUnit} · {crops.join(", ") || "no crops"}</b></li>
                <li><span>Credit</span><b>{money(num(form.creditLimit))} limit · {form.creditDays || 0} days</b></li>

              </ul>
            </section>
          <footer className="ag-nf-foot ag-nf-foot-slim">
            <span className="ag-nf-foot-note"><i>◷</i><span><b>{draftSaved ? "Draft saved" : "Not saved yet"}</b><small>Save draft to continue later</small></span></span>
            <span className="ag-grow" />
            <button type="button" className="ag-btn ag-btn-cancel" onClick={onBack}><X size={15} /> Cancel</button>
            {deleteIssue&&<small role="note" title={deleteIssue}>Deletion locked: linked history or balance.</small>}{customer && <button type="button" className="ag-btn ag-btn-danger" onClick={removeFarmer} disabled={!!deleteIssue||!!pending} title={deleteIssue??"Delete unlinked farmer"}><Trash2 size={15} /> Delete</button>}
            <button type="button" className="ag-btn ag-nf-draftbtn" onClick={saveDraft}>Save Draft</button>
            {step > 0 && <button type="button" className="ag-btn ag-btn-soft" onClick={() => goStep(step - 1)}>Back</button>}
            {step < 4 && <button type="button" className="ag-btn ag-nf-continue" onClick={() => goStep(step + 1)}>Continue to {["Farm Details","Crops","Family Details","Review"][step]} →</button>}
            <button type="button" className="ag-btn ag-nf-savenow" disabled={!!pending} onClick={save}><Check size={15} /> {pending?"Saving…":"Save Farmer Now"}</button>
          </footer>
        </div>
        <aside className="ag-nf-side">
          <section className="ag-nf-idcard ag-nf-idcard-slim">
            <header><b>Farmer ID Preview</b><small className="ag-nf-livepill">● Live Preview</small></header>
            <div className="ag-nf-idshop">{shopName}<small>Fertilizer • Pesticide • Seed</small></div>
            <div className="ag-nf-idbody">
              {privateRasterImage(form.photo) ? <img className="ag-nf-idphoto" src={privateRasterImage(form.photo)} alt="Farmer" /> : <span className="ag-nf-idphoto ag-nf-idphoto-empty">{(form.name || "NF").split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join("").toUpperCase() || "NF"}</span>}
              <div className="ag-grow">
                <span className="ag-nf-idkind">FARMER ID · {form.type.toUpperCase()}</span><span className="ag-nf-idcode">FMR-{new Date().getFullYear()}-{String(existing.length + 1).padStart(4, "0")}</span>
                <b>{form.name || "Farmer Name"}</b>
                <small>{form.village || "Village"}{form.district ? `, ${form.district}` : ""}</small>
                <small>{form.phone ? `+91 ${phoneFmt(form.phone)}` : "Mobile not added"}</small>
                <small>{form.landAcres || 0} {form.landUnit}{crops.length ? ` · ${crops.slice(0, 2).join(", ")}` : ""}</small>
              </div>
              <span className="ag-nf-qrwrap"><ShieldCheck size={26}/><small>Private ID</small></span>
            </div>
          </section>
          <section className="ag-nf-card ag-nf-strength">
            <span className="ag-nf-ring" style={{ background: `conic-gradient(var(--ag-good) ${strength}%, var(--ag-line) ${strength}%)` }}><b>{strength}%</b></span>
            <div><b>Profile Strength</b><p>{strength >= 90 ? "Complete profile!" : strength >= 60 ? "Almost there!" : "Add photo, village and nominee."}</p>
              <span className="ag-fl-meter"><i style={{ width: `${strength}%` }} /></span></div>
          </section>
          <section className="ag-nf-card">
            <header><h3>Quick Add</h3></header>
            <button type="button" className="ag-nf-quick" disabled><ShieldCheck size={18}/><span><b>Secure ID documents</b><small>Private storage pending</small></span></button>
            <label className="ag-nf-quick"><Search size={18} /><span><b>Import from Existing Customer</b><small>Copy village, mandal, crops</small></span>
              <select aria-label="Import from existing customer" value="" onChange={(e) => {
                const src = existing.find((c) => c.id === e.target.value); if (!src) return;
                setForm((f) => ({ ...f, village: text(src.village), mandal: text(src.mandal), district: text(src.district), crops: text(src.crops), creditDays: text(src.creditDays) || f.creditDays }));
                notify(`Copied details from ${text(src.name)}`);
              }}><option value="">Select…</option>{existing.map((c) => <option key={c.id} value={c.id}>{text(c.name)} · {text(c.village)}</option>)}</select></label>
            <button type="button" className="ag-nf-quick" onClick={() => {
              const textCopy = `New farmer entry for ${shopName}: ${form.name || "—"}, ${phoneFmt(form.phone)}, ${form.village}`;
              void navigator.clipboard?.writeText(textCopy).then(() => notify("Farmer entry copied for field agent"), () => notify(textCopy));
            }}><Copy size={18} /><span><b>Add via Field Agent</b><small>Copy entry details</small></span></button>
            <button type="button" className="ag-nf-quick" onClick={() => go("customers")}><Users size={18} /><span><b>All Farmers</b><small>Back to ledger list</small></span></button>
          </section>
          <p className="ag-nf-hint"><ShieldCheck size={14} /> Your profile is saved in this workspace. Government ID requires private storage.</p>
        </aside>
      </div>
    </section>
  );
}
