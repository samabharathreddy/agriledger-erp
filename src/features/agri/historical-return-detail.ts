import {money,text,totalsOf} from "./format";
import type {Row} from "./types";
/** Reversed transactions remain available for evidence, not as active credits. */
export function historicalReturnDetail(row:Row){
 const reversed=row.status==="Reversed";
 const label=(name:string)=>reversed?"Original "+name.toLowerCase():name;
 const values:[string,string][]=[
  ["Status",reversed?"Reversed · history only":text(row.status)||"Adjusted"],
  ["Reason",text(row.reason)||"Not recorded"],
  [label("Credit note"),money(totalsOf(row).total)],
  [label("Due reduced"),money(row.dueReduction)],
  [label("Account credit"),money(row.creditAmount)],
  [label("Test refund"),money(row.refundAmount)],
  [reversed?"Stock originally restored":"Stock restored",row.restock?"Yes":"No"],
  [reversed?"Invoice due after original return":"Invoice due after return",money(row.dueAfter)],
 ];
 if(reversed)values.push(["Reversed at",text(row.reversedAt)||"Not recorded"],["Active credit / refund",money(0)],["Active stock effect","None"]);
 return {reversed,title:(reversed?"Reversed return":"Sales return")+" · "+text(row.no),values};
}
