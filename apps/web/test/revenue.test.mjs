import assert from 'node:assert/strict';
import test from 'node:test';
import {isRevenue} from '../lib/revenue.ts';

test('faturamento inclui produção vendida e serviço de industrialização, sem contar remessas',()=>{
  for(const cfop of ['5101','6.101','5124','5401'])assert.equal(isRevenue('Saída','INDUSTRIALIZACAO',cfop),true,cfop);
  for(const cfop of ['5901','5902','5151',''])assert.equal(isRevenue('Saída','Industrialização',cfop),false,cfop);
  assert.equal(isRevenue('Entrada','INDUSTRIALIZACAO','5101'),false);
  assert.equal(isRevenue('Saída','SERVICO_PRESTADO',''),true);
  assert.equal(isRevenue('Saída','REMESSA','5101'),false);
});
