import {text,num} from "./format";
import type {Row} from "./types";
export type SourceReceiptBalance={sourceFirm:string;previous:number;payable:number;after:number;interestAfter:number;creditAvailable:number};
const exact=(n:unknown):n is number=>typeof n==="number"&&Number.isFinite(n)&&n>=0;
export function sourceReceiptBalance(row:Row):SourceReceiptBalance|undefined{
 if(row.historicalTest!==true||!row.sourceReceiptBalance||typeof row.sourceReceiptBalance!=="object")return;
 const s=row.sourceReceiptBalance as SourceReceiptBalance;
 if(!text(s.sourceFirm)||text(s.sourceFirm)!==text(row.historicalSourceFirm)||![s.previous,s.payable,s.after,s.interestAfter,s.creditAvailable].every(exact)||num(s.interestAfter)>num(s.after)+.005)return;
 return s;
}
