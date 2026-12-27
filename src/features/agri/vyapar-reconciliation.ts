/** Read-only archive audit. Each amount is integer paise or null (not proved by
 * the source). This never modifies or posts invoices, receipts, stock or parties. */
import { column, normalizeParty, value, type ArchiveFile, type ArchiveRow, type ArchiveRole, type ArchiveSheet } from "./vyapar-archive-model";
import { projectHistoricalPayments, sourceDate } from "./vyapar-test-data";
import type { Row } from "./types";

type SourceFirm = "Sri Venkateswara" | "ODCMS";
type Breakdown = { sales:number; billed:number; paidSnapshot:number; invoiceDue:number; directPayment:number; paymentIn:number };
type Evidence = { role:ArchiveRole; workbook:string; hash:string; sheet:string; row:number };
export type ReconciliationIssue = Evidence & { code:string; message:string };
export type HistoricalAccountAudit = {
 id:string; name:string; source:Evidence; status:"tallied"|"review"|"unverified"; balance:number|null; payable:number|null;
 billed:number|null; paidSnapshot:number|null; invoiceDue:number|null; directPayment:number|null; paymentIn:number|null;
 unassignedPaymentIn:number; paymentInCount:number; firms:Record<SourceFirm,Breakdown>;
 invoiceDifference:number|null; eventDifference:number|null; paidDifference:number|null;
 issues:ReconciliationIssue[]; firmSplitUnverified:boolean;
};
export type HistoricalAudit = {
 accounts:HistoricalAccountAudit[]; issues:ReconciliationIssue[];
 complete:boolean; missing:string[]; tallied:number; review:number; unverified:number; unassignedFirmAccounts:number;
};
const newBreakdown=():Breakdown=>({sales:0,billed:0,paidSnapshot:0,invoiceDue:0,directPayment:0,paymentIn:0});
const sourceFirm=(f:ArchiveFile):SourceFirm=>f.role==="sri-sales"?"Sri Venkateswara":"ODCMS";
const evidence=(file:ArchiveFile,sheet:ArchiveSheet,row:ArchiveRow):Evidence=>({role:file.role,workbook:file.filename,hash:file.hash,sheet:sheet.name,row:row.row});
const issue=(source:Evidence,code:string,message:string):ReconciliationIssue=>({...source,code,message});
/** Unlike the existing display formatter, blank or corrupt money is not zero.
 * Explicit dashes are a source convention for a zero amount. */
