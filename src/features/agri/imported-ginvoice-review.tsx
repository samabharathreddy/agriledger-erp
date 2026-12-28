import {useMemo,useState} from "react";
import {ArrowLeft,Download,FileText,Printer,Search} from "lucide-react";
import {date,money,text,totalsOf} from "./format";
import {receiptFirm} from "./payment-receipt";
import {historicalInvoiceDoc} from "./historical-invoice-doc";
import type {ScreenProps} from "./shell";
import "./ginvoice-quality.css";

import {importedGInvoiceReviewData} from "./imported-ginvoice-model";
export function ImportedGInvoiceReview({api,go,ui,prefill}:ScreenProps){
 const sourceId=text(prefill?.sourceInvoiceId),[selected,setSelected]=useState(sourceId),[query,setQuery]=useState("");
 const firm=api.firmId||"main",rows=useMemo(()=>(api.store["sales-invoices"]??[]).filter(r=>r.sourceImport===true&&receiptFirm(r)===firm),[api.store,firm]);
 const original=rows.find(r=>r.id===selected),model=original?importedGInvoiceReviewData(api.store,firm,original.id):null;
 const resultList=rows.filter(r=>[r.no,r.customer,r.sourceFirm].some(v=>text(v).toLowerCase().includes(query.toLowerCase()))).slice(0,80);
 const back=()=>go("sales-invoices",false,prefill?.invoiceGridReturn?{invoiceGridRestore:prefill.invoiceGridReturn}:undefined);
 const download=()=>{if(!model)return;const blob=new Blob([JSON.stringify(model,null,2)],{type:"application/json"});const a=document.createElement("a");a.href=URL.createObjectURL(blob);a.download="Imported-review-"+model.originalInvoice.replace(/[^a-z0-9_-]/gi,"-")+".json";a.click();URL.revokeObjectURL(a.href);};
 return <div className="ag-gi-page">
  <header className="ag-page-head"><div><h1>G-Invoice · imported source review</h1><p>Review the original bill. No new sale, stock movement, government filing or payment is created.</p></div><button className="ag-btn ag-btn-outline" onClick={back}><ArrowLeft size={17}/> Sales invoices</button></header>
  <section className="ag-card"><p className="ag-footnote">Imported source bills are available to review and print. Registration and IRP draft generation require the correct original GST information and source-firm GSTIN. This is a local test review, not an issued G-Invoice.</p></section>
  {!model?<section className="ag-card"><header className="ag-card-head"><h2>Choose original bill</h2></header><div className="ag-toolbar"><Search size={17}/><input aria-label="Find imported G-Invoice" placeholder="Bill number, farmer or source firm" value={query} onChange={e=>setQuery(e.target.value)}/></div><div className="ag-table-scroll"><table className="ag-table"><thead><tr><th>Source firm</th><th>Bill no.</th><th>Farmer</th><th>Date</th><th>Total</th><th>Action</th></tr></thead><tbody>{resultList.map(r=><tr key={r.id}><td>{text(r.sourceFirm)}</td><td>{text(r.no)}</td><td>{text(r.customer)}</td><td>{date(r.date)}</td><td>{money(totalsOf(r).total)}</td><td><button className="ag-btn ag-btn-outline" onClick={()=>setSelected(r.id)}>Review</button></td></tr>)}</tbody></table></div></section>:<>
  <div className="ag-gi-source-strip"><div><small>SOURCE FIRM</small><strong>{model.sourceFirm}</strong><span>Not mixed with other firms</span></div><div><small>ORIGINAL BILL</small><strong>{model.originalInvoice}</strong><span>{date(model.originalDate)} · {model.customer}</span></div><div><small>RECORDED TOTAL</small><strong>{money(model.recordedTotal)}</strong><span>{model.items.length} items</span></div><div><small>BALANCE DUE</small><strong>{money(model.due)}</strong><span>{model.status}</span></div></div>
  <section className="ag-card"><header className="ag-card-head"><h2>Recorded bill details</h2></header><dl className="ag-ledger"><div><dt>Recorded taxable value</dt><dd>{money(model.recordedTaxable)}</dd></div><div><dt>Recorded GST</dt><dd>{money(model.recordedGst)}</dd></div><div><dt>Recorded source difference</dt><dd>{money(model.recordedTaxDifference)}</dd></div><div><dt>Returned</dt><dd>{money(model.returned)}</dd></div><div><dt>Settled</dt><dd>{money(model.settled)}</dd></div></dl><div className="ag-table-scroll"><table className="ag-table"><thead><tr><th>Item</th><th>Batch</th><th>Qty</th><th>Recorded amount</th><th>Recorded tax</th></tr></thead><tbody>{model.items.map((l,i)=><tr key={i}><td>{l.name}</td><td>{l.batch||"Not recorded"}</td><td>{l.qty} {l.unit}</td><td>{l.recordedAmount===null?"Not recorded":money(l.recordedAmount)}</td><td>{l.recordedTax===null?"Not recorded":money(l.recordedTax)}</td></tr>)}</tbody></table></div></section>
  <section className="ag-card"><header className="ag-card-head"><h2>Before preparing an official G-Invoice</h2></header><ol>{model.requiredReview.map(x=><li key={x}>{x}</li>)}</ol></section>
  <footer className="ag-gi-savebar"><div><b>Local source review only</b><small>Original bill and farmer balance unchanged</small></div><button className="ag-btn ag-btn-outline" onClick={()=>setSelected("")}><FileText size={16}/> Choose another bill</button><button className="ag-btn ag-btn-outline" onClick={()=>ui.print(historicalInvoiceDoc(original!,api.store))}><Printer size={16}/> Print source bill</button><button className="ag-btn ag-btn-primary" onClick={download}><Download size={16}/> Download local review</button></footer>
  </>}
 </div>;
}
