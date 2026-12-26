import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
registerHooks({
  resolve(s, c, n) {
    try {
      return n(s, c);
    } catch (e) {
      if (s.startsWith(".") && e.code === "ERR_MODULE_NOT_FOUND") return n(s + ".ts", c);
      throw e;
    }
  },
});
const {
  blankCropLot,
  cropIntakePlan,
  cropIntakeProblem,
  cropIntakeBalance,
  cropIntakeCancelProblem,
  cropLinkedReceiptProblem,
  cropReceiptSnapshot,
  cropPayoutUpdateProblem,
  cropIntakeCashbook,
  cropIntakeStock,
  availableCropIntakes,
  INTAKES,
} = await import("../src/features/agri/crop-intake-model.ts");
const { applyEffects, reversePostedReceipt } = await import("../src/features/agri/store.ts");
const { receiptPostingProblem } = await import("../src/features/agri/farmer-ledger-model.ts");
const { dueOf, todayIso } = await import("../src/features/agri/format.ts");
const day = todayIso(),
  farmer = "QA Farmer";
const lot = (patch = {}) => ({
  ...blankCropLot(),
  variety: "BPT 5204",
  company: "Demo Mill",
  bagCount: "40",
  kgPerBag: "50",
  rate: "2200",
  ...patch,
});
const metadata = {
  slip: "QA-WB-100",
  warehouse: "Godown A",
  season: "Rabi",
  notes: "",
  deductionReason: "",
};
const deductions = { transport: 500, loading: 0, quality: 0, other: 0 };
const plan = (lots = [lot()], ded = deductions, meta = metadata) => cropIntakePlan(lots, ded, meta);
const base = () => ({
  customers: [
    { id: "farmer", name: farmer, firmId: "main", balance: 17600 },
    { id: "other", name: farmer, firmId: "other", balance: 8000 },
  ],
  receipts: [],
  settlements: [],
  "sales-invoices": [
    {
      id: "bill",
      no: "F-001",
      date: day,
      customer: farmer,
      firmId: "main",
      status: "Credit",
      paid: 0,
      lines: [{ product: "QA", qty: 1, rate: 12600, gst: 0 }],
    },
  ],
  [INTAKES]: [],
});
const voucher = (patch = {}) => ({
  id: "crop",
  no: "CP-0001",
  customerId: "farmer",
  customer: farmer,
  firmId: "main",
  date: day,
  status: "Active",
  cropIntake: plan().purchase,
  cropPayouts: [],
  ...patch,
});
const receipt = (s, v, amount, id = "r1") => ({
  id,
  no: "RC-" + id,
  date: day,
  customer: farmer,
  firmId: "main",
  amount,
  mode: "Crop settlement",
  cropIntakeId: v.id,
  reference: v.no + "/" + id,
  paddySettlement: cropReceiptSnapshot(v, amount, s.customers[0].balance),
  excessOnAccount: true,
});
test("40x50kg at 2200 per quintal less 500 transport = 43500; intake only leaves debt unchanged", () => {
  const s = base(),
    v = voucher();
  assert.equal(v.cropIntake.netKg, 2000);
  assert.equal(v.cropIntake.net, 43500);
  assert.equal(cropIntakeProblem(s, v), "");
  s[INTAKES].push(v);
  assert.deepEqual(cropIntakeBalance(s, v), { net: 43500, adjusted: 0, paid: 0, available: 43500 });
  assert.equal(s.customers[0].balance, 17600);
  assert.equal(cropIntakeStock(s, "main")[0].kg, 2000);
});
test("fractional kg conversion, weighbridge, multiple lots and bag rates remain precise", () => {
  const p = plan(
    [
      lot({ bagCount: "3", kgPerBag: "47.125" }),
      lot({
        crop: "Maize",
        weightMode: "Weighbridge",
        bagCount: "",
        grossKg: "150.5",
        tareKg: "50.5",
        rate: "10",
        unit: "kg",
      }),
      lot({ bagCount: "2", kgPerBag: "50", unit: "bag", rate: "100" }),
    ],
    { transport: 0, loading: 0, quality: 0, other: 0 },
  ).purchase;
  assert.equal(p.lots[0].gross, 3110.25);
  assert.equal(p.gross, 4310.25);
  assert.equal(p.netKg, 341.375);
});
test("zero, negative or fractional bags, invalid moisture, gross below tare, negative deductions and missing actual variety are blocked", () => {
  for (const patch of [
    { bagCount: "0" },
    { bagCount: "1.5" },
    { kgPerBag: "-2" },
    { moisture: "101" },
    { weightMode: "Weighbridge", grossKg: "50", tareKg: "51" },
    { variety: "" },
    { rate: "0" },
  ])
    assert.ok(plan([lot(patch)]).problem);
  assert.ok(plan([lot()], { ...deductions, transport: -1 }).problem);
  assert.ok(plan([lot()], { ...deductions, quality: 10 }).problem);
});
test("duplicate slips and tampered saved gross or cross-firm/historical/walk-in party rejected", () => {
  const s = base(),
    v = voucher();
  s[INTAKES].push(v);
  assert.match(cropIntakeProblem(s, voucher({ id: "other" })), /already/);
  assert.ok(cropIntakeProblem(base(), voucher({ firmId: "other" })));
  const wrong = voucher({ cropIntake: { ...v.cropIntake, net: 1 } });
  assert.ok(cropIntakeProblem(base(), wrong));
  const historical = base();
  historical.customers[0].sourceImport = true;
  assert.ok(cropIntakeProblem(historical, v));
});
test("partial crop settlement posts oldest bill, then remaining due, preserving exact available value and firm", () => {
  const s = base(),
    v = voucher();
  s[INTAKES].push(v);
  let r = receipt(s, v, 10000);
  assert.equal(receiptPostingProblem(s, r), "");
  let next = applyEffects({ ...s, receipts: [r] }, "receipts", r);
  assert.equal(next.customers[0].balance, 7600);
  assert.equal(next.customers[1].balance, 8000);
  assert.equal(dueOf(next["sales-invoices"][0]), 2600);
  assert.equal(cropIntakeBalance(next, v).available, 33500);
  r = receipt(next, v, 7600, "r2");
  assert.equal(receiptPostingProblem(next, r), "");
  next = applyEffects({ ...next, receipts: [r, ...next.receipts] }, "receipts", r);
  assert.equal(next.customers[0].balance, 0);
  assert.equal(dueOf(next["sales-invoices"][0]), 0);
  assert.equal(cropIntakeBalance(next, v).available, 25900);
  assert.equal(cropIntakeBalance(next, v).adjusted, 17600);
  assert.ok(receiptPostingProblem(next, receipt(next, v, 1, "r3")));
  assert.equal(cropIntakeCashbook(next).length, 0);
});
test("over-allocation, wrong firm, tampered snapshot and wrong date do not post", () => {
  const s = base(),
    v = voucher();
  s[INTAKES].push(v);
  const r = receipt(s, v, 17600);
  assert.ok(cropLinkedReceiptProblem(s, { ...r, amount: 43501 }));
  assert.ok(cropLinkedReceiptProblem(s, { ...r, firmId: "other" }));
  assert.ok(cropLinkedReceiptProblem(s, { ...r, date: "2020-01-01" }));
  assert.ok(
    cropLinkedReceiptProblem(s, { ...r, paddySettlement: { ...r.paddySettlement, offset: 1 } }),
  );
  assert.equal(availableCropIntakes(s, s.customers[1], "other").length, 0);
});
test("partial payout records cash out only, protects duplicate reference and prevents cancellation", () => {
  const s = base(),
    v = voucher();
  s[INTAKES].push(v);
  const p = { id: "po1", date: day, amount: 5000, mode: "UPI", reference: "UTR-QA" };
  const n = { ...v, cropPayouts: [p] };
  assert.equal(cropPayoutUpdateProblem(s, v, n), "");
  s[INTAKES] = [n];
  assert.equal(cropIntakeBalance(s, n).available, 38500);
  assert.equal(cropIntakeCashbook(s)[0].moneyOut, 5000);
  assert.equal(cropIntakeCashbook(s)[0].moneyIn, 0);
  assert.ok(cropPayoutUpdateProblem(s, n, { ...n, cropPayouts: [p, { ...p, id: "po2" }] }));
  assert.ok(cropIntakeCancelProblem(s, n));
});
test("reversing linked receipt restores debt and voucher available without deleting stock; cancellation can then remove stock", () => {
  const s = base(),
    v = voucher();
  s[INTAKES].push(v);
  const r = receipt(s, v, 10000);
  const after = applyEffects({ ...s, receipts: [r] }, "receipts", r);
  assert.ok(cropIntakeCancelProblem(after, v));
  const reversed = reversePostedReceipt(after, r.id);
  assert.equal(reversed.customers[0].balance, 17600);
  assert.equal(cropIntakeBalance(reversed, v).available, 43500);
  assert.equal(cropIntakeStock(reversed, "main")[0].kg, 2000);
  assert.equal(cropIntakeCancelProblem(reversed, v), "");
  reversed[INTAKES] = [{ ...v, status: "Reversed" }];
  assert.deepEqual(cropIntakeStock(reversed, "main"), []);
});

