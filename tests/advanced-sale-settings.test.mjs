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
