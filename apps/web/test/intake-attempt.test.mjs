import {test} from 'node:test';
import assert from 'node:assert/strict';
import {beginIntakeAttempt,uploadIntakeFiles} from '../lib/intake-attempt.ts';
test('intake attempt snapshots draft and preserves one stable key',()=>{
 const form={subject:'Original'},files=['a'];let keys=0;
 const attempt=beginIntakeAttempt(form,files,()=>String(++keys));
 form.subject='Changed';files.push('b');
 assert.equal(attempt.key,'1');assert.equal(attempt.draft.subject,'Original');assert.deepEqual(attempt.files,['a']);assert.equal(keys,1);
 const separate=beginIntakeAttempt(form,files,()=>String(++keys));assert.notEqual(separate.key,attempt.key);
});
test('a partial upload can retry without repeating already confirmed files',async()=>{
 const attempt=beginIntakeAttempt({subject:'Pedido'},['a','b'],()=> 'stable-key');let calls=[];
 await assert.rejects(uploadIntakeFiles(attempt,async(file)=>{calls.push(file);if(file==='b')throw Error('Timeout');return{id:'doc-a'};}),/Timeout/);
 const ids=await uploadIntakeFiles(attempt,async(file)=>{calls.push(file);return{id:'doc-b'};});
 assert.deepEqual(ids,['doc-a','doc-b']);assert.deepEqual(calls,['a','b','b']);
 assert.equal(attempt.key,'stable-key');
 assert.deepEqual(await uploadIntakeFiles(attempt,async()=>{throw Error('No upload expected');}),ids);
});
