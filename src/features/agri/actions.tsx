import {receiptPrintStore} from "./receipt-account-view";
import {historicalLoanReversalProblem} from "./historical-loan";
import { paddyOf,cropName } from "./paddy-settlement";
import { receiptLinksBill } from "./payment-receipt";
import { isHistoricalPaymentIn } from "./vyapar-test-data";
import { cashLentCorrectionProblem, farmerDeleteProblem, farmerPostingProblem, saleFarmerPostingProblem } from "./farmer-safeguards";
import { receiptReversalProblem } from "./farmer-ledger-model";
import { historicalReceiptReversalProblem } from "./historical-payment";
import { historicalCancellationOf } from "./historical-cancel";
import {
  ArrowLeftRight,
  Ban,
  Banknote,
  ClipboardCheck,
  Copy,
  Eye,
  FileDown,
  FileText,
  HandCoins,
  History,
  LayoutDashboard,
  PackagePlus,
  Pencil,
  Phone,
  Printer,
  ReceiptText,
  ShoppingCart,
  Sprout,
  Trash2,
  Truck,
  Undo2,
} from "lucide-react";
import { date, dueOf, linesOf, money, num, text, todayIso, totalsOf , displayPartyName } from "./format";
import { moduleById } from "./modules";
import { buildDoc, detailDoc, statementDoc } from "./print";
import {historicalInvoiceDoc,invoiceHasPaymentHistory,invoicePaymentHistoryReceipts} from "./historical-invoice-doc";
import { openInvoicePdf } from "./invoice-pdf";
import { chronologicalReceipts } from "./invoice-grid-utils";
import { linkedReturns,returnAvailability,returnStockErrors,historicalReturnReversalProblem } from "./return-plan";
import type { ScreenProps } from "./shell";
import type { Row } from "./types";
import type { Action } from "./ui";

interface Context extends ScreenProps {
  /** Opens the edit form for this row. */
  edit: () => void;
  /** Opens the row's own dashboard, where the screen has one. */
  open?: () => void;
  previewInvoice?: () => void;
  whatsappInvoice?: () => void;
  cancelHistoricalInvoice?: () => void;
}

/** Lines copied to a new document: batch and expiry are dropped so they are picked afresh. */
const copyLines = (row: Row, keepBatch = true) =>
  linesOf(row).map((line) => ({ ...line, ...(keepBatch ? {} : { batch: "", expiry: undefined }) }));

/** Copies a record's own fields without its identity, number, status or history. */
const duplicateOf = (row: Row): Record<string, unknown> => {
  // A duplicate is a brand-new bill: no number, payments, returns, e-Invoice
  // or previous balance carry over — only farmer and products.
  const { id: _id, no: _no, history: _history, status: _status, paid: _paid,
    payments: _payments, returnedAmount: _returned, previousBalance: _prev,
    eInvoiceStatus: _eStatus, eInvoiceGeneratedAt: _eAt, fromEstimate: _from, ...rest } = row;
  return { ...rest, date: todayIso(), paid: 0, payMode: "Credit", duplicatedFrom: row.no,
    lines: Array.isArray(row.lines) ? copyLines(row) : undefined };
};

/**
 * The three-dot menu for one row. Every screen gets Edit, Duplicate and Delete;
 * each module then adds the actions that make sense for it.
 */
