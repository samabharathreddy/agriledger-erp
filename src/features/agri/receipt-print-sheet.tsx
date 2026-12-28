import {CheckCircle2,ReceiptText,Wallet} from "lucide-react";
import {inWords,money} from "./format";
import {receiptLabel,receiptBalanceContext,receiptMode,receiptSignedAmount,type ReceiptLanguage,type ReceiptPrintData} from "./receipt-print-model";
import "./receipt-print-sheet.css";

export function PaymentReceiptSheet({data,language}:{data:ReceiptPrintData;language:ReceiptLanguage}){
 const l=(key:Parameters<typeof receiptLabel>[0])=>receiptLabel(key,language);
 const value=(n:number|undefined)=>receiptSignedAmount(n,language);
 const row=(key:Parameters<typeof receiptLabel>[0],n:number|undefined,strong=false)=><div className={strong?"ag-pr-strong":""}><dt>{l(key)}</dt><dd>{value(n)}</dd></div>;
 return <div className="ag-pr-receipt" lang={language==="en-te"?"te":language}>
   {data.reversed&&<div className="ag-pr-reversed">{l("reversed")}</div>}
   <section className="ag-pr-amount"><div><small><CheckCircle2 size={14}/> {l("received")}</small><strong>{money(data.amount)}</strong>{(language==="en"||language==="en-te")&&<p>{inWords(data.amount)}</p>}</div><dl><div><dt>{l("mode")}</dt><dd>{receiptMode(data.mode,language)||l("unrecorded")}</dd></div>{data.reference&&<div><dt>{l("reference")}</dt><dd>{data.reference}</dd></div>}</dl></section>
   {data.backdatedAccountSnapshot&&<p className="ag-pr-unrecorded">{receiptBalanceContext(language)}</p>}
   {data.snapshot?<div className="ag-pr-panels"><section><h3><Wallet size={14}/> {l("account")}</h3><dl>{row("previous",data.previous)}{row("interestCharged",data.interestCharged)}{row("payable",data.totalPayable,true)}</dl></section><section><h3><ReceiptText size={14}/> {l("payment")}</h3><dl>{row("principalPaid",data.principalPaid)}{row("interestPaid",data.interestPaid)}{(data.otherPaid??0)>0&&row("otherPaid",data.otherPaid)}{(data.advance??0)>0&&row("advance",data.advance)}{row("received",data.amount,true)}</dl></section></div>:<p className="ag-pr-unrecorded">{l("unrecorded")}: {l("previous")}, {l("remaining")}</p>}
   <section className="ag-pr-allocation"><h3>{data.loanNo?"Cash loan allocation · "+data.loanNo:l("allocation")}</h3>{data.allocations.length?<table><thead><tr><th>{data.loanNo?"Loan no.":l("invoice")}</th><th>{l("principal")}</th><th>{l("interest")}</th><th>{l("total")}</th></tr></thead><tbody>{data.allocations.map((a,i)=><tr key={i}><td>{a.kind?l(a.kind):a.no}</td><td>{a.principal===null?"—":money(a.principal)}</td><td>{a.interest===null?"—":money(a.interest)}</td><td><b>{money(a.total)}</b></td></tr>)}</tbody><tfoot><tr><th colSpan={3}>{l("total")}</th><th>{money(data.allocations.reduce((n,a)=>n+a.total,0))}</th></tr></tfoot></table>:<p>{l("noAllocation")}</p>}</section>
   {((data.seasonDiscount??0)>0||(data.seasonWriteOff??0)>0||data.seasonPromiseDate)&&<section className="ag-pr-allocation"><h3>Season settlement</h3><dl>{(data.seasonDiscount??0)>0&&<div><dt>Discount allowed (non-cash)</dt><dd>{money(data.seasonDiscount)}</dd></div>}{(data.seasonWriteOff??0)>0&&<div><dt>Written off (non-cash)</dt><dd>{money(data.seasonWriteOff)}</dd></div>}{data.seasonPromiseDate&&<div><dt>Next payment promised by</dt><dd>{data.seasonPromiseDate}</dd></div>}</dl>{!!data.seasonDiscountAllocations?.length&&<table><thead><tr><th>Bill</th><th>Discount / write-off</th><th>Due after</th></tr></thead><tbody>{data.seasonDiscountAllocations.map((a,i)=><tr key={i}><td>{a.no}</td><td>{money(a.amount)}</td><td>{money(a.dueAfter)}</td></tr>)}</tbody></table>}</section>}
   <section className="ag-pr-due"><div>{data.remainingInterest!==undefined&&<><span>{l("remainingPrincipal")} <b>{value((data.remaining??0)-data.remainingInterest)}</b></span><span>{l("remainingInterest")} <b>{value(data.remainingInterest)}</b></span></>}</div><div><small>{l("remaining")}</small><strong>{value(data.remaining)}</strong></div></section>
   {data.documents>0&&<small className="ag-pr-documents">{l("documents")}: {data.documents}</small>}
 </div>;
}
