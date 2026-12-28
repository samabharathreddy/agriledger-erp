import { useMemo, useState, type ReactNode } from "react";
import { Banknote, CalendarDays, ChevronLeft, ChevronRight, CircleAlert, HandCoins, Landmark, ReceiptText } from "lucide-react";
import { date, money, todayIso } from "./format";
import { financeReport } from "./financial-reports";
import type { Store } from "./types";
import "./financial-report-sheet.css";

function ReadTable<T>({title,desc,heads,rows,cells,rowKey}:{
 title:string;desc:string;heads:string[];rows:T[];cells:(r:T)=>ReactNode[];rowKey:(r:T,index:number)=>string;
}){
 const [page,setPage]=useState(1),size=20,pages=Math.max(1,Math.ceil(rows.length/size)),cur=Math.min(pages,page);
 return <section className="ag-card ag-fin-table-card">
  <header className="ag-card-head"><div><h2>{title}</h2><p>{desc}</p></div><span className="ag-fin-count">{rows.length} rows</span></header>
  {rows.length>0?<><div className="ag-table-scroll">
  <table className="ag-table"><thead><tr>{heads.map((h,i)=><th key={i}>{h}</th>)}</tr></thead>
  <tbody>{rows.slice((cur-1)*size,cur*size).map((row,i)=><tr key={rowKey(row,i+(cur-1)*size)}>{cells(row).map((cell,j)=><td key={j}>{cell}</td>)}</tr>)}</tbody></table></div>
  <div className="ag-fin-pages ag-noprint"><span>Showing {(cur-1)*size+1}–{Math.min(cur*size,rows.length)} of {rows.length}</span><button type="button" className="ag-btn ag-btn-outline" disabled={cur===1} onClick={()=>setPage(cur-1)}><ChevronLeft size={15}/> Previous</button><span>{cur} / {pages}</span><button type="button" className="ag-btn ag-btn-outline" disabled={cur===pages} onClick={()=>setPage(cur+1)}>Next <ChevronRight size={15}/></button></div></>:<div className="ag-fin-empty">No matching recorded entries</div>}
 </section>;
}

const Money=({value,tone}:{value:number|null;tone?:string})=><span className={"ag-fin-money"+(tone?" ag-fin-"+tone:"")}>{value===null?"Review needed":money(value)}</span>;

