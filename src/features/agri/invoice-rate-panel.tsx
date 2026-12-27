import {useEffect,useState} from "react";
import {Pencil,Undo2,Check,LockKeyhole} from "lucide-react";
import {date,invoiceRateCorrections,linesOf,money,num,originalLinesOf,text,totalsOf,uid} from "./format";
import {collectionInvoiceItems} from "./payment-workspace";
import {rateCorrectionBlock,rateCorrectionQuote,verifiedRateLimit,type RateCorrectionRequest} from "./invoice-rate-correction";
import type {ScreenProps} from "./shell";
import type {Row} from "./types";
import "./invoice-rate-panel.css";

type Props=Pick<ScreenProps,"api"|"notify"|"ui">&{bill?:Row;onChanged:()=>void};
export function InvoiceRatePanel({api,notify,ui,bill,onChanged}:Props){
 const items=collectionInvoiceItems(bill),notes=bill?invoiceRateCorrections(bill):[],lastActive=notes.filter(n=>!n.reversedAt).at(-1);
 const issue=rateCorrectionBlock(api.store,bill);
 const [line,setLine]=useState<number|null>(null),[raw,setRaw]=useState(""),[reason,setReason]=useState(""),[reversing,setReversing]=useState(false),[pending,setPending]=useState("");
 const [snapshot,setSnapshot]=useState({rate:0,total:0,history:0});
 const closeEditor=()=>{setLine(null);setReversing(false);setReason("");setRaw("");};
 useEffect(()=>{
   if(!pending)return;
   const saved=(api.store["invoice-rate-corrections"]??[]).find(r=>r.id===pending);
   setPending("");
   if(saved){notify(saved.status==="Reversal"?"Correction reversed; invoice due restored.":"Rate correction posted; invoice due and farmer balance updated.");closeEditor();onChanged();}
   else notify("The correction was not posted. Reopen the invoice and review its current status.");
 },[pending,api.store]);
 if(!bill||!items.length)return <p>No original item-level details were recorded for this invoice.</p>;
 const startEdit=(i:number)=>{
   const l=linesOf(bill)[i];if(!l)return;
   setSnapshot({rate:l.rate,total:totalsOf(bill).total,history:notes.length});
   setLine(i);setReversing(false);setRaw(String(l.rate));setReason("");
 };
 const limit=line===null?null:verifiedRateLimit(api.store,bill,line);
 const request:RateCorrectionRequest|null=line===null?null:{id:"preview",firmId:text(bill.firmId)||"main",invoiceId:bill.id,lineIndex:line,revisedRate:raw.trim()===""?NaN:Number(raw),expectedRate:snapshot.rate,expectedTotal:snapshot.total,expectedHistory:snapshot.history,reason};
 const quote=request?rateCorrectionQuote(api.store,request):null;
 const submit=()=>{
   if(!request||!quote||quote.problem||pending)return;
   ui.confirm({title:"Post audited rate correction?",body:`Invoice ${text(bill.no)}: ${money(quote.before)} → ${money(quote.after)}. Difference ${money(quote.delta)}. The original item rates stay recorded; this is a correction note, not a receipt.`,action:"Post correction",onConfirm:()=>{const id=uid();setPending(id);api.create("invoice-rate-corrections",{...request,id});}});
 };
 const reverse=()=>{
   if(!lastActive||issue||!reason.trim()||reason.length>240||pending)return;
   ui.confirm({title:"Reverse the latest rate correction?",body:`Invoice ${text(bill.no)}: ${money(lastActive.revisedTotal)} → ${money(lastActive.priorTotal)}. The correction remains in history.`,action:"Reverse correction",danger:true,onConfirm:()=>{const id=uid();setPending(id);api.create("invoice-rate-corrections",{id,action:"reverse",firmId:text(bill.firmId)||"main",invoiceId:bill.id,correctionId:lastActive.id,expectedTotal:snapshot.total,expectedHistory:snapshot.history,reason});}});
 };
 return <div className="ag-rate-items">
  <div className="ag-cp-items-scroll"><table aria-label={`Recorded items for invoice ${text(bill.no)}`}><thead><tr><th>S.No</th><th>Product name</th><th>Batch / lot</th><th className="ag-r">Qty</th><th>Unit</th><th className="ag-r">Rate / unit</th><th className="ag-r">Item value</th><th>Correction</th></tr></thead><tbody>{items.map(v=>{
    const original=originalLinesOf(bill)[v.index-1],changed=original&&Math.abs(num(original.rate)-num(v.rate))>1e-7;
    const rowLimit=issue?null:verifiedRateLimit(api.store,bill,v.index-1);
    return <tr key={v.index}><td>{v.index}</td><td><b>{v.product}</b></td><td>{v.batch||"—"}</td><td className="ag-r">{v.quantity===null?"—":v.quantity.toLocaleString("en-IN")}</td><td>{v.unit||"—"}</td><td className="ag-r">{v.rate===null?"—":<b>{money(v.rate)}</b>}{changed&&<small>Original {money(original.rate)}</small>}</td><td className="ag-r">{v.amount===null?"—":money(v.amount)}</td><td><button type="button" className="ag-rate-edit" aria-label={`Correct rate for ${v.product}`} disabled={!!issue||!!rowLimit?.problem||!!pending} title={issue||rowLimit?.problem||"Record an audited rate correction"} onClick={()=>startEdit(v.index-1)}><Pencil size={13}/> Edit rate</button></td></tr>;
  })}</tbody></table></div>
  {issue&&<small className="ag-rate-locked"><LockKeyhole size={13}/>{issue}</small>}
  {request&&<section className="ag-rate-editor"><header><b><Pencil size={15}/> Item rate correction · {text(linesOf(bill)[line!]?.product)}</b><button type="button" className="ag-btn ag-btn-outline" onClick={closeEditor} disabled={!!pending}>Cancel</button></header>
   <div className="ag-rate-edit-fields"><label><span>Original rate</span><strong>{money(snapshot.rate)}</strong></label><label><span>Verified MRP limit</span><strong>{limit?.limit==null?"Not verified":money(limit.limit)}</strong></label><label><span>Corrected rate (₹)</span><input aria-label="Corrected item rate" inputMode="decimal" value={raw} onChange={e=>setRaw(e.target.value)} disabled={!!pending}/></label><label><span>Reason *</span><input aria-label="Rate correction reason" value={reason} maxLength={240} placeholder="Reason for corrected original price" onChange={e=>setReason(e.target.value)} disabled={!!pending}/></label></div>
   {!quote?.problem&&<div className="ag-rate-summary"><span>Previous invoice <b>{money(quote?.before)}</b></span><span>Revised invoice <b>{money(quote?.after)}</b></span><span>Difference <b>{money(quote?.delta)}</b></span></div>}
   {quote?.problem&&<p role="status" className="ag-rate-locked">{quote.problem}</p>}
   <footer><small>Only a genuine correction to today's original unpaid non-GST invoice. No stock movement or cash receipt is created.</small><button type="button" className="ag-btn ag-il-newentry" onClick={submit} disabled={!!pending||!!quote?.problem}><Check size={15}/> Post correction</button></footer></section>}
  {notes.length>0&&<div className="ag-rate-history"><header><b>Price correction history · original invoice preserved</b>{lastActive&&!issue&&!reversing&&<button type="button" className="ag-rate-edit" disabled={!!pending} onClick={()=>{setSnapshot({rate:0,total:totalsOf(bill).total,history:notes.length});setLine(null);setReason("");setReversing(true);}}><Undo2 size={14}/> Reverse latest</button>}</header>
   <div className="ag-cp-items-scroll"><table aria-label="Price correction history"><thead><tr><th>Correction</th><th>Date</th><th>Product</th><th>Original / revised</th><th>Bill difference</th><th>Reason / status</th></tr></thead><tbody>{notes.map(n=><tr key={n.id}><td><b>{n.id}</b></td><td>{date(n.date)}<small>{n.by}</small></td><td>{n.product}</td><td>{money(n.priorRate)} → {money(n.revisedRate)}</td><td>{money(n.delta)}</td><td>{n.reason}<small>{n.reversedAt?"Reversed: "+n.reversalReason:"Posted"}</small></td></tr>)}</tbody></table></div>
   {reversing&&<div className="ag-rate-reverse"><input value={reason} onChange={e=>setReason(e.target.value)} maxLength={240} aria-label="Correction reversal reason" placeholder="Reversal reason *"/><button type="button" className="ag-btn ag-btn-outline" onClick={closeEditor}>Cancel</button><button type="button" className="ag-btn ag-btn-primary" disabled={!reason.trim()||!!pending||!!issue} onClick={reverse}>Reverse correction</button></div>}
  </div>}
 </div>;
}