export const actionsFor = (moduleId: string, row: Row, ctx: Context): Action[] => {
  const { api, go, notify, ui } = ctx;
  const module = moduleById(moduleId);
  const name = text(row[module.numberKey ?? (module.columns ?? [])[0]?.key ?? "id"]);
  if(moduleId==="whatsapp-queue"&&row.receiptId){
    if(row.deliveryState==="cancelled")return [];
    const message=text(row.message);
    return [
      {label:"Open WhatsApp draft",icon:Phone,onSelect:()=>{if(!row.link){notify("No valid WhatsApp number recorded.");return;}window.open(text(row.link),"_blank","noopener,noreferrer");}},
      {label:"Open SMS draft",icon:Phone,onSelect:()=>{if(!row.smsLink){notify("No valid SMS number recorded.");return;}window.location.href=text(row.smsLink);}},
      {label:"Copy receipt message",icon:Copy,onSelect:()=>{void navigator.clipboard.writeText(message).then(()=>notify("Receipt message copied")).catch(()=>notify("Clipboard unavailable"));}},
    ];
  }

  const doc = buildDoc(moduleId, row, moduleId==="receipts"?receiptPrintStore(api.store,api.allFirmsStore):api.store);
  if(moduleId==="receipts"&&isHistoricalPaymentIn(row))return [
    {label:"View source record",icon:Eye,onSelect:ctx.edit},
    ...(doc?[{label:"Print historical record",icon:Printer,onSelect:()=>ui.print(doc)}]:[]),
  ];
  if(moduleId==="cash-advances"&&row.historicalTest===true)return [
    {label:row.status==="Reversed"?"View voucher":"View or edit",icon:row.status==="Reversed"?Eye:Pencil,onSelect:ctx.edit},
    ...(doc?[{label:"Print cash lent voucher",icon:Printer,onSelect:()=>ui.print(doc)}]:[]),
    {label:"View history",icon:History,onSelect:()=>ui.history(row,`Cash lent ${name}`)},
    ...(row.status==="Reversed"?[]:[{label:"Reverse cash lent",icon:Trash2,danger:true,onSelect:()=>{const issue=historicalLoanReversalProblem(api.store,row);if(issue){notify(issue);return;}ui.confirm({title:"Reverse cash lent "+name+"?",body:"Reverse an incorrect loan entry only. Farmer balance and cashbook will be restored, and the original voucher stays in history.",action:"Reverse cash lent",danger:true,onConfirm:()=>api.remove(moduleId,row.id)});}}])
  ];
  if(moduleId==="sales-returns"&&row.historicalReturn===true){
    const archived=row.status==="Reversed";
    return [
      {label:archived?"View credit note":"View or edit",icon:archived?Eye:Pencil,onSelect:ctx.edit},
      ...(doc?[{label:archived?"Print reversed credit note":"Print credit note",icon:Printer,onSelect:()=>ui.print(doc)}]:[]),
      {label:"View history",icon:History,onSelect:()=>ui.history(row,`Sales return ${name}`)},
      ...(archived?[]:[{label:"Reverse return",icon:Undo2,danger:true,onSelect:()=>{const issue=historicalReturnReversalProblem(api.store,row);if(issue){notify(issue);return;}ui.confirm({title:`Reverse return ${name}?`,body:"Correct an incorrect return. The farmer balance, invoice due and affected stock are restored, and the credit note remains in history. No physical cash refund is sent.",action:"Reverse return",danger:true,onConfirm:()=>api.remove(moduleId,row.id)});}}])
    ];
  }
  const cancelled = row.status === "Cancelled";
  const hasReceiptLinks=moduleId==="sales-invoices"&&receiptLinksBill(api.store,row);
  const hasSettlementAdjustment=moduleId==="sales-invoices"&&num(row.settlementDiscount)+num(row.settlementWriteOff)>0;
  const hasReturns=moduleId==="sales-invoices"&&(num(row.returnedAmount)>0||linkedReturns(api.store,row).length>0);
  const returnRemovalProblem=moduleId==="sales-returns"?((api.store["sales-invoices"]??[]).some(b=>b.id===row.invoiceId&&historicalCancellationOf(b))?"This return belongs to a cancelled imported bill. Its original settlement is retained in Audit History.":row.ledgerAmount===undefined?"Historical return must be reconciled before it can be deleted.":returnStockErrors(api.store,{},row)):undefined;

  const farmerRemovalProblem=moduleId==="customers"?farmerDeleteProblem(api.store,row):moduleId==="cash-advances"?cashLentCorrectionProblem(api.store,row):null;
  const customerPostingIssue=moduleId==="customers"?farmerPostingProblem(api.store,row.name,text(row.firmId)||api.firmId||"main"):null;
  const edit: Action = { label: "View or edit", icon: Pencil, onSelect: ctx.edit };
  // Every row can be printed: its own document where it has one, a details page where it does not.
  const print: Action[] = [
    doc
      ? { label: `Print ${doc.title.toLowerCase()}`, icon: Printer, onSelect: () => ui.print(doc) }
      : { label: "Print details", icon: Printer, onSelect: () => ui.print(detailDoc(module, row)) },
  ];
  const duplicate: Action = { label: "Duplicate", icon: Copy, onSelect: () => go(moduleId, true, moduleId==="receipts"?{customer:row.customer}:duplicateOf(row)) };
  const history: Action = { label: "View history", icon: History, onSelect: () => ui.history(row, `${module.singular} ${name}`) };
  const remove: Action = {
    label: moduleId==="receipts"?"Reverse receipt":"Delete",
    icon: Trash2,
    danger: true,
    divider: true,
    onSelect: () =>
      moduleId==="receipts"?((row.historicalTest===true?historicalReceiptReversalProblem(api.store,row):receiptReversalProblem(api.store,row))?notify(row.historicalTest===true?historicalReceiptReversalProblem(api.store,row):receiptReversalProblem(api.store,row)):ui.confirm({title:`Reverse receipt ${name}?`,body:"The receipt will be archived, its applied amounts reversed, and the farmer balance restored. No stock changes or cash refund is made.",action:"Reverse receipt",danger:true,onConfirm:()=>{api.remove(moduleId,row.id);notify(`${name} reversed`);}})):hasReceiptLinks?notify("Reverse linked payment receipts before deleting this invoice."):hasSettlementAdjustment?notify("Reverse the linked settlement before deleting this invoice."):hasReturns?notify("Invoice has linked returns — reverse the credit notes before deleting."):returnRemovalProblem?notify(returnRemovalProblem):farmerRemovalProblem?notify(farmerRemovalProblem):ui.confirm({
        title: `Delete ${module.singular} ${name}?`,
        body:
          moduleId === "sales-invoices" && !cancelled
            ? "The invoice is removed for good. Its stock goes back on the shelf and its unpaid amount leaves the customer's due."
            : "It is removed for good. This cannot be undone.",
        action: "Delete",
        danger: true,
        onConfirm: () => {
          api.remove(moduleId, row.id);
          if(moduleId==="customers"||moduleId==="cash-advances")notify("Deletion requested. The record is retained if linked financial history prevents deletion.");else notify(`${name} deleted`);
        },
      }),
  };

  switch (moduleId) {
    case "sales-invoices": {
      if(row.sourceImport===true){
        const printSource=()=>ui.print(historicalInvoiceDoc(row,api.store));
        return [
          {label:"View/Edit",icon:Pencil,onSelect:ctx.edit},
          {label:"G-Invoice",icon:FileText,onSelect:()=>go("e-invoices",false,{sourceInvoiceId:row.id})},
          {label:"Convert To Return",icon:Undo2,onSelect:()=>row.status==="Cancelled"?notify("Cancelled invoices cannot be returned."):!returnAvailability(api.store,row).some(l=>l.remaining>0)?notify("No recorded items remaining to return."):go("sales-returns",true,{customer:row.customer,invoiceNo:row.no,invoiceId:row.id,returnToSales:true,restock:false})},
          {label:"Preview Delivery Challan",icon:Truck,onSelect:()=>ui.print(historicalInvoiceDoc(row,api.store,"challan"))},
          ...(invoiceHasPaymentHistory(api.store,row)?[{label:"Payment History",icon:HandCoins,onSelect:()=>ui.print(historicalInvoiceDoc(row,api.store,"payment"))}]:[]),
          {label:"Cancel Invoice",icon:Ban,danger:true,divider:true,onSelect:()=>cancelled?notify("This imported invoice is already cancelled."):ctx.cancelHistoricalInvoice?ctx.cancelHistoricalInvoice():go("sales-invoices",false,{historicalCancelInvoiceId:row.id})},
          {label:"Delete",icon:Trash2,danger:true,onSelect:()=>notify("Imported invoices are retained for audit. Use Cancel Invoice to reverse the working balance.")},
          {label:"Duplicate",icon:Copy,onSelect:()=>go("new-sale",false,{historicalDuplicateInvoiceId:row.id})},
          {label:"Open PDF",icon:FileDown,onSelect:()=>{if(!openInvoicePdf(row,api.store,true,true))printSource();}},
          {label:"Preview",icon:Eye,onSelect:ctx.previewInvoice??printSource},
          {label:"Print",icon:Printer,onSelect:printSource},
          {label:"View History",icon:History,onSelect:()=>ui.history(row,`Imported invoice ${name}`)},
          ...(ctx.whatsappInvoice?[{label:"WhatsApp bill (photo / PDF)",icon:Phone,onSelect:ctx.whatsappInvoice}]:[]),
        ];
      }
      const due = dueOf(row);
      const totals = totalsOf(row);
      const challan = buildDoc(moduleId, row, api.store, "challan");
      const customer = (api.store.customers ?? []).find((c) => c.name === row.customer);
      const shop = (api.store.shop ?? [])[0];
      const download = (filename: string, content: string, type: string) => {
        const url = URL.createObjectURL(new Blob([content], { type }));
        const a = document.createElement("a");
        a.href = url; a.download = filename; a.click();
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      };
      const generateEInvoice = () => {
        if (cancelled) return notify(`Invoice ${name} is cancelled — e-Invoice cannot be generated`);
        if (row.gstEnabled === false) return notify(`Invoice ${name} is No GST — e-Invoice is not applicable`);
        // Same screen as Purchase bills: open the e-Invoice form prefilled
        // from this sale bill so every missing field can be checked/added
        // (buyer/seller GSTIN, supply type, place of supply, transport,
        // e-way, IRN/Ack) before the portal JSON is downloaded.
        go("e-invoices", true, {
          sourceInvoiceId: row.id, invoiceNo: row.no, date: row.date, customer: row.customer,
          buyerGstin: text(customer?.gstin), sellerGstin: text(shop?.gstin),
          supplyType: customer?.gstin ? "B2B" : "B2C",
          placeOfSupply: text(row.placeOfSupply) || text(shop?.state) || "Telangana",
          reverseCharge: Boolean(row.reverseCharge),
          lines: copyLines(row), discount: num(row.discount), freight: num(row.freight),
          paid: num(row.paid), notes: text(row.notes), status: "Draft",
        });
        notify(`G-Invoice for ${name} — review the source invoice and prepare a draft; no portal filing occurs.`);
      };
      const paymentHistory = () => {
        const allReceipts=invoicePaymentHistoryReceipts(api.store,row);
        const receipts = chronologicalReceipts(allReceipts.filter(r=>r.status!=="Reversed"&&!(api.store["receipt-reversals"]??[]).some(a=>a.id===r.id)));
        const amounts = receipts.map(r=>Array.isArray(r.postedAllocations)?r.postedAllocations.filter(a=>a.invoiceId===row.id).reduce((n,a)=>n+num(a.amount),0):num(r.appliedAmount??r.amount));
        const atBilling = Math.max(0,num(row.paid)-amounts.reduce((a,b)=>a+b,0));
        const entries: [string,string,string,number,string][] = [
          ...(atBilling>0?[[date(row.date),"At billing / prior collections",text(row.payMode)||"—",atBilling,"Previously received"] as [string,string,string,number,string]]:[]),
          ...receipts.map((r,i)=>[date(r.date),text(r.no),paddyOf(r)?cropName(paddyOf(r))+" crop adjustment":text(r.mode)||"—",amounts[i],paddyOf(r)?`Crop slip ${paddyOf(r)!.slip} · non-cash`:text(r.notes)] as [string,string,string,number,string]),
        ];
        let running = totals.total - num(row.returnedAmount);
        const rows = entries.length
          ? entries.map(([when, receipt, mode, amount, note]) => {
              running = Math.max(0, running - amount);
              return [when, receipt, mode, money(amount), money(running), note];
            })
          : [["—", "No payment yet", "—", money(0), cancelled ? "Cancelled" : money(due), cancelled ? "Invoice cancelled" : "Full amount due"]];
        for(const r of allReceipts.filter(r=>r.status==="Reversed"||(api.store["receipt-reversals"]??[]).some(a=>a.id===r.id))){if(!entries.length&&rows[0]?.[1]==="No payment yet")rows.length=0;rows.push([date(r.date),text(r.no)+" · REVERSED",text(r.mode)||"—",money(0),cancelled?"Cancelled":money(due),"Reversed payment · not included in totals"]);}
        ui.print({
          title: "Payment history", number: text(row.no), date: text(row.date),
          partyLabel: "Farmer", partyName: text(row.customer),
          meta: [["Invoice total", money(totals.total)],
            ...(num(row.returnedAmount) ? [["Returned", money(row.returnedAmount)] as [string, string]] : []),
            ["Paid", money(row.paid)], ["Balance", cancelled ? "Cancelled — not due" : money(due)], ["Status", text(row.status)]],
          table: { head: ["Date", "Receipt", "Mode", "Received", "Balance after", "Note"], rows, right: [3, 4],
            foot: ["Total paid", "", "", money(row.paid), cancelled ? "—" : money(due), ""] },
        });
      };
      const openPdf = () => {
        if (!openInvoicePdf(row,api.store,true,true)) { if(doc)ui.print(doc);else notify("PDF is not available for this invoice"); }
        else notify(`PDF opened and downloaded for ${name}`);
      };
      const printPdf = () => { if(doc)ui.print(doc);else notify("Print preview is not available"); };
      // Exact 3-dots menu from the reference: every function stays visible and
      // works; cancelled bills clearly block return / e-Invoice / re-cancel.
      return [
        { label: "View/Edit", icon: Pencil, onSelect: ctx.edit },
        { label: "G-Invoice", icon: FileText, onSelect: generateEInvoice },
        { label: "Convert To Return", icon: Undo2, onSelect: () => cancelled ? notify(`Invoice ${name} is cancelled — return cannot be created`) : !returnAvailability(api.store,row).some(l=>l.remaining>0) ? notify(`All goods on ${name} have already been returned`) : go("sales-returns", true, { customer: row.customer, invoiceNo: row.no, invoiceId: row.id, returnToSales:true }) },
        { label: "Preview Delivery Challan", icon: Truck, onSelect: () => cancelled ? notify(`Invoice ${name} is cancelled — dispatch is not allowed`) : challan ? ui.print(challan) : notify("Delivery challan is not available") },
        ...(invoiceHasPaymentHistory(api.store,row)?[{ label: "Payment History", icon: HandCoins, onSelect: paymentHistory }]:[]),
        {
          label: "Cancel Invoice", icon: Ban, danger: true, divider: true,
          onSelect: () => cancelled ? notify(`Invoice ${name} is already cancelled`) : hasReceiptLinks ? notify("Reverse linked payment receipts before cancelling this invoice.") : hasSettlementAdjustment ? notify("Reverse the linked settlement before cancelling this invoice.") : hasReturns ? notify("Invoice has linked returns — reverse the credit notes before cancellation.") : ui.confirm({
            title: `Cancel invoice ${name}?`,
            body: `The invoice stays on the list clearly marked CANCELLED. Its stock goes back on the shelf and ${money(due)} leaves the customer's due.${num(row.paid) > 0 ? ` ${money(row.paid)} already received stays in the cash book, so refund it or keep it as an advance.` : ""}`,
            action: "Cancel invoice", danger: true,
            onConfirm: () => { api.cancelInvoice(row.id); notify(`Invoice ${name} cancelled`); },
          }),
        },
        { ...remove, label: "Delete", divider: false },
        duplicate,
        { label: "Open PDF", icon: FileDown, onSelect: openPdf },
        { label: "Preview", icon: Eye, onSelect: ctx.previewInvoice ?? (() => doc ? ui.print(doc) : notify("Preview is not available")) },
        { label: "Print", icon: Printer, onSelect: printPdf },
        { label: "View History", icon: History, onSelect: () => ui.history(row, `Invoice ${name}`) },
        ...(ctx.whatsappInvoice ? [{label:"WhatsApp bill (photo / PDF)",icon:Phone,onSelect:ctx.whatsappInvoice}] : []),
      ];
    }
    case "e-invoices": {
      return [
        {label:"Review G-Invoice",icon:FileText,onSelect:()=>go("e-invoices",true,{gRecordId:row.id})},
        ...print,
        history,
      ];
    }
    case "estimates":
      return [
        edit,
        ...print,
        ...(row.status !== "Converted"
          ? [{ label: "Convert to sale", icon: ShoppingCart, onSelect: () => go("sales-invoices", true, { customer: row.customer, lines: copyLines(row), discount: row.discount, fromEstimate: row.no, payMode: "Cash", paid: totalsOf(row).total }) }]
          : []),
        duplicate,
        history,
        remove,
      ];
    case "purchase-orders":
      return [
        edit,
        ...print,
        ...(row.status !== "Received" && row.status !== "Cancelled"
          ? [{ label: "Receive goods", icon: PackagePlus, onSelect: () => go("goods-receipts", true, { supplier: row.supplier, poNo: row.no, lines: copyLines(row) }) }]
          : []),
        duplicate,
        history,
        remove,
      ];
    case "goods-receipts":
      return [
        edit,
        ...print,
        { label: "Create purchase bill", icon: ReceiptText, onSelect: () => go("purchase-bills", true, { supplier: row.supplier, grnNo: row.no, billNo: row.supplierInvoiceNo, lines: copyLines(row) }) },
        history,
        remove,
      ];
    case "purchase-bills": {
      const due = dueOf(row);
      return [
        {label:"View purchase bill",icon:ReceiptText,onSelect:ctx.edit},
        ...print,
        ...(due > 0 ? [{ label: `Pay supplier (${money(due)} due)`, icon: HandCoins, onSelect: () => go("supplier-payments", true, { supplier: row.supplier, againstBill: row.no, amount: due }) }] : []),
        ...(row.purchasePostingVersion===1?[]:[{ label: "Convert to return", icon: ArrowLeftRight, onSelect: () => go("purchase-returns", true, { supplier: row.supplier, billNo: row.billNo, lines: copyLines(row) }) }]),
        history,
      ];
    }
    case "receipts": {
      const queued=(api.store["whatsapp-queue"]??[]).find(r=>r.receiptId===row.id&&(text(r.firmId)||"main")===(text(row.firmId)||"main"));
      return [edit,...print,...(queued&&queued.deliveryState!=="cancelled"?[
        {label:"Resend WhatsApp draft",icon:Phone,onSelect:()=>{if(!queued.link){notify("No valid WhatsApp number.");return;}window.open(text(queued.link),"_blank","noopener,noreferrer");}},
        {label:"Send SMS draft",icon:Phone,onSelect:()=>{if(!queued.smsLink){notify("No valid SMS number.");return;}window.location.href=text(queued.smsLink);}}
      ]:[]),history,remove];
    }
    case "customers":
      return [
        ...(ctx.open ? [{ label: "Open customer dashboard", icon: LayoutDashboard, onSelect: ctx.open }] : []),
        { label: "Edit details", icon: Pencil, onSelect: ctx.edit },
        { label: "New sale", icon: ShoppingCart, onSelect: () => {const issue=saleFarmerPostingProblem(api.store,row.name,text(row.firmId)||api.firmId||"main");if(issue)notify(issue);else go("new-sale",false,{customer:row.name});} },
        { label: "Receive payment", icon: HandCoins, onSelect: () => customerPostingIssue?notify(customerPostingIssue):go("receipts", true, { customer: row.name, amount: num(row.balance) || "" }) },
        { label: "Lend cash", icon: Banknote, onSelect: () => customerPostingIssue?notify(customerPostingIssue):go("cash-advances", true, { customer: row.name }) },
        { label: "Settle season dues", icon: Sprout, onSelect: () => customerPostingIssue?notify(customerPostingIssue):go("season", false, { customer: row.name }) },
        { label: "Print statement", icon: Printer, onSelect: () => ui.print(statementDoc(api.store, "customer", text(row.name))) },
        ...print,
        history,
        remove,
      ];
    case "suppliers":
      return [
        edit,
        { label: "New purchase order", icon: FileText, onSelect: () => go("purchase-orders", true, { supplier: row.name }) },
        { label: "Pay supplier", icon: HandCoins, onSelect: () => go("supplier-payments", true, { supplier: row.name, amount: num(row.balance) || "" }) },
        { label: "Print statement", icon: Printer, onSelect: () => ui.print(statementDoc(api.store, "supplier", text(row.name))) },
        ...print,
        history,
        remove,
      ];
    case "products":
      return [
        edit,
        { label: "Order more", icon: FileText, onSelect: () => go("purchase-orders", true, { lines: [{ product: row.name, batch: "", qty: Math.max(1, num(row.reorder) * 2 - num(row.stock)), rate: num(row.purchasePrice), gst: num(row.gst) }] }) },
        { label: "Adjust stock", icon: ClipboardCheck, onSelect: () => go("stock-adjustments", true, { product: row.name }) },
        { label: "Duplicate", icon: Copy, onSelect: () => go(moduleId, true, { ...duplicateOf(row), name: `${displayPartyName(row.name)} (copy)`, stock: 0, status: "Active" }) },
        ...print,
        history,
        remove,
      ];
    case "batches":
      return [
        edit,
        { label: "Write off this batch", icon: ClipboardCheck, onSelect: () => go("stock-adjustments", true, { product: row.product, batch: row.batchNo, qty: row.qty, type: "Expired write-off", reason: `Batch ${text(row.batchNo)} written off` }) },
        ...print,
        { label: "Return to supplier", icon: ArrowLeftRight, onSelect: () => go("purchase-returns", true, { supplier: row.supplier, reason: "Near expiry", lines: [{ product: row.product, batch: row.batchNo, qty: num(row.qty), rate: num(row.purchaseRate), gst: num((api.store.products ?? []).find((p) => p.name === row.product)?.gst) }] }) },
        remove,
      ];
    default:
      return [edit, ...print, ...(module.idPrefix ? [duplicate] : []), history, remove];
  }
};
