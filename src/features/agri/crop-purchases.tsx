import {safeCsvCell} from "./spreadsheet-safety";
import { CropPurchaseEntry } from "./crop-purchase-entry";
import {
  cropIntakeOf,
  cropIntakeBalance,
  cropIntakeCancelProblem,
  cropIntakeEditProblem,
  cropPayoutUpdateProblem,
  cropPayoutAvailable,
  cropIntakeStock,
  cropPayouts,
  linkedCropReceipts,
  INTAKES,
  CROP_PAYOUT_MODES,
  type CropPayout,
} from "./crop-intake-model";
import { cropIntakePrint } from "./crop-purchase-print";
import { ReceiptDocuments } from "./receipt-documents";
import { cropPurchaseHistory } from "./crop-purchase-summary";
import type { ReceiptAttachment } from "./payment-receipt";
import { uid } from "./format";
import { useEffect, useMemo, useState } from "react";
import {
  Wheat,
  Sprout,
  Wallet,
  HandCoins,
  Search,
  Plus,
  Printer,
  ChevronLeft,
  ChevronRight,
  ReceiptText,
  ArrowUpRight,
  Undo2,
  LayoutGrid,
  CircleDashed,
  ArrowLeftRight,
  CircleCheck,
  RotateCcw,
  X,
  CalendarDays,
  Clock,
  Filter,
} from "lucide-react";
import { cropPurchaseRows } from "./paddy-settlement";
import { LegacyCropPurchases } from "./crop-purchases-legacy";
import { CollectModal } from "./inside-ledger";
import { date, money, num, text, todayIso } from "./format";
import { receiptReversalProblem, linkedReceiptSettlement, settlementReversalProblem } from "./farmer-ledger-model";
import type { ScreenProps } from "./shell";
import { Modal, Empty } from "./ui";
import { MuseSelect, MuseDatePicker } from "./muse-controls";
import "./crop-register-filters.css";
import {
  cropRegisterStatusCounts,
  cropRegisterStatusMatches,
  type CropRegisterStatus,
} from "./crop-register-status";
import "./crop-purchases.css";

