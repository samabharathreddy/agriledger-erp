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
