'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useAuth } from '../../../components/auth-provider';
import { apiRequest } from '../../../lib/api';

type Membership = { tenantId: string; legalName: string };
type ActionKey = 'fiscalCalculate'|'accountingJournal'|'payrollCalculate'|'payrollSpecial'|'fiscalBatch'|'fiscalReview'|'fiscalObligation'|'fiscalObligationTransition'|'fiscalClose'|'accountingReverse'|'accountingFiscalPost'|'accountingPayrollPost'|'accountingDepreciationApprove'|'accountingDepreciationPost'|'accountingClose'|'payrollTimeEntry'|'payrollTimeReview'|'payrollLeave'|'payrollLeaveReview'|'payrollClose'|'payrollEmployee'|'payrollEmployeeCategory'|'collectiveAgreement'|'collectiveAgreementApprove'|'collectiveAgreementActivate'|'salaryAdjustment'|'salaryAdjustmentApprove'|'salaryAdjustmentApply'|'corporateValidate'|'corporateTransition';
type Action = { label: string; method: 'POST'|'PATCH'; path: string; target?: 'id'; body: string };
const actions: Record<ActionKey, Action> = {
  fiscalCalculate: { label:'Fiscal · Calcular apuração', method:'POST', path:'/tenants/current/engines/fiscal/calculate', body:JSON.stringify({establishmentId:'UUID-ESTABELECIMENTO',rulePackCode:'FISCAL-2026',competence:'2026-12',regimeCode:'GENERAL',jurisdiction:{type:'FEDERAL',code:'BR'},items:[{lineId:'ITEM-001',ruleCode:'TRIBUTO-CONFIGURADO',amountCents:'100000'}]},null,2) },
  accountingJournal: { label:'Contábil · Validar lançamento', method:'POST', path:'/tenants/current/engines/accounting/journals/validate', body:JSON.stringify({establishmentId:'UUID-ESTABELECIMENTO',competence:'2026-12',entryDate:'2026-12-31',description:'Lançamento contábil',lines:[{accountCode:'1.1.01',debitCents:'100000',creditCents:'0'},{accountCode:'3.1.01',debitCents:'0',creditCents:'100000'}]},null,2) },
  payrollCalculate: { label:'DP · Calcular folha mensal', method:'POST', path:'/tenants/current/engines/payroll/calculate', body:JSON.stringify({employerId:'UUID-EMPREGADOR',rulePackCode:'PAYROLL-2026',competence:'2026-12',runType:'MONTHLY',includeApprovedTimeEntries:true,employees:[{employeeId:'UUID-COLABORADOR',events:[]}]},null,2) },
  payrollSpecial: { label:'DP · Calcular férias, 13º ou rescisão', method:'POST', path:'/tenants/current/engines/payroll/special-runs/calculate', body:JSON.stringify({employerId:'UUID-EMPREGADOR',rulePackCode:'PAYROLL-2026',competence:'2026-12',runType:'VACATION',employees:[{employeeId:'UUID-COLABORADOR',days:30}]},null,2) },
  fiscalBatch: { label:'Fiscal · Receber lote de documentos', method:'POST', path:'/tenants/current/engines/fiscal/documents/batches', body:JSON.stringify({establishmentId:'UUID-ESTABELECIMENTO',competence:'2026-12',sourceCode:'PORTAL',documents:[{sourceDocumentId:'UUID-DOCUMENTO-GED',documentType:'NFE',documentKey:'CHAVE-OU-ID-FISCAL-UNICO',issuedAt:'2026-12-01',competence:'2026-12',grossAmountCents:'100000',taxAmountCents:'18000',contentHash:'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',normalizedPayload:{source:'XML-normalizado'}}]},null,2) },
  fiscalReview: { label:'Fiscal · Validar/rejeitar documento', method:'POST', path:'/tenants/current/engines/fiscal/documents/:id/review', target:'id', body:JSON.stringify({decision:'validated',message:''},null,2) },
  fiscalObligation: { label:'Fiscal · Criar obrigação', method:'POST', path:'/tenants/current/engines/fiscal/obligations', body:JSON.stringify({establishmentId:'UUID-ESTABELECIMENTO',competence:'2026-12',obligationCode:'OBRIGACAO-CODIGO',jurisdictionType:'FEDERAL',dueDate:'2027-01-20'},null,2) },
  fiscalObligationTransition: { label:'Fiscal · Avançar obrigação', method:'POST', path:'/tenants/current/engines/fiscal/obligations/:id/transition', target:'id', body:JSON.stringify({status:'prepared',preparedDocumentId:'UUID-DOCUMENTO-GED'},null,2) },
  fiscalClose: { label:'Fiscal · Fechar competência', method:'POST', path:'/tenants/current/engines/fiscal/periods/close', body:JSON.stringify({establishmentId:'UUID-ESTABELECIMENTO',competence:'2026-12'},null,2) },
  accountingReverse: { label:'Contábil · Criar estorno', method:'POST', path:'/tenants/current/engines/accounting/journals/:id/reverse', target:'id', body:JSON.stringify({entryDate:'2027-01-05',reason:'Correção documentada'},null,2) },
  accountingFiscalPost: { label:'Contábil · Integrar apuração fiscal aprovada', method:'POST', path:'/tenants/current/engines/accounting/source-postings/fiscal/:id', target:'id', body:JSON.stringify({entryDate:'2026-12-31',debitAccountCode:'4.1.1',creditAccountCode:'2.1.1',creditDebitAccountCode:'1.1.8',creditCreditAccountCode:'4.1.9'},null,2) },
  accountingPayrollPost: { label:'Contábil · Integrar folha fechada', method:'POST', path:'/tenants/current/engines/accounting/source-postings/payroll/:id', target:'id', body:JSON.stringify({entryDate:'2026-12-31',salaryExpenseAccount:'5.1.1',employerChargeExpenseAccount:'5.1.2',netPayableAccount:'2.1.1',deductionsPayableAccount:'2.1.2',employerChargesPayableAccount:'2.1.3'},null,2) },
  accountingDepreciationApprove: { label:'Contábil · Aprovar depreciação', method:'POST', path:'/tenants/current/engines/accounting/depreciations/:id/approve', target:'id', body:JSON.stringify({},null,2) },
  accountingDepreciationPost: { label:'Contábil · Integrar depreciação aprovada', method:'POST', path:'/tenants/current/engines/accounting/source-postings/depreciation/:id', target:'id', body:JSON.stringify({entryDate:'2026-12-31',expenseAccountCode:'5.1.3',accumulatedDepreciationAccountCode:'1.2.9'},null,2) },
  accountingClose: { label:'Contábil · Fechar competência', method:'POST', path:'/tenants/current/engines/accounting/periods/close', body:JSON.stringify({establishmentId:'UUID-ESTABELECIMENTO',competence:'2026-12'},null,2) },
  payrollTimeEntry: { label:'DP · Registrar apontamento', method:'POST', path:'/tenants/current/engines/payroll/employees/:id/time-entries', target:'id', body:JSON.stringify({workDate:'2026-12-01',rubricCode:'OVERTIME_50',quantityMilli:1000,notes:'Uma hora apontada em milésimos'},null,2) },
  payrollTimeReview: { label:'DP · Aprovar/rejeitar apontamento', method:'POST', path:'/tenants/current/engines/payroll/time-entries/:id/review', target:'id', body:JSON.stringify({decision:'approved'},null,2) },
  payrollLeave: { label:'DP · Solicitar férias/afastamento', method:'POST', path:'/tenants/current/engines/payroll/employees/:id/leave-periods', target:'id', body:JSON.stringify({leaveType:'VACATION',startsOn:'2027-01-10',endsOn:'2027-01-24',requestedDays:15},null,2) },
  payrollLeaveReview: { label:'DP · Aprovar/rejeitar férias/afastamento', method:'POST', path:'/tenants/current/engines/payroll/leave-periods/:id/review', target:'id', body:JSON.stringify({decision:'approved'},null,2) },
  payrollClose: { label:'DP · Fechar competência', method:'POST', path:'/tenants/current/engines/payroll/periods/close', body:JSON.stringify({employerId:'UUID-EMPREGADOR',competence:'2026-12'},null,2) },
  payrollEmployee: { label:'DP · Cadastrar colaborador e categoria laboral', method:'POST', path:'/tenants/current/engines/payroll/employers/:id/employees', target:'id', body:JSON.stringify({employeeCode:'EMP-0001',fullName:'Nome do colaborador',cpf:'00000000000',admissionDate:'2026-01-01',monthlySalaryCents:'250000',categoryCode:'ADMINISTRATIVO'},null,2) },
  payrollEmployeeCategory: { label:'DP · Atualizar categoria laboral do colaborador', method:'PATCH', path:'/tenants/current/engines/payroll/employees/:id/category', target:'id', body:JSON.stringify({categoryCode:'ADMINISTRATIVO'},null,2) },
  collectiveAgreement: { label:'DP · Cadastrar convenção/acordo coletivo', method:'POST', path:'/tenants/current/engines/payroll/collective-agreements', body:JSON.stringify({employerId:'UUID-EMPREGADOR',agreementCode:'CCT-2026-01',instrumentType:'CCT',unionName:'Sindicato da categoria',categoryCode:'ADMINISTRATIVO',registrationNumber:'REGISTRO-MTE',validFrom:'2026-01-01',validTo:'2026-12-31',baseDate:'2026-05-01',sourceDocumentId:'UUID-DOCUMENTO-GED',rules:{generalAdjustmentBps:500,minimumSalaryCents:'180000',progressions:[{code:'BIENIO',minimumServiceMonths:24,adjustmentBps:200},{code:'TRIENIO',minimumServiceMonths:36,adjustmentBps:300}],additionalRubrics:[{code:'ADICIONAL_CCT',description:'Adicional previsto em CCT',rateBps:1000,nature:'EARNING',incidences:{socialSecurity:true,incomeTax:true,fgts:true}}]}},null,2) },
  collectiveAgreementApprove: { label:'DP · Aprovar convenção/acordo coletivo', method:'POST', path:'/tenants/current/engines/payroll/collective-agreements/:id/approve', target:'id', body:JSON.stringify({},null,2) },
  collectiveAgreementActivate: { label:'DP · Ativar convenção/acordo coletivo', method:'POST', path:'/tenants/current/engines/payroll/collective-agreements/:id/activate', target:'id', body:JSON.stringify({},null,2) },
  salaryAdjustment: { label:'DP · Simular reajuste salarial', method:'POST', path:'/tenants/current/engines/payroll/salary-adjustments', body:JSON.stringify({employeeId:'UUID-COLABORADOR',agreementId:'UUID-ACORDO-ATIVO',effectiveDate:'2026-05-01',reason:'Reajuste e progressão previstos no instrumento coletivo'},null,2) },
  salaryAdjustmentApprove: { label:'DP · Aprovar reajuste salarial', method:'POST', path:'/tenants/current/engines/payroll/salary-adjustments/:id/approve', target:'id', body:JSON.stringify({},null,2) },
  salaryAdjustmentApply: { label:'DP · Aplicar reajuste aprovado', method:'POST', path:'/tenants/current/engines/payroll/salary-adjustments/:id/apply', target:'id', body:JSON.stringify({},null,2) },
  corporateValidate: { label:'Societário · Abrir processo e validar checklist', method:'POST', path:'/tenants/current/engines/corporate/cases/validate', body:JSON.stringify({establishmentId:'UUID-ESTABELECIMENTO',rulePackCode:'CORPORATE-DEFAULT',caseType:'ALTERACAO_CONTRATUAL',openedAt:'2026-12-09',documents:[]},null,2) },
  corporateTransition: { label:'Societário · Movimentar processo/protocolo', method:'POST', path:'/tenants/current/engines/corporate/cases/:id/transition', target:'id', body:JSON.stringify({status:'protocolled',externalSystem:'JUNTA_COMERCIAL',externalProtocol:'PROTOCOLO-EXTERNO',note:'Protocolo registrado pelo operador'},null,2) }
};
type JsonValue = string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue };

