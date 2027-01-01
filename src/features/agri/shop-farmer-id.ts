/** User-assigned shop identifier. It is not a government ID or an
 * accounting key. Preserve the exact characters, including leading zeros. */
export function shopFarmerIdProblem(value:unknown):string|null {
  if(value==null||value==="")return null;
  if(typeof value!=="string"||!/^[A-Za-z0-9][A-Za-z0-9_-]{0,31}$/.test(value))return "Use up to 32 letters, digits, hyphens or underscores for the shop ID.";
  // A 12-digit shop number may start with 0 or 1; never treat Aadhaar-like
  // numbers as custom IDs or allow disguising them with separators.
  if(/[2-9]\d{11}/.test(value.replace(/[-_]/g,"")))return "Use a shop-issued ID, e.g. 000000000123.";
  return null;
}
export function shopFarmerIdValue(value:unknown):string {
  return typeof value==="string"&&!shopFarmerIdProblem(value)?value:"";
}
