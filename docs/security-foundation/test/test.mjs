import {PGlite} from '@electric-sql/pglite';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const db=new PGlite();
await db.exec(`
create role anon; create role authenticated; create schema auth; create schema private;
create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
grant usage on schema auth to authenticated,anon;
create table agri_shops(id uuid primary key,is_active boolean default true,owner_user_id uuid);
create table agri_branches(id uuid primary key,shop_id uuid not null,is_active boolean default true,unique(shop_id,id));
create table agri_customers(id uuid primary key,shop_id uuid not null,is_active boolean default true,unique(shop_id,id));
create table agri_users(id uuid primary key,shop_id uuid not null,auth_user_id uuid,is_active boolean default true,unique(shop_id,id));
create table agri_roles(id uuid primary key,shop_id uuid not null);
create table agri_user_roles(user_id uuid,role_id uuid);
create table agri_role_permissions(role_id uuid,permission_id uuid);
create table agri_permissions(id uuid primary key,permission_code text);
create table agri_accounts(id uuid primary key,shop_id uuid not null,is_active boolean default true,account_type text,unique(shop_id,id));
create table agri_sales_invoices(id uuid primary key,shop_id uuid not null,branch_id uuid not null,customer_id uuid,invoice_number text,
  invoice_date timestamptz not null,status text,grand_total numeric,amount_paid numeric,balance_due numeric,unique(shop_id,id));
create table agri_document_sequences(id uuid primary key,shop_id uuid,branch_id uuid,document_type text,prefix text,next_number bigint,padding smallint,unique(shop_id,branch_id,document_type));
create table agri_payments(id uuid primary key default gen_random_uuid(),shop_id uuid not null,branch_id uuid not null,
 payment_number text not null,payment_date timestamptz,party_type text,customer_id uuid,direction text,method text,amount numeric,reference_no text,status text,unique(shop_id,id),unique(shop_id,payment_number));
create table agri_payment_allocations(id uuid primary key default gen_random_uuid(),shop_id uuid,payment_id uuid,sales_invoice_id uuid,purchase_order_id uuid,allocated_amount numeric);
create table agri_journal_entries(id uuid primary key default gen_random_uuid(),shop_id uuid,branch_id uuid,journal_number text unique,journal_date date,source_type text,source_id uuid,narration text,status text);
create table agri_journal_lines(id uuid primary key default gen_random_uuid(),shop_id uuid,journal_entry_id uuid,account_id uuid,debit numeric,credit numeric,description text);
create table agri_audit_logs(id bigint generated always as identity primary key,shop_id uuid,actor_user_id uuid,action text,entity_table text,entity_id uuid,old_data jsonb,new_data jsonb,request_id text,created_at timestamptz default now(),foreign key(shop_id,actor_user_id) references agri_users(shop_id,id));
create function private.agri_write_audit_log() returns trigger language plpgsql as $$begin return new;end$$;
`);
await db.exec(await readFile(new URL('../01-payment-security-candidate.sql',import.meta.url),'utf8'));
await db.exec(await readFile(new URL('../02-receipt-audit-candidate.sql',import.meta.url),'utf8'));
await db.exec(await readFile(new URL('../03-principal-reversal-candidate.sql',import.meta.url),'utf8'));
const id=(n)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const [shop,other,branch,otherBranch,customer,otherCustomer,owner,otherOwner,staff,limited,employee,limitedEmployee,role,permission,receivable,cash,invoice,invoice2,otherInvoice,seq] = Array.from({length:20},(_,i)=>id(i+1));
await db.exec(`
insert into agri_shops values('${shop}',true,'${owner}'),('${other}',true,'${otherOwner}');
insert into agri_branches values('${branch}','${shop}',true),('${otherBranch}','${other}',true);
insert into agri_customers values('${customer}','${shop}',true),('${otherCustomer}','${other}',true);
insert into agri_users values('${employee}','${shop}','${staff}',true),('${limitedEmployee}','${shop}','${limited}',true);
insert into agri_roles values('${role}','${shop}'); insert into agri_permissions values('${permission}','FARMER_PAYMENT_POST');
insert into agri_user_roles values('${employee}','${role}'); insert into agri_role_permissions values('${role}','${permission}');
insert into agri_accounts values('${receivable}','${shop}',true,'ASSET'),('${cash}','${shop}',true,'ASSET');
insert into private.agri_payment_account_map values('${shop}','CASH','${cash}','${receivable}'),('${shop}','UPI','${cash}','${receivable}');
insert into agri_sales_invoices values('${invoice}','${shop}','${branch}','${customer}','INV-01','2020-01-01','POSTED',10000,0,10000),
('${invoice2}','${shop}','${branch}','${customer}','INV-02','2020-01-01','POSTED',5000,0,5000),
('${otherInvoice}','${other}','${otherBranch}','${otherCustomer}','OTHER-01','2020-01-01','POSTED',8000,0,8000);
insert into agri_document_sequences values('${seq}','${shop}','${branch}','PAYMENT_RECEIPT','RC-',1,6);
`);
for(const table of ['agri_payments','agri_payment_allocations','agri_sales_invoices','agri_document_sequences','agri_journal_entries','agri_journal_lines']){
 await db.exec('create trigger agri_audit_row_change after insert or update or delete on '+table+' for each row execute function private.agri_write_audit_log()');
}
const sql='select public.agri_collect_principal_v1($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) as result';
async function call({actor=owner,req=id(100),amt=4000,method='CASH',ref=null,alloc=[{invoice_id:invoice,amount:amt}],confirm=false,shopId=shop,branchId=branch,customerId=customer}={}){
 await db.exec('set role authenticated');
 try {await db.query("select set_config('request.jwt.claim.sub',$1,false)",[actor]); return (await db.query(sql,[shopId,branchId,customerId,req,'2020-02-01',amt,method,ref,JSON.stringify(alloc),confirm])).rows[0].result;}
 finally {await db.exec('reset role');}
}
async function reverse({actor=owner,payment,req=id(201),day='2020-02-02',reason='QA entry correction',shopId=shop}={}){
 await db.exec('set role authenticated');
 try{await db.query("select set_config('request.jwt.claim.sub',$1,false)",[actor]);return (await db.query('select public.agri_reverse_principal_v1($1,$2,$3,$4,$5) r',[shopId,payment,req,day,reason])).rows[0].r;}
 finally{await db.exec('reset role');}
}
async function payment(number){return (await db.query('select id from agri_payments where payment_number=$1',[number])).rows[0].id}
async function count(t){return Number((await db.query('select count(*) n from '+t)).rows[0].n)}
async function due(i=invoice){return Number((await db.query('select balance_due from agri_sales_invoices where id=$1',[i])).rows[0].balance_due)}
let pass=0;
async function test(name,fn){await fn();pass++; console.log('PASS',name)}
try {
 await test('owner posts ₹4,000 atomically',async()=>{const x=await call();assert.equal(x.payment_number,'RC-000001'); assert.equal(await due(),6000);assert.equal(await count('agri_payments'),1);assert.equal(await count('agri_payment_allocations'),1);assert.equal(await count('agri_journal_lines'),2); const j=(await db.query('select sum(debit) debit,sum(credit) credit from agri_journal_lines')).rows[0]; assert.equal(Number(j.debit),4000);assert.equal(Number(j.credit),4000);});
 await test('identical request returns same receipt without extra posting',async()=>{assert.equal((await call()).payment_number,'RC-000001');assert.equal(await due(),6000);assert.equal(await count('agri_payments'),1)});
 await test('changed payload with same request is rejected',async()=>{await assert.rejects(call({amt:5000}),/Request already used/);assert.equal(await due(),6000)});
 await test('shop without membership cannot read/post',async()=>{await assert.rejects(call({actor:otherOwner,req:id(101)}),/Not authorized/);assert.equal(await due(),6000)});
 await test('staff without payment permission denied',async()=>{await assert.rejects(call({actor:limited,req:id(102)}),/Not authorized/)});
 await test('disabled employee and disabled branch denied',async()=>{await db.query('update agri_users set is_active=false where id=$1',[employee]);await assert.rejects(call({actor:staff,req:id(113)}),/Not authorized/);await db.query('update agri_users set is_active=true where id=$1',[employee]);await db.query('update agri_branches set is_active=false where id=$1',[branch]);await assert.rejects(call({req:id(114)}),/Branch not found/);await db.query('update agri_branches set is_active=true where id=$1',[branch]);});
 await test('cross-customer or cross-firm invoice denied',async()=>{await assert.rejects(call({req:id(103),alloc:[{invoice_id:otherInvoice,amount:4000}]}),/Invoice no longer eligible/);assert.equal(await due(otherInvoice),8000)});
 await test('overpayment rejected without sequence, journal or audit changes',async()=>{const audits=await count('agri_audit_logs');await assert.rejects(call({req:id(104),amt:7000}),/Invoice no longer eligible/);assert.equal(await count('agri_audit_logs'),audits);assert.equal(await count('agri_payments'),1);assert.equal(await due(),6000)});
 await test('negative and excessive precision rejected',async()=>{for(const amt of [-1,1.001])await assert.rejects(call({req:id(105),amt}),/Invalid payment amount/)});
 await test('duplicate allocation lines rejected',async()=>{await assert.rejects(call({req:id(106),amt:1000,alloc:[{invoice_id:invoice,amount:500},{invoice_id:invoice,amount:500}]}),/Invalid invoice allocation/)});
 await test('authorized employee posts and audit maps both identities',async()=>{const x=await call({actor:staff,req:id(107),amt:500,method:'UPI',ref:'REF-1'});assert.equal(x.payment_number,'RC-000002');assert.equal(await due(),5500);const a=(await db.query("select actor_user_id,auth_actor_id,change_reason from agri_audit_logs where request_id=$1 and entity_table='agri_payments'",[id(107)])).rows[0];assert.equal(a.actor_user_id,employee);assert.equal(a.auth_actor_id,staff);assert.equal(a.change_reason,'Farmer principal receipt')});
 await test('duplicate digital reference blocked case-insensitively',async()=>{await assert.rejects(call({req:id(108),amt:500,method:'UPI',ref:' ref-1 '}),/Payment reference already recorded/);assert.equal(await due(),5500)});
 await test('similar no-reference entry requires confirmation',async()=>{await assert.rejects(call({req:id(109),amt:500,method:'UPI'}),/Confirm separate genuine payment/);assert.equal(await due(),5500);await call({req:id(109),amt:500,method:'UPI',confirm:true});assert.equal(await due(),5000)});
 await test('late failure rolls back bill, receipt, sequence and audit',async()=>{await db.exec("create function private.inject_failure() returns trigger language plpgsql as $$begin raise exception 'Injected audit outage';end$$; create trigger inject_failure before insert on agri_journal_lines for each row execute function private.inject_failure()");const audits=await count('agri_audit_logs');const payments=await count('agri_payments');await assert.rejects(call({req:id(110),amt:100}),/Injected audit outage/);assert.equal(await due(),5000);assert.equal(await count('agri_payments'),payments);assert.equal(await count('agri_audit_logs'),audits);await db.exec('drop trigger inject_failure on agri_journal_lines');assert.equal((await call({req:id(110),amt:100})).payment_number,'RC-000004');assert.equal(await due(),4900)});
 await test('two invoices allocated with exact sum',async()=>{await call({req:id(111),amt:5000,alloc:[{invoice_id:invoice,amount:4900},{invoice_id:invoice2,amount:100}]});assert.equal(await due(),0);assert.equal(await due(invoice2),4900);assert.equal((await db.query('select status from agri_sales_invoices where id=$1',[invoice])).rows[0].status,'PAID')});
 await test('anonymous cannot execute public endpoint',async()=>{await db.exec('set role anon');try{await assert.rejects(db.query(sql,[shop,branch,customer,id(112),'2020-02-01',100,'CASH',null,JSON.stringify([{invoice_id:invoice2,amount:100}]),false]),/permission denied/)}finally{await db.exec('reset role')}});
 await test('owner receipt read tallies and cross-shop receipt read denied',async()=>{
   const p=(await db.query("select id from agri_payments where payment_number='RC-000001'")).rows[0].id;
   await db.exec('set role authenticated');
   try {await db.query("select set_config('request.jwt.claim.sub',$1,false)",[owner]);
    const x=(await db.query('select public.agri_read_receipt_v1($1,$2) r',[shop,p])).rows[0].r;
    assert.equal(x.amount,4000);assert.equal(x.allocations[0].invoice_number,'INV-01');assert.equal(x.journals[0].debit,4000);assert.equal(x.journals[0].credit,4000);
    await db.query("select set_config('request.jwt.claim.sub',$1,false)",[otherOwner]);
    await assert.rejects(db.query('select public.agri_read_receipt_v1($1,$2)',[shop,p]),/Not authorized/);
   }finally{await db.exec('reset role')}
 });
 await test('owner sees linked audit history, staff cannot without audit permission',async()=>{
   await db.exec('set role authenticated');
   try {await db.query("select set_config('request.jwt.claim.sub',$1,false)",[owner]);
    const a=(await db.query('select public.agri_read_receipt_audit_v1($1,$2) r',[shop,id(100)])).rows[0].r;
    assert(a.some(x=>x.table==='agri_payments'&&x.auth_actor_id===owner));
    assert(a.some(x=>x.table==='agri_sales_invoices'&&Number(x.before.balance_due)===10000&&Number(x.after.balance_due)===6000));
    await db.query("select set_config('request.jwt.claim.sub',$1,false)",[staff]);
    await assert.rejects(db.query('select public.agri_read_receipt_audit_v1($1,$2)',[shop,id(100)]),/Not authorized/);
    await assert.rejects(db.query("delete from agri_audit_logs"),/permission denied/);
   }finally{await db.exec('reset role')}
 });
 const first=await payment('RC-000001'),multi=await payment('RC-000005');
 await test('reversal permission separate from payment posting and cross-shop access',async()=>{await assert.rejects(reverse({actor:staff,payment:first}),/Not authorized/);await assert.rejects(reverse({actor:otherOwner,payment:first}),/Not authorized/);await assert.rejects(reverse({actor:otherOwner,shopId:other,payment:first}),/not found/);assert.equal(await due(),0);});
 await test('reason required and reversal date cannot precede payment',async()=>{await assert.rejects(reverse({payment:first,reason:' '}),/reason required/);await assert.rejects(reverse({payment:first,day:'2020-01-01'}),/predates/);assert.equal(await due(),0);});
 await test('reversal restores exact principal; original receipt void but retained and journals net zero per account',async()=>{const before=await count('agri_payments');const x=await reverse({payment:first});assert.equal(x.status,'VOID');assert.equal(x.cash_refund,false);assert.equal(await due(),4000);assert.equal(await count('agri_payments'),before);assert.equal((await db.query('select status from agri_payments where id=$1',[first])).rows[0].status,'VOID');const result=await db.query("select account_id,sum(debit-credit) n from agri_journal_lines where journal_entry_id in ($1,$2) group by account_id",[x.original_journal_id,x.journal_id]);assert.equal(result.rows.length,2);assert(result.rows.every(r=>Number(r.n)===0));});
 await test('same request replay is exact; new reversal request cannot reverse twice',async()=>{const journals=await count('agri_journal_entries');const replay=await reverse({payment:first});assert.equal(replay.status,'VOID');await assert.rejects(reverse({payment:first,req:id(202)}),/already recorded/);await assert.rejects(reverse({payment:first,reason:'Changed reason'}),/Request already used/);assert.equal(await count('agri_journal_entries'),journals);assert.equal(await due(),4000);});
 await test('journal failure rolls back multi-invoice reversal with no audit or balance changes',async()=>{const audits=await count('agri_audit_logs');await db.exec("create trigger inject_failure before insert on agri_journal_lines for each row execute function private.inject_failure()");await assert.rejects(reverse({payment:multi,req:id(203)}),/Injected audit outage/);assert.equal(await due(),4000);assert.equal(await due(invoice2),4900);assert.equal(await count('agri_audit_logs'),audits);assert.equal((await db.query('select status from agri_payments where id=$1',[multi])).rows[0].status,'POSTED');await db.exec('drop trigger inject_failure on agri_journal_lines');});
 await test('multi-invoice reversal restores every allocation and audit identifies original and resulting rows',async()=>{const x=await reverse({payment:multi,req:id(203)});assert.equal(x.amount,5000);assert.equal(await due(),8900);assert.equal(await due(invoice2),5000);const audit=(await db.query("select entity_table,old_data,new_data,auth_actor_id,change_reason from agri_audit_logs where request_id=$1",['REVERSAL:'+id(203)])).rows;assert(audit.some(r=>r.entity_table==='agri_payments'&&r.old_data.status==='POSTED'&&r.new_data.status==='VOID'&&r.auth_actor_id===owner&&r.change_reason==='QA entry correction'));assert.equal(audit.filter(r=>r.entity_table==='agri_sales_invoices').length,2);});
 await test('anonymous cannot reverse and direct reversal history mutation denied',async()=>{await db.exec('set role anon');try{await assert.rejects(db.query('select public.agri_reverse_principal_v1($1,$2,$3,$4,$5)',[shop,multi,id(204),'2020-02-02','QA']),/permission denied/)}finally{await db.exec('reset role')};await db.exec('set role authenticated');try{await assert.rejects(db.query('delete from private.agri_receipt_reversals'),/permission denied/)}finally{await db.exec('reset role')}});
 await test('authorized audit reader sees reversal history, original receipt remains readable as VOID, staff cannot read reversal audit',async()=>{await db.exec('set role authenticated');try{await db.query("select set_config('request.jwt.claim.sub',$1,false)",[owner]);const audit=(await db.query('select public.agri_read_reversal_audit_v1($1,$2) r',[shop,id(203)])).rows[0].r;assert(audit.some(x=>x.table==='agri_payments'&&x.after.status==='VOID'));const receipt=(await db.query('select public.agri_read_receipt_v1($1,$2) r',[shop,multi])).rows[0].r;assert.equal(receipt.status,'VOID');assert.equal(receipt.amount,5000);assert.equal(receipt.allocations.length,2);await db.query("select set_config('request.jwt.claim.sub',$1,false)",[staff]);await assert.rejects(db.query('select public.agri_read_reversal_audit_v1($1,$2)',[shop,id(203)]),/Not authorized/)}finally{await db.exec('reset role')}});
 console.log('TOTAL',pass);
}finally{await db.close()}
