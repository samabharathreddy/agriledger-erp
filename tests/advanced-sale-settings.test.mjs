import {test} from 'node:test';
import assert from 'node:assert/strict';
import {saleInterestAmount,saleInterestProblem,patchSaleDraftAttachment} from '../src/features/agri/sale-workflow.ts';
test('none never charges a stale interest value; fixed and percentage charge after discount',()=>{
 assert.equal(saleInterestAmount(900,'NONE',500),0);
 assert.equal(saleInterestAmount(900,'₹',27.255),27.26);
 assert.equal(saleInterestAmount(900,'%',5),45);
});
test('out-of-range, negative and invalid interest values cannot be posted',()=>{
 assert.match(saleInterestProblem('%',101),/0% and 100%/);
 assert.match(saleInterestProblem('₹',-1),/non-negative/);
 assert.match(saleInterestProblem('₹',Infinity),/non-negative/);
 assert.match(saleInterestProblem('unexpected',5),/valid interest type/);
 assert.equal(saleInterestProblem('%',100),'');
});
test('late attachment works on the original existing draft without overwriting newer edits or other drafts',()=>{
 const current=[{id:'a',qty:7},{id:'b',qty:9}];
 const next=patchSaleDraftAttachment(current,'a',{imageName:'photo.png',imageData:'data:image/png;base64,x'});
 assert.equal(next[0].qty,7);assert.equal(next[0].imageName,'photo.png');assert.equal(next[1],current[1]);assert.equal(current[0].imageName,undefined);
 assert.equal(patchSaleDraftAttachment([{id:'b',qty:9}],'a',{imageName:'photo.png',imageData:'x'}),null);
});

import {saleBillUsesLiveTime,effectiveSaleBillTime} from '../src/features/agri/sale-workflow.ts';
test('today\'s new draft uses the current IST minute, not the draft creation time',()=>{
 const bill={date:'2026-12-26',time:'03:01'};
 assert.equal(saleBillUsesLiveTime(bill,'2026-12-26'),true);
 assert.equal(effectiveSaleBillTime(bill,'2026-12-26','03:05'),'03:05');
 assert.equal(effectiveSaleBillTime(bill,'2026-12-26','03:06'),'03:06');
});
test('manual, historical and existing invoice times remain fixed until an explicit change',()=>{
 const fixed={date:'2026-12-26',time:'03:01',timeManuallySelected:true};
 assert.equal(effectiveSaleBillTime(fixed,'2026-12-26','03:05'),'03:01');
 assert.equal(effectiveSaleBillTime({...fixed,timeManuallySelected:false},'2026-12-26','03:05'),'03:05');
 assert.equal(effectiveSaleBillTime({date:'2026-12-25',time:'22:15'},'2026-12-26','03:05'),'22:15');
 assert.equal(effectiveSaleBillTime({date:'2026-12-26',time:'01:20',editingInvoiceId:'saved'},'2026-12-26','03:05'),'01:20');
});
