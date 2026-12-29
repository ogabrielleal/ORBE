import type { Choice } from './choices';

export type Row=Record<string,unknown>;
type Context={tab:string;op:string;form:Record<string,string>};
/** Where the options of a field come from. `needs` names the field that must be chosen first. */
export type Source={path:string;global?:boolean;needs?:string;free?:boolean;choices:(rows:readonly Row[])=>Choice[]};

const text=(value:unknown)=>value==null?'':String(value);
const day=(value:unknown)=>value?new Date(text(value)).toLocaleDateString('pt-BR'):'';
const choice=(row:Row,label:unknown,hint?:unknown):Choice=>({value:text(row.id),text:text(label)||'Sem nome',...(hint?{hint:text(hint)}:{})});

export const roleNames:Record<string,string>={'partner-admin':'Administração do escritório','partner-operator':'Operação do escritório',
  'orbe-coordinator':'Coordenação de departamento','orbe-analyst':'Análise','orbe-reviewer':'Revisão'};
export const departmentNames:Record<string,string>={ALL:'Todos os departamentos',FISCAL:'Fiscal',ACCOUNTING:'Contábil',PAYROLL:'Pessoal',CORPORATE:'Societário',
  FINANCE:'Financeiro',BPO:'Financeiro de clientes',EXPANSION:'Serviços adicionais',SPECIAL:'Projetos especiais',QUALITY:'Qualidade',TECH:'Tecnologia',GENERAL:'Geral'};

const enums:Record<string,Record<string,string>>={
  stage:{qualification:'Qualificação',diagnosis:'Diagnóstico',proposal:'Proposta',negotiation:'Negociação',won:'Ganha',lost:'Perdida'},
  activityType:{task:'Tarefa',call:'Ligação',email:'E-mail',meeting:'Reunião',note:'Anotação'},
  pricingModel:{fixed:'Valor fixo',per_entity:'Por empresa',per_employee:'Por colaborador',per_document:'Por documento',per_event:'Por evento',hourly:'Por hora',project:'Por projeto',hybrid:'Misto'},
  billingFrequency:{monthly:'Mensal',annual:'Anual',one_off:'Única'},
  entityType:{client_accounts:'Contas de clientes',establishments:'Estabelecimentos/CNPJs',users:'Usuários',employees:'Colaboradores',chart_of_accounts:'Plano de contas'},
  openingBalanceStatus:{pending:'Pendente',received:'Recebido',validated:'Validado',rejected:'Rejeitado'},
  decision:{approved:'Aprovar',rejected:'Rejeitar'},
  locale:{'pt-BR':'Português (Brasil)','en-US':'Inglês (Estados Unidos)','es-ES':'Espanhol'},
  deploymentMode:{shared:'Compartilhado',dedicated:'Dedicado'},
  isDecisionMaker:{true:'Sim',false:'Não'},whiteLabelEnabled:{true:'Sim',false:'Não'},
  roleCode:roleNames,departmentCode:departmentNames
};
const statuses:Record<string,Record<string,string>>={
  Parceiros:{active:'Ativo',suspended:'Suspenso',closed:'Encerrado'},
  Carteira:{active:'Ativo',inactive:'Inativo',onboarding:'Em implantação',offboarding:'Em encerramento'},
  Usuários:{active:'Ativo',suspended:'Suspenso',revoked:'Revogado'},
  // Going live is only possible through the formal approval.
  projectStatus:{planning:'Planejamento',collecting:'Coleta de dados',configuration:'Configuração',pilot:'Piloto',blocked:'Bloqueado',cancelled:'Cancelado'},
  checklist:{pending:'Pendente',in_progress:'Em andamento',waiting_partner:'Aguardando o parceiro',completed:'Concluído',waived:'Dispensado'},
  batchStatus:{validating:'Em validação',validated:'Validado',importing:'Em importação',completed:'Concluído',failed:'Com falha'}
};

/** Fixed options. When revoking a role, only what the person has is offered. */
export function fixedOptions(field:string,{tab,op,form}:Context,members:readonly Row[]=[]):[string,string][]|undefined{
  const names=field==='status'?statuses[op]??statuses[tab]:Object.hasOwn(enums,field)?enums[field]:undefined;
  if(!names)return;
  const list=Object.entries(names);
  const held=op==='revokeRole'?members.find(m=>m.id===form.userId)?.[field==='roleCode'?'roles':field==='departmentCode'?'departments':'']:undefined;
  return Array.isArray(held)?held.map(code=>[text(code),names[text(code)]??text(code)]):list;
}

export const unitChoices:Choice[]=[['month','Mês'],['hour','Hora'],['document','Documento'],['employee','Colaborador'],['entity','Empresa'],['event','Evento'],['project','Projeto']]
  .map(([value,label])=>({value:value!,text:label!}));
export const timezoneChoices:Choice[]=[['America/Sao_Paulo','Brasília'],['America/Manaus','Manaus'],['America/Cuiaba','Cuiabá'],['America/Campo_Grande','Campo Grande'],['America/Porto_Velho','Porto Velho'],
  ['America/Boa_Vista','Boa Vista'],['America/Rio_Branco','Rio Branco'],['America/Belem','Belém'],['America/Fortaleza','Fortaleza'],['America/Recife','Recife'],['America/Bahia','Salvador'],['America/Noronha','Fernando de Noronha']]
  .map(([value,label])=>({value:value!,text:label!,hint:value!}));

export const userChoices=(rows:readonly Row[])=>rows.map(r=>choice(r,r.fullName??r.email,r.email));
export const documentChoices=(rows:readonly Row[])=>rows.filter(r=>r.status!=='archived').map(r=>choice(r,r.fileName,day(r.uploadedAt)));

