import test from "node:test";
import assert from "node:assert/strict";
import {registerHooks} from "node:module";
registerHooks({resolve(s,c,n){try{return n(s,c)}catch(e){if(s.startsWith(".")&&e.code==="ERR_MODULE_NOT_FOUND")return n(s+".ts",c);throw e}}});
const {reconcileUnusedSourceReceipts,unusedSourceReceiptAmount}=await import("../src/features/agri/source-receipt-allocation.ts");
const {dueOf}=await import("../src/features/agri/format.ts");
const {ledgerBillTotals,postedPaymentsForBill}=await import("../src/features/agri/farmer-ledger-model.ts");
const {collectionScopeSelection,collectionWorkspaceRows}=await import("../src/features/agri/payment-workspace.ts");
const {receiptAllocationPreview}=await import("../src/features/agri/farmer-ledger-model.ts");
const hash="source-v1",day="2027-01-01",at="2027-01-01T12:00:00Z";
const party=(id,name,balance,extra={})=>({id,name,balance,firmId:"main",sourceImport:true,sourceName:name,...extra});
const invoice=(id,customer,no,date,amount,due,sourceFirm="Sri Venkateswara",extra={})=>({id,customer,sourceName:customer,no,date,firmId:"main",sourceImport:true,sourceFirm,sourceTotal:amount,sourceDue:due,paid:amount-due,status:due===0?"Paid":due===amount?"Credit":"Partial",...extra});
const receipt=(id,customer,sourcePartyId,date,amount,extra={})=>({id,customer,sourcePartyId,date,no:id,sourceReferenceNo:id,firmId:"main",sourceImport:true,sourceArchiveRole:"transactions",sourceEventType:"Payment-In",sourceHash:hash,sourceStatus:"Unused",sourceBalanceRaw:String(amount),amount,mode:"Cash",status:"Unused",...extra});
const store=(customers,bills,receipts,extra={})=>({customers,"sales-invoices":bills,receipts,products:[{id:"stock",qty:100}],"vyapar-payment-import":[{id:"vyapar-payment-import-summary",status:"loaded",sourceVersion:1,sourceHash:hash,importedCount:receipts.filter(r=>r.sourceImport).length}],...extra});
const run=s=>reconcileUnusedSourceReceipts(s,at,day);
const sumDue=s=>s["sales-invoices"].reduce((n,b)=>n+dueOf(b),0);
test("actual observed MD account totals: unused 523000 closes earlier principal leaving 104 plus 6930 current; no new cash",()=>{
 const c=party("md","MD HABEEB PASHA",7034);
 const bills=[invoice("older1",c.name,"10412","2026-01-12",14400,8514),invoice("od",c.name,"ODCMS1817","2026-05-01",2640,2640,"ODCMS"),invoice("older2",c.name,"13900","2026-10-23",511950,511950),invoice("f",c.name,"F23","2026-12-08",2000,2000),invoice("p1",c.name,"P185","2026-12-20",4230,4230),invoice("p2",c.name,"P217","2026-12-23",700,700)];
 const r=receipt("865",c.name,c.id,"2026-12-29",523000,{sourceBalanceRaw:"₹5,23,000"});
 const s=store([c],bills,[r]);assert.equal(sumDue(s),530034);
 const next=run(s);assert.equal(sumDue(next),7034);assert.equal(next.customers,s.customers);assert.equal(next.products,s.products);assert.equal(next.receipts.length,1);assert.equal(next.receipts[0].amount,523000);
 assert.equal(next.receipts[0].sourceStatus,"Unused");assert.equal(next.receipts[0].status,"Used");assert.equal(next.receipts[0].sourceAutoAllocatedAmount,523000);assert.equal(next.receipts[0].sourceAutoUnusedAfter,0);
 assert.deepEqual(next["sales-invoices"].map(b=>[b.id,dueOf(b),b.status]),[["older1",0,"Paid"],["od",0,"Paid"],["older2",104,"Partial"],["f",2000,"Credit"],["p1",4230,"Credit"],["p2",700,"Credit"]]);
 const sel=collectionScopeSelection(next["sales-invoices"],"all","Rabi 2026-27","",7034,day);assert.equal(sel.due,7034);assert.equal(sel.count,4);assert.equal(collectionScopeSelection(next["sales-invoices"],"current","Rabi 2026-27","",7034,day).due,6930);
 assert.equal(ledgerBillTotals(next["sales-invoices"]).due,7034);
 assert.equal(postedPaymentsForBill(next["sales-invoices"][0],next.receipts)[0].amount,8514);
 assert.equal(run(next),next);assert.equal(s.receipts[0].status,"Unused");assert.equal(sumDue(s),530034);
});
test("used receipts and inconsistent unused amounts are not reapplied; explicitly partial source balance is used",()=>{
 const c=party("1","A",50);const b=invoice("b","A","1","2026-01-01",100,100);
 const used=receipt("used","A","1","2026-02-01",50,{sourceStatus:"Used",status:"Used",sourceBalanceRaw:"0"});
 const partial=receipt("partial","A","1","2026-02-02",100,{sourceStatus:"Partially Used",sourceBalanceRaw:"50"});
 assert.equal(unusedSourceReceiptAmount(used),0);assert.equal(unusedSourceReceiptAmount(partial),50);
 assert.equal(unusedSourceReceiptAmount({...partial,sourceStatus:"Unused"}),0);
 const s=store([c],[b],[used,partial]);const next=run(s);
 assert.equal(sumDue(next),50);assert.equal(next.receipts[0],used);assert.equal(next.receipts[1].sourceAutoAllocatedAmount,50);assert.equal(next.receipts[1].amount,100);
});
test("known receipt firm cannot settle other firm; no future bills or other party allocated",()=>{
 const c=party("1","A",120),d=party("2","B",100);const bills=[invoice("od","A","1","2026-01-01",30,30,"ODCMS"),invoice("sri","A","2","2026-01-02",70,70),invoice("future","A","3","2026-04-01",80,80,"ODCMS"),invoice("foreign","B","1","2026-01-01",100,100,"ODCMS")];
 const r=receipt("r","A","1","2026-02-01",60,{sourceFirm:"ODCMS"});
 const s=store([c,d],bills,[r]);const n=run(s);
 assert.deepEqual(n["sales-invoices"].map(dueOf),[0,70,80,100]);assert.equal(n.receipts[0].sourceAutoUnusedAfter,30);
 assert.equal(n.receipts[0].sourceAutoAllocatedAmount,30);assert.equal(n.customers,s.customers);assert.equal(run(n),n);
});
test("duplicate imported party identity, unsupported amount, missing projection, and gap smaller than receipt require review",()=>{
 const c=party("1","A",80), b=invoice("b","A","1","2026-01-01",100,100), r=receipt("r","A","1","2026-02-01",40);
 const s=store([c],[b],[r]);assert.equal(run(s),s);
 const d=party("2","A [source row 2]",80,{sourceName:"A"});const dupe=store([{...c,balance:60},d],[b],[r]);assert.equal(run(dupe),dupe);
 const missing={...s,"vyapar-payment-import":[]};assert.equal(run(missing),missing);
 const missingBalance=store([party("1","A",60)],[b],[{...r,sourceStatus:"Partially Used",sourceBalanceRaw:""}]);assert.equal(run(missingBalance),missingBalance);
});
test("existing source allocation does not change on reload or changed archive hash; separate workspaces stay independent",()=>{
 const c=party("1","A",60),b=invoice("b","A","1","2026-01-01",100,100),r=receipt("r","A","1","2026-02-01",40);
 const s=store([c],[b],[r]);const a=run(s),other=run(structuredClone(s));assert.deepEqual(a,other);assert.equal(run(a),a);
 const changedHash={...a,receipts:[{...r,sourceHash:"v2"},{...r,id:"r2",sourceHash:"v2",amount:20,sourceBalanceRaw:"20"}],"vyapar-payment-import":[{id:"vyapar-payment-import-summary",status:"loaded",sourceVersion:1,sourceHash:"v2",importedCount:2}]};
 assert.equal(run(changedHash),changedHash);
});
test("two genuine identical-value receipts on same date retain separate physical IDs and cash total",()=>{
 const c=party("1","A",20),b=invoice("b","A","1","2026-01-01",100,100);
 const r1=receipt("r1","A","1","2026-02-01",40,{sourceRow:1,sourceReferenceNo:"same"}),r2=receipt("r2","A","1","2026-02-01",40,{sourceRow:2,sourceReferenceNo:"same"});
 const n=run(store([c],[b],[r1,r2]));assert.equal(sumDue(n),20);assert.equal(n.receipts.length,2);assert.equal(n.receipts.reduce((s,r)=>s+r.amount,0),80);assert.equal(n["sales-invoices"][0].sourceReceiptAllocationLinks.length,2);
});
test("confirmed excess remains account credit, not negative bill due; payment cannot cover new working sale",()=>{
 const c=party("1","A",-20),b=invoice("b","A","1","2026-01-01",100,100);
 const r=receipt("r","A","1","2026-02-01",120);
 const n=run(store([c],[b],[r]));assert.equal(sumDue(n),0);assert.equal(n.customers[0].balance,-20);assert.equal(n.receipts[0].sourceAutoUnusedAfter,20);
 const w=invoice("w","A","2","2026-01-01",100,100,"Sri Venkateswara",{historicalWorkingSale:true});const s=store([c],[w],[r]);assert.equal(run(s),s);
});

