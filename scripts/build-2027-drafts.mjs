// Builds the drafts of the 2027 packs from the table of local rates. Nothing is recorded in the database.
// When a rate changes: edit apps/web/public/fiscal/local-rates.json and run node scripts/build-2027-drafts.mjs.
// With --check it only tells whether the drafts still match the table.
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';
const root=fileURLToPath(new URL('../',import.meta.url)),dir=root+'docs/regras-2027/',checking=process.argv.includes('--check');
mkdirSync(dir,{recursive:true});
const table=JSON.parse(readFileSync(root+'apps/web/public/fiscal/local-rates.json','utf8'));
const jan=['2027-01-01','2027-02-28'],mar=['2027-03-01','2027-12-31'];
const checkedAt='2026-12-29',src=(title,url)=>({title,url,checkedAt});
const P='https://www.planalto.gov.br/ccivil_03/';
const S={
  lc214:src('LC 214/2025, arts. 344 e 347',P+'leis/lcp/lcp214.htm'),
  senado:src('Resolução do Senado 61/2026: CBS de referência em 10,5%','https://www2.camara.leg.br/legin/fed/ressen/2026/resolucao-61-10-dezembro-2026-800467-publicacaooriginal-182479-pl.html'),
  comunicado:src('Comunicado RFB e CGIBS de 23/12/2026','https://www.gov.br/fazenda/pt-br/canais_atendimento/imprensa/notas-conjuntas/comite-gestor-do-IBS-e-receita-federal-emitem-comunicado-conjunto-sobre-adiamento-da-reforma-tributaria'),
  irpj:src('Lei 9.249/1995: IRPJ',P+'leis/l9249.htm'),
  cgsn:src('Resolução CGSN 196/2026: anexos de 2027 e 2028','https://www.in.gov.br/web/dou/-/resolucao-cgsn-n-196-de-16-de-novembro-de-2026-745832719'),
  lc123:src('LC 123/2006: anexos I a III',P+'leis/lcp/lcp123.htm'),
  pisCum:src('Lei 9.715/1998, art. 8º: PIS de 0,65%',P+'leis/l9715.htm'),
  cofinsCum:src('Lei 9.718/1998, art. 8º: Cofins de 3%',P+'leis/l9718.htm'),
  pisNc:src('Lei 10.637/2002: PIS de 1,65%',P+'leis/2002/l10637.htm'),
  cofinsNc:src('Lei 10.833/2003: Cofins de 7,6%',P+'leis/2003/l10.833.htm'),
  irrf:src('Lei 11.482/2007, art. 1º, XII: tabela mensal',P+'_ato2007-2010/2007/lei/l11482.htm'),
  reducao:src('Lei 15.270/2025: redução mensal',P+'_ato2023-2026/2025/lei/l15270.htm'),
  cgsn190:src('Resolução CGSN 190/2026: sublimite, receita de 12 meses e anexos por atividade','https://normasinternet2.receita.fazenda.gov.br/#/consulta/externa/152832'),
  cgsn196:src('Resolução CGSN 196/2026: crédito do comprador (CGSN 140, art. 58, §§ 7º e 8º)','https://www.in.gov.br/web/dou/-/resolucao-cgsn-n-196-de-16-de-novembro-de-2026-745832719'),
  csll:src('Lei 7.689/1988, art. 3º: CSLL de 9%',P+'leis/l7689.htm'),
  csllBase:src('Lei 9.249/1995, art. 20: base da CSLL de 12% e 32%',P+'leis/l9249.htm'),
  csllLoss:src('Lei 9.065/1995, art. 16: limite de 30% na base negativa',P+'leis/l9065.htm'),
  presumption:src('LC 224/2025, art. 4º, §§ 4º e 5º: acréscimo na presunção',P+'leis/lcp/lcp224.htm'),
  presumption27:src('LC 239/2026, arts. 4º e 15: acréscimo de 20%',P+'leis/lcp/lcp239.htm'),
  bahia:src('Lei 7.014/1996 da Bahia, arts. 8º, 12-A, 15 a 17 e 23: alíquotas, antecipação e DIFAL','https://mbusca.sefaz.ba.gov.br/DITRI/leis/leis_estaduais/legest_1996_7014_icmscomnotas.pdf'),
  ricmsBa:src('RICMS da Bahia, Decreto 13.780/2012, arts. 266 a 268, 272 a 276, 289, 321 e 332','https://mbusca.sefaz.ba.gov.br/DITRI/normas_complementares/decretos/decreto_2012_13780_ricms_texto_2021.pdf'),
  stBa:src('Decreto 24.942/2026 da Bahia: pneus e água mineral saem da substituição em 01/01/2027','https://mbusca.sefaz.ba.gov.br/DITRI/normas_complementares/decretos/decreto_2026_24942.pdf'),
  icms:src('LC 87/1996, arts. 13, 19, 20 e 33: base, compensação e crédito de ICMS',P+'leis/lcp/lcp87.htm'),
  ricms:src('RICMS/SP, arts. 52 a 56-C: alíquotas internas e interestaduais','https://legislacao.fazenda.sp.gov.br/Paginas/art052.aspx'),
  icmsSn:src('RICMS/SP, art. 63, XI: crédito de fornecedor do Simples','https://legislacao.fazenda.sp.gov.br/Paginas/art063.aspx'),
  icmsBase:src('SEFAZ/SP, Resposta à Consulta 40123/2026: IBS e CBS na base do ICMS','https://legislacao.fazenda.sp.gov.br/Paginas/RC40123_2026.aspx'),
  iss:src('LC 116/2003, arts. 6º a 8º-A: ISS de 2% a 5% e retenção',P+'leis/lcp/lcp116.htm'),
  issSp:src('Lei 13.701/2003 de São Paulo, art. 16: alíquotas de ISS na capital','https://legislacao.prefeitura.sp.gov.br/leis/lei-13701-de-24-de-dezembro-de-2003/consolidado'),
  senate:src('Resolução do Senado 22/1989: alíquotas interestaduais de 12% e 7%','https://www2.camara.leg.br/legin/fed/ressen/1989/resolucao-22-19-maio-1989-481183-publicacaooriginal-1-pl.html'),
  imported:src('Resolução do Senado 13/2012: 4% para importados',P+'_ato2011-2014/2012/congresso/rsf-13-2012.htm'),
  msRate:src('Lei 6.666/2026 de MS: alíquota geral de 19% a partir de 11/03/2027','https://assets.imprensaoficial.ms.gov.br/public/prd/Diario%20Oficial/2026/12/11/DO12357_11_12_2026.pdf'),
  ipi:src('RIPI, Decreto 7.212/2010, arts. 225 a 228 e 256: crédito e saldo de IPI',P+'_ato2007-2010/2010/decreto/d7212.htm'),
  difal:src('RICMS/SP, art. 115, XV-A e § 8º: DIFAL nas compras do Simples','https://legislacao.fazenda.sp.gov.br/Paginas/art115.aspx'),
  difalRc:src('SEFAZ/SP, Resposta à Consulta 33961/2026: DIFAL na compra para revenda','https://legislacao.fazenda.sp.gov.br/Paginas/RC33961_2026.aspx'),
  advance:src('RICMS/SP, art. 426-A: antecipação na compra de outro estado','https://legislacao.fazenda.sp.gov.br/Paginas/art426a.aspx'),
  margin:src('Portaria SRE 59/2023, art. 1º: fórmula do IVA-ST ajustado','https://legislacao.fazenda.sp.gov.br/Paginas/Portaria-SRE-59-de-2023.aspx'),
  marginSn:src('SEFAZ/SP, Resposta à Consulta 28293/2023: IVA-ST original para fornecedor do Simples','https://legislacao.fazenda.sp.gov.br/Paginas/RC28293_2023.aspx'),
  advanceDifal:src('SEFAZ/SP, Resposta à Consulta 34183/2026: a antecipação já inclui o DIFAL','https://legislacao.fazenda.sp.gov.br/Paginas/RC34183_2026.aspx'),
  st:src('Resolução CGSN 140/2018, art. 28: ICMS-ST do substituto no Simples','https://normasinternet2.receita.fazenda.gov.br/#/consulta/externa/92278'),
  stSp:src('RICMS/SP, art. 268, § 2º: cálculo e prazo do ICMS-ST no Simples','https://legislacao.fazenda.sp.gov.br/Paginas/art268.aspx'),
  stEnd:src('Portaria SRE 54/2026: produtos que saem da substituição em 01/04/2027','https://legislacao.fazenda.sp.gov.br/Paginas/Portaria-SRE-54-de-2026.aspx'),
  receita:src('Receita Federal: tabelas de 2026','https://www.gov.br/receitafederal/pt-br/assuntos/meu-imposto-de-renda/tabelas/2026')
};
const sales=['REVENDA','INDUSTRIALIZACAO','SERVICO_PRESTADO'],purchases=['COMPRA','SERVICO_TOMADO'];
const limits=[18000000,36000000,72000000,180000000];
const top={REVENDA:{rate:1890,less:37800000,shares:{IRPJ:1358,CSLL:1006,CBS:3402,CPP:4234},local:{ICMS:3350,IBS:17}},
  SERVICO_PRESTADO:{rate:3290,less:64800000,shares:{IRPJ:3509,CSLL:1504,CBS:1929,CPP:3058},local:{ISS:3350,IBS:17}}};
