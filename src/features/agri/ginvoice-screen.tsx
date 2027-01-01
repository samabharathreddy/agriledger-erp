import {ImportedGInvoiceReview} from "./imported-ginvoice-review";
import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, BadgeCheck, CheckCircle2, ClipboardCheck, Clock3, Download, FileCheck, FileText, Info, Printer, ReceiptText, RefreshCw, Search, ShieldCheck, Truck, TriangleAlert } from "lucide-react";
import type { ReactNode } from "react";
import type { ScreenProps } from "./shell";
import type { Row } from "./types";
import { date, lineTax, lineTaxable, money, num, text , displayPartyName } from "./format";
import { buildDoc } from "./print";
import { eligibleGSales, findGLinked, G_MODULE, G_STATES, G_STATUS, G_SUPPLY_TYPES, gBuildReviewPayload, gLinkedSaleSummary, gReviewNumberProblem, gLookupSavedGstin, gHasReference, gIsArchived, gLines, gReferenceSyntax, gReviewIssues, gSourceChanged, gSourceProblem, gTaxBreakdown, makeGInvoice, resolveGSource } from "./ginvoice";
import "./ginvoice-quality.css";

type Props = ScreenProps & {openNew?:boolean;onOpened?:()=>void};
const toText = (v:unknown) => text(v).trim();
const statusLabel=(r:Row)=>gIsArchived(r)?"Locally archived":gHasReference(r)?r.status===G_STATUS.reference&&gReferenceSyntax(r)?"Reference recorded · unverified":"Legacy / incomplete reference":r.status===G_STATUS.review?"Review exported":"Draft";
const safeFilename=(value:unknown)=>toText(value).replace(/[^A-Za-z0-9_-]+/g,"-").slice(0,80)||"ginvoice";
function download(filename:string,value:unknown){
  const url=URL.createObjectURL(new Blob([JSON.stringify(value,null,2)],{type:"application/json"}));
  const a=document.createElement("a");a.href=url;a.download=filename;a.click();window.setTimeout(()=>URL.revokeObjectURL(url),1000);
}
function Block({title,subtitle,icon,children}:{title:string;subtitle?:string;icon?:ReactNode;children:ReactNode}){
  return <section className="ag-gi-card"><header>{icon&&<span className="ag-gi-icon">{icon}</span>}<div><h2>{title}</h2>{subtitle&&<p>{subtitle}</p>}</div></header>{children}</section>;
}
function Tag({record}: {record:Row}){return <span className={`ag-gi-tag ${gIsArchived(record)?"ag-gi-muted":gHasReference(record)?"ag-gi-ref":record.status===G_STATUS.review?"ag-gi-ready":"ag-gi-draft"}`}>{statusLabel(record)}</span>}
function MoneyCell({label,value}:{label:string;value:unknown}){return <div><span>{label}</span><strong>{money(value)}</strong></div>}

