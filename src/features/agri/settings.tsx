import { useState } from "react";
import { Printer, ReceiptText, Settings2, Store } from "lucide-react";
import { General } from "./settings-general";
import type { ScreenProps } from "./shell";

const DEFAULTS: Record<string, unknown> = {
  enablePasscode: false, currency: "INR (₹)", decimalPlaces: 2, gstinEnabled: true,
  stopNegativeStock: false, blockNewItems: false, blockNewParties: false,
  estimateEnabled: true, proformaEnabled: false, orderEnabled: true,
  otherIncomeEnabled: false, fixedAssetsEnabled: false, godownEnabled: false,
  autoBackup: false, auditTrail: true, zoom: 100,
};

/** Settings workspace integrated from settings-general-export; General tab uses the existing shop store. */
export function Settings({ api, go, notify }: ScreenProps) {
  const saved = (api.store.settings ?? [])[0];
  const [values, setValues] = useState<Record<string, unknown>>({ ...DEFAULTS, ...(saved ?? {}) });
  const shop = (api.store.shop ?? [])[0];
  const firms = shop ? [{ id: shop.id, firmName: String(shop.shopName ?? ""), gstin: String(shop.gstin ?? ""), isDefault: true }] : [];
  const set = (key: string, value: unknown) => setValues((current) => ({ ...current, [key]: value }));
  const toggle = (key: string, label: string, hint?: string) => (
    <label className="ag-setting-toggle"><input type="checkbox" checked={Boolean(values[key])} onChange={(e) => set(key, e.target.checked)} /><span><b>{label}</b>{hint ? <small>{hint}</small> : null}</span></label>
  );
  const backup = () => {
    const blob = new Blob([JSON.stringify(api.store, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a"); a.href = url; a.download = "agriledger-backup.json"; a.click();
    URL.revokeObjectURL(url); notify("Backup downloaded");
  };
  const save = () => {
    const row = { ...(saved ?? {}), ...values, id: saved?.id ?? "settings" };
    if (saved) api.update("settings", row, "Settings saved"); else api.create("settings", row);
    notify("Settings saved successfully");
  };
  return <div className="ag-settings-page">
    <aside className="ag-settings-rail"><div className="ag-settings-rail-head"><b>Settings</b><Settings2 size={18}/></div>
      <nav className="ag-settings-tab-list">
        <button className="active"><Settings2 size={16}/> General</button>
        <button onClick={() => go("shop")}><Store size={16}/> Shop Profile</button>
        <button onClick={() => go("tax-settings")}><ReceiptText size={16}/> Taxes & GST</button>
        <button onClick={() => go("shop")}><Printer size={16}/> Print</button>
      </nav></aside>
    <main className="ag-settings-workspace">
      <div className="ag-settings-page-head"><div><h1>General</h1><p>Application preferences and business setup.</p></div>
      <div className="ag-settings-head-actions"><button className="ag-btn ag-btn-primary" onClick={save}>Save settings</button></div></div>
      <General values={values} set={set} toggle={toggle} firms={firms} go={(screen) => go(screen === "firms" ? "shop" : screen)} backup={backup} notify={notify} />
    </main></div>;
}
export default Settings;
