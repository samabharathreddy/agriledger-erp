import type {SourceReceiptBalance} from "./historical-receipt-scope";
import {finalizeReceiptAcknowledgement} from "./receipt-acknowledgement";
import {historicalSourceCredits} from "./historical-firm-balance";
import {cropIntakeOf,cropLinkedReceiptProblem,INTAKES} from "./crop-intake-model";
import {historicalLoanStates} from "./historical-loan";
import {loanPostingOf,loanReceiptReversalProblem} from "./loan-repayment";
import {dueOf,money,num,text,todayIso,totalsOf} from "./format";
import {ledgerBill,ledgerBillTotals,historicalLedgerCorrections,laterInterestDependsOnReceipt} from "./farmer-ledger-model";
import {isValidLedgerDate} from "./farmer-ledger-analytics";
import {paymentModes,duplicatePaymentReference,receiptFirm,receiptAttachments,receiptPossibleRepeat} from "./payment-receipt";
import {openInterestCharges,interestFirstPlan,type InterestPaymentLink} from "./interest-payments";
import {collectionAssessmentQuote,type CollectionInterestAssessmentInput} from "./payment-workspace";
import type {Row,Store} from "./types";

const round=(n:number)=>Math.round((n+1e-9)*100)/100;
const cents=(n:unknown)=>typeof n==="number"&&Number.isFinite(n)&&n>=0&&Math.abs(n*100-Math.round(n*100))<.00001;
const firmEq=(a:Row,b:Row)=>receiptFirm(a)===receiptFirm(b);
const active=(r:Row)=>r.status!=="Cancelled"&&r.status!=="Reversed";
const account=(store:Store,row:Row)=>{const matches=(store.customers??[]).filter(c=>c.sourceImport===true&&firmEq(c,row)&&text(c.name)===text(row.customer));return matches.length===1&&matches[0].id===row.historicalCustomerId?matches[0]:undefined;};
const billRows=(store:Store,customer:Row)=>(store["sales-invoices"]??[]).filter(b=>b.sourceImport===true&&firmEq(b,customer)&&b.customer===customer.name);
const dueKnown=(b:Row)=>cents(b.sourceDue)&&Number.isFinite(num(b.historicalAmountDelta))&&cents(num(b.historicalPaymentApplied))&&cents(num(b.historicalReturnDueReduction))&&Math.abs(dueOf(b)-ledgerBill(b).due)<.005;
const statusOf=(b:Row)=>dueOf(b)<=.005?"Paid":ledgerBill(b).settled>.005?"Partial":"Credit";
const history=(row:Row,what:string,by:string,at:string,details:string[]):Row=>({...row,history:[...(Array.isArray(row.history)?row.history:[]),{at,by,what,details}]});
export type HistoricalAllocation={invoiceId:string;no:string;sourceFirm:string;amount:number;dueBefore:number;dueAfter:number};
type Plan={problem:string;customer?:Row;principal?:HistoricalAllocation[];interestLinks?:InterestPaymentLink[];assessment?:Row;interest?:number;principalPaid?:number;other?:number;advance?:number;before?:number;after?:number;remainingInterest?:number;scopedInterestBefore?:number;scopedInterestAfter?:number;sourceBalance?:SourceReceiptBalance};

/** A missing external reference is allowed. Warn, rather than reject, when
 * the same day's digital payment may duplicate a previous receipt. */
export function historicalPossibleRepeat(store:Store,row:Row){return row.historicalTest===true&&receiptPossibleRepeat(store,row);}
/** Use recorded invoice balances only. Old Data posts a distinct test receipt,
 * not a forged allocation of any archived Vyapar receipt. */
