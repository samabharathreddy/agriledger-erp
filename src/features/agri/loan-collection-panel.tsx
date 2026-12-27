import {useEffect,useState,useRef,type ReactNode,type RefObject} from "react";
import {Banknote,CalendarClock,ReceiptText,Wallet,CalendarDays,Landmark} from "lucide-react";
import {date,money,num,text,todayIso,uid} from "./format";
import {loanState,loanPaymentPreview,loanReceiptCandidate} from "./loan-repayment";
import {receiptFirm,receiptNumber,paymentModes,type ReceiptAttachment} from "./payment-receipt";
import {ReceiptDocuments} from "./receipt-documents";
import {ReceiptAcknowledgementPanel} from "./receipt-acknowledgement-panel";
import {receiptAcknowledgementKey,type ReceiptAckDraft,type ReceiptAckMethod} from "./receipt-acknowledgement";
import {Empty} from "./ui";
import {MuseSelect} from "./muse-controls";
import type {ScreenProps} from "./shell";
import type {Row} from "./types";
import "./loan-collection-panel.css";
export function LoanCollectionPanel(props:ScreenProps&{customer:Row;firm:string;sourceFirm:string;scopeCards:ReactNode;saveRef:RefObject<((whatsapp:boolean)=>void)|null>;onReady:(v:boolean)=>void;onPending:(v:boolean)=>void;onSaved:(row:Row,whatsapp:boolean)=>void}){
 const {api,customer,firm,sourceFirm,notify,scopeCards,saveRef,onReady,onPending,onSaved}=props,history=customer.sourceImport===true;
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
 const sendWhatsApp=useRef(false);
 const save=(whatsapp:boolean)=>{if(!canSave||lock.current)return;lock.current=true;sendWhatsApp.current=whatsapp;const newId=uid();setPending(newId);api.create("receipts",{...input,id:newId,expectedLoanPosting:candidate?.loanPosting,...(draft?{acknowledgementDraft:draft}:{})});};
 useEffect(()=>{if(!pending)return;const r=(api.store.receipts??[]).find(v=>v.id===pending);setPending("");if(!r){lock.current=false;notify("Loan receipt was not saved. Recheck the payment and acknowledgement.");return;}setSaved(true);notify(`Loan receipt ${text(r.no)} saved · ${money(r.amount)} collected`);onSaved(r,sendWhatsApp.current);},[pending,api.store]);
 useEffect(()=>{saveRef.current=save;return ()=>{saveRef.current=null;};});
 useEffect(()=>{onReady(canSave);onPending(!!pending);},[canSave,pending,onReady,onPending]);
 useEffect(()=>()=>{onReady(false);onPending(false);},[]);
 const p=preview?.posting;
 return <><section className="ag-cp-bills-panel ag-loan-inline" aria-label="Cash lent records"><header className="ag-cp-workhead"><div><b><ReceiptText size={19}/> All invoice numbers</b><small>Choose sales bills or cash lent for collection</small></div></header><div className="ag-cp-workbar ag-cp-scope-toolbar ag-loan-scope-toolbar">{scopeCards}</div><section className="ag-loan-table-panel"><header><span><Banknote size={20}/> <b>Cash lent — repayment</b></span><small>Only selected loan · not a sales bill</small></header>
 {loans.length?<div className="ag-loan-grid"><table><thead><tr><th>Select loan</th><th>Loan date</th><th>Amount given</th><th>Principal due</th><th>Interest due</th><th>Add interest</th></tr></thead><tbody>{loans.map(r=>{const s=loanState(api.store,r),checked=r.id===id;return <tr key={r.id} className={checked?"ag-loan-selected":""}><td><label><input type="radio" name="selected-loan" checked={checked} onChange={()=>select(r)}/><b>{text(r.no)}</b></label>{s.problem&&<small>{s.problem}</small>}</td><td>{date(r.date)}</td><td>{money(r.amount)}</td><td>{s.problem?"Review":money(s.principal)}</td><td>{s.problem?"Review":money(s.interest)}</td><td><label><input type="checkbox" aria-label={`Add interest for ${text(r.no)}`} checked={checked&&addInterest} disabled={history||!!s.problem||s.principal<=0} onChange={e=>{if(!checked)select(r);setAddInterest(e.target.checked);}}/> Add interest</label></td></tr>;})}</tbody></table></div>:<Empty title="No cash lent records">This farmer has no recorded loans.</Empty>}
 {loan&&<div className="ag-loan-interest-settings"><div><CalendarClock size={17}/><b>Loan interest</b><small>{addInterest?"Calculate simple interest on unpaid principal":"No new interest added"}</small></div>{addInterest?<><label>Agreed rate (%)<input type="number" min="0.01" max="100" step=".01" value={rate} onChange={e=>setRate(e.target.value)}/></label><label>Rate period<select value={period} onChange={e=>setPeriod(e.target.value as "Monthly"|"Annual")}><option>Monthly</option><option>Annual</option></select></label><div><small>{p?.from&&date(p.from)} to {date(todayIso())} · {p?.days??0} days</small><b>{money(p?.newInterest??0)}</b></div></>:<small>Leaving interest unchecked waives new interest through today when saving. Previously charged unpaid interest remains due.</small>}</div>}
 <div className="ag-loan-notice">Loan interest is calculated only on unpaid principal. This payment will clear interest first and then reduce this loan. Product bills and sales revenue are unchanged.</div>
 </section></section>
 <aside className="ag-cp-sidebar ag-loan-sidebar" aria-label="Payment details"><div className="ag-cp-id"><span><ReceiptText size={16}/> Payment In <small>Transaction ID (auto) · Cash lent</small></span><b>{history?"Preview – not issued":receiptNumber(api.store,firm)}</b></div>
 <div className="ag-cp-balance"><div><small><Wallet size={14}/> Current loan due</small><strong>{money(due)}</strong></div><div><small>Remaining after payment</small><strong>{money(p?.loanBalanceAfter??0)}</strong></div></div>
 {(addInterest||(p?.interestBefore??0)>0)&&<div className="ag-cp-interest-total"><span><b>Principal due</b><b>{money(p?.principalBefore??0)}</b></span><span><b>Interest payable</b><b>{money((p?.interestBefore??0)+(p?.newInterest??0))}</b></span><strong><span>Total payable</span>{money(due)}</strong></div>}
 <div className="ag-cp-fields"><label><span><CalendarDays size={14}/> Payment date *</span><input value={date(todayIso())} readOnly/></label><label><span><Landmark size={14}/> Payment method *</span><MuseSelect label="Payment mode" value={mode} options={paymentModes} onChange={setMode}/></label><label className="ag-cp-wide"><span>{mode==="Cash"?"Reference (optional)":"Bank / UPI / cheque reference"}</span><input value={reference} onChange={e=>setReference(e.target.value)} placeholder="Actual external reference"/></label></div>
 <div className="ag-cp-payment"><label><span>Amount received (₹) <strong className="ag-fl-required">*</strong></span><input aria-label="Amount received" inputMode="decimal" value={amount} onChange={e=>setAmount(e.target.value)}/></label><div className="ag-cp-quick">{[["Full due",due],["Half",Math.round(due*50)/100],["₹5,000",5000],["₹10,000",10000]].map(([label,n])=><button type="button" key={label} disabled={Number(n)>due||Number(n)<=0} aria-pressed={Number(amount)===n} onClick={()=>setAmount(String(n))}>{label}</button>)}</div></div>
 <div className="ag-cp-payment-split"><b>Payment breakdown</b><span>Interest paid now <strong>{money(p?.interestPaid??0)}</strong></span><span>Principal paid now <strong>{money(p?.principalPaid??0)}</strong></span><hr/><span>Remaining loan principal <strong>{money(p?.principalAfter??0)}</strong></span><span>Remaining interest <strong>{money(p?.interestAfter??0)}</strong></span><span className="ag-cp-split-total">Total remaining <strong>{money(p?.loanBalanceAfter??0)}</strong></span></div>
 {!history&&<><ReceiptAcknowledgementPanel method={ackMethod} draft={draft} statementKey={ackKey} valid={!!candidate} received={num(amount)} before={(p?.principalBefore??0)+(p?.interestBefore??0)} interest={p?.newInterest??0} remaining={p?.loanBalanceAfter??0} onMethod={setAckMethod} onDraft={setDraft}/><ReceiptDocuments value={attachments} onChange={setAttachments} onBusy={setUploading}/></>}
 {result.problem&&<p role="alert" className="ag-loan-warning">{result.problem}</p>}
 </aside></>;
}
