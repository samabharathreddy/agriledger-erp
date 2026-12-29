import test from "node:test";
import assert from "node:assert/strict";
import {registerHooks} from "node:module";
registerHooks({resolve(s,c,n){try{return n(s,c)}catch(e){if(s.startsWith(".")&&e.code==="ERR_MODULE_NOT_FOUND")return n(s+".ts",c);throw e}}});
const {NEW_WORKSPACE_COPY_POINTER,BULK_WORKSPACE_POINTER,createNewWorkspaceCopy,isNewWorkspaceCopyKey}=await import("../src/features/agri/vyapar-bulk-store.ts");
const local=(initial)=>{const values=new Map(Object.entries(initial));return {getItem:k=>values.get(k)??null,setItem:(k,v)=>values.set(k,v)}};
const source={customers:[{id:"farmer1",balance:1000}],"sales-invoices":[{id:"sale1",sourceDue:1000,sourceFirm:"ODCMS"}],receipts:[{id:"r1",amount:25}],"vyapar-shared-stock-items":[{id:"p",reportedQty:49}]};
test("identical data begins in separate keys without modifying previous New Data or Old Data",async()=>{
 const storage=local({[BULK_WORKSPACE_POINTER]:"v1:old","legacy":"preserved"});
 const db=new Map([["v1:old",structuredClone(source)]]);
 const write=async(k,v)=>db.set(k,structuredClone(v));
 await createNewWorkspaceCopy("v1:old",source,storage,"new-copy:1",write);
 assert.equal(storage.getItem(BULK_WORKSPACE_POINTER),"v1:old");
 assert.equal(storage.getItem("legacy"),"preserved");
 assert.equal(storage.getItem(NEW_WORKSPACE_COPY_POINTER),"new-copy:1");
 assert.deepEqual(db.get("new-copy:1"),db.get("v1:old"));
 db.get("new-copy:1").customers[0].balance=800;
 db.get("new-copy:1")["vyapar-shared-stock-items"][0].reportedQty=48;
 assert.equal(db.get("v1:old").customers[0].balance,1000);
 assert.equal(db.get("v1:old")["vyapar-shared-stock-items"][0].reportedQty,49);
 await assert.rejects(()=>createNewWorkspaceCopy("v1:old",source,storage,"new-copy:2",write),/already/);
 assert.equal(db.has("new-copy:2"),false);
});
test("failed backup write never switches pointers",async()=>{
 const storage=local({[BULK_WORKSPACE_POINTER]:"v1:old","legacy":"preserved"});
 await assert.rejects(()=>createNewWorkspaceCopy("v1:old",source,storage,"new-copy:failed",async()=>{throw Error("quota")}),/quota/);
 assert.equal(storage.getItem(NEW_WORKSPACE_COPY_POINTER),null);
 assert.equal(storage.getItem(BULK_WORKSPACE_POINTER),"v1:old");
 assert.equal(storage.getItem("legacy"),"preserved");
});
test("cannot overwrite Old Data or copy a New Data workspace back into itself",async()=>{
 const storage=local({});
 const write=async()=>{throw Error("must not write")};
 assert.equal(isNewWorkspaceCopyKey("v1:old"),false);
 await assert.rejects(()=>createNewWorkspaceCopy("v1:old",source,storage,"v1:old",write),/Open Old/);
 await assert.rejects(()=>createNewWorkspaceCopy("new-copy:1",source,storage,"new-copy:2",write),/Open Old/);
});
