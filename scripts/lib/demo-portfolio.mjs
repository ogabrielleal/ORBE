import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {chromium} from 'playwright';
import {companies,months,registration,sample} from './demo-documents.mjs';
import {PortfolioAdminService} from '../../apps/api/dist/portfolio/portfolio-admin.service.js';
import {isValidCnpj} from '../../apps/api/dist/common/cnpj.js';

// Scenario assumptions only. Not a determination of the taxpayer's actual regime or annex.
const annexes={
  REVENDA:[[400,730,950,1070,1430,1900],[0,5940,13860,22500,87300,378000]],
  INDUSTRIALIZACAO:[[450,780,1000,1120,1470,3000],[0,5940,13860,22500,85500,720000]],
  SERVICO_PRESTADO:[[600,1120,1350,1600,2100,3300],[0,9360,17640,35640,125640,648000]]
};
const purchases=['COMPRA','SERVICO_TOMADO'];
export function fiscalRules(regime){
  if(regime==='SIMPLES')return [...purchases.map(operation=>({code:'DAS_'+operation,taxCode:'DAS',method:'NO_INCIDENCE',match:{operation},
    description:'Simulação: entradas não compõem a receita bruta do Simples Nacional'})),...Object.entries(annexes).map(([operation,[rates,deductions]])=>({
    // Each period has one sales batch and a separate purchases batch.
    code:'DAS_'+operation,taxCode:'DAS',method:'SIMPLES_PROGRESSIVE',match:{operation},roundingScope:'BATCH',revenueLimitCents:'480000000',
    bands:[180000,360000,720000,1800000,3600000,null].map((limit,i)=>({
      upToCents:limit===null?null:String(limit*100),rateBps:rates[i],deductionCents:String(deductions[i]*100)
    }))
  }))];
  const income=regime==='REAL'?[{method:'ACTUAL_PROFIT',code:'RESULTADO',lossOffsetCapBps:3000}]:
    Object.keys(annexes).map(operation=>({method:'PRESUMPTIVE',code:'BASE_'+operation,
      presumptionRateBps:operation==='SERVICO_PRESTADO'?3200:800,match:{operation}}));
  return [
    ...income.map(rule=>({...rule,taxCode:'IRPJ',rateBps:1500,additionalThresholdCents:'6000000',additionalRateBps:1000})),
    ...Object.keys(annexes).flatMap(operation=>['IBS','CBS'].map(taxCode=>({
      method:taxCode,taxCode,code:taxCode+'_'+operation,match:{operation,taxClass:'000001',reformCst:'000'},
      ...(taxCode==='IBS'?{stateRateBps:10,municipalRateBps:0}:{rateBps:90})
    }))),
    // Assumes that every purchase gives credit. Real use depends on the supplier, the document and the payment.
    ...purchases.flatMap(operation=>['IBS','CBS'].map(taxCode=>({
      method:'CREDIT',taxCode,code:'CREDITO_'+taxCode+'_'+operation,match:{operation,taxClass:'000001',reformCst:'000'},
      rateBps:taxCode==='IBS'?10:90,description:'Simulação: crédito integral sobre entradas tributadas'
    })))
  ];
}