export function GInvoiceScreen(props:Props){return props.api.bulkTest?<ImportedGInvoiceReview {...props}/>:<NativeGInvoiceScreen {...props}/>;}
function NativeGInvoiceScreen({api,go,notify,ui,prefill,openNew,onOpened}:Props){
  const savedRows=api.store[G_MODULE]??[];
  const sourceRows=api.store["sales-invoices"]??[];
  const sales=useMemo(()=>eligibleGSales(api.store),[api.store]);
  const [draft,setDraft]=useState<Row|null>(null);
  const [query,setQuery]=useState("");
  const [saleQuery,setSaleQuery]=useState("");
  const [filter,setFilter]=useState("All");
  const [picker,setPicker]=useState(false);
  const [message,setMessage]=useState("");
  const [lookupNotices,setLookupNotices]=useState<Record<string,{kind:string;message:string}>>({});
  const [dirty,setDirty]=useState(false);
  const [pending,setPending]=useState(false);
  const working=useRef(false);
  const selected=useRef(false);
  // A fresh routed visit only; never create a record on menu-click.
  useEffect(()=>{
    if(selected.current)return;
    if(openNew||prefill?.sourceInvoiceId||prefill?.invoiceNo||prefill?.gRecordId){
      selected.current=true;
      const exact=prefill?.gRecordId?savedRows.find(row=>row.id===prefill.gRecordId):undefined;
      if(exact){openRecord(exact);onOpened?.();return;}
      if(prefill?.gRecordId){setMessage("The requested local review is no longer available.");onOpened?.();return;}
      const source=resolveGSource(api.store,prefill);
      if(source&&!gSourceProblem(source))openSource(source);
      else {setPicker(true);setMessage(source?gSourceProblem(source):"The original sales invoice could not be uniquely identified. Select it explicitly.");}
      onOpened?.();
    }
  // The shell remounts custom screens on every routed visit.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  },[openNew,prefill]);

  const source=draft?resolveGSource(api.store,draft):undefined;
  const saved=draft?savedRows.find(r=>r.id===draft.id):undefined;
  const locked=saved?.status===G_STATUS.reference&&gReferenceSyntax(saved);
  const archived=gIsArchived(saved||draft||undefined);
  const sourceError=draft?gSourceProblem(source):"";
  const stale=!!draft&&gSourceChanged(source,draft);
  const issues=useMemo(()=>draft?gReviewIssues(draft,source,api.store):[],[draft,source,api.store]);
  const linkedSale=draft?gLinkedSaleSummary(api.store,draft):null;
  const breakdown=draft?gTaxBreakdown(draft):null;
  const sourceLinked=source?findGLinked(api.store,source):[];
  const legacyReference=!!saved&&gHasReference(saved)&&!locked;
  useEffect(()=>{
    if(pending&&draft&&savedRows.some(r=>r.id===draft.id)){working.current=false;setPending(false);}
  },[pending,draft,savedRows]);

  function openRecord(record:Row){
    setLookupNotices({});setDraft({...record,lines:gLines(record).map(l=>({...l}))});setDirty(false);setPicker(false);setPending(false);working.current=false;setMessage("");
  }
  function openSource(row:Row){
    const problem=gSourceProblem(row);
    if(problem){setMessage(problem);notify(problem);return;}
    const linked=findGLinked(api.store,row);
    if(linked.length){openRecord(linked[0]);if(linked.length>1)setMessage("Multiple older reviews link to this source. No additional record was created. Review their history.");return;}
    setLookupNotices({});setDraft(makeGInvoice(api.store,row));setDirty(false);setPicker(false);setPending(false);working.current=false;setMessage("");
  }
  function leaveForm(){
    const close=()=>{setDraft(null);setDirty(false);setPicker(false);setPending(false);working.current=false;setMessage("");};
    if(dirty)ui.confirm({title:"Discard unsaved review changes?",body:"Only the unsaved document review will be discarded. The original sale and saved G-Invoice stay unchanged.",action:"Discard changes",onConfirm:close});else close();
  }
  function returnToSales(){
    const navigate=()=>go("sales-invoices",false,prefill?.invoiceGridReturn?{invoiceGridRestore:prefill.invoiceGridReturn}:undefined);
    if(dirty)ui.confirm({title:"Back to Sales Invoices?",body:"Unsaved review changes will be discarded. The original sale remains unchanged.",action:"Go back",onConfirm:navigate});else navigate();
  }
  function patch(key:string,value:unknown){
    setDraft(prev=>prev?{...prev,[key]:value}:prev);setDirty(true);setMessage("");
  }
  function lookupGstin(side:"seller"|"buyer",value:string,force=false){
    const normalized=value.toUpperCase().replace(/\s/g,"").slice(0,15);
    if(!force&&normalized.length<15){patch(side+"Gstin",normalized);setLookupNotices(prev=>({...prev,[side]:{kind:"",message:""}}));return;}
    const result=gLookupSavedGstin(api.store,normalized,side,source);
    setDraft(prev=>prev?{...prev,[side+"Gstin"]:normalized,...result.fields}:prev);setDirty(true);
    setLookupNotices(prev=>({...prev,[side]:{kind:result.kind,message:result.message}}));
    if(force)notify(result.kind==="matched"?"Saved GSTIN profile loaded. Review the registered details.":result.message);
  }
  function patchLine(index:number,key:"hsn"|"uqc",value:string){
    setDraft(prev=>prev?{...prev,lines:gLines(prev).map((l,i)=>i===index?{...l,[key]:value.toUpperCase()}:l)}:prev);setDirty(true);
  }
  function refreshSource(){
    if(!source||!draft||locked||archived||gSourceProblem(source))return;
    ui.confirm({title:"Refresh the draft from original sale?",body:"This reloads the source invoice's exact items and totals. It does not update stock, receipts, or customer balances.",action:"Refresh draft",onConfirm:()=>{setDraft(makeGInvoice(api.store,source,draft));setDirty(true);setMessage("Draft refreshed. Save to keep these changes.");}});
  }
  function saveRecord(record:Row,reference=false){
    if(working.current||pending)return;
    if(!source||sourceError||archived||locked){notify(sourceError||"This saved reference is locked. No sale was changed.");return;}
    if(stale){setMessage("Refresh from the original sale before saving this review.");notify("Review not saved. Refresh from the original sale.");return;}
    const refProblem=gReviewNumberProblem(api.store,record);if(refProblem){setMessage(refProblem);notify(refProblem);return;}
    const duplicate=findGLinked(api.store,source).find(row=>row.id!==record.id);
    if(!saved&&duplicate){openRecord(duplicate);notify("Existing G-Invoice opened. A duplicate was not created.");return;}
    if(reference&&!gReferenceSyntax(record)){setMessage("Enter the externally issued 64-character IRN, numeric acknowledgement number and valid acknowledgement date.");return;}
    if(!reference&&!legacyReference&&(record.irn||record.ackNo||record.ackDate)){setMessage("Use Record external reference to store the external IRN/Ack, or clear those fields before saving the local draft.");return;}
    working.current=true;
    const row={...record,no:toText(record.no), sourceInvoiceId:source.id, verifiedOnPortal:false, status:reference?G_STATUS.reference:record.status===G_STATUS.review?G_STATUS.review:G_STATUS.draft,
      // Ordinary saves must not accidentally turn incomplete typed values into an official reference.
      ...(!reference?{irn:"",ackNo:"",ackDate:"",...(legacyReference?{legacyPortalFields:{irn:saved?.irn,ackNo:saved?.ackNo,ackDate:saved?.ackDate,previousStatus:saved?.status}}:{})}:{irn:toText(record.irn).toUpperCase(),ackNo:toText(record.ackNo),ackDate:toText(record.ackDate)})};
    if(saved){api.update(G_MODULE,row,reference?"External reference entered by user (not portal-verified)":"Local G-Invoice review saved");working.current=false;}
    else {setPending(true);api.create(G_MODULE,row);}
    setDraft(row);setDirty(false);setMessage(reference?"External reference saved locally. It has not been verified with IRP.":"Review saved without changing the original sale.");notify(reference?"Reference saved locally (unverified)":"G-Invoice draft saved");
  }
  function printReview(){
    if(!draft)return;
    const reference=!!saved&&saved.status===G_STATUS.reference&&gReferenceSyntax(saved);
    const printable={...draft,status:archived||source?.status==="Cancelled"?"Cancelled":reference?G_STATUS.reference:G_STATUS.draft, notes:[sourceError||"",text(draft.notes)].filter(Boolean).join(" "),
      ...(!reference?{irn:"",ackNo:"",ackDate:"",...(legacyReference?{legacyPortalFields:{irn:saved?.irn,ackNo:saved?.ackNo,ackDate:saved?.ackDate,previousStatus:saved?.status}}:{})}:{})};
    const doc=buildDoc(G_MODULE,printable,api.store);
    if(doc)ui.print(doc);
  }
  function exportReview(){
    if(!draft||sourceError||archived)return;
    download(`G-Invoice-${safeFilename(draft.invoiceNo)}-REVIEW.json`,{document:"AgriLedger local G-Invoice review",notSubmitted:true,notPortalVerified:true,
      internalReference:draft.no,sourceInvoiceNo:draft.invoiceNo,sourceInvoiceId:draft.sourceInvoiceId,
      date:draft.date,supplyType:draft.supplyType,seller:{name:draft.sellerName,gstin:draft.sellerGstin,address:draft.sellerAddress,city:draft.sellerCity,pin:draft.sellerPin,stateCode:draft.sellerStateCode},
      buyer:{name:draft.buyerName,gstin:draft.buyerGstin,address:draft.buyerAddress,city:draft.buyerCity,pin:draft.buyerPin,stateCode:draft.buyerStateCode,placeOfSupplyCode:draft.placeOfSupplyCode},
      items:gLines(draft),totals:gTaxBreakdown(draft),transport:{transporter:draft.transporter,transporterId:draft.transporterId,vehicle:draft.vehicleNo,distanceKm:draft.distanceKm,ewayBillNo:draft.ewayBillNo,ewayDate:draft.ewayDate},requiredReview:issues});
    if(!locked){setDraft(p=>p?{...p,status:G_STATUS.review}:p);setDirty(true);}
    notify("Local review JSON downloaded. No data submitted to IRP.");
  }
  function exportIRP(){
    if(!draft||locked||archived)return;
    const result=gBuildReviewPayload(draft,source,api.store);
    if(!result.payload){const warning=result.issues[0]?.message||"Complete required review checks first.";setMessage(warning);notify(warning);return;}
    download(`G-Invoice-${safeFilename(draft.invoiceNo)}-IRP-DRAFT.json`,result.payload);
    setDraft(p=>p?{...p,status:G_STATUS.review}:p);setDirty(true);
    notify("B2B draft JSON downloaded for manual IRP validation. Not submitted.");
  }
  function restoreArchive(){
    if(!saved||saved.status!==G_STATUS.archive||gHasReference(saved)||sourceError||stale)return;
    ui.confirm({title:"Reopen this local review?",body:"This restores the same internal review. There will be no new sale or duplicate document.",action:"Reopen draft",onConfirm:()=>{const row={...saved,status:G_STATUS.draft};api.update(G_MODULE,row,"Local review reopened");openRecord(row);notify("Local review reopened");}});
  }
  function archive(){
    if(!saved||locked||archived)return;
    ui.confirm({title:"Archive this local G-Invoice review?",body:"The source sale, stock and balances remain unchanged. This does not cancel an IRN or any GST portal record.",action:"Archive local review",onConfirm:()=>{const row={...saved,status:G_STATUS.archive};api.update(G_MODULE,row,"Local review archived — no portal cancellation");openRecord(row);notify("Local review archived");}});
  }
  const records=savedRows.filter(r=>{
    const hay=[r.no,r.invoiceNo,r.customer,r.buyerGstin,r.irn].map(text).join(" ").toLowerCase();
    return hay.includes(query.trim().toLowerCase())&&(filter==="All"||(filter==="Drafts"&&!gIsArchived(r)&&!gHasReference(r))||(filter==="References"&&!gIsArchived(r)&&gHasReference(r))||(filter==="Archived"&&gIsArchived(r)));
  });
  const pickRows=sales.filter(r=>[r.no,r.customer,r.billTo,r.date].map(text).join(" ").toLowerCase().includes(saleQuery.trim().toLowerCase()));
  const disabled=locked||archived;
  const field=(key:string,label:string,opts:{placeholder?:string;kind?:string;required?:boolean;large?:boolean}={})=><label className={opts.large?"ag-gi-wide":""} key={key}><span>{label}{opts.required&&<em> *</em>}</span><input type={opts.kind||"text"} value={text(draft?.[key])} placeholder={opts.placeholder||""} disabled={disabled} onChange={e=>patch(key,key.endsWith("Gstin")||key==="vehicleNo"||key==="transporterId"?e.target.value.toUpperCase():e.target.value)} /></label>;
  const stateField=(key:string,label:string)=><label key={key}><span>{label} <em>*</em></span><select aria-label={label} value={text(draft?.[key])} disabled={disabled} onChange={e=>patch(key,e.target.value)}><option value="">Select state</option>{G_STATES.map(([code,name])=><option value={code} key={code}>{code} · {name}</option>)}</select></label>;
  const sideForm=(side:"seller"|"buyer")=><div className="ag-gi-fields">
    <label className="ag-gi-wide"><span>GSTIN <em>*</em></span><div className="ag-gi-gstin-control"><input aria-label={side==="seller"?"Seller GSTIN":"Buyer GSTIN"} maxLength={15} value={text(draft?.[side+"Gstin"])} placeholder="Enter 15-character GSTIN" disabled={disabled} onChange={e=>lookupGstin(side,e.target.value)}/><button type="button" className="ag-gi-btn ag-gi-outline" disabled={disabled||text(draft?.[side+"Gstin"]).length!==15} onClick={()=>lookupGstin(side,text(draft?.[side+"Gstin"]),true)}><Search size={15}/> Find details</button></div></label>
    <p className={`ag-gi-gstin-notice ag-gi-wide ${lookupNotices[side]?.kind==="matched"?"ag-gi-gstin-matched":lookupNotices[side]?.message?"ag-gi-gstin-warning":""}`} aria-live="polite">{lookupNotices[side]?.message||"Saved GSTIN details auto-fill. New GSTINs require GST portal lookup."} <a href="https://einvoice6.gst.gov.in/content/kb/tools/" target="_blank" rel="noreferrer">Official lookup guide</a></p>
    {field(side+"Name","Legal name",{required:true,large:true})}
    {field(side+"Address","Registered address",{required:true,large:true})}
    {field(side+"City","City / locality",{required:true})}
    {field(side+"Pin","PIN code",{placeholder:"6 digits",required:true})}
    {stateField(side+"StateCode","State code")}
  </div>;
  return <div className="ag-gi">
    <header className="ag-gi-pagehead"><div className="ag-gi-pagehead-main"><span className="ag-gi-heading-icon"><FileCheck size={27}/></span><div><small>SALES / G-INVOICE</small><h1>G-Invoice workspace</h1><p>Document review, GST details and external reference tracking</p></div></div><button type="button" className="ag-gi-btn ag-gi-outline" onClick={returnToSales}><ArrowLeft size={17}/> Sales invoices</button></header>
    <div className="ag-gi-safety"><ShieldCheck size={20}/><div><b>Review-only workflow. No new sale is posted.</b><span>Stock, receipts and customer balances remain unchanged. The app does not generate, verify or submit IRNs.</span></div></div>
    {message&&<div role="status" className="ag-gi-notice"><Info size={18}/>{message}</div>}
    {!draft?<><div className="ag-gi-statrow">
      <div><span className="ag-gi-stat-icon"><FileText size={20}/></span><span><small>Saved reviews</small><b>{savedRows.length}</b></span></div>
      <div><span className="ag-gi-stat-icon ag-gi-gold"><Clock3 size={20}/></span><span><small>Awaiting review</small><b>{savedRows.filter(r=>!gHasReference(r)&&!gIsArchived(r)).length}</b></span></div>
      <div><span className="ag-gi-stat-icon ag-gi-green"><ClipboardCheck size={20}/></span><span><small>Reference recorded</small><b>{savedRows.filter(r=>!gIsArchived(r)&&r.status===G_STATUS.reference&&gReferenceSyntax(r)).length}</b><small>Not portal-verified</small></span></div>
    </div>
    <Block title="Saved reviews" subtitle="Open one record by its original sale number." icon={<ReceiptText size={21}/>}>
      <div className="ag-gi-listtools"><label className="ag-gi-search"><Search size={17}/><input value={query} onChange={e=>setQuery(e.target.value)} placeholder="Search invoice, buyer, GSTIN or review"/></label><button type="button" className="ag-gi-btn ag-gi-primary" onClick={()=>{setPicker(!picker);setSaleQuery("")}}><FileText size={17}/> Choose sale invoice</button></div>
      <nav className="ag-gi-tabs" aria-label="Review status">{["All","Drafts","References","Archived"].map(t=><button key={t} type="button" aria-pressed={t===filter} onClick={()=>setFilter(t)}>{t}</button>)}</nav>
      {picker&&<div className="ag-gi-picker"><h3>Link to an existing GST sale</h3><label className="ag-gi-search"><Search size={16}/><input autoFocus value={saleQuery} onChange={e=>setSaleQuery(e.target.value)} placeholder="Invoice number, date or customer"/></label><div className="ag-gi-pickrows">{pickRows.slice(0,50).map(r=><button type="button" key={r.id} onClick={()=>openSource(r)}><span><b>{text(r.no)}</b><small>{displayPartyName(r.customer)} · {date(r.date)}</small></span><span><b>{money(gTaxBreakdown(r).total)}</b><small>{findGLinked(api.store,r).length?"Open existing":"New review"}</small></span></button>)}{!pickRows.length&&<p>No matching active GST invoice.</p>}</div></div>}
      {records.length?<div className="ag-gi-tablewrap"><table><thead><tr><th>Review no.</th><th>Sale invoice</th><th>Buyer</th><th>Bill date</th><th>Original value</th><th>Returns</th><th>Net sale</th><th>Due now</th><th>Status</th><th>Action</th></tr></thead><tbody>{records.map(r=>{const live=gLinkedSaleSummary(api.store,r);return <tr key={r.id}><td><b>{text(r.no)}</b></td><td>{text(r.invoiceNo)}</td><td>{text(r.buyerName||r.customer)}<small>{text(r.buyerGstin)||"GSTIN not entered"}</small></td><td>{date(r.date)}</td><td><b>{money(gTaxBreakdown(r).total)}</b></td><td>{live?<><b>{money(live.returned)}</b><small>{live.returns.length} credit note{live.returns.length===1?"":"s"}</small></>:"—"}</td><td>{live?money(live.net):"—"}</td><td>{live?money(live.due):"—"}</td><td><Tag record={r}/></td><td><button type="button" className="ag-gi-btn ag-gi-outline ag-gi-small" onClick={()=>openRecord(r)}>Open</button></td></tr>})}</tbody></table></div>:<div className="ag-gi-empty"><FileCheck size={37}/><b>No saved reviews found</b><p>Choose a saved GST sales invoice to start a review.</p></div>}
    </Block></>:<>
      <div className="ag-gi-detailhead"><button className="ag-gi-btn ag-gi-outline" type="button" onClick={leaveForm}><ArrowLeft size={16}/> Reviews</button><div><b>{text(draft.invoiceNo)||"Original invoice"}</b><small>Internal ref. {text(draft.no)} · {date(draft.date)} · {text(draft.customer)}</small></div><Tag record={saved||draft}/><span className="ag-gi-grow"/><button className="ag-gi-btn ag-gi-outline" type="button" onClick={printReview}><Printer size={17}/> Preview / print</button></div>
      {(sourceError||stale||legacyReference||sourceLinked.length>1)&&<div className="ag-gi-notice ag-gi-warning"><TriangleAlert size={19}/><div>{sourceError||""}{stale&&<p>Saved source amounts or identity differ from the current sale. No amounts are silently changed.</p>}{legacyReference&&<p>This older record has an incomplete or legacy IRN. It is not a verified tax document. Enter only a real externally-issued reference.</p>}{sourceLinked.length>1&&<p>More than one older review links to this sale; no new one will be created.</p>}</div>{stale&&!disabled&&!sourceError&&<button type="button" className="ag-gi-btn ag-gi-outline" onClick={refreshSource}><RefreshCw size={15}/> Refresh source</button>}</div>}
      <div className="ag-gi-source-strip"><div><small>SOURCE SALE</small><strong>{text(draft.invoiceNo)}</strong><span>{text(draft.customer)}</span></div><div><small>ORIGINAL TOTAL</small><strong>{money(breakdown?.total)}</strong><span>{gLines(draft).length} item rows</span></div><div><small>RECEIVED AT SNAPSHOT</small><strong>{money(draft.paid)}</strong><span>Read-only</span></div><div><small>ORIGINAL BALANCE</small><strong>{money(Math.max(0,num(breakdown?.total)-num(draft.paid)-num(draft.returnedAmount)))}</strong><span>Read-only</span></div></div>
      <div className="ag-gi-twocol">
        <Block title="Seller / supplier" subtitle="From shop profile. Review the legal address." icon={<BadgeCheck size={20}/>}>{sideForm("seller")}</Block>
        <Block title="Buyer / recipient" subtitle="From original sale and customer master." icon={<BadgeCheck size={20}/>}>{sideForm("buyer")}</Block>
      </div>
      <Block title="Invoice identity" subtitle="Internal references can be customized; the original tax document number is preserved." icon={<ReceiptText size={20}/>}><div className="ag-gi-fields"><label><span>Original invoice number (locked)</span><input readOnly value={text(draft.invoiceNo)}/></label>{field("no","Internal G-Invoice review reference",{required:true})}</div></Block>
      {linkedSale&&<Block title="Linked sale & returns" subtitle="Live sale balances are separate from this saved GST review snapshot." icon={<ReceiptText size={20}/>}><div className="ag-gi-live-summary"><MoneyCell label="Original sale" value={linkedSale.original}/><MoneyCell label="Posted return amount" value={linkedSale.returned}/><MoneyCell label="Net sale value" value={linkedSale.net}/><MoneyCell label="Current invoice due" value={linkedSale.due}/></div>{linkedSale.needsReconciliation&&<p className="ag-gi-notice ag-gi-warning">Linked credit notes differ from the posted sale return balance. Review historical settlement before changing GST records.</p>}{linkedSale.returns.length>0&&<div className="ag-gi-tablewrap"><table><thead><tr><th>Credit note</th><th>Date</th><th>Reason</th><th>Amount</th><th>Status</th></tr></thead><tbody>{linkedSale.returns.map(r=><tr key={r.id}><td><b>{text(r.no)}</b></td><td>{date(r.date)}</td><td>{text(r.reason)||"—"}</td><td>{money(gTaxBreakdown(r).total)}</td><td>{text(r.status)}</td></tr>)}</tbody></table></div>}<div className="ag-gi-live-buttons"><button type="button" className="ag-gi-btn ag-gi-outline" onClick={()=>{const next=()=>go("sales-invoices",false,{query:text(linkedSale.source.no)});if(dirty)ui.confirm({title:"Discard unsaved review changes?",body:"The original sale remains unchanged.",action:"Open sale",onConfirm:next});else next();}}>Find original sale</button>{linkedSale.returns.length>0&&<button type="button" className="ag-gi-btn ag-gi-outline" onClick={()=>{const next=()=>go("sales-returns",false,{returnInvoiceQuery:text(linkedSale.source.no)});if(dirty)ui.confirm({title:"Discard unsaved review changes?",body:"The original sale and credit notes remain unchanged.",action:"Open returns",onConfirm:next});else next();}}>View linked returns</button>}</div></Block>}
      <Block title="Supply details" subtitle="Review jurisdiction. The source sale itself remains unchanged." icon={<FileText size={20}/>}>
        <div className="ag-gi-fields ag-gi-supplyfields"><label><span>Supply type <em>*</em></span><select aria-label="Supply type" value={text(draft.supplyType)} disabled={disabled} onChange={e=>patch("supplyType",e.target.value)}>{G_SUPPLY_TYPES.map(v=><option key={v}>{v}</option>)}</select></label>{stateField("placeOfSupplyCode","Place of supply") }<label><span>Original supply location</span><input readOnly value={text(draft.placeOfSupply)||"Not entered"} /></label><label className="ag-gi-reverse"><input type="checkbox" checked={draft.reverseCharge===true} disabled={disabled} onChange={e=>patch("reverseCharge",e.target.checked)}/> Reverse charge (review)</label></div>
      </Block>
      <Block title="Original invoice items" subtitle="Item quantities, rates, taxes and batch details are locked to the sale. Review only HSN and UQC." icon={<ClipboardCheck size={20}/>}>
        <div className="ag-gi-tablewrap"><table className="ag-gi-items"><thead><tr><th>#</th><th>Product / batch</th><th>HSN</th><th>UQC</th><th>Qty</th><th>Rate</th><th>GST</th><th>Tax amount</th><th>Line value</th></tr></thead><tbody>{gLines(draft).map((line,i)=><tr key={i}><td>{i+1}</td><td><b>{line.product}</b><small>{line.batch||"No batch"}{line.expiry?" · Exp. "+date(line.expiry):""}</small></td><td><input aria-label={`HSN of ${line.product}`} value={line.hsn||""} disabled={disabled} onChange={e=>patchLine(i,"hsn",e.target.value)} maxLength={8} /></td><td><input aria-label={`UQC of ${line.product}`} value={line.uqc||""} disabled={disabled} onChange={e=>patchLine(i,"uqc",e.target.value)} maxLength={3}/></td><td>{num(line.qty)} {line.unit}</td><td>{money(line.rate)}</td><td>{num(line.gst)}%</td><td>{money(lineTax(line))}</td><td><b>{money(lineTaxable(line)+lineTax(line))}</b></td></tr>)}</tbody></table></div>
        <div className="ag-gi-money-grid"><MoneyCell label="Taxable value" value={breakdown?.taxable}/><MoneyCell label={breakdown?.interstate?"IGST":"CGST"} value={breakdown?.interstate?breakdown.igst:breakdown?.cgst}/>{!breakdown?.interstate&&<MoneyCell label="SGST" value={breakdown?.sgst}/>}<MoneyCell label="Discount" value={-(breakdown?.discount||0)}/><MoneyCell label="Other charges" value={breakdown?.charges}/><MoneyCell label="Round-off" value={breakdown?.roundOff}/><div className="ag-gi-grand"><span>Original invoice total</span><strong>{money(breakdown?.total)}</strong></div></div>
      </Block>
      <div className="ag-gi-twocol ag-gi-bottom">
        <Block title="Transport references" subtitle="Optional delivery details. E-way references must be supplied externally." icon={<Truck size={21}/>}>
          <div className="ag-gi-fields">{field("transporter","Transporter",{large:true})}{field("transporterId","Transporter GSTIN / ID",{large:true})}{field("vehicleNo","Vehicle number",{placeholder:"TS 03 AB 1234"})}{field("distanceKm","Distance (km)",{kind:"number"})}{field("ewayBillNo","E-way bill number")}{field("ewayDate","E-way bill date",{kind:"date"})}</div>
        </Block>
        <Block title="Readiness checklist" subtitle="Internal checks only; the official IRP validates the final data." icon={<CheckCircle2 size={20}/>}>
          {!issues.length?<div className="ag-gi-ok"><CheckCircle2 size={21}/><div><b>Local B2B checks passed</b><small>JSON draft can be downloaded for external review. This is not a confirmed portal invoice.</small></div></div>:<div className="ag-gi-checklist"><b>{issues.length} item{issues.length===1?"":"s"} need review</b><ul>{issues.map((issue,i)=><li key={i}><TriangleAlert size={14}/>{issue.message}</li>)}</ul></div>}
          <div className="ag-gi-actionstack"><button type="button" className="ag-gi-btn ag-gi-outline" disabled={!!sourceError||archived} onClick={exportReview}><Download size={17}/> Download local review JSON</button><button type="button" className="ag-gi-btn ag-gi-primary" disabled={!!issues.length||disabled} onClick={exportIRP}><Download size={17}/> Prepare B2B IRP JSON draft</button><small>Manual review and upload happen outside AgriLedger. No submission, IRN or signed QR is generated here.</small></div>
        </Block>
      </div>
      <Block title="External IRP reference" subtitle="Enter only the actual acknowledgement returned from your authorised portal. The app validates syntax only." icon={<ShieldCheck size={20}/>}>
        <div className="ag-gi-fields ag-gi-reference-fields">{field("irn","IRN (64 hexadecimal characters)",{large:true,placeholder:"Paste actual external IRN"})}{field("ackNo","Acknowledgement number",{placeholder:"Numeric reference"})}{field("ackDate","Acknowledgement date",{kind:"date"})}</div>
        {!disabled&&<div className="ag-gi-ref-actions"><button type="button" className="ag-gi-btn ag-gi-outline" disabled={!gReferenceSyntax(draft)||!!sourceError||stale||pending} onClick={()=>ui.confirm({title:"Save external reference locally?",body:"Confirm you supplied the actual IRN, acknowledgement number and date from the external portal. AgriLedger has not verified or submitted this record.",action:"Save external reference",onConfirm:()=>saveRecord(draft,true)})}><FileCheck size={17}/> Record external reference</button><small>Syntactically valid reference does not establish authenticity.</small></div>}
      </Block>
      <footer className="ag-gi-savebar"><div><b>{locked?"External reference recorded (unverified)":archived?"Local review archived":dirty?"Unsaved review changes":"Original sale preserved"}</b><small>{text(draft.invoiceNo)} · no new stock or ledger entry</small></div><span className="ag-gi-grow"/>{saved?.status===G_STATUS.archive&&!gHasReference(saved)&&!sourceError&&!stale&&<button type="button" className="ag-gi-btn ag-gi-outline" onClick={restoreArchive}>Reopen draft</button>}{saved&&!disabled&&<button type="button" className="ag-gi-btn ag-gi-outline" onClick={archive}>Archive review</button>}<button type="button" className="ag-gi-btn ag-gi-outline" onClick={printReview}><Printer size={17}/> Preview / print</button><button type="button" className="ag-gi-btn ag-gi-primary" disabled={disabled||!!sourceError||stale||pending} onClick={()=>saveRecord(draft)}><FileCheck size={17}/> {pending?"Saving…":saved?"Save review":"Save draft"}</button></footer>
    </>}
  </div>;
}
