import { text } from "./format";
export type CropWeightMode = "Bags" | "Weighbridge" | "Net weight";
export type CropDetailDraft = {
  variety: string;
  company: string;
  grade: string;
  lotNo: string;
  vehicle: string;
  moisture: string;
  weightMode: CropWeightMode;
  bagCount: string;
  kgPerBag: string;
  grossKg: string;
  tareKg: string;
  actualNetKg: string;
};
export type CropDetails = {
  variety: string;
  company: string;
  grade: string;
  lotNo: string;
  vehicle: string;
  moisture: number | null;
  weightMode: CropWeightMode;
  bagCount: number | null;
  kgPerBag: number | null;
  grossKg: number | null;
  tareKg: number | null;
  netKg: number;
};
export const blankCropDetails = (): CropDetailDraft => ({
  variety: "",
  company: "",
  grade: "",
  lotNo: "",
  vehicle: "",
  moisture: "",
  weightMode: "Bags",
  bagCount: "",
  kgPerBag: "",
  grossKg: "",
  tareKg: "",
  actualNetKg: "",
});
const dec = (v: number, d: number) =>
  Number.isFinite(v) && Math.abs(v * 10 ** d - Math.round(v * 10 ** d)) < 0.00001;
const kg3 = (v: number) => Math.round(v * 1000) / 1000;
const typed = (v: string) => v.trim() !== "";
/** Calculate physical net kg first, never round the converted quintals prematurely. */
export function cropNetWeight(input: CropDetailDraft): {
  netKg: number | null;
  bagCount: number | null;
  kgPerBag: number | null;
  grossKg: number | null;
  tareKg: number | null;
  problem: string;
} {
  const fail = (problem: string) => ({
    netKg: null,
    bagCount: null,
    kgPerBag: null,
    grossKg: null,
    tareKg: null,
    problem,
  });
  if (!["Bags", "Weighbridge", "Net weight"].includes(input.weightMode))
    return fail("Choose a weighing method.");
  const bags = typed(input.bagCount) ? Number(input.bagCount) : null;
  if (bags !== null && (!Number.isSafeInteger(bags) || bags <= 0 || bags > 1000000))
    return fail("Number of bags must be a positive whole number.");
  let kgPerBag: number | null = null,
    grossKg: number | null = null,
    tareKg: number | null = null,
    netKg: number;
  if (input.weightMode === "Bags") {
    if (bags === null) return fail("Enter the number of bags.");
    kgPerBag = Number(input.kgPerBag);
    if (!typed(input.kgPerBag) || !dec(kgPerBag, 3) || kgPerBag <= 0 || kgPerBag > 1000)
      return fail("Enter net kilograms per bag (up to 3 decimals).");
    netKg = kg3(bags * kgPerBag);
  } else if (input.weightMode === "Weighbridge") {
    grossKg = Number(input.grossKg);
    tareKg = Number(input.tareKg);
    if (
      !typed(input.grossKg) ||
      !typed(input.tareKg) ||
      !dec(grossKg, 3) ||
      !dec(tareKg, 3) ||
      grossKg <= 0 ||
      tareKg < 0 ||
      tareKg >= grossKg
    )
      return fail("Gross and tare weight must be valid; gross must exceed tare.");
    netKg = kg3(grossKg - tareKg);
  } else {
    netKg = Number(input.actualNetKg);
    if (!typed(input.actualNetKg) || !dec(netKg, 3) || netKg <= 0)
      return fail("Enter actual net weight in kg (up to 3 decimals).");
  }
  if (!Number.isFinite(netKg) || netKg <= 0 || netKg > 1000000)
    return fail("Net weight must be positive and within 1,000,000 kg per voucher.");
  return { netKg, bagCount: bags, kgPerBag, grossKg, tareKg, problem: "" };
}
export function cropQuantityForRate(netKg: number, unit: "kg" | "quintal") {
  return unit === "quintal" ? Math.round(netKg * 1000) / 100000 : kg3(netKg);
}
export function normalizeCropDetails(input: CropDetailDraft): {
  details: CropDetails | null;
  problem: string;
} {
  const w = cropNetWeight(input),
    fail = (problem: string) => ({ details: null, problem });
  const fields = ["variety", "company", "grade", "lotNo", "vehicle"] as const;
  if (!text(input.variety).trim()) return fail("Enter the actual crop variety.");
  if (fields.some((k) => text(input[k]).trim().length > 120))
    return fail("Crop details must be 120 characters or less.");
  const moisture = typed(input.moisture) ? Number(input.moisture) : null;
  if (moisture !== null && (!dec(moisture, 2) || moisture < 0 || moisture > 100))
    return fail("Moisture must be between 0 and 100%.");
  if (w.problem || w.netKg === null) return fail(w.problem || "Enter crop weight.");
  const details: CropDetails = {
    variety: text(input.variety).trim(),
    company: text(input.company).trim(),
    grade: text(input.grade).trim(),
    lotNo: text(input.lotNo).trim(),
    vehicle: text(input.vehicle).trim(),
    moisture,
    weightMode: input.weightMode,
    bagCount: w.bagCount,
    kgPerBag: w.kgPerBag,
    grossKg: w.grossKg,
    tareKg: w.tareKg,
    netKg: w.netKg,
  };
  return { details, problem: "" };
}
export function cropDetailsToDraft(d: CropDetails): CropDetailDraft {
  const v = (x: number | null) => (x == null ? "" : String(x));
  return {
    variety: text(d.variety),
    company: text(d.company),
    grade: text(d.grade),
    lotNo: text(d.lotNo),
    vehicle: text(d.vehicle),
    moisture: v(d.moisture),
    weightMode: d.weightMode,
    bagCount: v(d.bagCount),
    kgPerBag: v(d.kgPerBag),
    grossKg: v(d.grossKg),
    tareKg: v(d.tareKg),
    actualNetKg: d.weightMode === "Net weight" ? v(d.netKg) : "",
  };
}
export function cropDetailRows(d: CropDetails | undefined): [string, string][] {
  if (!d) return [];
  return [
    ["Variety", d.variety],
    ["Company / mill", d.company || "Not recorded"],
    ...(d.grade ? [["Grade", d.grade] as [string, string]] : []),
    ...(d.lotNo ? [["Lot / batch", d.lotNo] as [string, string]] : []),
    ...(d.vehicle ? [["Vehicle", d.vehicle] as [string, string]] : []),
    ...(d.moisture !== null ? [["Moisture", d.moisture + "%"] as [string, string]] : []),
    ["Weighment method", d.weightMode],
    ...(d.bagCount !== null ? [["Number of bags", String(d.bagCount)] as [string, string]] : []),
    ...(d.kgPerBag !== null ? [["Net kg per bag", String(d.kgPerBag)] as [string, string]] : []),
    ...(d.grossKg !== null
      ? ([
          ["Gross kg", String(d.grossKg)],
          ["Tare kg", String(d.tareKg)],
        ] as [string, string][])
      : []),
    ["Net weight", d.netKg.toLocaleString("en-IN", { maximumFractionDigits: 3 }) + " kg"],
  ];
}
