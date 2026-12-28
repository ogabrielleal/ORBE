// Compare an authorized, local test copy only. Audit inserts are rolled back.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFileSync,readdirSync} from 'node:fs';
import {resolve} from 'node:path';
import {parseEnv} from 'node:util';
import {createHash} from 'node:crypto';
const root=resolve(import.meta.dirname,'..');
const folder=resolve(process.argv[2]??resolve(root,'var/controle-2026'));
const credentials=process.env.DATABASE_URL;
assert.ok(credentials && process.env.NODE_ENV==='test','Informe DATABASE_URL da cópia local e NODE_ENV=test.');
const target=new URL(credentials);
assert.ok(['localhost','127.0.0.1'].includes(target.hostname)&&!target.search&&target.port&&target.port!=='5432',
  'Use uma instância local isolada, em porta de testes.');
const configured=new URL(parseEnv(readFileSync(resolve(root,'.env'),'utf8')).DATABASE_URL);
assert.ok((target.port||'5432')!==(configured.port||'5432'),'A porta de testes coincide com a instalação principal.');
process.chdir(resolve(root,'apps/api'));
process.loadEnvFile(resolve(root,'.env'));
const {TenantDatabaseService}=await import('../apps/api/dist/database/tenant-database.service.js');
const {DepartmentDashboardController}=await import('../apps/api/dist/engines/department-dashboard.controller.js');
const {EnginesService}=await import('../apps/api/dist/engines/engines.service.js');
const {PayrollPiiCryptoService}=await import('../apps/api/dist/engines/payroll/pii-crypto.service.js');
const pg=createRequire(new URL('../apps/api/package.json',import.meta.url))('pg');
const types=new pg.TypeOverrides();
types.setTypeParser(pg.types.builtins.DATE,'text',v=>v);
const user=process.env.ORBE_AUTOMATION_USER_ID;
const tenant=process.env.ORBE_TEST_TENANT_ID??'00000000-0000-4000-8000-000000000001';
const files=readdirSync(folder,{withFileTypes:true}).filter(f=>f.isFile()&&f.name.endsWith('.json'));
const refs=new Map();
for(const f of files){
  const raw=readFileSync(resolve(folder,f.name));
  const reference=JSON.parse(raw.toString('utf8').replace(/^\uFEFF/,''));
  const key=reference.establishmentId+'/'+reference.competence;
  assert.ok(!refs.has(key),'Duas referências para a mesma empresa e competência.');
  refs.set(key,{reference,sha256:createHash('sha256').update(raw).digest('hex')});
}
assert.ok(refs.size,'Nenhuma referência encontrada.');
const pool=new pg.Pool({connectionString:credentials,types});
const db=new TenantDatabaseService(pool);
const engine=new EnginesService(db,new PayrollPiiCryptoService());
const dashboard=new DepartmentDashboardController(db,engine);
const undo=new Error('Fim da conferência');
let failures=0,fields=0;
try{
  await db.withTenantContext(user,tenant,async()=>{
    const periods=await db.query(`SELECT e.id, c.competence, d.preferences, d.revision,
      CASE WHEN e.legal_name IN ('Controle A · Teste ORBE','Controle B · Teste ORBE') THEN left(e.legal_name,10) END AS demo
      FROM core.establishments e LEFT JOIN accounting.period_closures c ON c.tenant_id=e.tenant_id AND c.establishment_id=e.id
      LEFT JOIN engine.calculation_defaults d ON d.tenant_id=e.tenant_id AND d.establishment_id=e.id
      WHERE e.tenant_id=$1 AND e.status='active' ORDER BY e.id,c.competence`,[tenant]);
    assert.ok(periods.rowCount,'Sem estabelecimentos ativos.');
    for(const p of periods.rows){
      const label=p.demo??p.id.slice(0,8);
      const key=p.id+'/'+p.competence;
      const ref=refs.get(key);
      if(!ref){console.error('PENDENTE',label,p.competence??'sem período fechado','sem referência');failures++;continue;}
      refs.delete(key);
      const versions=await db.query(`WITH sources AS (
          SELECT r.execution_id,'PAYROLL' AS dept FROM payroll.runs r
          JOIN payroll.employers e ON e.tenant_id=r.tenant_id AND e.id=r.employer_id
          WHERE r.tenant_id=$1 AND e.establishment_id=$2 AND r.competence=$3 AND r.status='closed'
          UNION ALL SELECT a.execution_id,'FISCAL' FROM tax.assessments a
          WHERE a.tenant_id=$1 AND a.establishment_id=$2 AND a.competence=$3 AND a.status IN ('approved','transmitted')
        ) SELECT s.dept,p.code,v.version_number AS version,
          v.approved_by<>v.created_by AND v.activated_at IS NOT NULL AND p.department_code=s.dept
          AND to_char(v.valid_from,'YYYY-MM')<=$3 AND (v.valid_to IS NULL OR to_char(v.valid_to,'YYYY-MM')>=$3)
          AS valid FROM sources s LEFT JOIN engine.executions x ON x.id=s.execution_id AND x.tenant_id=$1
          LEFT JOIN engine.rule_versions v ON v.id=x.rule_version_id AND v.tenant_id=x.tenant_id
          LEFT JOIN engine.rule_packs p ON p.id=v.rule_pack_id AND p.tenant_id=v.tenant_id`,[tenant,p.id,p.competence]);
      const invalid=versions.rows.some(v=>!v.valid||!v.code||p.preferences?.[v.dept==='PAYROLL'?'payrollPack':'fiscalPack']!==v.code);
      const result=await engine.compareClosedPeriod({establishmentId:p.id,competence:p.competence,reference:ref.reference});
      const review=await dashboard.fiscalReview({establishmentId:p.id,competence:p.competence});
      const fiscalVerified=review.checks.length>0&&review.checks.every(c=>!c.issues.length);
      if(!fiscalVerified)console.error('Conferir apurações',label,p.competence,review.checks.flatMap(c=>c.issues));
      // Independent reference for the local Anexo I resale controls only (LC 123/2006, first three bands).
      if(p.demo&&p.preferences?.fiscalPack==='DEMO26-DAS'){
        const rows=await db.query(`SELECT x.input_payload->>'rbt12Cents' AS revenue, a.total_tax_cents::text AS das,
          (SELECT sum(d.gross_amount_cents)::text FROM tax.fiscal_documents d WHERE d.tenant_id=a.tenant_id
            AND d.establishment_id=a.establishment_id AND d.competence=a.competence AND d.status='validated') AS sales
          FROM tax.assessments a JOIN engine.executions x ON x.tenant_id=a.tenant_id AND x.id=a.execution_id
          WHERE a.tenant_id=$1 AND a.establishment_id=$2 AND a.competence=$3 AND a.status IN ('approved','transmitted')
          AND x.result_payload->>'taxCode'='DAS'`,[tenant,p.id,p.competence]);
        assert.equal(rows.rowCount,1);
        const {revenue,sales,das}=rows.rows[0],r=BigInt(revenue);
        assert.ok(r>0n&&r<=72000000n&&BigInt(sales)>0n&&review.simple2026);
        const [bps,deduction]=r<=18000000n?[400n,0n]:r<=36000000n?[730n,594000n]:[950n,1386000n];
        const reference=(BigInt(sales)*(r*bps-10000n*deduction)+r*5000n)/(r*10000n);
        assert.equal(reference.toString(),das,label+' · DAS do Anexo I em '+p.competence);
        assert.equal(review.checks.length,1);
        assert.equal(review.checks[0].code,'DAS');
      }
      const passed=fiscalVerified&&!invalid&&result.matched&&result.payrollDetail!=='totals_only_or_partial';
      const rules=[...new Set(versions.rows.map(v=>v.code+'@'+v.version))].sort();
      fields+=result.checked;
      if(!passed)failures++;
      console.log(JSON.stringify({company:label,period:p.competence,defaultsRevision:p.revision,rules,ruleReviewNeeded:invalid,
        fiscalVerified,simple2026:review.simple2026,checked:result.checked,differences:result.differences.length,payrollDetail:result.payrollDetail,
        referenceHash:ref.sha256,technicalMatch:passed,clientApproval:false}));
    }
    failures+=refs.size;
    if(refs.size)console.error('Referências sem fechamento correspondente',refs.size);
    throw undo;
  });
}catch(e){if(e!==undo)throw e;}
finally{await pool.end();}
console.log('Campos comparados',fields,'pendências técnicas',failures,'transação revertida. O aceite do responsável é separado.');
if(failures)process.exitCode=1;