export function historicalAuditPaise(raw:unknown):number|null {
 const s=String(raw??"").trim();
 if(!s)return null;
 if(s==="-"||s==="—")return 0;
 const signed=s.startsWith("(")&&s.endsWith(")")?"-"+s.slice(1,-1).trim():s;
 const normalized=signed.replace(/^([-+]?)₹\s*/,"$1");
 const grouped=normalized.match(/^[-+]?(\d[\d,]*)(?:\.\d{1,2}0*)?$/);
 if(!grouped)return null;
 const integer=grouped[1];
 if(integer.includes(",")&&!/^\d{1,3}(?:,\d{3})+$/.test(integer)&&!/^\d{1,2}(?:,\d{2})+,\d{3}$/.test(integer))return null;
 const n=Math.round(Number(normalized.replace(/,/g,""))*100);
 return Number.isSafeInteger(n)?n:null;
}
const channelPaise=(raw:string)=>raw.trim()===""?0:historicalAuditPaise(raw);
const firmLabel=(raw:unknown):SourceFirm|undefined=>{
 const s=normalizeParty(String(raw??""));
 return s==="sri venkateswara"||s==="sri venkateswara agro"?"Sri Venkateswara":s==="odcms"?"ODCMS":undefined;
};
export function auditHistoricalArchive(files:ArchiveFile[]):HistoricalAudit{
 const issues:ReconciliationIssue[]=[],missing:string[]=[];
 const unique=(role:ArchiveRole)=>{const list=files.filter(f=>f.role===role);if(list.length!==1){missing.push(list.length?"Multiple "+role+" source workbooks":role);return undefined}return list[0]};
 const parties=unique("parties"),sri=unique("sri-sales"),odcms=unique("odcms-sales"),transactions=unique("transactions");
 const partySheet=parties?.sheets.find(s=>s.name==="Party Report");
 if(parties&&!partySheet)missing.push("Party Report worksheet");
 const roleFiles=[sri,odcms].filter((f):f is ArchiveFile=>!!f);
 const saleSources=roleFiles.flatMap(f=>{const sheet=f.sheets.find(s=>s.name==="Sale Report");if(!sheet)missing.push(f.role+" Sale Report worksheet");return sheet?[{f,sheet}]:[]});
 if(sri&&odcms&&sri.hash&&sri.hash===odcms.hash)missing.push("Same workbook reused for two firm sources");
 const directColumns=saleSources.length===2&&saleSources.every(({sheet})=>column(sheet,"Cash")>=0&&column(sheet,"UPI")>=0);
 if(saleSources.length===2&&!directColumns)missing.push("Cash / UPI source columns");
 const accounts:HistoricalAccountAudit[]=[],byName=new Map<string,HistoricalAccountAudit[]>(),customerRows:Row[]=[];
 if(parties&&partySheet){
   const physical=new Map<number,number>();for(const r of partySheet.rows)physical.set(r.row,(physical.get(r.row)??0)+1);
   for(const r of partySheet.rows){
     const name=value(partySheet,r,"Name").trim(),source=evidence(parties,partySheet,r),balance=historicalAuditPaise(value(partySheet,r,"Receivable Balance")),payable=historicalAuditPaise(value(partySheet,r,"Payable Balance"));
     const id="audit-party-"+r.row+"-"+accounts.length;
     const a:HistoricalAccountAudit={id,name,source,status:"unverified",balance,payable,billed:0,paidSnapshot:0,invoiceDue:0,directPayment:0,paymentIn:0,unassignedPaymentIn:0,paymentInCount:0,firms:{"Sri Venkateswara":newBreakdown(),ODCMS:newBreakdown()},invoiceDifference:null,eventDifference:null,paidDifference:null,issues:[],firmSplitUnverified:false};
     if(!name)a.issues.push(issue(source,"missing-party-name","Party name missing; no sale or payment can be matched."));
     if(balance===null||payable===null)a.issues.push(issue(source,"invalid-party-balance","Receivable or payable balance missing / malformed."));
     if(physical.get(r.row)!==1)a.issues.push(issue(source,"duplicate-physical-party","The same physical master row occurs more than once."));
     accounts.push(a);const k=normalizeParty(name);const group=byName.get(k)??[];group.push(a);byName.set(k,group);
     customerRows.push({id,name,sourceName:name,firmId:"main",sourceImport:true});
   }
 }
 for(const group of byName.values())if(group.length>1)for(const a of group)a.issues.push(issue(a.source,"ambiguous-party","Duplicate normalized party name: no source history assigned."));
 const payment=projectHistoricalPayments(customerRows,transactions);
 if(transactions&&payment.summary.status!=="loaded")missing.push("Invalid All Transactions worksheet");
 // Map the verified source event to the audit account by source identity only.
 const accountId=new Map(accounts.map(a=>[a.id,a]));
 const receivedByDate=new Map<string,number>(); // same-day evidence, not inferred allocation
 for(const r of payment.receipts){
   const a=accountId.get(String(r.sourcePartyId));if(!a)continue;
   const amount=historicalAuditPaise(r.amount);if(amount===null){a.issues.push(issue({...a.source,role:"transactions",workbook:String(r.sourceWorkbook),hash:String(r.sourceHash),sheet:String(r.sourceSheet),row:Number(r.sourceRow)},"invalid-payment-amount","Payment amount overflow or invalid."));continue}
   a.paymentIn=(a.paymentIn??0)+amount;a.paymentInCount++;
   const firm=firmLabel(r.sourceFirm);if(firm)a.firms[firm].paymentIn+=amount;else{a.unassignedPaymentIn+=amount;a.firmSplitUnverified=true}
   const key=JSON.stringify([a.id,r.date,firm??"unassigned"]);receivedByDate.set(key,(receivedByDate.get(key)??0)+amount);
 }
 for(const r of payment.issues){
   // A known cancellation is excluded, not a candidate receipt. Other rejected
   // rows remain visible even if aggregate sums happen to match.
   if(r.issueCode==="inactive-type"&&/cancel|void|revers/i.test(String(r.sourceStatus)))continue;
   const src:Evidence={role:"transactions",workbook:String(r.sourceWorkbook),hash:String(r.sourceHash),sheet:String(r.sourceSheet),row:Number(r.sourceRow)};
   const finding=issue(src,String(r.issueCode),String(r.reason));const group=byName.get(normalizeParty(String(r.sourceName??"")))??[];
   if(group.length===1)group[0].issues.push(finding);else issues.push(finding);
 }
 for(const {f,sheet} of saleSources){
   const firm=sourceFirm(f),counts=new Map<string,number>(),physical=new Map<number,number>();
   for(const r of sheet.rows){const no=value(sheet,r,"Invoice No").trim().toLocaleLowerCase("en-IN");if(no)counts.set(no,(counts.get(no)??0)+1);physical.set(r.row,(physical.get(r.row)??0)+1)}
   for(const r of sheet.rows){
     const src=evidence(f,sheet,r),name=normalizeParty(value(sheet,r,"Party Name")),group=byName.get(name)??[];
     const flags=value(sheet,r,"Transaction Type")+" "+value(sheet,r,"Payment Status");
     if(/cancel|void|revers/i.test(flags))continue;
     if(group.length!==1||!name){issues.push(issue(src,group.length>1?"ambiguous-sale-party":"unmatched-sale-party","Sale does not identify a single imported party."));continue;}
     const a=group[0],b=a.firms[firm],no=value(sheet,r,"Invoice No").trim();
     if(!/^sale$/i.test(value(sheet,r,"Transaction Type").trim())){a.issues.push(issue(src,"non-sale-source-row","Non-sale source record requires review; it is not assumed to be sales revenue."));continue}
     const billDate=sourceDate(value(sheet,r,"Date"));if(!billDate)a.issues.push(issue(src,"invalid-sale-date","Sale date missing or invalid."));
     if(!no)a.issues.push(issue(src,"missing-invoice-number","Invoice number not recorded."));
     else if(counts.get(no.toLocaleLowerCase("en-IN"))!==1)a.issues.push(issue(src,"duplicate-firm-invoice","Repeated invoice number inside this source firm."));
     if(physical.get(r.row)!==1){a.issues.push(issue(src,"duplicate-physical-sale","The same physical sale row occurs more than once."));continue}
     const gross=historicalAuditPaise(value(sheet,r,"Total Amount")),paid=historicalAuditPaise(value(sheet,r,"Received/Paid Amount")),due=historicalAuditPaise(value(sheet,r,"Balance Due"));
     if(gross===null||paid===null||due===null||gross<0||paid<0||due<0){a.issues.push(issue(src,"invalid-sale-amount","Missing, malformed or negative recorded sale amount."));continue}
     b.sales++;b.billed+=gross;b.paidSnapshot+=paid;b.invoiceDue+=due;
     if(gross!==paid+due)a.issues.push(issue(src,"invoice-equation","Invoice total differs from recorded paid + due."));
     if(column(sheet,"Cash")<0||column(sheet,"UPI")<0)continue;
     const cash=channelPaise(value(sheet,r,"Cash")),upi=channelPaise(value(sheet,r,"UPI")),credit=channelPaise(value(sheet,r,"CREDIT"));
     if(cash===null||upi===null||credit===null||Math.min(cash,upi,credit)<0||cash+upi+credit>paid){a.issues.push(issue(src,"invalid-direct-payment","Cash / UPI / CREDIT columns conflict with recorded paid amount."));continue}
     if(credit>0)a.issues.push(issue(src,"unverified-credit-column","Custom CREDIT value is not evidence of a cash payment."));
     const direct=cash+upi;if(direct===0)continue;
     if(!billDate||!no||counts.get(no.toLocaleLowerCase("en-IN"))!==1||gross!==paid+due){a.issues.push(issue(src,"unverified-direct-payment","Direct payment cannot be uniquely tied to a valid original invoice."));continue}
     // Any same-day on-account receipt can overlap grouped/split direct receipts.
     // Do not double count just because source totals differ.
     if(receivedByDate.has(JSON.stringify([a.id,billDate,firm]))||receivedByDate.has(JSON.stringify([a.id,billDate,"unassigned"]))){a.issues.push(issue(src,"possible-direct-payment-overlap","A same-day Payment-In may overlap direct Cash / UPI; compare source records before counting both."));continue}
     b.directPayment+=direct;
   }
 }
 const complete=missing.length===0&&payment.summary.status==="loaded"&&directColumns;
 let tallied=0,review=0,unverified=0,unassignedFirmAccounts=0;
 for(const a of accounts){
   const rows=Object.values(a.firms);
   const sum=(k:keyof Breakdown)=>rows.reduce((n,b)=>n+b[k],0);
   a.billed=saleSources.length===2?sum("billed"):null;a.paidSnapshot=saleSources.length===2?sum("paidSnapshot"):null;a.invoiceDue=saleSources.length===2?sum("invoiceDue"):null;
   a.directPayment=directColumns?sum("directPayment"):null;a.paymentIn=payment.summary.status==="loaded"?a.paymentIn:null;
   // Duplicate master identity and any unparseable source amount cannot become
   // a zero-valued equation or an apparently reconciled balance.
   const identityUnverified=a.issues.some(i=>["missing-party-name","ambiguous-party","duplicate-physical-party","invalid-party-balance"].includes(i.code));
   const amountsUnverified=a.issues.some(i=>["invalid-sale-amount","duplicate-physical-sale","invalid-payment-amount","invalid-amount","conflicting-amount","missing-positive-amount","conflicting-direction"].includes(i.code));
   const sourceUnverified=a.issues.some(i=>["missing-invoice-number","duplicate-firm-invoice","invalid-sale-date","non-sale-source-row","invoice-equation","invalid-date","duplicate-source-row","inactive-type"].includes(i.code));
   const overlap=a.issues.some(i=>i.code==="possible-direct-payment-overlap"||i.code==="unverified-credit-column"||i.code==="invalid-direct-payment"||i.code==="unverified-direct-payment");
   const validTotals=[a.billed,a.paidSnapshot,a.invoiceDue,a.directPayment,a.paymentIn,a.balance].every(x=>x===null||Number.isSafeInteger(x));
   if(!validTotals)a.issues.push(issue(a.source,"amount-overflow","Source sums exceed safe integer precision."));
   if(identityUnverified||amountsUnverified||!validTotals){a.billed=null;a.paidSnapshot=null;a.invoiceDue=null;a.directPayment=null;a.paymentIn=null;}
   if(overlap)a.directPayment=null;
   if(!identityUnverified&&!amountsUnverified&&!sourceUnverified&&validTotals&&a.balance!==null&&a.invoiceDue!==null)a.invoiceDifference=a.balance-a.invoiceDue;
   if(complete&&!identityUnverified&&!amountsUnverified&&!sourceUnverified&&!overlap&&validTotals&&a.billed!==null&&a.paymentIn!==null&&a.directPayment!==null&&a.balance!==null&&a.paidSnapshot!==null){
     a.eventDifference=a.balance-(a.billed-a.paymentIn-a.directPayment);a.paidDifference=a.paidSnapshot-a.paymentIn-a.directPayment;
   }
   if(a.unassignedPaymentIn>0)unassignedFirmAccounts++;
   if(a.issues.length||a.invoiceDifference!==null&&a.invoiceDifference!==0||a.eventDifference!==null&&a.eventDifference!==0||a.paidDifference!==null&&a.paidDifference!==0){a.status="review";review++}
   else if(!complete||a.invoiceDifference===null||a.eventDifference===null||a.paidDifference===null){a.status="unverified";unverified++}
   else {a.status="tallied";tallied++}
 }
 return {accounts,issues,complete,missing,tallied,review,unverified,unassignedFirmAccounts};
}
