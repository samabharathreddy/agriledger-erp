// Same-origin authenticated gateway. No service role key or direct table writes.
// The browser never receives access/refresh tokens as readable JS values.
const URL_ROOT="https://frljrnpeidnbhwruzowe.supabase.co";
const ANON_KEY="sb_publishable_PQL02OTXR_kK966Uiu2TEA__HtBvpKy";
const PREFIX="/api/agri-cloud/";
const ACCESS="__Secure-agri-access",REFRESH="__Secure-agri-refresh";
const cookie=(name:string,value:string,age:number)=>`${name}=${encodeURIComponent(value)}; Path=/api/agri-cloud; HttpOnly; Secure; SameSite=Strict; Max-Age=${age}`;
const parse=(request:Request,name:string)=>{for(const c of (request.headers.get("cookie")||"").split(";")){const index=c.indexOf("=");if(index>=0&&c.slice(0,index).trim()===name){try{return decodeURIComponent(c.slice(index+1));}catch{return ""}}}return ""};
const json=(data:unknown,status=200,cookies:string[]=[]):Response=>{
 const headers=new Headers({"Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store","X-Content-Type-Options":"nosniff"});
 for(const c of cookies)headers.append("Set-Cookie",c);
 return new Response(JSON.stringify(data),{status,headers});
};
const clear=()=>[cookie(ACCESS,"",0),cookie(REFRESH,"",0)];
type Fetcher=typeof fetch;
type Credentials={access_token:string;refresh_token:string;expires_in:number};
const validToken=(x:unknown):x is Credentials=>!!x&&typeof x==="object"&&"access_token" in x&&typeof x.access_token==="string"&&"refresh_token" in x&&typeof x.refresh_token==="string"&&"expires_in" in x&&Number.isFinite(Number(x.expires_in))&&Number(x.expires_in)>0;
const authHeaders=(token?:string)=>({apikey:ANON_KEY,"Content-Type":"application/json",...(token?{Authorization:"Bearer "+token}:{})});
const post=(fetcher:Fetcher,path:string,body:unknown,token?:string)=>fetcher(URL_ROOT+path,{method:"POST",headers:authHeaders(token),body:JSON.stringify(body),redirect:"error",signal:AbortSignal.timeout(5000)});
function tokens(t:Credentials){return [cookie(ACCESS,t.access_token,Math.min(3600,Math.floor(Number(t.expires_in)))),cookie(REFRESH,t.refresh_token,7*24*60*60)]}
async function overview(fetcher:Fetcher,token:string){return post(fetcher,"/rest/v1/rpc/agri_core_workspace_overview_v1",{},token)}
export async function handleAgriCloudSession(req:Request,fetcher:Fetcher=fetch):Promise<Response|null>{
 const url=new URL(req.url),path=url.pathname;
 if(!path.startsWith(PREFIX))return null;
 const origin=req.headers.get("origin"),site=req.headers.get("sec-fetch-site");
 if(site==="cross-site"||(origin&&origin!==url.origin))return json({error:"Cross-origin request denied."},403);
 try{
   if(path===PREFIX+"login"){
     if(req.method!=="POST"||origin!==url.origin||!req.headers.get("content-type")?.includes("application/json"))return json({error:"Invalid sign-in request."},403);
     const body=await req.json() as {email?:unknown;password?:unknown};
     if(typeof body.email!=="string"||typeof body.password!=="string"||body.email.length>320||body.password.length>2048||!body.email.trim()||!body.password)return json({error:"Enter email and password."},400);
     const auth=await post(fetcher,"/auth/v1/token?grant_type=password",{email:body.email.trim(),password:body.password});
     if(!auth.ok){
       const e=await auth.json().catch(()=>null);
       return json({error:e?.error_code==="invalid_credentials"?"Incorrect email or password. Use the existing AgriLedger shop account.":auth.status===429?"Too many attempts. Please wait.":"Sign-in could not be completed."},auth.status===429?429:401);
     }
     const t=await auth.json();if(!validToken(t))return json({error:"Invalid sign-in response."},502);
     const res=await overview(fetcher,t.access_token);if(!res.ok)return json({error:"Database access verification failed."},403);
     const rows=await res.json();if(!Array.isArray(rows)||!rows.length)return json({error:"This account is not authorized for any AgriLedger shop."},403);
     return json({workspaces:rows},200,tokens(t));
   }
   if(path===PREFIX+"session"){
     if(req.method!=="GET")return json({error:"Method not allowed."},405);
     const access=parse(req,ACCESS),refresh=parse(req,REFRESH);
     if(access){const res=await overview(fetcher,access);if(res.ok){const rows=await res.json();if(Array.isArray(rows)&&rows.length)return json({workspaces:rows});return json({error:"Shop access unavailable."},403,clear());}if(![401,403].includes(res.status))return json({error:"Database unavailable."},503);}
     if(!refresh)return json({error:"Sign in to your shop."},401,clear());
     const auth=await post(fetcher,"/auth/v1/token?grant_type=refresh_token",{refresh_token:refresh});
     if(!auth.ok)return json({error:"Session expired. Sign in again."},401,clear());
     const t=await auth.json();if(!validToken(t))return json({error:"Invalid session."},502,clear());
     const res=await overview(fetcher,t.access_token);if(!res.ok)return json({error:"Shop access verification failed."},403,clear());
     const rows=await res.json();if(!Array.isArray(rows)||!rows.length)return json({error:"Shop access unavailable."},403,clear());
     return json({workspaces:rows},200,tokens(t));
   }
   if(path===PREFIX+"logout"){
     if(req.method!=="POST"||origin!==url.origin)return json({error:"Invalid request."},403);
     const access=parse(req,ACCESS);if(access)await post(fetcher,"/auth/v1/logout?scope=local",{},access).catch(()=>null);
     return json({ok:true},200,clear());
   }
   return json({error:"Not found."},404);
 }catch{return json({error:"Cloud database temporarily unavailable. Please retry."},503)}
}
