// Browser-facing publishable key only. All database authorization is enforced
// on the Supabase server through authenticated shop membership checks.
export const DATABASE_URL = "https://frljrnpeidnbhwruzowe.supabase.co";
export const DATABASE_PUBLISHABLE_KEY = "sb_publishable_PQL02OTXR_kK966Uiu2TEA__HtBvpKy";
export type DatabaseWorkspace = {
  shop_id: string; shop_name: string; workspace_id: string; workspace: string;
  status: string; import_status: string; party_count: number; product_count: number;
  source_bills: number; source_receipts: number; source_due_paise: number;
  source_stock_qty: number; posting_enabled: boolean;
  pending_identity_review?:number; missing_item_bills?:number; receipts_without_firm?:number;
  posted_sales?:number; posted_payments?:number;
};
type Fetcher = typeof fetch;
type Session = {accessToken:string; expiresAt:number};
let session: Session|null = null;
const request=async(path:string,body:unknown,token:string|undefined,fetcher:Fetcher)=>{
  const r=await fetcher(DATABASE_URL+path,{
    method:"POST",credentials:"omit",redirect:"error",cache:"no-store",
    headers:{apikey:DATABASE_PUBLISHABLE_KEY,"Content-Type":"application/json",...(token?{Authorization:"Bearer "+token}:{})},
    body: JSON.stringify(body),
  });
  if(!r.ok)throw Error(r.status===401||r.status===403?"Sign-in required or access denied.":r.status===429?"Too many attempts. Please wait before retrying.":"Database request failed. Try again.");
  if(r.status===204)return null;
  return r.json();
};
export const hasDatabaseSession=()=>!!session&&session.expiresAt>Date.now()+5000;
export async function connectDatabase(email:string,password:string,fetcher:Fetcher=fetch){
  // Never persist tokens or user passwords in browser storage.
  session=null;
  if(!email.trim()||!password)throw Error("Enter your database account email and password.");
  const res=await request("/auth/v1/token?grant_type=password",{email:email.trim(),password},undefined,fetcher);
  if(typeof res?.access_token!=="string"||!Number.isFinite(Number(res.expires_in))||Number(res.expires_in)<=0)throw Error("Sign-in did not return a valid session.");
  session={accessToken:res.access_token,expiresAt:Date.now()+Number(res.expires_in)*1000};
  try{return await databaseOverview(fetcher)}catch(error){session=null;throw error}
}
export async function databaseOverview(fetcher:Fetcher=fetch):Promise<DatabaseWorkspace[]>{
  if(!hasDatabaseSession()||!session){session=null;throw Error("Sign in again to check the database.")}
  const res=await request("/rest/v1/rpc/agri_core_workspace_overview_v1",{},session.accessToken,fetcher);
  if(!Array.isArray(res)||!res.every(r=>r&&typeof r.workspace_id==="string"&&typeof r.shop_name==="string"&&typeof r.posting_enabled==="boolean"&&Number.isFinite(Number(r.party_count))&&Number.isFinite(Number(r.source_due_paise))))throw Error("Database returned an unexpected response.");
  return res;
}
export async function disconnectDatabase(fetcher:Fetcher=fetch){
  const token=session?.accessToken;session=null;
  if(token)await request("/auth/v1/logout?scope=local",{},token,fetcher).catch(()=>null);
}
