import test from "node:test";
import assert from "node:assert/strict";
import {registerHooks} from "node:module";
registerHooks({resolve(s,c,n){try{return n(s,c)}catch(e){if(s.startsWith(".")&&e.code==="ERR_MODULE_NOT_FOUND")return n(s+".ts",c);throw e}}});
const {sidebarGroups,sidebarActiveId,MERGED_STOCK_ROUTES,SIDEBAR_LABELS}=await import("../src/features/agri/sidebar-navigation.ts");
const {MODULES}=await import("../src/features/agri/modules.ts");
const flat=(opts={})=>sidebarGroups({all:true,bulk:false,activeId:"dashboard",allowed:()=>true,...opts}).flatMap(g=>g.modules);
test("all modules catalogue contains every defined module once",()=>{
 const ids=flat();assert.equal(ids.length,new Set(ids).size);
 assert.deepEqual([...ids].sort(),MODULES.map(m=>m.id).sort());
 assert.ok(ids.every(id=>SIDEBAR_LABELS[id]));
});
test("bulk workspaces collapse duplicate aliases into inventory",()=>{
 const ids=flat({bulk:true});assert.equal(ids.length,MODULES.length-MERGED_STOCK_ROUTES.length);
 assert.ok(ids.includes("stock"));for(const id of MERGED_STOCK_ROUTES)assert.ok(!ids.includes(id));
 assert.deepEqual(flat({bulk:true,query:"Expiry Watch"}),["stock"]);
 assert.equal(sidebarActiveId("batches",true,true),"stock");
});
test("main shows essential modules in catalogue order and current route once",()=>{
 const main=flat({all:false,activeId:"purchase-orders"});assert.ok(main.includes("purchase-orders"));assert.ok(!main.includes("products"));
 assert.equal(main.length,new Set(main).size);
 assert.equal(sidebarActiveId("new-sale",false,false),"sales-invoices");
 assert.deepEqual(flat({all:false,activeId:"new-sale"}),flat({all:false,activeId:"sales-invoices"}));
});
test("search and navigation respect permissions without empty sections",()=>{
 const allowed=(id)=>["customers","sales-invoices","receipts"].includes(id);
 assert.deepEqual(flat({allowed,query:"farmer"}),["customers","receipts"]);
 assert.deepEqual(flat({allowed,query:"settings"}),[]);
 assert.ok(sidebarGroups({all:true,bulk:false,activeId:"customers",allowed}).every(g=>g.modules.length));
});