const {refreshSourceAccountDebits,sourceAccountDebits,sourceAccountDebitProof,SOURCE_ACCOUNT_DEBITS}=await import("../src/features/agri/vyapar-account-debits.ts");
const srcHeaders=["Date","Reference No","Party Name","Type","Total","Received","Paid","Balance","Payment Status","Payment Type","Description"];
const srcRow=(row,date,ref,party,type,total,received,paid,balance,status)=>({row,cells:[date,ref,party,type,String(total),String(received),String(paid),String(balance),status,"Cash",""]});
const archive=rows=>({role:"transactions",filename:"source.xlsx",hash,sheets:[{name:"Custom Report",headers:srcHeaders,rows,footer:[]}]});
test("verified Payment-Out and missing sale evidence explains excessive unlinked receipt guard exactly",()=>{
 const c=party("g","Farmer G",555440);
 const b=invoice("bill",c.name,"A","2024-10-01",1765922,1765922);
 const receipts=[receipt("117",c.name,c.id,"2025-02-06",296030),receipt("303",c.name,c.id,"2025-06-28",575452),receipt("835",c.name,c.id,"2026-07-26",702400)];
 const input=store([c],[b],receipts);
 assert.equal(run(input),input);
 const rows=[2000,50000,10000,100000,130000,50000,10000].map((x,i)=>srcRow(i+1,"2025-01-26","",c.name,"Payment-Out",x,"",x,"","Unused"));
 rows.push(srcRow(8,"2025-06-09","S402",c.name,"Sale",11400,0,"",11400,"Unpaid"));
 const p=refreshSourceAccountDebits(input,archive(rows));
 assert.equal(sourceAccountDebitProof(p,c,day),36340000);
 const n=run(p);
 assert.equal(sumDue(n),192040);
 assert.equal(n.receipts.reduce((s,r)=>s+r.sourceAutoAllocatedAmount,0),1573882);
 assert.equal(sourceAccountDebits(n,c).reduce((s,r)=>s+r.amount,0)+sumDue(n),555440);
 assert.equal(n.customers,input.customers);
 assert.equal(n.products,input.products);
 assert.equal(n["sales-invoices"].length,1);
 assert.equal(run(n),n);
});
test("outgoing payments linked to purchases, conflicting or duplicate source rows and missing evidence never close extra bills",()=>{
 const c=party("g","G",80),b=invoice("b",c.name,"A","2024-10-01",100,100),r=receipt("1",c.name,c.id,"2026-01-01",40),base=store([c],[b],[r]);
 for(const raw of [
 [srcRow(1,"2025-01-01","",c.name,"Payment-Out",20,"",20,0,"Used")],
 [srcRow(1,"2025-01-01","",c.name,"Payment-Out",20,"",21,"","Unused")],
 [srcRow(1,"2025-01-01","",c.name,"Payment-Out",10,"",10,"","Unused"),srcRow(1,"2025-01-01","",c.name,"Payment-Out",10,"",10,"","Unused")],
 [srcRow(2,"2025-01-01","A",c.name,"Sale",20,0,"",20,"Unpaid")],
 [srcRow(2,"2025-01-01","M",c.name,"Sale",20,5,"",20,"Unpaid")],
 ]){
  const p=refreshSourceAccountDebits(base,archive(raw));assert.equal(run(p),p);
 }
});
test("account debit evidence is refreshed only for the exact archived receipt source hash",()=>{
 const c=party("g","G",80),b=invoice("b",c.name,"A","2024-10-01",100,100),r=receipt("1",c.name,c.id,"2026-01-01",40),base=store([c],[b],[r]);
 const orig=archive([srcRow(1,"2025-01-01","",c.name,"Payment-Out",20,"",20,"","Unused")]);
 assert.equal(refreshSourceAccountDebits(base,{...orig,hash:"different"}),base);
 const p=refreshSourceAccountDebits(base,orig);assert.equal(sumDue(run(p)),60);
 assert.equal(refreshSourceAccountDebits(p,orig),p);
});
test("previously linked advance is applied to later historical invoices exactly once when account evidence proves the full balance",()=>{
 const c=party("g","G",555440);
 const b1=invoice("older",c.name,"A","2024-10-01",1250982,1250982,"Sri Venkateswara",{historicalPaymentApplied:1250982,status:"Paid",sourceReceiptAllocationLinks:[{receiptId:"835",sourceHash:hash,reference:"835",date:"2026-07-26",amount:1250982,dueBefore:1250982,dueAfter:0}]});
 const b2=invoice("newer",c.name,"B","2026-10-01",514940,514940);
 const r=receipt("835",c.name,c.id,"2026-07-26",1573882,{status:"Partially Used",sourceAutoAllocationVersion:1,sourceAutoAllocatedAmount:1250982,sourceAutoUnusedAfter:322900,postedAllocations:[{invoiceId:b1.id,no:b1.no,sourceFirm:b1.sourceFirm,amount:1250982,dueBefore:1250982,dueAfter:0}]});
 const input=store([c],[b1,b2],[r]);
 const rows=[srcRow(1,"2025-01-26","",c.name,"Payment-Out",352000,"",352000,"","Unused"),srcRow(2,"2025-06-09","S402",c.name,"Sale",11400,0,"",11400,"Unpaid")];
 const p=refreshSourceAccountDebits(input,archive(rows));const n=run(p);
 assert.equal(sumDue(n),192040);
 assert.equal(n.receipts[0].sourceAutoAllocatedAmount,1573882);
 assert.equal(n.receipts[0].sourceAutoUnusedAfter,0);
 assert.equal(n.receipts[0].amount,1573882);
 assert.equal(n.receipts[0].postedAllocations.length,2);
 assert.equal(n.receipts[0].postedAllocations[1].allocationDate,"2026-10-01");
 assert.equal(n["sales-invoices"][1].sourceReceiptAllocationLinks[0].date,"2026-07-26");
 assert.equal(n["sales-invoices"][1].sourceReceiptAllocationLinks[0].allocationDate,"2026-10-01");
 assert.equal(n.customers,input.customers);assert.equal(run(n),n);
 const malformed={...p,receipts:[{...r,sourceAutoUnusedAfter:322901}]};assert.equal(run(malformed),malformed);
 const invalidPosted={...p,receipts:[{...r,postedAllocations:[{...r.postedAllocations[0],no:"Wrong number"}]}]};assert.equal(run(invalidPosted),invalidPosted);
});
test("unallocated advance can settle later source bills only when equation proves amount, never a new working sale or a future date",()=>{
 const c=party("g","G",20);
 const b=invoice("b",c.name,"A","2026-11-01",100,100),r=receipt("r",c.name,c.id,"2026-10-01",80);
 const s=store([c],[b],[r]);assert.equal(run(s),s);
 const p=refreshSourceAccountDebits(s,archive([]));const n=run(p);assert.equal(sumDue(n),20);
 assert.equal(n.receipts[0].postedAllocations[0].allocationDate,"2026-11-01");
 const future=refreshSourceAccountDebits(store([c],[{...b,date:"2027-02-01"}],[r]),archive([]));assert.equal(run(future),future);
 const working=refreshSourceAccountDebits(store([c],[{...b,historicalWorkingSale:true}],[r]),archive([]));assert.equal(run(working),working);
});

