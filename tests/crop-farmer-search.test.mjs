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
const { cropFarmerMatches } = await import("../src/features/agri/crop-farmer-search.ts");
const farmer = { id: "a", name: "Mahesh Kumar", village: "Dharmasagar", phone: "98765 43210" };
test("crop farmer search supports blank, name, village and cross-field words", () => {
  for (const q of ["", "  MAHESH ", "dharmasagar", "kumar dharmasagar"])
    assert.equal(cropFarmerMatches(farmer, q), true, q);
  assert.equal(cropFarmerMatches(farmer, "Ramesh"), false);
});
test("crop farmer search handles formatted and +91 mobile inputs", () => {
  for (const q of ["9876543210", "+91 98765 43210", "98765-43210", "43210"])
    assert.equal(cropFarmerMatches(farmer, q), true, q);
  assert.equal(cropFarmerMatches(farmer, "99999"), false);
});
test("crop farmer search tolerates missing contact details", () => {
  assert.equal(cropFarmerMatches({ id: "b", name: "Ramesh" }, "Ramesh"), true);
  assert.equal(cropFarmerMatches({ id: "b", name: "Ramesh" }, "12345"), false);
});
