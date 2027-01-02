import {num,text} from "./format";
import type {Row,Store} from "./types";
import {isHistoricalPaymentIn} from "./vyapar-test-data";
import {historicalDirectPayments} from "./vyapar-direct-payments";
import {sourceAccountDebits} from "./vyapar-account-debits";
import {historicalLedgerCorrections,ledgerChronologicalCompare,ledgerPostingTime} from "./farmer-ledger-model";
import {historicalCancellationOf} from "./historical-cancel";
import {historicalLoanMatches} from "./historical-loan";
import {loanPostingOf} from "./loan-repayment";
import {groupedReceiptInterest} from "./ledger-interest";
import {returnLedgerCredit} from "./return-plan";
import {receiptPrintData,type ReceiptPrintData} from "./receipt-print-model";
import {receiptFirmDisplay,isActiveReceipt} from "./payment-in-register-model";

/** Match the displayed ledger's reconstruction, not a fabricated original
 * receipt snapshot. No change to records, allocations or account balances. */
export function receiptAccountView(row:Row,store:Store):ReceiptPrintData{
 const data=receiptPrintData(row);
 if(data.snapshot||!isActiveReceipt(row))return data;
 const source=isHistoricalPaymentIn(row),firm=(r:Row)=>text(r.firmId)||"main",firmId=firm(row);
 const candidates=(store.customers??[]).filter(p=>firm(p)===firmId&&p.name===row.customer);
 const identity=text(row.sourcePartyId||row.historicalCustomerId||row.customerId);
 const c=identity?(store.customers??[]).find(p=>p.id===identity&&firm(p)===firmId):candidates.length===1?candidates[0]:undefined;
 if(!c||c.name!==row.customer||source&&c.sourceImport!==true||typeof c.balance!=="number"||!Number.isFinite(c.balance)||candidates.length!==1||c.sourceImport===true&&!source&&row.historicalTest!==true)return data;
 const party=(r:Row)=>firm(r)===firm(c)&&r.customer===c.name;
 const receipts=(store.receipts??[]).filter(r=>party(r)&&(isHistoricalPaymentIn(r)?r.sourcePartyId===c.id:r.historicalTest===true?r.historicalCustomerId===c.id:c.sourceImport!==true&&(!r.customerId||r.customerId===c.id))&&isActiveReceipt(r));
 if(receipts.filter(r=>r.id===row.id).length!==1)return data;
 const sales=(store["sales-invoices"]??[]).filter(party);
 const settlements=(store.settlements??[]).filter(party);
 const direct=historicalDirectPayments(store,c),interest=groupedReceiptInterest(settlements,receipts);
 type E={id:string;date:string;row:Row;debit:number;credit:number};
 const entries:E[]=[];
 const add=(id:string,r:Row,debit:number,credit:number,d=text(r.date))=>entries.push({id,date:d,row:r,debit,credit});
 for(const b of sales){
  const cancel=historicalCancellationOf(b),inactive=b.status==="Cancelled"&&!cancel,correction=historicalLedgerCorrections(b);
  add("bill-"+b.id,b,inactive?0:correction.originalDebit,inactive?0:num(direct.byBill.get(b.id)?.amount));
  if(!inactive)for(const e of correction.events)add("edit-"+e.id,{...b,postedAt:e.at,historicalCorrectionEvent:true},Math.max(0,e.delta),Math.max(0,-e.delta),e.date);
  if(cancel)add("cancel-"+cancel.id,{...b,postedAt:cancel.at,historicalCorrectionEvent:true},0,cancel.ledgerAmount,cancel.date);
 }
 for(const r of receipts)add("pay-"+r.id,r,(loanPostingOf(r)?.newInterest??0)+(interest.byReceipt.get(r.id)?.amount??0),num(r.amount));
 for(const r of sourceAccountDebits(store,c))add("source-"+r.id,r,num(r.amount),0);
 for(const r of store["sales-returns"]??[])if(party(r))add("ret-"+r.id,r,0,returnLedgerCredit(r));
 for(const r of store["cash-advances"]??[])if(party(r)&&r.status!=="Cancelled"&&r.status!=="Reversed"&&(c.sourceImport===true?(historicalLoanMatches(r,c)||r.sourceImport===true&&r.sourcePartyId===c.id):r.sourceImport!==true&&r.historicalTest!==true))add("cash-"+r.id,r,num(r.amount),0);
 for(const r of settlements)if(r.status!=="Reversed"&&r.status!=="Cancelled"){
  if(num(r.interest)>0&&!interest.grouped.has(r.id))add("int-"+r.id,r,num(r.interest),0);
  if(num(r.discount)+num(r.writtenOff)>0)add("dis-"+r.id,r,0,num(r.discount)+num(r.writtenOff));
 }
 if(entries.some(e=>!/^\d{4}-\d{2}-\d{2}$/.test(e.date)||!Number.isFinite(e.debit)||!Number.isFinite(e.credit)))return data;
 entries.sort(ledgerChronologicalCompare);
 const i=entries.findIndex(e=>e.id==="pay-"+row.id);if(i<0)return data;
 const cents=(v:number)=>Math.round(v*100);
 const target=entries[i],after=cents(c.balance)-entries.slice(i+1).reduce((n,e)=>n+cents(e.debit)-cents(e.credit),0);
 const before=after-cents(target.debit)+cents(target.credit);
 if(!Number.isSafeInteger(before)||!Number.isSafeInteger(after))return data;
 const sameDate=entries.some((e,j)=>j!==i&&e.date===target.date&&(e.credit!==0||e.debit!==0)&&(ledgerPostingTime(e.row)===null||ledgerPostingTime(target.row)===null));
 return {...data,previous:before/100,remaining:after/100,ledgerCalculated:true,ledgerDateOrderUncertain:sameDate};
}
export function receiptLedgerBalanceNote(data:ReceiptPrintData){
 return data.ledgerCalculated?"Balances calculated from the account ledger, not an original receipt snapshot."+(data.ledgerDateOrderUncertain?" Same-day order is not verified.":""):"";
}

