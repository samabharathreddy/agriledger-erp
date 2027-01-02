import {receiptPrintStore} from "./receipt-account-view";

import { paddyPurchaseEvents,paddyKgByFarmer,paddyTonnesLabel,paddyWeightTitle } from "./farmer-paddy-tonnes";
import {historicalSourceCredits,historicalGrossCollectableBalance} from "./historical-firm-balance";
import {historicalReturnDetail} from "./historical-return-detail";
import {historicalSeasonPlan} from "./historical-season";
import {historicalLoanMatches,historicalLoanProblem,historicalLoanStates,historicalLoanReversalProblem} from "./historical-loan";
import {importedPaymentLabel} from "./imported-invoice-status";
import {historicalPaymentProblem,historicalPaymentPlan,historicalPossibleRepeat,historicalReceiptReversalProblem} from "./historical-payment";
import {historicalCancellationOf} from "./historical-cancel";
import {InvoiceRatePanel} from "./invoice-rate-panel";
import {hasActiveRateCorrections} from "./format";
import {loanPostingOf,loanState,sourcePaymentOutLoans} from "./loan-repayment";
import {LoanCollectionPanel,type InlineLoanPreview} from "./loan-collection-panel";
import {ReceiptAcknowledgementPanel} from "./receipt-acknowledgement-panel";
import {receiptAcknowledgementKey,type ReceiptAckMethod,type ReceiptAckDraft} from "./receipt-acknowledgement";
import {receiptDraftLinks,receiptMessage} from "./receipt-delivery";
import {sourceReceiptBalance} from "./historical-receipt-scope";
import "./collection-scope-target.css";
import { availableCropIntakes,cropIntakeOf,cropIntakeBalance,cropReceiptSnapshot } from "./crop-intake-model";
import { PADDY_MODE, CROP_MODE, isPaddyReceipt, cropName, paddyOf } from "./paddy-settlement";
import { collectionWorkspaceRows, collectionRowsWithInterest, collectionTenderByBill, collectionScopeSelection, collectionRecordedAccountSummary, collectionBillPeriod, collectionFilteredSummary, collectionPeriodOtherRows, collectionPaymentInRows, farmerPaymentHistory, scopedFarmerPaymentHistory, farmerPaymentHistoryTotals, farmerPaymentHistoryThrough, collectionPeriodDueSummary, collectionSourceFirmOptions, collectionInvoiceItems, collectionPeriodLabel, collectionPeriodDescription, collectionBulkSelection, toggleCollectionBulkSelection, setCollectionInterestGroup, collectionGridInterestEstimate, collectionAccountBreakdown, collectionCashLentVouchers, scopedCollectionRows, sortCollectionRows, collectionViewTotals, collectionInterestSelected, collectionGridInterestAllowed, toggleCollectionInterest, collectionGridInterestQuote, type CollectionInterestInput, type CollectionInterestMode, type CollectionBillRow, type CollectionInterestAssessmentInput, collectionListPrint, type CollectionScope, type CollectionCategoryFilter, type CollectionStatusFilter, type CollectionSort, type CollectionSortKey } from "./payment-workspace";
import "./collect-payment.css";
import { firmInterestPolicy, firmCategoryTerms, INTEREST_CATEGORIES, type InterestPolicy, type CategoryInterestTerms } from "./interest-policy";
import { CategoryInterestEditor } from "./interest-policy-fields";
import { receiptNumber, receiptPossibleRepeat, type ReceiptAttachment } from "./payment-receipt";
import { ReceiptDocuments } from "./receipt-documents";
import { FarmerAllBillsDialog } from "./farmer-all-bills-dialog";
import { billDueDate,farmerAgeingBucket,isValidLedgerDate ,farmerAccountOverview} from "./farmer-ledger-analytics";
import { INSIDE_LEDGER_THEMES,insideThemeOf,ENTRY_FILTERS,insideEntryMatches,insideLedgerDate,insideColumnWidth,insideLineValue,insideTopProducts,insideLedgerCsvCell, ledgerBillClass, ledgerBillTitle, ledgerLineClass, ledgerProductClassIndex, insideCategoryPurchases, ledgerCategoryItems, type LedgerCategoryItem, type LedgerProductClass, ledgerGridColumn, ledgerSeasonTrend, ledgerPageTokens, ledgerLineRate, ledgerRateSummary, ledgerVisibleColumns, ledgerScopedBillEntries, ledgerSeasonStart,ledgerCarriedBill,ledgerBillState,ledgerBillFilterMatches,ledgerBillScopeSummary,type LedgerBillScope,type LedgerBillFilter, ledgerBillPresetRange, type BillDatePreset, type LedgerRateSummary, historicalTrial, type HistoricalTrialKind } from "./inside-ledger-ui";
import "./inside-ledger-muse.css";
import "./ledger-carry.css";
import { farmerPostingProblem } from "./farmer-safeguards";
import { historicalPaymentImportInfo, isHistoricalPaymentIn } from "./vyapar-test-data";
import {sourceAccountDebits,sourceAccountDebitProof} from "./vyapar-account-debits";
import { historicalDirectPayments } from "./vyapar-direct-payments";
import { cashLentInterestEstimate } from "./cash-lent-model";
import { pendingBillInterest,openInterestCharges,allocateInterestCharges,interestFirstPlan,interestDueByInvoice,groupedReceiptInterest,billInterestBalanceIndex,type InterestBillScope } from "./ledger-interest";
import { ArrowLeft, ArrowDownLeft, ArrowUpRight, Banknote, Bell, CalendarDays, Check, ChevronLeft, ChevronRight, Download, HandCoins, Landmark, MapPin, Palette, Pencil, Phone, Plus, Printer, ReceiptText, Scale, Search, Settings2, Sprout, Tractor, Wallet, X, Undo2, Clock3, Package, BadgeIndianRupee, FileText, CalendarClock, CreditCard, CircleHelp, MessageCircle, IndianRupee, BookOpen, Users, TrendingUp, TrendingDown, Copy, ShieldCheck, Wheat, Layers, ChevronDown, FlaskConical, Filter } from "lucide-react";
import { Fragment, useEffect, useMemo, useRef, useState, type ComponentProps } from "react";
import "./payment-in-register.css";
import { addDays, date, daysUntil, dueOf, inWords, lineTax, lineTaxable, linesOf, live, maskAadhaar, money, moneyShort, nextNumber, num, seasonOf, stampText, sum, text, todayIso, totalsOf, uid , displayPartyName } from "./format";
import { buildDoc, statementDoc } from "./print";
import type { ScreenProps } from "./shell";
import type { Row } from "./types";
import { Empty, FitAmount, Modal, RowMenu, type Action } from "./ui";
import { collectionPlan,receiptAllocationPreview,postedPaymentsForBill,receiptPostingProblem, ledgerBill, historicalLedgerCorrections, ledgerChronologicalCompare, ledgerPostingTime, receiptReversalProblem, settlementReversalProblem, linkedReceiptSettlement } from "./farmer-ledger-model";
import { MuseDatePicker, MuseSelect } from "./muse-controls";
import { returnLedgerCredit, roundMoney, historicalReturnReversalProblem } from "./return-plan";

/* Inside one farmer's ledger — KhetBook reference structure.
   Money rule (Bharath): payments settle the OLDEST bills first; the pending
   balance carries to the next crop and interest is charged on it. */

type Kind = "bill" | "payment" | "return" | "cash" | "interest" | "discount" | "opening" | "source";
interface Entry {
  id: string; date: string; kind: Kind; title: string; sub: string; category: string;
  item: string; qty: string; rate: number; rateInfo?: LedgerRateSummary; credit: number; debit: number;
  status: string; statusTone: string; row?: Row; season: string; cancelled?: boolean;
  overdueDays?: number; dueDate?: string; billClass?: string;
}
interface BillAlloc { bill: Row; total: number; allocated: number; pending: number; bags: number; pendingBags: number; dueDate: string; overdueDays: number }

