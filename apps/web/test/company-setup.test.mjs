import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {cityChoices,regimeNames,searchChoices,stateNames} from '../lib/choices.ts';
import {confirmed,setupRows,withPack} from '../lib/company-setup.ts';

const {cities}=JSON.parse(readFileSync(new URL('../public/fiscal/cities.json',import.meta.url),'utf8'));
const options=cityChoices(cities);
const pack=(code,regime,rules=[{code:'R1',tax:'DAS'}])=>({code,name:code,department:'fiscal',regime,jurisdictionType:'FEDERAL',jurisdictionCode:'BR',rules,terminations:[]});
const packs=[pack('SN','SIMPLES'),pack('LR','REAL',[{code:'A',tax:'IRPJ'},{code:'B',tax:'CBS'}]),pack('LP','PRESUMIDO')];
const empty={city:[],state:[],stateRegistration:[],municipalRegistration:[],regime:[],incidence:[]};
const from=(value,source='NF-e 9',count=1)=>[{value,source,count}];
const base={company:{city:null,state:null,stateRegistration:null,municipalRegistration:null,regime:null},canEditCompany:true,notes:1,unread:0,found:empty};
const rowsOf=(changes,draft={})=>Object.fromEntries(setupRows({...base,...changes},draft,packs,code=>code).map(r=>[r.key,r]));

test('municípios locais cobrem as 27 UFs e a busca ignora acentos',()=>{
  assert.ok(cities.length>=5570);
  assert.deepEqual([...new Set(cities.map(c=>c[2]))].sort(),Object.keys(stateNames).sort());
  assert.equal(searchChoices(options,'sao paulo/sp')[0].value,'3550308');
  assert.equal(searchChoices(options,'3550308')[0].text,'São Paulo/SP');
  assert.deepEqual(searchChoices(options,'bom jesus pb').map(o=>o.text),['Bom Jesus/PB']);
  assert.equal(searchChoices(options,'').length,40);
  assert.deepEqual(searchChoices(options,'zzzz'),[]);
});
test('o pacote define regime e jurisdição e descarta regra de outro pacote',()=>{
  assert.deepEqual(withPack({ruleCode:'A',taxCode:'IRPJ',issCity:'1'},packs[0]),{ruleCode:'R1',taxCode:'DAS',issCity:'1',fiscalPack:'SN',regimeCode:'SIMPLES',jurisdictionType:'FEDERAL',jurisdictionCode:'BR'});
  const real=withPack({},packs[1]);
  assert.deepEqual([real.ruleCode,real.taxCode],['','']);
  assert.equal(withPack({taxCode:'CBS'},packs[1]).taxCode,'CBS');
  assert.deepEqual(withPack({regimeCode:'X'},undefined,'NOVO'),{regimeCode:'X',fiscalPack:'NOVO'});
});
test('sugestões das notas chegam marcadas apenas quando não há dúvida',()=>{
  const rows=rowsOf({found:{...empty,regime:from('SIMPLES'),city:from('3550308','NF-e 9',3),state:from('SP'),stateRegistration:from('123')}});
  assert.ok(rows.fiscalPack.selected&&rows.issCity.selected&&rows.electronicBookState.selected&&rows.stateRegistration.selected);
  assert.equal(rows.issCity.choices[0].source,'NF-e 9 e mais 2');
  const split=rowsOf({found:{...empty,city:[...from('3550308'),...from('3304557','NF-e 8')]}}).issCity;
  assert.deepEqual([split.value,split.selected,!!split.note],['',false,true]);
});
test('Lucro Real ou Presumido sempre pede confirmação',()=>{
  const unknown=rowsOf({found:{...empty,regime:from('NORMAL')}}).fiscalPack;
  assert.deepEqual([unknown.choices.map(c=>c.value),unknown.value,unknown.selected],[['LR','LP'],'',false]);
  const known=rowsOf({company:{...base.company,regime:'REAL'},found:{...empty,regime:from('NORMAL')}}).fiscalPack;
  assert.deepEqual([known.value,known.selected,!!known.note],['LR',false,true]);
  const conflict=rowsOf({company:{...base.company,regime:'REAL'},found:{...empty,regime:from('SIMPLES')}}).fiscalPack;
  assert.deepEqual([conflict.value,conflict.selected,conflict.choices.length],['',false,2]);
});
test('valor existente não é trocado sem escolha e só o confirmado é salvo',()=>{
  const data={found:{...empty,regime:from('SIMPLES'),city:from('3550308'),municipalRegistration:from('77')}};
  const draft={issCity:'3304557',categoryCode:'CLT'};
  const rows=Object.values(rowsOf(data,draft));
  assert.equal(rows.find(r=>r.key==='issCity').selected,false);
  const result=confirmed(rows,draft,packs);
  assert.equal(result.preferences.issCity,'3304557');
  assert.equal(result.preferences.fiscalPack,'SN');
  assert.equal(result.preferences.categoryCode,'CLT');
  assert.deepEqual(result.company,{municipalityCode:'3550308',municipalRegistration:'77'});
  assert.equal(confirmed(rows.map(r=>({...r,selected:false})),draft,packs).count,0);
  assert.ok(!Object.values(rowsOf({...data,canEditCompany:false})).some(r=>r.target==='company'));
});
test('incidência do serviço só é usada sem município da empresa',()=>{
  const found={...empty,incidence:from('3304557','NFS-e 1')};
  assert.equal(rowsOf({company:{...base.company,city:'3550308'},found}).issCity.value,'3550308');
  assert.equal(rowsOf({found}).issCity.value,'3304557');
  assert.ok(regimeNames.PRESUMIDO);
});