/** Evidence-backed allocation names for the screen and print. Keep the
 * recorded issuing firm distinct from the firms whose bills were settled. */
export function receiptFirmNames(row:Row,store:Store){
 const f=receiptFirmDisplay(row,store.firms??[],text(store.shop?.[0]?.shopName));
 if(f.firm==="Multiple firms"){
  const names=[...new Set((Array.isArray(row.postedAllocations)?row.postedAllocations:[]).map(a=>text(a.sourceFirm).trim()).filter(Boolean))];
  return {...f,names,label:names.join(" / ")||f.firm};
 }
 return {...f,names:f.firm==="Not recorded"?[]:[f.firm],label:f.firm};
}

/** Never select the active firm's bank/signature for an unidentified receipt.
 * Where a payment settled multiple firms, identify each linked firm and its
 * configured contact details instead of implying a single issuing business. */
export function receiptShopView(store:Store,row:Row):Row{
 const shops=store.shop??[],names=receiptFirmNames(row,store);
 // An explicit source alias takes precedence. The only built-in compatibility
 // alias is the exact source name used by the original Sri Venkateswara import.
 const match=(name:string)=>{const n=name.trim().toLowerCase();const matches=shops.filter(s=>{const explicit=text(s.sourceFirm).trim().toLowerCase(),profileName=text(s.shopName||s.name).trim().toLowerCase(),legal=text(s.gstLegalName).trim().toLowerCase();if(explicit&&explicit!==n)return false;return explicit===n||profileName===n||legal===n||(!explicit&&n==="sri venkateswara"&&profileName==="sri venkateswara agro");});return matches.length===1?matches[0]:undefined;};
 if(row.sourceImport===true||row.historicalTest===true){
  const explicit=text(row.historicalSourceFirm||row.sourceFirm).trim();
  if(explicit){const profile=match(explicit);return profile?{...profile,shopName:text(profile.shopName)||explicit,signature:undefined}:{id:"receipt-source",shopName:explicit};}
  if(names.names.length===1){
   const profile=match(names.names[0]);
   // A linked firm is not necessarily the issuer. Omit bank/QR/signature.
   return {id:"linked-receipt",firmId:"unknown-receipt-firm",shopName:text(profile?.shopName)||names.names[0],logo:profile?.logo,address:profile?.gstAddress||profile?.registeredAddress||profile?.address,town:profile?.town,district:profile?.district,state:profile?.state,pin:profile?.pin,phone:profile?.phone,email:profile?.email,receiptFirmNote:"Linked firm; original issuing firm not recorded."};
  }
  if(names.names.length>1){
   const profiles=names.names.map(name=>({name,profile:match(name)}));
   const logos=profiles.map(p=>text(p.profile?.logo));
   const logo=logos.every(v=>v&&v===logos[0])?logos[0]:undefined;
   return {id:"multi-receipt",firmId:"unknown-receipt-firm",shopName:names.label,logo,receiptFirmNote:"Payment allocated across these firms; issuing firm not recorded.",receiptLinkedProfiles:profiles.filter(p=>p.profile).map(p=>({name:p.name,profile:p.profile}))};
  }
  return {id:"receipt-source",firmId:"unknown-receipt-firm",shopName:"Firm not recorded"};
 }
 const id=text(row.firmId)||"main",matches=shops.filter(s=>(text(s.firmId)||"main")===id);
 return matches.length===1?matches[0]:{id:"receipt-firm",firmId:id,shopName:text((store.firms??[]).find(f=>f.id===id)?.name)||"Firm not recorded"};
}
export function receiptLinkedShopLines(shop:Row|undefined,options:{showAddress?:boolean;showPhone?:boolean;showEmail?:boolean}={}):string[]{
 if(!Array.isArray(shop?.receiptLinkedProfiles))return [];
 return shop.receiptLinkedProfiles.flatMap(({name,profile})=>{
   if(!profile)return [];
   const contact=[options.showAddress!==false?text(profile.gstAddress||profile.registeredAddress)||[profile.address,profile.town,profile.district,profile.state,profile.pin].map(text).filter(Boolean).join(", "):"",options.showPhone!==false&&profile.phone?"Phone: "+text(profile.phone):"",options.showEmail!==false&&profile.email?"Email: "+text(profile.email):""].filter(Boolean);
   return contact.length?[text(name)+": "+contact.join(" | ")]:[];
 });
}

/** The active data scope remains unchanged. Only configured profiles from the
 * same workspace are added so a linked receipt can identify another firm. */
export function receiptPrintStore(scoped:Store,all?:Store):Store{
 const mine=scoped.shop??[],other=(all?.shop??[]).filter(r=>!mine.some(s=>s.id===r.id&&(text(s.firmId)||"main")===(text(r.firmId)||"main")));
 return other.length?{...scoped,shop:[...mine,...other]}:scoped;
}