test("unallocated purchase can be corrected, linked or paid purchase cannot be edited", async () => {
  const { cropIntakeEditProblem } = await import("../src/features/agri/crop-intake-model.ts");
  const s = base(),
    v = voucher();
  s[INTAKES].push(v);
  const correction = { ...v, cropIntake: plan([lot({ bagCount: "41" })]).purchase };
  assert.equal(cropIntakeEditProblem(s, v, correction), "");
  assert.ok(cropIntakeEditProblem(s, v, { ...correction, customerId: "other" }));
  const r = receipt(s, v, 1000);
  const after = applyEffects({ ...s, receipts: [r] }, "receipts", r);
  assert.ok(cropIntakeEditProblem(after, v, correction));
});
test("clear farmer gets full available payout, and payout cannot exceed available", () => {
  const s = base();
  s.customers[0].balance = 0;
  s["sales-invoices"] = [];
  const v = voucher();
  s[INTAKES].push(v);
  assert.ok(cropLinkedReceiptProblem(s, receipt(s, v, 1)));
  const p = { id: "clear", date: day, amount: 43500, mode: "Cash", reference: "" };
  assert.equal(cropPayoutUpdateProblem(s, v, { ...v, cropPayouts: [p] }), "");
  assert.ok(cropPayoutUpdateProblem(s, v, { ...v, cropPayouts: [{ ...p, amount: 43501 }] }));
});
test("farmer dues are reserved before crop payout, preventing money from being paid out instead of offsetting debt", async () => {
  const { cropPayoutAvailable } = await import("../src/features/agri/crop-intake-model.ts");
  const s = base(),
    v = voucher();
  s[INTAKES].push(v);
  assert.equal(cropPayoutAvailable(s, v), 25900);
  const p = { id: "reserve", date: day, amount: 26000, mode: "Cash", reference: "" };
  assert.match(cropPayoutUpdateProblem(s, v, { ...v, cropPayouts: [p] }), /reserving farmer dues/);
  assert.equal(cropPayoutUpdateProblem(s, v, { ...v, cropPayouts: [{ ...p, amount: 25900 }] }), "");
});
test("legacy payout reference cannot be reused by a new voucher", () => {
  const s = base(),
    v = voucher();
  s.receipts.push({
    id: "legacy",
    firmId: "main",
    mode: "Paddy settlement",
    reference: "OTHER-SLIP",
    paddySettlement: { payoutStatus: "Paid", payoutMode: "UPI", payoutReference: "UTR-OLD" },
  });
  assert.equal(cropIntakeProblem(s, v), "");
  s[INTAKES].push(v);
  const p = { id: "newpayout", date: day, amount: 500, mode: "UPI", reference: "UTR-OLD" };
  assert.match(cropPayoutUpdateProblem(s, v, { ...v, cropPayouts: [p] }), /already recorded/);
});
