import type { Row } from "./types";

/** A party-master snapshot is not a firm allocation or a purchase-bill ledger. */
export function importedPayables(rows:readonly Row[]) {
  const parties=rows.filter(r=>r.sourceImport===true);
  if(!parties.length)return null;
  const seen=new Set<string>();
  const balances:{id:string;name:string;amount:number}[]=[];
  let totalPaise=0;
  for(const r of parties){
    const amount=r.sourcePayable;
    if(typeof amount!=="number"||!Number.isFinite(amount)||amount<0||!r.id||seen.has(r.id))return null;
    const paise=Math.round(amount*100);
    if(!Number.isSafeInteger(paise)||Math.abs(amount-paise/100)>0.000001)return null;
    seen.add(r.id);
    totalPaise+=paise;
    if(!Number.isSafeInteger(totalPaise))return null;
    if(paise>0)balances.push({id:r.id,name:String(r.name??r.sourceName??"Party"),amount:paise/100});
  }
  balances.sort((a,b)=>b.amount-a.amount||a.name.localeCompare(b.name));
  return {total:totalPaise/100,balances,partyCount:parties.length};
}
