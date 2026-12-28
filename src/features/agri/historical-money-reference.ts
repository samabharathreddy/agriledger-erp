import { num,text } from "./format";
import type { Row,Store } from "./types";
const key=(v:unknown)=>text(v).trim().toUpperCase().replace(/\s+/g,"");
const firm=(r:Record<string,unknown>)=>text(r.firmId)||"main";
const active=(r:Record<string,unknown>)=>!["Cancelled","Reversed","Draft"].includes(text(r.status));
const digital=(m:unknown)=>["UPI","Bank transfer","Card","Cheque","UPI refund","Bank refund"].includes(text(m));
/** A known reference denotes one real money movement, not one screen or mode.
 * The imported source archive is never inferred or mutated; only live test
 * postings are checked. Missing references and genuine cash remain allowed. */
export function historicalDigitalReferenceTaken(s:Store,firmId:string,mode:unknown,reference:unknown,excludeId?:string){
 const ref=key(reference);if(!ref||!digital(mode))return false;
 const check=(r:Record<string,unknown>,refField="reference",modeField="mode")=>text(r.id)!==excludeId&&active(r)&&digital(r[modeField])&&key(r[refField])===ref;
 if((s.receipts??[]).some(r=>firm(r)===firmId&&r.historicalTest===true&&r.sourceImport!==true&&check(r)))return true;
 if((s["cash-advances"]??[]).some(r=>firm(r)===firmId&&r.historicalTest===true&&r.sourceImport!==true&&check(r)))return true;
 if((s["sales-returns"]??[]).some(r=>firm(r)===firmId&&r.historicalReturn===true&&num(r.refundAmount)>0&&check(r,"refundReference","refundMode")))return true;
 if((s["sales-invoices"]??[]).some(r=>firm(r)===firmId&&r.status==="Cancelled"&&r.historicalCancellation&&typeof r.historicalCancellation==="object"&&num((r.historicalCancellation as Row).refundAmount)>0&&check(r.historicalCancellation as Row,"refundReference","mode")))return true;
 if((s["crop-intakes"]??[]).some(r=>firm(r)===firmId&&active(r)&&r.historicalTest===true&&Array.isArray(r.cropPayouts)&&(r.cropPayouts as Row[]).some(p=>check(p))))return true;
 if((s["crop-shipments"]??[]).some(r=>firm(r)===firmId&&active(r)&&r.historicalTest===true&&r.cropShipment&&typeof r.cropShipment==="object"&&Array.isArray((r.cropShipment as Row).receipts)&&((r.cropShipment as Row).receipts as Row[]).some(p=>check(p))))return true;
 return false;
}
