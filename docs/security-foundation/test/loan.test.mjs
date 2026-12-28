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
for(const f of ['01-payment-security-candidate','02-receipt-audit-candidate','03-principal-reversal-candidate','04-interest-collection-candidate','05-interest-reversal-candidate','06-credit-sale-stock-candidate','07-unpaid-sale-cancel-candidate','08-customer-credit-candidate','09-customer-refund-candidate','10-credit-refund-read-model-candidate','11-farmer-loan-candidate']) await db.exec(await readFile(new URL('../'+f+'.sql',import.meta.url),'utf8'));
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
insert into private.agri_payment_account_map values('${shop}','CASH','${cash}','${receivable}'),('${shop}','UPI','${cash}','${receivable}');
insert into agri_document_sequences values('${id(30)}','${shop}','${branch}','SALE_FERTILIZER','F-',1,4),('${id(31)}','${shop}','${branch}','SALE_SEED','S-',1,4),('${id(32)}','${shop}','${branch}','PAYMENT_RECEIPT','RC-',1,6),('${id(33)}','${shop}','${branch}','CUSTOMER_REFUND','RF-',1,6);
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
const loanAsset=id(70),loanIncome=id(71),loanPermission=id(72),loanRead=id(73);
await db.exec(`
insert into agri_accounts values('${loanAsset}','${shop}',true,'ASSET'),('${loanIncome}','${shop}',true,'INCOME');
insert into private.agri_loan_account_map values('${shop}','${loanAsset}','${loanIncome}');
insert into agri_document_sequences values('${id(74)}','${shop}','${branch}','LOAN_DISBURSEMENT','CL-',1,6),('${id(75)}','${shop}','${branch}','LOAN_RECEIPT','LR-',1,6),('${id(76)}','${shop}','${branch}','LOAN_REVERSAL','LV-',1,6);
insert into agri_permissions values('${loanPermission}','FARMER_LOAN_COLLECT'),('${loanRead}','FARMER_LOAN_READ');
insert into agri_role_permissions values('${role}','${loanPermission}'),('${role}','${loanRead}');
`);
const date30=new Date(Date.parse(today+'T00:00:00Z')-30*864e5).toISOString().slice(0,10);
const date15=new Date(Date.parse(today+'T00:00:00Z')-15*864e5).toISOString().slice(0,10);
const act=({actor=owner,request=id(seq++),loan=null,day=date30,event='DISBURSE',amount=10000,method='CASH',ref=null,reason='confirmed QA',rate=event==='DISBURSE'?2:null,period=event==='DISBURSE'?'MONTHLY':null,addInterest=event==='COLLECT',confirm=false,shopId=shop,branchId=branch,customerId=customer}={})=>user(actor,'select public.agri_post_loan_event_v1($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15) r',[shopId,branchId,customerId,loan,request,day,event,amount,method,ref,reason,rate,period,addInterest,confirm]);
const collect=(loan,patch={})=>act({loan,event:'COLLECT',day:today,amount:3000,...patch});
const read=(loan,actor=owner,shopId=shop)=>user(actor,'select public.agri_read_farmer_loan_v1($1,$2) r',[shopId,loan]);
const reverse=(event,{actor=owner,request=id(seq++),day=today,reason='QA correction',shopId=shop}={})=>user(actor,'select public.agri_reverse_loan_event_v1($1,$2,$3,$4,$5) r',[shopId,event,request,day,reason]);
const ledger=async()=>Object.fromEntries((await db.query("select account_id,sum(debit-credit) n from public.agri_journal_lines group by account_id")).rows.map(r=>[r.account_id,Number(r.n)]));
let a,p,q;
try{
 await test('loan disbursement creates exact asset and cash out, no sales or stock',async()=>{a=await act({request:id(4000)});assert.equal(a.event_number,'CL-000001');assert.equal(a.principal_due,10000);assert.equal(await count('agri_sales_invoices'),0);assert.equal(await count('agri_stock_movements'),0);assert.deepEqual(await ledger(),{[loanAsset]:10000,[cash]:-10000});assert.equal(a.transfer_initiated,false)});
 await test('same request retry returns original loan, no double debit',async()=>{assert.deepEqual(await act({request:id(4000)}),a);assert.equal(await count('private.agri_farmer_loans'),1)});
 await test('same request with altered principal rejected',async()=>assert.rejects(act({request:id(4000),amount:9999}),/Request already used/));
 await test('loan permission and cross-shop customer/branch independently rejected',async()=>{await assert.rejects(act({actor:staff}),/Not authorized/);await assert.rejects(act({customerId:otherCustomer}),/Customer not found/);await assert.rejects(act({branchId:otherBranch}),/Branch not found/);await assert.rejects(act({actor:otherOwner}),/Not authorized/)});
 await test('negative, zero, excess precision and invalid rate rejected',async()=>{for(const amount of [-1,0,1.001])await assert.rejects(act({amount}),/Valid loan amount/);await assert.rejects(act({rate:101}),/Valid agreed/);await assert.rejects(act({period:'DAILY'}),/Valid agreed/)});
 await test('interest first: 30 days, 2 percent, 3000 collected, 200 interest and 2800 principal',async()=>{p=await collect(a.loan_id,{request:id(4001)});assert.equal(p.new_interest,200);assert.equal(p.days,30);assert.equal(p.interest_paid,200);assert.equal(p.principal_paid,2800);assert.equal(p.principal_due,7200);assert.equal(p.interest_due,0);assert.deepEqual(await ledger(),{[loanAsset]:7200,[cash]:-7000,[loanIncome]:-200})});
 await test('loan receipt replay exact; invalid amount, other loan or backward date blocked',async()=>{assert.deepEqual(await collect(a.loan_id,{request:id(4001)}),p);await assert.rejects(collect(a.loan_id,{amount:7200.01}),/exceeds exact loan due/);await assert.rejects(collect(a.loan_id,{day:date15}),/precedes latest/);await assert.rejects(collect(id(9999)),/Loan unavailable/);await assert.rejects(collect(a.loan_id,{branchId:otherBranch}),/Branch not found/)});
 await test('remaining payment on same day does not add income again; paid status',async()=>{q=await collect(a.loan_id,{amount:7200});assert.equal(q.new_interest,0);assert.equal(q.total_due,0);assert.equal((await read(a.loan_id)).status,'PAID');await assert.rejects(collect(a.loan_id,{amount:1}),/Loan unavailable/)});
 await test('dependent reversal rejected; active receipts cannot be undone out of order',async()=>{await assert.rejects(reverse(p.event_id),/Reverse later loan collections/);await assert.rejects(reverse(a.event_id),/Reverse later loan collections/);await assert.rejects(reverse(q.event_id,{actor:staff}),/Not authorized/)});
 await test('reverse latest receipt with exact original journal and balance',async()=>{const r=await reverse(q.event_id,{request:id(4002)});assert.equal(r.principal_due,7200);assert.equal(r.interest_due,0);assert.deepEqual(await reverse(q.event_id,{request:id(4002)}),r);assert.equal((await read(a.loan_id)).status,'OPEN');await assert.rejects(reverse(q.event_id),/unavailable for reversal/)});
 await test('reverse initial receipt then disbursement; original retained and journals net zero',async()=>{await reverse(p.event_id);assert.equal((await read(a.loan_id)).principal_due,10000);await reverse(a.event_id);const readback=await read(a.loan_id);assert.equal(readback.status,'VOID');assert.equal(readback.principal_due,0);assert.equal(readback.events.filter(x=>x.status==='VOID').length,3);assert.equal(readback.events.filter(x=>x.type==='REVERSE').length,3);assert(Object.values(await ledger()).every(n=>n===0))});
 await test('interest-only amount carries remaining unpaid interest, not compound',async()=>{const l=await act({amount:10000});const r=await collect(l.loan_id,{amount:50});assert.equal(r.interest_paid,50);assert.equal(r.principal_paid,0);assert.equal(r.principal_due,10000);assert.equal(r.interest_due,150);const close=await collect(l.loan_id,{amount:10150});assert.equal(close.new_interest,0);assert.equal(close.interest_paid,150);assert.equal(close.principal_paid,10000);assert.equal(close.total_due,0)});
 await test('explicit waiver requires separate permission; owner can waive only new interest',async()=>{const l=await act({amount:500});await assert.rejects(collect(l.loan_id,{actor:staff,amount:100,addInterest:false}),/Not authorized to waive/);const r=await collect(l.loan_id,{amount:100,addInterest:false});assert.equal(r.new_interest,0);assert.equal(r.principal_due,400)});
 await test('digital reference case-insensitive and no-ref repeat requires confirmation',async()=>{const l=await act({amount:1000});await collect(l.loan_id,{amount:100,method:'UPI',ref:'QA-LOAN-REF'});await assert.rejects(collect(l.loan_id,{amount:75,method:'UPI',ref:'qa-loan-ref'}),/Duplicate payment reference/);await assert.rejects(collect(l.loan_id,{amount:100,method:'UPI'}),/Similar payment/);const x=await collect(l.loan_id,{amount:100,method:'UPI',confirm:true});assert.equal(x.amount,100)});
 await test('cross-shop read and direct client mutations blocked; allowed reader gets tenant loan',async()=>{assert.equal((await read(a.loan_id,staff)).loan_id,a.loan_id);await assert.rejects(read(a.loan_id,otherOwner),/Not authorized/);await assert.rejects(read(a.loan_id,otherOwner,other),/Loan not found/);await db.exec('set role authenticated');try{await assert.rejects(db.exec('update private.agri_farmer_loans set principal_due=0'),/permission denied/);await assert.rejects(db.exec('delete from private.agri_loan_events'),/permission denied/)}finally{await db.exec('reset role')}});
 await test('journal failure rolls back principal, events and draft number',async()=>{const l=await act({amount:1000});const before=await read(l.loan_id);const n=await count('private.agri_loan_events');await db.exec("create function private.qa_loan_fail() returns trigger language plpgsql as $$begin raise exception 'QA loan forced failure'; end$$;create trigger qa_loan_fail before insert on agri_journal_lines for each row execute function private.qa_loan_fail()");try{await assert.rejects(collect(l.loan_id,{amount:100}),/QA loan forced/);assert.deepEqual(await read(l.loan_id),before);assert.equal(await count('private.agri_loan_events'),n)}finally{await db.exec('drop trigger qa_loan_fail on agri_journal_lines')}});
 await test('loan audit preserves actual actor and before/after amounts',async()=>{const r=(await db.query("select count(*) n from agri_audit_logs where entity_table='agri_farmer_loans' and request_id like 'LOAN:%' and auth_actor_id=$1",[owner])).rows[0];assert(Number(r.n)>0);const rev=(await db.query("select count(*) n from agri_audit_logs where entity_table='agri_loan_events' and request_id like 'LOAN-REVERSE:%' and auth_actor_id=$1",[owner])).rows[0];assert(Number(rev.n)>0)});
 await test('ordinary receipts and loans cannot record the same bank reference in either order',async()=>{
   const sale=await post({lines:[line(batch,1)]});const l=await act({amount:1000});
   const receipt=(ref,amount=10)=>user(owner,'select public.agri_collect_principal_v1($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) r',[shop,branch,customer,id(seq++),today,amount,'UPI',ref,JSON.stringify([{invoice_id:sale.invoice_id,amount}]),false]);
   await collect(l.loan_id,{amount:111,method:'UPI',ref:'QA-CROSS-LOAN'});
   await assert.rejects(receipt('qa-cross-loan'),/reference already recorded/);
   await receipt('QA-CROSS-SALE');
   await assert.rejects(collect(l.loan_id,{amount:100,method:'UPI',ref:'qa-cross-sale'}),/Duplicate payment reference/);
   assert.equal(Number((await db.query('select balance_due b from agri_sales_invoices where id=$1',[sale.invoice_id])).rows[0].b),95);
 });
 await test('same outgoing digital reference cannot be recorded as both loan disbursement and customer refund',async()=>{
   const sale=await post({lines:[line(batch,1)]});
   await user(owner,'select public.agri_collect_principal_v1($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) r',[shop,branch,customer,id(seq++),today,105,'CASH',null,JSON.stringify([{invoice_id:sale.invoice_id,amount:105}]),false]);
   const c=await user(owner,'select public.agri_cancel_paid_sale_credit_v1($1,$2,$3,$4,$5,$6) r',[shop,sale.invoice_id,id(seq++),today,'QA cancellation',true]);
   const refund=(ref,amount)=>user(owner,'select public.agri_record_customer_refund_v1($1,$2,$3,$4,$5,$6,$7,$8,$9) r',[shop,customer,c.credit_id,id(seq++),today,amount,'UPI',ref,'QA refund']);
   await act({amount:513,method:'UPI',ref:'QA-LOAN-OUT'});
   await assert.rejects(refund('qa-loan-out',50),/reference already recorded/);
   const r=await refund('QA-REFUND-OUT',50);assert.equal(r.credit_remaining,55);
   const n=await count('private.agri_farmer_loans');
   await assert.rejects(act({amount:514,method:'UPI',ref:'qa-refund-out'}),/reference already recorded/);
   assert.equal(await count('private.agri_farmer_loans'),n);
 });
 await test('annual simple interest uses actual elapsed days and never compounds',async()=>{
   const l=await act({amount:36500,rate:24,period:'ANNUAL'});const r=await collect(l.loan_id,{amount:1000});
   assert.equal(r.new_interest,720);assert.equal(r.interest_paid,720);assert.equal(r.principal_paid,280);assert.equal(r.principal_due,36220);
   const next=await collect(l.loan_id,{amount:200});assert.equal(next.new_interest,0);assert.equal(next.principal_due,36020);
 });
 await test('cashbook includes active loan payments only with separate interest/principal; reversal does not invent new money',async()=>{
   const cashbook=(actor=owner,shopId=shop,branchId=branch)=>user(actor,'select public.agri_read_loan_cashbook_v1($1,$2,$3,$4) r',[shopId,branchId,date30,today]);
   const prior=await cashbook();const l=await act({amount:2000});const p=await collect(l.loan_id,{amount:500});let v=await cashbook();
   assert.equal(v.totals.money_out-prior.totals.money_out,2000);assert.equal(v.totals.money_in-prior.totals.money_in,500);assert.equal(v.totals.interest_collected-prior.totals.interest_collected,40);assert.equal(v.totals.principal_collected-prior.totals.principal_collected,460);
   await reverse(p.event_id);await reverse(l.event_id);v=await cashbook();assert.deepEqual(v,prior);assert.deepEqual(await cashbook(staff),prior);await assert.rejects(cashbook(otherOwner),/Not authorized/);await assert.rejects(cashbook(owner,shop,otherBranch),/Valid loan cashbook/);
 });
 await test('separate audit permission and tenant precise request; original event preserved',async()=>{
   const audit=(actor=owner,shopId=shop)=>user(actor,'select public.agri_read_loan_audit_v1($1,$2) r',[shopId,id(4001)]);
   const rows=await audit();assert(rows.some(r=>r.table==='agri_farmer_loans'&&r.before?.principal_due===10000&&r.after?.principal_due===7200));await assert.rejects(audit(staff),/Not authorized/);await assert.rejects(audit(otherOwner,other),/Loan request not found/);
 });
 console.log('TOTAL',passes,'passed');
}finally{await db.close()}
