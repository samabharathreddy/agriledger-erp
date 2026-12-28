import {dueOf,originalLinesOf,money,num,text,totalsOf} from "./format";
import {hasInvoiceReturn} from "./invoice-return-status";
import {returnFirmKey} from "./return-plan";
import type {Line,Row,Store} from "./types";
export const HIST_ITEM_FIELDS=["batch","lot","mfg","expiry","company","description"] as const;
export type HistoricalItemField=typeof HIST_ITEM_FIELDS[number];
export type HistoricalBillEditRequest={id:string;invoiceId:string;firmId:string;version:number;sourceImported?:boolean;reason:string;biller:string;time:string;notes:string;items:Record<HistoricalItemField,string>[]};
const labels:Record<HistoricalItemField,string>={batch:"Batch",lot:"Lot",mfg:"Manufacture",expiry:"Expiry",company:"Company",description:"Description"};
const iso=(v:string)=>!v||(/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v);
export const historicalDetailsVersion=(row:Row)=>Math.max(0,num(row.historicalDetailsVersion));
export function historicalEditInput(row:Row,id:string):HistoricalBillEditRequest{
 return {id,invoiceId:row.id,firmId:returnFirmKey(row),version:historicalDetailsVersion(row),sourceImported:row.sourceImport===true,reason:"",biller:text(row.biller),time:text(row.time),notes:text(row.notes),items:originalLinesOf(row).map(line=>Object.fromEntries(HIST_ITEM_FIELDS.map(k=>[k,text(line[k])])) as Record<HistoricalItemField,string>)};
}
export function historicalEditPlan(store:Store,request:HistoricalBillEditRequest){
 if(!request||typeof request.id!=="string"||!request.id.trim()||typeof request.reason!=="string"||!request.reason.trim()||request.reason.length>240)return {problem:"A correction reason is required (up to 240 characters)."};
 const matches=(store["sales-invoices"]??[]).filter(row=>row.id===request.invoiceId&&returnFirmKey(row)===request.firmId&&(row.sourceImport===true)===(request.sourceImported!==false));
 const row=matches[0];
 if(matches.length!==1||!row||row.status==="Cancelled")return {problem:"Select an active bill in the correct firm."};
 if(historicalDetailsVersion(row)!==request.version||row.historicalLastEditId===request.id)return {problem:"This bill has changed. Reopen the editor for the latest details."};
 if(typeof request.biller!=="string"||typeof request.time!=="string"||typeof request.notes!=="string"||request.biller.length>100||request.notes.length>200||request.time!==text(row.time)&&request.time&&!/^([01]\d|2[0-3]):[0-5]\d$/.test(request.time))return {problem:"Enter valid sales person, time and notes."};
 const lines=originalLinesOf(row);if(!Array.isArray(request.items)||request.items.length!==lines.length)return {problem:"The original item list is locked."};
 const changes:string[]=[];
 const changed=(name:string,before:unknown,after:string)=>{if(text(before)!==after)changes.push(name+": "+(text(before)||"—")+" → "+(after||"—"));};
 const updated:Row={...row,biller:request.biller.trim(),time:request.time,notes:request.notes.trim()};
 for(const [key,label] of [["biller","Sales person"],["time","Bill time"],["notes","Notes"]] as const)changed(label,row[key],text(updated[key]));
 const locked=row.sourceImport!==true||hasInvoiceReturn(row,store);
 const nextLines:Line[]=[];
 for(let i=0;i<lines.length;i++){
  const given=request.items[i],original=lines[i],next={...original};
  if(!given||HIST_ITEM_FIELDS.some(k=>typeof given[k]!=="string"||given[k].length>150))return {problem:"Enter valid item details."};
  if((given.mfg!==text(original.mfg)&&!iso(given.mfg))||(given.expiry!==text(original.expiry)&&!iso(given.expiry))||(iso(given.mfg)&&iso(given.expiry)&&given.mfg&&given.expiry&&given.mfg>given.expiry))return {problem:"Check manufacture and expiry dates."};
  for(const key of HIST_ITEM_FIELDS){
    const value=given[key]===text(original[key])?given[key]:given[key].trim();
    if(locked&&key!=="description"&&value!==text(original[key]))return {problem:"Posted bill item identity is locked. Remarks can still be updated."};
    if(value!==text(original[key])){changed(`${original.product} · ${labels[key]}`,original[key],value);next[key]=value;}
  }
  nextLines.push(next);
 }
 if(!changes.length)return {problem:"No bill details changed."};
 updated.lines=nextLines;
 updated.historicalDetailsVersion=request.version+1;updated.historicalLastEditId=request.id;
 const snapshotKey=row.sourceImport===true?"originalImportedDetails":"originalBillDetails";updated[snapshotKey]=row[snapshotKey]??{biller:row.biller,time:row.time,notes:row.notes,items:lines.map(l=>Object.fromEntries(HIST_ITEM_FIELDS.map(k=>[k,l[k]])))};
 // Revalidate money, invoice identity and every line quantity/rate/tax.
 if(totalsOf(updated).total!==totalsOf(row).total||dueOf(updated)!==dueOf(row)||updated.paid!==row.paid||updated.sourceDue!==row.sourceDue||updated.sourceTotal!==row.sourceTotal||nextLines.some((l,i)=>l.qty!==lines[i].qty||l.rate!==lines[i].rate||l.gst!==lines[i].gst||l.sourceAmount!==lines[i].sourceAmount||l.sourceTax!==lines[i].sourceTax))return {problem:"Financial fields cannot be edited."};
 return {row,updated,changes,problem:""};
}
export function applyHistoricalBillEdit(store:Store,request:HistoricalBillEditRequest,by:string,at:string):Store{
 const plan=historicalEditPlan(store,request);if(!plan.updated||!plan.row)return store;
 const updated={...plan.updated,history:[...(Array.isArray(plan.row.history)?plan.row.history:[]),{at,by,what:plan.row.sourceImport===true?"Imported bill details edited":"Posted bill details edited",details:[...plan.changes!,`Reason: ${request.reason.trim()}`,`Financial values unchanged — bill ${money(totalsOf(plan.row).total)}, paid ${money(plan.row.paid)}, due ${money(dueOf(plan.row))}`]}]};
 return {...store,"sales-invoices":(store["sales-invoices"]??[]).map(row=>row===plan.row?updated:row)};
}
