// January and February 2027 of the fictitious companies of Bahia, from the invoices to the closing, in a disposable copy.
// Run with: node scripts/check-sieg-disposable.mjs --bahia
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {createRequire} from 'node:module';
import {companies,months,plan} from './lib/demo-bahia.mjs';

const root=resolve(import.meta.dirname,'..');
process.chdir(resolve(root,'apps/api'));
assert.equal(process.env.ORBE_DISPOSABLE_DATABASE,'yes');
const local=new URL(process.env.DATABASE_URL);
assert.ok(local.hostname==='127.0.0.1'&&local.port&&local.port!=='5432'&&local.pathname==='/orbe');
process.loadEnvFile(resolve(root,'.env'));
const pg=createRequire(new URL('../apps/api/package.json',import.meta.url))('pg');
const load=path=>import('../apps/api/dist/'+path+'.js');
const {TenantDatabaseService}=await load('database/tenant-database.service');
const {signRequestContext}=await load('database/request-context-signature');
const {EnginesService}=await load('engines/engines.service');
const {DepartmentDashboardController}=await load('engines/department-dashboard.controller');
const {PayrollPiiCryptoService}=await load('engines/payroll/pii-crypto.service');
const types=new pg.TypeOverrides();
types.setTypeParser(pg.types.builtins.DATE,'text',v=>v);
const db=new TenantDatabaseService(new pg.Pool({connectionString:local.href,types})),engine=new EnginesService(db,new PayrollPiiCryptoService());
const dashboard=new DepartmentDashboardController(db,engine);
const user=process.env.ORBE_AUTOMATION_USER_ID,tenant='00000000-0000-4000-8000-000000000001',rollback=new Error('rollback');
const rows=async(sql,args=[])=>(await db.query(sql,args)).rows;
async function as(actor){
  const [{issued}]=await rows("SELECT current_setting('app.context_issued_at') AS issued");
  const ctx=signRequestContext(actor,tenant,issued,process.env.ORBE_CONTEXT_HMAC_SECRET);
  await db.query("SELECT set_config('app.user_id',$1,true),set_config('app.context_issued_at',$2,true),set_config('app.context_signature',$3,true)",[ctx.userId,ctx.issuedAt,ctx.signature]);
}
async function refused(pattern,run){
  await db.query('SAVEPOINT refused');
  await assert.rejects(run,error=>{assert.match(error.message,pattern);return true;});
  await db.query('ROLLBACK TO SAVEPOINT refused');await db.query('RELEASE SAVEPOINT refused');
}
const rate={SP:700,MG:700,GO:1200},cents=(value,bps)=>Math.round(value*bps/10000);
const lines=(company,month,test)=>plan(company,month).filter(d=>!d.service&&test(d)).flatMap(d=>d.items.map(([,,price,qty])=>({...d,value:price*qty*100,bps:d.uf==='BA'?2050:d.imported?400:d.incoming?rate[d.uf]:1200})));
const total=(list,of)=>list.reduce((n,l)=>n+of(l),0);

