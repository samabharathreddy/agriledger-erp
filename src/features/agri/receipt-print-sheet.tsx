import {CheckCircle2,ReceiptText,Wallet} from "lucide-react";
import {inWordsExact,money} from "./format";
import {receiptLabel,receiptBalanceContext,receiptMode,receiptSignedAmount,type ReceiptLanguage,type ReceiptPrintData} from "./receipt-print-model";
import {receiptLedgerBalanceNote} from "./receipt-account-view";
import "./receipt-print-sheet.css";

export function PaymentReceiptSheet({data,language}:{data:ReceiptPrintData;language:ReceiptLanguage}){
 const l=(key:Parameters<typeof receiptLabel>[0])=>receiptLabel(key,language);
 const value=(n:number|undefined)=>receiptSignedAmount(n,language);
 const row=(key:Parameters<typeof receiptLabel>[0],n:number|undefined,strong=false)=><div className={strong?"ag-pr-strong":""}><dt>{l(key)}</dt><dd>{value(n)}</dd></div>;
 return <div className="ag-pr-receipt" lang={language==="en-te"?"te":language}>
   {data.reversed&&<div className="ag-pr-reversed">{l("reversed")}</div>}
   <section className="ag-pr-balance-strip"><div><small>{l("previous")}</small><strong>{data.previous===undefined?l("unrecorded"):value(data.previous)}</strong></div><div><small>{l("received")}</small><strong>{money(data.amount)}</strong></div><div><small>{l("remaining")}</small><strong>{data.remaining===undefined?l("unrecorded"):value(data.remaining)}</strong></div></section>
   <section className="ag-pr-mode-words"><div><small>{l("mode")}</small><b>{receiptMode(data.mode,language)||l("unrecorded")}</b>{data.reference&&<span>{l("reference")}: {data.reference}</span>}</div>{(language==="en"||language==="en-te")&&<div><small>Amount in words</small><b>{inWordsExact(data.amount)}</b></div>}</section>
   {data.ledgerCalculated&&<p className="ag-pr-unrecorded">{receiptLedgerBalanceNote(data)}</p>}{data.sourceFirmBalance&&<p className="ag-pr-unrecorded">Recorded bills and interest · {data.sourceFirmBalance} only{(data.sourceCreditAvailable??0)>0?" · Separate credit "+money(data.sourceCreditAvailable):""}.</p>}{data.combinedHistoricalSnapshot&&<p className="ag-pr-unrecorded">Original recorded account snapshot includes all firms.</p>}{data.backdatedAccountSnapshot&&<p className="ag-pr-unrecorded">{receiptBalanceContext(language)}</p>}
   {data.snapshot&&(data.interestCharged||data.interestPaid||data.otherPaid||data.advance||data.remainingInterest||data.totalPayable!==undefined&&data.totalPayable!==data.previous||data.principalPaid!==undefined&&data.principalPaid!==data.amount)?<div className="ag-pr-panels"><section><h3><Wallet size={14}/> {l("account")}</h3><dl>{row("previous",data.previous)}{row("interestCharged",data.interestCharged)}{row("payable",data.totalPayable,true)}</dl></section><section><h3><ReceiptText size={14}/> {l("payment")}</h3><dl>{row("principalPaid",data.principalPaid)}{row("interestPaid",data.interestPaid)}{(data.otherPaid??0)>0&&row("otherPaid",data.otherPaid)}{(data.advance??0)>0&&row("advance",data.advance)}{row("received",data.amount,true)}</dl></section></div>:null}
   {((data.seasonDiscount??0)>0||(data.seasonWriteOff??0)>0||data.seasonPromiseDate)&&<section className="ag-pr-allocation"><h3>Other payment details</h3><dl>{(data.seasonDiscount??0)>0&&<div><dt>Discount allowed (non-cash)</dt><dd>{money(data.seasonDiscount)}</dd></div>}{(data.seasonWriteOff??0)>0&&<div><dt>Written off (non-cash)</dt><dd>{money(data.seasonWriteOff)}</dd></div>}{data.seasonPromiseDate&&<div><dt>Next payment promised by</dt><dd>{data.seasonPromiseDate}</dd></div>}</dl></section>}
   {data.remainingInterest!==undefined&&data.remaining!==undefined&&data.remainingInterest>0&&<section className="ag-pr-due"><div>{<><span>{l("remainingPrincipal")} <b>{value((data.remaining??0)-data.remainingInterest)}</b></span><span>{l("remainingInterest")} <b>{value(data.remainingInterest)}</b></span></>}</div><div><small>{l("remaining")}</small><strong>{value(data.remaining)}</strong></div></section>}
   {data.documents>0&&<small className="ag-pr-documents">{l("documents")}: {data.documents}</small>}
 </div>;
}