export async function parser(root,browser){
  const page=await browser.newPage();
  const ts=createRequire(resolve(root,'apps/web/package.json'))('typescript');
  for(const [name,file] of [['forms','department-actions'],['xml','xml-draft']]){
    const source=readFileSync(resolve(root,'apps/web/lib/'+file+'.ts'),'utf8');
    const {outputText}=ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}});
    await page.addScriptTag({content:'window.'+name+'={};((exports,require)=>{'+outputText+'\n})(window.'+name+',()=>window.forms);'});
  }
  return (period,cnpj,files)=>page.evaluate(({period,cnpj,files})=>{
    const documents=files.map(({xml,...source})=>({...window.xml.xmlDraft(xml,period.competence,cnpj),...source}));
    return window.forms.departmentRequest('fiscalBatch','','',{...period,sourceCode:'MIGRATION',documents}).body;
  },{period,cnpj,files});
}
const chart=[
  ['1.01','Caixa','ASSET'],['1.02','Adiantamentos','ASSET'],['2.01','Tributos a recolher','LIABILITY'],
  ['2.02','Salários a pagar','LIABILITY'],['2.03','Retenções','LIABILITY'],['2.04','Encargos','LIABILITY'],
  ['3.01','Receita de vendas e serviços','REVENUE'],['4.01','Tributos sobre receita','EXPENSE'],
  ['4.02','Salários','EXPENSE'],['4.03','Encargos da folha','EXPENSE']
];
export async function installPortfolio({db,one,tenant,user,as,engine,defaults,documents,storage,root}){
  const existing=await one('SELECT count(*)::int AS n FROM core.establishments WHERE tenant_id=$1',[tenant]);
  assert.equal(existing.n,0,'A carteira deve estar vazia. Nenhum dado existente será substituído.');
  const {id:reviewer}=await one("SELECT id FROM core.users WHERE email='revisor@orbe.local'");
  assert.notEqual(user,reviewer);
  const review=async fn=>{
    await as(reviewer);
    try{return await fn();}finally{await as(user);}
  };
  const profiles=new PortfolioAdminService(db);
  const browser=await chromium.launch({channel:process.env.ORBE_BROWSER||'chrome'});
  try{
    const parse=await parser(root,browser);
    for(const [accountCode,accountName,accountType] of chart)await engine.createChartAccount({
      accountCode,accountName,accountType,normalSide:['ASSET','EXPENSE'].includes(accountType)?'DEBIT':'CREDIT'
    });
    const pack=async(code,config,regimeCode)=>{
      const sourceReferences=(regimeCode?regimeCode==='SIMPLES'?
        [['Simulação dos anexos I a III','https://www.planalto.gov.br/ccivil_03/leis/lcp/lcp123.htm']]:
        [['Simulação de transição','https://www.planalto.gov.br/ccivil_03/leis/lcp/lcp214.htm'],
         ['Cenário de IRPJ','https://www.planalto.gov.br/ccivil_03/leis/l9249.htm']]:
        [['Modelo de folha 2026','https://www.gov.br/receitafederal/pt-br/assuntos/meu-imposto-de-renda/tabelas/2026']])
        .map(([title,url])=>({title,url,checkedAt:new Date().toISOString().slice(0,10)}));
      const p=await engine.createRulePack(user,{code,name:'Simulação local · '+code,departmentCode:regimeCode?'FISCAL':'PAYROLL',
        ...(regimeCode?{regimeCode,jurisdictionType:'FEDERAL',jurisdictionCode:'BR'}:{})});
      const v=await engine.createRuleVersion(user,p.id,{versionNumber:1,validFrom:'2026-01-01',validTo:'2026-12-31',
        rules:{schemaVersion:1,...config},sourceReferences});
      await review(()=>engine.approveRuleVersion(reviewer,v.id));
      await engine.activateRuleVersion(user,v.id);
    };
    for(const regime of new Set(companies.map(c=>c.regime))){
      await pack('TESTE26-'+regime,{currency:'BRL',rules:fiscalRules(regime)},regime);
    }
    for(const type of ['SN','GERAL']){
      const config=JSON.parse(readFileSync(resolve(root,'docs/examples/department-engines/payroll-rule-pack.template.json'),'utf8'));
      if(type==='SN'){
        config.employerRates={cppBps:0,thirdPartyBps:0,ratBps:0,fapTenThousandths:10000};
        config.events.proLabore.cppBps=0;
      }
      await pack('TESTE26-FOLHA-'+type,config);
    }
    let count=0;
    for(const company of companies){
      const {name,trade,regime,cnpj,cnaes}=company;
      assert.ok(isValidCnpj(cnpj));
      const sn=regime==='SIMPLES',payrollPack='TESTE26-FOLHA-'+(sn?'SN':'GERAL'),fiscalPack='TESTE26-'+regime;
      const account=await one('INSERT INTO crm.client_accounts(tenant_id,legal_name,trade_name) VALUES($1,$2,$3) RETURNING id',[tenant,name,trade]);
      const {id}=await one(`INSERT INTO core.establishments(tenant_id,client_account_id,cnpj,legal_name,trade_name,tax_regime_code,state,municipality_code)
        VALUES($1,$2,$3,$4,$5,$6,'SP','3550308') RETURNING id`,[tenant,account.id,cnpj,name,trade,regime]);
      await profiles.saveTaxProfile(id,{taxRegimeCode:regime,cnaes,effectiveFrom:'2026-01-01'});
      await profiles.saveAccountingProfile(id,{chartCode:'TESTE26'});
      await profiles.savePayrollProfile(id,{payrollSystem:'ORBE',employeeCount:6});
      const payrollCode='LAB'+company.id;
      const {id:employerId}=await engine.createPayrollEmployer({establishmentId:id,payrollCode});
      const employees=[];
      for(const [i,first] of ['Lia','Caio','Júlia','André','Ana','Miguel'].entries()){
        const employee=await engine.createPayrollEmployee(employerId,{fullName:first+' Teste '+trade,employeeCode:payrollCode+'-'+(i+1),
          cpf:registration(String(980000000+company.id*10+i)),admissionDate:'2025-0'+(i+1)+'-02',
          monthlySalaryCents:String([210000,320000,450000,580000,740000,960000][i]+company.id*1000),categoryCode:'CLT'});
        employees.push({employeeId:employee.id,dependentCount:i%3,events:[]});
      }
      await defaults.save({establishmentId:id,revision:0,preferences:{employerId,payrollPack,fiscalPack,regimeCode:regime,
        jurisdictionType:'FEDERAL',jurisdictionCode:'BR',categoryCode:'CLT',advancePercent:'25',taxCode:sn?'DAS':'CBS',
        issCity:'3550308',debitAccount:'1.01',creditAccount:'3.01',debitAccountCode:'4.01',creditAccountCode:'2.01',
        salaryExpenseAccount:'4.02',employerChargeExpenseAccount:'4.03',netPayableAccount:'2.02',
        deductionsPayableAccount:'2.03',employerChargesPayableAccount:'2.04',advanceAccount:'1.02'}},{user:{id:user}});
      const run=await engine.calculatePayroll(user,{employerId,competence:months[0],rulePackCode:payrollPack,runType:'MONTHLY',employees});
      assert.ok(BigInt(run.result.totalNetCents)>0n);
      for(const competence of months){
        const period={establishmentId:id,competence};
        for(const [start,end] of [[18,30],[0,18]]){
          const files=[];
          for(let i=start;i<end;i++){
            const xml=sample(company,competence,i),bytes=Buffer.from(xml);
            const doc=await documents.uploadDocument(user,{fileName:payrollCode+'-'+competence+'-'+(i+1)+'.xml',
              mediaType:'application/xml',departmentCode:'FISCAL',classification:'internal',base64:bytes.toString('base64')});
            assert.ok(!doc.duplicate);
            files.push({xml,sourceDocumentId:doc.id,contentHash:doc.sha256});
          }
          const body=await parse(period,cnpj,files);
          const batch=await engine.createFiscalDocumentBatch(user,body);
          const docs=await engine.listFiscalDocuments({batchId:batch.id});
          assert.equal(docs.length,files.length);
          count+=docs.length;
          await review(async()=>{
            for(const doc of docs.slice(0,competence===months.at(-1)?-2:docs.length))
              await engine.reviewFiscalDocument(reviewer,doc.id,'validated','Conferência automática de dados sintéticos.');
          });
          if(start!==0||competence!==months[0])continue;
          for(const taxCode of sn?['DAS']:['IBS','CBS']){
            const calc=await engine.calculateFiscal(user,{...period,rulePackCode:fiscalPack,taxCode,regimeCode:regime,
              ...(sn?{rbt12Cents:'35000000'}:{}),jurisdiction:{type:'FEDERAL',code:'BR'},useBatchItems:true,documentBatchId:batch.id});
            assert.ok(BigInt(calc.result.netTaxCents)>0n);
          }
          const amount=body.documents.reduce((sum,d)=>sum+BigInt(d.grossAmountCents),0n).toString();
          const draft=await engine.validateJournal(user,{...period,entryDate:competence+'-31',description:'Teste · Receitas do lote '+batch.id,
            lines:[{accountCode:'1.01',debitCents:amount,creditCents:'0'},{accountCode:'3.01',debitCents:'0',creditCents:amount}]});
          await review(()=>engine.approveJournal(reviewer,draft.journalEntry.id));
          await engine.postJournal(user,draft.journalEntry.id);
        }
      }
      console.log(name,count,'XMLs acumulados');
    }
    assert.equal(count,1080);
    const stored=await db.query('SELECT storage_key,sha256 FROM docs.documents WHERE tenant_id=$1 AND scan_status=$2',[tenant,'clean']);
    const {createHash}=await import('node:crypto');
    for(const row of stored.rows)assert.equal(createHash('sha256').update(await storage.get(row.storage_key)).digest('hex'),row.sha256);
    assert.equal(stored.rowCount,count);
  }finally{await browser.close();}
}
