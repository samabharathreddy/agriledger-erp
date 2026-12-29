/** Local-only historical import. Every row remains a source record, not a posted sale. */
export type ArchiveRole="parties"|"sri-sales"|"odcms-sales"|"transactions"|"stock-summary"|"stock-batches";
export type ArchiveRow={row:number;cells:string[]};
export type ArchiveSheet={name:string;headers:string[];rows:ArchiveRow[];footer:ArchiveRow[]};
export type ArchiveFile={role:ArchiveRole;filename:string;hash:string;size:number;loadedAt:string;sheets:ArchiveSheet[]};
export const ARCHIVE_LABELS:Record<ArchiveRole,string>={parties:"Party master (all parties)","sri-sales":"Sri Venkateswara sales","odcms-sales":"ODCMS sales",transactions:"All transactions (reconciliation)","stock-summary":"Shared Stock Summary","stock-batches":"Shared Item Batch Report"};
export const archiveRoles=Object.keys(ARCHIVE_LABELS) as ArchiveRole[];
export const canonicalHeader=(s:string)=>s.toLowerCase().replace(/[^a-z0-9]/g,"");
export function column(sheet:ArchiveSheet,label:string){return sheet.headers.findIndex(h=>canonicalHeader(h)===canonicalHeader(label));}
export function value(sheet:ArchiveSheet,row:ArchiveRow,label:string){const i=column(sheet,label);return i<0?"":row.cells[i]??""}
export function paise(value:string):number{
 const s=String(value??"").trim().replace(/[₹,\s]/g,"");
 if(!s||s==="-"||s==="—")return 0;
 const normalized=s.startsWith("(")&&s.endsWith(")")?"-"+s.slice(1,-1):s;
 const n=Number(normalized);return Number.isFinite(n)?Math.round(n*100):0;
}
export const rupees=(n:number)=>n/100;
export const normalizeParty=(s:string)=>s.trim().toLocaleLowerCase("en-IN").replace(/\s+/g," ");
export function saleSummary(sheet:ArchiveSheet){
 const seen=new Set<string>();let invoice=0,amount=0,received=0,balance=0,cancelled=0,blank=0,duplicates=0;
 for(const r of sheet.rows){
  const no=value(sheet,r,"Invoice No").trim(),key=no.toLowerCase();
  if(no){if(seen.has(key))duplicates++;seen.add(key);}else blank++;
  invoice++;amount+=paise(value(sheet,r,"Total Amount"));received+=paise(value(sheet,r,"Received/Paid Amount"));balance+=paise(value(sheet,r,"Balance Due"));
  if(/cancel/i.test(value(sheet,r,"Transaction Type")+" "+value(sheet,r,"Payment Status")))cancelled++;
 }
 const footer=sheet.footer.find(r=>r.cells.some(x=>/^(grand\s+)?total:?$/i.test(x.trim())))??sheet.footer.at(-1);
 const declared=footer?value(sheet,footer,"Total Amount"):"";
 return {invoice,amount,received,balance,cancelled,blank,duplicates,declared:declared?paise(declared):null};
}
export function partySummary(sheet:ArchiveSheet){
 let receivable=0,payable=0,missingPhone=0;const names=new Set<string>();
 for(const r of sheet.rows){receivable+=paise(value(sheet,r,"Receivable Balance"));payable+=paise(value(sheet,r,"Payable Balance"));if(value(sheet,r,"Phone No.").replace(/\D/g,"").length<10)missingPhone++;names.add(normalizeParty(value(sheet,r,"Name")));}
 return {count:sheet.rows.length,receivable,payable,missingPhone,duplicateNames:sheet.rows.length-names.size};
}
export function archiveSearch(sheet:ArchiveSheet,query:string){const q=query.trim().toLowerCase();return q?sheet.rows.filter(r=>r.cells.some(v=>v.toLowerCase().includes(q))):sheet.rows;}
export function archiveSheetKey(role:ArchiveRole,name:string){return role+"::"+name}
/** Required columns and worksheet titles deliberately identify the exact Vyapar exports. */
export function expectedHeaders(role:ArchiveRole,name:string):string[]{
 if(role==="stock-summary"&&name==="Stock Summary Report")return ["Item Name","Sale Price","Purchase Price","Stock Quantity","Available Quantity for Sale","Reserved Quantity","Stock Value"];
 if(role==="stock-batches"&&name==="Item Batch Report")return ["Item Name","Batch No.","Lot No.","Mfg. Date","Exp. Date","COMPANY","Current Quantity"];
 if(role==="parties"&&name==="Party Report")return ["Name","Phone No.","Receivable Balance","Payable Balance"];
 if((role==="sri-sales"||role==="odcms-sales")&&name==="Sale Report")return ["Date","Invoice No","Party Name","Transaction Type","Total Amount","Received/Paid Amount","Balance Due"];
 if((role==="sri-sales"||role==="odcms-sales")&&name==="Item Details")return ["Date","Invoice No./Txn No.","Party Name","Item Name","Quantity","Amount"];
 if(role==="transactions")return ["Date","Reference No","Party Name","Type","Total","Received","Balance"];
 return [];
}
export function classifySheet(role:ArchiveRole,name:string,raw:ArchiveRow[]):ArchiveSheet{
 const required=expectedHeaders(role,name);
 if(!required.length)throw Error("Unexpected worksheet: "+name);
 const headerIndex=raw.findIndex(r=>required.every(h=>r.cells.some(c=>canonicalHeader(c)===canonicalHeader(h))));
 if(headerIndex<0)throw Error("Required source columns are missing in "+name);
 const sheet:ArchiveSheet={name,headers:raw[headerIndex].cells,rows:[],footer:[]};
 for(const r of raw.slice(headerIndex+1)){
  if(!r.cells.some(s=>s.trim()))continue;
  const data=role==="stock-summary"||role==="stock-batches"?!!value(sheet,r,"Item Name").trim()&&!/^(grand\s+)?total:?$/i.test(value(sheet,r,"Item Name").trim()):role==="parties"?!!value(sheet,r,"Name").trim()&&!/^(grand\s+)?total:?$/i.test(value(sheet,r,"Name").trim()):!!value(sheet,r,"Date").trim()&& !/^(grand\s+)?total:?$/i.test(value(sheet,r,"Date").trim());
  (data?sheet.rows:sheet.footer).push(r);
 }
 return sheet;
}

