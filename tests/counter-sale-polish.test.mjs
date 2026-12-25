import {test} from 'node:test';
import assert from 'node:assert/strict';
import {farmerSearchMatches,productSearchMatches,invoiceSearchMatches,farmerInitials,counterSeasonBase,counterSeasonLabel,effectiveCounterSeason,counterSeasonOptions,farmerPopupPlacement} from '../src/features/agri/sale-search.ts';
test('global farmer search handles formatted phones and multi-field queries, not sensitive Aadhaar',()=>{
 const c={id:'qa',name:'Lakshmi Agro Farm',phone:'99490 22110',village:'Mulugu Road',district:'Warangal',type:'Farmer',crops:'Chilli Maize',aadhaarNo:'123456789012'};
 for(const q of ['lakshmi warangal','9949022110','mulugu chilli','agro farmer'])assert.equal(farmerSearchMatches(q,c),true,q);
 assert.equal(farmerSearchMatches('123456789012',c),false);
 assert.equal(farmerSearchMatches('not a farmer',c),false);
 assert.equal(farmerInitials(' Lakshmi  Agro Farm '),'LA');
 assert.equal(productSearchMatches('seed 1209',{id:'p',name:'Maize',category:'Seed',hsn:'1209'}),true);
 assert.equal(invoiceSearchMatches('RAB2627 FPS 001',{id:'i',no:'RAB2627-FPS-001'}),true);
});
test('season labels and selected series are consistent with existing numbering rules',()=>{
 assert.equal(counterSeasonBase('2026-12-25'),'RAB-26-27');
 assert.equal(counterSeasonBase('2027-02-03'),'RAB-26-27');
 assert.equal(counterSeasonBase('2026-06-10'),'KHA-26');
 assert.equal(counterSeasonLabel('RAB-26-27'),'Rabi 2026–27');
 assert.equal(effectiveCounterSeason('2026-12-25','KHA-26'),'KHA-26');
 assert.equal(effectiveCounterSeason('2026-12-25','invalid'),'RAB-26-27');
 assert.equal(counterSeasonOptions('2026-12-25')[0].value,'auto');
 assert.ok(counterSeasonOptions('2026-12-25').some(o=>o.label==='Rabi 2026–27'));
});
test('farmer popover stays within the viewport',()=>{
 for(const [width,height] of [[1366,768],[360,640],[1024,500]])for(const r of [{left:20,top:60,bottom:104,width:300},{left:900,top:height-90,bottom:height-46,width:100}]){
  const p=farmerPopupPlacement(r,width,height);assert.ok(p.left>=12);assert.ok(p.left+p.width<=width-12);assert.ok(p.top>=12);assert.ok(p.top+p.maxHeight<=height-12);assert.ok(p.width<=405);assert.ok(p.maxHeight<=344);
 }
});

test('category aliases are consistent across picker counts and invoice numbering',async()=>{
 const {saleProductCategory}=await import('../src/features/agri/sale-search.ts');
 for(const [category,expected] of [['F','Fertilizer'],['fertilisers','Fertilizer'],[' P ','Pesticide'],['pesticides','Pesticide'],['S','Seed'],['seeds','Seed'],['Equipment','Other']])assert.equal(saleProductCategory(category),expected);
});
