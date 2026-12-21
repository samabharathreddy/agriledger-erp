import { Minus, Plus, Printer, Search, Trash2, Undo2 } from "lucide-react";
import type { ReactNode } from "react";
import { useEffect, useMemo, useState } from "react";
import { date as fmtDate, daysUntil, linesOf, money, nextNumber, num, text, totalsOf, uid } from "./format";
import { actionsFor } from "./actions";
import { buildDoc, listDoc } from "./print";
import type { ScreenProps } from "./shell";
import type { AgriStore } from "./store";
import type { Field, Line, ModuleDef, Row, Section } from "./types";
import { Cell, Drawer, Empty, FieldControl, RowMenu, Stats } from "./ui";

type Values = Record<string, unknown>;

const visibleSections = (sections: Section[], values: Values) =>
  sections.filter((section) => !section.showIf || section.showIf(values));

const visibleFields = (section: Section, values: Values) =>
  section.fields.filter((field) => !field.showIf || field.showIf(values));

const blankValues = (module: ModuleDef, rows: Row[]): Values => {
  const values: Values = {};
  (module.sections ?? []).forEach((section) =>
    section.fields.forEach((field) => {
      if (field.initial !== undefined) values[field.key] = field.initial;
      else if (field.type === "lines") values[field.key] = [];
      else if (field.type === "toggle") values[field.key] = false;
      else values[field.key] = "";
    }),
  );
  if (module.idPrefix && module.numberKey) values[module.numberKey] = nextNumber(rows, module.numberKey, module.idPrefix);
  return values;
};

/** Checks only the fields that are on screen, so hidden category fields never block saving. */
const validate = (module: ModuleDef, values: Values): Record<string, string> => {
  const errors: Record<string, string> = {};
  visibleSections(module.sections ?? [], values).forEach((section) =>
    visibleFields(section, values).forEach((field: Field) => {
      const value = values[field.key];
      if (field.type === "lines") {
        const lines = Array.isArray(value) ? (value as Line[]) : [];
        if (field.required && lines.length === 0) errors[field.key] = "Add at least one item.";
        else if (lines.some((line) => !line.product)) errors[field.key] = "Choose a product on every line, or remove the empty line.";
        else if (lines.some((line) => num(line.qty) <= 0)) errors[field.key] = "Quantity must be more than zero on every line.";
        return;
      }
      if (field.required && text(value).trim() === "") errors[field.key] = `Enter the ${field.label.toLowerCase()}.`;
      else if (field.required && field.type === "money" && num(value) <= 0) errors[field.key] = "Enter an amount more than zero.";
    }),
  );
  if ((module.id === "sales-invoices" || module.id === "purchase-bills") && num(values.paid) > totalsOf(values).total) {
    errors.paid = `This is more than the bill total of ${money(totalsOf(values).total)}.`;
  }
  if (text(values.aadhaarNo) && text(values.aadhaarNo).replace(/\D/g, "").length !== 12) {
    errors.aadhaarNo = "An Aadhaar number has 12 digits.";
  }
  if (module.id === "products" && num(values.mrp) > 0 && num(values.sellPrice) > num(values.mrp)) {
    errors.sellPrice = "Selling price is above MRP. Selling above MRP is not allowed.";
  }
  if (text(values.expiryDate) && text(values.mfgDate) && daysUntil(values.expiryDate, text(values.mfgDate)) <= 0) {
    errors.expiryDate = "Expiry date must be after the manufacturing date.";
  }
  return errors;
};

function FormBody({
  module,
  values,
  errors,
  onChange,
  api,
}: {
  module: ModuleDef;
  values: Values;
  errors: Record<string, string>;
  onChange: (key: string, value: unknown) => void;
  api: AgriStore;
}) {
  return (
    <>
      {visibleSections(module.sections ?? [], values).map((section) => (
        <section className="ag-form-section" key={section.title}>
          <header>
            <h3>{section.title}</h3>
            {section.description && <p>{section.description}</p>}
          </header>
          <div className="ag-form-grid">
            {visibleFields(section, values).map((field) => (
              <FieldControl
                key={field.key}
                field={field}
                value={values[field.key]}
                error={errors[field.key]}
                store={api.store}
                onChange={(value) => onChange(field.key, value)}
              />
            ))}
          </div>
        </section>
      ))}
    </>
  );
}


/* ------------------------------------------------------------------ */
/* Sales return — dedicated best screen (not the old generic form)     */
/* ------------------------------------------------------------------ */

const RETURN_REASONS = ["Bought extra", "Wrong item given", "Damaged pack", "Leaking pack", "Near expiry", "Other"];
const RETURN_SETTLEMENTS = ["Adjust in ledger", "Cash refund", "UPI refund"];

/** Qty already returned against an invoice, per product+batch, excluding one return. */
const alreadyReturnedQty = (api: AgriStore, invoiceNo: string, excludeId: string) => {
  const map = new Map<string, number>();
  (api.store["sales-returns"] ?? [])
    .filter((row) => text(row.invoiceNo) === invoiceNo && row.id !== excludeId)
    .forEach((row) => linesOf(row).forEach((line) => {
      const key = `${line.product}::${line.batch}`;
      map.set(key, (map.get(key) ?? 0) + num(line.qty));
    }));
  return map;
};

