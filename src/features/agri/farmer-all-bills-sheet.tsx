import { isHistoricalPaymentIn } from "./vyapar-test-data";
import { date, inWords, money, text } from "./format";
import { type FarmerBillsPrintModel, printLineValue, reportPrintItemDetails, reportBillFirm } from "./farmer-all-bills-print";
import type { Store } from "./types";
import type { PrintOptions } from "./print";
import { isValidLedgerDate } from "./farmer-ledger-analytics";

/** Shared A4/A5 summary: same numbers as the continuous item table. */
export function FarmerAllBillsSummary({report:r}:{report:FarmerBillsPrintModel}){
  return <div className="ag-lpb-sheet-summary">{[["Bills / items",`${r.billCount} / ${r.itemCount}`],["Net billed",money(r.totalBilled)],["Paid / settled",money(r.settled)],["Bill pending",money(r.pending)],["Interest (preview)",money(r.interest)],["Total to pay",money(r.payable)]].map(([label,value])=><span key={label}><small>{label}</small><b>{value}</b></span>)}</div>;
}

export function FarmerAllBillsSheet({report:r,options,store}: {report:FarmerBillsPrintModel;options?:PrintOptions;store:Store}){
  const showBatch=options?.collectionShowBatch!==false,showExpiry=options?.collectionShowExpiry!==false;
  const showUnit=options?.collectionShowUnit!==false,showDue=options?.reportShowDueDate!==false;
  const itemHeading=["Item",showBatch?"batch":"",showExpiry?"expiry":"",options?.collectionShowMfg?"mfg":"",options?.collectionShowCompany?"company":""].filter(Boolean).join(" / ");
  return <section className="ag-lpb-sheet" aria-label="Farmer bill statement">
    <p className="ag-lpb-sheet-counts">{r.paidCount} paid · {r.partialCount} partial · {r.pendingCount} pending{r.cancelledCount?` · ${r.cancelledCount} cancelled shown (excluded)`:""}{r.excludedCancelled?` · ${r.excludedCancelled} cancelled excluded`:""}{r.options.interestOn&&r.options.method==="bag"?` · ${r.pendingBags===null?"Pending bags unknown":`${r.pendingBags} verified pending bags`}`:""}</p>
    {r.historical&&<p className="ag-lpb-sheet-notice">Historical reference only. Account balances are source snapshots and require reconciliation before payment.</p>}
    {!r.blocks.length&&<p className="ag-lpb-sheet-counts">No bills match the selected scope.</p>}
    {r.blocks.length>0&&<table className="ag-lpb-sheet-table ag-lpb-continuous" aria-label="Bills and item details">
      <colgroup><col className="ag-lpb-col-index"/><col className="ag-lpb-col-item"/><col className="ag-lpb-col-qty"/><col className="ag-lpb-col-rate"/><col className="ag-lpb-col-amount"/></colgroup>
      <thead>{r.options.itemWise?<tr><th>#</th><th>{itemHeading}</th><th className="ag-r">Qty</th><th className="ag-r">Rate</th><th className="ag-r">Amount</th></tr>:<tr><th colSpan={4}>Bill / settlement details</th><th className="ag-r">Net billed</th></tr>}</thead>
      {r.blocks.map((a,i)=><tbody key={a.bill.id} className="ag-lpb-bill-group">
        <tr className="ag-lpb-bill-heading">
          <th colSpan={4} scope="rowgroup"><span className="ag-lpb-bill-meta"><strong>{i+1}. Bill {text(a.bill.no)||"number not recorded"}</strong><span>{isValidLedgerDate(a.bill.date)?date(a.bill.date):"Date not recorded"}</span><span>{a.category==="Unclassified"?"Category not recorded":a.category}</span>{options?.reportShowFirm&&<span>{reportBillFirm(a.bill,store)}</span>}<b data-status={a.status}>{a.status.toUpperCase()}</b></span></th>
          <th className="ag-r">{a.status==="Cancelled"?"Excluded":money(a.netBilled)}</th>
        </tr>
        {a.status==="Cancelled"?<tr className="ag-lpb-bill-summary"><td colSpan={5}>Cancelled — excluded from all financial totals.</td></tr>:<>
          {r.options.itemWise&&(a.lines.length?a.lines.map((l,n)=>{const v=printLineValue(l,showUnit);const details=reportPrintItemDetails(l,options);return <tr key={n} className="ag-lpb-item-row"><td>{n+1}</td><td><b>{text(l.product)||"Item not recorded"}</b>{details.length>0&&<small>{details.join(" · ")}</small>}</td><td className="ag-r">{v.qty}</td><td className="ag-r">{v.rate}</td><td className="ag-r">{v.amount}</td></tr>;}):<tr><td colSpan={5}>No item details recorded for this bill.</td></tr>)}
          <tr className="ag-lpb-bill-summary"><td colSpan={5}><div className="ag-lpb-sheet-billtotals">
            <span>Settled <b>{money(a.settled)}</b></span><span>Pending <b>{money(a.pending)}</b></span>{r.options.interestOn&&<span>{a.historicalInterestEstimate?"Interest (estimate)":"Interest"} <b>{money(a.interest)}</b></span>}{showDue&&<span>Due date <b>{a.dueDate?date(a.dueDate):"Not recorded"}</b></span>}
          </div></td></tr>
        </>}
      </tbody>)}
    </table>}
    {r.options.payments&&<section className="ag-lpb-sheet-payments"><h3>Payments received — recorded allocations</h3>{r.payments.length?<table className="ag-lpb-sheet-table"><thead><tr><th>Date / Receipt</th><th>Mode</th><th>Recorded allocation</th><th className="ag-r">Receipt total</th><th className="ag-r">In report</th></tr></thead><tbody>{r.payments.map((p,i)=><tr key={p.receipt.id||i}><td>{isValidLedgerDate(p.receipt.date)?date(p.receipt.date):"Date not recorded"}<small>{text(p.receipt.no)||"Receipt no. unknown"}</small>{isHistoricalPaymentIn(p.receipt)&&<small style={{overflowWrap:"anywhere"}}>Historical Payment-In · {text(p.receipt.sourceSheet)} row {text(p.receipt.sourceRow)}</small>}</td><td>{text(p.receipt.mode)||"Not recorded"}{text(p.receipt.reference)&&text(p.receipt.reference)!==text(p.receipt.no)&&<small>Ref: {text(p.receipt.reference)}</small>}</td><td>{p.allocation.length?p.allocation.map(a=><small key={a.label+String(a.invoiceId)}>{a.label} · {money(a.amount)}</small>):<>Allocation not recorded{text(p.receipt.againstInvoice)?` · Ref: ${text(p.receipt.againstInvoice)}`:""}</>}</td><td className="ag-r">{money(p.received)}</td><td className="ag-r">{p.scopedAmount===null?"—":money(p.scopedAmount)}</td></tr>)}</tbody><tfoot><tr><th colSpan={3}>Total receipts shown / known scoped allocation</th><th className="ag-r">{money(r.payments.reduce((n,p)=>n+p.received,0))}</th><th className="ag-r">{money(r.payments.reduce((n,p)=>n+(p.scopedAmount??0),0))}{r.payments.some(p=>p.scopedAmount===null)?"*":""}</th></tr></tfoot></table>:<p className="ag-lpb-sheet-counts">No recorded payments linked to the selected scope.</p>}
      {r.unlinkedPayments>0&&<p className="ag-lpb-sheet-counts">Unverified payment allocations are not inferred or added to bill settlements. Receipt totals may include amounts outside this scope.</p>}</section>}
    <div className="ag-lpb-sheet-final"><div><p>{r.explanation} Interest is for this preview only; it is not posted to the farmer ledger. Settled is the recorded total after returns/adjustments, not a duplicate cash receipt total.</p><p className="ag-lpb-sheet-words">{inWords(r.payable)}</p></div><dl><div><dt>Bill pending</dt><dd>{money(r.pending)}</dd></div>{r.accountAdjustment!==0&&<div><dt>{r.historical?"Historical account difference":"Non-bill account balance / credit"}</dt><dd>{money(r.accountAdjustment)}</dd></div>}<div><dt>Interest (print-only)</dt><dd>{money(r.interest)}</dd></div>{r.amountDue+r.interest<0&&<div><dt>Credit remaining</dt><dd>{money(-(r.amountDue+r.interest))}</dd></div>}<div className="ag-lpb-sheet-due"><dt>Total to pay</dt><dd>{money(r.payable)}</dd></div></dl></div>
  </section>;
}
