import {Fragment} from "react";
import {date,money} from "./format";
import type {PrintDoc,PrintOptions} from "./print";
import {PRINT_DESIGNS,invoiceDesignNumber} from "./invoice-designs";

/** Collection-only layouts; global invoice and receipt designs remain unchanged. */
export const COLLECTION_PRINT_DESIGNS=PRINT_DESIGNS.slice(0,5);
export const COLLECTION_PRINT_LABELS=["Statement Register","Individual Bill Cards","Compact Ledger","Split Bill & Items","Summary + Item Annexure"] as const;
export const COLLECTION_PRINT_DESCRIPTIONS=["Full ten-column register with item rows","A complete section for every invoice","Condensed bill metadata and a running amount ledger","Bill details alongside the item list","Invoice totals first, separate item reference list"] as const;
export function collectionPrintDesign(value:unknown){return COLLECTION_PRINT_DESIGNS[invoiceDesignNumber(value)-1]??COLLECTION_PRINT_DESIGNS[0];}

type Item=NonNullable<PrintDoc["collectionItems"]>[number][number];
function ItemName({item,options}:{item:Item;options?:PrintOptions}){
 return <><strong>{item.product}</strong>{options?.collectionShowBatch&&<small> · Batch: {item.batch||"Not recorded"}</small>}{options?.collectionShowMfg&&<small> · Mfg: {item.mfg?date(item.mfg)||item.mfg:"Not recorded"}</small>}{options?.collectionShowExpiry&&<small> · Expiry: {item.expiry?date(item.expiry)||item.expiry:"Not recorded"}</small>}{options?.collectionShowCompany&&<small> · Company: {item.company||"Not recorded"}</small>}</>;
}
function itemQty(item:Item,options?:PrintOptions){return (item.quantity===null?"—":String(item.quantity))+(options?.collectionShowUnit?" "+(item.unit||"(unit not recorded)"):"");}
function ItemMoney({value}:{value:number|null}){return <>{value===null?"—":money(value)}</>;}
function MissingItems({invoice}:{invoice:string}){return <p className="ag-cl-missing">Item details not recorded · {invoice}</p>;}
function ItemTable({items,invoice,options}:{items:Item[];invoice:string;options?:PrintOptions}){
 if(!items.length)return <MissingItems invoice={invoice}/>;
 return <table className="ag-cl-items"><colgroup><col style={{width:"49%"}}/><col style={{width:"13%"}}/><col style={{width:"18%"}}/><col style={{width:"20%"}}/></colgroup><thead><tr><th>Item name · {items.length} {items.length===1?"item":"items"}</th><th className="ag-r">Qty</th><th className="ag-r">Rate</th><th className="ag-r">Item amount</th></tr></thead><tbody>{items.map(item=><tr key={item.index}><td><ItemName item={item} options={options}/></td><td className="ag-r">{itemQty(item,options)}</td><td className="ag-r"><ItemMoney value={item.rate}/></td><td className="ag-r"><ItemMoney value={item.amount}/></td></tr>)}</tbody></table>;
}
const Status=({value}:{value:string})=><span className="ag-cl-status" data-status={value}>{value}</span>;
function Amounts({cells,head}:{cells:string[];head:string[]}){
 return <dl className="ag-cl-amounts">{[4,5,6,7].map(i=><div key={i}><dt>{head[i]}</dt><dd>{cells[i]}</dd></div>)}</dl>;
}
function BillIdentity({cells}:{cells:string[]}){
 return <div className="ag-cl-identity"><strong>{cells[0]}. {cells[1]}</strong><span>{cells[2]} · {cells[3]}</span><span>{cells[9]}</span><Status value={cells[8]}/></div>;
}
function ReportTotals({table}:{table:NonNullable<PrintDoc["table"]>}){
 if(!table.foot)return null;
 return <section className="ag-cl-totals"><h3>{table.foot[1]||"Total (active)"}</h3><Amounts cells={table.foot} head={table.head}/></section>;
}
/** Every structure consumes the same immutable table/line projection. Preview limits
 * are presentation-only; the selected print always renders every source row. */
