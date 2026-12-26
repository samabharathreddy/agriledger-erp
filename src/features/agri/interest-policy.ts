import { ledgerBillClass } from "./inside-ledger-ui";
import type { Row, Store } from "./types";
import { text } from "./format";
export type InterestCategory="Fertilizer"|"Pesticide"|"Seed";
export type InterestRule="all"|"none"|"select";
export type InterestPolicy=Record<InterestCategory,InterestRule>;
export const INTEREST_CATEGORIES:InterestCategory[]=["Fertilizer","Pesticide","Seed"];
export const NO_INTEREST_POLICY:InterestPolicy={Fertilizer:"none",Pesticide:"none",Seed:"none"};
export const FARMER_SHOP_POLICY:InterestPolicy={Fertilizer:"all",Pesticide:"none",Seed:"select"};
export const isInterestPolicy=(raw:unknown):raw is InterestPolicy=>!!raw&&typeof raw==="object"&&INTEREST_CATEGORIES.every(k=>["all","none","select"].includes((raw as InterestPolicy)[k]));
export function firmInterestPolicy(store:Store,firm:string):InterestPolicy{
 const row=(store["interest-policies"]??[]).find(r=>(text(r.firmId)||"main")===firm);
 return isInterestPolicy(row?.policy)?row.policy:{...NO_INTEREST_POLICY};
}
export function interestEligibility(bill:Row,products:Row[],policy:InterestPolicy,selectedIds:string[]){
 const category=ledgerBillClass(bill,products);
 if(category==="Mixed"||category==="Unclassified")return {category,eligible:false,reason:"Mixed/unknown category — verify and separate before charging"};
 const rule=policy[category as InterestCategory]??"none";
 return {category,eligible:rule==="all"||rule==="select"&&selectedIds.includes(bill.id),reason:rule==="all"?"Eligible by category":rule==="select"?(selectedIds.includes(bill.id)?"Selected bill":"Not selected"):"No interest for category"};
}

export type CategoryInterestTerm={rate:string;period:"Monthly"|"Annual";start:string};
export type CategoryInterestTerms=Record<InterestCategory,CategoryInterestTerm>;
export const blankCategoryTerms=():CategoryInterestTerms=>({Fertilizer:{rate:"",period:"Monthly",start:""},Seed:{rate:"",period:"Monthly",start:""},Pesticide:{rate:"",period:"Monthly",start:""}});
export function readCategoryTerms(raw:unknown,defaultStart=""):CategoryInterestTerms{
 const out=blankCategoryTerms();
 for(const c of INTEREST_CATEGORIES){const t=raw&&typeof raw==="object"?(raw as Partial<CategoryInterestTerms>)[c]:undefined;
  out[c]={rate:typeof t?.rate==="string"?t.rate:"",period:t?.period==="Annual"?"Annual":"Monthly",start:typeof t?.start==="string"?t.start||defaultStart:defaultStart};
 }return out;
}
export function firmCategoryTerms(store:Store,firm:string,defaultStart=""):CategoryInterestTerms{
 const row=(store["interest-policies"]??[]).find(r=>(text(r.firmId)||"main")===firm);
 const terms=readCategoryTerms(row?.categoryTerms,defaultStart);
 // The agreed start date belongs to a farmer's actual settlement, never to a firm default.
 for(const c of INTEREST_CATEGORIES)terms[c].start=defaultStart;
 return terms;
}
