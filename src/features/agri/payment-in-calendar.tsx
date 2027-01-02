import {useEffect,useRef,useState} from "react";
import {CalendarDays,ChevronLeft,ChevronRight,X} from "lucide-react";
import {date,todayIso} from "./format";
export function PaymentInCalendar({from,to,onRange,onClose}:{from:string;to:string;onRange:(f:string,t:string)=>void;onClose:()=>void}){
 const today=todayIso(),initial=to||from||today,root=useRef<HTMLDivElement>(null);
 const [month,setMonth]=useState(()=>new Date(Number(initial.slice(0,4)),Number(initial.slice(5,7))-1,1));
 const [draftStart,setDraftStart]=useState(""),[draftEnd,setDraftEnd]=useState("");
 const [picking,setPicking]=useState<"month"|"year"|null>(null);
 const [yearPage,setYearPage]=useState(month.getFullYear());
 const yr=month.getFullYear(),mo=month.getMonth(),monthNames=Array.from({length:12},(_,i)=>new Date(2000,i,1).toLocaleString("en-IN",{month:"short"}));
 const iso=(y:number,m:number,d:number)=>`${y}-${String(m+1).padStart(2,"0")}-${String(d).padStart(2,"0")}`;
 const maxMonth=today.slice(0,7),curMonth=iso(yr,mo,1).slice(0,7);
 useEffect(()=>{const outside=(e:PointerEvent)=>{if(root.current&&!root.current.contains(e.target as Node)&&!(e.target as Element)?.closest(".ag-pi-range-trigger"))onClose();};const key=(e:KeyboardEvent)=>{if(e.key==="Escape")onClose();};document.addEventListener("pointerdown",outside,true);document.addEventListener("keydown",key);return()=>{document.removeEventListener("pointerdown",outside,true);document.removeEventListener("keydown",key);};},[onClose]);
 const move=(n:number)=>{const next=new Date(yr,mo+n,1);if(iso(next.getFullYear(),next.getMonth(),1).slice(0,7)<=maxMonth)setMonth(next);setPicking(null);};
 const apply=(f:string,t:string)=>{onRange(f,t);onClose();};
 const preset=(n:number)=>{const t=new Date(Number(today.slice(0,4)),Number(today.slice(5,7))-n,1);apply(iso(t.getFullYear(),t.getMonth(),1),today);};
 const pick=(v:string)=>{if(!draftStart||draftEnd){setDraftStart(v);setDraftEnd("");}else{setDraftStart(v<draftStart?v:draftStart);setDraftEnd(v<draftStart?draftStart:v);}};
 const start=draftStart||from,end=draftStart?(draftEnd||draftStart):to;
 const blanks=new Date(yr,mo,1).getDay(),days=new Date(yr,mo+1,0).getDate(),cells=Array.from({length:Math.ceil((blanks+days)/7)*7},(_,i)=>i-blanks+1);
 return <div className="ag-pi-datepop" ref={root} role="dialog" aria-label="Payment date range">
 <header><CalendarDays size={15}/><b>Date range</b><button type="button" aria-label="Close calendar" onClick={onClose}><X size={15}/></button></header>
 <div className="ag-pi-datepresets"><button type="button" onClick={()=>apply("","")}>All dates</button><button type="button" onClick={()=>preset(1)}>This month</button><button type="button" onClick={()=>preset(3)}>Last 3 months</button></div>
 <div className="ag-pi-daterange-detail"><span>From <b>{start?date(start):"—"}</b></span><span>To <b>{end?date(end):"—"}</b></span></div>
 <div className="ag-pi-monthbar"><button type="button" aria-label="Previous month" onClick={()=>move(-1)}><ChevronLeft size={17}/></button><button type="button" className="ag-pi-monthpick" aria-expanded={picking==="month"} onClick={()=>setPicking(picking==="month"?null:"month")}>{monthNames[mo]}</button><button type="button" className="ag-pi-monthpick" aria-expanded={picking==="year"} onClick={()=>{setPicking(picking==="year"?null:"year");setYearPage(yr);}}>{yr}</button><button type="button" aria-label="Next month" disabled={curMonth>=maxMonth} onClick={()=>move(1)}><ChevronRight size={17}/></button></div>
 {picking==="month"?<div className="ag-pi-monthchoices">{monthNames.map((label,i)=><button key={i} type="button" disabled={iso(yr,i,1).slice(0,7)>maxMonth} aria-pressed={i===mo} onClick={()=>{setMonth(new Date(yr,i,1));setPicking(null);}}>{label}</button>)}</div>:picking==="year"?<><div className="ag-pi-yearbar"><button type="button" aria-label="Previous years" onClick={()=>setYearPage(y=>y-12)}><ChevronLeft size={15}/></button><b>{yearPage-11}–{yearPage}</b><button type="button" aria-label="Next years" disabled={yearPage>=Number(today.slice(0,4))} onClick={()=>setYearPage(y=>Math.min(y+12,Number(today.slice(0,4))))}><ChevronRight size={15}/></button></div><div className="ag-pi-monthchoices">{Array.from({length:12},(_,i)=>yearPage-11+i).map(y=><button key={y} type="button" disabled={y>Number(today.slice(0,4))} aria-pressed={y===yr} onClick={()=>{setMonth(new Date(y,y===Number(today.slice(0,4))?Math.min(mo,Number(today.slice(5,7))-1):mo,1));setPicking(null);}}>{y}</button>)}</div></>:<><div className="ag-pi-week">{["Su","Mo","Tu","We","Th","Fr","Sa"].map(d=><span key={d}>{d}</span>)}</div><div className="ag-pi-days">{cells.map((d,i)=>{if(d<1||d>days)return <span key={i}/>;const v=iso(yr,mo,d);return <button key={i} type="button" aria-label={date(v)} aria-pressed={v===start||v===end} data-inrange={!!start&&!!end&&v>=start&&v<=end} data-today={v===today} disabled={v>today} onClick={()=>pick(v)}>{d}</button>;})}</div></>}
 <footer><small>{draftStart&&!draftEnd?"Pick end date or apply one day":draftEnd?"Range selected":"Choose start and end dates"}</small><button type="button" onClick={()=>apply(today,today)}>Today</button><button type="button" className="ag-pi-dateapply" disabled={!start} onClick={()=>apply(start,end||start)}>Apply</button></footer>
 </div>;
}
