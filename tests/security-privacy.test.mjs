import test from "node:test";
import assert from "node:assert/strict";
import {registerHooks} from "node:module";
registerHooks({resolve(s,c,n){try{return n(s,c)}catch(e){if(s.startsWith(".")&&e.code==="ERR_MODULE_NOT_FOUND")return n(s+".ts",c);throw e}}});
const {privateRasterImage,canUploadPrivateRaster,privateFarmerDraft,aadhaarLastFour}=await import("../src/features/agri/private-media.ts");
const {applySecurityHeaders}=await import("../src/lib/security-headers.server.ts");
const {receiptPrintQr}=await import("../src/features/agri/receipt-print-model.ts");
test("Public demo rejects remote QR and image tracking URLs; accepts private raster assets",()=>{
 for(const v of ["https://api.qrserver.com/v1/create-qr-code/?data=sensitive","//tracker.invalid/x.png","data:image/svg+xml;base64,AAAA","javascript:alert(1)","/assets/../secret.png"])assert.equal(privateRasterImage(v),"");
 assert.equal(privateRasterImage("data:image/png;base64,QA"),"data:image/png;base64,QA");
 assert.equal(privateRasterImage("/assets/test-logo.webp"),"/assets/test-logo.webp");
 assert.equal(receiptPrintQr({id:"shop",firmId:"a",bankQr:"https://example.invalid/track?private=1"},"a",{show:true,demo:false,demoQr:"",outstanding:20,allowReal:true}),"");
 assert.equal(receiptPrintQr({id:"shop",firmId:"a",bankQr:"data:image/png;base64,QA"},"a",{show:true,demo:false,demoQr:"",outstanding:20,allowReal:true}),"data:image/png;base64,QA");
});
test("No raw Aadhaar in new farmer drafts and only bounded raster uploads",()=>{
 const form={name:"Example",aadhaarNo:"123412341234",aadhaarPhoto:"data:image/png;base64,QA",photo:"P",village:"V"};
 assert.deepEqual(privateFarmerDraft(form),{...form,aadhaarNo:"",aadhaarPhoto:""});assert.equal(form.aadhaarNo,"123412341234");
 for(const file of [{type:"image/svg+xml",size:100},{type:"application/pdf",size:100},{type:"image/png",size:2*1024*1024+1},{type:"image/jpeg",size:0}])assert.equal(canUploadPrivateRaster(file),false);
 assert.equal(canUploadPrivateRaster({type:"image/webp",size:100}),true);
});
test("CSP limits images/outbound connections and forbids objects; no referrer or sensitive page cache",()=>{
 const h=applySecurityHeaders(new Response("test",{headers:{"content-type":"text/html"}})).headers;
 const csp=h.get("content-security-policy");
 assert.match(csp,/img-src 'self' data: blob:/);assert.match(csp,/object-src 'none'/);assert.doesNotMatch(csp,/connect-src 'self' https:;/);
 assert.doesNotMatch(csp,/qrserver/);assert.equal(h.get("referrer-policy"),"no-referrer");assert.match(h.get("cache-control"),/no-store/);
 assert.equal(h.get("x-content-type-options"),"nosniff");assert.match(h.get("strict-transport-security"),/max-age=/);
});
test("CSV exports neutralize formulas and delimiter escaping without changing actual numbers",async()=>{
 const {safeCsvCell}=await import("../src/features/agri/spreadsheet-safety.ts");
 for(const s of ["=1+1","+SUM(A1:A2)","\t@SUM(A1)","  -HYPERLINK(1)","＝1+1","\rhello"])assert.ok(safeCsvCell(s).startsWith("\"'"),s);
 assert.equal(safeCsvCell(-37),' "-37"'.trim());assert.equal(safeCsvCell('a,"b"'),'"a,""b"""');
});

test("Optional Aadhaar last four digits only; raw numbers never enter drafts",()=>{
 assert.equal(aadhaarLastFour("1234"),"1234");
 assert.equal(aadhaarLastFour("123412341234"),"");
 assert.equal(aadhaarLastFour("123"),"");
 assert.equal(privateFarmerDraft({aadhaarNo:"123412341234",aadhaarLast4:"1234"}).aadhaarNo,"");
 assert.equal(privateFarmerDraft({aadhaarLast4:"123412341234"}).aadhaarLast4,"");
});

test("Aadhaar checksum is a format check only and rejects truncated or malformed input",async()=>{
 const {aadhaarChecksumOk}=await import("../src/features/agri/aadhaar-format.ts");
 const syntheticPrefix="23456789012";
 const possibilities=Array.from({length:10},(_,i)=>syntheticPrefix+i);
 assert.equal(possibilities.filter(aadhaarChecksumOk).length,1);
 const checksumExample=possibilities.find(aadhaarChecksumOk);
 assert.equal(aadhaarChecksumOk(checksumExample+"5"),false);
 assert.equal(aadhaarChecksumOk("1"+checksumExample.slice(1)),false);
 assert.equal(aadhaarChecksumOk("x"+checksumExample),false);
 assert.equal(aadhaarChecksumOk("000000000000"),false);
});
test("Aadhaar entry converts full transient input to last four without storing the full number",async()=>{
 const {aadhaarEntryReference,aadhaarReferenceProblem}=await import("../src/features/agri/aadhaar-reference.ts");
 const {aadhaarChecksumOk}=await import("../src/features/agri/aadhaar-format.ts");
 const candidate=Array.from({length:10},(_,i)=>"23456789012"+i).find(aadhaarChecksumOk);
 assert.ok(candidate);assert.equal(aadhaarEntryReference(candidate,""),candidate.slice(-4));
 assert.equal(aadhaarEntryReference("","1234"),"1234");assert.equal(aadhaarEntryReference("9876",""),"9876");
 assert.equal(aadhaarEntryReference(candidate+"1",""),null);assert.ok(aadhaarReferenceProblem(candidate));
 assert.equal(aadhaarReferenceProblem(candidate.slice(-4)),null);
});
