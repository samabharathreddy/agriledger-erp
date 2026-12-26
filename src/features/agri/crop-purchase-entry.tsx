import { useEffect, useRef, useState } from "react";
import { ArrowLeft, Plus, Trash2, UserRound, Wheat, Scale, Wallet, FileText } from "lucide-react";
import { CROP_TYPES } from "./paddy-settlement";
import {
  blankCropLot,
  cropIntakePlan,
  cropIntakeNumber,
  cropIntakeProblem,
  cropIntakeEditProblem,
  cropIntakeOf,
  INTAKES,
  type CropLotDraft,
} from "./crop-intake-model";
import { cropNetWeight, cropDetailsToDraft } from "./crop-weighment";
import { ReceiptDocuments } from "./receipt-documents";
import { receiptAttachments, type ReceiptAttachment } from "./payment-receipt";
import { date, dueOf, money, num, seasonOf, text, todayIso, uid } from "./format";
import type { ScreenProps } from "./shell";
import type { Row } from "./types";
import { cropIntakePrint } from "./crop-purchase-print";
import { MuseDatePicker } from "./muse-controls";
import "./crop-purchase-entry.css";
export function CropPurchaseEntry({
  api,
  notify,
  ui,
  onClose,
  onSaved,
  initialFarmerId = "",
  editRow,
}: ScreenProps & {
  onClose: () => void;
  onSaved: (id: string) => void;
  initialFarmerId?: string;
  editRow?: Row;
}) {
  const firm = api.firmId || "main",
    firmName =
      text((api.store.shop ?? [])[0]?.shopName) ||
      text((api.store.firms ?? []).find((r) => r.id === firm)?.shopName) ||
      "Main shop";
  const prior = editRow ? cropIntakeOf(editRow) : undefined;
  const [farmerId, setFarmerId] = useState(editRow ? text(editRow.customerId) : initialFarmerId),
    [query, setQuery] = useState(""),
    [when, setWhen] = useState(editRow ? text(editRow.date) : todayIso()),
    [season, setSeason] = useState(prior?.season || seasonOf(todayIso())),
    [lots, setLots] = useState<CropLotDraft[]>(
      prior
        ? prior.lots.map((l) => ({
            ...cropDetailsToDraft(l.details),
            crop: l.crop,
            unit: l.unit,
            rate: String(l.rate),
          }))
        : [blankCropLot()],
    ),
    [deductions, setDeductions] = useState(
      prior
        ? {
            transport: String(prior.deductions.transport),
            loading: String(prior.deductions.loading),
            quality: String(prior.deductions.quality),
            other: String(prior.deductions.other),
          }
        : { transport: "0", loading: "0", quality: "0", other: "0" },
    ),
    [slip, setSlip] = useState(prior?.slip || ""),
    [warehouse, setWarehouse] = useState(prior?.warehouse || "Main crop godown"),
    [reason, setReason] = useState(prior?.deductionReason || ""),
    [notes, setNotes] = useState(prior?.notes || ""),
    [attachments, setAttachments] = useState<ReceiptAttachment[]>(
      receiptAttachments(editRow?.attachments),
    ),
    [busy, setBusy] = useState(false),
    [pending, setPending] = useState<{ id: string; print: boolean; expected: string } | null>(null),
    [error, setError] = useState("");
  const lock = useRef(false);
  const farmers = (api.store.customers ?? []).filter(
    (f) =>
      (text(f.firmId) || "main") === firm &&
      text(f.name).toLowerCase() !== "walk-in customer" &&
      text(f.status) !== "Inactive",
  );
  const farmer = farmers.find((f) => f.id === farmerId),
    options = farmers
      .filter(
        (f) =>
          f.id === farmerId ||
          [f.name, f.village, f.phone].some((v) =>
            text(v).toLowerCase().includes(query.toLowerCase()),
          ),
      )
      .slice(0, 80);
  const plan = cropIntakePlan(lots, deductions, {
      slip,
      warehouse,
      season,
      notes,
      deductionReason: reason,
    }),
    p = plan.purchase;
  const quote =
    p ??
    cropIntakePlan(lots, deductions, {
      slip: slip || "Preview",
      warehouse: warehouse || "Preview",
      season: season || "Preview",
      notes,
      deductionReason: reason || "Preview",
    }).purchase;
  const historical = farmer?.sourceImport === true;
  const account = num(farmer?.balance),
    billDue = (api.store["sales-invoices"] ?? [])
      .filter((b) => b.customer === farmer?.name && (text(b.firmId) || "main") === firm)
      .reduce((n, b) => n + dueOf(b), 0);
  const estimatedOffset = quote ? Math.min(Math.max(0, account), quote.net) : 0;
  const edit = (i: number, patch: Partial<CropLotDraft>) =>
    setLots((prev) => prev.map((l, k) => (k === i ? { ...l, ...patch } : l)));
  const field = (
    label: string,
    value: string,
    onChange: (v: string) => void,
    required = false,
    mode?: "decimal" | "numeric",
  ) => (
    <label>
      <span>
        {label}
        {required && <em> *</em>}
      </span>
      <input
        aria-label={label}
        value={value}
        inputMode={mode}
        onChange={(e) => onChange(e.target.value)}
      />
    </label>
  );
  useEffect(() => {
    if (!pending) return;
    const saved = (api.store[INTAKES] ?? []).find((r) => r.id === pending.id);
    setPending(null);
    lock.current = false;
    if (!saved || JSON.stringify(saved.cropIntake) !== pending.expected) {
      notify("Purchase not saved. Review the slip and farmer account.");
      return;
    }
    notify("Crop purchase " + text(saved.no) + " saved. Available in Collect Payment.");
    if (pending.print) ui.print(cropIntakePrint(saved, api.store));
    onSaved(saved.id);
  }, [api.store, pending]);
  const save = (print: boolean) => {
    if (lock.current || busy) return;
    if (!farmer || !p) {
      setError(plan.problem || "Select a farmer.");
      return;
    }
    if (historical) {
      notify("Old Data is preview only. No purchase posted.");
      return;
    }
    const row: Row = {
      ...editRow,
      id: editRow?.id || uid(),
      no: editRow?.no || cropIntakeNumber(api.store, firm),
      firmId: firm,
      customerId: farmer.id,
      customer: farmer.name,
      date: when,
      status: "Active",
      cropIntake: p,
      attachments,
      cropPayouts: [],
    };
    const issue = editRow
      ? cropIntakeEditProblem(api.store, editRow, row)
      : cropIntakeProblem(api.store, row);
    if (issue) {
      setError(issue);
      return;
    }
    lock.current = true;
    setError("");
    setPending({ id: row.id, print, expected: JSON.stringify(p) });
    if (editRow) api.update(INTAKES, row, "Crop purchase edited");
    else api.create(INTAKES, row);
  };
  return (
    <section className="ag-crop-page ag-crop-entry">
      <header className="ag-crop-head">
        <span className="ag-crop-logo">
          <Wheat size={25} />
        </span>
        <div>
          <small>STOCK & PURCHASE / CROP PURCHASES</small>
          <h1>{editRow ? "Edit Crop Purchase" : "Add New Crop Purchase"}</h1>
          <p>Capture crop intake first. Adjust farmer dues in Collect Payment after saving.</p>
        </div>
        <button className="ag-btn ag-btn-outline" onClick={onClose}>
          <ArrowLeft size={16} /> Purchase register
        </button>
      </header>
      <section className="ag-cr-card">
        <h3>
          <UserRound size={19} /> Purchase details{" "}
          <span className="ag-cr-auto">
            {editRow ? text(editRow.no) : cropIntakeNumber(api.store, firm) + " · AUTO"}
          </span>
        </h3>
        <div className="ag-cr-fields ag-cr-headfields">
          <label>
            <span>Search farmer</span>
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Name, village, mobile"
            />
          </label>
          <label>
            <span>
              Farmer <em>*</em>
            </span>
            <select
              aria-label="Crop purchase farmer"
              disabled={!!editRow}
              value={farmerId}
              onChange={(e) => setFarmerId(e.target.value)}
            >
              <option value="">Select farmer</option>
              {options.map((f) => (
                <option key={f.id} value={f.id}>
                  {text(f.name)} · {text(f.village)}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span>Billing firm</span>
            <input readOnly value={firmName} />
          </label>
          <label>
            <span>
              Purchase date <em>*</em>
            </span>
            <MuseDatePicker
              label="Purchase date"
              value={when}
              onChange={(v) => {
                setWhen(v);
                setSeason(seasonOf(v));
              }}
            />
          </label>
          {field("Crop season", season, setSeason, true)}
        </div>
        {farmer && (
          <div className="ag-cr-account">
            <b>{text(farmer.village) || "Village not recorded"}</b>
            <span>
              Existing due <b>{money(Math.max(0, account))}</b> · Bill dues {money(billDue)} · Other
              dues {money(Math.max(0, account - billDue))}
            </span>
          </div>
        )}
        {historical && (
          <p className="ag-crop-notice">Historical snapshot — preview only, not a live purchase.</p>
        )}
      </section>
      <section className="ag-cr-card">
        <h3>
          <Scale size={19} /> Crop lots & weighment{" "}
          <button
            className="ag-btn ag-btn-outline"
            onClick={() => setLots((v) => [...v, blankCropLot()])}
            disabled={lots.length >= 50}
          >
            <Plus size={15} /> Add crop lot
          </button>
        </h3>
        {lots.map((l, i) => {
          const weight = cropNetWeight(l);
          const qty =
            weight.netKg === null
              ? 0
              : l.unit === "bag"
                ? (weight.bagCount ?? 0)
                : l.unit === "quintal"
                  ? weight.netKg / 100
                  : weight.netKg;
          return (
            <div className="ag-cr-lot" key={i}>
              <div className="ag-cr-lotbar">
                <b>LOT {i + 1}</b>
                <div>
                  {(["Bags", "Weighbridge", "Net weight"] as const).map((m) => (
                    <button
                      key={m}
                      className={l.weightMode === m ? "active" : ""}
                      onClick={() =>
                        edit(i, {
                          weightMode: m,
                          bagCount: "",
                          kgPerBag: "",
                          grossKg: "",
                          tareKg: "",
                          actualNetKg: "",
                        })
                      }
                    >
                      {m}
                    </button>
                  ))}
                </div>
                <button
                  aria-label={"Remove crop lot " + (i + 1)}
                  disabled={lots.length === 1}
                  className="ag-cr-delete"
                  onClick={() => setLots((v) => v.filter((_, j) => j !== i))}
                >
                  <Trash2 size={15} />
                </button>
              </div>
              <div className="ag-cr-fields ag-cr-lotfields">
                <label>
                  <span>
                    Crop <em>*</em>
                  </span>
                  <input
                    list="ag-crop-types"
                    aria-label="Crop type"
                    value={l.crop}
                    onChange={(e) => edit(i, { crop: e.target.value })}
                  />
                </label>
                {field("Variety", l.variety, (v) => edit(i, { variety: v }), true)}
                {field("Company / mill", l.company, (v) => edit(i, { company: v }))}
                {field("Grade", l.grade, (v) => edit(i, { grade: v }))}
                {field("Lot / batch", l.lotNo, (v) => edit(i, { lotNo: v }))}
                {field("Moisture %", l.moisture, (v) => edit(i, { moisture: v }), false, "decimal")}
                {l.weightMode === "Bags" ? (
                  <>
                    {field("Bags", l.bagCount, (v) => edit(i, { bagCount: v }), true, "numeric")}
                    {field(
                      "Net kg / bag",
                      l.kgPerBag,
                      (v) => edit(i, { kgPerBag: v }),
                      true,
                      "decimal",
                    )}
                  </>
                ) : l.weightMode === "Weighbridge" ? (
                  <>
                    {field("Gross kg", l.grossKg, (v) => edit(i, { grossKg: v }), true, "decimal")}
                    {field("Tare kg", l.tareKg, (v) => edit(i, { tareKg: v }), true, "decimal")}
                  </>
                ) : (
                  field(
                    "Actual net kg",
                    l.actualNetKg,
                    (v) => edit(i, { actualNetKg: v }),
                    true,
                    "decimal",
                  )
                )}
                <label>
                  <span>Net kg</span>
                  <input readOnly value={weight.netKg ?? ""} />
                </label>
                <label>
                  <span>
                    Rate unit <em>*</em>
                  </span>
                  <select
                    value={l.unit}
                    onChange={(e) => edit(i, { unit: e.target.value as CropLotDraft["unit"] })}
                  >
                    <option value="quintal">Quintal</option>
                    <option value="kg">kg</option>
                    <option value="bag" disabled={l.weightMode !== "Bags"}>
                      Bag
                    </option>
                  </select>
                </label>
                {field("Rate ₹", l.rate, (v) => edit(i, { rate: v }), true, "decimal")}
                <label>
                  <span>Gross ₹</span>
                  <input readOnly value={money(qty * Number(l.rate || 0))} />
                </label>
                {field("Vehicle", l.vehicle, (v) => edit(i, { vehicle: v }))}
              </div>
            </div>
          );
        })}
        <datalist id="ag-crop-types">
          {CROP_TYPES.filter((c) => c !== "Other").map((c) => (
            <option key={c} value={c} />
          ))}
        </datalist>
        <div className="ag-cr-totals">
          <b>
            Total weight{" "}
            {quote ? quote.netKg.toLocaleString("en-IN") + " kg · " + quote.bags + " bags" : "—"}
          </b>
          <b>Gross value {quote ? money(quote.gross) : "—"}</b>
        </div>
      </section>
      <div className="ag-cr-bottom">
        <section className="ag-cr-card">
          <h3>
            <FileText size={18} /> Weighment & documents
          </h3>
          <div className="ag-cr-fields">
            {field("Weighment slip", slip, setSlip, true)}
            {field("Warehouse", warehouse, setWarehouse, true)}
            {field("Notes", notes, setNotes)}
          </div>
          <ReceiptDocuments value={attachments} onChange={setAttachments} onBusy={setBusy} />
        </section>
        <section className="ag-cr-card">
          <h3>
            <Wallet size={18} /> Purchase valuation
          </h3>
          <div className="ag-cr-fields">
            {(["transport", "loading", "quality", "other"] as const).map((k) => (
              <label key={k}>
                <span>{k[0].toUpperCase() + k.slice(1)} deduction ₹</span>
                <input
                  value={deductions[k]}
                  inputMode="decimal"
                  onChange={(e) => setDeductions((v) => ({ ...v, [k]: e.target.value }))}
                />
              </label>
            ))}
            {field("Deduction reason", reason, setReason)}
          </div>
          <div className="ag-cr-value">
            <small>NET PURCHASE VALUE</small>
            <strong>{quote ? money(quote.net) : "—"}</strong>
          </div>
        </section>
        <section className="ag-cr-card">
          <h3>
            <FileText size={18} /> Settlement link · preview
          </h3>
          <div className="ag-cr-available">
            <small>AVAILABLE AFTER SAVE</small>
            <strong>{quote ? money(quote.net) : "—"}</strong>
          </div>
          <dl>
            <div>
              <dt>Existing farmer due</dt>
              <dd>{money(Math.max(0, account))}</dd>
            </div>
            <div>
              <dt>Estimated debt offset</dt>
              <dd>{money(estimatedOffset)}</dd>
            </div>
            <div>
              <dt>Estimated payout</dt>
              <dd>{money(Math.max(0, (quote?.net ?? 0) - estimatedOffset))}</dd>
            </div>
          </dl>
          <p className="ag-crop-notice">
            Not yet adjusted. Select this voucher in Collect Payment → Crop Settlement.
          </p>
        </section>
      </div>
      {(error || plan.problem) && (
        <p className="ag-cr-validation" role={error ? "alert" : undefined}>
          {error || plan.problem}
        </p>
      )}
      <footer className="ag-cr-footer">
        <div>
          <b>Save purchase only</b>
          <small>No farmer debt or actual payout posted yet.</small>
        </div>
        <button className="ag-btn ag-btn-outline" onClick={onClose}>
          Cancel
        </button>
        <button
          className="ag-btn ag-btn-outline"
          disabled={!p || !farmer || historical || busy || !!pending}
          onClick={() => save(true)}
        >
          Save &amp; print
        </button>
        <button
          className="ag-btn ag-crop-new"
          disabled={!p || !farmer || historical || busy || !!pending}
          onClick={() => save(false)}
        >
          Save purchase
        </button>
      </footer>
    </section>
  );
}
