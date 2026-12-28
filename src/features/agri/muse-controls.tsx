import { CalendarDays, Check, ChevronDown, ChevronLeft, ChevronRight, Search } from "lucide-react";
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { date, todayIso } from "./format";

interface Option { value: string; label: string; description?: string; icon?: ReactNode }
const toOptions=(options:(string|Option)[]):Option[]=>options.map(o=>typeof o==="string"?{value:o,label:o}:o);
function usePopup(width: number) {
  const [open,setOpen]=useState(false);
  const [style,setStyle]=useState<CSSProperties>({});
  const trigger=useRef<HTMLButtonElement>(null), popup=useRef<HTMLDivElement>(null);
  useEffect(()=>{
    if(!open)return;
    const locate=()=>{const b=trigger.current?.getBoundingClientRect();if(!b)return;
      const w=Math.min(window.innerWidth-16,Math.max(width,b.width));
      const x=Math.min(Math.max(8,b.left),window.innerWidth-w-8);
      const down=window.innerHeight-b.bottom;const up=b.top;
      const flip=down<260&&up>down;
      setStyle({width:w,left:x,top:flip?undefined:b.bottom+6,bottom:flip?window.innerHeight-b.top+6:undefined,maxHeight:Math.max(120,Math.min(430,(flip?up:down)-14))});
    };
    locate();window.addEventListener("resize",locate);window.addEventListener("scroll",locate,true);
    const outside=(e:PointerEvent)=>{const target=e.target as Node;if(!trigger.current?.contains(target)&&!popup.current?.contains(target))setOpen(false);};
    const key=(e:KeyboardEvent)=>{if(e.key==="Escape"){setOpen(false);trigger.current?.focus();}};
    document.addEventListener("pointerdown",outside,true);document.addEventListener("keydown",key);
    return()=>{window.removeEventListener("resize",locate);window.removeEventListener("scroll",locate,true);document.removeEventListener("pointerdown",outside,true);document.removeEventListener("keydown",key);};
  },[open,width]);
  return {open,setOpen,style,trigger,popup};
}
/** Counter-sale reference dropdown: searchable options, current tick, count and anchored floating panel. */
export function MuseSelect({label,title,value,options,onChange,disabled=false,width=240,compact=false,icon,className="",popupClassName="",displayLabel,showOptionIconInTrigger=true,simple=false}:{label:string;title?:string;value:string;options:(string|Option)[];onChange:(v:string)=>void;disabled?:boolean;width?:number;compact?:boolean;icon?:ReactNode;className?:string;popupClassName?:string;displayLabel?:string;showOptionIconInTrigger?:boolean;simple?:boolean}){
  const {open,setOpen,style,trigger,popup}=usePopup(width);
  const [query,setQuery]=useState("");
  const [active,setActive]=useState(0);
  const opts=toOptions(options);
  const selected=opts.find(o=>o.value===value);
  const shown=opts.filter(o=>(o.label+" "+(o.description||"")).toLowerCase().includes(query.trim().toLowerCase()));
  const choose=(v:string)=>{onChange(v);setOpen(false);trigger.current?.focus();};
  useEffect(()=>{if(open&&simple)popup.current?.querySelector<HTMLButtonElement>('[aria-selected="true"]')?.focus();},[open,simple,value]);
  return <><button ref={trigger} type="button" className={`ag-muse-select-trigger ${compact?"ag-muse-select-compact":""} ${className}`} aria-label={label} aria-haspopup="listbox" aria-expanded={open} disabled={disabled} onClick={()=>{setQuery("");setActive(Math.max(0,opts.findIndex(o=>o.value===value)));setOpen(v=>!v);}}>{icon||(showOptionIconInTrigger?selected?.icon:null)}<span>{displayLabel||selected?.label||value||"Select"}</span><span className="ag-muse-chevron"><ChevronDown size={14} className={open?"ag-muse-rotate":""}/></span></button>{open&&typeof document!=="undefined"&&createPortal(<div ref={popup} className={`ag-muse-pop ag-muse-select-pop ${popupClassName}`} style={style}>
    {!simple&&<><div className="ag-muse-pop-title">{title||label}</div><label className="ag-muse-pop-search"><Search size={16}/><input autoFocus aria-label={`Search ${label} options`} placeholder="Search..." value={query} onChange={e=>{setQuery(e.target.value);setActive(0)}} onKeyDown={e=>{if(e.key==="ArrowDown"){e.preventDefault();setActive(i=>Math.min(shown.length-1,i+1))}else if(e.key==="ArrowUp"){e.preventDefault();setActive(i=>Math.max(0,i-1))}else if(e.key==="Enter"&&shown[active]){e.preventDefault();choose(shown[active].value)}}}/></label></>}
    <div className="ag-muse-pop-options" role="listbox" aria-label={label} onKeyDown={e=>{if(!simple||!["ArrowDown","ArrowUp"].includes(e.key))return;e.preventDefault();const nodes=Array.from(popup.current?.querySelectorAll<HTMLButtonElement>("[role=option]")??[]);const i=nodes.findIndex(n=>n===document.activeElement);nodes[Math.max(0,Math.min(nodes.length-1,i+(e.key==="ArrowDown"?1:-1)))]?.focus();}}>{shown.map((o,i)=><button type="button" key={o.value} role="option" aria-selected={o.value===value} className={`${o.value===value?"ag-on":""} ${i===active?"ag-active":""}`} onClick={()=>choose(o.value)} onMouseEnter={()=>setActive(i)}>{o.icon}<span><b>{o.label}</b>{o.description&&<small>{o.description}</small>}</span>{o.value===value&&<span className="ag-muse-option-check"><Check size={13}/></span>}</button>)}{!shown.length&&<p>No matching options</p>}</div>{!simple&&<footer>{shown.length} {shown.length===1?"option":"options"}</footer>}
  </div>,document.body)}</>;
}
const MONTHS=["January","February","March","April","May","June","July","August","September","October","November","December"];
const iso=(d:Date)=>`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`;
export function MuseDatePicker({label="Bill date",value,onChange,max=todayIso(),min=null,allowClear=false,jumpMonths=false,className=""}:{label?:string;value:string;onChange:(v:string)=>void;max?:string|null;min?:string|null;allowClear?:boolean;jumpMonths?:boolean;className?:string}){
 const {open,setOpen,style,trigger,popup}=usePopup(292);
 const clampMonth=(m:string)=>max&&m>max.slice(0,7)?max.slice(0,7):min&&m<min.slice(0,7)?min.slice(0,7):m;
 const [month,setMonth]=useState(clampMonth((value||todayIso()).slice(0,7)));
 const [yr,mo]=month.split("-").map(Number);
 const first=new Date(yr,mo-1,1);const offset=first.getDay();const cells=Array.from({length:42},(_,i)=>new Date(yr,mo-1,i-offset+1));
 const select=(v:string)=>{onChange(v);setOpen(false);trigger.current?.focus();};
 const shift=(d:number)=>setMonth(clampMonth(iso(new Date(yr,mo-1+d,1)).slice(0,7)));
 const yearStart=min?Number(min.slice(0,4)):Math.min(1990,yr),yearEnd=max?Number(max.slice(0,4)):Math.max(yr,Number(todayIso().slice(0,4))+5);
 const chooseMonthYear=(y:number,m:number)=>setMonth(clampMonth(`${y}-${String(m).padStart(2,"0")}`));
 return <><button type="button" ref={trigger} aria-label={label} aria-haspopup="dialog" aria-expanded={open} className={`ag-muse-select-trigger ag-muse-date-trigger ${className}`} onClick={()=>{setMonth(clampMonth((value||todayIso()).slice(0,7)));setOpen(v=>!v)}}><span className="ag-muse-date-icon"><CalendarDays size={16}/></span><span>{value?date(value):"Select date"}</span><span className="ag-muse-chevron"><ChevronDown size={14} className={open?"ag-muse-rotate":""}/></span></button>{open&&typeof document!=="undefined"&&createPortal(<div ref={popup} className="ag-muse-pop ag-muse-date-pop" style={style} role="dialog" aria-label={label}>
 <header><button type="button" aria-label="Previous month" disabled={!!min&&month<=min.slice(0,7)} onClick={()=>shift(-1)}><ChevronLeft size={17}/></button>{jumpMonths?<span className="ag-muse-date-jump"><select data-dd-skip="true" aria-label="Calendar month" value={mo} onChange={ev=>chooseMonthYear(yr,Number(ev.target.value))}>{MONTHS.map((name,i)=><option key={name} value={i+1} disabled={!!min&&`${yr}-${String(i+1).padStart(2,"0")}`<min.slice(0,7)||!!max&&`${yr}-${String(i+1).padStart(2,"0")}`>max.slice(0,7)}>{name.slice(0,3)}</option>)}</select><select data-dd-skip="true" aria-label="Calendar year" value={yr} onChange={ev=>chooseMonthYear(Number(ev.target.value),mo)}>{Array.from({length:Math.max(1,yearEnd-yearStart+1)},(_,i)=>yearEnd-i).map(y=><option value={y} key={y}>{y}</option>)}</select></span>:<b>{MONTHS[mo-1]} {yr}</b>}<button type="button" aria-label="Next month" disabled={!!max&&month>=max.slice(0,7)} onClick={()=>shift(1)}><ChevronRight size={17}/></button></header><div className="ag-muse-date-week">{["Su","Mo","Tu","We","Th","Fr","Sa"].map(w=><span key={w}>{w}</span>)}</div><div className="ag-muse-date-grid">{cells.map(d=>{const v=iso(d);const outside=d.getMonth()!==mo-1;return <button key={v} type="button" aria-label={date(v)} aria-pressed={v===value} className={`${v===value?"ag-on":""} ${v===todayIso()?"ag-today":""} ${outside?"ag-outside":""}`} disabled={!!max&&v>max||!!min&&v<min} onClick={()=>select(v)}>{d.getDate()}</button>})}</div><footer><button type="button" onClick={()=>setOpen(false)}>Cancel</button>{allowClear&&<button type="button" aria-label="Clear date" onClick={()=>select("")}>Clear</button>}<button type="button" disabled={!!max&&todayIso()>max||!!min&&todayIso()<min} onClick={()=>select(todayIso())}>Today</button></footer>
 </div>,document.body)}</>;
}
