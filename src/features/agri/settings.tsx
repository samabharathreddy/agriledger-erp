import { PRINT_DESIGNS, PRINT_DESIGN_LABELS } from "./invoice-designs";
import { useState } from "react";
import { ReceiptText, Settings2, Store } from "lucide-react";
import { General } from "./settings-general";
import { DatabaseConnectionPanel } from "./database-connection-panel";
import type { ScreenProps } from "./shell";

const DEFAULTS: Record<string, unknown> = {
  enablePasscode: false, currency: "INR (₹)", decimalPlaces: 2, gstinEnabled: true,
  stopNegativeStock: false, blockNewItems: false, blockNewParties: false,
  estimateEnabled: true, proformaEnabled: false, orderEnabled: true,
  otherIncomeEnabled: false, fixedAssetsEnabled: false, godownEnabled: false,
  autoBackup: false, auditTrail: true, zoom: 100,
  gstEnabled: true, gstHsnEnabled: true, gstReverseCharge: false, gstPlaceOfSupply: true, gstCompositeScheme: false, gstTcsEnabled: false, gstTdsEnabled: false,
  gstTaxRates: [0,0.25,3,5,12,18,28,40].map(rate => ({ rate, igst: rate, cgst: rate/2, sgst: rate/2 })),
  gstTaxGroups: [0,0.25,3,5,12,18,28,40].map(rate => ({ rate, components: rate===0 ? ["SGST@0%","CGST@0%"] : [`SGST@${rate/2}%`,`CGST@${rate/2}%`] })),
  txnInvoiceNumber: true, txnAddTime: true, txnPrintTime: true, txnCashDefault: false,
  txnBillingName: false, txnCustomerPo: false, txnTaxOnRate: true, txnPurchasePrice: true,
  txnLastSalePrices: false, txnLastPurchasePrices: false, txnFreeQty: false, txnCaseQty: true,
  txnCaseLabel: "CASES", txnWiseTax: false, txnWiseDiscount: false, txnRoundOff: true,
  txnRoundMode: "Nearest", txnRoundTo: "1", txnEwayBill: false, txnQuickEntry: false,
  txnHideInvoicePreview: false, txnRepeatInvoices: false, txnPasscodeEdit: true, txnEditPasscode: "",
  txnDiscountDuringPayments: false, txnLinkPayments: true, txnDueDates: false,
  txnShowProfit: false, txnTermsEnabled: true, txnTerms: "", txnBillingType: "Full Sale",
  txnFirmId: "", txnSalePrefix: "", txnCreditNotePrefix: "None", txnSaleOrderPrefix: "None",
  txnPurchaseOrderPrefix: "None", txnEstimatePrefix: "None", txnPaymentInPrefix: "None",
  txnAdditionalFields: false, txnTransportation: false, txnAdditionalCharges: false,
  // Central print configuration used by invoices, vouchers, statements and lists.
  printDefaultPrinter: "regular", printPaperSize: "A5", printOrientation: "portrait",
  printTheme: "Theme 1", printLayout: "reference-a5", printColor: "blue", printMargin: "8", printScale: "100", printFontSize: "normal",
  printShowLogo: true, printShowAddress: true, printShowPhone: true, printShowGstin: true,
  printShowEmail: true, printShowLicences: true, printShowTerms: true, printShowSignature: true,
  printRepeatTableHeader: true, printShowItemCode: true, printShowHsn: true,
  printShowDiscount: true, printShowTax: true, printShowReceived: true, printShowBalance: true,
  printCopies: 1, printCopyLabels: "ORIGINAL FOR RECIPIENT, DUPLICATE FOR TRANSPORTER",
  printThermalWidth: "3 inch", printThermalAutoCut: false,
  printCompanyName: true, printCompanyNameTextSize: "Medium", printInvoiceTextSize: "Large",
  printOriginal: true, printDuplicate: false, printTriplicate: false,
  printExpandItemTable: false, printMinItemRows: 0, printTotalItemQuantity: true,
  printAmountDecimals: true, printCurrentPartyBalance: true, printYouSaved: true,
  printAmountGrouping: true, printAmountWords: "Indian", printDescription: true,
  printReceivedByDetails: true, printDeliveredByDetails: true, printAcknowledgement: false,
  printPaymentMode: true, printPageNumbers: true, printFarmerGstControls: false, printAccentColor: "default", printTopSpace: 0, printDefaultRegular: true,
  printItemColumns: ["slNo","itemName","cases","company","mfg","expiry","batch","quantity","unit","rate","taxAmount","amount"],
  printItemColumnLabels: {}, printTransactionNames: { sale:"Tax Invoice",purchase:"Bill",paymentIn:"Payment Receipt",paymentOut:"Payment Out",expense:"Expense",otherIncome:"Other Income",saleOrder:"Sale Order",purchaseOrder:"Purchase Order",estimate:"Estimate",proformaInvoice:"Proforma Invoice",deliveryChallan:"Delivery Challan",creditNote:"Credit Note",debitNote:"Debit Note",billOfSupplyForNonTax:false },
  printDefaultThermal: false, printSignatureText: "Authorized Signatory",
  itemSettings: { enableItem:true, sellType:"Product/Service", barcodeScan:false, stockMaintenance:true, manufacturing:false, lowStockDialog:false, itemsUnit:true, defaultUnit:false, itemCategory:true, partyWiseRate:false, description:false, descriptionLabel:"Description", itemWiseTax:true, itemWiseDiscount:false, updateSalePrice:false, quantityDecimals:2, wholesalePrice:false, mrp:false, calculateTaxOnMrp:false, calculateSalePriceFromMrp:false, useMrpForBatchTracking:false, defaultBaseUnit:"None", defaultSecondaryUnit:"None", serialTracking:false, serialLabel:"Serial No.", batchNo:true, batchLabel:"Batch No.", expiryDate:true, expiryFormat:"mm/yy", expiryLabel:"Exp. Date", mfgDate:true, mfgFormat:"mm/yy", mfgLabel:"Mfg. Date", modelNo:true, modelLabel:"Lot No.", size:true, sizeLabel:"COMPANY", customFields:[] },
  partySettings: { grouping: true, shippingAddress: true, printShippingAddress: true, manageStatus: false, paymentReminder: true, reminderDays: 1, reminderMessage: "🌾 Hi {partyName},\n\nYour payment of {balance} is due on {dueDate}.\nKindly make the payment at the earliest.\n\nThank you!\n{businessName}", loyaltyPoint: true, additionalFields: [{enabled:true,label:"FATHER’S NAME",showInPrint:true},{enabled:false,label:"",showInPrint:false},{enabled:true,label:"ITEM NAME",showInPrint:true},{enabled:false,label:"",showInPrint:false}] },
  transactionMessage: { provider: "vyapar", sendToParty: true, sendCopyToSelf: true, sendUpdate: true, autoShare: false, phone: "", includeBalance: true, includeInvoiceLink: true, includePaymentLink: false, automatic: { sales: true, purchase: true, salesReturn: true, purchaseReturn: true, paymentIn: true, paymentOut: true, saleOrder: true, purchaseOrder: false, estimate: false, proformaInvoice: false, deliveryChallan: false, cancelledInvoice: true }, templates: { sales: { header: "Thanks for your purchase with us!!\nPurchase Details:", body: "Sale Invoice:\n\nInvoice Amount: {amount}\nBalance: {balance}", footer: "" } } },
};

