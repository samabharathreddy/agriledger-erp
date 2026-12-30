export type InvoiceDatePreference={period:string;seasonKey:string|null;custom:[string,string];followToday:boolean;followStart:boolean};
const presets=new Set(["Season","Today","Yesterday","This week","This month","Last month","Last 30 days","This year","All time","Custom"]);
const isDate=(v:unknown):v is string=>typeof v==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v+"T00:00:00Z"));
export function readInvoiceDatePreference(value:unknown):InvoiceDatePreference|undefined{
 if(!value||typeof value!=="object")return;
 const v=value as Partial<InvoiceDatePreference>;
 if(!v.period||!presets.has(v.period)||!Array.isArray(v.custom)||v.custom.length!==2||!v.custom.every(isDate)||v.custom[0]>v.custom[1]||!(typeof v.seasonKey==="string"||v.seasonKey===null))return;
 const followToday=v.period==="Custom"&&v.followToday===true;
 return {period:v.period,seasonKey:v.seasonKey,custom:v.custom,followToday,followStart:followToday&&v.followStart===true&&v.custom[0]===v.custom[1]};
}
export function createInvoiceDatePreference(period:string,seasonKey:string|null,custom:[string,string],today:string,follow=true):InvoiceDatePreference{
 const followToday=period==="Custom"&&follow&&custom[1]===today;
 return {period,seasonKey,custom,followToday,followStart:followToday&&custom[0]===today};
}
export function resolveInvoiceCustomRange(p:InvoiceDatePreference,today:string):[string,string]{
 if(!p.followToday)return p.custom;
 const end=today>=p.custom[0]?today:p.custom[0];
 return [p.followStart?end:p.custom[0],end];
}
// Imported behavior and workspace identity are independent: a New Data copy is also bulkTest.
export const invoiceDatePreferenceKey=(workspace:{workspaceMode?:"old"|"new";bulkTest?:boolean},firm:string)=>
 "agriledger-sales-date-v1:"+JSON.stringify([workspace.workspaceMode??(workspace.bulkTest?"old":"new"),firm||"main"]);
