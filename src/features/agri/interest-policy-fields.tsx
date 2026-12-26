import { useState } from "react";
import { Leaf, Sprout, FlaskConical, ChevronDown } from "lucide-react";
import { money,date } from "./format";
import { type CategoryInterestTerms, type InterestCategory, type InterestPolicy, type InterestRule } from "./interest-policy";
import type { pendingBillInterest } from "./ledger-interest";
import "./interest-category.css";
const categories:InterestCategory[]=["Fertilizer","Seed","Pesticide"];
const icons={Fertilizer:Leaf,Seed:Sprout,Pesticide:FlaskConical};
type Result=ReturnType<typeof pendingBillInterest>;
export function InterestPolicyFields({policy,onChange,onSave}:{policy:InterestPolicy;onChange:(p:InterestPolicy)=>void;onSave?:()=>void}){
 return <div className="ag-receipt-docs"><b>Interest rules by category</b><div className="ag-il-formgrid">{categories.map(c=><label key={c}><span>{c}</span><select aria-label={c+" interest rule"} value={policy[c]} onChange={e=>onChange({...policy,[c]:e.target.value as InterestRule})}><option value="none">No interest</option><option value="all">All unpaid bills</option><option value="select">Select individual bills</option></select></label>)}</div>{onSave&&<button className="ag-btn ag-btn-outline" type="button" onClick={onSave}>Save firm defaults</button>}</div>;
}
export function CategoryInterestEditor({policy,terms,selectedIds,result,end,onPolicy,onTerms,onSelected,onSave}:{policy:InterestPolicy;terms:CategoryInterestTerms;selectedIds:string[];result:Result;end:string;onPolicy:(p:InterestPolicy)=>void;onTerms:(t:CategoryInterestTerms)=>void;onSelected:(ids:string[])=>void;onSave?:()=>void}){
 const [expanded,setExpanded]=useState<InterestCategory|null>(null);
 const update=(c:InterestCategory,patch:Partial<CategoryInterestTerms[InterestCategory]>)=>onTerms({...terms,[c]:{...terms[c],...patch}});
 const round=(num:number)=>Math.round(num*100)/100;
 return <div className="ag-category-interest">
 {categories.map(c=>{const Icon=icons[c],rows=result.rows.filter(r=>r.category===c),pending=round(rows.reduce((n,r)=>n+r.due,0)),eligible=rows.filter(r=>r.eligible),interest=round(eligible.reduce((n,r)=>n+r.interest,0)),t=terms[c],err=eligible.some(r=>r.problem);
 return <section key={c} className={`ag-ci-section ag-ci-${c.toLowerCase()}`}>
 <header className="ag-ci-header"><span className="ag-ci-icon"><Icon size={18}/></span><div><b>{c}</b><small>{rows.length} unpaid {rows.length===1?"bill":"bills"} · {money(pending)}</small></div><label className="ag-ci-rule"><span className="ag-ci-sr">Interest rule</span><select aria-label={c+" interest rule"} value={policy[c]} onChange={e=>{const rule=e.target.value as InterestRule;onPolicy({...policy,[c]:rule});if(rule==="select")setExpanded(c);}}><option value="none">No interest</option><option value="all">All unpaid</option><option value="select">Select bills</option></select></label></header>
 {policy[c]!=="none"&&<div className="ag-ci-fields"><label><span>Rate %</span><input aria-label={c+" interest rate"} type="number" min=".01" max="100" step=".01" placeholder="Agreed %" value={t.rate} onChange={e=>update(c,{rate:e.target.value})}/></label><label><span>Period</span><select aria-label={c+" rate period"} value={t.period} onChange={e=>update(c,{period:e.target.value as "Monthly"|"Annual"})}><option>Monthly</option><option>Annual</option></select></label><label><span>From date</span><input aria-label={c+" interest start date"} type="date" max={end} value={t.start} onChange={e=>update(c,{start:e.target.value})}/></label></div>}
 <div className="ag-ci-footer"><span>{policy[c]==="none"?"No interest":`${eligible.length} eligible · ${money(round(eligible.reduce((n,r)=>n+r.due,0)))}`}</span><b>{err?"Review terms":`Interest ${money(interest)}`}</b><button type="button" className="ag-ci-view" aria-expanded={expanded===c} onClick={()=>setExpanded(expanded===c?null:c)}>Bills <ChevronDown size={13}/></button></div>
 {expanded===c&&<div className="ag-lc-allocation-table"><table><thead><tr><th>Original bill</th><th>Principal due</th><th>Interest</th></tr></thead><tbody>{rows.map(r=><tr key={r.id}><td>{policy[c]==="select"&&<input type="checkbox" aria-label={`Include ${c} bill ${r.no}`} checked={selectedIds.includes(r.id)} onChange={e=>onSelected(e.target.checked?[...selectedIds,r.id]:selectedIds.filter(id=>id!==r.id))}/>} <b>{r.no}</b><small>{date(r.date)}{r.problem?` · ${r.problem}`:""}</small></td><td>{money(r.due)}</td><td>{r.problem?"Review":r.eligible?money(r.interest):"No interest"}</td></tr>)}{!rows.length&&<tr><td colSpan={3}>No unpaid {c.toLowerCase()} bills.</td></tr>}</tbody></table></div>}
 </section>;})}
 {result.rows.some(r=>r.category==="Mixed"||r.category==="Unclassified")&&<details className="ag-ci-unknown"><summary>Mixed / unknown bills · no interest ({result.rows.filter(r=>r.category==="Mixed"||r.category==="Unclassified").length})</summary>{result.rows.filter(r=>r.category==="Mixed"||r.category==="Unclassified").map(r=><div key={r.id}>{r.no} · {money(r.due)} · {r.reason}</div>)}</details>}
 <div className="ag-ci-total"><span>Total principal due <b>{money(result.totalPrincipal)}</b></span><span>New interest <b>{result.problem?"Review":money(result.interest)}</b></span><span>Principal + interest <b>{result.problem?"—":money(result.totalPrincipal+result.interest)}</b></span></div>
 {result.problem&&<p role="alert" className="ag-ci-alert">{result.problem}</p>}
 {onSave&&<button className="ag-btn ag-btn-outline" type="button" onClick={onSave}>Save category defaults for this firm</button>}
 </div>;
}
