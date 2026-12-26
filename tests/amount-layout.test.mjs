import test from "node:test";
import assert from "node:assert/strict";
const {amountWidthUnits}=await import("../src/features/agri/amount-layout.ts");
test("Long Indian currency values use a smaller font without losing paise",()=>{
 const short="₹ 2,500",large="₹ 6,65,65,265.67";
 const shortUnits=amountWidthUnits(short),largeUnits=amountWidthUnits(large);
 assert.ok(largeUnits>shortUnits);assert.ok(largeUnits>9);assert.ok(largeUnits<12);
 assert.ok(140/largeUnits<140/shortUnits);
 assert.ok(amountWidthUnits("₹ -9,99,99,999.99")>largeUnits);
});