const WhatsAppIcon = ({ size = 15 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true" focusable="false"><path fill="mediumseagreen" d="M16 2a13.9 13.9 0 0 0-12 21.1L2.6 30l7.1-1.9A14 14 0 1 0 16 2Z"/><path fill="white" d="M23.6 19.4c-.3-.2-1.9-1-2.2-1.1-.3-.1-.5-.2-.7.2-.2.3-.8 1.1-1 1.3-.2.2-.3.2-.6.1a9.6 9.6 0 0 1-4.7-4.1c-.4-.6.3-.6 1-2 .1-.2 0-.4 0-.5l-1-2.4c-.3-.6-.5-.5-.7-.5h-.6c-.2 0-.5.1-.8.4-.3.3-1 1-1 2.5s1.1 2.9 1.2 3.1c.2.2 2.1 3.3 5.2 4.6.7.3 1.3.5 1.7.7.7.2 1.4.2 1.9.1.6-.1 1.9-.8 2.1-1.5.3-.8.3-1.4.2-1.5-.1-.2-.3-.3-.6-.4Z"/></svg>
);
const initialsOf = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join("").toUpperCase() || "?";
const ledgerSeason=(value:unknown)=>isValidLedgerDate(value)?seasonOf(value):"Date missing";
const seasonLabel=(iso:string)=>ledgerSeason(iso).replace("-","–");
const presentSeason = () => seasonOf(todayIso());

/** Oldest-first allocation: every receipt (and ledger return) fills the oldest open bill first. */
export function allocateOldestFirst(bills: Row[], receipts: Row[], returns: Row[], creditDays: number, promiseDate: string, farmer?:Row): { allocs: BillAlloc[]; receiptSplit: Map<string, { no: string; amount: number }[]>; advance: number } {
  const today = todayIso();
  const sorted = live(bills).slice().sort((a, b) => text(a.date).localeCompare(text(b.date)) || text(a.no).localeCompare(text(b.no)));
  const allocs: BillAlloc[] = sorted.map((bill) => {
    const total = totalsOf(bill).total;
    const bags = linesOf(bill).reduce((s, l) => s + num(l.qty), 0);
    const dueDate=billDueDate(farmer??{id:"",creditDays,promiseDate},bill)??"";
    return { bill, total, allocated: 0, pending: total, bags, pendingBags: bags, dueDate, overdueDays: 0 };
  });
  const receiptSplit = new Map<string, { no: string; amount: number }[]>();
  // Posted invoice balances are authoritative. Historical receipts without an
  // allocation record must not invent an invoice link or an advance.
  for(const r of receipts){
    if(r.status==="Cancelled")continue;
    if(Array.isArray(r.ledgerAllocation)){
      const parts=r.ledgerAllocation as {no:string;amount:number}[];
      receiptSplit.set(r.id,parts);
    }else if(text(r.againstInvoice)){
      receiptSplit.set(r.id,[{no:text(r.againstInvoice)+(r.excessOnAccount?" (incl. on-account amount)":""),amount:num(r.amount)}]);
    }
  }
  const advance=0; // actual advance is the signed customer account balance
  allocs.forEach(a=>{const amounts=ledgerBill(a.bill);a.total=amounts.billed;a.pending=amounts.due;a.allocated=amounts.settled;});
  allocs.forEach((a) => {
    a.pendingBags = a.total > 0 ? Math.round((a.bags * a.pending / a.total) * 10) / 10 : 0;
    a.overdueDays = a.pending > 0 && a.dueDate && a.dueDate < today ? -daysUntil(a.dueDate, today) : 0;
  });
  return { allocs, receiptSplit, advance };
}

type ColKey = "date" | "entry" | "category" | "item" | "qty" | "rate" | "credit" | "debit" | "balance" | "status" | "season";
const COLUMNS: { key: ColKey; label: string; width: number; right?: boolean }[] = [
  { key: "date", label: "Date", width: 112 }, { key: "entry", label: "Entry / Party", width: 210 },
  { key: "category", label: "Category", width: 92 }, { key: "item", label: "Crop / Item", width: 190 },
  { key: "qty", label: "Quantity", width: 84, right: true }, { key: "rate", label: "Rate", width: 84, right: true },
  { key: "credit", label: "Credit (₹)", width: 104, right: true }, { key: "debit", label: "Debit (₹)", width: 104, right: true },
  { key: "balance", label: "Balance (₹)", width: 112, right: true }, { key: "status", label: "Status", width: 104 },
  { key: "season", label: "Season", width: 110 },
];
const DEFAULT_COLS: ColKey[] = ["date", "entry", "category", "item", "qty", "credit", "debit", "balance", "status"];
const LEGACY_COLS_KEY = "agriledger-inside-ledger-columns";
const COLS_KEY = "agriledger-inside-ledger-columns-v2";
const INSIDE_THEME_KEY="agriledger-inside-farmer-ledger-theme";
export function InsideLedger(props: ScreenProps & { customer: Row; onBack: () => void; onEdit: () => void }) {
  const { api, go, ui, notify, customer, onBack, onEdit } = props;
  const store = api.store;
  const today = todayIso();
  const name = text(customer.name);
  const paddyFirm=text(customer.firmId)||api.firmId||"main";
  const purchasedPaddyKg=useMemo(()=>paddyKgByFarmer(paddyPurchaseEvents(store,{workspace:api.workspaceMode??(api.bulkTest?"old":"new"),bulkTest:api.bulkTest,firmId:paddyFirm})).get(customer.id)??0,[store,api.bulkTest,api.workspaceMode,paddyFirm,customer.id]);
  const products=useMemo(()=>ledgerProductClassIndex(store.products??[],store["sales-invoices"]??[]),[store.products,store["sales-invoices"]]);
  const postingIssue=useMemo(()=>farmerPostingProblem(store,name,text(customer.firmId)||api.firmId||"main"),[store,name,customer.firmId,api.firmId]);
  const balance = num(customer.balance);
  const sourceCredits=useMemo(()=>customer.sourceImport===true?historicalSourceCredits(store,customer):null,[store,customer]);
  const limit = num(customer.creditLimit);
  const creditDays = num(customer.creditDays);

  const invoices = useMemo(() => (store["sales-invoices"] ?? []).filter((r) => r.customer === name), [store, name]);
  const history=useMemo(()=>customer.sourceImport===true?historicalPaymentImportInfo(store,customer):null,[store,customer]);
  const direct=useMemo(()=>historicalDirectPayments(store,customer),[store,customer]);
  const sourceDebits=useMemo(()=>sourceAccountDebits(store,customer),[store,customer]);
  const receipts = useMemo(() => (store.receipts ?? []).filter((r) => isHistoricalPaymentIn(r)?r.sourcePartyId===customer.id:r.historicalTest===true?r.historicalCustomerId===customer.id:r.customer===name&&customer.sourceImport!==true), [store, name,customer.id]);
  const reversedReceipts=useMemo(()=>(store["receipt-reversals"]??[]).filter(r=>r.historicalTest===true?r.historicalCustomerId===customer.id:r.customer===name&&customer.sourceImport!==true),[store,name,customer.id]);
  const returns = useMemo(() => (store["sales-returns"] ?? []).filter((r) => r.customer === name), [store, name]);
  const lent = useMemo(() => (store["cash-advances"] ?? []).filter(r=>r.customer===name&&r.status!=="Cancelled"&&r.status!=="Reversed"&&(customer.sourceImport===true?historicalLoanMatches(r,customer)||r.sourceImport===true&&r.sourcePartyId===customer.id:r.sourceImport!==true&&r.historicalTest!==true)), [store, name,customer]);
  const settlements = useMemo(() => (store.settlements ?? []).filter((r) => r.customer === name), [store, name]);

  const billInterestById=useMemo(()=>billInterestBalanceIndex(settlements,receipts,name,text(customer.firmId)||api.firmId||"main"),[settlements,receipts,name,customer.firmId,api.firmId]);
  const linkedReceiptInterest=useMemo(()=>groupedReceiptInterest(settlements,receipts),[settlements,receipts]);
  const billInterestDue=(id:string)=>billInterestById.get(id)?.due??0;
  const { allocs, receiptSplit } = useMemo(
    () => allocateOldestFirst(invoices, receipts, returns, creditDays, text(customer.promiseDate),customer),
    [invoices, receipts, returns, creditDays, customer]);
  const advance=Math.max(0,-balance);
  const allocById = useMemo(() => new Map(allocs.map((a) => [a.bill.id, a])), [allocs]);
  const cancelled = invoices.filter((r) => r.status === "Cancelled");
  const overdueAllocs = allocs.filter((a) => a.overdueDays > 0);
  const pendingBills = allocs.filter((a) => a.pending+billInterestDue(a.bill.id) > 0);

  /* Entries with running balance; opening is the carried-forward plug shown, not hidden. */
  const { entries, opening } = useMemo(() => {
    const list: Entry[] = [];
    invoices.forEach((r) => {
      const lines = linesOf(r); const a = allocById.get(r.id);
      const isCancelled = r.status === "Cancelled";
      const workingCancellation=historicalCancellationOf(r);
      const corrections=historicalLedgerCorrections(r);
      const iDue=billInterestDue(r.id);
      const status = isCancelled ? "Cancelled" : a && a.pending+iDue <= 0 ? "Paid" : a && a.allocated > 0 ? "Partial" : "Unpaid";
      const billClass=ledgerBillClass(r,products); const rateInfo=ledgerRateSummary(r);
      const directPaid=isCancelled&&!workingCancellation?0:num(direct.byBill.get(r.id)?.amount);
      list.push({
        id: `bill-${r.id}`, date: text(r.date), kind: "bill",
        title: billClass==="Unclassified"?"Sales Bill":billClass==="Mixed"?"Mixed Category Bill":`${billClass} Bill`, billClass,
        sub: `Bill ${text(r.no)}${hasActiveRateCorrections(r)?" · Rate corrected":""} · ${r.sourceImport===true?importedPaymentLabel(r):(text(r.payMode) || "Credit")}${directPaid>0?` · Direct payment ${money(directPaid)}`:""}${iDue>0?` · Interest due ${money(iDue)}`:""}`,
        category: billClass==="Unclassified"?"Bill":billClass, item: lines.map((l) => l.product).join(", ") || "—",
        qty: lines.length ? `${lines.reduce((s, l) => s + num(l.qty), 0)}` : "—",
        rate: rateInfo.value??0, rateInfo,
        credit: directPaid, debit: isCancelled&&!workingCancellation ? 0 : corrections.originalDebit, status,
        statusTone: status === "Paid" ? "paid" : (a?.overdueDays??0)>0 || status === "Cancelled" ? "bad" : status === "Partial" ? "warn" : "pending",
        row: r, season: ledgerSeason(r.date), cancelled: isCancelled,
        overdueDays: a?.overdueDays, dueDate: a?.dueDate,
      });
      if(!isCancelled||workingCancellation)for(const edit of corrections.events)list.push({id:"edit-"+edit.id,date:edit.date,kind:"discount",title:"Bill amount corrected",sub:"Bill "+text(r.no)+" · "+text(r.sourceFirm)+(edit.reason?" · "+edit.reason:""),category:"Correction",item:edit.reason||"Amount changed",qty:"—",rate:0,credit:Math.max(0,-edit.delta),debit:Math.max(0,edit.delta),status:"Adjusted",statusTone:"pending",row:{...r,postedAt:edit.at,historicalCorrectionEvent:true},season:ledgerSeason(edit.date)});
      if(workingCancellation)list.push({
        id:`cancel-${workingCancellation.id}`,date:workingCancellation.date,kind:"return",title:"Sale bill cancelled",
        sub:`${text(r.no)} · ${workingCancellation.sourceFirm||"Source firm not recorded"} · ${workingCancellation.reason}${workingCancellation.refundAmount>0?" · Test refund "+money(workingCancellation.refundAmount):""}${workingCancellation.creditAmount>0?" · Customer credit "+money(workingCancellation.creditAmount):""}`,
        category:"Cancellation",item:workingCancellation.mode,qty:"—",rate:0,credit:workingCancellation.ledgerAmount,debit:0,status:"Cancelled",statusTone:"pending",
        row:{...r,postedAt:workingCancellation.at,historicalCancellationEvent:true},season:ledgerSeason(workingCancellation.date),
      });
    });
    receipts.forEach((r) => list.push({
      id: `pay-${r.id}`, date: text(r.date), kind: "payment", title: isHistoricalPaymentIn(r)?"Payment-In":r.loanPosting?"Cash loan repayment":isPaddyReceipt(r)?cropName(paddyOf(r))+" purchase / settlement":r.historicalTest===true?"Payment received":"Payment received",
      sub: isHistoricalPaymentIn(r)?`Ref ${text(r.sourceReferenceNo)||"Not recorded"} · ${text(r.mode)}`:`Receipt ${text(r.no)} · ${text(r.mode)}${linkedReceiptInterest.byReceipt.has(r.id)?" · Bill interest added "+money(linkedReceiptInterest.byReceipt.get(r.id)!.amount):""}${r.reference ? ` · ${text(r.reference)}` : ""}${paddyOf(r)?` · ${cropName(paddyOf(r))} net ${money(paddyOf(r)!.net)} · Payout ${money(paddyOf(r)!.payout)} (${paddyOf(r)!.payoutStatus})`:""}`,
      category: r.loanPosting?"Cash loan":"Payment", item: r.loanPosting?text(loanPostingOf(r)?.loanNo):[...new Set([...(receiptSplit.get(r.id) ?? []).map(s=>s.no),...(linkedReceiptInterest.byReceipt.get(r.id)?.bills??[]).map(a=>a.no)])].filter(Boolean).join(", ") || "On account",
      qty: "—", rate: 0, credit: num(r.amount), debit: (loanPostingOf(r)?.newInterest??0)+(linkedReceiptInterest.byReceipt.get(r.id)?.amount??0), status: "Paid", statusTone: "paid",
      row: r, season: ledgerSeason(r.date),
    }));
    sourceDebits.forEach(r=>list.push({id:"source-"+r.id,date:text(r.date),kind:"source",title:r.sourceEventType==="Payment-Out"?"Payment-Out":"Sale not in bill list",sub:(text(r.sourceReferenceNo)?text(r.sourceReferenceNo)+" · ":"")+(text(r.mode)||"Recorded transaction"),category:r.sourceEventType==="Payment-Out"?"Payment-Out":"Missing sale",item:text(r.sourceDescription)||"—",qty:"—",rate:0,credit:0,debit:num(r.amount),status:"Recorded",statusTone:"pending",row:r,season:ledgerSeason(r.date)}));
    reversedReceipts.forEach(r=>list.push({id:`reversed-${r.id}`,date:text(r.date),kind:"payment",title:"Receipt reversed",sub:`${text(r.no)} · ${money(r.amount)} originally ${isPaddyReceipt(r)?"adjusted":"received"} · reversed ${stampText(r.reversedAt)}`,category:"Reversal",item:"Archived, not counted",qty:"—",rate:0,credit:0,debit:0,status:"Reversed",statusTone:"pending",row:r,season:ledgerSeason(r.date),cancelled:true}));
    returns.forEach((r) => list.push({
      id: `ret-${r.id}`, date: text(r.date), kind: "return", title: r.status==="Reversed"?"Return reversed":"Sales return",
      sub: `${r.status==="Reversed"?"Archived, not counted · ":""}Return ${text(r.no)} · against ${text(r.invoiceNo)}${r.status==="Reversed"&&r.reversedAt?" · reversed "+stampText(r.reversedAt):""}${num(r.refundAmount)>0?` · refund ${money(r.refundAmount)} (${text(r.refundMode)})`:""}${num(r.creditAmount)>0?` · credit ${money(r.creditAmount)}`:""}`, category: "Return",
      item: linesOf(r).map((l) => l.product).join(", ") || "—",
      qty: `${linesOf(r).reduce((s, l) => s + num(l.qty), 0)}`, rate: 0,
      credit:returnLedgerCredit(r),debit:0,
      status:text(r.status)||"Adjusted",statusTone:"pending",cancelled:r.status==="Reversed",
      row: r, season: ledgerSeason(r.date),
    }));
    lent.forEach((r) => list.push({
      id: `cash-${r.id}`, date: text(r.date), kind: "cash", title: "Cash lent",
      sub: `${text(r.no)} · ${text(r.sourceFirm)?text(r.sourceFirm)+" · ":""}${text(r.mode)||"Cash"}${num(r.interestRate)>0?` · ${num(r.interestRate)}% ${text(r.interestPeriod).toLowerCase()}`:""}`, category: "Cash lent", item: text(r.reason)||"Principal",
      qty: "—", rate: 0, credit: 0, debit: num(r.amount), status: "Recorded", statusTone: "pending",
      row: r, season: ledgerSeason(r.date),
    }));
    (store["cash-advances"]??[]).filter(r=>r.historicalTest===true&&r.status==="Reversed"&&r.historicalCustomerId===customer.id).forEach(r=>list.push({id:"loan-reversed-"+r.id,date:text(r.date),kind:"cash",title:"Cash lent reversed",sub:text(r.no)+" · "+text(r.sourceFirm)+" · "+money(r.amount)+" originally lent",category:"Cash lent",item:"Archived, not counted",qty:"—",rate:0,credit:0,debit:0,status:"Reversed",statusTone:"pending",row:r,season:ledgerSeason(r.date),cancelled:true}));
    settlements.forEach((r) => {
      if (num(r.interest) > 0&&!linkedReceiptInterest.grouped.has(r.id)&&r.status!=="Reversed"&&r.status!=="Cancelled") list.push({ id: `int-${r.id}`, date: text(r.date), kind: "interest", title: "Interest", sub: `Settlement ${text(r.no)} · ${text(r.season)}`, category: "Interest", item: "—", qty: "—", rate: 0, credit: 0, debit: num(r.interest), status: "Pending", statusTone: "pending", row: r, season: ledgerSeason(r.date) });
      if (r.status!=="Reversed"&&r.status!=="Cancelled"&&num(r.discount) + num(r.writtenOff) > 0) list.push({ id: `dis-${r.id}`, date: text(r.date), kind: "discount", title: num(r.writtenOff) > 0 ? "Written off" : "Discount", sub: `Settlement ${text(r.no)} · ${text(r.season)}`, category: "Discount", item: "—", qty: "—", rate: 0, credit: num(r.discount) + num(r.writtenOff), debit: 0, status: "Adjusted", statusTone: "pending", row: r, season: ledgerSeason(r.date) });
    });
    list.sort(ledgerChronologicalCompare);
    const net = list.reduce((s, e) => s + e.debit - e.credit, 0);
    return { entries: list, opening: roundMoney(balance - net) };
  }, [invoices, receipts, reversedReceipts, returns, lent, settlements, allocById, receiptSplit, balance, products,direct,sourceDebits,billInterestById,linkedReceiptInterest]);

  const seasons = useMemo(() => [...new Set([presentSeason(), ...entries.map((e) => e.season)])].sort((a,b)=>(ledgerSeasonStart(b)??"").localeCompare(ledgerSeasonStart(a)??"")), [entries]);
  const [season, setSeason] = useState(presentSeason());
  const [tab, setTab] = useState<"all" | "bills" | "details">("all");
  const [billScope,setBillScope]=useState<LedgerBillScope>("both");
  const [billFilter,setBillFilter]=useState<LedgerBillFilter>("all");
  const [categoryDetail,setCategoryDetail]=useState<LedgerProductClass|"">("");
  const [billDates,setBillDates]=useState({from:"",to:""});
  const [billDatePreset,setBillDatePreset]=useState<BillDatePreset|"custom">("any");
  const billDatesActive=!!(billDates.from||billDates.to);
  const [theme,setTheme]=useState(()=>{try{return insideThemeOf(window.localStorage.getItem(INSIDE_THEME_KEY)||window.localStorage.getItem("agriledger-farmer-ledger-design"));}catch{return insideThemeOf(null);}});
  const chooseTheme=(value:string)=>{const selected=insideThemeOf(value);setTheme(selected);try{window.localStorage.setItem(INSIDE_THEME_KEY,selected);}catch{}};
  useEffect(()=>{const sync=(ev:StorageEvent)=>{if(ev.key===INSIDE_THEME_KEY)setTheme(insideThemeOf(ev.newValue));};window.addEventListener("storage",sync);return()=>window.removeEventListener("storage",sync);},[]);
  const creditTermsKnown=text(customer.creditDays).trim()!==""&&Number.isInteger(Number(customer.creditDays))&&Number(customer.creditDays)>=0;

  const [entryType,setEntryType]=useState("all");
  const [logicFilter, setLogicFilter] = useState("");
  const [query, setQuery] = useState("");
  const [expanded, setExpanded] = useState("");
  const [checked, setChecked] = useState<string[]>([]);
  const [page, setPage] = useState(1);
  const [perPage, setPerPage] = useState(12);
  const resetBillDateSelection=()=>{setPage(1);setExpanded("");setChecked([]);};
  const chooseBillPreset=(value:string)=>{const preset=value as BillDatePreset|"custom";setBillDatePreset(preset);if(preset!=="custom"){setBillDates(ledgerBillPresetRange(preset,today));resetBillDateSelection();}};
  const changeBillDate=(key:"from"|"to",value:string)=>{setBillDates(prev=>({...prev,[key]:value}));setBillDatePreset("custom");resetBillDateSelection();};
  const clearBillDates=()=>{setBillDates({from:"",to:""});setBillDatePreset("any");resetBillDateSelection();};
  const [sort,setSort]=useState<{key:ColKey;dir:1|-1}>({key:"date",dir:-1});
  const [billSort,setBillSort]=useState<{key:ColKey;dir:1|-1}>({key:"date",dir:-1});
  const currentSort=tab==="bills"?billSort:sort;
  const [cols, setCols] = useState<ColKey[]>(() => {
    const read=(key:string):unknown=>{try{return JSON.parse(window.localStorage.getItem(key)??"null");}catch{return null;}};
    return ledgerVisibleColumns(read(COLS_KEY),read(LEGACY_COLS_KEY),COLUMNS.map(c=>c.key),DEFAULT_COLS);
  });
  const [widths, setWidths] = useState<Record<string, number>>({});
  const [colsOpen, setColsOpen] = useState(false);
  const [collectOpen, setCollectOpen] = useState(false);
  const [collectInvoice,setCollectInvoice]=useState<Row|undefined>();
  const [settlementMode,setSettlementMode]=useState(false);
  const [printOpen, setPrintOpen] = useState(false);
  const [historicalAction,setHistoricalAction]=useState<HistoricalAction|"">("");
  const [historicalStatement,setHistoricalStatement]=useState(false);
  const saveCols = (next: ColKey[]) => { setCols(next); try { window.localStorage.setItem(COLS_KEY, JSON.stringify(next)); } catch { /* ignore */ } };

  /* Carried forward into the selected season + running balance per entry. */
  const seasonStart=ledgerSeasonStart(season)??"";
  const carried = opening + entries.filter((e) => !!seasonStart && isValidLedgerDate(e.date) && e.date < seasonStart).reduce((s, e) => s + e.debit - e.credit, 0);
  const withBalance = useMemo(() => {
    let running = opening;
    return entries.map((e) => { running += e.debit - e.credit; return { ...e, balance: roundMoney(running) }; });
  }, [entries, opening]);

  const seasonEntries=withBalance.filter(e=>season==="All seasons"||e.season===season);
  const searchEntries=seasonEntries.filter(e=>!query.trim()||`${e.title} ${e.sub} ${e.item} ${e.category} ${e.status} ${date(e.date)}`.toLowerCase().includes(query.trim().toLowerCase()));
  const entryCounts=Object.fromEntries(ENTRY_FILTERS.map(f=>[f.key,searchEntries.filter(e=>insideEntryMatches(e,f.key)).length]));
  const currentSeasonBills=ledgerScopedBillEntries(withBalance,season,{from:"",to:""},"season",billInterestById);
  const earlierDueBills=withBalance.filter(e=>ledgerCarriedBill(e,season,billInterestDue(e.row?.id??"")));
  const currentSeasonSummary=ledgerBillScopeSummary(currentSeasonBills,billInterestById);
  const earlierSummary=ledgerBillScopeSummary(earlierDueBills,billInterestById);
  const allOutstandingSummary=ledgerBillScopeSummary(withBalance.filter(e=>e.kind==="bill"&&e.row&&ledgerBillFilterMatches(e.row,"outstanding",billInterestDue(e.row.id))),billInterestById);
  const dateFilteredBills=ledgerScopedBillEntries(withBalance,season,tab==="bills"?billDates:{from:"",to:""},billScope,billInterestById);
  const billSearchEntries=dateFilteredBills.filter(e=>!query.trim()||`${e.title} ${e.sub} ${e.item} ${e.category} ${e.status} ${date(e.date)}`.toLowerCase().includes(query.trim().toLowerCase()));
  const summaryForScope=ledgerBillScopeSummary(billSearchEntries,billInterestById);
  const visible=tab==="bills"?billSearchEntries.filter(e=>e.row&&ledgerBillFilterMatches(e.row,billFilter,billInterestDue(e.row.id))):searchEntries.filter(e=>insideEntryMatches(e,entryType)&&(!logicFilter||(
    logicFilter==="opening"?false:logicFilter==="overdue"?(e.overdueDays??0)>0:logicFilter==="cancelled"?!!e.cancelled&&e.kind==="bill":
    logicFilter==="advance"?e.kind==="payment"&&(receiptSplit.get(e.row?.id??"")??[]).some(s=>s.no.startsWith("Advance")):logicFilter==="billwise"?e.kind==="payment"&&!e.cancelled:true)));
  const sortValue=(e:(typeof visible)[number],key:ColKey):string|number=>
    key==="credit"?(tab==="bills"&&e.row?ledgerBill(e.row).settled:e.credit):key==="debit"?(tab==="bills"&&e.row?ledgerBill(e.row).billed:e.debit):key==="balance"?(tab==="bills"?(allocById.get(e.row?.id??"")?.pending??0)+billInterestDue(e.row?.id??""):e.balance):
    key==="rate"?e.rate:key==="entry"?(tab==="bills"?text(e.row?.no):e.title):key==="item"?e.item:key==="category"?e.category:key==="status"?(tab==="bills"&&e.row?ledgerBillState(e.row,billInterestDue(e.row.id)):e.status):key==="season"?e.season:key==="qty"?num(e.qty):e.date;
  const sortedVisible = [...visible].sort((a, b) => { if(currentSort.key==="date")return ledgerChronologicalCompare(a,b)*currentSort.dir; if(currentSort.key==="rate"){const ar=a.rateInfo?.value,br=b.rateInfo?.value;const ak=ar!==null&&ar!==undefined,bk=br!==null&&br!==undefined;if(ak&&bk)return (ar-br)*currentSort.dir;if(ak!==bk)return ak?-1:1;return ledgerChronologicalCompare(a,b);} const x = sortValue(a,currentSort.key), y=sortValue(b,currentSort.key); return (typeof x==="number"&&typeof y==="number"?x-y:String(x).localeCompare(String(y)))*currentSort.dir; });
  const pageCount = Math.max(1, Math.ceil(sortedVisible.length / perPage));
  const safePage = Math.min(page, pageCount);
  const pageRows = sortedVisible.slice((safePage - 1) * perPage, safePage * perPage);
  const pageCredit = sum(pageRows as unknown as Row[], (r) => num((r as unknown as Entry).credit));
  const pageDebit = sum(pageRows as unknown as Row[], (r) => num((r as unknown as Entry).debit));
  const billPageRows=pageRows.flatMap(e=>e.kind==="bill"&&e.row&&!e.cancelled?[{...ledgerBill(e.row),due:ledgerBill(e.row).due+billInterestDue(e.row.id)}]:[]);
  const billPageTotals=billPageRows.reduce((a,r)=>({billed:a.billed+r.billed,paid:a.paid+r.settled,due:a.due+r.due}),{billed:0,paid:0,due:0});
  const gridMinWidth=32+cols.reduce((total,key)=>total+ledgerGridColumn(key,widths[key]),0)+70;
  const categoryPurchases=useMemo(()=>insideCategoryPurchases(invoices,products),[invoices,products]);
  const categoryTotal=categoryPurchases.reduce((a,c)=>a+c.value,0);


  const totalDebit = entries.reduce((v,e)=>v+e.debit,0)+(history?0:Math.max(0,opening));
  const totalCredit = entries.reduce((v,e)=>v+e.credit,0)+(history?0:Math.max(0,-opening));
  const comparisonSeason=season==="All seasons"?presentSeason():season;
  const creditTrend=history&&history.status!=="loaded"?null:ledgerSeasonTrend(entries,comparisonSeason,"credit");
  const debitTrend=ledgerSeasonTrend(entries,comparisonSeason,"debit");
  const showStatement=()=>{if(customer.sourceImport===true){setHistoricalStatement(true);setPrintOpen(true);}else ui.print(statementDoc(store,"customer",name));};
  const openCarry=()=>{clearBillDates();setQuery("");setTab("bills");setBillScope("carry");setBillFilter("outstanding");setPage(1);setExpanded("");};
  const openCollect=()=>{setCollectInvoice(undefined);setSettlementMode(false);if(customer.sourceImport===true){setCollectOpen(true);return;}if(postingIssue){notify(postingIssue);return;}setCollectOpen(true);};
  const monthKey = today.slice(0, 7);
  /* Same entries as the December rows in the grid, so card = rows. */
  const thisMonthBilled = sum(entries.filter((e) => e.kind === "bill" && !e.cancelled && e.date.slice(0, 7) === monthKey) as unknown as Row[], (r) => num((r as unknown as Entry).debit));
  const thisMonthPaid = sum(entries.filter((e) => (e.kind === "payment" || e.kind === "bill") && !e.cancelled && !(e.row&&isPaddyReceipt(e.row)) && e.date.slice(0, 7) === monthKey) as unknown as Row[], (r) => num((r as unknown as Entry).credit));
  const thisMonthCrop=entries.filter(e=>e.kind==="payment"&&!e.cancelled&&e.row&&isPaddyReceipt(e.row)&&e.date.slice(0,7)===monthKey).reduce((n,e)=>n+e.credit,0);
  const creditAvailable = Math.max(0, limit - Math.max(0, balance)) + advance;
  const phone = text(customer.phone).replace(/\s/g, "");
  const waPhone = phone.replace(/\D/g, "").length === 10 ? `91${phone.replace(/\D/g, "")}` : phone.replace(/\D/g, "");

  /* Cash flow: last 6 months billed vs collected. */
  const cashMonths = useMemo(() => {
    const out: { mk: string; label: string; billed: number; collected: number }[] = [];
    const base = new Date(`${today.slice(0, 7)}-02T00:00:00`);
    for (let i = 5; i >= 0; i--) {
      const d = new Date(base.getFullYear(), base.getMonth() - i, 2);
      const mk = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
      out.push({ mk, label: d.toLocaleDateString("en-IN", { month: "short" }),
        billed: sum(live(invoices).filter((r) => text(r.date).slice(0, 7) === mk), (r) => totalsOf(r).total),
        collected: entries.filter(e=>(e.kind==="bill"||e.kind==="payment")&&!e.cancelled&&!(e.row&&isPaddyReceipt(e.row))&&e.date.slice(0,7)===mk).reduce((n,e)=>n+e.credit,0) });
    }
    return out;
  }, [invoices, entries, today]);
  const cashMax = Math.max(1, ...cashMonths.flatMap((m) => [m.billed, m.collected]));
  const cashPts = (key: "billed" | "collected") => cashMonths.map((m, i) => `${(i / 5) * 100},${92 - (m[key] / cashMax) * 84}`).join(" ");

  const exportCsv=()=>{
    const ledgerValue=(e:(typeof sortedVisible)[number],key:ColKey):unknown=>key==="entry"?`${e.title} (${e.sub})`:key==="season"?e.season:key==="rate"?(e.rateInfo?.value??(e.rateInfo?.kind==="multiple"?"Multiple rates":e.rateInfo?.kind==="unknown"?"Not recorded":"")):e[key as keyof typeof e]??"";
    const header=tab==="bills"?["Invoice","Date","Season","Carried outstanding","Items","Net billed","Settled","Due","Status"]:cols.map(key=>COLUMNS.find(c=>c.key===key)!.label);
    const values=tab==="bills"?sortedVisible.map(e=>[text(e.row?.no),e.date,e.season,ledgerCarriedBill(e,season,billInterestDue(e.row?.id??""))?"Yes":"No",e.row?linesOf(e.row).length:0,e.row?ledgerBill(e.row).billed:0,e.row?ledgerBill(e.row).settled:0,e.row?ledgerBill(e.row).due:0,e.row?ledgerBillState(e.row):e.status]):sortedVisible.map(e=>cols.map(key=>ledgerValue(e,key)));
    if(tab==="all"&&logicFilter==="opening")values.unshift(cols.map(key=>key==="entry"?"Opening / Carried forward":key==="balance"?carried:""));
    const csv=[header,...values].map(row=>row.map(insideLedgerCsvCell).join(",")).join("\r\n");
    const a=document.createElement("a");
    a.href=URL.createObjectURL(new Blob([csv],{type:"text/csv;charset=utf-8;"}));
    a.download=`${name.replace(/[^a-zA-Z0-9_-]+/g,"-").toLowerCase()||"farmer"}-${tab==="bills"?"bills":"ledger"}.csv`;
    a.click();URL.revokeObjectURL(a.href);
  };

  const ledgerDetailLabels:Record<string,string>={opening:history?"Balance difference":"Opening / carried forward",overdue:"Overdue bills",cancelled:"Cancelled invoices",advance:"Advance receipts",billwise:"Payments"};
  const openLedgerDetail=(key:string)=>{
    setSeason("All seasons");clearBillDates();setQuery("");setTab("all");setEntryType("all");setLogicFilter(key);setExpanded("");setPage(1);
  };
  const ageingKeys=[["not-due","Not yet due"],["1-30","1–30 days"],["31-60","31–60 days"],["61-90","61–90 days"],["90+","90+ days"],["unknown","Due date not recorded"]] as const;
  const buckets=new Map<string,number>();
  for(const a of pendingBills){const key=farmerAgeingBucket(customer,a.bill,today);buckets.set(key,(buckets.get(key)??0)+a.pending);}
  // These are display-only amounts based on the same all-season ledger and
  // account balance already used by the existing screen. Never post a residual.
  const {billDue:detailsInvoiceDue,otherNet:detailsOtherNet}=farmerAccountOverview(balance,allocs.reduce((v,a)=>v+a.pending,0));
  const detailsDifference=Math.abs(opening)>0.005;
  const accountDetails=[
    {label:history?"Reconciliation difference":"Opening balance",value:money(opening),key:"opening"},
    {label:"Total principal lent (not remaining balance)",value:money(sum(lent,r=>num(r.amount)))},
    {label:"Overdue invoices",value:`${overdueAllocs.length} · ${money(overdueAllocs.reduce((total,a)=>total+a.pending,0))}`,key:"overdue"},
    {label:"Cancelled invoices",value:`${cancelled.length} · ${money(sum(cancelled,r=>totalsOf(r).total))}`,key:"cancelled"},
    {label:"Advance credit",value:money(advance),key:"advance"},
  ];

  const cell = (e: (typeof pageRows)[number], key: ColKey) => {
    switch (key) {
      case "date": {const d=insideLedgerDate(e.date,e.row);return <span className="ag-il-date" title={text(e.date)}><b>{d.date}</b><small>{d.subtitle}</small></span>;}
      case "entry": {const Icon=e.kind==="bill"?(e.billClass==="Fertilizer"?Sprout:e.billClass==="Pesticide"?ShieldCheck:e.billClass==="Seed"?Wheat:e.billClass==="Mixed"?Layers:ReceiptText):e.kind==="payment"?HandCoins:e.kind==="return"?Undo2:e.kind==="cash"?Banknote:e.kind==="interest"?Clock3:e.kind==="discount"?BadgeIndianRupee:FileText;return <span className="ag-il-entry"><i className={`ag-il-dot ag-il-dot-${e.kind}${e.billClass?` ag-il-bill-${e.billClass.toLowerCase()}`:""}`}><Icon size={20}/></i><span><b title={e.title}>{e.title}</b><small title={e.sub}>{e.sub}</small></span></span>;}
      case "category": return <span className={`ag-il-cat ag-il-cat-${e.kind}${e.billClass?` ag-il-category-${e.billClass.toLowerCase()}`:""}`}>{e.category}</span>;
      case "item": return e.kind === "bill" && e.row ? (
        <button type="button" className="ag-il-itempill" aria-expanded={expanded===e.id} onClick={(ev) => { ev.stopPropagation(); setExpanded(expanded === e.id ? "" : e.id); }}>
          {linesOf(e.row).length?`${linesOf(e.row).length} ${linesOf(e.row).length===1?"item":"items"}`:"No items"} <ChevronDown size={12} className={expanded===e.id?"ag-il-chevron-open":""}/></button>) : <span className="ag-il-item">{e.item}</span>;
      case "qty": return e.qty;
      case "rate": return e.rateInfo?.kind==="multiple"?<button type="button" className="ag-il-multi-rate" aria-label="Multiple rates, view invoice items" aria-expanded={expanded===e.id} title="Multiple item rates or units — expand to see each product’s rate" onClick={ev=>{ev.stopPropagation();setExpanded(expanded===e.id?"":e.id);}}>Multiple<br/>rates</button>:e.rateInfo?.value!==null&&e.rateInfo?.value!==undefined?<span className="ag-il-cell-money" title={e.rateInfo.kind==="common"?"Same unit rate across all invoice lines":"Unit rate"}><FitAmount as="span" value={e.rateInfo.value}/></span>:e.rateInfo?.kind==="unknown"?<span className="ag-il-rate-unknown" title="Unit rate not recorded">Not recorded</span>:"—";
      case "credit": return e.credit?<span className="ag-il-cell-money"><FitAmount as="span" value={e.credit}/></span>:"—";
      case "debit": return e.debit?<span className="ag-il-cell-money"><FitAmount as="span" value={e.debit}/></span>:"—";
      case "balance": return <span className="ag-il-cell-money"><FitAmount as="span" value={e.balance}/></span>;
      case "status": return <span className={`ag-il-status ag-il-status-${e.statusTone} ag-il-status-value-${e.status.toLowerCase()}`}><i aria-hidden="true"/><span>{e.status}{e.overdueDays ? <small>{e.overdueDays}d</small> : ""}</span></span>;
      case "season": return seasonLabel(e.date);
    }
  };

  const expandRow = (e: (typeof pageRows)[number]) => {
    if(e.kind==="source"&&e.row)return <div className="ag-il-expand"><b>{e.title}</b><div className="ag-il-expand-totals"><span><small>Date</small><b>{date(e.date)}</b></span><span><small>Amount</small><b>{money(e.debit)}</b></span><span><small>Reference</small><b>{text(e.row.sourceReferenceNo)||"Not recorded"}</b></span></div><p>{e.row.sourceEventType==="Payment-Out"?"Existing money paid out. Not a new payout or cash loan.":"An original sale transaction is recorded, but its full invoice details are not present in the sales report."}</p></div>;
    if(e.row?.historicalCorrectionEvent===true){return <div className="ag-il-expand ag-il-invoice-detail"><div className="ag-il-expanded-header"><b>Bill amount correction · {text(e.row.no)}</b><span>{text(e.row.sourceFirm)} · {date(e.date)}</span></div><ul className="ag-il-split">{[["Reason",e.item],["Amount added",money(e.debit)],["Amount reduced",money(e.credit)]].map(([label,value])=><li key={label}><span>{label}</span><b>{value}</b></li>)}</ul></div>;}
    if(e.row?.historicalCancellationEvent===true){
      const c=historicalCancellationOf(e.row);if(c)return <div className="ag-il-expand ag-il-invoice-detail"><div className="ag-il-expanded-header"><b>Cancellation details · {text(e.row.no)}</b><span>{c.sourceFirm} · {date(c.date)}</span><button type="button" className="ag-btn ag-btn-outline" onClick={()=>printBill(e.row!)}><Printer size={15}/> Print cancelled bill</button></div><ul className="ag-il-split">{[["Reason",c.reason],["Amount received before cancellation",money(c.settledBefore)],["Pending amount removed",money(c.dueBefore)],["Test refund",money(c.refundAmount)],["Credit to farmer",money(c.creditAmount)],["Farmer balance before",money(c.balanceBefore)],["Farmer balance after",money(c.balanceAfter)],["Stock restored",String(c.stockQuantity)+(c.stockPending?" · opening pending":"")]].map(([label,value])=><li key={label}><span>{label}</span><b>{value}</b></li>)}</ul></div>;
    }
    if(e.kind==="return"&&e.row?.historicalReturn===true){
      const r=e.row,d=historicalReturnDetail(r);return <div className="ag-il-expand ag-il-invoice-detail"><div className="ag-il-expanded-header"><b>{d.title}</b><span>{text(r.sourceFirm)} · {text(r.invoiceNo)}</span><button type="button" className="ag-btn ag-btn-outline" onClick={()=>{const doc=buildDoc("sales-returns",r,store);if(doc)ui.print(doc);}}><Printer size={15}/> {d.reversed?"Print archived return":"Print return"}</button></div>{d.reversed&&<p className="ag-il-history-detail-note">Reversed. Original values retained for history only. No active credit, refund or stock movement remains.</p>}<ul className="ag-il-split">{d.values.map(([label,value])=><li key={label}><span>{label}</span><b>{value}</b></li>)}</ul></div>;
    }
    if (e.kind === "bill" && e.row) {
      const lines = linesOf(e.row); const a = allocById.get(e.row.id);
      const itemValues=lines.map(line=>insideLineValue(e.row!,line));
      const itemTotal=itemValues.every(v=>v!==null)?itemValues.reduce<number>((total,v)=>total+(v??0),0):null;
      return (
        <div className="ag-il-expand ag-il-invoice-detail">
          <div className="ag-il-expanded-header"><span className="ag-il-exp-icon"><ReceiptText size={17}/></span><div className="ag-il-detail-heading"><b>Invoice details</b><small>Expanded view · {e.title}</small></div><span>{text(e.row.no)?`#${text(e.row.no)}`:"Number not recorded"} · {lines.length} {lines.length===1?"item":"items"}</span><button type="button" aria-label="Collapse invoice items" className="ag-il-exp-close" onClick={event=>{event.stopPropagation();setExpanded("");}}><X size={15}/></button></div>
          {lines.length?<div className="ag-il-itemdetails-scroll"><table className="ag-il-items">
            <colgroup><col style={{width:"4%"}}/><col style={{width:"29%"}}/><col style={{width:"23%"}}/><col style={{width:"11%"}}/><col style={{width:"11%"}}/><col style={{width:"7%"}}/><col style={{width:"15%"}}/></colgroup>
            <thead><tr><th>#</th><th>Product / category</th><th>Batch / Expiry</th><th className="ag-r">Qty</th><th className="ag-r">Rate</th><th className="ag-r">GST</th><th className="ag-r">Amount</th></tr></thead>
            <tbody>{lines.map((l,i)=>{const type=ledgerLineClass(l,products,e.row);return (
              <tr key={i}><td><span className="ag-il-item-index">{i+1}</span></td><td><div className="ag-il-detail-product"><b>{text(l.product)||"Item unavailable"}</b><small className={`ag-il-category-${type.toLowerCase()}`}>{type==="Unclassified"?"Category not recorded":type}</small></div></td><td><span className="ag-il-date"><b>{text(l.batch)||"—"}</b><small>{l.expiry?date(l.expiry):"Expiry not recorded"}</small></span></td>
                <td className="ag-r">{l.qty!==undefined?num(l.qty):"—"}{l.unit?` ${l.unit}`:""}</td>
                <td className="ag-r">{ledgerLineRate(e.row!,l)===null?"Not recorded":money(ledgerLineRate(e.row!,l))}</td>
                <td className="ag-r"><span className="ag-il-gst-badge">{l.gst!==undefined?`${num(l.gst)}%`:"—"}</span></td>
                <td className="ag-r ag-il-item-amount"><b>{itemValues[i]===null?"Not recorded":money(itemValues[i])}</b></td></tr>);})}
            </tbody>
          </table></div>:<p className="ag-il-expand-head">Item-level details are unavailable for this invoice.</p>}
          <div className="ag-il-expand-totals ag-il-invoice-totals" aria-label="Invoice amount summary">
            {lines.length>0&&<div className="ag-il-amount-tile ag-il-tile-items"><span className="ag-il-tile-icon"><Package size={19}/></span><div><small>Items total</small><b>{itemTotal===null?"Not recorded":money(itemTotal)}</b></div></div>}
            {num(e.row.discount)>0&&<div className="ag-il-amount-tile ag-il-tile-discount"><span className="ag-il-tile-icon"><BadgeIndianRupee size={19}/></span><div><small>Discount</small><b>−{money(e.row.discount)}</b></div></div>}
            <div className="ag-il-amount-tile ag-il-tile-bill"><span className="ag-il-tile-icon"><ReceiptText size={19}/></span><div><small>Bill total</small><b>{money(totalsOf(e.row).total)}</b></div></div>
            {a&&<><div className="ag-il-amount-tile ag-il-tile-paid"><span className="ag-il-tile-icon"><HandCoins size={19}/></span><div><small>Paid / settled</small><b>{money(a.allocated)}</b></div></div><div className="ag-il-amount-tile ag-il-tile-due"><span className="ag-il-tile-icon"><Wallet size={19}/></span><div><small>{billInterestDue(e.row!.id)>0?"Due incl. interest":"Balance due"}</small><b>{money(a.pending+billInterestDue(e.row!.id))}</b>{billInterestDue(e.row!.id)>0&&<small>Principal {money(a.pending)} + interest {money(billInterestDue(e.row!.id))}</small>}</div></div></>}
            {e.cancelled&&<div className="ag-il-amount-tile ag-il-tile-cancelled"><span className="ag-il-tile-icon"><X size={19}/></span><div><small>Cancelled</small><b>Zero effect on due</b></div></div>}
          </div>
          {direct.byBill.has(e.row.id)&&<p className="ag-il-history-detail-note"><b>Recorded direct bill payment: </b>Cash {money(num(direct.byBill.get(e.row.id)?.cash))} · UPI {money(num(direct.byBill.get(e.row.id)?.upi))}{num(direct.byBill.get(e.row.id)?.unverifiedCredit)>0?` · Source CREDIT column (unverified): ${money(num(direct.byBill.get(e.row.id)?.unverifiedCredit))}`:""}{num(direct.byBill.get(e.row.id)?.overlapUnverified)>0?` · Possible duplicate receipt under review: ${money(num(direct.byBill.get(e.row.id)?.overlapUnverified))}`:""}. Included on this bill, not a new receipt.</p>}
          {(()=>{const charges=openInterestCharges(settlements,receipts,customer.name,text(customer.firmId)||"main").filter(c=>c.invoiceId===e.row!.id);return charges.length>0&&<section className="ag-lc-payment-links"><b>Interest carried with this original bill (separate from sales)</b><table><thead><tr><th>Assessed</th><th>Interest charged</th><th>Paid</th><th>Interest remaining</th></tr></thead><tbody>{charges.map(c=><tr key={c.settlementId}><td>{date(c.date)}</td><td>{money(c.charged)}</td><td>{money(c.paid)}</td><td>{money(c.due)}</td></tr>)}</tbody></table></section>})()}
          {(() => {const links=postedPaymentsForBill(e.row!,receipts);return <section className="ag-lc-payment-links"><b><HandCoins size={15}/> Payments applied to this invoice</b>{links.length?<table><thead><tr><th>Receipt</th><th>Date</th><th>Mode</th><th className="ag-r">Applied</th></tr></thead><tbody>{links.map(p=><tr key={p.id}><td>{p.no}</td><td>{date(p.date)}</td><td>{p.mode}</td><td className="ag-r">{money(p.amount)}</td></tr>)}</tbody></table>:<small>{e.row?.sourceImport===true?"Historical receipt allocation not recorded; use the original bill's settled/due amounts.":"No posted receipt allocation for this invoice."}</small>}</section>})()}
        </div>);
    }
    if(e.kind==="cash"&&e.row){
      const loan=e.row,ls=loanState(store,loan),estimate=loan.status==="Reversed"?null:cashLentInterestEstimate({...loan,amount:ls.principal,date:ls.from},todayIso());
      return <div className="ag-il-expand ag-il-invoice-detail"><div className="ag-il-expanded-header"><span className="ag-il-exp-icon"><Banknote size={18}/></span><div className="ag-il-detail-heading"><b>Cash lent · farmer debit</b><small>Non-invoice · principal only</small></div><span>{text(loan.no)} · {date(loan.date)}</span><button type="button" aria-label="Collapse cash lent" className="ag-il-exp-close" onClick={ev=>{ev.stopPropagation();setExpanded("");}}><X size={15}/></button></div><div className="ag-il-expand-totals ag-il-invoice-totals"><div className="ag-il-amount-tile ag-il-tile-bill"><span className="ag-il-tile-icon"><Banknote size={19}/></span><div><small>Principal lent</small><b>{money(loan.amount)}</b></div></div><div className="ag-il-amount-tile ag-il-tile-items"><span className="ag-il-tile-icon"><CalendarClock size={19}/></span><div><small>Return by</small><b>{loan.returnBy?date(loan.returnBy):"Not recorded"}</b></div></div><div className="ag-il-amount-tile ag-il-tile-due"><span className="ag-il-tile-icon"><Wallet size={19}/></span><div><small>Agreed rate</small><b>{num(loan.interestRate)>0?`${num(loan.interestRate)}% ${text(loan.interestPeriod).toLowerCase()}`:"Not recorded"}</b></div></div></div>{loan.status==="Reversed"?<p>Reversed · no effect on balances.</p>:loan.sourceImport!==true&&!ls.problem&&<div className="ag-il-expand-totals"><span><small>Principal repaid</small><b>{money(num(loan.amount)-ls.principal)}</b></span><span><small>Principal due</small><b>{money(ls.principal)}</b></span><span><small>Unpaid interest</small><b>{money(ls.interest)}</b></span><span><small>Total loan due</small><b>{money(ls.due)}</b></span></div>}<p className="ag-il-history-detail-note">{text(loan.reason)||"No reason recorded"} · {text(loan.mode)||"Cash"}{loan.reference?` · Ref ${text(loan.reference)}`:""}. {estimate&&num(loan.interestRate)>0?`Estimated interest as of today (if no repayments): ${money(estimate.interest)} over ${estimate.days} days. `:""}Interest is not posted automatically; actual repayment/settlement determines outstanding principal.</p></div>;
    }
    if (e.kind === "payment" && e.row) {
      const split = receiptSplit.get(e.row.id) ?? [];
      const p=loanPostingOf(e.row);
      if(p)return <div className="ag-il-expand"><b>Loan repayment · {p.loanNo}</b><span> · {text(e.row.historicalSourceFirm)}</span><div className="ag-il-expand-totals"><span><small>Interest charged</small><b>{money(p.newInterest)}</b></span><span><small>Interest paid</small><b>{money(p.interestPaid)}</b></span><span><small>Principal paid</small><b>{money(p.principalPaid)}</b></span><span><small>Loan balance after payment</small><b>{money(p.loanBalanceAfter)}</b></span></div>{e.cancelled&&<p>Reversed · original receipt retained.</p>}<button className="ag-btn ag-btn-outline" onClick={ev=>{ev.stopPropagation();printReceipt(e.row!);}}>Print receipt</button></div>;
      if(isHistoricalPaymentIn(e.row))return <div className="ag-il-expand ag-il-invoice-detail"><div className="ag-il-expanded-header"><span className="ag-il-exp-icon"><HandCoins size={17}/></span><b>Historical Payment-In · recorded source</b><span>{text(e.row.sourceWorkbook)} · row {text(e.row.sourceRow)}</span><button type="button" className="ag-il-exp-close" aria-label="Collapse payment details" onClick={ev=>{ev.stopPropagation();setExpanded("");}}><X size={15}/></button></div><div className="ag-il-expand-totals"><span><small>Reference</small><b>{text(e.row.sourceReferenceNo)||"Not recorded"}</b></span><span><small>Payment date</small><b>{date(e.date)}</b></span><span className="ag-il-exp-settled"><small>Amount received</small><b>{money(e.credit)}</b></span><span><small>Mode / source status</small><b>{text(e.row.sourcePaymentType)||text(e.row.mode)} · {text(e.row.sourceStatus)||"Recorded"}</b></span></div>{text(e.row.sourceDescription)&&<p className="ag-il-history-detail-note"><b>Source description: </b>{text(e.row.sourceDescription)}</p>}{e.row.sourceAutoAllocationVersion===1?<><div className="ag-il-expand-totals"><span><small>Applied to bills</small><b>{money(e.row.sourceAutoAllocatedAmount)}</b></span><span><small>Remaining unused</small><b>{money(e.row.sourceAutoUnusedAfter)}</b></span></div><ul className="ag-il-split">{split.map((a,i)=><li key={i}><span>{a.no}</span><b>{money(a.amount)}</b></li>)}</ul><p className="ag-il-history-detail-note">Existing payment allocated oldest-first in AgriLedger. No additional collection or change to the farmer's account balance.</p></>:<p className="ag-il-history-detail-note">No invoice allocation was recorded. This is an existing Payment-In event, not a newly posted receipt.</p>}</div>;
      return (
        <div className="ag-il-expand"><div className="ag-il-receipt-printhead"><p className="ag-il-expand-head">{e.cancelled?"Reversed receipt":"Payment In"} {text(e.row.no)} · {e.cancelled?"history only; no active payment":"recorded receipt allocation"}:</p><button type="button" className="ag-btn ag-btn-outline ag-il-receipt-print" onClick={ev=>{ev.stopPropagation();printReceipt(e.row!);}}><Printer size={15}/> Print receipt</button></div>
          {linkedReceiptInterest.byReceipt.has(e.row.id)&&<div className="ag-il-linked-interest"><b>Bill interest assessed with this receipt</b>{linkedReceiptInterest.byReceipt.get(e.row.id)!.bills.map((a,i)=><span key={i}>{a.no}<strong>{money(a.interest)}</strong></span>)}</div>}
          <ul className="ag-il-split">{split.map((s, i) => <li key={i}><span>{s.no}</span><b>{money(s.amount)}</b></li>)}
            {split.length === 0 && <li><span>On account · historical allocation not recorded</span><b>{money(e.credit)}</b></li>}</ul>
          {Array.isArray(e.row.attachments)&&e.row.attachments.length>0&&<ReceiptDocuments value={e.row.attachments} readOnly/>}
        </div>);
    }
    return null;
  };

  const toggleDetails=(id:string)=>setExpanded(current=>current===id?"":id);
  const printBill=(row:Row)=>{const doc=buildDoc("sales-invoices",row,store);if(doc)ui.print(doc);else notify("Invoice print details are unavailable.");};
  const printReceipt=(row:Row)=>{const doc=buildDoc("receipts",row,receiptPrintStore(store,api.allFirmsStore));if(doc)ui.print(doc);else notify("Receipt print details are unavailable.");};
  const entryActions=(e:(typeof pageRows)[number]):Action[]=>{
    const actions:Action[]=[{label:e.kind==="bill"?`View ${e.row&&linesOf(e.row).length?linesOf(e.row).length+" items":"items"}`:e.kind==="payment"?(e.row&&isHistoricalPaymentIn(e.row)?"View Payment-In record":e.row?.loanPosting?"View loan repayment":"View bill-wise split"):"View details",icon:FileText,onSelect:()=>setExpanded(e.id)}];
    if(e.kind==="return"&&e.row?.historicalReturn===true){
      const r=e.row,archived=r.status==="Reversed";
      actions.push({label:archived?"Print archived return":"Print return",icon:Printer,onSelect:()=>{const doc=buildDoc("sales-returns",r,store);if(doc)ui.print(doc);}});
      if(!archived)actions.push({label:"Reverse return",icon:Undo2,danger:true,onSelect:()=>{const issue=historicalReturnReversalProblem(store,r);if(issue){notify(issue);return;}ui.confirm({title:"Reverse return "+text(r.no)+"?",body:"Correct an incorrect return. Restore original invoice due and affected stock; keep the original return in history. No physical cash refund is sent.",action:"Reverse return",danger:true,onConfirm:()=>{api.remove("sales-returns",r.id);setExpanded("");}});}});
      return actions;
    }
    if(e.row?.historicalCancellationEvent===true){actions.push({label:"Print cancelled bill",icon:Printer,onSelect:()=>printBill(e.row!)});return actions;}
    if(e.kind==="bill"&&e.row){
      if(e.row.sourceImport!==true)actions.push({label:"Print bill",icon:Printer,onSelect:()=>printBill(e.row!)});
      else actions.push({label:"Print all bills (historical)",icon:Printer,onSelect:()=>setPrintOpen(true)});
    }
    if(e.kind==="payment"){if(e.row)actions.push({label:isHistoricalPaymentIn(e.row)?"Print Payment-In record":"Print receipt",icon:Printer,onSelect:()=>printReceipt(e.row!)});actions.push({label:"Print statement",icon:Printer,onSelect:showStatement});}
    if(e.kind==="cash"&&e.row)actions.push({label:"Print cash lent voucher",icon:Printer,onSelect:()=>{const doc=buildDoc("cash-advances",e.row!,store);if(doc)ui.print(doc);}});
    if(e.kind==="cash"&&e.row?.historicalTest===true&&!e.cancelled){
      const r=e.row,error=historicalLoanReversalProblem(store,r);
      actions.push({label:"Reverse cash lent",icon:Undo2,danger:true,onSelect:()=>{if(error){notify(error);return;}ui.confirm({title:"Reverse cash lent "+text(r.no)+"?",body:"Use this only to correct an incorrect loan entry. The principal is removed from the farmer balance and cashbook; the original record remains in history. If the farmer paid money back, use Collect payment instead.",action:"Reverse cash lent",danger:true,onConfirm:()=>{api.remove("cash-advances",r.id);setExpanded("");}});}});
    }
    if(e.cancelled&&customer.sourceImport===true)return actions;
    if(postingIssue&&customer.sourceImport!==true)actions.push({label:"Collection unavailable",icon:CircleHelp,onSelect:()=>notify(postingIssue)});
    else if(e.kind==="bill"&&e.row?.sourceImport===true){if(!e.cancelled&&ledgerBill(e.row).due+billInterestDue(e.row.id)>0)actions.push({label:"Collect payment",icon:HandCoins,onSelect:()=>{setSettlementMode(false);setCollectInvoice(e.row);setCollectOpen(true);}});}
    else actions.push({label:"Collect payment",icon:HandCoins,onSelect:openCollect});
    if(e.kind==="payment"&&e.row&&!e.cancelled&&(customer.sourceImport!==true||e.row.historicalTest===true)){
      const r=e.row,linked=linkedReceiptSettlement(store,r);
      const historicalTest=r.historicalTest===true;
      const error=historicalTest?historicalReceiptReversalProblem(store,r):linked?settlementReversalProblem(store,linked):receiptReversalProblem(store,r);
      actions.push({label:error?"Balance check required":r.seasonSettlement?"Reverse season settlement":linked?"Reverse receipt & interest":"Reverse receipt",icon:error?CircleHelp:Undo2,danger:!error,onSelect:()=>{
        if(error){notify(error);return;}
        ui.confirm({title:`Reverse receipt ${text(r.no)}?`,body:linked?"Reverse this receipt and its linked interest assessment together. Restore original bill allocations and account balance; keep the audit history. No cash refund is posted.":"Restore the original bill allocations and account balance; retain the receipt in history. No cash refund is posted.",action:r.seasonSettlement?"Reverse season settlement":linked?"Reverse receipt & interest":"Reverse receipt",danger:true,onConfirm:()=>{if(linked&&!historicalTest)api.remove("settlements",linked.id);else api.remove("receipts",r.id);setExpanded("");notify("Receipt reversal requested; ledger updates when posted.");}});
      }});
    }
    if(customer.sourceImport===true)actions.push({label:"WhatsApp preview",icon:MessageCircle,onSelect:()=>setHistoricalAction("whatsapp")});
    else if(waPhone)actions.push({label:"WhatsApp reminder",icon:MessageCircle,onSelect:()=>window.open(`https://wa.me/${waPhone}?text=${encodeURIComponent(`Namaste ${displayPartyName(name)}, ${e.sub} — balance due ${money(Math.max(0,balance))}.`)}`,"_blank","noopener,noreferrer")});
    return actions;
  };
  const changeSort=(key:ColKey)=>{(tab==="bills"?setBillSort:setSort)({key,dir:currentSort.key===key?(currentSort.dir===1?-1:1):1});setPage(1);};
  const sortLabel=(key:ColKey)=>currentSort.key===key?(currentSort.dir===1?"↑":"↓"):"↕";
  return (
    <section className="ag-il ag-il-muse" data-il-theme={theme}>
      <header className="ag-il-head">
        <button type="button" className="ag-il-back" onClick={onBack}><ArrowLeft size={15}/> Back to all farmers</button>
        <div className="ag-il-title"><h1>Ledger</h1><p>Home / Farmers Ledger / {tab==="bills"&&billDatesActive?"Custom invoice dates":season==="All seasons"?"All seasons":season.replace("-","–")}</p></div>
        <label className="ag-il-search"><Search size={15}/><input aria-label="Search ledger entries" value={query} onChange={ev=>{setQuery(ev.target.value);setPage(1);}} placeholder="Search entry, crop, party or bill no..." /></label>
        <span className="ag-il-head-actions">
          <span className="ag-il-theme"><Palette size={15}/><MuseSelect label="Ledger theme" value={theme} options={INSIDE_LEDGER_THEMES.map(t=>({value:t.id,label:t.label}))} onChange={chooseTheme} compact width={145}/></span>
          <button type="button" className="ag-btn ag-btn-soft ag-il-btn" title="Export filtered ledger" onClick={exportCsv}><Download size={15}/> Export</button>
          <button type="button" className="ag-btn ag-il-newentry" disabled={!!postingIssue} title={postingIssue??"New sale entry"} onClick={()=>go("new-sale",false,{customer:name})}><Plus size={15}/> New Entry</button>
          <button type="button" className="ag-il-iconbtn" title="Notifications" onClick={()=>go("dues")}><Bell size={16}/>{overdueAllocs.length>0&&<i>{overdueAllocs.length}</i>}</button>
        </span>
      </header>

      <div className="ag-il-top">
        <section className="ag-il-summary">
          <div className="ag-il-farmer" aria-label="Farmer profile">
            <div className="ag-il-farmer-row">
              {customer.photo ? <img src={text(customer.photo)} alt="" /> : <span className="ag-il-avatar">{initialsOf(name)}</span>}
              <span className="ag-il-profile-info">
                <span className="ag-il-profile-name"><b title={displayPartyName(name)}>{displayPartyName(name)}</b><em>{text(customer.type) || "Farmer"}</em></span>
                <small className="ag-il-profile-contact"><MapPin size={14} aria-hidden="true"/>{[text(customer.village), text(customer.mandal), text(customer.district)].filter(Boolean).join(", ") || "Village not added"}</small>
                {phone&&<small className="ag-il-profile-contact"><Phone size={14} aria-hidden="true"/>{text(customer.phone)}</small>}
                <small className="ag-il-profile-contact"><CreditCard size={14} aria-hidden="true"/>Aadhaar: {maskAadhaar(customer.aadhaarLast4||customer.aadhaarNo||customer.aadhaar)||"Not added"}</small>
                <span className="ag-il-profile-meta">{num(customer.landAcres)>0&&<small><Tractor size={13} aria-hidden="true"/>{num(customer.landAcres)} acres</small>}{!!text(customer.crops)&&<small><Sprout size={13} aria-hidden="true"/>{text(customer.crops)}</small>}<small title={paddyWeightTitle(purchasedPaddyKg)}><Wheat size={13} aria-hidden="true"/>Paddy purchased · {paddyTonnesLabel(purchasedPaddyKg)}</small></span>
              </span>
            </div>
          </div>
          <div className="ag-il-actions">
            <button type="button" className="ag-il-collect ag-collect-action" data-ledger-action="collect" disabled={!!postingIssue&&customer.sourceImport!==true} title={customer.sourceImport===true?"Open historical payment test":postingIssue??"Collect payment"} onClick={openCollect}><HandCoins size={15} /> Collect payment</button>
            {customer.sourceImport===true?<button type="button" className="ag-il-act ag-il-history-wa" data-ledger-action="whatsapp" onClick={()=>setHistoricalAction("whatsapp")}><WhatsAppIcon size={15}/> WhatsApp</button>:waPhone&&<a className="ag-il-act" data-ledger-action="whatsapp" target="_blank" rel="noreferrer" href={`https://wa.me/${waPhone}?text=${encodeURIComponent(`Namaste ${displayPartyName(name)}, your balance due is ${money(Math.max(0, balance))}. Please pay when possible.`)}`}><WhatsAppIcon size={15} /> WhatsApp</a>}
            {customer.sourceImport===true?<button type="button" className="ag-il-act ag-il-history-call" data-ledger-action="call" onClick={()=>setHistoricalAction("call")}><Phone size={14}/> Call</button>:phone&&<a className="ag-il-act" data-ledger-action="call" href={`tel:${phone}`}><Phone size={14} /> Call</a>}
            <button type="button" className="ag-il-act" data-ledger-action="statement" onClick={showStatement}><ReceiptText size={16} /> Statement</button>
            {tab==="details"&&<button type="button" className="ag-il-act ag-il-printall" data-ledger-action="statement" onClick={()=>setPrintOpen(true)}><Printer size={14}/> Print all bills</button>}
            <button type="button" className="ag-il-act" data-ledger-action="lend" disabled={!!postingIssue&&customer.sourceImport!==true} title={customer.sourceImport===true?"Lend cash":postingIssue??"Lend cash"} onClick={() => {if(customer.sourceImport===true){setHistoricalAction("lend");return;}if(postingIssue){notify(postingIssue);return;}go("cash-advances", true, { customer: name });}}><Banknote size={14} /> Lend cash</button>
            <button type="button" className="ag-il-act" data-ledger-action="settle" disabled={!!postingIssue&&customer.sourceImport!==true} title="Settle season" onClick={() => {if(customer.sourceImport===true){setCollectInvoice(undefined);setSettlementMode(true);setCollectOpen(true);return;}if(postingIssue){notify(postingIssue);return;}go("season", false, { customer: name });}}><Sprout size={14} /> Settle season</button>
            <button type="button" className="ag-il-act" data-ledger-action="edit" onClick={onEdit}><Pencil size={14} /> Edit</button>
          </div>
        </section>
        <section className="ag-il-cashflow">
          <header><b>Billed & Payments</b><small>Last 6 months</small></header>
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" role="img" aria-label="Billed and recorded payments for the last 6 months">
            <polygon points={`0,100 ${cashPts("collected")} 100,100`} className="ag-il-cash-area" />
            <polyline points={cashPts("collected")} className="ag-il-cash-line" />
            <polyline points={cashPts("billed")} className="ag-il-cash-line2" />
          </svg>
          <div className="ag-il-cash-labels">{cashMonths.map((m) => <span key={m.mk}>{m.label}</span>)}</div>
          <p><i className="ag-il-legend-credit" /> Payments <i className="ag-il-legend-debit" /> Billed</p>
        </section>
      </div>

      <div className="ag-il-cards" aria-label="Farmer account summary">
        <div className="ag-il-card ag-il-kpi-pending" data-balance-tone={balance>0?"due":balance<0?"advance":"clear"}><span className="ag-il-card-ic"><ReceiptText size={24}/></span><span><small>{balance>0?"Balance due":balance<0?"Advance balance":"Balance"}</small><FitAmount value={Math.abs(balance)}/><em>{balance>0?`${pendingBills.length} ${pendingBills.length===1?"bill":"bills"} pending${overdueAllocs.length ? ` · ${overdueAllocs.length} overdue` : ""}`:balance<0?"Credit in farmer account":"Fully settled"}</em></span></div>
        <div className="ag-il-card ag-il-kpi-debit"><span className="ag-il-card-ic"><TrendingDown size={24}/></span><span><small>Total Debit</small><FitAmount value={totalDebit}/><em title={`Recorded debit movement for ${comparisonSeason} vs previous season; excludes opening balances`}>{trendLabel(debitTrend)}</em></span></div>
        <div className="ag-il-card ag-il-kpi-paid"><span className="ag-il-card-ic"><TrendingUp size={24}/></span><span><small>Total Credit</small><FitAmount value={totalCredit}/><em title={`Recorded credit movement for ${comparisonSeason} vs previous season; excludes opening balances`}>{history&&history.status!=="loaded"?"Receipt history not imported":trendLabel(creditTrend)}</em></span></div>
        <div className="ag-il-card ag-il-kpi-month"><span className="ag-il-card-ic"><IndianRupee size={24}/></span><span><small>This Month ({new Date(`${monthKey}-02T00:00:00`).toLocaleDateString("en-IN", { month: "short" })})</small><FitAmount value={thisMonthBilled}/><em>{money(thisMonthPaid)} collected{thisMonthCrop>0?" · Crop "+money(thisMonthCrop):""}</em></span></div>
        <div className="ag-il-card ag-il-kpi-credit"><span className="ag-il-card-ic"><CreditCard size={24}/></span><span><small>Credit Available</small>{limit>0?<FitAmount value={creditAvailable}/>:customer.sourceImport===true?<b>Not recorded</b>:<b>Cash only</b>}<em>{limit>0?`of ${money(limit)} limit · ${creditTermsKnown?creditDays+" days":"credit terms unknown"}`:customer.sourceImport===true?"Credit limit not recorded":"No credit limit"}</em></span></div>
      </div>


      <section className="ag-il-gridwrap">
        <header className="ag-il-tabbar">
          <div className="ag-il-tabs" role="tablist" aria-label="Farmer ledger views">
            {([["all","Ledger",BookOpen,searchEntries.length],["bills","Bills",ReceiptText,tab==="bills"?visible.length:dateFilteredBills.length],["details","Details & Due",Users,null]] as const).map(([key,label,TabIcon,count])=>(
              <button key={key} type="button" role="tab" aria-selected={tab===key} className={tab===key?"ag-il-tab-on":""} onClick={()=>{if(key!==tab){clearBillDates();setBillFilter("all");setBillScope("both");}setTab(key);setEntryType("all");setLogicFilter("");setExpanded("");setColsOpen(false);setPage(1);}}><TabIcon size={17} aria-hidden="true"/>{label}{count!==null&&<span className="ag-il-tab-count">{count}</span>}</button>
            ))}
          </div>
          <div className="ag-lc-tab-actions"><button type="button" className="ag-il-collect ag-lc-collect ag-collect-action" onClick={openCollect} disabled={!!postingIssue&&customer.sourceImport!==true}><HandCoins size={15}/> Collect payment</button><span className={`ag-il-due-badge ${balance<=0?"ag-il-clear-badge":""}`}>{balance<0?"ADVANCE":balance>0?"DUE":"CLEAR"} <strong>{money(Math.abs(balance))}</strong></span></div>
        </header>
        <div className="ag-lc-inline-summary" aria-label="Season and previous outstanding invoices">
          <span className="ag-lc-inline-season" title={`${currentSeasonSummary.count-currentSeasonSummary.cancelled} bills · ${money(currentSeasonSummary.billed)} billed · ${money(currentSeasonSummary.settled)} settled`}><CalendarDays size={14}/><b>{season==="All seasons"?"All-season due":"Season due"}</b><strong>{money(currentSeasonSummary.due)}</strong><small>{currentSeasonSummary.partial+currentSeasonSummary.unpaid} due</small></span>
          {season!=="All seasons"&&<button type="button" className="ag-lc-inline-carry" disabled={earlierSummary.count===0} onClick={openCarry} title={`${earlierSummary.count} original bills · ${earlierSummary.partial} partial · View earlier unpaid bills`}><ArrowUpRight size={14}/><b>Earlier due</b><strong>{money(earlierSummary.due)}</strong><small>{earlierSummary.count} bills</small><ChevronRight size={13}/></button>}
          {season!=="All seasons"&&<span className="ag-lc-inline-total" title="All unpaid original invoices including their outstanding interest; excludes cash lent and other account adjustments"><Wallet size={14}/><b>Total bill due</b><strong>{money(allOutstandingSummary.due)}</strong><small>{allOutstandingSummary.count} bills</small></span>}
        </div>
        {tab==="bills"&&<div className="ag-lc-bill-controls ag-lc-bill-filterbar">
          <div className="ag-lc-filterline">
            <div role="group" aria-label="Invoice season scope" className="ag-lc-scopes">
              <span className="ag-lc-filter-label"><CalendarDays size={14}/> Period</span>
              {season==="All seasons"||billDatesActive?<span className="ag-lc-scope-lock"><CalendarDays size={14}/>{billDatesActive?"Custom dates":"All seasons"}<small>Change season below</small></span>:([[ "both","Season + earlier due",Layers],["season","Season only",CalendarDays],["carry","Earlier due only",ArrowUpRight]] as const).map(([value,label,ScopeIcon])=><button type="button" key={value} aria-pressed={billScope===value} onClick={()=>{setBillScope(value);setBillFilter("all");resetBillDateSelection();}}><ScopeIcon size={14}/>{label}</button>)}
            </div>
            <div role="group" aria-label="Bill settlement status" className="ag-lc-status-filters">
              <span className="ag-lc-filter-label"><ReceiptText size={14}/> Status</span>
              {([["all","All",summaryForScope.count,BookOpen],["closed","Paid / closed",summaryForScope.closed,Check],["partial","Partial",summaryForScope.partial,Scale],["unpaid","Unpaid",summaryForScope.unpaid,Clock3],["outstanding","Outstanding",summaryForScope.partial+summaryForScope.unpaid,Wallet],["cancelled","Cancelled",summaryForScope.cancelled,X]] as const).map(([value,label,count,StatusIcon])=><button type="button" key={value} className={"ag-lc-filter-"+value} aria-pressed={billFilter===value} onClick={()=>{setBillFilter(value);resetBillDateSelection();}}><StatusIcon size={14}/><span>{label}</span><b>{count.toLocaleString("en-IN")}</b></button>)}
            </div>
          </div>
          <small className="ag-lc-filter-hint"><CircleHelp size={13}/>{billDatesActive?"Custom dates override season scope.":season==="All seasons"?"Showing every original invoice.":"Earlier bills appear only while still due."}{history?" ":""}</small>
        </div>}

        {tab==="all"&&history&&Math.abs(opening)>=0.005&&<button type="button" className="ag-il-reconciliation-alert" onClick={()=>{setTab("details");setLogicFilter("");setExpanded("");}}><CircleHelp size={14}/> Review balance difference <b>{money(opening)}</b><ChevronRight size={13}/></button>}

        {tab!=="details"&&<div className="ag-il-toolbar">
          {tab==="all"&&<div className="ag-il-filters" role="group" aria-label="Entry type">
            {ENTRY_FILTERS.filter(f=>f.key!=="source"||sourceDebits.length>0).map(({key,label})=>{const FilterIcon={all:Layers,bill:ReceiptText,payment:HandCoins,return:Undo2,cash:Banknote,source:ArrowUpRight,settlement:Scale}[key];return <button type="button" key={key} data-entry-type={key} aria-pressed={entryType===key&&!logicFilter} className={entryType===key&&!logicFilter?"ag-il-filter-on":""} onClick={()=>{setEntryType(key);setLogicFilter("");setExpanded("");setPage(1);}}><FilterIcon size={14} aria-hidden="true"/><span>{label}</span><small>{entryCounts[key]??0}</small></button>;})}
          </div>}
          {tab==="all"&&logicFilter&&<button type="button" className="ag-il-act ag-il-detail-filter" aria-label="Clear detail filter" onClick={()=>{setLogicFilter("");setPage(1);setExpanded("");}}>{ledgerDetailLabels[logicFilter]||"Detail filter"}<X size={13}/></button>}
          {tab==="bills"&&<div className="ag-il-bill-date-filters" role="group" aria-label="Filter invoices by date">
            <span className="ag-il-bill-date-title"><CalendarDays size={17}/><b>Invoice dates</b></span>
            <span className="ag-il-date-preset"><MuseSelect label="Invoice date range" compact width={132} value={billDatePreset} options={[{value:"any",label:"Any date"},{value:"today",label:"Today"},{value:"last7",label:"Last 7 days"},{value:"last30",label:"Last 30 days"},{value:"month",label:"This month"},{value:"custom",label:"Custom dates"}]} onChange={chooseBillPreset}/></span>
            <label className="ag-il-bill-date-field"><span>From</span><MuseDatePicker label="Invoice from date" value={billDates.from} max={billDates.to||today} allowClear jumpMonths onChange={value=>changeBillDate("from",value)}/></label>
            <label className="ag-il-bill-date-field"><span>To</span><MuseDatePicker label="Invoice to date" value={billDates.to} min={billDates.from||null} max={today} allowClear jumpMonths onChange={value=>changeBillDate("to",value)}/></label>
            {(billDatesActive||billDatePreset!=="any")&&<button type="button" className="ag-il-date-clear" aria-label="Clear invoice date filters" onClick={clearBillDates}><X size={13}/> Clear</button>}
          </div>}
          <span className="ag-grow"/>
          <div className="ag-il-grid-tools">
            <span className="ag-il-season"><CalendarDays size={14}/><MuseSelect label="Season" value={tab==="bills"&&billDatesActive?"All seasons":season} options={[{value:presentSeason(),label:seasonLabel(today)+" (present)"},...seasons.filter(s=>s!==presentSeason()).map(s=>({value:s,label:s.replace("-","–")})),{value:"All seasons",label:"All Seasons"}]} onChange={value=>{setSeason(value);setBillScope("both");setBillFilter("all");clearBillDates();setPage(1);setExpanded("");}} compact width={156}/></span>
            <button type="button" className="ag-il-act ag-il-printall" onClick={()=>setPrintOpen(true)}><Printer size={14}/> Print all bills</button>
            {tab==="all"&&<span className="ag-il-colswrap">
              <button type="button" className="ag-il-act" aria-expanded={colsOpen} onClick={()=>setColsOpen(v=>!v)}><Settings2 size={14}/> Columns {cols.length}/{COLUMNS.length}</button>
              {colsOpen&&<span className="ag-il-colsmenu" role="group" aria-label="Visible ledger columns">
                <span className="ag-il-cols-head"><b>Visible columns</b><button type="button" aria-label="Close columns" onClick={()=>setColsOpen(false)}><X size={14}/></button></span>
                {COLUMNS.map(col=><label key={col.key}><input type="checkbox" checked={cols.includes(col.key)} disabled={cols.length===1&&cols.includes(col.key)} onChange={ev=>saveCols(ev.target.checked?COLUMNS.map(c=>c.key).filter(k=>cols.includes(k)||k===col.key):cols.filter(k=>k!==col.key))}/> {col.label}</label>)}
                <button type="button" onClick={()=>{saveCols(DEFAULT_COLS);setWidths({});}}>Reset columns</button>
              </span>}
            </span>}
          </div>
        </div>}
        {tab==="details"?<div className="ag-fl-details-panel ag-il-details">
          <article className="ag-il-balance-overview">
            <h3><span><Banknote size={18}/> Balance overview</span><small>All seasons</small></h3>
            <div className="ag-il-balance-equation">
              <div className="ag-il-balance-part"><small>Total bill due</small><FitAmount value={detailsInvoiceDue}/><span>Unpaid amount from sale bills</span></div>
              <div className="ag-il-balance-part ag-il-other-net"><small>{detailsOtherNet<0?"Other net credits":"Other net balance"}</small><FitAmount value={detailsOtherNet}/><span>Account balance outside these bills</span></div>
              <div className="ag-il-balance-part ag-il-balance-result"><small>{balance<0?"Account credit":"Total amount due"}</small><FitAmount value={Math.abs(balance)}/><span>{balance<0?"Credit available":"Actual account balance"}</span></div>
            </div>
            <div className="ag-il-balance-explanation"><span>{detailsOtherNet!==0?"The total account balance includes the net effect of other recorded transactions and opening balances. Select Ledger to review the entries.":"The sale bill due matches the account balance."}</span><button type="button" className="ag-il-act" onClick={()=>{setSeason("All seasons");clearBillDates();setTab("all");setEntryType("all");setLogicFilter("");setPage(1);setExpanded("");setQuery("");}}>View ledger <ChevronRight size={14}/></button></div>
            {sourceDebits.length>0&&<div className="ag-il-other-records"><span>Recorded Payment-Out <b>{money(sum(sourceDebits.filter(r=>r.sourceEventType==="Payment-Out"),r=>num(r.amount)))}</b></span><span>Sales recorded outside bill list <b>{money(sum(sourceDebits.filter(r=>r.sourceEventType==="Missing Sale"),r=>num(r.amount)))}</b></span><button className="ag-il-act" type="button" onClick={()=>{setSeason("All seasons");clearBillDates();setTab("all");setEntryType("source");setLogicFilter("");setPage(1);setExpanded("");setQuery("");}}>View other transactions <ChevronRight size={14}/></button><small>Recorded transaction totals, not amounts still due.</small></div>}
            {history&&<div className={`ag-il-reconcile-state ${detailsDifference?"ag-il-reconcile-review":"ag-il-reconcile-ok"}`}><span>{detailsDifference?"Balance check needs review":"Recorded ledger balance matches account"} <b>{money(Math.abs(opening))} difference</b></span>{detailsDifference&&<button className="ag-il-act" type="button" onClick={()=>openLedgerDetail("opening")}>View difference <ChevronRight size={14}/></button>}</div>}
            {sourceCredits&&sourceCredits.total>0&&<p className="ag-il-details-note"><b>Credit available, by firm:</b> {[...sourceCredits.availableByFirm].filter(([,v])=>v>0).map(([f,v])=>f+" "+money(v)).join(" · ")}. Kept separately from other firms’ dues.</p>}
          </article>
          <div className="ag-il-details-stack">
            <article>
              <h3><span><CalendarClock size={16}/> Bill ageing</span><small>Sale bills only</small></h3>
              <div className="ag-il-ageing-grid">{ageingKeys.map(([key,label])=><div key={key} className={`ag-il-age-band ag-il-age-${key}`}><small>{label}</small><FitAmount value={buckets.get(key)??0}/></div>)}</div>
              <p className="ag-il-details-note">Shows unpaid sale bills by recorded due date. If a due date is not recorded, the amount stays under “Due date not recorded”.</p>
              <h3><span>Other account information</span></h3>
              <dl className="ag-il-account-details">{accountDetails.map(({label,value,key})=><div key={label}><dt>{label}</dt><dd>{key?<button type="button" className="ag-il-detail-audit-link" onClick={()=>openLedgerDetail(key)} title={`View ${label.toLowerCase()} in ledger`}>{value} <ChevronRight size={12}/></button>:value}</dd></div>)}</dl>
            </article>
            <article>
              <h3><span><Sprout size={16}/> Season history</span><small>{seasons.length} periods</small></h3>
              <div className="ag-il-detail-scroll"><table className="ag-il-detail-table"><thead><tr><th>Season</th><th className="ag-r">Billed</th><th className="ag-r">Settled</th><th className="ag-r">Pending</th><th>Rate</th></tr></thead><tbody>{seasons.map(s=>{
                const aa=allocs.filter(a=>ledgerSeason(a.bill.date)===s),billed=aa.reduce((v,a)=>v+a.total,0),paid=aa.reduce((v,a)=>v+a.allocated,0),pending=aa.reduce((v,a)=>v+a.pending,0),rate=billed>0?Math.round(100*paid/billed):0;
                return <tr key={s}><td><button type="button" className="ag-il-season-link" onClick={()=>{setSeason(s);clearBillDates();setTab("all");setEntryType("all");setLogicFilter("");setExpanded("");setPage(1);}}>{s.replace("-","–")} <ChevronRight size={12}/></button></td><td className="ag-r">{money(billed)}</td><td className="ag-r ag-il-positive">{money(paid)}</td><td className="ag-r">{money(pending)}</td><td><span className="ag-il-rate-track"><i style={{width:`${Math.max(0,Math.min(100,rate))}%`}}/></span><small>{rate}%</small></td></tr>;
              })}</tbody></table></div>
            </article>
          </div>
          <div className="ag-il-details-stack">
            <article>
              <h3><span><MapPin size={16}/> Farmer details</span><button className="ag-il-act" onClick={onEdit}><Pencil size={13}/> Edit</button></h3>
              <dl className="ag-il-farmer-fields">{[["Name",displayPartyName(customer.name)],["Mobile",customer.phone],["Village",customer.village],["Mandal",customer.mandal],["District",customer.district],["State",customer.state],["Crops",customer.crops],["Paddy purchased (all seasons)",paddyTonnesLabel(purchasedPaddyKg)],["Land",customer.landAcres??customer.acres??customer.land],["GSTIN",customer.gstin],["Credit days",creditTermsKnown?customer.creditDays:"Not recorded"],["Credit limit",text(customer.creditLimit).trim()!==""?money(limit):"Not recorded"],["Aadhaar",maskAadhaar(customer.aadhaarLast4||customer.aadhaarNo||customer.aadhaar)||"Not added"]].map(([l,v])=><div key={String(l)}><dt>{String(l)}</dt><dd>{text(v)||"Not added"}</dd></div>)}</dl>
            </article>
            <article><h3><span><Package size={16}/> Purchases by Category</span><small>Billed item value</small></h3>
              {categoryTotal>0?<div className="ag-il-top-products ag-il-category-summary">{categoryPurchases.map(({category,value})=>{const Icon=category==="Fertilizer"?Sprout:category==="Pesticide"?ShieldCheck:category==="Seed"?Wheat:ReceiptText;return <button type="button" key={category} className={`ag-il-product-category ag-il-category-${category.toLowerCase()}`} aria-label={`View ${category==="Unclassified"?"unclassified":category} invoice items`} onClick={()=>setCategoryDetail(category)} disabled={value<=0}><span className="ag-il-product-rank"><Icon size={17}/></span><span className="ag-il-product-content"><span><b>{category==="Unclassified"?"Category not recorded":category}</b><strong>{money(value)}</strong></span><span className="ag-il-product-track"><i style={{width:`${value/categoryTotal*100}%`}}/></span></span><ChevronRight className="ag-il-category-link" size={15} aria-hidden="true"/></button>})}</div>:<p className="ag-il-details-note">No recorded item values are available.</p>}
              <p className="ag-il-details-note">Select a category to see its exact invoice items. Cancelled bills and unrecorded amounts are excluded.</p>
            </article>
          </div>
          {history&&<details className="ag-ci-unknown ag-il-payment-review"><summary>Payment records and balance check</summary>{history&&<div className={`ag-il-source-payments ${history.status==="loaded"?"ag-il-source-loaded":""}`}><span className="ag-il-source-pay-icon"><HandCoins size={19}/></span><span><b>{history.status==="loaded"?`${history.count} payments received · ${money(history.total)}`:"Payment history not loaded"}</b><small>{history.status==="loaded"?`All seasons · recorded payment history${history.issues.length?` · ${history.issues.length} excluded source rows`:""}. `:"Load or refresh the All Transactions workbook from Vyapar History to display genuine payment dates and amounts."}</small><small>{direct.loaded?`Payments recorded on bills (Cash / UPI): ${direct.count} bills · ${money(direct.total)} · ${Math.abs(opening)<0.005?"Amounts match":`Amount difference ${money(opening)}`}${direct.unverified>0?` · Credit details to verify ${money(direct.unverified)}`:""}`:"Direct bill payment source not loaded"}</small></span>{history.status==="loaded"?<button type="button" className="ag-il-source-payment-btn" onClick={()=>{setSeason("All seasons");clearBillDates();setTab("all");setEntryType("payment");setLogicFilter("");setPage(1);setExpanded("");setQuery("");}}>View all payments <ChevronRight size={14}/></button>:<button type="button" className="ag-il-source-payment-btn" onClick={()=>go("vyapar-archive")}>Load transactions <ChevronRight size={14}/></button>}</div>}</details>}
        </div>:<>
          <div className="ag-il-gridscroll" aria-label={tab==="bills"?"Farmer bills table":"Farmer ledger table"} tabIndex={0}>
            {tab==="all"?<table className="ag-il-grid" style={{minWidth:gridMinWidth,tableLayout:"fixed"}}>
              <colgroup><col style={{width:32}}/>{cols.map(key=><col key={key} style={{width:ledgerGridColumn(key,widths[key])}}/>)}<col style={{width:70}}/></colgroup>
              <thead><tr>
                <th className="ag-il-check"><input type="checkbox" aria-label="Select all" checked={pageRows.length>0&&pageRows.every(e=>checked.includes(e.id))} onChange={ev=>setChecked(ev.target.checked?[...new Set([...checked,...pageRows.map(e=>e.id)])]:checked.filter(id=>!pageRows.some(e=>e.id===id)))}/></th>
                {cols.map(key=>{const col=COLUMNS.find(c=>c.key===key)!;return <th key={key} data-col={key} className={col.right?"ag-r":""}
                  draggable onDragStart={ev=>ev.dataTransfer.setData("text/plain",key)} onDragOver={ev=>ev.preventDefault()}
                  onDrop={ev=>{ev.preventDefault();const from=ev.dataTransfer.getData("text/plain") as ColKey;if(!cols.includes(from)||from===key)return;const next=cols.filter(k=>k!==from);next.splice(next.indexOf(key),0,from);saveCols(next);}}>
                    <button type="button" className="ag-il-th" onClick={()=>changeSort(key)}>{col.label} {sortLabel(key)}</button>
                    <span className="ag-il-resize" aria-hidden="true" onPointerDown={ev=>{ev.preventDefault();ev.stopPropagation();const startX=ev.clientX,startW=ledgerGridColumn(key,widths[key]);const width=ev.currentTarget.parentElement?.getBoundingClientRect().width??startW;const ratio=width/startW||1;const move=(mv:PointerEvent)=>setWidths(w=>({...w,[key]:insideColumnWidth(key,startW+(mv.clientX-startX)/ratio)}));const up=()=>{window.removeEventListener("pointermove",move);window.removeEventListener("pointerup",up);window.removeEventListener("pointercancel",up);};window.addEventListener("pointermove",move);window.addEventListener("pointerup",up);window.addEventListener("pointercancel",up);}}/>
                  </th>;})}
                <th className="ag-il-actions-cell">Actions</th>
              </tr></thead>
              <tbody>
                <tr className="ag-il-opening"><td/><td colSpan={cols.length}><span className="ag-il-opening-strip"><span><b>{history?"Balance check / carry forward":"Opening / Carried forward"}</b><small>{history?(season==="All seasons"?"Difference to imported party balance":`Source account carry before ${season.replace("-","–")}`):season==="All seasons"?"When the account was added":`Balance before ${season.replace("-","–")}`}</small></span><b>{money(carried)}</b></span></td><td className="ag-il-actions-cell"/></tr>
                {pageRows.map(e=><Fragment key={e.id}>
                  <tr className={`ag-il-data-row ${e.cancelled?"ag-il-cancelled":""} ${expanded===e.id?"ag-il-row-open":""}`} onClick={()=>toggleDetails(e.id)}>
                    <td className="ag-il-check" onClick={ev=>ev.stopPropagation()}><input type="checkbox" aria-label={`Select ${e.title}`} checked={checked.includes(e.id)} onChange={ev=>setChecked(ev.target.checked?[...checked,e.id]:checked.filter(id=>id!==e.id))}/></td>
                    {cols.map(key=><td key={key} data-col={key} className={COLUMNS.find(c=>c.key===key)?.right?`ag-r ag-num ag-il-number-${key}`:""}>{cell(e,key)}</td>)}
                    <td className="ag-il-actions-cell" onClick={ev=>ev.stopPropagation()}><span className="ag-il-action-pair"><span className="ag-il-action-slot">{e.kind==="payment"&&e.row&&<button type="button" className="ag-il-bill-print ag-il-receipt-print-icon" title={isHistoricalPaymentIn(e.row)?"Print historical Payment-In record":"Print receipt"} aria-label={`Print ${isHistoricalPaymentIn(e.row)?"Payment-In record":"receipt"} ${text(e.row.no)}`} onClick={()=>printReceipt(e.row!)}><Printer size={15}/></button>}</span><RowMenu actions={entryActions(e)} label={`Actions for ${e.sub||e.title}`}/></span></td>
                  </tr>
                  {expanded===e.id&&<tr className="ag-il-expandrow"><td colSpan={cols.length+2}>{expandRow(e)??<p className="ag-il-expand-foot">{e.sub} · {e.status}</p>}</td></tr>}
                </Fragment>)}
                {pageRows.length===0&&logicFilter!=="opening"&&<tr><td colSpan={cols.length+2}><Empty title="No matching entries">Choose another entry type, season or search.</Empty></td></tr>}
              </tbody>
            </table>:<table className="ag-il-grid ag-il-bills-grid" style={{minWidth:930,tableLayout:"fixed"}}>
              <colgroup>{[33,125,95,115,112,100,100,100,101,64].map((w,i)=><col key={i} style={{width:w}}/>)}</colgroup>
              <thead><tr><th className="ag-il-check"><input type="checkbox" aria-label="Select all bills" checked={pageRows.length>0&&pageRows.every(e=>checked.includes(e.id))} onChange={ev=>setChecked(ev.target.checked?[...new Set([...checked,...pageRows.map(e=>e.id)])]:checked.filter(id=>!pageRows.some(e=>e.id===id)))}/></th>{([["entry","Invoice"],["date","Date"],["season","Season"],["item","Items"],["debit","Net billed"],["credit","Settled"],["balance","Due incl. interest"],["status","Status"]] as const).map(([key,label])=><th key={key} className={key==="debit"||key==="credit"||key==="balance"?"ag-r":""}><button type="button" className="ag-il-th" onClick={()=>changeSort(key)}>{label} {sortLabel(key)}</button></th>)}<th className="ag-il-actions-cell">Actions</th></tr></thead>
              <tbody>{pageRows.map(e=><Fragment key={e.id}>
                <tr className={`ag-il-data-row ${e.cancelled?"ag-il-cancelled":""} ${expanded===e.id?"ag-il-row-open":""}`} onClick={()=>toggleDetails(e.id)}>
                  <td className="ag-il-check" onClick={ev=>ev.stopPropagation()}><input type="checkbox" aria-label={`Select invoice ${text(e.row?.no)||e.id}`} checked={checked.includes(e.id)} onChange={ev=>setChecked(ev.target.checked?[...checked,e.id]:checked.filter(id=>id!==e.id))}/></td>
                  <td><span className="ag-il-invoice-id" title={text(e.row?.no)}>{text(e.row?.no)||"Not recorded"}</span>{e.row&&billInterestById.has(e.row.id)&&<small className="ag-il-bill-interest-chip">Interest {money(billInterestById.get(e.row.id)!.charged)}</small>}</td><td>{cell(e,"date")}</td><td>{cell(e,"season")}{ledgerCarriedBill(e,season,billInterestDue(e.row?.id??""))&&<small className="ag-lc-carried-tag">Carried due</small>}</td><td>{cell(e,"item")}</td>
                  <td className="ag-r ag-num">{e.row?<span className="ag-il-cell-money"><FitAmount as="span" value={ledgerBill(e.row).billed}/></span>:"—"}</td><td className="ag-r ag-num ag-lc-settled"><FitAmount as="span" value={e.row?ledgerBill(e.row).settled:0}/></td><td className="ag-r ag-num ag-il-number-balance"><span className="ag-il-cell-money"><FitAmount as="span" value={e.row?ledgerBill(e.row).due+billInterestDue(e.row.id):0}/></span>{e.row&&billInterestDue(e.row.id)>0&&<small className="ag-il-bill-interest-chip">Incl. {money(billInterestDue(e.row.id))} interest</small>}</td><td><span className={`ag-lc-billstate ag-lc-state-${e.row?ledgerBillState(e.row,billInterestDue(e.row.id)):"unpaid"}`}>{e.row?ledgerBill(e.row).due===0&&billInterestDue(e.row.id)>0?"Interest due":({closed:"Paid / closed",partial:"Partial",unpaid:"Unpaid",cancelled:"Cancelled"}[ledgerBillState(e.row,billInterestDue(e.row.id))]):"Unpaid"}</span>{(e.overdueDays??0)>0&&<small className="ag-lc-overdue">{e.overdueDays}d overdue</small>}</td>
                  <td className="ag-il-actions-cell" onClick={ev=>ev.stopPropagation()}>
                    <div className="ag-il-bill-actions">
                      {e.row&&e.row.sourceImport!==true&&<button type="button" className="ag-il-bill-print" aria-label={`Print invoice ${text(e.row.no)}`} title="Print bill" onClick={()=>printBill(e.row!)}><Printer size={15}/></button>}
                      <RowMenu actions={entryActions(e)} label={`Actions for invoice ${text(e.row?.no)||e.id}`}/>
                    </div>
                  </td>
                </tr>
                {expanded===e.id&&<tr className="ag-il-expandrow"><td colSpan={10}>{expandRow(e)}</td></tr>}
              </Fragment>)}{pageRows.length===0&&<tr><td colSpan={10}><Empty title="No matching bills">Choose another invoice date range, season or search.</Empty></td></tr>}</tbody>
            </table>}
          </div>
          <footer className="ag-il-gridfoot">
            <div className="ag-il-pageinfo">
              <span className="ag-il-pageshow"><small>Showing</small> <b>{sortedVisible.length===0?0:(safePage-1)*perPage+1}–{Math.min(sortedVisible.length,safePage*perPage)}</b> <small>of</small> <b>{sortedVisible.length.toLocaleString("en-IN")}</b> <small>{tab==="bills"?"bills":"entries"}</small></span>
              <span className="ag-lc-page-size"><MuseSelect label="Rows per page" value={String(perPage)} width={102} compact simple popupClassName="ag-lc-page-pop" options={[10,12,20,30,50].map(n=>({value:String(n),label:`${n} / page`}))} onChange={v=>{setPerPage(Number(v));setPage(1);setExpanded("");}}/></span>
              {checked.some(id=>visible.some(e=>e.id===id))&&<span className="ag-il-selected-count">{checked.filter(id=>visible.some(e=>e.id===id)).length} selected</span>}
            </div>
            <div className="ag-il-pagetotals" aria-label="Totals for the current page">{tab==="all"?<>
              <div className="ag-il-page-stat ag-il-page-credit"><span className="ag-il-page-stat-icon"><ArrowDownLeft size={15}/></span><div><small>Page Credit</small><b>{money(pageCredit)}</b></div></div>
              <div className="ag-il-page-stat ag-il-page-debit"><span className="ag-il-page-stat-icon"><ArrowUpRight size={15}/></span><div><small>Page Debit</small><b>{money(pageDebit)}</b></div></div>
              <div className="ag-il-page-stat ag-il-page-net"><span className="ag-il-page-stat-icon"><Scale size={15}/></span><div><small>Net due added</small><b>{money(pageDebit-pageCredit)}</b></div></div>
            </>:<>
              <div className="ag-il-page-stat ag-il-page-debit"><span className="ag-il-page-stat-icon"><ReceiptText size={15}/></span><div><small>Page Billed</small><b>{money(billPageTotals.billed)}</b></div></div>
              <div className="ag-il-page-stat ag-il-page-credit"><span className="ag-il-page-stat-icon"><Check size={15}/></span><div><small>Page Settled</small><b>{money(billPageTotals.paid)}</b></div></div>
              <div className="ag-il-page-stat ag-il-page-net"><span className="ag-il-page-stat-icon"><Scale size={15}/></span><div><small>Page Due</small><b>{money(billPageTotals.due)}</b></div></div>
            </>}</div>
            <nav className="ag-il-pager" aria-label="Ledger pagination">
              <button type="button" className="ag-il-page-arrow" aria-label="Previous page" disabled={safePage<=1} onClick={()=>{setPage(safePage-1);setExpanded("");}}><ChevronLeft size={16}/></button>
              {ledgerPageTokens(safePage,pageCount).map((p,i)=>p==="gap"?<span className="ag-il-page-gap" aria-hidden="true" key={`gap-${i}`}>…</span>:<button key={p} type="button" aria-label={`Page ${p} of ${pageCount}`} aria-current={p===safePage?"page":undefined} className={p===safePage?"ag-il-page-on":""} onClick={()=>{setPage(p);setExpanded("");}}>{p}</button>)}
              <button type="button" className="ag-il-page-arrow" aria-label="Next page" disabled={safePage>=pageCount} onClick={()=>{setPage(safePage+1);setExpanded("");}}><ChevronRight size={16}/></button>
            </nav>
          </footer>
        </>}
      </section>

      {categoryDetail&&<LedgerCategoryDetailModal category={categoryDetail} items={ledgerCategoryItems(invoices,products,categoryDetail)} onClose={()=>setCategoryDetail("")} onOpenInvoice={item=>{setCategoryDetail("");setSeason("All seasons");clearBillDates();setTab("all");setEntryType("bill");setLogicFilter("");setQuery(item.invoice);setExpanded(`bill-${item.billId}`);setPage(1);}}/>}
      {collectOpen && (
        <CollectModal {...props} customer={customer} balance={balance} invoice={collectInvoice} seasonSettlement={settlementMode} historicalPreview={customer.sourceImport===true?{bills:invoices,verified:history?.status==="loaded"&&Math.abs(opening)<0.005&&direct.loaded&&direct.unverified<=0.005}:undefined}
          onClose={() => {setCollectOpen(false);setSettlementMode(false);setCollectInvoice(undefined);}} />
      )}
      {printOpen && (
        <FarmerAllBillsDialog {...props} customer={customer} bills={[...allocs.map(a=>a.bill),...cancelled]} receipts={receipts}
          initialStatement={historicalStatement} onClose={() => {setPrintOpen(false);setHistoricalStatement(false);}} />
      )}

      {historicalAction&&<HistoricalLedgerActionModal api={api} sourceFirms={[...new Set(invoices.map(r=>text(r.sourceFirm)).filter(Boolean))].sort()} action={historicalAction} customer={customer} balance={balance} season={comparisonSeason} notify={notify} onClose={()=>setHistoricalAction("")}/>}
      <p className="ag-il-foot-note"><MapPin size={12} /> {text(customer.village) || "—"} · Last updated {date(today)} · Sample data on the public URL is browser-local and not synced.</p>
    </section>
  );
}

function BillInterestDialog({api,notify,customer,bills,receipts,settlements,season,onClose,onSettle,inline=false,draft,onDraft}:{api:ScreenProps["api"];notify:ScreenProps["notify"];customer:Row;bills:Row[];receipts:Row[];settlements:Row[];season:string;hasEarlier:boolean;inline?:boolean;draft:{scope:InterestBillScope;end:string;policy:InterestPolicy;selectedIds:string[];categoryTerms:CategoryInterestTerms};onDraft:(draft:{scope:InterestBillScope;end:string;policy:InterestPolicy;selectedIds:string[];categoryTerms:CategoryInterestTerms})=>void;onClose:()=>void;onSettle:(terms:{rate:number;start:string;period:"Monthly"|"Annual";scope:InterestBillScope;policy:InterestPolicy;selectedIds:string[];categoryTerms:CategoryInterestTerms})=>void}){
 const today=todayIso(),history=customer.sourceImport===true,firm=text(customer.firmId)||api.firmId||"main";
 const {scope,end,policy,selectedIds,categoryTerms}=draft;
 const setScope=(scope:InterestBillScope)=>onDraft({...draft,scope}),setEnd=(end:string)=>onDraft({...draft,end}),setPolicy=(policy:InterestPolicy)=>onDraft({...draft,policy}),setSelectedIds=(selectedIds:string[])=>onDraft({...draft,selectedIds}),setCategoryTerms=(categoryTerms:CategoryInterestTerms)=>onDraft({...draft,categoryTerms});
 const quote={rate:0,period:"Monthly" as const,start:"",end,scope,season,policy,selectedIds,categoryTerms};
 const result=pendingBillInterest(bills,receipts,settlements,quote,today,customer,(api.store.products??[]).filter(r=>(text(r.firmId)||"main")===firm));
 const content=<div className="ag-il-form ag-fl-collectform">
 <div className="ag-il-formgrid"><label><span>Bills to review</span><MuseSelect label="Interest bill scope" value={scope} options={[{value:"all",label:"All unpaid bills"},{value:"season",label:"Selected season"},{value:"carry",label:"Earlier seasons"}]} onChange={v=>setScope(v as InterestBillScope)}/></label><label><span>Calculate until</span><MuseDatePicker label="Interest calculation date" value={end} min={history?today:null} max={null} jumpMonths onChange={setEnd}/></label></div>
 {history&&<p className="ag-il-details-note">Interest estimate only. Nothing is posted.</p>}
 <CategoryInterestEditor policy={policy} terms={categoryTerms} selectedIds={selectedIds} result={result} end={end} onPolicy={setPolicy} onTerms={setCategoryTerms} onSelected={setSelectedIds} onSave={()=>{const defaults=Object.fromEntries(Object.entries(categoryTerms).map(([k,t])=>[k,{rate:t.rate,period:t.period,start:""}]));api.replace("interest-policies",[{id:"interest-policy-"+firm,firmId:firm,policy,categoryTerms:defaults}]);notify("Separate category defaults saved for this firm.");}}/>
 <p className="ag-il-details-note">Only unpaid principal earns interest. Verified repayments reduce principal; closed bills and previously charged interest are excluded.</p>
 <footer className="ag-il-formfoot"><button className="ag-btn" onClick={onClose}>{inline?"Back to bills":"Close"}</button>{!history&&<button className="ag-btn ag-il-newentry" disabled={!!result.problem||result.interest<=0||end!==today} onClick={()=>onSettle(quote)}>Review interest settlement</button>}</footer>{!history&&end!==today&&<small>Future or earlier dates are estimates only. Choose today to post at settlement.</small>}</div>;
 return inline?content:<Modal title="Interest on outstanding bills" onClose={onClose}>{content}</Modal>;
}

type HistoricalAction=HistoricalTrialKind|"whatsapp"|"call";
const trendLabel=(trend:number|null)=>trend===null?"No last-season data":trend===0?"→ 0.0% vs last season":`${trend>0?"↑ +":"↓ "}${trend.toFixed(1)}% vs last season`;
/** Archived records are source evidence. These screens let staff inspect the
 * contact or test the workflow without transmitting anything or changing balances. */

function LedgerCategoryDetailModal({category,items,onClose,onOpenInvoice}:{category:LedgerProductClass;items:LedgerCategoryItem[];onClose:()=>void;onOpenInvoice:(item:LedgerCategoryItem)=>void}){
 const [query,setQuery]=useState(""),[page,setPage]=useState(1);
 const visible=items.filter(item=>!query.trim()||`${item.product} ${item.invoice} ${item.batch} ${item.sourceCategory} ${item.sourceFirm} ${item.date}`.toLowerCase().includes(query.trim().toLowerCase()));
 const total=roundMoney(items.reduce((sum,item)=>sum+item.amount,0));
 const filteredTotal=roundMoney(visible.reduce((sum,item)=>sum+item.amount,0));
 const pages=Math.max(1,Math.ceil(visible.length/12)),safe=Math.min(page,pages),pageItems=visible.slice((safe-1)*12,safe*12);
 const label=category==="Unclassified"?"Category not recorded":category;
 const download=()=>{const rows=[["Invoice","Invoice date","Product","Batch","Quantity","Unit","Recorded category / description","Source firm","Amount"],...visible.map(item=>[item.invoice,item.date,item.product,item.batch,item.quantity??"",item.unit,item.sourceCategory,item.sourceFirm,item.amount])];const csv=rows.map(row=>row.map(insideLedgerCsvCell).join(",")).join("\r\n");const url=URL.createObjectURL(new Blob([csv],{type:"text/csv;charset=utf-8;"}));const a=document.createElement("a");a.href=url;a.download=`ledger-${category.toLowerCase()}-items.csv`;a.click();URL.revokeObjectURL(url);};
 return <Modal title={`${label} · invoice item list`} onClose={onClose}>
   <div className="ag-il-category-drill">
    <div className="ag-il-category-drill-summary"><div><small>Recorded item value · all seasons</small><b>{money(total)}</b></div><div><small>Invoice item rows</small><b>{items.length.toLocaleString("en-IN")}</b></div><div><small>Matching items</small><b>{visible.length.toLocaleString("en-IN")} · {money(filteredTotal)}</b></div></div>
    {category==="Unclassified"&&<p className="ag-il-category-drill-note"><CircleHelp size={16}/> These items lack a confirmed category or have conflicting category evidence. This is billed item value, not an additional pending balance. Recorded source labels are shown as-is.</p>}
    <div className="ag-il-category-drill-tools"><label><Search size={16}/><input aria-label="Search category invoice items" placeholder="Search invoice, product, category or batch" value={query} onChange={e=>{setQuery(e.target.value);setPage(1);}}/></label><button type="button" className="ag-btn ag-btn-soft" disabled={!visible.length} onClick={download}><Download size={15}/> Download list</button></div>
    <div className="ag-il-category-drill-scroll"><table><thead><tr><th>Invoice / Date</th><th>Product / Batch</th><th>Recorded category</th><th className="ag-r">Qty / Unit</th><th className="ag-r">Item value</th></tr></thead><tbody>{pageItems.map(item=><tr key={item.id}><td>{item.invoice?<button type="button" className="ag-il-category-drill-invoice" onClick={()=>onOpenInvoice(item)}>{item.invoice} <ChevronRight size={12}/></button>:<b>No number</b>}<small>{item.date?date(item.date):"Date not recorded"}{item.sourceFirm?` · ${item.sourceFirm}`:""}</small></td><td><b>{item.product||"Product not recorded"}</b><small>{item.batch||"Batch not recorded"}</small></td><td>{item.sourceCategory||"Not recorded"}</td><td className="ag-r">{item.quantity===null?"—":item.quantity}{item.unit?` ${item.unit}`:""}</td><td className="ag-r"><strong>{money(item.amount)}</strong></td></tr>)}{!pageItems.length&&<tr><td colSpan={5}>No matching invoice items.</td></tr>}</tbody></table></div>
    <div className="ag-il-category-drill-footer"><span>Showing {visible.length?(safe-1)*12+1:0}–{Math.min(visible.length,safe*12)} of {visible.length} items</span><div><button type="button" aria-label="Previous item page" disabled={safe<=1} onClick={()=>setPage(safe-1)}><ChevronLeft size={16}/></button><b>{safe} / {pages}</b><button type="button" aria-label="Next item page" disabled={safe>=pages} onClick={()=>setPage(safe+1)}><ChevronRight size={16}/></button></div></div>
   </div>
 </Modal>;
}
function HistoricalLedgerActionModal({api,sourceFirms,action,customer,balance,season,notify,onClose}:{api:ScreenProps["api"];sourceFirms:string[];action:HistoricalAction;customer:Row;balance:number;season:string;notify:(message:string)=>void;onClose:()=>void}){
  const [amount,setAmount]=useState(action==="collect"?String(Math.max(0,balance)||""):"");
  const [interest,setInterest]=useState("0"),[discount,setDiscount]=useState("0");
  const [loanRate,setLoanRate]=useState(""),[loanPeriod,setLoanPeriod]=useState("Monthly"),[loanReturn,setLoanReturn]=useState("");
  const [mode,setMode]=useState("Cash"),[when,setWhen]=useState(todayIso()),[reference,setReference]=useState(""),[notes,setNotes]=useState("");
  const [result,setResult]=useState(false);
  const [sourceFirm,setSourceFirm]=useState(sourceFirms.length===1?sourceFirms[0]:""),[pending,setPending]=useState("");const loanLock=useRef(false);
  const name=text(customer.name),number=text(customer.phone).trim(),digits=number.replace(/\D/g,"");
  const phoneValid=/^(?:91)?[6-9]\d{9}$/.test(digits);
  const remote=action==="whatsapp"||action==="call";
  const title=({collect:"Collect payment",lend:"Lend cash",settle:"Settle season",whatsapp:"WhatsApp",call:"Call"} as const)[action];
  const message=`Balance preview. Namaste ${displayPartyName(name)}, the recorded balance is ${money(Math.max(0,balance))}. Please verify your current statement before making a payment.`;
  const trial=remote?{valid:false,after:balance}:historicalTrial(action, balance,Number(amount||0),Number(interest||0),Number(discount||0));
  const loanEstimate=action==="lend"?cashLentInterestEstimate({amount,interestRate:loanRate,interestPeriod:loanPeriod,date:when,returnBy:loanReturn}):null;
  const loanInput:Row={id:"loan-preview",customer:customer.name,firmId:text(customer.firmId)||"main",historicalCustomerId:customer.id,historicalTest:true,sourceFirm,date:when,amount:Number(amount),interestRate:Number(loanRate||0),interestPeriod:loanPeriod,returnBy:loanReturn,mode,reference,reason:notes};
  const loanProblem=action==="lend"?historicalLoanProblem(api.store,loanInput):"";
  useEffect(()=>{if(!pending)return;const loan=(api.store["cash-advances"]??[]).find(r=>r.id===pending);setPending("");loanLock.current=false;if(loan){notify("Cash lent "+text(loan.no)+" saved · "+money(loan.amount));onClose();}else notify("Cash lent was not saved. Recheck the details.");},[pending,api.store]);
  const valid=!loanProblem&&!pending&&trial.valid&&isValidLedgerDate(when)&&when<=todayIso()&&(action!=="lend"||(!loanRate||Number(loanRate)>=0&&Number(loanRate)<=100)&&(!loanReturn||isValidLedgerDate(loanReturn)&&loanReturn>=when));
  const copy=async(value:string)=>{try{await navigator.clipboard.writeText(value);notify("Copied to clipboard");}catch{notify("Clipboard unavailable. Select and copy the displayed text.");}};
  const label=(v:number)=>`${money(Math.abs(v))} ${v<0?"Cr":"Dr"}`;
  const moneyField=(label:string,value:string,set:(v:string)=>void)=><label><span>{label}</span><input inputMode="decimal" value={value} onChange={e=>{set(e.target.value.replace(/[^0-9.]/g,""));setResult(false);}}/></label>;
  return <Modal title={`${title} — ${displayPartyName(name)}`} onClose={onClose}>
    <div className="ag-il-form ag-fl-collectform ag-il-history-form">
      <div className="ag-il-history-banner"><b>{action==="lend"?"CASH LENT":"PREVIEW"}</b><p>{action==="lend"?"Loan entries update the ledger and cashbook only.":remote?"Contact details can be copied. Sending and calling are unavailable.":"Preview only. No transaction will be saved."}</p></div>
      <div className="ag-fl-receipt-kpis"><span><small>Farmer</small><b>{displayPartyName(name)}</b></span><span><small>Account balance</small><b>{label(balance)}</b></span></div>
      {remote?<><label><span>Recorded mobile number</span><input value={number||"Not recorded"} readOnly/></label>{action==="whatsapp"&&<label><span>Message preview</span><textarea rows={5} value={message} readOnly/></label>}
      {!phoneValid&&<p className="ag-il-details-note">No valid Indian mobile number was recorded. Edit the farmer's contact details to correct it.</p>}
      <footer className="ag-il-formfoot"><button type="button" className="ag-btn" onClick={onClose}>Close</button><button type="button" className="ag-btn ag-il-newentry" disabled={!phoneValid} onClick={()=>copy(action==="whatsapp"?message:number)}><Copy size={15}/> {action==="whatsapp"?"Copy message":"Copy number"}</button></footer></>:<>
        {action==="settle"&&<label><span>Season</span><input readOnly value={season}/></label>}
        {moneyField(action==="collect"?"Amount received (₹) *":action==="lend"?"Cash to lend (₹) *":"Payment in settlement (₹)",amount,setAmount)}
        {action==="lend"&&<><label><span>Firm giving money *</span><MuseSelect label="Firm giving money" value={sourceFirm} options={["",...sourceFirms]} onChange={setSourceFirm}/></label><div className="ag-il-formgrid"><label><span>Agreed rate (%) · optional</span><input inputMode="decimal" value={loanRate} onChange={e=>{setLoanRate(e.target.value);setResult(false);}}/></label><label><span>Rate period</span><MuseSelect label="Interest rate period" value={loanPeriod} options={["Monthly","Annual"]} onChange={value=>{setLoanPeriod(value);setResult(false);}}/></label></div><label><span>Return by (optional)</span><MuseDatePicker label="Return by" value={loanReturn} max={null} min={when} allowClear onChange={value=>{setLoanReturn(value);setResult(false);}}/></label><p className="ag-il-details-note">Principal only · no products, sales or GST.{loanEstimate&&Number(loanRate)>0?` Illustrative simple interest without repayments: ${money(loanEstimate.interest)}.`:""} Actual interest not posted.</p></>}
        {action==="settle"&&<div className="ag-il-formgrid">{moneyField("Interest (₹)",interest,setInterest)}{moneyField("Discount / write-off (₹)",discount,setDiscount)}</div>}
        <div className="ag-il-formgrid"><label><span>Transaction date *</span><MuseDatePicker label="Transaction date" value={when} onChange={value=>{setWhen(value);setResult(false);}}/></label><label><span>Payment mode *</span><MuseSelect label="Payment mode" value={mode} options={["Cash","UPI","Card","Bank transfer","Cheque"]} onChange={value=>{setMode(value);setResult(false);}}/></label></div>
        <label><span>Reference / transaction ID</span><input value={reference} onChange={e=>setReference(e.target.value)}/></label><label><span>{action==="lend"?"Purpose / reason":"Notes"}</span><input value={notes} onChange={e=>setNotes(e.target.value)}/></label>
        <div className="ag-il-preview"><b>{action==="lend"?"Account balance after loan":"Simulated account impact"}</b><ul><li><span>Before</span><b>{label(balance)}</b></li><li><span>After {title.toLowerCase()}</span><b>{trial.valid?label(trial.after):"Enter valid amounts"}</b></li></ul><p className="ag-il-details-note">No bill-wise allocation is inferred from historical records.</p></div>
        {loanProblem&&action==="lend"&&amount&&<p role="alert">{loanProblem}</p>}{result&&<div className="ag-il-history-result" role="status"><Check size={16}/> Preview balance: {label(trial.after)}. Original balance is unchanged.</div>}
        <footer className="ag-il-formfoot"><button type="button" className="ag-btn" onClick={onClose}>Close</button><button type="button" className="ag-btn ag-il-newentry" disabled={!valid} onClick={()=>{if(action==="lend"){if(loanLock.current)return;loanLock.current=true;const id=uid();setPending(id);api.create("cash-advances",{...loanInput,id});}else {setResult(true);notify("Preview completed. No transaction saved.");}}}><Check size={15}/> {action==="lend"?"Save cash lent":"Preview"}</button></footer>
      </>}
    </div>
  </Modal>;
}

function PaymentInFrame({title,onClose,children,headerActions}:ComponentProps<typeof Modal>){
 return <section className="ag-pi-collection"><header className="ag-pi-entry-head"><button type="button" className="ag-btn ag-btn-cancel" onClick={onClose}><ArrowLeft size={16}/> Payment In</button><div className="ag-pi-entry-heading"><h1>{title}</h1><small>Review dues and payment details</small></div><div className="ag-pi-steps ag-pi-compact-steps" aria-label="Payment steps"><span><Check size={14}/> 1 · Farmer</span><b>2 · Payment</b><span>3 · Confirm</span></div></header><div className="ag-pi-entry-body">{children}</div><footer className="ag-pi-entry-footer">{headerActions}</footer></section>;
}
export function CollectModal(props: ScreenProps & { customer: Row; balance: number; invoice?:Row; historicalPreview?:{bills:Row[];verified:boolean}; onClose: () => void; cropPurchase?:boolean;initialCropIntakeId?:string;seasonSettlement?:boolean;paymentEntry?:boolean }) {
  const { api, notify, customer, balance, onClose, invoice:initialInvoice } = props;
  const historical=customer.sourceImport===true;
  const seasonClose=historical&&props.seasonSettlement===true;
  // Preserve the clicked invoice until the cashier explicitly chooses another scope.
  const [lockedInvoice,setLockedInvoice]=useState<Row|undefined>(historical?initialInvoice:undefined);
  const selectedInvoice=historical?lockedInvoice:initialInvoice;
  const invoice=selectedInvoice?(api.store["sales-invoices"]??[]).find(r=>r.id===selectedInvoice.id)??selectedInvoice:undefined;
  const [seasonDiscount,setSeasonDiscount]=useState("0"),[promiseDate,setPromiseDate]=useState(""),[writeOff,setWriteOff]=useState(false);
  const firm=text(customer.firmId)||api.firmId||"main";
  const eligibleSettlements=useMemo(()=>historical?(api.store.settlements??[]).filter(r=>r.historicalTest===true&&r.historicalCustomerId===customer.id):api.store.settlements??[],[historical,api.store.settlements,customer.id]);
  const eligibleReceipts=useMemo(()=>historical?(api.store.receipts??[]).filter(r=>r.historicalTest===true&&r.historicalCustomerId===customer.id):api.store.receipts??[],[historical,api.store.receipts,customer.id]);
  const interestCharges=useMemo(()=>openInterestCharges(eligibleSettlements,eligibleReceipts,customer.name,firm),[eligibleSettlements,eligibleReceipts,customer.name,firm]);
  const recordedInterest=useMemo(()=>interestDueByInvoice(interestCharges),[interestCharges]);
  const totalRecordedInterest=roundMoney(interestCharges.reduce((n,c)=>n+c.due,0));
  const grossBalance=useMemo(()=>historical?historicalGrossCollectableBalance(api.store,customer):balance,[historical,api.store,customer,balance]);
  const separateCredits=useMemo(()=>historical?historicalSourceCredits(api.store,customer):null,[historical,api.store,customer]);
  const targetDue=invoice?roundMoney(dueOf(invoice)+(recordedInterest.get(invoice.id)??0)):Math.max(0,grossBalance);
  const sourceOut=useMemo(()=>historical?sourcePaymentOutLoans(api.store,customer):null,[historical,api.store,customer]);
  const hasOpenLoan=useMemo(()=>!invoice&&[...(api.store["cash-advances"]??[]),...(sourceOut?.loans??[])].some(r=>r.customer===customer.name&&(text(r.firmId)||"main")===firm&&(historical?historicalLoanMatches(r,customer):r.sourceImport!==true&&r.historicalTest!==true)&&r.status!=="Cancelled"&&r.status!=="Reversed"&&loanState(api.store,r).due>0),[invoice,api.store,customer,firm,historical,sourceOut]);
  const initialBillTarget=useMemo(()=>hasOpenLoan?Math.max(0,Math.min(grossBalance,roundMoney((api.store["sales-invoices"]??[]).filter(b=>b.customer===customer.name&&(text(b.firmId)||"main")===firm&&(b.sourceImport===true)===historical&&b.status!=="Cancelled"&&b.status!=="Reversed").reduce((n,b)=>n+dueOf(b)+(recordedInterest.get(b.id)??0),0)))):targetDue,[hasOpenLoan,grossBalance,api.store["sales-invoices"],customer.name,firm,historical,recordedInterest,targetDue]);
  const no=useMemo(()=>receiptNumber(api.store,firm),[api.store,firm]);
  const [amount,setAmount]=useState(String(initialBillTarget||""));
  const [mode,setMode]=useState(props.cropPurchase||props.initialCropIntakeId?CROP_MODE:"Cash");
  const [cropVoucherId,setCropVoucherId]=useState(props.initialCropIntakeId||"");
  const [cropAmount,setCropAmount]=useState("");
  const [receiptDate,setReceiptDate]=useState(todayIso());
  const [note,setNote]=useState("");
  const [reference,setReference]=useState("");
  const [repeatConfirmedKey,setRepeatConfirmedKey]=useState("");
  const [attachments,setAttachments]=useState<ReceiptAttachment[]>([]);
  const [ackMethod,setAckMethod]=useState<ReceiptAckMethod>("none");
  const [ackDraft,setAckDraft]=useState<ReceiptAckDraft|null>(null);
  const [uploading,setUploading]=useState(false);
  const [saved,setSaved]=useState(false);
  const saveLock=useRef(false);
  const [allowAdvance,setAllowAdvance]=useState(false);
  
  const [billScope,setBillScope]=useState<CollectionScope>("all");
  const [showLoanCards,setShowLoanCards]=useState(hasOpenLoan&&initialBillTarget<=0);
  const [loanPick,setLoanPick]=useState("");
  const [inlineLoanQuote,setInlineLoanQuote]=useState<InlineLoanPreview|null>(null);
  const loanSaveRef=useRef<((whatsapp:boolean)=>void)|null>(null);
  const [loanReady,setLoanReady]=useState(false),[loanPending,setLoanPending]=useState(false);
  const [scopeActive,setScopeActive]=useState(!!lockedInvoice||seasonClose||hasOpenLoan&&initialBillTarget>0);
  const [sourceFirm,setSourceFirm]=useState(lockedInvoice?text(lockedInvoice.sourceFirm):historical&&props.initialCropIntakeId?text((api.store["crop-intakes"]??[]).find(r=>r.id===props.initialCropIntakeId)?.sourceFirm):"");
  const [billStatus,setBillStatus]=useState<CollectionStatusFilter>("outstanding");
  const paymentHistoryMode=["allpayments","payments","paymentout"].includes(billStatus);
  const [lastBillStatus,setLastBillStatus]=useState<CollectionStatusFilter>("outstanding");
  const [paymentQuery,setPaymentQuery]=useState("");
  const [paymentSourceFirm,setPaymentSourceFirm]=useState("");
  const activeBillStatus=paymentHistoryMode?lastBillStatus:billStatus;
  const [billQuery,setBillQuery]=useState("");
  const [billCategory,setBillCategory]=useState<CollectionCategoryFilter>("all");
  const [billSort,setBillSort]=useState<CollectionSort>({key:"date",direction:"asc"});
  const [expandedItems,setExpandedItems]=useState<string>("");
  const [expandedInterestEditor,setExpandedInterestEditor]=useState<string>("");
  const [rowInterestDraft,setRowInterestDraft]=useState<CollectionInterestInput>({mode:"monthly",value:"2"});
  const [interestDraft,setInterestDraft]=useState(()=>({scope:"all" as InterestBillScope,end:historical?addDays(todayIso(),30):todayIso(),policy:firmInterestPolicy(api.store,firm),selectedIds:[] as string[],categoryTerms:firmCategoryTerms(api.store,firm,historical?todayIso():"")}));
  const [gridInterest,setGridInterest]=useState<Record<string,CollectionInterestInput>>({});
  const [bulkPickedIds,setBulkPickedIds]=useState<string[]>([]);
  const [bulkTerms,setBulkTerms]=useState<CollectionInterestInput>({mode:"monthly",value:"2"});
  const [bulkOpen,setBulkOpen]=useState(false);
  const [otherInterestIds,setOtherInterestIds]=useState<string[]>([]);
  const [interestPanel,setInterestPanel]=useState(false);
  
  const [pending,setPending]=useState<{id:string;amount:number;after:number;whatsapp:boolean;print?:boolean}|null>(null);
  const [shareSummary,setShareSummary]=useState({amount:0,after:0,id:""});
  const paddyMode=mode===PADDY_MODE||mode===CROP_MODE;
  const interestDate=receiptDate;
  const scopeInterest=useMemo(()=>historical?interestDueByInvoice(interestCharges.filter(c=>c.date<=receiptDate)):recordedInterest,[historical,interestCharges,receiptDate,recordedInterest]);
  const availablePurchases=useMemo(()=>availableCropIntakes(api.store,customer,firm,receiptDate).filter(r=>!historical||!sourceFirm||r.sourceFirm===sourceFirm),[api.store,customer,firm,receiptDate,historical,sourceFirm]);
  const chosenCrop=cropVoucherId?availablePurchases.find(v=>v.id===cropVoucherId):availablePurchases[0];
  const originalCrop=chosenCrop?cropIntakeOf(chosenCrop):undefined;
  const cropSource=historical&&paddyMode?text(chosenCrop?.sourceFirm):sourceFirm;
  const collectionPaddyKg=useMemo(()=>paddyKgByFarmer(paddyPurchaseEvents(api.store,{workspace:api.workspaceMode??(api.bulkTest?"old":"new"),bulkTest:api.bulkTest,firmId:firm,...(historical&&cropSource?{sourceFirm:cropSource}:{})}).filter(e=>e.date<=receiptDate)).get(customer.id)??0,[api.store,api.bulkTest,api.workspaceMode,firm,historical,cropSource,receiptDate,customer.id]);
  const available=useMemo(()=>chosenCrop?cropIntakeBalance(api.store,chosenCrop).available:0,[api.store,chosenCrop]);
  const accountBills=useMemo(()=>(api.store["sales-invoices"]??[]).filter(r=>r.customer===customer.name&&(text(r.firmId)||"main")===firm&&(r.sourceImport===true)===historical),[api.store["sales-invoices"],customer.name,firm,historical]);
  const bills=useMemo(()=>lockedInvoice?accountBills.filter(r=>r.id===lockedInvoice.id):accountBills,[accountBills,lockedInvoice]);
  const historicalBillDue=useMemo(()=>roundMoney(bills.reduce((n,r)=>n+ledgerBill(r).due,0)),[bills]);
  const recordedAccountKpi=useMemo(()=>collectionRecordedAccountSummary(balance,roundMoney(accountBills.reduce((n,r)=>n+ledgerBill(r).due,0)),totalRecordedInterest),[balance,accountBills,totalRecordedInterest]);
  const signedKpi=(value:number)=>money(Math.abs(value))+(value<0?" Cr":"");
  const accountAllocatableBills=useMemo(()=>historical?accountBills.filter(r=>isValidLedgerDate(r.date)&&typeof r.sourceDue==="number"&&Number.isFinite(r.sourceDue)&&r.sourceDue>=0&&Math.abs(dueOf(r)-ledgerBill(r).due)<0.005):accountBills,[historical,accountBills]);
  const allocatableBills=useMemo(()=>lockedInvoice?accountAllocatableBills.filter(r=>r.id===lockedInvoice.id):accountAllocatableBills,[lockedInvoice,accountAllocatableBills]);
  const canPreviewBills=true;
  const historicalVariance=useMemo(()=>historical&&!lockedInvoice?roundMoney(grossBalance-historicalBillDue-totalRecordedInterest-historicalLoanStates(api.store,customer).reduce((n,s)=>n+s.due,0)):0,[historical,lockedInvoice,grossBalance,historicalBillDue,totalRecordedInterest,api.store,customer]);
  const currentSeason=presentSeason();
  const sourceFirms=useMemo(()=>historical?[...new Set([...accountBills.map(b=>text(b.sourceFirm)),...collectionPaymentInRows(api.store.receipts??[],customer,"all",currentSeason,"","","all","payments").map(r=>text(r.historicalSourceFirm||r.sourceFirm)),...sourceAccountDebits(api.store,customer).map(r=>text(r.sourceFirm)),...(api.store["cash-advances"]??[]).filter(r=>historicalLoanMatches(r,customer)).map(r=>text(r.sourceFirm))].filter(Boolean))].sort():[],[historical,accountBills,currentSeason,api.store,customer]);
  const scopeSelection=useMemo(()=>collectionScopeSelection(allocatableBills,billScope,currentSeason,cropSource,grossBalance,receiptDate,scopeInterest),[allocatableBills,billScope,currentSeason,cropSource,grossBalance,receiptDate,scopeInterest]);
  const scopeFields=scopeActive||seasonClose||historical&&paddyMode?{scopedBillIds:scopeSelection.ids}:paddyMode&&invoice?{scopedBillIds:[invoice.id]}:{};
  const principalLimit=scopeActive||historical&&paddyMode?scopeSelection.collectable:targetDue;
  const firmProducts=useMemo(()=>(api.store.products??[]).filter(r=>(text(r.firmId)||"main")===firm),[api.store.products,firm]);
  const billById=useMemo(()=>new Map(accountBills.map(r=>[r.id,r])),[accountBills]);
  const baseRows=useMemo(()=>collectionWorkspaceRows(bills,receiptAllocationPreview(bills,balance,0),canPreviewBills,currentSeason,firmProducts),[bills,balance,canPreviewBills,currentSeason,firmProducts]);
  const canQuote=(r:CollectionBillRow)=>(!lockedInvoice||r.id===lockedInvoice.id)&&r.date<=interestDate&&collectionGridInterestAllowed(r,billById.get(r.id),historical);
  const selectedForQuote=(r:CollectionBillRow)=>canQuote(r)&&(r.category==="Mixed"||r.category==="Unclassified"?otherInterestIds.includes(r.id):collectionInterestSelected(r,interestDraft.policy,interestDraft.selectedIds));
  const interestInput=(row:CollectionBillRow):CollectionInterestInput=>gridInterest[row.id]??{mode:row.category==="Mixed"||row.category==="Unclassified"?"monthly":interestDraft.categoryTerms[row.category].period==="Annual"?"annual":"monthly",value:row.category==="Mixed"||row.category==="Unclassified"?"":interestDraft.categoryTerms[row.category].rate};
  const gridInterestQuotes=new Map(baseRows.filter(selectedForQuote).map(r=>[r.id,collectionGridInterestQuote(r,interestInput(r),interestDate,billById.get(r.id),customer,api.store.receipts??[],api.store.settlements??[],firmProducts)]));
  const includedIds=new Set(scopeSelection.ids);
  // Only explicitly applied terms are included in collection, not default or staged quotes.
  const interestRows=baseRows.filter(r=>includedIds.has(r.id)&&selectedForQuote(r)&&!!gridInterest[r.id]&&(!invoice||scopeActive||invoice.id===r.id));
  const interestEntries:CollectionInterestAssessmentInput[]=interestRows.flatMap(r=>{
    const quote=gridInterestQuotes.get(r.id);return quote?.amount!=null&&quote.amount>0?[{invoiceId:r.id,...interestInput(r),due:r.due,amount:quote.amount,acceptCurrentDueEstimate:quote.label==="Current due estimate"||quote.label==="Manual whole-bill estimate"}]:[];
  });
  const addedInterest=roundMoney(interestEntries.reduce((n,r)=>n+r.amount,0));
  const unverifiedInterest=interestEntries.some(e=>e.mode!=="fixed"&&gridInterestQuotes.get(e.invoiceId)?.label!=="Verified principal history");
  const collectionLimit=roundMoney(principalLimit+addedInterest);
  const effectiveBalance=roundMoney(balance+addedInterest);
  const priorFull=useRef(principalLimit);
  useEffect(()=>{
    const previous=priorFull.current;priorFull.current=collectionLimit;
    if(previous!==collectionLimit&&!paddyMode)setAmount(v=>Number(v)===previous||Number(v)===principalLimit||v===""&&principalLimit===0?String(collectionLimit||""):v);
  },[collectionLimit,paddyMode,principalLimit]);
  const selectScope=(scope:CollectionScope,source=sourceFirm,when=receiptDate,releaseTarget=false)=>{
    setShowLoanCards(false);setLoanPick("");setInlineLoanQuote(null);
    if(releaseTarget&&lockedInvoice){setLockedInvoice(undefined);setAckDraft(null);}
    const selected=collectionScopeSelection(releaseTarget?accountAllocatableBills:allocatableBills,scope,currentSeason,source,grossBalance,when,scopeInterest);
    setBulkOpen(false);setExpandedInterestEditor("");setExpandedItems("");setBillScope(scope);setSourceFirm(source);setScopeActive(true);setAmount(String(selected.collectable||""));setCropAmount("");setAllowAdvance(false);
  };
  const selectWholeAccount=()=>{if(lockedInvoice)return;if(seasonClose){notify("Select a bill period for season settlement.");return;}setBulkOpen(false);setExpandedInterestEditor("");setExpandedItems("");setScopeActive(false);setBillScope("all");setSourceFirm("");setAmount(String((hasOpenLoan?initialBillTarget:targetDue)||""));setCropAmount("");setAllowAdvance(false);};
  const grossEffectiveBalance=roundMoney(grossBalance+addedInterest);
  const maxCrop=Math.max(0,Math.min(grossEffectiveBalance,available,scopeActive||invoice||historical&&paddyMode?collectionLimit:hasOpenLoan?initialBillTarget+addedInterest:Infinity));
  const value=paddyMode?(cropAmount===""?maxCrop:Number(cropAmount)):Number(amount);
  const paddyPlan=paddyMode&&chosenCrop&&value>0?cropReceiptSnapshot(chosenCrop,value,grossEffectiveBalance):null;
  const amountValid=Number.isFinite(value)&&value>0&&Math.abs(value*100-Math.round(value*100))<0.00001&&receiptDate<=todayIso()&&isValidLedgerDate(receiptDate)&&(!paddyMode||!!chosenCrop&&value<=maxCrop+.005)&&(!scopeActive||canPreviewBills&&scopeSelection.ids.length>0&&value<=collectionLimit+.005)&&(!addedInterest||value<=collectionLimit+.005);
  const cropFields=(id:string)=>paddyMode&&chosenCrop?{cropIntakeId:chosenCrop.id,paddySettlement:paddyPlan,reference:text(chosenCrop.no)+"/"+id}:{};
  const projected=amountValid&&!loanPick&&!paymentHistoryMode?value:0;
  const tenderRows=useMemo(()=>allocatableBills.filter(b=>historical&&paddyMode?scopeSelection.ids.includes(b.id):!scopeActive&&!invoice||scopeActive&&scopeSelection.ids.includes(b.id)||!scopeActive&&invoice?.id===b.id).filter(b=>text(b.date)<=receiptDate),[allocatableBills,historical,paddyMode,scopeSelection.ids,scopeActive,invoice,receiptDate]);
  const selectedIds=useMemo(()=>scopeActive||historical&&paddyMode?scopeSelection.ids:invoice?[invoice.id]:undefined,[scopeActive,historical,paddyMode,scopeSelection.ids,invoice]);
  const previewAssessment:Row={id:"collection-preview-interest",firmId:firm,customer:customer.name,date:receiptDate,interestBillBreakdown:interestEntries.map(e=>({id:e.invoiceId,no:text(billById.get(e.invoiceId)?.no),interest:e.amount}))};
  const previewCharges=openInterestCharges([...eligibleSettlements,previewAssessment],eligibleReceipts,customer.name,firm).filter(c=>(!historical||c.date<=receiptDate)&&(!selectedIds||selectedIds.includes(c.invoiceId))&&tenderRows.some(b=>b.id===c.invoiceId));
  const tender=interestFirstPlan(previewCharges,projected,bills);
  const principalPaid=tender?.principalTender??projected;
  const newInterestPaid=roundMoney((tender?.links??[]).filter(a=>a.settlementId===previewAssessment.id).reduce((n,a)=>n+a.amount,0));
  const cropValidationStore=paddyMode&&addedInterest>0?{...api.store,customers:(api.store.customers??[]).map(c=>c.id===customer.id?{...c,balance:effectiveBalance}:c),settlements:[previewAssessment,...(api.store.settlements??[])]}:api.store;
  const receiptCheck=amountValid&&!historical?receiptPostingProblem(cropValidationStore,{id:"preview",customer:customer.name,firmId:firm,amount:paddyMode?projected:projected-newInterestPaid,date:receiptDate,mode,reference,againstInvoice:paddyMode||scopeActive?undefined:invoice?.no,againstInvoiceId:paddyMode||scopeActive?undefined:invoice?.id,excessOnAccount:!scopeActive,...scopeFields,...cropFields("preview")},newInterestPaid>0):"";
  const repeatKey=JSON.stringify([customer.id,firm,receiptDate,mode,reference,value,sourceFirm,scopeFields]);
  const historicalFields={historicalTest:true,historicalRepeatConfirmed:repeatConfirmedKey===repeatKey,historicalCustomerId:customer.id,historicalSourceFirm:cropSource,historicalAllowAdvance:!paddyMode&&!seasonClose&&allowAdvance,sourceImport:false,...(seasonClose?{seasonClose:{label:collectionPeriodLabel(billScope)+" · "+collectionPeriodDescription(billScope,currentSeason),promiseDate,discount:Number(seasonDiscount||0),writeOff}}:{}),...(addedInterest?{collectionInterestEntries:interestEntries}:{})};
  const historicalRequest={id:"historical-preview",no,firmId:firm,date:receiptDate,customer:customer.name,amount:value,mode,reference,notes:note,againstInvoice:paddyMode||scopeActive?"":invoice?.no||"",againstInvoiceId:paddyMode||scopeActive?"":invoice?.id||"",...scopeFields,...cropFields("historical-preview"),...historicalFields};
  const repeatWarning=!paddyMode&&(historical?historicalPossibleRepeat(api.store,historicalRequest):receiptPossibleRepeat(api.store,{id:"payment-preview",firmId:firm,customer:customer.name,customerId:customer.id,date:receiptDate,mode,reference,amount:value}));
  // Display-only filters do not change the complete posting request. Cache the preview,
  // not the save validation, so searching or opening item rows avoids repeated full-account scans.
  const historicalRequestKey=JSON.stringify(historicalRequest),postingToday=todayIso();
  const seasonQuote=useMemo(()=>seasonClose&&amountValid?historicalSeasonPlan(api.store,historicalRequest):null,[api.store,historicalRequestKey,seasonClose,amountValid,postingToday]);
  const historicalPlan=useMemo(()=>historical&&amountValid&&!seasonClose?historicalPaymentPlan(api.store,historicalRequest):null,[api.store,historicalRequestKey,historical,amountValid,seasonClose,postingToday]);
  const historicalCheck=historical&&amountValid?(seasonQuote?.problem??historicalPlan?.problem??historicalPaymentProblem(api.store,historicalRequest)):"";
  const issue=receiptCheck||historicalCheck||(repeatWarning&&repeatConfirmedKey!==repeatKey?"Similar payment already recorded today. Confirm this is another genuine payment.":"")||(!historical?farmerPostingProblem(api.store,customer.name,firm):"");
  const valid=!paymentHistoryMode&&amountValid&&!issue&&!uploading&&(!paddyMode||!!paddyPlan);
  const principalPreview=useMemo(()=>receiptAllocationPreview(historical?tenderRows:canPreviewBills?bills:[],grossBalance-totalRecordedInterest,principalPaid,paddyMode||scopeActive?undefined:invoice?.id,historical?tenderRows.map(b=>b.id):paddyMode?selectedIds:scopeActive?scopeSelection.ids:addedInterest&&invoice?[invoice.id]:undefined),[historical,tenderRows,canPreviewBills,bills,grossBalance,totalRecordedInterest,principalPaid,paddyMode,scopeActive,invoice,selectedIds,scopeSelection.ids,addedInterest]);
  const preview=useMemo(()=>({...principalPreview,plan:{...principalPreview.plan,other:roundMoney(principalPreview.plan.other+(tender?.interestPaid??0)),after:roundMoney(effectiveBalance-projected)}}),[principalPreview,tender?.interestPaid,effectiveBalance,projected]);
  const plan=preview.plan;
  const previewInterestAllocation=tender.links;
  const interestApplied=roundMoney(previewInterestAllocation.reduce((n,a)=>n+a.amount,0));
  const allLoanRows=[...(api.store["cash-advances"]??[]),...(sourceOut?.loans??[])];
  const cashLentVouchers=collectionCashLentVouchers(allLoanRows,customer,firm,todayIso());
  const visibleLoanVouchers=sourceFirm?collectionCashLentVouchers(allLoanRows,customer,firm,todayIso(),sourceFirm):cashLentVouchers;
  const loanStates=visibleLoanVouchers.map(v=>allLoanRows.find(r=>r.id===v.id)!).filter(r=>r.sourceImport!==true).map(r=>loanState(api.store,r));
  const loanReview=loanStates.some(s=>s.problem)||loanStates.length!==visibleLoanVouchers.length;
  const loanCardAmount=loanStates.reduce((n,v)=>n+v.due,0);
  const accountBreakdown=collectionAccountBreakdown(preview,effectiveBalance,roundMoney(interestCharges.reduce((n,a)=>n+a.due,0)+addedInterest),interestApplied,historical?roundMoney(accountBills.reduce((n,b)=>n+ledgerBill(b).due,0)):undefined);
  const ackPreview:Row={id:"ack-preview",firmId:firm,customer:customer.name,no,date:receiptDate,mode,reference,amount:projected,balanceBefore:balance,assessmentInterest:addedInterest,totalDueBefore:effectiveBalance,balanceAfter:plan.after,principalPaid:roundMoney(principalPreview.plan.split.reduce((n,a)=>n+a.amount,0)),interestPaid:interestApplied,otherDuePaid:roundMoney(plan.other-interestApplied),unappliedAdvance:plan.advance,postedAllocations:principalPreview.plan.split.map(a=>({invoiceId:a.id,amount:a.amount})),postedInterestAllocations:previewInterestAllocation};
  const ackEnabled=!paddyMode&&!(historical&&seasonClose);
  const historicalAckPreview:Row|null=historicalPlan&&!historicalPlan.problem?{...ackPreview,historicalTest:true,historicalCustomerId:customer.id,historicalSourceFirm:text(historicalRequest.historicalSourceFirm),scopedBillIds:scopeFields.scopedBillIds,balanceBefore:historicalPlan.before,assessmentInterest:historicalPlan.interest??0,totalDueBefore:roundMoney((historicalPlan.before??0)+(historicalPlan.interest??0)),balanceAfter:historicalPlan.after,principalPaid:historicalPlan.principalPaid??0,interestPaid:roundMoney((historicalPlan.interestLinks??[]).reduce((n,a)=>n+a.amount,0)),otherDuePaid:historicalPlan.other??0,unappliedAdvance:historicalPlan.advance??0,postedAllocations:historicalPlan.principal??[],postedInterestAllocations:historicalPlan.interestLinks??[]}:null;
  const ackStatement=historicalAckPreview??ackPreview;
  const ackKey=receiptAcknowledgementKey(ackStatement,customer.id);
  const ackReady=!ackEnabled||ackMethod==="none"||(ackMethod==="paper"||ackMethod==="thumb-paper")||ackDraft?.method==="digital"&&ackDraft.key===ackKey;
  const phone=text(customer.phone).replace(/\D/g,"");
  const canWhatsApp=historical?!!receiptDraftLinks(customer.phone,"").phone:phone.length>=10;
  const saveBlockedReason=billStatus==="payments"||billStatus==="allpayments"?"Payment history is read-only. Select Outstanding to collect a new payment.":billStatus==="paymentout"?"Choose Interest on a Payment-Out row to collect it.":!ackReady?"Confirm the farmer signature or choose another acknowledgement option.":expandedInterestEditor?"Finish or cancel the interest edit before saving.":interestPanel?"Close the interest settings to save.":uploading?"Wait for documents to finish loading.":issue||(!amountValid?"Enter a valid payment amount and date for the selected bills.":paddyMode&&!paddyPlan?"Select an available crop purchase.":plan.advance>0&&!allowAdvance?"Confirm the account credit before saving.":"");
  const allRows=useMemo(()=>collectionWorkspaceRows(bills,preview,canPreviewBills,currentSeason,firmProducts),[bills,preview,canPreviewBills,currentSeason,firmProducts]);
  const sourceRows=sourceFirm?allRows.filter(r=>r.sourceFirm===sourceFirm):allRows;
  const displayRows=collectionRowsWithInterest(sourceRows,interestEntries,previewInterestAllocation,interestDate,recordedInterest);
  const scopedRows=sortCollectionRows(scopedCollectionRows(displayRows,billScope,true,billQuery,billCategory,billStatus),billSort);
  const viewTotals=collectionViewTotals(scopedRows);
  const scopeCount=(scope:CollectionScope)=>collectionScopeSelection(accountAllocatableBills,scope,currentSeason,sourceFirm,grossBalance,receiptDate,scopeInterest).count;
  // Only age verified non-invoice source debits when their exact total explains
  // the entire net other balance. Never infer invoice-level allocation from a discrepancy.
  const datedOtherRows=useMemo(()=>{
    if(sourceOut?.verified)return sourceOut.rows;
    if(!historical||recordedAccountKpi.other<=0||hasOpenLoan||eligibleReceipts.some(r=>r.status!=="Cancelled"&&r.status!=="Reversed"&&num(r.otherDuePaid)>0))return [];
    const proof=sourceAccountDebitProof(api.store,customer,todayIso());
    return proof!==null&&proof===Math.round(recordedAccountKpi.other*100)?sourceAccountDebits(api.store,customer):[];
  },[historical,recordedAccountKpi.other,hasOpenLoan,eligibleReceipts,api.store,customer,sourceOut]);
  const outgoingRows=useMemo(()=>{
    const known=allLoanRows.filter(r=>r.customer===customer.name&&(text(r.firmId)||"main")===firm&&r.status!=="Cancelled"&&r.status!=="Reversed"&&r.status!=="Draft"&&(historical?historicalLoanMatches(r,customer)||r.sourceImport===true&&r.sourcePartyId===customer.id:r.sourceImport!==true&&r.historicalTest!==true)).map(l=>{
      const state=loanState(api.store,l), review=l.sourceImport===true||!!state.problem;
      return {...l,sourceDebitId:text(l.sourceDebitId),sourceEventType:"Payment-Out",given:num(l.amount),sourceLoanId:!review&&state.due>0?l.id:"",sourcePrincipal:review?null:state.principal,sourceInterest:review?null:state.interest,amount:review?0:state.due,review};
    });
    const knownSourceIds=new Set(known.map(r=>text(r.sourceDebitId)).filter(Boolean));
    // Keep even unreconciled original outgoing vouchers visible as recorded
    // history, but never invent an outstanding balance or interest amount.
    const unresolved=historical?sourceAccountDebits(api.store,customer).filter(r=>r.sourceEventType==="Payment-Out"&&!knownSourceIds.has(r.id)).map(r=>({...r,given:num(r.amount),amount:0,review:true})):[];
    return [...known,...unresolved];
  },[api.store,customer,firm,historical,sourceOut]);
  const otherForPeriod=(scope:CollectionScope,source=sourceFirm,status=activeBillStatus)=>{
    const debit=collectionPeriodOtherRows(datedOtherRows,scope,currentSeason,source,billQuery,billCategory,status);
    if(status!=="all")return debit;
    return debit.filter(r=>r.sourceEventType!=="Payment-Out");
  };
  const selectedOtherRows=otherForPeriod(billScope).sort((a,b)=>text(a.date).localeCompare(text(b.date)));
  const paymentHistory=useMemo(()=>farmerPaymentHistory(api.store,customer,outgoingRows),[api.store,customer,outgoingRows]);
  const lifetimePaymentHistory=useMemo(()=>farmerPaymentHistoryThrough(paymentHistory,todayIso()),[paymentHistory,todayIso()]);
  const scopedPaymentHistory=useMemo(()=>scopedFarmerPaymentHistory(lifetimePaymentHistory,"all",currentSeason,paymentSourceFirm,paymentQuery),[lifetimePaymentHistory,currentSeason,paymentSourceFirm,paymentQuery]);
  const paymentActivity=farmerPaymentHistoryTotals(lifetimePaymentHistory);
  const visibleHistory=scopedPaymentHistory.filter(r=>billStatus==="payments"?r.direction==="in":billStatus==="paymentout"?r.direction==="out":true);
  const visiblePaymentTotals=farmerPaymentHistoryTotals(visibleHistory);
  const showPaymentHistory=(status:"allpayments"|"payments"|"paymentout",reset=false)=>{
    if(!paymentHistoryMode)setLastBillStatus(billStatus);
    if(!paymentHistoryMode||reset){setPaymentQuery("");setPaymentSourceFirm("");}
    setShowLoanCards(false);setLoanPick("");setInlineLoanQuote(null);setLoanReady(false);
    setBillStatus(status);setInterestPanel(false);setExpandedInterestEditor("");setBulkOpen(false);setExpandedItems("");
  };

  const visiblePaymentIn:Row[]=[];
  const recordedReceived=0;
  const sourceFirmOptions=collectionSourceFirmOptions(allRows.map(r=>({...r,recordedInterest:recordedInterest.get(r.id)??0})),[...new Set([...sourceFirms,...paymentHistory.map(r=>r.sourceFirm).filter(Boolean)])].sort(),billScope,billQuery,billCategory,activeBillStatus).map(o=>{
    if(paymentHistoryMode){const rows=scopedFarmerPaymentHistory(lifetimePaymentHistory,"all",currentSeason,o.value,paymentQuery).filter(r=>billStatus==="payments"?r.direction==="in":billStatus==="paymentout"?r.direction==="out":true),t=farmerPaymentHistoryTotals(rows);return {...o,label:(o.value||"All source firms")+" · In "+money(t.paymentIn.amount)+" · Out "+money(t.paymentOut.amount)};}
    const other=otherForPeriod(billScope,o.value);
    const total=roundMoney(o.amount+other.reduce((n,r)=>n+num(r.amount),0));
    return other.length?{...o,label:(o.value||"All source firms")+" · "+o.count+" bills + "+other.length+" other · "+money(total)+" due"}:o;
  });

  // Keep the recorded due for each period complete; the bill count and the
  // payment target remain actual invoices, not reconstructed source debits.
  const periodKpis=Object.fromEntries((["all","current","earlier","older"] as const).map(scope=>[
    scope,collectionPeriodDueSummary(scopedCollectionRows(displayRows,scope,true,billQuery,billCategory,activeBillStatus),activeBillStatus,otherForPeriod(scope,sourceFirm,activeBillStatus))
  ])) as Record<CollectionScope,ReturnType<typeof collectionPeriodDueSummary>>;

  const interestCount=allRows.filter(selectedForQuote).length;
  const changeInterest=(row:CollectionBillRow,enabled:boolean)=>{
    if(loanPick){setLoanPick("");setInlineLoanQuote(null);}
    if(!canQuote(row))return;
    if(row.category==="Mixed"||row.category==="Unclassified"){setOtherInterestIds(ids=>enabled?[...new Set([...ids,row.id])]:ids.filter(id=>id!==row.id));return;}
    const next=toggleCollectionInterest(allRows.filter(canQuote),row,interestDraft.policy,interestDraft.selectedIds,enabled);setInterestDraft({...interestDraft,scope:"all",policy:next.policy,selectedIds:next.ids});
  };
  const gridEstimate=roundMoney([...gridInterestQuotes.values()].reduce((n,q)=>n+(q.amount??0),0));
  const visibleInterestTotal=roundMoney(scopedRows.reduce((n,r)=>n+r.interest,0));
  const visiblePayableTotal=roundMoney(scopedRows.filter(r=>!r.cancelled).reduce((n,r)=>n+r.totalPayable,0));
  const incompleteInterest=[...gridInterestQuotes.values()].filter(q=>q.amount===null).length;
  const editedInterestRow=allRows.find(r=>r.id===expandedInterestEditor);
  const editedInterestQuote=editedInterestRow?collectionGridInterestQuote(editedInterestRow,rowInterestDraft,interestDate,billById.get(editedInterestRow.id),customer,api.store.receipts??[],api.store.settlements??[],firmProducts):undefined;
  const finishInterestEdit=()=>{if(!editedInterestRow||editedInterestQuote?.amount==null)return;setGridInterest(prev=>({...prev,[editedInterestRow.id]:rowInterestDraft}));setExpandedInterestEditor("");};
  // Selection is staged; the bottom popup applies one common-rate estimate
  // only to the checked bill IDs in the current period and source firm.
  const periodIds=new Set(scopeSelection.ids);
  const selectableRows=collectionBulkSelection(allRows.filter(canQuote),scopeSelection.ids);
  const selectableIds=new Set(selectableRows.map(r=>r.id));
  const stagedIds=new Set(bulkPickedIds);
  const picked=(r:typeof allRows[number])=>selectedForQuote(r)||selectableIds.has(r.id)&&stagedIds.has(r.id);
  const selectedBulkRows=selectableRows.filter(picked);
  const allBulkChecked=selectableRows.length>0&&selectedBulkRows.length===selectableRows.length;
  const selectedPeriodRows=allRows.filter(r=>periodIds.has(r.id)&&selectedForQuote(r));
  const selectedPeriodEstimate=roundMoney(selectedPeriodRows.reduce((n,r)=>n+(gridInterestQuotes.get(r.id)?.amount??0),0));
  const bulkValueValid=selectedBulkRows.length>0&&collectionGridInterestEstimate(selectedBulkRows[0],bulkTerms,interestDate).amount!==null;
  const bulkQuotes=bulkOpen&&bulkValueValid?selectedBulkRows.map(row=>({row,quote:collectionGridInterestQuote(row,bulkTerms,interestDate,billById.get(row.id),customer,api.store.receipts??[],api.store.settlements??[],firmProducts)})):[];
  const applicableBulk=bulkQuotes.filter(v=>v.quote.amount!==null).map(v=>v.row);
  const bulkApplyCount=applicableBulk.length,bulkEstimate=roundMoney(bulkQuotes.reduce((n,q)=>n+(q.quote.amount??0),0));
  const bulkReady=bulkValueValid&&bulkApplyCount>0;
  const clearBulkSelection=(rows:typeof allRows)=>{
    setBulkPickedIds(ids=>toggleCollectionBulkSelection(ids,rows,false));
    const inputs={...gridInterest};let selection={policy:interestDraft.policy,ids:interestDraft.selectedIds};
    for(const category of INTEREST_CATEGORIES){
      const targets=rows.filter(r=>r.category===category);
      if(!targets.length)continue;
      selection=setCollectionInterestGroup(allRows.filter(canQuote),targets,category,selection.policy,selection.ids,false);
    }
    for(const r of rows)delete inputs[r.id];
    const cleared=new Set(rows.map(r=>r.id));setOtherInterestIds(ids=>ids.filter(id=>!cleared.has(id)));
    setGridInterest(inputs);setInterestDraft({...interestDraft,scope:"all",policy:selection.policy,selectedIds:selection.ids});
  };
  const toggleAllBulk=(enabled:boolean)=>{
    if(enabled)setBulkPickedIds(ids=>toggleCollectionBulkSelection(ids,selectableRows,true));
    else {clearBulkSelection(selectableRows);setBulkOpen(false);}
  };
  const toggleRowInterest=(row:typeof allRows[number],enabled:boolean)=>{
    if(!canQuote(row))return;
    if(!selectableIds.has(row.id)){changeInterest(row,enabled);return;}
    if(enabled)setBulkPickedIds(ids=>toggleCollectionBulkSelection(ids,[row],true));else clearBulkSelection([row]);
  };
  const applySelectedInterest=()=>{
    if(!bulkReady)return;
    const inputs={...gridInterest};let selection={policy:interestDraft.policy,ids:interestDraft.selectedIds};
    const categoryTerms={...interestDraft.categoryTerms};
    // Unknown/mixed category bills can be quoted as whole-bill estimates;
    // any later posted assessment still requires verified category evidence.
    for(const row of selectedBulkRows)delete inputs[row.id];
    for(const row of applicableBulk)inputs[row.id]={...bulkTerms};
    for(const category of INTEREST_CATEGORIES){
      const rows=selectedBulkRows.filter(r=>r.category===category),targets=applicableBulk.filter(r=>r.category===category);
      if(!rows.length)continue;
      selection=setCollectionInterestGroup(allRows.filter(canQuote),rows,category,selection.policy,selection.ids,false);
      selection=setCollectionInterestGroup(allRows.filter(canQuote),targets,category,selection.policy,selection.ids,true);
      const selected=allRows.filter(r=>r.category===category&&canQuote(r)&&collectionInterestSelected(r,selection.policy,selection.ids));
      const terms=selected.map(r=>inputs[r.id]??interestInput(r)),term=terms[0];
      const same=term&&(term.mode==="monthly"||term.mode==="annual")&&terms.every(t=>t.mode===term.mode&&t.value===term.value);
      categoryTerms[category]=same?{rate:term.value,period:term.mode==="annual"?"Annual":"Monthly",start:historical?todayIso():selected.map(r=>r.date).sort()[0]}:{rate:"",period:"Monthly",start:""};
    }
    const selectedIds=new Set(selectedBulkRows.map(r=>r.id));
    setOtherInterestIds(ids=>[...new Set([...ids.filter(id=>!selectedIds.has(id)),...applicableBulk.filter(r=>r.category==="Mixed"||r.category==="Unclassified").map(r=>r.id)])]);
    setBulkPickedIds(ids=>toggleCollectionBulkSelection(ids,selectedBulkRows,false));
    setGridInterest(inputs);setInterestDraft({...interestDraft,scope:"all",policy:selection.policy,selectedIds:selection.ids,categoryTerms});
    setBulkOpen(false);
    notify(`${bulkApplyCount} selected bill(s) · Interest ${money(bulkEstimate)} applied to preview. Save the receipt to post.`);
  };
  const sortHeader=(label:string,key:CollectionSortKey,right=false)=><th className={right?"ag-r":""} aria-sort={billSort.key===key?(billSort.direction==="asc"?"ascending":"descending"):"none"}><button type="button" className="ag-cp-sort" onClick={()=>setBillSort({key,direction:billSort.key===key&&billSort.direction==="asc"?"desc":"asc"})}>{label}<span aria-hidden="true">{billSort.key===key?(billSort.direction==="asc"?"↑":"↓"):"↕"}</span></button></th>;
  const printedRows=scopedRows;
  const billLabel=lockedInvoice?"Selected invoice":collectionPeriodLabel(billScope);
  const printBillList=()=>{if(!printedRows.length)return;const selected=invoice&&printedRows.length===1&&printedRows[0].id===invoice.id?printedRows[0]:undefined;props.ui.print(collectionListPrint(printedRows,billScope,customer,currentSeason,todayIso(),gridInterestQuotes,billById,selected?{paymentDate:receiptDate,method:mode,interest:selected.interest,applied:valid?selected.applied:null,remaining:valid?selected.after:null,accountBefore:grossBalance,accountAfter:valid?plan.after:null,printedTime:new Date().toLocaleTimeString("en-IN",{hour:"2-digit",minute:"2-digit",hour12:true})}:undefined));};
  const openInterestSettlement=(terms:{rate:number;start:string;period:"Monthly"|"Annual";scope:InterestBillScope;policy:InterestPolicy;selectedIds:string[];categoryTerms:CategoryInterestTerms})=>{
    if(historical)return;
    if(scopeActive){notify("Finish the selected bill payment first, or switch to whole account before opening interest settlement.");return;}
    if(paddyMode){notify("Use the interest controls in the collection grid to assess and apply interest together with the crop adjustment.");return;}
    if(attachments.length||reference.trim()||note.trim()){notify("Finish the current receipt first or clear its reference, notes and attachments before opening interest settlement.");return;}
    onClose();
    props.go("season",false,{customer:customer.name,season:currentSeason,interestRate:terms.rate,interestStart:terms.start,interestPeriod:terms.period,interestScope:terms.scope,interestPolicy:terms.policy,interestSelectedIds:terms.selectedIds,interestCategoryTerms:terms.categoryTerms,collectionAmount:amountValid?value:undefined,collectionMode:mode});
  };

  const save=(whatsapp:boolean,print=true)=>{
    if(!valid||!ackReady||expandedInterestEditor||saved||pending||saveLock.current||(plan.advance>0&&!allowAdvance))return;
    const issue=historical?(seasonClose?historicalSeasonPlan(api.store,historicalRequest).problem:historicalPaymentProblem(api.store,historicalRequest)):farmerPostingProblem(api.store,customer.name,text(customer.firmId)||api.firmId||"main");if(issue){notify(issue);return;}
    saveLock.current=true;
    const id=uid();
    const ledgerAllocation=[...plan.split.map(p=>({no:p.no,amount:p.amount})),...(plan.other>0?[{no:"Opening / other due",amount:plan.other}]:[]),...(plan.advance>0?[{no:"Advance (Cr)",amount:plan.advance}]:[])];
    setPending({id,amount:value,after:plan.after,whatsapp:whatsapp&&!paddyMode,print});
    api.create("receipts",{id,no,firmId:firm,date:receiptDate,customer:customer.name,customerId:customer.id,receiptRepeatConfirmed:repeatConfirmedKey===repeatKey,amount:value,mode,reference,againstInvoice:paddyMode||scopeActive?"":invoice?.no||"",againstInvoiceId:paddyMode||scopeActive?"":invoice?.id||"",excessOnAccount:!scopeActive,attachments,ledgerAllocation,notes:note||(scopeActive?"Selected period bill allocation":"Automatic bill allocation"),...scopeFields,...cropFields(id),...(historical?historicalFields:{}),...(ackEnabled&&ackMethod!=="none"&&ackDraft?{acknowledgementDraft:ackDraft}:{}),...(addedInterest?{collectionInterestEntries:interestEntries}:{})});
  };
  const [share,setShare]=useState(false);
  useEffect(()=>{
    if(!pending)return;
    const receipt=(api.store.receipts??[]).find(r=>r.id===pending.id);
    setPending(null);
    if(!receipt){saveLock.current=false;notify("Receipt not saved. Check the payment details, date and signature before retrying.");return;}
    const actual=num((api.store.customers??[]).find(c=>c.id===customer.id)?.balance);
    setSaved(true);setShareSummary({amount:num(receipt.amount),after:actual,id:receipt.id});
    notify(isPaddyReceipt(receipt)?`Crop settlement ${text(receipt.no)} saved · ${money(receipt.amount)} adjusted · ${money(Math.abs(actual))} remaining due`:`Receipt ${text(receipt.no)} saved · ${money(receipt.amount)} collected · ${money(Math.abs(actual))} ${actual<0?"credit":"due"}`);
    if(pending.whatsapp)setShare(true);else {const doc=buildDoc("receipts",receipt,receiptPrintStore(api.store,api.allFirmsStore));onClose();if(doc&&pending.print!==false)props.ui.print(doc);}
  },[pending,api.store]);
  const savedShareReceipt=(api.store.receipts??[]).find(r=>r.id===shareSummary.id);
  const shareFirmBalance=savedShareReceipt?sourceReceiptBalance(savedShareReceipt):undefined;
  const shareLoan=savedShareReceipt?loanPostingOf(savedShareReceipt):undefined;
  const shareShopName=historical&&savedShareReceipt?text(savedShareReceipt.historicalSourceFirm)||text((api.store.shop??[]).find(s=>(text(s.firmId)||"main")===firm)?.shopName):text(api.store.shop?.[0]?.shopName);
  const shareDraftMessage=savedShareReceipt?(historical?"Receipt preview — not proof of payment.\n\n":"")+receiptMessage(savedShareReceipt,shareShopName):"";
  const shareLinks=receiptDraftLinks(customer.phone,shareDraftMessage);
  const scopeCards=<div className="ag-cp-scopes ag-cp-scope-cards ag-cp-payment-kpis" role="group" aria-label="Bill period, cash lent and payment activity">{(["all","current","earlier","older"] as const).map(key=>{const Icon={all:Layers,current:CalendarDays,earlier:Clock3,older:CalendarClock}[key];return <button type="button" key={key} className={`ag-cp-season-card ag-cp-season-${key}`} disabled={loanPending} title={collectionPeriodDescription(key,currentSeason)+" · "+periodKpis[key].count+" matching bills; "+money(periodKpis[key].due)+" bill dues"+(periodKpis[key].other>0?" + "+money(periodKpis[key].other)+" other dues (Payment-Out collected using its interest option)":"")} aria-pressed={!lockedInvoice&&!showLoanCards&&!paymentHistoryMode&&billScope===key} onClick={()=>{if(paymentHistoryMode)setBillStatus(lastBillStatus);return key==="all"&&!sourceFirm&&!lockedInvoice&&periodKpis[key].other>0&&!seasonClose&&!paddyMode&&!hasOpenLoan?selectWholeAccount():selectScope(key,sourceFirm,receiptDate,true);}}><span className="ag-cp-season-icon"><Icon size={18}/></span><span className="ag-cp-tab-label">{key==="all"&&periodKpis[key].other>0?"All dues":key==="older"&&["outstanding","unpaid","partial"].includes(activeBillStatus)?"Old Due":collectionPeriodLabel(key)}</span><b className="ag-cp-season-count" title="Matching bills">{periodKpis[key].count}</b><small className="ag-cp-tab-period">{collectionPeriodDescription(key,currentSeason)}{periodKpis[key].otherCount>0?" · "+periodKpis[key].otherCount+" other":""}</small><span className="ag-cp-tab-due">{money(periodKpis[key].amount)} <small>{periodKpis[key].amountLabel}</small></span></button>;})}<button type="button" className="ag-cp-season-card ag-cp-season-loan" aria-pressed={showLoanCards} disabled={loanPending} title="Collect this farmer’s cash loan separately from sales bills" onClick={()=>{setLockedInvoice(undefined);setLoanPick("");setInlineLoanQuote(null);setShowLoanCards(true);}}><span className="ag-cp-season-icon"><Banknote size={18}/></span><span className="ag-cp-tab-label">Cash lent</span><b className="ag-cp-season-count" title="Loan records">{visibleLoanVouchers.length}</b><small className="ag-cp-tab-period">{sourceOut?.loans.length?"Includes Payment-Out":"Loan due"}</small><span className="ag-cp-tab-due">{loanReview?"Review":money(loanCardAmount)}</span></button>
          <button type="button" className="ag-cp-season-card ag-cp-season-allpayments" aria-pressed={!showLoanCards&&paymentHistoryMode} disabled={loanPending} title="All recorded farmer payments through today, independent of invoice filters. Click to see transactions." onClick={()=>showPaymentHistory("allpayments",true)}><span className="ag-cp-season-icon"><ReceiptText size={18}/></span><span className="ag-cp-tab-label">Payments</span><b className="ag-cp-season-count">{paymentActivity.paymentIn.count+paymentActivity.paymentOut.count}</b><span className="ag-cp-payment-pair"><span><ArrowDownLeft size={12}/> In <b>{money(paymentActivity.paymentIn.amount)}</b></span><span><ArrowUpRight size={12}/> Out <b>{money(paymentActivity.paymentOut.amount)}</b></span></span></button>

          </div>;
  const loanSaved=(r:Row,whatsapp:boolean)=>{if(whatsapp){setMode(text(r.mode));setShareSummary({amount:num(r.amount),after:loanPostingOf(r)?.loanBalanceAfter??0,id:r.id});setShowLoanCards(false);setLoanPick("");setInlineLoanQuote(null);setShare(true);}else{const doc=buildDoc("receipts",r,receiptPrintStore(api.store,api.allFirmsStore));onClose();if(doc)props.ui.print(doc);}};
  const paymentEntrySnapshot=props.paymentEntry&&!paymentHistoryMode&&!loanPick&&!showLoanCards;
  const paymentSnapshot=paymentEntrySnapshot?<section className="ag-pi-account-snapshot"><header><Wallet size={15}/> Account snapshot <small>Proposed payment · before saving</small></header><div>
    <span>Previous balance<strong>{signedKpi(balance)}</strong></span><span>Interest due<strong>{money(totalRecordedInterest+addedInterest)}</strong></span><span>{paddyMode?"Crop adjustment":"Amount received"}<strong>{amountValid?money(value):"—"}</strong></span>
    <span>Interest paid<strong>{amountValid?money(interestApplied):"—"}</strong></span><span>Principal paid<strong>{amountValid?money(accountBreakdown.rows.find(r=>r.key==="bills")?.applied??0):"—"}</strong></span><span className="ag-pi-remain">Remaining balance<strong>{amountValid?signedKpi(seasonQuote&&!seasonQuote.problem?seasonQuote.after:plan.after):signedKpi(effectiveBalance)}</strong></span>
  </div></section>:null;
  const Frame=props.paymentEntry?PaymentInFrame:Modal;
  return <Frame title={`${seasonClose?"Settle season":props.cropPurchase?"Crop purchase":"Collect payment"} — ${invoice?text(invoice.no):displayPartyName(customer.name)}`} onClose={onClose} headerActions={<div className="ag-cp-footer">{share?<button className="ag-btn ag-il-newentry" onClick={onClose}>Done</button>:showLoanCards||loanPick?<><button className="ag-btn ag-btn-cancel" disabled={loanPending} onClick={onClose}>Cancel</button>{<button className="ag-btn ag-collect-wa" disabled={!loanReady||loanPending||!canWhatsApp} onClick={()=>loanSaveRef.current?.(true)}><WhatsAppIcon/> Collect &amp; WhatsApp</button>}<button className="ag-btn ag-il-newentry ag-collect-save" disabled={!loanReady||loanPending} onClick={()=>loanSaveRef.current?.(false)}><Check size={15}/> Save receipt</button></>:<><button className="ag-btn ag-btn-cancel" disabled={!!pending} onClick={onClose}>Cancel</button>{!paddyMode&&<button className="ag-btn ag-collect-wa" disabled={!ackReady||!!expandedInterestEditor||interestPanel||!valid||saved||!!pending||(plan.advance>0&&!allowAdvance)||!canWhatsApp} onClick={()=>save(true)}><WhatsAppIcon/> Collect &amp; WhatsApp</button>}{props.paymentEntry&&!paddyMode&&<button className="ag-btn ag-btn-outline" disabled={!ackReady||!!expandedInterestEditor||interestPanel||!valid||saved||!!pending||(plan.advance>0&&!allowAdvance)} onClick={()=>save(false,false)}>Save payment</button>}<button className="ag-btn ag-il-newentry ag-collect-save" disabled={!ackReady||!!expandedInterestEditor||interestPanel||!valid||saved||!!pending||(plan.advance>0&&!allowAdvance)} title={saveBlockedReason||"Save payment and open receipt"} onClick={()=>save(false)}><Check size={15}/>{seasonClose?"Save settlement":paddyMode?"Apply crop settlement":props.paymentEntry?"Save & print":"Save receipt"}</button></>}</div>}>
    <div className="ag-il-form ag-cp-form ag-cp-full">
    {share?<><div className="ag-il-preview"><b>Receipt saved</b><p>Received {money(shareSummary.amount)} · {mode}</p><p>{historical&&shareFirmBalance?"Remaining firm bill balance":historical&&shareLoan?"Remaining loan balance":"Remaining balance"} {money(Math.max(0,historical&&shareFirmBalance?shareFirmBalance.after:shareSummary.after))}</p>{historical&&<p>Message is ready to review. Nothing has been sent.</p>}</div>{savedShareReceipt&&shareLinks.phone&&<><a className="ag-btn ag-il-newentry" target="_blank" rel="noreferrer" href={shareLinks.whatsapp}>Open WhatsApp draft</a><a className="ag-btn ag-btn-outline" href={shareLinks.sms}>Open SMS draft</a></>}<button className="ag-btn ag-btn-outline" onClick={()=>{if(savedShareReceipt){const doc=buildDoc("receipts",savedShareReceipt,receiptPrintStore(api.store,api.allFirmsStore));if(doc)props.ui.print(doc);}}}><Printer size={15}/> Print receipt</button></>:showLoanCards?<LoanCollectionPanel {...props} customer={customer} firm={firm} sourceFirm={sourceFirm} initialLoanId={loanPick} scopeCards={scopeCards} saveRef={loanSaveRef} onReady={setLoanReady} onPending={setLoanPending} onSaved={loanSaved}/>:<>
      <section className="ag-cp-bills-panel" aria-label="Current and earlier invoices">
        {paymentSnapshot}
        <header className="ag-cp-workhead"><div><b><ReceiptText size={19}/> {lockedInvoice?"Selected invoice":paymentHistoryMode?"Payment history":"All invoice numbers"}</b><small>{lockedInvoice?"Payment applies only to invoice "+text(lockedInvoice.no):paymentHistoryMode?"All dates through today · independent of invoice filters":historical?"Select bills to collect payment":scopeActive?"Interest first · then oldest principal bills":"Whole account · interest first, then oldest principal bills"}</small></div><div className="ag-cp-work-actions"><small title={paddyWeightTitle(collectionPaddyKg)+(historical&&cropSource?" · "+cropSource:"")+" · through "+date(receiptDate)}><Wheat size={13} aria-hidden="true"/> Paddy purchased: <strong>{paddyTonnesLabel(collectionPaddyKg)}</strong></small><button type="button" className="ag-btn ag-btn-outline" disabled={paymentHistoryMode||!allRows.some(canQuote)} onClick={()=>{setLoanPick("");setInlineLoanQuote(null);setInterestPanel(v=>!v);}} aria-pressed={interestPanel}><CalendarClock size={15}/> {interestPanel?"Back to bills":`Review category interest${interestCount?" ("+interestCount+")":""}`}</button></div></header>
        {interestPanel?<div className="ag-cp-interest-panel"><BillInterestDialog api={api} notify={notify} customer={customer} bills={bills.filter(b=>allRows.some(r=>r.id===b.id&&canQuote(r)))} receipts={(api.store.receipts??[]).filter(r=>r.customer===customer.name)} settlements={(api.store.settlements??[]).filter(r=>r.customer===customer.name)} season={currentSeason} hasEarlier={scopeCount("earlier")+scopeCount("older")>0} draft={interestDraft} onDraft={setInterestDraft} inline onClose={()=>setInterestPanel(false)} onSettle={openInterestSettlement}/></div>:<>
        {!lockedInvoice&&recordedAccountKpi.other!==0&&!datedOtherRows.length&&<div className="ag-cp-account-kpis" role="group" aria-label="Whole account totals before payment">
           <div className="ag-cp-account-kpi-title"><Wallet size={17}/><div><b>Whole account</b><small>All seasons · before payment</small></div></div>
           <div className="ag-cp-account-kpi ag-cp-account-bill" title="Outstanding invoice principal and recorded invoice interest across all seasons and firms in this account"><small>All bill dues</small><strong>{signedKpi(recordedAccountKpi.billDue)}</strong></div>
           <div className="ag-cp-account-kpi ag-cp-account-other" title="Net account balance outside listed bills, including cash lent, opening balances, other transactions and credits. Not an additional invoice."><small>{recordedAccountKpi.other<0?"Other account credit":"Other dues"}</small><strong>{signedKpi(recordedAccountKpi.other)}</strong></div>
           <div className="ag-cp-account-kpi ag-cp-account-total" title="Recorded account balance before this payment; does not change with invoice filters"><small>{recordedAccountKpi.total<0?"Total account credit":"Total account due"}</small><strong>{signedKpi(recordedAccountKpi.total)}</strong></div>
         </div>}
         <div className={"ag-cp-workbar ag-cp-scope-toolbar"+(sourceFirmOptions.length>1&&!lockedInvoice?" has-source":"")}>
          {!lockedInvoice&&<>{scopeCards}
          {sourceFirmOptions.length>1&&<label className="ag-cp-category-filter ag-cp-firm-filter"><span><Landmark size={12}/> Source firm</span><MuseSelect label="Source firm" value={paymentHistoryMode?paymentSourceFirm:sourceFirm} options={sourceFirmOptions.map(f=>({value:f.value,label:f.label}))} onChange={f=>{if(paymentHistoryMode){setPaymentSourceFirm(f);setLoanPick("");setInlineLoanQuote(null);}else selectScope(billScope,f,receiptDate,true);}} displayLabel={sourceFirmOptions.find(f=>f.value===(paymentHistoryMode?paymentSourceFirm:sourceFirm))?.label||"All source firms"} width={330} compact simple className="ag-cp-source-select"/></label>}
          <div className="ag-cp-filter-search"><span className="ag-cp-filter-label"><Search size={12}/> {paymentHistoryMode?"Find payment":"Find invoice"}</span><label className="ag-cp-search"><Search size={15}/><input aria-label={paymentHistoryMode?"Search payment history":"Search invoice number"} value={paymentHistoryMode?paymentQuery:billQuery} onChange={e=>{if(paymentHistoryMode)setPaymentQuery(e.target.value);else setBillQuery(e.target.value);setLoanPick("");setInlineLoanQuote(null);}} placeholder={paymentHistoryMode?"Search payments":"Search invoice no."}/></label></div>
          {!paymentHistoryMode&&<label className="ag-cp-category-filter ag-cp-kind-filter"><span><Package size={12}/> Category</span><MuseSelect label="Invoice category" value={billCategory} options={[["all","All categories"],["Fertilizer","F · Fertilizers"],["Pesticide","P · Pesticides"],["Seed","S · Seeds"],["other","Others / mixed"]].map(([value,label])=>({value,label}))} onChange={v=>{setBillCategory(v as CollectionCategoryFilter);setLoanPick("");setInlineLoanQuote(null);}} width={200} compact simple className="ag-cp-kind-select"/></label>}<label className="ag-cp-category-filter ag-cp-status-filter"><span><Filter size={12}/> Status</span><MuseSelect label="Invoice status" value={billStatus} options={[["all","All Sale Bills"],["outstanding","Outstanding"],["unpaid","Unpaid"],["partial","Part-paid"],["closed","Paid"],["allpayments","All Payments"],["payments","Payment-In"],["paymentout","Payment-Out"],["returned","Returned"],["cancelled","Cancelled"]].map(([value,label])=>({value,label}))} onChange={v=>{if(v==="allpayments"||v==="payments"||v==="paymentout")showPaymentHistory(v);else{setBillStatus(v as CollectionStatusFilter);setLastBillStatus(v as CollectionStatusFilter);setLoanPick("");setInlineLoanQuote(null);}}} width={165} compact simple/></label></>}
          <button type="button" className="ag-btn ag-btn-outline ag-cp-print" disabled={paymentHistoryMode||!printedRows.length} onClick={printBillList} title={lockedInvoice?"Print selected bill payment details":`Print ${billLabel.toLowerCase()} sales bills only`}><Printer size={15}/> {lockedInvoice?"Print bill details":selectedOtherRows.length?"Print bills":"Print list"}</button>
        </div>

        {paymentHistoryMode?<><div className="ag-cp-allocation-stats ag-cp-workstats"><span>Payment transactions: <b>{visibleHistory.length}</b></span><span>In: <b>{money(visiblePaymentTotals.paymentIn.amount)}</b></span><span>Out: <b>{money(visiblePaymentTotals.paymentOut.amount)}</b></span></div>
        <div className="ag-cp-full-table ag-cp-payment-history"><table><thead><tr><th>S.No</th><th>Date</th><th>Reference</th><th>Transaction</th><th>Payment mode</th><th className="ag-r">Payment-In</th><th className="ag-r">Payment-Out</th><th>Action</th></tr></thead><tbody>{visibleHistory.map((r,i)=>{const outgoing:Row|undefined=outgoingRows.find(o=>"outgoing:"+o.id===r.id);const loanId=text(outgoing?.sourceLoanId);return <tr key={r.id}><td>{i+1}</td><td>{date(r.date)||"Not recorded"}</td><td><b>{r.reference}</b>{r.sourceFirm&&<small className="ag-cp-source-firm">{r.sourceFirm}</small>}</td><td>{r.type}{r.note&&<small className="ag-cp-source-firm">{r.note}</small>}</td><td>{r.mode}</td><td className="ag-r ag-cp-amount-cleared">{r.direction==="in"?money(r.amount):"—"}</td><td className="ag-r ag-cp-amount-due">{r.direction==="out"?money(r.amount):"—"}</td><td>{loanId?<label className="ag-cp-interest-selectall"><input type="checkbox" checked={loanPick===loanId} disabled={loanPending||paddyMode||seasonClose} onChange={e=>{setInlineLoanQuote(null);setLoanReady(false);setLoanPick(e.target.checked?loanId:"");}}/>Interest / collect</label>:"—"}</td></tr>;})}{!visibleHistory.length&&<tr><td colSpan={8}><Empty title="No matching payments">Clear payment search or choose another payment type.</Empty></td></tr>}</tbody><tfoot><tr><th colSpan={5}>Visible payment totals</th><th className="ag-r">{money(farmerPaymentHistoryTotals(visibleHistory).paymentIn.amount)}</th><th className="ag-r">{money(farmerPaymentHistoryTotals(visibleHistory).paymentOut.amount)}</th><th/></tr></tfoot></table></div><p className="ag-cp-unverified">Recorded payment history. Crop settlements are non-cash. Select Outstanding to collect a new payment.</p></>:<>
        {canPreviewBills?<div className="ag-cp-allocation-stats ag-cp-workstats"><span>Matching bills: <b>{scopedRows.length}</b></span>{visiblePaymentIn.length>0&&<span>Payment-In: <b>{visiblePaymentIn.length} · {money(recordedReceived)}</b></span>}{selectedOtherRows.length>0&&<span>Other transactions: <b>{selectedOtherRows.length}</b></span>}{billStatus==="closed"?<><span>Total paid: <b>{money(viewTotals.settled??0)}</b></span><span>Pending: <b>{money(viewTotals.due??0)}</b></span></>:<><span><b>{viewTotals.closing}</b> closing</span><span><b>{viewTotals.partial}</b> partial</span><span><b>{viewTotals.remaining}</b> still due</span><span><b>{money(viewTotals.after??0)}</b> visible bill balance</span>{selectedOtherRows.length>0&&<span><b>{money(billStatus==="paymentout"?periodKpis[billScope].other:periodKpis[billScope].amount)}</b> total due</span>}</>}</div>:<p className="ag-cp-unverified">Recorded invoice balances are shown below. Allocation is not inferred because source balances or dates need a balance check.</p>}
        <div className="ag-cp-full-table"><table><thead><tr><th>S.No</th>{sortHeader("Invoice no.","no")}{sortHeader("Bill date","date")}<th className="ag-cp-days-head">Days</th><th>Items</th>{sortHeader("Category","category")}{sortHeader("Billed","billed",true)}{sortHeader("Settled","settled",true)}{sortHeader("Due before","due",true)}<th><label className="ag-cp-interest-selectall" title="Select all eligible unpaid bills in this period"><input type="checkbox" aria-label="Select all eligible interest bills" checked={allBulkChecked} disabled={!selectableRows.length} ref={el=>{if(el)el.indeterminate=selectedBulkRows.length>0&&!allBulkChecked;}} onChange={e=>toggleAllBulk(e.target.checked)}/><span>Interest</span></label></th><th className="ag-r ag-cp-interest-amount-head" title="Applied interest, not posted until Save Receipt">Interest amt.</th><th className="ag-r ag-cp-payable-head">Total payable</th>{sortHeader("Applied now","applied",true)}{sortHeader("Due after","after",true)}{sortHeader("After payment","status")}</tr></thead><tbody>{scopedRows.map((p,i)=>{const original=billById.get(p.id),itemCount=original?linesOf(original).length:0,isOpen=expandedItems===p.id,items=isOpen?collectionInvoiceItems(original):[];return <Fragment key={p.id}><tr className={p.cancelled?"ag-cp-row-cancelled":""}><td className="ag-cp-serial">{i+1}</td><td><b>{p.no}</b>{p.sourceFirm&&<small className="ag-cp-source-firm">{p.sourceFirm}</small>}{p.returned>0&&<small className="ag-cp-return-badge" title={"Returned value: "+money(p.returned)}><Undo2 size={10}/>{p.billed===0?"Returned":"Part return"} · {money(p.returned)}</small>}</td><td>{date(p.date)||"Not recorded"}</td><td className="ag-cp-days"><span>{p.days===null?"—":p.days+"d"}</span></td><td><button type="button" className={"ag-cp-items-toggle"+(isOpen?" is-open":"")} aria-label={`Items for invoice ${p.no}`} aria-expanded={isOpen} onClick={()=>setExpandedItems(isOpen?"":p.id)}><Package size={13}/><b>{itemCount} {itemCount===1?"item":"items"}</b><ChevronDown size={13}/></button></td><td><span className={`ag-cp-kind ag-cp-kind-${p.category.toLowerCase()}`}>{p.category==="Unclassified"?"Other / unknown":p.category}</span></td><td className="ag-r ag-cp-amount-billed">{money(p.billed)}</td><td className="ag-r ag-cp-amount-settled">{money(p.settled)}</td><td className="ag-r ag-cp-amount-due">{money(p.due)}</td><td>{p.cancelled||p.due<=0?<span className="ag-cp-interest-na">—</span>:<div className="ag-cp-interest-cell"><label className="ag-cp-interest-check"><input type="checkbox" aria-label={`Review interest for ${p.no}`} disabled={!canQuote(p)} title={!canQuote(p)?"Original date/amount requires review":undefined} checked={picked(p)} onChange={e=>toggleRowInterest(p,e.target.checked)}/><span>{interestEntries.some(e=>e.invoiceId===p.id)?"Applied":picked(p)||selectedForQuote(p)?"Selected":"Select"}</span></label>{gridInterestQuotes.has(p.id)&&<><button type="button" className="ag-cp-rate-chip" aria-label={`Edit interest rate for ${p.no}`} aria-expanded={expandedInterestEditor===p.id} onClick={()=>{if(expandedInterestEditor===p.id){setExpandedInterestEditor("");return;}setBulkOpen(false);setRowInterestDraft(interestInput(p));setExpandedInterestEditor(p.id);}}><Pencil size={11}/>{interestInput(p).value?(interestInput(p).mode==="fixed"?money(Number(interestInput(p).value)):`${interestInput(p).value}%/${interestInput(p).mode==="annual"?"yr":"mo"}`):"Set rate"}</button></>}</div>}</td><td className="ag-r ag-cp-interest-amount">{p.interest>0?<b>{money(p.interest)}{(p.recordedInterest??0)>0&&<small className="ag-cp-interest-carried">Carried</small>}</b>:gridInterestQuotes.has(p.id)?gridInterestQuotes.get(p.id)!.amount===null?<span className="ag-cp-interest-review">Review</span>:<span title="Estimate only; apply interest to include it in payable">{money(gridInterestQuotes.get(p.id)!.amount)} est.</span>:<span>—</span>}</td><td className="ag-r ag-cp-amount-payable">{money(p.totalPayable)}</td><td className="ag-r ag-cp-applied ag-cp-amount-applied">{p.applied===null?"—":money(p.applied)}</td><td className={`ag-r ${p.after===0?"ag-cp-amount-cleared":"ag-cp-amount-remaining"}`}><b>{p.after===null?"—":money(p.after)}</b></td><td><span className={`ag-cp-state ${p.cancelled?"ag-cp-state-cancelled":p.status==="Returned"?"ag-cp-state-returned":p.after===0||p.totalPayable===0?"ag-cp-state-paid":p.applied&&p.applied>0?"ag-cp-state-partial":"ag-cp-state-due"}`}>{p.status==="Closed"&&p.totalPayable>0?"Will close":p.status==="Paid / closed"?"Closed":p.status}</span></td></tr>{isOpen&&<tr className="ag-cp-items-row"><td colSpan={15}><section className="ag-cp-items-detail"><header><span><Package size={16}/><b>Invoice {p.no} · Product details</b></span><small>{items.length} recorded {items.length===1?"item":"items"}</small></header><InvoiceRatePanel key={p.id} api={api} notify={notify} ui={props.ui} bill={original} onChanged={()=>{setGridInterest({});setBulkPickedIds([]);setOtherInterestIds([]);setAckDraft(null);setRepeatConfirmedKey("");}}/><small className="ag-cp-items-note">Edits update the bill balance and farmer ledger. Changes are saved in audit history.</small></section></td></tr>}</Fragment>;})}{!lockedInvoice&&selectedOtherRows.map((r,i)=>{const q=inlineLoanQuote?.id===text(r.sourceLoanId)&&loanPick===text(r.sourceLoanId)?inlineLoanQuote:null;return <tr key={r.id} title={r.sourceLoanId?"Existing Payment-Out; select Interest to repay with optional interest":"Recorded account debit; collected through whole account, not a new invoice"}><td className="ag-cp-serial">{scopedRows.length+i+1}</td><td><b>{r.sourceEventType==="Missing Sale"?text(r.no)||"Sale":"Payment-Out"}</b>{r.sourceEventType==="Missing Sale"&&<small className="ag-cp-source-firm">Item details unavailable</small>}{text(r.sourceFirm)&&<small className="ag-cp-source-firm">{text(r.sourceFirm)}</small>}</td><td>{date(r.date)}</td><td>{q?q.days+"d":r.sourceEventType==="Payment-Out"?Math.max(0,Math.round((Date.parse(receiptDate+"T00:00:00Z")-Date.parse(text(r.sourceFrom||r.date)+"T00:00:00Z"))/86400000))+"d":"—"}</td><td>{r.sourceEventType==="Missing Sale"?"Sale record":"Account debit"}</td><td>{r.sourceEventType==="Missing Sale"?"Sale":"Payment-Out"}</td><td className="ag-r">{r.given!==undefined?money(r.given):"—"}</td><td className="ag-r">{r.given!==undefined&&!r.review?money(num(r.given)-num(r.sourcePrincipal)):"—"}</td><td className="ag-r ag-cp-amount-due">{r.review?"—":money(r.sourcePrincipal??r.amount)}</td><td>{r.sourceLoanId?<label className="ag-cp-interest-selectall" title="Use normal interest and repayment calculation for this Payment-Out"><input type="checkbox" aria-label={"Select interest for Payment-Out "+text(r.date)} checked={loanPick===text(r.sourceLoanId)} disabled={paddyMode||seasonClose||loanPending} onChange={e=>{setInlineLoanQuote(null);setLoanReady(false);setLoanPick(e.target.checked?text(r.sourceLoanId):"");setShowLoanCards(false);setInterestPanel(false);setExpandedInterestEditor("");setBulkOpen(false);}}/><span>{q&&q.rate>0?q.rate+"%/"+(q.period==="Annual"?"yr":"mo"):"Select"}</span></label>:"—"}</td><td className="ag-r ag-cp-interest-amount">{q?money(q.interest):num(r.sourceInterest)>0?money(r.sourceInterest):"—"}</td><td className="ag-r ag-cp-amount-payable">{r.review?"—":money(q?q.total:r.amount)}</td><td className="ag-r">{q&&q.valid?money(q.applied):"—"}</td><td className="ag-r">{q&&q.valid?money(q.after):"—"}</td><td>{r.review?"Review":q&&q.valid?q.after===0?"Will close":"Part-paid":num(r.amount)===0?"Paid":"On account"}</td></tr>})}{visiblePaymentIn.map((r,i)=><tr key={"receipt-"+r.id} title="Already received; this receipt is not an additional sale or due"><td className="ag-cp-serial">{scopedRows.length+selectedOtherRows.length+i+1}</td><td><b>Payment-In {text(r.sourceReferenceNo)||text(r.no)}</b>{text(r.historicalSourceFirm||r.sourceFirm)&&<small className="ag-cp-source-firm">{text(r.historicalSourceFirm||r.sourceFirm)}</small>}</td><td>{date(r.date)}</td><td>—</td><td>{text(r.mode)||"Payment received"}</td><td>Payment-In</td><td className="ag-r">—</td><td className="ag-r ag-cp-amount-settled">{money(r.amount)}</td><td className="ag-r">—</td><td>—</td><td>—</td><td>—</td><td>—</td><td>—</td><td>Received</td></tr>)}{!scopedRows.length&&!selectedOtherRows.length&&!visiblePaymentIn.length&&<tr><td colSpan={15}><Empty title={billStatus==="payments"?"No matching payments":billStatus==="paymentout"?"No outgoing transactions":"No matching invoices"}>Choose another period/category or clear the search.</Empty></td></tr>}</tbody>{(scopedRows.length>0||selectedOtherRows.length>0)&&<tfoot><tr><th colSpan={6}>{visiblePaymentIn.length?"Due / bill totals":"Visible totals"} ({scopedRows.length} bills{selectedOtherRows.length?"+ "+selectedOtherRows.length+" other":""})</th><th className="ag-r ag-cp-amount-billed">{billStatus==="paymentout"?money(periodKpis[billScope].amount):money(viewTotals.billed??0)}</th><th className="ag-r ag-cp-amount-settled">{money(viewTotals.settled??0)}</th><th className="ag-r ag-cp-amount-due">{money(roundMoney((viewTotals.due??0)+periodKpis[billScope].other))}</th><th/><th className="ag-r ag-cp-interest-amount">{money(visibleInterestTotal)}</th><th className="ag-r ag-cp-amount-payable">{money(roundMoney(visiblePayableTotal+periodKpis[billScope].other+(inlineLoanQuote&&loanPick?Math.max(0,inlineLoanQuote.interest-num(selectedOtherRows.find(r=>text(r.sourceLoanId)===loanPick)?.sourceInterest)):0)))}</th><th className="ag-r ag-cp-amount-applied">{viewTotals.applied===null?"—":money(viewTotals.applied)}</th><th className={`ag-r ${viewTotals.after===0?"ag-cp-amount-cleared":"ag-cp-amount-remaining"}`}>{viewTotals.after===null?"—":money(viewTotals.after)}</th><th/></tr></tfoot>}</table></div>
        <div className="ag-cp-bulk-bottom">
          <label className="ag-cp-interest-selectall" title="Select all unpaid bills with usable dates and balances in the chosen period"><input type="checkbox" aria-label="Select all for interest" checked={allBulkChecked} disabled={!selectableRows.length} ref={el=>{if(el)el.indeterminate=selectedBulkRows.length>0&&!allBulkChecked;}} onChange={e=>toggleAllBulk(e.target.checked)}/><span>Select all unpaid</span></label>
          <span className="ag-cp-bottom-count"><b>{loanPick?1:selectedBulkRows.length}</b> selected · {money(loanPick?num(selectedOtherRows.find(r=>text(r.sourceLoanId)===loanPick)?.sourcePrincipal):roundMoney(selectedBulkRows.reduce((n,r)=>n+r.due,0)))} principal</span>
          <span className="ag-cp-bottom-estimate">Interest estimate <b>{money(loanPick?inlineLoanQuote?.interest??0:selectedPeriodEstimate)}</b></span>
          <button type="button" className="ag-btn ag-btn-outline" disabled={!selectedBulkRows.length&&!loanPick} onClick={()=>{setLoanPick("");setInlineLoanQuote(null);clearBulkSelection(selectedBulkRows);setBulkOpen(false);}}>Clear</button>
          <button type="button" className="ag-btn ag-il-newentry ag-cp-interest-action" aria-expanded={bulkOpen} aria-controls="ag-cp-interest-popup" disabled={!selectedBulkRows.length&&!loanPick} onClick={()=>{if(loanPick){document.getElementById("ag-source-out-rate")?.focus();return;}setExpandedInterestEditor("");setBulkOpen(v=>!v);}}><CalendarClock size={15}/> Interest ({loanPick?1:selectedBulkRows.length}) <ChevronDown size={14}/></button>
          {editedInterestRow&&editedInterestQuote&&<section role="dialog" aria-label="Edit invoice interest" className="ag-cp-interest-popup ag-cp-single-interest"><header><div><small>EDIT INTEREST</small><h3>{editedInterestRow.no}</h3><p>{money(editedInterestRow.due)} due · {editedInterestQuote.days} days</p></div><button type="button" className="ag-icon-btn" aria-label="Close interest edit" onClick={()=>setExpandedInterestEditor("")}><X size={15}/></button></header><div className="ag-cp-popup-terms"><label><span>Method</span><MuseSelect label="Interest method" compact simple value={rowInterestDraft.mode} options={[{value:"monthly",label:"% per month"},{value:"annual",label:"% per year"},{value:"fixed",label:"₹ per bill"}]} onChange={v=>setRowInterestDraft({mode:v as CollectionInterestMode,value:v==="monthly"?"2":""})}/></label><label><span>{rowInterestDraft.mode==="fixed"?"Amount ₹":"Rate %"}</span><input aria-label="Interest rate or amount" inputMode="decimal" value={rowInterestDraft.value} onChange={e=>setRowInterestDraft({...rowInterestDraft,value:e.target.value})}/></label><div><span>Interest</span><strong>{editedInterestQuote.amount===null?"—":money(editedInterestQuote.amount)}</strong></div></div><small>{editedInterestQuote.amount===null?editedInterestQuote.problem:editedInterestQuote.label}</small><footer><button type="button" className="ag-btn ag-btn-outline" onClick={()=>setExpandedInterestEditor("")}>Cancel</button><button type="button" className="ag-btn ag-il-newentry" disabled={editedInterestQuote.amount===null} onClick={finishInterestEdit}><Check size={14}/> Apply</button></footer></section>}
          {bulkOpen&&selectedBulkRows.length>0&&<section id="ag-cp-interest-popup" role="dialog" aria-label="Interest on selected bills" className="ag-cp-interest-popup">
            <header><div><small><CalendarClock size={13}/> BULK INTEREST</small><h3>Interest on selected bills</h3><p>{collectionPeriodLabel(billScope)} · {collectionPeriodDescription(billScope,currentSeason)}{sourceFirm?" · "+sourceFirm:""} · {selectedBulkRows.length} bills</p></div><button type="button" className="ag-icon-btn" aria-label="Close interest popup" onClick={()=>setBulkOpen(false)}><X size={17}/></button></header>
            <article className="ag-cp-popup-group ag-cp-popup-common">
              <div className="ag-cp-common-heading"><b>All selected bills</b><span>{selectedBulkRows.length} bills · {money(roundMoney(selectedBulkRows.reduce((n,r)=>n+r.due,0)))}</span></div>
              <div className="ag-cp-popup-terms"><label><span>Interest method</span><MuseSelect label="Common interest method" value={bulkTerms.mode} options={[{value:"monthly",label:"% per month"},{value:"annual",label:"% per year"},{value:"fixed",label:"₹ per bill"}]} compact simple onChange={v=>setBulkTerms({mode:v as CollectionInterestMode,value:""})}/></label>
                <label><span>{bulkTerms.mode==="fixed"?"₹ per bill":"Rate (%)"}</span><input aria-label="Common interest rate or amount" inputMode="decimal" value={bulkTerms.value} placeholder={bulkTerms.mode==="fixed"?"₹":"%"} onChange={e=>setBulkTerms({...bulkTerms,value:e.target.value})}/></label>
                <div><span>Estimate</span><strong>{bulkValueValid?money(bulkEstimate):"—"}</strong></div>
              </div>
              {bulkValueValid&&bulkQuotes.length>0&&<small>Bill ages: {Math.min(...bulkQuotes.map(q=>q.quote.days))}–{Math.max(...bulkQuotes.map(q=>q.quote.days))} days · calculated individually from each invoice date.</small>}
              {bulkValueValid&&bulkApplyCount<selectedBulkRows.length&&<small>{selectedBulkRows.length-bulkApplyCount} bill(s) skipped: already assessed or need review.</small>}
            </article>
            <p className="ag-cp-popup-note">Same rate for every checked bill, regardless of category. Each calculation uses its own unpaid balance and original bill date through {date(interestDate)} (or the last interest assessment date in a new year). Untick any exceptions in the grid. Monthly rates use actual days ÷ 30, annual rates use actual days ÷ 365. Fixed amount is per bill. Apply the displayed amount to the receipt; no charge is posted until you save.</p>
            <footer><div><small>{bulkApplyCount} bills · Total interest estimate</small><strong>{money(bulkEstimate)}</strong></div><button type="button" className="ag-btn ag-btn-outline" onClick={()=>setBulkOpen(false)}>Cancel</button><button type="button" className="ag-btn ag-il-newentry" disabled={!bulkReady} onClick={applySelectedInterest}><Check size={16}/> Apply interest</button></footer>
          </section>}
        </div>
        </>}
        <div className="ag-cp-workfoot ag-cp-workfoot-slim"><small title="Period and source firm determine the payment target; category, status, search and sort only filter the display. Interest uses actual days; current-due estimates are recorded separately.">{paymentHistoryMode?`Showing ${visibleHistory.length} of ${lifetimePaymentHistory.length} payment transactions · All dates through today`:`Showing ${scopedRows.length} of ${allRows.length} invoices`}{sourceFirm?(" · "+sourceFirm):""}{(billCategory!=="all"||billStatus!=="outstanding"||billQuery.trim())&&" · Payment amount follows selected period and firm"}{interestCount>0?` · ${interestCount} interest selected · ${money(gridEstimate)} estimate${incompleteInterest?" · "+incompleteInterest+" need terms":""}`:""}</small></div>
        </>}
      </section>
      {loanPick?<LoanCollectionPanel key={loanPick} {...props} customer={customer} firm={firm} sourceFirm={paymentHistoryMode?text((outgoingRows.find((r:Row)=>text(r.sourceLoanId)===loanPick) as Row|undefined)?.sourceFirm):sourceFirm} initialLoanId={loanPick} sidebarOnly onInlinePreview={setInlineLoanQuote} scopeCards={scopeCards} saveRef={loanSaveRef} onReady={setLoanReady} onPending={setLoanPending} onSaved={loanSaved}/>:paymentHistoryMode?<aside className="ag-cp-sidebar" aria-label="Payments summary"><div className="ag-cp-id"><span><ReceiptText size={16}/> Payments</span><b>{visibleHistory.length} transactions</b></div><div className="ag-cp-balance"><div><small>Payment-In</small><strong>{money(visiblePaymentTotals.paymentIn.amount)}</strong></div><div><small>Payment-Out</small><strong>{money(visiblePaymentTotals.paymentOut.amount)}</strong></div></div><div className="ag-cp-payment-split"><b>All dates through {date(todayIso())}</b><span>Current account due <strong>{signedKpi(balance)}</strong></span><small>Recorded history only. These amounts are not additional dues.</small></div></aside>:<aside className="ag-cp-sidebar" aria-label="Payment details"><div className="ag-cp-id"><span><ReceiptText size={16}/> Payment In <small>Transaction ID (auto)</small></span><b>{no}</b></div>
      {props.paymentEntry&&<div className="ag-pi-farmer-card"><span>{displayPartyName(customer.name).slice(0,2).toUpperCase()}</span><div><b>{displayPartyName(customer.name)}</b><small>{text(customer.village)||"Village not recorded"}</small><small>{text(customer.phone)||"Mobile not recorded"}</small></div></div>}
      {issue&&<div role="alert" className="ag-cp-unverified"><b>Receipt needs review</b><p>{issue}</p></div>}
      {saveBlockedReason&&!issue&&<div role="status" className="ag-cp-unverified"><b>Before saving:</b> {saveBlockedReason}</div>}

      {!paymentEntrySnapshot&&<div className="ag-cp-balance"><div><small><Wallet size={14}/> {balance<0?"Current account credit":"Current account due"}</small><strong>{money(Math.abs(balance))}</strong></div><div><small>{seasonClose?"Remaining after settlement":"Remaining after payment"}</small><strong>{amountValid?money(Math.max(0,seasonQuote&&!seasonQuote.problem?seasonQuote.after:plan.after)):money(Math.max(0,effectiveBalance))}</strong>{valid&&plan.after<0&&<small>Credit {money(-plan.after)}</small>}</div></div>}
      {addedInterest>0&&<div className="ag-cp-interest-total"><span><b>Existing due to collect</b><b>{money(principalLimit)}</b></span><span><b>Interest added</b><b>{money(addedInterest)}</b></span><strong><span>Total payable</span>{money(collectionLimit)}</strong><small>{historical?"Interest calculated separately":unverifiedInterest?"Based on current unpaid balance":"Interest assessed separately from sales."}</small></div>}
      {(!paymentEntrySnapshot&&(historical||addedInterest>0||interestCharges.length>0))&&<div className="ag-cp-payment-split"><b>Payment breakdown</b><span>Principal paid now <strong>{money(accountBreakdown.rows.find(r=>r.key==="bills")?.applied??0)}</strong></span><span>Interest paid now <strong>{money(interestApplied)}</strong></span>{(accountBreakdown.rows.find(r=>r.key==="other")?.applied??0)>0&&<span>Other dues paid <strong>{money(accountBreakdown.rows.find(r=>r.key==="other")!.applied)}</strong></span>}<hr/><span>Remaining bill principal <strong>{money(accountBreakdown.rows.find(r=>r.key==="bills")?.after??0)}</strong></span><span>Remaining interest <strong>{money(accountBreakdown.rows.find(r=>r.key==="interest")?.after??0)}</strong></span>{(accountBreakdown.rows.find(r=>r.key==="other")?.after??0)!==0&&<span>Other account balance <strong>{money(accountBreakdown.rows.find(r=>r.key==="other")!.after)}</strong></span>}<span className="ag-cp-split-total">Total remaining <strong>{money(Math.max(0,plan.after))}</strong></span></div>}
      {separateCredits&&separateCredits.total>0&&<p className="ag-cp-unverified">Separate firm credit: {[...separateCredits.availableByFirm].filter(([,v])=>v>0).map(([f,v])=>f+" "+money(v)).join(" · ")}. Does not reduce other firms’ unpaid bills.</p>}{scopeActive&&<div className="ag-cp-scope-summary"><small>{lockedInvoice?"Invoice "+text(lockedInvoice.no):collectionPeriodLabel(billScope)}{sourceFirm?" · "+sourceFirm:""} · {scopeSelection.count} {scopeSelection.count===1?"bill":"bills"}</small><strong>{money(scopeSelection.due)}</strong><span>Selected balance after payment: <b>{money(Math.max(0,scopeSelection.due+addedInterest-(amountValid?value:0)))}</b></span>{scopeSelection.due>collectionLimit&&<small>Collectable capped at {money(collectionLimit)} by account balance.</small>}{!lockedInvoice&&<button type="button" className="ag-btn ag-btn-outline" onClick={selectWholeAccount}>Use whole account instead</button>}</div>}
      <div className="ag-cp-fields"><label><span><CalendarDays size={14}/> Payment date *</span><MuseDatePicker label="Receipt date" value={receiptDate} onChange={v=>{setReceiptDate(v);if(scopeActive)selectScope(billScope,sourceFirm,v);}}/></label><label><span><Landmark size={14}/> Payment method *</span><MuseSelect label="Payment mode" value={mode} options={historical?["Cash","UPI","Card","Bank transfer","Cheque",{value:CROP_MODE,label:"Crop Settlement (saved purchase)"}]:props.cropPurchase?[{value:CROP_MODE,label:"Crop purchase / settlement"}]:["Cash","UPI","Card","Bank transfer","Cheque",{value:CROP_MODE,label:"Crop Settlement (saved purchase)"}]} onChange={v=>{setMode(v);setAllowAdvance(false);setCropAmount("");setCropVoucherId("");}}/></label>{!paddyMode&&<label className="ag-cp-wide"><span>{mode==="Cash"?"Reference (optional)":historical?"Payment transaction reference (optional)":"Bank / UPI / cheque reference"}</span><input value={reference} onChange={e=>{setReference(e.target.value);}} placeholder="Actual external reference"/></label>}</div>
      {!paddyMode?<div className="ag-cp-payment">
        <label><span>Amount received (₹) <strong className="ag-fl-required">*</strong></span><input aria-label="Amount received" inputMode="decimal" value={amount} onChange={e=>{setAmount(e.target.value);setAllowAdvance(false);}}/></label>
        <div className="ag-cp-quick">{[["Full due",collectionLimit],["Half",roundMoney(collectionLimit/2)],["₹5,000",5000],["₹10,000",10000]].map(([label,n])=><button type="button" key={label} disabled={scopeActive&&Number(n)>collectionLimit} aria-pressed={value===n} onClick={()=>{setAmount(String(n));setAllowAdvance(false);}}>{label}</button>)}</div>
      </div>:<section className="ag-paddy-form"><header><Wheat size={17}/><b>Saved crop purchase</b><small>Non-cash settlement</small></header>
      <div className="ag-paddy-inputs"><label className="ag-paddy-wide"><span>Purchase voucher *</span><select aria-label="Available crop purchase" value={chosenCrop?.id||""} onChange={e=>{setCropVoucherId(e.target.value);setCropAmount("");if(historical){const v=availablePurchases.find(v=>v.id===e.target.value);if(v)selectScope(billScope,text(v.sourceFirm));}}}>{!availablePurchases.length&&<option value="">No available purchases</option>}{availablePurchases.map(v=><option key={v.id} value={v.id}>{text(v.no)}{historical?" · "+text(v.sourceFirm):""} · {money(cropIntakeBalance(api.store,v).available)}</option>)}</select></label></div>
      {chosenCrop&&originalCrop?<><div className="ag-paddy-summary">{originalCrop.lots.map((l,i)=><span key={i}>{l.crop} · {l.details.variety} <b>{l.details.netKg} kg · {l.details.bagCount??0} bags · {money(l.rate)}/{l.unit}</b></span>)}<span>Company / mill <b>{[...new Set(originalCrop.lots.map(l=>l.details.company||"Not recorded"))].join(", ")}</b></span><span>Purchase slip <b>{originalCrop.slip}</b></span><span>Net crop value <b>{money(originalCrop.net)}</b></span><span>Available before adjustment <b>{money(available)}</b></span></div>
      <div className="ag-paddy-inputs"><label className="ag-paddy-wide"><span>Amount to adjust ₹ *</span><input aria-label="Crop settlement amount" inputMode="decimal" value={cropAmount===""?String(maxCrop):cropAmount} onChange={e=>setCropAmount(e.target.value)}/></label></div><div className="ag-paddy-summary"><span>Remaining farmer due <b>{money(Math.max(0,effectiveBalance-(amountValid?value:0)))}</b></span><span className="ag-paddy-payable">Voucher available afterward <b>{money(Math.max(0,available-(amountValid?value:0)))}</b></span></div>{!amountValid&&<small className="ag-cp-unverified">Enter an amount up to {money(maxCrop)}. For a clear account, record the farmer payout in Crop Purchases.</small>}</>:<p>No saved crop purchase is available for this farmer.</p>}
      <button className="ag-btn ag-btn-outline" onClick={()=>{onClose();props.go("crop-purchases",true,{cropEntry:true,cropFarmerId:customer.id});}}>+ New crop purchase</button><small>Original crop details auto-load. Adjustment never counts as cash received; remaining value stays available for later settlement or payout.</small></section>}


      {repeatWarning&&<label className="ag-cp-unverified"><span><input aria-label="Confirm separate payment" type="checkbox" checked={repeatConfirmedKey===repeatKey} onChange={e=>setRepeatConfirmedKey(e.target.checked?repeatKey:"")}/> Confirm this is another genuine payment, not the same one entered twice.</span></label>}
      {ackEnabled&&<ReceiptAcknowledgementPanel method={ackMethod} draft={ackDraft} statementKey={ackKey} valid={valid&&amountValid&&(!plan.advance||allowAdvance)&&(!historical||!!historicalAckPreview)} received={num(ackStatement.amount)} before={num(ackStatement.balanceBefore)} interest={num(ackStatement.assessmentInterest)} remaining={num(ackStatement.balanceAfter)} onMethod={setAckMethod} onDraft={setAckDraft}/>}
      <ReceiptDocuments value={attachments} onChange={setAttachments} onBusy={setUploading}/>
      {seasonClose&&<section className="ag-cp-payment-split"><b>Season settlement · selected bills</b><label><span>Discount allowed (₹)</span><input aria-label="Season discount" inputMode="decimal" value={seasonDiscount} onChange={e=>setSeasonDiscount(e.target.value)}/></label><label><span><input type="checkbox" checked={writeOff} onChange={e=>setWriteOff(e.target.checked)}/> Write off remaining selected bill principal</span></label><label><span>Next payment promised by (optional)</span><MuseDatePicker label="Next payment promised by" value={promiseDate} onChange={setPromiseDate} max={null} min={receiptDate} allowClear jumpMonths/></label>{seasonQuote&&!seasonQuote.problem&&<><span>Discount / write-off <strong>{money(seasonQuote.discount+seasonQuote.writtenOff)}</strong></span>{seasonQuote.allocations.slice(0,8).map(a=><span key={a.invoiceId}>{a.no} · {a.sourceFirm}<strong>{money(a.amount)} · Due {money(a.dueAfter)}</strong></span>)}<span className="ag-cp-split-total">Final farmer balance <strong>{money(seasonQuote.after)}</strong></span></>}<small>Unpaid bills keep their original numbers and dates. Only selected bill principal can be discounted, never cash lent or uncollected interest.</small></section>}
      <label className="ag-cp-note"><span>Note (optional)</span><input value={note} onChange={e=>{setNote(e.target.value);}} placeholder="Add payment note"/></label>
      {!seasonClose&&plan.advance>0&&<label><span><input type="checkbox" checked={allowAdvance} onChange={e=>{setAllowAdvance(e.target.checked);}}/> Confirm {money(plan.advance)} as account credit</span></label>}
      {!paddyMode&&!amountValid&&amount!==""&&<p role="alert" className="ag-cp-unverified">{scopeActive&&Number(amount)>collectionLimit?"Amount exceeds selected principal plus interest.":"Enter a positive payment amount (up to 2 decimals) and valid date."}</p>}

      <div className="ag-cp-side-reconcile">{canPreviewBills?<details className="ag-cp-reconcile ag-cp-reconcile-collapse" aria-label="Whole account payment breakdown"><summary><b><Scale size={15}/> Account breakdown <ChevronDown size={13}/></b><span>Bills {money(accountBreakdown.rows.find(r=>r.key==="bills")?.before??0)} · Interest / other {money(roundMoney(balance-(accountBreakdown.rows.find(r=>r.key==="bills")?.before??0)))}</span><strong>Due {money(Math.abs(accountBreakdown.total.before))}{accountBreakdown.total.before<0?" Cr":""} · Applied {money(accountBreakdown.total.applied)} · After {money(Math.abs(accountBreakdown.total.after))}{accountBreakdown.total.after<0?" Cr":""}</strong></summary><header><b><Scale size={15}/> Account payment breakdown</b><small>All seasons · includes non-invoice balances</small></header><table><thead><tr><th>Account component</th><th>Due before</th><th>Applied now</th><th>Due after</th></tr></thead><tbody>{accountBreakdown.rows.map(r=><tr key={r.key}><td>{r.label}</td><td>{r.before<0?money(-r.before)+" Cr":money(r.before)}</td><td>{money(r.applied)}</td><td>{r.after<0?money(-r.after)+" Cr":money(r.after)}</td></tr>)}</tbody><tfoot><tr><th>Total account</th><th>{accountBreakdown.total.before<0?money(-accountBreakdown.total.before)+" Cr":money(accountBreakdown.total.before)}</th><th>{money(accountBreakdown.total.applied)}</th><th>{accountBreakdown.total.after<0?money(-accountBreakdown.total.after)+" Cr":money(accountBreakdown.total.after)}</th></tr></tfoot></table>{cashLentVouchers.length>0&&<details className="ag-cp-loan-vouchers" open={cashLentVouchers.length===1?true:undefined}><summary><Banknote size={14}/> Cash lent vouchers ({cashLentVouchers.length}) <b>{money(cashLentVouchers.reduce((n,r)=>n+r.amount,0))} original principal</b></summary><div>{cashLentVouchers.map(r=><div key={r.id}><b>{r.no}</b><span>{date(r.date)||"Date not recorded"}{r.mode?" · "+r.mode:""}{r.reason?" · "+r.reason:""}</span><strong>{money(r.amount)}</strong>{r.interestRate>0&&<small className="ag-cp-loan-estimate">{r.interestRate}% {r.interestPeriod.toLowerCase()} · {r.estimate?money(r.estimate.interest)+" estimated interest / "+r.estimate.days+" days":"Estimate unavailable"}<em>Not added to due · assumes no repayments</em></small>}</div>)}</div></details>}{accountBreakdown.rows.some(r=>r.key==="other")&&<small>Non-invoice dues are separate from sales. Loan vouchers show original principal, not individual outstanding balances.</small>}</details>:<div className="ag-cp-unverified">Recorded bill due {money(historicalBillDue)} · Account balance {money(Math.abs(balance))}{balance<0?" Cr":""}. No bill allocations inferred until reconciled.</div>}</div>
      {historical&&Math.abs(historicalVariance)>.005&&<div className="ag-cp-unverified">Balance difference to review: {money(historicalVariance)}. Payments are linked to recorded dues only. Any amount on account is shown separately; this difference is preserved for reconciliation.</div>}
      </aside>}
    </>}
    </div>
  </Frame>;
}