const fieldLabels: Record<string,string> = {
  establishmentId:'Estabelecimento / CNPJ', competence:'Competência', sourceCode:'Origem do lote', documents:'Documentos',
  sourceDocumentId:'Documento no GED', documentType:'Tipo documental', documentKey:'Chave do documento', issuedAt:'Data de emissão',
  grossAmountCents:'Valor bruto (R$)', taxAmountCents:'Tributos (R$)', contentHash:'Hash SHA-256', normalizedPayload:'Dados fiscais normalizados',
  decision:'Decisão', message:'Justificativa / observação', obligationCode:'Código da obrigação', jurisdictionType:'Jurisdição', dueDate:'Vencimento',
  status:'Situação', preparedDocumentId:'Documento preparado no GED', entryDate:'Data do lançamento', reason:'Motivo',
  debitAccountCode:'Conta de débito', creditAccountCode:'Conta de crédito', creditDebitAccountCode:'Conta de débito para crédito fiscal',
  creditCreditAccountCode:'Conta de crédito para crédito fiscal', salaryExpenseAccount:'Despesa de salários', employerChargeExpenseAccount:'Despesa de encargos',
  netPayableAccount:'Salários líquidos a pagar', deductionsPayableAccount:'Descontos a recolher', employerChargesPayableAccount:'Encargos a recolher',
  expenseAccountCode:'Conta de despesa', accumulatedDepreciationAccountCode:'Depreciação acumulada', workDate:'Data trabalhada',
  rubricCode:'Código da rubrica', quantityMilli:'Quantidade (milésimos)', notes:'Observações', leaveType:'Tipo de afastamento', startsOn:'Início',
  endsOn:'Fim', requestedDays:'Dias solicitados', employerId:'Empregador', employeeCode:'Matrícula', fullName:'Nome completo', cpf:'CPF',
  admissionDate:'Data de admissão', monthlySalaryCents:'Salário mensal (R$)', categoryCode:'Categoria laboral', agreementCode:'Código do instrumento',
  instrumentType:'Tipo de instrumento', unionName:'Sindicato', registrationNumber:'Registro MTE', validFrom:'Início da vigência', validTo:'Fim da vigência',
  baseDate:'Data-base', rules:'Regras coletivas', generalAdjustmentBps:'Reajuste geral (pontos-base)',
  minimumSalaryCents:'Piso salarial (R$)', progressions:'Progressões', additionalRubrics:'Rubricas adicionais', code:'Código', minimumServiceMonths:'Tempo mínimo (meses)',
  adjustmentBps:'Percentual (pontos-base)', description:'Descrição', rateBps:'Percentual (pontos-base)', nature:'Natureza', incidences:'Incidências',
  socialSecurity:'INSS', incomeTax:'IRRF', fgts:'FGTS', employeeId:'Colaborador', agreementId:'Convenção / acordo', effectiveDate:'Data de efeito',
  caseType:'Tipo de processo', rulePackCode:'Pacote de regras', openedAt:'Data de abertura', externalSystem:'Órgão externo', externalProtocol:'Número do protocolo', note:'Observação'
};

