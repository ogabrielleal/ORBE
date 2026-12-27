import assert from 'node:assert/strict';
import test from 'node:test';
import {dynamicCode,validCode} from '../src/saas/pix-code.js';

test('BR Code dinâmico confere com o exemplo do Banco Central e identifica alterações',()=>{
  const code=dynamicCode('pix.example.com/8b3da2f39a4140d1a91abd93113bd441','Fulano de Tal','BRASILIA');
  assert.equal(code.slice(-8),'630464E4');
  assert.ok(validCode(code));
  assert.ok(!validCode(code.replace('BRASILIA','BRASILIO')));
  assert.equal(dynamicCode('http://example.com/path','ORBE','TESTE'),'');
  assert.equal(dynamicCode('pix.example.com/path','','TESTE'),'');
  assert.equal(dynamicCode('pix.example.com/'+'a'.repeat(80),'ORBE','TESTE'),'');
});
