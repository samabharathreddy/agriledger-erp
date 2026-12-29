import {sharedStockActive} from "./shared-stock";
import {SharedStockOverview} from "./shared-stock-screen";
import {useEffect,useMemo,useState} from "react";
import {Search,Package,History} from "lucide-react";
import {historicalStockRows,historicalStockOpeningProblem,historicalStockAdjustmentProblem,historicalStockId,HISTORICAL_STOCK_OPENINGS,HISTORICAL_STOCK_MOVEMENTS,HISTORICAL_STOCK_ADJUSTMENT,type HistoricalStockBalance} from "./historical-stock";
import {boundedPage} from "./bulk-performance";
import {text,uid,num} from "./format";
import {Empty,Modal,Stats} from "./ui";
import type {ScreenProps} from "./shell";
import type {Row} from "./types";
const qty=(n:number|null)=>n===null?"Not entered":n.toLocaleString("en-IN",{maximumFractionDigits:6});
type Edit={row:HistoricalStockBalance;mode:"opening"|"adjust";value:string;reason:string};
export function HistoricalStockOverview(props:ScreenProps){return sharedStockActive(props.api.store)?<SharedStockOverview {...props}/>:<LegacyStockOverview {...props}/>;}
function LegacyStockOverview({api,notify,ui,go}:ScreenProps){
 const {store}=api;
 const inventory=useMemo(()=>historicalStockRows(store),[store]);
 const firms=useMemo(()=>[...new Set(inventory.map(r=>r.sourceFirm))],[inventory]);
 const [firm,setFirm]=useState("all"),[query,setQuery]=useState(""),[filter,setFilter]=useState("all"),[page,setPage]=useState(1),[edit,setEdit]=useState<Edit|null>(null),[pending,setPending]=useState<string|null>(null),[error,setError]=useState("");
 const selected=useMemo(()=>inventory.filter(r=>(firm==="all"||r.sourceFirm===firm)&&(filter==="all"||(filter==="pending"?r.opening===null:r.opening!==null))&&(!query.trim()||[r.product,r.batch,r.unit,r.sourceFirm].join(" ").toLowerCase().includes(query.trim().toLowerCase()))),[inventory,firm,filter,query]);
 const report=useMemo(()=>boundedPage(selected,page,50),[selected,page]);
 const showEdit=(row:HistoricalStockBalance,mode:Edit["mode"])=>{setError("");setEdit({row,mode,value:mode==="opening"?(row.opening===null?"":String(row.opening)):String(row.balance??""),reason:""});};
 const save=()=>{
  if(!edit||pending)return;
  if(!edit.value.trim()||!Number.isFinite(Number(edit.value))){setError("Enter the quantity.");return;}
  const id=uid(),key={id,firmId:edit.row.firmId,sourceFirm:edit.row.sourceFirm,product:edit.row.product,batch:edit.row.batch,unit:edit.row.unit,reason:edit.reason.trim()};
  const request=edit.mode==="opening"?{...key,openingQty:Number(edit.value),version:edit.row.openingVersion}:{...key,newBalance:Number(edit.value),expectedBalance:edit.row.balance!};
  const problem=edit.mode==="opening"?historicalStockOpeningProblem(store,request as Parameters<typeof historicalStockOpeningProblem>[1]):historicalStockAdjustmentProblem(store,request as Parameters<typeof historicalStockAdjustmentProblem>[1]);
  if(problem){setError(problem);return;}
  setPending(id);setError("");api.create(edit.mode==="opening"?HISTORICAL_STOCK_OPENINGS:HISTORICAL_STOCK_ADJUSTMENT,request as Row);
 };
 useEffect(()=>{
  if(!pending)return;
  const saved=(store[HISTORICAL_STOCK_OPENINGS]??[]).some(r=>r.lastOperationId===pending)||(store[HISTORICAL_STOCK_MOVEMENTS]??[]).some(r=>r.operationId===pending);
  if(saved){setPending(null);setEdit(null);notify("Working stock saved and audit history recorded.");return;}
  const timeout=window.setTimeout(()=>{setPending(null);setError("Stock was not saved. Please reopen the item and try again.");},1800);
  return ()=>window.clearTimeout(timeout);
 },[pending,store,notify]);
 const history=(r:HistoricalStockBalance)=>{
  const same=(v:Row)=>historicalStockId({firmId:text(v.firmId)||"main",sourceFirm:text(v.sourceFirm),product:text(v.product),batch:text(v.batch),unit:text(v.unit)})===r.key;
  const rows=[...(store[HISTORICAL_STOCK_OPENINGS]??[]),...(store[HISTORICAL_STOCK_MOVEMENTS]??[])].filter(same);
  const entries=rows.flatMap(v=>Array.isArray(v.history)?v.history:[]).sort((a,b)=>String(b.at??"").localeCompare(String(a.at??"")));
  ui.history({id:r.key,history:entries},r.product+" · "+r.sourceFirm);
 };
 const opened=inventory.filter(r=>r.opening!==null).length;
 return <>
  <header className="ag-page-head"><div><h1>Stock</h1><p>Track stock changes by firm, item and batch.</p></div><button className="ag-btn ag-btn-soft" onClick={()=>go("vyapar-archive")}>Import stock reports</button></header>
  <div className="ag-notice ag-notice-warn">Opening stock is not recorded. Enter the opening quantity to calculate available stock.</div>
  <Stats stats={[{label:"Imported item / batch combinations",value:String(inventory.length)},{label:"Opening entered",value:String(opened),tone:"good"},{label:"Opening not entered",value:String(inventory.length-opened),tone:"warn"},{label:"Stock movements",value:String(inventory.reduce((s,r)=>s+r.movementCount,0))}]}/>
  <section className="ag-card ag-table-card">
   <div className="ag-toolbar">
    <label className="ag-search"><Search size={16}/><input placeholder="Search product, batch or shop" aria-label="Search imported stock" value={query} onChange={e=>{setQuery(e.target.value);setPage(1);}}/></label>
    <select value={firm} aria-label="Source firm" onChange={e=>{setFirm(e.target.value);setPage(1);}}><option value="all">All source firms</option>{firms.map(f=><option key={f}>{f}</option>)}</select>
    <select aria-label="Stock opening" value={filter} onChange={e=>{setFilter(e.target.value);setPage(1);}}><option value="all">All items</option><option value="pending">Opening not entered</option><option value="known">Opening entered</option></select>
   </div>
   {!report.rows.length?<Empty title="No imported stock items">Import sales invoices with item details, or change the search.</Empty>:<div className="ag-table-scroll"><table className="ag-table"><thead><tr><th>Source firm</th><th>Product</th><th>Batch / unit</th><th className="ag-r">Opening stock</th><th className="ag-r">Net movement</th><th className="ag-r">Current working stock</th><th>Actions</th></tr></thead><tbody>
   {report.rows.map(r=><tr key={r.key}><td>{r.sourceFirm}</td><td><span className="ag-strong">{r.product}</span></td><td>{r.batch||"Not recorded"}<br/><small className="ag-dim">{r.unit||"Unit not recorded"}</small></td><td className="ag-r">{qty(r.opening)}</td><td className="ag-r">{r.delta>0?"+":""}{qty(r.delta)}</td><td className="ag-r ag-strong">{r.balance===null?<span className="ag-dim">Opening required</span>:qty(r.balance)}</td><td><div style={{display:"flex",gap:6,flexWrap:"wrap"}}><button type="button" className="ag-btn ag-btn-soft" onClick={()=>showEdit(r,"opening")}><Package size={14}/> {r.opening===null?"Enter opening":"Edit opening"}</button>{r.balance!==null&&<button type="button" className="ag-btn ag-btn-primary" onClick={()=>showEdit(r,"adjust")}>Adjust stock</button>}{r.movementCount>0||r.opening!==null?<button type="button" className="ag-btn ag-btn-soft" onClick={()=>history(r)}><History size={14}/> History</button>:null}</div></td></tr>)}
   </tbody></table></div>}
   <div className="ag-toolbar" style={{justifyContent:"space-between"}}><span>{selected.length.toLocaleString("en-IN")} items · Page {report.page} / {report.pages}</span><div style={{display:"flex",gap:8}}><button className="ag-btn ag-btn-soft" disabled={report.page<=1} onClick={()=>setPage(p=>Math.max(1,p-1))}>Previous</button><button className="ag-btn ag-btn-soft" disabled={report.page>=report.pages} onClick={()=>setPage(p=>p+1)}>Next</button></div></div>
  </section>
  {edit&&<Modal title={edit.mode==="opening"?"Enter test stock opening":"Adjust working stock"} onClose={()=>{if(!pending)setEdit(null);}} footer={<><button className="ag-btn ag-btn-soft" disabled={!!pending} onClick={()=>setEdit(null)}>Cancel</button><button className="ag-btn ag-btn-primary" disabled={!!pending} onClick={save}>{pending?"Saving…":"Save stock"}</button></>}>
   <div style={{display:"grid",gap:14}}>
    <div><strong>{edit.row.product}</strong><p>{edit.row.sourceFirm} · {edit.row.batch||"Batch not recorded"} · {edit.row.unit||"Unit not recorded"}</p></div>
    {edit.mode==="opening"?<div className="ag-notice ag-notice-warn">Enter the opening stock quantity before recorded movements. Net movement so far: {edit.row.delta>0?"+":""}{qty(edit.row.delta)}.</div>:<p>Current stock: <b>{qty(edit.row.balance)}</b>. Enter the new total on hand.</p>}
    <div className="ag-field"><label htmlFor="historic-stock-qty">{edit.mode==="opening"?"Opening quantity":"New stock quantity"} <span style={{color:"#dc2626"}}>*</span></label><input id="historic-stock-qty" className="ag-input" inputMode="decimal" type="number" min="0" step="any" value={edit.value} onChange={e=>{setEdit({...edit,value:e.target.value});setError("");}}/></div>
    {edit.mode==="opening"&&edit.value.trim()!==""&&Number.isFinite(Number(edit.value))&&<div>Projected current stock: <b>{qty(Number(edit.value)+edit.row.delta)}</b></div>}
    <div className="ag-field"><label htmlFor="historic-stock-reason">Reason <span style={{color:"#dc2626"}}>*</span></label><textarea id="historic-stock-reason" placeholder="e.g. Enter test opening quantity" maxLength={240} rows={3} value={edit.reason} onChange={e=>{setEdit({...edit,reason:e.target.value});setError("");}}/></div>
    {error&&<p className="ag-field-error" role="alert">{error}</p>}
   </div>
  </Modal>}
 </>;
}
