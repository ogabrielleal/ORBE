import {test} from 'node:test';
import assert from 'node:assert/strict';
import {companies,months,sample} from '../lib/demo-documents.mjs';
import {isValidCnpj} from '../../apps/api/src/common/cnpj.ts';

test('A carteira sintética separa as atividades e usa chaves únicas em todas as competências',()=>{
  assert.equal(new Set(companies.map(c=>c.cnpj)).size,12);
  const keys=new Set();
  for(const regime of ['SIMPLES','REAL','PRESUMIDO']){
    const group=companies.filter(c=>c.regime===regime);
    assert.deepEqual(group.map(c=>c.operations.length),[1,1,1,3]);
    for(const company of group){
      assert.ok(isValidCnpj(company.cnpj));
      for(const month of months){
        const operations=new Set();
        for(let i=0;i<30;i++){
          const xml=sample(company,month,i);
          assert.match(xml,/SEM VALOR FISCAL/);
          const key=xml.match(/ Id="([^"]+)"/)[1];
          assert.ok(!keys.has(key));
          keys.add(key);
          const [issuer,buyer]=Array.from(xml.matchAll(/<CNPJ>(\d+)<\/CNPJ>/g),m=>m[1]);
          assert.ok(isValidCnpj(issuer)&&isValidCnpj(buyer));
          assert.equal(i<18?issuer:buyer,company.cnpj);
          assert.ok(xml.includes('<dhEmi>'+month));
          if(i<18){
            operations.add(xml.match(/<natOp>([^<]+)<\/natOp>/)?.[1]??'SERVICO_PRESTADO');
            assert.equal(xml.includes('<IBSCBS>'),regime!=='SIMPLES');
          }
          if(key.startsWith('NFe'))assert.match(key,/^NFe\d{44}$/);
        }
        assert.deepEqual([...operations],company.operations);
      }
    }
  }
  assert.equal(keys.size,1080);
});