test("Existing alias invoice recovers the original bill with exact party proof, retaining all monetary and stock records",async()=>{
 const {reconcileSourceAliasBills}=await import("../src/features/agri/vyapar-account-debits.ts");
 const c=party("a","QA FARMER",555440,{phone:"9876543210"});
 const alias=invoice("alias","QA FARMER (BILLING ALIAS)","SEED-402","2025-06-09",11400,11400,"Sri Venkateswara",{sourceStatus:"Unpaid",phone:"9876543210",lines:[{product:"Seed A",qty:6,rate:1100,gst:0},{product:"Seed B",qty:4,rate:1200,gst:0}]});
 const b=invoice("b",c.name,"F-1","2026-12-20",192040,192040);
 const rows=[srcRow(1,"2025-01-26","",c.name,"Payment-Out",352000,"",352000,"","Unused"),srcRow(2,"2025-06-09","SEED-402",c.name,"Sale",11400,0,"",11400,"Unpaid")];
 const initial=refreshSourceAccountDebits(store([c],[alias,b],[]),archive(rows));
 const n=reconcileSourceAliasBills(initial,at,day),restored=n["sales-invoices"][0];
 assert.equal(restored.customer,c.name);assert.equal(restored.sourceName,alias.sourceName);assert.equal(restored.id,alias.id);
 assert.equal(restored.lines,alias.lines);assert.equal(dueOf(restored),11400);assert.equal(n.customers,initial.customers);assert.equal(n.products,initial.products);assert.equal(n.receipts,initial.receipts);assert.equal(n["sales-invoices"].length,2);
 assert.equal(sourceAccountDebitProof(n,c,day),35200000);assert.equal(sumDue(n)+352000,c.balance);
 assert.equal(reconcileSourceAliasBills(n,at,day),n);
 assert.equal(collectionScopeSelection(n["sales-invoices"],"older","Rabi 2026-27","",c.balance,day).due,11400);
 for(const other of [{...alias,phone:"9876543211"},{...alias,sourceDue:11399},{...alias,sourceResolvedPartyId:"other",customer:"QA FARMER (OTHER)"},{...alias,sourceFirm:""},{...alias,historicalPaymentApplied:1}]){
   const s=refreshSourceAccountDebits(store([c],[other,b],[]),archive(rows));assert.equal(reconcileSourceAliasBills(s,at,day),s);
 }
 const collision=refreshSourceAccountDebits(store([c],[alias,{...alias,id:"duplicate"},b],[]),archive(rows));assert.equal(reconcileSourceAliasBills(collision,at,day),collision);
 const foreign=refreshSourceAccountDebits(store([c,party("foreign",alias.customer,11400,{phone:c.phone})],[alias,b],[]),archive(rows));assert.equal(reconcileSourceAliasBills(foreign,at,day),foreign);
 const mismatch=refreshSourceAccountDebits(store([{...c,balance:c.balance+1}],[alias,b],[]),archive(rows));assert.equal(reconcileSourceAliasBills(mismatch,at,day),mismatch);
});

