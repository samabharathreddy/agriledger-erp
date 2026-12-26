import test from "node:test";
import assert from "node:assert/strict";
import {requestedWorkspace,workspaceFlag,workspaceLocation,workspaceFirmKey} from "../src/features/agri/workspace-mode.ts";
test("workspace selection supports previous data and explicit modes",()=>{
 assert.equal(requestedWorkspace(null),"auto");
 assert.equal(requestedWorkspace(workspaceFlag("old")),"old");
 assert.equal(requestedWorkspace(workspaceFlag("new")),"new");
 assert.notEqual(workspaceFirmKey("old"),workspaceFirmKey("new"));
});
test("switching workspaces preserves current module and other parameters",()=>{
 const url=new URL(workspaceLocation("https://example.test/?other=1&screen=dashboard","sales-invoices"));
 assert.equal(url.searchParams.get("screen"),"sales-invoices");
 assert.equal(url.searchParams.get("other"),"1");
});

test("explicit workspace URL and tab preference beat later shared changes",async()=>{
 const {workspacePreference}=await import("../src/features/agri/workspace-mode.ts");
 const old="https://example.test/?screen=customers&workspace=old";
 const modern="https://example.test/?screen=customers&workspace=new";
 assert.equal(workspacePreference(old,workspaceFlag("new"),workspaceFlag("new")),"old");
 assert.equal(workspacePreference(modern,workspaceFlag("old"),workspaceFlag("old")),"new");
 assert.equal(workspacePreference("https://example.test/",workspaceFlag("new"),workspaceFlag("old")),"new");
 assert.equal(workspacePreference("https://example.test/",null,workspaceFlag("old")),"old");
 assert.equal(workspacePreference("https://example.test/",null,null),"auto");
 assert.equal(new URL(workspaceLocation(old,"sales-invoices")).searchParams.get("workspace"),"old");
 assert.equal(new URL(workspaceLocation(old,"customers","new")).searchParams.get("workspace"),"new");
});
test("each tab and workspace retains its own firm",async()=>{
 const {preferredFirm}=await import("../src/features/agri/workspace-mode.ts");
 const storage=(rows)=>({getItem:key=>rows[key]??null});
 const shared=storage({[workspaceFirmKey("old")]:"shared-old",[workspaceFirmKey("new")]:"shared-new"});
 const tab1=storage({[workspaceFirmKey("old")]:"firm-A",[workspaceFirmKey("new")]:"firm-B"});
 const tab2=storage({[workspaceFirmKey("old")]:"firm-C"});
 assert.equal(preferredFirm("old",tab1,shared),"firm-A");
 assert.equal(preferredFirm("new",tab1,shared),"firm-B");
 assert.equal(preferredFirm("old",tab2,shared),"firm-C");
 assert.equal(preferredFirm("new",tab2,shared),"shared-new");
});
