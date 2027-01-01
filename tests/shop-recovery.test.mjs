import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
const script = readFileSync(new URL('../public/shop-recovery.js',import.meta.url),'utf8');
const base='https://frljrnpeidnbhwruzowe.supabase.co';
const email='synthetic@example.invalid';
function setup({hash='',account=email}={}){
  const ids=['status','email','send','request','link-row','link','password','confirm','change','reset'];
  const nodes=Object.fromEntries(ids.map(id=>[id,{value:'',disabled:false,hidden:false,textContent:'',reportValidity(){return !!this.value},addEventListener(_,fn){this.handler=fn},reset(){}}]));
  nodes.email.value=email;
  nodes.password.value=nodes.confirm.value='synthetic-qa-only-password';
  const calls=[];
  const location={origin:'https://agriledger-erp.samabharathreddy0.workers.dev',pathname:'/shop-recovery.html',hash};
  runInNewContext(script,{document:{getElementById:id=>nodes[id]},location,URL,URLSearchParams,history:{replaceState(){location.hash=''}},fetch:async(url,opts)=>{
    calls.push({path:url.slice(base.length),method:opts.method,body:opts.body&&JSON.parse(opts.body),token:!!opts.headers.Authorization});
    assert.ok(url.startsWith(base+'/auth/v1/'));assert.equal(opts.redirect,'error');
    if(url.endsWith('/verify'))return new Response(JSON.stringify({access_token:'synthetic-token'}));
    if(url.endsWith('/user')&&opts.method==='GET')return new Response(JSON.stringify({email:account}));
    return new Response('{}');
  },AbortSignal,Error});
  const submit=id=>nodes[id].handler({preventDefault(){}});
  return {nodes,calls,submit,location};
}
test('requests recovery for exact entered email with same-site redirect',async()=>{
 const x=setup();await x.submit('request');assert.equal(x.calls[0].body.email,email);assert.match(x.calls[0].path,/recover\?redirect_to=/);assert.match(x.nodes.status.textContent,/accepted/);
});
test('invalid or external links never send credentials',async()=>{
 const x=setup();x.nodes.link.value='https://example.invalid/auth/v1/verify?type=recovery&token='+('a'.repeat(64));await x.submit('reset');assert.equal(x.calls.length,0);assert.match(x.nodes.status.textContent,/not an AgriLedger/);
});
test('matching recovery link verifies token then account then updates and revokes recovery session',async()=>{
 const x=setup();x.nodes.link.value=base+'/auth/v1/verify?type=recovery&token='+('a'.repeat(64));await x.submit('reset');
 assert.deepEqual(x.calls.map(c=>c.method+' '+c.path),['POST /auth/v1/verify','GET /auth/v1/user','PUT /auth/v1/user','POST /auth/v1/logout?scope=local']);
 assert.equal(x.calls[0].body.type,'recovery');assert.equal(x.calls[2].token,true);assert.match(x.nodes.status.textContent,/changed successfully/);assert.equal(x.nodes.password.value,'');
});
test('recovery token for a different email cannot update password',async()=>{
 const x=setup({account:'different@example.invalid'});x.nodes.link.value=base+'/auth/v1/verify?type=recovery&token='+('a'.repeat(64));await x.submit('reset');assert.equal(x.calls.length,2);assert.match(x.nodes.status.textContent,/does not belong/);
});
test('fragment is removed immediately; new password only sent on user submission',async()=>{
 const x=setup({hash:'#type=recovery&access_token=synthetic'});assert.equal(x.location.hash,'');assert.equal(x.calls.length,0);await x.submit('reset');assert.equal(x.calls[0].method,'GET');assert.equal(x.calls[1].method,'PUT');
});