test("Verified original Payment-Out uses the existing loan interest/receipt/reversal without posting cash out twice",async()=>{
 const {todayIso,addDays}=await import("../src/features/agri/format.ts");
 const {loanReceiptCandidate,postLoanReceipt,sourcePaymentOutLoans,loanState}=await import("../src/features/agri/loan-repayment.ts");
 const {historicalPaymentPlan,reverseHistoricalReceipt}=await import("../src/features/agri/historical-payment.ts");
 const t=todayIso(),old=addDays(t,-30),c=party("qa","QA SOURCE",2000);
 const b=invoice("b",c.name,"F-1",old,1000,1000);
 const raw=store([c],[b],[],{"cash-advances":[],settlements:[]});
 const s=refreshSourceAccountDebits(raw,archive([srcRow(1,old,"",c.name,"Payment-Out",1000,"",1000,"","Unused")]));
 const source=sourcePaymentOutLoans(s,c);assert.equal(source.verified,true);assert.equal(source.loans.length,1);assert.equal(source.loans[0].amount,1000);
 assert.equal(s["cash-advances"].length,0);assert.equal(s.customers[0].balance,2000);
 const billPay={id:"sale-payment",no:"RC-TEST",historicalTest:true,historicalCustomerId:c.id,customer:c.name,firmId:"main",date:t,amount:2000,mode:"Cash"};
 assert.ok(historicalPaymentPlan(s,billPay).problem);
 const pay={id:"payment-out-collection",historicalTest:true,historicalCustomerId:c.id,historicalSourceFirm:"",customer:c.name,firmId:"main",loanId:source.loans[0].id,date:t,amount:100,loanAddInterest:true,loanRate:2,loanPeriod:"Monthly",mode:"Cash"};
 assert.equal(loanReceiptCandidate(s,pay).problem,"");
 const paid=postLoanReceipt(s,pay);assert.equal(paid.customers[0].balance,1920);assert.equal(paid.receipts[0].loanPosting.interestPaid,20);assert.equal(paid.receipts[0].loanPosting.principalPaid,80);
 assert.equal(paid["cash-advances"],s["cash-advances"]);assert.equal(paid["sales-invoices"],s["sales-invoices"]);assert.equal(paid.products,s.products);
 const adjusted=sourcePaymentOutLoans(paid,paid.customers[0]);assert.equal(adjusted.verified,true);assert.equal(adjusted.rows[0].amount,920);
 assert.equal(loanState(paid,adjusted.loans[0]).principal,920);
 assert.equal(postLoanReceipt(paid,pay),paid);
 const reversed=reverseHistoricalReceipt(paid,paid.receipts[0],"QA",t);assert.equal(reversed.customers[0].balance,2000);assert.equal(sourcePaymentOutLoans(reversed,reversed.customers[0]).rows[0].amount,1000);
 const ambiguous={...s,customers:[{...c,balance:1999}]};assert.equal(sourcePaymentOutLoans(ambiguous,ambiguous.customers[0]).loans.length,0);
 assert.equal(postLoanReceipt(s,{...pay,historicalSourceFirm:"WRONG"}),s);
 const partial=postLoanReceipt(s,{...pay,id:"partial-interest",amount:10});assert.equal(partial.customers[0].balance,2010);assert.equal(sourcePaymentOutLoans(partial,partial.customers[0]).rows[0].amount,1010);
});

