export const PRINT_DESIGNS = [
  "Design 1 - Classic","Design 2 - Modern","Design 3 - Compact","Design 4 - Ledger","Design 5 - Agri Green","Design 6 - Navy Premium",
  "Design 7 - Counter Slim","Design 8 - GST Statement","Design 9 - Field Ledger","Design 10 - Harvest Modern","Design 11 - Executive Slate","Design 12 - Blue Retail","Design 13 - Copper Trade","Design 14 - Minimal White","Design 15 - Forest Premium",
] as const;
export const PRINT_DESIGN_LABELS = ["Classic Bordered","Clean Minimal","Compact Grey","Ledger Ruled","Agri Green","Navy Premium","Counter Slim","GST Statement","Field Ledger","Harvest Modern","Executive Slate","Blue Retail","Copper Trade","Minimal White","Forest Premium"] as const;
export function invoiceDesignNumber(value:unknown):number {const n=Number(String(value??"").match(/Design\s*(\d+)/)?.[1]??1);return n>=1&&n<=PRINT_DESIGNS.length?n:1;}
