import test from 'node:test';
import assert from 'node:assert/strict';
import { AutomaticSandbox, AutomaticTrial } from '../src/saas/pix-automatic.js';
import { dynamicCode } from '../src/saas/pix-code.js';
import type { Order } from '../src/saas/inter-pix.js';

function simulate(){
  const qr=dynamicCode('pix.example.com/test','TESTE','SP');
  let rec:any,bill:any,paid=false,authorized=false,renewals=0,payments=0;
  const bank={
    key:'fake',receiver:{agencia:'1234',cnpj:'11222333000181',conta:'12345',nome:'TESTE'},
    charge:async(o:Order)=>({txid:o.txid,chave:'fake',valor:{original:'1.00'},status:paid?'CONCLUIDA':'ATIVA',
      calendario:{criacao:o.created_at.toISOString(),expiracao:1800},pixCopiaECola:qr,
      pix:paid?[{txid:o.txid,valor:'1.00',horario:new Date().toISOString(),endToEndId:'E'+'1'.repeat(31)}]:[]}),
    requestPix:async(path:string,method:string,data:any)=>{
      if(path==='locrec')return {id:123};
      if(path==='rec'){
        assert.equal(data.loc,123);
        assert.equal(data.ativacao.dadosJornada.txid,data.vinculo.contrato);
        return rec={...data,idRec:'RN1234567820240115abcdefghijk',dadosQR:{jornada:'JORNADA_3',pixCopiaECola:qr}};
      }
      if(path.startsWith('rec/'))return {...rec,status:authorized?'APROVADA':'CRIADA'};
      if(path==='sandbox/cob/pagamento'){paid=true;return;}
      if(path.startsWith('cobr/')&&method==='PUT'){
        renewals++;
        return bill={...data,txid:path.slice(5),status:'ATIVA'};
      }
      if(path.startsWith('cobr/'))return bill;
      if(path==='sandbox/cobr/pagamento'){
        payments++;bill.status='CONCLUIDA';throw Error('timeout');
      }
      throw Error('unknown');
    }
  };
  return {trial:new AutomaticTrial(bank as unknown as AutomaticSandbox),
    approve(){authorized=true;},unpay(){paid=false;},mismatch(){bill.valor.original='2.00';},
    counts:()=>[renewals,payments]};
}
test('Automatic Pix requires both settlement and authorization, one renewal after timeout',async()=>{
  const t=simulate();
  assert.ok((await t.trial.run('create')).code);
  await t.trial.run('authorize');
  assert.equal((await t.trial.run('verify')).step,'verify');
  assert.deepEqual(t.counts(),[0,0]);
  t.approve();
  const pair=await Promise.allSettled([t.trial.run('verify'),t.trial.run('verify')]);
  assert.equal(pair.filter(v=>v.status==='fulfilled').length,1);
  assert.equal((await t.trial.run('pay')).step,'settle');
  await assert.rejects(t.trial.run('pay'));
  assert.equal((await t.trial.run('settle')).step,'done');
  assert.deepEqual(t.counts(),[1,1]);
});
test('Authorization alone never pays a subscription',async()=>{
  const t=simulate();
  await t.trial.run('create');await t.trial.run('authorize');t.approve();t.unpay();
  assert.equal((await t.trial.run('verify')).step,'verify');
  assert.deepEqual(t.counts(),[0,0]);
});
test('Mismatched renewal is blocked',async()=>{
  const t=simulate();
  await t.trial.run('create');await t.trial.run('authorize');t.approve();
  await t.trial.run('verify');t.mismatch();
  await assert.rejects(t.trial.run('pay'));
  assert.deepEqual(t.counts(),[1,0]);
});
test('Trial disabled without sandbox configuration',async()=>{
  const bank=new AutomaticSandbox();
  Object.defineProperty(bank,'mode',{value:'production'});
  await assert.rejects(new AutomaticTrial(bank).run('create'),{status:400});
});
