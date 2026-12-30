import { actions, type ActionKey } from '../../../lib/department-actions';

export type Department='payroll'|'fiscal'|'accounting';
export type Mode='MONTHLY'|'COMPLEMENTARY'|'VACATION'|'THIRTEENTH'|'ADVANCE'|'TERMINATION'|'PRO_LABORE';
export type Intent={key:ActionKey;label?:string;mode?:Mode;target?:string;employee?:string;advance?:string;employer?:string;statement?:string;revisionId?:string;edit?:boolean};
export type Section={id:string;name:string;options:Intent[]};
export const labelOf=(intent:Intent)=>intent.label??actions[intent.key].label.split(' · ').slice(1).join(' · ');
function group(id:string,name:string,...options:(ActionKey|Intent)[]):Section {
  return {id,name,options:options.map(o=>typeof o==='string'?{key:o}:o)};
}
const run=(mode:Mode,label:string):Intent=>({key:mode==='PRO_LABORE'?'partnerPay':['MONTHLY','COMPLEMENTARY'].includes(mode)?'payrollCalculate':'payrollSpecial',mode,label});
const statement=(statement:string,label:string):Intent=>({key:'accountingStatement',statement,label});
const rules=group('rules','Pacotes de regras','rulesList','rulesCreate','rulesVersion','rulesApprove','rulesActivate');
export const menu:Record<Department,Section[]>={
  payroll:[
    group('staff','Funcionários e admissão',{key:'payrollEmployee',label:'Admitir funcionário'},'payrollEmployer','payrollEmployeeCategory','payrollEmployees','payrollEmployeeEvent','payrollEvents','payrollEventValidate','payrollEventApprove'),
    group('monthly','Folha mensal',run('MONTHLY','Calcular folha mensal'),run('COMPLEMENTARY','Calcular complementar'),'payrollRuns','payrollDetails'),
    group('advance','Adiantamento salarial',run('MONTHLY','Conferir desconto na folha')),
    group('vacations','Férias e afastamentos',run('VACATION','Calcular férias'),'payrollLeave','payrollLeaveReview','payrollLeaves'),
    group('thirteenth','13º salário',run('ADVANCE','Calcular 1ª parcela'),run('THIRTEENTH','Calcular quitação')),
    group('exit','Rescisão',run('TERMINATION','Calcular rescisão'),'terminationClose'),
    group('partners','Pró-labore',run('PRO_LABORE','Calcular pró-labore')),
    group('taxes','Impostos e encargos','payrollReconcile','payrollDetails'),
    group('time','Jornada e eventos','payrollTimeEntry','payrollTimeReview','payrollTimeEntries','payrollEmployeeEvent','payrollEvents'),
    group('unions','Sindicatos e convenções','collectiveAgreement','collectiveAgreementApprove','collectiveAgreementActivate','payrollAgreements','salaryAdjustment','salaryAdjustmentApprove','salaryAdjustmentApply','payrollAdjustments'),
    group('close','Revisão e fechamento','payrollRunApprove','payrollReject','payrollRunClose','terminationClose','payrollReconcile','payrollClose')
  ],
  fiscal:[
    group('docs','Documentos e lotes',{key:'fiscalBatch',label:'Importar documentos'},{key:'fiscalReview',label:'Corrigir e validar'},'fiscalDocuments','fiscalBatches'),
    group('catalog','Catálogo fiscal'),
    group('taxes','Impostos e créditos','fiscalFromBatch','fiscalCalculate'),
    group('assess','Apurações','fiscalFromBatch','fiscalCalculate','fiscalAssessments','fiscalApprove','fiscalReject'),
    group('obligations','Obrigações e prazos','fiscalObligation','fiscalObligationTransition','fiscalObligations'),
    group('close','Revisão e fechamento','fiscalApprove','fiscalReject','fiscalClose')
  ],
  accounting:[
    group('journal','Lançamentos','accountingJournal','accountingJournals','accountingApprove','accountingPost','accountingReverse'),
    group('accounts','Plano de contas','accountingAccountCreate','accountingAccounts'),
    group('balance','Balancete e razão','accountingBalance','accountingExecutionApprove'),
    group('statements','Balanço, DRE e DFC',statement('BALANCE_SHEET','Gerar balanço patrimonial'),statement('INCOME_STATEMENT','Gerar DRE'),statement('CASH_FLOW','Gerar fluxo de caixa'),'accountingExecutionApprove'),
    group('reconcile','Conciliação','accountingReconcile','accountingExecutionApprove'),
    group('assets','Imobilizado','accountingAsset','accountingDepreciate','accountingDepreciations','accountingDepreciationApprove','accountingDepreciationPost'),
    group('integrations','Integrações','accountingFiscalPost','accountingPayrollPost','accountingDepreciationPost','accountingSourcePostings'),
    group('close','Revisão e fechamento','accountingApprove','accountingPost','accountingClose','comparePeriod')
  ]
};
export function navigation(department:Department){
  return [group('overview','Visão geral'),...menu[department],group('reports','Relatórios'),group('portfolio','Todas as empresas'),rules,group('settings','Configurações')];
}