export function FinancialReportSheet({store,firm,shop,history}:{store:Store;firm:string;shop:string;history?:boolean}){
 const [range,setRange]=useState<"all"|"month"|"custom">("all");
 const [customFrom,setCustomFrom]=useState(""),[customTo,setCustomTo]=useState("");
 const today=todayIso(),from=range==="month"?today.slice(0,8)+"01":range==="custom"?customFrom:"",to=range==="month"?today:range==="custom"?customTo:"";
 const invalid=range==="custom"&&!!from&&!!to&&from>to;
 const report=useMemo(()=>financeReport(store,firm,from,to,!!history),[store,firm,from,to,history]);
 const interestReceived=report.billInterest.total+report.loanInterest.total;
 const cash=report.billInterest.monetary+report.loanInterest.monetary;
 const nonCash=report.billInterest.nonCash+report.loanInterest.nonCash;
 const unverified=report.billInterest.unverifiedMode+report.loanInterest.unverifiedMode;
 const [details,setDetails]=useState<"loans"|"interest"|"postings"|"review"|"reversals">("loans");
 const tabItems=[["loans","Loan balances",report.loanBalances.length],["interest","Bill interest balances",report.billBalances.length],["postings","Period postings",report.postings.length],["review","Needs review",report.review.length],["reversals","Reversals",report.reversals.length]] as const;
 return <section className="ag-fin-report" aria-label="Loan and interest reports">
 <header className="ag-fin-header"><div><span><Landmark size={16}/> {shop||"Active firm"}</span><h2>Cash loans &amp; interest</h2><p>Principal and interest are separate from product sales revenue.</p></div><span className="ag-fin-badge">Read-only report</span></header>
 {history&&<div className="ag-fin-alert"><CircleAlert size={16}/> Imported source receipts without links need review. New working-account loan and interest postings are included when they have exact allocations.</div>}
 <div className="ag-fin-filters ag-noprint"><div className="ag-tabs" role="group" aria-label="Financial activity period">{([["all","All time"],["month","This month"],["custom","Custom dates"]] as const).map(([k,l])=><button type="button" key={k} aria-pressed={k===range} className={k===range?"ag-on":""} onClick={()=>setRange(k)}>{l}</button>)}</div>
 {range==="custom"&&<div className="ag-fin-dates"><label>From <input type="date" value={customFrom} aria-label="Financial report from date" onChange={e=>setCustomFrom(e.target.value)}/></label><label>To <input type="date" value={customTo} aria-label="Financial report to date" onChange={e=>setCustomTo(e.target.value)}/></label></div>}
 <span><CalendarDays size={14}/> {from?date(from):"Beginning"} – {to?date(to):"Latest recorded"}</span></div>
 {invalid?<div className="ag-fin-alert"><CircleAlert size={16}/> Start date cannot be after the end date.</div>:<>
 <div className="ag-fin-kpis">
  <article><Banknote size={19}/><small>Principal given · activity</small><b>{money(report.loanGiven)}</b><span>Money lent, not an expense or sale</span></article>
  <article><HandCoins size={19}/><small>Principal recovered · activity</small><b>{money(report.loanPrincipalRecovered)}</b><span>Monetary {money(report.loanPrincipalMonetary)} · crop {money(report.loanPrincipalNonCash)}{report.loanPrincipalRecovered-report.loanPrincipalMonetary-report.loanPrincipalNonCash>0?` · other ${money(report.loanPrincipalRecovered-report.loanPrincipalMonetary-report.loanPrincipalNonCash)}`:""}</span></article>
  <article><ReceiptText size={19}/><small>Interest collected · activity</small><b>{money(interestReceived)}</b><span>Bill {money(report.billInterest.total)} · loan {money(report.loanInterest.total)}</span></article>
  <article><Landmark size={19}/><small>Verified principal remaining · current</small><b>{money(report.loanRemaining)}</b><span>{report.unverifiedLoans} loan(s) need review</span></article>
 </div>
 <div className="ag-two-col ag-fin-summary">
 <section className="ag-card"><header className="ag-card-head"><div><h2>Interest activity</h2><p>Selected dates · actual assessments and settlement links</p></div></header>
 <div className="ag-table-scroll"><table className="ag-table"><thead><tr><th>Type</th><th className="ag-r">Assessed</th><th className="ag-r">Monetary</th><th className="ag-r">Crop offset</th><th className="ag-r">Other mode</th></tr></thead>
 <tbody><tr><td>Bill interest</td><td className="ag-r">{money(report.billAssessed)}</td><td className="ag-r">{money(report.billInterest.monetary)}</td><td className="ag-r">{money(report.billInterest.nonCash)}</td><td className="ag-r">{money(report.billInterest.unverifiedMode)}</td></tr><tr><td>Loan interest</td><td className="ag-r">{money(report.loanAssessed)}</td><td className="ag-r">{money(report.loanInterest.monetary)}</td><td className="ag-r">{money(report.loanInterest.nonCash)}</td><td className="ag-r">{money(report.loanInterest.unverifiedMode)}</td></tr><tr className="ag-fin-total"><td>Total</td><td className="ag-r">{money(report.billAssessed+report.loanAssessed)}</td><td className="ag-r">{money(cash)}</td><td className="ag-r">{money(nonCash)}</td><td className="ag-r">{money(unverified)}</td></tr></tbody></table></div>
 <p className="ag-footnote">Monetary = cash, bank, UPI, card or cheque receipts. Crop offsets are non-cash. Unverified mode is not cash. Interest charged within original sale invoices: {money(report.embeddedInterest)} needs review; collected interest is not inferred from the bill total.</p></section>
 <section className="ag-card"><header className="ag-card-head"><div><h2>Current verified balance</h2><p>All active records · independent of period filter</p></div></header><dl className="ag-ledger"><div><dt>Lifetime recorded principal given</dt><dd>{money(report.loanGivenLifetime)}</dd></div><div><dt>Loan principal remaining</dt><dd>{money(report.loanRemaining)}</dd></div><div><dt>Bill interest remaining</dt><dd>{money(report.billInterestRemaining)}</dd></div><div><dt>Loan interest remaining</dt><dd>{money(report.loanInterestRemaining)}</dd></div><div className="ag-ledger-total"><dt>Total verified loan &amp; interest due</dt><dd>{money(report.loanRemaining+report.billInterestRemaining+report.loanInterestRemaining)}</dd></div></dl><p className="ag-footnote">Excludes unpaid product-bill principal and unverified balances. No interest estimates or future accruals are posted by this report.</p></section>
 </div>
 {report.review.length>0&&<div className="ag-fin-alert"><CircleAlert size={17}/><div><b>{report.review.length} reconciliation flags</b><span>Historical receipts, opening balances and ambiguous allocations are not counted as verified interest or loan repayment. View details before making corrections.</span></div><button type="button" className="ag-btn ag-btn-outline" onClick={()=>setDetails("review")}>Review</button></div>}
 <nav className="ag-fin-tabs ag-tabs ag-noprint" aria-label="Financial report details">{tabItems.map(([k,l,n])=><button type="button" key={k} className={k===details?"ag-on":""} aria-pressed={k===details} onClick={()=>setDetails(k)}>{l} <span>{n}</span></button>)}</nav>
 {details==="loans"&&<ReadTable key="loans" title="Loan balances" desc="Current verified balances · individual original loan vouchers" heads={["Loan no.","Farmer","Given date","Principal given","Linked principal recovered","Principal due","Interest assessed","Interest paid","Interest due","Status"]} rows={report.loanBalances} rowKey={r=>r.id} cells={r=>[r.reference,r.party,date(r.date),<Money value={r.given}/>,<Money value={r.recovered} tone="good"/>,<Money value={r.remaining}/>,<Money value={r.assessed}/>,<Money value={r.interestPaid} tone="good"/>,<Money value={r.interestRemaining}/>,r.reason?<span className="ag-fin-warn" title={r.reason}>Review</span>:r.remaining===0&&r.interestRemaining===0?"Closed":"Outstanding"]}/>}
 {details==="interest"&&<ReadTable key="interest" title="Bill interest balances" desc="Current assessments with verified invoice and receipt links" heads={["Invoice no.","Farmer","Assessment date","Interest assessed","Collected","Remaining"]} rows={report.billBalances} rowKey={r=>r.key} cells={r=>[r.reference,r.party,date(r.date),<Money value={r.charged}/>,<Money value={r.paid} tone="good"/>,<Money value={r.remaining}/>]}/>}
 {details==="postings"&&<ReadTable key={"postings:"+from+to} title="Period postings" desc="Verified disbursements and allocations only; payment amounts separated by type" heads={["Date","Reference","Farmer","Loan / invoice","Category","Tender","Amount"]} rows={report.postings} rowKey={(r,i)=>r.reference+":"+i} cells={r=>[date(r.date),r.reference,r.party,r.account,r.category,r.tender,<Money value={r.amount}/>]}/>}
 {details==="review"&&<ReadTable key="review" title="Needs review" desc="Current data quality flags · amounts shown are original references, not sums due" heads={["Type","Date","Farmer","Reference","Recorded amount","Reason"]} rows={report.review} rowKey={r=>r.id} cells={r=>[r.kind,date(r.date),r.party,r.reference,<Money value={r.amount}/>,r.reason]}/>}
 {details==="reversals"&&<ReadTable key={"reversals:"+from+to} title="Reversal audit" desc="Original records excluded from totals. Receipt and assessment amounts are different concepts; do not add them." heads={["Event","Reversal date","Original date","Farmer","Reference","Original amount"]} rows={report.reversals} rowKey={(r,i)=>r.reference+":"+i} cells={r=>[r.kind,r.date?date(r.date):"Not recorded",date(r.originalDate),r.party,r.reference,<Money value={r.amount}/>]}/>}
 </>}
 </section>;
}
