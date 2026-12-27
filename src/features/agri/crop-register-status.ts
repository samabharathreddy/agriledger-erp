export const CROP_REGISTER_STATUSES = [
  "All",
  "Available",
  "Valuation pending",
  "Partial",
  "Adjusted",
  "Paid",
  "Reversed",
] as const;
export type CropRegisterStatus = (typeof CROP_REGISTER_STATUSES)[number];

/** "All" represents active purchases only; reversed vouchers are kept for audit. */
export function cropRegisterStatusMatches(row: { status: string }, status: CropRegisterStatus) {
  return status === "All" ? row.status !== "Reversed" : row.status === status;
}

/** Counts for the already search/crop/season/date-filtered set, before status is applied. */
export function cropRegisterStatusCounts(rows: readonly { status: string }[]) {
  const counts: Record<CropRegisterStatus, number> = {
    All: 0,
    Available: 0,
    "Valuation pending": 0,
    Partial: 0,
    Adjusted: 0,
    Paid: 0,
    Reversed: 0,
  };
  for (const row of rows) {
    if (row.status !== "Reversed") counts.All++;
    if (row.status !== "All" && CROP_REGISTER_STATUSES.includes(row.status as CropRegisterStatus)) {
      counts[row.status as CropRegisterStatus]++;
    }
  }
  return counts;
}
