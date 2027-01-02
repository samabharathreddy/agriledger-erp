import {receiptPrintStore} from "./receipt-account-view";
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
  ChevronDown,
  ReceiptText,
  CheckCircle2,
  ArrowUpRight,
  CalendarDays,
  Undo2,
} from "lucide-react";
import {
  cropPurchaseRows,
  cropPurchaseTotals,
  CROP_TYPES,
  paddyOf,
  paddyPayoutProblem,
  PADDY_PAYOUT_MODES,
} from "./paddy-settlement";
import { CollectModal } from "./inside-ledger";
import { buildDoc } from "./print";
import { date, money, num, text, todayIso , displayPartyName } from "./format";
import { receiptReversalProblem, linkedReceiptSettlement, settlementReversalProblem } from "./farmer-ledger-model";
import { farmerPostingProblem } from "./farmer-safeguards";
import type { ScreenProps } from "./shell";
import type { Row } from "./types";
import { Modal, Empty } from "./ui";
import "./crop-purchases.css";

export function LegacyCropPurchases(
  props: ScreenProps & { openNew?: boolean; onOpened?: () => void },
) {
  const { api, ui, go, notify } = props,
    firm = api.firmId || "main";
  const [picker, setPicker] = useState(false),
    [farmerQuery, setFarmerQuery] = useState(""),
    [customer, setCustomer] = useState<Row | null>(null);
  const [category, setCategory] = useState("All"),
    [status, setStatus] = useState("All"),
    [query, setQuery] = useState(text(props.prefill?.cropReceiptQuery)),
    [from, setFrom] = useState(""),
    [to, setTo] = useState(""),
    [page, setPage] = useState(1),
    [size, setSize] = useState(12),
    [expanded, setExpanded] = useState("");
  const [payoutId, setPayoutId] = useState(""),
    [payoutDate, setPayoutDate] = useState(todayIso()),
    [payoutMode, setPayoutMode] = useState<(typeof PADDY_PAYOUT_MODES)[number]>("Cash"),
    [payoutRef, setPayoutRef] = useState(""),
    [confirmed, setConfirmed] = useState(false),
    [awaiting, setAwaiting] = useState("");
  const rows = useMemo(() => cropPurchaseRows(api.store, firm, true), [api.store, firm]);
  const crops = useMemo(
    () => [...new Set([...CROP_TYPES.filter((c) => c !== "Other"), ...rows.map((r) => r.crop)])],
    [rows],
  );
  const filtered = useMemo(
    () =>
      rows.filter(
        (r) =>
          (category === "All" || r.crop === category) &&
          (status === "Reversed"
            ? r.reversed
            : !r.reversed && (status === "All" || r.purchase.payoutStatus === status)) &&
          (!from || text(r.receipt.date) >= from) &&
          (!to || text(r.receipt.date) <= to) &&
          (!query.trim() ||
            [
              r.crop,
              r.receipt.customer,
              r.receipt.no,
              r.purchase.slip,
              ...r.links.map((a) => a.no),
            ].some((v) => text(v).toLowerCase().includes(query.trim().toLowerCase()))),
      ),
    [rows, category, status, from, to, query],
  );
  const total = cropPurchaseTotals(filtered),
    pages = Math.max(1, Math.ceil(filtered.length / size)),
    safePage = Math.min(page, pages),
    visible = filtered.slice((safePage - 1) * size, safePage * size);
  const farmers = (api.store.customers ?? []).filter(
    (f) =>
      (text(f.firmId) || "main") === firm &&
      text(f.name).trim() &&
      text(f.name).trim().toLowerCase() !== "walk-in customer" &&
      text(f.status) !== "Inactive",
  );
  const candidates = farmers
    .filter(
      (f) =>
        !farmerQuery.trim() ||
        [f.name, f.phone, f.village].some((v) =>
          text(v).toLowerCase().includes(farmerQuery.trim().toLowerCase()),
        ),
    )
    .slice(0, 30);
  const activeCustomer = customer ? (farmers.find((f) => f.id === customer.id) ?? customer) : null;
  const pickedPayout = rows.find((r) => r.receipt.id === payoutId);
  const openPayout = (r: Row) => {
    setPayoutId(r.id);
    setPayoutDate(todayIso());
    setPayoutMode("Cash");
    setPayoutRef("");
    setConfirmed(false);
    setAwaiting("");
  };
  const closePayout = () => {
    setPayoutId("");
    setConfirmed(false);
    setAwaiting("");
  };
  // Verify only the saved snapshot before reporting a payout; no external money movement.
  const currentPayout = awaiting ? rows.find((r) => r.receipt.id === awaiting) : undefined;
  const payoutSaved = pickedPayout?.purchase.payoutStatus === "Paid";
  useEffect(() => {
    if (!awaiting) return;
    if (currentPayout?.purchase.payoutStatus === "Paid") {
      notify("Farmer payout recorded · no additional sale bill adjustment.");
      setAwaiting("");
    } else {
      notify("Payout was not saved. Check the current record and try again.");
      setAwaiting("");
    }
  }, [awaiting, api.store]);
  const postPayout = () => {
    if (!pickedPayout || !confirmed || awaiting) return;
    const next = {
      ...pickedPayout.receipt,
      paddySettlement: {
        ...pickedPayout.purchase,
        payoutStatus: "Paid",
        payoutDate,
        payoutMode,
        payoutReference: payoutRef.trim(),
      },
    };
    const issue = paddyPayoutProblem(api.store, pickedPayout.receipt, next);
    if (issue) {
      notify(issue);
      return;
    }
    setAwaiting(pickedPayout.receipt.id);
    api.update("receipts", next, "Paddy payout recorded");
  };
  const openFarmer = (f: Row) => {
    if (f.sourceImport !== true) {
      const issue = farmerPostingProblem(api.store, f.name, firm);
      if (issue) {
        notify(issue);
        return;
      }
    }
    setCustomer(f);
    setPicker(false);
  };
  const historicalBills =
    activeCustomer?.sourceImport === true
      ? (api.store["sales-invoices"] ?? []).filter(
          (b) =>
            b.sourceImport === true &&
            b.customer === activeCustomer.name &&
            (text(b.firmId) || "main") === firm,
        )
      : [];
  const reverseCrop = (r: Row) => {
    const linked = linkedReceiptSettlement(api.store, r);
    const issue = linked ? settlementReversalProblem(api.store, linked) : receiptReversalProblem(api.store, r);
    if (issue) {
      notify(issue);
      return;
    }
    ui.confirm({
      title: `Reverse crop purchase ${text(r.no)}?`,
      body: "Only reverse if the physical crop transaction has been cancelled or returned. This restores the recorded bill allocations and removes any pending payout; it does not move stock or money.",
      action: "Reverse purchase",
      danger: true,
      onConfirm: () => api.remove(linked?"settlements":"receipts", linked?.id??r.id),
    });
  };
  const showVoucher = (r: Row) => {
    const doc = buildDoc("receipts", r, receiptPrintStore(api.store,api.allFirmsStore));
    if (doc) ui.print(doc);
  };
  const setFilter = (cb: () => void) => {
    cb();
    setPage(1);
  };
  return (
    <section className="ag-crop-page">
      <header className="ag-crop-head">
        <span className="ag-crop-logo">
          <Wheat size={25} />
        </span>
        <div>
          <small>PROCUREMENT · FARMER SETTLEMENT</small>
          <h1>Crop Purchases</h1>
          <p>
            Buy paddy, maize, cotton and other produce. Automatically settle outstanding bills and
            record farmer payouts.
          </p>
        </div>
      </header>
      {api.bulkTest && (
        <p className="ag-crop-notice">
          Purchase preview only. No transaction will be saved.
        </p>
      )}
      <div className="ag-crop-kpis">
        <div>
          <span>
            <Sprout size={17} /> Net purchased
          </span>
          <b>{money(total.net)}</b>
          <small>{total.count} active vouchers</small>
        </div>
        <div>
          <span>
            <ReceiptText size={17} /> Account adjusted
          </span>
          <b>{money(total.adjusted)}</b>
          <small>{money(total.invoiceAdjusted)} directly linked to sale bills</small>
        </div>
        <div>
          <span>
            <HandCoins size={17} /> Farmer payout pending
          </span>
          <b>{money(total.pending)}</b>
          <small>{money(total.paid)} recorded paid</small>
        </div>
      </div>
      <div className="ag-crop-toolbar">
        <label>
          <Search size={15} />
          <input
            aria-label="Search crop purchases"
            placeholder="Search voucher, farmer, slip or sale bill"
            value={query}
            onChange={(e) => setFilter(() => setQuery(e.target.value))}
          />
        </label>
        <label>
          Crop
          <select
            aria-label="Filter crop"
            value={category}
            onChange={(e) => setFilter(() => setCategory(e.target.value))}
          >
            <option>All</option>
            {crops.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        </label>
        <label>
          Payout
          <select
            aria-label="Filter farmer payout"
            value={status}
            onChange={(e) => setFilter(() => setStatus(e.target.value))}
          >
            <option>All</option>
            <option>Pending</option>
            <option>Paid</option>
            <option value="None">No payout</option>
            <option>Reversed</option>
          </select>
        </label>
        <label>
          <CalendarDays size={14} /> From
          <input
            aria-label="Crop purchases from date"
            type="date"
            value={from}
            max={to || undefined}
            onChange={(e) => setFilter(() => setFrom(e.target.value))}
          />
        </label>
        <label>
          To
          <input
            aria-label="Crop purchases to date"
            type="date"
            value={to}
            min={from || undefined}
            onChange={(e) => setFilter(() => setTo(e.target.value))}
          />
        </label>
        <button
          className="ag-btn ag-btn-outline"
          onClick={() => {
            setQuery("");
            setCategory("All");
            setStatus("All");
            setFrom("");
            setTo("");
            setPage(1);
          }}
        >
          Clear
        </button>
      </div>
      <div className="ag-crop-tablewrap">
        <table className="ag-crop-table">
          <thead>
            <tr>
              <th>S.No</th>
              <th>Voucher / date</th>
              <th>Farmer</th>
              <th>Crop</th>
              <th className="ag-r">Weight</th>
              <th className="ag-r">Rate</th>
              <th className="ag-r">Net value</th>
              <th className="ag-r">Dues adjusted</th>
              <th className="ag-r">Farmer payout</th>
              <th>Linked bills</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {visible.map((r, i) => (
              <CropRow
                key={r.receipt.id}
                row={r}
                index={(safePage - 1) * size + i + 1}
                expanded={expanded === r.receipt.id}
                toggle={() => setExpanded(expanded === r.receipt.id ? "" : r.receipt.id)}
                onBill={(b) => go("sales-invoices", false, { query: b.no, previewInvoiceId: b.id })}
                onPrint={() => showVoucher(r.receipt)}
                onPayout={() => openPayout(r.receipt)}
                onReverse={() => reverseCrop(r.receipt)}
              />
            ))}
            {!visible.length && (
              <tr>
                <td colSpan={11}>
                  <Empty title="No crop purchases yet">
                    Record a crop purchase here or choose Crop purchase / settlement in Collect
                    Payment. Both appear in this same register.
                  </Empty>
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <footer className="ag-crop-foot">
        <small>
          {filtered.length
            ? (safePage - 1) * size + 1 + "–" + Math.min(safePage * size, filtered.length)
            : "0"}{" "}
          of {filtered.length} purchases · 1 voucher per transaction
        </small>
        <div>
          <button
            className="ag-btn ag-btn-outline"
            disabled={safePage <= 1}
            onClick={() => setPage(safePage - 1)}
          >
            <ChevronLeft size={15} /> Prev
          </button>
          <b>
            {safePage}/{pages}
          </b>
          <button
            className="ag-btn ag-btn-outline"
            disabled={safePage >= pages}
            onClick={() => setPage(safePage + 1)}
          >
            Next <ChevronRight size={15} />
          </button>
          <select
            aria-label="Crop purchases per page"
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
      <p className="ag-crop-note">
        Crop purchases record the received weight and value, existing farmer-debt offset and actual
        payout. No product sale, fertilizer stock movement or tax invoice is created. A purchase can
        be made even when the farmer has no due.
      </p>
      {picker && (
        <Modal title="Select farmer for crop purchase" onClose={() => setPicker(false)}>
          <div className="ag-crop-picker">
            <label>
              <Search size={16} />
              <input
                aria-label="Search crop farmer"
                placeholder="Search name, village or mobile"
                value={farmerQuery}
                onChange={(e) => setFarmerQuery(e.target.value)}
              />
            </label>
            <div>
              {candidates.map((f) => (
                <button type="button" key={f.id} onClick={() => openFarmer(f)}>
                  <span>
                    <b>{displayPartyName(f.name)}</b>
                    <small>
                      {text(f.village) || "Village not recorded"} · {text(f.phone) || "No mobile"}
                    </small>
                  </span>
                  <span className={num(f.balance) > 0 ? "ag-crop-due" : "ag-crop-clear"}>
                    {num(f.balance) > 0
                      ? money(f.balance) + " due"
                      : num(f.balance) < 0
                        ? money(-num(f.balance)) + " credit"
                        : "Clear account"}
                    <ArrowUpRight size={14} />
                  </span>
                </button>
              ))}
              {!candidates.length && <p>No matching farmer in this shop.</p>}
            </div>
            <small>Showing up to 30 farmers. Search to locate others.</small>
          </div>
        </Modal>
      )}
      {activeCustomer && (
        <CollectModal
          {...props}
          key={activeCustomer.id}
          customer={activeCustomer}
          balance={num(activeCustomer.balance)}
          cropPurchase
          historicalPreview={
            activeCustomer.sourceImport === true
              ? { bills: historicalBills, verified: false }
              : undefined
          }
          onClose={() => setCustomer(null)}
        />
      )}
      {pickedPayout && (
        <Modal
          title={`Farmer payout — ${text(pickedPayout.receipt.no)}`}
          onClose={closePayout}
          footer={
            <button
              className="ag-btn ag-crop-new"
              disabled={!payoutSaved && (!confirmed || !!awaiting)}
              onClick={payoutSaved ? closePayout : postPayout}
            >
              {payoutSaved ? "Done" : "Record actual payout"}
            </button>
          }
        >
          <div className="ag-paddy-form">
            <header>
              <Wallet size={18} />
              <b>{text(pickedPayout.receipt.customer)}</b>
            </header>
            <div className="ag-paddy-summary">
              <span>
                Crop <b>{pickedPayout.crop}</b>
              </span>
              <span>
                Farmer payout <b>{money(pickedPayout.purchase.payout)}</b>
              </span>
              <span>
                Status <b>{pickedPayout.purchase.payoutStatus}</b>
              </span>
            </div>
            {payoutSaved ? (
              <p>
                <CheckCircle2 size={16} /> Payout recorded. Cashbook reflects the actual outgoing
                payment; no second bill adjustment.
              </p>
            ) : (
              <>
                <div className="ag-paddy-inputs">
                  <label>
                    <span>Date paid *</span>
                    <input
                      aria-label="Actual crop payout date"
                      type="date"
                      min={text(pickedPayout.receipt.date)}
                      max={todayIso()}
                      value={payoutDate}
                      onChange={(e) => setPayoutDate(e.target.value)}
                    />
                  </label>
                  <label>
                    <span>Method *</span>
                    <select
                      aria-label="Actual crop payout mode"
                      value={payoutMode}
                      onChange={(e) => setPayoutMode(e.target.value as typeof payoutMode)}
                    >
                      {PADDY_PAYOUT_MODES.map((m) => (
                        <option key={m}>{m}</option>
                      ))}
                    </select>
                  </label>
                  <label className="ag-paddy-wide">
                    <span>Reference</span>
                    <input value={payoutRef} onChange={(e) => setPayoutRef(e.target.value)} />
                  </label>
                </div>
                <label className="ag-paddy-check">
                  <input
                    type="checkbox"
                    checked={confirmed}
                    onChange={(e) => setConfirmed(e.target.checked)}
                  />{" "}
                  I have already paid the farmer this amount.
                </label>
                {awaiting && !payoutSaved && (
                  <small>Checking saved payout. If not recorded, close and reopen to verify.</small>
                )}
                <small>Records an actual payment; does not transfer funds.</small>
              </>
            )}
          </div>
        </Modal>
      )}
    </section>
  );
}
function CropRow({
  row: r,
  index,
  expanded,
  toggle,
  onBill,
  onPrint,
  onPayout,
  onReverse,
}: {
  row: ReturnType<typeof cropPurchaseRows>[number];
  index: number;
  expanded: boolean;
  toggle: () => void;
  onBill: (b: Row) => void;
  onPrint: () => void;
  onPayout: () => void;
  onReverse: () => void;
}) {
  const p = r.purchase;
  return (
    <>
      <tr className={r.reversed ? "ag-crop-reversed" : ""}>
        <td>{index}</td>
        <td>
          <button className="ag-crop-link" onClick={toggle}>
            {text(r.receipt.no)} <ChevronDown size={12} />
          </button>
          <small>
            {date(r.receipt.date)} · {p.slip}
          </small>
        </td>
        <td>
          <b>{text(r.receipt.customer)}</b>
        </td>
        <td>
          <span className="ag-crop-chip">{r.crop}</span>
        </td>
        <td className="ag-r">
          {p.quantity.toLocaleString("en-IN")} {p.unit}
        </td>
        <td className="ag-r">{money(p.rate)}</td>
        <td className="ag-r">
          <b>{money(p.net)}</b>
        </td>
        <td className="ag-r ag-crop-green">{money(p.offset)}</td>
        <td className="ag-r">
          <b>{money(p.payout)}</b>
          <small className={p.payoutStatus === "Pending" ? "ag-crop-due" : "ag-crop-clear"}>
            {r.reversed ? "Reversed" : p.payoutStatus === "None" ? "Not required" : p.payoutStatus}
          </small>
        </td>
        <td>
          <button className="ag-crop-link" onClick={toggle}>
            {r.links.length} bills <ChevronDown size={12} />
          </button>
        </td>
        <td>
          <div className="ag-crop-actions">
            <button
              title="Print crop voucher"
              aria-label={`Print ${text(r.receipt.no)}`}
              onClick={onPrint}
            >
              <Printer size={16} />
            </button>
            {!r.reversed && p.payoutStatus === "Pending" && (
              <button
                title="Record farmer payout"
                aria-label={`Record payout ${text(r.receipt.no)}`}
                onClick={onPayout}
              >
                <Wallet size={16} />
              </button>
            )}
            {!r.reversed && (
              <button
                title="Reverse crop purchase"
                aria-label={`Reverse ${text(r.receipt.no)}`}
                onClick={onReverse}
              >
                <Undo2 size={16} />
              </button>
            )}
            <button title="View linked bills" aria-expanded={expanded} onClick={toggle}>
              <ReceiptText size={16} />
            </button>
          </div>
        </td>
      </tr>
      {expanded && (
        <tr className="ag-crop-detail">
          <td colSpan={11}>
            <div>
              {r.reversed && (
                <span className="ag-crop-due">
                  <b>Reversed · archived allocations only</b>
                </span>
              )}
              <span>
                Gross <b>{money(p.gross)}</b>
              </span>
              <span>
                Deductions <b>{money(p.deduction)}</b>
                {p.deductionReason ? " · " + p.deductionReason : ""}
              </span>
              <span>
                Bill allocations <b>{money(r.allocated)}</b>
              </span>
              <span>
                Interest adjusted <b>{money(r.interestAdjusted)}</b>
              </span><span>Other account dues <b>{money(r.otherAdjusted)}</b>
              </span>
            </div>
            {r.interestLinks.length>0&&<table><thead><tr><th>Interest linked invoice</th><th>Adjusted by this crop</th></tr></thead><tbody>{r.interestLinks.map(a=><tr key={a.id+":"+a.settlementId}><td>{a.no}</td><td>{money(a.amount)}</td></tr>)}</tbody></table>}
            {r.links.length ? (
              <table>
                <thead>
                  <tr>
                    <th>Original invoice</th>
                    <th>Bill date</th>
                    <th>Adjusted by this crop</th>
                    <th>Current status</th>
                  </tr>
                </thead>
                <tbody>
                  {r.links.map((a) => (
                    <tr key={a.id}>
                      <td>
                        {a.bill ? (
                          <button className="ag-crop-link" onClick={() => onBill(a.bill!)}>
                            {a.no} <ArrowUpRight size={12} />
                          </button>
                        ) : (
                          a.no
                        )}
                      </td>
                      <td>{a.bill ? date(a.bill.date) : "Not available"}</td>
                      <td>{money(a.amount)}</td>
                      <td>{a.bill ? text(a.bill.status) : "Review link"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <p>
                No sale bills adjusted by this voucher.{" "}
                {p.offset === 0 ? "Crop-only purchase." : "Non-invoice account adjustment."}
              </p>
            )}
            {!r.verified && <p>Original bill links are incomplete. Review before corrections.</p>}
          </td>
        </tr>
      )}
    </>
  );
}
