import { useEffect, useMemo, useState } from "react";
import {
  ArrowLeft,
  ArrowLeftRight,
  Truck,
  PackageCheck,
  Scale,
  Wallet,
  Plus,
  Trash2,
  Search,
  Printer,
  ReceiptText,
  Clock,
  Check,
  Undo2,
  Wheat,
  Coins,
} from "lucide-react";
import {
  SHIPMENTS,
  MILL_PAYMENT_MODES,
  shipmentSources,
  shipmentOf,
  shipmentNumber,
  shipmentProblem,
  shipmentUpdateProblem,
  shipmentCancelProblem,
  shipmentValuation,
  millReceiptReversalProblem,
  shipmentCost,
  type CropShipment,
  type ShipmentLine,
  type MillReceiving,
  type MillReceipt,
} from "./crop-logistics-model";
import { CropMasterSelect } from "./crop-master-select";
import { MuseDatePicker, MuseSelect } from "./muse-controls";
import { ReceiptDocuments } from "./receipt-documents";
import { receiptAttachments, type ReceiptAttachment } from "./payment-receipt";
import { date, money, num, text, todayIso, uid , displayPartyName } from "./format";
import type { Row } from "./types";
import type { ScreenProps } from "./shell";
import type { PrintDoc } from "./print";
import { Modal, Empty } from "./ui";
import "./crop-purchase-entry.css";
import "./crop-logistics.css";
const fmt = (n: number | null) => (n === null ? "Pending" : money(n));
const weight = (n: number | null) =>
  n === null ? "—" : n.toLocaleString("en-IN", { maximumFractionDigits: 3 }) + " kg";
