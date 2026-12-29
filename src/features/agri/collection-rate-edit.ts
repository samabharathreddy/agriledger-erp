import type {HistoricalBillEditRequest} from "./historical-bill-edit";
/** Preserve the original bill version and all non-selected lines. A blank rate is invalid, not zero. */
export function collectionRateEditRequest(base:HistoricalBillEditRequest,line:number,raw:string,reason:string):HistoricalBillEditRequest{
 const rate=raw.trim()===""?"NaN":raw.trim();
 return {...base,reason,items:base.items.map((item,index)=>index===line?{...item,rate}:item)};
}
