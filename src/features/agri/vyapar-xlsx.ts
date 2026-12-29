import { classifySheet,type ArchiveRole,type ArchiveRow,type ArchiveSheet } from "./vyapar-archive-model";
const utf8=new TextDecoder();
const maxBytes=100*1024*1024;
export const decodeXml=(s:string)=>s.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi,(_,v:string)=>{
 if(v.startsWith("#")){const n=v.startsWith("#x")?parseInt(v.slice(2),16):parseInt(v.slice(1),10);return n<=0x10ffff?String.fromCodePoint(n):"�";}
 return ({amp:"&",lt:"<",gt:">",quot:'"',apos:"'"} as Record<string,string>)[v]??"";
});
const attr=(s:string,key:string)=>{const m=s.match(new RegExp(`(?:^|\\s)${key}="([^"]*)"`));return m?decodeXml(m[1]):"";};
const MAX_COLUMNS=256;
export function readWorksheet(xml:string,shared:string[]=[]):ArchiveRow[]{
 const records:ArchiveRow[]=[];
 for(const m of xml.matchAll(/<row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/row>)/g)){
  const row=Number(attr(m[1],"r"))||records.length+1,cells:string[]=[];
  for(const c of (m[2]??"").matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)){
   const ref=attr(c[1],"r"),letters=ref.match(/^[A-Z]+/)?.[0];let index=cells.length;
   if(letters)index=[...letters].reduce((a,b)=>a*26+b.charCodeAt(0)-64,0)-1;
   if(index<0||index>=MAX_COLUMNS)throw Error("Unexpected worksheet width.");
   const type=attr(c[1],"t"),body=c[2]??"";
   const raw=decodeXml(body.match(/<v(?:\s[^>]*)?>([\s\S]*?)<\/v>/)?.[1]??"");
   const value=type==="s"?shared[Number(raw)]??"":type==="inlineStr"?[...body.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map(t=>decodeXml(t[1])).join(""):raw;
   while(cells.length<=index)cells.push("");cells[index]=value;
  }
  records.push({row,cells});
  if(records.length>150000)throw Error("Workbook exceeds the supported row limit.");
 }
 return records;
}
type ZipEntry={name:string;compressed:number;size:number;offset:number;method:number};
export class LocalZip{
 private view:DataView;private entries=new Map<string,ZipEntry>();
 private data:ArrayBuffer;
 constructor(data:ArrayBuffer){this.data=data;
  if(data.byteLength>maxBytes)throw Error("Workbook exceeds 100 MB.");
  this.view=new DataView(data);const d=this.view;let end=-1;
  for(let i=d.byteLength-22;i>=Math.max(0,d.byteLength-65557);i--){if(d.getUint32(i,true)===0x06054b50){end=i;break;}}
  if(end<0)throw Error("Not a valid XLSX workbook.");
  const count=d.getUint16(end+10,true);let p=d.getUint32(end+16,true);
  if(count>10000)throw Error("Too many ZIP entries.");
  for(let j=0;j<count;j++){
   if(p+46>d.byteLength||d.getUint32(p,true)!==0x02014b50)throw Error("Invalid workbook ZIP directory.");
   const flags=d.getUint16(p+8,true),method=d.getUint16(p+10,true),compressed=d.getUint32(p+20,true),size=d.getUint32(p+24,true);
   const nl=d.getUint16(p+28,true),el=d.getUint16(p+30,true),cl=d.getUint16(p+32,true),offset=d.getUint32(p+42,true);
   if(p+46+nl>d.byteLength||flags&1||size>maxBytes)throw Error("Unsupported encrypted or oversized workbook.");
   const name=utf8.decode(new Uint8Array(data,p+46,nl));this.entries.set(name,{name,method,compressed,size,offset});p+=46+nl+el+cl;
  }
 }
 has(name:string){return this.entries.has(name)}
 async text(name:string){
  const e=this.entries.get(name);if(!e)throw Error("Workbook is missing "+name);
  const d=this.view,p=e.offset;
  if(p+30>d.byteLength||d.getUint32(p,true)!==0x04034b50)throw Error("Invalid workbook file header.");
  const start=p+30+d.getUint16(p+26,true)+d.getUint16(p+28,true);
  if(start+e.compressed>d.byteLength)throw Error("Truncated workbook.");
  const bytes=new Uint8Array(this.data,start,e.compressed);
  if(e.method===0){if(bytes.length!==e.size)throw Error("Workbook entry size mismatch.");return utf8.decode(bytes)}
  if(e.method!==8)throw Error("Unsupported ZIP compression method.");
  const stream=new Blob([bytes.slice()]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
  const reader=stream.getReader(),chunks:Uint8Array[]=[];let n=0;
  try{while(true){const next=await reader.read();if(next.done)break;n+=next.value.byteLength;if(n>e.size||n>maxBytes)throw Error("Workbook decompression size mismatch.");chunks.push(next.value)}}finally{await reader.cancel().catch(()=>{});reader.releaseLock()}
  if(n!==e.size)throw Error("Incomplete workbook entry.");
  const out=new Uint8Array(n);let i=0;for(const chunk of chunks){out.set(chunk,i);i+=chunk.length;}return utf8.decode(out);
 }
}
export async function parseVyaparWorkbook(data:ArrayBuffer,role:ArchiveRole):Promise<ArchiveSheet[]>{
 const z=new LocalZip(data),wb=await z.text("xl/workbook.xml");
 const names=[...wb.matchAll(/<sheet\b([^>]+?)\/?\s*>/g)].map(m=>attr(m[1],"name"));
 let shared:string[]=[];
 if(z.has("xl/sharedStrings.xml")){const xml=await z.text("xl/sharedStrings.xml");shared=[...xml.matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>/g)].map(m=>[...m[1].matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map(t=>decodeXml(t[1])).join(""));}
 const required=role==="stock-summary"?["Stock Summary Report"]:role==="stock-batches"?["Item Batch Report"]:role==="parties"?["Party Report"]:role==="transactions"?names.slice(0,1):["Sale Report","Item Details"];
 if(required.length===0||required.some(x=>!names.includes(x)))throw Error("This workbook does not match the selected source type.");
 return Promise.all(required.map(async name=>classifySheet(role,name,readWorksheet(await z.text(`xl/worksheets/sheet${names.indexOf(name)+1}.xml`),shared))));
}
