import {test} from 'node:test';
import assert from 'node:assert/strict';
import {cityState} from '../src/common/municipality.js';
import {gather,issuerFacts} from '../src/production/company-setup.js';
import {CompanyLookupController,lookupCompany,readCompany} from '../src/portfolio/company-lookup.js';

const cnpj='99026003000161';
const nfe=(emit:string,rest='')=>Buffer.from(`<?xml version="1.0" encoding="UTF-8"?><nfeProc><NFe xmlns="http://www.portalfiscal.inf.br/nfe"><infNFe><ide><cMunFG>3304557</cMunFG></ide><emit>${emit}</emit>`+
  `<dest><CNPJ>99028009000178</CNPJ><enderDest><cMun>4106902</cMun><UF>PR</UF></enderDest><IE>999</IE></dest>${rest}</infNFe></NFe></nfeProc>`);

test('NF-e fornece somente dados do emitente, nunca do destinatário',()=>{
  const facts=issuerFacts(nfe(`<CNPJ>${cnpj}</CNPJ><enderEmit><cMun>3550308</cMun><UF>SP</UF></enderEmit><IE>110.042.490.114</IE><IM>12345-6</IM><CRT>3</CRT>`),cnpj);
  assert.deepEqual(facts,{city:'3550308',state:'SP',stateRegistration:'110042490114',municipalRegistration:'123456',incidence:undefined,regime:'NORMAL'});
  const bare=issuerFacts(nfe(`<CNPJ>${cnpj}</CNPJ><enderEmit><UF>SP</UF></enderEmit>`,'<det><CSOSN>102</CSOSN></det>'),cnpj)!;
  assert.deepEqual([bare.city,bare.state,bare.stateRegistration,bare.regime],[undefined,'SP',undefined,'SIMPLES']);
  for(const [crt,regime] of [['1','SIMPLES'],['2','SIMPLES'],['4','MEI']])
    assert.equal(issuerFacts(nfe(`<CNPJ>${cnpj}</CNPJ><CRT>${crt}</CRT>`),cnpj)!.regime,regime);
});
test('nota de outra empresa, inválida ou com entidade externa é ignorada',()=>{
  assert.equal(issuerFacts(nfe('<CNPJ>99028009000178</CNPJ>'),cnpj),undefined);
  assert.equal(issuerFacts(Buffer.from('<NFe><infNFe>'),cnpj),undefined);
  assert.equal(issuerFacts(Buffer.from('<!DOCTYPE x [<!ENTITY a "b">]>'+nfe(`<CNPJ>${cnpj}</CNPJ>`)),cnpj),undefined);
  assert.equal(issuerFacts(Buffer.alloc(2_000_001,32),cnpj),undefined);
});
test('NFS-e nacional separa município do prestador e município de incidência',()=>{
  const xml=Buffer.from(`<NFSe><infNFSe><emit><CNPJ>${cnpj}</CNPJ><IM>777</IM><enderNac><cMun>3550308</cMun><UF>SP</UF></enderNac></emit><cLocIncid>3304557</cLocIncid>`+
    `<DPS><infDPS><prest><CNPJ>${cnpj}</CNPJ><regTrib><opSimpNac>3</opSimpNac></regTrib></prest><toma><CNPJ>99028009000178</CNPJ></toma></infDPS></DPS></infNFSe></NFSe>`);
  const facts=issuerFacts(xml,cnpj)!;
  assert.deepEqual([facts.city,facts.incidence,facts.municipalRegistration,facts.regime],['3550308','3304557','777','SIMPLES']);
});
test('valores repetidos são somados e a origem é a nota mais recente',()=>{
  const found=gather([{label:'NF-e 3',facts:{city:'3304557'}},{label:'NF-e 2',facts:{city:'3550308',regime:'SIMPLES'}},{label:'NF-e 1',facts:{city:'3550308'}}]);
  assert.deepEqual(found.city,[{value:'3550308',source:'NF-e 2',count:2},{value:'3304557',source:'NF-e 3',count:1}]);
  assert.deepEqual(found.incidence,[]);
});
test('código do município identifica a UF',()=>{
  assert.deepEqual(['3550308','5300108','9900000','355030'].map(cityState),['SP','DF',undefined,undefined]);
});

const answer={razao_social:'EMPRESA TESTE 11144477735',nome_fantasia:'TESTE',uf:'SP',codigo_municipio_ibge:3550308,descricao_situacao_cadastral:'ATIVA',
  cnae_fiscal:111301,cnaes_secundarios:[{codigo:6201501},{codigo:0}],opcao_pelo_simples:true,opcao_pelo_mei:false,
  qsa:[{nome_socio:'PESSOA FICTICIA'}],email:'x@example.invalid',ddd_telefone_1:'1100000000',logradouro:'RUA FICTICIA'};
test('consulta de CNPJ devolve só os campos do cadastro',()=>{
  assert.deepEqual(readCompany(answer),{legalName:'EMPRESA TESTE',tradeName:'TESTE',state:'SP',municipalityCode:'3550308',taxRegimeCode:'SIMPLES',
    cnaes:['0111301','6201501'],situation:'ATIVA'});
  assert.equal(readCompany({...answer,opcao_pelo_mei:true}).taxRegimeCode,'MEI');
  assert.equal(readCompany({...answer,opcao_pelo_simples:null,opcao_pelo_mei:null}).taxRegimeCode,'');
});
test('consulta de CNPJ trata indisponibilidade e nasce desligada',async()=>{
  const reply=(status:number,body:unknown={})=>(async()=>Response.json(body,{status})) as typeof fetch;
  for(const [status,expected] of [[404,404],[429,429],[500,502],[200,502]] as const)
    await assert.rejects(lookupCompany(cnpj,reply(status)),{status:expected});
  await assert.rejects(lookupCompany(cnpj,(async()=>{throw Error('offline');}) as typeof fetch),{status:502});
  assert.equal((await lookupCompany(cnpj,reply(200,answer))).state,'SP');
  const controller=new CompanyLookupController({} as never);
  assert.deepEqual(controller.status(),{enabled:false});
  await assert.rejects(controller.find(cnpj),{status:503});
});
