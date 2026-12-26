import { num, text } from "./format";
import { returnFirmKey } from "./return-plan";
import type { Row, Store } from "./types";

/** Existing ledger references use a party name, not a customer id. Never
 * rename or remove an identity which has any dependent transaction. */
export function normalizeFarmerName(value:unknown):string {
  return text(value).normalize("NFKC").trim().replace(/\s+/g," ").toLocaleLowerCase("en-IN");
}

export function farmerHasLinks(store:Store, farmer:Row):boolean {
  const firm=returnFirmKey(farmer),name=normalizeFarmerName(farmer.name);
  return Object.entries(store).some(([module,rows])=>module!=="customers"&&Array.isArray(rows)&&rows.some(row=>
    returnFirmKey(row)===firm&&(
      (!!name&&normalizeFarmerName(row.customer)===name)||
      (!!farmer.id&&text(row.customerId)===farmer.id)
    )));
}

export function farmerIdentityLocked(store:Store,farmer:Row):boolean {
  return farmer.sourceImport===true||normalizeFarmerName(farmer.name)==="walk-in customer"||num(farmer.balance)!==0||farmerHasLinks(store,farmer);
}

export function farmerDeleteProblem(store:Store,farmer:Row):string|null {
  if(farmer.sourceImport===true)return "Imported farmer is a protected historical snapshot.";
  if(normalizeFarmerName(farmer.name)==="walk-in customer")return "The walk-in customer is a reserved billing account.";
  if(num(farmer.balance)!==0||farmerHasLinks(store,farmer))return "This farmer has linked bills, payments, advances, or a balance. Keep the record for ledger history.";
  return null;
}

export function farmerProfileProblem(store:Store,row:Row,before?:Row):string|null {
  const firm=returnFirmKey(row),name=normalizeFarmerName(row.name);
  if(!name)return "Enter the farmer name.";
  if(before&&returnFirmKey(before)!==firm)return "A farmer cannot be moved to another firm.";
  if(before?.sourceImport===true)return "Edit imported farmer contact details through the historical profile form.";
  if(before&&text(row.name)!==text(before.name)){
    if(normalizeFarmerName(before.name)==="walk-in customer")return "The walk-in customer name is reserved.";
    if(num(before.balance)!==0||farmerHasLinks(store,before))return "This farmer has financial history. The name is locked to keep all bills and payments connected.";
  }
  if((!before||text(before.name)!==text(row.name))&&(store.customers??[]).some(c=>c.id!==before?.id&&returnFirmKey(c)===firm&&normalizeFarmerName(c.name)===name))
    return "A farmer with this name already exists in this firm. Use the existing profile or a distinct name.";
  return null;
}

/** Cash lending/season settlement must target exactly one non-archive party,
 * in the correct firm. Existing ambiguous names remain intact. */
export function farmerPostingProblem(store:Store,name:unknown,firm:string):string|null {
  const normalized=normalizeFarmerName(name);
  const matching=(store.customers??[]).filter(c=>returnFirmKey(c)===firm&&normalizeFarmerName(c.name)===normalized);
  if(matching.some(c=>c.sourceImport===true))return "Imported farmer is a historical snapshot. Reconcile source data before financial posting; use a new test farmer instead.";
  if(matching.length>1)return "Multiple farmers have this name in this firm. Resolve the duplicate accounts before financial posting.";
  if(matching.length!==1||text(matching[0].name)!==text(name))return "Select an existing farmer in the current firm.";
  return null;
}

/** Paid walk-in billing does not create a farmer identity or receivable. */
export function saleFarmerPostingProblem(store:Store,name:unknown,firm:string):string|null {
  return name==="Walk-in customer"?null:farmerPostingProblem(store,name,firm);
}

export function cashAdvanceProblem(store:Store,row:Row,previous?:Row):string|null {
  const firm=returnFirmKey(row);
  if(previous){
    if(previous.sourceImport===true)return "Imported cash advance is protected.";
    if(returnFirmKey(previous)!==firm)return "A cash advance cannot be moved to another firm.";
    const oldProblem=farmerPostingProblem(store,previous.customer,firm);
    if(oldProblem)return oldProblem;
  }
  if(!Number.isFinite(Number(row.amount))||num(row.amount)<=0)return "Enter a valid cash advance greater than zero.";
  return farmerPostingProblem(store,row.customer,firm);
}

export function farmerDraftKey(firm:string,bulkTest:boolean,customerId?:string):string {
  const scope=customerId?"edit:"+encodeURIComponent(customerId):"new";
  return "agriledger-new-farmer-draft:v2:"+ (bulkTest?"old":"new")+":"+encodeURIComponent(firm||"main")+":"+scope;
}

export type FarmerDraft={form:Record<string,string>;step:number};
export function readFarmerDraft(value:string|null,base:Record<string,string>):FarmerDraft|null {
  if(!value)return null;
  try{
    const data=JSON.parse(value);
    if(!data||typeof data!=="object"||!data.form||typeof data.form!=="object"||Array.isArray(data.form))return null;
    const form={...base};
    Object.keys(base).forEach(key=>{if(typeof data.form[key]==="string")form[key]=data.form[key];});
    return {form,step:Number.isInteger(data.step)&&data.step>=0&&data.step<=4?data.step:0};
  }catch{return null;}
}
