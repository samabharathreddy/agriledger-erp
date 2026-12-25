import {useEffect,useMemo,useRef,useState} from "react";
import { Archive,Building2,CheckCircle2,ChevronLeft,ChevronRight,FileSpreadsheet,FolderOpen,Lock,Search,ShieldCheck,Upload,AlertTriangle } from "lucide-react";
import type {ScreenProps} from "./shell";
import { readArchive,writeArchive,removeArchive } from "./vyapar-archive-storage";
import { ARCHIVE_LABELS, archiveRoles, archiveSearch, partySummary, saleSummary, rupees, value,normalizeParty,archiveSheetKey,type ArchiveRole,type ArchiveFile,type ArchiveSheet,type ArchiveRow } from "./vyapar-archive-model";
import {money} from "./format";
import "./vyapar-archive.css";
type View="overview"|"parties"|"sales"|"items"|"transactions";
const moneyPaise=(n:number)=>money(rupees(n));
const number=(n:number)=>n.toLocaleString("en-IN");
const bytes=(n:number)=>(n/1024/1024).toFixed(2)+" MB";
export function VyaparArchive({notify,ui}:ScreenProps){
 const [archive,setArchive]=useState<ArchiveFile[]>([]);
 const [loading,setLoading]=useState(true);
 const [busy,setBusy]=useState<ArchiveRole|null>(null);
 const [errors,setErrors]=useState<Partial<Record<ArchiveRole,string>>>({});
 const [view,setView]=useState<View>("overview"),[firm,setFirm]=useState<"sri-sales"|"odcms-sales"|"all">("all"),[query,setQuery]=useState(""),[page,setPage]=useState(1),[size,setSize]=useState(25);
 const [details,setDetails]=useState<{source:ArchiveFile;sheet:ArchiveSheet;row:ArchiveRow}|null>(null);
 const alive=useRef(true);const workerRef=useRef<Worker|null>(null);
 useEffect(()=>{alive.current=true;readArchive().then(a=>{if(alive.current)setArchive(a)}).catch(()=>{if(alive.current)notify("Local archive storage unavailable.")}).finally(()=>{if(alive.current)setLoading(false)});return()=>{alive.current=false;workerRef.current?.terminate()}},[notify]);
 const byRole=useMemo(()=>new Map(archive.map(a=>[a.role,a])),[archive]);
 const parties=byRole.get("parties")?.sheets[0];
 const partyMetrics=useMemo(()=>parties?partySummary(parties):null,[parties]);
 const metrics=useMemo(()=>["sri-sales","odcms-sales"].flatMap(role=>{const file=byRole.get(role as ArchiveRole),sheet=file?.sheets.find(s=>s.name==="Sale Report");return file&&sheet?[{role:role as ArchiveRole,file,sheet,...saleSummary(sheet)}]:[]}),[byRole]);
 const aggregate=metrics.reduce((a,m)=>({count:a.count+m.invoice,amount:a.amount+m.amount,received:a.received+m.received,balance:a.balance+m.balance,blank:a.blank+m.blank,duplicates:a.duplicates+m.duplicates,cancelled:a.cancelled+m.cancelled}),{count:0,amount:0,received:0,balance:0,blank:0,duplicates:0,cancelled:0});
 const customerNames=useMemo(()=>new Set(metrics.flatMap(m=>m.sheet.rows.map(r=>normalizeParty(value(m.sheet,r,"Party Name"))).filter(Boolean))),[metrics]);
 const partyMatched=useMemo(()=>parties?parties.rows.filter(r=>customerNames.has(normalizeParty(value(parties,r,"Name")))).length:0,[parties,customerNames]);
 const sources=useMemo(()=>{
   if(view==="parties"){const f=byRole.get("parties");return f?[{source:f,sheet:f.sheets[0]}]:[]}
   if(view==="transactions"){const f=byRole.get("transactions");return f?[{source:f,sheet:f.sheets[0]}]:[]}
   if(view==="sales"||view==="items"){return metrics.filter(m=>firm==="all"||firm===m.role).flatMap(m=>{const s=m.file.sheets.find(s=>s.name===(view==="sales"?"Sale Report":"Item Details"));return s?[{source:m.file,sheet:s}]:[]})}
   return [];
 },[view,firm,byRole,metrics]);
 const results=useMemo(()=>sources.flatMap(({source,sheet})=>archiveSearch(sheet,query).map(row=>({source,sheet,row}))),[sources,query]);
 const pages=Math.max(1,Math.ceil(results.length/size)),activePage=Math.min(page,pages);
 const visible=results.slice((activePage-1)*size,activePage*size);
 const upload=(role:ArchiveRole,file?:File)=>{
   if(!file||busy)return;
   if(!/\.xlsx$/i.test(file.name)||file.size>100*1024*1024){notify("Choose a Vyapar .xlsx export under 100 MB.");return}
   setBusy(role);setErrors(e=>({...e,[role]:""}));
   const worker=new Worker(new URL("./vyapar-import-worker.ts",import.meta.url),{type:"module"});workerRef.current=worker;
   const done=()=>{worker.terminate();workerRef.current=null;if(alive.current)setBusy(null)};
   worker.onerror=()=>{if(alive.current)setErrors(e=>({...e,[role]:"Unable to process the workbook."}));done()};
   worker.onmessage=async(e:MessageEvent<{ok:boolean;error?:string;archive?:ArchiveFile}>)=>{
    try{
     if(!e.data.ok||!e.data.archive)throw Error(e.data.error||"Could not read the source.");
     const data=e.data.archive;
     if(archive.some(a=>a.role!==role&&a.hash===data.hash))throw Error("This exact workbook is already loaded under another source. Choose the correct firm.");
     // A swapped firm file would invalidate every aggregate. Refuse filenames
     // that explicitly name the other firm, and otherwise require selection.
     if(role==="sri-sales"&&/odcms/i.test(data.filename)||role==="odcms-sales"&&/venkateswara/i.test(data.filename))throw Error("The file name belongs to the other firm.");
     await writeArchive(data);
     if(alive.current){setArchive(a=>[...a.filter(x=>x.role!==role),data]);notify(`${ARCHIVE_LABELS[role]} saved locally · ${data.sheets.reduce((n,s)=>n+s.rows.length,0).toLocaleString("en-IN")} rows`)}
    }catch(err){if(alive.current)setErrors(e=>({...e,[role]:err instanceof Error?err.message:"Local save failed."}))}finally{done()}
   };worker.postMessage({file,role});
 };
 const inputRefs=useRef<Partial<Record<ArchiveRole,HTMLInputElement|null>>>({});
 const tableColumns=view==="parties"?["Name","Phone No.","Address","Receivable Balance","Payable Balance","Credit Limit"]:
  view==="sales"?["Date","Invoice No","Party Name","Total Amount","Received/Paid Amount","Balance Due","Payment Status"]:
  view==="items"?["Date","Invoice No./Txn No.","Party Name","Item Name","Batch No.","Quantity","UnitPrice","Tax Percent","Amount"]:
  ["Date","Reference No","Party Name","Type","Total","Payment Type","Paid","Received","Balance","Payment Status"];
 const keyFor=(x:{source:ArchiveFile;sheet:ArchiveSheet;row:ArchiveRow})=>archiveSheetKey(x.source.role,x.sheet.name)+":"+x.row.row;
 const changeView=(v:View)=>{setView(v);setPage(1);setQuery("");setDetails(null)};
 return <section className="ag-va">
  <header className="ag-va-head"><div className="ag-va-title"><span className="ag-va-logo"><Archive size={25}/></span><div><div className="ag-va-eyebrow">MIGRATION &amp; RECONCILIATION</div><h1>Vyapar Historical Archive</h1><p>Original source history, isolated from AgriLedger's current transactions.</p></div></div><span className="ag-va-private"><Lock size={14}/> Stored on this device only</span></header>
  <div className="ag-va-notice"><ShieldCheck size={20}/><div><b>Read-only accounting preview</b><span>Files are processed in your browser and saved in its local database. No data is sent to a server, and no historical record changes stock, receipts, invoice numbering or opening balances. Keep your original exports.</span></div></div>
  <section className="ag-va-sources" aria-label="Source workbooks">
   {archiveRoles.map(role=>{const file=byRole.get(role);return <article key={role} className={`ag-va-source ${file?"ag-va-loaded":""}`}><div className="ag-va-source-label"><FileSpreadsheet size={21}/><b>{ARCHIVE_LABELS[role]}</b>{file&&<CheckCircle2 size={16}/>}</div><small>{file?`${file.filename} · ${bytes(file.size)}`:"No workbook loaded"}</small><input hidden ref={el=>{inputRefs.current[role]=el}} type="file" accept=".xlsx" aria-label={`Import ${ARCHIVE_LABELS[role]}`} onChange={e=>{const f=e.target.files?.[0];e.currentTarget.value="";if(file&&f){ui.confirm({title:"Replace this local archive slot?",body:"Only this read-only preview slot is replaced. Original downloads and current AgriLedger records are unaffected.",action:"Replace source",onConfirm:()=>upload(role,f)})}else upload(role,f)}}/>
    <button type="button" className="ag-va-load" disabled={!!busy||loading} onClick={()=>inputRefs.current[role]?.click()}><Upload size={15}/>{busy===role?"Reading workbook…":file?"Replace workbook":"Load workbook"}</button>{file&&<small>{number(file.sheets.reduce((n,s)=>n+s.rows.length,0))} source rows · SHA-256 {file.hash.slice(0,12)}…</small>}{errors[role]&&<p role="alert" className="ag-va-error">{errors[role]}</p>}</article>})}
  </section>
  <div className="ag-va-kpis"><article className="ag-va-kpi blue"><small>PARTY MASTER</small><b>{number(partyMetrics?.count??0)}</b><span>{number(partyMatched)} matched to sales by name</span></article><article className="ag-va-kpi teal"><small>SALES RECORDS</small><b>{number(aggregate.count)}</b><span>{number(aggregate.cancelled)} cancelled records preserved</span></article><article className="ag-va-kpi violet"><small>REPORTED SALES TOTAL</small><b>{moneyPaise(aggregate.amount)}</b><span>Source report, not new revenue</span></article><article className="ag-va-kpi orange"><small>INVOICE OUTSTANDING</small><b>{moneyPaise(aggregate.balance)}</b><span>Party master receivable: {partyMetrics?moneyPaise(partyMetrics.receivable):"—"}</span></article></div>
  <nav className="ag-va-tabs" aria-label="Archive views">{([["overview","Reconciliation"],["parties","Party Master"],["sales","Sales Bills"],["items","Item Details"],["transactions","All Transactions"]] as [View,string][]).map(([v,l])=><button type="button" key={v} className={view===v?"ag-va-active":""} onClick={()=>changeView(v)}>{l}</button>)}</nav>
  {view==="overview"?<div className="ag-va-overview">
    <article><h2>Firm-wise source totals</h2>{metrics.length?metrics.map(m=><div className="ag-va-firm" key={m.role}><Building2 size={20}/><div><b>{ARCHIVE_LABELS[m.role]}</b><small>{number(m.invoice)} records · {number(m.cancelled)} cancelled · {number(m.blank)} missing invoice numbers</small></div><div><small>Sales total</small><b>{moneyPaise(m.amount)}</b></div><div><small>Received</small><b>{moneyPaise(m.received)}</b></div><div><small>Balance due</small><b>{moneyPaise(m.balance)}</b></div><span className={m.declared===m.amount?"ag-va-pass":"ag-va-warning"}>{m.declared===null?"No footer":m.declared===m.amount?"Total reconciled":"Check total"}</span></div>):<p>Load the two separate sales workbooks to see each firm's totals.</p>}</article>
    <article><h2><AlertTriangle size={18}/> Review before posting live data</h2><ul className="ag-va-review"><li><span>Invoice records without a number</span><b>{number(aggregate.blank)}</b></li><li><span>Repeated invoice numbers within a firm</span><b>{number(aggregate.duplicates)}</b></li><li><span>Parties missing a usable phone</span><b>{number(partyMetrics?.missingPhone??0)}</b></li><li><span>Party master includes suppliers / non-selling accounts</span><b>{number(Math.max(0,(partyMetrics?.count??0)-partyMatched))} not name-matched to sales</b></li><li><span>Difference: invoice dues minus all-party receivables</span><b>{partyMetrics?moneyPaise(aggregate.balance-partyMetrics.receivable):"—"}</b></li></ul><p>Source data is preserved as-is. Missing invoice numbers are not invented; names matched for preview are not proof of identity. Combined party balances and invoice balances have different coverage, so no balance or stock posting is performed.</p></article>
  </div>:<section className="ag-va-table-card"><div className="ag-va-tools"><label className="ag-va-search"><Search size={17}/><input aria-label="Search imported data" placeholder="Search name, invoice, phone, item…" value={query} onChange={e=>{setQuery(e.target.value);setPage(1)}}/></label>{(view==="sales"||view==="items")&&<select aria-label="Filter imported firm" value={firm} onChange={e=>{setFirm(e.target.value as typeof firm);setPage(1)}}><option value="all">Both firms</option><option value="sri-sales">Sri Venkateswara</option><option value="odcms-sales">ODCMS</option></select>}<span>{number(results.length)} records</span></div><div className="ag-va-scroll"><table><thead><tr><th>#</th>{(view==="sales"||view==="items")&&<th>Firm</th>}{tableColumns.map(c=><th key={c}>{c}</th>)}{view==="parties"&&<th>Sales match</th>}<th>View</th></tr></thead><tbody>{visible.map(x=><tr key={keyFor(x)} onClick={()=>setDetails(x)}><td>{x.row.row}</td>{(view==="sales"||view==="items")&&<td>{x.source.role==="sri-sales"?"Sri Venkateswara":"ODCMS"}</td>}{tableColumns.map(c=><td key={c}>{/amount|balance|total|limit|received|paid/i.test(c)&&value(x.sheet,x.row,c)!==""?value(x.sheet,x.row,c):value(x.sheet,x.row,c)||"—"}</td>)}{view==="parties"&&<td><span className={customerNames.has(normalizeParty(value(x.sheet,x.row,"Name")))?"ag-va-pass":"ag-va-neutral"}>{customerNames.has(normalizeParty(value(x.sheet,x.row,"Name")))?"Sales customer":"Review"}</span></td>}<td><button type="button" className="ag-va-link" onClick={e=>{e.stopPropagation();setDetails(x)}}>Details</button></td></tr>)}</tbody></table>{results.length===0&&<div className="ag-va-empty"><FolderOpen size={32}/><p>No matching records. Load a source workbook or clear the search.</p></div>}</div><footer><label>Rows <select aria-label="Rows per page" value={size} onChange={e=>{setSize(Number(e.target.value));setPage(1)}}>{[25,50,100].map(n=><option key={n}>{n}</option>)}</select></label><button disabled={activePage<=1} onClick={()=>setPage(p=>Math.max(1,p-1))}><ChevronLeft size={16}/></button><span>Page {activePage} of {pages}</span><button disabled={activePage>=pages} onClick={()=>setPage(p=>p+1)}><ChevronRight size={16}/></button></footer></section>}
  {details&&<div className="ag-modal-layer"><div className="ag-scrim" onClick={()=>setDetails(null)}/><section className="ag-modal ag-va-detail" role="dialog" aria-modal="true" aria-label="Imported source row"><header className="ag-modal-head"><h2>Source record · row {details.row.row}</h2><button className="ag-icon-btn" onClick={()=>setDetails(null)} aria-label="Close">×</button></header><div className="ag-modal-body"><p>{details.source.filename} · {details.sheet.name}</p><dl>{details.sheet.headers.map((h,i)=><div key={i}><dt>{h||`Column ${i+1}`}</dt><dd>{details.row.cells[i]||"—"}</dd></div>)}</dl></div></section></div>}
  <footer className="ag-va-footer">Historical archive is local to this browser. Clearing browser storage removes the preview, not your original Vyapar downloads. No live posting or multi-device synchronization is enabled.</footer>
 </section>;
}