export function historicalPaymentPlan(store:Store,row:Row,now=todayIso()):Plan{
 const fail=(problem:string):Plan=>({problem});
 if(row.historicalTest!==true||row.sourceImport===true)return fail("Choose an Old Data test payment.");
 const customer=account(store,row);
 if(!customer||typeof customer.balance!=="number"||!Number.isFinite(customer.balance))return fail("Choose a uniquely matched imported farmer account.");
 const amount=row.amount;
 if(!cents(amount)||num(amount)<=0)return fail("Enter a positive payment amount (up to two decimal places).");
 const date=text(row.date);
 if(!isValidLedgerDate(date)||date>now)return fail("Select a valid payment date, not in the future.");
 const crop=row.mode==="Crop settlement";
 if(!crop&&!paymentModes.includes(text(row.mode)))return fail("Select Cash, UPI, Card, Bank transfer or Cheque.");
 if(!crop&&historicalPossibleRepeat(store,row)&&row.historicalRepeatConfirmed!==true)return fail("Similar payment already recorded today. Confirm this is another genuine payment.");
 if(typeof row.no!=="string"||!row.no.trim()||[...(store.receipts??[]),...(store["receipt-reversals"]??[])].some(r=>r.id===row.id||firmEq(r,row)&&r.sourceImport!==true&&text(r.no).trim().toUpperCase()===text(row.no).trim().toUpperCase()))return fail("This receipt number is already recorded. Reopen Collect payment for a new number.");
 if(duplicatePaymentReference(store,row))return fail("This payment reference is already recorded.");
 const all=billRows(store,customer);
 // Exact IDs prevent duplicate archived bill numbers or source-firm names from crossing.
 const source=text(row.historicalSourceFirm), hasScope=Array.isArray(row.scopedBillIds)||!!text(row.againstInvoiceId)||!!source;
 const requested=Array.isArray(row.scopedBillIds)?row.scopedBillIds.map(text):text(row.againstInvoiceId)?[text(row.againstInvoiceId)]:undefined;
 if(requested&&(!requested.length||new Set(requested).size!==requested.length))return fail("Select one or more unique invoice numbers.");
 const relevant=all.filter(b=>!requested||requested.includes(b.id));
 if(requested&&(relevant.length!==requested.length||relevant.some(b=>!active(b)||!dueKnown(b)||!isValidLedgerDate(b.date)||text(b.date)>date||source&&text(b.sourceFirm)!==source)))return fail("A selected bill is missing, cancelled, outside the firm/date, or needs amount review.");
 const target=relevant.filter(b=>active(b)&&dueKnown(b)&&isValidLedgerDate(b.date)&&text(b.date)<=date&&(!source||text(b.sourceFirm)===source));
 if(crop&&!source)return fail("Select the source firm for the crop purchase.");
 const targetIds=new Set(target.map(b=>b.id));
 const assessments=Array.isArray(row.collectionInterestEntries)?row.collectionInterestEntries as CollectionInterestAssessmentInput[]:[];
 const priorSettlements=(store.settlements??[]).filter(s=>s.historicalTest===true),priorReceipts=(store.receipts??[]).filter(r=>r.historicalTest===true&&r.historicalCustomerId===customer.id);
 const checked=new Set<string>();
 const interestBillBreakdown:{id:string;no:string;sourceFirm:string;interest:number;method:string;terms:string;basis:string}[]=[];
 for(const a of assessments){
   const b=target.find(v=>v.id===a.invoiceId);
   if(!b||checked.has(b.id)||!cents(a.amount)||a.amount<=0||!cents(a.due)||Math.abs(a.due-dueOf(b))>.005)return fail("Review the selected bill interest and current due before saving.");
   checked.add(b.id);
   const quote=collectionAssessmentQuote(b,a,date,customer,priorReceipts,priorSettlements,store.products??[]).quote;
   if(quote.amount==null||quote.amount<=0||Math.abs(a.amount-quote.amount)>.005||a.mode!=="fixed"&&quote.label!=="Verified principal history"&&a.acceptCurrentDueEstimate!==true)return fail("Review and apply the agreed interest amount before saving.");
   interestBillBreakdown.push({id:b.id,no:text(b.no),sourceFirm:text(b.sourceFirm),interest:quote.amount,method:a.mode,terms:a.value,basis:quote.label});
 }
 const interest=round(interestBillBreakdown.reduce((n,b)=>n+b.interest,0)),before=num(customer.balance);
 const assessment:Row|undefined=interest>0?{id:"historical-interest:"+row.id,no:"Interest "+text(row.no),firmId:receiptFirm(row),customer:customer.name,historicalCustomerId:customer.id,sourceImport:false,historicalTest:true,historicalSourceFirm:source||([...new Set(interestBillBreakdown.map(b=>b.sourceFirm))].length===1?interestBillBreakdown[0].sourceFirm:""),date,receiptId:row.id,interest,interestBillBreakdown,status:"Posted",notes:"Test interest assessment: explicit reviewed current due or fixed amount; not a source history reconstruction."}:undefined;
 const charges=openInterestCharges(assessment?[...priorSettlements,assessment]:priorSettlements,priorReceipts,customer.name,receiptFirm(row));
 const scopedCharges=charges.filter(c=>targetIds.has(c.invoiceId)&&c.date<=date);
 const scopedDue=round(target.reduce((n,b)=>n+dueOf(b),0)+scopedCharges.reduce((n,c)=>n+c.due,0));
 const loans=historicalLoanStates(store,customer);
 if(loans.some(s=>s.problem))return fail("Review the exact cash lent balance before collecting.");
 const loanDue=round(loans.reduce((n,s)=>n+s.due,0));
 const sourceCredits=historicalSourceCredits(store,customer);
 if(sourceCredits.problem)return fail(sourceCredits.problem);
 const totalDue=round(before+interest),billAccountDue=Math.max(0,round(totalDue+sourceCredits.total-loanDue));
 if(crop){
   const v=(store[INTAKES]??[]).find(v=>v.id===row.cropIntakeId);
   if(!v||v.historicalTest!==true||v.historicalCustomerId!==customer.id||text(v.sourceFirm)!==source||!cropIntakeOf(v))return fail("Select a saved crop purchase for the same firm and farmer.");
   const expanded:Store={...store,customers:store.customers.map(c=>c.id===customer.id?{...c,balance:totalDue}:c),settlements:assessment?[assessment,...(store.settlements??[])]:store.settlements??[]};
   const cropIssue=cropLinkedReceiptProblem(expanded,row,now);
   if(cropIssue)return fail(cropIssue);
 }
 const maxPay=hasScope?Math.min(billAccountDue,scopedDue):billAccountDue;
 if(num(amount)>maxPay+.005&&(hasScope||loanDue>0||row.historicalAllowAdvance!==true))return fail(hasScope?"Amount exceeds the selected unpaid bills or account balance.":"Amount exceeds the account balance. Confirm an advance credit first.");
 const interestPlan=interestFirstPlan(scopedCharges,num(amount),target);
 let residual=round(Math.min(interestPlan.principalTender,Math.max(0,billAccountDue-interestPlan.interestPaid)));
 const principal:HistoricalAllocation[]=[];
 const ordered=target.slice().sort((a,b)=>text(a.date).localeCompare(text(b.date))||text(a.no).localeCompare(text(b.no))||a.id.localeCompare(b.id));
 for(const b of ordered){const due=round(dueOf(b)),take=round(Math.min(due,residual));if(take>0){principal.push({invoiceId:b.id,no:text(b.no),sourceFirm:text(b.sourceFirm),amount:take,dueBefore:due,dueAfter:round(due-take)});residual=round(residual-take);}if(residual<=0)break;}
 const principalPaid=round(principal.reduce((n,p)=>n+p.amount,0));
 // Explicit whole-account collection may clear a positive difference separately.
 // It must not invent an invoice allocation for missing original source data.
 const other=hasScope?0:round(Math.min(residual,Math.max(0,billAccountDue-interestPlan.interestPaid-principalPaid)));
 const advance=round(num(amount)-interestPlan.interestPaid-principalPaid-other);
 if(advance>.005&&(hasScope||loanDue>0||row.historicalAllowAdvance!==true))return fail("The remainder cannot be allocated to the selected bills. Use whole account or confirm an advance.");
 // Backdated receipts are allowed when independent of later postings. Never
 // consume a future interest charge or silently recalculate an issued receipt.
 const affected=new Set([...principal.map(a=>a.invoiceId),...interestPlan.links.map(a=>a.invoiceId),...interestBillBreakdown.map(a=>a.id)]);
 if(date<now){
   const later=[...priorReceipts,...(store.receipts??[]).filter(r=>r.sourceImport===true&&r.sourcePartyId===customer.id&&firmEq(r,customer))].filter(r=>active(r)&&text(r.date)>date);
   const laterCharge=charges.find(c=>c.date>date&&affected.has(c.invoiceId));
   const overlapping=later.find(r=>(Array.isArray(r.postedAllocations)&&r.postedAllocations.some(a=>affected.has(text(a.invoiceId))))||(Array.isArray(r.postedInterestAllocations)&&r.postedInterestAllocations.some(a=>affected.has(text(a.invoiceId))))||(Array.isArray(r.seasonDiscountAllocations)&&r.seasonDiscountAllocations.some(a=>affected.has(text(a.invoiceId)))));
   const laterReturn=(store["sales-returns"]??[]).find(r=>r.customer===customer.name&&firmEq(r,customer)&&active(r)&&text(r.date)>date&&affected.has(text(r.invoiceId)));
   const laterCorrection=all.find(b=>affected.has(b.id)&&num(b.historicalAmountDelta)!==0&&(()=>{const corrections=historicalLedgerCorrections(b).events;return !corrections.length||corrections.some(e=>e.date>date)})());
   if(laterReturn||laterCorrection)return fail("A later return or bill correction affects a selected bill. Review or reverse that adjustment first.");
   if(laterCharge||overlapping)return fail("A later payment or interest assessment already affects bill "+(laterCharge?.no??text(all.find(b=>affected.has(b.id))?.no))+". Review or reverse that linked transaction first; unrelated bills can still be collected.");
   if((other>0||advance>0)&&later.length)return fail("This backdated amount includes an unallocated balance or advance used by later account activity. Select the original bill or reconcile the account first.");
 }
 const after=round(totalDue-num(amount));
 const sourceBills=source?all.filter(b=>active(b)&&text(b.sourceFirm)===source):[];
 const sourceIds=new Set(sourceBills.map(b=>b.id));
 const sourceInterest=round(charges.filter(c=>sourceIds.has(c.invoiceId)).reduce((n,c)=>n+c.due,0));
 const sourcePrincipal=round(sourceBills.reduce((n,b)=>n+dueOf(b),0));
 const sourceBalance:SourceReceiptBalance|undefined=source&&sourceBills.length>0&&sourceBills.every(dueKnown)?{sourceFirm:source,previous:round(sourcePrincipal+sourceInterest-interest),payable:round(sourcePrincipal+sourceInterest),after:round(sourcePrincipal+sourceInterest-principalPaid-interestPlan.interestPaid),interestAfter:round(sourceInterest-interestPlan.interestPaid),creditAvailable:sourceCredits.availableByFirm.get(source)||0}:undefined;
 return {problem:"",customer,principal,interestLinks:interestPlan.links,assessment,interest,principalPaid,other,advance,before,after,sourceBalance,remainingInterest:round(charges.reduce((n,c)=>n+c.due,0)-interestPlan.interestPaid),scopedInterestBefore:round(scopedCharges.reduce((n,c)=>n+c.due,0)),scopedInterestAfter:round(scopedCharges.reduce((n,c)=>n+c.due,0)-interestPlan.interestPaid)};
}
export function historicalPaymentProblem(store:Store,row:Row,now=todayIso()){return historicalPaymentPlan(store,row,now).problem;}
export function postHistoricalPayment(store:Store,row:Row,by:string,at:string,now=todayIso()):Store{
 const p=historicalPaymentPlan(store,row,now);if(p.problem||!p.customer||!p.principal||!p.interestLinks)return store;
 const map=new Map(p.principal.map(a=>[a.invoiceId,a]));
 const customer=p.customer;
 const pendingReceipt=history({...((row.mode==="Crop settlement")?{cropIntakeId:row.cropIntakeId,paddySettlement:row.paddySettlement}:{}),id:row.id,no:row.no,firmId:receiptFirm(row),historicalTest:true,historicalCustomerId:customer.id,historicalSourceFirm:text(row.historicalSourceFirm),historicalRepeatConfirmed:row.historicalRepeatConfirmed===true,sourceImport:false,customer:customer.name,date:row.date,amount:num(row.amount),mode:text(row.mode),reference:text(row.reference),notes:text(row.notes),attachments:receiptAttachments(row.attachments),postedAt:at,status:"Paid",againstInvoice:text(row.againstInvoice),againstInvoiceId:text(row.againstInvoiceId),scopedBillIds:Array.isArray(row.scopedBillIds)?row.scopedBillIds:undefined,postedAllocations:p.principal,postedInterestAllocations:p.interestLinks,assessmentInterest:p.interest??0,principalPaid:p.principalPaid??0,sourceReceiptBalance:p.sourceBalance,interestPaid:round(p.interestLinks.reduce((n,l)=>n+l.amount,0)),otherDuePaid:p.other??0,unappliedAdvance:p.advance??0,balanceBefore:p.before,balanceAfter:p.after,totalDueBefore:round((p.before??0)+(p.interest??0)),interestDueAfter:p.remainingInterest,ledgerAllocation:[...p.principal.map(a=>({no:a.sourceFirm?a.no+" · "+a.sourceFirm:a.no,amount:a.amount})),...p.interestLinks.map(a=>({no:a.no+" · Interest",amount:a.amount})),...(num(p.other)>0?[{no:"Other source account due",amount:p.other}]:[]),...(num(p.advance)>0?[{no:"Advance (Cr)",amount:p.advance}]:[])]},row.mode==="Crop settlement"?"Crop settlement recorded":"Test receipt saved",by,at,[`${row.mode==="Crop settlement"?"Non-cash adjusted":"Received"}: ${money(row.amount)}`,`Account balance: ${money(p.before)} → ${money(p.after)}`,...p.principal.map(a=>`${a.no} (${a.sourceFirm||"source firm not recorded"}): ${money(a.dueBefore)} → ${money(a.dueAfter)}`),...(p.assessment?[`Interest assessment: ${money(p.interest)}`]:[]),...(row.historicalRepeatConfirmed===true?["Similar payment confirmed as a separate payment"]:[])]);
 const receipt=finalizeReceiptAcknowledgement(store,pendingReceipt,row.acknowledgementDraft);if(!receipt)return store;
 return {...store,receipts:[receipt,...(store.receipts??[])],customers:(store.customers??[]).map(c=>c===customer?history({...c,balance:p.after,originalImportedBalance:c.originalImportedBalance??c.balance},"Test collection posted",by,at,[`Receipt ${text(row.no)}`,`Account balance: ${money(p.before)} → ${money(p.after)}`]):c),"sales-invoices":(store["sales-invoices"]??[]).map(b=>{const a=map.get(b.id);if(!a)return b;const updated={...b,historicalPaymentApplied:round(num(b.historicalPaymentApplied)+a.amount),...(row.mode==="Crop settlement"?{historicalCropApplied:round(num(b.historicalCropApplied)+a.amount)}:{})};return history({...updated,status:statusOf(updated)},"Test payment applied",by,at,[`Receipt ${text(row.no)} · ${money(a.amount)}`,`Invoice due: ${money(a.dueBefore)} → ${money(a.dueAfter)}`]);}),...(p.assessment?{settlements:[history(p.assessment,"Test interest assessed",by,at,[`Interest ${money(p.interest)}`]),...(store.settlements??[])]}:{})};
}
export function historicalReceiptReversalProblem(store:Store,receipt:Row):string{
 if(receipt.historicalTest!==true||receipt.sourceImport===true||!active(receipt)||!(store.receipts??[]).some(r=>r.id===receipt.id&&r.historicalTest===true))return "Only a saved Old Data test receipt can be reversed.";
 const customer=account(store,receipt);
 if(!customer)return "The original imported farmer account could not be matched.";
 if(loanPostingOf(receipt))return loanReceiptReversalProblem(store,receipt);
 if(receipt.cropIntakeId){const v=(store[INTAKES]??[]).find(r=>r.id===receipt.cropIntakeId);if(!v||v.status==="Reversed"||v.status==="Cancelled"||v.historicalCustomerId!==customer.id||v.sourceFirm!==receipt.historicalSourceFirm)return "Linked crop purchase needs review."; }
 if(!Array.isArray(receipt.postedAllocations)||!Array.isArray(receipt.postedInterestAllocations)||!cents(receipt.amount))return "The test receipt does not have an exact posting record.";
 const principal=receipt.postedAllocations as HistoricalAllocation[],links=receipt.postedInterestAllocations as InterestPaymentLink[];
 const total=round(principal.reduce((n,a)=>n+num(a.amount),0)+links.reduce((n,a)=>n+num(a.amount),0)+num(receipt.otherDuePaid)+num(receipt.unappliedAdvance));
 if(Math.abs(total-num(receipt.amount))>.005)return "The receipt allocations do not reconcile to the original payment.";
 if(num(receipt.unappliedAdvance)>Math.max(0,-num(customer.balance))+.005)return "This advance credit has already been used; reverse the dependent transaction first.";
 const ids=new Set<string>();
 for(const a of principal){
   const b=billRows(store,customer).find(b=>b.id===a.invoiceId);
   if(ids.has(a.invoiceId)||!b||!active(b)||!cents(a.amount)||a.sourceFirm!==text(b.sourceFirm)||num(b.historicalPaymentApplied)+.005<a.amount||dueOf(b)+a.amount>Math.max(0,totalsOf(b).total-num(b.returnedAmount))+.005)return "A linked bill was cancelled, returned or adjusted. Review that transaction before reversing its payment.";
   ids.add(a.invoiceId);
 }
 if(laterInterestDependsOnReceipt(store,receipt,new Set(principal.map(a=>a.invoiceId))))return "A later interest assessment depends on this bill balance. Reverse that assessment first.";
 const charges=openInterestCharges((store.settlements??[]).filter(s=>s.historicalTest===true),(store.receipts??[]).filter(r=>r.historicalTest===true&&r.historicalCustomerId===customer.id),receipt.customer,receiptFirm(receipt));
 if(links.some(a=>!cents(a.amount)||a.amount<=0||!charges.some(c=>c.settlementId===a.settlementId&&c.invoiceId===a.invoiceId&&c.paid+.005>=a.amount))||new Set(links.map(a=>JSON.stringify([a.settlementId,a.invoiceId]))).size!==links.length)return "A linked interest assessment is missing or changed. Review before reversal.";
 const own=(store.settlements??[]).filter(s=>s.historicalTest===true&&s.receiptId===receipt.id&&active(s)&&s.customer===customer.name&&firmEq(s,customer));
 if(receipt.seasonSettlement){
   const snap=receipt.seasonSettlement as {discount:number;writtenOff:number;promiseDate:string};
   const discount=Array.isArray(receipt.seasonDiscountAllocations)?receipt.seasonDiscountAllocations as (HistoricalAllocation&{discount:number})[]:[];
   if(own.length!==1||own[0].historicalSeasonClosure!==true||round(discount.reduce((n,a)=>n+a.amount,0))!==round(num(snap.discount)+num(snap.writtenOff)))return "Season settlement allocation needs review.";
   if(text(customer.promiseDate)!==text(snap.promiseDate)||(store.receipts??[]).some(r=>r.id!==receipt.id&&r.historicalCustomerId===customer.id&&r.seasonSettlement&&active(r)&&text(r.postedAt)>text(receipt.postedAt)))return "Reverse the later season settlement or promise change first.";
   for(const a of discount){const b=billRows(store,customer).find(b=>b.id===a.invoiceId),paid=principal.find(p=>p.invoiceId===a.invoiceId)?.amount??0;if(!b||!active(b)||!cents(a.amount)||!cents(a.discount)||a.discount>a.amount||text(b.sourceFirm)!==a.sourceFirm||num(b.settlementDiscount)+.005<a.discount||num(b.settlementWriteOff)+.005<a.amount-a.discount||num(b.historicalPaymentApplied)+.005<a.amount+paid||dueOf(b)+a.amount+paid>ledgerBill(b).billed+.005)return "A linked season bill has changed. Review it before reversing.";}
 }
 if(num(receipt.assessmentInterest)>0&&(own.length!==1||Math.abs(num(own[0].interest)-num(receipt.assessmentInterest))>.005))return "The original test interest assessment is missing.";
 if(own.length&&(store.receipts??[]).some(r=>r.id!==receipt.id&&active(r)&&Array.isArray(r.postedInterestAllocations)&&r.postedInterestAllocations.some(a=>a.settlementId===own[0].id)))return "Reverse later payments on this interest assessment first.";
 return "";
}
export function reverseHistoricalReceipt(store:Store,receipt:Row,by:string,at:string):Store{
 if(historicalReceiptReversalProblem(store,receipt))return store;
 const customer=account(store,receipt)!;
 const principal=receipt.postedAllocations as HistoricalAllocation[],map=new Map(principal.map(a=>[a.invoiceId,a]));
 const snap=receipt.seasonSettlement as {discount:number;writtenOff:number;priorPromiseDate:string;priorLastSettled:string}|undefined;
 const discountMap=new Map((Array.isArray(receipt.seasonDiscountAllocations)?receipt.seasonDiscountAllocations as (HistoricalAllocation&{discount:number})[]:[]).map(a=>[a.invoiceId,a]));
 const after=round(num(customer.balance)+num(receipt.amount)-num(receipt.assessmentInterest)+num(snap?.discount)+num(snap?.writtenOff));
 const archive=history({...receipt,status:"Reversed",reversedAt:at,reversedBy:by},"Test receipt reversed",by,at,[`Restored account balance: ${money(customer.balance)} → ${money(after)}`]);
 return {...store,receipts:(store.receipts??[]).filter(r=>r.id!==receipt.id),"receipt-reversals":[archive,...(store["receipt-reversals"]??[])],customers:(store.customers??[]).map(c=>c===customer?history({...c,balance:after,...(snap?{promiseDate:snap.priorPromiseDate,lastSettled:snap.priorLastSettled}:{})},"Test receipt reversed",by,at,[`Receipt ${text(receipt.no)}`,`Account balance: ${money(c.balance)} → ${money(after)}`]):c),"sales-invoices":(store["sales-invoices"]??[]).map(b=>{const a=map.get(b.id),d=discountMap.get(b.id);if(!a&&!d)return b;const old=dueOf(b),updated={...b,historicalPaymentApplied:round(num(b.historicalPaymentApplied)-num(a?.amount)-num(d?.amount)),...(d?{settlementDiscount:round(num(b.settlementDiscount)-d.discount),settlementWriteOff:round(num(b.settlementWriteOff)-d.amount+d.discount)}:{}),...(receipt.mode==="Crop settlement"?{historicalCropApplied:round(Math.max(0,num(b.historicalCropApplied)-num(a?.amount)))}:{})};return history({...updated,status:statusOf(updated)},"Test payment reversed",by,at,[`Receipt ${text(receipt.no)}`,`Invoice due: ${money(old)} → ${money(dueOf(updated))}`]);}),settlements:(store.settlements??[]).map(s=>s.historicalTest===true&&s.receiptId===receipt.id&&active(s)?history({...s,status:"Reversed",reversedAt:at,reversedBy:by},"Test interest assessment reversed",by,at,["Linked test receipt reversed"]):s)};
}