const annex={
  REVENDA:{name:'Anexo I',rates:[400,730,950,1070,1430],less:[0,594000,1386000,2250000,8730000],keys:['IRPJ','CSLL','CBS','CPP','ICMS','IBS'],
    shares:[[550,350,1533,4150,3400,17],[550,350,1533,4150,3400,17],[550,350,1533,4200,3350,17],[550,350,1533,4200,3350,17],[550,350,1533,4200,3350,17]]},
  SERVICO_PRESTADO:{name:'Anexo III',rates:[600,1120,1350,1600,2100],less:[0,936000,1764000,3564000,12564000],keys:['IRPJ','CSLL','CBS','CPP','ISS','IBS'],
    shares:[[400,350,1543,4340,3350,17],[400,350,1691,4340,3200,19],[400,350,1641,4340,3250,19],[400,350,1641,4340,3250,19],[400,350,1543,4340,3350,17]]}
};
for(const t of Object.values(top))assert.equal(Object.values(t.shares).reduce((n,x)=>n+x),10000);
for(const a of Object.values(annex))for(const s of a.shares)if(s)assert.equal(s.reduce((n,x)=>n+x),10000,a.name);
const simples=split=>[
  ...purchases.map(operation=>({code:'DAS_'+operation,taxCode:'DAS',method:'NO_INCIDENCE',match:{operation},description:'Entradas não compõem a receita bruta do Simples Nacional'})),
  // From 2027 on, goods made by the company follow Annex I. Annex II is only for the IPI kept for the Manaus Free Trade Zone.
  ...(split?[['REVENDA','REVENDA'],['INDUSTRIALIZACAO','REVENDA'],['SERVICO_PRESTADO','SERVICO_PRESTADO']]:[['REVENDA','REVENDA'],['SERVICO_PRESTADO','SERVICO_PRESTADO']])
    .map(([operation,key])=>{const a=annex[key],t=top[key];return {code:'DAS_'+operation,taxCode:'DAS',method:'SIMPLES_PROGRESSIVE',match:{operation},roundingScope:'BATCH',
      // The ministerial committee has not said how January and February work above R$ 3.6 million. Stop instead of guessing.
      revenueLimitCents:split?'480000000':'360000000',sublimitCents:'360000000',issCapBps:500,
      bands:[...[...limits,split?360000000:null].map((limit,i)=>({upToCents:limit===null?null:String(limit),rateBps:a.rates[i],deductionCents:String(a.less[i]),annex:a.name,
        // ICMS and ISS have the same share in the annexes before and after 2027. The rest waits for the act about January and February.
        dasSharesBps:split?Object.fromEntries(a.keys.map((k,j)=>[k,a.shares[i][j]])):{[a.keys[4]]:a.shares[i][4],OUTROS:10000-a.shares[i][4]}})),
        ...(split?[{upToCents:null,rateBps:t.rate,deductionCents:String(t.less),annex:a.name,dasSharesBps:t.shares,
          localTaxes:{rateBps:a.rates[4],deductionCents:String(a.less[4]),sharesBps:t.local}}]:[])]};})];
