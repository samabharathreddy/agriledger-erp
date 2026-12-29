import { registerHooks } from "node:module";
import { test } from "node:test";
import assert from "node:assert/strict";
registerHooks({resolve(specifier,context,next){
  try{return next(specifier,context)}catch(error){if(specifier.startsWith(".")&&error.code==="ERR_MODULE_NOT_FOUND")return next(specifier+".ts",context);throw error;}
}});
const { G_MODULE,G_STATUS, gSourceProblem, eligibleGSales, resolveGSource, findGLinked, makeGInvoice, gSourceChanged, gReviewIssues, gBuildReviewPayload, gTaxBreakdown, gReferenceSyntax }=await import("../src/features/agri/ginvoice.ts");
const { totalsOf }=await import("../src/features/agri/format.ts");
const {applyEffects}=await import("../src/features/agri/store.ts");
const line={product:"QA Fertilizer",batch:"QA-B1",qty:3,rate:123.45,gst:5,unit:"Bag",expiry:"2027-12-25",mfg:"2026-01-01",company:"QA"};
const sale={id:"qa-sale",no:"QA-F-0031",customer:"QA Buyer",date:"2026-12-25",lines:[line,{...line,product:"QA Seed",batch:"QA-B2",qty:1,rate:65.01,gst:12,unit:"Packet"}],discount:10,freight:15,interest:1,interestIncluded:true,roundOffOn:true,paid:200,returnedAmount:0,placeOfSupply:"Telangana",gstEnabled:true,status:"Partial",payMode:"UPI"};
const shop={id:"qa-shop",shopName:"QA Seller",gstin:"36AAACC1111A1Z1",address:"QA address Market Road",town:"Warangal",pin:"506001",state:"Telangana"};
const buyer={id:"qa-buyer",name:"QA Buyer",gstin:"36AAABA1111A1Z1",address:"QA address Farm Road",town:"Warangal",pin:"506002",state:"Telangana",balance:250};
const seed=()=>({shop:[shop],customers:[buyer],products:[{id:"p1",name:line.product,stock:30,sellPrice:999,hsn:"31021000"},{id:"p2",name:"QA Seed",stock:12,sellPrice:888,hsn:"12099190"}],batches:[{id:"b1",product:line.product,batchNo:line.batch,qty:30}],receipts:[{id:"existing-cash",amount:200}],"sales-invoices":[sale],[G_MODULE]:[]});
test("source sale selection is exact and refuses no-GST, cancelled or ambiguous invoice",()=>{
 const st=seed();
 assert.equal(resolveGSource(st,{sourceInvoiceId:sale.id}),sale);
 assert.equal(resolveGSource({...st,"sales-invoices":[sale,{...sale,id:"another"}]},{invoiceNo:sale.no}),undefined);
 assert.match(gSourceProblem({...sale,gstEnabled:false}),/No GST/);
 assert.match(gSourceProblem({...sale,status:"Cancelled"}),/cancelled/);
 assert.equal(eligibleGSales({...st,"sales-invoices":[sale,{...sale,id:"bad",gstEnabled:false},{...sale,id:"cancel",status:"Cancelled"}]}).length,1);
});
test("prefill copies original invoice number, lines, prices, GST, discount, freight, interest, due and total unchanged",()=>{
 const st=seed(); const g=makeGInvoice(st,sale);
 assert.equal(g.sourceInvoiceId,sale.id);
 assert.equal(g.invoiceNo,sale.no);assert.notEqual(g.no,sale.no);
 assert.deepEqual(g.lines.map(({hsn,uqc,...l})=>l),sale.lines);
 assert.deepEqual(g.lines.map(l=>[l.hsn,l.uqc]),[["31021000","BAG"],["12099190","PAC"]]);
 assert.equal(g.lines[0].rate,123.45);assert.equal(g.discount,10);assert.equal(g.freight,15);assert.equal(g.interest,1);
 assert.equal(g.paid,200);assert.equal(totalsOf(g).total,totalsOf(sale).total);
 assert.equal(g.status,G_STATUS.draft);assert.equal(g.irn,"");assert.equal(g.verifiedOnPortal,false);
 assert.equal(gSourceChanged(sale,g),false);
});
test("existing source review is reused by ID; legacy invoice-number record reused only if unique",()=>{
 let st=seed();const g=makeGInvoice(st,sale);st[G_MODULE]=[g];
 assert.equal(makeGInvoice(st,sale).id,g.id);
 assert.equal(findGLinked(st,sale).length,1);
 const legacy={...g,sourceInvoiceId:undefined};
 assert.equal(findGLinked({...st,[G_MODULE]:[legacy]},sale)[0],legacy);
 assert.equal(findGLinked({...st,[G_MODULE]:[legacy],"sales-invoices":[sale,{...sale,id:"duplicate"}]},sale).length,0);
});
test("G-Invoice document creation effects never repost stock or balance",()=>{
 const st=seed();const g=makeGInvoice(st,sale);const updated=applyEffects({...st,[G_MODULE]:[g]},G_MODULE,g);
 assert.deepEqual(updated.products,st.products);assert.deepEqual(updated.batches,st.batches);
 assert.deepEqual(updated.customers,st.customers);assert.deepEqual(updated.receipts,st.receipts);assert.deepEqual(updated["sales-invoices"],st["sales-invoices"]);
});
test("source and draft tampering detected; regular collection does not alter tax identity",()=>{
 const st=seed();const g=makeGInvoice(st,sale);
 assert.equal(gSourceChanged({...sale,paid:350},g),false);
 assert.equal(gSourceChanged({...sale,freight:99},g),true);
 assert.equal(gSourceChanged(sale,{...g,lines:[{...g.lines[0],rate:999},g.lines[1]]}),true);
 assert.equal(gBuildReviewPayload(g,{...sale,freight:99}).payload,null);
});
test("review export validates B2B, mandatory identities, source place, and actual HSN/UQC",()=>{
 const st=seed();const g=makeGInvoice(st,sale);
 assert.equal(gReviewIssues(g,sale).length,0);
 for(const patch of [{buyerGstin:"bad"},{sellerGstin:""},{buyerPin:""},{buyerStateCode:"29"},{supplyType:"B2C"},{placeOfSupplyCode:"29"},{lines:[{...g.lines[0],hsn:""}]}]){
   assert.ok(gReviewIssues({...g,...patch},sale).length,JSON.stringify(patch));
   assert.equal(gBuildReviewPayload({...g,...patch},sale).payload,null);
 }
});
test("schema draft tracks correct intra-state taxes and exactly reconciles original sale total without fake IRN",()=>{
 const st=seed();const g=makeGInvoice(st,sale);const {payload,issues}=gBuildReviewPayload(g,sale);
 assert.equal(issues.length,0);assert.equal(payload.DocDtls.No,sale.no);assert.equal(payload.DocDtls.Dt,"25/12/2026");
 assert.equal(payload.ValDtls.TotInvVal,totalsOf(sale).total);assert.equal(payload.ValDtls.Discount,10);assert.equal(payload.ValDtls.OthChrg,16);
 assert.equal(payload.ValDtls.IgstVal,0);assert.ok(payload.ValDtls.CgstVal>0);assert.ok(payload.ValDtls.SgstVal>0);
 assert.equal(payload.ItemList[0].HsnCd,"31021000");assert.equal(payload.ItemList[0].Qty,3);assert.equal(payload.ItemList[0].UnitPrice,123.45);
 assert.equal(payload.ValDtls.CgstVal,gTaxBreakdown(g).cgst);assert.equal(payload.ValDtls.SgstVal,gTaxBreakdown(g).sgst);
 assert.equal(payload.Irn,undefined);assert.equal(payload.AckNo,undefined);assert.equal(payload.SignedQRCode,undefined);
});
test("inter-state IGST is separate and original sale amounts remain unchanged",()=>{
 const st=seed();const s={...sale,placeOfSupply:"Karnataka"};st["sales-invoices"]=[s];st.customers=[{...buyer,gstin:"29AAABA1111A1Z1",state:"Karnataka",pin:"560001",town:"Bengaluru"}];
 const g=makeGInvoice(st,s);const {payload}=gBuildReviewPayload(g,s);
 assert.equal(payload.BuyerDtls.Pos,"29");assert.ok(payload.ValDtls.IgstVal>0);assert.equal(payload.ValDtls.CgstVal,0);assert.equal(payload.ValDtls.SgstVal,0);
 assert.equal(payload.ValDtls.TotInvVal,totalsOf(s).total);
});
test("old fake IRN and invalid acknowledgement dates cannot be recorded as external reference",()=>{
 assert.equal(gReferenceSyntax({id:"x",irn:"IRN-FAKE",ackNo:"1",ackDate:"2026-12-25"}),false);
 assert.equal(gReferenceSyntax({id:"x",irn:"a".repeat(64),ackNo:"1",ackDate:"2026-02-30"}),false);
 assert.equal(gReferenceSyntax({id:"x",irn:"a".repeat(64),ackNo:"12345",ackDate:"2026-12-25"}),true);
});

