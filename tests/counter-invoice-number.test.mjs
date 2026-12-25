import {test} from 'node:test';
import assert from 'node:assert/strict';
import {nextCounterInvoiceNumber as next, DEMO_COUNTER_OPENINGS} from '../src/features/agri/sale-search.ts';
const season='RAB-26-27';
const row=(no,date='2026-12-25',status='Paid')=>({id:no,no,date,status});
test('a clean season starts all independent series at 0001',()=>{
 for(const code of ['F','P','S']) assert.equal(next([],season,code),`${season}-${code}-0001`);
});
test('alternating F, P and S does not advance another category',()=>{
 const rows=[];
 for(const [code,ordinal] of [['F',1],['P',1],['F',2],['S',1],['P',2],['S',2],['F',3]]){
  const no=next(rows,season,code);
  assert.equal(no,`${season}-${code}-000${ordinal}`);
  rows.push(row(no));
 }
 assert.equal(new Set(rows.map(r=>r.no)).size,7);
});
test('real prior numbers count; unrelated INV and demo floors do not',()=>{
 const rows=[row('RAB-26-27-F-0058'),row('INV-0184'),row('RAB-25-26-P-0046','2025-12-25'),row('RAB-26-27-F-0059',undefined,'Cancelled')];
 assert.equal(next(rows,season,'F'),'RAB-26-27-F-0060');
 assert.equal(next(rows,season,'P'),'RAB-26-27-P-0001');
 assert.equal(next(rows,season,'S'),'RAB-26-27-S-0001');
 assert.equal(next(rows,'KHA-26','F'),'KHA-26-F-0001');
});
test('mixed category series have separate compact counters',()=>{
 const rows=[row('RAB2627-FPS-0009'),row('RAB-26-27-FP-0003'),row('RAB-26-27-F-0002')];
 assert.equal(next(rows,season,'FPS'),'RAB2627-FPS-0010');
 assert.equal(next(rows,season,'FP'),'RAB2627-FP-0004');
 assert.equal(next(rows,season,'F'),'RAB-26-27-F-0003');
 assert.equal(next(rows,season,'P'),'RAB-26-27-P-0001');
});
test('legacy dashed, compact and short formats count only in their own season',()=>{
 const rows=[row('RAB-26-27F-0004'),row('RAB2627F5'),row('F-0006'),row('F-0099','2025-12-25'),row('S-0002'),row('P-0030','2026-07-01')];
 assert.equal(next(rows,season,'F'),'RAB-26-27-F-0007');
 assert.equal(next(rows,season,'S'),'RAB-26-27-S-0003');
 assert.equal(next(rows,season,'P'),'RAB-26-27-P-0001');
 assert.equal(next(rows,'KHA-26','P'),'KHA-26-P-0031');
});
test('reserved deleted numbers and cancelled bills never get reused',()=>{
 const rows=[row('RAB-26-27-P-0010',undefined,'Cancelled'),{id:'deleted',no:'RAB-26-27-P-0011',date:'2026-12-25'}];
 assert.equal(next(rows,season,'P'),'RAB-26-27-P-0012');
});

test('existing Rabi demo opening counters match the supplied reference and advance independently',()=>{
 const rows=[...DEMO_COUNTER_OPENINGS];
 assert.equal(next(rows,season,'F'),'RAB-26-27-F-0059');
 assert.equal(next(rows,season,'P'),'RAB-26-27-P-0047');
 assert.equal(next(rows,season,'S'),'RAB-26-27-S-0011');
 rows.push(row(next(rows,season,'P')));
 assert.equal(next(rows,season,'F'),'RAB-26-27-F-0059');
 assert.equal(next(rows,season,'P'),'RAB-26-27-P-0048');
 assert.equal(next(rows,season,'S'),'RAB-26-27-S-0011');
 for(const code of ['F','P','S'])assert.equal(next(rows,'KHA-26',code),`KHA-26-${code}-0001`);
 assert.equal(DEMO_COUNTER_OPENINGS.every(r=>r.firmId==='main'),true);
});
