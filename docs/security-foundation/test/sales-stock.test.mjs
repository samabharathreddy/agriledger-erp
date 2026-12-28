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
create table agri_sales_invoices(id uuid primary key default gen_random_uuid(),shop_id uuid not null,branch_id uuid not null,customer_id uuid,invoice_number text,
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

await db.exec(`
alter table agri_sales_invoices add column warehouse_id uuid, add column invoice_type text,add column subtotal numeric,add column discount_total numeric,add column tax_total numeric,add column source_type text,add column notes text;
create table agri_warehouses(id uuid primary key,shop_id uuid,branch_id uuid,is_active boolean);
create table agri_units(id uuid primary key,shop_id uuid,decimal_places integer);
create table agri_tax_rates(id uuid primary key,shop_id uuid,rate numeric,is_active boolean);
create table agri_products(id uuid primary key, shop_id uuid,base_unit_id uuid,tax_rate_id uuid,is_active boolean,product_type text,track_expiry boolean);
create table agri_stock_batches(id uuid primary key,shop_id uuid,warehouse_id uuid,product_id uuid,status text,qty_on_hand numeric,unit_cost numeric,mrp numeric,expiry_date date,manufacture_date date);
create table agri_sales_invoice_items(id uuid primary key default gen_random_uuid(),shop_id uuid,invoice_id uuid,product_id uuid,batch_id uuid,unit_id uuid,qty numeric,unit_price numeric,discount_amount numeric,tax_rate numeric,tax_amount numeric,line_total numeric);
create table agri_stock_movements(id uuid primary key default gen_random_uuid(),shop_id uuid,warehouse_id uuid,product_id uuid,batch_id uuid,movement_type text,reference_type text,reference_id uuid,movement_date timestamptz,qty_in numeric,qty_out numeric,unit_cost numeric);
`);
for(const f of ['01-payment-security-candidate','02-receipt-audit-candidate','03-principal-reversal-candidate','04-interest-collection-candidate','05-interest-reversal-candidate','06-credit-sale-stock-candidate','07-unpaid-sale-cancel-candidate']) await db.exec(await readFile(new URL('../'+f+'.sql',import.meta.url),'utf8'));
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const [shop,other,branch,otherBranch,customer,otherCustomer,owner,otherOwner,staff,employee,role,permission,receivable,cash,revenue,tax,inventory,cogs,warehouse,otherWarehouse,unit,taxrate,product,batch,batch2,seed,seedBatch,expired,foreignBatch]=Array.from({length:29},(_,i)=>id(i+1));
await db.exec(`
insert into agri_shops values('${shop}',true,'${owner}'),('${other}',true,'${otherOwner}');
insert into agri_branches values('${branch}','${shop}',true),('${otherBranch}','${other}',true);
insert into agri_customers values('${customer}','${shop}',true),('${otherCustomer}','${other}',true);
insert into agri_users values('${employee}','${shop}','${staff}',true);
insert into agri_roles values('${role}','${shop}');
insert into agri_permissions values('${permission}','FARMER_PAYMENT_POST');
insert into agri_user_roles values('${employee}','${role}');insert into agri_role_permissions values('${role}','${permission}');
insert into agri_accounts values('${receivable}','${shop}',true,'ASSET'),('${cash}','${shop}',true,'ASSET'),('${revenue}','${shop}',true,'INCOME'),('${tax}','${shop}',true,'LIABILITY'),('${inventory}','${shop}',true,'ASSET'),('${cogs}','${shop}',true,'EXPENSE');
insert into private.agri_sale_account_map values('${shop}','${receivable}','${revenue}','${tax}','${inventory}','${cogs}');
insert into private.agri_payment_account_map values('${shop}','CASH','${cash}','${receivable}');
insert into agri_document_sequences values('${id(30)}','${shop}','${branch}','SALE_FERTILIZER','F-',1,4),('${id(31)}','${shop}','${branch}','SALE_SEED','S-',1,4),('${id(32)}','${shop}','${branch}','PAYMENT_RECEIPT','RC-',1,6);
insert into agri_warehouses values('${warehouse}','${shop}','${branch}',true),('${otherWarehouse}','${other}','${otherBranch}',true);
insert into agri_units values('${unit}','${shop}',0);
insert into agri_tax_rates values('${taxrate}','${shop}',5,true);
insert into agri_products values('${product}','${shop}','${unit}','${taxrate}',true,'FERTILIZER',true),('${seed}','${shop}','${unit}','${taxrate}',true,'SEED',true);
insert into agri_stock_batches values
('${batch}','${shop}','${warehouse}','${product}','AVAILABLE',10,60,120,'2099-12-31','2020-01-01'),
('${batch2}','${shop}','${warehouse}','${product}','AVAILABLE',10,70,120,'2099-12-31','2020-01-01'),
('${seedBatch}','${shop}','${warehouse}','${seed}','AVAILABLE',10,50,120,'2099-12-31','2020-01-01'),
('${expired}','${shop}','${warehouse}','${product}','AVAILABLE',10,60,120,'2020-01-01','2019-01-01'),
('${foreignBatch}','${other}','${otherWarehouse}','${product}','AVAILABLE',10,60,120,'2099-12-31','2020-01-01');
`);
for(const t of ['agri_payments','agri_payment_allocations','agri_sales_invoices','agri_sales_invoice_items','agri_stock_batches','agri_stock_movements','agri_document_sequences','agri_journal_entries','agri_journal_lines']) await db.exec('create trigger agri_audit_row_change after insert or update or delete on '+t+' for each row execute function private.agri_write_audit_log()');
const today=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
let seq=100;
const line=(batch_id=batch,qty=2,unit_price=100)=>({batch_id,unit_id:unit,qty,unit_price});
async function user(actor,sql,params){
 await db.exec('set role authenticated');try{await db.query("select set_config('request.jwt.claim.sub',$1,false)",[actor]);return (await db.query(sql,params)).rows[0].r}finally{await db.exec('reset role')}
}
const post=({actor=owner,request=id(seq++),lines=[line()],shopId=shop,branchId=branch,warehouseId=warehouse,customerId=customer,category='FERTILIZER',type='TAX',day=today}={})=>user(actor,'select public.agri_post_credit_sale_v1($1,$2,$3,$4,$5,$6,$7,$8,$9) r',[shopId,branchId,warehouseId,customerId,request,day,category,type,JSON.stringify(lines)]);
const count=async t=>Number((await db.query('select count(*) n from '+t)).rows[0].n);
const stock=async b=>Number((await db.query('select qty_on_hand n from agri_stock_batches where id=$1',[b])).rows[0].n);
let passes=0;async function test(name,fn){await fn();console.log('PASS',name);passes++}
let saved;
try{
 await test('credit sale creates exact GST receivable, stock, movement and balanced cost journal',async()=>{saved=await post({request:id(1000)});assert.equal(saved.invoice_number,'F-0001');assert.equal(saved.grand_total,210);assert.equal(saved.cogs,120);assert.equal(await stock(batch),8);assert.equal(await count('agri_sales_invoice_items'),1);assert.equal(await count('agri_stock_movements'),1);const j=(await db.query('select sum(debit) d,sum(credit) c from agri_journal_lines')).rows[0];assert.equal(Number(j.d),330);assert.equal(Number(j.c),330);assert.ok(await count('agri_audit_logs')>=8)});
 await test('same request returns identical sale and does not decrement stock again',async()=>{assert.deepEqual(await post({request:id(1000)}),saved);assert.equal(await stock(batch),8)});
 await test('altered retry rejected',async()=>assert.rejects(post({request:id(1000),lines:[line(batch,1)]}),/Request already used/));
 await test('oversell rejected',async()=>assert.rejects(post({lines:[line(batch,9)]}),/insufficient stock/));
 await test('same batch twice rejected',async()=>assert.rejects(post({lines:[line(),line()]}),/Invalid invoice lines/));
 await test('fractional unit rejected',async()=>assert.rejects(post({lines:[line(batch,1.1)]}),/quantity precision/));
 await test('tax-inclusive price above MRP rejected',async()=>assert.rejects(post({lines:[line(batch,1,120)]}),/MRP/));
 await test('expired batch rejected',async()=>assert.rejects(post({lines:[line(expired)]}),/Expired batch/));
 await test('unknown batch MRP is not treated as unlimited price',async()=>{await db.exec("update agri_stock_batches set mrp=null where id='"+batch2+"'");await assert.rejects(post({lines:[line(batch2)]}),/MRP/);await db.exec("update agri_stock_batches set mrp=120 where id='"+batch2+"'")});
 await test('unknown batch cost is not silently treated as zero',async()=>{await db.exec("update agri_stock_batches set unit_cost=null where id='"+batch2+"'");await assert.rejects(post({lines:[line(batch2)]}),/cost not verified/);await db.exec("update agri_stock_batches set unit_cost=70 where id='"+batch2+"'")});
 await test('cross-shop batch rejected',async()=>assert.rejects(post({lines:[line(foreignBatch)]}),/unavailable/));
 await test('cross-shop customer rejected',async()=>assert.rejects(post({customerId:otherCustomer}),/Customer not found/));
 await test('cross-shop warehouse rejected',async()=>assert.rejects(post({warehouseId:otherWarehouse}),/Warehouse/));
 await test('limited staff cannot post sales',async()=>assert.rejects(post({actor:staff}),/Not authorized/));
 await test('wrong category rejected',async()=>assert.rejects(post({lines:[line(seedBatch)]}),/Product\/series/));
 await test('taxable product cannot be bill of supply',async()=>assert.rejects(post({type:'BILL_OF_SUPPLY'}),/GST mapping/));
 await test('two batches post atomically and next number has no rejected-request gaps',async()=>{const a=await post({lines:[line(batch,1),line(batch2,2)]});assert.equal(a.invoice_number,'F-0002');assert.equal(a.grand_total,315);assert.equal(await stock(batch),7);assert.equal(await stock(batch2),8)});
 await test('separate seed invoice number series',async()=>{const a=await post({lines:[line(seedBatch,1)],category:'SEED'});assert.equal(a.invoice_number,'S-0001');assert.equal(await stock(seedBatch),9)});
 await test('late journal failure rolls back invoice, stock and numbering',async()=>{await db.exec("create function private.qa_fail() returns trigger language plpgsql as $$begin raise exception 'QA forced journal failure'; end$$;create trigger qa_fail before insert on agri_journal_lines for each row execute function private.qa_fail()");const n=await count('agri_sales_invoices');await assert.rejects(post({lines:[line(batch,1)]}),/QA forced/);assert.equal(await count('agri_sales_invoices'),n);assert.equal(await stock(batch),7);await db.exec('drop trigger qa_fail on agri_journal_lines');const a=await post({lines:[line(batch,1)]});assert.equal(a.invoice_number,'F-0003');assert.equal(await stock(batch),6)});
 await test('sale receivable can accept exact partial receipt without changing stock',async()=>{const r=await user(owner,'select public.agri_collect_principal_v1($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) r',[shop,branch,customer,id(2000),today,100,'CASH',null,JSON.stringify([{invoice_id:saved.invoice_id,amount:100}]),false]);assert.equal(r.payment_number,'RC-000001');const v=(await db.query('select balance_due,status from agri_sales_invoices where id=$1',[saved.invoice_id])).rows[0];assert.equal(Number(v.balance_due),110);assert.equal(v.status,'PART_PAID');assert.equal(await stock(batch),6)});
 const cancel=({invoice,actor=owner,request=id(seq++),day=today,reason='QA cancellation',shopId=shop})=>user(actor,'select public.agri_cancel_unpaid_sale_v1($1,$2,$3,$4,$5) r',[shopId,invoice,request,day,reason]);
 let unpaid, cancelled;
 await test('cancel unpaid credit sale restores exact quantity and original journal net zero',async()=>{unpaid=await post({lines:[line(batch,1),line(batch2,2)]});const priorA=await stock(batch),priorB=await stock(batch2);cancelled=await cancel({invoice:unpaid.invoice_id,request:id(2100)});assert.equal(cancelled.status,'CANCELLED');assert.equal(cancelled.refund,false);assert.equal(await stock(batch),priorA+1);assert.equal(await stock(batch2),priorB+2);const v=(await db.query('select grand_total,balance_due,amount_paid,status from agri_sales_invoices where id=$1',[unpaid.invoice_id])).rows[0];assert.equal(Number(v.grand_total),315);assert.equal(Number(v.balance_due),0);assert.equal(v.status,'CANCELLED');const j=(await db.query('select account_id,sum(debit-credit) net from agri_journal_lines where journal_entry_id in ($1,$2) group by account_id',[unpaid.journal_id,cancelled.journal_id])).rows;assert.ok(j.every(x=>Number(x.net)===0));assert.equal(Number((await db.query("select count(*) n from agri_stock_movements where reference_id=$1 and reference_type='SALE_CANCEL'",[unpaid.invoice_id])).rows[0].n),2);});
 await test('same cancellation request replays and different request cannot restore stock twice',async()=>{const qty=await stock(batch);assert.deepEqual(await cancel({invoice:unpaid.invoice_id,request:id(2100)}),cancelled);await assert.rejects(cancel({invoice:unpaid.invoice_id}),/already cancelled/);assert.equal(await stock(batch),qty)});
 await test('changed cancellation reason cannot reuse request',async()=>assert.rejects(cancel({invoice:unpaid.invoice_id,request:id(2100),reason:'Different'}),/Request already used/));
 await test('partial paid invoice cannot be cancelled as unpaid',async()=>assert.rejects(cancel({invoice:saved.invoice_id}),/unchanged unpaid/));
 let pending;
 await test('cross-shop and limited employee cannot cancel an actual sale',async()=>{pending=await post({lines:[line(batch,1)]});await assert.rejects(cancel({invoice:pending.invoice_id,actor:otherOwner,shopId:other}),/Original atomic credit sale/);await assert.rejects(cancel({invoice:pending.invoice_id,actor:staff}),/Not authorized/)});
 await test('reason required, no date before bill',async()=>{await assert.rejects(cancel({invoice:pending.invoice_id,reason:''}),/reason and date/);await assert.rejects(cancel({invoice:pending.invoice_id,day:'2020-01-01'}),/predates/)});
 await test('expired batch is not restored as saleable stock automatically',async()=>{await db.exec("update agri_stock_batches set expiry_date='2020-01-01' where id='"+batch+"'");await assert.rejects(cancel({invoice:pending.invoice_id}),/saleable batch/);await db.exec("update agri_stock_batches set expiry_date='2099-12-31' where id='"+batch+"'")});
 await test('changed original items disallow automatic cancellation',async()=>{await db.exec("update agri_sales_invoice_items set qty=2 where invoice_id='"+pending.invoice_id+"'");await assert.rejects(cancel({invoice:pending.invoice_id}),/quantity no longer matches/);await db.exec("update agri_sales_invoice_items set qty=1 where invoice_id='"+pending.invoice_id+"'")});
 await test('late cancellation failure rolls back stock invoice audit and cancellation request',async()=>{const qty=await stock(batch);await db.exec("create trigger qa_fail before insert on agri_journal_lines for each row execute function private.qa_fail()");await assert.rejects(cancel({invoice:pending.invoice_id,request:id(2200)}),/QA forced/);assert.equal(await stock(batch),qty);assert.equal((await db.query('select status s from agri_sales_invoices where id=$1',[pending.invoice_id])).rows[0].s,'POSTED');await db.exec('drop trigger qa_fail on agri_journal_lines');const n=await cancel({invoice:pending.invoice_id,request:id(2200)});assert.equal(n.status,'CANCELLED');assert.equal(await stock(batch),qty+1)});
 await test('cancelled invoice cannot accept payment',async()=>assert.rejects(user(owner,'select public.agri_collect_principal_v1($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) r',[shop,branch,customer,id(2300),today,1,'CASH',null,JSON.stringify([{invoice_id:pending.invoice_id,amount:1}]),false]),/invoice/i));
 await test('interest-only receipt prevents unpaid cancellation until its own reversal',async()=>{await db.exec("insert into private.agri_interest_account_map values('"+shop+"','"+revenue+"')");const a=await post({lines:[line(batch,1)]});const r=await user(owner,'select public.agri_collect_interest_v2($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,false) r',[shop,branch,customer,id(2400),today,20,'CASH',null,[a.invoice_id],JSON.stringify([{invoice_id:a.invoice_id,amount:20,reason:'QA interest'}])]);assert.equal(r.interest_paid,20);assert.equal(r.principal_paid,0);await assert.rejects(cancel({invoice:a.invoice_id}),/Active payment or interest/);await user(owner,'select public.agri_reverse_interest_v2($1,$2,$3,$4,$5) r',[shop,r.payment_id,id(2401),today,'QA reverse interest']);const c=await cancel({invoice:a.invoice_id});assert.equal(c.status,'CANCELLED')});
 await test('client roles cannot update or delete posted stock and invoices directly',async()=>{await db.exec('set role authenticated');try{await assert.rejects(db.exec("update agri_stock_batches set qty_on_hand=1000"),/permission denied/);await assert.rejects(db.exec("delete from agri_sales_invoices"),/permission denied/)}finally{await db.exec('reset role')}});
 console.log('TOTAL',passes,'passed');
}finally{await db.close()}
