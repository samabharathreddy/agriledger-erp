import type {ArchiveFile,ArchiveRole} from "./vyapar-archive-model";
const DB="agriledger-vyapar-history-v1", STORE="source-workbooks";
function openDb():Promise<IDBDatabase>{
 return new Promise((resolve,reject)=>{const req=indexedDB.open(DB,1);req.onupgradeneeded=()=>req.result.createObjectStore(STORE,{keyPath:"role"});req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error??Error("Local archive unavailable."));req.onblocked=()=>reject(Error("Local archive is open in another browser window."));});
}
export async function hasArchive():Promise<boolean>{
 const db=await openDb();try{return await new Promise((resolve,reject)=>{const r=db.transaction(STORE,"readonly").objectStore(STORE).count();r.onsuccess=()=>resolve(r.result>0);r.onerror=()=>reject(r.error);});}finally{db.close();}
}
export async function readArchive():Promise<ArchiveFile[]>{
 const db=await openDb();try{return await new Promise((resolve,reject)=>{const tx=db.transaction(STORE,"readonly"),r=tx.objectStore(STORE).getAll();r.onsuccess=()=>resolve(r.result??[]);r.onerror=()=>reject(r.error);});}finally{db.close();}
}
export async function writeArchive(archive:ArchiveFile):Promise<void>{
 const db=await openDb();try{await new Promise<void>((resolve,reject)=>{const tx=db.transaction(STORE,"readwrite");tx.objectStore(STORE).put(archive);tx.oncomplete=()=>resolve();tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error??Error("Archive write cancelled."));});}finally{db.close();}
 if(typeof window!=="undefined")window.dispatchEvent(new Event("ag-vyapar-changed"));
}
export async function removeArchive(role:ArchiveRole):Promise<void>{
 const db=await openDb();try{await new Promise<void>((resolve,reject)=>{const tx=db.transaction(STORE,"readwrite");tx.objectStore(STORE).delete(role);tx.oncomplete=()=>resolve();tx.onerror=()=>reject(tx.error);});}finally{db.close();}
}
