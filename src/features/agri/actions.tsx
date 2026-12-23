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
import { date, dueOf, linesOf, money, num, text, todayIso, totalsOf } from "./format";
import { moduleById } from "./modules";
import { buildDoc, detailDoc, statementDoc } from "./print";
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
  const doc = buildDoc(moduleId, row, api.store);
  const cancelled = row.status === "Cancelled";

  const edit: Action = { label: "View or edit", icon: Pencil, onSelect: ctx.edit };
  // Every row can be printed: its own document where it has one, a details page where it does not.
  const print: Action[] = [
    doc
      ? { label: `Print ${doc.title.toLowerCase()}`, icon: Printer, onSelect: () => ui.print(doc) }
      : { label: "Print details", icon: Printer, onSelect: () => ui.print(detailDoc(module, row)) },
  ];
  const duplicate: Action = { label: "Duplicate", icon: Copy, onSelect: () => go(moduleId, true, duplicateOf(row)) };
  const history: Action = { label: "View history", icon: History, onSelect: () => ui.history(row, `${module.singular} ${name}`) };
  const remove: Action = {
    label: "Delete",
    icon: Trash2,
    danger: true,
    divider: true,
    onSelect: () =>
      ui.confirm({
        title: `Delete ${module.singular} ${name}?`,
        body:
          moduleId === "sales-invoices" && !cancelled
            ? "The invoice is removed for good. Its stock goes back on the shelf and its unpaid amount leaves the customer's due."
            : "It is removed for good. This cannot be undone.",
        action: "Delete",
        danger: true,
        onConfirm: () => {
          api.remove(moduleId, row.id);
          notify(`${name} deleted`);
        },
      }),
  };

  switch (moduleId) {
    case "sales-invoices": {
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
          invoiceNo: row.no, date: row.date, customer: row.customer,
          buyerGstin: text(customer?.gstin), sellerGstin: text(shop?.gstin),
          supplyType: customer?.gstin ? "B2B" : "B2C",
          placeOfSupply: text(row.placeOfSupply) || text(shop?.state) || "Telangana",
          reverseCharge: Boolean(row.reverseCharge),
          lines: copyLines(row), discount: num(row.discount), freight: num(row.freight),
          paid: num(row.paid), notes: text(row.notes), status: "Draft",
        });
        notify(customer?.gstin ? `e-Invoice for ${name} — check fields and save` : `e-Invoice for ${name} — add buyer GSTIN for B2B`);
      };
      const paymentHistory = () => {
        const receipts = (api.store.receipts ?? []).filter((r) => text(r.againstInvoice) === text(row.no))
          .sort((a, b) => text(a.date).localeCompare(text(b.date)));
        const amounts = receipts.map(r=>num(r.appliedAmount??r.amount));
        const atBilling = Math.max(0,num(row.paid)-amounts.reduce((a,b)=>a+b,0));
        const entries: [string,string,string,number,string][] = [
          ...(atBilling>0?[[date(row.date),"At billing / prior collections",text(row.payMode)||"—",atBilling,"Previously received"] as [string,string,string,number,string]]:[]),
          ...receipts.map((r,i)=>[date(r.date),text(r.no),text(r.mode)||"—",amounts[i],text(r.notes)] as [string,string,string,number,string]),
        ];
        let running = totals.total - num(row.returnedAmount);
        const rows = entries.length
          ? entries.map(([when, receipt, mode, amount, note]) => {
              running = Math.max(0, running - amount);
              return [when, receipt, mode, money(amount), money(running), note];
            })
          : [["—", "No payment yet", "—", money(0), cancelled ? "Cancelled" : money(due), cancelled ? "Invoice cancelled" : "Full amount due"]];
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
        if (!doc) return notify("PDF is not available for this invoice");
        const esc = (v: unknown) => text(v).replace(/&/g, "&amp;").replace(/</g, "&lt;");
        const shopName = text(shop?.shopName) || "Your shop";
        const lineRows = linesOf(row).map((l, i) => `<tr><td>${i + 1}</td><td><b>${esc(l.product)}</b>${l.batch ? `<br><small>Batch ${esc(l.batch)}${l.expiry ? ` · Exp ${esc(date(l.expiry))}` : ""}</small>` : ""}</td><td class="r">${num(l.qty)}</td><td class="r">${money(l.rate)}</td><td class="r">${num(l.gst)}%</td><td class="r"><b>${money(num(l.qty) * num(l.rate))}</b></td></tr>`).join("");
        const html = `<!doctype html><title>${esc(row.no)} invoice</title><style>
          @page{margin:14mm}body{font-family:'Segoe UI',Arial,sans-serif;margin:0;color:darkslategray;background:oldlace}
          .page{max-width:820px;margin:24px auto;background:white;border-radius:18px;overflow:hidden;box-shadow:0 18px 50px darkgray}
          .head{background:linear-gradient(120deg,teal,darkslategray);color:white;padding:26px 32px;display:flex;justify-content:space-between;gap:20px}
          .head h1{margin:0;font-size:26px}.head p{margin:4px 0 0;opacity:.85;font-size:13px}
          .doc{text-align:right}.doc h2{margin:0;font-size:20px;color:sandybrown}.doc p{margin:4px 0 0;font-size:13px}
          .party{display:flex;justify-content:space-between;gap:20px;padding:20px 32px;background:seashell;border-bottom:1px dashed peachpuff}
          .party small{color:saddlebrown;font-weight:700;letter-spacing:.08em;text-transform:uppercase;font-size:11px}
          .party b{font-size:18px;display:block;margin-top:3px}.meta{text-align:right;font-size:13px;line-height:1.7}
          table{width:calc(100% - 64px);margin:20px 32px;border-collapse:collapse;font-size:14px}
          th{background:teal;color:white;text-align:left;padding:10px 12px}th:first-child{border-radius:10px 0 0 10px}th:last-child{border-radius:0 10px 10px 0}
          td{padding:10px 12px;border-bottom:1px solid antiquewhite}td small{color:dimgray}.r{text-align:right}
          .totals{margin:0 32px 8px auto;width:320px;font-size:14px}.totals div{display:flex;justify-content:space-between;padding:6px 0}
          .grand{background:teal;color:white;border-radius:12px;padding:12px 16px;font-size:18px;font-weight:800;margin-top:8px}
          .cancelled{color:firebrick;border:4px solid firebrick;display:inline-block;padding:6px 22px;transform:rotate(-4deg);font-weight:900;letter-spacing:3px;font-size:26px;border-radius:8px}
          .foot{padding:18px 32px 26px;color:dimgray;font-size:12px;display:flex;justify-content:space-between}
          @media print{body{background:white}.page{box-shadow:none;margin:0;max-width:none}}
        </style><div class="page">
          <div class="head"><div><h1>${esc(shopName)}</h1><p>${esc([shop?.address, shop?.town, shop?.district].map(text).filter(Boolean).join(", "))}</p><p>${shop?.gstin ? `GSTIN ${esc(shop.gstin)}` : ""}${shop?.phone ? ` · Phone ${esc(shop.phone)}` : ""}</p></div>
          <div class="doc"><h2>${esc(doc.title)}</h2><p><b>${esc(row.no)}</b></p><p>${esc(date(row.date))}</p></div></div>
          <div class="party"><div><small>Billed to</small><b>${esc(row.customer)}</b><p>${esc(customer?.village)}</p>${cancelled ? '<p class="cancelled">CANCELLED</p>' : ""}</div>
          <div class="meta">Status: <b>${esc(row.status)}</b><br>Payment: <b>${esc(row.payMode) || "—"}</b><br>Paid: <b>${money(row.paid)}</b><br>Balance: <b>${cancelled ? "Not due" : money(due)}</b></div></div>
          <table><tr><th>No.</th><th>Product</th><th class="r">Qty</th><th class="r">Price/Unit</th><th class="r">GST</th><th class="r">Amount</th></tr>${lineRows}</table>
          <div class="totals"><div><span>Taxable</span><b>${money(totals.taxable)}</b></div><div><span>GST</span><b>${money(totals.tax)}</b></div>
          ${num(row.discount) ? `<div><span>Discount</span><b>− ${money(row.discount)}</b></div>` : ""}
          <div class="grand"><span>Grand Total</span><span>${money(totals.total)}</span></div>
          <div><span>Paid</span><b>${money(row.paid)}</b></div><div><span>Balance due</span><b>${cancelled ? "Cancelled — not due" : money(due)}</b></div></div>
          <div class="foot"><span>Thank you for your business</span><span>For ${esc(shopName)}</span></div>
        </div><script>window.onload=()=>window.print()<\/script>`;
        const url = URL.createObjectURL(new Blob([html], { type: "text/html" }));
        const opened = window.open(url, "_blank");
        if (!opened) { download(`invoice-${text(row.no).replace(/[^\w-]+/g, "-")}.html`, html, "text/html"); notify("Popup blocked — invoice file downloaded, open it and Save as PDF"); }
        else notify(`PDF opened for ${name} — choose Save as PDF`);
      };
      // Exact 3-dots menu from the reference: every function stays visible and
      // works; cancelled bills clearly block return / e-Invoice / re-cancel.
      return [
        { label: "View/Edit", icon: Pencil, onSelect: ctx.edit },
        { label: "G-Invoice", icon: FileText, onSelect: generateEInvoice },
        { label: "Convert To Return", icon: Undo2, onSelect: () => cancelled ? notify(`Invoice ${name} is cancelled — return cannot be created`) : go("sales-returns", true, { customer: row.customer, invoiceNo: row.no, lines: copyLines(row) }) },
        { label: "Preview Delivery Challan", icon: Truck, onSelect: () => challan ? ui.print(challan) : notify("Delivery challan is not available") },
        { label: "Payment History", icon: HandCoins, onSelect: paymentHistory },
        {
          label: "Cancel Invoice", icon: Ban, danger: true, divider: true,
          onSelect: () => cancelled ? notify(`Invoice ${name} is already cancelled`) : ui.confirm({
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
        { label: "Print", icon: Printer, onSelect: () => doc ? ui.print(doc) : notify("Print is not available") },
        { label: "View History", icon: History, onSelect: () => ui.history(row, `Invoice ${name}`) },
        ...(ctx.whatsappInvoice ? [{label:"WhatsApp bill (photo / PDF)",icon:Phone,onSelect:ctx.whatsappInvoice}] : []),
      ];
    }
    case "e-invoices": {
      const totals = totalsOf(row);
      const shop = (api.store.shop ?? [])[0];
      const downloadJson = () => {
        if (cancelled) return notify("This e-Invoice is cancelled — JSON cannot be generated");
        if (!text(row.buyerGstin) && text(row.supplyType) === "B2B") return notify("Add buyer GSTIN first — B2B e-Invoice needs it");
        if (!text(row.sellerGstin) && !text(shop?.gstin)) return notify("Add seller GSTIN in Settings / Shop Profile first");
        const payload = {
          Version: "1.1",
          TranDtls: { TaxSch: "GST", SupTyp: text(row.supplyType) || "B2B", RegRev: row.reverseCharge ? "Y" : "N" },
          DocDtls: { Typ: "INV", No: text(row.invoiceNo) || text(row.no), Dt: date(row.date) },
          SellerDtls: { Gstin: text(row.sellerGstin) || text(shop?.gstin), LglNm: text(shop?.shopName) || text(shop?.name), Addr1: text(shop?.address), Loc: text(shop?.town) || text(shop?.city), Pin: num(shop?.pin) || undefined, Stcd: text(shop?.stateCode) },
          BuyerDtls: { Gstin: text(row.buyerGstin) || "URP", LglNm: text(row.customer), Pos: text(row.placeOfSupply) },
          ItemList: linesOf(row).map((line, i) => ({ SlNo: String(i + 1), PrdDesc: line.product, HsnCd: text((line as unknown as Row).hsn), Qty: num(line.qty), Unit: text(line.unit) || "NOS", UnitPrice: num(line.rate), TotAmt: num(line.qty) * num(line.rate), GstRt: num(line.gst), Batch: line.batch || undefined, ExpDt: line.expiry || undefined })),
          ValDtls: { AssVal: totals.taxable, CgstVal: totals.tax / 2, SgstVal: totals.tax / 2, TotInvVal: totals.total },
          ...(text(row.transporter) || text(row.vehicleNo) ? { EwbDtls: { TransId: text(row.transporterId), TransName: text(row.transporter), Distance: num(row.distanceKm) || undefined, VehNo: text(row.vehicleNo), EwbNo: text(row.ewayBillNo) || undefined } } : {}),
        };
        const url = URL.createObjectURL(new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" }));
        const a = document.createElement("a");
        a.href = url; a.download = `e-invoice-${text(row.invoiceNo || row.no).replace(/[^\w-]+/g, "-")}.json`; a.click();
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
        if (text(row.status) === "Draft") api.update(moduleId, { ...row, status: "JSON ready" }, "e-Invoice JSON downloaded");
        notify("e-Invoice JSON downloaded — upload on GST portal, then save IRN here");
      };
      return [
        edit,
        { label: "Download portal JSON", icon: FileDown, onSelect: downloadJson },
        ...print,
        history,
        remove,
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
        edit,
        ...print,
        ...(due > 0 ? [{ label: `Pay supplier (${money(due)} due)`, icon: HandCoins, onSelect: () => go("supplier-payments", true, { supplier: row.supplier, againstBill: row.no, amount: due }) }] : []),
        { label: "Convert to return", icon: ArrowLeftRight, onSelect: () => go("purchase-returns", true, { supplier: row.supplier, billNo: row.billNo, lines: copyLines(row) }) },
        history,
        remove,
      ];
    }
    case "customers":
      return [
        ...(ctx.open ? [{ label: "Open customer dashboard", icon: LayoutDashboard, onSelect: ctx.open }] : []),
        { label: "Edit details", icon: Pencil, onSelect: ctx.edit },
        { label: "New sale", icon: ShoppingCart, onSelect: () => go("new-sale", false, { customer: row.name }) },
        { label: "Receive payment", icon: HandCoins, onSelect: () => go("receipts", true, { customer: row.name, amount: num(row.balance) || "" }) },
        { label: "Lend cash", icon: Banknote, onSelect: () => go("cash-advances", true, { customer: row.name }) },
        { label: "Settle season dues", icon: Sprout, onSelect: () => go("season", false, { customer: row.name }) },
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
        { label: "Duplicate", icon: Copy, onSelect: () => go(moduleId, true, { ...duplicateOf(row), name: `${text(row.name)} (copy)`, stock: 0, status: "Active" }) },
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
