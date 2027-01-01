import type { Store } from "./types";
import {changedStoreModules} from "./bulk-performance";
const DB="agriledger-bulk-test-v1",TABLE="working-copies";
export const BULK_WORKSPACE_POINTER="agri-bulk-workspace-key-v1";
const partsKey=(key:string)=>key+"::modules";
const moduleKey=(key:string,module:string)=>key+"::module:"+module;
const open=()=>new Promise<IDBDatabase>((resolve,reject)=>{const r=indexedDB.open(DB,1);r.onupgradeneeded=()=>r.result.createObjectStore(TABLE);r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);r.onblocked=()=>reject(Error("Bulk test workspace unavailable."))});
const request=<T>(r:IDBRequest<T>)=>new Promise<T>((resolve,reject)=>{r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)});
export async function readBulkStore(key:string):Promise<Store|undefined>{
 const db=await open();try{const tx=db.transaction(TABLE,"readonly"),os=tx.objectStore(TABLE);
 const [base,parts]=await Promise.all([request<Store|undefined>(os.get(key)),request<string[]|undefined>(os.get(partsKey(key)))]);
 if(!base)return undefined;
 const modules=parts??[];const overrides=await Promise.all(modules.map(async m=>[m,await request(os.get(moduleKey(key,m)))] as const));
 return Object.assign(base,Object.fromEntries(overrides));
 }finally{db.close()}
}
/** Initial snapshot only, backward compatible with the first bulk workspace. */
export async function writeBulkStore(key:string,store:Store):Promise<void>{const db=await open();try{await new Promise<void>((resolve,reject)=>{const tx=db.transaction(TABLE,"readwrite");tx.objectStore(TABLE).put(store,key);tx.oncomplete=()=>resolve();tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error)})}finally{db.close()}}
/** Save only modules whose immutable row arrays changed. A draft keystroke
 * must not clone or rewrite 17,808 unrelated invoices. Atomic manifest+data. */
export async function writeBulkChanges(key:string,previous:Store,next:Store,verifyModules:string[]=[]):Promise<void>{
 const changed=changedStoreModules(previous,next);if(!changed.length)return;
 const db=await open();try{await new Promise<void>((resolve,reject)=>{
 const tx=db.transaction(TABLE,"readwrite"),os=tx.objectStore(TABLE),r=os.get(partsKey(key));let conflict=false;
 const save=(modules:Set<string>)=>{for(const m of changed){os.put(next[m]??[],moduleKey(key,m));modules.add(m)}os.put([...modules],partsKey(key));};
 r.onsuccess=()=>{
   const modules=new Set<string>(r.result??[]);
   if(!verifyModules.length){save(modules);return;}
   // Reconciliation must not overwrite a payment/bill posted by another tab
   // between reading the copy and saving its existing-receipt allocations.
   const base=os.get(key);
   base.onsuccess=()=>{
     if(!base.result){conflict=true;tx.abort();return;}
     const checks=[...new Set([...changed,...verifyModules])];
     let pending=checks.length;
     const check=(m:string,actual:unknown)=>{
       if(conflict)return;
       if(JSON.stringify(actual??[])!==JSON.stringify(previous[m]??[])){conflict=true;tx.abort();return;}
       if(--pending===0)save(modules);
     };
     for(const m of checks){
       if(conflict)break;
       if(modules.has(m)){const old=os.get(moduleKey(key,m));old.onsuccess=()=>check(m,old.result);}
       else check(m,(base.result as Store)[m]);
     }
   };
 };
 tx.oncomplete=()=>resolve();tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(conflict?Error("Working copy changed in another tab; reopen before reconciling."):tx.error);
 })}finally{db.close()}
}

/** Independent imported test copy. The original New Data localStorage record and
 * Old Data pointer are deliberately untouched. A durable copy is published only
 * once the IndexedDB transaction succeeds. */
export const NEW_WORKSPACE_COPY_POINTER="agri-new-workspace-copy-v1";
export const isNewWorkspaceCopyKey=(key:unknown):key is string=>typeof key==="string"&&key.startsWith("new-copy:")&&key.length>9;
export async function createNewWorkspaceCopy(sourceKey:string,store:Store,storage:Pick<Storage,"getItem"|"setItem">,key:string,write:(key:string,store:Store)=>Promise<void>=writeBulkStore):Promise<string>{
 if(!sourceKey||isNewWorkspaceCopyKey(sourceKey)||!isNewWorkspaceCopyKey(key)||key===sourceKey)throw Error("Open Old Data before making the copy.");
 if(storage.getItem(NEW_WORKSPACE_COPY_POINTER))throw Error("New Data already has an independent copy.");
 await write(key,store);
 // A concurrent copy must not overwrite the first successful pointer.
 if(storage.getItem(NEW_WORKSPACE_COPY_POINTER))throw Error("New Data already has an independent copy.");
 storage.setItem(NEW_WORKSPACE_COPY_POINTER,key);
 return key;
}
