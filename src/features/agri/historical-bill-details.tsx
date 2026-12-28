import {useEffect,useState} from "react";
import {Pencil,Save,Lock,FileText} from "lucide-react";
import {historicalEditInput,historicalEditPlan,HIST_ITEM_FIELDS,type HistoricalItemField} from "./historical-bill-edit";
import {dueOf,linesOf,money,text,totalsOf,uid} from "./format";
import {hasInvoiceReturn} from "./invoice-return-status";
import type {Row} from "./types";
import type {ScreenProps} from "./shell";
import {Modal} from "./ui";
const labels:Record<HistoricalItemField,string>={batch:"Batch",lot:"Lot",mfg:"Manufacture date",expiry:"Expiry date",company:"Company",description:"Description"};
export function HistoricalBillDetails({row,api,notify,onClose}:Pick<ScreenProps,"api"|"notify">&{row:Row;onClose:()=>void}){
 const [draft,setDraft]=useState(()=>historicalEditInput(row,uid())),[error,setError]=useState(""),[pending,setPending]=useState(false);
 const lines=linesOf(row),locked=hasInvoiceReturn(row,api.store);
 useEffect(()=>{if(!pending)return;if(row.historicalLastEditId===draft.id){setPending(false);notify("Imported bill details updated. Amounts unchanged; audit recorded.");onClose();return;}const id=window.setTimeout(()=>{setPending(false);setError("Changes not saved. Reopen the bill and check its latest details.");},800);return()=>window.clearTimeout(id)},[pending,row.historicalLastEditId,draft.id,notify,onClose]);
 const save=()=>{const plan=historicalEditPlan(api.store,draft);if(plan.problem){setError(plan.problem);return;}setPending(true);api.update("sales-invoices",{...row,historicalEditRequest:draft},"Historical bill details edited");};
 return <Modal title={"Edit Sale Bill · "+text(row.no)} onClose={onClose} footer={<><button className="ag-btn ag-btn-outline" onClick={onClose} disabled={pending}>Cancel</button><button className="ag-btn ag-btn-primary" onClick={save} disabled={pending}><Save size={16}/> {pending?"Saving…":"Save changes"}</button></>}>
 <div className="ag-historical-edit" style={{display:"grid",gap:10}}>
  <div className="ag-muse-edit-banner" style={{margin:0}}><Pencil size={17}/><div><b>EDIT MODE · Bill details</b><small>Original imported amount, farmer, date and bill number stay unchanged.</small></div></div>
  <div className="ag-return-bill"><div><small><Lock size={12}/> Original bill</small><b>{money(totalsOf(row).total)}</b></div><div><small>Recorded paid</small><b>{money(row.paid)}</b></div><div><small>Return credit</small><b>{money(row.returnedAmount)}</b></div><div><small>Balance due</small><b>{money(dueOf(row))}</b></div></div>
  <div className="ag-return-grid"><label>Sales person<input value={draft.biller} onChange={e=>setDraft({...draft,biller:e.target.value})} maxLength={100}/></label><label>Bill time (IST)<input type="time" value={draft.time} onChange={e=>setDraft({...draft,time:e.target.value})}/></label></div>
  <label>Notes / remarks<textarea rows={2} maxLength={200} value={draft.notes} onChange={e=>setDraft({...draft,notes:e.target.value})}/></label>
  <section><h3 style={{display:"flex",alignItems:"center",gap:6}}><FileText size={17}/> Product details</h3>{locked&&<p className="ag-rq-warning">Linked return exists. Batch identity stays locked; notes and descriptions can be edited.</p>}
  {lines.map((line,i)=><details key={i} style={{border:"1px solid var(--muse-color-e0e7e4,#dfe7e4)",borderRadius:8,padding:8,marginBottom:6}}><summary style={{fontWeight:700,cursor:"pointer"}}>{line.product} · {line.qty} {line.unit||""} · {money(line.sourceAmount??line.qty*line.rate)}</summary><div className="ag-return-grid" style={{marginTop:8}}>{HIST_ITEM_FIELDS.map(k=><label key={k}>{labels[k]}<input type={k==="mfg"||k==="expiry"?"date":"text"} value={draft.items[i]?.[k]||""} disabled={locked&&k!=="description"} maxLength={150} onChange={e=>setDraft({...draft,items:draft.items.map((v,index)=>index===i?{...v,[k]:e.target.value}:v)})}/></label>)}</div></details>)}
  </section><label>Reason for correction *<textarea rows={2} value={draft.reason} onChange={e=>setDraft({...draft,reason:e.target.value})} maxLength={240} placeholder="Why are these details being changed?"/></label>
  {error&&<p className="ag-form-alert" role="alert">{error}</p>}
 </div></Modal>;
}