export function CropPurchases(props: ScreenProps & { openNew?: boolean; onOpened?: () => void }) {
  const { api, notify, ui, go } = props,
    firm = api.firmId || "main";
  const [entry, setEntry] = useState(!!props.openNew || !!props.prefill?.cropEntry),
    [editId, setEditId] = useState(""),
    [selected, setSelected] = useState(""),
    [query, setQuery] = useState(text(props.prefill?.cropReceiptQuery)),
    [status, setStatus] = useState<CropRegisterStatus>("All"),
    [category, setCategory] = useState("All"),
    [season, setSeason] = useState("All"),
    [from, setFrom] = useState(""),
    [to, setTo] = useState(""),
    [page, setPage] = useState(1),
    [size, setSize] = useState(12),
    [collect, setCollect] = useState(""),
    [collectCashOnly, setCollectCashOnly] = useState(false),
    [pay, setPay] = useState(""),
    [payAmount, setPayAmount] = useState(""),
    [payDate, setPayDate] = useState(todayIso()),
    [payMode, setPayMode] = useState<CropPayout["mode"]>("Cash"),
    [payRef, setPayRef] = useState(""),
    [payAttachments, setPayAttachments] = useState<ReceiptAttachment[]>([]),
    [payUploadBusy, setPayUploadBusy] = useState(false),
    [confirmed, setConfirmed] = useState(false),
    [payPending, setPayPending] = useState<{ id: string; purchaseId: string } | null>(null);
  const rows = useMemo(
    () =>
      (api.store[INTAKES] ?? [])
        .filter((r) => (text(r.firmId) || "main") === firm && cropIntakeOf(r)&&(api.bulkTest?r.historicalTest===true:r.historicalTest!==true))
        .map((r) => {
          const p = cropIntakeOf(r)!,
            b = cropIntakeBalance(api.store, r);
          return {
            r,
            p,
            b,
            status:
              r.status === "Reversed"
                ? "Reversed"
                : p.valuationPending
                  ? "Valuation pending"
                  : b.available > 0
                    ? b.adjusted + b.paid > 0
                      ? "Partial"
                      : "Available"
                    : b.paid > 0
                      ? "Paid"
                      : "Adjusted",
          };
        })
        .sort(
          (a, b) =>
            text(b.r.date).localeCompare(text(a.r.date)) ||
            text(b.r.no).localeCompare(text(a.r.no), undefined, { numeric: true }),
        ),
    [api.store, firm],
  );
  const active = rows.filter((v) => v.status !== "Reversed"),
    total = active.reduce(
      (a, v) => ({
        net: a.net + v.b.net,
        adjusted: a.adjusted + v.b.adjusted,
        paid: a.paid + v.b.paid,
        available: a.available + v.b.available,
        kg: a.kg + v.p.netKg,
        bags: a.bags + v.p.bags,
      }),
      { net: 0, adjusted: 0, paid: 0, available: 0, kg: 0, bags: 0 },
    );
  const matching = rows.filter(
    (v) =>
      (category === "All" || v.p.lots.some((l) => l.crop === category)) &&
      (season === "All" || v.p.season === season) &&
      (!from || text(v.r.date) >= from) &&
      (!to || text(v.r.date) <= to) &&
      (!query ||
        [
          v.r.no,
          v.r.customer,
          v.p.slip,
          v.p.reference,
          ...v.p.lots.flatMap((l) => [
            l.crop,
            l.details.variety,
            l.details.company,
            l.details.lotNo,
          ]),
          ...linkedCropReceipts(api.store, v.r).map((r) => r.no),
          ...(api.store["receipt-reversals"] ?? [])
            .filter(
              (r) =>
                r.cropIntakeId === v.r.id &&
                (text(r.firmId) || "main") === firm &&
                r.customer === v.r.customer,
            )
            .map((r) => r.no),
        ].some((x) => text(x).toLowerCase().includes(query.trim().toLowerCase()))),
  );
  const statusCounts = cropRegisterStatusCounts(matching);
  const filtered = matching.filter((v) => cropRegisterStatusMatches(v, status));
  const pages = Math.max(1, Math.ceil(filtered.length / size)),
    current = Math.min(page, pages),
    visible = filtered.slice((current - 1) * size, current * size),
    sel = filtered.find((v) => v.r.id === selected),
    payRow = rows.find((v) => v.r.id === pay),
    collectRow = rows.find((v) => v.r.id === collect),
    farmer = collectRow
      ? (api.store.customers ?? []).find((f) => f.id === collectRow.r.customerId)
      : undefined;
  const legacy = cropPurchaseRows(api.store, firm, true).filter(v=>api.bulkTest?v.receipt.historicalTest===true:v.receipt.historicalTest!==true);
  const stock = cropIntakeStock({...api.store,[INTAKES]:(api.store[INTAKES]??[]).filter(r=>api.bulkTest?r.historicalTest===true:r.historicalTest!==true)}, firm);
  useEffect(() => {
    if (props.openNew) {
      setEntry(true);
      props.onOpened?.();
    }
  }, [props.openNew]);
  useEffect(() => {
    if (!payPending) return;
    const v = (api.store[INTAKES] ?? []).find((r) => r.id === payPending.purchaseId);
    setPayPending(null);
    if (v && cropPayouts(v).some((p) => p.id === payPending.id)) {
      setPay("");
      notify("Actual farmer payout recorded in cashbook.");
    } else notify("Payout not saved. Check remaining balance and reference.");
  }, [api.store, payPending]);
  const startPay = (v: (typeof rows)[number]) => {
    setPay(v.r.id);
    setPayAmount(String(cropPayoutAvailable(api.store, v.r)));
    setPayDate(todayIso());
    setPayMode("Cash");
    setPayRef("");
    setPayAttachments([]);
    setPayUploadBusy(false);
    setConfirmed(false);
  };
  const savePay = () => {
    if (!payRow || !confirmed || payPending || payUploadBusy) return;
    const p: CropPayout = {
        id: uid(),
        amount: Number(payAmount),
        date: payDate,
        mode: payMode,
        reference: payRef.trim(),
        ...(payAttachments.length ? { attachments: payAttachments } : {}),
      },
      next = { ...payRow.r, cropPayouts: [...cropPayouts(payRow.r), p] },
      issue = cropPayoutUpdateProblem(api.store, payRow.r, next);
    if (issue) {
      notify(issue);
      return;
    }
    setPayPending({ purchaseId: payRow.r.id, id: p.id });
    api.update(INTAKES, next, "Crop payout recorded");
  };
  const reverse = (v: (typeof rows)[number]) => {
    const issue = cropIntakeCancelProblem(api.store, v.r);
    if (issue) {
      notify(issue);
      return;
    }
    ui.confirm({
      title: "Reverse " + text(v.r.no) + "?",
      body: "Confirm the physical crop intake has been cancelled or returned. This removes the recorded received stock and preserves the voucher history.",
      action: "Reverse purchase",
      danger: true,
      onConfirm: () => api.remove(INTAKES, v.r.id),
    });
  };
  const reset = (fn: () => void) => {
    fn();
    setPage(1);
  };
  const exportRows = () => {
    const lines = [
      [
        "Voucher",
        "Date",
        "Farmer",
        "Crop",
        "Variety",
        "Company",
        "Net kg",
        "Net purchase",
        "Adjusted",
        "Payout",
        "Available",
        "Status",
      ],
      ...filtered.map((v) => [
        v.r.no,
        v.r.date,
        v.r.customer,
        v.p.lots.map((l) => l.crop).join("; "),
        v.p.lots.map((l) => l.details.variety).join("; "),
        v.p.lots.map((l) => l.details.company).join("; "),
        v.p.netKg,
        v.p.valuationPending ? "Pending rate" : v.b.net,
        v.b.adjusted,
        v.b.paid,
        v.b.available,
        v.status,
      ]),
    ];
    const csv = lines
      .map((r) => r.map(safeCsvCell).join(","))
      .join("\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8" }));
    a.download = "Crop-purchases.csv";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  };
  if (entry)
    return (
      <CropPurchaseEntry
        {...props}
        initialFarmerId={text(props.prefill?.cropFarmerId)}
        editRow={rows.find((v) => v.r.id === editId)?.r}
        onClose={() => {
          setEntry(false);
          setEditId("");
        }}
        onSaved={(id) => {
          setEntry(false);
          setEditId("");
          setSelected(id);
          setQuery("");
          setStatus("All");
          setCategory("All");
          setSeason("All");
          setFrom("");
          setTo("");
          setPage(1);
        }}
      />
    );
  return (
    <section className="ag-crop-page ag-cr-register">
      <header className="ag-crop-head">
        <span className="ag-crop-logo">
          <Wheat size={24} />
        </span>
        <div>
          <small>STOCK & PURCHASE · PROCUREMENT</small>
          <h1>Crop Purchases</h1>
          <p>Purchase register · physical intake, settlement and actual farmer payouts</p>
        </div>
        <button className="ag-btn ag-btn-outline" onClick={() => go("crop-logistics")}>
          Dispatch & receiving
        </button>
        <button
          className="ag-btn ag-crop-new"
          onClick={() => {
            setEditId("");
            setEntry(true);
          }}
        >
          <Plus size={17} /> New purchase
        </button>
      </header>
      <div className="ag-crop-kpis">
        <div>
          <span>
            <Sprout size={17} /> Net purchased
          </span>
          <b>{money(total.net)}</b>
          <small>
            {active.filter((v) => !v.p.valuationPending).length} valued ·{" "}
            {active.filter((v) => v.p.valuationPending).length} rate pending ·{" "}
            {total.kg.toLocaleString("en-IN")} kg
          </small>
        </div>
        <div>
          <span>
            <ReceiptText size={17} /> Adjusted to account
          </span>
          <b>{money(total.adjusted)}</b>
          <small>Non-cash settlement</small>
        </div>
        <div>
          <span>
            <Wallet size={17} /> Payouts recorded
          </span>
          <b>{money(total.paid)}</b>
          <small>Actual money paid</small>
        </div>
        <div>
          <span>
            <HandCoins size={17} /> Available to settle / pay
          </span>
          <b>{money(total.available)}</b>
          <small>Not yet used or paid</small>
        </div>
      </div>
      <div className="ag-cr-card">
        <h3>
          <ReceiptText size={18} /> Purchase register{" "}
          <button className="ag-btn ag-btn-outline" onClick={exportRows}>
            Export CSV
          </button>
          <button
            className="ag-btn ag-btn-outline"
            disabled={!filtered.length}
            onClick={() => ui.print(filtered.map((v) => cropIntakePrint(v.r, api.store)))}
          >
            <Printer size={15} /> Print vouchers
          </button>
        </h3>
        <div className="ag-cr-filterbar" aria-label="Crop purchase filters">
          <div className="ag-cr-filter-field ag-cr-filter-search">
            <label htmlFor="ag-cr-register-search">Search purchases</label>
            <div className="ag-cr-filter-control">
              <Search size={18} aria-hidden="true" />
              <input
                id="ag-cr-register-search"
                aria-label="Search crop purchases"
                value={query}
                placeholder="Farmer, voucher, crop, variety…"
                onChange={(e) => reset(() => setQuery(e.target.value))}
              />
              {query && (
                <button
                  type="button"
                  aria-label="Clear purchase search"
                  onClick={() => reset(() => setQuery(""))}
                >
                  <X size={15} />
                </button>
              )}
            </div>
          </div>
          <div className="ag-cr-filter-field">
            <span>
              <Sprout size={13} /> Crop
            </span>
            <MuseSelect
              label="Crop"
              value={category}
              icon={<Wheat size={16} />}
              options={[
                { value: "All", label: "All crops" },
                ...[...new Set(rows.flatMap((v) => v.p.lots.map((l) => l.crop)))].map((c) => ({
                  value: c,
                  label: c,
                })),
              ]}
              onChange={(v) => reset(() => setCategory(v))}
            />
          </div>
          <div className="ag-cr-filter-field">
            <span>
              <CalendarDays size={13} /> Season
            </span>
            <MuseSelect
              label="Season"
              value={season}
              icon={<CalendarDays size={16} />}
              options={[
                { value: "All", label: "All seasons" },
                ...[...new Set(rows.map((v) => v.p.season))].map((c) => ({ value: c, label: c })),
              ]}
              onChange={(v) => reset(() => setSeason(v))}
            />
          </div>
          <div className="ag-cr-filter-field">
            <span>From date</span>
            <MuseDatePicker
              label="From date"
              value={from}
              allowClear
              jumpMonths
              max={to || null}
              onChange={(v) => reset(() => setFrom(v))}
            />
          </div>
          <div className="ag-cr-filter-field">
            <span>To date</span>
            <MuseDatePicker
              label="To date"
              value={to}
              allowClear
              jumpMonths
              min={from || null}
              max={null}
              onChange={(v) => reset(() => setTo(v))}
            />
          </div>
          <button
            className="ag-cr-reset-filters"
            type="button"
            onClick={() => {
              setQuery("");
              setCategory("All");
              setSeason("All");
              setFrom("");
              setTo("");
              setStatus("All");
              setPage(1);
            }}
          >
            <RotateCcw size={16} />
            <span>Reset</span>
          </button>
        </div>
        <div className="ag-cr-filter-status" role="group" aria-label="Purchase status">
          {(
            [
              ["All", LayoutGrid],
              ["Available", HandCoins],
              ["Valuation pending", Clock],
              ["Partial", CircleDashed],
              ["Adjusted", ArrowLeftRight],
              ["Paid", CircleCheck],
              ["Reversed", Undo2],
            ] as const
          ).map(([s, Icon]) => (
            <button
              type="button"
              key={s}
              data-status={s}
              className={s === status ? "active" : ""}
              aria-pressed={s === status}
              onClick={() => reset(() => setStatus(s))}
            >
              <Icon size={15} aria-hidden="true" />
              <span>{s}</span>
              <b>{statusCounts[s]}</b>
            </button>
          ))}
          <div className="ag-cr-filter-result">
            <Filter size={15} /> {filtered.length}{" "}
            {filtered.length === 1 ? "purchase" : "purchases"}
          </div>
        </div>
        <div className="ag-crop-tablewrap ag-cr-scroll">
          <table className="ag-crop-table">
            <thead>
              <tr>
                {[
                  "S.No",
                  "Voucher / Date",
                  "Farmer",
                  "Crop / Variety",
                  "Bags / Net kg",
                  "Net value",
                  "Adjusted",
                  "Payout",
                  "Available",
                  "Status",
                  "Actions",
                ].map((h) => (
                  <th key={h}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {visible.map((v, i) => (
                <tr
                  key={v.r.id}
                  onClick={() => setSelected(v.r.id)}
                  style={selected === v.r.id ? { background: "#e7f0fc" } : undefined}
                >
                  <td>{(current - 1) * size + i + 1}</td>
                  <td>
                    <button className="ag-crop-link" onClick={() => setSelected(v.r.id)}>
                      {text(v.r.no)}
                    </button>
                    <small>{date(v.r.date)}</small>
                  </td>
                  <td>
                    <b>{text(v.r.customer)}</b>{api.bulkTest&&<small>{text(v.r.sourceFirm)}</small>}
                  </td>
                  <td>
                    <b>{[...new Set(v.p.lots.map((l) => l.crop))].join(", ")}</b>
                    <small>{[...new Set(v.p.lots.map((l) => l.details.variety))].join(", ")}</small>
                  </td>
                  <td>
                    {v.p.bags} / {v.p.netKg.toLocaleString("en-IN")}
                  </td>
                  <td>
                    <b>{v.p.valuationPending ? "Pending rate" : money(v.b.net)}</b>
                  </td>
                  <td className="ag-crop-green">{money(v.b.adjusted)}</td>
                  <td>{money(v.b.paid)}</td>
                  <td className="ag-crop-due">
                    {v.p.valuationPending ? "—" : money(v.b.available)}
                  </td>
                  <td>
                    <span className="ag-crop-chip" data-status={v.status}>
                      {v.status}
                    </span>
                  </td>
                  <td>
                    <div className="ag-crop-actions">
                      <button
                        title="Print purchase voucher"
                        onClick={() => ui.print(cropIntakePrint(v.r, api.store))}
                      >
                        <Printer size={16} />
                      </button>
                      <button
                        title="Reverse purchase"
                        disabled={v.status === "Reversed"}
                        onClick={() => reverse(v)}
                      >
                        <Undo2 size={16} />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
              {!visible.length && (
                <tr>
                  <td colSpan={11}>
                    <Empty title="No matching crop purchases">
                      Use New purchase to enter a crop lot. Saved vouchers appear here and in
                      Collect Payment.
                    </Empty>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        {sel && (
          <>
            <div className="ag-cr-selected">
              <div>
                <b>
                  {text(sel.r.no)} · {text(sel.r.customer)} ·{" "}
                  {sel.p.valuationPending
                    ? "Valuation pending"
                    : money(sel.b.available) + " available"}
                </b>
                <small>
                  {sel.p.slip} · {sel.p.warehouse} · {sel.p.season}
                </small>
              </div>
              <button
                className="ag-btn ag-btn-outline"
                onClick={() => ui.print(cropIntakePrint(sel.r, api.store))}
              >
                View voucher
              </button>
              <button
                className="ag-btn ag-btn-outline"
                onClick={() => {
                  const issue = cropIntakeEditProblem(api.store, sel.r, sel.r);
                  if (issue) {
                    notify(issue);
                    return;
                  }
                  setEditId(sel.r.id);
                  setEntry(true);
                }}
              >
                {sel.p.valuationPending ? "Finalize valuation" : "Edit"}
              </button>
              <button
                className="ag-btn ag-btn-outline"
                disabled={cropPayoutAvailable(api.store, sel.r) <= 0 || sel.status === "Reversed"}
                title="Pay only the amount remaining after reserving outstanding farmer dues"
                onClick={() => startPay(sel)}
              >
                Record payout
              </button>
              <button
                className="ag-btn ag-crop-new"
                disabled={sel.b.available <= 0 || sel.status === "Reversed"}
                onClick={() => {
                  setCollectCashOnly(false);
                  setCollect(sel.r.id);
                }}
              >
                Adjust crop against dues <ArrowUpRight size={14} />
              </button>
              <button
                className="ag-btn ag-btn-outline"
                disabled={sel.status === "Reversed"}
                onClick={() => {
                  setCollectCashOnly(true);
                  setCollect(sel.r.id);
                }}
              >
                Record Payment In
              </button>
            </div>
            <CropPaymentHistory api={api} voucher={sel.r} />
            <details className="ag-cr-stock">
              <summary>Lot details, purchase documents and settlement corrections</summary>
              <table>
                <thead>
                  <tr>
                    <th>Crop / variety</th>
                    <th>Company</th>
                    <th>Grade / lot</th>
                    <th>Weight</th>
                    <th>Rate</th>
                    <th>Gross</th>
                  </tr>
                </thead>
                <tbody>
                  {sel.p.lots.map((l, i) => (
                    <tr key={i}>
                      <td>
                        {l.crop} · {l.details.variety}
                      </td>
                      <td>{l.details.company || "Not recorded"}</td>
                      <td>
                        {l.details.grade} · {l.details.lotNo}
                      </td>
                      <td>{l.details.netKg} kg</td>
                      <td>{l.rate > 0 ? money(l.rate) + " / " + l.unit : "Pending rate"}</td>
                      <td>{l.rate > 0 ? money(l.gross) : "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <ReceiptDocuments value={sel.r.attachments} readOnly title="Purchase documents" />
              {linkedCropReceipts(api.store, sel.r).map((r) => (
                <p key={r.id}>
                  {text(r.no)} · {date(r.date)} · {money(r.amount)} adjusted{" "}
                  {num(r.interestPaid)>0 && <span> · Interest {money(r.interestPaid)} adjusted</span>}
                  {num(r.assessmentInterest)>0 && <span> · New interest {money(r.assessmentInterest)}</span>}
                  {Array.isArray(r.postedAllocations) &&
                    r.postedAllocations.map((a) => (
                      <button
                        key={a.invoiceId}
                        className="ag-crop-link"
                        onClick={() =>
                          go("sales-invoices", false, {
                            query: a.no,
                            previewInvoiceId: a.invoiceId,
                          })
                        }
                      >
                        {a.no}: {money(a.amount)}
                      </button>
                    ))}{" "}
                  <button
                    className="ag-btn ag-btn-outline"
                    onClick={() => {
                      const linked = linkedReceiptSettlement(api.store, r);
                      const issue = linked ? settlementReversalProblem(api.store, linked) : receiptReversalProblem(api.store, r);
                      if (issue) {
                        notify(issue);
                        return;
                      }
                      ui.confirm({
                        title: "Reverse crop settlement?",
                        body: "Restore the allocated bill dues and interest, remove any interest newly assessed with this receipt and return this amount to the purchase voucher's available value. Crop intake stays recorded.",
                        action: "Reverse settlement",
                        danger: true,
                        onConfirm: () => api.remove(linked?"settlements":"receipts", linked?.id??r.id),
                      });
                    }}
                  >
                    Reverse settlement
                  </button>
                </p>
              ))}
            </details>
          </>
        )}
        <footer className="ag-crop-foot">
          <small>
            {filtered.length} purchases · filtered value{" "}
            {money(filtered.reduce((n, v) => n + v.b.net, 0))}
          </small>
          <div>
            <button
              className="ag-btn ag-btn-outline"
              disabled={current <= 1}
              onClick={() => setPage(current - 1)}
            >
              <ChevronLeft size={15} />
            </button>
            <b>
              {current}/{pages}
            </b>
            <button
              className="ag-btn ag-btn-outline"
              disabled={current >= pages}
              onClick={() => setPage(current + 1)}
            >
              <ChevronRight size={15} />
            </button>
            <select
              aria-label="Purchases per page"
              value={size}
              onChange={(e) => {
                setSize(Number(e.target.value));
                setPage(1);
              }}
            >
              {[12, 20, 30, 50].map((n) => (
                <option key={n}>{n}</option>
              ))}
            </select>
          </div>
        </footer>
      </div>
      <details className="ag-cr-stock">
        <summary>
          Crop stock inward · {total.bags} bags · {total.kg.toLocaleString("en-IN")} kg
        </summary>
        <p>
          Received quantity by crop, variety and warehouse. This is intake, not a
          resale/physical-stock reconciliation.
        </p>
        <table>
          <thead>
            <tr>
              <th>Crop</th>
              <th>Variety</th>
              <th>Warehouse</th>
              {api.bulkTest&&<th>Source firm</th>}
              <th>Bags</th>
              <th>Received kg</th>
            </tr>
          </thead>
          <tbody>
            {stock.map((v, i) => (
              <tr key={i}>
                <td>{v.crop}</td>
                <td>{v.variety}</td>
                <td>{v.warehouse}</td>
                {api.bulkTest&&<td>{v.sourceFirm}</td>}
                <td>{v.bags}</td>
                <td>{v.kg}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
      {legacy.length > 0 && (
        <details
          className="ag-cr-stock"
          open={legacy.some((v) => text(v.receipt.no) === text(props.prefill?.cropReceiptQuery))}
        >
          <summary>Earlier combined crop settlement vouchers ({legacy.length})</summary>
          <LegacyCropPurchases {...props} />
        </details>
      )}
      {farmer && collectRow && (
        <CollectModal
          {...props}
          customer={farmer}
          balance={num(farmer.balance)}
          initialCropIntakeId={collectCashOnly ? undefined : collectRow.r.id}
          onClose={() => setCollect("")}
        />
      )}
      {payRow && (
        <Modal
          title={"Actual farmer payout · " + text(payRow.r.no)}
          onClose={() => setPay("")}
          footer={
            <button
              className="ag-btn ag-crop-new"
              disabled={!confirmed || !!payPending || payUploadBusy}
              onClick={savePay}
            >
              Record payout
            </button>
          }
        >
          <div className="ag-paddy-form">
            <b>
              Available {money(payRow.b.available)} · Payable after reserving farmer dues{" "}
              {money(cropPayoutAvailable(api.store, payRow.r))}
            </b>
            <div className="ag-paddy-inputs">
              <label>
                Amount ₹
                <input
                  value={payAmount}
                  onChange={(e) => setPayAmount(e.target.value)}
                  inputMode="decimal"
                />
              </label>
              <label>
                Actual payout date *
                <MuseDatePicker
                  label="Actual payout date"
                  value={payDate}
                  min={text(payRow.r.date)}
                  max={todayIso()}
                  jumpMonths
                  onChange={setPayDate}
                />
              </label>
              <label>
                Mode
                <select
                  value={payMode}
                  onChange={(e) => setPayMode(e.target.value as CropPayout["mode"])}
                >
                  {CROP_PAYOUT_MODES.map((m) => (
                    <option key={m}>{m}</option>
                  ))}
                </select>
              </label>
              <label>
                Reference {payMode === "Cash" ? "(optional)" : "*"}
                <input value={payRef} onChange={(e) => setPayRef(e.target.value)} />
              </label>
            </div>
            <ReceiptDocuments
              value={payAttachments}
              onChange={setPayAttachments}
              onBusy={setPayUploadBusy}
              title="Payout documents"
            />
            <label className="ag-paddy-check">
              <input
                type="checkbox"
                checked={confirmed}
                onChange={(e) => setConfirmed(e.target.checked)}
              />{" "}
              I already paid this amount to the farmer.
            </label>
            <small>
              No transfer is initiated. The payment is recorded on its actual date; any remainder
              stays under this voucher.
            </small>
          </div>
        </Modal>
      )}
    </section>
  );
}

function CropPaymentHistory({
  api,
  voucher,
}: {
  api: ScreenProps["api"];
  voucher: import("./types").Row;
}) {
  const h = cropPurchaseHistory(api.store, voucher);
  return (
    <section className="ag-cr-history-panel">
      <h3>
        <ReceiptText size={17} /> Payment & settlement history · {text(voucher.no)}
      </h3>
      <div className="ag-cr-history-stats">
        <div>
          <small>Actual Payment In · farmer account since purchase</small>
          <b>{money(h.accountReceived)}</b>
        </div>
        <div>
          <small>Crop debt adjusted · non-cash</small>
          <b>{money(h.adjusted)}</b>
        </div>
        <div>
          <small>Actual paid to farmer · this voucher</small>
          <b>{money(h.paid)}</b>
        </div>
        <div>
          <small>Voucher balance remaining</small>
          <b>{cropIntakeOf(voucher)?.valuationPending ? "Pending rate" : money(h.available)}</b>
        </div>
      </div>
      <div className="ag-cr-history-scroll">
        <table>
          <thead>
            <tr>
              <th>Actual date</th>
              <th>Reference</th>
              <th>Transaction</th>
              <th>Mode</th>
              <th>Amount</th>
              <th>Documents</th>
            </tr>
          </thead>
          <tbody>
            {h.events.map((e) => (
              <tr key={e.id}>
                <td>{date(e.date)}</td>
                <td>
                  {e.ref}
                  {e.externalRef && e.kind === "Shop paid farmer" ? (
                    <small> · {e.externalRef}</small>
                  ) : null}
                </td>
                <td>{e.kind}</td>
                <td>{e.mode}</td>
                <td>{money(e.amount)}</td>
                <td>
                  {Array.isArray(e.attachments) && e.attachments.length ? (
                    <ReceiptDocuments value={e.attachments} readOnly title="Supporting documents" />
                  ) : (
                    "—"
                  )}
                </td>
              </tr>
            ))}
            {!h.events.length && (
              <tr>
                <td colSpan={6}>No linked crop adjustments or actual payouts recorded.</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {h.reversed.length > 0 && (
        <details>
          <summary>Reversed crop adjustments ({h.reversed.length}) · excluded from totals</summary>
          <div className="ag-cr-history-scroll">
            <table>
              <thead>
                <tr>
                  <th>Original receipt</th>
                  <th>Original date</th>
                  <th>Reversed on</th>
                  <th>Amount</th>
                </tr>
              </thead>
              <tbody>
                {h.reversed.map((r) => (
                  <tr key={r.id}>
                    <td>{text(r.no)}</td>
                    <td>{date(r.date)}</td>
                    <td>{text(r.reversedAt).slice(0, 10)}</td>
                    <td>{money(r.amount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      )}
      <details>
        <summary>
          Farmer account Payment In receipts since {date(voucher.date)} ({h.accountReceipts.length})
        </summary>
        <div className="ag-cr-history-scroll">
          <table>
            <thead>
              <tr>
                <th>Actual date</th>
                <th>Receipt</th>
                <th>Mode</th>
                <th>Reference</th>
                <th>Received</th>
              </tr>
            </thead>
            <tbody>
              {h.accountReceipts.map((r) => (
                <tr key={r.id}>
                  <td>{date(r.date)}</td>
                  <td>{text(r.no)}</td>
                  <td>{text(r.mode)}</td>
                  <td>{text(r.reference) || "—"}</td>
                  <td>{money(r.amount)}</td>
                </tr>
              ))}
              {!h.accountReceipts.length && (
                <tr>
                  <td colSpan={5}>No separate monetary receipts in this period.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </details>
      <p className="ag-crop-notice">
        Payment In belongs to the farmer account, not this voucher. Only linked crop adjustments and
        actual outgoing payouts reduce its value. Partial balances carry forward across months;
        original purchase date stays unchanged.
      </p>
    </section>
  );
}