test("imported G-Invoice source review stays local, uses exact firm and recorded totals without fake GST details",async()=>{
 const {importedGInvoiceReviewData}=await import("../src/features/agri/imported-ginvoice-model.ts");
 const src={id:"imported",no:"VY-1",sourceImport:true,sourceFirm:"ODCMS",firmId:"main",customer:"QA",date:"2026-10-01",sourceTotal:1000,sourceTaxable:950,sourceTax:0,sourceDue:700,paid:300,status:"Partial",lines:[{product:"UREA",qty:2,rate:500,gst:0,sourceAmount:1000,sourceTax:0}]};
 const s={"sales-invoices":[src,{...src,id:"other",firmId:"other"}],shop:[{shopName:"Other shop",gstin:"SAMPLE_GSTIN"}]};
 const r=importedGInvoiceReviewData(s,"main","imported");assert.equal(r.sourceFirm,"ODCMS");assert.equal(r.recordedTotal,1000);assert.equal(r.recordedGst,0);assert.equal(r.recordedTaxDifference,50);assert.equal(r.due,700);assert.equal(r.settled,300);assert.equal(r.notSubmitted,true);assert.equal(r.notPortalVerified,true);assert.equal(r.sellerGstin,undefined);assert.equal(importedGInvoiceReviewData(s,"main","other"),null);assert.ok(!JSON.stringify(r).includes("SAMPLE_GSTIN"));
});

