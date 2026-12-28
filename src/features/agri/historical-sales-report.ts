import {ledgerBillTotals} from "./farmer-ledger-model";
import {postedSalesRows} from "./invoice-grid-utils";
import {ledgerLineClass,ledgerProductClassIndex} from "./inside-ledger-ui";
import {linkedReturns,returnAvailability,returnLineAtQuantity} from "./return-plan";
import {lineTax,lineTaxable,linesOf,num,text,totalsOf} from "./format";
import {receiptFirm} from "./payment-receipt";
import {invoicePaymentStatus} from "./imported-invoice-status";
import type {Store} from "./types";
const round=(n:number)=>Math.round((n+1e-8)*100)/100;
/** The working invoice projection is the financial authority. Item analysis
 * uses only known source line values; unknown purchase cost is not zero cost. */
export function historicalSalesReport(store:Store,firm:string,source=""){
 const invoices=postedSalesRows((store["sales-invoices"]??[]).filter(r=>r.sourceImport===true&&receiptFirm(r)===firm&&(!source||text(r.sourceFirm)===source)));
 const totals=ledgerBillTotals(invoices);
 const evidence=new Map([...new Set(invoices.map(r=>text(r.sourceFirm)))].map(source=>[source,ledgerProductClassIndex([],invoices.filter(r=>text(r.sourceFirm)===source))]));
 const categories=new Map<string,number>(),modes=new Map<string,number>(),sold=new Map<string,{qty:number;value:number;cost:number}>();
 let salesValue=0,lineValue=0,unverifiedReturns=0;
 for(const row of invoices){
  const net=ledgerBillTotals([row]);
  const status=invoicePaymentStatus(row);
  modes.set(status,round((modes.get(status)??0)+net.billed));
  const returns=linkedReturns(store,row);
  const returnTax=returns.reduce((n,r)=>n+linesOf(r).reduce((a,l)=>a+lineTax(l),0),0);
  const linkedReturnAmount=returns.reduce((n,r)=>n+totalsOf(r).total,0);
  if(Math.abs(linkedReturnAmount-net.returned)>.005)unverifiedReturns++;
  // Never assert unknown tax splits. Item analysis uses recorded linked return quantities.
  salesValue=round(salesValue+totalsOf(row).taxable-linkedReturnAmount+returnTax);
  for(const a of returnAvailability(store,row)){
   if(a.remaining<=0||a.sold<=0)continue;
   const line=returnLineAtQuantity(a.line,a.remaining,a.returned);
   const value=round(lineTaxable(line));
   const category=ledgerLineClass(a.line,evidence.get(text(row.sourceFirm))??new Map(),row);
   categories.set(category,round((categories.get(category)??0)+value));
   const entry=sold.get(line.product)??{qty:0,value:0,cost:0};
   entry.qty=Math.round((entry.qty+num(line.qty))*1e6)/1e6;entry.value=round(entry.value+value);sold.set(line.product,entry);
   lineValue=round(lineValue+value);
  }
 }
 return {invoices,totals,salesValue,lineValue,unverifiedReturns,modes,sold,
  categories:["Fertilizer","Pesticide","Seed","Unclassified"].map(category=>({category,value:categories.get(category)??0})),
  sourceFirms:[...new Set((store["sales-invoices"]??[]).filter(r=>r.sourceImport===true&&receiptFirm(r)===firm).map(r=>text(r.sourceFirm)).filter(Boolean))].sort()};
}