// R$ 5 million a year, by quarter. The 20% reaches IRPJ in January and CSLL in March (LC 239/2026, art. 15).
const income=(regime,march)=>['IRPJ','CSLL'].flatMap(taxCode=>{
  const irpj=taxCode==='IRPJ',prefix=irpj?'':'CSLL_';
  const common={taxCode,rateBps:irpj?1500:900,...(irpj?{additionalThresholdCents:'6000000',additionalRateBps:1000}:{})};
  return regime==='REAL'?[{method:'ACTUAL_PROFIT',code:prefix+'RESULTADO',lossOffsetCapBps:3000,...common}]:
    sales.map(operation=>({method:'PRESUMPTIVE',code:prefix+'BASE_'+operation,presumptionRateBps:operation==='SERVICO_PRESTADO'?3200:irpj?800:1200,match:{operation},
      higherPresumption:{revenueLimitCents:'125000000',increaseBps:irpj||march?2000:1000},...common}));
});
const contributions=regime=>[['PIS',65,165],['COFINS',300,760]].flatMap(([taxCode,cumulative,full])=>[
  ...sales.map(operation=>({code:taxCode+'_'+operation,taxCode,method:'PERCENTAGE',rateBps:regime==='REAL'?full:cumulative,match:{operation}})),
  ...(regime==='REAL'
    // Services give credit only as inputs. The fiscal team must decide, so they stay without a rule and block the lot.
    ?[{code:'CREDITO_'+taxCode+'_COMPRA',taxCode,method:'CREDIT',rateBps:full,match:{operation:'COMPRA'},description:'Bens para revenda ou insumos. Uso e consumo não gera crédito'}]
    :purchases.map(operation=>({code:taxCode+'_'+operation,taxCode,method:'NO_INCIDENCE',match:{operation},description:'Regime cumulativo: entradas não geram débito nem crédito'})))]);
