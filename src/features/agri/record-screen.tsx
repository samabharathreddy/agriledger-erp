import {receiptPrintStore} from "./receipt-account-view";
import {aadhaarReferenceProblem} from "./aadhaar-reference";
import {historicalLoanProblem,historicalLoanEditProblem,historicalLoanReversalProblem} from "./historical-loan";
import {historicalCropSourceFirms} from "./crop-intake-model";
import {historicalReceiptReversalProblem} from "./historical-payment";
import { PurchaseBillEntry } from "./purchase-bill-entry";
import { purchaseProblem, purchasePaymentProblem } from "./purchase-bill-model";
import { isPaddyReceipt, paddyOf, cropName, paddyPayoutProblem, PADDY_PAYOUT_MODES } from "./paddy-settlement";
import { receiptNumber, eligibleReceiptBills, receiptAttachments, receiptPossibleRepeat } from "./payment-receipt";
import { ReceiptDocuments } from "./receipt-documents";
import { CollectModal } from "./inside-ledger";
import { PaymentInRegister, PaymentInFarmerPicker } from "./payment-in-register";
import {isActiveReceipt} from "./payment-in-register-model";
import {PaymentReceiptDetail} from "./payment-receipt-detail";
import { isHistoricalPaymentIn } from "./vyapar-test-data";
import { farmerProfileProblem, farmerDeleteProblem, farmerPostingProblem, cashAdvanceProblem, cashLentCorrectionProblem, saleFarmerPostingProblem } from "./farmer-safeguards";
import { receiptReversalProblem, receiptPostingProblem, ledgerBill } from "./farmer-ledger-model";
import { CheckCircle2, ClipboardList, Coins, Minus, PackageCheck, Plus, Printer, Search, Trash2, Undo2, Banknote, ArrowDownLeft, Wallet, ShieldCheck, CalendarClock, HandCoins } from "lucide-react";
import type { ReactNode } from "react";
import { useEffect, useMemo, useRef, useState } from "react";
import { date as fmtDate, daysUntil, lineTax, lineTaxable, linesOf, money, nextNumber, num, text, todayIso, totalsOf, uid , displayPartyName } from "./format";
import { actionsFor } from "./actions";
import { buildDoc, listDoc, openPaymentReceiptPdf } from "./print";
import type { ScreenProps } from "./shell";
import type { AgriStore } from "./store";
import type { Column, Field, Line, ModuleDef, Row, Section } from "./types";
import { Cell, Drawer, Empty, FieldControl, RowMenu, Stats } from "./ui";
import { prepareSalesReturn, returnAvailability, returnDraftLines, returnInvoice, returnStockErrors, historicalReturnReversalProblem, returnCommitMatches, returnRegisterAmount, RETURN_SETTLEMENT_COLUMNS, returnLineAtQuantity, historicalRestockProblem, recordedCropAllocation, returnedGoodsSaleableProblem, roundMoney, RETURN_REASONS, RETURN_SETTLEMENTS, type ReturnLine } from "./return-plan";
import "./return-quality.css";
import "./cash-lent.css";
import { cashLentBalanceImpact,cashLentInterestEstimate,cashLentTermsProblem } from "./cash-lent-model";

type Values = Record<string, unknown>;

const visibleSections = (sections: Section[], values: Values) =>
  sections.filter((section) => !section.showIf || section.showIf(values));

const visibleFields = (section: Section, values: Values) =>
  section.fields.filter((field) => !field.showIf || field.showIf(values));

const blankValues = (module: ModuleDef, rows: Row[]): Values => {
  const values: Values = {};
  (module.sections ?? []).forEach((section) =>
    section.fields.forEach((field) => {
      if (field.initial !== undefined) values[field.key] = field.initial;
      else if (field.type === "lines") values[field.key] = [];
      else if (field.type === "toggle") values[field.key] = false;
      else values[field.key] = "";
    }),
  );
  if (module.idPrefix && module.numberKey) values[module.numberKey] = nextNumber(rows, module.numberKey, module.idPrefix);
  return values;
};

/** Checks only the fields that are on screen, so hidden category fields never block saving. */
const validate = (module: ModuleDef, values: Values): Record<string, string> => {
  const errors: Record<string, string> = {};
  visibleSections(module.sections ?? [], values).forEach((section) =>
    visibleFields(section, values).forEach((field: Field) => {
      const value = values[field.key];
      if (field.type === "lines") {
        const lines = Array.isArray(value) ? (value as Line[]) : [];
        if (field.required && lines.length === 0) errors[field.key] = "Add at least one item.";
        else if (lines.some((line) => !line.product)) errors[field.key] = "Choose a product on every line, or remove the empty line.";
        else if (lines.some((line) => num(line.qty) <= 0)) errors[field.key] = "Quantity must be more than zero on every line.";
        return;
      }
      if (field.required && text(value).trim() === "") errors[field.key] = `Enter the ${field.label.toLowerCase()}.`;
      else if (field.required && field.type === "money" && num(value) <= 0) errors[field.key] = "Enter an amount more than zero.";
    }),
  );
  if ((module.id === "sales-invoices" || module.id === "purchase-bills") && num(values.paid) > totalsOf(values).total) {
    errors.paid = `This is more than the bill total of ${money(totalsOf(values).total)}.`;
  }
  if (module.id==="customers") { const issue=aadhaarReferenceProblem(values.aadhaarLast4);if(issue)errors.aadhaarLast4=issue; }
  if (module.id === "products" && num(values.mrp) > 0 && num(values.sellPrice) > num(values.mrp)) {
    errors.sellPrice = "Selling price is above MRP. Selling above MRP is not allowed.";
  }
  if (text(values.expiryDate) && text(values.mfgDate) && daysUntil(values.expiryDate, text(values.mfgDate)) <= 0) {
    errors.expiryDate = "Expiry date must be after the manufacturing date.";
  }
  return errors;
};

function FormBody({
  module,
  values,
  errors,
  onChange,
  api,
}: {
  module: ModuleDef;
  values: Values;
  errors: Record<string, string>;
  onChange: (key: string, value: unknown) => void;
  api: AgriStore;
}) {
  return (
    <>
      {visibleSections(module.sections ?? [], values).map((section) => (
        <section className="ag-form-section" key={section.title}>
          <header>
            <h3>{section.title}</h3>
            {section.description && <p>{section.description}</p>}
          </header>
          <div className="ag-form-grid">
            {visibleFields(section, values).map((field) => (
              <FieldControl
                key={field.key}
                field={field}
                value={values[field.key]}
                error={errors[field.key]}
                store={api.store}
                onChange={(value) => onChange(field.key, value)}
              />
            ))}
          </div>
        </section>
      ))}
    </>
  );
}


function CashLentForm({module,values,errors,onChange,api,isNew}:{module:ModuleDef;values:Values;errors:Record<string,string>;onChange:(key:string,value:unknown)=>void;api:AgriStore;isNew:boolean}){
 const farmer=(api.store.customers??[]).find(r=>r.name===values.customer&&(text(r.firmId)||"main")===(api.firmId||"main")&&(api.bulkTest?r.sourceImport===true:r.sourceImport!==true));
 const sourceFirms=api.bulkTest&&farmer?historicalCropSourceFirms(api.store,farmer):[];
 const before=!isNew?(api.store["cash-advances"]??[]).find(r=>r.id===values.id):null;
 const principal=Math.max(0,num(values.amount));
 const impact=cashLentBalanceImpact(num(farmer?.balance),principal,before&&before.customer===values.customer?num(before.amount):0);
 const estimate=cashLentInterestEstimate(values);
 const signed=(v:number)=>`${money(Math.abs(v))} ${v<0?"Cr":"Dr"}`;
 const termsProblem=cashLentTermsProblem(values,todayIso());
 return <div className="ag-cl-form"><div className="ag-cl-hero"><span className="ag-cl-hero-icon"><Banknote size={27}/></span><div><b>Farmer cash debit</b><small>Record principal disbursed, not a product sale.</small></div><span className="ag-cl-tag"><ShieldCheck size={14}/> Non-invoice</span></div>
   {farmer&&<div className="ag-cl-impact" aria-label="Farmer account impact"><article><span><Wallet size={16}/> Before debit</span><b>{signed(impact.before)}</b></article><article><span><ArrowDownLeft size={16}/> Principal lent</span><b>{money(impact.debit)}</b></article><article><span><HandCoins size={16}/> Balance after</span><b>{signed(impact.after)}</b></article></div>}
   <FormBody module={module} values={values} errors={errors} onChange={onChange} api={api}/>
   {api.bulkTest&&<label className="ag-form-section"><span>Source firm *</span><FieldControl field={{key:"sourceFirm",label:"Source firm",type:"select",options:sourceFirms,required:true}} value={text(values.sourceFirm)} store={api.store} onChange={v=>onChange("sourceFirm",v)}/></label>}
   <div className="ag-cl-interest"><span><CalendarClock size={19}/></span><div><b>Interest illustration</b>{estimate&&num(values.interestRate)>0&&!termsProblem?<><strong>{money(estimate.interest)} <small>over {estimate.days} days</small></strong><p>Principal + illustrated interest: {money(estimate.total)}. Assumes no repayments, {values.interestPeriod==="Monthly"?"30-day month":"365-day year"}, simple interest.</p></>:<p>{num(values.interestRate)>0?"Enter a valid rate period and return date to preview.":"No agreed interest entered."}</p>}<small>Only principal is posted. Review actual repayments and interest at season settlement.</small></div></div>
 </div>;
}

/* ------------------------------------------------------------------ */
/* Sales return — dedicated best screen (not the old generic form)     */
/* ------------------------------------------------------------------ */

