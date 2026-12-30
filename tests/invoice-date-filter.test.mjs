import test from "node:test";import assert from "node:assert/strict";import {createInvoiceDatePreference,readInvoiceDatePreference,resolveInvoiceCustomRange,invoiceDatePreferenceKey} from "../src/features/agri/invoice-date-filter.ts";
test("custom date range follows day rollover, keeping its historical start",()=>{const p=createInvoiceDatePreference("Custom",null,["2026-12-01","2026-12-29"],"2026-12-29");assert.deepEqual(resolveInvoiceCustomRange(p,"2026-12-30"),["2026-12-01","2026-12-30"]);assert.deepEqual(resolveInvoiceCustomRange(readInvoiceDatePreference(JSON.parse(JSON.stringify(p))),"2027-01-01"),["2026-12-01","2027-01-01"]);});
test("today-only follows both ends and closed historical range stays fixed",()=>{assert.deepEqual(resolveInvoiceCustomRange(createInvoiceDatePreference("Custom",null,["2026-12-29","2026-12-29"],"2026-12-29"),"2026-12-30"),["2026-12-30","2026-12-30"]);assert.deepEqual(resolveInvoiceCustomRange(createInvoiceDatePreference("Custom",null,["2026-12-01","2026-12-02"],"2026-12-29"),"2026-12-30"),["2026-12-01","2026-12-02"]);assert.notEqual(invoiceDatePreferenceKey({bulkTest:true},"one"),invoiceDatePreferenceKey({bulkTest:false},"one"));assert.notEqual(invoiceDatePreferenceKey({bulkTest:true},"one"),invoiceDatePreferenceKey({bulkTest:true},"two"));});
test("explicit historical-day navigation stays fixed",()=>{const p=createInvoiceDatePreference("Custom",null,["2026-12-29","2026-12-29"],"2026-12-29",false);assert.deepEqual(resolveInvoiceCustomRange(p,"2026-12-30"),["2026-12-29","2026-12-29"]);assert.equal(readInvoiceDatePreference({period:"bad"}),undefined);});
test("both imported workspaces save and reload independent date filters for the same firm",()=>{
 const old={workspaceMode:"old",bulkTest:true},copiedNew={workspaceMode:"new",bulkTest:true},firm="main";
 const oldKey=invoiceDatePreferenceKey(old,firm),newKey=invoiceDatePreferenceKey(copiedNew,firm);
 assert.notEqual(oldKey,newKey);
 assert.equal(oldKey,invoiceDatePreferenceKey({bulkTest:true},firm));
 assert.equal(newKey,invoiceDatePreferenceKey({bulkTest:false},firm));
 const saved=new Map();
 saved.set(oldKey,JSON.stringify(createInvoiceDatePreference("Custom",null,["2026-12-01","2026-12-02"],"2026-12-30")));
 saved.set(newKey,JSON.stringify(createInvoiceDatePreference("Today",null,["2026-12-30","2026-12-30"],"2026-12-30")));
 assert.deepEqual(resolveInvoiceCustomRange(readInvoiceDatePreference(JSON.parse(saved.get(oldKey))),"2027-01-01"),["2026-12-01","2026-12-02"]);
 assert.equal(readInvoiceDatePreference(JSON.parse(saved.get(newKey))).period,"Today");
 assert.notEqual(invoiceDatePreferenceKey(copiedNew,"odcms"),newKey);
});
