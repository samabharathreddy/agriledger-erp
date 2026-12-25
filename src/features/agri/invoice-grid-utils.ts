import { dueOf, live, sum, text, totalsOf } from "./format";
import type { Row } from "./types";

export const isSplitPayment = (value: unknown) => /^split(?:\s|\(|$)/i.test(text(value));
export const matchesInvoiceMode = (row: Row, mode: string) => mode === "All" || (mode === "Credit" ? row.status !== "Cancelled" && dueOf(row) > 0 : mode === "Split" ? isSplitPayment(row.payMode) : row.payMode === mode);

/** Only selected, currently filtered bills are used; cancelled bills remain visible but never count toward totals. */
export function summarizeSelection(rows: Row[], checked: string[]) {
  const ids = new Set(checked);
  const bills = rows.filter(row => ids.has(row.id));
  const active = live(bills);
  return { bills, active, total: sum(active, row => totalsOf(row).total), balance: sum(active, dueOf) };
}
