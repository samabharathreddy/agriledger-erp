import { paddyPurchaseEvents,paddyKgByFarmer,paddyTonnesLabel,paddyWeightTitle } from "./farmer-paddy-tonnes";
import { firmCategoryTerms, interestEligibility, type InterestPolicy, type InterestCategory } from "./interest-policy";
import { InterestPolicyFields } from "./interest-policy-fields";
import { useMemo, useState } from "react";
import { CalendarDays, Check, Printer, ReceiptText, X, ListFilter, Layers, FileText, HandCoins, CircleX, Percent, CircleCheck, Clock3, Wallet, Info, AlertCircle, IndianRupee, Search, Scale } from "lucide-react";
import { date, money, seasonOf, text, todayIso , displayPartyName } from "./format";
import { defaultAllBillsOptions, buildFarmerBillsPrintModel, OLDER_PRINT_SEASONS, printSeasonMatches, printSeasonLabel, selectablePrintInterestBills, bulkPrintInterestSelection, type AllBillsOptions } from "./farmer-all-bills-print";
import type { PrintDoc } from "./print";
import type { ScreenProps } from "./shell";
import type { Row } from "./types";
import { Modal } from "./ui";
import {MuseSelect} from "./muse-controls";
import { isValidLedgerDate } from "./farmer-ledger-analytics";
import {ledgerProductClassIndex,previousLedgerSeason} from "./inside-ledger-ui";
import {collectionPeriodDescription} from "./payment-workspace";
import {ledgerBillTotals} from "./farmer-ledger-model";
import "./farmer-all-bills-print.css";