const reform=()=>{
  const match=operation=>({operation,taxClass:'000001',reformCst:'000'});
  return [...sales.flatMap(operation=>[
    {method:'IBS',taxCode:'IBS',code:'IBS_'+operation,match:match(operation),stateRateBps:5,municipalRateBps:5},
    {method:'CBS',taxCode:'CBS',code:'CBS_'+operation,match:match(operation),rateBps:1040}]),
  ...purchases.flatMap(operation=>[['IBS',10],['CBS',1040]].flatMap(([taxCode,rateBps])=>[
    {method:'CREDIT',taxCode,code:'CREDITO_'+taxCode+'_'+operation,match:{...match(operation),supplierRegime:'NORMAL'},rateBps,description:'Crédito integral de fornecedor do regime regular'},
    {method:'CREDIT',taxCode,code:'CREDITO_'+taxCode+'_'+operation+'_SIMPLES',match:{operation,supplierRegime:'SIMPLES'},rateBps,creditSource:'DOCUMENT',
      description:'Crédito igual ao devido pelo fornecedor no DAS, conforme a nota (LC 214, art. 47, § 9º)'},
    {method:'NO_INCIDENCE',taxCode,code:taxCode+'_'+operation+'_MEI',match:{operation,supplierRegime:'MEI'},description:'Compra de MEI não gera crédito (CGSN 140, art. 58, § 8º)'}]))];
};
// The invoice already states ICMS and ISS. The pack checks the rate against the law and never picks one by itself.
const listOf=uf=>{const x=table.icms.find(i=>i.state===uf);return [...x.rates.map(i=>i.bps),...x.products?.map(p=>p.bps)??[]];};
const internalBps=listOf('SP').sort((a,b)=>a-b),interstateBps=[table.interstate.importedBps,table.interstate.generalBps];
const reduced={states:table.interstate.reducedTo,ratesBps:[table.interstate.importedBps,table.interstate.reducedBps]};
// General internal rate of each state, from the table. Funds against poverty are apart. Sources and doubts are in REGRAS_2027.md.
const inside=(x,[from,to])=>x.rates.filter(i=>(!i.from||i.from<=to)&&(!i.to||i.to>=from)).map(i=>i.from&&i.from>from||i.to&&i.to<to?i:i.bps);
const others=march=>({internalBps:{...Object.fromEntries(table.icms.filter(x=>x.state!=='SP').map(x=>[x.state,[...inside(x,march?mar:jan),...x.products?.map(p=>p.bps)??[]]]))},interstateBps:1200,reducedBps:700,importedBps:400,
  reducedFrom:table.interstate.reducedFrom,reducedTo:reduced.states});