function ReturnForm({values,errors,onChange,api,isNew,onSave,onClose}:{
  values:Values; errors:Record<string,string>; onChange:(key:string,value:unknown)=>void; api:AgriStore; isNew:boolean; onSave:(preview?:boolean)=>void; onClose:()=>void;
}) {
  const invoices=(api.store["sales-invoices"]??[]).filter(r=>r.status!=="Cancelled"&&r.status!=="Draft"&&(!r.billKind||r.billKind==="sale"));
  const invoice=returnInvoice(api.store,values);
  const customer=(api.store.customers??[]).find(r=>text(r.name)===text(invoice?.customer||values.customer));
  const historical=!isNew && values.ledgerAmount===undefined;
  const lines=linesOf(values) as ReturnLine[];
  const availability=invoice?returnAvailability(api.store,invoice,text(values.id)||undefined):[];
  const quote=prepareSalesReturn(api.store,values,{requireDetails:false,validateStock:false,isNew});
  const historicalTotals=historical?totalsOf(values):undefined;
  const total=historicalTotals?.total??quote.total??0, gross=historicalTotals?historicalTotals.taxable+historicalTotals.tax:quote.gross??0, discount=historicalTotals?num(values.discount):quote.discount??0;
  const dueBefore=quote.dueBefore??0,dueReduction=quote.dueReduction??0,dueAfter=quote.dueAfter??0,credit=quote.creditAmount??0,refund=quote.refundAmount??0;
  const creditOnly=invoice?.sourceImport===true&&total<=dueBefore+.005;
  const cropPaid=!!invoice&&invoice.sourceImport===true&&recordedCropAllocation(api.store,invoice)>0;
  const firmCreditOnly=invoice?.sourceImport===true&&!creditOnly&&!cropPaid&&num(prepareSalesReturn(api.store,{...values,refundMode:"Cash refund"},{requireDetails:false,validateStock:false,isNew}).refundAmount)<=.005;
  const creditSettlementOnly=creditOnly||cropPaid||firmCreditOnly;
  const stockCondition=invoice?.sourceImport===true?returnedGoodsSaleableProblem(api.store,invoice,lines.filter(l=>num(l.qty)>0),text(values.date),text(values.reason)):"";
  useEffect(()=>{if(!isNew||invoice?.sourceImport!==true)return;if(creditSettlementOnly&&values.refundMode!=="Adjust in ledger")onChange("refundMode","Adjust in ledger");if(stockCondition&&values.restock)onChange("restock",false);},[isNew,invoice?.id,creditSettlementOnly,stockCondition,values.refundMode,values.restock]);
  const settlement=creditSettlementOnly?"Adjust in ledger":text(values.refundMode)||"Adjust in ledger";
  const returnQty=lines.reduce((s,l)=>s+num(l.qty),0);
  const selectedLines=lines.filter(l=>num(l.qty)>0).length;
  const grossTaxable=roundMoney((quote.row?linesOf(quote.row):lines).reduce((sum,line)=>sum+lineTaxable(line),0));
  const grossTax=roundMoney((quote.row?linesOf(quote.row):lines).reduce((sum,line)=>sum+lineTax(line),0));
  const canSave=!historical&&selectedLines>0&&!(creditSettlementOnly&&values.refundMode!=="Adjust in ledger")&&!(stockCondition&&values.restock);
  const selectedInvoice=text(invoice?.id);
  const fullyReturned=!!invoice && availability.every(a=>a.remaining<=0);
  const changeLine=(index:number,qty:number)=>{
    const max=availability.find(a=>a.index===Number(lines[index]?.sourceLineIndex))?.remaining??0;
    onChange("lines",lines.map((l,i)=>{if(i!==index)return l;const a=availability.find(v=>v.index===l.sourceLineIndex);const q=Math.round(Math.min(max,Math.max(0,qty))*1e6)/1e6;return {...(a?returnLineAtQuantity(a.line,q,a.returned):{...l,qty:q}),sourceLineIndex:l.sourceLineIndex};}));
  };
  const pickInvoice=(id:string)=>{
    const picked=invoices.find(r=>r.id===id);
    onChange("invoiceId",picked?.id??"");
    onChange("invoiceNo",text(picked?.no));
    onChange("customer",text(picked?.customer));
    onChange("firmId",text(picked?.firmId));
    onChange("lines",picked?returnDraftLines(api.store,picked):[]);if(picked?.sourceImport===true)onChange("restock",true);
  };
  const markAll=(all:boolean)=>onChange("lines",lines.map(l=>{const a=availability.find(x=>x.index===l.sourceLineIndex);return {...(a?returnLineAtQuantity(a.line,all?a.remaining:0,a.returned):{...l,qty:0}),sourceLineIndex:l.sourceLineIndex};}));
  const pickReason=(reason:string)=>{
    onChange("reason",reason);
    if(["Damaged pack","Leaking pack","Expired stock"].includes(reason))onChange("restock",false);
  };
  const err=(key:string)=>errors[key]?<em className="ag-field-error">{errors[key]}</em>:null;
  const detailCard=(<section className="ag-return-card ag-rq-details">
        <div className="ag-rq-card-title"><span><ClipboardList size={18}/></span><div><h3>Return details</h3><small>Original customer and bill are kept linked throughout.</small></div></div>
        <div className="ag-return-grid">
          <label>Original invoice <strong>*</strong>
            <select value={selectedInvoice} disabled={!isNew||historical} onChange={e=>pickInvoice(e.target.value)}>
              <option value="">Select invoice…</option>{invoices.map(r=><option key={r.id} value={r.id}>{text(r.no)} · {displayPartyName(r.customer)} · {money(totalsOf(r).total)}</option>)}
            </select>{err("invoiceNo")}
          </label>
          <label>Farmer / customer<input value={text(invoice?.customer||values.customer)} readOnly placeholder="Loaded from invoice" />{err("customer")}</label>
          <label>Credit note number <strong>*</strong><input value={text(values.no)} onChange={e=>onChange("no",e.target.value)} disabled={historical}/>{err("no")}</label>
          <label>Return date <strong>*</strong><input type="date" min={text(invoice?.date).slice(0,10)||undefined} max={todayIso()} value={text(values.date)} onChange={e=>onChange("date",e.target.value)} disabled={historical}/>{err("date")}</label>
        </div>
        <p className="ag-rq-label">Reason for return <strong>*</strong></p>
        <div className="ag-return-reasons" role="group" aria-label="Return reason">
          {RETURN_REASONS.map(reason=><button key={reason} type="button" disabled={historical} aria-pressed={values.reason===reason} className={values.reason===reason?"ag-on":""} onClick={()=>pickReason(reason)}>{reason}</button>)}
        </div>{err("reason")}
        <label className="ag-rq-note-label">Notes / condition <textarea value={text(values.notes)} onChange={e=>onChange("notes",e.target.value)} disabled={historical} placeholder="Optional details about item condition or reason..." rows={2}/></label>
      </section>);
  return (
    <div className="ag-return ag-return-quality" data-new={isNew}>
      <div className="ag-rq-workspace">
        <div className="ag-rq-workmain">
          <section className="ag-rq-source">
            <div className="ag-return-hero">
              <span className="ag-return-hero-icon"><Undo2 size={26}/></span>
              <div className="ag-return-hero-main"><small>ORIGINAL SALE / SALES RETURN</small>
                <b>{text(invoice?.customer||values.customer)||"Select original invoice"}</b>
                <span>{invoice?text(invoice.no)+" · "+fmtDate(invoice.date)+(invoice.sourceImport===true&&invoice.sourceFirm?" · "+text(invoice.sourceFirm):""):"Choose a farmer’s sale"}{customer?.village? ` · ${text(customer.village)}`:""}{customer?.phone? ` · ${text(customer.phone)}`:""}</span>
              </div>
              {invoice&&<span className="ag-rq-source-status">{text(invoice.status)||"Original sale"}</span>}
            </div>
            {invoice&&<section className="ag-return-bill">
        <div><small>Original bill</small><b>{money(totalsOf(invoice).total)}</b><small>{fmtDate(invoice.date)}</small></div>
        <div><small>{invoice.sourceImport===true?"Settled":"Paid"}</small><b>{money(invoice.sourceImport===true?ledgerBill(invoice).settled:invoice.paid)}</b><small>Against original sale</small></div>
        <div><small>Earlier credit notes</small><b>{money(quote.priorCredit??0)}</b><small>Already returned</small></div>
        <div><small>Invoice balance before</small><b className="ag-return-due">{money(dueBefore)}</b><small>Due before this credit note</small></div>
      </section>}
          </section>
          {historical&&<p className="ag-rq-warning" role="alert">Historical return — posting details are unavailable. You can view and print it; changing or deleting it requires reconciliation first.</p>}
          {!invoice&&detailCard}
          <section className="ag-return-card ag-rq-items">
        <div className="ag-return-card-head"><div className="ag-rq-card-title"><span><PackageCheck size={18}/></span><div><h3>Items to return</h3><small>Original batch and price are locked. Choose only the quantity received.</small></div></div>
          <div className="ag-rq-bulk"><button type="button" disabled={!invoice||fullyReturned||historical} onClick={()=>markAll(true)}>Return all remaining</button><button type="button" disabled={!invoice||historical} onClick={()=>markAll(false)}>Clear quantities</button></div>
        </div>
        {errors.lines&&<p className="ag-field-error" role="alert">{errors.lines}</p>}
        {fullyReturned&&<p className="ag-rq-warning">All original items have already been returned. No further quantity is available.</p>}
        <div className="ag-return-lines">
          {lines.map((line,index)=>{
            const avail=availability.find(a=>a.index===line.sourceLineIndex),max=avail?.remaining??0;
            const amount=roundMoney(lineTaxable(line)+lineTax(line));
            return <article className={`ag-return-line ${num(line.qty)>0?"ag-rq-line-active":""}`} key={line.sourceLineIndex??index}>
              <div className="ag-return-product"><b>{line.product}</b><small>{line.batch?`Batch ${line.batch}`:"No batch"}{line.expiry?` · Exp ${fmtDate(line.expiry)}`:""}{line.unit?` · ${line.unit}`:""}</small>
                <div className="ag-rq-quantity-meta"><span>Sold <b>{avail?.sold??0}</b></span><span>Returned <b>{avail?.returned??0}</b></span><span>Available <b>{max}</b></span></div>
              </div>
              <div className="ag-return-rate"><small>Original rate</small><b>{money(line.rate)}</b>{num(line.gst)>0&&<small>+ GST {num(line.gst)}%</small>}</div>
              <div className="ag-return-qty"><small>Return qty</small><span>
                <button type="button" aria-label={`Decrease return qty for ${line.product}`} disabled={historical||num(line.qty)<=0} onClick={()=>changeLine(index,num(line.qty)-1)}><Minus size={15}/></button>
                <input aria-label={`Return qty for ${line.product}`} type="number" step="any" min={0} max={max} disabled={historical||max<=0} value={num(line.qty)} onChange={e=>changeLine(index,num(e.target.value))}/>
                <button type="button" aria-label={`Increase return qty for ${line.product}`} disabled={historical||num(line.qty)>=max} onClick={()=>changeLine(index,num(line.qty)+1)}><Plus size={15}/></button>
              </span><button type="button" className="ag-rq-max" disabled={historical||max<=0} onClick={()=>changeLine(index,max)}>Use {max}</button></div>
              <div className="ag-return-amount"><small>Gross value</small><b>{money(amount)}</b></div>
              <button type="button" disabled={historical||num(line.qty)<=0} className="ag-return-remove" aria-label={`Clear return quantity for ${line.product}`} onClick={()=>changeLine(index,0)}><Trash2 size={16}/></button>
            </article>;
          })}
          {!lines.length&&<p className="ag-return-empty">Choose an original invoice to load the items, batches, rates and available quantities.</p>}
        </div>
      </section>
          {invoice&&detailCard}
          <section className="ag-return-card ag-rq-settlement">
        <div className="ag-rq-card-title"><span><Coins size={18}/></span><div><h3>Settlement & stock</h3><small>Invoice due is reduced first. Only the paid portion becomes a refund or carried credit.</small></div></div>
        <div className="ag-return-settle" role="group" aria-label="Return settlement mode">
          {RETURN_SETTLEMENTS.map(mode=><button key={mode} type="button" disabled={historical||creditSettlementOnly&&mode!=="Adjust in ledger"} aria-pressed={settlement===mode} className={settlement===mode?"ag-on":""} onClick={()=>onChange("refundMode",mode)}><b>{mode}</b><small>{mode==="Adjust in ledger"?(creditOnly?"Reduce unpaid bill balance":"Keep excess as farmer credit"):"Record excess as "+mode.toLowerCase()}</small></button>)}
        </div>{cropPaid&&<p className="ag-rq-warning">Crop value was adjusted, not cash received. Keep as farmer credit or reverse the crop receipt first.</p>}{firmCreditOnly&&<p className="ag-rq-warning">This return restores firm credit, not money received. No cash, UPI or bank refund is payable.</p>}{err("refundMode")}
        {refund>0&&settlement!=="Cash refund"&&<label className="ag-rq-note-label">Refund reference <input value={text(values.refundReference)} onChange={e=>onChange("refundReference",e.target.value)} disabled={historical} placeholder={invoice?.sourceImport===true?"Refund transaction reference (required)":"UPI / bank transaction reference (optional)"} />{err("refundReference")}</label>}
        <div className="ag-return-restock"><span><b>Return to saleable stock</b><small>Increases product and original batch stock. Leave off for damaged, opened or expired items.</small></span>
          <button type="button" role="switch" aria-label="Return to saleable stock" aria-checked={Boolean(values.restock&&!stockCondition)} disabled={historical||!!stockCondition} className={values.restock&&!stockCondition?"ag-on":""} onClick={()=>onChange("restock",!values.restock)}><i/></button>
        </div>{stockCondition&&<p className="ag-rq-warning">{stockCondition}</p>}{invoice?.sourceImport===true&&<p className="ag-rq-warning">Imported test bill: return credit updates pending dues. Saleable stock is tracked separately for its source firm; an unknown opening remains pending. {historicalRestockProblem(api.store,invoice,lines.filter(l=>num(l.qty)>0))||""}</p>}{err("restock")}</section>
        </div>
        <aside className="ag-return-card ag-rq-summary-panel" aria-label="Return summary">
          <div className="ag-rq-summary-heading"><span className="ag-rq-summary-icon"><Coins size={21}/></span><div><small>LIVE CALCULATION</small><h3>Return summary</h3></div><span className="ag-rq-reference">{text(values.no)||"New return"}</span></div>
          <dl className="ag-return-summary">
          <div><dt>Items returning</dt><dd>{selectedLines} {selectedLines===1?"item":"items"} · {returnQty} qty</dd></div><div><dt>Taxable value (before adjustments)</dt><dd>{money(grossTaxable)}</dd></div><div><dt>GST (before adjustments)</dt><dd>{money(grossTax)}</dd></div><div><dt>Gross returned value</dt><dd>{money(gross)}</dd></div>
          {Math.abs(roundMoney(discount))>0&&<div><dt>Original discount / rounding share</dt><dd>{discount>=0?"− ":"+ "}{money(Math.abs(discount))}</dd></div>}
          <div className="ag-rq-total"><dt>NET CREDIT NOTE <small>{selectedLines?"Ready to review":"Select return quantity"}</small></dt><dd>{money(total)}</dd></div>
          {historical?<div><dt>Historical settlement allocation</dt><dd>Not recorded</dd></div>:<>
            <div><dt>Invoice due reduced</dt><dd>− {money(dueReduction)}</dd></div>
            <div><dt>Credit carried to farmer ledger</dt><dd>{money(credit)}</dd></div>
            <div><dt>Refund to record</dt><dd>{money(refund)}</dd></div>
            {!historical&&<div className="ag-rq-stock"><dt>Stock after posting</dt><dd>{values.restock?`+ ${returnQty} saleable qty`:"No saleable restock"}</dd></div>}{invoice&&<div className="ag-return-summary-due"><dt>Original invoice due after return</dt><dd>{money(dueAfter)}</dd></div>}
          </>}
        </dl>
          <p className="ag-rq-foot-tip"><CheckCircle2 size={16}/> Nothing is posted until you save. Invoice, stock and ledger update together.</p>
          {isNew&&<div className="ag-rq-summary-actions"><button type="button" className="ag-rq-save" disabled={!canSave} onClick={()=>onSave()}><Undo2 size={18}/> Save return <b>{money(total)}</b></button><div><button type="button" className="ag-rq-print" disabled={!canSave} onClick={()=>onSave(true)}><Printer size={16}/> Save &amp; preview</button><button type="button" className="ag-rq-cancel" onClick={onClose}>Cancel</button></div></div>}
        </aside>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* List + add/edit drawer                                              */
/* ------------------------------------------------------------------ */

export interface RecordsScreenProps extends ScreenProps {
  module: ModuleDef;
  /** Set by the shell when another screen asks for "new record" straight away. */
  openNew?: boolean;
  onOpened?: () => void;
  /** Extra filter from a wrapping screen, e.g. the date range on Sales invoices. */
  filter?: (row: Row) => boolean;
  /** Shown in place of the standard stats strip. */
  above?: ReactNode;
  /** Extra controls placed in the toolbar, before the search box. */
  toolbarExtra?: ReactNode;
  /** Replaces the "New …" button in the page head. */
  primary?: { label: string; onClick: () => void };
  /** When given, clicking a row opens this instead of the edit form. */
  onRowOpen?: (row: Row) => void;
  /** Open the edit form for this record id as soon as the screen shows. */
  openEditId?: string;
  /** Words describing the active outer filter, printed on the list. */
  filterLabel?: string;
}

/** Collapse duplicate product catalogue rows for display only. Original records stay saved. */
const uniqueProductRows = (rows: Row[]): Row[] => {
  const groups = new Map<string, Row[]>();
  rows.forEach((row) => {
    const name = text(row.name).trim().replace(/\\s+/g, " ").toLocaleLowerCase();
    const pack = text(row.packSize).trim().replace(/\\s+/g, " ").toLocaleLowerCase();
    const unit = text(row.unit).trim().toLocaleLowerCase();
    const category = text(row.category).trim().toLocaleLowerCase();
    const key = [name, pack, unit, category].join("::");
    const group = groups.get(key) ?? [];
    group.push(row);
    groups.set(key, group);
  });
  return [...groups.values()].map((group) => {
    if (group.length === 1) return group[0];
    const first = group[0];
    const brands = [...new Set(group.map((row) => text(row.brand).trim()).filter(Boolean))];
    return {
      ...first,
      stock: group.reduce((total, row) => total + num(row.stock), 0),
      brand: brands.join(", "),
      duplicateCount: group.length,
      duplicateProductIds: group.map((row) => row.id),
    };
  });
};

export function RecordsScreen(props: RecordsScreenProps) {
  const { module, api, notify, go, ui, openNew, prefill, onOpened, filter, above, toolbarExtra, primary, onRowOpen, openEditId, filterLabel } = props;
  const savedRows = (api.store[module.id] ?? []).filter(r=>module.id!=="cash-advances"||(api.bulkTest?r.historicalTest===true||r.sourceImport===true:r.historicalTest!==true&&r.sourceImport!==true));
  // Group duplicate product names in the catalogue without deleting or merging source records.
  const rows = module.id === "products" ? uniqueProductRows(savedRows) : savedRows;
  const columns:Column[] = useMemo(()=>{
    const base=module.columns??[];
    if(module.id!=="sales-returns"||!api.bulkTest)return base;
    return base.flatMap(column=>column.key==="no"?[{...column,subKey:undefined},{key:"invoiceNo",label:"Original invoice",kind:"strong"},{key:"sourceFirm",label:"Source firm",kind:"text"}] as Column[]:[column]);
  },[module.columns,module.id,api.bulkTest]);
  const [query, setQuery] = useState(()=>module.id==="sales-returns"?text(prefill?.returnInvoiceQuery):"");
  const [tab, setTab] = useState("All");
  const [editing, setEditing] = useState<{ values: Values; isNew: boolean } | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [receiptUploadBusy, setReceiptUploadBusy]=useState(false);
  const [receiptCollectCustomer,setReceiptCollectCustomer]=useState("");
  const [receiptCollectFarmerId,setReceiptCollectFarmerId]=useState("");
  const [receiptCollectInvoice,setReceiptCollectInvoice]=useState("");
  const [pendingPurchase,setPendingPurchase]=useState<{id:string;print:boolean;module:"purchase-bills"|"supplier-payments"}|null>(null);
  const [purchasePage,setPurchasePage]=useState(1);const [purchasePageSize,setPurchasePageSize]=useState(12);
  const purchaseLock=useRef(false);
  const [pendingReturn,setPendingReturn]=useState<{row:Row;isNew:boolean;print:boolean}|null>(null);
  const [pendingFarmerRecord,setPendingFarmerRecord]=useState<{row:Row;kind:"create"|"update"|"delete";print?:boolean}|null>(null);
  const returnLock=useRef(false);
  /** Click a column heading to sort by it; click again to reverse. */
  const [sort, setSort] = useState<{ key: string; down: boolean } | null>(null);
  const [selectedProduct, setSelectedProduct] = useState<Row | null>(null);
  const [seasonSel, setSeasonSel] = useState(module.id==="purchase-bills"?"All seasons":"Rabi 2026-27");
  const [productTab, setProductTab] = useState<"Overview" | "Manufacturers & Batches" | "Transactions">("Overview");

  // Opened from a shortcut elsewhere (for example "Receive payment" on an invoice).
  // Values handed over by that screen are laid over the blank form.
  useEffect(() => {
    if (!openNew) return;
    const blank = blankValues(module, api.store[module.id] ?? []);
    const given = Object.fromEntries(Object.entries(prefill ?? {}).filter(([, value]) => value !== undefined));
    setErrors({});
    const values={...blank,...given,...(module.id==="purchase-bills"?{purchaseStockMode:given.grnNo?"receipt":"direct",payMode:"Cash",reference:"",paymentDate:given.paymentDate??todayIso()}:{})};
    if(module.id==="receipts"){setReceiptCollectCustomer(text(given.customer));setReceiptCollectFarmerId(text(given.customerId));setReceiptCollectInvoice(text(given.againstInvoice));setEditing({values,isNew:true});onOpened?.();return;}
    if(module.id==="sales-returns"){
      const source=returnInvoice(api.store,values);
      Object.assign(values,{lines:source?returnDraftLines(api.store,source):[], ...(source?{invoiceId:source.id,invoiceNo:source.no,customer:source.customer,firmId:source.firmId,...(source.sourceImport===true?{restock:true}:{} )}:{}),reason:"",status:"Pending"});
    }
    setEditing({ values, isNew: true });
    onOpened?.();
    // Runs only when the shortcut flag flips; the other values are read once on purpose.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openNew]);

  useEffect(() => {
    const target = openEditId ? (api.store[module.id] ?? []).find((row) => row.id === openEditId) : undefined;
    if(target){
      if(module.id==="sales-returns"&&target.status==="Reversed"){const doc=buildDoc(module.id,target,api.store);if(doc)ui.print(doc);return;}
      
      const values={...blankValues(module,[]),...target};
      if(module.id==="sales-returns"){const source=returnInvoice(api.store,values);if(source)Object.assign(values,{invoiceId:source.id,...(target.ledgerAmount!==undefined?{lines:returnDraftLines(api.store,source,target)}:{})});}
      setEditing({values,isNew:false});
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openEditId]);

  const searchKeys = module.searchKeys ?? [...columns.map((column) => column.key),...(module.id==="sales-returns"?["invoiceNo"]:module.id==="receipts"?["reference","againstInvoice"]:[])];
  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const list = rows.filter((row) => {
      if (filter && !filter(row)) return false;
      if (module.tabs && tab !== "All" && text(row[module.tabs.key]) !== tab) return false;
      if (["purchase-bills","e-invoices"].includes(module.id) && seasonSel !== "All seasons" && row.date) { const d=text(row.date); const y=Number(d.slice(0,4)),m=Number(d.slice(5,7)); const sn=m>=11?`Rabi ${y}-${String(y+1).slice(2)}`:m<=3?`Rabi ${y-1}-${String(y).slice(2)}`:`Kharif ${y}`; if (sn!==seasonSel) return false; }
      if (!needle) return true;
      return searchKeys.some((key) => text(row[key]).toLowerCase().includes(needle))||(module.id==="receipts"&&Array.isArray(row.postedAllocations)&&row.postedAllocations.some(a=>text(a.no).toLowerCase().includes(needle)));
    });
    // Anything with an expiry date is most useful soonest-first.
    if (sort) {
      const column = columns.find((entry) => entry.key === sort.key);
      const value = (row: Row): number | string =>
        column?.kind === "linesTotal" ? totalsOf(row).total
        : column?.kind === "due" ? Math.max(0, totalsOf(row).total - num(row.paid))
        : column?.kind === "money" || column?.kind === "number" ? module.id==="sales-returns"&&RETURN_SETTLEMENT_COLUMNS.includes(sort.key as typeof RETURN_SETTLEMENT_COLUMNS[number])?returnRegisterAmount(row,sort.key)??0:num(row[sort.key])
        : text(row[sort.key]).toLowerCase();
      return [...list].sort((a, b) => {
        const [x, y] = [value(a), value(b)];
        const order = typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y));
        return sort.down ? -order : order;
      });
    }
    const expiryKey = columns.find((column) => column.kind === "expiry")?.key;
    return expiryKey ? [...list].sort((a, b) => daysUntil(a[expiryKey]) - daysUntil(b[expiryKey])) : list;
  }, [rows, query, tab, module.tabs, module.id, seasonSel, searchKeys, columns, filter, sort]);

  // Tab counts follow the outer filter, so "Paid 12" means 12 in the chosen period.
  const scoped = rows.filter(row=>{
    if(filter&&!filter(row))return false;
    if(module.id==="purchase-bills"&&seasonSel!=="All seasons"){const d=text(row.date),y=Number(d.slice(0,4)),m=Number(d.slice(5,7));const sn=m>=11?`Rabi ${y}-${String(y+1).slice(2)}`:m<=3?`Rabi ${y-1}-${String(y).slice(2)}`:`Kharif ${y}`;return sn===seasonSel;}
    return true;
  });
  const hasLines = (module.sections ?? []).some((section) => section.fields.some((field) => field.type === "lines"));
  const returnQuote=editing&&module.id==="sales-returns"?prepareSalesReturn(api.store,editing.values,{requireDetails:false,validateStock:false,isNew:editing.isNew}):undefined;
  const totals = editing ? module.id==="sales-returns" && (editing.isNew||editing.values.ledgerAmount!==undefined) ? {total:returnQuote?.total??0} : totalsOf(editing.values) : null;

  const startNew = () => {
    if(module.id==="receipts"){setReceiptCollectCustomer("");setReceiptCollectFarmerId("");setReceiptCollectInvoice("");}
    setErrors({});
    setConfirmDelete(false);
    setEditing({ values: {...blankValues(module, rows),...(module.id==="purchase-bills"?{purchaseStockMode:"direct",payMode:"Cash",reference:"",paymentDate:todayIso()}:{})}, isNew: true });
  };
  const startEdit = (row: Row) => {
    if((module.id==="cash-advances"||module.id==="sales-returns")&&row.status==="Reversed"){const doc=buildDoc(module.id,row,api.store);if(doc)ui.print(doc);return;}
    
    setErrors({});
    setConfirmDelete(false);
    const values={...blankValues(module,rows),...row};
    if(module.id==="sales-returns"){
      const source=returnInvoice(api.store,values);
      if(source)Object.assign(values,{invoiceId:source.id,...(row.ledgerAmount!==undefined?{lines:returnDraftLines(api.store,source,row)}:{})});
    }
    setEditing({values,isNew:false});
  };
  const close = () => {setEditing(null);if(module.id==="sales-returns"&&prefill?.returnToSales===true)go("sales-invoices",false,prefill.invoiceGridReturn?{invoiceGridRestore:prefill.invoiceGridReturn}:undefined);};
  useEffect(()=>{
    if(!pendingReturn)return;
    const saved=(api.store["sales-returns"]??[]).find(r=>r.id===pendingReturn.row.id);
    const expected=pendingReturn.row;
    const matched=returnCommitMatches(saved,expected);
    returnLock.current=false;setPendingReturn(null);
    if(!saved||!matched){notify("Return not saved. The invoice or stock may have changed; review and try again.");return;}
    notify(pendingReturn.isNew?`Return ${text(saved.no)} saved successfully · ${money(totalsOf(saved).total)} credit note posted`:`Return ${text(saved.no)} updated successfully`);
    close();
    if(pendingReturn.print){const doc=buildDoc(module.id,saved,module.id==="receipts"?receiptPrintStore(api.store,api.allFirmsStore):api.store);if(doc)ui.print(doc);else notify("Return saved, but print preview is unavailable.");}
  // The pending snapshot is compared after the same React state update that posts the return.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  },[pendingReturn,api.store]);

  useEffect(()=>{
    if(!pendingFarmerRecord)return;
    const {row,kind}=pendingFarmerRecord;
    const saved=(api.store[module.id]??[]).find(r=>r.id===row.id);
    setPendingFarmerRecord(null);
    if(kind==="delete"){
      if(saved&&!(module.id==="cash-advances"&&saved.status==="Reversed")){notify("Record not deleted: financial history or current account restrictions prevent deletion.");return;}
    }else if(!saved||(!(module.id==="cash-advances"&&row.historicalTest===true)&&Object.entries(row).some(([k,v])=>(module.id!=="receipts"||["notes","attachments","paddySettlement"].includes(k))&&k!=="balance"&&k!=="history"&&k!=="postedAt"&&k!=="firmId"&&JSON.stringify(saved[k])!==JSON.stringify(v)))||module.id==="cash-advances"&&row.historicalTest===true&&(saved.amount!==num(row.amount)||saved.date!==row.date||saved.customer!==row.customer||saved.sourceFirm!==row.sourceFirm||text(saved.notes)!==text(row.notes))){
      notify("Record not saved. Review account restrictions and try again.");return;
    }
    notify(module.id==="receipts"&&kind==="delete"?"Receipt reversed":module.id==="cash-advances"&&kind==="delete"&&row.historicalTest===true?"Cash lent reversed":module.id==="cash-advances"&&kind!=="delete"?`Cash lent ${kind==="create"?"saved":"updated"} · ${money(row.amount)} farmer debit`:`${capital(module.singular)} ${kind==="create"?"saved":kind==="update"?"updated":"deleted"}`);
    close();
    if(pendingFarmerRecord.print&&saved){const doc=buildDoc(module.id,saved,module.id==="receipts"?receiptPrintStore(api.store,api.allFirmsStore):api.store);if(doc)ui.print(doc);}
  },[pendingFarmerRecord,api.store]);

  useEffect(()=>{
    if(!pendingPurchase)return;
    const saved=(api.store[pendingPurchase.module]??[]).find(r=>r.id===pendingPurchase.id);
    purchaseLock.current=false;setPendingPurchase(null);
    if(!saved){notify("Purchase not saved. Supplier, item or receipt may have changed.");return;}
    notify(pendingPurchase.module==="purchase-bills"?`Purchase ${text(saved.no)} saved · ${money(totalsOf(saved).total)}`:`Supplier payment ${text(saved.no)} saved · ${money(saved.amount)}`);
    close();
    if(pendingPurchase.print){const doc=buildDoc(pendingPurchase.module,saved,api.store);if(doc)ui.print(doc);}
  },[pendingPurchase,api.store]);
  const save = (printAfter=false,repeatConfirmed=false) => {
    if (!editing||pendingFarmerRecord||receiptUploadBusy) return;
    if(module.id==="purchase-bills"){
      if(!editing.isNew){notify("Posted purchase bills are locked.");return;}
      if(api.bulkTest){notify("Use New Data for supplier purchase transactions.");return;}
      const row={...editing.values,id:uid(),firmId:api.firmId||"main"} as Row;
      const error=purchaseProblem(api.store,row);if(error){setErrors({purchase:error});notify(error);return;}
      if(purchaseLock.current)return;
      purchaseLock.current=true;setPendingPurchase({id:row.id,print:printAfter,module:"purchase-bills"});api.create(module.id,row);return;
    }
    if(module.id==="supplier-payments"&&editing.isNew){
      const row={...editing.values,id:uid(),firmId:api.firmId||"main"} as Row;
      const bill=(api.store["purchase-bills"]??[]).find(b=>b.no===row.againstBill&&b.purchasePostingVersion===1);
      const issue=purchasePaymentProblem(api.store,row);if(issue){setErrors({amount:issue});notify(issue);return;}
      if(bill){const found=validate(module,row);setErrors(found);if(Object.keys(found).length||purchaseLock.current)return;
        purchaseLock.current=true;setPendingPurchase({id:row.id,print:printAfter,module:"supplier-payments"});api.create(module.id,row);return;}
    }
    if(module.id==="purchase-returns"&&(api.store["purchase-bills"]??[]).some(b=>b.purchasePostingVersion===1&&b.supplier===editing.values.supplier&&b.billNo===editing.values.billNo)){notify("A linked purchase return requires an audited stock and supplier debit-note reversal. This is not yet enabled for new purchases.");return;}
    if(module.id==="supplier-payments"&&!editing.isNew&&editing.values.purchaseBillId){notify("Posted supplier payments are locked.");return;}
    if(module.id==="goods-receipts"&&!editing.isNew&&(api.store["purchase-bills"]??[]).some(b=>b.purchasePostingVersion===1&&b.grnNo===editing.values.no)){notify("This receipt is linked to a posted purchase bill and is locked.");return;}
    if(module.id==="receipts"&&editing.values.sourceImport===true){notify("Historical Payment-In source records are read-only.");return;}
    if(module.id==="sales-returns"){
      const id=editing.isNew?uid():text(editing.values.id);
      const plan=prepareSalesReturn(api.store,{...editing.values,id},{isNew:editing.isNew});
      setErrors(plan.errors);
      if(!plan.row||Object.keys(plan.errors).length){notify(Object.values(plan.errors)[0]||"Return validation failed.");requestAnimationFrame(()=>document.querySelector(".ag-return-quality .ag-field-error")?.scrollIntoView({block:"center",behavior:"smooth"}));return;}
      if(returnLock.current)return;
      returnLock.current=true;
      setPendingReturn({row:plan.row,isNew:editing.isNew,print:printAfter});
      if(editing.isNew)api.create(module.id,plan.row);else api.update(module.id,plan.row);
      return;
    }
    if(module.id==="receipts"&&!editing.isNew){const before=(api.store.receipts??[]).find(r=>r.id===editing.values.id);if(before&&["customer","amount","againstInvoice","firmId","no","date"].some(k=>text(before[k])!==text(editing.values[k]))){notify("Posted receipt amount, date and allocation are locked. A reversals workflow is required for financial corrections.");return;}}
    if(module.id==="receipts"&&editing.isNew){const candidate={...editing.values,id:"new",firmId:api.firmId||"main"} as Row;const issue=farmerPostingProblem(api.store,editing.values.customer,api.firmId||"main")||receiptPostingProblem(api.store,candidate);if(issue){notify(issue);return;}if(!repeatConfirmed&&receiptPossibleRepeat(api.store,candidate)){ui.confirm({title:"Similar payment recorded",body:"The same farmer, amount, date and payment mode already exist. Continue only for a genuine separate payment.",action:"Confirm separate payment",onConfirm:()=>save(printAfter,true)});return;}}
    if(module.id==="receipts"&&!editing.isNew){const old=(api.store.receipts??[]).find(r=>r.id===editing.values.id);if(!old)return;const before=paddyOf(old),crop=editing.values.paddySettlement as ReturnType<typeof paddyOf>;const recording=before?.payoutStatus==="Pending"&&crop?.payoutStatus==="Paid";
      const row={...old,notes:editing.values.notes,attachments:receiptAttachments(editing.values.attachments??old.attachments),...(recording?{paddySettlement:crop}:{})};
      if(recording){const problem=paddyPayoutProblem(api.store,old,row);if(problem){notify(problem);return;}}
      setPendingFarmerRecord({row,kind:"update",print:printAfter});api.update(module.id,row,recording?"Paddy payout recorded":undefined);return;}
    const found = validate(module, editing.values);
    setErrors(found);
    if (Object.keys(found).length > 0) return;
    if(module.id==="customers"||module.id==="cash-advances"){
      const before=editing.isNew?undefined:savedRows.find(r=>r.id===editing.values.id);
      if(!editing.isNew&&!before){notify("This record no longer exists in the firm.");return;}
      const row:Row={...editing.values,id:editing.isNew?uid():text(editing.values.id),firmId:text(before?.firmId)||text(api.firmId)||"main"};
      if(module.id==="customers"&&before&&num(row.balance)!==num(before.balance)){
        notify("A posted account balance cannot be edited directly. Use the payment or lending workflow.");return;
      }
      if(module.id==="cash-advances"&&api.bulkTest){
        const parties=(api.store.customers??[]).filter(c=>c.sourceImport===true&&c.name===row.customer&&(text(c.firmId)||"main")===row.firmId);
        if(parties.length!==1){notify("Choose a uniquely matched imported farmer.");return;}
        row.historicalTest=true;row.historicalCustomerId=parties[0].id;
        row.interestRate=num(row.interestRate);row.amount=num(row.amount);
        const issue=before?historicalLoanEditProblem(api.store,before,row):historicalLoanProblem(api.store,row);
        if(issue){notify(issue);return;}
        setPendingFarmerRecord({row,kind:editing.isNew?"create":"update",print:printAfter});
        if(editing.isNew)api.create(module.id,row);else api.update(module.id,row);return;
      }
      const issue=module.id==="customers"?farmerProfileProblem(api.store,row,before):cashAdvanceProblem(api.store,row,before);
      if(issue){notify(issue);setErrors({[module.id==="customers"?"name":"customer"]:issue});return;}
      setPendingFarmerRecord({row,kind:editing.isNew?"create":"update",print:printAfter});
      if(editing.isNew)api.create(module.id,row);else api.update(module.id,row);
      return;
    }
    if(module.id==="sales-invoices"){
      const prior=editing.isNew?undefined:savedRows.find(r=>r.id===editing.values.id);
      const firm=text(prior?.firmId)||api.firmId||"main";
      const issue=saleFarmerPostingProblem(api.store,editing.values.customer,firm)||(prior?saleFarmerPostingProblem(api.store,prior.customer,firm):null);
      if(issue){notify(issue);setErrors({customer:issue});return;}
    }
    // Paid, Partial, Credit and Unpaid follow from the money, so they are never typed wrongly.
    if ((module.id === "sales-invoices" || module.id === "purchase-bills") && editing.values.status !== "Cancelled") {
      const total = totalsOf(editing.values).total;
      const paid = num(editing.values.paid);
      const settled = paid + num(editing.values.returnedAmount);
      editing.values.status = settled >= total && total > 0 ? "Paid" : paid > 0 ? "Partial" : module.id === "sales-invoices" ? "Credit" : "Unpaid";
    }
    if (editing.isNew) {
      api.create(module.id, { ...editing.values, id: uid(),...(module.id==="receipts"?{receiptRepeatConfirmed:repeatConfirmed}:{}) });
      notify(`${capital(module.singular)} saved`);
    } else {
      api.update(module.id, editing.values as Row);
      notify(`${capital(module.singular)} updated`);
    }
    close();
  };

  const remove = () => {
    if (!editing || editing.isNew || pendingFarmerRecord) return;
    if(module.id==="supplier-payments"&&editing.values.purchaseBillId||module.id==="goods-receipts"&&(api.store["purchase-bills"]??[]).some(b=>b.purchasePostingVersion===1&&b.grnNo===editing.values.no)){notify("This record is linked to a posted purchase; reverse the purchase transaction first.");return;}
    if(module.id==="receipts"){const before=(api.store.receipts??[]).find(r=>r.id===editing.values.id);if(!before)return;const error=before.historicalTest===true?historicalReceiptReversalProblem(api.store,before):receiptReversalProblem(api.store,before);if(error){notify(error);return;}ui.confirm({title:`Reverse receipt ${text(before.no)}?`,body:"The original is archived and the farmer balance and bill allocation restored. No physical refund occurs.",action:"Reverse receipt",danger:true,onConfirm:()=>{setPendingFarmerRecord({row:before,kind:"delete"});api.remove(module.id,before.id);}});return;}
    if(module.id==="sales-returns"){
      const old=(api.store["sales-returns"]??[]).find(r=>r.id===editing.values.id);
      if(old?.historicalReturn===true){const issue=historicalReturnReversalProblem(api.store,old);if(issue){notify(issue);return;}api.remove(module.id,old.id);close();return;}
      if(!old || old.ledgerAmount===undefined){notify("Historical return: reconcile posting details before deletion.");return;}
      const error=returnStockErrors(api.store,{},old);if(error){notify(error);return;}
    }
    if(module.id==="customers"||module.id==="cash-advances"){
      const target=savedRows.find(r=>r.id===editing.values.id);
      if(!target){notify("This record no longer exists.");return;}
      const issue=module.id==="customers"?farmerDeleteProblem(api.store,target):target.historicalTest===true?historicalLoanReversalProblem(api.store,target):cashLentCorrectionProblem(api.store,target);
      if(issue){notify(issue);setConfirmDelete(false);return;}
      setPendingFarmerRecord({row:target,kind:"delete"});
      api.remove(module.id,target.id);return;
    }
    api.remove(module.id, text(editing.values.id));
    notify(`${capital(module.singular)} deleted`);
    close();
  };

  useEffect(()=>{setPurchasePage(1)},[query,tab,seasonSel,purchasePageSize,sort]);
  const lastPurchasePage=Math.max(1,Math.ceil(filtered.length/purchasePageSize)), effectivePurchasePage=Math.min(purchasePage,lastPurchasePage);
  const displayedRows=module.id==="purchase-bills"?filtered.slice((effectivePurchasePage-1)*purchasePageSize,effectivePurchasePage*purchasePageSize):filtered;
  const titleKey = module.numberKey ?? columns[0]?.key ?? "id";


  if(module.id==="purchase-bills"&&editing){
    return <PurchaseBillEntry values={editing.values} api={api} isNew={editing.isNew} errors={errors} saving={!!pendingPurchase} onClose={close} onChange={patch=>{setErrors({});setEditing(current=>current?{...current,values:{...current.values,...patch}}:current)}} onSave={save} onPrint={()=>{const doc=buildDoc(module.id,editing.values as Row,module.id==="receipts"?receiptPrintStore(api.store,api.allFirmsStore):api.store);if(doc)ui.print(doc);}}/>;
  }

  if (module.id === "products" && selectedProduct) {
    const productIds = Array.isArray(selectedProduct.duplicateProductIds) ? selectedProduct.duplicateProductIds.map(String) : [selectedProduct.id];
    const productNames = new Set(productIds.map((id) => savedRows.find((row) => row.id === id)?.name).filter(Boolean).map((name) => text(name).trim().toLowerCase()));
    const sourceProducts = savedRows.filter((row) => productIds.includes(row.id));
    const batches = (api.store.batches ?? []).filter((batch) => productNames.has(text(batch.product).trim().toLowerCase()));
    const sales = (api.store["sales-invoices"] ?? []).filter((doc) => linesOf(doc).some((line) => productNames.has(text(line.product).trim().toLowerCase())));
    const purchases = (api.store["goods-receipts"] ?? []).filter((doc) => linesOf(doc).some((line) => productNames.has(text(line.product).trim().toLowerCase())));
    const manufacturers = [...new Set([...sourceProducts.map((row) => text(row.brand)), ...batches.map((batch) => text(batch.company || batch.manufacturer || batch.supplier))].filter(Boolean))];
    return (
      <div className="ag-product-detail">
        <header className="ag-page-head">
          <div><button className="ag-link" onClick={() => setSelectedProduct(null)}>← Back to products</button><h1>{text(selectedProduct.name)}</h1><p>{text(selectedProduct.category)} · {text(selectedProduct.packSize)} {text(selectedProduct.unit)}</p></div>
          <button className="ag-btn ag-btn-primary" onClick={() => startEdit(sourceProducts[0] ?? selectedProduct)}>Edit product</button>
        </header>
        <nav className="ag-product-detail-tabs">
          {(["Overview", "Manufacturers & Batches", "Transactions"] as const).map((tab) => <button key={tab} className={productTab === tab ? "ag-on" : ""} onClick={() => setProductTab(tab)}>{tab}</button>)}
        </nav>
        {productTab === "Overview" && <>
          <div className="ag-stats">
            <div className="ag-stat"><dt>Total stock</dt><dd>{num(selectedProduct.stock).toLocaleString("en-IN")}</dd></div>
            <div className="ag-stat"><dt>Purchase price</dt><dd>{money(selectedProduct.purchasePrice)}</dd></div>
            <div className="ag-stat"><dt>Selling price</dt><dd>{money(selectedProduct.sellPrice)}</dd></div>
            <div className="ag-stat"><dt>MRP</dt><dd>{money(selectedProduct.mrp)}</dd></div>
          </div>
          <section className="ag-card"><h2>Product information</h2><dl className="ag-product-info">
            <div><dt>Category</dt><dd>{text(selectedProduct.category) || "—"}</dd></div><div><dt>Manufacturer / Brand</dt><dd>{manufacturers.join(", ") || "—"}</dd></div>
            <div><dt>Pack size</dt><dd>{text(selectedProduct.packSize) || "—"}</dd></div><div><dt>Unit</dt><dd>{text(selectedProduct.unit) || "—"}</dd></div>
            <div><dt>HSN</dt><dd>{text(selectedProduct.hsn) || "—"}</dd></div><div><dt>GST</dt><dd>{text(selectedProduct.gst) || "—"}%</dd></div>
            <div><dt>Reorder level</dt><dd>{text(selectedProduct.reorder) || "0"}</dd></div><div><dt>Status</dt><dd>{text(selectedProduct.status) || "—"}</dd></div>
          </dl></section>
        </>}
        {productTab === "Manufacturers & Batches" && <section className="ag-card ag-table-card">
          <div className="ag-card-head ag-card-head-pad"><h2>Manufacturers & batches</h2><span className="ag-count">{batches.length}</span></div>
          <div className="ag-table-scroll"><table className="ag-table"><thead><tr><th>Manufacturer / Supplier</th><th>Batch / Lot</th><th>Mfg. date</th><th>Expiry date</th><th className="ag-r">Quantity</th><th className="ag-r">Purchase rate</th><th className="ag-r">MRP</th></tr></thead><tbody>
            {batches.map((batch) => <tr key={batch.id}><td>{text(batch.company || batch.manufacturer || batch.supplier) || "—"}</td><td>{text(batch.batchNo) || "—"}</td><td>{text(batch.mfgDate) || "—"}</td><td>{text(batch.expiryDate) || "—"}</td><td className="ag-r">{num(batch.qty).toLocaleString("en-IN")}</td><td className="ag-r">{money(batch.purchaseRate || batch.rate)}</td><td className="ag-r">{money(batch.mrp)}</td></tr>)}
          </tbody></table></div>
          {batches.length === 0 && <Empty title="No batch records found">Batch details will appear when stock is received.</Empty>}
        </section>}
        {productTab === "Transactions" && <section className="ag-card ag-table-card"><div className="ag-card-head ag-card-head-pad"><h2>Purchase and sales history</h2></div><div className="ag-table-scroll"><table className="ag-table"><thead><tr><th>Type</th><th>Document</th><th>Date</th><th>Party</th><th className="ag-r">Quantity</th></tr></thead><tbody>
          {[...purchases.map((doc) => ({doc,type:"Purchase"})),...sales.map((doc) => ({doc,type:"Sale"}))].map(({doc,type}) => <tr key={doc.id}><td>{type}</td><td>{text(doc.no)}</td><td>{text(doc.date)}</td><td>{text(type === "Sale" ? doc.customer : doc.supplier)}</td><td className="ag-r">{linesOf(doc).filter((line) => productNames.has(text(line.product).trim().toLowerCase())).reduce((sum,line) => sum + num(line.qty),0).toLocaleString("en-IN")}</td></tr>)}
          </tbody></table></div></section>}
      </div>
    );
  }

  return (
    <>
      {module.id==="receipts"?(!editing?.isNew&&<PaymentInRegister {...props} rows={rows} onNew={startNew} onOpen={startEdit}/>):<>
      <header className="ag-page-head">
        <div>
          <h1>{module.title}</h1>
          <p>{module.description}</p>
        </div>
        <button className="ag-btn ag-btn-primary" onClick={primary ? primary.onClick : startNew}>
          <Plus size={17} /> {primary ? primary.label : `New ${module.singular}`}
        </button>
      </header>

      {["purchase-bills","e-invoices","shop","whatsapp-queue"].includes(module.id) && (
        <section className="ag-designed-banner">
          <div><b>{module.id==="purchase-bills"?"Purchase & Suppliers":module.id==="e-invoices"?"G-Invoice · Shop to Shop":module.id==="shop"?"Shop Profile":"WhatsApp Queue"}</b>
          <small>{module.id==="purchase-bills"?"Product search, batch, expiry and GST on every purchase line.":module.id==="e-invoices"?"Generate IRN, save Ack and e-Way details.":module.id==="shop"?"Logo, bank QR and print preview for every bill.":"Templates and queue ready. API connects later — messages stay queued."}</small></div>
          {["purchase-bills","e-invoices"].includes(module.id) && <label>Season <select aria-label="Season" value={seasonSel} onChange={(e)=>setSeasonSel(e.target.value)}><option>Rabi 2026-27</option><option>Kharif 2026</option><option>All seasons</option></select></label>}
          {module.id==="e-invoices" && <button className="ag-btn ag-btn-primary" onClick={()=>go("e-invoices")}>Open G-Invoice review</button>}
          {module.id==="whatsapp-queue" && <><button className="ag-btn ag-btn-primary" onClick={()=>notify("WhatsApp API not connected yet — messages stay in queue")}>Send queued</button><button className="ag-btn ag-btn-soft" onClick={()=>notify("Retry queued — API connects later")}>Retry failed</button></>}
          {module.id==="shop" && <button className="ag-btn ag-btn-soft" onClick={()=>notify("Print preview is in any bill Print — 4 designs there")}>Print preview</button>}
        </section>)}
      {module.id==="cash-advances"&&<div className="ag-cl-list-note"><Banknote size={21}/><div><b>Cash lending register</b><small>Principal only · adds to farmer debit and cash outflow · separate from Sales, GST and stock</small></div><span><ShieldCheck size={16}/> Voucher, not tax invoice</span></div>}
      {above ?? (module.stats && <Stats stats={module.stats(module.id==="purchase-bills"?scoped:rows, api.store)} />)}

      <section className="ag-card ag-table-card">
        <div className="ag-toolbar">
          {module.tabs && (
            <div className="ag-tabs" role="tablist" aria-label={`Filter ${module.title.toLowerCase()}`}>
              {["All", ...module.tabs.values].map((value) => {
                const count = value === "All" ? scoped.length : scoped.filter((row) => text(row[module.tabs!.key]) === value).length;
                return (
                  <button key={value} role="tab" aria-selected={tab === value} className={tab === value ? "ag-on" : ""} onClick={() => setTab(value)}>
                    {value} <span>{count}</span>
                  </button>
                );
              })}
            </div>
          )}
          <div className="ag-toolbar-end">
            {toolbarExtra}
            <label className="ag-search">
              <Search size={16} />
              <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder={`Search ${module.title.toLowerCase()}`} aria-label={`Search ${module.title.toLowerCase()}`} />
            </label>
            <button
              className="ag-btn ag-btn-soft ag-btn-icon"
              title="Print this list"
              aria-label="Print this list"
              disabled={filtered.length === 0}
              onClick={() => ui.print(listDoc(module.id==="sales-returns"&&api.bulkTest?{...module,title:"Sales returns · source firms",columns}:module, filtered, [filterLabel, tab !== "All" ? tab : "", query ? `matching “${query}”` : ""].filter(Boolean).join(", ") || undefined))}
            >
              <Printer size={17} />
            </button>
          </div>
        </div>

        {filtered.length === 0 ? (
          <Empty
            title={rows.length === 0 ? `No ${module.title.toLowerCase()} yet` : "Nothing matches"}
            action={
              rows.length === 0 ? (
                <button className="ag-btn ag-btn-primary" onClick={startNew}>
                  <Plus size={17} /> New {module.singular}
                </button>
              ) : (
                <button
                  className="ag-btn ag-btn-soft"
                  onClick={() => {
                    setQuery("");
                    setTab("All");
                    if(module.id==="purchase-bills")setSeasonSel("All seasons");
                  }}
                >
                  Clear search and filter
                </button>
              )
            }
          >
            {rows.length === 0 ? `Add your first ${module.singular} to see it here.` : "Try a different word, or clear the filter."}
          </Empty>
        ) : (
          <div className="ag-table-scroll">
            <table className="ag-table">
              <thead>
                <tr>
                  {columns.map((column) => (
                    <th key={column.key} className={isRight(column.kind) ? "ag-r" : ""} aria-sort={sort?.key === column.key ? (sort.down ? "descending" : "ascending") : undefined}>
                      <button className="ag-sort" onClick={() => setSort((current) => (current?.key === column.key ? (current.down ? null : { key: column.key, down: true }) : { key: column.key, down: false }))}>
                        {column.label}
                        <i aria-hidden="true">{sort?.key === column.key ? (sort.down ? "▼" : "▲") : ""}</i>
                      </button>
                    </th>
                  ))}
                  <th aria-label="Actions" />
                </tr>
              </thead>
              <tbody>
                {displayedRows.map((row) => (
                  <tr key={row.id} className={row.status === "Cancelled"||row.status==="Reversed" ? "ag-row-void" : ""} onClick={() => (module.id === "products" ? (setSelectedProduct(row), setProductTab("Overview")) : onRowOpen ? onRowOpen(row) : startEdit(row))}>
                    {columns.map((column) => (
                      <td key={column.key} className={isRight(column.kind) ? "ag-r" : ""}>
                        {module.id==="sales-returns"&&api.bulkTest&&column.key==="sourceFirm"&&!text(row.sourceFirm)?<span>Not recorded</span>:module.id==="sales-returns"&&RETURN_SETTLEMENT_COLUMNS.includes(column.key as typeof RETURN_SETTLEMENT_COLUMNS[number])?<span title={row.ledgerAmount===undefined?"Historical settlement not recorded":row.status==="Reversed"||row.status==="Cancelled"?"Reversed / inactive · original "+money(row[column.key]):undefined}>{returnRegisterAmount(row,column.key)===null?"—":money(returnRegisterAmount(row,column.key))}</span>:<Cell column={column} row={row} store={api.store} />}
                      </td>
                    ))}
                    <td className="ag-row-action">
                      <RowMenu
                        label={`Actions for ${text(row[titleKey])}`}
                        actions={actionsFor(module.id, row, { api, go, notify, ui, edit: () => startEdit(row), open: onRowOpen ? () => onRowOpen(row) : undefined })}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <footer className="ag-table-foot">
          {module.id==="purchase-bills"?<div className="ag-purchase-pagination"><span>{filtered.length? (effectivePurchasePage-1)*purchasePageSize+1:0}–{Math.min(effectivePurchasePage*purchasePageSize,filtered.length)} of {filtered.length} purchase bills</span><label>Rows <select aria-label="Purchase rows per page" value={purchasePageSize} onChange={e=>setPurchasePageSize(Number(e.target.value))}>{[12,20,30,50].map(n=><option key={n}>{n}</option>)}</select></label><button className="ag-btn ag-btn-soft" disabled={effectivePurchasePage<=1} onClick={()=>setPurchasePage(effectivePurchasePage-1)}>Previous</button><b>{effectivePurchasePage} / {lastPurchasePage}</b><button className="ag-btn ag-btn-soft" disabled={effectivePurchasePage>=lastPurchasePage} onClick={()=>setPurchasePage(effectivePurchasePage+1)}>Next</button></div>:<>Showing {filtered.length} of {rows.length}. Use the three dots at the end of a row for print and other actions.</>}
        </footer>
      </section>

      </>}
      {editing&&module.id==="receipts"&&editing.isNew&&(()=>{
        const firm=api.firmId||"main";
        const farmers=(api.store.customers??[]).filter(c=>(text(c.firmId)||"main")===firm&&(api.bulkTest?c.sourceImport===true:c.sourceImport!==true));
        const named=farmers.filter(c=>c.name===receiptCollectCustomer);
        const farmer=receiptCollectFarmerId?farmers.find(c=>c.id===receiptCollectFarmerId):named.length===1?named[0]:undefined;
        const candidates=farmer?(api.bulkTest?(api.store["sales-invoices"]??[]).filter(b=>b.sourceImport===true&&b.customer===farmer.name&&(text(b.firmId)||"main")===firm&&b.status!=="Cancelled"&&b.status!=="Reversed"):eligibleReceiptBills(api.store,farmer.name,firm)):[];
        const byId=candidates.find(b=>b.id===receiptCollectInvoice),byNo=candidates.filter(b=>text(b.no)===receiptCollectInvoice);
        const invoice=byId??(byNo.length===1&&named.length===1?byNo[0]:undefined);
        // The farmer ledger and Payment In intentionally use the same collection screen.
        if(farmer)return <CollectModal key={farmer.id} {...props} customer={farmer} balance={num(farmer.balance)} invoice={invoice} onClose={close}/>;
        return <PaymentInFarmerPicker farmers={farmers} initialQuery={receiptCollectCustomer} receiptNo={receiptNumber(api.store,firm)} onClose={close} onSelect={setReceiptCollectFarmerId}/>;
      })()}
      {editing && !(module.id==="receipts"&&editing.isNew) && (
        <Drawer
          wide={hasLines}
          title={module.id==="receipts"&&isHistoricalPaymentIn(editing.values as Row)?"Payment receipt":module.id === "sales-returns" ? (editing.isNew ? (editing.values.invoiceNo ? "Convert to Return" : "New sales return") : "View / Edit return") : editing.isNew ? (editing.values.duplicatedFrom ? `Duplicate ${module.singular} — new bill` : `New ${module.singular}`) : `View / Edit ${module.singular}`}
          subtitle={module.id==="receipts"?`Receipt no. ${text(editing.values.no)||"Not recorded"}${isActiveReceipt(editing.values as Row)?" · Recorded":""}`:module.id === "sales-returns"
            ? `${text(editing.values.no)}${editing.values.invoiceNo ? ` · against ${text(editing.values.invoiceNo)}` : ""} · credit note`
            : editing.isNew
            ? (editing.values.duplicatedFrom ? `Copied from ${text(editing.values.duplicatedFrom)} · new number, payments reset` : undefined)
            : `${text(editing.values[titleKey])}${editing.values.status ? ` · ${text(editing.values.status)}` : ""}`}
          onClose={close}
          footer={
            <>
              {!editing.isNew && !(module.id==="receipts"&&isHistoricalPaymentIn(editing.values as Row)) && !(module.id==="sales-returns"&&editing.values.ledgerAmount===undefined) &&
                (confirmDelete ? (
                  <span className="ag-confirm">
                    {module.id==="receipts"?"Reverse this receipt? Recorded allocations and balance will be restored.":module.id==="sales-returns"&&editing.values.historicalReturn===true?"Reverse this incorrect return? The original note stays in history.":module.id==="cash-advances"&&editing.values.historicalTest===true?"Reverse this incorrect loan entry? Original voucher remains in history.":`Delete this ${module.singular}? It cannot be undone.`}
                    <button className="ag-btn ag-btn-danger" onClick={remove}>
                      {module.id==="receipts"?"Reverse receipt":module.id==="sales-returns"&&editing.values.historicalReturn===true?"Reverse return":module.id==="cash-advances"&&editing.values.historicalTest===true?"Reverse cash lent":"Delete"}
                    </button>
                    <button className="ag-btn ag-btn-soft" onClick={() => setConfirmDelete(false)}>
                      Keep
                    </button>
                  </span>
                ) : (
                  <button className="ag-btn ag-btn-ghost-danger" onClick={() => setConfirmDelete(true)}>
                    <Trash2 size={16} /> {module.id==="receipts"?"Reverse receipt":module.id==="sales-returns"&&editing.values.historicalReturn===true?"Reverse return":module.id==="cash-advances"&&editing.values.historicalTest===true?"Reverse cash lent":"Delete"}
                  </button>
                ))}
              {!editing.isNew && !confirmDelete && buildDoc(module.id,editing.values as Row,module.id==="receipts"?receiptPrintStore(api.store,api.allFirmsStore):api.store) && (
                <button className="ag-btn ag-btn-soft" onClick={() => ui.print(buildDoc(module.id,editing.values as Row,module.id==="receipts"?receiptPrintStore(api.store,api.allFirmsStore):api.store)!)}>
                  <Printer size={16} /> Print
                </button>
              )}
              {module.id==="receipts"&&!editing.isNew&&!confirmDelete&&<button className="ag-btn ag-btn-outline" onClick={()=>{const doc=buildDoc(module.id,editing.values as Row,module.id==="receipts"?receiptPrintStore(api.store,api.allFirmsStore):api.store);if(doc&&!openPaymentReceiptPdf(doc,api.store,notify,()=>ui.print(doc)))ui.print(doc);}}>Open PDF</button>}
              <span className="ag-grow" />
              {hasLines && totals && !confirmDelete && (
                <span className="ag-foot-total">
                  Total <b>{money(totals.total)}</b>
                </span>
              )}
              {!confirmDelete && (
                <>
                  <button className="ag-btn ag-btn-cancel" onClick={close}>
                    {module.id==="receipts"&&isHistoricalPaymentIn(editing.values as Row)?"Close":"Cancel"}
                  </button>
                  {module.id==="cash-advances"&&<button className="ag-btn ag-btn-outline" disabled={!!pendingFarmerRecord} onClick={()=>save(true)}><Printer size={15}/> Save &amp; voucher</button>}
                  {module.id==="sales-returns"&&<button className="ag-btn ag-btn-outline" disabled={(!editing.isNew&&editing.values.ledgerAmount===undefined)||!(returnQuote?.total!==undefined&&linesOf(editing.values).some(l=>num(l.qty)>0))} onClick={()=>save(true)}><Printer size={15}/> Save &amp; preview</button>}
                  {!(module.id==="receipts"&&isHistoricalPaymentIn(editing.values as Row))&&<button className="ag-btn ag-btn-primary" disabled={receiptUploadBusy||!!pendingPurchase||!!pendingFarmerRecord||module.id==="sales-returns"&&((!editing.isNew&&editing.values.ledgerAmount===undefined)||!linesOf(editing.values).some(l=>num(l.qty)>0))} onClick={()=>save()}>
                    {module.id === "sales-returns" ? "Save return" : module.id==="cash-advances"?"Save debit":`Save ${module.singular}`}
                  </button>}
                </>
              )}
            </>
          }
        >
          {editing.isNew && Boolean(editing.values.duplicatedFrom) && (
            <p className="ag-duplicate-banner">Duplicate of {text(editing.values.duplicatedFrom)} — this saves as a new bill with a new number. Paid amount is reset; check farmer, products and qty before saving.</p>
          )}
          {!editing.isNew && editing.values.status === "Cancelled" && (
            <p className="ag-cancelled-banner">⦸ CANCELLED BILL — stock &amp; due already removed</p>
          )}
          {Object.keys(errors).length > 0 && (
            <p className="ag-form-alert" role="alert">
              {Object.keys(errors).length === 1 ? "One field needs attention before this can be saved." : `${Object.keys(errors).length} fields need attention before this can be saved.`}
            </p>
          )}
          {module.id === "sales-returns" ? (
            <ReturnForm
              values={editing.values}
              errors={errors}
              api={api}
              isNew={editing.isNew}
              onSave={save}
              onClose={close}
              onChange={(key, value) => setEditing((current) => (current ? { ...current, values: { ...current.values, [key]: value } } : current))}
            />
          ) : module.id==="receipts"&&isHistoricalPaymentIn(editing.values as Row)?<section className="ag-pi-detail-section"><PaymentReceiptDetail row={editing.values as Row} store={receiptPrintStore(api.store,api.allFirmsStore)}/></section>:module.id==="receipts" ? <section className="ag-pi-detail-section"><PaymentReceiptDetail row={editing.values as Row} store={receiptPrintStore(api.store,api.allFirmsStore)}/>{isPaddyReceipt(editing.values as Row)&&(()=>{const crop=paddyOf(editing.values as Row),original=paddyOf((api.store.receipts??[]).find(r=>r.id===editing.values.id)??{id:""});if(!crop||!original)return null;const patch=(v:Partial<typeof crop>)=>setEditing(c=>c?{...c,values:{...c.values,paddySettlement:{...crop,...v}}}:c);return <section className="ag-paddy-form"><header><b>{cropName(crop)} purchase / settlement details</b></header><div className="ag-paddy-summary"><span>Weight / rate <b>{crop.quantity} {crop.unit} · {money(crop.rate)}</b></span><span>Weighing slip <b>{crop.slip}</b></span><span>Net crop value <b>{money(crop.net)}</b></span><span>Debt adjusted <b>{money(crop.offset)}</b></span><span>Farmer payout <b>{money(crop.payout)} · {original.payoutStatus}</b></span></div>{original.payoutStatus==="Pending"&&<><label className="ag-paddy-check"><input type="checkbox" checked={crop.payoutStatus==="Paid"} onChange={e=>patch(e.target.checked?{payoutStatus:"Paid",payoutMode:"Cash",payoutDate:todayIso(),payoutReference:""}:{payoutStatus:"Pending",payoutMode:undefined,payoutDate:undefined,payoutReference:undefined})}/> Farmer already paid; record actual payout</label>{crop.payoutStatus==="Paid"&&<div className="ag-paddy-inputs"><label><span>Payout date</span><input type="date" value={crop.payoutDate??""} onChange={e=>patch({payoutDate:e.target.value})}/></label><label><span>Actual payout method</span><select value={crop.payoutMode} onChange={e=>patch({payoutMode:e.target.value as typeof crop.payoutMode})}>{PADDY_PAYOUT_MODES.map(m=><option key={m}>{m}</option>)}</select></label><label className="ag-paddy-wide"><span>Reference</span><input value={crop.payoutReference??""} onChange={e=>patch({payoutReference:e.target.value})}/></label></div>}</>}{original.payoutStatus==="Paid"&&<small>Paid {fmtDate(original.payoutDate)} · {original.payoutMode} {original.payoutReference}</small>}</section>})()}<ReceiptDocuments value={editing.values.attachments} onBusy={setReceiptUploadBusy} onChange={v=>setEditing(c=>c?{...c,values:{...c.values,attachments:v}}:c)}/><label>Note<textarea value={text(editing.values.notes)} onChange={e=>setEditing(c=>c?{...c,values:{...c.values,notes:e.target.value}}:c)}/></label><small className="ag-pi-detail-note">To correct a posted payment, reverse the receipt and record the correct payment.</small></section> : module.id==="cash-advances" ? <CashLentForm module={module} values={editing.values} errors={errors} api={api} isNew={editing.isNew} onChange={(key,value)=>setEditing(current=>current?{...current,values:{...current.values,[key]:value}}:current)}/> : (
            <FormBody
              module={module}
              values={editing.values}
              errors={errors}
              api={api}
              onChange={(key, value) => setEditing((current) => (current ? { ...current, values: { ...current.values, [key]: value } } : current))}
            />
          )}
        </Drawer>
      )}
    </>
  );
}

/* ------------------------------------------------------------------ */
/* Single settings form (shop profile)                                 */
/* ------------------------------------------------------------------ */

export function FormScreen({ module, api, notify }: { module: ModuleDef; api: AgriStore; notify: (message: string) => void }) {
  const saved = (api.store[module.id] ?? [])[0];
  const [values, setValues] = useState<Values>({ ...blankValues(module, []), ...saved });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const dirty = JSON.stringify(values) !== JSON.stringify({ ...blankValues(module, []), ...saved });

  const save = () => {
    const found = validate(module, values);
    if(module.id==="shop"&&text(values.sourceFirm).trim()){
      const alias=text(values.sourceFirm).trim().toLowerCase();
      const other=(api.allFirmsStore??api.store).shop??[];
      if(other.some(p=>p.id!==saved?.id&&[text(p.sourceFirm),text(p.shopName||p.name),text(p.gstLegalName),!text(p.sourceFirm).trim()&&text(p.shopName||p.name).trim().toLowerCase()==="sri venkateswara agro"?"sri venkateswara":""].some(n=>n.trim().toLowerCase()===alias)))found.sourceFirm="This source firm is already mapped to another shop profile.";
    }
    setErrors(found);
    if (Object.keys(found).length > 0) return;
    api.update(module.id, values as Row);
    notify(`${capital(module.singular)} saved`);
  };

  return (
    <>
      <header className="ag-page-head">
        <div>
          <h1>{module.title}</h1>
          <p>{module.description}</p>
        </div>
        <button className="ag-btn ag-btn-primary" disabled={!dirty} onClick={save}>
          Save {module.singular}
        </button>
      </header>
      <div className="ag-card ag-form-page">
        <FormBody module={module} values={values} errors={errors} api={api} onChange={(key, value) => setValues((current) => ({ ...current, [key]: value }))} />
      </div>
    </>
  );
}

const capital = (value: string) => value.charAt(0).toUpperCase() + value.slice(1);
const isRight = (kind: string | undefined) => kind === "money" || kind === "number" || kind === "linesTotal" || kind === "due";