test("Payment-In history filters by actual receipt date and farmer, not invoice settlement amounts",async()=>{
 const {collectionPaymentInRows,scopedCollectionRows,collectionWorkspaceRows}=await import("../src/features/agri/payment-workspace.ts");
 const c=party("qa","QA",0);
 const a=receipt("a",c.name,c.id,"2025-06-09",100),b=receipt("b",c.name,c.id,"2026-07-09",400),d=receipt("d",c.name,c.id,"2026-12-09",800),wrong=receipt("wrong","other","other","2025-06-09",999);
 const payments=[a,b,d,wrong,{...d,id:"cancelled",status:"Cancelled"}];
 const sel=(scope,status="payments")=>collectionPaymentInRows(payments,c,scope,"Rabi 2026-27","","","all",status);
 assert.deepEqual(sel("older").map(r=>r.id),["a"]);assert.deepEqual(sel("earlier").map(r=>r.id),["b"]);assert.deepEqual(sel("current").map(r=>r.id),["d"]);
 assert.equal(sel("all").reduce((n,r)=>n+r.amount,0),1300);assert.equal(sel("all","outstanding").length,0);
 assert.equal(scopedCollectionRows(collectionWorkspaceRows([invoice("b",c.name,"F-1","2026-12-09",1000,0)],receiptAllocationPreview([],0,0),true,"Rabi 2026-27"),"all",true,"","all","payments").length,0);
});

