import {aadhaarChecksumOk} from "./aadhaar-format";
import {aadhaarLastFour} from "./private-media";
/** Only the optional masked reference belongs in persisted profile records. */
export function aadhaarReferenceProblem(value:unknown):string|null{
 return value==null||value===""||aadhaarLastFour(value)?null:"Enter only the last four digits of Aadhaar.";
}
export function aadhaarEntryReference(value:string,previous:string):string|null{
 const digits=value.replace(/[ -]/g,"");
 if(!digits)return aadhaarLastFour(previous);
 if(aadhaarLastFour(digits))return digits;
 if(aadhaarChecksumOk(digits))return digits.slice(-4);
 return null;
}
