// The worker sends the user's session cookie to Supabase. Tokens remain
// HttpOnly, never accessible to localStorage, JS, or the React form.
export type DatabaseWorkspace = {
  shop_id:string;shop_name:string;workspace_id:string;workspace:string;status:string;import_status:string;
  party_count:number;product_count:number;source_bills:number;source_receipts:number;source_due_paise:number;source_stock_qty:number;
  posting_enabled:boolean;pending_identity_review?:number;missing_item_bills?:number;receipts_without_firm?:number;posted_sales?:number;posted_payments?:number;
};
type Fetcher=typeof fetch;
let connected=false;
const signal=(ok:boolean)=>{connected=ok;if(typeof window!=="undefined")window.dispatchEvent(new Event("agri-cloud-connection"))};
const call=async(path:string,fetcher:Fetcher,body?:unknown)=>{
 const r=await fetcher("/api/agri-cloud/"+path,{method:body===undefined?"GET":"POST",credentials:"same-origin",redirect:"error",cache:"no-store",...(body===undefined?{}:{headers:{"Content-Type":"application/json"},body:JSON.stringify(body)})});
 const data=await r.json().catch(()=>null);
 if(!r.ok){signal(false);throw Error(typeof data?.error==="string"?data.error:"Database connection failed.");}
 return data;
};
function parse(data:any):DatabaseWorkspace[]{
 const r=data?.workspaces;if(!Array.isArray(r)||!r.length||!r.every(x=>x&&typeof x.workspace_id==="string"&&typeof x.shop_name==="string"&&typeof x.posting_enabled==="boolean"&&Number.isFinite(Number(x.party_count))&&Number.isFinite(Number(x.source_due_paise)))){signal(false);throw Error("No authorized shop or unexpected database response.");}
 signal(true);return r;
}
export const hasDatabaseSession=()=>connected;
export async function connectDatabase(email:string,password:string,fetcher:Fetcher=fetch){
 if(!email.trim()||!password)throw Error("Enter your shop account email and password.");
 return parse(await call("login",fetcher,{email:email.trim(),password}));
}
export async function databaseOverview(fetcher:Fetcher=fetch):Promise<DatabaseWorkspace[]>{return parse(await call("session",fetcher))}
export async function disconnectDatabase(fetcher:Fetcher=fetch){try{await call("logout",fetcher,{})}finally{signal(false)}}
