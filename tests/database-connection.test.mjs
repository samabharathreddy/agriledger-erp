import {test} from "node:test";
import assert from "node:assert/strict";
import {connectDatabase,databaseOverview,disconnectDatabase,hasDatabaseSession} from "../src/features/agri/database-connection.ts";
import {handleAgriCloudSession} from "../src/lib/agri-cloud-session.server.ts";
const data=[{workspace_id:"stage-uuid",workspace:"new",shop_name:"Example",party_count:1,source_due_paise:12000,posting_enabled:false}];
const response=(body,status=200)=>new Response(status===204?null:JSON.stringify(body),{status,headers:{"Content-Type":"application/json"}});
const origin="https://example.invalid";
const req=(path,method="GET",body,cookie)=>new Request(origin+"/api/agri-cloud/"+path,{method,headers:{Origin:origin,"Sec-Fetch-Site":"same-origin",...(body?{"Content-Type":"application/json"}:{}),...(cookie?{Cookie:cookie}:{})},...(body?{body:JSON.stringify(body)}:{})});
test("initial sign-in is same origin; response does not include tokens",async()=>{
 const calls=[];const fake=async(url,opts)=>{calls.push({url,opts});return response(url.endsWith("logout")?{ok:true}:{workspaces:data})};
 assert.equal(hasDatabaseSession(),false);
 assert.deepEqual(await connectDatabase("qa@example.invalid","synthetic",fake),data);
 assert.equal(calls[0].url,"/api/agri-cloud/login");
 assert.equal(calls[0].opts.credentials,"same-origin");
 assert.deepEqual(await databaseOverview(fake),data);
 assert.equal(calls[1].url,"/api/agri-cloud/session");
 assert.equal(calls[1].opts.method,"GET");
 assert.equal(hasDatabaseSession(),true);
 await disconnectDatabase(fake);assert.equal(hasDatabaseSession(),false);
});
test("worker returns scoped data and HttpOnly token cookies, not raw tokens",async()=>{
 const access="synthetic-access",refresh="synthetic-refresh";
 const fake=async(url,opts)=>url.includes("grant_type=password")?response({access_token:access,refresh_token:refresh,expires_in:3600}):response(data);
 const res=await handleAgriCloudSession(req("login","POST",{email:"qa@example.invalid",password:"dummy"}),fake);
 assert.equal(res.status,200);
 const body=await res.text();assert.ok(!body.includes(access)&&!body.includes(refresh));assert.deepEqual(JSON.parse(body),{workspaces:data});
 const cookies=res.headers.getSetCookie();assert.equal(cookies.length,2);
 for(const c of cookies){assert.match(c,/HttpOnly/);assert.match(c,/Secure/);assert.match(c,/SameSite=Strict/);assert.match(c,/Path=\/api\/agri-cloud/)}
 assert.match(res.headers.get("cache-control"),/no-store/);
 const session=await handleAgriCloudSession(req("session","GET",null,"__Secure-agri-access="+access),fake);
 assert.deepEqual(await session.json(),{workspaces:data});
});
test("missing session and unrelated users cannot see shop data",async()=>{
 const fake=async(url)=>url.includes("grant_type=password")?response({access_token:"a",refresh_token:"r",expires_in:3600}):response([]);
 assert.equal((await handleAgriCloudSession(req("session"),fake)).status,401);
 const login=await handleAgriCloudSession(req("login","POST",{email:"qa@example.invalid",password:"dummy"}),fake);
 assert.equal(login.status,403);assert.equal(login.headers.getSetCookie().length,0);
});
test("invalid credentials are clear and cross-origin sign-ins denied",async()=>{
 const fake=async()=>response({error_code:"invalid_credentials"},400);
 const result=await handleAgriCloudSession(req("login","POST",{email:"qa@example.invalid",password:"synthetic"}),fake);
 assert.equal(result.status,401);assert.match((await result.json()).error,/Incorrect email or password/);
 const csrf=new Request(origin+"/api/agri-cloud/login",{method:"POST",headers:{Origin:"https://other.invalid","Content-Type":"application/json"},body:"{}"});
 assert.equal((await handleAgriCloudSession(csrf,fake)).status,403);
});
test("expired access rotates refresh tokens without exposing them",async()=>{
 const fake=async(url,opts)=>url.includes("grant_type=refresh_token")?response({access_token:"new-access",refresh_token:"new-refresh",expires_in:3600}):opts.headers.Authorization==="Bearer old-access"?response({},401):response(data);
 const res=await handleAgriCloudSession(req("session","GET",null,"__Secure-agri-access=old-access; __Secure-agri-refresh=old-refresh"),fake);
 assert.equal(res.status,200);assert.deepEqual(await res.json(),{workspaces:data});assert.equal(res.headers.getSetCookie().length,2);
});

test("gateway outage falls back to real Supabase auth and restores current tab session",async()=>{
 const calls=[];const fake=async(url,opts)=>{calls.push({url,opts});
 if(url==="/api/agri-cloud/login")return response({error:"Cloud unavailable."},503);
 if(url.includes("grant_type=password"))return response({access_token:"test-access",refresh_token:"test-refresh",expires_in:3600});
 if(url.includes("/logout"))return response(null,204);
 return response(data)};
 assert.deepEqual(await connectDatabase("qa@example.invalid","synthetic",fake),data);
 assert.ok(calls[1].url.startsWith("https://frljrnpeidnbhwruzowe.supabase.co/auth/v1/token"));
 assert.match(calls[1].opts.headers.apikey,/^sb_publishable_/);
 assert.equal(calls[2].opts.headers.Authorization,"Bearer test-access");
 assert.deepEqual(await databaseOverview(fake),data);
 assert.ok(calls[3].url.endsWith("/rest/v1/rpc/agri_core_workspace_overview_v1"));
 await disconnectDatabase(fake);
 assert.equal(hasDatabaseSession(),false);
});
test("invalid credentials never trigger alternate authentication",async()=>{
 let count=0;
 await assert.rejects(connectDatabase("qa@example.invalid","synthetic",async()=>{count++;return response({error:"Incorrect email or password"},401)}),/Incorrect email or password/);
 assert.equal(count,1);assert.equal(hasDatabaseSession(),false);
});
