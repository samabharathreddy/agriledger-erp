import {historicalSettlementActivity} from "./historical-season";
import {FarmerAllBillsDialog} from "./farmer-all-bills-dialog";
import {historicalReceiptReversalProblem} from "./historical-payment";
import {CollectModal} from "./inside-ledger";
import { isPaddyReceipt } from "./paddy-settlement";
import {seasonLoanAllocationProblem} from "./loan-repayment";
import { firmInterestPolicy, isInterestPolicy, firmCategoryTerms, readCategoryTerms, type InterestPolicy, type CategoryInterestTerms } from "./interest-policy";
import { CategoryInterestEditor } from "./interest-policy-fields";
import { farmerPostingProblem } from "./farmer-safeguards";
import { ledgerBillTotals, receiptAllocationPreview, settlementReversalProblem } from "./farmer-ledger-model";
import { pendingBillInterest,openInterestCharges,type InterestBillScope } from "./ledger-interest";
import "./ledger-carry.css";
import { Printer, Sprout, Undo2 } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { addDays, date, daysUntil, dueOf, live, money, moneyShort, nextNumber, num, seasonOf, sum, text, todayIso, totalsOf , displayPartyName } from "./format";
import { PAY_MODES } from "./modules";
import { buildDoc, statementDoc } from "./print";
import type { ScreenProps } from "./shell";
import type { Row } from "./types";
import { Empty, Modal, Pill, Stats } from "./ui";

interface Form {
  customer: string;
  /** Interest per month, in percent, on bills older than the customer's credit days. */
  rate: number;
  interestStart:string;
  interestPeriod:"Monthly"|"Annual";
  interestScope:InterestBillScope;
  interestPolicy:InterestPolicy;
  interestSelectedIds:string[];
  interestCategoryTerms:CategoryInterestTerms;
  interestEnabled:boolean;
  received: number | null;
  mode: string;
  discount: number;
  writeOff: boolean;
  promiseDate: string;
  notes: string;
}

/**
 * Season settlement.
 *
 * Farmers buy on credit through the season and pay after harvest, often 70 to 80
 * percent of what they owe. This screen takes that payment and makes the shop
 * decide, in writing, what happens to the rest: carried forward to the next
 * season with a promised date, reduced by a discount, or written off.
 */
