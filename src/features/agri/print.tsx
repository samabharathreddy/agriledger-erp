import {sourceAccountDebits} from "./vyapar-account-debits";
import {paddyPurchaseEvents,paddyKgByFarmer,paddyTonnesLabel} from "./farmer-paddy-tonnes";
import {sourceReceiptBalance} from "./historical-receipt-scope";
import {hasActiveRateCorrections,invoiceRateSummary} from "./format";
import {privateRasterImage} from "./private-media";
import {groupedReceiptInterest} from "./ledger-interest";
import {PaymentReceiptSheet} from "./receipt-print-sheet";
import {historicalReceiptSourceLabel,receiptPrintData,receiptLabel,receiptBankFields,receiptPrintQr,RECEIPT_LANGUAGES,type ReceiptLanguage,type ReceiptPrintData} from "./receipt-print-model";
import "./shared-print-layouts.css";
import "./single-bill-print.css";
import {receiptAcknowledgementOf,type ReceiptAcknowledgement} from "./receipt-acknowledgement";
import {cropIntakeOf,INTAKES} from "./crop-intake-model";
import { paddyOf, cropName, cropAllocationIndex, isPaddyReceipt } from "./paddy-settlement";
import { isHistoricalPaymentIn } from "./vyapar-test-data";
import { FarmerAllBillsSheet, FarmerAllBillsSummary } from "./farmer-all-bills-sheet";
import type { FarmerBillsPrintModel } from "./farmer-all-bills-print";
import { returnLedgerCredit,returnRegisterAmount,RETURN_SETTLEMENT_COLUMNS } from "./return-plan";
import { invoiceCashReceived, invoiceAccountAfter, ledgerChronologicalCompare, ledgerBill } from "./farmer-ledger-model";
import { Printer, X, RectangleHorizontal, RectangleVertical } from "lucide-react";
import { Fragment, useEffect, useRef, useState } from "react";
import {MuseSelect} from "./muse-controls";
import { createPortal } from "react-dom";
import { date, dueOf, inWords, inWordsExact, lineTax, lineTaxable, linesOf, maskAadhaar, money, num, text, todayIso, totalsOf , displayPartyName } from "./format";
import type { Column, Line, ModuleDef, Row, Store } from "./types";
import { cellText } from "./ui";
import { DEMO_BANK, DEMO_QR_DATA, DEMO_PAYMENT_LABEL } from "./invoice-bank-demo";
import { invoiceBatchPreview, paymentReceiptPreview, type InvoiceLayoutOptions } from "./invoice-pdf";
import { PRINT_DESIGNS,PRINT_DESIGN_LABELS,PRINT_DESIGN_DESCRIPTIONS,printLayoutId,invoiceDesignNumber } from "./invoice-designs";
import { gReferenceSyntax } from "./ginvoice";
import {CollectionPrintLayout,COLLECTION_PRINT_DESCRIPTIONS,collectionPrintDesign} from "./collection-print-layout";
import {historicalInvoiceDoc,deliveryChallanTable} from "./historical-invoice-doc";
import {collectionPrintSourceShop} from "./payment-workspace";
export { PRINT_DESIGNS } from "./invoice-designs";

/**
 * Everything that can be printed is described as one PrintDoc. The same sheet
 * then draws a tax invoice, a challan, a voucher, a statement or a plain list.
 */
export interface PrintDoc {
  title: string;
  purchaseBill?: boolean;
  deliveryChallan?: boolean;
  sourceInvoice?: Row;
  /** Read-only ledger bill pack, displayed and printed from the same projection. */
  farmerBills?: FarmerBillsPrintModel;
  /** Compact collection bill register: preserve all columns on A4/A5 landscape. */
  collectionList?: true;
  collectionSingleBill?: true;
  collectionAccountSummary?:[string,string][];
  collectionAccountFirm?:string;
  collectionFirmId?: string;
  collectionHistorical?: boolean;
  collectionOutstanding?: number;
  collectionItems?: {index:number;product:string;batch:string;mfg?:string;expiry?:string;company?:string;quantity:number|null;unit:string;rate:number|null;amount:number|null}[][];
  documentKind?: "challan" | "g-invoice" | "credit-note" | "cash-lent" | "historical-source";
  sourceReferenceFirm?:string;
  number?: string;
  date?: string;
  partyLabel?: string;
  partyName?: string;
  partyLines?: string[];
  /** Small label and value pairs under the title, e.g. "Paid by: UPI". */
  meta?: [string, string][];
  lines?: Line[];
  /** Delivery challans list goods only, with no rates or amounts. */
  hidePrices?: boolean;
  /** Rows between the items total and the grand total, e.g. discount or freight. */
  adjustments?: [string, number][];
  total?: number;
  paid?: number;
  cropAdjusted?:number;
  outstanding?: number;
  returnedAmount?: number;
  previousBalance?: number;
  advanceApplied?: number;
  settlementDiscount?: number;
  settlementWriteOff?: number;
  accountAfter?:number;
  /** For receipts and vouchers: one sentence, the amount, and a few facts. */
  voucher?: { sentence: string; amount: number; rows: [string, string][] };
  /** For statements and lists: a ready-made table. `right` lists right-aligned column numbers. */
  table?: { head: string[]; rows: string[][]; right: number[]; foot?: string[] };
  note?: string;
  /** Summary box under a list table: label/value rows. */
  summary?: [string, string][];
  /** Who signs at the bottom left. Left out for plain lists. */
  receiver?: string;
  farmerAcknowledgement?:ReceiptAcknowledgement;
  paymentReceipt?:ReceiptPrintData;
  /** Receipt-only firm profile, selected by recorded identity rather than active workspace. */
  receiptShop?:Row;
  /** "Original", "Duplicate" or "Triplicate", printed under the title. */
  copy?: string;
  /** Sale to another state: one IGST column instead of CGST and SGST. */
  igst?: boolean;
  /** False for a no-GST bill: print as a bill of supply without GST columns/rows. */
  gstEnabled?: boolean;
}

const shopOf = (store: Store): Row | undefined => (store.shop ?? [])[0];

export type PrintOptions=InvoiceLayoutOptions;

/** Keep payment instructions within the app. Only a configured uploaded QR is used;
 * automatic remote QR services must never receive shop identifiers or invoice amounts. */
export const autoQrUrl = (_shop: Row | undefined, _amount?: number, _note?: string): string => "";
 
const customerLines = (store: Store, name: unknown): string[] => {
  const party = (store.customers ?? []).find((row) => row.name === name);
  if (!party) return [];
  return [
    [party.village, party.mandal, party.district].map(text).filter(Boolean).join(", "),
    party.phone ? `Phone ${text(party.phone)}` : "",
    party.gstin ? `GSTIN ${text(party.gstin)}` : "",
  ].filter(Boolean);
};

/** Same-name farmers are not interchangeable on customer receipts. */
const receiptPartyLines=(store:Store,row:Row):string[]=>{
 const id=text(row.sourcePartyId||row.historicalCustomerId||row.customerId),parties=store.customers??[],matches=parties.filter(p=>p.name===row.customer);
 const party=id?parties.find(p=>p.id===id):matches.length===1?matches[0]:undefined;
 return party?[[party.village,party.mandal,party.district].map(text).filter(Boolean).join(", "),party.phone?"Phone "+text(party.phone):""].filter(Boolean):[];
};
const receiptShopOf=(store:Store,row:Row):Row=>{
 const shops=store.shop??[];
 if(row.sourceImport===true||row.historicalTest===true){
  const name=text(row.historicalSourceFirm||row.sourceFirm).trim();
  const profile=name?collectionPrintSourceShop(name,shops):undefined;
  return profile?{...profile,shopName:name,signature:undefined}:{id:"receipt-source",shopName:name||"Firm not recorded"};
 }
 const id=text(row.firmId)||"main",matches=shops.filter(s=>(text(s.firmId)||"main")===id);
 return matches.length===1?matches[0]:{id:"receipt-firm",shopName:text((store.firms??[]).find(f=>f.id===id)?.name)||"Firm not recorded"};
};
const supplierLines = (store: Store, name: unknown): string[] => {
  const party = (store.suppliers ?? []).find((row) => row.name === name);
  if (!party) return [];
  return [
    [party.city, party.state].map(text).filter(Boolean).join(", "),
    party.phone ? `Phone ${text(party.phone)}` : "",
    party.gstin ? `GSTIN ${text(party.gstin)}` : "",
  ].filter(Boolean);
};