function humanize(key:string){return fieldLabels[key]??key.replace(/([a-z0-9])([A-Z])/g,'$1 $2').replace(/^./,x=>x.toUpperCase());}
function isMoneyKey(key:string){return key.toLowerCase().endsWith('cents');}
function formatMoney(value:unknown){try{const cents=BigInt(String(value??'0'));const negative=cents<0n;const absolute=negative?-cents:cents;return `${negative?'-':''}${absolute/100n},${(absolute%100n).toString().padStart(2,'0')}`;}catch{return String(value??'');}}
function parseMoney(value:string){const raw=value.trim().replace(/\s/g,'');if(!raw)return '0';let normalized=raw;if(raw.includes(',')&&raw.includes('.'))normalized=raw.replace(/\./g,'').replace(',','.');else normalized=raw.replace(',','.');if(!/^-?\d+(\.\d{0,2})?$/.test(normalized))throw new Error('Informe um valor monetário válido.');const negative=normalized.startsWith('-');const unsigned=negative?normalized.slice(1):normalized;const [whole='0',fraction='']=unsigned.split('.');const cents=BigInt(whole)*100n+BigInt((fraction+'00').slice(0,2));return (negative?-cents:cents).toString();}

function arrayTemplate(path:string, actionKey:ActionKey):JsonValue {
  if(path==='items')return {lineId:'ITEM-001',ruleCode:'TRIBUTO-CONFIGURADO',amountCents:'0'};
  if(path==='employees'&&(actionKey==='payrollCalculate'||actionKey==='payrollSpecial'))return actionKey==='payrollSpecial'?{employeeId:'UUID-COLABORADOR',days:30}:{employeeId:'UUID-COLABORADOR',events:[]};
  if(path.endsWith('.events')||path==='events')return {rubricCode:'HORA_EXTRA',quantityMilli:1000};
  if(path==='documents'&&actionKey==='corporateValidate')return {requirementCode:'DOCUMENTO-OBRIGATORIO',documentId:'UUID-DOCUMENTO-GED',status:'validated'};
  if(path==='documents')return {sourceDocumentId:'UUID-DOCUMENTO-GED',documentType:'NFE',documentKey:'CHAVE-UNICA-DO-DOCUMENTO',issuedAt:'2026-12-01',competence:'2026-12',grossAmountCents:'0',taxAmountCents:'0',contentHash:'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',normalizedPayload:{}};
  if(path==='rules.progressions')return {code:'BIENIO',minimumServiceMonths:24,adjustmentBps:200};
  if(path==='rules.additionalRubrics')return {code:'ADICIONAL_CCT',description:'Adicional previsto no instrumento',rateBps:1000,nature:'EARNING',incidences:{socialSecurity:true,incomeTax:true,fgts:true}};
  if(path.endsWith('.lines')||path==='lines')return {accountCode:'1.1.01',description:'Lançamento',debitCents:'0',creditCents:'0'};
  return {code:'NOVO-ITEM',description:'Descrição'};
}

