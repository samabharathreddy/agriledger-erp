// The same-origin worker gateway is preferred. If the hosting platform cannot
// reach Supabase, use the official Auth + Data REST endpoints with a public key.
// Only session credentials are kept in this tab's sessionStorage (never a
// password, Aadhaar number or any cloud business record).
const DATABASE_URL="https://frljrnpeidnbhwruzowe.supabase.co";
const PUBLIC_KEY="sb_publishable_PQL02OTXR_kK966Uiu2TEA__HtBvpKy";
const SESSION_KEY="agriledger-cloud-session-v1";
export type DatabaseWorkspace = {
  shop_id:string;shop_name:string;workspace_id:string;workspace:string;status:string;import_status:string;
  party_count:number;product_count:number;source_bills:number;source_receipts:number;source_due_paise:number;source_stock_qty:number;
  posting_enabled:boolean;pending_identity_review?:number;missing_item_bills?:number;receipts_without_firm?:number;posted_sales?:number;posted_payments?:number;
};
type Fetcher=typeof fetch;
type TokenSession={access:string;refresh:string;expiresAt:number};
class ConnectionError extends Error{readonly status:number;constructor(message:string,status:number){super(message);this.status=status}}
let connected=false, memorySession:TokenSession|null=null;
let overviewPending:Promise<DatabaseWorkspace[]>|null=null;
const signal=(ok:boolean)=>{connected=ok;if(typeof window!=="undefined")window.dispatchEvent(new Event("agri-cloud-connection"))};
function saveSession(s:TokenSession|null){memorySession=s;try{if(typeof window==="undefined")return;if(s)window.sessionStorage.setItem(SESSION_KEY,JSON.stringify(s));else window.sessionStorage.removeItem(SESSION_KEY)}catch{}}
function getSession():TokenSession|null{if(memorySession)return memorySession;try{if(typeof window==="undefined")return null;const value=JSON.parse(window.sessionStorage.getItem(SESSION_KEY)||"null");if(value&&typeof value.access==="string"&&typeof value.refresh==="string"&&Number.isFinite(value.expiresAt)){memorySession=value;return value;}}catch{}return null}
const gateway=async(path:string,fetcher:Fetcher,body?:unknown)=>{
 let r:Response;
 try{r=await fetcher("/api/agri-cloud/"+path,{method:body===undefined?"GET":"POST",credentials:"same-origin",redirect:"error",cache:"no-store",signal:AbortSignal.timeout(8000),...(body===undefined?{}:{headers:{"Content-Type":"application/json"},body:JSON.stringify(body)})})}
 catch{throw new ConnectionError("Cloud gateway unavailable.",503)}
 const data=await r.json().catch(()=>null);
 if(!r.ok||!data)throw new ConnectionError(typeof data?.error==="string"?data.error:"Cloud gateway unavailable.",!data?503:r.status);
 return data;
};
const direct=async(path:string,body:unknown,token:string|undefined,fetcher:Fetcher)=>{
 let r:Response;try{r=await fetcher(DATABASE_URL+path,{method:"POST",credentials:"omit",redirect:"error",cache:"no-store",signal:AbortSignal.timeout(12000),headers:{apikey:PUBLIC_KEY,"Content-Type":"application/json",...(token?{Authorization:"Bearer "+token}:{})},body:JSON.stringify(body)})}catch{throw new ConnectionError("Cannot reach the cloud database. Check the internet connection.",503)}
 const result=await r.json().catch(()=>null);
 if(!r.ok)throw new ConnectionError(result?.error_code==="invalid_credentials"?"Incorrect email or password. Use the existing AgriLedger shop account.":r.status===429?"Too many attempts. Please wait.":r.status===401||r.status===403?"Sign-in required or shop access denied.":"Database request failed.",r.status);
 return result;
};
function parse(data:any):DatabaseWorkspace[]{
 const r=data?.workspaces;if(!Array.isArray(r)||!r.length||!r.every(x=>x&&typeof x.workspace_id==="string"&&typeof x.shop_name==="string"&&typeof x.posting_enabled==="boolean"&&Number.isFinite(Number(x.party_count))&&Number.isFinite(Number(x.source_due_paise)))){signal(false);throw new ConnectionError("No authorized shop or unexpected database response.",403)}
 signal(true);return r;
}
function tokens(t:any):TokenSession{
 if(typeof t?.access_token!=="string"||typeof t?.refresh_token!=="string"||!Number.isFinite(Number(t.expires_in))||Number(t.expires_in)<=0)throw new ConnectionError("Invalid sign-in response.",502);
 return {access:t.access_token,refresh:t.refresh_token,expiresAt:Date.now()+Number(t.expires_in)*1000};
}
async function directOverview(fetcher:Fetcher){
 let s=getSession();if(!s)throw new ConnectionError("Sign in to your shop.",401);
 try{if(s.expiresAt<Date.now()+15000){s=tokens(await direct("/auth/v1/token?grant_type=refresh_token",{refresh_token:s.refresh},undefined,fetcher));saveSession(s);}
 return parse({workspaces:await direct("/rest/v1/rpc/agri_core_workspace_overview_v1",{},s.access,fetcher)})}
 catch(error){if(error instanceof ConnectionError&&[400,401,403].includes(error.status))saveSession(null);signal(false);throw error}
}
export const hasDatabaseSession=()=>connected;
export async function connectDatabase(email:string,password:string,fetcher:Fetcher=fetch){
 if(!email.trim()||!password)throw Error("Enter your shop account email and password.");
 saveSession(null);signal(false);
 try{return parse(await gateway("login",fetcher,{email:email.trim(),password}))}
 catch(error){if(!(error instanceof ConnectionError)||error.status!==503)throw error}
 // Only use a direct authenticated path when the trusted gateway is unavailable,
 // never when a login was refused.
 const s=tokens(await direct("/auth/v1/token?grant_type=password",{email:email.trim(),password},undefined,fetcher));
 try{const rows=parse({workspaces:await direct("/rest/v1/rpc/agri_core_workspace_overview_v1",{},s.access,fetcher)});saveSession(s);return rows}
 catch(error){saveSession(null);signal(false);throw error}
}
export async function databaseOverview(fetcher:Fetcher=fetch):Promise<DatabaseWorkspace[]>{
 if(overviewPending)return overviewPending;
 overviewPending=(async()=>{try{return getSession()?await directOverview(fetcher):parse(await gateway("session",fetcher))}catch(error){signal(false);throw error}finally{overviewPending=null}})();
 return overviewPending;
}
export async function disconnectDatabase(fetcher:Fetcher=fetch){
 const s=getSession();saveSession(null);signal(false);
 if(s)await direct("/auth/v1/logout?scope=local",{},s.access,fetcher).catch(()=>{});
 else await gateway("logout",fetcher,{});
}