/** Builds the printable document for one record, or null when that module has no print. */
export const buildDoc = (moduleId: string, row: Row, store: Store, variant?: "challan"): PrintDoc | null => {
  const base = { number: text(row.no), date: text(row.date), lines: linesOf(row), total: totalsOf(row).total };
  const toCustomer = { partyLabel: "Billed to", partyName: displayPartyName(row.customer), partyLines: customerLines(store, row.customer) };
  const toSupplier = { partyLabel: "Supplier", partyName: text(row.supplier), partyLines: supplierLines(store, row.supplier) };
  const discount: [string, number][] = [
    ...(num(row.discount) ? [["Discount", -num(row.discount)] as [string, number]] : []),
    ...(num(row.interest) ? [["Interest", num(row.interest)] as [string, number]] : []),
  ];

  switch (moduleId) {
    case "sales-invoices":
      if(row.sourceImport===true)return historicalInvoiceDoc(row,store,variant==="challan"?"challan":"bill");
      if (variant === "challan") {
        return { ...base, ...toCustomer, sourceInvoice:{...row,__printKind:"challan"}, lines:undefined,table:deliveryChallanTable(row),deliveryChallan:true, documentKind:"challan", title: row.status==="Cancelled"?"Delivery challan (cancelled)":"Delivery challan preview", partyLabel:"Deliver to", partyName:text(row.billTo||row.customer), partyLines:[text(row.deliveryAddress||row.shippingAddress||row.shipToAddress),...customerLines(store,row.customer).filter(v=>!v.startsWith("GSTIN")),row.phone?`Phone ${text(row.phone)}`:""].filter(Boolean), hidePrices:true, total:undefined, gstEnabled:false, meta:[["Against invoice",text(row.no)],["Transporter",text(row.transporter)],["Vehicle",text(row.vehicleNo)],["Delivery location",text(row.deliveryLocation)],["Status",row.status==="Cancelled"?"Cancelled":"Preview only"]], note:"Goods list from original invoice. Preview only; not a payment request.", receiver:undefined };
      }
      return {
        ...base,
        ...toCustomer,
        sourceInvoice: row,
        // A counter sale can carry the buyer's own name and phone instead of "Walk-in customer".
        ...(row.billTo ? { partyName: text(row.billTo) } : {}),
        ...(row.billTo || row.phone ? { partyLines: [...new Set([row.phone ? `Phone ${text(row.phone)}` : "", ...customerLines(store, row.customer)].filter(Boolean))] } : {}),
        title: row.gstEnabled === false ? (row.status === "Cancelled" ? "Bill of supply (cancelled)" : hasActiveRateCorrections(row)?"Corrected bill of supply":"Bill of supply") : row.status === "Cancelled" ? "Tax invoice (cancelled)" : "Tax invoice",
        gstEnabled: row.gstEnabled !== false,
        copy: text(row.copies || row.copy),
        igst: Boolean(row.placeOfSupply) && row.placeOfSupply !== text(shopOf(store)?.state),
        meta: [["Sale type", text(row.saleType)], ["Payment at billing", text(row.payMode)], ["Place of supply", text(row.placeOfSupply)], ["Copy", text(row.copy) || text(row.copies)], ["Biller", text(row.biller)], ["Time", text(row.time)]],
        adjustments: [...discount, ...(num(row.freight) ? [["Transport / Delivery", num(row.freight)] as [string, number]] : [])],
        paid: invoiceCashReceived(row),
        cropAdjusted:cropAllocationIndex([row],store.receipts??[]).get(row.id)?.amount??0,
        advanceApplied:num(row.advanceApplied),settlementDiscount:num(row.settlementDiscount),settlementWriteOff:num(row.settlementWriteOff),accountAfter:invoiceAccountAfter(row)??undefined,
        outstanding: dueOf(row),
        returnedAmount: num(row.returnedAmount),
        previousBalance: row.previousBalance != null ? num(row.previousBalance) : Math.max(0, num((store.customers ?? []).find((c) => c.name === row.customer)?.balance) - dueOf(row)),
        note: text(row.notes),
        receiver: "Customer's signature",
      };
    case "e-invoices": {const recorded=row.status==="Portal reference recorded"&&gReferenceSyntax(row),printRow=recorded?row:{...row,irn:undefined,ackNo:undefined,ackDate:undefined};
      return { ...base, ...toCustomer, sourceInvoice:{...printRow,__printKind:"g-invoice"},documentKind:"g-invoice",number:text(row.invoiceNo||row.no),title:row.status==="Cancelled"?"G-Invoice (cancelled)":recorded?"G-Invoice (portal reference recorded locally)":"G-Invoice draft - not registered",partyLabel:"Buyer shop",partyName:text(row.buyerName||row.customer),gstEnabled:true,
        meta: [["Against invoice", text(row.invoiceNo)], ["Supply type", text(row.supplyType)], ["Buyer GSTIN", text(row.buyerGstin) || "URP"], ["Seller GSTIN", text(row.sellerGstin)], ["Place of supply", text(row.placeOfSupply)], ["Reverse charge", row.reverseCharge ? "Yes" : "No"], ["Transporter", text(row.transporter)], ["Vehicle", text(row.vehicleNo)], ["e-Way bill", text(row.ewayBillNo)], ["IRN", recorded?text(row.irn):"Not recorded"], ["Ack number", recorded?text(row.ackNo):""], ["Ack date", recorded?date(row.ackDate):""], ["Status", text(row.status)]],
        adjustments: [...(num(row.discount) ? [["Discount", -num(row.discount)] as [string, number]] : []), ...(num(row.freight) ? [["Freight and other charges", num(row.freight)] as [string, number]] : [])],
        note:[recorded?"Portal reference recorded locally; independently verify registration.":"DRAFT / NOT REGISTERED - no valid external IRN recorded.",text(row.notes)].filter(Boolean).join(" "), receiver:"Buyer's acknowledgement" };}
    case "estimates":
      return { ...base, ...toCustomer, title: "Estimate", partyLabel: "Prepared for", meta: [["Valid till", date(row.validTill)]], adjustments: discount, note: text(row.notes) || "This is an estimate, not a tax invoice. Prices hold until the valid-till date.", receiver: "Customer's signature" };
    case "sales-returns": {const original=(store["sales-invoices"]??[]).find(s=>s.id===row.invoiceId||s.no===row.invoiceNo);const gstEnabled=typeof row.gstEnabled==="boolean"?row.gstEnabled:typeof original?.gstEnabled==="boolean"?original.gstEnabled:linesOf(row).some(l=>num(l.gst)>0);return { ...base, ...toCustomer,sourceInvoice:{...row,gstEnabled,placeOfSupply:row.placeOfSupply||original?.placeOfSupply,sellerGstin:row.sellerGstin||original?.sellerGstin,buyerGstin:row.buyerGstin||original?.buyerGstin,__printKind:"credit-note"},documentKind:"credit-note",gstEnabled,title:row.status==="Reversed"?"Credit note — REVERSED":row.status==="Cancelled"?"Credit note (cancelled)":"Credit note",partyLabel:"Returned by", meta:[["Against invoice",text(row.invoiceNo)],["Reason",text(row.reason)],["Settled by",text(row.refundMode)],["Reference",text(row.refundReference)],["Restock",row.restock===undefined?"":row.restock?"Yes - saleable stock":"No"],["Status",text(row.status)],...([["dueReduction","Invoice due reduced"],["creditAmount","Credit carried to ledger"],["refundAmount","Refund recorded"],["dueAfter","Original invoice due after"]] as const).filter(([key])=>row[key]!==undefined&&row[key]!==null).map(([key,label])=>[label,money(row[key])] as [string,string])], note:row.status==="Reversed"?"Reversed original credit note; retained for history only, not an active credit or refund.":row.historicalReturn===true?"Imported test-data return; not an issued GST credit note.":"Credit note for the linked sale; not a payment request.",receiver:"Customer's acknowledgement" };}
    case "purchase-orders":
      return { ...base, ...toSupplier, title: "Purchase order", partyLabel: "To", meta: [["Expected delivery", date(row.expectedDate)]], note: text(row.terms), receiver: "Supplier's acceptance" };
    case "goods-receipts":
      return { ...base, ...toSupplier, title: "Goods receipt note", partyLabel: "Received from", meta: [["Purchase order", text(row.poNo)], ["Supplier invoice", text(row.supplierInvoiceNo)], ["Vehicle", text(row.vehicleNo)], ["Received by", text(row.receivedBy)]], note: text(row.notes), receiver: "Driver's signature" };
    case "purchase-bills":
      return { ...base, ...toSupplier, title: "Purchase bill", purchaseBill:true, meta: [["Supplier bill number", text(row.billNo)], ["Goods receipt", text(row.grnNo)], ["Pay by", row.dueDate?date(row.dueDate):""], ["Status",text(row.status)]], adjustments: num(row.freight) ? [["Freight and other charges", num(row.freight)]] : [], paid: num(row.paid), receiver:"Supplier acknowledgement" };
    case "purchase-returns":
      return { ...base, ...toSupplier, title: "Debit note", partyLabel: "Returned to", number: text(row.debitNoteNo) || text(row.no), meta: [["Against bill", text(row.billNo)], ["Reason", text(row.reason)]], receiver: "Supplier's signature" };
    case "receipts":
      if(isHistoricalPaymentIn(row))return {
        title:"Payment receipt",number:text(row.no)||"Not recorded",date:text(row.date),partyLabel:"Received from",
        partyName:displayPartyName(row.customer),partyLines:receiptPartyLines(store,row),
        receiptShop:receiptShopOf(store,row),paymentReceipt:receiptPrintData(row),receiver:"Farmer's signature",
      };
      {const linked=row.cropIntakeId?(store[INTAKES]??[]).find(v=>v.id===row.cropIntakeId):undefined;const intake=linked&&cropIntakeOf(linked);if(linked&&intake)return {sourceReferenceFirm:row.historicalTest===true?text(row.historicalSourceFirm):undefined,title:(row.historicalTest===true?"Crop settlement receipt — TEST ONLY":"Crop settlement receipt")+(row.status==="Reversed"?" (REVERSED)":""),number:text(row.no),date:text(row.date),partyLabel:"Farmer",partyName:displayPartyName(row.customer),voucher:{sentence:"Non-cash adjustment against saved crop purchase",amount:num(row.amount),rows:[["Purchase voucher",text(linked.no)],["Weighment slip",intake.slip],["Original purchase value",money(intake.net)],["Applied through this receipt",money(row.amount)],...(num(row.assessmentInterest)>0?[["New interest assessed",money(row.assessmentInterest)] as [string,string]]:[]),...(num(row.interestPaid)>0?[["Interest adjusted (non-cash)",money(row.interestPaid)] as [string,string]]:[]),["Principal adjusted",money(row.principalPaid)],["Farmer due after adjustment",money(sourceReceiptBalance(row)?.after??(row.seasonSettlement?row.balanceAfter:paddyOf(row)?.remainingDue??row.balanceAfter))],...(Array.isArray(row.ledgerAllocation)?(row.ledgerAllocation as {no:string;amount:number}[]).map(a=>[a.no,money(a.amount)] as [string,string]):[])]},note:"No cash received. Original crop voucher is separate.",receiver:"Farmer's signature"};const p=paddyOf(row);if(p)return {title:cropName(p)+" purchase / settlement voucher"+(row.status==="Reversed"?" (REVERSED)":""),number:text(row.no),date:text(row.date),partyLabel:"Farmer",partyName:displayPartyName(row.customer),partyLines:customerLines(store,row.customer),voucher:{sentence:row.status==="Reversed"?"REVERSED — original record only; no active payment":"Crop received from farmer; non-cash adjustment and separate payout",amount:p.offset,rows:[["Weighing / purchase slip",p.slip],["Crop weight",String(p.quantity)+" "+p.unit],["Rate per "+p.unit,money(p.rate)],["Gross crop value",money(p.gross)],["Deductions",money(p.deduction)+(p.deductionReason?" · "+p.deductionReason:"")],["Net crop value",money(p.net)],["Debt adjusted",money(p.offset)],...(num(row.assessmentInterest)>0?[["New interest assessed",money(row.assessmentInterest)] as [string,string]]:[]),...(num(row.interestPaid)>0?[["Interest adjusted (non-cash)",money(row.interestPaid)] as [string,string]]:[]),["Farmer due after adjustment",money(p.remainingDue)],["Farmer payout",money(p.payout)+" · "+p.payoutStatus],...(p.payoutStatus==="Paid"?[["Payout date",date(p.payoutDate)],["Payout mode",text(p.payoutMode)],["Payout reference",text(p.payoutReference)]] as [string,string][]:[]),...(Array.isArray(row.ledgerAllocation)?(row.ledgerAllocation as {no:string;amount:number}[]).map(a=>[a.no,money(a.amount)] as [string,string]):[])]},note:"Crop receipt / debt adjustment only; not a sales invoice or a cash collection. "+text(row.notes),receiver:"Farmer's signature"};}
      return {
        title: (row.historicalTest===true?"Payment receipt — TEST ONLY":row.loanPosting?"Cash loan repayment receipt":"Payment receipt")+(row.status==="Reversed"?" (REVERSED)":""),
        paymentReceipt:receiptPrintData(row),receiptShop:receiptShopOf(store,row),
        sourceReferenceFirm:historicalReceiptSourceLabel(row),
        number: text(row.no),
        date: text(row.date),
        partyLabel: "Received from",
        partyName: displayPartyName(row.customer),
        partyLines: receiptPartyLines(store,row),
        voucher: { sentence: `Received with thanks from ${displayPartyName(row.customer)}`, amount: num(row.amount), rows: [["Mode", text(row.mode)], ["Reference", text(row.reference)], ...(typeof row.balanceBefore==="number"?[
          ["Previous account balance",num(row.balanceBefore)<0?money(-num(row.balanceBefore))+" Cr":money(row.balanceBefore)],
          ["Interest charged",money(num(row.assessmentInterest))],
          ["Total payable",money(num(row.totalDueBefore))],
          ["Principal paid",money(num(row.principalPaid))],
          ["Interest paid",money(num(row.interestPaid))],
          ...(typeof row.interestDueAfter==="number"?[["Remaining interest",money(num(row.interestDueAfter))],["Remaining non-interest balance",money(num(row.balanceAfter)-num(row.interestDueAfter))]]:[]),
          ["Other dues paid",money(num(row.otherDuePaid))],
          ["Amount received",money(num(row.amount))],
          ["Remaining account balance",num(row.balanceAfter)<0?money(-num(row.balanceAfter))+" Cr":money(num(row.balanceAfter))]
        ] as [string,string][]:[["Previous / remaining due","Not recorded in original receipt"]] as [string,string][]), ...(Array.isArray(row.ledgerAllocation)?(row.ledgerAllocation as {no:string;amount:number}[]).map(a=>[a.no,money(a.amount)] as [string,string]):[["Invoice allocation",text(row.againstInvoice)||"Not recorded"]] as [string,string][]), ...(Array.isArray(row.attachments)&&row.attachments.length?[["Documents",String(row.attachments.length)] as [string,string]]:[])] },
        note: text(row.notes),
        receiver: "Farmer's signature",
        farmerAcknowledgement:receiptAcknowledgementOf(row),
      };
    case "supplier-payments":
      return {
        title: "Payment voucher",
        number: text(row.no),
        date: text(row.date),
        partyLabel: "Paid to",
        partyName: text(row.supplier),
        partyLines: supplierLines(store, row.supplier),
        voucher: { sentence: `Paid to ${text(row.supplier)}`, amount: num(row.amount), rows: [["Mode", text(row.mode)], ["Reference", text(row.reference)], ["Against bill", text(row.againstBill) || "Advance"]] },
        note: text(row.notes),
        receiver: "Receiver's signature",
      };
    case "cash-advances":
      return {
        title: row.historicalTest===true?"Cash Lent Voucher — TEST ONLY":"Cash Lent Voucher",
        sourceReferenceFirm:row.historicalTest===true?text(row.sourceFirm):undefined,
        documentKind:"cash-lent",gstEnabled:false,
        number: text(row.no),
        date: text(row.date),
        partyLabel: "Given to",
        partyName: displayPartyName(row.customer),
        partyLines: customerLines(store, row.customer).filter(v=>!v.startsWith("GSTIN")),
        voucher: { sentence: row.status==="Reversed"?"Reversed — no amount due from this voucher":`Cash lent to ${displayPartyName(row.customer)}, added to the amount due`, amount: num(row.amount), rows: [["Posting", "Farmer ledger debit (principal)"], ["Mode", text(row.mode)], ["Reference",text(row.reference)], ["Reason", text(row.reason)], ["To be returned by", row.returnBy ? date(row.returnBy) : ""], ["Agreed simple interest",num(row.interestRate)>0?`${num(row.interestRate)}% ${text(row.interestPeriod).toLowerCase()}; separate settlement`:"Not recorded"]] },
        note: text(row.notes),
        receiver: "Receiver's signature",
      };
    case "settlements":
      return {
        title: row.historicalSeasonClosure===true?"Season settlement — TEST ONLY"+(row.status==="Reversed"?" (REVERSED)":""):"Season settlement",
        sourceReferenceFirm:row.historicalSeasonClosure===true?text(row.historicalSourceFirm)||"Multiple source firms":undefined,
        number: text(row.no),
        date: text(row.date),
        partyLabel: "Account of",
        partyName: displayPartyName(row.customer),
        partyLines: customerLines(store, row.customer),
        meta: [["Season", text(row.season)], ["Paid by", text(row.mode)]],
        table: {
          head: ["Particulars", "Amount"],
          rows: [
            [row.historicalSeasonClosure===true?"Amount due before settlement (account)":"Amount due before settlement", money(row.dueBefore)],
            ...(typeof row.selectedDueBefore==="number"?[["Selected bills including interest",money(row.selectedDueBefore)]]:[]),
            ...(num(row.interest) ? [["Add: interest for late payment", money(row.interest)]] : []),
            [isPaddyReceipt(row)?"Less: crop value adjusted (non-cash)":"Less: amount received now", money(row.received)],
            ...(num(row.discount) ? [["Less: discount allowed", money(row.discount)]] : []),
            ...(num(row.writtenOff) ? [["Less: written off", money(row.writtenOff)]] : []),
            ...(typeof row.selectedRemainingAfter==="number"?[["Selected balance remaining",money(row.selectedRemainingAfter)]]:[]),
          ],
          right: [1],
          foot: [row.historicalSeasonClosure===true?"Total farmer balance after settlement":num(row.carried) > 0 ? "Balance carried forward to next season" : "Balance", money(row.carried)],
        },
        note: [num(row.carried) > 0 && row.promiseDate ? `The customer has agreed to pay the balance by ${date(row.promiseDate)}.` : "", text(row.notes)].filter(Boolean).join(" "),
        receiver: "Customer's signature",
      };
    case "expenses":
      return {
        title: "Expense voucher",
        number: text(row.no),
        date: text(row.date),
        partyLabel: "Paid to",
        partyName: text(row.paidTo) || "—",
        voucher: { sentence: `Paid towards ${text(row.category).toLowerCase()}`, amount: num(row.amount), rows: [["Mode", text(row.mode)], ["Bill or voucher number", text(row.billNo)]] },
        note: text(row.notes),
        receiver: "Receiver's signature",
      };
    default:
      return null;
  }
};