test("Payment-Out status filters original amounts and settled records without treating them as sales bills",async()=>{
 const {collectionPaymentOutRows,collectionWorkspaceRows,scopedCollectionRows}=await import("../src/features/agri/payment-workspace.ts");
 const out=[{id:"a",date:"2025-06-09",given:2000,amount:0,sourceFirm:"Sri"},{id:"b",date:"2026-07-01",given:5000,amount:3000,sourceFirm:"ODCMS"},{id:"c",date:"2026-12-01",given:200,amount:200,sourceFirm:"Sri"}];
 const select=(period,firm="",search="",category="all")=>collectionPaymentOutRows(out,period,"Rabi 2026-27",firm,search,category);
 assert.deepEqual(select("older").map(r=>r.id),["a"]);assert.equal(select("all").reduce((n,r)=>n+r.given,0),7200);
 assert.equal(select("all").reduce((n,r)=>n+r.amount,0),3200);
 assert.deepEqual(select("all","ODCMS").map(r=>r.id),["b"]);assert.equal(select("all","","","Seed").length,0);
 assert.equal(scopedCollectionRows(collectionWorkspaceRows([invoice("b","QA","F-1","2026-12-09",1000,1000)],receiptAllocationPreview([],0,0),true,"Rabi 2026-27"),"all",true,"","all","paymentout").length,0);
});

test("large account debit index reuses exact evidence and updates after a new invoice array",()=>{
 const customers=Array.from({length:1909},(_,i)=>party("p"+i,"Farm "+i,100));
 const bills=Array.from({length:17181},(_,i)=>invoice("b"+i,"Farm "+Math.floor(i/9),"X"+i,"2026-01-01",10,10));
 const r=customers.map((c,i)=>srcRow(i+1,"2026-01-01","M"+i,c.name,"Sale",11,0,"",11,"Unpaid"));
 const original=refreshSourceAccountDebits(store(customers,bills,[]),archive(r));
 for(const c of customers)assert.equal(sourceAccountDebitProof(original,c,day),1100);
 const c=customers[0],next={...original,"sales-invoices":[...bills,invoice("new",c.name,"m0","2026-01-01",10,10)]};
 assert.equal(sourceAccountDebitProof(next,c,day),0);
 assert.equal(sourceAccountDebitProof(original,c,day),1100);
 assert.equal(sourceAccountDebitProof(next,customers[1],day),1100);
 next["sales-invoices"]=bills;
 assert.equal(sourceAccountDebitProof(next,c,day),1100);
});