// Bahia: rates of purchases include the fund against poverty, when the product has it.
const bahia=table.icms.find(i=>i.state==='BA'),bahiaTotal=[...new Set([bahia.rates[0].bps,...bahia.products.map(p=>p.bps+(p.fundBps??0))])].sort((a,b)=>a-b);
// Lower loads by NCM (RICMS/BA, arts. 266 to 268). Those without an NCM in the decree stay only in the table.
const loads=bahia.benefits.items.filter(b=>b.ncm).map(({bps,ncm,except,basis,to})=>({bps,ncm,...(except?{except}:{}),basis:'RICMS/BA, '+basis,...(to?{to}:{})}));
const south={from:table.interstate.reducedFrom,rateBps:table.interstate.reducedBps};
const bahiaRules=simples=>[
  {code:'DIFAL_COMPRA_BA',taxCode:'DIFAL',method:'DIFAL',match:{operation:'COMPRA',destination:'BA'},internalRateBps:bahia.rates[0].bps,interstateRateBps:1200,baseMode:'GROSS',
    purchaseDifal:{state:'BA',internalBps:bahiaTotal,importedRateBps:400,reduced:south,useOnly:true,...(simples?{assetExempt:true}:{doubleBase:true})},
    description:'Diferença de alíquotas na compra de outro estado para uso, consumo'+(simples?'':' ou ativo')+' (Lei 7.014/1996 da Bahia)'},
  {code:'ANTECIPACAO_COMPRA_BA',taxCode:'ANTECIPACAO',method:'ANTICIPATION_TOTAL',match:{operation:'COMPRA',destination:'BA'},internalRateBps:bahia.rates[0].bps,interstateRateBps:1200,baseMode:'MVA_ADJUSTED',
    purchaseAdvance:{state:'BA',internalBps:bahiaTotal,importedRateBps:400,reduced:south,partial:simples?{presumedCredit:true,onTimeDiscountBps:2000,loads}:{creditable:true,loads}},
    description:'Antecipação parcial na compra para revenda e total no produto em substituição tributária (Lei 7.014/1996 da Bahia, arts. 8º e 12-A)'}];

// The invoice states the IPI. The rate of each product is in the TIPI, which the pack does not check.
const ipi=march=>[...['INDUSTRIALIZACAO','REVENDA'].map(operation=>({code:'IPI_'+operation,taxCode:'IPI',method:'PERCENTAGE',taxSource:'DOCUMENT',rateBps:10000,match:{operation},
    ...(!march&&operation==='INDUSTRIALIZACAO'?{taxRequired:true}:{}),description:'IPI destacado na nota'})),
  {code:'CREDITO_IPI_COMPRA',taxCode:'IPI',method:'CREDIT',taxSource:'DOCUMENT',rateBps:10000,match:{operation:'COMPRA'},description:'IPI de insumo usado na industrialização (RIPI, art. 226)'}];
const icms=march=>[...['REVENDA','INDUSTRIALIZACAO'].map(operation=>({code:'ICMS_'+operation,taxCode:'ICMS',method:'PERCENTAGE',taxSource:'DOCUMENT',rateBps:3800,match:{operation},
    stateRates:{state:'SP',internalBps,interstateBps,reduced,others:others(march)},description:'ICMS próprio destacado na nota, com a alíquota conferida'})),
  {code:'CREDITO_ICMS_COMPRA',taxCode:'ICMS',method:'CREDIT',taxSource:'DOCUMENT',rateBps:3800,match:{operation:'COMPRA'},stateRates:{state:'SP',internalBps,interstateBps,others:others(march)},
    description:'Mercadoria para revenda ou insumo. Uso e consumo não gera crédito (LC 87/1996, art. 33)'}];
const issTaken={code:'ISS_SERVICO_TOMADO',taxCode:'ISS',method:'WITHHOLDING',balanceTreatment:'LIABILITY',taxSource:'DOCUMENT',rateBps:500,minimumRateBps:200,match:{operation:'SERVICO_TOMADO'},
  description:'ISS retido do prestador, a recolher pela empresa'};
const iss=()=>[{code:'ISS_SERVICO_PRESTADO',taxCode:'ISS',method:'PERCENTAGE',taxSource:'DOCUMENT',rateBps:500,minimumRateBps:200,match:{operation:'SERVICO_PRESTADO'},
  description:'ISS da nota, menos o valor retido pelo cliente'},issTaken];
// Outside the DAS: DIFAL while the company is in it, and the regular ICMS and ISS after it is barred.
const difal={code:'DIFAL_COMPRA',taxCode:'DIFAL',method:'DIFAL',match:{operation:'COMPRA',destination:'SP'},sublimitStatus:'WITHIN',internalRateBps:1800,interstateRateBps:1200,baseMode:'GROSS',
  purchaseDifal:{state:'SP',internalBps,importedRateBps:400},description:'Diferença entre a alíquota interna e a interestadual na compra de outro estado, em guia própria'};
// Goods under substitution in the state. The list changes often, so the reviewer informs the margin of each product.
const advance={code:'ANTECIPACAO_COMPRA',taxCode:'ANTECIPACAO',method:'ANTICIPATION_TOTAL',match:{operation:'COMPRA',destination:'SP'},sublimitStatus:'WITHIN',internalRateBps:1800,interstateRateBps:1200,
  baseMode:'MVA_ADJUSTED',purchaseAdvance:{state:'SP',internalBps,importedRateBps:400},description:'Antecipação do ICMS na compra de outro estado, em guia própria (RICMS/SP, art. 426-A)'};