const keyOf = (intakeId: string, lotIndex: number) => JSON.stringify([intakeId, lotIndex]);
const firmOf = (r: Row) => text(r.firmId) || "main";
function shipmentPrint(s: ScreenProps["api"]["store"], r: Row): PrintDoc {
  const p = shipmentOf(r)!,
    v = shipmentValuation(p),
    cost = shipmentCost(s, r);
  return {
    sourceReferenceFirm:r.historicalTest===true?text(r.sourceFirm):undefined,
    title: "Crop dispatch / mill receiving" + (r.historicalTest===true?" — TEST ONLY":"") + (r.status === "Reversed" ? " (REVERSED)" : ""),
    number: text(r.no),
    date: text(r.date),
    partyLabel: "Destination mill",
    partyName: p.destination,
    meta: [
      ["Vehicle", p.vehicle],
      ["Driver", p.driver || "Not recorded"],
      ["Transport reference", p.reference || "—"],
      ["Dispatch weight", weight(v.sent)],
      ["Actual received", weight(v.received)],
      ["Mill slip", p.receiving?.slip || "Awaiting receiving"],
      ["Receiving date", p.receiving ? date(p.receiving.date) : "—"],
      ["Weight difference", weight(v.difference)],
    ],
    table: {
      head: ["Intake voucher", "Crop / variety", "Dispatch bags", "Dispatch kg"],
      rows: p.lines.map((l) => {
        const source = (s["crop-intakes"] ?? []).find((v) => v.id === l.intakeId);
        const lot = (source?.cropIntake as import("./crop-intake-model").CropIntake | undefined)
          ?.lots[l.lotIndex];
        return [
          text(source?.no) || "—",
          lot ? lot.crop + " / " + lot.details.variety : "—",
          String(l.bags),
          String(l.kg),
        ];
      }),
      right: [2, 3],
    },
    summary: [
      ["Mill sale value (net)", fmt(v.net)],
      ["Actual received from mill", money(v.paid)],
      ["Remaining mill receivable", fmt(v.due)],
      ["Allocated farmer cost", fmt(cost)],
      ["Transport cost recorded", money(p.transport)],
      [
        "Estimated margin",
        v.net === null || cost === null ? "Pending" : money(v.net - cost - p.transport),
      ],
      ...p.receipts.map(
        (pay, i) =>
          [
            "Mill receipt " +
              text(r.no) +
              "/R" +
              String(i + 1).padStart(2, "0") +
              " · " +
              date(pay.date) +
              " · " +
              pay.mode+(pay.status==="Reversed"?" · REVERSED (not counted)":""),
            money(pay.amount),
          ] as [string, string],
      ),
    ],
    note:
      "Crop movement and mill settlement statement; not a GST invoice. Farmer purchase valuation and mill rate are independent. " +
      p.notes,
    receiver: "Receiver's signature",
  };
}
function FormField({
  label,
  value,
  onChange,
  readOnly = false,
  decimal = false,
}: {
  label: string;
  value: string;
  onChange?: (v: string) => void;
  readOnly?: boolean;
  decimal?: boolean;
}) {
  return (
    <label>
      <span>{label}</span>
      <input
        aria-label={label}
        value={value}
        onChange={(e) => onChange?.(e.target.value)}
        readOnly={readOnly}
        inputMode={decimal ? "decimal" : undefined}
      />
    </label>
  );
}
export function CropLogistics(props: ScreenProps) {
  const { api, notify, ui, go } = props,
    firm = api.firmId || "main";
  const [screen, setScreen] = useState<"register" | "dispatch">("register"),
    [selected, setSelected] = useState(""),
    [filter, setFilter] = useState("All"),
    [query, setQuery] = useState(""),
    [modal, setModal] = useState<"receive" | "payment" | "reverse-payment" | null>(null);
  const [sentDate, setSentDate] = useState(todayIso()),
    [destination, setDestination] = useState(""),
    [vehicle, setVehicle] = useState(""),
    [driver, setDriver] = useState(""),
    [transport, setTransport] = useState("0"),
    [reference, setReference] = useState(""),
    [notes, setNotes] = useState(""),
    [documents, setDocuments] = useState<ReceiptAttachment[]>([]),
    [busy, setBusy] = useState(false);
  const [lineKey, setLineKey] = useState(""),
    [draft, setDraft] = useState<{ key: string; kg: string; bags: string }[]>([]);
  const [actualDate, setActualDate] = useState(todayIso()),
    [slip, setSlip] = useState(""),
    [gross, setGross] = useState(""),
    [tare, setTare] = useState("0"),
    [reason, setReason] = useState(""),
    [rate, setRate] = useState(""),
    [unit, setUnit] = useState<"kg" | "quintal">("quintal"),
    [millDeduction, setMillDeduction] = useState("0"),
    [millReason, setMillReason] = useState(""),
    [valuationDate, setValuationDate] = useState(todayIso());
  const [receiveDocs, setReceiveDocs] = useState<ReceiptAttachment[]>([]),
    [payDocs, setPayDocs] = useState<ReceiptAttachment[]>([]),
    [payAmount, setPayAmount] = useState(""),
    [payDate, setPayDate] = useState(todayIso()),
    [payMode, setPayMode] = useState<MillReceipt["mode"]>("Bank transfer"),
    [payRef, setPayRef] = useState(""),
    [confirmed, setConfirmed] = useState(false);
  const [reverseDraft,setReverseDraft]=useState({id:"",reason:""});
  const [pending, setPending] = useState<{ id: string; expected: string; action: string;reversedReceiptId?:string } | null>(
      null,
    ),
    [error, setError] = useState("");
  const sources = useMemo(() => shipmentSources(api.store, firm,api.bulkTest), [api.store, firm,api.bulkTest]);
  const sourceMap = new Map(sources.map((s) => [keyOf(s.voucher.id, s.index), s]));
  const rows = useMemo(
    () =>
      (api.store[SHIPMENTS] ?? [])
        .filter((r) => firmOf(r) === firm && shipmentOf(r)&&(api.bulkTest?r.historicalTest===true:r.historicalTest!==true))
        .map((r) => ({ r, p: shipmentOf(r)!, v: shipmentValuation(shipmentOf(r)!) }))
        .sort(
          (a, b) =>
            text(b.r.date).localeCompare(text(a.r.date)) ||
            text(b.r.no).localeCompare(text(a.r.no), undefined, { numeric: true }),
        ),
    [api.store, firm,api.bulkTest],
  );
  const chosen = rows.find((v) => v.r.id === selected);
  const firstSource = draft.length ? sourceMap.get(draft[0].key) : undefined;
  const options = sources
    .filter(
      (s) =>
        s.kg > 0 &&
        !draft.some((d) => d.key === keyOf(s.voucher.id, s.index)) &&
        (!firstSource ||
          ((!api.bulkTest||s.voucher.sourceFirm===firstSource.voucher.sourceFirm)&&s.lot.crop.toLowerCase() === firstSource.lot.crop.toLowerCase() &&
            s.lot.details.variety.toLowerCase() === firstSource.lot.details.variety.toLowerCase())),
    )
    .map((v) => ({
      value: keyOf(v.voucher.id, v.index),
      label: text(v.voucher.no) + " · " + text(v.voucher.customer)+(api.bulkTest?" · "+text(v.voucher.sourceFirm):""),
      description: v.lot.crop + " / " + v.lot.details.variety + " · " + weight(v.kg) + " available",
    }));
  const lines: ShipmentLine[] = draft.map((d) => {
    const x = sourceMap.get(d.key);
    return {
      intakeId: x?.voucher.id || "",
      lotIndex: x?.index ?? -1,
      kg: Number(d.kg),
      bags: Number(d.bags || 0),
    };
  });
  const totalKg = lines.reduce((n, l) => n + l.kg, 0);
  const newShipment: CropShipment = {
    lines,
    destination: destination.trim(),
    vehicle: vehicle.trim().toUpperCase(),
    driver: driver.trim(),
    transport: Number(transport || 0),
    reference: reference.trim(),
    notes: notes.trim(),
    attachments: documents,
    receipts: [],
  };
  const workingFields=api.bulkTest?{historicalTest:true,sourceFirm:text(firstSource?.voucher.sourceFirm)}:{};
  const draftIssue = shipmentProblem(api.store, {
    id: "preview",
    ...workingFields,
    firmId: firm,
    date: sentDate,
    status: "Sent",
    cropShipment: newShipment,
  });
  useEffect(() => {
    if (!pending) return;
    const saved = (api.store[SHIPMENTS] ?? []).find((r) => r.id === pending.id);
    if (saved && (pending.reversedReceiptId?shipmentOf(saved)?.receipts.some(r=>r.id===pending.reversedReceiptId&&r.status==="Reversed"):JSON.stringify(shipmentOf(saved)) === pending.expected)) {
      setSelected(saved.id);
      setScreen("register");
      setModal(null);
      notify(pending.action);
      setPending(null);
      setError("");
    } else {
      setError("Transaction was not saved. Refresh stock and retry.");
      setPending(null);
    }
  }, [api.store, pending]);
  const newEntry = () => {
    setSentDate(todayIso());
    setDestination("");
    setVehicle("");
    setDriver("");
    setTransport("0");
    setReference("");
    setNotes("");
    setDocuments([]);
    setDraft([]);
    setLineKey("");
    setError("");
    setScreen("dispatch");
  };
  const addLot = () => {
    const v = sourceMap.get(lineKey);
    if (!v || v.kg <= 0) return;
    setDraft((prev) => [...prev, { key: lineKey, kg: String(v.kg), bags: String(v.bags) }]);
    setLineKey("");
  };
  const editLine = (key: string, patch: { kg?: string; bags?: string }) =>
    setDraft((prev) =>
      prev.map((l) => {
        if (l.key !== key) return l;
        const v = sourceMap.get(key);
        return {
          ...l,
          ...patch,
          ...(patch.bags !== undefined && v?.lot.details.kgPerBag != null
            ? {
                kg: String(
                  Math.round(Number(patch.bags || 0) * v.lot.details.kgPerBag * 1000) / 1000,
                ),
              }
            : {}),
        };
      }),
    );
  const saveDispatch = () => {
    if (draftIssue || busy || pending) return;
    const row = {
      id: uid(),
      ...workingFields,
      no: shipmentNumber(api.store, firm),
      firmId: firm,
      date: sentDate,
      status: "Sent",
      cropShipment: newShipment,
    };
    setPending({
      id: row.id,
      expected: JSON.stringify(newShipment),
      action: "Lorry dispatch saved. Source crop stock reserved.",
    });
    api.create(SHIPMENTS, row);
  };
  const startReceive = (r: Row) => {
    setSelected(r.id);
    const q = shipmentOf(r)?.receiving;
    setActualDate(q?.date || todayIso());
    setSlip(q?.slip || "");
    setGross(q ? String(q.grossKg) : "");
    setTare(q ? String(q.tareKg) : "0");
    setReason(q?.reason || "");
    setRate(q?.rate == null ? "" : String(q.rate));
    setUnit(q?.unit || "quintal");
    setMillDeduction(String(q?.deduction || 0));
    setMillReason(q?.deductionReason || "");
    setValuationDate(q?.valuationDate || todayIso());
    setReceiveDocs(receiptAttachments(q?.attachments));
    setError("");
    setModal("receive");
  };
  const rec: MillReceiving = {
    date: actualDate,
    slip: slip.trim(),
    grossKg: Number(gross),
    tareKg: Number(tare),
    reason: reason.trim(),
    rate: rate.trim() === "" ? null : Number(rate),
    unit,
    deduction: Number(millDeduction || 0),
    deductionReason: millReason.trim(),
    ...(rate.trim() ? { valuationDate } : {}),
    ...(receiveDocs.length
      ? { attachments: receiveDocs }
      : chosen?.p.receiving?.attachments !== undefined
        ? { attachments: [] }
        : {}),
  };
  const receiveNext = chosen
    ? { ...chosen.r, status: "Received", cropShipment: { ...chosen.p, receiving: rec } }
    : null;
  const receiveIssue =
    receiveNext && chosen
      ? shipmentUpdateProblem(api.store, chosen.r, receiveNext)
      : "Select dispatch.";
  const receiveValue = receiveNext ? shipmentValuation(shipmentOf(receiveNext)!) : null;
  const saveReceive = () => {
    if (!chosen || !receiveNext || receiveIssue || pending || busy) return;
    setPending({
      id: chosen.r.id,
      expected: JSON.stringify(shipmentOf(receiveNext)),
      action:
        rec.rate === null
          ? "Mill receiving recorded. Sale valuation pending."
          : "Mill receiving and sale valuation recorded.",
    });
    api.update(SHIPMENTS, receiveNext, "Mill receiving / valuation recorded");
  };
  const startPayment = (r: Row) => {
    setSelected(r.id);
    const v = shipmentValuation(shipmentOf(r)!);
    setPayAmount(v.due && v.due > 0 ? String(v.due) : "");
    setPayDate(todayIso());
    setPayMode("Bank transfer");
    setPayRef("");
    setPayDocs([]);
    setConfirmed(false);
    setError("");
    setModal("payment");
  };
  const savePayment = () => {
    if (!chosen || !confirmed || pending || busy) return;
    const payment: MillReceipt = {
      id: uid(),
      date: payDate,
      amount: Number(payAmount),
      mode: payMode,
      reference: payRef.trim(),
      ...(payDocs.length ? { attachments: payDocs } : {}),
    };
    const p = { ...chosen.p, receipts: [...(chosen.p.receipts ?? []), payment] },
      row = { ...chosen.r, cropShipment: p };
    const issue = shipmentUpdateProblem(api.store, chosen.r, row);
    if (issue) {
      setError(issue);
      return;
    }
    setPending({
      id: row.id,
      expected: JSON.stringify(p),
      action: "Actual mill payment recorded separately in Cashbook.",
    });
    api.update(SHIPMENTS, row, "Mill payment received");
  };
  const saveMillReversal=()=>{
    if(!chosen||pending)return;
    const issue=millReceiptReversalProblem(api.store,chosen.r,reverseDraft.id,reverseDraft.reason);
    if(issue){setError(issue);return;}
    setPending({id:chosen.r.id,expected:"",reversedReceiptId:reverseDraft.id,action:"Mill receipt reversed. Cashbook and outstanding restored."});
    api.update(SHIPMENTS,{...chosen.r,millReceiptReversalId:reverseDraft.id,millReceiptReversalReason:reverseDraft.reason},"Mill receipt reversed");
  };
  const reverse = (r: Row) => {
    const issue = shipmentCancelProblem(r);
    if (issue) {
      notify(issue);
      return;
    }
    ui.confirm({
      title: "Reverse " + text(r.no) + "?",
      body: "Confirm the load was not delivered and the crop is back in your stock. This releases the original source quantities.",
      action: "Reverse dispatch",
      danger: true,
      onConfirm: () => api.remove(SHIPMENTS, r.id),
    });
  };
  const state = (x: (typeof rows)[number]) =>
    x.r.status === "Reversed"
      ? "Reversed"
      : x.r.status === "Sent"
        ? "In transit"
        : x.v.net === null
          ? "Rate pending"
          : x.v.due === 0
            ? "Paid"
            : x.v.paid > 0
              ? "Part paid"
              : "Received";
  const active = rows.filter((v) => v.r.status !== "Reversed");
  const visible = rows.filter(
    (v) =>
      (filter === "All records" || (filter === "All" ? v.r.status !== "Reversed" : state(v) === filter)) &&
      [v.r.no, v.r.sourceFirm, v.p.destination, v.p.vehicle, v.p.receiving?.slip, v.p.reference].some((x) =>
        text(x).toLowerCase().includes(query.toLowerCase()),
      ),
  );
  const totals = active.reduce(
    (n, v) => ({
      sent: n.sent + v.v.sent,
      received: n.received + (v.v.received ?? 0),
      sale: n.sale + (v.v.net ?? 0),
      outstanding: n.outstanding + (v.v.due ?? 0),
    }),
    { sent: 0, received: 0, sale: 0, outstanding: 0 },
  );
  if (api.oldWorkspaceUnavailable)
    return <section className="ag-crop-page ag-logistics"><header className="ag-crop-head"><span className="ag-crop-logo"><Truck size={24}/></span><div><h1>Crop Dispatch &amp; Receiving</h1><p>Switch to New Data to record dispatches, receiving and mill payments. Historical data is preserved.</p></div></header></section>;
  if (screen === "dispatch")
    return (
      <section className="ag-crop-page ag-logistics">
        <header className="ag-crop-head">
          <span className="ag-crop-logo">
            <Truck size={24} />
          </span>
          <div>
            <small>CROP LOGISTICS · OUTWARD</small>
            <h1>New lorry dispatch</h1>
            <p>
              Combine available lots of the same crop, variety and firm. Farmer valuation can remain
              pending.
            </p>
          </div>
          <button className="ag-btn ag-btn-outline" onClick={() => setScreen("register")}>
            <ArrowLeft size={15} /> Register
          </button>
        </header>
        <div className="ag-logics-card">
          <h3>
            01 · Sending details <span>{shipmentNumber(api.store, firm)}</span>
          </h3>
          <div className="ag-logics-fields">
            <label>
              <span>Dispatch date *</span>
              <MuseDatePicker
                label="Dispatch date"
                value={sentDate}
                onChange={setSentDate}
                jumpMonths
              />
            </label>
            <CropMasterSelect
              api={api}
              notify={notify}
              kind="company"
              label="Destination mill"
              value={destination}
              onChange={setDestination}
              required
            />
            <FormField label="Lorry number *" value={vehicle} onChange={setVehicle} />
            <FormField label="Driver / contact" value={driver} onChange={setDriver} />
            <FormField label="Transport cost ₹" value={transport} onChange={setTransport} decimal />
            <FormField label="Transport reference" value={reference} onChange={setReference} />
            <FormField label="Notes" value={notes} onChange={setNotes} />
          </div>
          <ReceiptDocuments
            value={documents}
            onChange={setDocuments}
            onBusy={setBusy}
            title="Dispatch documents"
          />
        </div>
        <div className="ag-logics-card">
          <h3>
            02 · Linked farmer crop lots <span>{weight(totalKg)} sent</span>
          </h3>
          <div className="ag-logics-picker">
            <MuseSelect
              label="Available source lot"
              value={lineKey}
              options={options}
              onChange={setLineKey}
              displayLabel={
                lineKey
                  ? options.find((o) => o.value === lineKey)?.label
                  : "Select crop purchase lot"
              }
              width={420}
            />
            <button className="ag-btn ag-crop-new" disabled={!lineKey} onClick={addLot}>
              <Plus size={16} /> Add lot
            </button>
          </div>
          <div className="ag-logics-table">
            <table>
              <thead>
                <tr>
                  <th>Purchase voucher / farmer</th>
                  <th>Crop / variety</th>
                  <th>Available kg</th>
                  <th>Dispatch bags</th>
                  <th>Dispatch kg</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {draft.map((d) => {
                  const s = sourceMap.get(d.key);
                  return (
                    <tr key={d.key}>
                      <td>
                        {text(s?.voucher.no)}
                        <small>{text(s?.voucher.customer)}</small>
                      </td>
                      <td>
                        {s?.lot.crop} · {s?.lot.details.variety}
                      </td>
                      <td>{weight(s?.kg ?? 0)}</td>
                      <td>
                        <input
                          aria-label="Dispatch bags"
                          inputMode="numeric"
                          value={d.bags}
                          readOnly={s?.lot.details.bagCount == null}
                          onChange={(e) => editLine(d.key, { bags: e.target.value })}
                        />
                      </td>
                      <td>
                        <input
                          aria-label="Dispatch kg"
                          inputMode="decimal"
                          value={d.kg}
                          readOnly={s?.lot.details.kgPerBag != null}
                          onChange={(e) => editLine(d.key, { kg: e.target.value })}
                        />
                      </td>
                      <td>
                        <button
                          className="ag-btn ag-btn-outline"
                          aria-label="Remove dispatch lot"
                          onClick={() => setDraft((v) => v.filter((x) => x.key !== d.key))}
                        >
                          <Trash2 size={15} />
                        </button>
                      </td>
                    </tr>
                  );
                })}
                {!draft.length && (
                  <tr>
                    <td colSpan={6}>
                      <Empty title="Select source crop lots">
                        Only currently undispatched stock from this firm is offered.
                      </Empty>
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
        <div className="ag-crop-notice">
          {draftIssue ||
            "Ready to dispatch. Mill receiving and sale rate are recorded later; no payment or sale is created now."}
        </div>
        {error && <p className="ag-cr-validation">{error}</p>}
        <footer className="ag-cr-footer">
          <div>
            <b>Physical dispatch only</b>
            <small>Crop quantities leave available godown stock and become in transit.</small>
          </div>
          <button className="ag-btn ag-btn-outline" onClick={() => setScreen("register")}>
            Cancel
          </button>
          <button
            className="ag-btn ag-crop-new"
            disabled={!!draftIssue || busy || !!pending}
            onClick={saveDispatch}
          >
            <Check size={15} /> Save dispatch
          </button>
        </footer>
      </section>
    );
  return (
    <section className="ag-crop-page ag-logistics">
      <header className="ag-crop-head">
        <span className="ag-crop-logo">
          <Truck size={25} />
        </span>
        <div>
          <small>STOCK & PURCHASE · CROP LOGISTICS</small>
          <h1>Crop Dispatch & Receiving</h1>
          <p>Track lorry movement, mill weighment, separate sale rate and actual payments.</p>
        </div>
        <button className="ag-btn ag-btn-outline" onClick={() => go("crop-purchases")}>
          Crop purchases
        </button>
        <button className="ag-btn ag-crop-new" onClick={newEntry}>
          <Plus size={17} /> New dispatch
        </button>
      </header>
      <div className="ag-logics-kpis">
        <div>
          <Truck size={18} />
          <span>
            Dispatched weight<b>{weight(totals.sent)}</b>
          </span>
        </div>
        <div>
          <PackageCheck size={18} />
          <span>
            Mill received<b>{weight(totals.received)}</b>
          </span>
        </div>
        <div>
          <Coins size={18} />
          <span>
            Confirmed mill sale<b>{money(totals.sale)}</b>
          </span>
        </div>
        <div>
          <Wallet size={18} />
          <span>
            Mill receivable<b>{money(totals.outstanding)}</b>
          </span>
        </div>
      </div>
      <section className="ag-logics-card">
        <h3>
          Dispatch register <span>{visible.length} shown · {active.length} active</span>
        </h3>
        <div className="ag-logics-bar">
          <label>
            <Search size={16} />
            <input
              aria-label="Search dispatch"
              placeholder="Voucher, firm, mill, lorry, slip…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </label>
          <MuseSelect
            label="Shipment status"
            value={filter}
            options={[
              ...(api.bulkTest?[{value:"All",label:"All active"},"All records"]:["All"]),
              "In transit",
              "Received",
              "Rate pending",
              "Part paid",
              "Paid",
              "Reversed",
            ]}
            onChange={setFilter}
            simple
            compact
          />
        </div>
        <div className="ag-logics-table">
          <table>
            <thead>
              <tr>
                <th>Dispatch / date</th>
                <th>Mill / vehicle</th>
                <th>Sent kg</th>
                <th>Received kg</th>
                <th>Mill value</th>
                <th>Actual received</th>
                <th>Outstanding</th>
                <th>Status</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((v) => (
                <tr key={v.r.id}>
                  <td>
                    <button className="ag-crop-link" onClick={() => setSelected(v.r.id)}>
                      {text(v.r.no)}
                    </button>
                    <small>{date(v.r.date)}{api.bulkTest?" · "+text(v.r.sourceFirm):""}</small>
                  </td>
                  <td>
                    {v.p.destination}
                    <small>{v.p.vehicle}</small>
                  </td>
                  <td>{weight(v.v.sent)}</td>
                  <td>{weight(v.v.received)}</td>
                  <td>{fmt(v.v.net)}</td>
                  <td>{money(v.v.paid)}</td>
                  <td>{fmt(v.v.due)}</td>
                  <td>
                    <span className="ag-logics-chip" data-state={state(v)}>
                      {state(v)}
                    </span>
                  </td>
                  <td>
                    <button className="ag-crop-link" onClick={() => setSelected(v.r.id)}>
                      Details
                    </button>
                  </td>
                </tr>
              ))}
              {!visible.length && (
                <tr>
                  <td colSpan={9}>
                    <Empty title="No dispatches">
                      Create a lorry dispatch from recorded crop purchases.
                    </Empty>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
      {chosen && (
        <section className="ag-logics-card">
          <h3>
            <ReceiptText size={17} /> {text(chosen.r.no)} · {chosen.p.destination}
            <span>{state(chosen)}</span>
          </h3>
          <div className="ag-logics-detail">
            <span>
              Sent <b>{weight(chosen.v.sent)}</b>
            </span>
            <span>
              Received <b>{weight(chosen.v.received)}</b>
            </span>
            <span>
              Difference <b>{weight(chosen.v.difference)}</b>
            </span>
            <span>
              Mill slip <b>{chosen.p.receiving?.slip || "Awaiting mill"}</b>
            </span>
            <span>
              Mill rate{" "}
              <b>
                {chosen.p.receiving?.rate == null
                  ? "Pending"
                  : money(chosen.p.receiving.rate) + " / " + chosen.p.receiving.unit}
              </b>
            </span>
            <span>
              Farmer purchase cost <b>{fmt(shipmentCost(api.store, chosen.r))}</b>
            </span>
            <span>
              Transport cost <b>{money(chosen.p.transport)}</b>
            </span>
            <span>
              Estimated margin{" "}
              <b>
                {chosen.v.net === null || shipmentCost(api.store, chosen.r) === null
                  ? "Pending"
                  : money(chosen.v.net - shipmentCost(api.store, chosen.r)! - chosen.p.transport)}
              </b>
            </span>
          </div>
          <div className="ag-logics-actions">
            <button
              className="ag-btn ag-btn-outline"
              onClick={() => ui.print(shipmentPrint(api.store, chosen.r))}
            >
              <Printer size={15} /> Print statement
            </button>
            <button
              className="ag-btn ag-btn-outline"
              disabled={chosen.r.status === "Reversed" || chosen.p.receipts.some(r=>r.status!=="Reversed")}
              onClick={() => startReceive(chosen.r)}
            >
              <PackageCheck size={15} />{" "}
              {chosen.p.receiving ? "Finalize mill rate" : "Record receiving"}
            </button>
            <button
              className="ag-btn ag-crop-new"
              disabled={chosen.r.status === "Reversed" || !(chosen.v.due && chosen.v.due > 0)}
              onClick={() => startPayment(chosen.r)}
            >
              <Wallet size={15} /> Record mill payment
            </button>
            <button
              className="ag-btn ag-btn-outline"
              disabled={!!shipmentCancelProblem(chosen.r)}
              onClick={() => reverse(chosen.r)}
            >
              <Undo2 size={15} /> Reverse dispatch
            </button>
          </div>
          <details open>
            <summary>Linked source purchases and actual mill payment history</summary>
            <div className="ag-logics-table">
              <table>
                <thead>
                  <tr>
                    <th>Intake voucher</th>
                    <th>Farmer</th>
                    <th>Crop / variety</th>
                    <th>Sent bags</th>
                    <th>Sent weight</th>
                  </tr>
                </thead>
                <tbody>
                  {chosen.p.lines.map((l) => {
                    const r = (api.store["crop-intakes"] ?? []).find(
                      (r) => r.id === l.intakeId && firmOf(r) === firm,
                    );
                    const lot = (
                      r?.cropIntake as import("./crop-intake-model").CropIntake | undefined
                    )?.lots[l.lotIndex];
                    return (
                      <tr key={keyOf(l.intakeId, l.lotIndex)}>
                        <td>{text(r?.no)}</td>
                        <td>{displayPartyName(r?.customer)}</td>
                        <td>
                          {lot?.crop} · {lot?.details.variety}
                        </td>
                        <td>{l.bags}</td>
                        <td>{weight(l.kg)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div className="ag-logics-table">
              <table>
                <thead>
                  <tr>
                    <th>Actual payment date</th>
                    <th>Receipt</th>
                    <th>Mode</th>
                    <th>Reference</th>
                    <th>Received</th>
                    <th>Status / action</th>
                  </tr>
                </thead>
                <tbody>
                  {chosen.p.receipts.map((r, i) => (
                    <tr key={r.id}>
                      <td>{date(r.date)}</td>
                      <td>
                        {text(chosen.r.no)}/R{String(i + 1).padStart(2, "0")}
                      </td>
                      <td>{r.mode}</td>
                      <td>{r.reference || "—"}</td>
                      <td>
                        {money(r.amount)}
                        {r.attachments?.length ? (
                          <ReceiptDocuments
                            value={r.attachments}
                            readOnly
                            title="Mill payment documents"
                          />
                        ) : null}
                      </td>
                      <td>{r.status==="Reversed"?<span title={r.reversalReason}>Reversed · not counted</span>:<button type="button" className="ag-btn ag-btn-outline" aria-label={`Reverse mill receipt ${text(chosen.r.no)}/R${String(i+1).padStart(2,"0")}`} disabled={chosen.r.status==="Reversed"} onClick={()=>{setReverseDraft({id:r.id,reason:""});setError("");setModal("reverse-payment")}}>Reverse</button>}</td>
                    </tr>
                  ))}
                  {!chosen.p.receipts.length && (
                    <tr>
                      <td colSpan={6}>No actual mill money received.</td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </details>
          <ReceiptDocuments value={chosen.p.attachments} readOnly title="Dispatch documents" />
          {chosen.p.receiving && (
            <ReceiptDocuments
              value={chosen.p.receiving.attachments}
              readOnly
              title="Mill receiving documents"
            />
          )}
          <p className="ag-crop-notice">
            Mill sale rate is separate from the farmer's purchase rate. Estimated margin is
            unavailable until every source lot and mill sale is valued; transport is an estimated
            cost, not a posted cash expense.
          </p>
        </section>
      )}
      <section className="ag-logics-card">
        <h3>
          Available crop stock · not yet dispatched{" "}
          <span>{weight(sources.reduce((n, s) => n + s.kg, 0))}</span>
        </h3>
        <div className="ag-logics-table">
          <table>
            <thead>
              <tr>
                <th>Purchase</th>
                <th>Crop / variety</th>
                <th>Location</th>
                <th>Available bags</th>
                <th>Available kg</th>
              </tr>
            </thead>
            <tbody>
              {sources
                .filter((s) => s.kg > 0)
                .map((v) => (
                  <tr key={keyOf(v.voucher.id, v.index)}>
                    <td>
                      {text(v.voucher.no)} · {text(v.voucher.customer)}
                    </td>
                    <td>
                      {v.lot.crop} · {v.lot.details.variety}
                    </td>
                    <td>
                      {text(
                        (v.voucher.cropIntake as import("./crop-intake-model").CropIntake)
                          .warehouse,
                      )}
                    </td>
                    <td>{v.bags || "—"}</td>
                    <td>{weight(v.kg)}</td>
                  </tr>
                ))}
              {!sources.some((s) => s.kg > 0) && (
                <tr>
                  <td colSpan={5}>No undispatched crop stock.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
      {modal==="reverse-payment"&&chosen&&<Modal title={"Reverse mill receipt · "+text(chosen.r.no)} onClose={()=>{setModal(null);setError("")}} footer={<button className="ag-btn ag-btn-primary" disabled={!reverseDraft.reason.trim()||!!pending} onClick={saveMillReversal}>Reverse receipt</button>}><div className="ag-logics-card"><p>Use this to correct an incorrectly recorded receipt of {money(chosen.p.receipts.find(r=>r.id===reverseDraft.id)?.amount)}. The current mill balance and Cashbook will update. No cash refund is sent.</p><label>Reversal reason *<textarea aria-label="Mill receipt reversal reason" value={reverseDraft.reason} maxLength={240} onChange={e=>setReverseDraft(v=>({...v,reason:e.target.value}))}/></label>{error&&<p role="alert">{error}</p>}</div></Modal>}
      {modal === "receive" && chosen && (
        <Modal
          title={
            (chosen.p.receiving ? "Finalize mill valuation" : "Mill receiving") +
            " · " +
            text(chosen.r.no)
          }
          onClose={() => {
            setModal(null);
            setError("");
          }}
          footer={
            <button
              className="ag-btn ag-crop-new"
              disabled={!!receiveIssue || busy || !!pending}
              onClick={saveReceive}
            >
              Save {rec.rate === null ? "receiving · rate pending" : "receiving and valuation"}
            </button>
          }
        >
          <div className="ag-logics-card">
            <h3>
              Mill weighment <span>Sent {weight(chosen.v.sent)}</span>
            </h3>
            <div className="ag-logics-fields ag-logics-modal-fields">
              {chosen.p.receiving ? (
                <FormField label="Actual receive date" value={date(actualDate)} readOnly />
              ) : (
                <label>
                  <span>Actual receive date *</span>
                  <MuseDatePicker
                    label="Actual receive date"
                    value={actualDate}
                    min={text(chosen.r.date)}
                    onChange={setActualDate}
                    jumpMonths
                  />
                </label>
              )}
              <FormField
                label="Mill weighment slip *"
                value={slip}
                readOnly={!!chosen.p.receiving}
                onChange={setSlip}
              />
              <FormField
                label="Gross weight kg *"
                value={gross}
                onChange={setGross}
                decimal
                readOnly={!!chosen.p.receiving}
              />
              <FormField
                label="Tare weight kg *"
                value={tare}
                onChange={setTare}
                decimal
                readOnly={!!chosen.p.receiving}
              />
              <FormField
                label="Actual net kg"
                value={weight(receiveValue?.received ?? null)}
                readOnly
              />
              <FormField
                label="Weight difference reason"
                value={reason}
                onChange={setReason}
                readOnly={!!chosen.p.receiving}
              />
            </div>
            {chosen.p.receiving ? (
              <ReceiptDocuments value={receiveDocs} readOnly title="Mill receiving docs" />
            ) : (
              <ReceiptDocuments
                value={receiveDocs}
                onChange={setReceiveDocs}
                onBusy={setBusy}
                title="Mill receiving docs"
              />
            )}
            <h3>Separate mill sale valuation</h3>
            <div className="ag-logics-fields ag-logics-modal-fields">
              <FormField label="Mill rate ₹ (optional)" value={rate} onChange={setRate} decimal />
              <label>
                <span>Rate unit</span>
                <MuseSelect
                  label="Mill rate unit"
                  value={unit}
                  options={[
                    { value: "quintal", label: "Quintal" },
                    { value: "kg", label: "kg" },
                  ]}
                  onChange={(v) => setUnit(v as typeof unit)}
                  simple
                />
              </label>
              <label>
                <span>Valuation date</span>
                <MuseDatePicker
                  label="Mill valuation date"
                  value={valuationDate}
                  min={actualDate}
                  onChange={setValuationDate}
                  jumpMonths
                />
              </label>
              <FormField
                label="Mill deduction ₹"
                value={millDeduction}
                onChange={setMillDeduction}
                decimal
              />
              <FormField
                label="Mill deduction reason"
                value={millReason}
                onChange={setMillReason}
              />
              <FormField
                label="Net mill sale value"
                value={fmt(receiveValue?.net ?? null)}
                readOnly
              />
            </div>
            <div className="ag-crop-notice">
              {receiveIssue ||
                "Receiving and sale valuation do not change farmer purchase rate or post a payment."}
            </div>
            {error && <p className="ag-cr-validation">{error}</p>}
          </div>
        </Modal>
      )}
      {modal === "payment" && chosen && (
        <Modal
          title={"Actual mill payment received · " + text(chosen.r.no)}
          onClose={() => {
            setModal(null);
            setError("");
          }}
          footer={
            <button
              className="ag-btn ag-crop-new"
              disabled={!confirmed || busy || !!pending}
              onClick={savePayment}
            >
              Record mill payment
            </button>
          }
        >
          <div className="ag-logics-card">
            <h3>
              Mill receivable <span>{fmt(chosen.v.due)}</span>
            </h3>
            <div className="ag-logics-fields ag-logics-modal-fields">
              <FormField
                label="Actual amount received ₹"
                value={payAmount}
                onChange={setPayAmount}
                decimal
              />
              <label>
                <span>Payment date *</span>
                <MuseDatePicker
                  label="Mill payment date"
                  value={payDate}
                  min={chosen.p.receiving?.valuationDate || chosen.p.receiving?.date}
                  onChange={setPayDate}
                  jumpMonths
                />
              </label>
              <label>
                <span>Mode *</span>
                <MuseSelect
                  label="Mill payment mode"
                  value={payMode}
                  options={[...MILL_PAYMENT_MODES]}
                  onChange={(v) => setPayMode(v as typeof payMode)}
                  simple
                />
              </label>
              <FormField label="Payment reference" value={payRef} onChange={setPayRef} />
            </div>
            <ReceiptDocuments
              value={payDocs}
              onChange={setPayDocs}
              onBusy={setBusy}
              title="Mill payment documents"
            />
            <label className="ag-logics-check">
              <input
                type="checkbox"
                checked={confirmed}
                onChange={(e) => setConfirmed(e.target.checked)}
              />{" "}
              I actually received this payment from the mill.
            </label>
            {error && (
              <p role="alert" className="ag-cr-validation">
                {error}
              </p>
            )}
            <p className="ag-crop-notice">
              No bank transfer is initiated. The existing crop sale stays unchanged; this receipt
              only reduces mill receivable and adds actual cash/bank income.
            </p>
          </div>
        </Modal>
      )}
    </section>
  );
}
