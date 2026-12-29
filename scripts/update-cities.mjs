// Rebuilds the local city list from the official IBGE service. Review the difference before publishing.
import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';

const url='https://servicodados.ibge.gov.br/api/v1/localidades/municipios?view=nivelado';
const response=await fetch(url,{signal:AbortSignal.timeout(60000),redirect:'error'});
assert.equal(response.status,200,'IBGE indisponível');
const cities=(await response.json()).map(c=>[String(c['municipio-id']),c['municipio-nome'],c['UF-sigla']])
  .sort((a,b)=>a[1].localeCompare(b[1],'pt-BR')||a[2].localeCompare(b[2]));
assert.ok(cities.length>=5570,'Lista incompleta');
assert.equal(new Set(cities.map(c=>c[0])).size,cities.length);
assert.equal(new Set(cities.map(c=>c[2])).size,27);
assert.ok(cities.every(([code,name,state])=>/^\d{7}$/.test(code)&&name&&/^[A-Z]{2}$/.test(state)));
writeFileSync(new URL('../apps/web/public/fiscal/cities.json',import.meta.url),
  JSON.stringify({source:url,checkedAt:new Date().toISOString().slice(0,10),cities})+'\n');
console.log(cities.length,'municípios gravados');