export function CollectionPrintLayout({doc,design,options,preview=false}:{doc:PrintDoc;design?:string;options?:PrintOptions;preview?:boolean}){
 const table=doc.table;if(!table)return null;
 const layout=invoiceDesignNumber(collectionPrintDesign(design));
 const rows=preview?table.rows.slice(0,3):table.rows;
 const items=(i:number)=>doc.collectionItems?.[i]??[];
 if(doc.collectionSingleBill&&table.rows.length===1)return <section className={`ag-cl-layout ag-cl-layout-${layout} ag-single-bill-items`} aria-label="Bill items"><ItemTable items={items(0)} invoice={table.rows[0][1]} options={options}/></section>;
 const flatTable=(includeItems:boolean)=><table className="ag-sheet-table ag-cl-register"><thead><tr>{table.head.map((label,i)=><th key={i} className={table.right.includes(i)?"ag-r":""}>{label}</th>)}</tr></thead><tbody>{rows.map((cells,i)=><Fragment key={i}><tr className={cells[8]==="Cancelled"?"ag-sheet-row-cancelled":""}>{cells.map((cell,j)=><td key={j} className={table.right.includes(j)?"ag-r":""}>{j===8?<Status value={cell}/>:cell}</td>)}</tr>{includeItems&&(items(i).length?<><tr className="ag-sheet-collection-item-head"><td colSpan={4}>Item name · {items(i).length} {items(i).length===1?"item":"items"}</td><td colSpan={2} className="ag-r">Qty</td><td colSpan={2} className="ag-r">Rate</td><td colSpan={2} className="ag-r">Item amount</td></tr>{items(i).map(item=><tr className="ag-sheet-collection-item-line" key={item.index}><td colSpan={4}><ItemName item={item} options={options}/></td><td colSpan={2} className="ag-r">{itemQty(item,options)}</td><td colSpan={2} className="ag-r"><ItemMoney value={item.rate}/></td><td colSpan={2} className="ag-r"><ItemMoney value={item.amount}/></td></tr>)}</>:<tr className="ag-sheet-collection-items"><td colSpan={10}><MissingItems invoice={cells[1]}/></td></tr>)}</Fragment>)}</tbody>{table.foot&&<tfoot><tr>{table.foot.map((cell,i)=><td key={i} className={table.right.includes(i)?"ag-r":""}>{cell}</td>)}</tr></tfoot>}</table>;
 return <section className={`ag-cl-layout ag-cl-layout-${layout}`} aria-label={COLLECTION_PRINT_LABELS[layout-1]}>
  {preview&&table.rows.length>rows.length&&<p className="ag-cl-preview-note">Preview of the first {rows.length} of {table.rows.length} bills · totals cover the full report</p>}
  {layout===1?flatTable(true):layout===2?<><div className="ag-cl-blocks">{rows.map((cells,i)=><section className="ag-cl-invoice-card" key={i}><header><BillIdentity cells={cells}/><Amounts cells={cells} head={table.head}/></header><ItemTable items={items(i)} invoice={cells[1]} options={options}/></section>)}</div><ReportTotals table={table}/></>:layout===3?<><table className="ag-cl-ledger"><thead><tr><th>Invoice / date / category / firm / status</th>{[4,5,6,7].map(i=><th className="ag-r" key={i}>{table.head[i]}</th>)}</tr></thead><tbody>{rows.map((cells,i)=><Fragment key={i}><tr className="ag-cl-ledger-main"><td><BillIdentity cells={cells}/></td>{[4,5,6,7].map(j=><td key={j} className="ag-r">{cells[j]}</td>)}</tr>{items(i).length?<><tr className="ag-cl-ledger-item-head"><td>Item name · {items(i).length} {items(i).length===1?"item":"items"}</td><td className="ag-r">Qty</td><td className="ag-r">Rate</td><td colSpan={2} className="ag-r">Item amount</td></tr>{items(i).map(item=><tr className="ag-cl-ledger-item" key={item.index}><td><ItemName item={item} options={options}/></td><td className="ag-r">{itemQty(item,options)}</td><td className="ag-r"><ItemMoney value={item.rate}/></td><td colSpan={2} className="ag-r"><ItemMoney value={item.amount}/></td></tr>)}</>:<tr><td colSpan={5}><MissingItems invoice={cells[1]}/></td></tr>}</Fragment>)}</tbody></table><ReportTotals table={table}/></>:layout===4?<><div className="ag-cl-blocks">{rows.map((cells,i)=><section className="ag-cl-split" key={i}><header><BillIdentity cells={cells}/><Amounts cells={cells} head={table.head}/></header><div><ItemTable items={items(i)} invoice={cells[1]} options={options}/></div></section>)}</div><ReportTotals table={table}/></>:<><h3 className="ag-cl-section-title">A. Invoice register</h3>{flatTable(false)}<h3 className="ag-cl-section-title ag-cl-annex-title">B. Item details by invoice</h3>{rows.map((cells,i)=><section className="ag-cl-annex" key={i}><h4>{cells[0]}. {cells[1]} · {cells[2]} · {cells[9]}</h4><ItemTable items={items(i)} invoice={cells[1]} options={options}/></section>)}</>}
 </section>;
}