const withheld=['REVENDA','INDUSTRIALIZACAO'].map(operation=>({code:'ICMS_ST_'+operation,taxCode:'ICMS_ST',method:'MVA_ST',match:{operation},saleSubstitution:{state:'SP',internalBps,others:{BA:listOf('BA')}},
  description:'ICMS-ST cobrado do cliente na nota, a recolher em guia própria'}));
const barred=march=>[...icms(march),iss()[0]].map(rule=>({...rule,sublimitStatus:'EXCEEDED'}));
// IBS leaves the DAS together with ICMS and ISS. CBS stays (LC 123/2006, art. 13-A).
const barredIbs=()=>reform().filter(rule=>rule.taxCode==='IBS').map(rule=>({...rule,sublimitStatus:'EXCEEDED'}));
// Barred from the DAS, the company follows the regular rules of Bahia.
const issSimples=march=>[difal,advance,...bahiaRules(true).map(r=>({...r,sublimitStatus:'WITHIN'})),...bahiaRules(false).map(r=>({...r,code:r.code+'_FORA_DAS',sublimitStatus:'EXCEEDED'})),...withheld,...barred(march),issTaken,{code:'ISS_COMPRA',taxCode:'ISS',method:'NO_INCIDENCE',match:{operation:'COMPRA'},description:'Compra de mercadoria não tem ISS'}];
const fiscal=rules=>({schemaVersion:1,currency:'BRL',rules});
const files={};
const add=(name,packCode,versionNumber,[validFrom,validTo],pending,rules,sourceReferences)=>files[name]={packCode,versionNumber,validFrom,validTo,pending,sourceReferences,rules};
const plenary='O Plenário do STF ainda precisa confirmar o acordo que adiou a cobrança para 1º/03/2027.';
const local=['ICMS de outros estados: o pacote aceita a alíquota geral de cada UF e a interestadual. Produto com outra alíquota exige informar na revisão. A equipe fiscal precisa validar cada UF antes do uso.',
  'ICMS: MA, PI, PR, RO, RR, RS e TO têm só fonte de terceiros. SE pode ir a 20,5% em 01/04/2027. Em MS, a alíquota muda em 11/03/2027 e o cálculo usa a data da nota. Os fundos de pobreza de AL, RJ e SE são cobrados à parte.',
  'ICMS: o pacote confere se a alíquota existe em SP, mas não se é a certa para o produto. ICMS-ST, DIFAL e FCP aparecem em aviso e ficam fora do total.',
  'ICMS: o pacote trata toda compra como revenda ou insumo. Uso e consumo, ativo e saída isenta exigem revisão do crédito. O saldo credor passa de um mês para o outro.',
  'ISS: o pacote usa o valor da nota, entre 2% e 5%. A alíquota do município, a retenção obrigatória e o ISS fixo precisam de conferência.'];
const icmsBase='ICMS: a SEFAZ/SP entende que IBS e CBS entram na base quando exigíveis. Há discussão judicial. O pacote usa a base da nota.';
const localSimples=['DIFAL: usa 18% quando a revisão não informa a alíquota do produto. Confira item a item. Vale para SP. A Bahia tem regra própria. Empresa de outro estado fica bloqueada. Mercadoria isenta ou não tributada na origem fica em zero, com aviso.',
  'DIFAL: o STF (Tema 1284) exige base em lei estadual. O Jurídico precisa confirmar a cobrança em SP.',
  'Empresa impedida: ICMS e ISS usam o valor da nota. O estoque na mudança de regime continua sem regra.',
  'ISS retido só é descontado quando a nota informa a retenção total. Exportação, isenção e ISS fixo ainda entram no DAS por inteiro.',
  'Antecipação: a revisão da nota informa o IVA-ST ou o preço final do produto. O pacote não confere a lista de produtos nem o índice da portaria. Frete pago à parte e IBS e CBS do fornecedor não entram na base.',
  'Substituição em SP: a Portaria SRE 54/2026 retira alimentos e eletroeletrônicos em 01/04/2027. Confira a data antes de informar o IVA-ST.',
  'Empresa impedida: a antecipação nas compras continua sem regra. ICMS-ST para outro estado também.',
  'ICMS-ST das vendas usa o valor da nota e avisa se ele não fecha com a base. O pacote não aponta venda que deveria ter ICMS-ST e não tem.'];
