import { useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  Plus,
  Trash2,
  UserRound,
  Wheat,
  Scale,
  Wallet,
  FileText,
  MapPin,
  Phone,
  HandCoins,
  ArrowLeftRight,
  Banknote,
  Truck,
  CircleCheck,
  Coins,
  Calculator,
  ReceiptText,
} from "lucide-react";
import { CROP_TYPES } from "./paddy-settlement";
import {
  blankCropLot,
  cropIntakePlan,
  cropIntakeNumber,
  cropIntakeProblem,
  cropIntakeEditProblem,
  cropIntakeOf, historicalCropSourceFirms,
  INTAKES,
  type CropLotDraft,
} from "./crop-intake-model";
import { cropNetWeight, cropDetailsToDraft } from "./crop-weighment";
import { ReceiptDocuments } from "./receipt-documents";
import { receiptAttachments, type ReceiptAttachment } from "./payment-receipt";
import { money, seasonOf, text, todayIso, uid } from "./format";
import type { ScreenProps } from "./shell";
import type { Row } from "./types";
import { cropIntakePrint } from "./crop-purchase-print";
import { MuseDatePicker, MuseSelect } from "./muse-controls";
import { CropMasterSelect, commonVarieties } from "./crop-master-select";
import { CropFarmerPicker } from "./crop-farmer-picker";
import { cropPurchasePreview, switchCropWeightMode } from "./crop-purchase-summary";
import "./crop-purchase-entry.css";
import "./crop-premium-entry.css";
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
  const [sourceFirm,setSourceFirm]=useState(text(editRow?.sourceFirm));
  const [farmerId, setFarmerId] = useState(editRow ? text(editRow.customerId) : initialFarmerId),
    [when, setWhen] = useState(editRow ? text(editRow.date) : todayIso()),
    [valuationDate, setValuationDate] = useState(
      prior?.valuationDate || (prior && !prior.valuationPending ? text(editRow?.date) : todayIso()),
    ),
    [season, setSeason] = useState(prior?.season || seasonOf(todayIso())),
    [lots, setLots] = useState<CropLotDraft[]>(
      prior
        ? prior.lots.map((l) => ({
            ...cropDetailsToDraft(l.details),
            crop: l.crop,
            unit: l.unit,
            rate: prior.valuationPending && l.rate === 0 ? "" : String(l.rate),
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
    [reference, setReference] = useState(prior?.reference || ""),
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
      text(f.status) !== "Inactive" && (!api.bulkTest||f.sourceImport===true),
  );
  const farmer = farmers.find((f) => f.id === farmerId);
  const plan = cropIntakePlan(lots, deductions, {
      slip,
      warehouse,
      season,
      notes,
      deductionReason: reason,
      reference,
      valuationDate,
    }),
    p = plan.purchase;
  const quote =
    p ??
    cropIntakePlan(lots, deductions, {
      slip,
      warehouse: warehouse || "Preview",
      season: season || "Preview",
      notes,
      deductionReason: reason || "Preview",
      reference,
      valuationDate,
    }).purchase;
  const historical = farmer?.sourceImport === true;
  const sourceFirms=historical&&farmer?historicalCropSourceFirms(api.store,farmer):[];
  const actualSource=sourceFirms.includes(sourceFirm)?sourceFirm:sourceFirms.length===1?sourceFirms[0]:"";
  const workingFields=historical&&farmer?{historicalTest:true,historicalCustomerId:farmer.id,sourceFirm:actualSource}:{};
  const preview = cropPurchasePreview(
    api.store,
    farmer,
    firm,
    quote?.valuationPending ? undefined : quote?.net,actualSource,
  );
  const display = (value: number | null | undefined) => (value == null ? "—" : money(value));
  const voucherNo = editRow ? text(editRow.no) : cropIntakeNumber(api.store, firm);
  const reasonRequired = Number(deductions.quality) > 0 || Number(deductions.other) > 0;
  const draftRow =
    farmer && p
      ? {
          ...editRow,
          id: editRow?.id || "preview",
          no: voucherNo,
          firmId: firm,
          customerId: farmer.id,
          customer: farmer.name,
          ...workingFields,
          date: when,
          status: "Active",
          cropIntake: p,
          cropPayouts: [],
        }
      : null;
  const draftIssue = draftRow
    ? editRow
      ? cropIntakeEditProblem(api.store, editRow, draftRow)
      : cropIntakeProblem(api.store, draftRow)
    : "";
  const issue = !farmer ? "Select a farmer." : plan.problem || draftIssue;
  const summaryRows = [
    ["Farmer", farmer ? text(farmer.name) : "Select farmer"],
    ["Crop lots", String(lots.length)],
    ["Crop / variety", lots.map((l) => [l.crop, l.variety].filter(Boolean).join(" · ")).join("; ")],
    ["Net weight", quote ? quote.netKg.toLocaleString("en-IN") + " kg" : "—"],
    ["Total bags", quote ? quote.bags.toLocaleString("en-IN") : "—"],
    [
      "Rate",
      lots.length === 1 && Number(lots[0].rate) > 0
        ? money(Number(lots[0].rate)) + " / " + lots[0].unit
        : lots.length > 1
          ? "Lot-wise rates"
          : "—",
    ],
  ];
  const edit = (i: number, patch: Partial<CropLotDraft>) => {
    setError("");
    setLots((prev) => prev.map((l, k) => (k === i ? { ...l, ...patch } : l)));
  };
  const field = (
    label: string,
    value: string,
    onChange: (v: string) => void,
    required = false,
    mode?: "decimal" | "numeric",
    list?: string,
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
        list={list}
        aria-required={required || undefined}
        onChange={(e) => {
          setError("");
          onChange(e.target.value);
        }}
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
    notify(
      cropIntakeOf(saved)?.valuationPending
        ? "Physical intake " + text(saved.no) + " saved · valuation pending."
        : "Crop purchase " + text(saved.no) + " saved. Available in Collect Payment.",
    );
    if (pending.print) ui.print(cropIntakePrint(saved, api.store));
    onSaved(saved.id);
  }, [api.store, pending]);
  const save = (print: boolean) => {
    if (lock.current || busy) return;
    if (!farmer || !p) {
      setError(plan.problem || "Select a farmer.");
      return;
    }
    const row: Row = {
      ...editRow,
      id: editRow?.id || uid(),
      no: editRow?.no || cropIntakeNumber(api.store, firm),
      firmId: firm,
      customerId: farmer.id,
      customer: farmer.name,
      ...workingFields,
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
      <div className="ag-cr-premium-layout">
        <div className="ag-cr-main">
          <section className="ag-cr-card ag-cr-person">
            <h3>
              <i className="ag-cr-step">01</i>
              <FileText size={16} /> Purchase information{" "}
              <span className="ag-cr-auto">{voucherNo}</span>
            </h3>
            <div className="ag-cr-fields ag-cr-headfields">
              <label>
                <span>Billing firm</span>
                {api.bulkTest?<MuseSelect label="Billing firm" value={actualSource} options={["",...sourceFirms]} onChange={setSourceFirm} disabled={!!editRow}/>:<input readOnly value={firmName} />}
              </label>
              <label>
                <span>
                  Purchase date <em>*</em>
                </span>
                <MuseDatePicker
                  label="Purchase date"
                  value={when}
                  jumpMonths
                  onChange={(v) => {
                    setWhen(v);
                    setSeason(seasonOf(v));
                    setError("");
                  }}
                />
              </label>
              <CropMasterSelect
                api={api}
                notify={notify}
                kind="season"
                label="Crop season"
                value={season}
                onChange={setSeason}
                defaults={[
                  ...new Set([
                    seasonOf(when),
                    seasonOf(todayIso()),
                    ...Array.from(
                      { length: 3 },
                      (_, i) => Number(todayIso().slice(0, 4)) - i,
                    ).flatMap((y) => [
                      "Rabi " + y + "-" + String(y + 1).slice(2),
                      "Kharif " + y,
                      "Summer " + y,
                    ]),
                  ]),
                ]}
                required
              />
              {field("Reference (optional)", reference, setReference)}
              <CropFarmerPicker
                farmers={farmers}
                value={farmerId}
                onChange={(id) => {
                  setFarmerId(id);
                  setError("");
                }}
                disabled={!!editRow}
              />
            </div>
          </section>
          <section className="ag-cr-card ag-cr-farmer-detail">
            <h3>
              <i className="ag-cr-step">02</i>
              <UserRound size={16} /> Farmer details
            </h3>
            <div className="ag-cr-farmer-facts">
              <div>
                <UserRound size={16} />
                <span>
                  Farmer name<b>{farmer ? text(farmer.name) : "Select a farmer"}</b>
                </span>
              </div>
              <div>
                <MapPin size={16} />
                <span>
                  Village<b>{farmer ? text(farmer.village) || "Not recorded" : "—"}</b>
                </span>
              </div>
              <div>
                <Phone size={16} />
                <span>
                  Mobile<b>{farmer ? text(farmer.phone) || "Not recorded" : "—"}</b>
                </span>
              </div>
              <div className="ag-cr-duefact">
                <Wallet size={16} />
                <span>
                  Current account due<b>{preview ? display(preview.due) : "—"}</b>
                </span>
                <small>
                  Bill dues {display(preview?.bills)}
                  <br />
                  Cash lent / other {display(preview?.other)}
                </small>
              </div>
            </div>
            {historical && (
              <p className="ag-crop-notice">
                Imported working account — purchase does not change debt until settlement.
              </p>
            )}
          </section>
          <section className="ag-cr-card ag-cr-weigh">
            <h3>
              <i className="ag-cr-step">03</i>
              <Scale size={16} /> Crop lots & weighment{" "}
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
                          aria-pressed={l.weightMode === m}
                          className={l.weightMode === m ? "active" : ""}
                          onClick={() => {
                            if (l.weightMode === m) return;
                            edit(i, switchCropWeightMode(l, m));
                          }}
                        >
                          {m}
                        </button>
                      ))}
                    </div>
                    <label className="ag-cr-vehicle">
                      <Truck size={15} />
                      <span>Vehicle</span>
                      <input
                        aria-label={"Vehicle lot " + (i + 1)}
                        value={l.vehicle}
                        onChange={(e) => edit(i, { vehicle: e.target.value })}
                        placeholder="Optional"
                      />
                    </label>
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
                    <CropMasterSelect
                      api={api}
                      notify={notify}
                      kind="crop"
                      label="Crop"
                      value={l.crop}
                      onChange={(v) => edit(i, { crop: v, variety: "" })}
                      defaults={CROP_TYPES.filter((c) => c !== "Other")}
                      required
                    />
                    <CropMasterSelect
                      api={api}
                      notify={notify}
                      kind="variety"
                      crop={l.crop}
                      label="Variety"
                      value={l.variety}
                      onChange={(v) => edit(i, { variety: v })}
                      defaults={commonVarieties(l.crop)}
                      required
                    />
                    <CropMasterSelect
                      api={api}
                      notify={notify}
                      kind="company"
                      label="Company / mill"
                      value={l.company}
                      onChange={(v) => edit(i, { company: v })}
                    />
                    <CropMasterSelect
                      api={api}
                      notify={notify}
                      kind="grade"
                      label="Grade"
                      value={l.grade}
                      onChange={(v) => edit(i, { grade: v })}
                      defaults={["A", "B", "C", "Reject"]}
                    />
                    {field("Lot / batch", l.lotNo, (v) => edit(i, { lotNo: v }))}
                    {field(
                      "Moisture %",
                      l.moisture,
                      (v) => edit(i, { moisture: v }),
                      false,
                      "decimal",
                    )}
                    {l.weightMode === "Bags" ? (
                      <>
                        {field(
                          "Bags",
                          l.bagCount,
                          (v) => edit(i, { bagCount: v }),
                          true,
                          "numeric",
                        )}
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
                        {field(
                          "Gross kg",
                          l.grossKg,
                          (v) => edit(i, { grossKg: v }),
                          true,
                          "decimal",
                        )}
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
                      <MuseSelect
                        label={"Rate unit lot " + (i + 1)}
                        value={l.unit}
                        options={[
                          { value: "quintal", label: "Quintal" },
                          { value: "kg", label: "kg" },
                          ...(l.weightMode === "Bags" ? [{ value: "bag", label: "Bag" }] : []),
                        ]}
                        onChange={(v) => edit(i, { unit: v as CropLotDraft["unit"] })}
                        simple
                        compact
                      />
                    </label>
                    {field(
                      "Rate ₹ (optional)",
                      l.rate,
                      (v) => edit(i, { rate: v }),
                      false,
                      "decimal",
                    )}
                    <label>
                      <span>Gross ₹</span>
                      <input
                        readOnly
                        value={
                          weight.netKg !== null &&
                          Number.isFinite(Number(l.rate)) &&
                          Number(l.rate) > 0 &&
                          !(l.unit === "bag" && l.weightMode !== "Bags")
                            ? money(qty * Number(l.rate))
                            : "—"
                        }
                      />
                    </label>
                  </div>
                </div>
              );
            })}
            <div className="ag-cr-totals">
              <b>
                Total weight{" "}
                {quote
                  ? quote.netKg.toLocaleString("en-IN") + " kg · " + quote.bags + " bags"
                  : "—"}
              </b>
              <b>
                Gross value {quote && !quote.valuationPending ? money(quote.gross) : "Pending rate"}
              </b>
            </div>
          </section>
          <div className="ag-cr-premium-bottom">
            <section className="ag-cr-card ag-cr-documents">
              <h3>
                <i className="ag-cr-step">04</i>
                <Truck size={16} /> Weighment, logistics & documents
              </h3>
              <div className="ag-cr-fields">
                {field("Intake slip (optional)", slip, setSlip)}
                <CropMasterSelect
                  api={api}
                  notify={notify}
                  kind="warehouse"
                  label="Crop godown"
                  value={warehouse}
                  onChange={setWarehouse}
                  defaults={["Main crop godown", "Farm collection point"]}
                  required
                />
                {field("Notes", notes, setNotes)}
              </div>
              <ReceiptDocuments
                value={attachments}
                onChange={setAttachments}
                onBusy={setBusy}
                title="Purchase documents"
              />
            </section>
            <section className="ag-cr-card ag-cr-valuation">
              <h3>
                <i className="ag-cr-step">05</i>
                <Coins size={16} /> Purchase valuation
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
                {field("Deduction reason", reason, setReason, reasonRequired)}
              </div>

              <div className="ag-cr-valuation-date">
                <label>
                  <span>Valuation date (when rate confirmed)</span>
                  <MuseDatePicker
                    label="Valuation date"
                    value={valuationDate}
                    min={when}
                    max={todayIso()}
                    jumpMonths
                    onChange={setValuationDate}
                  />
                </label>
                {quote?.valuationPending && (
                  <small>
                    Rate can be entered later. No financial value or collection is posted.
                  </small>
                )}
              </div>
              <div className="ag-cr-finance-inline">
                <span>
                  Gross value{" "}
                  <b>{quote?.valuationPending ? "Pending rate" : display(quote?.gross)}</b>
                </span>
                <span>
                  Total deductions{" "}
                  <b>
                    {quote
                      ? money(Object.values(quote.deductions).reduce((n, v) => n + v, 0))
                      : "—"}
                  </b>
                </span>
                <span>
                  Net purchase value{" "}
                  <b>{quote?.valuationPending ? "Pending rate" : display(quote?.net)}</b>
                </span>
              </div>
            </section>
          </div>
          <section className="ag-cr-card ag-cr-settlement">
            <h3>
              <i className="ag-cr-step">06</i>
              <Wallet size={16} /> Settlement & payment status
            </h3>
            <div className="ag-cr-settlement-grid">
              <div className="ag-cr-actuals">
                <div>
                  <Banknote size={19} />
                  <span>
                    Actual money received from farmer <small>Separate Payment In receipt</small>
                  </span>
                  <b>₹0 · here</b>
                </div>
                <div>
                  <ArrowLeftRight size={19} />
                  <span>
                    Crop value adjusted <small>Non-cash</small>
                  </span>
                  <b>{money(0)}</b>
                </div>
                <div>
                  <HandCoins size={19} />
                  <span>
                    Actual money paid to farmer <small>Cash / UPI / bank</small>
                  </span>
                  <b>{money(0)}</b>
                </div>
              </div>
              <div className="ag-cr-estimate">
                <strong>Settlement preview · not posted</strong>
                {preview?.separateLoan&&<small>Cash lent must be collected separately. Reserved value for outstanding loan dues is not payable to the farmer.</small>}
                <dl>
                  <div>
                    <dt>Estimated debt offset</dt>
                    <dd>{display(preview?.offset)}</dd>
                  </div>
                  <div>
                    <dt>Estimated remaining farmer due</dt>
                    <dd>{display(preview?.remainingDue)}</dd>
                  </div>
                  <div>
                    <dt>Estimated payable to farmer</dt>
                    <dd>{display(preview?.payable)}</dd>
                  </div>
                </dl>
              </div>
            </div>
            <div className="ag-cr-history-empty">
              <ReceiptText size={16} /> <b>Actual payment history</b>
              <span>
                No linked transactions yet. Record each actual payment date after saving; partial
                balances carry forward.
              </span>
            </div>
            <p className="ag-crop-notice">
              Saving records crop stock. Financial settlement is enabled only after all rates are
              confirmed. Collect Payment → Crop Settlement adjusts the farmer ledger. Record actual
              payouts separately.
            </p>
          </section>
        </div>
        <aside className="ag-cr-summary">
          <section className="ag-cr-summary-photo">
            <img src="/assets/ledger-field.jpg" alt="Crop field" />
            <span>
              <Wheat size={14} /> Crop procurement · {season || "Select season"}
            </span>
          </section>
          <section className="ag-cr-card ag-cr-summary-card">
            <h3>
              <Calculator size={17} /> Purchase summary
            </h3>
            <dl>
              <div>
                <dt>Voucher</dt>
                <dd>{voucherNo}</dd>
              </div>
              {summaryRows.map(([label, value]) => (
                <div key={label}>
                  <dt>{label}</dt>
                  <dd>{value}</dd>
                </div>
              ))}
            </dl>
            <div className="ag-cr-summary-amounts">
              <div>
                <Coins size={18} />
                <span>Net crop value</span>
                <b>{quote?.valuationPending ? "Pending rate" : display(quote?.net)}</b>
              </div>
              <div>
                <Wallet size={18} />
                <span>Current outstanding</span>
                <b>{display(preview?.due)}</b>
              </div>
              <div>
                <ArrowLeftRight size={18} />
                <span>Estimated debt offset</span>
                <b>{display(preview?.offset)}</b>
              </div>
              <div>
                <HandCoins size={18} />
                <span>Estimated payable</span>
                <b>{display(preview?.payable)}</b>
              </div>
            </div>
          </section>
          <section className="ag-cr-card ag-cr-flow">
            <h3>
              <CircleCheck size={17} /> Purchase flow
            </h3>
            <ol>
              <li className="is-active">Details</li>
              <li className={!issue ? "is-ready" : ""}>Validate</li>
              <li>Save purchase</li>
            </ol>
            <small>
              {issue
                ? "Complete required fields and review amounts."
                : "Ready to save · no money movement posted."}
            </small>
          </section>
        </aside>
      </div>
      {(error || issue) && (
        <p className="ag-cr-validation" role={error ? "alert" : undefined}>
          {issue || error}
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
          disabled={!p || !farmer || busy || !!pending || !!draftIssue}
          onClick={() => save(true)}
        >
          Save &amp; print
        </button>
        <button
          className="ag-btn ag-crop-new"
          disabled={!p || !farmer || busy || !!pending || !!draftIssue}
          onClick={() => save(false)}
        >
          {quote?.valuationPending ? "Save intake · rate pending" : "Save purchase only"}
        </button>
      </footer>
    </section>
  );
}
