import {parseVyaparWorkbook} from "./vyapar-xlsx";
import type {ArchiveRole,ArchiveFile} from "./vyapar-archive-model";
self.onmessage=async(e:MessageEvent<{file:File;role:ArchiveRole}>)=>{
 try{
  const {file,role}=e.data;const data=await file.arrayBuffer();
  const sheets=await parseVyaparWorkbook(data,role);
  const digest=await crypto.subtle.digest("SHA-256",data);const hash=[...new Uint8Array(digest)].map(v=>v.toString(16).padStart(2,"0")).join("");
  const archive:ArchiveFile={role,filename:file.name,hash,size:file.size,loadedAt:new Date().toISOString(),sheets};
  self.postMessage({ok:true,archive});
 }catch(e){self.postMessage({ok:false,error:e instanceof Error?e.message:"Couldn't read this workbook."})}
};
