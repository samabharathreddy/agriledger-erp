import React from "react";
import { Building2, Download, FileClock, Plus } from "lucide-react";

type Firm = { id: string; firmName?: string; name?: string; gstin?: string; isDefault?: boolean };
type GeneralProps = {
  values: Record<string, unknown>;
  set: (key: string, value: unknown) => void;
  toggle: (key: string, label: string, hint?: string) => React.ReactNode;
  firms: Firm[];
  go: (screen: string, newTab?: boolean) => void;
  backup: () => void;
  notify: (message: string) => void;
};

/** General tab extracted from the AgriLedger Settings workspace. */
export function General({ values, set, toggle, firms, go, backup, notify }: GeneralProps) {
  return <div className="ag-settings-content ag-settings-content-full">

        <section className="ag-settings-card"><h2>Application</h2><div className="ag-settings-grid">
          {toggle("enablePasscode", "Enable Passcode")}
          <label className="ag-setting-field"><span>Business Currency</span><select value={String(values.currency)} onChange={e => set("currency", e.target.value)}><option>INR (₹)</option><option>USD ($)</option><option>EUR (€)</option><option>GBP (£)</option></select></label>
          <label className="ag-setting-field"><span>Amount decimal places</span><input type="number" min="0" max="4" value={Number(values.decimalPlaces)} onChange={e => set("decimalPlaces", Math.max(0, Math.min(4, Number(e.target.value))))}/></label>
          {toggle("gstinEnabled", "GSTIN Number")}
          {toggle("stopNegativeStock", "Stop Sale on Negative Stock")}
          {toggle("blockNewItems", "Block New Items from Transaction Form")}
          {toggle("blockNewParties", "Block New Parties from Transaction Form")}
        </div></section>
        <section className="ag-settings-card"><div className="ag-settings-card-title"><h2>Multi Firm</h2><button onClick={() => go("firms", true)}><Plus size={13}/> Add Firm</button></div><div className="ag-settings-firm-list">{firms.length ? firms.map(firm => <div key={firm.id}><input type="radio" checked={Boolean(firm.isDefault)} readOnly/><Building2 size={16}/><span><b>{String(firm.firmName || firm.name || "Unnamed firm")}</b><small>{String(firm.gstin || "GSTIN not added")}</small></span><button onClick={() => go("firms")}>Edit</button></div>) : <p className="ag-settings-description">No firm profiles added yet.</p>}</div></section>
        <section className="ag-settings-card"><h2>Backup & History</h2><div className="ag-settings-grid">{toggle("autoBackup", "Auto Backup")}{toggle("auditTrail", "Audit Trail")}</div><p className="ag-settings-description">Last backup: Not available</p><div className="ag-settings-backup"><span><FileClock size={16}/> Backup shop data</span><button className="ag-btn ag-btn-outline" onClick={backup}><Download size={15}/> Backup now</button></div></section>
        <section className="ag-settings-card"><h2>More Transactions</h2><div className="ag-settings-grid">{toggle("estimateEnabled", "Estimate/Quotation")}{toggle("proformaEnabled", "Proforma Invoice")}{toggle("orderEnabled", "Sale/Purchase Order")}{toggle("otherIncomeEnabled", "Other Income")}{toggle("fixedAssetsEnabled", "Fixed Assets (FA)")}</div></section>
        <section className="ag-settings-card"><h2>Stock Transfer Between Godowns</h2><p className="ag-settings-description">Manage your stores/godowns and transfer stock between them.</p>{toggle("godownEnabled", "Godown management & Stock transfer")}</section>
        <section className="ag-settings-card"><h2>Customize Your View</h2><div className="ag-settings-zoom"><div><b>Choose your screen zoom/scale</b><small>Adjust the application size to fit your preferences.</small></div><input type="range" min="70" max="130" step="5" value={Number(values.zoom)} onChange={e => set("zoom", Number(e.target.value))}/><strong>{String(values.zoom)}%</strong><button className="ag-btn ag-btn-outline" onClick={() => { (document.documentElement.style as CSSStyleDeclaration & {zoom:string}).zoom = `${Number(values.zoom)}%`; notify("Screen zoom applied"); }}>Apply</button>
  </div></section></div>;
}

export default General;