function MoneyField({label,value,onChange}:{label:string;value:unknown;onChange:(value:JsonValue)=>void}){const [display,setDisplay]=useState(formatMoney(value));useEffect(()=>setDisplay(formatMoney(value)),[value]);return <label className="engine-label">{label}<div className="engine-input-prefix"><span>R$</span><input inputMode="decimal" value={display} onChange={e=>setDisplay(e.target.value)} onBlur={()=>{try{onChange(parseMoney(display));}catch{setDisplay(formatMoney(value));}}}/></div><small>O valor será convertido para centavos ao sair do campo.</small></label>; }

function FormEditor({label,value,onChange,path,actionKey}:{label:string;value:JsonValue;onChange:(value:JsonValue)=>void;path:string;actionKey:ActionKey}){
  if(Array.isArray(value))return <fieldset className="engine-nested"><legend>{label}</legend>{value.map((item,index)=><div className="engine-array-item" key={`${path}-${index}`}><FormEditor label={`${label} ${index+1}`} value={item} path={`${path}.${index}`} actionKey={actionKey} onChange={next=>onChange(value.map((old,i)=>i===index?next:old))}/><button type="button" className="secondary" onClick={()=>onChange(value.filter((_,i)=>i!==index))}>Remover item</button></div>)}<button type="button" className="secondary" onClick={()=>onChange([...value,arrayTemplate(path,actionKey)])}>Adicionar item</button></fieldset>;
  if(value!==null&&typeof value==='object')return <fieldset className="engine-nested"><legend>{label}</legend>{Object.entries(value).map(([key,child])=><FormEditor key={`${path}.${key}`} label={humanize(key)} value={child} path={path?`${path}.${key}`:key} actionKey={actionKey} onChange={next=>onChange({...value,[key]:next})}/>)}</fieldset>;
  if(typeof value==='boolean')return <label className="engine-check"><input type="checkbox" checked={value} onChange={e=>onChange(e.target.checked)}/><span>{label}</span></label>;
  if(typeof value==='number')return <label className="engine-label">{label}<input type="number" value={value} onChange={e=>onChange(e.target.value===''?0:Number(e.target.value))}/></label>;
  const stringValue=String(value??'');
  if(isMoneyKey(path.split('.').at(-1)??''))return <MoneyField label={label} value={value} onChange={onChange}/>;
  const leaf=path.split('.').at(-1)??'';
  const type=/(Date|At|From|To|On)$/.test(leaf)?'date':leaf==='competence'?'month':'text';
  const options:Record<string,string[]>={documentType:['NFE','NFCE','NFSE','CTE','OTHER'],sourceCode:['PORTAL','MANUAL','INTEGRATION','MIGRATION'],decision:actionKey==='fiscalReview'?['validated','rejected']:['approved','rejected'],jurisdictionType:['FEDERAL','STATE','MUNICIPAL','OTHER'],instrumentType:['CCT','ACT','POLICY'],nature:['EARNING','DEDUCTION','EMPLOYER_CHARGE'],leaveType:['VACATION','SICK_LEAVE','MATERNITY','PATERNITY','OTHER'],status:['prepared','reviewed','approved','transmitted','cancelled']};
  if(options[leaf])return <label className="engine-label">{label}<select value={stringValue} onChange={e=>onChange(e.target.value)}>{options[leaf].map(option=><option key={option} value={option}>{option}</option>)}</select></label>;
  return <label className="engine-label">{label}<input type={type} value={stringValue} onChange={e=>onChange(e.target.value)} placeholder={type==='text'?'Preencha este campo':''}/></label>;
}

