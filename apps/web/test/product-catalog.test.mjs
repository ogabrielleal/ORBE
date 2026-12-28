import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {available,indexCatalog,searchCatalog,displayNcm} from '../lib/product-catalog.ts';
const data=indexCatalog(JSON.parse(readFileSync(new URL('../public/fiscal/catalog.json',import.meta.url),'utf8')));
test('Catálogo local mantém a hierarquia e o ato de cada NCM sem renderizar HTML',()=>{
  assert.ok(data.products.length>10000);
  assert.equal(new Set(data.products.map(p=>p.code)).size,data.products.length);
  assert.ok(data.products.every(p=>p.act&&p.start<=p.end&&!/<\/?(i|sub|sup)>/.test(p.label)));
  const [coffee]=searchCatalog(data,'0901.21.00','ncm');
  assert.equal(displayNcm(coffee.code),'0901.21.00');
  assert.ok(searchCatalog(data,'cafe torrado','ncm').includes(coffee));
  assert.equal(available(coffee,'2000-01-01'),false);
  assert.equal(available(coffee,data.stamp),true);
});
test('Tabela de IBS/CBS verifica classe, modelo e vigência separadamente',()=>{
  const [food]=searchCatalog(data,'200003','class');
  assert.equal(food.annex,1);
  assert.match(food.law,/#art125/i);
  assert.ok(available(food,'2026-12-01','NFE'));
  assert.ok(!available(food,'2026-12-01','NFSE'));
  assert.ok(!available(food,'2020-12-01','NFE'));
  assert.ok(data.classes.every(c=>c.law.startsWith('https://www.planalto.gov.br/')));
});
