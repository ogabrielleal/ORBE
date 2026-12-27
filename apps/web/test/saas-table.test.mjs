import {test} from 'node:test';
import assert from 'node:assert/strict';
import {filterSaasRows,saasCellText,saasColumns} from '../lib/saas-table.ts';
test('column discovery retains fields across all displayed records',()=>{
 assert.deepEqual(saasColumns([{name:'A',status:'active'},{name:'B',detail:'x'}]),['name','status','detail']);
 assert.equal(saasCellText(0),'0');assert.equal(saasCellText(false),'false');assert.notEqual(saasCellText(null),'0');
});
test('search finds every loaded field including fields outside the initial summary',()=>{
 const rows=[{name:'First',a:1,b:2,c:3,d:4,e:5,f:6,detail:'Sao Paulo'},{name:'Second',detail:'Other'}];
 assert.deepEqual(filterSaasRows(rows,'sao paulo').map(x=>x.index),[0]);
 assert.deepEqual(filterSaasRows(rows,'').map(x=>x.index),[0,1]);
 assert.deepEqual(filterSaasRows(rows,'not present'),[]);
});

test("search also recognizes translated status labels",()=>{const rows=[{status:"past_due"},{status:"active"}];assert.deepEqual(filterSaasRows(rows,"Em atraso",(key,row)=>key==="status"&&row.status==="past_due"?"Em atraso":undefined).map(item=>item.index),[0]);});