const bahiaNotes=['Bahia: a compra de outro estado sem destino informado é tratada como revenda, com aviso. Informe na revisão se é insumo, uso, consumo ou ativo.',
  'Bahia: pneus, câmaras de ar e água mineral saem da substituição em 01/01/2027 e passam para a antecipação parcial. O crédito do estoque precisa de consulta à SEFAZ-BA.',
  'Bahia: a lei não diz se IPI e frete entram na base da antecipação parcial. O pacote soma o IPI para empresa do regime normal e não soma o frete.',
  'Bahia: o pacote conhece a carga menor de '+loads.length+' grupos de produtos com NCM no RICMS (arts. 266 a 268) e avisa na antecipação parcial. A carga só é usada quando a revisão confirma. Benefícios sem NCM ou que dependem do vendedor ficam só na tabela.',
  'Bahia: nos benefícios do art. 268, o crédito da compra fica limitado à carga da venda (§ 1º). O pacote não faz esse estorno.',
  'Bahia: a carga menor não é aplicada ao DIFAL. O RICMS (art. 268, § 3º) só a estende à antecipação parcial. A equipe fiscal precisa confirmar.',
  'ISS: a tabela dos municípios só avisa. Confira a lei municipal quando houver diferença ou município sem alíquota.'];
const bahiaSimples='Bahia: o desconto de 20% por pagar no prazo aparece em aviso e não reduz o valor apurado. A redução de 60% na compra da indústria acabou em 2016.';
const bahiaNormal=['Bahia: a antecipação parcial paga vira crédito no mês do pagamento. Aprove a apuração e registre o pagamento para lançar o crédito.',
  'Bahia: o DIFAL de uso, consumo e ativo usa base dupla e a diferença de alíquotas (Lei 7.014/1996, art. 17, § 6º). Outra leitura dá valor maior. A equipe fiscal precisa confirmar.',
  'DIFAL de uso, consumo e ativo e antecipação de empresa do regime normal só têm regra para a Bahia. Em outros estados o pacote não calcula nem avisa.'];
const window='A receita e a folha de 12 meses terminam dois meses antes da competência (CGSN 190/2026). Em março de 2027, some de 02/2026 a 01/2027.';
add('simples-jan-fev','TESTE26-SIMPLES',3,jan,['Falta ato do CGSN sobre a partilha do DAS em janeiro e fevereiro. Só ICMS e ISS são separados, porque a parcela deles é igual na tabela antiga e na nova.',
  'Venda de produção própria está sem regra: a CGSN 190/2026 manda usar o Anexo I desde janeiro, mas o IPI só zera em março. A equipe fiscal precisa definir o anexo.',
  'Receita acima de R$ 3,6 milhões fica bloqueada: a alíquota depende da partilha.',...localSimples,...bahiaNotes,bahiaSimples,window,plenary],fiscal([...simples(false),...issSimples(false)]),[S.bahia,S.ricmsBa,S.stBa,S.senate,S.imported,S.cgsn,S.cgsn190,S.lc123,S.iss,S.difal,S.difalRc,S.advance,S.margin,S.marginSn,S.advanceDifal,S.st,S.stSp,S.stEnd,S.icms,S.ricms,S.comunicado]);
add('simples-mar-dez','TESTE26-SIMPLES',4,mar,['Produto industrializado na Zona Franca de Manaus com IPI mantido usa o Anexo II, sem regra no pacote.',
  'Anexo III acima de R$ 3,6 milhões: o excesso do ISS sobre 5% vai para os outros tributos da 6ª faixa. O total não muda, mas a equipe fiscal precisa confirmar essa divisão.',
  'Receita acima de R$ 4,8 milhões fica bloqueada para revisão da permanência no Simples.','IBS da empresa impedida: 0,1%, com crédito nas compras. A LC 214, art. 47, § 9º, veda crédito a quem paga IBS e CBS no Simples. O Jurídico precisa confirmar o crédito quando só o IBS sai do DAS.',...localSimples,...bahiaNotes,bahiaSimples,window,plenary],fiscal([...simples(true),...barredIbs(),...issSimples(true)]),[S.bahia,S.ricmsBa,S.stBa,S.senate,S.imported,S.msRate,S.cgsn,S.cgsn190,S.lc123,S.lc214,S.iss,S.difal,S.difalRc,S.advance,S.margin,S.marginSn,S.advanceDifal,S.st,S.stSp,S.stEnd,S.icms,S.ricms]);