/**
 * A plain "details" page for any record that has no document of its own
 * (a customer, a product, a licence…): every filled field, label beside value.
 * Photos are left out and Aadhaar is masked.
 */
export const detailDoc = (module: ModuleDef, row: Row): PrintDoc => {
  const rows: string[][] = [];
  (module.sections ?? []).forEach((section) =>
    section.fields.forEach((field) => {
      if (field.type === "image" || field.type === "lines") return;
      const value = row[field.key];
      if (value === undefined || value === "" || value === null) return;
      const shown =
        field.key === "aadhaarNo" ? maskAadhaar(value)
        : field.type === "money" ? money(value)
        : field.type === "date" ? date(value)
        : field.type === "toggle" ? (value ? "Yes" : "No")
        : `${text(value)}${field.type === "percent" ? "%" : field.unit ? ` ${field.unit}` : ""}`;
      rows.push([field.label, shown]);
    }),
  );
  const nameKey = module.numberKey ?? (module.columns ?? [])[0]?.key ?? "id";
  return { title: `${module.singular.charAt(0).toUpperCase()}${module.singular.slice(1)} details`, number: text(row[nameKey]), date: todayIso(), table: { head: ["Field", "Details"], rows, right: [] } };
};

/** A printable copy of whatever list is on screen, with the same columns. */
export const listDoc = (module: ModuleDef, rows: Row[], subtitle?: string): PrintDoc => {
  const columns: Column[] = module.columns ?? [];
  return {
    title: module.title,
    ...(module.id==="cash-advances"?{documentKind:"cash-lent" as const,gstEnabled:false}:{}),
    date: todayIso(),
    meta: subtitle ? [["Showing", subtitle]] : [],
    table: {
      head: columns.map((column) => column.label),
      rows: rows.map((row) => columns.map((column) => module.id==="sales-returns"&&column.key==="sourceFirm"&&!text(row.sourceFirm)?"Not recorded":module.id==="sales-returns"&&RETURN_SETTLEMENT_COLUMNS.includes(column.key as typeof RETURN_SETTLEMENT_COLUMNS[number])?returnRegisterAmount(row,column.key)===null?"—":money(returnRegisterAmount(row,column.key)):cellText(column, row))),
      right: columns.map((column, index) => (["money", "number", "linesTotal", "due"].includes(column.kind ?? "") ? index : -1)).filter((index) => index >= 0),
    },
    note: `${rows.length} ${rows.length === 1 ? "entry" : "entries"}`,
  };
};

export interface StatementEntry {
  date: string;
  what: string;
  added: number;
  settled: number;
  row?:Row;
}

/** Entries for one customer or supplier, oldest first. */
export const statementEntries = (store: Store, side: "customer" | "supplier", name: string): StatementEntry[] => {
  const rows = (key: string) => ((store[key] ?? []) as Row[]).filter((r) => r && typeof r === "object");
  const matches=side==="customer"?rows("customers").filter(r=>r.name===name):[];
  const sourceDebits=matches.length===1?sourceAccountDebits(store,matches[0]):[];
  const linked=side==="customer"?groupedReceiptInterest(rows("settlements").filter(r=>r.customer===name),rows("receipts").filter(r=>r.customer===name)):undefined;
  const entries: StatementEntry[] =
    side === "customer"
      ? [
          ...rows("sales-invoices").filter((r) => r.customer === name && r.status !== "Cancelled").map((r) => ({ row:r,date: text(r.date), what: `Invoice ${text(r.no)}`, added: totalsOf(r).total, settled: 0 })),
          ...rows("receipts").filter((r) => r.customer === name).map((r) => ({ row:r,date: text(r.date), what: `Receipt ${text(r.no)}, ${text(r.mode)}${linked?.byReceipt.has(r.id)?" · linked bill interest "+money(linked.byReceipt.get(r.id)!.amount):""}`, added: linked?.byReceipt.get(r.id)?.amount??0, settled: num(r.amount) })),
          ...rows("sales-returns").filter((r) => r.customer === name && r.status!=="Cancelled"&&returnLedgerCredit(r)>0).map((r) => ({ row:r,date: text(r.date), what: `Return ${text(r.no)}`, added: 0, settled: returnLedgerCredit(r) })),
          ...sourceDebits.map(r=>({row:r,date:text(r.date),what:r.sourceEventType==="Payment-Out"?"Payment-Out"+(r.no?" "+text(r.no):""):"Sale not in bill list "+text(r.no),added:num(r.amount),settled:0})),
          ...rows("cash-advances").filter((r) => r.customer === name).map((r) => ({ row:r,date: text(r.date), what: `Cash lent ${text(r.no)}${r.reason ? `, ${text(r.reason).toLowerCase()}` : ""}`, added: num(r.amount), settled: 0 })),
          // A settlement's cash is already listed as its receipt; only interest, discount and write-off are extra.
          ...rows("settlements").filter((r) => r.customer === name && num(r.interest) > 0&&!linked?.grouped.has(r.id)&&r.status!=="Cancelled"&&r.status!=="Reversed").map((r) => ({ row:r,date: text(r.date), what: `Interest, settlement ${text(r.no)}`, added: num(r.interest), settled: 0 })),
          ...rows("settlements").filter((r) => r.customer === name && r.status!=="Cancelled"&&r.status!=="Reversed"&&num(r.discount) + num(r.writtenOff) > 0).map((r) => ({ row:r,date: text(r.date), what: `${num(r.writtenOff) > 0 ? "Written off" : "Discount"}, settlement ${text(r.no)}`, added: 0, settled: num(r.discount) + num(r.writtenOff) })),
        ]
      : [
          ...rows("purchase-bills").filter((r) => r.supplier === name).map((r) => ({ row:r,date: text(r.date), what: `Bill ${text(r.billNo)}`, added: totalsOf(r).total, settled: 0 })),
          ...rows("supplier-payments").filter((r) => r.supplier === name).map((r) => ({ row:r,date: text(r.date), what: `Payment ${text(r.no)}, ${text(r.mode)}`, added: 0, settled: num(r.amount) })),
          ...rows("purchase-returns").filter((r) => r.supplier === name).map((r) => ({ row:r,date: text(r.date), what: `Return ${text(r.no)}`, added: 0, settled: returnLedgerCredit(r) })),
        ];
  // Same-day entries keep bills ahead of the money that settles them.
  return entries.sort((a,b)=>ledgerChronologicalCompare({...a,debit:a.added,id:a.row?.id},{...b,debit:b.added,id:b.row?.id}));
};

