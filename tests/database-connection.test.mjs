import {test} from "node:test";
import assert from "node:assert/strict";
import {connectDatabase,databaseOverview,disconnectDatabase,hasDatabaseSession,DATABASE_PUBLISHABLE_KEY,DATABASE_URL} from "../src/features/agri/database-connection.ts";
const data=[{workspace_id:"stage-uuid",workspace:"new",shop_name:"Example",party_count:1,source_due_paise:12000,posting_enabled:false}];
const response=(body,status=200)=>new Response(status===204?null:JSON.stringify(body),{status});
test("database connection uses only a publishable key and authenticated scoped RPC",async()=>{
 const calls=[];const fake=async(url,opts)=>{calls.push({url,opts});if(url.includes("grant_type=password"))return response({access_token:"synthetic-test-token",expires_in:3600,refresh_token:"discarded"});if(url.includes("/logout"))return response(null,204);return response(data)};
 assert.match(DATABASE_PUBLISHABLE_KEY,/^sb_publishable_/);
 assert.equal(hasDatabaseSession(),false);
 assert.deepEqual(await connectDatabase("qa@example.invalid","synthetic-password",fake),data);
 assert.equal(calls[0].url,DATABASE_URL+"/auth/v1/token?grant_type=password");
 assert.equal(calls[0].opts.credentials,"omit");
 assert.equal(calls[0].opts.redirect,"error");
 assert.equal(calls[1].url,DATABASE_URL+"/rest/v1/rpc/agri_core_workspace_overview_v1");
 assert.equal(calls[1].opts.headers.Authorization,"Bearer synthetic-test-token");
 assert.equal(calls[1].opts.body,"{}");
 assert.equal(hasDatabaseSession(),true);
 await disconnectDatabase(fake);
 assert.equal(hasDatabaseSession(),false);
 await assert.rejects(databaseOverview(fake),/Sign in again/);
});
test("failed or unauthorized sign in never displays local sample as database results",async()=>{
 await assert.rejects(connectDatabase("qa@example.invalid","test",async()=>response({},401)),/Sign-in required/);
 assert.equal(hasDatabaseSession(),false);
 const fake=async(url)=>url.includes("grant_type=password")?response({access_token:"synthetic-test-token",expires_in:3600}):response({malformed:true});
 await assert.rejects(connectDatabase("qa@example.invalid","test",fake),/unexpected response/);
 assert.equal(hasDatabaseSession(),false);
});
