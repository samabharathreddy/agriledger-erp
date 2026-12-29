export const PRINT_DESIGNS = [
  "Design 1 - Classic","Design 2 - Modern","Design 3 - Compact","Design 4 - Ledger","Design 5 - Agri Green",
] as const;
export const PRINT_DESIGN_LABELS = ["Classic Bordered","Business Letterhead","Compact Voucher","Ledger Register","Farmer & Invoice Cards"] as const;
export function invoiceDesignNumber(value:unknown):number {const n=Number(String(value??"").match(/Design\s*(\d+)/)?.[1]??1);return n>=1&&n<=PRINT_DESIGNS.length?n:1;}

/** One design catalog for every printable document; its data stays document-specific. */
export const PRINT_LAYOUT_IDS=["classic-bordered","business-letterhead","compact-voucher","ledger-register","farmer-invoice-cards"] as const;
export const PRINT_DESIGN_DESCRIPTIONS=["Bordered masthead and ruled item table","Centered letterhead with document information below","Document number first, compact business details","Full-width document heading and ruled register","Separate business and document cards"] as const;
export function printLayoutId(value:unknown){return PRINT_LAYOUT_IDS[invoiceDesignNumber(value)-1];}
