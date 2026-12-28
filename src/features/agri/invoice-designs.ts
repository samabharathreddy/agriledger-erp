export const PRINT_DESIGNS = [
  "Design 1 - Classic","Design 2 - Modern","Design 3 - Compact","Design 4 - Ledger","Design 5 - Agri Green",
] as const;
export const PRINT_DESIGN_LABELS = ["Classic Bordered","Business Letterhead","Compact Voucher","Ledger Register","Farmer & Invoice Cards"] as const;
export function invoiceDesignNumber(value:unknown):number {const n=Number(String(value??"").match(/Design\s*(\d+)/)?.[1]??1);return n>=1&&n<=PRINT_DESIGNS.length?n:1;}
