import {useEffect,useState,useRef} from "react";
import {Banknote,ArrowLeft,Check,CalendarClock,ReceiptText} from "lucide-react";
import {date,money,num,text,todayIso,uid} from "./format";
import {loanState,loanPaymentPreview,loanReceiptCandidate} from "./loan-repayment";
import {receiptFirm,receiptNumber,paymentModes,type ReceiptAttachment} from "./payment-receipt";
import {ReceiptDocuments} from "./receipt-documents";
import {ReceiptAcknowledgementPanel} from "./receipt-acknowledgement-panel";
import {receiptAcknowledgementKey,type ReceiptAckDraft,type ReceiptAckMethod} from "./receipt-acknowledgement";
import {Modal,Empty} from "./ui";
import type {ScreenProps} from "./shell";
import type {Row} from "./types";
import {buildDoc} from "./print";
import "./loan-collection-panel.css";
export function LoanCollectionPanel(props:ScreenProps&{customer:Row;firm:string;sourceFirm:string;onBack:()=>void;onClose:()=>void}){
 const {api,customer,firm,sourceFirm,notify,onBack,onClose,ui}=props,history=customer.sourceImport===true;
 const loans=(api.store["cash-advances"]??[]).filter(r=>receiptFirm(r)===firm&&r.customer===customer.name&&r.status!=="Cancelled"&&r.status!=="Reversed"&&(history?r.sourceImport===true&&r.sourcePartyId===customer.id:r.sourceImport!==true)&&(!sourceFirm||r.sourceFirm===sourceFirm));
 const [id,setId]=useState(()=>loans.find(r=>loanState(api.store,r).due>0)?.id??loans[0]?.id??"");
 const loan=loans.find(r=>r.id===id);
 const lastTerms=(r:Row|undefined)=>{if(!r)return {rate:"",period:"Monthly" as const};const previous=loanState(api.store,r).posted.map(v=>v.loanPosting as {rate:number;period:"Monthly"|"Annual"}).filter(v=>v.rate>0).at(-1);return {rate:String(previous?.rate??r.interestRate??""),period:(previous?.period??r.interestPeriod)==="Annual"?"Annual" as const:"Monthly" as const};};
 const terms=lastTerms(loan);
 const [addInterest,setAddInterest]=useState(false),[rate,setRate]=useState(terms.rate),[period,setPeriod]=useState<"Monthly"|"Annual">(terms.period);
 const [amount,setAmount]=useState(""),[mode,setMode]=useState("Cash"),[reference,setReference]=useState(""),[attachments,setAttachments]=useState<ReceiptAttachment[]>([]),[uploading,setUploading]=useState(false);
 const [ackMethod,setAckMethod]=useState<ReceiptAckMethod>("none"),[draft,setDraft]=useState<ReceiptAckDraft|null>(null),[pending,setPending]=useState(""),[saved,setSaved]=useState(false);const lock=useRef(false);
 const preview=loan?loanPaymentPreview(api.store,loan,{date:todayIso(),addInterest,rate:Number(rate),period,amount:Number(amount)}):null;
 const due=preview?.total??0;
 useEffect(()=>{setAmount(due>0?String(due):"");},[due,id]);
 const select=(r:Row)=>{setId(r.id);setRate(lastTerms(r).rate);setAddInterest(false);setPeriod(lastTerms(r).period);setDraft(null);};
 const input:Row={id:"loan-preview",loanId:id,loanAddInterest:addInterest,loanRate:Number(rate),loanPeriod:period,customer:customer.name,firmId:firm,date:todayIso(),amount:Number(amount),mode,reference,attachments};
 const result=loanReceiptCandidate(api.store,input),candidate=result.candidate,ackKey=candidate?receiptAcknowledgementKey(candidate,customer.id):"";
 const ackReady=ackMethod==="none"||ackMethod==="paper"||ackMethod==="thumb-paper"||draft?.method==="digital"&&draft.key===ackKey;
 const canSave=!!candidate&&ackReady&&!pending&&!saved&&!uploading&&!history;
 const save=()=>{if(!canSave||lock.current)return;lock.current=true;const newId=uid();setPending(newId);api.create("receipts",{...input,id:newId,expectedLoanPosting:candidate?.loanPosting,...(draft?{acknowledgementDraft:draft}:{})});};
 useEffect(()=>{if(!pending)return;const r=(api.store.receipts??[]).find(v=>v.id===pending);setPending("");if(!r){lock.current=false;notify("Loan receipt was not saved. Recheck the payment and acknowledgement.");return;}setSaved(true);notify(`Loan receipt ${text(r.no)} saved · ${money(r.amount)} collected`);const doc=buildDoc("receipts",r,api.store);onClose();if(doc)ui.print(doc);},[pending,api.store]);
 const p=preview?.posting;
 return <Modal title={`Collect payment — ${text(customer.name)}`} onClose={onClose} headerActions={<div className="ag-cp-footer"><button type="button" className="ag-btn ag-btn-outline" onClick={onBack} disabled={!!pending}><ArrowLeft size={15}/> Back to bills</button><button type="button" className="ag-btn ag-il-newentry ag-collect-save" disabled={!canSave} onClick={save}><Check size={15}/> Save loan receipt</button></div>}>
 <div className="ag-loan-collection ag-cp-full"><section className="ag-loan-table-panel"><header><span><Banknote size={20}/> <b>Cash lent — repayment</b></span><small>Only selected loan · not a sales bill</small></header>
 {loans.length?<div className="ag-loan-grid"><table><thead><tr><th>Select loan</th><th>Loan date</th><th>Amount given</th><th>Principal due</th><th>Interest due</th><th>Add interest</th></tr></thead><tbody>{loans.map(r=>{const s=loanState(api.store,r),checked=r.id===id;return <tr key={r.id} className={checked?"ag-loan-selected":""}><td><label><input type="radio" name="selected-loan" checked={checked} onChange={()=>select(r)}/><b>{text(r.no)}</b></label>{s.problem&&<small>{s.problem}</small>}</td><td>{date(r.date)}</td><td>{money(r.amount)}</td><td>{s.problem?"Review":money(s.principal)}</td><td>{s.problem?"Review":money(s.interest)}</td><td><label><input type="checkbox" aria-label={`Add interest for ${text(r.no)}`} checked={checked&&addInterest} disabled={history||!!s.problem||s.principal<=0} onChange={e=>{if(!checked)select(r);setAddInterest(e.target.checked);}}/> Add interest</label></td></tr>;})}</tbody></table></div>:<Empty title="No cash lent records">This farmer has no recorded loans.</Empty>}
 {loan&&<div className="ag-loan-interest-settings"><div><CalendarClock size={17}/><b>Loan interest</b><small>{addInterest?"Calculate simple interest on unpaid principal":"No new interest added"}</small></div>{addInterest?<><label>Agreed rate (%)<input type="number" min="0.01" max="100" step=".01" value={rate} onChange={e=>setRate(e.target.value)}/></label><label>Rate period<select value={period} onChange={e=>setPeriod(e.target.value as "Monthly"|"Annual")}><option>Monthly</option><option>Annual</option></select></label><div><small>{p?.from&&date(p.from)} to {date(todayIso())} · {p?.days??0} days</small><b>{money(p?.newInterest??0)}</b></div></>:<small>Leaving interest unchecked waives new interest through today when saving. Previously charged unpaid interest remains due.</small>}</div>}
 <div className="ag-loan-notice">Loan interest is calculated only on unpaid principal. This payment will clear interest first and then reduce this loan. Product bills and sales revenue are unchanged.</div>
 </section>
 <aside className="ag-loan-payment-panel"><header><ReceiptText size={19}/> <b>Payment In · Cash lent only</b></header><div className="ag-loan-kpis"><div><small>Principal due</small><strong>{money(p?.principalBefore??0)}</strong></div><div><small>Interest payable</small><strong>{money((p?.interestBefore??0)+(p?.newInterest??0))}</strong></div><div><small>Total loan due</small><strong>{money(due)}</strong></div></div>
 <label>Transaction ID<input value={receiptNumber(api.store,firm)} readOnly/></label><label>Payment date<input value={date(todayIso())} readOnly/></label><label>Payment method<select value={mode} onChange={e=>setMode(e.target.value)}>{paymentModes.map(m=><option key={m}>{m}</option>)}</select></label><label>Reference (optional)<input value={reference} onChange={e=>setReference(e.target.value)}/></label><label>Amount received (₹)<input aria-label="Loan amount received" type="number" min=".01" step=".01" value={amount} onChange={e=>setAmount(e.target.value)}/></label>
 <div className="ag-loan-split"><span>Interest paid <b>{money(p?.interestPaid??0)}</b></span><span>Principal paid <b>{money(p?.principalPaid??0)}</b></span><span>Remaining principal <b>{money(p?.principalAfter??0)}</b></span><span>Remaining interest <b>{money(p?.interestAfter??0)}</b></span><strong>Balance still due <b>{money(p?.loanBalanceAfter??0)}</b></strong></div>
 {!history&&<><ReceiptAcknowledgementPanel method={ackMethod} draft={draft} statementKey={ackKey} valid={!!candidate} received={num(amount)} before={(p?.principalBefore??0)+(p?.interestBefore??0)} interest={p?.newInterest??0} remaining={p?.loanBalanceAfter??0} onMethod={setAckMethod} onDraft={setDraft}/><ReceiptDocuments value={attachments} onChange={setAttachments} onBusy={setUploading}/></>}
 {result.problem&&<p role="alert" className="ag-loan-warning">{result.problem}</p>}
 </aside></div></Modal>;
}