function ReturnForm({ values, errors, onChange, api, isNew }: {
  values: Values; errors: Record<string, string>;
  onChange: (key: string, value: unknown) => void; api: AgriStore; isNew: boolean;
}) {
  const invoices = (api.store["sales-invoices"] ?? []).filter((row) => row.status !== "Cancelled");
  const invoice = invoices.find((row) => text(row.no) === text(values.invoiceNo));
  const customer = (api.store.customers ?? []).find((row) => text(row.name) === text(values.customer));
  const lines = linesOf(values);
  const sold = invoice ? linesOf(invoice) : [];
  const returned = alreadyReturnedQty(api, text(values.invoiceNo), text(values.id));
  const original = !isNew ? (api.store["sales-returns"] ?? []).find((row) => row.id === values.id) : undefined;
  const totals = totalsOf(values);
  // Money logic mirrors the store exactly: unpaid part leaves the ledger,
  // only the paid part is refunded. Editing adds the old return back first.
  const dueBefore = invoice
    ? Math.max(0, totalsOf(invoice).total - num(invoice.paid) - num(invoice.returnedAmount) + (original ? totalsOf(original).total : 0))
    : 0;
  const ledgerAmount = invoice ? Math.min(totals.total, dueBefore) : values.refundMode === "Adjust in ledger" ? totals.total : 0;
  const refundAmount = Math.max(0, totals.total - ledgerAmount);
  const dueAfter = Math.max(0, dueBefore - totals.total);
  const returnQty = lines.reduce((sum, line) => sum + num(line.qty), 0);

  const maxFor = (line: Line, index: number) => {
    if (!invoice) return 9999;
    const key = `${line.product}::${line.batch}`;
    const soldQty = sold.filter((l) => `${l.product}::${l.batch}` === key).reduce((a, l) => a + num(l.qty), 0);
    const others = lines.reduce((a, l, i) => (i !== index && `${l.product}::${l.batch}` === key ? a + num(l.qty) : a), 0);
    return Math.max(0, soldQty - (returned.get(key) ?? 0) - others);
  };
  const setLine = (index: number, patch: Partial<Line>) =>
    onChange("lines", lines.map((line, i) => (i === index ? { ...line, ...patch } : line)));
  const pickInvoice = (no: string) => {
    const picked = invoices.find((row) => text(row.no) === no);
    onChange("invoiceNo", no);
    if (!picked) return;
    onChange("customer", text(picked.customer));
    const already = alreadyReturnedQty(api, no, text(values.id));
    onChange("lines", linesOf(picked)
      .map((line) => ({ ...line, qty: Math.max(0, num(line.qty) - (already.get(`${line.product}::${line.batch}`) ?? 0)) }))
      .filter((line) => line.qty > 0));
  };
  const pickSettlement = (mode: string) => {
    onChange("refundMode", mode);
    onChange("status", mode === "Adjust in ledger" ? "Adjusted" : "Refunded");
  };

  return (
    <div className="ag-return">
      <section className="ag-return-hero">
        <span className="ag-return-hero-icon"><Undo2 size={22} /></span>
        <div className="ag-return-hero-main">
          <b>{invoice ? `Return against ${text(invoice.no)}` : "Sales return / credit note"}</b>
          <small>{text(values.customer) || "Choose the farmer"}{customer?.village ? ` · ${text(customer.village)}` : ""}{customer?.phone ? ` · ${text(customer.phone)}` : ""}</small>
        </div>
        <div className="ag-return-hero-total"><small>Return value</small><b>{money(totals.total)}</b><small>{returnQty} qty</small></div>
      </section>

      {invoice && (
        <section className="ag-return-bill">
          <div><small>Bill total</small><b>{money(totalsOf(invoice).total)}</b></div>
          <div><small>Paid</small><b>{money(invoice.paid)}</b></div>
          <div><small>Already returned</small><b>{money(num(invoice.returnedAmount) - (original ? totalsOf(original).total : 0))}</b></div>
          <div><small>Due before return</small><b className="ag-return-due">{money(dueBefore)}</b></div>
          <div><small>Bill date</small><b>{fmtDate(invoice.date)}</b></div>
        </section>
      )}

      <section className="ag-return-card">
        <h3>Return details</h3>
        <div className="ag-return-grid">
          <label>Original invoice
            <select value={text(values.invoiceNo)} onChange={(e) => pickInvoice(e.target.value)}>
              <option value="">Select invoice…</option>
              {invoices.map((row) => <option key={row.id} value={text(row.no)}>{text(row.no)} · {text(row.customer)} · {money(totalsOf(row).total)}</option>)}
            </select>
          </label>
          <label>Farmer
            <select value={text(values.customer)} onChange={(e) => onChange("customer", e.target.value)}>
              <option value="">Select farmer…</option>
              {(api.store.customers ?? []).map((row) => <option key={row.id} value={text(row.name)}>{text(row.name)}{row.village ? ` · ${text(row.village)}` : ""}</option>)}
            </select>
            {errors.customer && <em className="ag-field-error">{errors.customer}</em>}
          </label>
          <label>Return number<input value={text(values.no)} onChange={(e) => onChange("no", e.target.value)} /></label>
          <label>Return date<input type="date" value={text(values.date)} onChange={(e) => onChange("date", e.target.value)} /></label>
        </div>
        <div className="ag-return-reasons" role="group" aria-label="Return reason">
          {RETURN_REASONS.map((reason) => (
            <button key={reason} type="button" className={values.reason === reason ? "ag-on" : ""} onClick={() => onChange("reason", reason)}>{reason}</button>
          ))}
        </div>
      </section>

      <section className="ag-return-card">
        <div className="ag-return-card-head"><h3>Items returned</h3><span>Qty cannot go above sold − already returned</span></div>
        {errors.lines && <p className="ag-field-error" role="alert">{errors.lines}</p>}
        <div className="ag-return-lines">
          {lines.map((line, index) => {
            const max = maxFor(line, index);
            const key = `${line.product}::${line.batch}`;
            const soldQty = sold.filter((l) => `${l.product}::${l.batch}` === key).reduce((a, l) => a + num(l.qty), 0);
            const amount = num(line.qty) * num(line.rate) * (1 + num(line.gst) / 100);
            return (
              <article className={`ag-return-line ${num(line.qty) <= 0 ? "ag-return-line-off" : ""}`} key={index}>
                <div className="ag-return-product">
                  {invoice ? <b>{line.product}</b> : (
                    <select value={line.product} onChange={(e) => {
                      const product = (api.store.products ?? []).find((row) => text(row.name) === e.target.value);
                      setLine(index, { product: e.target.value, rate: num(product?.sellPrice), gst: num(product?.gst) });
                    }}>
                      <option value="">Select product…</option>
                      {(api.store.products ?? []).map((row) => <option key={row.id} value={text(row.name)}>{text(row.name)}</option>)}
                    </select>
                  )}
                  <small>
                    {line.batch ? `Batch ${line.batch}` : "No batch"}
                    {line.expiry ? ` · Exp ${fmtDate(line.expiry)}` : ""}
                    {invoice ? ` · Sold ${soldQty} · Already returned ${returned.get(key) ?? 0} · Can return ${max}` : ""}
                  </small>
                </div>
                <div className="ag-return-rate"><small>Price/Unit</small><b>{money(line.rate)}</b>{num(line.gst) > 0 && <small>+ GST {num(line.gst)}%</small>}</div>
                <div className="ag-return-qty">
                  <small>Return qty</small>
                  <span>
                    <button type="button" aria-label="Less qty" onClick={() => setLine(index, { qty: Math.max(0, num(line.qty) - 1) })}><Minus size={15} /></button>
                    <input type="number" min={0} max={max} value={num(line.qty)} aria-label={`Return qty for ${line.product}`}
                      onChange={(e) => setLine(index, { qty: Math.min(max, Math.max(0, num(e.target.value))) })} />
                    <button type="button" aria-label="More qty" disabled={num(line.qty) >= max} onClick={() => setLine(index, { qty: Math.min(max, num(line.qty) + 1) })}><Plus size={15} /></button>
                  </span>
                  {invoice && num(line.qty) >= max && max > 0 && <small className="ag-return-max">Full balance qty</small>}
                </div>
                <div className="ag-return-amount"><small>Amount</small><b>{money(amount)}</b></div>
                <button type="button" className="ag-return-remove" aria-label={`Remove ${line.product}`}
                  onClick={() => onChange("lines", lines.filter((_, i) => i !== index))}><Trash2 size={16} /></button>
              </article>
            );
          })}
          {lines.length === 0 && <p className="ag-return-empty">Select the original invoice above — its items will load here with sold qty.</p>}
        </div>
        {!invoice && (
          <button type="button" className="ag-btn ag-btn-soft" onClick={() => onChange("lines", [...lines, { product: "", batch: "", qty: 1, rate: 0, gst: 0 }])}>
            <Plus size={16} /> Add item
          </button>
        )}
      </section>

      <section className="ag-return-card">
        <h3>Settlement</h3>
        <div className="ag-return-settle" role="group" aria-label="How the return is settled">
          {RETURN_SETTLEMENTS.map((mode) => (
            <button key={mode} type="button" className={values.refundMode === mode ? "ag-on" : ""} onClick={() => pickSettlement(mode)}>
              <b>{mode}</b>
              <small>{mode === "Adjust in ledger" ? "Reduces farmer due" : mode === "Cash refund" ? "Cash back to farmer" : "UPI back to farmer"}</small>
            </button>
          ))}
        </div>
        <label className="ag-return-restock">
          <span><b>Put back into saleable stock</b><small>Product + batch stock both increase. Switch off for opened, leaking or expired packs.</small></span>
          <button type="button" role="switch" aria-checked={Boolean(values.restock)} className={values.restock ? "ag-on" : ""}
            onClick={() => onChange("restock", !values.restock)}><i /></button>
        </label>
        <dl className="ag-return-summary">
          <div><dt>Return total ({returnQty} qty)</dt><dd>{money(totals.total)}</dd></div>
          <div><dt>Ledger / due reduced</dt><dd>− {money(ledgerAmount)}</dd></div>
          <div><dt>Refund to farmer</dt><dd>{money(refundAmount)}</dd></div>
          {invoice && <div className="ag-return-summary-due"><dt>Farmer due after return</dt><dd>{money(dueAfter)}</dd></div>}
        </dl>
      </section>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* List + add/edit drawer                                              */
/* ------------------------------------------------------------------ */

export interface RecordsScreenProps extends ScreenProps {
  module: ModuleDef;
  /** Set by the shell when another screen asks for "new record" straight away. */
  openNew?: boolean;
  onOpened?: () => void;
  /** Extra filter from a wrapping screen, e.g. the date range on Sales invoices. */
  filter?: (row: Row) => boolean;
  /** Shown in place of the standard stats strip. */
  above?: ReactNode;
  /** Extra controls placed in the toolbar, before the search box. */
  toolbarExtra?: ReactNode;
  /** Replaces the "New …" button in the page head. */
  primary?: { label: string; onClick: () => void };
  /** When given, clicking a row opens this instead of the edit form. */
  onRowOpen?: (row: Row) => void;
  /** Open the edit form for this record id as soon as the screen shows. */
  openEditId?: string;
  /** Words describing the active outer filter, printed on the list. */
  filterLabel?: string;
}

/** Collapse duplicate product catalogue rows for display only. Original records stay saved. */
const uniqueProductRows = (rows: Row[]): Row[] => {
  const groups = new Map<string, Row[]>();
  rows.forEach((row) => {
    const name = text(row.name).trim().replace(/\\s+/g, " ").toLocaleLowerCase();
    const pack = text(row.packSize).trim().replace(/\\s+/g, " ").toLocaleLowerCase();
    const unit = text(row.unit).trim().toLocaleLowerCase();
    const category = text(row.category).trim().toLocaleLowerCase();
    const key = [name, pack, unit, category].join("::");
    const group = groups.get(key) ?? [];
    group.push(row);
    groups.set(key, group);
  });
  return [...groups.values()].map((group) => {
    if (group.length === 1) return group[0];
    const first = group[0];
    const brands = [...new Set(group.map((row) => text(row.brand).trim()).filter(Boolean))];
    return {
      ...first,
      stock: group.reduce((total, row) => total + num(row.stock), 0),
      brand: brands.join(", "),
      duplicateCount: group.length,
      duplicateProductIds: group.map((row) => row.id),
    };
  });
};

export function RecordsScreen(props: RecordsScreenProps) {
  const { module, api, notify, go, ui, openNew, prefill, onOpened, filter, above, toolbarExtra, primary, onRowOpen, openEditId, filterLabel } = props;
  const savedRows = api.store[module.id] ?? [];
  // Group duplicate product names in the catalogue without deleting or merging source records.
  const rows = module.id === "products" ? uniqueProductRows(savedRows) : savedRows;
  const columns = module.columns ?? [];
  const [query, setQuery] = useState("");
  const [tab, setTab] = useState("All");
  const [editing, setEditing] = useState<{ values: Values; isNew: boolean } | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [confirmDelete, setConfirmDelete] = useState(false);
  /** Click a column heading to sort by it; click again to reverse. */
  const [sort, setSort] = useState<{ key: string; down: boolean } | null>(null);
  const [selectedProduct, setSelectedProduct] = useState<Row | null>(null);
  const [seasonSel, setSeasonSel] = useState("Rabi 2026-27");
  const [productTab, setProductTab] = useState<"Overview" | "Manufacturers & Batches" | "Transactions">("Overview");

  // Opened from a shortcut elsewhere (for example "Receive payment" on an invoice).
  // Values handed over by that screen are laid over the blank form.
  useEffect(() => {
    if (!openNew) return;
    const blank = blankValues(module, api.store[module.id] ?? []);
    const given = Object.fromEntries(Object.entries(prefill ?? {}).filter(([, value]) => value !== undefined));
    setErrors({});
    setEditing({ values: { ...blank, ...given }, isNew: true });
    onOpened?.();
    // Runs only when the shortcut flag flips; the other values are read once on purpose.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openNew]);

  useEffect(() => {
    const target = openEditId ? (api.store[module.id] ?? []).find((row) => row.id === openEditId) : undefined;
    if (target) setEditing({ values: { ...blankValues(module, []), ...target }, isNew: false });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openEditId]);

  const searchKeys = module.searchKeys ?? columns.map((column) => column.key);
  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const list = rows.filter((row) => {
      if (filter && !filter(row)) return false;
      if (module.tabs && tab !== "All" && text(row[module.tabs.key]) !== tab) return false;
      if (["purchase-bills","e-invoices"].includes(module.id) && seasonSel !== "All seasons" && row.date) { const d=text(row.date); const y=Number(d.slice(0,4)),m=Number(d.slice(5,7)); const sn=m>=11?`Rabi ${y}-${String(y+1).slice(2)}`:m<=3?`Rabi ${y-1}-${String(y).slice(2)}`:`Kharif ${y}`; if (sn!==seasonSel) return false; }
      if (!needle) return true;
      return searchKeys.some((key) => text(row[key]).toLowerCase().includes(needle));
    });
    // Anything with an expiry date is most useful soonest-first.
    if (sort) {
      const column = columns.find((entry) => entry.key === sort.key);
      const value = (row: Row): number | string =>
        column?.kind === "linesTotal" ? totalsOf(row).total
        : column?.kind === "due" ? Math.max(0, totalsOf(row).total - num(row.paid))
        : column?.kind === "money" || column?.kind === "number" ? num(row[sort.key])
        : text(row[sort.key]).toLowerCase();
      return [...list].sort((a, b) => {
        const [x, y] = [value(a), value(b)];
        const order = typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y));
        return sort.down ? -order : order;
      });
    }
    const expiryKey = columns.find((column) => column.kind === "expiry")?.key;
    return expiryKey ? [...list].sort((a, b) => daysUntil(a[expiryKey]) - daysUntil(b[expiryKey])) : list;
  }, [rows, query, tab, module.tabs, module.id, seasonSel, searchKeys, columns, filter, sort]);

  // Tab counts follow the outer filter, so "Paid 12" means 12 in the chosen period.
  const scoped = filter ? rows.filter(filter) : rows;
  const hasLines = (module.sections ?? []).some((section) => section.fields.some((field) => field.type === "lines"));
  const totals = editing ? totalsOf(editing.values) : null;

  const startNew = () => {
    setErrors({});
    setConfirmDelete(false);
    setEditing({ values: blankValues(module, rows), isNew: true });
  };
  const startEdit = (row: Row) => {
    setErrors({});
    setConfirmDelete(false);
    setEditing({ values: { ...blankValues(module, rows), ...row }, isNew: false });
  };
  const close = () => setEditing(null);

  const save = () => {
    if (!editing) return;
    if (module.id === "sales-returns") {
      // Zero-qty rows are just "not returning this item" — drop them, then
      // cap every line at sold qty minus what earlier returns already took.
      const kept = linesOf(editing.values).filter((line) => num(line.qty) > 0);
      editing.values = { ...editing.values, lines: kept };
      const invoice = (api.store["sales-invoices"] ?? []).find((row) => text(row.no) === text(editing.values.invoiceNo));
      if (invoice?.status === "Cancelled") { setErrors({ lines: "This invoice is cancelled — a return cannot be created against it." }); return; }
      if (invoice) {
        const already = alreadyReturnedQty(api, text(invoice.no), text(editing.values.id));
        const wanted = new Map<string, number>();
        kept.forEach((line) => wanted.set(`${line.product}::${line.batch}`, (wanted.get(`${line.product}::${line.batch}`) ?? 0) + num(line.qty)));
        for (const [key, qty] of wanted) {
          const soldQty = linesOf(invoice).filter((l) => `${l.product}::${l.batch}` === key).reduce((a, l) => a + num(l.qty), 0);
          if (qty > Math.max(0, soldQty - (already.get(key) ?? 0))) {
            setErrors({ lines: `Return qty is more than the balance qty for ${key.split("::")[0]}. Reduce the qty.` });
            return;
          }
        }
      }
    }
    const found = validate(module, editing.values);
    setErrors(found);
    if (Object.keys(found).length > 0) return;
    // Paid, Partial, Credit and Unpaid follow from the money, so they are never typed wrongly.
    if ((module.id === "sales-invoices" || module.id === "purchase-bills") && editing.values.status !== "Cancelled") {
      const total = totalsOf(editing.values).total;
      const paid = num(editing.values.paid);
      const settled = paid + num(editing.values.returnedAmount);
      editing.values.status = settled >= total && total > 0 ? "Paid" : paid > 0 ? "Partial" : module.id === "sales-invoices" ? "Credit" : "Unpaid";
    }
    if (editing.isNew) {
      api.create(module.id, { ...editing.values, id: uid() });
      notify(`${capital(module.singular)} saved`);
    } else {
      api.update(module.id, editing.values as Row);
      notify(`${capital(module.singular)} updated`);
    }
    close();
  };

  const remove = () => {
    if (!editing || editing.isNew) return;
    api.remove(module.id, text(editing.values.id));
    notify(`${capital(module.singular)} deleted`);
    close();
  };

  const titleKey = module.numberKey ?? columns[0]?.key ?? "id";

  if (module.id === "products" && selectedProduct) {
    const productIds = Array.isArray(selectedProduct.duplicateProductIds) ? selectedProduct.duplicateProductIds.map(String) : [selectedProduct.id];
    const productNames = new Set(productIds.map((id) => savedRows.find((row) => row.id === id)?.name).filter(Boolean).map((name) => text(name).trim().toLowerCase()));
    const sourceProducts = savedRows.filter((row) => productIds.includes(row.id));
    const batches = (api.store.batches ?? []).filter((batch) => productNames.has(text(batch.product).trim().toLowerCase()));
    const sales = (api.store["sales-invoices"] ?? []).filter((doc) => linesOf(doc).some((line) => productNames.has(text(line.product).trim().toLowerCase())));
    const purchases = (api.store["goods-receipts"] ?? []).filter((doc) => linesOf(doc).some((line) => productNames.has(text(line.product).trim().toLowerCase())));
    const manufacturers = [...new Set([...sourceProducts.map((row) => text(row.brand)), ...batches.map((batch) => text(batch.company || batch.manufacturer || batch.supplier))].filter(Boolean))];
    return (
      <div className="ag-product-detail">
        <header className="ag-page-head">
          <div><button className="ag-link" onClick={() => setSelectedProduct(null)}>← Back to products</button><h1>{text(selectedProduct.name)}</h1><p>{text(selectedProduct.category)} · {text(selectedProduct.packSize)} {text(selectedProduct.unit)}</p></div>
          <button className="ag-btn ag-btn-primary" onClick={() => startEdit(sourceProducts[0] ?? selectedProduct)}>Edit product</button>
        </header>
        <nav className="ag-product-detail-tabs">
          {(["Overview", "Manufacturers & Batches", "Transactions"] as const).map((tab) => <button key={tab} className={productTab === tab ? "ag-on" : ""} onClick={() => setProductTab(tab)}>{tab}</button>)}
        </nav>
        {productTab === "Overview" && <>
          <div className="ag-stats">
            <div className="ag-stat"><dt>Total stock</dt><dd>{num(selectedProduct.stock).toLocaleString("en-IN")}</dd></div>
            <div className="ag-stat"><dt>Purchase price</dt><dd>{money(selectedProduct.purchasePrice)}</dd></div>
            <div className="ag-stat"><dt>Selling price</dt><dd>{money(selectedProduct.sellPrice)}</dd></div>
            <div className="ag-stat"><dt>MRP</dt><dd>{money(selectedProduct.mrp)}</dd></div>
          </div>
          <section className="ag-card"><h2>Product information</h2><dl className="ag-product-info">
            <div><dt>Category</dt><dd>{text(selectedProduct.category) || "—"}</dd></div><div><dt>Manufacturer / Brand</dt><dd>{manufacturers.join(", ") || "—"}</dd></div>
            <div><dt>Pack size</dt><dd>{text(selectedProduct.packSize) || "—"}</dd></div><div><dt>Unit</dt><dd>{text(selectedProduct.unit) || "—"}</dd></div>
            <div><dt>HSN</dt><dd>{text(selectedProduct.hsn) || "—"}</dd></div><div><dt>GST</dt><dd>{text(selectedProduct.gst) || "—"}%</dd></div>
            <div><dt>Reorder level</dt><dd>{text(selectedProduct.reorder) || "0"}</dd></div><div><dt>Status</dt><dd>{text(selectedProduct.status) || "—"}</dd></div>
          </dl></section>
        </>}
        {productTab === "Manufacturers & Batches" && <section className="ag-card ag-table-card">
          <div className="ag-card-head ag-card-head-pad"><h2>Manufacturers & batches</h2><span className="ag-count">{batches.length}</span></div>
          <div className="ag-table-scroll"><table className="ag-table"><thead><tr><th>Manufacturer / Supplier</th><th>Batch / Lot</th><th>Mfg. date</th><th>Expiry date</th><th className="ag-r">Quantity</th><th className="ag-r">Purchase rate</th><th className="ag-r">MRP</th></tr></thead><tbody>
            {batches.map((batch) => <tr key={batch.id}><td>{text(batch.company || batch.manufacturer || batch.supplier) || "—"}</td><td>{text(batch.batchNo) || "—"}</td><td>{text(batch.mfgDate) || "—"}</td><td>{text(batch.expiryDate) || "—"}</td><td className="ag-r">{num(batch.qty).toLocaleString("en-IN")}</td><td className="ag-r">{money(batch.purchaseRate || batch.rate)}</td><td className="ag-r">{money(batch.mrp)}</td></tr>)}
          </tbody></table></div>
          {batches.length === 0 && <Empty title="No batch records found">Batch details will appear when stock is received.</Empty>}
        </section>}
        {productTab === "Transactions" && <section className="ag-card ag-table-card"><div className="ag-card-head ag-card-head-pad"><h2>Purchase and sales history</h2></div><div className="ag-table-scroll"><table className="ag-table"><thead><tr><th>Type</th><th>Document</th><th>Date</th><th>Party</th><th className="ag-r">Quantity</th></tr></thead><tbody>
          {[...purchases.map((doc) => ({doc,type:"Purchase"})),...sales.map((doc) => ({doc,type:"Sale"}))].map(({doc,type}) => <tr key={doc.id}><td>{type}</td><td>{text(doc.no)}</td><td>{text(doc.date)}</td><td>{text(type === "Sale" ? doc.customer : doc.supplier)}</td><td className="ag-r">{linesOf(doc).filter((line) => productNames.has(text(line.product).trim().toLowerCase())).reduce((sum,line) => sum + num(line.qty),0).toLocaleString("en-IN")}</td></tr>)}
          </tbody></table></div></section>}
      </div>
    );
  }

  return (
    <>
      <header className="ag-page-head">
        <div>
          <h1>{module.title}</h1>
          <p>{module.description}</p>
        </div>
        <button className="ag-btn ag-btn-primary" onClick={primary ? primary.onClick : startNew}>
          <Plus size={17} /> {primary ? primary.label : `New ${module.singular}`}
        </button>
      </header>

      {["purchase-bills","e-invoices","shop","whatsapp-queue"].includes(module.id) && (
        <section className="ag-designed-banner">
          <div><b>{module.id==="purchase-bills"?"Purchase & Suppliers":module.id==="e-invoices"?"G-Invoice · Shop to Shop":module.id==="shop"?"Shop Profile":"WhatsApp Queue"}</b>
          <small>{module.id==="purchase-bills"?"Product search, batch, expiry and GST on every purchase line.":module.id==="e-invoices"?"Generate IRN, save Ack and e-Way details.":module.id==="shop"?"Logo, bank QR and print preview for every bill.":"Templates and queue ready. API connects later — messages stay queued."}</small></div>
          {["purchase-bills","e-invoices"].includes(module.id) && <label>Season <select aria-label="Season" value={seasonSel} onChange={(e)=>setSeasonSel(e.target.value)}><option>Rabi 2026-27</option><option>Kharif 2026</option><option>All seasons</option></select></label>}
          {module.id==="e-invoices" && <button className="ag-btn ag-btn-primary" onClick={()=>{const r=filtered[0]; if(!r){notify("Add a G-Invoice first");return;} api.update("e-invoices",{...r,irn:text(r.irn)||`IRN-${Date.now().toString(36).toUpperCase()}`,status:"IRN generated"},"IRN generated"); notify("IRN generated and saved");}}>Generate IRN</button>}
          {module.id==="whatsapp-queue" && <><button className="ag-btn ag-btn-primary" onClick={()=>notify("WhatsApp API not connected yet — messages stay in queue")}>Send queued</button><button className="ag-btn ag-btn-soft" onClick={()=>notify("Retry queued — API connects later")}>Retry failed</button></>}
          {module.id==="shop" && <button className="ag-btn ag-btn-soft" onClick={()=>notify("Print preview is in any bill Print — 4 designs there")}>Print preview</button>}
        </section>)}
      {above ?? (module.stats && <Stats stats={module.stats(rows, api.store)} />)}

      <section className="ag-card ag-table-card">
        <div className="ag-toolbar">
          {module.tabs && (
            <div className="ag-tabs" role="tablist" aria-label={`Filter ${module.title.toLowerCase()}`}>
              {["All", ...module.tabs.values].map((value) => {
                const count = value === "All" ? scoped.length : scoped.filter((row) => text(row[module.tabs!.key]) === value).length;
                return (
                  <button key={value} role="tab" aria-selected={tab === value} className={tab === value ? "ag-on" : ""} onClick={() => setTab(value)}>
                    {value} <span>{count}</span>
                  </button>
                );
              })}
            </div>
          )}
          <div className="ag-toolbar-end">
            {toolbarExtra}
            <label className="ag-search">
              <Search size={16} />
              <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder={`Search ${module.title.toLowerCase()}`} aria-label={`Search ${module.title.toLowerCase()}`} />
            </label>
            <button
              className="ag-btn ag-btn-soft ag-btn-icon"
              title="Print this list"
              aria-label="Print this list"
              disabled={filtered.length === 0}
              onClick={() => ui.print(listDoc(module, filtered, [filterLabel, tab !== "All" ? tab : "", query ? `matching “${query}”` : ""].filter(Boolean).join(", ") || undefined))}
            >
              <Printer size={17} />
            </button>
          </div>
        </div>

        {filtered.length === 0 ? (
          <Empty
            title={rows.length === 0 ? `No ${module.title.toLowerCase()} yet` : "Nothing matches"}
            action={
              rows.length === 0 ? (
                <button className="ag-btn ag-btn-primary" onClick={startNew}>
                  <Plus size={17} /> New {module.singular}
                </button>
              ) : (
                <button
                  className="ag-btn ag-btn-soft"
                  onClick={() => {
                    setQuery("");
                    setTab("All");
                  }}
                >
                  Clear search and filter
                </button>
              )
            }
          >
            {rows.length === 0 ? `Add your first ${module.singular} to see it here.` : "Try a different word, or clear the filter."}
          </Empty>
        ) : (
          <div className="ag-table-scroll">
            <table className="ag-table">
              <thead>
                <tr>
                  {columns.map((column) => (
                    <th key={column.key} className={isRight(column.kind) ? "ag-r" : ""} aria-sort={sort?.key === column.key ? (sort.down ? "descending" : "ascending") : undefined}>
                      <button className="ag-sort" onClick={() => setSort((current) => (current?.key === column.key ? (current.down ? null : { key: column.key, down: true }) : { key: column.key, down: false }))}>
                        {column.label}
                        <i aria-hidden="true">{sort?.key === column.key ? (sort.down ? "▼" : "▲") : ""}</i>
                      </button>
                    </th>
                  ))}
                  <th aria-label="Actions" />
                </tr>
              </thead>
              <tbody>
                {filtered.map((row) => (
                  <tr key={row.id} className={row.status === "Cancelled" ? "ag-row-void" : ""} onClick={() => (module.id === "products" ? (setSelectedProduct(row), setProductTab("Overview")) : onRowOpen ? onRowOpen(row) : startEdit(row))}>
                    {columns.map((column) => (
                      <td key={column.key} className={isRight(column.kind) ? "ag-r" : ""}>
                        <Cell column={column} row={row} store={api.store} />
                      </td>
                    ))}
                    <td className="ag-row-action">
                      <RowMenu
                        label={`Actions for ${text(row[titleKey])}`}
                        actions={actionsFor(module.id, row, { api, go, notify, ui, edit: () => startEdit(row), open: onRowOpen ? () => onRowOpen(row) : undefined })}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <footer className="ag-table-foot">
          Showing {filtered.length} of {rows.length}. Use the three dots at the end of a row for print and other actions.
        </footer>
      </section>

      {editing && (
        <Drawer
          wide={hasLines}
          title={module.id === "sales-returns" ? (editing.isNew ? (editing.values.invoiceNo ? "Convert to Return" : "New sales return") : "View / Edit return") : editing.isNew ? (editing.values.duplicatedFrom ? `Duplicate ${module.singular} — new bill` : `New ${module.singular}`) : `View / Edit ${module.singular}`}
          subtitle={module.id === "sales-returns"
            ? `${text(editing.values.no)}${editing.values.invoiceNo ? ` · against ${text(editing.values.invoiceNo)}` : ""} · credit note`
            : editing.isNew
            ? (editing.values.duplicatedFrom ? `Copied from ${text(editing.values.duplicatedFrom)} · new number, payments reset` : undefined)
            : `${text(editing.values[titleKey])}${editing.values.status ? ` · ${text(editing.values.status)}` : ""}`}
          onClose={close}
          footer={
            <>
              {!editing.isNew &&
                (confirmDelete ? (
                  <span className="ag-confirm">
                    Delete this {module.singular}? It cannot be undone.
                    <button className="ag-btn ag-btn-danger" onClick={remove}>
                      Delete
                    </button>
                    <button className="ag-btn ag-btn-soft" onClick={() => setConfirmDelete(false)}>
                      Keep
                    </button>
                  </span>
                ) : (
                  <button className="ag-btn ag-btn-ghost-danger" onClick={() => setConfirmDelete(true)}>
                    <Trash2 size={16} /> Delete
                  </button>
                ))}
              {!editing.isNew && !confirmDelete && buildDoc(module.id, editing.values as Row, api.store) && (
                <button className="ag-btn ag-btn-soft" onClick={() => ui.print(buildDoc(module.id, editing.values as Row, api.store)!)}>
                  <Printer size={16} /> Print
                </button>
              )}
              <span className="ag-grow" />
              {hasLines && totals && !confirmDelete && (
                <span className="ag-foot-total">
                  Total <b>{money(totals.total)}</b>
                </span>
              )}
              {!confirmDelete && (
                <>
                  <button className="ag-btn ag-btn-cancel" onClick={close}>
                    Cancel
                  </button>
                  <button className="ag-btn ag-btn-primary" onClick={save}>
                    {module.id === "sales-returns" ? "Save return" : `Save ${module.singular}`}
                  </button>
                </>
              )}
            </>
          }
        >
          {editing.isNew && Boolean(editing.values.duplicatedFrom) && (
            <p className="ag-duplicate-banner">Duplicate of {text(editing.values.duplicatedFrom)} — this saves as a new bill with a new number. Paid amount is reset; check farmer, products and qty before saving.</p>
          )}
          {!editing.isNew && editing.values.status === "Cancelled" && (
            <p className="ag-cancelled-banner">⦸ CANCELLED BILL — stock &amp; due already removed</p>
          )}
          {Object.keys(errors).length > 0 && (
            <p className="ag-form-alert" role="alert">
              {Object.keys(errors).length === 1 ? "One field needs attention before this can be saved." : `${Object.keys(errors).length} fields need attention before this can be saved.`}
            </p>
          )}
          {module.id === "sales-returns" ? (
            <ReturnForm
              values={editing.values}
              errors={errors}
              api={api}
              isNew={editing.isNew}
              onChange={(key, value) => setEditing((current) => (current ? { ...current, values: { ...current.values, [key]: value } } : current))}
            />
          ) : (
            <FormBody
              module={module}
              values={editing.values}
              errors={errors}
              api={api}
              onChange={(key, value) => setEditing((current) => (current ? { ...current, values: { ...current.values, [key]: value } } : current))}
            />
          )}
        </Drawer>
      )}
    </>
  );
}

/* ------------------------------------------------------------------ */
/* Single settings form (shop profile)                                 */
/* ------------------------------------------------------------------ */

export function FormScreen({ module, api, notify }: { module: ModuleDef; api: AgriStore; notify: (message: string) => void }) {
  const saved = (api.store[module.id] ?? [])[0];
  const [values, setValues] = useState<Values>({ ...blankValues(module, []), ...saved });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const dirty = JSON.stringify(values) !== JSON.stringify({ ...blankValues(module, []), ...saved });

  const save = () => {
    const found = validate(module, values);
    setErrors(found);
    if (Object.keys(found).length > 0) return;
    api.update(module.id, values as Row);
    notify(`${capital(module.singular)} saved`);
  };

  return (
    <>
      <header className="ag-page-head">
        <div>
          <h1>{module.title}</h1>
          <p>{module.description}</p>
        </div>
        <button className="ag-btn ag-btn-primary" disabled={!dirty} onClick={save}>
          Save {module.singular}
        </button>
      </header>
      <div className="ag-card ag-form-page">
        <FormBody module={module} values={values} errors={errors} api={api} onChange={(key, value) => setValues((current) => ({ ...current, [key]: value }))} />
      </div>
    </>
  );
}

const capital = (value: string) => value.charAt(0).toUpperCase() + value.slice(1);
const isRight = (kind: string | undefined) => kind === "money" || kind === "number" || kind === "linesTotal" || kind === "due";
