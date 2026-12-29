import test from 'node:test';
import assert from 'node:assert/strict';
import { RecurringInter, type Contract, type Renewal } from '../src/saas/pix-recurring.js';
import { dynamicCode } from '../src/saas/pix-code.js';

const o={contract:'a'.repeat(32),txid:'a'.repeat(32),environment:'sandbox',cnpj:'11222333000181',
  legal_name:'Empresa de teste',first_due:'2026-02-28',rec_id:'RN1234567820240115abcdefghijk',amount_cents:4990} as Contract;
const r={txid:'b'.repeat(32),due:'2026-03-04',amount_cents:4990} as Renewal;
class Stub extends RecurringInter {
  override get enabled(){return true;}
  override get mode(){return 'sandbox' as const;}
  override async token(){return 'test';}
  calls:{path:string;method:string;data:any}[]=[];
  reply:unknown[]=[];
  protected override async call<T>(path:string,method:string,body?:string){
    this.calls.push({path,method,data:body?JSON.parse(body):null});
    return this.reply.shift() as T;
  }
}
test('Jornada 3 binds the QR to the checkout and the authorized monthly amount',async()=>{
  const bank=new Stub();
  bank.reply.push({id:7},{idRec:o.rec_id});
  assert.equal(await bank.create(o,o.first_due),o.rec_id);
  const data=bank.calls[1]!.data;
  assert.equal(data.ativacao.dadosJornada.txid,o.txid);
  assert.equal(data.valor.valorRec,'49.90');
  const code=dynamicCode('pix.example.com/qr','ORBE','SP');
  const rec={...data,idRec:o.rec_id,status:'CRIADA',dadosQR:{jornada:'JORNADA_3',pixCopiaECola:code}};
  bank.reply.push(rec,{...rec,valor:{valorRec:'49.91'}},{...rec,idRec:'unknown'});
  assert.equal(await bank.read(o,true),code);
  await assert.rejects(bank.read(o,true));
  assert.equal(await bank.read(o),'review');
});
test('Oferta de lançamento · autorização variável, duas tarifas e nenhum valor arbitrário',async()=>{
  const bank=new Stub(),promo={...o,amount_cents:9990,regular_cents:14990};
  bank.reply.push({id:7},{idRec:o.rec_id});
  await bank.create(promo,o.first_due);
  const data=bank.calls[1]!.data;
  assert.deepEqual(data.valor,{valorMinimoRecebedor:'149.90'});
  const rec={...data,idRec:o.rec_id,status:'APROVADA'};
  bank.reply.push(rec,{...rec,valor:{valorRec:'99.90'}});
  assert.equal(await bank.read(promo),'APROVADA');
  assert.equal(await bank.read(promo),'review');
  for(const amount_cents of [9990,14990])await bank.issue(promo,{...r,amount_cents});
  assert.deepEqual(bank.calls.slice(-2).map(c=>c.data.valor.original),['99.90','149.90']);
  await assert.rejects(bank.issue(promo,{...r,amount_cents:19990}));
});
test('Scheduled bill and cancellations reuse the bank identifiers and verify settlement',async()=>{
  const bank=new Stub();
  await bank.issue(o,r);
  const request=bank.calls[0]!;
  assert.equal(request.path,'/pix/v2/cobr/'+r.txid);
  assert.equal(request.method,'PUT');
  assert.equal(request.data.calendario.dataDeVencimento,r.due);
  await assert.rejects(bank.issue(o,{...r,amount_cents:5990}));
  const bill={...request.data,txid:r.txid,status:'CONCLUIDA'};
  const p={txid:r.txid,valor:'49.90',endToEndId:'E'+'3'.repeat(31),horario:new Date().toISOString()};
  bank.reply.push({...bill,txid:o.txid},bill,{pix:[p,p]},{pix:[{...p,devolucoes:[{}]}]},{pix:[p]});
  assert.equal(await bank.bill(o,r),'review');
  assert.equal(await bank.bill(o,r),'CONCLUIDA');
  assert.equal(await bank.receipt(r),null);
  assert.equal(await bank.receipt(r),null);
  assert.deepEqual(await bank.receipt(r),p);
  await bank.cancelBill(r);await bank.cancel(o);
  assert.deepEqual(bank.calls.slice(-2),['cobr/'+r.txid,'rec/'+o.rec_id].map(path=>({
    path:'/pix/v2/'+path,method:'PATCH',data:{status:'CANCELADA'}})));
});