function ReadonlyResult({value,label}:{value:unknown;label:string}){
  if(Array.isArray(value))return <section className="engine-result-group"><h4>{label}</h4>{value.map((item,index)=><ReadonlyResult key={`${label}-${index}`} label={`${label} ${index+1}`} value={item}/>)}</section>;
  if(value!==null&&typeof value==='object')return <section className="engine-result-group"><h4>{label}</h4><dl>{Object.entries(value as Record<string,unknown>).map(([key,child])=><div key={key}><dt>{humanize(key)}</dt><dd><ReadonlyResult label={humanize(key)} value={child}/></dd></div>)}</dl></section>;
  if(typeof value==='boolean')return <span>{value?'Sim':'Não'}</span>;
  return <span>{label.toLowerCase().endsWith('cents')||label.includes('(R$)')?`R$ ${formatMoney(value)}`:String(value??'—')}</span>;
}

export default function DepartmentOperationsPage(){
  const auth=useAuth();const [members,setMembers]=useState<Membership[]>([]);const [tenant,setTenant]=useState('');const [actionKey,setActionKey]=useState<ActionKey>('fiscalBatch');const [targetId,setTargetId]=useState('');const [formData,setFormData]=useState<JsonValue>(JSON.parse(actions.fiscalBatch.body));const [result,setResult]=useState<unknown>(null);const [error,setError]=useState('');const [busy,setBusy]=useState(false);
  const action=actions[actionKey];
  const refresh=useCallback(async()=>{if(!auth.authenticated)return;const token=await auth.getAccessToken();const me=await apiRequest<{memberships:Membership[]}>('/me',token);setMembers(me.memberships);if(me.memberships[0])setTenant(me.memberships[0].tenantId);},[auth]);
  useEffect(()=>{void refresh().catch(e=>setError(e instanceof Error?e.message:'Falha ao carregar escritórios.'));},[refresh]);
  useEffect(()=>{setFormData(JSON.parse(actions[actionKey].body));setResult(null);setError('');setTargetId('');},[actionKey]);
  const path=useMemo(()=>action.target?action.path.replace(':id',encodeURIComponent(targetId.trim()||'ID-OBRIGATORIO')):action.path,[action,targetId]);
  async function execute(){setBusy(true);setError('');setResult(null);try{if(action.target&&!targetId.trim())throw new Error('Informe o identificador do registro.');const token=await auth.getAccessToken();const response=await apiRequest(path,token,{tenantId:tenant,method:action.method,body:formData});setResult(response);}catch(e){setError(e instanceof Error?e.message:'Falha ao executar operação.');}finally{setBusy(false);}}
  if(!auth.authenticated)return <main className="engine-shell"><h1>Operações departamentais</h1><button onClick={()=>void auth.login()}>Entrar</button></main>;
  return <main className="engine-shell"><header className="engine-header"><div><div className="engine-eyebrow">ORBE ERP · P3 DEPARTMENT OPERATIONS</div><h1>Operações departamentais</h1><p>Formulários operacionais, aprovações e históricos. Estruturas técnicas ficam ocultas do operador.</p></div><button onClick={()=>void auth.logout()}>Sair</button></header>
    <section className="engine-toolbar"><label>Escritório parceiro<select value={tenant} onChange={e=>setTenant(e.target.value)}>{members.map(m=><option key={m.tenantId} value={m.tenantId}>{m.legalName}</option>)}</select></label><span>{members.length} escritório(s) disponíveis</span></section>
    <section className="engine-card"><h2>Executar operação</h2><label className="engine-label">Processo<select value={actionKey} onChange={e=>setActionKey(e.target.value as ActionKey)}>{Object.entries(actions).map(([key,value])=><option key={key} value={key}>{value.label}</option>)}</select></label>
      {action.target&&<label className="engine-label">Identificador do registro<input value={targetId} onChange={e=>setTargetId(e.target.value)} placeholder="Informe o UUID do registro"/></label>}
      {formData!==null&&typeof formData==='object'&&!Array.isArray(formData)?<FormEditor label="Dados da operação" value={formData} path="" actionKey={actionKey} onChange={setFormData}/>:null}
      <div className="engine-actions"><button disabled={busy||!tenant} onClick={()=>void execute()}>{busy?'Executando...':'Executar operação'}</button><button className="secondary" onClick={()=>setFormData(JSON.parse(action.body))}>Restaurar formulário</button><Link href="/departments" className="engine-link">Voltar aos motores</Link></div>
      {error&&<div className="engine-alert error">{error}</div>}{result!==null&&<><h3>Resultado da operação</h3><ReadonlyResult label="Retorno" value={result}/></>}
    </section>
    <section className="engine-card"><h2>Controles de produção</h2><ul><li>Fechamentos bloqueiam novas operações na competência encerrada.</li><li>Estornos criam novos lançamentos; não alteram lançamentos postados.</li><li>Depreciações exigem aprovação independente e lançamento contábil postado antes do fechamento.</li><li>Apontamentos de jornada precisam ser aprovados antes de integrar a folha.</li><li>Protocolos societários são registrados; transmissões a órgãos públicos dependem de conectores homologados.</li><li>Convenções coletivas exigem documento-fonte, aprovação independente e vigência válida.</li><li>Documentos fiscais devem estar armazenados no GED e passar pelo antivírus; o lote recebe metadados normalizados.</li></ul></section>
    <footer>ORBE ERP · P3 · Operações sujeitas a revisão, aprovação e homologação.</footer>
  </main>;
}
