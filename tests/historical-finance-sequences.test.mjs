import test from "node:test";import assert from "node:assert/strict";import {registerHooks} from "node:module";
registerHooks({resolve(s,c,n){try{return n(s,c)}catch(e){if(s.startsWith(".")&&e.code==="ERR_MODULE_NOT_FOUND")return n(s+".ts",c);throw e}}});
const {historicalSourceCredits,historicalGrossCollectableBalance}=await import("../src/features/agri/historical-firm-balance.ts");
const {historicalCancelInput,applyHistoricalCancellation,historicalCancellationOf}=await import("../src/features/agri/historical-cancel.ts");
const {postHistoricalWorkingSale}=await import("../src/features/agri/historical-working-sale.ts");
const {postHistoricalPayment,reverseHistoricalReceipt}=await import("../src/features/agri/historical-payment.ts");
const {historicalStockRows,applyHistoricalStockOpening}=await import("../src/features/agri/historical-stock.ts");
const {prepareSalesReturn,returnAvailability,historicalReturnReversalProblem}=await import("../src/features/agri/return-plan.ts");
const {applyEffects,reverseHistoricalSalesReturn}=await import("../src/features/agri/store.ts");
const {historicalCashbookEntries,workingCashTotals}=await import("../src/features/agri/historical-cashbook.ts");
const {postHistoricalLoan,reverseHistoricalLoan,historicalLoanStates}=await import("../src/features/agri/historical-loan.ts");
const {postLoanReceipt,loanState}=await import("../src/features/agri/loan-repayment.ts");
const {openInterestCharges}=await import("../src/features/agri/interest-payments.ts");
const {dueOf,num,totalsOf,todayIso,addDays}=await import("../src/features/agri/format.ts");
const day=todayIso(),at=day+"T00:00:00Z",round=n=>Math.round(100*n)/100;
const sources=["Sri","ODCMS"];
const farmer={id:"f",name:"Synthetic QA",sourceImport:true,firmId:"main",balance:1500};
const item=(source,qty)=>({product:source+" item",batch:"A",unit:"Bag",qty,rate:100,gst:0,sourceAmount:qty*100,sourceTax:0});
const original=(source,qty)=>({id:"orig-"+source,no:"orig-"+source,customer:farmer.name,firmId:"main",sourceImport:true,sourceFirm:source,sourceTotal:qty*100,sourceDue:qty*100,sourceTaxable:qty*100,sourceTax:0,paid:0,date:"2026-12-01",status:"Credit",lines:[item(source,qty)]});
function setup(){
 let s={customers:[{...farmer}],"sales-invoices":[original("Sri",10),original("ODCMS",5)],receipts:[],"sales-returns":[],settlements:[]};
 for(const row of historicalStockRows(s))s=applyHistoricalStockOpening(s,{...row,id:"opening-"+row.sourceFirm,version:0,openingQty:100,reason:"QA verified opening"},"QA",at);
 return s;
}
const rng=seed=>{let v=seed>>>0;return n=>{v=(Math.imul(v,1664525)+1013904223)>>>0;return Math.floor(v/4294967296*n)}};
const active=r=>r.status!=="Cancelled"&&r.status!=="Reversed";
const activeCharges=s=>openInterestCharges(s.settlements??[],s.receipts??[],farmer.name,"main");
const stock=s=>Object.fromEntries(historicalStockRows(s).map(r=>[r.sourceFirm,r.balance]));
function invariant(s,step){
 const c=s.customers[0],credit=historicalSourceCredits(s,c);
 assert.equal(credit.problem,"",step+" credit consistency");
 const due=round(s["sales-invoices"].reduce((n,b)=>n+dueOf(b),0));
 const interest=round(activeCharges(s).reduce((n,r)=>n+r.due,0));
 const loans=(s["cash-advances"]??[]).filter(active).map(r=>loanState(s,r));assert(loans.every(x=>!x.problem),step+" loan state");const loanDue=round(loans.reduce((n,r)=>n+r.due,0));
 assert.equal(round(c.balance),round(due+interest+loanDue-credit.total),step+" net due = bill due + interest + loan - firm credit");
 for(const b of s["sales-invoices"]){const d=dueOf(b);assert(d>=0&&d<=Math.max(0,totalsOf(b).total-num(b.returnedAmount))+.005,step+" bill due bounds "+b.no)}
 assert(Object.values(stock(s)).every(n=>n===null||n>=0),step+" no phantom negative stock");
 const expectedIn=round((s.receipts??[]).filter(r=>active(r)&&r.mode!=="Crop settlement").reduce((n,r)=>n+num(r.amount),0));
 const expectedOut=round(s["sales-invoices"].reduce((n,r)=>n+num(historicalCancellationOf(r)?.refundAmount),0)+(s["sales-returns"]??[]).filter(active).reduce((n,r)=>n+num(r.refundAmount),0)+(s["cash-advances"]??[]).filter(active).reduce((n,r)=>n+num(r.amount),0)+(s["crop-intakes"]??[]).filter(active).reduce((n,r)=>n+(r.cropPayouts??[]).reduce((m,p)=>m+num(p.amount),0),0));
 const actual=workingCashTotals(historicalCashbookEntries(s,"main"));
 assert.equal(actual.moneyIn,expectedIn,step+" cash receipts count");assert.equal(actual.moneyOut,expectedOut,step+" money out count");
}
test("deterministic interleaved imported sales, repayments, interest, returns, cancellations and credit reuse keep the exact financial equation",()=>{
 const counts={sale:0,payment:0,interest:0,reversal:0,cancel:0,return:0,returnReverse:0,loan:0,loanPay:0,loanReverse:0};
 for(let seed=1;seed<=96;seed++){
   const next=rng(seed);let s=setup();invariant(s,"seed "+seed+" opening");
   for(let k=0;k<80;k++){
    const op=next(10),key="q"+seed+"-"+k,source=sources[next(2)],before=s,priorStock=stock(s),bills=s["sales-invoices"].filter(active);
    const b=bills.length?bills[next(bills.length)]:undefined;
    if(op===0||!b){
      const qty=1+next(4),paid=next(3)===0?qty*100:next(2)===0?0:Math.min(qty*100,25+next(125));const {sourceAmount,sourceTax,...line}=item(source,qty);
      s=postHistoricalWorkingSale(s,{id:"group-"+key,customerId:"f",firmId:"main",sourceFirm:source,rows:[{id:key,no:key,customer:farmer.name,date:day,lines:[line],paid,cashAtBilling:paid,discount:0,freight:0,interest:0,roundOffOn:false,interestIncluded:true,payMode:paid?"Cash":"Credit"}]},"QA",at,day);
      if(s!==before){counts.sale++;assert.equal(stock(s)[source],priorStock[source]-qty,key+" sale stock");}
    }else if(op===1||op===2){
      const due=dueOf(b);if(due>0){
       const add=op===2?1+next(50):0,existing=activeCharges(s).filter(c=>c.invoiceId===b.id).reduce((n,c)=>n+c.due,0),maximum=round(due+existing+add),amount=Math.min(maximum,round(1+next(Math.max(1,Math.floor(maximum)))));
       const r={id:"p"+key,no:"RC-"+key,firmId:"main",historicalTest:true,historicalCustomerId:"f",historicalSourceFirm:b.sourceFirm,scopedBillIds:[b.id],customer:farmer.name,date:day,mode:"Cash",amount,...(add?{collectionInterestEntries:[{invoiceId:b.id,mode:"fixed",value:String(add),due,amount:add}]}:{})};
       s=postHistoricalPayment(s,r,"QA",at,day);if(s!==before){counts[op===2?"interest":"payment"]++;assert.deepEqual(stock(s),priorStock,key+" money does not change stock");}
      }
    }else if(op===3){
      const receipts=(s.receipts??[]).filter(active);if(receipts.length){s=reverseHistoricalReceipt(s,receipts[next(receipts.length)],"QA",at);if(s!==before){counts.reversal++;assert.deepEqual(stock(s),priorStock,key+" reversal no stock");}}
    }else if(op===4){
      const settled=round(totalsOf(b).total-num(b.returnedAmount)-dueOf(b));const req={...historicalCancelInput(b,day),id:"c"+key,reason:"QA synthetic cancellation",mode:settled>0?(next(2)?"Adjust in ledger":"Cash refund"):"No refund",restock:next(2)===0};
      s=applyHistoricalCancellation(s,req,"QA",at,day);if(s!==before){counts.cancel++;const c=historicalCancellationOf(s["sales-invoices"].find(x=>x.id===b.id));assert.equal(stock(s)[b.sourceFirm],priorStock[b.sourceFirm]+c.stockQuantity,key+" cancel stock");}
    }else if(op===5){
      const available=returnAvailability(s,b).filter(a=>a.remaining>0);if(available.length){
       const l=available[0],qty=Math.min(l.remaining,1+next(2));const draft={id:"r"+key,no:"SR-"+key,date:day,invoiceId:b.id,invoiceNo:b.no,customer:farmer.name,firmId:"main",reason:"Bought extra",refundMode:next(2)?"Adjust in ledger":"Cash refund",restock:next(2)===0,lines:[{...l.line,qty,sourceLineIndex:l.index}]};
       const p=prepareSalesReturn(s,draft,{isNew:true});if(!Object.keys(p.errors).length){s=applyEffects({...s,"sales-returns":[p.row,...(s["sales-returns"]??[])]},"sales-returns",p.row);counts.return++;assert.equal(stock(s)[b.sourceFirm],priorStock[b.sourceFirm]+(p.row.restock?qty:0),key+" return stock");}
      }
    }else if(op===6){
      const returns=(s["sales-returns"]??[]).filter(active);if(returns.length){const r=returns[next(returns.length)];if(!historicalReturnReversalProblem(s,r)){s=reverseHistoricalSalesReturn(s,r);if(s!==before)counts.returnReverse++;}}
    }else if(op===7){
      s=postHistoricalLoan(s,{id:"loan"+key,historicalTest:true,historicalCustomerId:"f",customer:farmer.name,firmId:"main",sourceFirm:source,date:addDays(day,-30),amount:100+next(900),interestRate:2,interestPeriod:"Monthly",mode:"Cash",reason:"QA loan"},"QA",at,day);
      if(s!==before){counts.loan++;assert.deepEqual(stock(s),priorStock,key+" loan should not alter stock");}
    }else if(op===8){
      const loans=(s["cash-advances"]??[]).filter(active);if(loans.length){const loan=loans[next(loans.length)],state=loanState(s,loan);if(state.due>0){const amount=Math.min(state.due,1+next(Math.max(1,Math.floor(state.due))));s=postLoanReceipt(s,{id:"lp"+key,historicalTest:true,historicalCustomerId:"f",historicalSourceFirm:loan.sourceFirm,customer:farmer.name,firmId:"main",loanId:loan.id,date:day,amount,loanAddInterest:next(2)===0,loanRate:2,loanPeriod:"Monthly",mode:"Cash"});if(s!==before){counts.loanPay++;assert.deepEqual(stock(s),priorStock,key+" loan repayment should not alter stock");}}}
    }else{
      const loans=(s["cash-advances"]??[]).filter(active);if(loans.length){s=reverseHistoricalLoan(s,loans[next(loans.length)],"QA",at);if(s!==before){counts.loanReverse++;assert.deepEqual(stock(s),priorStock,key+" loan reversal should not alter stock");}}
    }
    invariant(s,"seed "+seed+" step "+k+" op "+op+" bill "+b?.id);
   }
 }
 console.log("Randomized successful transaction counts:",counts);
 for(const [op,count] of Object.entries(counts))assert(count>0,"no coverage for "+op);
});
test("mixed crop settlement, payout, source credit and loan operations retain every rupee independently",async()=>{
 const {blankCropLot,cropIntakePlan,cropIntakeProblem,cropIntakeBalance,cropReceiptSnapshot,cropPayoutAvailable,cropPayoutUpdateProblem,INTAKES}=await import("../src/features/agri/crop-intake-model.ts");
 const counts={crop:0,cropOffset:0,payout:0,cropReverse:0,loan:0,loanPay:0,sale:0,payment:0,credit:0};
 for(let seed=101;seed<=132;seed++){
  const next=rng(seed);let s=setup();invariant(s,"crop seed "+seed);
  for(let k=0;k<50;k++){
   const op=next(9),key="x"+seed+"-"+k,source=sources[next(2)],prior=s,priorStock=stock(s);
   const bills=s["sales-invoices"].filter(b=>active(b)&&b.sourceFirm===source);
   const b=bills.length?bills[next(bills.length)]:undefined;
   const crop=(s[INTAKES]??[]).filter(r=>active(r)&&r.sourceFirm===source);
   const v=crop.length?crop[next(crop.length)]:undefined;
   if(op===0){
    const purchase=cropIntakePlan([{...blankCropLot(),variety:"QA Paddy",company:"QA Mill",bagCount:String(1+next(4)),kgPerBag:"50",unit:"quintal",rate:String(1000+100*next(10))}],{transport:0,loading:0,quality:0,other:0},{slip:key,warehouse:"QA",season:"Rabi",notes:"QA only",deductionReason:"",valuationDate:day}).purchase;
    const row={id:key,no:"CP-"+key,firmId:"main",customerId:"f",customer:farmer.name,sourceFirm:source,historicalTest:true,historicalCustomerId:"f",date:day,status:"Active",cropIntake:purchase,cropPayouts:[]};
    assert.equal(cropIntakeProblem(s,row,day),"");s={...s,[INTAKES]:[row,...(s[INTAKES]??[])]};counts.crop++;
   }else if(op===1&&v&&b&&dueOf(b)>0){
    const max=Math.min(cropIntakeBalance(s,v).available,dueOf(b));
    if(max>=1){const amount=Math.min(max,1+next(Math.floor(max)));const id="p"+key;const r={id,no:"RC-"+key,firmId:"main",historicalTest:true,historicalCustomerId:"f",historicalSourceFirm:source,scopedBillIds:[b.id],customer:farmer.name,date:day,mode:"Crop settlement",amount,cropIntakeId:v.id,paddySettlement:cropReceiptSnapshot(v,amount,historicalGrossCollectableBalance(s,s.customers[0])),reference:v.no+"/"+id};
      s=postHistoricalPayment(s,r,"QA",at,day);if(s!==prior){counts.cropOffset++;assert.equal(cropIntakeBalance(s,v).available,round(cropIntakeBalance(prior,v).available-amount));assert.equal(workingCashTotals(historicalCashbookEntries(s,"main")).moneyIn,workingCashTotals(historicalCashbookEntries(prior,"main")).moneyIn);}
    }
   }else if(op===2&&v){
    const max=cropPayoutAvailable(s,v);
    if(max>=1){const amount=Math.min(max,1+next(Math.floor(max)));const row={...v,cropPayouts:[...v.cropPayouts,{id:key,date:day,amount,mode:"Cash",reference:""}]};
     assert.equal(cropPayoutUpdateProblem(s,v,row,day),"");s={...s,[INTAKES]:s[INTAKES].map(r=>r.id===v.id?row:r)};counts.payout++;
    }
   }else if(op===3){
    const receipts=(s.receipts??[]).filter(r=>active(r)&&r.mode==="Crop settlement");if(receipts.length){const receipt=receipts[next(receipts.length)];s=reverseHistoricalReceipt(s,receipt,"QA",at);if(s!==prior)counts.cropReverse++;}
   }else if(op===4){
    s=postHistoricalLoan(s,{id:"loan"+key,historicalTest:true,historicalCustomerId:"f",customer:farmer.name,firmId:"main",sourceFirm:source,date:addDays(day,-30),amount:100+next(400),interestRate:2,interestPeriod:"Monthly",mode:"Cash",reason:"QA only"},"QA",at,day);if(s!==prior)counts.loan++;
   }else if(op===5){
    const loans=(s["cash-advances"]??[]).filter(r=>active(r)&&r.sourceFirm===source);if(loans.length){const l=loans[next(loans.length)],d=loanState(s,l).due;if(d>=1){s=postLoanReceipt(s,{id:"lp"+key,historicalTest:true,historicalCustomerId:"f",historicalSourceFirm:source,customer:farmer.name,firmId:"main",loanId:l.id,date:day,amount:Math.min(d,1+next(Math.floor(d))),loanAddInterest:true,loanRate:2,loanPeriod:"Monthly",mode:"Cash"});if(s!==prior)counts.loanPay++;}}
   }else if(op===6){
    const qty=1+next(3),paid=next(2)?0:qty*100,{sourceAmount,sourceTax,...line}=item(source,qty);
    s=postHistoricalWorkingSale(s,{id:"group-"+key,customerId:"f",firmId:"main",sourceFirm:source,rows:[{id:key,no:key,customer:farmer.name,date:day,lines:[line],paid,cashAtBilling:paid,discount:0,freight:0,interest:0,roundOffOn:false,interestIncluded:true,payMode:paid?"Cash":"Credit"}]},"QA",at,day);if(s!==prior){counts.sale++;assert.equal(stock(s)[source],priorStock[source]-qty);}
   }else if(op===7&&b&&dueOf(b)>=1){
    s=postHistoricalPayment(s,{id:"p"+key,no:"RC-"+key,firmId:"main",historicalTest:true,historicalCustomerId:"f",historicalSourceFirm:source,scopedBillIds:[b.id],customer:farmer.name,date:day,mode:"Cash",amount:1+next(Math.floor(dueOf(b)))},"QA",at,day);if(s!==prior)counts.payment++;
   }else if(op===8&&b){
    s=applyHistoricalCancellation(s,{...historicalCancelInput(b,day),id:"cancel"+key,reason:"QA cancel",mode:"Adjust in ledger",restock:false},"QA",at,day);if(s!==prior)counts.credit++;
   }
   invariant(s,"crop seed "+seed+" step "+k+" op "+op);
   for(const r of s[INTAKES]??[]){const x=cropIntakeBalance(s,r);assert.equal(x.net,round(x.adjusted+x.paid+x.available));assert(x.available>=0);assert(cropPayoutAvailable(s,r)<=x.available+.005);}
  }
 }
 console.log("Mixed crop stress successful operations:",counts);
 for(const [op,count] of Object.entries(counts))assert(count>0,"no coverage for "+op);
});