for(const [regime,label] of [['PRESUMIDO','presumido'],['REAL','real']]){
  const real=regime==='REAL';
  const financial='CSLL de 9%: bancos, seguradoras e outras instituições financeiras têm alíquota maior, sem regra no pacote.';
  const extra=real?[]:['O limite de R$ 5 milhões do acréscimo na presunção é aplicado por trimestre (R$ 1,25 milhão). O ajuste entre trimestres não é calculado. Há discussão judicial sobre o acréscimo.'];
  const sources=[S.irpj,S.csll,...(real?[S.csllLoss]:[S.csllBase,S.presumption,S.presumption27])];
  add(label+'-jan-fev','TESTE26-'+regime,3,jan,[...(real?['Serviço tomado não tem regra de PIS e Cofins: a equipe fiscal precisa definir o que é insumo.']:[]),financial,...extra,...local,...bahiaNotes,...bahiaNormal,'IPI: usa o valor da nota e não confere a alíquota da TIPI. O crédito vale só para insumo da industrialização. Importação continua sem regra.',plenary],
    fiscal([...income(regime,false),...contributions(regime),...bahiaRules(false),...icms(false),...ipi(false),...iss()]),[S.bahia,S.ricmsBa,S.stBa,S.senate,S.imported,S.ipi,S.comunicado,...(real?[S.pisNc,S.cofinsNc]:[S.pisCum,S.cofinsCum]),...sources,S.icms,S.ricms,S.icmsSn,S.iss,S.issSp]);
  add(label+'-mar-dez','TESTE26-'+regime,4,mar,['Crédito de fornecedor do Simples usa o valor da nota (vIBSSN e vCBSSN). O texto oficial da NT 2026.005 ainda precisa ser conferido.',
    'Fornecedor com opção pendente pelo Simples fica bloqueado para conferência.',financial,...extra,
    ...(real?[]:['1º trimestre: o acréscimo da CSLL é de 10% até fevereiro e 20% desde março. O pacote usa 20% no trimestre inteiro. Confira se a receita passar de R$ 1,25 milhão.']),
    ...local,...bahiaNotes,...bahiaNormal,icmsBase,'IPI: desde março fica zerado, exceto para produtos da Zona Franca de Manaus (LC 214, art. 454). O pacote usa o valor da nota e não confere essa lista.','Imposto Seletivo continua sem regra.',plenary],
    fiscal([...income(regime,true),...reform(),...bahiaRules(false),...icms(true),...ipi(true),...iss()]),[S.bahia,S.ricmsBa,S.stBa,S.senate,S.imported,S.msRate,S.ipi,S.lc214,S.senado,S.comunicado,S.cgsn196,...sources,S.icms,S.ricms,S.icmsSn,S.icmsBase,S.iss,S.issSp]);
}
const base=JSON.parse(readFileSync(root+'docs/examples/department-engines/payroll-rule-pack.template.json','utf8'));
for(const type of ['SN','GERAL']){
  const c=structuredClone(base);
  if(type==='SN'){c.employerRates={cppBps:0,thirdPartyBps:0,ratBps:0,fapTenThousandths:10000};c.events.proLabore.cppBps=0;}
  // Unknown until the ministerial order. Null limits make the approval fail on purpose.
  c.socialSecurity.maxBaseCents=null;c.socialSecurity.bands.forEach(b=>b.upToCents=null);c.events.proLabore.maxBaseCents=null;
  add('folha-'+type.toLowerCase(),'TESTE26-FOLHA-'+type,2,['2027-01-01','2027-12-31'],['Tabela do INSS de 2027 não publicada. Preencha os limites das faixas e o teto, inclusive do pró-labore. Até lá a aprovação é recusada.','A Receita ainda não publicou a página de 2027. A tabela do IRRF vem das leis em vigor.'],c,[S.irrf,S.reducao,S.receita]);
}
const stale=[];
for(const [name,x] of Object.entries(files)){
  const path=dir+name+'.json',text=JSON.stringify(x,null,2)+'\n';
  if(!checking)writeFileSync(path,text);
  else if(readFileSync(path,'utf8').replaceAll('\r\n','\n')!==text)stale.push(name);
}
if(stale.length){console.error('Rascunhos diferentes da tabela: '+stale.join(', ')+'. Rode node scripts/build-2027-drafts.mjs.');process.exitCode=1;}
else console.log(checking?'Rascunhos de acordo com a tabela de alíquotas.':Object.keys(files).length+' rascunhos gerados. Nada foi gravado no banco.');