export type HistoryView="overview"|"parties"|"sales"|"items"|"transactions";
export const historyModuleView=(id:string):HistoryView|undefined=>({dashboard:"overview",customers:"parties","sales-invoices":"sales",reports:"transactions",dues:"parties",cashbook:"transactions"} as Record<string,HistoryView>)[id];
/** An invoice number alone is not a globally unique identifier. Only link items
 * inside the same source workbook with exact number + normalized party, and
 * never attribute items to a missing or ambiguous invoice number. */
export function linkedSourceItems(source:ArchiveFile,sale:ArchiveRow):{sheet:ArchiveSheet;rows:ArchiveRow[]}|null{
 const s=source.sheets.find(x=>x.name==="Sale Report"),i=source.sheets.find(x=>x.name==="Item Details");if(!s||!i)return null;
 const no=value(s,sale,"Invoice No").trim(),party=normalizeParty(value(s,sale,"Party Name"));if(!no||!party)return null;
 const matches=(sheet:ArchiveSheet,row:ArchiveRow,col:string)=>value(sheet,row,col).trim()===no&&normalizeParty(value(sheet,row,"Party Name"))===party;
 if(s.rows.filter(r=>matches(s,r,"Invoice No")).length!==1)return null;
 return {sheet:i,rows:i.rows.filter(r=>matches(i,r,"Invoice No./Txn No."))};
}
export function partySourceSales(sources:ArchiveFile[],name:string){
 const n=normalizeParty(name);if(!n)return [];
 return sources.filter(f=>f.role==="sri-sales"||f.role==="odcms-sales").flatMap(source=>{const sheet=source.sheets.find(s=>s.name==="Sale Report");return sheet?sheet.rows.filter(r=>normalizeParty(value(sheet,r,"Party Name"))===n).map(row=>({source,sheet,row})):[]});
}
