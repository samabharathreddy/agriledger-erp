import type { PrintDoc } from "./print";
import type { Row, Store } from "./types";
import {
  cropIntakeOf,
  cropIntakeBalance,
  linkedCropReceipts,
  cropPayouts,
} from "./crop-intake-model";
import { cropDetailRows } from "./crop-weighment";
import { money, text, date } from "./format";
export function cropIntakePrint(r: Row, s: Store): PrintDoc {
  const p = cropIntakeOf(r)!,
    b = cropIntakeBalance(s, r);
  return {
    title: "Crop purchase voucher" + (r.status === "Reversed" ? " (REVERSED)" : ""),
    number: text(r.no),
    date: text(r.date),
    partyLabel: "Farmer",
    partyName: text(r.customer),
    voucher: {
      sentence: "Physical crop intake — not a sale invoice or a cash receipt.",
      amount: p.net,
      rows: [
        ["Weighment slip", p.slip],
        ["Warehouse", p.warehouse],
        ["Season", p.season],
        ...(p.reference ? [["Reference", p.reference] as [string, string]] : []),
        ...p.lots.flatMap(
          (l, i) =>
            [
              ["Lot " + (i + 1), l.crop],
              ...cropDetailRows(l.details),
              ["Rate", money(l.rate) + " / " + l.unit],
              ["Gross lot value", money(l.gross)],
            ] as [string, string][],
        ),
        ["Gross", money(p.gross)],
        ...Object.entries(p.deductions).map(
          ([k, v]) => [k + " deduction", money(v)] as [string, string],
        ),
        ["Deduction reason", p.deductionReason],
        ["Net purchase value", money(p.net)],
        ["Crop debt adjusted (non-cash)", money(b.adjusted)],
        ["Actual paid to farmer", money(b.paid)],
        ["Purchase voucher balance remaining", money(b.available)],
        ...linkedCropReceipts(s, r).map(
          (v) =>
            ["Settlement " + text(v.no) + " · " + date(v.date), money(v.amount)] as [
              string,
              string,
            ],
        ),
        ...cropPayouts(r).map(
          (v, i) =>
            [
              "Payout " +
                text(r.no) +
                "/P" +
                String(i + 1).padStart(2, "0") +
                " · " +
                date(v.date) +
                " · " +
                v.mode +
                (v.reference ? " · " + v.reference : ""),
              money(v.amount),
            ] as [string, string],
        ),
      ],
    },
    note: p.notes,
    receiver: "Farmer's signature",
  };
}
