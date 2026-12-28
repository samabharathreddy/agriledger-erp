import { ArrowLeft, Building2, CalendarDays, CheckCircle2, CreditCard, FileText, PackageCheck, Plus, Search, ShoppingBag, Wallet, Save, Printer, Truck, X } from "lucide-react";
import { useMemo, useState } from "react";
import { date, linesOf, money, num, text, todayIso, totalsOf } from "./format";
import type { Line, Row } from "./types";
import type { AgriStore } from "./store";
import { LinesEditor, priceLine } from "./ui";
import { availablePurchaseReceipts, purchaseNumber, purchaseProblem, PURCHASE_PAYMENT_MODES } from "./purchase-bill-model";
import "./purchase-bill-entry.css";

type Props={values:Record<string,unknown>; api:AgriStore; isNew:boolean; errors:Record<string,string>; onChange:(patch:Record<string,unknown>)=>void; onSave:(print:boolean)=>void; onClose:()=>void; onPrint:()=>void; saving:boolean};
export function PurchaseBillEntry({values:v,api,isNew,errors,onChange:patch,onSave,onClose,onPrint,saving}:Props){
 const firm=api.firmId||"main", s=api.store;
 const [supplierSearch,setSupplierSearch]=useState(""),[productSearch,setProductSearch]=useState(""),[supplierOpen,setSupplierOpen]=useState(false);
 const lines=linesOf(v), mode=text(v.purchaseStockMode)||"direct", linked=mode==="receipt";
 const totals=totalsOf(v), paid=num(v.paid), balance=Math.max(0,totals.total-paid);
 const supplier=(s.suppliers??[]).find(r=>r.name===v.supplier);
 const shop=(s.shop??[])[0];
 const suppliers=(s.suppliers??[]).filter(r=>r.status!=="Inactive"&&r.status!=="Stopped");
 const supplierMatches=suppliers.filter(r=>[r.name,r.city,r.gstin,r.phone,r.contact].some(x=>text(x).toLowerCase().includes(supplierSearch.toLowerCase()))).slice(0,20);
 const products=useMemo(()=>{const all=s.products??[]; const needle=productSearch.trim().toLowerCase();return all.filter(p=>!p.sourceImport&&[p.name,p.brand,p.category,p.packSize].some(x=>text(x).toLowerCase().includes(needle))).slice(0,12)},[s.products,productSearch]);
 const receipts=availablePurchaseReceipts(s,text(v.supplier),firm);
 const chooseReceipt=(no:string)=>{const r=receipts.find(r=>r.no===no); patch({grnNo:no,lines:r?linesOf(r).map(l=>({...l})):[],...(r?.supplierInvoiceNo?{billNo:text(r.supplierInvoiceNo)}:{})})};
 const chooseSupplier=(r:Row)=>{patch({supplier:r.name,...(linked?{grnNo:"",lines:[]}:{})});setSupplierOpen(false);setSupplierSearch("")};
 const issue=isNew?(api.bulkTest?"Historical data is read-only for new supplier purchases. Switch to New Data.":purchaseProblem(s,{...v,id:"draft",firmId:firm,purchaseStockMode:mode})):null;
 const readOnly=!isNew;
 const amountInput=(key:string,label:string)=> <label><span>{label}</span><input type="number" min="0" step="0.01" value={num(v[key])} onChange={e=>patch({[key]:Number(e.target.value)})}/></label>;
 return <main className="ag-purchase-entry">
  <header className="ag-purchase-title"><button className="ag-btn ag-btn-soft" onClick={onClose}><ArrowLeft size={17}/> Purchase register</button><div><h1>{isNew?"New Purchase Bill":"Purchase Bill"}</h1><small>SUPPLIER PURCHASES · {readOnly?"POSTED RECORD":"NEW ENTRY"}</small></div><span className="ag-purchase-firm"><Building2 size={19}/><span><small>Billing firm</small><b>{text(shop?.shopName)||"Current firm"}</b></span></span></header>
  <div className="ag-purchase-head">
   <section className="ag-purchase-card"><h2><span className="ag-purchase-icon blue"><Building2 size={18}/></span> Supplier details <i>*</i></h2>
    {readOnly?<b>{text(v.supplier)}</b>:<div className="ag-purchase-picker"><button className="ag-purchase-select" type="button" aria-expanded={supplierOpen} onClick={()=>setSupplierOpen(!supplierOpen)}><span><b>{text(v.supplier)||"Select supplier"}</b><small>{supplier?[text(supplier.city),text(supplier.phone)].filter(Boolean).join(" · "):"Search name, GSTIN, mobile or city"}</small></span><Search size={17}/></button>{supplierOpen&&<div className="ag-purchase-options"><label><Search size={17}/><input autoFocus aria-label="Search suppliers" placeholder="Search suppliers…" value={supplierSearch} onChange={e=>setSupplierSearch(e.target.value)}/><button type="button" aria-label="Close suppliers" onClick={()=>setSupplierOpen(false)}><X size={15}/></button></label>{supplierMatches.map(r=><button key={r.id} type="button" onClick={()=>chooseSupplier(r)}><span><b>{text(r.name)}</b><small>{[text(r.city),text(r.phone),text(r.gstin)].filter(Boolean).join(" · ")}</small></span><strong>{money(r.balance)}</strong></button>)}{!supplierMatches.length&&<p>No matching suppliers. Add one in Supplier Master.</p>}</div>}</div>}
    <div className="ag-purchase-details"><span><small>GSTIN</small><b>{text(supplier?.gstin)||"—"}</b></span><span><small>Contact</small><b>{text(supplier?.phone)||"—"}</b></span><span><small>Existing supplier due</small><b className="ag-purchase-due">{supplier?money(supplier.balance):"—"}</b></span></div>
   </section>
   <section className="ag-purchase-card"><h2><span className="ag-purchase-icon purple"><FileText size={18}/></span> Invoice details</h2><div className="ag-purchase-fields">
    <label><span>Our reference</span><input readOnly value={readOnly?text(v.no):purchaseNumber(s,firm)}/></label>
    <label><span>Supplier bill no. <i>*</i></span><input disabled={readOnly} value={text(v.billNo)} onChange={e=>patch({billNo:e.target.value})}/></label>
    <label><span><CalendarDays size={13}/> Bill date <i>*</i></span><input type="date" disabled={readOnly} max={todayIso()} value={text(v.date)} onChange={e=>patch({date:e.target.value})}/></label>
    <label><span>Pay by</span><input type="date" disabled={readOnly} min={text(v.date)} value={text(v.dueDate)} onChange={e=>patch({dueDate:e.target.value})}/></label>
   </div></section>
  </div>
  {isNew&&<section className="ag-purchase-card ag-purchase-stock"><h2><span className="ag-purchase-icon teal"><Truck size={18}/></span> Stock receipt</h2><div className="ag-purchase-modes"><button type="button" aria-pressed={!linked} onClick={()=>patch({purchaseStockMode:"direct",grnNo:"",...(linked?{lines:[]}:{})})}><PackageCheck size={20}/><span><b>Receive with purchase</b><small>Stock comes in now</small></span></button><button type="button" aria-pressed={linked} onClick={()=>patch({purchaseStockMode:"receipt",grnNo:"",lines:[]})}><FileText size={20}/><span><b>Link existing goods receipt</b><small>No double stock entry</small></span></button></div>{linked&&<label className="ag-purchase-grn"><span>Checked goods receipt <i>*</i></span><select value={text(v.grnNo)} onChange={e=>chooseReceipt(e.target.value)}><option value="">Select an unused receipt</option>{receipts.map(r=><option key={r.id} value={text(r.no)}>{text(r.no)} · {date(r.date)}</option>)}</select></label>}</section>}
  <div className="ag-purchase-work">
   <section className="ag-purchase-card ag-purchase-items"><h2><span className="ag-purchase-icon blue"><ShoppingBag size={18}/></span> Purchase items <span className="ag-purchase-count">{lines.length} {lines.length===1?"item":"items"}</span></h2>
    {readOnly?<div className="ag-purchase-table"><table><thead><tr>{["S.No","Product","Batch","Expiry","Qty","Rate","GST","Amount"].map(h=><th key={h}>{h}</th>)}</tr></thead><tbody>{lines.map((l,i)=><tr key={i}><td>{i+1}</td><td>{l.product}</td><td>{l.batch}</td><td>{date(l.expiry)}</td><td>{l.qty}</td><td>{money(l.rate)}</td><td>{l.gst}%</td><td>{money(l.qty*l.rate*(1+l.gst/100))}</td></tr>)}</tbody></table></div>:<>
    {!linked&&<div className="ag-purchase-product-search"><label><Search size={17}/><input aria-label="Search purchase products" placeholder="Search products by name, company or category" value={productSearch} onChange={e=>setProductSearch(e.target.value)}/></label>{productSearch.trim()&&<div className="ag-purchase-product-results">{products.map(p=><button type="button" key={p.id} onClick={()=>{patch({lines:[...lines,priceLine(s,text(p.name),"buy")]});setProductSearch("")}}><span><b>{text(p.name)}</b><small>{[text(p.brand),text(p.category),text(p.packSize)].filter(Boolean).join(" · ")}</small></span><span><small>Stock {num(p.stock)}</small><b>{money(p.purchasePrice)}</b></span><Plus size={16}/></button>)}{products.length===0&&<p>No matching products.</p>}</div>}</div>}
    <LinesEditor store={s} priceFrom="buy" exactTotal withExpiry={!linked} lines={lines} onChange={ls=>patch({lines:ls})} error={errors.lines}/>
    {linked&&<small className="ag-purchase-note">Products, batch and quantities must match the checked receipt. Only purchase rate and tax may be corrected before posting.</small>}
    </>}
   </section>
   <aside className="ag-purchase-card ag-purchase-summary"><h2><span className="ag-purchase-icon purple"><Wallet size={18}/></span> Bill summary</h2>
    <dl><div><dt>Taxable amount</dt><dd>{money(totals.taxable)}</dd></div><div><dt>GST</dt><dd>{money(totals.tax)}</dd></div><div><dt>Freight / other charges</dt><dd>{readOnly?money(v.freight):amountInput("freight","Freight")}</dd></div></dl>
    <div className="ag-purchase-grand"><span>Grand total</span><strong>{money(totals.total)}</strong></div>
    <h2><span className="ag-purchase-icon teal"><CreditCard size={18}/></span> Payment</h2>
    {readOnly?<p><b>Paid:</b> {money(paid)} · {text(v.status)}</p>:<>{amountInput("paid","Amount paid")}<div className="ag-purchase-pay-modes">{PURCHASE_PAYMENT_MODES.map(m=><button type="button" key={m} aria-pressed={v.payMode===m} onClick={()=>patch({payMode:m})}>{m}</button>)}</div>{paid>0&&<label><span>Actual payment date <i>*</i></span><input type="date" min={text(v.date)} max={todayIso()} value={text(v.paymentDate)} onChange={e=>patch({paymentDate:e.target.value})}/></label>}{paid>0&&v.payMode!=="Cash"&&<label><span>Payment reference <i>*</i></span><input value={text(v.reference)} placeholder="UTR / cheque number" onChange={e=>patch({reference:e.target.value})}/></label>}</>}
    <div className="ag-purchase-balance"><span>Balance to pay</span><b>{money(balance)}</b></div>
    {readOnly?<><p className="ag-purchase-note"><CheckCircle2 size={16}/> Posted financial fields are locked. Corrections require a verified reversal.</p><button className="ag-btn ag-btn-primary" onClick={onPrint}><Printer size={17}/> Print bill</button></>:<>{(Object.values(errors)[0]||issue)&&<p role="status" className="ag-purchase-error">{Object.values(errors)[0]||issue}</p>}<button className="ag-btn ag-btn-primary" disabled={saving||!!issue} onClick={()=>onSave(true)}><Save size={17}/> {saving?"Saving…":"Save & preview"}</button><button className="ag-btn ag-btn-outline" disabled={saving||!!issue} onClick={()=>onSave(false)}>Save only</button></>}
   </aside>
  </div>
 </main>
}
