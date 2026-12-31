import type { Row, Store } from "./types";
import { text, num, addDays } from "./format";
import { isValidLedgerDate } from "./farmer-ledger-analytics";
import { isPaddyReceipt } from "./paddy-settlement";
import { isHistoricalPaymentIn } from "./vyapar-test-data";
import { paddyPurchaseEvents } from "./farmer-paddy-tonnes";

export const PLANS = "collection-plans";
export type PlanKind = "payment" | "paddy";
export type PlanEvent = { id:string; customerId:string; date:string; amount:number; reference:string; sourceFirm:string };
export const planActive = (p:Row) => p.status !== "Cancelled";
export const firmKey = (p:Row) => text(p.firmId)||"main";
export const roundPlan = (n:number,kind:PlanKind) => Math.round(n*(kind==="payment"?100:1000000))/(kind==="payment"?100:1000000);
export function planRange(day:string,view:"Day"|"Week"|"Month") {
 if(view==="Day")return {from:day,to:day};
 if(view==="Month"){const d=new Date(day+"T00:00:00Z");return {from:day.slice(0,7)+"-01",to:new Date(Date.UTC(d.getUTCFullYear(),d.getUTCMonth()+1,0)).toISOString().slice(0,10)};}
 const weekday=(new Date(day+"T00:00:00Z").getUTCDay()+6)%7;
 const from=addDays(day,-weekday);return {from,to:addDays(from,6)};
}
/** Only recorded monetary receipts. No crop settlement, waiver, credit or bill payment guesses. */
export function paymentPlanEvents(store:Store):PlanEvent[]{
 const farmers=store.customers??[],byId=new Map(farmers.map(f=>[f.id,f])),byName=new Map<string,Row[]>();
 for(const f of farmers){const key=firmKey(f)+"\0"+text(f.name);byName.set(key,[...(byName.get(key)??[]),f]);}
 const seen=new Set<string>();
 const reversed=new Set((store["receipt-reversals"]??[]).map(r=>r.id));
 return (store.receipts??[]).flatMap(r=>{
  const source=isHistoricalPaymentIn(r);
  // Split billing labels record the exact cash and UPI legs; credit is not
  // received. Verify both legs against the receipt itself, including older
  // valid records that pre-date allocation metadata.
  const split=text(r.mode).match(/^Split \(Cash ₹\s*([\d,]+(?:\.\d{1,2})?) \+ UPI ₹\s*([\d,]+(?:\.\d{1,2})?)(?: \+ Credit ₹\s*[\d,]+(?:\.\d{1,2})?)?\)$/i);
  const splitPaise=split?Math.round(Number(split[1].replace(/,/g,""))*100)+Math.round(Number(split[2].replace(/,/g,""))*100):0;
  const allocationValid=!Array.isArray(r.postedAllocations)||r.postedAllocations.length===0||Math.round(r.postedAllocations.reduce((n,a)=>n+num(a.amount),0)*100)===Math.round(num(r.amount)*100);
  const billingSplit=!!split&&splitPaise>0&&splitPaise===Math.round(num(r.amount)*100)&&allocationValid;
  if(seen.has(r.id)||reversed.has(r.id)||["cancelled","canceled","reversed","void","draft","deleted"].includes(text(r.status).toLowerCase())||!isValidLedgerDate(r.date)||isPaddyReceipt(r)||r.loanId||r.sourceImport===true&&!source||!source&&!billingSplit&&!["cash","upi","bank transfer","cheque","card","online","bank","neft","rtgs","imps"].includes(text(r.mode).toLowerCase())||!Number.isFinite(Number(r.amount))||num(r.amount)<=0)return [];
  const exact=text(r.historicalCustomerId)||text(r.customerId)||text(r.sourcePartyId),candidates=byName.get(firmKey(r)+"\0"+text(r.customer))??[],f=exact?byId.get(exact):candidates.length===1?candidates[0]:undefined;
  if(!f||firmKey(f)!==firmKey(r)||text(f.name)!==text(r.customer)||f.sourceImport===true&&!exact)return [];
  seen.add(r.id);return [{id:r.id,customerId:f.id,date:text(r.date),amount:roundPlan(num(r.amount),"payment"),reference:text(r.no)||r.id,sourceFirm:text(r.historicalSourceFirm)||text(r.sourceFirm)||(source?"Source firm not recorded":firmKey(r))}];
 });
}
export function linkedPlanEvents(plan:Row,events:PlanEvent[],plans:Row[]):PlanEvent[]{
 const ids=Array.isArray(plan.eventIds)?new Set(plan.eventIds.map(text)):new Set<string>();
 const claimed=new Set(plans.filter(p=>p.id!==plan.id&&planActive(p)&&p.kind===plan.kind).flatMap(p=>Array.isArray(p.eventIds)?p.eventIds.map(text):[]));
 return events.filter(e=>ids.has(e.id)&&!claimed.has(e.id)&&e.customerId===plan.customerId&&(!text(plan.sourceFirm)||e.sourceFirm===plan.sourceFirm));
}
export function planProgress(plan:Row,events:PlanEvent[],plans:Row[],today:string){
 const kind=plan.kind as PlanKind,target=num(plan.amount),actual=roundPlan(linkedPlanEvents(plan,events,plans).reduce((n,e)=>n+e.amount,0),kind),pending=roundPlan(Math.max(0,target-actual),kind);
 const status=!planActive(plan)?"Cancelled":pending<=0?"Completed":text(plan.date)<today?(actual>0?"Partly missed":"Missed"):actual>0?"Partial":plan.inPickup===true&&kind==="paddy"?"In pickup":plan.date===today?"Due today":"Scheduled";
 return {target,actual,pending,status};
}
export function planProblem(plan:Row,store:Store,events:PlanEvent[]){
 const farmer=(store.customers??[]).find(f=>f.id===plan.customerId&&firmKey(f)===firmKey(plan));
 if(!farmer||text(farmer.name).trim().toLowerCase()==="walk-in customer")return "Select a named farmer.";
 if(plan.kind!=="payment"&&plan.kind!=="paddy")return "Choose a plan type.";
 if(!isValidLedgerDate(plan.date))return "Choose a valid date.";
 const amount=Number(plan.amount),kind=plan.kind as PlanKind;
 if(!Number.isFinite(amount)||amount<=0||amount>1e9||Math.abs(amount-roundPlan(amount,kind))>1e-8)return kind==="payment"?"Enter a positive amount, up to two decimals.":"Enter positive tonnes, up to six decimals.";
 if(plan.start&&!/^([01]\d|2[0-3]):[0-5]\d$/.test(text(plan.start))||plan.end&&!/^([01]\d|2[0-3]):[0-5]\d$/.test(text(plan.end))||plan.end&&(!plan.start||text(plan.end)<text(plan.start)))return "Check the time window.";
 const plans=store[PLANS]??[];
 if(plans.some(p=>p.id!==plan.id&&planActive(p)&&p.kind===kind&&p.customerId===plan.customerId&&p.date===plan.date&&firmKey(p)===firmKey(plan)))return "A plan already exists for this farmer, type and day. Edit it instead.";
 const ids=Array.isArray(plan.eventIds)?plan.eventIds.map(text):[];
 if(new Set(ids).size!==ids.length||linkedPlanEvents(plan,events,plans).length!==ids.length)return "Select available recorded transactions for this farmer only.";
 return "";
}

/** The same read-only event source is used by the store validator and planner. */
export function plannerEvents(store:Store,kind:PlanKind,firm:string,bulkTest:boolean,workspace:"old"|"new"="new"):PlanEvent[]{
 if(kind==="payment"){const ids=new Set((store.customers??[]).filter(f=>firmKey(f)===firm).map(f=>f.id));return paymentPlanEvents(store).filter(e=>ids.has(e.customerId));}
 return paddyPurchaseEvents(store,{workspace,firmId:firm,bulkTest}).map(e=>({id:e.id,customerId:e.customerId,date:e.date,amount:e.kg/1000,reference:e.no||e.reference||e.recordId,sourceFirm:e.sourceFirm||e.firmId}));
}
