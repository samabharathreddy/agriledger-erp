export const PRINT_DESIGNS = [
  "Design 1 - Classic","Design 2 - Modern","Design 3 - Compact","Design 4 - Ledger","Design 5 - Agri Green","Design 6 - Navy Premium",
] as const;
export const PRINT_DESIGN_LABELS = ["Classic Bordered","Clean Minimal","Compact Grey","Ledger Ruled","Agri Green","Navy Premium"] as const;
export function invoiceDesignNumber(value:unknown):number {return Number(String(value??"").match(/Design\s*([1-6])/)?.[1]??1);}