const current='/tenants/current/';
export function sourceOf(field:string,{tab,op,form}:Context):Source|undefined{
  const project=encodeURIComponent(form.projectId??'');
  switch(field){
    case 'ownerUserId': case 'supportUserId': return {path:'/admin/platform/users',global:true,free:true,choices:userChoices};
    case 'grantId': return {path:current+'support-grants',free:true,choices:rows=>rows.map(r=>choice(r,r.fullName??'Pessoa fora da sua lista','até '+day(r.expiresAt)))};
    case 'opportunityId': return {path:current+'crm/opportunities',choices:rows=>rows
      .filter(r=>op==='convert'?r.stage==='won'&&!r.converted_contract_id:!form.leadId||r.lead_id===form.leadId)
      .map(r=>choice(r,r.title,r.companyName))};
    case 'clientAccountId': return tab==='Contratos'?{path:current+'client-accounts',choices:rows=>rows.map(r=>choice(r,r.legalName,r.tradeName))}:undefined;
    case 'serviceCode': return {path:current+'services',choices:rows=>rows.map(r=>({value:text(r.code),text:text(r.name),hint:text(r.code)}))};
    case 'checklistItemId': return {path:current+'onboarding/projects/'+project+'/checklist',needs:'projectId',
      choices:rows=>rows.map(r=>choice(r,r.title,departmentNames[text(r.departmentCode)]??r.departmentCode))};
    case 'batchId': return {path:current+'onboarding/projects/'+project+'/migration-batches',needs:'projectId',
      choices:rows=>rows.map(r=>choice(r,r.fileName,enums.entityType![text(r.entityType)]))};
    case 'approvalId': return {path:current+'onboarding/go-live-approvals',choices:rows=>rows.map(r=>choice(r,r.title,'pedido em '+day(r.requestedAt)))};
    case 'assignedUserId': return {path:current+'memberships',choices:rows=>userChoices(rows.filter(r=>r.status==='active'))};
    case 'evidenceDocumentId': return {path:current+'documents?limit=100',free:true,choices:documentChoices};
    case 'invitationId': return {path:current+'memberships/invitations',choices:rows=>rows.filter(r=>r.status==='pending').map(r=>choice(r,r.fullName,r.email))};
    case 'userId': return tab==='Usuários'?{path:'',choices:rows=>userChoices(op==='status'?rows:rows.filter(r=>r.status==='active'))}:undefined;
  }
}

const json=(value:unknown)=>value==null?'':JSON.stringify(value);
/** Values already saved for the record that was chosen, so that saving does not erase what is not being changed. */
export function savedValues(op:string,row:Row|null):Record<string,string>{
  if(!row)return {};
  if(op==='checklist')return {status:text(row.status),assignedUserId:text(row.assignedUserId),dueAt:text(row.dueAt).slice(0,10),evidenceDocumentId:text(row.evidenceDocumentId),notes:text(row.notes)};
  if(op==='batchStatus')return {status:row.status==='uploaded'?'':text(row.status),totalRows:text(row.totalRows),validRows:text(row.validRows),invalidRows:text(row.invalidRows),errorReport:json(row.errorReport)};
  if(op==='tax')return {taxRegimeCode:text(row.tax_regime_code),cnaes:json(row.cnaes),stateRegistrations:json(row.state_registrations),municipalRegistrations:json(row.municipal_registrations),
    effectiveFrom:text(row.effective_from).slice(0,10),effectiveTo:text(row.effective_to).slice(0,10)};
  if(op==='accounting')return {chartCode:text(row.chart_code),costCenterConfig:json(row.cost_center_config),openingBalanceStatus:text(row.opening_balance_status),settings:json(row.settings)};
  if(op==='payroll')return {payrollSystem:text(row.payroll_system),employeeCount:text(row.employee_count),unionConfig:json(row.union_config),payrollCalendar:json(row.payroll_calendar),settings:json(row.settings)};
  return {};
}
/** The version in force today; when there is none, the most recent one. The list comes from newest to oldest. */
export const currentVersion=(rows:readonly Row[],today:string):Row|null=>rows.find(r=>text(r.effective_from).slice(0,10)<=today)??rows[0]??null;

/** Service hours are the only value of the policy that the system reads. The rest of the record is kept. */
export function policyHours(value:string,hours?:string):string{
  let policy:Row={};
  try{policy=JSON.parse(value||'{}') as Row;}catch{/* starts again */}
  if(hours===undefined)return text(policy.defaultHours);
  const {defaultHours:_,...rest}=policy;
  return JSON.stringify(hours?{...rest,defaultHours:Number(hours)}:rest);
}

/** Free-form fields of the administration forms: names of the columns, or a simple list. */
export const dataFields:Record<string,{columns?:readonly [string,string];item?:string;hint?:string}>={
  scope:{columns:['Item','Detalhe'],hint:'O que está incluído. Uma linha por item.'},
  exclusions:{item:'Exclusão',hint:'O que não está incluído.'},
  questionnaire:{columns:['Pergunta','Resposta']},
  findings:{columns:['Ponto','Conclusão']},
  errorReport:{item:'Erro',hint:'Descreva o erro e a linha do arquivo, sem copiar dados pessoais.'},
  cnaes:{item:'CNAE'},
  stateRegistrations:{item:'Inscrição'},
  municipalRegistrations:{item:'Inscrição'},
  costCenterConfig:{columns:['Código','Centro de custo']},
  settings:{columns:['Opção','Valor'],hint:'Opcional. Não informe senhas nem chaves de acesso.'},
  unionConfig:{item:'Sindicato'},
  payrollCalendar:{columns:['Evento','Dia ou prazo'],hint:'Ex.: Fechamento do ponto · dia 25.'}
};
