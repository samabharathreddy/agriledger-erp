import test from "node:test";
import assert from "node:assert/strict";
import {
  CROP_REGISTER_STATUSES,
  cropRegisterStatusCounts,
  cropRegisterStatusMatches,
} from "../src/features/agri/crop-register-status.ts";

test("crop register status badges tally with each filtered list and preserve reversed history", () => {
  const rows = [
    "Available",
    "Available",
    "Partial",
    "Paid",
    "Adjusted",
    "Reversed",
    "Reversed",
  ].map((status) => ({ status }));
  const counts = cropRegisterStatusCounts(rows);
  assert.deepEqual(counts, {
    All: 5,
    Available: 2,
    "Valuation pending": 0,
    Partial: 1,
    Adjusted: 1,
    Paid: 1,
    Reversed: 2,
  });
  for (const status of CROP_REGISTER_STATUSES)
    assert.equal(rows.filter((r) => cropRegisterStatusMatches(r, status)).length, counts[status]);
});
test("crop register status counts reflect the narrowed filter, including zero and reversed-only", () => {
  assert.deepEqual(cropRegisterStatusCounts([{ status: "Reversed" }]), {
    All: 0,
    Available: 0,
    "Valuation pending": 0,
    Partial: 0,
    Adjusted: 0,
    Paid: 0,
    Reversed: 1,
  });
  assert.deepEqual(cropRegisterStatusCounts([]), {
    All: 0,
    Available: 0,
    "Valuation pending": 0,
    Partial: 0,
    Adjusted: 0,
    Paid: 0,
    Reversed: 0,
  });
});