const optsKey="agriledger-print-all-bills-v2";
const cleanNumber=(v:string)=>v.replace(/[^0-9.]/g,"");
export function FarmerAllBillsDialog({customer,bills,receipts,api,ui,onClose,initialStatement=false}:ScreenProps & {customer:Row;bills:Row[];receipts:Row[];onClose:()=>void;initialStatement?:boolean}){
  const today=todayIso(),current=seasonOf(today),last=previousLedgerSeason(current);
  const seasons=[...new Set(bills.map(b=>b.date).filter(isValidLedgerDate).map(seasonOf))];
  const [billSearch,setBillSearch]=useState("");
  const [advancedInterest,setAdvancedInterest]=useState(false);
  const [bulkRate,setBulkRate]=useState("");
  const [opts,setOpts]=useState<AllBillsOptions>(()=>{
    const defaults={...defaultAllBillsOptions(today),interestPolicy:{Fertilizer:"select",Seed:"select",Pesticide:"select"} as InterestPolicy,interestSelectedIds:[],billInterestRates:{},billBagRates:{},categoryTerms:firmCategoryTerms(api.store,api.firmId||"main"),categoryBagRates:{},rate:"custom",customRate:"",perBag:""};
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
  const paddyFirm=text(customer.firmId)||api.firmId||"main";
  const paddyPeriodKg=useMemo(()=>paddyKgByFarmer(paddyPurchaseEvents(api.store,{workspace:api.workspaceMode??(api.bulkTest?"old":"new"),bulkTest:api.bulkTest,firmId:paddyFirm}).filter(e=>printSeasonMatches(e.date,opts.season,current))).get(customer.id)??0,[api.store,api.bulkTest,api.workspaceMode,paddyFirm,customer.id,opts.season,current]);
  const categoryIndex=useMemo(()=>ledgerProductClassIndex(api.store.products??[],api.store["sales-invoices"]??[]),[api.store.products,api.store["sales-invoices"]]);
  const model=useMemo(()=>buildFarmerBillsPrintModel(customer,bills,receipts,opts,today,api.store.settlements??[],api.store.products??[],categoryIndex),[customer,bills,receipts,opts,today,api.store.settlements,api.store.products,categoryIndex]);
  const eligibleInterest=useMemo(()=>selectablePrintInterestBills(model.blocks,api.store.products??[],opts.interestPolicy),[model.blocks,api.store.products,opts.interestPolicy]);
  const searchKey=(value:string)=>value.toLowerCase().replace(/\s+/g,"");
  const searchTerm=searchKey(billSearch.trim());
  const shownInterest=eligibleInterest.filter(({block,category})=>!searchTerm||searchKey([text(block.bill.no),text(block.bill.date),text(block.bill.sourceFirm),category,...block.lines.map(l=>text(l.product))].join(" ")).includes(searchTerm));
  const eligibleIds=eligibleInterest.map(({block})=>block.bill.id);
  const selectedInterest=eligibleIds.filter(id=>(opts.interestSelectedIds??[]).includes(id)).length;
  const manualInterest=Object.values(opts.interestPolicy??{}).includes("select");
  const toggleInterestAll=(checked:boolean)=>set({interestSelectedIds:bulkPrintInterestSelection(opts.interestSelectedIds??[],eligibleIds,checked)});
  const rateForBill=(id:string,category:InterestCategory)=>opts.method==="bag"?(opts.billBagRates?.[id]??opts.categoryBagRates?.[category]??""):(opts.billInterestRates?.[id]??opts.categoryTerms?.[category]?.rate??"");
  const setBillRate=(id:string,value:string)=>opts.method==="bag"?set({billBagRates:{...opts.billBagRates,[id]:value}}):set({billInterestRates:{...opts.billInterestRates,[id]:value}});
  const applyBulkRate=()=>{if(!bulkRate.trim())return;const selected=eligibleIds.filter(id=>(opts.interestSelectedIds??[]).includes(id));const values=Object.fromEntries(selected.map(id=>[id,bulkRate]));if(opts.method==="bag")set({billBagRates:{...opts.billBagRates,...values}});else set({billInterestRates:{...opts.billInterestRates,...values}});};
  const disabled=!!model.problem||(!model.blocks.length&&!model.payments.length&&!model.accountAdjustment);
  const print=()=>{
    if(disabled)return;
    const doc:PrintDoc={
      title:initialStatement?"HISTORICAL ACCOUNT STATEMENT":opts.itemWise?"ALL BILLS — ITEM-WISE":"ALL BILLS — SUMMARY",
      date:today,partyLabel:"Farmer",partyName:displayPartyName(customer.name),
      partyLines:[text(customer.fatherName)?`Father: ${text(customer.fatherName)}`:"",[customer.village,customer.mandal,customer.district,customer.state].map(text).filter(Boolean).join(", "),customer.phone?`Phone: ${text(customer.phone)}`:"",customer.gstin?`GSTIN: ${text(customer.gstin)}`:""].filter(Boolean),
      meta:[["Season",printSeasonLabel(opts.season,current)],["Scope",model.scopeLabel],["Paddy purchased (period)",paddyPeriodKg>0?paddyTonnesLabel(paddyPeriodKg):"Not recorded"],["Printed",date(today)]],
      farmerBills:model,
      total:model.payable,
      receiver:"Farmer signature",
    };
    ui.print(doc);onClose();
  };
  const pill=(label:string,selected:boolean,click:()=>void,key=label)=><button type="button" key={key} className={`ag-lpb-pill ${selected?"ag-lpb-on":""}`} aria-pressed={selected} onClick={click}>{label}</button>;
  const periodOptions=[{key:"All seasons",label:"All seasons",sub:"Every bill",Icon:Layers},{key:current,label:"This season",sub:current,Icon:CalendarDays},...(last?[{key:last,label:"Last season",sub:last,Icon:Clock3}]:[]),{key:OLDER_PRINT_SEASONS,label:"Older bills",sub:collectionPeriodDescription("older",current),Icon:FileText}];
  const extras=seasons.filter(season=>!periodOptions.some(p=>p.key===season));
  const periodMetrics=useMemo(()=>Object.fromEntries(periodOptions.map(p=>{const scoped=bills.filter(b=>printSeasonMatches(b.date,p.key,current)&&!["cancelled","canceled","void","reversed"].includes(text(b.status).trim().toLowerCase()));return [p.key,{count:scoped.length,due:ledgerBillTotals(scoped).due}]})),[bills,current,last]);

  return <Modal title={`${initialStatement?"Historical statement":"Print all bills"} — ${displayPartyName(customer.name)}`} onClose={onClose} footer={<div className="ag-lpb-footer"><div className="ag-lpb-footer-count"><FileText size={19}/><span><b>{model.billCount} {model.billCount===1?"bill":"bills"} · ~{model.pageEstimate} A4 {model.pageEstimate===1?"page":"pages"}</b><small>Actual pages depend on paper and printer.</small></span></div><button type="button" className="ag-lpb-cancel" onClick={onClose}><X size={15}/> Cancel</button><button type="button" className="ag-lpb-previewbtn" onClick={print} disabled={disabled}><Printer size={17}/> Print preview</button></div>}>
    <div className="ag-lpb-form ag-lpb-redesign">
      <div className="ag-lpb-settings">
        <section className="ag-lpb-section ag-lpb-select-section">
          <h3><span className="ag-lpb-section-icon"><ListFilter size={18}/></span><span>Bill selection<small>Choose the period and bills to include</small></span></h3>
          <div className="ag-lpb-periods"><b><CalendarDays size={14}/> Bill period</b><div className="ag-lpb-period-grid" role="group" aria-label="Season">
            {periodOptions.map((p,i)=>{const m=periodMetrics[p.key];return <button key={p.key} type="button" className={`ag-lpb-period-card ag-lpb-period-${i}`} aria-pressed={opts.season===p.key} onClick={()=>set({season:p.key})}><span className="ag-lpb-period-icon"><p.Icon size={15}/></span><span className="ag-lpb-period-detail"><strong>{p.label}</strong><small>{p.sub}</small><em>{m.count} {m.count===1?"bill":"bills"} · {money(m.due)} bill due</em></span>{opts.season===p.key&&<Check size={13} className="ag-lpb-period-check"/>}</button>})}
          </div>{extras.length>0&&<MuseSelect label="Other season" value={extras.includes(opts.season)?opts.season:""} displayLabel={extras.includes(opts.season)?opts.season:"Choose a specific season"} options={extras} compact simple width={210} onChange={season=>set({season})} className="ag-lpb-season-select"/>}</div>
          <div className="ag-lpb-field"><b><FileText size={14}/> Bills</b><div className="ag-lpb-pills ag-lpb-bill-scope" role="group" aria-label="Bill scope">{([{key:"all",label:"All bills",Icon:Layers},{key:"pending",label:"Pending",Icon:Clock3},{key:"paid",label:"Paid",Icon:CircleCheck}] as const).map(({key,label,Icon})=><button key={key} type="button" className={`ag-lpb-pill ag-lpb-scope-${key} ${opts.scope===key?"ag-lpb-on":""}`} aria-pressed={opts.scope===key} onClick={()=>set({scope:key})}><Icon size={14}/>{label}</button>)}</div></div>
          <div className="ag-lpb-includes"><b>Include in print</b><div className="ag-lpb-checks">
            <label data-selected={opts.itemWise}><FileText size={17}/><span>Item-wise details</span><input type="checkbox" checked={opts.itemWise} onChange={e=>set({itemWise:e.target.checked})}/></label>
            <label data-selected={opts.payments}><HandCoins size={17}/><span>Payments received</span><input type="checkbox" checked={opts.payments} onChange={e=>set({payments:e.target.checked})}/></label>
            <label data-selected={opts.scope==="all"&&opts.showCancelled}><CircleX size={17}/><span>Show cancelled</span><input type="checkbox" disabled={opts.scope!=="all"} checked={opts.scope==="all"&&opts.showCancelled} onChange={e=>set({showCancelled:e.target.checked})}/></label>
          </div></div>
          <small className="ag-lpb-hint"><Info size={13}/> Pending includes part-paid bills. Cancelled bills never count in payable totals.</small>
        </section>
        <section className="ag-lpb-section ag-lpb-interest-section">
          <h3><span className="ag-lpb-section-icon"><Percent size={18}/></span><span>Interest estimate<small>Optional · only for this print</small></span></h3>
          <div className="ag-lpb-pills ag-lpb-interest-choice" role="group" aria-label="Add interest">
            <button type="button" className={`ag-lpb-pill ${!opts.interestOn?"ag-lpb-on":""}`} aria-pressed={!opts.interestOn} onClick={()=>set({interestOn:false})}><CircleCheck size={15}/> No interest</button>
            <button type="button" className={`ag-lpb-pill ${opts.interestOn?"ag-lpb-on":""}`} aria-pressed={opts.interestOn} onClick={()=>set({interestOn:true})}><Percent size={15}/> Add interest</button>
          </div>
        {opts.interestOn&&<>
          {advancedInterest&&opts.interestPolicy&&<InterestPolicyFields printLayout policy={opts.interestPolicy} onChange={p=>{set({interestPolicy:p,interestSelectedIds:(opts.interestSelectedIds??[]).filter(id=>{const bill=bills.find(b=>b.id===id);return !!bill&&p[interestEligibility(bill,api.store.products??[],p,[]).category as InterestCategory]==="select";})});setBillSearch("");}}/>}
          {manualInterest&&<section className="ag-lpb-interest-picker" aria-label="Select bills for interest">
            <div className="ag-lpb-interest-picker-head"><b>Add interest to bills</b><small>{selectedInterest} of {eligibleIds.length} selected</small></div>
            <label className="ag-lpb-interest-search"><Search size={16}/><input aria-label="Search interest bills" placeholder="Search invoice, category, firm or item" value={billSearch} onChange={e=>setBillSearch(e.target.value)}/>{billSearch&&<button type="button" aria-label="Clear bill search" onClick={()=>setBillSearch("")}><X size={14}/></button>}</label>
            <div className="ag-lpb-interest-bulk"><label><input type="checkbox" aria-label="Select all eligible bills" disabled={!eligibleIds.length} checked={eligibleIds.length>0&&selectedInterest===eligibleIds.length} onChange={e=>toggleInterestAll(e.target.checked)}/> Select all eligible bills ({eligibleIds.length})</label><button type="button" disabled={!selectedInterest} onClick={()=>toggleInterestAll(false)}>Clear selection</button></div>
            <div className="ag-lpb-interest-result"><small>{shownInterest.length} of {eligibleIds.length} unpaid bills</small></div>
            {selectedInterest>1&&<div className="ag-lpb-bulk-rate"><label><span>{opts.method==="bag"?"₹ / bag / month":"Interest rate %"}</span><input type="number" aria-label="Rate for selected bills" min=".01" max={opts.method==="bag"?undefined:100} step=".01" placeholder="Rate" value={bulkRate} onChange={e=>setBulkRate(e.target.value)}/></label><button type="button" disabled={!bulkRate.trim()||!Number.isFinite(Number(bulkRate))||Number(bulkRate)<=0||(opts.method!=="bag"&&Number(bulkRate)>100)} onClick={applyBulkRate}>Apply to {selectedInterest} selected</button></div>}
            <div className="ag-lc-allocation-table ag-lpb-interest-rows">{shownInterest.map(({block,category})=>{const id=block.bill.id,checked=(opts.interestSelectedIds??[]).includes(id),c=category as InterestCategory;return <div key={id} className="ag-lpb-interest-entry" data-checked={checked}><label className="ag-lpb-interest-row"><input type="checkbox" aria-label={`Add interest to bill ${text(block.bill.no)}`} checked={checked} onChange={e=>set({interestSelectedIds:bulkPrintInterestSelection(opts.interestSelectedIds??[],[id],e.target.checked)})}/><span><b>{text(block.bill.no)||"Number not recorded"}</b><small>{category}{block.bill.sourceFirm?` · ${text(block.bill.sourceFirm)}`:""}{isValidLedgerDate(block.bill.date)?` · ${date(block.bill.date)}`:""}</small></span><strong>{money(block.pending)}</strong><span className="ag-lpb-row-action">{checked?"Selected":"Add interest"}</span></label>{checked&&<div className="ag-lpb-row-rate"><label><span>{opts.method==="bag"?"₹ per bag/month":`Rate % / ${opts.categoryTerms?.[c]?.period==="Annual"?"year":"month"}`}</span><input type="number" aria-label={`Interest rate for bill ${text(block.bill.no)}`} min=".01" max={opts.method==="bag"?undefined:100} step=".01" placeholder="Enter rate" value={rateForBill(id,c)} onChange={e=>setBillRate(id,e.target.value)}/></label><span className="ag-lpb-row-estimate"><small>{block.historicalInterestEstimate?"Old data estimate":"Interest estimate"}</small><b title={block.interestProblem}>{block.interestProblem?"Review":money(block.interest)}</b></span></div>}</div>})}{shownInterest.length===0&&<p className="ag-lpb-interest-empty">{eligibleIds.length?"No matching bills.":"No eligible unpaid bills for this period."}</p>}</div>
          </section>}
          {opts.categoryTerms&&<div className="ag-category-interest">{(["Fertilizer","Seed","Pesticide"] as InterestCategory[]).filter(c=>opts.interestPolicy?.[c]==="all"||(advancedInterest&&opts.interestPolicy?.[c]==="select")).map(c=><section className={`ag-ci-section ag-ci-${c.toLowerCase()}`} key={c}><header className="ag-ci-header"><b>{c} interest</b><small>{money(model.blocks.filter(b=>interestEligibility(b.bill,api.store.products??[],opts.interestPolicy!,opts.interestSelectedIds??[]).category===c).reduce((n,b)=>n+b.interest,0))}</small></header><div className="ag-ci-fields">{opts.method==="bag"?<label><span>₹ per bag/month</span><input aria-label={c+" per bag rate"} type="number" min="0" step=".01" value={opts.categoryBagRates?.[c]??""} onChange={e=>set({categoryBagRates:{...opts.categoryBagRates,[c]:e.target.value}})}/></label>:<><label><span>Rate %</span><input aria-label={c+" print interest rate"} type="number" min=".01" max="100" step=".01" value={opts.categoryTerms![c].rate} onChange={e=>set({categoryTerms:{...opts.categoryTerms!,[c]:{...opts.categoryTerms![c],rate:e.target.value}}})}/></label><label><span>Period</span><select aria-label={c+" print rate period"} value={opts.categoryTerms![c].period} onChange={e=>set({categoryTerms:{...opts.categoryTerms!,[c]:{...opts.categoryTerms![c],period:e.target.value as "Monthly"|"Annual"}}})}><option>Monthly</option><option>Annual</option></select></label>{opts.method==="date"&&(advancedInterest||!!opts.categoryTerms![c].start)&&<label><span>Agreed start override (optional)</span><input aria-label={c+" print start date"} type="date" max={opts.tillDate} value={opts.categoryTerms![c].start} onChange={e=>set({categoryTerms:{...opts.categoryTerms!,[c]:{...opts.categoryTerms![c],start:e.target.value}}})}/></label>}</>}</div></section>)}</div>}
          <button type="button" className="ag-lpb-advanced-interest" aria-expanded={advancedInterest} onClick={()=>setAdvancedInterest(v=>!v)}>{advancedInterest?"Hide advanced options":"Advanced calculation options"} <span>{advancedInterest?"−":"+"}</span></button>
          {advancedInterest&&<div className="ag-lpb-methods" role="group" aria-label="Interest method">
            {([{method:"months",title:"Fixed duration",desc:"Manual future estimate only"},{method:"date",title:"Bill date to today",desc:"Automatic duration for every pending bill"},{method:"bag",title:"Per pending bag",desc:"Per bag per month"}] as const).map(m=><button key={m.method} type="button" aria-pressed={opts.method===m.method} className={opts.method===m.method?"ag-lpb-method active":"ag-lpb-method"} onClick={()=>set({method:m.method})}><span className="ag-lpb-radio">{opts.method===m.method&&<Check size={12}/>}</span><b>{m.title}</b><small>{m.desc}</small></button>)}
          </div>}
          {opts.method==="date"?<div className="ag-lpb-date-range"><div><b><CalendarDays size={15}/> Calculate from</b>{advancedInterest?<div className="ag-lpb-pills" role="group" aria-label="Interest start date">{pill("Bill date",opts.dateBasis==="bill",()=>set({dateBasis:"bill"}))}{pill("Due date",opts.dateBasis==="due",()=>set({dateBasis:"due"}))}</div>:<span className="ag-lpb-date-start">{opts.dateBasis==="bill"?"Each bill date":"Each due date"} <Check size={14}/></span>}</div><label><b>Calculate until</b><input type="date" aria-label="Calculate till" value={opts.tillDate} onChange={e=>set({tillDate:e.target.value})}/></label><small>Each unpaid bill uses its own {opts.dateBasis==="bill"?"bill":"due"} date and the verified pending amount.</small></div>:<>
            {opts.method==="bag"&&!opts.categoryBagRates&&<label className="ag-lpb-inline">₹ / pending bag / month <input inputMode="decimal" aria-label="Rate per pending bag" value={opts.perBag} onChange={e=>set({perBag:cleanNumber(e.target.value)})}/></label>}
            <div className="ag-lpb-field"><b>Duration</b><div className="ag-lpb-pills" role="group" aria-label="Interest duration">{["1","2","3","4","5","6","custom"].map(m=>pill(m==="custom"?"Custom":`${m}m`,opts.months===m,()=>set({months:m}),m))}</div></div>{opts.months==="custom"&&<label className="ag-lpb-inline">Months <input inputMode="decimal" aria-label="Custom months" value={opts.customMonths} onChange={e=>set({customMonths:cleanNumber(e.target.value)})}/></label>}
          </>}
          <small className="ag-lpb-hint ag-lpb-interest-note"><Info size={14}/><span>{opts.method==="date"?"Interest is calculated using actual elapsed days (30-day months for monthly rates), with verified payment history.":model.explanation} <b>Preview only — no ledger changes.</b></span></small>
          {model.problem&&<p role="alert" className="ag-lpb-alert">{model.problem}</p>}
        </>}
        </section>
      </div>
      <section className="ag-lpb-summary" aria-label="Print summary">
        <h3><span className="ag-lpb-section-icon"><ReceiptText size={18}/></span><span>Print summary<small>{model.scopeLabel} · {printSeasonLabel(opts.season,current)}</small></span></h3>
        <div className="ag-lpb-total-hero" data-review={!!model.problem}>
          <span className="ag-lpb-total-icon"><Wallet size={21}/></span>
          <div><small>Total to pay</small><strong>{model.problem?"Review interest":money(model.payable)}</strong><em>{model.problem?"Check the selected options":opts.interestOn?"Includes the interest estimate":"Selected report · no interest added"}</em></div>
        </div>
        <dl className="ag-lpb-breakdown">
          <div><dt><FileText size={15}/> Bills / item lines</dt><dd>{model.billCount} / {model.itemCount}</dd></div>
          <div title={paddyWeightTitle(paddyPeriodKg)}><dt><Scale size={15}/> Paddy purchased (period)</dt><dd>{paddyTonnesLabel(paddyPeriodKg)}</dd></div>
          <div><dt><IndianRupee size={15}/> Net billed</dt><dd>{money(model.totalBilled)}</dd></div>
          <div className="ag-lpb-line-paid"><dt><CircleCheck size={15}/> Paid / settled</dt><dd>{money(model.settled)}</dd></div>
          <div className="ag-lpb-line-pending"><dt><Clock3 size={15}/> Bill pending</dt><dd>{money(model.pending)}</dd></div>
          {model.accountAdjustment!==0&&<div><dt><Wallet size={15}/> Account adjustment</dt><dd>{money(model.accountAdjustment)}</dd></div>}
          <div className="ag-lpb-line-interest"><dt><Percent size={15}/> Interest (preview)</dt><dd>{model.problem?"—":money(model.interest)}</dd></div>
        </dl>
        <div className="ag-lpb-counts"><span className="ag-lpb-good"><CircleCheck size={12}/>{model.paidCount} paid</span><span className="ag-lpb-partial"><Clock3 size={12}/>{model.partialCount} partial</span><span className="ag-lpb-pending"><AlertCircle size={12}/>{model.pendingCount} pending</span>{model.cancelledCount>0&&<span>{model.cancelledCount} cancelled</span>}{model.excludedCancelled>0&&<span>{model.excludedCancelled} cancelled excluded</span>}{opts.interestOn&&opts.method==="bag"&&<span>{model.pendingBags===null?"Pending bags unknown":`${model.pendingBags} verified pending bags`}</span>}</div>
        {model.accountAdjustment!==0&&<p className="ag-lpb-hint"><Info size={13}/> Account adjustment applies to all seasons only.{model.historical?" Historical difference; not reconciled.":""}</p>}
        {model.historical&&<p className="ag-lpb-hint ag-lpb-warning"><AlertCircle size={14}/> {model.blocks.some(b=>b.historicalInterestEstimate)?"Old Data interest uses recorded fully unpaid bills. Verify balances before collecting.":"Historical reference only. Reconcile before collecting or requesting payment."}</p>}
        {opts.payments&&model.unlinkedPayments>0&&<p className="ag-lpb-hint ag-lpb-warning"><Info size={14}/> Some payment allocations were not recorded. No invoice allocation is inferred.</p>}
        <p className="ag-lpb-preview-note"><Printer size={14}/> Review paper size and print design in the next step. This does not save a payment.</p>
      </section>
    </div>
  </Modal>;
}
