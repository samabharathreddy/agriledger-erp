import { useEffect, useMemo, useState } from "react";
import { Ban } from "lucide-react";
import { recordedCropAllocation,returnedGoodsSaleableProblem,returnAvailability } from "./return-plan";
import { date, money, num, text } from "./format";
import { historicalCancelAmounts, historicalCancelInput, historicalCancellationOf, historicalCancellationPlan, HISTORICAL_CANCEL_MODES, type HistoricalCancelMode } from "./historical-cancel";
import type { ScreenProps } from "./shell";
import type { Row } from "./types";
import { Modal } from "./ui";

export function HistoricalCancelModal({row, api, notify, onClose}:Pick<ScreenProps,"api"|"notify">&{row:Row;onClose:()=>void}){
 const [draft,setDraft]=useState(()=>historicalCancelInput(row));
 const [saving,setSaving]=useState(false);
 const [error,setError]=useState("");
 const amounts=useMemo(()=>historicalCancelAmounts(api.store,row),[api.store,row]);
 const preview=useMemo(()=>historicalCancellationPlan(api.store,{...draft,reason:draft.reason||"Preview"}),[api.store,draft]);
 const hasSettled=(amounts.settled??0)>0.005;
 const cropPaid=recordedCropAllocation(api.store,row)>0;
 const restoredCredit=Math.min(num(amounts.settled),Math.max(0,num(row.sourceCreditApplied)-(amounts.prior??[]).reduce((n,r)=>n+num(r.sourceCreditRestored),0)));
 const cashRefundable=Math.max(0,num(amounts.settled)-restoredCredit);
 const stockCondition=returnedGoodsSaleableProblem(api.store,row,returnAvailability(api.store,row).filter(a=>a.remaining>0).map(a=>a.line),draft.date);
 const isRefund=hasSettled&&cashRefundable>.005&&draft.mode!=="No refund"&&draft.mode.endsWith(" refund");
 const modes=hasSettled?HISTORICAL_CANCEL_MODES.filter(mode=>mode!=="No refund"):HISTORICAL_CANCEL_MODES;
 const completed=historicalCancellationOf(row)?.id===draft.id;
 useEffect(()=>{if(completed&&saving){notify(`Invoice ${text(row.no)} cancelled in imported working copy.`);onClose();}},[completed,saving,notify,onClose,row.no]);
 useEffect(()=>{if(!saving||completed)return;const timeout=window.setTimeout(()=>{setSaving(false);setError("Cancellation was not saved. Reopen the invoice and verify its current balance.");},2500);return()=>window.clearTimeout(timeout);},[saving,completed]);
 const update=(patch:Partial<typeof draft>)=>{setDraft(v=>({...v,...patch}));setError("");};
 const post=()=>{
   const p=historicalCancellationPlan(api.store,draft);
   if(p.problem){setError(p.problem);return;}
   setSaving(true);setError("");
   api.update("sales-invoices",{...row,historicalCancelRequest:draft},"Historical bill cancelled");
 };
 return <Modal title={`Cancel invoice ${text(row.no)}`} onClose={saving?()=>{}:onClose}
   footer={<><button type="button" className="ag-btn ag-btn-outline" disabled={saving} onClick={onClose}>Keep invoice</button><button type="button" className="ag-btn ag-btn-primary" style={{background:"#b91c1c",borderColor:"#b91c1c"}} disabled={saving} onClick={post}><Ban size={16}/>{saving?"Saving cancellation…":"Cancel invoice"}</button></>}>
  <div style={{display:"grid",gap:12}}>
   <div style={{fontSize:13,color:"#596579"}}>{text(row.sourceFirm)||"Imported source"} · {text(row.customer)} · {date(row.date)}<br/><strong>Working-copy test only.</strong> Original Vyapar bill and payments are retained.</div>
   {amounts.problem?<p className="ag-form-error" role="alert">{amounts.problem}</p>:<div className="ag-muse-preview-cards">
    <div><small>REMAINING BILL</small><b>{money(amounts.net)}</b></div>
    <div><small>AMOUNT SETTLED</small><b>{money(amounts.settled)}</b></div>
    <div><small>BALANCE TO REMOVE</small><b>{money(amounts.due)}</b></div>
   </div>}
   <label style={{display:"grid",gap:5,fontWeight:700}}>Cancellation reason <span style={{color:"#b91c1c"}}>*</span>
     <textarea aria-label="Cancellation reason" maxLength={240} rows={2} value={draft.reason} onChange={e=>update({reason:e.target.value})} placeholder="Why is this bill being cancelled?" required disabled={saving}/>
   </label>
   {!amounts.problem&&<label style={{display:"grid",gap:6,fontWeight:700}}>{hasSettled?"Previously settled amount · "+money(amounts.settled):"Cancellation settlement · Credit (unpaid)"}
     <select aria-label="Refund or account credit" value={draft.mode} onChange={e=>update({mode:e.target.value as HistoricalCancelMode})} disabled={saving}>
       {modes.map(mode=><option key={mode} value={mode} disabled={!hasSettled&&mode!=="No refund"||(cropPaid||cashRefundable<=.005)&&mode.endsWith(" refund")}>{mode==="No refund"?"Credit cancellation (no amount received)":mode==="Adjust in ledger"?"Keep as credit · this firm":mode}</option>)}
     </select>{cropPaid&&<small>Crop value was adjusted, not cash received. Keep account credit or reverse the crop receipt before a cash refund.</small>}{restoredCredit>0&&<small>{money(restoredCredit)} was settled by this firm’s existing credit and will be restored as credit, not cash.</small>}
   </label>}
   {isRefund&&<label style={{display:"grid",gap:6,fontWeight:700}}>Test refund reference {draft.mode!=="Cash refund"?" *":""}
     <input aria-label="Test refund reference" maxLength={120} value={draft.refundReference||""} onChange={e=>update({refundReference:e.target.value})} placeholder="Refund reference" disabled={saving}/>
   </label>}
   <label style={{display:"flex",gap:8,alignItems:"start"}}><input type="checkbox" aria-label="Goods returned to stock" checked={draft.restock} onChange={e=>update({restock:e.target.checked})} disabled={saving||!!stockCondition}/><span><strong>Goods returned and fit for sale</strong><br/><small>Only remaining goods go back to working stock; earlier returns are excluded. Unverified openings stay pending. {stockCondition}</small></span></label>
   {!preview.problem&&<div className="ag-muse-preview-cards" role="status">
     {!hasSettled?<div><small>CREDIT DUE REMOVED</small><b>{money(amounts.due)}</b></div>:<>{num(preview.credit)>0&&<div><small>CREDIT TO THIS FIRM</small><b>{money(preview.credit)}</b></div>}{num(preview.refund)>0&&<div><small>REFUND RECORDED</small><b>{money(preview.refund)}</b></div>}</>}
     <div><small>NET FARMER ACCOUNT AFTER</small><b>{money(preview.balanceAfter)}</b></div>
     <div><small>REMAINING STOCK RETURN</small><b>{preview.stockQuantity||0}</b></div>
   </div>}
   {(error||preview.problem||amounts.problem)&&<div role="alert" style={{color:"#b91c1c",fontSize:13}}>{error||preview.problem||amounts.problem}</div>}
   <small>No money is actually sent in this test. The invoice number, original amounts and audit trail remain.</small>
  </div>
 </Modal>;
}