const TABS = ["General","Transaction","Print","Taxes & GST","Transaction Message","Party","Item","Service Reminders","Accounting","Multi Currency","Module Mapping","Security Centre","Database"] as const;
const GROUPS: Record<string, [string, string[]][]> = {
  Transaction: [["Billing", ["txnInvoiceNumber","txnAddTime","txnPrintTime","txnCashDefault","txnBillingName","txnCustomerPo","txnTaxOnRate","txnPurchasePrice","txnLastSalePrices","txnLastPurchasePrices","txnFreeQty","txnCaseQty","txnWiseTax","txnWiseDiscount","txnRoundOff","txnEwayBill","txnQuickEntry","txnHideInvoicePreview","txnRepeatInvoices","txnDiscountDuringPayments","txnLinkPayments","txnDueDates","txnShowProfit","txnTermsEnabled","txnAdditionalFields","txnTransportation","txnAdditionalCharges"]], ["Names & prefixes", ["txnCaseLabel","txnRoundMode","txnRoundTo","txnBillingType","txnSalePrefix","txnCreditNotePrefix","txnSaleOrderPrefix","txnPurchaseOrderPrefix","txnEstimatePrefix","txnPaymentInPrefix","txnTerms"]]],
  Print: [
    ["Paper & printer", ["printDefaultPrinter","printPaperSize","printOrientation","printThermalWidth","printThermalAutoCut"]],
    ["Company & header", ["printShowLogo","printShowAddress","printShowPhone","printShowEmail","printShowLicences","printCompanyNameTextSize","printAccentColor"]],
    ["Copies & item table", ["printOriginal","printDuplicate","printTriplicate","printRepeatTableHeader","printShowItemCode","printTotalItemQuantity","printExpandItemTable","printMinItemRows"]],
    ["GST preferences", ["printFarmerGstControls","printShowGstin","printShowHsn","printShowTax"]],
    ["Amounts & payments", ["printShowDiscount","printShowReceived","printShowBalance","printCurrentPartyBalance","printPaymentMode","printYouSaved","printAmountDecimals","printAmountGrouping","printAmountWords"]],
    ["Footer & signature", ["printShowTerms","printShowSignature","printSignatureText","printDescription","printPageNumbers","printReceivedByDetails","printDeliveredByDetails","printAcknowledgement"]]
  ],
  "Taxes & GST": [["GST", ["gstEnabled","gstHsnEnabled","gstReverseCharge","gstPlaceOfSupply","gstCompositeScheme","gstTcsEnabled","gstTdsEnabled"]]],
  "Service Reminders": [["Reminders", ["serviceRemindersEnabled","reminderDaysBefore","licenceReminders","batchExpiryReminders","paymentReminders"]]],
  Accounting: [["Accounting", ["accountingEnabled","financialYearStart","cashbookEnabled","expenseTracking","profitLossEnabled"]]],
  "Multi Currency": [["Currency", ["multiCurrencyEnabled","baseCurrency","exchangeRateSource"]]],
  "Security Centre": [["Security", ["enablePasscode","txnPasscodeEdit","auditTrail","securitySessionTimeout"]]],
};
const labelOf = (key: string) => key==="printFarmerGstControls"?"Show GST controls in farmer invoice print":key.replace(/([A-Z])/g, " $1").replace(/^./, (c) => c.toUpperCase()).replace(/Txn /, "").replace(/Gst/g, "GST").replace(/Hsn/g, "HSN");