export function SeasonSettlement(props:ScreenProps) {
  const {api,notify,ui,prefill}=props;
  const [historicalPick,setHistoricalPick]=useState<Row|null>(null);
  const [historicalStatement,setHistoricalStatement]=useState<Row|null>(null);
  const { store } = api;
  const today = todayIso();
  const customers = (store.customers ?? []).filter((c) => c.name !== "Walk-in customer"&&(api.bulkTest?c.sourceImport===true:c.sourceImport!==true));
  const invoices = live(store["sales-invoices"] ?? []).filter(r=>api.bulkTest?r.sourceImport===true:r.sourceImport!==true);
  const settlements = (store.settlements ?? []).filter(r=>api.bulkTest?r.historicalSeasonClosure===true:r.historicalTest!==true);

  // The current season and the three before it.
  const seasons = useMemo(() => [...new Set([...Array.from({ length: 12 }, (_, i) => seasonOf(addDays(today, -i * 45))),...invoices.map(r=>seasonOf(text(r.date))),...(prefill?.season&&typeof prefill.season==="string"?[prefill.season]:[])])], [today,store["sales-invoices"],prefill?.season]);
  const [season, setSeason] = useState(seasons.includes(text(prefill?.season))?text(prefill?.season):seasons[0]);
  const [form, setForm] = useState<Form | null>(null);

  const [pending,setPending]=useState<{no:string;thenPrint:boolean}|null>(null);
  const open=(name:string)=>{
    if(api.bulkTest){const c=customers.filter(c=>c.name===name);if(c.length===1)setHistoricalPick(c[0]);else notify("Select a unique farmer.");return;}
    const issue=farmerPostingProblem(store,name,api.firmId||"main");
    if(issue){notify(issue);return;}
    setForm({customer:name,rate:name===prefill?.customer?num(prefill?.interestRate):0,interestStart:name===prefill?.customer?text(prefill?.interestStart):"",interestPeriod:prefill?.interestPeriod==="Annual"?"Annual":"Monthly",interestScope:prefill?.interestScope==="carry"||prefill?.interestScope==="season"?prefill.interestScope:"all",interestPolicy:name===prefill?.customer&&isInterestPolicy(prefill.interestPolicy)?prefill.interestPolicy:firmInterestPolicy(store,api.firmId||"main"),interestSelectedIds:name===prefill?.customer&&Array.isArray(prefill.interestSelectedIds)?prefill.interestSelectedIds.filter((x):x is string=>typeof x==="string"):[],interestCategoryTerms:name===prefill?.customer&&prefill?.interestCategoryTerms?readCategoryTerms(prefill.interestCategoryTerms):firmCategoryTerms(store,api.firmId||"main"),interestEnabled:name===prefill?.customer&&!!prefill?.interestCategoryTerms,received:name===prefill?.customer&&typeof prefill?.collectionAmount==="number"&&prefill.collectionAmount>=0?prefill.collectionAmount:null,mode:name===prefill?.customer&&typeof prefill?.collectionMode==="string"&&PAY_MODES.includes(prefill.collectionMode)?prefill.collectionMode:"Cash",discount:0,writeOff:false,promiseDate:addDays(today,30),notes:""});
  };

  // Arriving from a customer's menu opens that customer's settlement straight away.
  useEffect(() => {
    const wanted = text(prefill?.customer);
    if (wanted && customers.some((c) => c.name === wanted && num(c.balance) > 0)) open(wanted);
    // Runs once when the screen opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const rows = customers
    .filter((c) => num(c.balance) > 0)
    .map((c) => {
      const own = invoices.filter((r) => r.customer === c.name);
      const inSeason = own.filter((r) => season==="All seasons"||seasonOf(text(r.date)) === season);
      const unpaid = own.filter((r) => dueOf(r) > 0).sort((a, b) => (text(a.date) < text(b.date) ? -1 : 1));
      return {
        customer: c,
        billed: ledgerBillTotals(inSeason).billed,
        paid: ledgerBillTotals(inSeason).settled,
        oldest: unpaid[0],
      };
    })
    .sort((a, b) => num(b.customer.balance) - num(a.customer.balance));

  /* ---------- The settlement being typed ---------- */
  const party = form ? customers.find((c) => c.name === form.customer) : undefined;
  const due = num(party?.balance);
  const interestPreview=form&&party&&form.interestEnabled?pendingBillInterest(invoices,store.receipts??[],settlements,{rate:form.rate,period:form.interestPeriod,start:form.interestStart,end:today,scope:form.interestScope,season,policy:form.interestPolicy,selectedIds:form.interestSelectedIds,categoryTerms:form.interestCategoryTerms},today,party,store.products??[]):null;
  const interest=interestPreview&&!interestPreview.problem?interestPreview.interest:0;
  const owed = due + interest;
  const received = form ? Math.min(owed, form.received ?? owed) : 0;
  const discount = form ? Math.min(owed - received, num(form.discount)) : 0;
  const remaining = Math.max(0, owed - received - discount);
  const loanSettlementIssue=form&&party?seasonLoanAllocationProblem(store,{customer:party.name,firmId:api.firmId||"main",received,discount,writeOff:form.writeOff,interest,verifiedBillInterest:!!interestPreview&&!interestPreview.problem}):"";
  const allocation=form?receiptAllocationPreview(invoices.filter(r=>r.customer===form.customer),due,received):null;

  const save = (thenPrint: boolean) => {
    if(pending)return;
    if(interestPreview?.problem){notify(interestPreview.problem);return;}
    if(loanSettlementIssue){notify(loanSettlementIssue);return;}
    if(form&&party){const open=openInterestCharges(settlements,store.receipts??[],party.name,text(party.firmId)||"main").reduce((n,c)=>n+c.due,0)+interest;const principal=ledgerBillTotals(invoices.filter(r=>r.customer===party.name)).due;if(open>0&&discount+(form.writeOff?remaining:0)>Math.max(0,principal-received)+0.005){notify("Discount/write-off cannot silently waive assessed interest. Collect or review the interest separately.");return;}}
    if (!form||!party||due<=0||!Number.isFinite(received)||received<0||discount<0||form.rate<0){notify("Enter valid settlement amounts.");return;}
    const no = nextNumber([...settlements,...(store["settlement-reversals"]??[])], "no", "ST");
    const input = { no, date: today, season, customer: form.customer, interest, interestTerms:interest>0?{rate:form.rate,period:form.interestPeriod,start:form.interestStart,end:today,scope:form.interestScope,season,policy:form.interestPolicy,selectedIds:form.interestSelectedIds,categoryTerms:form.interestCategoryTerms}:undefined, interestBillBreakdown:interest>0?interestPreview?.rows.filter(r=>r.eligible):undefined, received, mode: form.mode, discount, writeOff: form.writeOff, promiseDate: form.promiseDate, notes: [form.notes.trim(),interest>0?`Category-wise interest through ${today} · ${interestPreview?.count??0} original bills (see stored breakdown)`:""].filter(Boolean).join(" · ") };
    const issue=farmerPostingProblem(store,input.customer,api.firmId||"main");
    if(issue){notify(issue);return;}
    setPending({no,thenPrint});
    api.settleSeason(input);
  };

  useEffect(()=>{
    if(!pending)return;
    const saved=settlements.find(s=>s.no===pending.no);
    setPending(null);
    if(!saved){notify("Settlement not saved. Current balance or account restrictions may have changed.");return;}
    notify(`Settlement ${pending.no} saved`);
    if(pending.thenPrint){const doc=buildDoc("settlements",saved,store);if(doc)ui.print(doc);}
    setForm(null);
  },[pending,store]);
  const promised = customers.filter((c) => c.promiseDate && num(c.balance) > 0);
  const importedActivity=api.bulkTest?historicalSettlementActivity(settlements,season):null;
  const displayedSettlements=importedActivity?.history??settlements;

  return (
    <>
      <header className="ag-page-head">
        <div>
          <h1>Season settlement</h1>
          <p>Take the harvest payment from each farmer. If they pay only part, choose what happens to the rest so it is never forgotten.</p>
        </div>
        <div className="ag-actions ag-noprint">
          <select aria-label="Season" className="ag-filter" value={season} onChange={(event) => setSeason(event.target.value)}>
            {(api.bulkTest?[...seasons,"All seasons"]:seasons).map((option) => (
              <option key={option}>{option}</option>
            ))}
          </select>
        </div>
      </header>

      {historicalStatement&&<FarmerAllBillsDialog {...props} customer={historicalStatement} bills={(store["sales-invoices"]??[]).filter(b=>b.sourceImport===true&&b.customer===historicalStatement.name)} receipts={(store.receipts??[]).filter(r=>r.historicalCustomerId===historicalStatement.id||r.sourcePartyId===historicalStatement.id)} initialStatement onClose={()=>setHistoricalStatement(null)}/>}
      {historicalPick&&<CollectModal {...props} key={historicalPick.id} customer={historicalPick} balance={num(historicalPick.balance)} seasonSettlement onClose={()=>setHistoricalPick(null)}/>}
      <Stats
        stats={[
          { label: "Still to collect", value: moneyShort(sum(customers, (c) => Math.max(0,num(c.balance)))), note: `${rows.length} customers`, tone: "warn" },
          { label: `Money collected in settlements, ${season}`, value: moneyShort(importedActivity?.moneyCollected??sum(settlements.filter((s) => s.status!=="Reversed"&&s.season === season&&!isPaddyReceipt(s)), (s) => num(s.received))), note: `Crop value adjusted separately ${moneyShort(importedActivity?.cropAdjusted??sum(settlements.filter(s=>s.status!=="Reversed"&&s.season===season&&isPaddyReceipt(s)),s=>num(s.received)))}`, tone: "good" },
          { label: "Carried forward with a promise date", value: moneyShort(sum(promised, (c) => num(c.balance))), note: `${promised.filter((c) => daysUntil(c.promiseDate) < 0).length} promises are overdue` },
          { label: "Discount and written off", value: moneyShort(importedActivity?.discount??sum(settlements.filter(s=>s.status!=="Reversed"), (s) => num(s.discount) + num(s.writtenOff))), tone: "bad" },
        ]}
      />

      <section className="ag-card ag-table-card">
        <header className="ag-card-head ag-card-head-pad">
          <h2>Customers with dues</h2>
        </header>
        {rows.length === 0 ? (
          <Empty title="No customer owes you">Every account is settled.</Empty>
        ) : (
          <div className="ag-table-scroll">
            <table className="ag-table">
              <thead>
                <tr>
                  <th>Customer</th>
                  <th className="ag-r">Billed in {season}</th>
                  <th className="ag-r">Paid in {season}</th>
                  <th className="ag-r">Due now</th>
                  <th>Oldest unpaid bill</th>
                  <th>Promised to pay by</th>
                  <th aria-label="Actions" />
                </tr>
              </thead>
              <tbody>
                {rows.map(({ customer, billed, paid, oldest }) => (
                  <tr key={customer.id} onClick={() => open(text(customer.name))}>
                    <td>
                      <span className="ag-two">
                        <span className="ag-strong">{displayPartyName(customer.name)}</span>
                        <small>{[customer.village, customer.phone].map(text).filter(Boolean).join(", ")}</small>
                      </span>
                    </td>
                    <td className="ag-r ag-num">{money(billed)}</td>
                    <td className="ag-r ag-num ag-tone-good">{money(paid)}</td>
                    <td className="ag-r ag-num ag-strong ag-tone-bad">{money(customer.balance)}</td>
                    <td>
                      {oldest ? (
                        <span className="ag-two">
                          <span>{date(oldest.date)}</span>
                          <small>{-daysUntil(oldest.date, today)} days old</small>
                        </span>
                      ) : (
                        <span className="ag-dim">Opening balance or cash lent</span>
                      )}
                    </td>
                    <td>
                      {customer.promiseDate ? (
                        <span className="ag-two">
                          <span>{date(customer.promiseDate)}</span>
                          <small className={daysUntil(customer.promiseDate) < 0 ? "ag-tone-bad" : ""}>{daysUntil(customer.promiseDate) < 0 ? `${-daysUntil(customer.promiseDate)} days late` : `in ${daysUntil(customer.promiseDate)} days`}</small>
                        </span>
                      ) : (
                        <span className="ag-dim">No promise yet</span>
                      )}
                    </td>
                    <td className="ag-row-action ag-row-buttons">
                      <button
                        className="ag-icon-btn ag-icon-btn-quiet"
                        title="Print statement"
                        aria-label={`Print statement for ${displayPartyName(customer.name)}`}
                        onClick={(event) => {
                          event.stopPropagation();
                          if(api.bulkTest)setHistoricalStatement(customer);else ui.print(statementDoc(store, "customer", text(customer.name)));
                        }}
                      >
                        <Printer size={16} />
                      </button>
                      <button className="ag-btn ag-btn-outline" disabled={!api.bulkTest&&!!farmerPostingProblem(store,customer.name,api.firmId||"main")} title="Settle balance" onClick={(event) => { event.stopPropagation(); open(text(customer.name)); }}>
                        <Sprout size={15} /> Settle
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="ag-card ag-table-card">
        <header className="ag-card-head ag-card-head-pad">
          <h2>Settlements done</h2>
        </header>
        {displayedSettlements.length === 0 ? (
          <Empty title="No settlements yet">Each settlement you save is listed here with a slip you can print.</Empty>
        ) : (
          <div className="ag-table-scroll">
            <table className="ag-table">
              <thead>
                <tr>
                  <th>Settlement</th>
                  <th>Customer</th>
                  <th>Date</th>
                  <th className="ag-r">{api.bulkTest?"Selected due before":"Was due"}</th>
                  <th className="ag-r">Amount settled</th>
                  <th className="ag-r">Discount or write-off</th>
                  <th className="ag-r">{api.bulkTest?"Selected remaining":"Carried forward"}</th>{api.bulkTest&&<th className="ag-r">Account due after</th>}
                  <th>Result</th>
                  <th aria-label="Print" />
                </tr>
              </thead>
              <tbody>
                {displayedSettlements.map((row: Row) => {
                  const base = num(row.dueBefore) + num(row.interest);
                  const selectedKnown=api.bulkTest&&typeof row.selectedDueBefore==="number"&&typeof row.selectedRemainingAfter==="number";
                  const shownDue=selectedKnown?num(row.selectedDueBefore):base;
                  const remaining=selectedKnown?num(row.selectedRemainingAfter):num(row.carried);
                  return (
                    <tr key={row.id} onClick={() => ui.print(buildDoc("settlements", row, store)!)}>
                      <td>
                        <span className="ag-two">
                          <span className="ag-id">{text(row.no)}</span>
                          <small>{text(row.season)}</small>
                        </span>
                      </td>
                      <td className="ag-strong">{displayPartyName(row.customer)}</td>
                      <td>{date(row.date)}</td>
                      <td className="ag-r ag-num">{money(shownDue)}{api.bulkTest&&!selectedKnown&&<small> · Account</small>}</td>
                      <td className="ag-r ag-num ag-tone-good">
                        {money(row.received)} <small>{isPaddyReceipt(row)?"Crop adjustment · non-cash":shownDue ? (num(row.received) / shownDue * 100).toLocaleString("en-IN",{maximumFractionDigits:2}) + "%" : "0%"}</small>
                      </td>
                      <td className="ag-r ag-num">{money(num(row.discount) + num(row.writtenOff))}</td>
                      <td className="ag-r ag-num ag-strong">{api.bulkTest&&!selectedKnown?"—":money(remaining)}</td>{api.bulkTest&&<td className="ag-r ag-num">{money(row.carried)}</td>}
                      <td>
                        <Pill value={row.status==="Reversed"?"Reversed":remaining > 0 ? "Carried forward" : num(row.writtenOff) > 0 ? "Written off" : "Settled in full"} tone={remaining > 0 ? "warn" : num(row.writtenOff) > 0 ? "bad" : "good"} />
                      </td>
                      <td className="ag-row-action">
                        <button disabled={row.status==="Reversed"} className="ag-icon-btn ag-icon-btn-quiet" title="Reverse settlement" aria-label={`Reverse settlement ${text(row.no)}`} onClick={e=>{e.stopPropagation();const receipt=store.receipts?.find(r=>r.id===row.receiptId);const error=row.historicalSeasonClosure===true?(receipt?historicalReceiptReversalProblem(store,receipt):"Linked receipt not found."):settlementReversalProblem(store,row);if(error){notify(error);return;}ui.confirm({title:`Reverse settlement ${text(row.no)}?`,body:"The settlement and linked receipt will be archived, charges and bill adjustments reversed, and outstanding restored. This does not issue a cash refund.",action:"Reverse settlement",danger:true,onConfirm:()=>{api.remove("settlements",row.id);notify("Settlement reversed");}});}}><Undo2 size={16}/></button>
                        <button className="ag-icon-btn ag-icon-btn-quiet" aria-label={`Print settlement ${text(row.no)}`}>
                          <Printer size={16} />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
      {(store["settlement-reversals"]??[]).length>0&&<section className="ag-card"><header className="ag-card-head"><h2>Reversed settlements (audit history)</h2></header><ul className="ag-mini">{(store["settlement-reversals"]??[]).map(r=><li key={r.id}><span className="ag-grow"><b>{text(r.no)} · {displayPartyName(r.customer)}</b><small>Reversed {date(text(r.reversedAt).slice(0,10))} · not counted</small></span><Pill value="Reversed" tone="warn"/></li>)}</ul></section>}

      {form && party && (
        <Modal
          title={`Settle ${form.customer}`}
          onClose={() => setForm(null)}
          footer={
            <>
              <button className="ag-btn ag-btn-cancel" onClick={() => setForm(null)}>
                Cancel
              </button>
              <button className="ag-btn ag-btn-outline" disabled={!!interestPreview?.problem||!!loanSettlementIssue||!!pending} onClick={() => save(true)}>
                <Printer size={16} /> Save and print slip
              </button>
              <button className="ag-btn ag-btn-primary" disabled={!!interestPreview?.problem||!!loanSettlementIssue||!!pending} onClick={() => save(false)}>
                Save settlement
              </button>
            </>
          }
        >
          <div className="ag-settle">
            {loanSettlementIssue&&<p role="alert" className="ag-cp-unverified">{loanSettlementIssue}</p>}
            <dl className="ag-settle-sum">
              <div>
                <dt>Due now</dt>
                <dd>{money(due)}</dd>
              </div>
              <div>
                <dt>Interest</dt>
                <dd>{money(interest)}</dd>
              </div>
              <div className="ag-settle-owed">
                <dt>To settle</dt>
                <dd>{money(owed)}</dd>
              </div>
            </dl>

            <label><span><input type="checkbox" checked={form.interestEnabled} onChange={e=>setForm({...form,interestEnabled:e.target.checked})}/> Calculate interest on remaining bills</span><small>Optional, based on agreed category terms.</small></label>
            {form.interestEnabled&&interestPreview&&<><label><span>Bills to review</span><select value={form.interestScope} onChange={e=>setForm({...form,interestScope:e.target.value as InterestBillScope})}><option value="all">All unpaid bills</option><option value="season">Selected season</option><option value="carry">Earlier seasons</option></select></label>
            <CategoryInterestEditor policy={form.interestPolicy} terms={form.interestCategoryTerms} selectedIds={form.interestSelectedIds} result={interestPreview} end={today} onPolicy={p=>setForm({...form,interestPolicy:p})} onTerms={t=>setForm({...form,interestCategoryTerms:t})} onSelected={ids=>setForm({...form,interestSelectedIds:ids})}/></>}



            <label>
              <span>Amount received now</span>
              <input type="number" min="0" value={form.received ?? owed} onChange={(event) => setForm({ ...form, received: event.target.value === "" ? 0 : num(event.target.value) })} />
            </label>
            <div className="ag-sb-quick">
              {[70, 80, 100].map((percent) => (
                <button key={percent} onClick={() => setForm({ ...form, received: percent === 100 ? null : Math.round((owed * percent) / 100) })}>
                  {percent}% ({money(Math.round((owed * percent) / 100))})
                </button>
              ))}
            </div>

            <div className="ag-settle-pair">
              <label>
                <span>Received by</span>
                <select value={form.mode} onChange={(event) => setForm({ ...form, mode: event.target.value })}>
                  {PAY_MODES.map((option) => (
                    <option key={option}>{option}</option>
                  ))}
                </select>
              </label>
              <label>
                <span>Discount allowed</span>
                <input type="number" min="0" value={form.discount || ""} placeholder="0" onChange={(event) => setForm({ ...form, discount: num(event.target.value) })} />
              </label>
            </div>

            {allocation&&<div className="ag-lc-payment-links"><b>Receipt allocation · oldest original bills first</b><small>{allocation.closed} bills closed · {allocation.partPaid} partial now · {allocation.remainingBills} still due · {money(allocation.remainingDue)} bill principal remaining before discounts</small><div className="ag-lc-allocation-table"><table><thead><tr><th>Original invoice</th><th>Applied</th><th>Due after</th></tr></thead><tbody>{allocation.bills.map(b=><tr key={b.id}><td>{b.no}<small>{b.season}</small></td><td>{money(b.applied)}</td><td>{money(b.dueAfter)}</td></tr>)}</tbody></table></div></div>}
            {remaining > 0 ? (
              <fieldset className="ag-settle-rest">
                <legend>
                  {money(remaining)} is still unpaid ({Math.round((remaining / owed) * 100)}%). What happens to it?
                </legend>
                <label className={!form.writeOff ? "ag-on" : ""}>
                  <input type="radio" name="settle-rest" checked={!form.writeOff} onChange={() => setForm({ ...form, writeOff: false })} />
                  <span>
                    <b>Carry forward to next season</b>
                    <small>It stays in the customer's due and shows on every new bill for them.</small>
                  </span>
                </label>
                {!form.writeOff && (
                  <label className="ag-settle-date">
                    <span>Promised to pay by</span>
                    <input type="date" min={today} value={form.promiseDate} onChange={(event) => setForm({ ...form, promiseDate: event.target.value })} />
                  </label>
                )}
                <label className={form.writeOff ? "ag-on" : ""}>
                  <input type="radio" name="settle-rest" checked={form.writeOff} onChange={() => setForm({ ...form, writeOff: true })} />
                  <span>
                    <b>Write it off</b>
                    <small>Use only when you are sure it will not be paid. It is removed from the due and counted as a loss.</small>
                  </span>
                </label>
              </fieldset>
            ) : (
              <p className="ag-settle-clear">This clears the account in full.</p>
            )}

            <label>
              <span>Note</span>
              <input value={form.notes} placeholder="For example: balance after cotton is sold" onChange={(event) => setForm({ ...form, notes: event.target.value })} />
            </label>
          </div>
        </Modal>
      )}
    </>
  );
}
