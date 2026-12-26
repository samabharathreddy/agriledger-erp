/** Cash lent is principal on the farmer account, never a sales/tax invoice.
 * Interest here is an illustration of agreed simple interest if no repayment
 * occurs. Actual interest is reviewed and posted separately at settlement. */
export const CASH_LENT_PERIODS=["Monthly","Annual"] as const;
const validISO=(v:unknown):v is string=>{
 if(typeof v!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(v))return false;
 const t=Date.parse(v+"T00:00:00Z");
 return Number.isFinite(t)&&new Date(t).toISOString().slice(0,10)===v;
};
const exactMoney=(n:number)=>Number.isFinite(n)&&n>0&&Number.isSafeInteger(Math.round(n*100))&&Math.abs(n*100-Math.round(n*100))<0.00001;
export function cashLentTermsProblem(row:Record<string,unknown>,today:string){
 const amount=Number(row.amount);
 if(!exactMoney(amount))return "Enter a valid cash lent amount greater than zero, up to two decimal places.";
 if(row.date!=null&&row.date!==""&&(!validISO(row.date)||row.date>today))return "Enter a valid disbursement date, not a future date.";
 if(row.returnBy!=null&&row.returnBy!==""&&(!validISO(row.returnBy)||!validISO(row.date)||row.returnBy<row.date))return "Return date must be on or after the cash lent date.";
 const rate=row.interestRate==null||row.interestRate===""?0:Number(row.interestRate);
 if(!Number.isFinite(rate)||rate<0||rate>100)return "Enter an agreed interest rate between 0 and 100%.";
 if(rate>0&&!CASH_LENT_PERIODS.includes(String(row.interestPeriod) as typeof CASH_LENT_PERIODS[number]))return "Select whether the agreed rate is monthly or annual.";
 if(Array.isArray(row.lines)&&row.lines.length>0||Number(row.gst??0)>0)return "Cash lent is principal only; do not add products or GST.";
 return null;
}
export function cashLentInterestEstimate(row:Record<string,unknown>,end:unknown=row.returnBy):{days:number;interest:number;total:number}|null{
 const amount=Number(row.amount),rate=Number(row.interestRate??0),period=String(row.interestPeriod??"");
 if(!exactMoney(amount)||!Number.isFinite(rate)||rate<0||rate>100||!CASH_LENT_PERIODS.includes(period as typeof CASH_LENT_PERIODS[number])||!validISO(row.date)||!validISO(end)||end<row.date)return null;
 const days=(Date.parse(end+"T00:00:00Z")-Date.parse(row.date+"T00:00:00Z"))/86400000;
 const interest=Math.round(amount*rate*days/(period==="Monthly"?30:365))/100;
 if(!Number.isSafeInteger(Math.round(interest*100)))return null;
 return {days,interest,total:Math.round((amount+interest)*100)/100};
}
export function cashLentBalanceImpact(balance:number,principal:number,priorPrincipal=0){
 const round=(n:number)=>Math.round(n*100)/100;
 return {before:round(balance-priorPrincipal),debit:round(principal),after:round(balance-priorPrincipal+principal)};
}