test("Collection payment activity KPIs show receipt totals and original money given independently of remaining loan dues",async()=>{
 const {collectionPaymentActivityKpis}=await import("../src/features/agri/payment-workspace.ts");
 const c=party("kpi","QA farmer",555440),s="Sri",o="ODCMS",season="Rabi 2026-27";
 const receipts=[receipt("117",c.name,c.id,"2025-02-06",296030,{sourceFirm:s}),receipt("303",c.name,c.id,"2025-07-28",575452,{sourceFirm:s}),receipt("445",c.name,c.id,"2025-12-31",272000,{sourceFirm:o}),receipt("835",c.name,c.id,"2026-07-26",702400,{sourceFirm:s}),receipt("other","Other","other","2026-07-26",999,{sourceFirm:s}),receipt("reversed",c.name,c.id,"2026-07-26",100,{status:"Reversed",sourceFirm:s})];
 const outgoing=[["a","2025-01-26",2000,0,s],["b","2025-05-30",50000,50000,s],["c","2025-06-13",10000,10000,o],["d","2026-05-27",100000,0,s],["e","2026-07-03",130000,130000,s],["f","2026-07-17",50000,50000,s],["g","2026-07-23",10000,10000,o]].map(([id,date,given,amount,sourceFirm])=>({id,date,given,amount,sourceFirm}));
 const before=JSON.stringify({receipts,outgoing,c});
 assert.deepEqual(collectionPaymentActivityKpis(receipts,outgoing,c,"all",season,"",""),{paymentIn:{count:4,amount:1845882},paymentOut:{count:7,amount:352000}});
 assert.deepEqual(collectionPaymentActivityKpis(receipts,outgoing,c,"earlier",season,"",""),{paymentIn:{count:1,amount:702400},paymentOut:{count:3,amount:190000}});
 assert.deepEqual(collectionPaymentActivityKpis(receipts,outgoing,c,"older",season,"",""),{paymentIn:{count:3,amount:1143482},paymentOut:{count:4,amount:162000}});
 assert.deepEqual(collectionPaymentActivityKpis(receipts,outgoing,c,"all",season,o,""),{paymentIn:{count:1,amount:272000},paymentOut:{count:2,amount:20000}});
 assert.deepEqual(collectionPaymentActivityKpis(receipts,outgoing,c,"all",season,"","303"),{paymentIn:{count:1,amount:575452},paymentOut:{count:0,amount:0}});
 assert.equal(JSON.stringify({receipts,outgoing,c}),before);
});

test("Unified farmer payment history includes direct bill receipts, cash lent, interest repayments, returns, crop payouts and no duplicate settlement",async()=>{
 const {farmerPaymentHistory,scopedFarmerPaymentHistory,farmerPaymentHistoryTotals}=await import("../src/features/agri/payment-workspace.ts");
 const c=party("p","Farmer",1000),other=party("other","Other",100),b=invoice("b",c.name,"F1","2026-12-01",1000,300,"Sri");
 const input=store([c,other],[b],[
   receipt("r",c.name,c.id,"2026-12-12",500,{sourceFirm:"Sri"}),
   {id:"repay",customer:c.name,firmId:"main",historicalTest:true,historicalCustomerId:c.id,historicalSourceFirm:"Sri",date:"2026-12-19",amount:100,mode:"Cash",loanPosting:{principalPaid:80,interestPaid:20}},
   receipt("rev",c.name,c.id,"2026-12-12",999,{status:"Reversed"}),
   receipt("other",other.name,other.id,"2026-12-12",1000)
 ],{
   "vyapar-direct-payments":[{id:"direct-b",billId:"b",sourcePartyId:c.id,firmId:"main",sourceFirm:"Sri",date:"2026-12-01",no:"F1",cash:120,upi:80,amount:200},{id:"unknown",billId:"u",sourcePartyId:c.id,firmId:"main",cash:0,upi:0,unverifiedCredit:500}],
   "sales-returns":[{id:"ret",invoiceId:b.id,firmId:"main",customer:c.name,sourceFirm:"Sri",historicalReturn:true,date:"2026-12-20",status:"Refunded",refundAmount:30,refundMode:"Cash refund"},{id:"credit",invoiceId:b.id,firmId:"main",status:"Adjusted",creditAmount:100}],
   "crop-intakes":[{id:"crop",historicalTest:true,historicalCustomerId:c.id,firmId:"main",customer:c.name,sourceFirm:"ODCMS",cropPayouts:[{id:"pay",date:"2026-12-22",amount:300,mode:"Cash",reference:"CP1"}]},{id:"foreign",historicalTest:true,historicalCustomerId:other.id,firmId:"main",cropPayouts:[{id:"no",date:"2026-12-22",amount:999}]}]
 });
 const outgoing=[{id:"loan",date:"2026-12-01",sourceFirm:"Sri",given:1000,amount:920,mode:"Cash"},{id:"loan",date:"2026-12-01",sourceFirm:"Sri",given:1000,amount:920,mode:"Cash"}];
 const before=JSON.stringify(input),history=farmerPaymentHistory(input,c,outgoing);
 assert.deepEqual(farmerPaymentHistoryTotals(history),{paymentIn:{count:4,amount:800},paymentOut:{count:3,amount:1330}});
 assert.deepEqual(farmerPaymentHistoryTotals(scopedFarmerPaymentHistory(history,"current","Rabi 2026-27","ODCMS","")),{paymentIn:{count:0,amount:0},paymentOut:{count:1,amount:300}});
 assert.equal(history.filter(r=>r.type==="Bill payment").length,2);
 assert.equal(scopedFarmerPaymentHistory(history,"all","Rabi 2026-27","","return refund").length,1);
 assert.equal(JSON.stringify(input),before);
});