test("imported G-Invoice draft saves metadata only, exact source firm, and version checks",async()=>{
 const {IMPORTED_G_REVIEW,importedGReviewDraft,importedGReviewChanged,saveImportedGReview}=await import("../src/features/agri/imported-ginvoice-model.ts");
 const src={...sale,id:"import-test",sourceImport:true,sourceFirm:"ODCMS",firmId:"main",sourceTotal:1000,sourceTaxable:1000,sourceTax:0,sourceDue:700};
 const st={...seed(),shop:[{...shop,shopName:"Wrong shop"},{id:"odcms",shopName:"ODCMS",sourceFirm:"ODCMS",gstin:"36AAABB1111A1Z1"}],"sales-invoices":[src]};
 const draft=importedGReviewDraft(st,"main",src);
 assert.equal(draft.sellerGstin,"36AAABB1111A1Z1");
 assert.equal(draft.buyerGstin,"");
 assert.equal(importedGReviewChanged(st,draft),false);
 assert.equal(importedGReviewChanged({...st,"sales-invoices":[{...src,paid:300}]},draft),false);
 const next=saveImportedGReview(st,{...draft,buyerName:"QA Buyer",itemReview:draft.itemReview.map(x=>({...x,hsn:"31021000",uqc:"BAG"}))},"QA","2026-12-29");
 assert.notEqual(next,st);
 for(const k of ["sales-invoices","customers","products","batches","receipts","shop"])assert.equal(next[k],st[k]);
 assert.equal(next[IMPORTED_G_REVIEW][0].version,1);
 assert.equal(next[IMPORTED_G_REVIEW][0].notSubmitted,true);
 assert.equal(next[IMPORTED_G_REVIEW][0].history.length,1);
 assert.equal(saveImportedGReview(next,draft,"QA","now"),next);
 assert.equal(saveImportedGReview(st,{...draft,sourceFirm:"Other"},"QA","now"),st);
 assert.equal(saveImportedGReview(st,{...draft,firmId:"another"},"QA","now"),st);
 const edited={...st,"sales-invoices":[{...src,sourceTotal:900}]};
 assert.equal(importedGReviewChanged(edited,draft),true);
 assert.equal(saveImportedGReview(edited,draft,"QA","now"),edited);
 const persisted=next[IMPORTED_G_REVIEW][0];
 assert.equal(saveImportedGReview(next,{...persisted,status:"External reference recorded",irn:"fake"},"QA","now"),next);
 const ref=saveImportedGReview(next,{...persisted,status:"External reference recorded",irn:"a".repeat(64),ackNo:"12345",ackDate:"2026-12-25"},"QA","now");
 assert.equal(ref[IMPORTED_G_REVIEW][0].status,"External reference recorded");
 assert.equal(ref[IMPORTED_G_REVIEW][0].notPortalVerified,true);
 assert.equal(saveImportedGReview(ref,{...ref[IMPORTED_G_REVIEW][0],buyerName:"Changed"},"QA","now"),ref);
});
