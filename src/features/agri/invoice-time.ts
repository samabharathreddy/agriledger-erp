import type { Row } from "./types";
/** Parse only explicitly recorded time, never infer a time from a date-only value. */
export function recordedBillTime(raw:unknown, dateValue:unknown = ""):string {
 const parse=(input:string)=>{const m=input.trim().match(/^(\d{1,2}):(\d{2})(?::\d{2}(?:\.\d+)?)?\s*(AM|PM)?$/i);if(!m)return "";let h=Number(m[1]),min=Number(m[2]);if(min>59||h>23||(m[3]&&(h<1||h>12)))return "";if(m[3])h=h%12+(m[3].toUpperCase()==="PM"?12:0);return String(h).padStart(2,"0")+":"+m[2];};
 const explicit=String(raw??"").trim(),src=String(dateValue??"").trim();
 const x=parse(explicit);if(x)return x;
 const excel=(v:number)=>{const minutes=Math.floor(v*1440+.000001);return String(Math.floor(minutes/60)).padStart(2,"0")+":"+String(minutes%60).padStart(2,"0");};
 if(/^0(?:\.\d+)?$/.test(explicit)||/^\.\d+$/.test(explicit))return excel(Number(explicit));
 const match=src.match(/(?:T|\s)(\d{1,2}:\d{2}(?::\d{2}(?:\.\d+)?)?\s*(?:AM|PM)?)$/i);if(match){const time=parse(match[1]);if(time)return time;}
 if(/^\d{5}\.\d+$/.test(src)){const n=Number(src),f=n-Math.floor(n);if(f>0)return excel(f);}
 return "";
}
export function invoiceDisplayTime(row:Row):string{
 const value=recordedBillTime(row.time,row.sourceDate);if(!value)return "Not recorded";
 const [h,m]=value.split(":");const hour=Number(h);return `${String(hour%12||12).padStart(2,"0")}:${m} ${hour>=12?"PM":"AM"}`;
}