test("Lifetime payment KPI through today does not depend on invoice season, firm or invoice search",async()=>{
 const {farmerPaymentHistoryThrough,farmerPaymentHistoryTotals,scopedFarmerPaymentHistory}=await import("../src/features/agri/payment-workspace.ts");
 const make=(id,date,direction,amount,sourceFirm="Sri")=>({id,date,direction,amount,sourceFirm,reference:id,type:"Payment",mode:"Cash"});
 const all=[make("old","2024-02-01","in",100),make("last","2026-07-01","in",200),make("today","2027-01-01","out",50,"ODCMS"),make("future","2027-01-02","in",999),make("undated","","in",20)];
 const lifetime=farmerPaymentHistoryThrough(all,"2027-01-01");
 assert.deepEqual(farmerPaymentHistoryTotals(lifetime),{paymentIn:{count:3,amount:320},paymentOut:{count:1,amount:50}});
 assert.equal(scopedFarmerPaymentHistory(lifetime,"all","Rabi 2026-27","ODCMS","today").length,1);
 assert.deepEqual(farmerPaymentHistoryTotals(lifetime),{paymentIn:{count:3,amount:320},paymentOut:{count:1,amount:50}});
 assert.equal(all.length,5);
});

test("Distinct same-day same-value original alias invoice restores exact balance and existing receipt for every farmer",async()=>{
 const {reconcileSourceAliasBills,sourceDebitProjectionCurrent}=await import("../src/features/agri/vyapar-account-debits.ts");
 const c=party("verified","QA ACCOUNT",418804,{phone:"9876543210"});
 const base=invoice("base",c.name,"B100","2025-05-01",856676,856676);
 const same=invoice("same",c.name,"ODCMS1158","2025-09-12",1064,1064,"ODCMS");
 const alias=invoice("alias",c.name+" (BILLING ALIAS)","ODCMS1157","2025-09-12",1064,1064,"ODCMS",{sourceStatus:"Unpaid",phone:c.phone,lines:[{product:"Urea",qty:4,rate:266,gst:0}]});
 const receipts=[150000,150000,140000].map((amount,i)=>receipt("r"+i,c.name,c.id,"2026-06-18",amount));
 const rows=[srcRow(1,"2025-09-12","ODCMS1157",c.name,"Sale",1064,0,"",1064,"Unpaid"),srcRow(2,"2025-09-12","ODCMS1158",c.name,"Sale",1064,0,"",1064,"Unpaid")];
 const initial=store([c],[base,same,alias],receipts);
 const proof=refreshSourceAccountDebits(initial,archive(rows));
 assert.equal(sourceAccountDebitProof(proof,c,day),106400);
 const linked=reconcileSourceAliasBills(proof,at,day);
 assert.equal(linked["sales-invoices"][2].customer,c.name);
 assert.equal(linked["sales-invoices"][2].lines,alias.lines);
 const n=run(linked);
 assert.equal(sumDue(n),418804);
 assert.equal(n.receipts.reduce((s,r)=>s+r.sourceAutoAllocatedAmount,0),440000);
 assert.equal(n.customers,initial.customers);assert.equal(n.products,initial.products);assert.equal(n.receipts.length,3);
 assert.equal(reconcileSourceAliasBills(run(n),at,day),n);
 // Wrong phone and one rupee variance are not silently balanced.
 const wrong=refreshSourceAccountDebits(store([c],[base,same,{...alias,phone:"9876543211"}],receipts),archive(rows));
 assert.equal(sourceAccountDebitProof(wrong,c,day),null);
 const mismatch=refreshSourceAccountDebits(store([{...c,balance:c.balance+1}],[base,same,alias],receipts),archive(rows));
 assert.equal(reconcileSourceAliasBills(mismatch,at,day),mismatch);
 const upgraded=refreshSourceAccountDebits({...proof,[SOURCE_ACCOUNT_DEBITS]:[{...proof[SOURCE_ACCOUNT_DEBITS][0],version:1}]},archive(rows));
 assert.equal(sourceDebitProjectionCurrent(upgraded),true);
 assert.equal(sourceAccountDebitProof(upgraded,c,day),106400);
});