async function exercise(){
  const [{id:reviewer}]=await rows("SELECT id FROM core.users WHERE email='revisor@orbe.local'");
  const review=async run=>{await as(reviewer);try{return await run();}finally{await as(user);}};
  for(const company of companies){
    const code='TESTE26-'+company.regime,simples=company.regime==='SIMPLES';
    const draft=JSON.parse(readFileSync(resolve(root,'docs/regras-2027',company.regime.toLowerCase()+'-jan-fev.json'),'utf8'));
    const [pack]=await rows('SELECT id FROM engine.rule_packs WHERE tenant_id=$1 AND code=$2',[tenant,code]);
    const version=await engine.createRuleVersion(user,pack.id,draft);
    await review(()=>engine.approveRuleVersion(reviewer,version.id));
    await engine.activateRuleVersion(user,version.id);
    const [{id}]=await rows('SELECT id FROM core.establishments WHERE tenant_id=$1 AND cnpj=$2',[tenant,company.cnpj]);
    const taxes=[...new Set(draft.rules.rules.map(r=>r.taxCode))].filter(tax=>!['IRPJ','CSLL'].includes(tax)),paid={};
    for(const competence of months){
      const period={establishmentId:id,competence},found={};
      await refused(/sem apuração aprovada/,()=>engine.closeFiscalPeriod(user,period));
      for(const {id:documentBatchId} of await rows('SELECT id FROM tax.fiscal_document_batches WHERE tenant_id=$1 AND establishment_id=$2 AND competence=$3',[tenant,id,competence]))for(const taxCode of taxes){
        await db.query('SAVEPOINT tax');
        try{
          const {result}=await engine.calculateFiscal(user,{...period,rulePackCode:code,regimeCode:company.regime,jurisdiction:{type:'FEDERAL',code:'BR'},taxCode,useBatchItems:true,documentBatchId,
            ...(simples?{rbt12Cents:'35000000',sublimitStatus:'WITHIN'}:{})});
          const sum=found[taxCode]??={tax:0,credit:0};
          sum.tax+=Number(result.totalTaxCents);sum.credit+=Number(result.totalCreditsCents);
        }catch(error){
          if(!/Nenhum item deste lote/.test(error.message))throw new Error(company.trade+' '+competence+' '+taxCode+': '+error.message);
          await db.query('ROLLBACK TO SAVEPOINT tax');
        }
      }
      const resale=lines(company,competence,d=>d.use==='RESALE'&&d.uf!=='BA'),use=lines(company,competence,d=>d.use==='USE'),asset=lines(company,competence,d=>d.use==='ASSET');
      const advance=total(resale,l=>cents(l.value,2050)-cents(l.value,l.bps));
      assert.equal(found.ANTECIPACAO.tax,advance,'antecipação');
      // Double base in the regular regime. In the Simples, only goods for use and the plain difference.
      assert.equal(found.DIFAL.tax,simples?total(use,l=>cents(l.value,2050-l.bps)):total([...use,...asset],l=>cents(Math.round(l.value*(10000-l.bps)/7950),2050-l.bps)),'DIFAL');
      const pending=await rows("SELECT a.id,x.result_payload->>'taxCode' AS code FROM tax.assessments a JOIN engine.executions x ON x.tenant_id=a.tenant_id AND x.id=a.execution_id WHERE a.tenant_id=$1 AND a.establishment_id=$2 AND a.competence=$3 AND a.status='requires_review'",[tenant,id,competence]);
      const anticipation=pending.filter(p=>p.code==='ANTECIPACAO').map(p=>p.id),pay=(assessment,paidOn,paidCents)=>engine.payAdvance(user,assessment,{paidOn,paidCents:String(paidCents)},'2027-03-31');
      if(!simples)await refused(/Aprove a apuração/,()=>pay(anticipation[0],'2027-02-25',1));
      for(const row of pending)await review(()=>engine.approveTaxAssessment(reviewer,row.id));
      if(simples){
        assert.deepEqual(await engine.advances(id,competence),[]);
        for(const one of anticipation)await refused(/não tem antecipação parcial/,()=>pay(one,competence+'-28',1));
      }else{
        const credit=total(lines(company,competence,d=>d.incoming&&['RESALE','INPUT'].includes(d.use)),l=>cents(l.value,l.bps)),debit=total(lines(company,competence,d=>!d.incoming),l=>cents(l.value,l.bps));
        assert.deepEqual(found.ICMS,{tax:debit,credit},'ICMS');
        const [open]=await engine.advances(id,competence).then(list=>list.filter(a=>a.competence===competence));
        assert.equal(open.dueCents,String(advance));
        const next=competence==='2027-01'?'2027-02-25':'2027-03-25';
        await refused(/passa da antecipação/,()=>pay(open.id,next,advance+1));
        await refused(/anterior ao mês/,()=>pay(open.id,'2026-12-31',advance));
        await refused(/ainda não chegou/,()=>pay(open.id,'2027-04-01',advance));
        const wrong=await pay(open.id,next,1);
        await refused(/já foi registrado/,()=>pay(open.id,next,advance));
        await engine.undoAdvance(user,wrong.id,'Valor digitado errado');
        paid[next.slice(0,7)]={id:(await pay(open.id,next,advance)).id,value:advance};
        const [icms]=(await engine.fiscalBalances(id,competence)).filter(b=>b.code==='ICMS'),extra=paid[competence]?.value??0;
        assert.equal(Number(icms.credits),credit+extra,'crédito do mês');
        assert.equal(Number(icms.due)-Number(icms.closing),debit-credit-extra-Number(icms.opening),'saldo');
      }
      assert.equal((await engine.closeFiscalPeriod(user,period)).status,'closed');
      if(paid[competence])await refused(/já foi fechado/,()=>engine.undoAdvance(user,paid[competence].id,'Tentativa depois do fechamento'));
    }
    if(!simples){
      const [march]=(await engine.fiscalBalances(id,'2027-03')).filter(b=>b.code==='ICMS');
      assert.equal(Number(march.credits),paid['2027-03'].value);
      // The credit reaches the books: prepared by one person, approved by another, and only then posted.
      const accounts={icmsCreditAccount:'1.02',anticipationAccount:'4.01'},period={establishmentId:id,competence:'2027-02'};
      const waiting=async competence=>(await dashboard.postingSources({establishmentId:id,competence})).filter(s=>s.kind==='ADVANCE_CREDIT').map(s=>[s.id,s.amount]);
      const {id:february,value}=paid['2027-02'],{id:late}=paid['2027-03'];
      assert.deepEqual(await waiting('2027-02'),[[february,String(value)]]);
      const closing=count=>refused(new RegExp('and '+count+' paid anticipation credits'),()=>engine.closeAccountingPeriod(user,period));
      await closing(1);
      await refused(/contas diferentes/,()=>engine.createAdvanceJournalDraft(user,february,{...accounts,anticipationAccount:'1.02'}));
      await refused(/Selecione a conta/,()=>engine.createAdvanceJournalDraft(user,february,{}));
      await refused(/missing or inactive/,()=>engine.createAdvanceJournalDraft(user,february,{...accounts,anticipationAccount:'9.99'}));
      const book=async(run)=>{
        const {journalEntry}=await run();
        await refused(/Segregation of duties/,()=>engine.approveJournal(user,journalEntry.id));
        await review(()=>engine.approveJournal(reviewer,journalEntry.id));
        await engine.postJournal(user,journalEntry.id);
        return journalEntry.id;
      };
      const entry=await book(()=>engine.createAdvanceJournalDraft(user,february,accounts));
      const [saved]=await rows("SELECT entry_date::text AS day,status,total_debits_cents::text AS cents FROM accounting.journal_entries WHERE tenant_id=$1 AND id=$2",[tenant,entry]);
      assert.deepEqual(saved,{day:'2027-02-25',status:'posted',cents:String(value)});
      assert.deepEqual(await waiting('2027-02'),[]);
      await refused(/já tem lançamento/,()=>engine.createAdvanceJournalDraft(user,february,accounts));
      // March is still open in the Fiscal: the payment can only be undone after the reversal is posted.
      const draft=await engine.createAdvanceJournalDraft(user,late,accounts);
      await refused(/levado ao Contábil/,()=>engine.undoAdvance(user,late,'Tentativa com lançamento aberto'));
      await review(()=>engine.approveJournal(reviewer,draft.journalEntry.id));await engine.postJournal(user,draft.journalEntry.id);
      assert.equal((await engine.advances(id,'2027-03')).find(a=>a.payment?.id===late).payment.journal,'posted');
      await book(async()=>({journalEntry:(await engine.reverseJournal(user,draft.journalEntry.id,{entryDate:'2027-03-31',reason:'Pagamento registrado errado'})).reversalEntry}));
      assert.equal((await waiting('2027-03')).length,1);
      await engine.undoAdvance(user,late,'Pagamento registrado errado');
      assert.deepEqual(await waiting('2027-03'),[]);
      await refused(/foi desfeito/,()=>engine.createAdvanceJournalDraft(user,late,accounts));
      // February: the close asks only for what is missing. The credit is posted, so it is not listed.
      await closing(0);
    }
    console.log(company.name,'OK:',months.join(' e '),'fechados. Antecipação paga em fevereiro: '+(paid['2027-02']?.value??0)/100);
  }
}
try{await db.withTenantContext(user,tenant,async()=>{await exercise();throw rollback;});}
catch(error){if(error!==rollback)throw error;console.log('Fechamento da Bahia OK. Tudo desfeito.');}
finally{await db.onModuleDestroy();}