export const statementDoc = (store: Store, side: "customer" | "supplier", name: string): PrintDoc => {
  const entries = statementEntries(store, side, name);
  const matches=(store[side === "customer" ? "customers" : "suppliers"] ?? []).filter(row=>row.name===name);
  const party=matches[0];
  // Ambiguous legacy name matches must never combine farmer purchase weights.
  const farmer=side==="customer"&&matches.length===1?party:undefined;
  const paddyKg=farmer?paddyKgByFarmer(paddyPurchaseEvents(store,{workspace:farmer.sourceImport===true?"old":"new",bulkTest:farmer.sourceImport===true,firmId:text(farmer.firmId)||"main"})).get(farmer.id)??0:0;
  const added = entries.reduce((s, e) => s + e.added, 0);
  const settled = entries.reduce((s, e) => s + e.settled, 0);
  return {
    title: side === "customer" ? "Customer statement" : "Supplier statement",
    date: todayIso(),
    partyLabel: "Account of",
    partyName: displayPartyName(name),
    partyLines: side === "customer" ? customerLines(store, name) : supplierLines(store, name),
    ...(side==="customer"?{meta:[["Paddy purchased (all seasons)",paddyKg>0?paddyTonnesLabel(paddyKg):"Not recorded"]] as [string,string][]}:{}),
    table: {
      head: ["Date", "Entry", side === "customer" ? "Debits (bills / adjustments)" : "Bill amount", side === "customer" ? "Received or returned" : "Paid or returned"],
      rows: entries.map((e) => [date(e.date), e.what, e.added ? money(e.added) : "", e.settled ? money(e.settled) : ""]),
      right: [2, 3],
      foot: ["", "Total", money(added), money(settled)],
    },
    total: num(party?.balance),
    note: "The balance includes any opening balance entered with the account.",
  };
};

/* ------------------------------------------------------------------ */
/* The sheet                                                           */
/* ------------------------------------------------------------------ */

const SIZES = ["A4", "A5", "Thermal 3 inch"];

