import assert from 'node:assert/strict';
import test from 'node:test';
import {buildRules,centsOf,draftFrom,emptyRules,knownRules,percent,pointsOf,reais} from '../lib/irpf-rules.ts';
import {caseChoices,companyChoices,corporatePacks,fileChoices,linkedChoices,requirementChoices} from '../lib/corporate-lists.ts';

const today='2026-12-29',source={title:'Fonte fictícia',url:'https://example.invalid/norma',checkedAt:'2026-12-01'};
// Fictitious table: 0% up to 1,000; 10% up to 2,000; 20% above.
const draft={year:'2026',rate:'20',cap:'500,00',legalCap:'',exemption:'',sources:[source],
  brackets:[{upTo:'1.000,00',rate:'0',deduction:'0'},{upTo:'2000',rate:'10',deduction:'100'},{upTo:'',rate:'20,0',deduction:'300,00'}]};

test('valores em reais e percentuais viram centavos e pontos-base sem arredondar',()=>{
  for(const [text,cents] of [['1.234,56','123456'],['1234,5','123450'],['1234.56','123456'],['1.234','123400'],['R$ 0,01','1'],['12.345.678,90','1234567890'],['0','0']])assert.equal(centsOf(text),cents,text);
  for(const text of ['','-1','1,234','1.23.4','abc','1.2345,00','12.34,5'])assert.equal(centsOf(text),undefined,text);
  for(const [text,points] of [['27,5',2750],['7.5%',750],['100',10000],['0,01',1]])assert.equal(pointsOf(text),points,text);
  for(const text of ['','100,01','-1','1,234'])assert.equal(pointsOf(text),undefined,text);
  assert.deepEqual([reais('123456789'),percent(2750)],['1.234.567,89','27,5']);
});
test('formulário completo gera o formato aceito pelo motor',()=>{
  const built=buildRules(draft,today);
  assert.deepEqual([built.errors,built.notes,built.year,built.sources],[[],[],2026,[source]]);
  assert.deepEqual(built.rules,{simplifiedDeductionRateBps:2000,simplifiedDeductionCapCents:'50000',brackets:[
    {upToCents:'100000',rateBps:0,deductionCents:'0'},{upToCents:'200000',rateBps:1000,deductionCents:'10000'},{upToCents:null,rateBps:2000,deductionCents:'30000'}]});
  assert.ok(knownRules(built.rules));
});
test('erros são listados e nada é presumido',()=>{
  const blank=buildRules(emptyRules('2026'),today);
  assert.ok(blank.errors.length>=5&&blank.errors.some(e=>/fonte/.test(e)));
  const errors=changes=>buildRules({...draft,...changes},today).errors.join(' ');
  assert.match(errors({brackets:[draft.brackets[1],draft.brackets[0],draft.brackets[2]]}),/Faixa 2: o limite deve ser maior/);
  assert.match(errors({brackets:[{upTo:'',rate:'0',deduction:'0'}]}),/alíquota maior que zero/);
  assert.match(errors({sources:[{...source,url:'http://example.invalid'}]}),/HTTPS/);
  assert.match(errors({sources:[{...source,checkedAt:'2027-01-01'}]}),/futura/);
  assert.match(errors({year:'26'}),/Ano-calendário/);
});
test('parcela a deduzir incoerente gera aviso, sem bloquear',()=>{
  const odd=buildRules({...draft,brackets:draft.brackets.map((b,i)=>i===2?{...b,deduction:'30,00'}:b)},today);
  assert.deepEqual([odd.errors.length,odd.notes.length],[0,1]);
  assert.match(odd.notes[0],/Faixa 3.*300,00/);
});
test('versão salva serve de base e pede nova conferência das fontes',()=>{
  const {rules}=buildRules({...draft,exemption:'900'},today),copy=draftFrom(2026,rules,[source]);
  assert.equal(copy.sources[0].checkedAt,'');
  assert.deepEqual(buildRules({...copy,sources:[source]},today).rules,rules);
  for(const other of [null,{},{...rules,extra:1},{...rules,brackets:[]},{...rules,brackets:[{upToCents:'x',rateBps:0,deductionCents:'0'}]}])assert.equal(knownRules(other),false);
});

const label=s=>({pending_documents:'Aguardando documentos',received:'Recebido',validated:'Validado'})[s]??s;
const item={id:'c1',establishmentId:'e1',caseCode:'SOC-1',caseType:'ALTERACAO_CONTRATUAL',status:'pending_documents',checklist:[{requirementCode:'ATO',description:'Ato assinado'}]};
test('processos do Societário seguem as etapas aceitas por ação',()=>{
  const cases=[item,{...item,id:'c2',status:'protocolled'},{...item,id:'c3',status:'closed'}],ids=key=>caseChoices(key,cases,[],label).map(c=>c.value);
  assert.deepEqual([ids('corporateReview'),ids('corporateDocument'),ids('corporateTransition'),ids('corporateProtocols')],[['c1'],['c1'],['c1','c2'],['c1','c2','c3']]);
  const [first]=caseChoices('corporateReview',cases,[{id:'e1',legalName:'Empresa fictícia',cnpj:'0'}],label);
  assert.deepEqual(first,{value:'c1',text:'SOC-1 · Empresa fictícia',hint:'ALTERACAO CONTRATUAL · Aguardando documentos'});
});
test('documentos: pendentes primeiro, nome restrito oculto e só departamentos aceitos',()=>{
  const rows=linkedChoices([{documentId:'aaaaaaaa-1',fileName:'antigo.pdf',requirementCode:'ATO',status:'validated'},{documentId:'bbbbbbbb-1',fileName:null,requirementCode:'X',status:'received'}],item,label);
  assert.deepEqual(rows,[{value:'bbbbbbbb-1',text:'Documento restrito · bbbbbbbb',hint:'X · Recebido'},{value:'aaaaaaaa-1',text:'antigo.pdf',hint:'Ato assinado · Validado'}]);
  const file=(id,status,departmentCode)=>({id,fileName:id,status,departmentCode});
  assert.deepEqual(fileChoices([file('a','active','CORPORATE'),file('b','active','FISCAL'),file('c','archived','GENERAL'),file('d','active','GENERAL')]).map(f=>f.value),['a','d']);
  assert.deepEqual(requirementChoices(item),[{value:'ATO',text:'Ato assinado',hint:'ATO'}]);
  assert.deepEqual(requirementChoices(undefined),[]);
  assert.equal(companyChoices([{id:'1',legalName:'A',cnpj:'0',status:'inactive'}]).length,0);
  assert.deepEqual(corporatePacks([{code:'S',name:'Societário',departmentCode:'CORPORATE',versionStatus:'active'},{code:'F',name:'Fiscal',departmentCode:'FISCAL',versionStatus:'active'},{code:'D',name:'Rascunho',departmentCode:'CORPORATE',versionStatus:'draft'}]).map(p=>p.value),['S']);
});