export function Settings({ api, go, notify, prefill }: ScreenProps) {
  const saved = (api.store.settings ?? [])[0];
  const [values, setValues] = useState<Record<string, unknown>>({ ...DEFAULTS, ...(saved ?? {}) });
  const [tab, setTab] = useState<string>(prefill?.database===true?"Database":"General");
  const [tabQuery, setTabQuery] = useState("");
  const shop = (api.store.shop ?? [])[0];
  const [shopValues, setShopValues] = useState<Record<string, unknown>>({ ...(shop ?? {}) });
  const setShop = (key: string, value: unknown) => setShopValues((c) => ({ ...c, [key]: value }));
  const uploadShop = (key: string) => (e: { target: { files?: FileList | null } }) => { const f = e.target.files?.[0]; if (!f) return; const r = new FileReader(); r.onload = () => setShop(key, String(r.result)); r.readAsDataURL(f); };
  const firms = shop ? [{ id: "main", firmName: String(shop.shopName ?? ""), gstin: String(shop.gstin ?? ""), isDefault: true }, ...(api.store.firms ?? []).map((f) => ({ id: String(f.id), firmName: String(f.shopName ?? f.firmName ?? ""), gstin: String(f.gstin ?? ""), isDefault: false }))] : [];
  const set = (key: string, value: unknown) => setValues((c) => ({ ...c, [key]: value }));
  const toggle = (key: string, label: string, hint?: string) => (
    <label className="ag-setting-toggle"><input type="checkbox" checked={Boolean(values[key])} onChange={(e) => set(key, e.target.checked)} /><span><b>{label}</b>{hint ? <small>{hint}</small> : null}</span></label>
  );
  const field = (key: string) => {
    const v = values[key];
    const choices:Record<string,string[]>={printPaperSize:["A4","A5","Thermal 3 inch"],printOrientation:["portrait","landscape"],printDefaultPrinter:["regular","thermal"],printThermalWidth:["2 inch","3 inch","4 inch"],printCompanyNameTextSize:["Small","Medium","Large"],printAccentColor:["default","teal","navy","black","maroon","green","slate"],printAmountWords:["Indian","International"]};
    if(choices[key])return <label key={key} className="ag-setting-field"><span>{labelOf(key)}</span><select value={String(v??choices[key][0])} onChange={e=>set(key,e.target.value)}>{choices[key].map(option=><option key={option} value={option}>{option==="default"?"Design default":option}</option>)}</select></label>;
    if (typeof v === "boolean" || v === undefined && /Enabled|enable|show|Show/.test(key)) return <span key={key}>{toggle(key, labelOf(key))}</span>;
    return <label key={key} className="ag-setting-field"><span>{labelOf(key)}</span><input type={typeof v === "number" ? "number" : "text"} value={String(v ?? "")} onChange={(e) => set(key, typeof v === "number" ? Number(e.target.value) : e.target.value)} /></label>;
  };
  const nested = (parent: string) => {
    const obj = (values[parent] && typeof values[parent] === "object" ? values[parent] : {}) as Record<string, unknown>;
    return <div className="ag-settings-content ag-settings-content-full"><section className="ag-settings-card"><h2>{labelOf(parent)}</h2><div className="ag-settings-grid">
      {Object.entries(obj).filter(([, v]) => ["boolean","string","number"].includes(typeof v)).map(([k, v]) => typeof v === "boolean"
        ? <label key={k} className="ag-setting-toggle"><input type="checkbox" checked={v} onChange={(e) => set(parent, { ...obj, [k]: e.target.checked })} /><span><b>{labelOf(k)}</b></span></label>
        : <label key={k} className="ag-setting-field"><span>{labelOf(k)}</span><input type={typeof v === "number" ? "number" : "text"} value={String(v)} onChange={(e) => set(parent, { ...obj, [k]: typeof v === "number" ? Number(e.target.value) : e.target.value })} /></label>)}
    </div></section></div>;
  };
  const backup = () => {
    const blob = new Blob([JSON.stringify(api.store, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob); const a = document.createElement("a");
    a.href = url; a.download = "agriledger-backup.json"; a.click(); URL.revokeObjectURL(url); notify("Backup downloaded");
  };
  const save = () => {
    const row = { ...(saved ?? {}), ...values, id: saved?.id ?? "settings" };
    if (saved) api.update("settings", row, "Settings saved"); else api.create("settings", row);
    if (shop) api.update("shop", { ...shop, ...shopValues }, "Print details saved");
    (document.documentElement.style as CSSStyleDeclaration & { zoom: string }).zoom = `${Number(values.zoom ?? 100)}%`;
    notify("Settings saved successfully");
  };
  return <div className="ag-settings-page">
    <aside className="ag-settings-rail"><div className="ag-settings-rail-head"><b>Settings</b><Settings2 size={18}/></div>
      <nav className="ag-settings-tab-list"><input className="ag-settings-search" value={tabQuery} onChange={(e) => setTabQuery(e.target.value)} placeholder="Search settings..." aria-label="Search settings" />
        {(() => { const q = tabQuery.trim().toLowerCase(); const matches = TABS.filter((t) => !q || t.toLowerCase().includes(q) || (GROUPS[t] ?? []).some(([title, keys]) => title.toLowerCase().includes(q) || keys.some((k) => labelOf(k).toLowerCase().includes(q)))); return matches.length ? matches.map((t) => <button key={t} className={tab === t ? "active" : ""} onClick={() => { setTab(t); }}>{<Settings2 size={15}/>}{t}</button>) : <p className="ag-settings-noresults">No settings match “{tabQuery}”.</p>; })()}
        {!tabQuery.trim() && <><button onClick={() => go("shop")}><Store size={15}/> Shop Profile</button>
        <button onClick={() => go("tax-settings")}><ReceiptText size={15}/> Tax rates</button></>}
      </nav></aside>
    <main className="ag-settings-workspace">
      <div className="ag-settings-page-head"><div><h1>{tab}</h1><p>{tab==="Database"?"Connect securely to the new cloud database.":"Settings saved here are used across AgriLedger modules."}</p></div>
      <div className="ag-settings-head-actions">{tab!=="Database"&&<button className="ag-btn ag-btn-primary" onClick={save}>Save settings</button>}</div></div>
      {tabQuery.trim() ? (() => { const q = tabQuery.trim().toLowerCase(); const hits = Object.entries(GROUPS).flatMap(([t, groups]) => groups.flatMap(([title, keys]) => keys.filter((k) => labelOf(k).toLowerCase().includes(q) || title.toLowerCase().includes(q) || t.toLowerCase().includes(q)).map((k) => ({ t, title, k })))); const tabHits = TABS.filter((t) => t.toLowerCase().includes(q)); return hits.length || tabHits.length ? <div className="ag-settings-content ag-settings-content-full"><section className="ag-settings-card"><h2>Matching settings</h2><div className="ag-settings-grid">{hits.map(({ t, k }) => <span key={t+k} onClick={() => setTab(t)}>{field(k)}</span>)}{!hits.length && tabHits.map((t) => <button key={t} type="button" className="ag-btn ag-btn-soft" onClick={() => { setTab(t); setTabQuery(""); }}>Open {t}</button>)}</div></section></div> : <div className="ag-settings-placeholder"><h2>No results</h2><p>No setting matches “{tabQuery}”. Clear the search to see all settings.</p><button type="button" className="ag-btn ag-btn-primary" onClick={() => setTabQuery("")}>Clear search</button></div>; })()
      : tab === "Database" ? <DatabaseConnectionPanel />
      : tab === "General" ? <General values={values} set={set} toggle={toggle} firms={firms} go={(s) => go(s === "firms" ? "shop" : s)} backup={backup} notify={notify} />
      : tab === "Party" ? nested("partySettings")
      : tab === "Item" ? nested("itemSettings")
      : tab === "Transaction Message" ? nested("transactionMessage")
      : tab === "Module Mapping" ? <div className="ag-settings-content ag-settings-content-full">{[["General","Sale Bill, Dashboard, Backup"],["Transaction","Sale Bill, Invoices, Returns, Payments"],["Print","Print, PDF, WhatsApp bill"],["Taxes & GST","Sale Bill GST, GST summary"],["Party","Customers, Suppliers, Dues"],["Item","Products, Stock, Batches"],["Transaction Message","WhatsApp queue"]].map(([g, mods]) => <section key={g} className="ag-settings-card"><h2>{g}</h2><p className="ag-settings-description">{mods}</p></section>)}</div>
      : <div className={`ag-settings-content ag-settings-content-full${tab==="Print"?" ag-settings-print":""}`}>
        {tab==="Print"&&<section className="ag-settings-card ag-print-settings-layout"><div className="ag-print-setting-title"><div><h2>Default invoice design</h2><p className="ag-settings-description">Choose from 15 layouts. Scroll to see the remaining designs. Save settings to make it your default; Edit Print can override it for a single invoice.</p></div><span>{PRINT_DESIGN_LABELS[Math.max(0,PRINT_DESIGNS.findIndex(d=>d===shopValues.printDesign))]}</span></div><div className="ag-print-settings-themes" aria-label="Print design layouts">{PRINT_DESIGNS.map((d,i)=><button key={d} type="button" className={`ag-print-theme-thumb ag-print-thumb-${i+1}${(shopValues.printDesign||PRINT_DESIGNS[0])===d?" ag-on":""}`} aria-pressed={(shopValues.printDesign||PRINT_DESIGNS[0])===d} onClick={()=>setShop("printDesign",d)}><span className="ag-print-thumb-paper" aria-hidden="true"><i/><em/><span/><span/><span/><b/></span><strong>{PRINT_DESIGN_LABELS[i]}</strong>{(shopValues.printDesign||PRINT_DESIGNS[0])===d&&<small>✓ Selected</small>}</button>)}</div></section>}
        {tab === "Print" && <section className="ag-settings-card ag-print-settings-identity"><h2>Company, GST and payment details</h2><p className="ag-settings-description">Logo, shop, bank QR, phone and licences below print on every bill, PDF and WhatsApp bill. Upload a bank or UPI QR image to include it in a consistent downloadable invoice. Press Save settings.</p><div className="ag-settings-grid">
          {[["shopName","Shop name"],["phone","Phone"],["email","Email"],["gstin","GSTIN"],["gstLegalName","GST registered legal name"],["gstAddress","GST registered full address"],["address","Shop address"],["town","Town"],["district","District"],["state","State"],["pin","PIN code"],["fertilizerLicence","Fertilizer licence no."],["insecticideLicence","Insecticide licence no."],["seedLicence","Seed licence no."],["bankName","Bank name"],["bankBranch","Bank branch"],["accountName","Account name"],["accountNo","Bank account no."],["ifsc","IFSC code"],["upiId","UPI ID"],["terms","Terms printed at bottom"]].map(([k,label]) => <label key={k} className="ag-setting-field"><span>{label}</span><input value={String(shopValues[k] ?? "")} onChange={(e) => setShop(k, e.target.value)} /></label>)}
          {[["logo","Shop logo photo"],["bankQr","Bank / UPI QR photo (optional)"],["signature","Authorised signature photo"]].map(([k,label]) => <label key={k} className="ag-setting-field"><span>{label}</span>{shopValues[k] ? <img src={String(shopValues[k])} alt={label} style={{width:64,height:64,objectFit:"contain"}} /> : null}<input type="file" accept="image/*" onChange={uploadShop(k)} /></label>)}
          <label className="ag-setting-field"><span>Print design</span><select value={String(shopValues.printDesign ?? "Design 1 - Classic")} onChange={(e) => setShop("printDesign", e.target.value)}>{PRINT_DESIGNS.map((d,i) => <option key={d} value={d}>{PRINT_DESIGN_LABELS[i]}</option>)}</select></label>
        </div></section>}
        {(GROUPS[tab] ?? []).map(([title, keys]) => <section key={title} className="ag-settings-card"><h2>{title}</h2><div className="ag-settings-grid">{keys.map(field)}</div></section>)}</div>}
    </main></div>;
}
export default Settings;
