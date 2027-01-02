import { Banknote, CalendarDays, ChevronDown, ClipboardList, Clock3, HandCoins, Landmark, ReceiptText, ShieldCheck, UserRound, Wallet, Wheat, Hash, Building2 } from "lucide-react";
import {useState} from "react";
import {date,money,text,displayPartyName} from "./format";
import {receiptSignedAmount} from "./receipt-print-model";
import {isActiveReceipt,receiptGroup} from "./payment-in-register-model";
import {receiptAccountView,receiptLedgerBalanceNote,receiptFirmNames} from "./receipt-account-view";
import {isHistoricalPaymentIn} from "./vyapar-test-data";
import type {Row,Store} from "./types";

export function PaymentReceiptDetail({row,store}:{row:Row;store:Store}){
 const [linkedOpen,setLinkedOpen]=useState(false);
 const data=receiptAccountView(row,store),group=receiptGroup(row),source=isHistoricalPaymentIn(row),firm=receiptFirmNames(row,store);
 const recordedId=text(row.sourcePartyId||row.historicalCustomerId||row.customerId),parties=(store.customers??[]).filter(p=>p.name===row.customer),farmer=recordedId?(store.customers??[]).find(p=>p.id===recordedId):parties.length===1?parties[0]:undefined;
 const received=group==="Crop adjustments"?"Crop adjusted":"Received",status=!isActiveReceipt(row)?text(row.status)||"Inactive":group==="Crop adjustments"?"Adjusted":text(row.status)==="Unused"?"Not linked":text(row.status)==="Partially Used"?"Partly linked":"Received";
 const balance=(n:number|undefined)=>n===undefined?"Not recorded":receiptSignedAmount(n,"en");
 const linked=data.allocations.filter(a=>!a.kind),sum=linked.reduce((n,a)=>n+Math.round(a.total*100),0)/100;
 const statusTone=isActiveReceipt(row)?"success":"warning";
 return <div className="ag-pi-detail-page">
  <div className="ag-pi-detail-identity"><div className="ag-pi-detail-avatar"><UserRound size={22}/></div><div><small>Farmer / party</small><h3>{displayPartyName(row.customer)||"Name not recorded"}</h3><p>{[text(farmer?.village),text(farmer?.phone)].filter(Boolean).join(" · ")||"No contact details recorded"}</p></div><span className={"ag-pi-detail-status "+statusTone}>{status}</span></div>
  <section className="ag-pi-detail-balances" aria-label="Payment summary">
    <article><span className="ag-pi-detail-icon slate"><Wallet size={18}/></span><small>Previous balance</small><b data-unrecorded={data.previous===undefined}>{balance(data.previous)}</b></article>
    <article className={group==="Crop adjustments"?"crop":"received"}><span className="ag-pi-detail-icon green">{group==="Crop adjustments"?<Wheat size={18}/>:<HandCoins size={18}/>}</span><small>{received}</small><b>{money(data.amount)}</b></article>
    <article><span className="ag-pi-detail-icon amber"><Banknote size={18}/></span><small>Current balance</small><b data-unrecorded={data.remaining===undefined}>{balance(data.remaining)}</b></article>
  </section>
  {data.ledgerCalculated&&<p className="ag-pi-detail-note">{receiptLedgerBalanceNote(data)}</p>}
  <section className="ag-pi-detail-card"><header><ReceiptText size={17}/> Payment details</header><dl>
    <div><dt><ReceiptText size={14}/> Receipt no.</dt><dd>{text(row.no)||"Not recorded"}</dd></div>
    <div><dt><CalendarDays size={14}/> Payment date</dt><dd>{date(row.date)||"Not recorded"}</dd></div>
    <div><dt><Wallet size={14}/> Payment mode</dt><dd className="ag-pi-detail-mode">{group==="UPI"?<img width={48} height={17} alt="UPI" src="/upi-brand.svg"/>:group==="Cash"?<Banknote size={16}/>:group==="Bank"?<Landmark size={16}/>:<Wallet size={16}/>}<span>{text(row.mode)||"Not recorded"}</span></dd></div>
    <div><dt><Building2 size={14}/> Firm</dt><dd title={firm.firmBasis}>{firm.label}{firm.firmBasis.startsWith("Fully allocated")||firm.firm==="Multiple firms"?" (linked)":""}</dd></div>
    <div><dt><Hash size={14}/> Reference</dt><dd>{data.reference||"Not recorded"}</dd></div>
    <div><dt><Clock3 size={14}/> Time</dt><dd>{data.time==="—"?"Not recorded":data.time}</dd></div>
    {data.interestPaid!==undefined&&data.interestPaid>0&&<div><dt><HandCoins size={14}/> Interest paid</dt><dd>{money(data.interestPaid)}</dd></div>}
    {data.principalPaid!==undefined&&data.interestPaid!==undefined&&data.interestPaid>0&&<div><dt><Banknote size={14}/> Principal paid</dt><dd>{money(data.principalPaid)}</dd></div>}
  </dl>{data.combinedHistoricalSnapshot&&<p className="ag-pi-detail-note">Recorded account balance includes all firms.</p>}{data.sourceFirmBalance&&<p className="ag-pi-detail-note">Balance shown for {data.sourceFirmBalance}.</p>}</section>
  {(linked.length>0||data.invoiceReference)&&<details className="ag-pi-detail-collapse" onToggle={e=>setLinkedOpen(e.currentTarget.open)}><summary><ClipboardList size={17}/><span><b>Linked bill details</b><small>{linked.length?linked.length+" bill records · "+money(sum)+" allocated": "Recorded invoice reference"}</small></span><ChevronDown size={17}/></summary><div className="ag-pi-detail-linkbody">{linkedOpen&&(linked.length?<table><thead><tr><th>Invoice</th><th>Allocated amount</th></tr></thead><tbody>{linked.map((a,i)=><tr key={i}><td>{a.no}</td><td>{money(a.total)}</td></tr>)}</tbody></table>:<p>{data.invoiceReference}</p>)}</div></details>}
  {source&&<details className="ag-pi-detail-collapse"><summary><ShieldCheck size={17}/><span><b>Original record / audit</b><small>Source and transaction history</small></span><ChevronDown size={17}/></summary><div className="ag-pi-detail-audit"><p>Workbook: {text(row.sourceWorkbook)||"Not recorded"}</p><p>Sheet: {text(row.sourceSheet)||"Not recorded"} · Row: {text(row.sourceRow)||"Not recorded"}</p><p>Original status: {text(row.sourceStatus)||"Not recorded"}</p>{Boolean(row.sourceDescription)&&<p>{text(row.sourceDescription)}</p>}</div></details>}
 </div>;
}
