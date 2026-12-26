import { firmInterestPolicy, firmCategoryTerms, interestEligibility, type InterestPolicy, type InterestCategory, type CategoryInterestTerms } from "./interest-policy";
import { InterestPolicyFields } from "./interest-policy-fields";
import { useMemo, useState } from "react";
import { CalendarDays, Check, Printer, ReceiptText, X } from "lucide-react";
import { date, inWords, money, seasonOf, text, todayIso } from "./format";
import { defaultAllBillsOptions, buildFarmerBillsPrintModel, type AllBillsOptions } from "./farmer-all-bills-print";
import type { PrintDoc } from "./print";
import type { ScreenProps } from "./shell";
import type { Row } from "./types";
import { Modal } from "./ui";
import { isValidLedgerDate } from "./farmer-ledger-analytics";
import "./farmer-all-bills-print.css";

const optsKey="agriledger-print-all-bills-v2";
const cleanNumber=(v:string)=>v.replace(/[^0-9.]/g,"");
export function FarmerAllBillsDialog({customer,bills,receipts,api,ui,onClose,initialStatement=false}:ScreenProps & {customer:Row;bills:Row[];receipts:Row[];onClose:()=>void;initialStatement?:boolean}){
  const today=todayIso(),current=seasonOf(today),year=Number(today.slice(0,4)),month=Number(today.slice(5,7));
  const kharif=`Kharif ${month<6?year-1:year}`;
  const seasons=[...new Set([current,kharif,...bills.map(b=>b.date).filter(isValidLedgerDate).map(seasonOf)])];
  const [opts,setOpts]=useState<AllBillsOptions>(()=>{
    const defaults={...defaultAllBillsOptions(today),interestPolicy:firmInterestPolicy(api.store,api.firmId||"main"),interestSelectedIds:[],categoryTerms:firmCategoryTerms(api.store,api.firmId||"main"),categoryBagRates:{},rate:"custom",customRate:"",perBag:""};
    if(initialStatement)return {...defaults,season:"All seasons",itemWise:false,payments:true,showCancelled:false};
    // Preferences are not accounting. Start each print at the current season and with no interest.
    try{
      const saved=JSON.parse(window.localStorage.getItem(optsKey)||"null");
      return saved?{...defaults,itemWise:saved.itemWise!==false,payments:saved.payments!==false,showCancelled:false}:defaults;
    }catch{return defaults;}
  });
  const set=(patch:Partial<AllBillsOptions>)=>setOpts(prev=>{
    const next={...prev,...patch};
    try{window.localStorage.setItem(optsKey,JSON.stringify({itemWise:next.itemWise,payments:next.payments}));}catch{/* private mode */}
    return next;
  });
  const model=useMemo(()=>buildFarmerBillsPrintModel(customer,bills,receipts,opts,today,api.store.settlements??[],api.store.products??[]),[customer,bills,receipts,opts,today,api.store.settlements,api.store.products]);
  const disabled=!!model.problem||(!model.blocks.length&&!model.payments.length&&!model.accountAdjustment);
  const print=()=>{
    if(disabled)return;
    const doc:PrintDoc={
      title:initialStatement?"HISTORICAL ACCOUNT STATEMENT":opts.itemWise?"ALL BILLS — ITEM-WISE":"ALL BILLS — SUMMARY",
      date:today,partyLabel:"Farmer",partyName:text(customer.name),
      partyLines:[text(customer.fatherName)?`Father: ${text(customer.fatherName)}`:"",[customer.village,customer.mandal,customer.district,customer.state].map(text).filter(Boolean).join(", "),customer.phone?`Phone: ${text(customer.phone)}`:"",customer.gstin?`GSTIN: ${text(customer.gstin)}`:""].filter(Boolean),
      meta:[["Season",opts.season],["Scope",model.scopeLabel],["Printed",date(today)]],
      farmerBills:model,
      total:model.payable,
      receiver:"Farmer signature",
    };
    ui.print(doc);onClose();
  };
  const pill=(label:string,selected:boolean,click:()=>void,key=label)=><button type="button" key={key} className={`ag-lpb-pill ${selected?"ag-lpb-on":""}`} aria-pressed={selected} onClick={click}>{label}</button>;
  const mainSeasons=[...new Set([current,kharif,"All seasons"])];
  const extras=seasons.filter(season=>!mainSeasons.includes(season));
  const rate=opts.rate;
  return <Modal title={`${initialStatement?"Historical statement":"Print all bills"} — ${text(customer.name)}`} onClose={onClose} footer={<div className="ag-lpb-footer"><small>{model.billCount} bill{model.billCount!==1?"s":""} · {model.pageEstimate} estimated A4 page{model.pageEstimate!==1?"s":""}<br/>Actual pages depend on printer and paper.</small><button type="button" className="ag-lpb-cancel" onClick={onClose}><X size={15}/> Cancel</button><button type="button" className="ag-lpb-previewbtn" onClick={print} disabled={disabled}><Printer size={16}/> Print preview</button></div>}>
    <div className="ag-lpb-form">
      <section className="ag-lpb-section">
        <h3><span>1</span> Which bills?</h3>
        <div className="ag-lpb-field"><b>Season</b><div className="ag-lpb-pills" role="group" aria-label="Season">{mainSeasons.map(s=>pill(s==="All seasons"?"All seasons":s,s===opts.season,()=>set({season:s}),s))}
          {extras.length>0&&<select aria-label="Other season" value={extras.includes(opts.season)?opts.season:""} onChange={e=>e.target.value&&set({season:e.target.value})}><option value="" disabled>More seasons</option>{extras.map(s=><option key={s}>{s}</option>)}</select>}
        </div></div>
        <div className="ag-lpb-field"><b>Bills</b><div className="ag-lpb-pills" role="group" aria-label="Bill scope">{(["all","pending","paid"] as const).map(s=>pill(s[0].toUpperCase()+s.slice(1),opts.scope===s,()=>set({scope:s}),s))}</div></div>
        <div className="ag-lpb-checks"><label><input type="checkbox" checked={opts.itemWise} onChange={e=>set({itemWise:e.target.checked})}/> Item-wise details</label><label><input type="checkbox" checked={opts.payments} onChange={e=>set({payments:e.target.checked})}/> Payments received</label><label><input type="checkbox" disabled={opts.scope!=="all"} checked={opts.scope==="all"&&opts.showCancelled} onChange={e=>set({showCancelled:e.target.checked})}/> Show cancelled</label></div>
        <small className="ag-lpb-hint">Cancelled bills never count toward payable totals. Pending includes partially settled bills.</small>
      </section>
      <section className="ag-lpb-section">
        <h3><span>2</span> Interest for pending bags / amount</h3>
        <div className="ag-lpb-pills" role="group" aria-label="Add interest">{pill("No interest",!opts.interestOn,()=>set({interestOn:false}))}{pill("Add interest",opts.interestOn,()=>set({interestOn:true}))}</div>
        {opts.interestOn&&<>
          {opts.interestPolicy&&<><InterestPolicyFields policy={opts.interestPolicy} onChange={p=>set({interestPolicy:p,interestSelectedIds:[]})}/><div className="ag-lc-allocation-table">{model.blocks.filter(b=>b.pending>0).map(b=>{const rule=interestEligibility(b.bill,api.store.products??[],opts.interestPolicy!,opts.interestSelectedIds??[]);return opts.interestPolicy![rule.category as keyof InterestPolicy]==="select"?<label key={b.bill.id}><input type="checkbox" checked={(opts.interestSelectedIds??[]).includes(b.bill.id)} onChange={e=>set({interestSelectedIds:e.target.checked?[...(opts.interestSelectedIds??[]),b.bill.id]:(opts.interestSelectedIds??[]).filter(id=>id!==b.bill.id)})}/> {text(b.bill.no)} · {rule.category} · {money(b.pending)}</label>:null;})}</div></>}
          {opts.categoryTerms&&<div className="ag-category-interest">{(["Fertilizer","Seed","Pesticide"] as InterestCategory[]).filter(c=>opts.interestPolicy?.[c]!=="none").map(c=><section className={`ag-ci-section ag-ci-${c.toLowerCase()}`} key={c}><header className="ag-ci-header"><b>{c} interest</b><small>{money(model.blocks.filter(b=>interestEligibility(b.bill,api.store.products??[],opts.interestPolicy!,opts.interestSelectedIds??[]).category===c).reduce((n,b)=>n+b.interest,0))}</small></header><div className="ag-ci-fields">{opts.method==="bag"?<label><span>₹ per bag/month</span><input aria-label={c+" per bag rate"} type="number" min="0" step=".01" value={opts.categoryBagRates?.[c]??""} onChange={e=>set({categoryBagRates:{...opts.categoryBagRates,[c]:e.target.value}})}/></label>:<><label><span>Rate %</span><input aria-label={c+" print interest rate"} type="number" min=".01" max="100" step=".01" value={opts.categoryTerms![c].rate} onChange={e=>set({categoryTerms:{...opts.categoryTerms!,[c]:{...opts.categoryTerms![c],rate:e.target.value}}})}/></label><label><span>Period</span><select aria-label={c+" print rate period"} value={opts.categoryTerms![c].period} onChange={e=>set({categoryTerms:{...opts.categoryTerms!,[c]:{...opts.categoryTerms![c],period:e.target.value as "Monthly"|"Annual"}}})}><option>Monthly</option><option>Annual</option></select></label>{opts.method==="date"&&<label><span>Agreed start (optional)</span><input aria-label={c+" print start date"} type="date" max={opts.tillDate} value={opts.categoryTerms![c].start} onChange={e=>set({categoryTerms:{...opts.categoryTerms!,[c]:{...opts.categoryTerms![c],start:e.target.value}}})}/></label>}</>}</div></section>)}</div>}
          <div className="ag-lpb-methods" role="group" aria-label="Interest method">
            {([{method:"months",title:"Pending amount × months",desc:"Till next crop"},{method:"date",title:"Each pending bill",desc:"Bill or due date to chosen date"},{method:"bag",title:"Per pending bag",desc:"Per bag per month"}] as const).map(m=><button key={m.method} type="button" aria-pressed={opts.method===m.method} className={opts.method===m.method?"ag-lpb-method active":"ag-lpb-method"} onClick={()=>set({method:m.method})}><span className="ag-lpb-radio">{opts.method===m.method&&<Check size={12}/>}</span><b>{m.title}</b><small>{m.desc}</small></button>)}
          </div>
          {opts.method==="date"?<div className="ag-lpb-inlinewrap"><div className="ag-lpb-pills" role="group" aria-label="Interest start date">{pill("Due date",opts.dateBasis==="due",()=>set({dateBasis:"due"}))}{pill("Bill date",opts.dateBasis==="bill",()=>set({dateBasis:"bill"}))}</div><label className="ag-lpb-inline"><CalendarDays size={14}/> Till <input type="date" aria-label="Calculate till" value={opts.tillDate} onChange={e=>set({tillDate:e.target.value})}/></label></div>:<>
            {opts.method==="bag"&&!opts.categoryBagRates&&<label className="ag-lpb-inline">₹ / pending bag / month <input inputMode="decimal" aria-label="Rate per pending bag" value={opts.perBag} onChange={e=>set({perBag:cleanNumber(e.target.value)})}/></label>}
            <div className="ag-lpb-field"><b>Duration</b><div className="ag-lpb-pills" role="group" aria-label="Interest duration">{["1","2","3","4","5","6","custom"].map(m=>pill(m==="custom"?"Custom":`${m}m`,opts.months===m,()=>set({months:m}),m))}</div></div>{opts.months==="custom"&&<label className="ag-lpb-inline">Months <input inputMode="decimal" aria-label="Custom months" value={opts.customMonths} onChange={e=>set({customMonths:cleanNumber(e.target.value)})}/></label>}
          </>}
          <small className="ag-lpb-hint">{model.explanation} This is print-only; interest is never posted to the ledger.</small>
          {model.problem&&<p role="alert" className="ag-lpb-alert">{model.problem}</p>}
        </>}
      </section>
      <section className="ag-lpb-summary" aria-label="Print summary">
        <h3><ReceiptText size={16}/> Print summary</h3>
        <div className="ag-lpb-stats">{[["Bills / item lines",`${model.billCount} / ${model.itemCount}`],["Net billed",money(model.totalBilled)],["Paid / settled",money(model.settled)],["Bill pending",money(model.pending)],["Interest (preview)",money(model.interest)],["Total to pay",money(model.payable)]].map(([label,value],i)=><div key={label} className={i===5?"ag-lpb-pay":""}><small>{label}</small><b>{value}</b></div>)}</div>
        <div className="ag-lpb-counts"><span className="ag-lpb-good">{model.paidCount} paid</span><span className="ag-lpb-partial">{model.partialCount} partial</span><span className="ag-lpb-pending">{model.pendingCount} pending</span>{model.cancelledCount>0&&<span>{model.cancelledCount} cancelled</span>}{model.excludedCancelled>0&&<span>{model.excludedCancelled} cancelled excluded</span>}<span>{model.pendingBags===null?"Pending bags unknown":`${model.pendingBags} verified pending bags`}</span></div>
        {model.accountAdjustment!==0&&<p className="ag-lpb-hint">Account adjustment {money(model.accountAdjustment)} (all seasons only).{model.historical?" Historical difference; not reconciled.":""}</p>}
        {model.historical&&<p className="ag-lpb-hint">Historical reference only; reconcile before collecting or issuing a payment request.</p>}
        {opts.payments&&model.unlinkedPayments>0&&<p className="ag-lpb-hint">Some payment allocations were not recorded; no invoice allocation is inferred.</p>}
      </section>
    </div>
  </Modal>;
}