/** One printed page: an invoice, voucher, statement or list. */
function SheetPage({ doc, store, size, design, options, comparisonPreview=false }: { doc: PrintDoc; store: Store; size: string; design?: string; options?: PrintOptions; comparisonPreview?:boolean }) {
  const historicalPayableBill=doc.documentKind==="historical-source"&&doc.sourceInvoice?.sourceImport===true&&!doc.hidePrices&&doc.sourceInvoice.__printKind!=="challan";const originalShop=shopOf(store); const historicalSourcePrint=doc.documentKind==="historical-source"||doc.sourceInvoice?.historicalReturn===true||doc.paymentReceipt?.historicalTest===true||!!doc.sourceReferenceFirm; const matchedCollectionShop=(doc.collectionHistorical||historicalPayableBill)&&doc.sourceReferenceFirm?collectionPrintSourceShop(doc.sourceReferenceFirm,store.shop??[]):undefined; const shop:Row|undefined=doc.receiptShop??(historicalSourcePrint?matchedCollectionShop?{...matchedCollectionShop,shopName:doc.sourceReferenceFirm}: {id:"historical-source",shopName:doc.sourceReferenceFirm||text(doc.sourceInvoice?.sourceFirm)||"Source firm not recorded"}:options?.demoBank?{...(originalShop??{id:"demo-print-shop"}),...DEMO_BANK,bankQr:DEMO_QR_DATA}:originalShop);
  const printAddress=text(shop?.gstAddress||shop?.registeredAddress)||[shop?.address,shop?.town,shop?.district,shop?.state,shop?.pin].map(text).filter(Boolean).join(", ");
  const licence = (word: string) => text((store.licences ?? []).find((row) => text(row.name).includes(word))?.number);
  const licences = historicalSourcePrint&&!matchedCollectionShop?[]:[
    ["Fertilizer licence", text(shop?.fertilizerLicence) || (!historicalSourcePrint?licence("Fertilizer"):"")],
    ["Insecticide licence", text(shop?.insecticideLicence) || (!historicalSourcePrint?licence("Insecticide"):"")],
    ["Seed licence", text(shop?.seedLicence) || (!historicalSourcePrint?licence("Seed"):"")],
  ].filter(([, value]) => value);
  const designNo = String(invoiceDesignNumber(doc.collectionList?collectionPrintDesign(design||shop?.printDesign):design||shop?.printDesign));
  const cfg = (store.settings ?? [])[0] ?? {} as Row;
  const show = (key:string,opt?:boolean)=>opt===undefined?cfg[key]!==false:opt;
  const cancelled = /cancelled/i.test(doc.title);
  const payable = cancelled ? 0 : historicalPayableBill&&doc.sourceInvoice?ledgerBill(doc.sourceInvoice).due:doc.outstanding ?? (doc.total !== undefined && doc.paid !== undefined ? Math.max(0, doc.total - doc.paid) : doc.total);
  const qrSrc = cancelled || (doc.documentKind&&!historicalPayableBill) || doc.paymentReceipt || doc.collectionList || doc.farmerBills?.historical || (doc.sourceInvoice||doc.farmerBills||historicalPayableBill)&&!(Number(payable)>0) ? "" : historicalPayableBill?privateRasterImage(matchedCollectionShop?.bankQr):options?.demoBank?DEMO_QR_DATA:privateRasterImage(shop?.bankQr);
  const bankLines = doc.documentKind&&!historicalPayableBill||doc.paymentReceipt||doc.collectionList ? [] : [
    shop?.bankName ? `Bank: ${text(shop.bankName)}${shop?.bankBranch ? `, ${text(shop.bankBranch)}` : ""}` : "",
    shop?.accountName ? `Account name: ${text(shop.accountName)}` : "",
    shop?.accountNo ? `Account no.: ${text(shop.accountNo)}` : "",
    shop?.ifsc ? `IFSC: ${text(shop.ifsc)}` : "",
    shop?.upiId ? `UPI: ${text(shop.upiId)}` : "",
  ].filter(Boolean);

  const lines = doc.lines ?? [];
  const product = (name: string) => (store.products ?? []).find((row) => row.name === name);
  const expiryOf = (line: Line) =>
    line.expiry || text((store.batches ?? []).find((b) => b.product === line.product && b.batchNo === line.batch)?.expiryDate);
  const taxable = lines.reduce((s, l) => s + lineTaxable(l), 0);
  const tax = lines.reduce((s, l) => s + lineTax(l), 0);
  const slabs = [...new Set(lines.map((l) => num(l.gst)))].sort((a, b) => a - b).map((rate) => {
    const of = lines.filter((l) => num(l.gst) === rate);
    return { rate, taxable: of.reduce((s, l) => s + lineTaxable(l), 0), tax: of.reduce((s, l) => s + lineTax(l), 0) };
  });
  const two = (value: number) => money(Math.round(value * 100) / 100);
  const balance = cancelled ? 0 : doc.outstanding ?? (doc.total !== undefined && doc.paid !== undefined ? Math.max(0, doc.total - doc.paid) : undefined);
  const isBill = lines.length > 0 && !doc.hidePrices;
  const showItemHsn=doc.documentKind==="g-invoice"||(!doc.hidePrices&&doc.gstEnabled!==false&&show("printShowHsn",options?.showHsn));
  const taxHeader=(isBill||doc.documentKind==="challan")&&/tax invoice|sale bill|bill of supply|e-invoice|g-invoice|challan|credit note/i.test(doc.title);
  const invoiceMetaKeys=new Set(["Time","Sale type","Place of supply","Biller"]);
  const headerMeta=(doc.meta??[]).filter(([key,val])=>invoiceMetaKeys.has(key)&&val&&val!=="—");
  const copyText=doc.copy||((doc.meta??[]).find(([key])=>key==="Copy")?.[1])||"Original";
  const copyLabel=/^original$/i.test(copyText)?"Original for recipient":/^duplicate$/i.test(copyText)?"Duplicate for transporter":/^triplicate$/i.test(copyText)?"Triplicate for supplier":copyText;
  const receiptLanguage=options?.receiptLanguage??"en";
  const rl=(key:Parameters<typeof receiptLabel>[0])=>receiptLabel(key,receiptLanguage);
  const referenceFirm=doc.paymentReceipt?.firmId||(matchedCollectionShop?(text(matchedCollectionShop.firmId)||"main"):doc.collectionFirmId)||"main";
  const inlineBank=(doc.paymentReceipt||doc.collectionList)&&doc.paymentReceipt?.historicalTest!==true&&options?.showBank!==false?receiptBankFields(shop,referenceFirm,receiptLanguage):[];
  const referenceQr=(doc.paymentReceipt||doc.collectionList)&&doc.paymentReceipt?.historicalTest!==true?receiptPrintQr(shop,referenceFirm,{show:options?.showBankQr===true,demo:options?.demoBank===true,demoQr:DEMO_QR_DATA,outstanding:doc.paymentReceipt?.remaining??doc.collectionOutstanding??0,allowReal:doc.paymentReceipt?doc.paymentReceipt.snapshot&&!doc.paymentReceipt.reversed:!doc.collectionHistorical||!!matchedCollectionShop&&doc.collectionSingleBill===true}):"";
  const bankBlock=inlineBank.length>0||referenceQr?<section className="ag-pr-bank ag-pr-bank-with-qr">{referenceQr&&<div className="ag-pr-bank-qr"><img src={referenceQr} alt={options?.demoBank?"Non-payable test QR":"Configured shop QR for outstanding dues"}/><small>{options?.demoBank?"TEST QR · DO NOT PAY":"For outstanding balance only"}</small></div>}<div className="ag-pr-bank-text"><h3>{options?.demoBank?"DEMO BANK DETAILS — DO NOT PAY":doc.collectionList?"Bank details (for reference)":rl("bankDetails")}</h3>{inlineBank.length>0&&<dl>{inlineBank.map(([label,value])=><div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>}</div></section>:null;
  const partyMeta=(doc.meta??[]).filter(([key,val])=>val&&val!=="—"&&(!taxHeader||(!invoiceMetaKeys.has(key)&&key!=="Copy")));

  return (
    <article data-print-layout={printLayoutId(design||shop?.printDesign)} data-logo-size={options?.logoSize||"72"} data-company-size={options?.companyTextSize||"Medium"} data-accent={options?.accentColor||"default"} data-thermal-width={text(cfg.printThermalWidth)||"3 inch"} className={`ag-sheet ag-sheet-unified${doc.collectionSingleBill?" ag-sheet-single-bill":""} ag-sheet-${size.split(" ")[0].toLowerCase()}${doc.farmerBills?" ag-sheet-farmer-bills":""}${doc.collectionList?" ag-sheet-collection-list":""}${doc.paymentReceipt?" ag-sheet-payment-receipt":""}${!size.startsWith("Thermal")&&options?.orientation==="landscape"?" ag-sheet-landscape":""} ag-sheet-design-${designNo}${/cancelled/i.test(doc.title) ? " ag-sheet-cancelled" : ""}`}>
      {/cancelled/i.test(doc.title) && <div className="ag-sheet-cancelled-stamp" aria-hidden="true">CANCELLED</div>}
      <header className={`ag-sheet-head${taxHeader?" ag-tax-invoice-head":""}`}>
        {taxHeader&&<div className="ag-invoice-title-band"><strong>{doc.title}</strong><span>{copyLabel}</span></div>}
        <div className="ag-sheet-shop">
          {shop?.logo && show("printShowLogo", options?.showLogo) ? <img className="ag-sheet-logo" style={options?.logoSize ? { width: `${options.logoSize}px`, height: `${options.logoSize}px` } : undefined} src={text(shop.logo)} alt="Shop logo" /> : show("printShowLogo", options?.showLogo) ? <span className="ag-sheet-logo-tile" aria-hidden="true">{(text(shop?.shopName)||"Shop").split(/\s+/).filter(Boolean).slice(0,2).map(w=>w[0]).join("").toUpperCase()}</span> : null}
          <div>
          <h1>{text(shop?.shopName) || "Your shop"}</h1>
          {doc.documentKind!=="cash-lent" && Boolean(shop?.gstLegalName) && shop?.gstLegalName !== shop?.shopName && <p className="ag-print-gstin"><b>{doc.paymentReceipt?rl("registered"):"Registered name"}:</b> {text(shop?.gstLegalName)}</p>}
          {show("printShowAddress",options?.showAddress) && <p>{printAddress}</p>}
          {((Boolean(shop?.phone)&&show("printShowPhone",options?.showPhone))||(Boolean(shop?.email)&&show("printShowEmail",options?.showEmail)))&&<p className="ag-print-contact">
            {Boolean(shop?.phone)&&show("printShowPhone",options?.showPhone)&&<span><b>{doc.paymentReceipt?rl("phone"):"Phone"}:</b> {text(shop?.phone)}</span>}
            {Boolean(shop?.email)&&show("printShowEmail",options?.showEmail)&&<span><b>{doc.paymentReceipt?rl("email"):"Email"}:</b> {text(shop?.email)}</span>}
          </p>}
          {doc.documentKind!=="cash-lent" && Boolean(shop?.gstin) && show("printShowGstin",options?.showGstin) && <p className="ag-print-gstin"><b>GSTIN</b> {text(shop?.gstin)}</p>}
          {doc.documentKind!=="cash-lent" && licences.length > 0 && show("printShowLicences",options?.showLicences) && <div className="ag-sheet-licences">{licences.map(([label,value])=><span key={label}><b>{doc.paymentReceipt?rl(label==="Fertilizer licence"?"fertilizer":label==="Insecticide licence"?"insecticide":"seed"):label}:</b> <span>{value}</span></span>)}</div>}
          </div>
        </div>
        <div className="ag-sheet-title">
          {doc.paymentReceipt?<><h2>{doc.paymentReceipt.historicalTest?"Payment receipt — TEST ONLY":doc.paymentReceipt.loanNo?"Cash loan repayment receipt":rl("title")}</h2><p><b>{rl("receiptNo")}: {doc.number||"—"}</b></p><p>{rl("date")}: {doc.date?date(doc.date):"—"}</p><p>{rl("recordedTime")}: {doc.paymentReceipt.recordedDate&&doc.paymentReceipt.recordedDate!==doc.date?date(doc.paymentReceipt.recordedDate)+" · ":""}{doc.paymentReceipt.time}</p></>:doc.farmerBills?<><h2>{doc.title}</h2>{doc.copy&&<p className="ag-print-copy">{doc.copy} copy</p>}{doc.number&&<p><b>{doc.number}</b></p>}{partyMeta.map(([label,value])=><p key={label}><b>{label}:</b> {value}</p>)}{!partyMeta.some(([label])=>label==="Printed")&&doc.date&&<p><b>Printed:</b> {date(doc.date)}</p>}</>:taxHeader?<dl className="ag-invoice-header-fields">{[[doc.documentKind==="credit-note"?"Return No.":doc.documentKind==="challan"?"Source invoice":"Invoice No.",doc.number||"—"],["Date",doc.date?date(doc.date):"—"],...headerMeta].map(([key,value])=><div key={key}><dt>{key}</dt><dd>{value}</dd></div>)}</dl>:<><h2>{doc.title}</h2>{doc.copy&&<p className="ag-print-copy">{doc.copy} copy</p>}{doc.number&&<p><b>{doc.number}</b></p>}{doc.date&&<p>{date(doc.date)}</p>}</>}
        </div>
      </header>

      {doc.farmerBills?<section className="ag-lpb-party-summary" aria-label="Farmer details and report totals">
        <div className="ag-lpb-party"><small>{doc.partyLabel||"Farmer"}</small><b>{displayPartyName(doc.partyName)||"Name not recorded"}</b>{(doc.partyLines??[]).map((line,i)=><p key={i}>{line}</p>)}</div>
        <FarmerAllBillsSummary report={doc.farmerBills}/>
      </section>:(doc.partyName || partyMeta.length > 0) && (
        <section className="ag-sheet-party">
          {doc.partyName && (
            <div>
              <small>{doc.paymentReceipt?rl("receivedFrom"):doc.partyLabel}</small>
              <b>{displayPartyName(doc.partyName)}</b>
              {(doc.partyLines ?? []).map((line) => (
                <p key={line}>{doc.paymentReceipt?line.replace(/^Phone/,rl("phone")):line}</p>
              ))}
            </div>
          )}
          <dl>
            {partyMeta.filter(([label])=>!(size.startsWith("A5")&&label==="Copy"&&doc.copy)).map(([label, value]) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
        </section>
      )}

      {lines.length > 0 && (
        <table className="ag-sheet-table">
          <thead>
            <tr>
              <th>No.</th>
              <th>Item</th>
              {showItemHsn&&<th className="ag-sheet-hsn">HSN</th>}
              <th className="ag-r">Qty</th>
              {!doc.hidePrices && (
                <>
                  <th className="ag-r">Rate</th>
                  {doc.gstEnabled !== false && <th className="ag-r">GST</th>}
                  <th className="ag-r">Amount</th>
                </>
              )}
            </tr>
          </thead>
          <tbody>
            {lines.map((line, index) => {
              const found = product(line.product);
              const expiry = expiryOf(line);
              const details = [
                line.company || found?.brand ? `Company ${text(line.company || found?.brand)}` : "",
                line.cases ? `${num(line.cases)} cases` : "",
                (doc.documentKind||shop?.showBatch !== false) && line.batch ? `Batch ${line.batch}` : "",
                (doc.documentKind||shop?.showBatch !== false) && line.lot ? `Lot ${line.lot}` : "",
                (doc.documentKind||shop?.showBatch !== false) && line.mfg ? `Mfg ${date(line.mfg)}` : "",
                (doc.documentKind||shop?.showBatch !== false) && expiry ? `Exp ${date(expiry)}` : "",
                shop?.showDose !== false && found?.category === "Pesticide" && found.dose ? `Dose ${text(found.dose)}` : "",
              ].filter(Boolean);
              return (
                <tr key={index}>
                  <td>{index + 1}</td>
                  <td>
                    <b>{line.product}</b>
                    {details.length > 0 && <small>{details.join(", ")}</small>}
                  </td>
                  {showItemHsn&&<td className="ag-sheet-hsn">{text((line as unknown as Row).hsn||found?.hsn)||"—"}</td>}
                  <td className="ag-r">
                    {num(line.qty)} {(line.unit || text(found?.unit)).toLowerCase()}
                  </td>
                  {!doc.hidePrices && (
                    <>
                      <td className="ag-r">{two(num(line.rate))}</td>
                      {doc.gstEnabled !== false && <td className="ag-r">{num(line.gst)}%</td>}
                      <td className="ag-r">{two(lineTaxable(line) + lineTax(line))}</td>
                    </>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      )}

      {isBill && (
        <section className="ag-sheet-sums">
          {doc.gstEnabled !== false && (
          <table className="ag-sheet-tax">
            <thead>
              <tr>
                <th>GST rate</th>
                <th className="ag-r">Taxable</th>
                {doc.igst ? (
                  <th className="ag-r">IGST</th>
                ) : (
                  <>
                    <th className="ag-r">CGST</th>
                    <th className="ag-r">SGST</th>
                  </>
                )}
              </tr>
            </thead>
            <tbody>
              {slabs.map((slab) => (
                <tr key={slab.rate}>
                  <td>{slab.rate}%</td>
                  <td className="ag-r">{two(slab.taxable)}</td>
                  {doc.igst ? (
                    <td className="ag-r">{two(slab.tax)}</td>
                  ) : (
                    <>
                      <td className="ag-r">{two(slab.tax / 2)}</td>
                      <td className="ag-r">{two(slab.tax / 2)}</td>
                    </>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
          )}
          <dl>
            <div>
              <dt>{doc.gstEnabled === false ? "Subtotal" : "Taxable value"}</dt>
              <dd>{two(taxable)}</dd>
            </div>
            {doc.gstEnabled !== false && (
              <div>
                <dt>GST</dt>
                <dd>{two(tax)}</dd>
              </div>
            )}
            {(() => { const ro = Math.round(((doc.total ?? 0) - taxable - tax - (doc.adjustments ?? []).reduce((a, [, v]) => a + v, 0)) * 100) / 100; return ro ? (<div><dt>Round off</dt><dd>{ro < 0 ? `− ${money(-ro)}` : money(ro)}</dd></div>) : null; })()}
            {(doc.adjustments ?? []).map(([label, amount]) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>{amount < 0 ? `− ${money(-amount)}` : money(amount)}</dd>
              </div>
            ))}
            <div className="ag-sheet-grand">
              <dt>{doc.documentKind==="credit-note"?"Credit note total":doc.documentKind==="g-invoice"?"G-Invoice total":"Total"}</dt>
              <dd>{money(doc.total)}</dd>
            </div>
            {!doc.documentKind&&doc.paid !== undefined && (
              <>
                <div>
                  <dt>{doc.purchaseBill?"Paid to supplier":"Received"}</dt>
                  <dd>{money(Math.max(0,doc.paid-(doc.cropAdjusted??0)))}</dd>
                </div>
                {!!doc.cropAdjusted&&<div><dt>Crop purchase adjustment</dt><dd>{money(doc.cropAdjusted)}</dd></div>}{!!doc.advanceApplied&&<div><dt>Advance applied</dt><dd>{money(doc.advanceApplied)}</dd></div>}
                {!!doc.settlementDiscount&&<div><dt>Settlement discount</dt><dd>{money(doc.settlementDiscount)}</dd></div>}
                {!!doc.settlementWriteOff&&<div><dt>Written off</dt><dd>{money(doc.settlementWriteOff)}</dd></div>}
                {!!doc.returnedAmount && <div><dt>Credit note / returns</dt><dd>{money(doc.returnedAmount)}</dd></div>}
                <div className="ag-print-balance-due">
                  <dt>{doc.purchaseBill?"Balance payable":"Balance due"}</dt>
                  <dd>{cancelled?"Not due":money(balance)}</dd>
                </div>
                {doc.previousBalance !== undefined && (!size.startsWith("A5")||doc.previousBalance!==0) && options?.showLedger !== false && cfg.printCurrentPartyBalance !== false && (<>
                <div><dt>Previous amount</dt><dd>{money(doc.previousBalance)}</dd></div>
                <div><dt>Current bill amount</dt><dd>{money(doc.total)}</dd></div>
                <div className="ag-sheet-grand"><dt>{(doc.accountAfter??(doc.previousBalance??0)+(balance??0))<0?"Account credit":"Account due"} (bill snapshot)</dt><dd>{cancelled?"Not due":money(Math.abs(doc.accountAfter??((doc.previousBalance??0)+(balance??0))))}</dd></div>
                </>)}
              </>
            )}
          </dl>
        </section>
      )}
      {isBill && <p className="ag-sheet-words">{doc.purchaseBill?inWordsExact(doc.total):inWords(doc.total)}</p>}

      {doc.paymentReceipt?<PaymentReceiptSheet data={doc.paymentReceipt} language={receiptLanguage}/>:doc.voucher && (
        <section className="ag-sheet-voucher">
          <p>{doc.voucher.sentence}</p>
          <b>{money(doc.voucher.amount)}</b>
          <p className="ag-sheet-words">{inWords(doc.voucher.amount)}</p>
          <dl>
            {doc.voucher.rows.filter(([, value]) => value).map(([label, value]) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
        </section>
      )}

      {doc.collectionList&&!doc.collectionSingleBill&&bankBlock}{doc.collectionHistorical&&!doc.collectionSingleBill&&options?.showBank!==false&&!inlineBank.length&&<p className="ag-sheet-note">{matchedCollectionShop?"Bank details are not recorded for this firm.":"Bank and shop contact details are not recorded for this firm."}</p>}
      {doc.farmerBills&&<FarmerAllBillsSheet report={doc.farmerBills} options={options} store={store}/>}
      {doc.collectionList&&doc.table?<CollectionPrintLayout doc={doc} design={design} options={options} preview={comparisonPreview}/>:doc.table && (
        <table className="ag-sheet-table">
          <thead>
            <tr>
              {doc.table.head.map((label, index) => (
                <th key={label + index} className={doc.table!.right.includes(index) ? "ag-r" : ""}>
                  {label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {doc.table.rows.map((cells, rowIndex) => (
              <Fragment key={rowIndex}><tr className={cells.some(c=>/^cancelled$/i.test(c)) ? "ag-sheet-row-cancelled" : ""}>
                {cells.map((cell, index) => (
                  <td key={index} className={doc.table!.right.includes(index) ? "ag-r" : ""}>
                    {cell}
                  </td>
                ))}
              </tr>

              </Fragment>
            ))}
          </tbody>
          {doc.table.foot && (
            <tfoot>
              <tr>
                {doc.table.foot.map((cell, index) => (
                  <td key={index} className={doc.table!.right.includes(index) ? "ag-r" : ""}>
                    {cell}
                  </td>
                ))}
              </tr>
            </tfoot>
          )}
        </table>
      )}
      {doc.table && doc.total !== undefined && (
        <p className="ag-sheet-balance">
          Balance due <b>{money(doc.total)}</b>
        </p>
      )}

      {doc.collectionSingleBill&&doc.collectionAccountSummary?<section className="ag-single-bill-amounts" aria-label="Bill and account balances">
        <div className="ag-single-account"><h3>Account balance</h3><small>{doc.collectionAccountFirm} · Recorded bill balances only</small><dl>{doc.collectionAccountSummary.map(([label,value])=><div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl><p>Other bills are not included in this bill's payment.</p></div>
        <div className="ag-single-selected"><h3>Current bill</h3><dl>{(doc.summary??[]).map(([label,value])=><div key={label} className={label==="Total to pay"?"ag-single-payable":""}><dt>{label==="Total to pay"?"To pay this bill":label}</dt><dd>{value}</dd></div>)}</dl></div>
      </section>:<>      {doc.summary && doc.summary.length>0 && (
        <section className={`ag-sheet-summary${doc.collectionList?" ag-collection-summary":""}${doc.collectionSingleBill?" ag-collection-single-summary":""}`} aria-label="Summary">
          <h3>{doc.collectionList?"Amount details":"Summary"}</h3>
          <dl>{doc.summary.map(([label,value])=>(<div key={label}><dt>{label}</dt><dd>{value}</dd></div>))}</dl>
        </section>
      )}
      </>}
      {doc.collectionSingleBill&&bankBlock}
      {doc.collectionHistorical&&doc.collectionSingleBill&&options?.showBank!==false&&!inlineBank.length&&<p className="ag-sheet-note">{matchedCollectionShop?"Bank details are not recorded for this firm.":"Bank and shop contact details are not recorded for this firm."}</p>}
      {doc.sourceInvoice&&hasActiveRateCorrections(doc.sourceInvoice)&&<p className="ag-sheet-note"><b>Recorded price correction:</b> {invoiceRateSummary(doc.sourceInvoice)}</p>}
      {doc.note && options?.showDescription!==false && <p className="ag-sheet-note">{doc.note}</p>}
      {isBill && !doc.purchaseBill && !doc.documentKind&&show("printShowTerms", options?.showTerms) && (options?.terms ?? shop?.terms) ? <p className="ag-sheet-note">{options?.terms ?? text(shop?.terms)}</p> : null}

      {doc.paymentReceipt&&bankBlock}
      {!doc.purchaseBill&&(!doc.documentKind||historicalPayableBill)&&!doc.paymentReceipt&&!doc.collectionList&&((options?.showBank!==false&&bankLines.length>0)||(options?.showBankQr!==false&&qrSrc)) && (
        <section className="ag-sheet-bank">
          {qrSrc&&options?.showBankQr!==false ? <img className="ag-sheet-qr" src={qrSrc} alt={options?.demoBank?"Test-only QR, not payable":"Bank UPI QR code"} /> : null}
          <div>
            <b>{options?.demoBank?"Demo bank / test QR":`Bank details${qrSrc ? " — scan QR to pay" : ""}`}</b>
            {options?.showBank!==false&&bankLines.map((line)=><p key={line}>{line}</p>)}
            {shop?.phone&&show("printShowPhone",options?.showPhone)&&options?.showBank!==false?<p>Phone: {text(shop.phone)}</p>:null}
          </div>
        </section>
      )}
      {doc.deliveryChallan&&<section className="ag-challan-signoff" aria-label="Delivery acknowledgement">{["Received by","Delivered by"].map(label=><div key={label}><b>{label}</b><span>Name: __________________</span><span>Comment: _______________</span><span>Date: ___________________</span><span>Signature: ______________</span></div>)}<div><b>For {text(shop?.shopName)||"Source firm"}</b>{!historicalSourcePrint&&options?.showSignature!==false&&privateRasterImage(shop?.signature)&&<img src={privateRasterImage(shop?.signature)} alt="Configured authorised signature"/>}<span>{historicalSourcePrint?"Historical reference only":"Authorised signatory"}</span></div></section>}
      {doc.receiver && (
        <footer className="ag-sheet-sign">
          <span>{doc.farmerAcknowledgement?.method==="thumb-paper"&&<span className="ag-pr-thumb-box" aria-label="Blank ink thumb impression box"/>}{doc.farmerAcknowledgement?.method==="digital"&&<img src={doc.farmerAcknowledgement.signature} alt="Farmer signature captured on receipt" className="ag-sheet-farmer-sign"/>}{doc.paymentReceipt?rl(doc.farmerAcknowledgement?.method==="thumb-paper"?"thumbSign":"farmerSign"):doc.receiver}{doc.farmerAcknowledgement&&<small className="ag-sheet-ack-status">{doc.paymentReceipt?rl(doc.farmerAcknowledgement.method==="digital"?"signed":doc.farmerAcknowledgement.method==="thumb-paper"?"thumbPending":"paperPending"):doc.farmerAcknowledgement.status}{doc.farmerAcknowledgement.confirmedAt?" · "+new Intl.DateTimeFormat("en-IN",{timeZone:"Asia/Kolkata",hour:"2-digit",minute:"2-digit",hour12:true}).format(new Date(doc.farmerAcknowledgement.confirmedAt))+" IST":""}</small>}</span>
          <span>
            {shop?.signature && show("printShowSignature",options?.showSignature) ? <img className="ag-sheet-signature" src={text(shop.signature)} alt="Authorised signature" /> : null}
            {text(shop?.shopName)||"Shop"}<br />{doc.paymentReceipt?rl("shopSign"):"Authorised signatory"}
          </span>
        </footer>
      )}
      {!doc.purchaseBill&&!doc.documentKind&&options?.demoBank&&<p className="ag-demo-bank-warning">{DEMO_PAYMENT_LABEL}</p>}<footer className="ag-sheet-pagefoot"><span>{text(shop?.shopName) || "Shop"} · {doc.paymentReceipt?(doc.paymentReceipt.historicalTest?"Payment receipt — TEST ONLY":doc.paymentReceipt.loanNo?"Cash loan repayment receipt":rl("title")):doc.title}</span>{!doc.farmerBills&&!doc.collectionList&&options?.showPageNumbers!==false&&<span className="ag-sheet-pageno">Page 1</span>}</footer>
    </article>
  );
}

export function openPaymentReceiptPdf(doc:PrintDoc,store:Store,notify:(message:string)=>void,fallback?:()=>void):boolean{
 if(!doc.paymentReceipt||doc.farmerAcknowledgement)return false;
 const cfg=(store.settings??[])[0]??{},shop=doc.receiptShop;
 const opts:PrintOptions={design:PRINT_DESIGNS[invoiceDesignNumber(shop?.printDesign)-1],orientation:"portrait",receiptLanguage:"en",showLogo:cfg.printShowLogo!==false,showAddress:cfg.printShowAddress!==false,showPhone:cfg.printShowPhone!==false,showEmail:cfg.printShowEmail!==false,showLicences:cfg.printShowLicences!==false,showSignature:cfg.printShowSignature!==false,showBank:true,showBankQr:false,showDescription:cfg.printDescription!==false,showPageNumbers:cfg.printPageNumbers!==false,accentColor:text(cfg.printAccentColor)||"default"};
 const tab=window.open("about:blank","_blank");if(!tab)return false;tab.opener=null;
 void paymentReceiptPreview(doc,"A5",opts).then(result=>{if(!result){tab.close();if(fallback)fallback();else notify("Use Print to save this receipt as a PDF.");return;}const url=URL.createObjectURL(result.blob);tab.location.href=url;window.setTimeout(()=>URL.revokeObjectURL(url),120000);}).catch(()=>{tab.close();if(fallback)fallback();else notify("PDF unavailable; use Print to save as PDF.");});return true;
}

export function PrintSheet({ docs, store, onClose, notify }: { docs: PrintDoc[]; store: Store; onClose: () => void; notify: (message: string) => void }) {
  const shop = docs[0]?.receiptShop??(docs[0]?.collectionHistorical&&docs[0].sourceReferenceFirm?collectionPrintSourceShop(docs[0].sourceReferenceFirm,store.shop??[]):shopOf(store));
  const cfg = (store.settings ?? [])[0] ?? {} as Row;
  const collectionList=docs[0]?.collectionList===true;
  const farmerReport=!!docs[0]?.farmerBills;
  const reportPrint=collectionList||farmerReport;
  const receiptPrint=Boolean(docs[0]?.paymentReceipt);
  const singleBillPaper=docs.length>0&&docs.every(entry=>entry.collectionSingleBill===true||entry.deliveryChallan===true||!!entry.sourceInvoice&&!entry.sourceInvoice.__printKind&&!entry.purchaseBill&&(!entry.documentKind||entry.documentKind==="historical-source"));
  const wideGrid=!!docs[0]?.table&&docs[0].table.head.length>9;
  const regularSize=text(cfg.printPaperSize)||text(shop?.invoiceSize)||"A4"; const thermalDefault=cfg.printDefaultPrinter==="thermal"||regularSize.startsWith("Thermal"); const [size, setSize] = useState(singleBillPaper||receiptPrint?"A5":collectionList&&regularSize==="A5"?"A5":wideGrid?"A4":thermalDefault?"Thermal 3 inch":regularSize==="A5"?"A5":"A4"); const thermalMm=text(cfg.printThermalWidth)==="2 inch"?58:text(cfg.printThermalWidth)==="4 inch"?104:80;
  const [design, setDesign] = useState<string>(collectionList?collectionPrintDesign(shop?.printDesign):PRINT_DESIGNS[invoiceDesignNumber(shop?.printDesign)-1]);
  const designChoices=PRINT_DESIGNS;
  const designLabels=PRINT_DESIGN_LABELS;
  const designDescriptions=collectionList&&!docs[0]?.collectionSingleBill?COLLECTION_PRINT_DESCRIPTIONS:PRINT_DESIGN_DESCRIPTIONS;
  const [showAll, setShowAll] = useState(false);
  const previewScroll=useRef<HTMLDivElement>(null);
  useEffect(()=>{if(previewScroll.current)previewScroll.current.scrollTop=0;},[showAll,design,size]);
  const [editOpen,setEditOpen]=useState(false);
  const [editorTab,setEditorTab]=useState<"layout"|"details">("layout");
  const [itemOptionsOpen,setItemOptionsOpen]=useState(false);
  const historicalSale=docs.length>0&&docs.every(entry=>entry.documentKind==="historical-source"&&entry.sourceInvoice?.sourceImport===true&&entry.sourceInvoice.__printKind!=="challan"&&!entry.collectionSingleBill);const relatedDocs=docs.some(entry=>!!entry.documentKind||entry.collectionList||!!entry.paymentReceipt); const initialOptions=():PrintOptions=>({showLogo:cfg.printShowLogo!==false,showBankQr:docs[0]?.collectionSingleBill===true||historicalSale||!relatedDocs,showBank:historicalSale||!relatedDocs||receiptPrint||collectionList,showTerms:cfg.printShowTerms!==false,showLedger:cfg.printCurrentPartyBalance!==false,showAddress:cfg.printShowAddress!==false,showPhone:cfg.printShowPhone!==false,showEmail:cfg.printShowEmail!==false,showLicences:cfg.printShowLicences!==false,showSignature:cfg.printShowSignature!==false,showGstin:cfg.printShowGstin!==false,showHsn:cfg.printShowHsn!==false,showTaxBreakdown:cfg.printShowTax!==false,showReceived:cfg.printShowReceived!==false,showBalance:cfg.printShowBalance!==false,showPaymentMode:cfg.printPaymentMode!==false,showDescription:cfg.printDescription!==false,showQuantityTotal:cfg.printTotalItemQuantity===true,showPageNumbers:cfg.printPageNumbers!==false,companyTextSize:text(cfg.printCompanyNameTextSize)||"Medium",signatureText:text(cfg.printSignatureText)||"Authorised signatory",accentColor:text(cfg.printAccentColor)||"default",orientation:singleBillPaper||receiptPrint?"portrait":collectionList||wideGrid||cfg.printOrientation==="landscape"?"landscape":"portrait",collectionShowBatch:farmerReport||!!docs[0]?.collectionSingleBill,collectionShowMfg:!!docs[0]?.collectionSingleBill,collectionShowExpiry:farmerReport||!!docs[0]?.collectionSingleBill,collectionShowCompany:!!docs[0]?.collectionSingleBill,collectionShowUnit:farmerReport||!!docs[0]?.collectionSingleBill,reportShowFirm:false,reportShowDueDate:true,receiptLanguage:"en",logoSize:"72",terms:text(shop?.terms)});
  const [options,setOptions]=useState<PrintOptions>(initialOptions); const showGstControls=cfg.gstEnabled===true&&cfg.printFarmerGstControls===true&&docs.some(entry=>entry.gstEnabled!==false);
  const setOpt = (patch: Partial<PrintOptions>) => setOptions((o) => ({ ...o, ...patch }));
  const pageLandscape=!size.startsWith("Thermal")&&options.orientation==="landscape";
  const dimensions=size==="A5"?(pageLandscape?"210 × 148 mm":"148 × 210 mm"):(pageLandscape?"297 × 210 mm":"210 × 297 mm");
  useEffect(()=>{if(previewScroll.current)previewScroll.current.scrollTop=0;},[options.orientation]);
  const demoBank=options.demoBank===true&&(!relatedDocs||receiptPrint||collectionList);
  const doc = docs[0];
  const useCanonical=docs.length>0&&docs.every(entry=>!!entry.sourceInvoice)&&(size==="A4"||size==="A5");
  const receiptPdf=docs.length===1&&receiptPrint&&(size==="A4"||size==="A5")&&options.receiptLanguage==="en"&&!options.demoBank&&!options.showBankQr&&!doc.farmerAcknowledgement;
  const [renderedPdf,setRenderedPdf]=useState<{blob:Blob;pages:string[];width:number;height:number}|null>(null);
  const [pdfLoading,setPdfLoading]=useState(false);
  const [comparison,setComparison]=useState<Record<string,string>>({});
  useEffect(()=>{let active=true;setRenderedPdf(null);if(!useCanonical&&!receiptPdf){setPdfLoading(false);return;}setPdfLoading(true);
    void (receiptPdf?paymentReceiptPreview(doc,size as "A4"|"A5",{...options,design}):invoiceBatchPreview(docs.map(entry=>entry.sourceInvoice!),store,size as "A4"|"A5",{...options,design})).then(result=>{if(!active)return;if(result)setRenderedPdf(result);setPdfLoading(false);}).catch(()=>{if(active)setPdfLoading(false);});
    return()=>{active=false;};
  },[docs,store,size,design,options,useCanonical,receiptPdf,doc]);
  useEffect(()=>{let active=true;setComparison({});if(!showAll||(!useCanonical&&!receiptPdf))return;
    void Promise.all(PRINT_DESIGNS.map(async key=>{const result=await (receiptPdf?paymentReceiptPreview(doc,size as "A4"|"A5",{...options,design:key}):invoiceBatchPreview([docs[0].sourceInvoice!],store,size as "A4"|"A5",{...options,design:key}));return [key,result?.pages[0]||""] as const;})).then(entries=>{if(active)setComparison(Object.fromEntries(entries));}).catch(()=>{});
    return()=>{active=false;};
  },[showAll,useCanonical,receiptPdf,doc,docs,store,size,options]);
  const printDocs=docs.map(entry=>options.copies?{...entry,copy:options.copies}:entry).flatMap(entry=>entry.copy==="Original + Duplicate"?[{...entry,copy:"Original for recipient"},{...entry,copy:"Duplicate for transporter"}]:entry.copy==="Triplicate"?[{...entry,copy:"Original for recipient"},{...entry,copy:"Duplicate for transporter"},{...entry,copy:"Triplicate for supplier"}]:[entry]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const downloadPdf=()=>{if(!renderedPdf)return;const url=URL.createObjectURL(renderedPdf.blob);const a=document.createElement("a");a.href=url;a.download=(docs.length===1?(doc.documentKind?doc.documentKind+"-":"")+(text(doc.number)||"invoice"):"selected-invoices")+(demoBank?"-DEMO-NOT-PAYABLE":"")+".pdf";a.click();window.setTimeout(()=>URL.revokeObjectURL(url),60000);};
  const openPdf=()=>{if(!renderedPdf)return;const url=URL.createObjectURL(renderedPdf.blob);window.open(url,"_blank","noopener");window.setTimeout(()=>URL.revokeObjectURL(url),120000);};
  const print = () => {
    try {
      window.print();
    } catch {
      notify("Printing is blocked in this window. Open the app in its own tab to print.");
    }
  };

  return createPortal(
    <div className="ag-sheet-layer ag-print-dialog">
      <style>{`@media print { @page { size: ${size.startsWith("A4")?(pageLandscape?"A4 landscape":"A4"):size.startsWith("A5")?(pageLandscape?"A5 landscape":"A5"):`${thermalMm}mm 297mm`}; margin: ${renderedPdf?"0mm":size.startsWith("Thermal")?"4mm":size.startsWith("A5")?"6mm":"10mm"}; } }`}</style>
      <section className="ag-print-frame" role="dialog" aria-modal="true" aria-label="Print preview"><div className="ag-print-dialog-head"><div><strong>Preview</strong><small>{doc.title}{doc.number?" · "+doc.number:""}</small></div><button className="ag-icon-btn" aria-label="Close preview" onClick={onClose}><X size={19}/></button></div>
      <div className="ag-sheet-bar">
        <b>{docs.length > 1 ? `${docs.length} documents: ${docs.map((entry) => entry.number).filter(Boolean).join(", ")}` : `${doc.title}${doc.number ? ` ${doc.number}` : ""}`}</b>
        <button type="button" className={`ag-btn ag-btn-primary ag-sheet-edit-btn${editOpen?" ag-on":""}`} aria-expanded={editOpen} onClick={()=>setEditOpen(v=>!v)}>✎ Edit Print</button>
        <div className="ag-segment" role="group" aria-label="Paper size">
          {SIZES.filter(option=>!collectionList||!option.startsWith("Thermal")).map((option) => (
            <label key={option} className={size === option ? "ag-on" : ""}>
              <input type="radio" name="ag-sheet-size" checked={size === option} onChange={() => setSize(option)} />
              {option}
            </label>
          ))}
        </div>
        {!size.startsWith("Thermal")&&<div className="ag-paper-orientation-control"><div className="ag-paper-orientation" role="group" aria-label="Paper orientation"><button type="button" aria-pressed={!pageLandscape} onClick={()=>setOpt({orientation:"portrait"})}><RectangleVertical size={15}/> Portrait</button><button type="button" aria-pressed={pageLandscape} onClick={()=>setOpt({orientation:"landscape"})}><RectangleHorizontal size={15}/> Landscape</button></div><span className="ag-paper-dimensions" aria-label="Physical paper dimensions">{size} · {dimensions}</span></div>}
        <label className="ag-print-design-field"><span>Print design</span>
          <MuseSelect label="Print design" value={design} className="ag-cl-design-select" width={280} simple compact options={designChoices.map((option,i)=>({value:option,label:designLabels[i],description:designDescriptions[i]}))} onChange={value=>{setDesign(value);setShowAll(false);}}/>
        </label>
        {receiptPrint&&<label className="ag-pr-language"><span>Language</span><select aria-label="Receipt print language" value={options.receiptLanguage||"en"} onChange={e=>setOpt({receiptLanguage:e.target.value as ReceiptLanguage})}>{RECEIPT_LANGUAGES.map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></label>}
        {(collectionList||farmerReport)&&<div className="ag-collection-print-fields"><button type="button" className="ag-btn ag-btn-outline" aria-expanded={itemOptionsOpen} onClick={()=>{setShowAll(false);setItemOptionsOpen(v=>!v);}}>{farmerReport?"Print fields":"Item fields"} ▾</button>{itemOptionsOpen&&<div className="ag-collection-print-menu" role="group" aria-label={farmerReport?"Optional print fields":"Optional item print fields"}><b>{farmerReport?"Customize printed fields":"Optional item details"}</b><small>Item name, quantity, rate and amount always print. Only optional fields change, not amounts.</small><div className="ag-collection-field-quick"><button type="button" className="ag-btn ag-btn-outline" onClick={()=>setOpt({collectionShowBatch:true,collectionShowMfg:true,collectionShowExpiry:true,collectionShowCompany:true,collectionShowUnit:true,...(farmerReport?{reportShowFirm:true,reportShowDueDate:true}:{})})}>Select all</button><button type="button" className="ag-btn ag-btn-outline" onClick={()=>setOpt({collectionShowBatch:false,collectionShowMfg:false,collectionShowExpiry:false,collectionShowCompany:false,collectionShowUnit:false,...(farmerReport?{reportShowFirm:false,reportShowDueDate:false}:{})})}>Clear all</button></div>{([["collectionShowBatch","Batch number"],["collectionShowMfg","Manufacturing date"],["collectionShowExpiry","Expiry date"],["collectionShowCompany","Company"],["collectionShowUnit","Unit"]] as const).map(([key,label])=><label key={key}><input type="checkbox" checked={options[key]===true} onChange={e=>setOpt({[key]:e.target.checked})}/>{label}</label>)}{farmerReport&&<><b>Bill details</b>{([["reportShowFirm","Source firm"],["reportShowDueDate","Due date"]] as const).map(([key,label])=><label key={key}><input type="checkbox" checked={options[key]===true} onChange={e=>setOpt({[key]:e.target.checked})}/>{label}</label>)}</>}<button type="button" className="ag-btn ag-btn-primary" onClick={()=>setItemOptionsOpen(false)}>Done</button></div>}</div>}
        <button type="button" className="ag-btn ag-btn-soft" aria-pressed={showAll} onClick={()=>setShowAll(v=>!v)}>{showAll?"Return to preview":"Compare designs"}</button>
        {(!relatedDocs||receiptPrint||collectionList)&&<button type="button" className={`ag-btn ag-btn-soft ag-demo-bank-toggle${demoBank?" ag-demo-bank-on":""}`} aria-pressed={demoBank} title="Use non-payable example bank details and QR only on this preview" onClick={()=>setOpt({demoBank:!demoBank,showBank:true,showBankQr:receiptPrint||collectionList?!demoBank:true})}>{demoBank?"Demo QR ON – not payable":"Test bank & QR"}</button>}<span className="ag-grow" />
      </div>
      <div className={`ag-print-workspace${editOpen?" ag-print-workspace-edit":""}`}>
      {editOpen&&<aside className="ag-print-editor" aria-label="Print edit options">
        <div className="ag-print-editor-head"><div><b>Customize print</b><small>Changes are applied to this document.</small></div><button type="button" className="ag-btn ag-btn-soft" onClick={()=>setOptions(initialOptions())}>Reset</button><button type="button" className="ag-btn ag-btn-primary" onClick={()=>setEditOpen(false)}>Done</button></div>
        <nav className="ag-print-editor-tabs" aria-label="Print settings sections"><button type="button" aria-pressed={editorTab==="layout"} onClick={()=>setEditorTab("layout")}>Layout & color</button><button type="button" aria-pressed={editorTab==="details"} onClick={()=>setEditorTab("details")}>Details & footer</button></nav>
        {editorTab==="layout"?<div className="ag-print-editor-layout"><h4>Choose print design</h4>{receiptPrint&&<label className="ag-pr-language"><span>Receipt language</span><select aria-label="Edit receipt print language" value={options.receiptLanguage||"en"} onChange={e=>setOpt({receiptLanguage:e.target.value as ReceiptLanguage})}>{RECEIPT_LANGUAGES.map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></label>}<label className="ag-print-logo-size ag-print-orientation">Paper orientation<select aria-label="Paper orientation" disabled={size.startsWith("Thermal")} value={options.orientation} onChange={e=>setOpt({orientation:e.target.value as "portrait"|"landscape"})}><option value="portrait">Portrait</option><option value="landscape">Landscape</option></select></label><div className="ag-print-theme-grid">{designChoices.map((key,i)=><button type="button" key={key} className={`ag-print-theme-thumb ag-print-thumb-${i+1}${design===key?" ag-on":""}`} aria-pressed={design===key} onClick={()=>setDesign(key)}><span className="ag-print-thumb-paper" aria-hidden="true"><i/><em/><span/><span/><span/><b/></span><strong>{designLabels[i]}</strong>{design===key&&<small>✓ Selected</small>}</button>)}</div>
        <h4>Change accent color</h4><div className="ag-print-colors">{["default","teal","navy","black","maroon","green","slate"].map(color=><button type="button" key={color} className={`ag-print-color ag-print-color-${color}`} aria-label={color==="default"?"Design default color":color+" accent"} aria-pressed={(options.accentColor||"default")===color} onClick={()=>setOpt({accentColor:color})}>{(options.accentColor||"default")===color?"✓":color==="default"?"Default":""}</button>)}</div><p className="ag-print-editor-note">Paper size can be changed above. Preview and downloaded PDF use the selected layout.</p></div>:
        <div className="ag-print-editor-details">{demoBank&&<p className="ag-demo-bank-warning">{receiptPrint||collectionList?"Test bank details and a non-payable QR. Real settings are not changed.":"Test bank details and a non-payable QR. Real settings are not changed."}</p>}<section><h4>Company information / header</h4>{([["showLogo","Logo"],["showAddress","Shop address"],["showPhone","Phone"],["showEmail","Email"],["showLicences","Licences"],["showGstin","GSTIN"]] as const).filter(([key])=>key!=="showGstin"||showGstControls).map(([key,label])=><label key={key}><input type="checkbox" checked={options[key]!==false} onChange={e=>setOpt({[key]:e.target.checked})}/>{label}</label>)}<label className="ag-print-logo-size">Logo size<select aria-label="Logo size" value={options.logoSize} onChange={e=>setOpt({logoSize:e.target.value})} disabled={options.showLogo===false}><option value="48">Small</option><option value="72">Medium</option><option value="96">Large</option></select></label><label className="ag-print-logo-size">Company name size<select aria-label="Company name size" value={options.companyTextSize} onChange={e=>setOpt({companyTextSize:e.target.value})}><option>Small</option><option>Medium</option><option>Large</option></select></label></section>{!collectionList&&<section><h4>Copies & item table</h4><label className="ag-print-logo-size">Copies<select aria-label="Invoice copies" value={options.copies||""} onChange={e=>setOpt({copies:e.target.value})}><option value="">Existing invoice</option><option>Original</option><option>Duplicate</option><option>Original + Duplicate</option><option>Triplicate</option></select></label>{([["showHsn","HSN details"],["showTaxBreakdown","GST breakdown"],["showQuantityTotal","Total item quantity"]] as const).filter(([key])=>!relatedDocs&&(key==="showQuantityTotal"||showGstControls)).map(([key,label])=><label key={key}><input type="checkbox" checked={options[key]!==false} onChange={e=>setOpt({[key]:e.target.checked})}/>{label}</label>)}</section>}
        <section><h4>{relatedDocs?"Document footer":"Payments & footer"}</h4>{([["showBank","Bank details"],["showBankQr","Payment QR"],["showLedger","Previous / current balance"],["showSignature","Authorised signature"],["showTerms","Terms & conditions"],["showReceived","Received amount"],["showBalance","Balance due"],["showPaymentMode","Payment mode"],["showDescription","Remarks / description"],["showPageNumbers","Page numbers"]] as const).filter(([key])=>!relatedDocs||historicalSale&&["showBank","showBankQr","showLedger","showReceived","showBalance","showPaymentMode"].includes(key)||(receiptPrint||collectionList)&&["showBank","showBankQr"].includes(key)||(!collectionList&&["showSignature","showPageNumbers"].includes(key))||key==="showDescription").map(([key,label])=><label key={key}><input type="checkbox" checked={options[key]!==false} onChange={e=>setOpt({[key]:e.target.checked})}/>{label}</label>)}{(receiptPrint||collectionList)&&options.showBank!==false&&!demoBank&&!receiptBankFields(shop,doc.paymentReceipt?.firmId||doc.collectionFirmId||"main").length?<small className="ag-print-editor-note">No bank details configured for this firm. Set them in Shop Profile or use Test bank & QR for preview.</small>:!relatedDocs&&options.showBankQr!==false&&!demoBank&&!shop?.bankQr&&<small className="ag-print-editor-note">Upload a bank QR in Shop Profile for the downloadable PDF.</small>}{!collectionList&&<label className="ag-print-edit-terms">Signature label<input aria-label="Signature label" value={options.signatureText??""} onChange={e=>setOpt({signatureText:e.target.value})}/></label>}</section>
        {!relatedDocs&&<label className="ag-print-edit-terms"><h4>Terms printed on bill</h4><textarea aria-label="Terms printed on bill" rows={4} disabled={options.showTerms===false} value={options.terms??""} onChange={e=>setOpt({terms:e.target.value})} placeholder="Enter terms for this print"/></label>}</div>}
      </aside>}


      <div ref={previewScroll} className={`ag-sheet-scroll${renderedPdf&&!showAll?" ag-pdf-preview-scroll":""}`}>
        {showAll ? (
          <div className={`ag-sheet-all-designs${collectionList?" ag-cl-compare":""}`}>
            {designChoices.map((option,i) => (
              <button key={option} type="button" className={`ag-sheet-design-card${design === option ? " ag-on" : ""}`} onClick={() => { setDesign(option); setShowAll(false); }}>
                <b>{designLabels[i]}{design===option?" ✓ selected":""}</b>
                <small className="ag-cl-design-description">{designDescriptions[i]}</small><span className="ag-sheet-design-preview">{comparison[option]?<div role="img" aria-label={PRINT_DESIGN_LABELS[invoiceDesignNumber(option)-1]+" preview"} className="ag-design-pdf-thumb" dangerouslySetInnerHTML={{__html:comparison[option]}}/>:<SheetPage doc={doc} store={store} size={size} design={option} options={options} comparisonPreview={collectionList}/>}</span>
              </button>
            ))}
          </div>
        ) : pdfLoading?<div className="ag-pdf-loading">Preparing invoice preview…</div>:renderedPdf?<div className="ag-vector-preview" aria-label="Invoice PDF preview">{renderedPdf.pages.map((svg,index)=><div key={index} className="ag-vector-page" role="img" style={{width:Math.round(renderedPdf.width*1.333)}} aria-label={`Invoice preview page ${index+1} of ${renderedPdf.pages.length}`} dangerouslySetInnerHTML={{__html:svg}}/>)}</div>:printDocs.map((entry,index)=><SheetPage key={`${entry.number||entry.title}-${index}`} doc={entry} store={store} size={size} design={design} options={options} />)}
      </div>
      </div>
      <footer className="ag-print-dialog-foot"><span>{size} · {size.startsWith("Thermal")?"Roll":pageLandscape?"Landscape":"Portrait"}</span>{renderedPdf&&<button type="button" className="ag-btn ag-btn-outline" disabled={showAll||pdfLoading} onClick={openPdf}>Open PDF</button>}<button type="button" className="ag-btn ag-btn-outline" disabled={showAll||pdfLoading} onClick={print}><Printer size={16}/> Print</button><button type="button" className="ag-btn ag-btn-outline ag-print-download" disabled={showAll||pdfLoading} onClick={renderedPdf?downloadPdf:print}>{renderedPdf?"Save PDF":"Save as PDF"}</button><button type="button" className="ag-btn ag-btn-primary" onClick={onClose}>Close</button></footer></section>
    </div>,
    document.body,
  );
}
