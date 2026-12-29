import type {Row,Store} from "./types";
import type {ArchiveRow,ArchiveSheet} from "./vyapar-archive-model";
import {value} from "./vyapar-archive-model";

// Exact locality labels observed in the shop's Vyapar Groups screen.
// This is a conservative address fallback, not a claim of group membership.
// Other shops can supply their own explicit Village or Party Group column.
const verifiedLocalities = [
 "BHUTARAM","CHELPOOR","CHINNABOINAPALLI","CHINTALAMOORI","DHODLA",
 "DHUGUNAPALLY","EKKELA","ETURNAGARAM","GOGUPALLI","HYD","KAMARAM",
 "KAMLAPURAM","KOMTIPALLI","KONDAI","LINGAPURAM","MALIYALA","MOTHE",
 "MULUGU","NARLAPUR","PASARA","RAIBANDAM","RAMANAGUDEM","SHAPELLI",
 "SHIVAPURAM","TADVAI","VENKATAPURAM","WARANGAL"
];
const clean=(s:unknown)=>String(s??"").trim().replace(/\s+/g," ");
const key=(s:unknown)=>clean(s).toUpperCase().replace(/\s/g,"");
const known=new Map(verifiedLocalities.map(name=>[key(name),name]));
// These abbreviations were independently matched against named source group memberships.
known.set("CBP","CHINNABOINAPALLI");
known.set("GGP","GOGUPALLI");
const isNamed=(s:string)=>!!s&&!/^(general|all groups|none|unknown|n\/?a|[-—]+)$/i.test(s);
export function villageFromAddress(address:unknown):string{
 return known.get(key(address))??"";
}
export function villageFromParty(sheet:ArchiveSheet,row:ArchiveRow):string{
 for(const field of ["Village","Village Name","Party Group","Group Name","Group"]){
  const label=clean(value(sheet,row,field));
  if(isNamed(label))return known.get(key(label))??label;
 }
 return villageFromAddress(value(sheet,row,"Address"));
}
// Apply just the missing, source-derived village metadata. An explicit blank
// (including a user's deliberate clear) or existing village is not overwritten.
export function refreshImportedVillages(store:Store):Store{
 let changed=false;
 const customers=(store.customers??[]).map((row:Row)=>{
  if(row.sourceImport!==true||row.village!==undefined&&row.village!==null)return row;
  const village=villageFromAddress(row.address);
  if(!village)return row;
  changed=true;return {...row,village,sourceVillageBasis:"Address"};
 });
 return changed?{...store,customers}:store;
}
