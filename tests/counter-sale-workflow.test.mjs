import {test} from 'node:test';
import assert from 'node:assert/strict';
import {remainingSaleStock,saleBatchStockProblem,normalizedSaleGridFields,standardSaleGridFields,lowStockAfterDraft} from '../src/features/agri/sale-workflow.ts';
import {productSearchMatches} from '../src/features/agri/sale-search.ts';
test('draft quantity reduces availability; editing restores only original sold quantity',()=>{
 const draft=[{product:'A',batch:'X',qty:3},{product:'A',batch:'Y',qty:4}];
 assert.equal(remainingSaleStock(10,'A',draft),3);
 assert.equal(remainingSaleStock(5,'A',draft,[],'X'),2);
 assert.equal(remainingSaleStock(5,'A',draft,[{product:'A',batch:'X',qty:2}],'X'),4);
});
test('duplicate batch rows are summed and checked independently from product stock',()=>{
 const batches=[{id:'1',product:'A',batchNo:'X',qty:5},{id:'2',product:'A',batchNo:'Y',qty:20}];
 const draft=[{product:'A',batch:'X',qty:3},{product:'A',batch:'X',qty:3}];
 assert.match(saleBatchStockProblem(batches,draft),/Only 5 in batch X/);
 assert.equal(saleBatchStockProblem(batches,draft,[{product:'A',batch:'X',qty:1}]),'');
 assert.equal(saleBatchStockProblem(batches,[{product:'A',batch:'Y',qty:5}]),'');
 assert.match(saleBatchStockProblem(batches,[{product:'A',batch:'UNKNOWN',qty:1}]),/not registered/);
 assert.equal(saleBatchStockProblem([],[{product:'A',batch:'MANUAL',qty:1}]),'');
});
test('grid settings are explicit and preserve toggles; malformed settings fallback',()=>{
 assert.deepEqual(normalizedSaleGridFields(null),standardSaleGridFields());
 assert.deepEqual(normalizedSaleGridFields({batch:false,brand:false,stock:true,unknown:true}),{batch:false,brand:false,discount:true,packSize:true,stock:true});
});
test('stock warning does not repeat product and uses remaining projected amount',()=>{
 const p=[{id:'a',name:'A',stock:20,reorder:10,unit:'Bag'}];
 assert.deepEqual(lowStockAfterDraft(p,[{product:'A',qty:7},{product:'A',qty:4}]),[{name:'A',remaining:9,reorder:10,unit:'Bag'}]);
 assert.deepEqual(lowStockAfterDraft(p,[{product:'A',qty:7}],[]),[]);
 assert.equal(productSearchMatches('neem IF-U-2609',{id:'u',name:'neem coated urea'},['IF-U-2609']),true);
});
