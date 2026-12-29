'use client';
import { displayLabel, displayValue } from '@/lib/display-labels';
import { Records } from '@/components/record-list';
import { PageHeading, ModuleTabs, useView } from '@/components/workspace';
import { modules, views } from '@/lib/navigation';

import { IntegrationSettings } from '../../../components/integration-settings';
import {ServiceInbox} from '../../../components/service-inbox';
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { useAuth } from '../../providers';
import { Picker, useCities, useLocalList } from '../../../components/picker';
import { DataField } from '../../../components/data-field';
import { currentVersion, dataFields, fixedOptions, policyHours, savedValues, sourceOf, timezoneChoices, unitChoices } from '../../../lib/admin-lists';
import { regimeChoices, stateChoices, type Choice } from '../../../lib/choices';
import { apiRequest } from '../../../lib/api';
type Tenant={tenantId:string;slug:string;legalName:string;status:string}; type Row=Record<string,unknown>;
type Tab=keyof typeof views.admin;
const operations:Record<Tab,[{value:string;label:string}, ...{value:string;label:string}[]]>={
 Parceiros:[{value:'create',label:'Criar parceiro'},{value:'update',label:'Alterar cadastro'},{value:'status',label:'Alterar status'},{value:'limits',label:'Definir limites'},{value:'support',label:'Conceder suporte temporário'},{value:'revokeSupport',label:'Revogar suporte'}],
 CRM:[{value:'lead',label:'Cadastrar lead'},{value:'opportunity',label:'Criar oportunidade'},{value:'contact',label:'Cadastrar contato'},{value:'activity',label:'Registrar atividade'},{value:'proposal',label:'Criar proposta'},{value:'diagnostic',label:'Criar diagnóstico'},{value:'convert',label:'Converter oportunidade ganha'}],
 Contratos:[{value:'contract',label:'Criar contrato'},{value:'service',label:'Adicionar serviço'},{value:'establishment',label:'Vincular CNPJ'},{value:'activate',label:'Ativar contrato'}],
 Onboarding:[{value:'project',label:'Criar projeto'},{value:'projectStatus',label:'Atualizar etapa'},{value:'checklist',label:'Atualizar checklist'},{value:'batch',label:'Registrar lote de migração'},{value:'batchStatus',label:'Atualizar lote'},{value:'goLive',label:'Solicitar Go-live'},{value:'decision',label:'Decidir Go-live'}],
 Carteira:[{value:'account',label:'Cadastrar conta de cliente'},{value:'establishment',label:'Cadastrar estabelecimento/CNPJ'},{value:'updateAccount',label:'Alterar conta'},{value:'updateEstablishment',label:'Alterar estabelecimento'},{value:'tax',label:'Salvar perfil Fiscal'},{value:'accounting',label:'Salvar perfil Contábil'},{value:'payroll',label:'Salvar perfil DP'}],
 Usuários:[{value:'invite',label:'Convidar usuário'},{value:'assign',label:'Atribuir papel'},{value:'revokeRole',label:'Revogar papel'},{value:'status',label:'Alterar vínculo'},{value:'revokeInvite',label:'Revogar convite'}],
 Configurações:[{value:'settings',label:'Salvar configurações'}]
};
const fields:Record<string,string>={
 create:'slug,legalName,tradeName,cnpj,ownerUserId,deploymentMode,deploymentKey',update:'tenantId,legalName,tradeName,cnpj',status:'tenantId,status',limits:'tenantId,maxUsers,maxClientAccounts,maxEstablishments,maxStorageBytes',support:'tenantId,supportUserId,reason,expiresAt',revokeSupport:'grantId',
 lead:'companyName,cnpj,website,source,notes',opportunity:'leadId,title,stage,probability,estimatedMonthlyValue,expectedCloseDate',contact:'leadId,fullName,email,phone,jobTitle,isDecisionMaker',activity:'leadId,opportunityId,activityType,subject,description,dueAt',proposal:'leadId,opportunityId,proposalNumber,version,validUntil,monthlyValue,scope,exclusions',diagnostic:'leadId,questionnaire,findings',convert:'opportunityId',
 contract:'contractNumber,clientAccountId,startsOn,endsOn,pricingModel,slaPolicy',service:'contractId,serviceCode,unitCode,unitPrice,contractedQuantity,billingFrequency',establishment:'contractId,establishmentId,startsOn,endsOn',activate:'contractId,signedAt',
 project:'projectCode,title,plannedStart,plannedGoLive,scope',projectStatus:'projectId,status',checklist:'projectId,checklistItemId,status,assignedUserId,dueAt,evidenceDocumentId,notes',batch:'projectId,entityType,fileName',batchStatus:'projectId,batchId,status,totalRows,validRows,invalidRows,errorReport',goLive:'projectId',decision:'approvalId,decision,notes',
 account:'legalName,tradeName,externalCode',establishmentCreate:'clientAccountId,cnpj,legalName,tradeName,taxRegimeCode,municipalityCode,state,stateRegistration,municipalRegistration',updateAccount:'accountId,legalName,tradeName,status',updateEstablishment:'establishmentId,cnpj,legalName,tradeName,taxRegimeCode,municipalityCode,state,stateRegistration,municipalRegistration,status',tax:'establishmentId,taxRegimeCode,cnaes,stateRegistrations,municipalRegistrations,effectiveFrom,effectiveTo',accounting:'establishmentId,chartCode,costCenterConfig,openingBalanceStatus,settings',payroll:'establishmentId,payrollSystem,employeeCount,unionConfig,payrollCalendar,settings',
 invite:'email,fullName,roleCode,departmentCode',assign:'userId,roleCode,departmentCode',revokeRole:'userId,roleCode,departmentCode',memberStatus:'userId,status',revokeInvite:'invitationId',
 settings:'timezone,locale,whiteLabelEnabled,portalName,portalDomain,displayName,primaryColor,accentColor'
};
function fieldsFor(tab:Tab,op:string){const key=tab==='Carteira'&&op==='establishment'?'establishmentCreate':tab==='Usuários'&&op==='status'?'memberStatus':tab==='Configurações'?'settings':op;return (fields[key]??'').split(',').filter(Boolean);}
function partnerRows(rows:Row[]){
 return rows.map(({legal_name,trade_name,deployment_mode,created_at,...r})=>({...r,legalName:legal_name,tradeName:trade_name,deploymentMode:deployment_mode,createdAt:created_at}));
}
const names:Record<string,string>={
 id:'Identificador',slug:'Código do parceiro',legalName:'Razão social',tradeName:'Nome fantasia',cnpj:'CNPJ',ownerUserId:'Responsável',deploymentMode:'Ambiente',deploymentKey:'Chave do ambiente',
 tenantId:'Parceiro',status:'Situação',maxUsers:'Limite de usuários',maxClientAccounts:'Limite de clientes',maxEstablishments:'Limite de CNPJs',maxStorageBytes:'Armazenamento (bytes)',supportUserId:'Agente de suporte',reason:'Motivo',expiresAt:'Expira em',grantId:'Autorização de suporte',
 companyName:'Nome da empresa',website:'Site',source:'Origem',notes:'Observações',leadId:'Lead',title:'Título',stage:'Etapa',probability:'Probabilidade (%)',estimatedMonthlyValue:'Valor mensal estimado (R$)',expectedCloseDate:'Previsão de fechamento',fullName:'Nome completo',email:'E-mail',phone:'Telefone',jobTitle:'Cargo',isDecisionMaker:'Responsável pela decisão',opportunityId:'Oportunidade',activityType:'Tipo de atividade',subject:'Assunto',description:'Descrição',dueAt:'Prazo',proposalNumber:'Número da proposta',version:'Versão',validUntil:'Validade',monthlyValue:'Valor mensal (R$)',scope:'Escopo',exclusions:'Exclusões',questionnaire:'Questionário',findings:'Conclusões',
 contractNumber:'Número do contrato',clientAccountId:'Conta do cliente',startsOn:'Início',endsOn:'Término',pricingModel:'Modelo de cobrança',slaPolicy:'Prazo padrão de atendimento (horas)',contractId:'Contrato',serviceCode:'Serviço',unitCode:'Unidade',unitPrice:'Preço unitário (R$)',contractedQuantity:'Quantidade contratada',billingFrequency:'Periodicidade da cobrança',establishmentId:'Estabelecimento',signedAt:'Data da assinatura',
 projectCode:'Código do projeto',plannedStart:'Início previsto',plannedGoLive:'Entrada em produção prevista',projectId:'Projeto',checklistItemId:'Item do checklist',assignedUserId:'Responsável pelo item',evidenceDocumentId:'Comprovante',entityType:'Tipo de cadastro',fileName:'Nome do arquivo',batchId:'Lote de migração',totalRows:'Total de linhas',validRows:'Linhas válidas',invalidRows:'Linhas inválidas',errorReport:'Relatório de erros',approvalId:'Pedido de Go-live',decision:'Decisão',
 externalCode:'Código externo',taxRegimeCode:'Regime tributário',state:'UF',municipalityCode:'Município',stateRegistration:'Inscrição estadual',municipalRegistration:'Inscrição municipal',accountId:'Conta do cliente',cnaes:'CNAEs',stateRegistrations:'Inscrições estaduais',municipalRegistrations:'Inscrições municipais',effectiveFrom:'Início da vigência',effectiveTo:'Fim da vigência',chartCode:'Código do plano de contas',costCenterConfig:'Centros de custo',openingBalanceStatus:'Situação do saldo inicial',settings:'Configurações',payrollSystem:'Sistema de folha',employeeCount:'Número de colaboradores',unionConfig:'Sindicatos',payrollCalendar:'Calendário da folha',
 roleCode:'Perfil de acesso',departmentCode:'Departamento',userId:'Usuário',invitationId:'Convite',timezone:'Fuso horário',locale:'Idioma',whiteLabelEnabled:'Identidade personalizada',portalName:'Nome do portal',portalDomain:'Domínio do portal',displayName:'Nome de exibição',primaryColor:'Cor principal',accentColor:'Cor de destaque',createdAt:'Criado em',updatedAt:'Atualizado em'
};
const formats:Record<string,string>={cnpj:'00.000.000/0000-00',slug:'Ex. escritorio-central',email:'nome@empresa.com.br'};
const defaults:Record<string,string>={deploymentMode:'shared',primaryColor:'#001840',accentColor:'#00A0B0'};
const profiles=['tax','accounting','payroll'];
const labels:Record<string,string>={suspended:'Suspenso',closed:'Encerrado',active:'Ativo',inactive:'Inativo',onboarding:'Em implantação',offboarding:'Em encerramento',shared:'Compartilhado',dedicated:'Dedicado',true:'Sim',false:'Não'};
function fieldType(field:string){
 if(['expectedCloseDate','validUntil','startsOn','endsOn','plannedStart','plannedGoLive','effectiveFrom','effectiveTo'].includes(field))return 'date';
 if(['signedAt','expiresAt','dueAt'].includes(field))return 'datetime-local';
 if(['maxUsers','maxClientAccounts','maxEstablishments','maxStorageBytes','probability','estimatedMonthlyValue','monthlyValue','unitPrice','contractedQuantity','version','totalRows','validRows','invalidRows','employeeCount'].includes(field))return 'number';
 if(['primaryColor','accentColor'].includes(field))return 'color';
 return field==='email'?'email':'text';
}
type Found={legalName:string;tradeName:string;state:string;municipalityCode:string;taxRegimeCode:string;cnaes:string[];situation:string};
const settingsForm=(row:Row):Record<string,string>=>({operation:'settings',...Object.fromEntries(fieldsFor('Configurações','settings').map(f=>[f,row[f]==null?'':String(row[f])]))});
export default function FoundationAdminPage(){
 const cities=useCities();const [lookup,setLookup]=useState(false);
 const [establishments,setEstablishments]=useState<Row[]>([]);
 const [owner,setOwner]=useState('');const revision=useRef(0);
 const auth=useAuth();const [tab,setTab]=useView('admin');
 const [formTab,setFormTab]=useState(tab);
 const [tenantId,setTenantId]=useState('');const [memberships,setMemberships]=useState<Tenant[]>([]);const [rows,setRows]=useState<Row[]>([]);const [isAdmin,setAdmin]=useState(false);const [platformTenants,setPlatformTenants]=useState<Row[]>([]);const [form,setForm]=useState<Record<string,string>>({operation:operations[tab][0].value});const [message,setMessage]=useState('');const [error,setError]=useState('');const [busy,setBusy]=useState(false);
 const [lists,setLists]=useState<Record<string,Row[]|null>>({});const [round,setRound]=useState(0);const asked=useRef(new Set<string>());
 const call=async<T,>(path:string,method='GET',body?:unknown,global=false)=>apiRequest<T>(path,await auth.getAccessToken(),{tenantId:global?undefined:tenantId,method,body});
 useEffect(()=>{if(!auth.authenticated)return;void(async()=>{try{const me=await call<{memberships:Tenant[];user:{id:string}}>('/me','GET',undefined,true);setOwner(me.user.id);setMemberships(me.memberships);setForm(f=>({...f,ownerUserId:me.user.id}));const saved=localStorage.getItem('orbe.activeTenant');setTenantId(me.memberships.find(x=>x.tenantId===saved)?.tenantId??me.memberships[0]?.tenantId??'');try{setPlatformTenants(partnerRows(await call<Row[]>('/admin/platform/tenants','GET',undefined,true)));setAdmin(true);}catch{setAdmin(false);}}catch(e){setError(e instanceof Error?e.message:'Falha ao carregar identidade.');}})();},[auth.authenticated]);
 useEffect(()=>{if(tenantId)localStorage.setItem('orbe.activeTenant',tenantId);},[tenantId]);
 async function refresh(){const seq=++revision.current;if(!tenantId||tab==='Parceiros'){setBusy(false);return;}const path:Record<Tab,string>={Parceiros:'',CRM:'/tenants/current/crm/leads',Contratos:'/tenants/current/contracts',Onboarding:'/tenants/current/onboarding/projects',Carteira:'/tenants/current/client-accounts',Usuários:'/tenants/current/memberships',Configurações:'/tenants/current/settings'};setBusy(true);try{const data=await call<any>(path[tab]);if(seq!==revision.current)return;setRows(Array.isArray(data)?data:(data?[data]:[]));if(tab==='Configurações'&&data)setForm(settingsForm(data));
 if(tab==='Carteira'||tab==='Contratos'){
   const cnpjs=await call<Row[]>('/tenants/current/establishments');
   if(seq===revision.current)setEstablishments(cnpjs);
 }
 }catch(e){if(seq===revision.current)setError(e instanceof Error?e.message:'Erro ao consultar módulo.');}finally{if(seq===revision.current)setBusy(false);}}
 useEffect(()=>{void refresh();},[tenantId,tab]);
 const op=form.operation||operations[tab][0].value;const context={tab,op,form};
 const activities=useLocalList('activities',op==='tax');
 const listKey=(path:string)=>[round,tenantId,path].join('|');
 const needed=fieldsFor(tab,op).flatMap(f=>{
   const source=sourceOf(f,context);
   return source?.path&&(!source.needs||form[source.needs])&&(source.global?isAdmin:tenantId)?[(source.global?'*':'')+source.path]:[];
 }).filter((path,i,all)=>all.indexOf(path)===i).join('|');
 // Options of the open form. Without access to a list, the field accepts the typed identifier.
 useEffect(()=>{
   if(!auth.authenticated||!needed)return;
   for(const item of needed.split('|')){
     const global=item.startsWith('*'),path=global?item.slice(1):item,key=listKey(path);
     if(asked.current.has(key))continue;
     asked.current.add(key);
     call<Row[]>(path,'GET',undefined,global).then(data=>setLists(old=>({...old,[key]:data})),()=>setLists(old=>({...old,[key]:null})));
   }
 },[auth.authenticated,needed,tenantId,round]);
 // The public query stays off until the office enables it on the server.
 useEffect(()=>{
   setLookup(false);
   if(!tenantId||tab!=='Carteira')return;
   let alive=true;
   call<{enabled:boolean}>('/tenants/current/company-lookup').then(r=>{if(alive)setLookup(r.enabled);}).catch(()=>{});
   return ()=>{alive=false;};
 },[tenantId,tab]);
 async function findCompany(){
   setBusy(true);setError('');setMessage('');
   try{
     const found=await call<Found>('/tenants/current/company-lookup/'+encodeURIComponent((form.cnpj??'').replace(/[^0-9A-Za-z]/g,'')));
     const values=Object.fromEntries(Object.entries(found).filter(([key,value])=>value&&!['cnaes','situation'].includes(key))) as Record<string,string>;
     setForm(old=>({...old,...values,cnaes:JSON.stringify(found.cnaes)}));
     setMessage('Dados preenchidos pela consulta pública. Situação na Receita: '+(found.situation||'não informada')+'. Confira antes de salvar.'+
       (found.taxRegimeCode?'':' A consulta não indica Lucro Real ou Presumido: escolha o regime.'));
   }catch(e){setError(e instanceof Error?e.message:'Não foi possível consultar o CNPJ.');}finally{setBusy(false);}
 }
 async function submit(e:FormEvent){e.preventDefault();setError('');setMessage('');setBusy(true);const val=(k:string)=>form[k]||undefined;const when=(k:string)=>form[k]?new Date(form[k]).toISOString():undefined;const json=(k:string,fallback:unknown={})=>{try{return form[k]?JSON.parse(form[k]):fallback;}catch{throw new Error(`O campo ${k} precisa conter JSON válido.`);}};try{
  if(tab==='Parceiros'){
   if(op==='create'){const r=await call<any>('/admin/platform/tenants','POST',{slug:val('slug'),legalName:val('legalName'),tradeName:val('tradeName'),cnpj:val('cnpj'),ownerUserId:val('ownerUserId'),deploymentMode:val('deploymentMode')||'shared',deploymentKey:val('deploymentKey')},true);setMessage(`Parceiro criado: ${r.slug}`);setTenantId(r.id);setMemberships(await call<Tenant[]>('/me','GET',undefined,true).then((x:any)=>x.memberships));}
   if(op==='update')await call(`/admin/platform/tenants/${val('tenantId')}`,'PATCH',{legalName:val('legalName'),tradeName:val('tradeName'),cnpj:val('cnpj')},true);
   if(op==='status')await call(`/admin/platform/tenants/${val('tenantId')}/status`,'PATCH',{status:val('status')},true);
   if(op==='limits')await call(`/admin/platform/tenants/${val('tenantId')}/limits`,'PATCH',{maxUsers:Number(val('maxUsers')),maxClientAccounts:Number(val('maxClientAccounts')),maxEstablishments:Number(val('maxEstablishments')),maxStorageBytes:Number(val('maxStorageBytes'))},true);
   if(op==='support')await call('/admin/platform/support-grants','POST',{tenantId:val('tenantId'),supportUserId:val('supportUserId'),reason:val('reason'),expiresAt:when('expiresAt')},true);
   if(op==='revokeSupport')await call(`/admin/platform/support-grants/${val('grantId')}/revoke`,'POST',{},true);
   setPlatformTenants(partnerRows(await call<Row[]>('/admin/platform/tenants','GET',undefined,true)));if(!message)setMessage('Administração do parceiro atualizada.');
  } else if(tab==='CRM'){
   if(op==='lead')await call('/tenants/current/crm/leads','POST',{companyName:val('companyName'),cnpj:val('cnpj'),website:val('website'),source:val('source')||'manual',notes:val('notes')},false);
   if(op==='opportunity')await call('/tenants/current/crm/opportunities','POST',{leadId:val('leadId'),title:val('title'),stage:val('stage')||'qualification',probability:Number(val('probability')||10),estimatedMonthlyValue:Number(val('estimatedMonthlyValue')||0),expectedCloseDate:val('expectedCloseDate')},false);
   if(op==='contact')await call(`/tenants/current/crm/leads/${val('leadId')}/contacts`,'POST',{fullName:val('fullName'),email:val('email'),phone:val('phone'),jobTitle:val('jobTitle'),isDecisionMaker:val('isDecisionMaker')==='true'},false);
   if(op==='activity')await call('/tenants/current/crm/activities','POST',{leadId:val('leadId'),opportunityId:val('opportunityId'),activityType:val('activityType')||'task',subject:val('subject'),description:val('description'),dueAt:when('dueAt')},false);
   if(op==='proposal')await call('/tenants/current/crm/proposals','POST',{leadId:val('leadId'),opportunityId:val('opportunityId'),proposalNumber:val('proposalNumber'),version:Number(val('version')||1),validUntil:val('validUntil'),monthlyValue:Number(val('monthlyValue')||0),scope:json('scope',{}),exclusions:json('exclusions',[])},false);
   if(op==='diagnostic')await call('/tenants/current/crm/diagnostics','POST',{leadId:val('leadId'),questionnaire:json('questionnaire',{}),findings:json('findings',{})},false);
   if(op==='convert')await call(`/tenants/current/crm/opportunities/${val('opportunityId')}/convert`,'POST',{},false);
   setMessage('Operação comercial concluída.');
  } else if(tab==='Contratos'){
   if(op==='contract')await call('/tenants/current/contracts','POST',{contractNumber:val('contractNumber'),clientAccountId:val('clientAccountId'),startsOn:val('startsOn'),endsOn:val('endsOn'),pricingModel:val('pricingModel')||'fixed',slaPolicy:json('slaPolicy')},false);
   if(op==='service')await call(`/tenants/current/contracts/${val('contractId')}/services`,'POST',{serviceCode:val('serviceCode'),unitCode:val('unitCode')||'month',unitPrice:Number(val('unitPrice')||0),contractedQuantity:val('contractedQuantity')?Number(val('contractedQuantity')):null,billingFrequency:val('billingFrequency')||'monthly'},false);
   if(op==='establishment')await call(`/tenants/current/contracts/${val('contractId')}/establishments`,'POST',{establishmentId:val('establishmentId'),startsOn:val('startsOn'),endsOn:val('endsOn')},false);
   if(op==='activate')await call(`/tenants/current/contracts/${val('contractId')}`,'PATCH',{status:'active',signedAt:when('signedAt')},false);
   setMessage('Contrato atualizado. A ativação só é aceita com assinatura, serviço e CNPJ coberto.');
  } else if(tab==='Onboarding'){
   if(op==='project')await call('/tenants/current/onboarding/projects','POST',{projectCode:val('projectCode'),title:val('title'),plannedStart:val('plannedStart'),plannedGoLive:val('plannedGoLive'),scope:json('scope')},false);
   if(op==='projectStatus')await call(`/tenants/current/onboarding/projects/${val('projectId')}`,'PATCH',{status:val('status')},false);
   if(op==='checklist')await call(`/tenants/current/onboarding/checklist/${val('checklistItemId')}`,'PATCH',{status:val('status'),assignedUserId:val('assignedUserId'),dueAt:val('dueAt'),evidenceDocumentId:val('evidenceDocumentId'),notes:val('notes')},false);
   if(op==='batch')await call(`/tenants/current/onboarding/projects/${val('projectId')}/migration-batches`,'POST',{entityType:val('entityType'),fileName:val('fileName')},false);
   if(op==='batchStatus')await call(`/tenants/current/onboarding/migration-batches/${val('batchId')}`,'PATCH',{status:val('status'),totalRows:Number(val('totalRows')||0),validRows:Number(val('validRows')||0),invalidRows:Number(val('invalidRows')||0),errorReport:json('errorReport',[])},false);
   if(op==='goLive')await call(`/tenants/current/onboarding/projects/${val('projectId')}/go-live`,'POST',{},false);
   if(op==='decision')await call(`/tenants/current/onboarding/go-live-approvals/${val('approvalId')}/decision`,'POST',{decision:val('decision'),notes:val('notes')},false);
   setMessage('Fluxo de implantação atualizado.');
  } else if(tab==='Carteira'){
   if(op==='account')await call('/tenants/current/client-accounts','POST',{legalName:val('legalName'),tradeName:val('tradeName'),externalCode:val('externalCode')},false);
   if(op==='establishment')await call('/tenants/current/establishments','POST',{clientAccountId:val('clientAccountId'),cnpj:val('cnpj'),legalName:val('legalName'),tradeName:val('tradeName'),taxRegimeCode:val('taxRegimeCode'),state:val('state'),municipalityCode:val('municipalityCode'),stateRegistration:val('stateRegistration'),municipalRegistration:val('municipalRegistration'),cnaes:form.cnaes?json('cnaes',[]):undefined},false);
   if(op==='updateAccount')await call(`/tenants/current/client-accounts/${val('accountId')}`,'PATCH',{legalName:val('legalName'),tradeName:val('tradeName'),status:val('status')},false);
   if(op==='updateEstablishment')await call(`/tenants/current/establishments/${val('establishmentId')}`,'PATCH',{cnpj:val('cnpj'),legalName:val('legalName'),tradeName:val('tradeName'),taxRegimeCode:val('taxRegimeCode'),state:val('state'),municipalityCode:val('municipalityCode'),stateRegistration:val('stateRegistration'),municipalRegistration:val('municipalRegistration'),status:val('status')},false);
   if(op==='tax')await call(`/tenants/current/establishments/${val('establishmentId')}/tax-profile`,'PUT',{taxRegimeCode:val('taxRegimeCode'),cnaes:json('cnaes',[]),stateRegistrations:json('stateRegistrations',[]),municipalRegistrations:json('municipalRegistrations',[]),effectiveFrom:val('effectiveFrom'),effectiveTo:val('effectiveTo')},false);
   if(op==='accounting')await call(`/tenants/current/establishments/${val('establishmentId')}/accounting-profile`,'PUT',{chartCode:val('chartCode'),costCenterConfig:json('costCenterConfig'),openingBalanceStatus:val('openingBalanceStatus'),settings:json('settings')},false);
   if(op==='payroll')await call(`/tenants/current/establishments/${val('establishmentId')}/payroll-profile`,'PUT',{payrollSystem:val('payrollSystem'),employeeCount:Number(val('employeeCount')||0),unionConfig:json('unionConfig',[]),payrollCalendar:json('payrollCalendar',{}),settings:json('settings',{})},false);
   setMessage('Carteira e perfil atualizados.');
  } else if(tab==='Usuários'){
   if(op==='invite'){const r=await call<any>('/tenants/current/memberships/invitations','POST',{email:val('email'),fullName:val('fullName'),roleCode:val('roleCode')||'partner-operator',departmentCode:val('departmentCode')||'ALL'},false);setMessage(`Convite criado. Token de uso único: ${r.invitationToken}`);}
   if(op==='assign')await call('/tenants/current/memberships/roles','POST',{userId:val('userId'),roleCode:val('roleCode'),departmentCode:val('departmentCode')},false);
   if(op==='revokeRole')await call(`/tenants/current/memberships/${val('userId')}/roles/revoke`,'POST',{roleCode:val('roleCode'),departmentCode:val('departmentCode')},false);
   if(op==='status')await call(`/tenants/current/memberships/${val('userId')}/status`,'PATCH',{status:val('status')},false);
   if(op==='revokeInvite')await call(`/tenants/current/memberships/invitations/${val('invitationId')}/revoke`,'POST',{},false);
   if(!message)setMessage('Gestão de usuários atualizada.');
  } else if(tab==='Configurações'){
   if(!rows[0])throw new Error('As configurações salvas ainda não foram carregadas. Atualize a página.');
   await call('/tenants/current/settings','PATCH',{settings:rows[0].settings??{},timezone:val('timezone')||'America/Sao_Paulo',locale:val('locale')||'pt-BR',whiteLabelEnabled:val('whiteLabelEnabled')==='true',portalName:val('portalName'),portalDomain:val('portalDomain'),displayName:val('displayName'),primaryColor:val('primaryColor')||'#001840',accentColor:val('accentColor')||'#00A0B0'},false);setMessage('Configurações e branding salvos.');
  }
  setRound(n=>n+1);if(!op.startsWith('update'))setForm({operation:op,...(op==='create'?{ownerUserId:owner}:{})});await refresh();
 }catch(e){setError(e instanceof Error?e.message:'Não foi possível concluir.');}finally{setBusy(false);}}
 if(formTab!==tab){
   setFormTab(tab);setRows([]);setEstablishments([]);setError('');setMessage('');
   const operation=operations[tab][0].value;
   setForm(operation==='create'?{operation,ownerUserId:owner}:{operation});
 }
 if(!auth.authenticated)return <main className="foundation-shell"><h1>{modules.admin.title}</h1><p>Entre para acessar os módulos administrativos.</p><button onClick={()=>void auth.login()}>Entrar</button></main>;
 const pickerLabels:Record<string,string>={account:'Nova conta',establishment:tab==='Carteira'?'Novo estabelecimento':'Vincular CNPJ',create:'Novo parceiro',tax:'Perfil fiscal',accounting:'Perfil contábil',payroll:'Perfil de pessoal',settings:'Identidade visual'};
 const title=operations[tab].find(x=>x.value===op)?.label??'Salvar';
 function start(operation:string,row?:Row){
   const next:Record<string,string>={operation};
   if(operation==='create')next.ownerUserId=owner;
   if(operation==='settings'&&rows[0]){setError('');setMessage('');setForm(settingsForm(rows[0]));return;}
   if(row)for(const f of fieldsFor(tab,operation)){
     const value=['tenantId','accountId','establishmentId'].includes(f)?row.id:row[f];
     if(value!=null)next[f]=String(value);
   }
   setError('');setMessage('');setForm(next);
 }
 // Saving a profile replaces it, so the form starts from what is already saved.
 async function loadProfile(id:string){
   if(!id)return start(op);
   setBusy(true);setError('');setMessage('');
   try{
     const data=await call<Row|Row[]|null>('/tenants/current/establishments/'+id+'/'+op+'-profile');
     const saved=Array.isArray(data)?currentVersion(data,new Date().toLocaleDateString('sv-SE')):data;
     const regime=op==='tax'?String(establishments.find(e=>e.id===id)?.taxRegimeCode??''):'';
     setForm({operation:op,establishmentId:id,...(regime?{taxRegimeCode:regime}:{}),...savedValues(op,saved)});
     setMessage(!saved?'Este estabelecimento ainda não tem perfil salvo.':op==='tax'?'Perfil salvo carregado. Para registrar uma mudança a partir de outra data, altere o início da vigência.':'Perfil salvo carregado. Altere só o que mudou.');
   }catch(e){setForm({operation:op});setError(e instanceof Error?e.message:'Não foi possível carregar o perfil salvo.');}finally{setBusy(false);}
 }
 function lifecycle(resource:string,row:Row){
   const platform=resource==='tenants';
   const inactive=row.status===(platform?'suspended':'inactive');
   const label=inactive?'Reativar':platform?'Suspender':'Desativar';
   async function change(remove=false){
     const verb=remove?'Excluir definitivamente':label;
     if(busy||!window.confirm(verb+' '+String(row.legalName)+'?'+(remove?' Apenas cadastros sem vínculos podem ser excluídos.':'')))return;
     setBusy(true);setError('');setMessage('');
     try{
       const path=platform?'/admin/platform/tenants/'+row.id+'/status':'/tenants/current/'+resource+'/'+row.id;
       await call(path,remove?'DELETE':'PATCH',remove?undefined:{status:inactive?'active':platform?'suspended':'inactive'},platform);
       if(platform)setPlatformTenants(partnerRows(await call<Row[]>('/admin/platform/tenants','GET',undefined,true)));
       else await refresh();
       start(operations[tab][0].value);
       setMessage(remove?'Cadastro excluído.':'Situação atualizada.');
     }catch(e){setError(e instanceof Error?e.message:'Falha ao atualizar cadastro.');}finally{setBusy(false);}
   }
   if(!inactive&&row.status!=='active')return null;
   return <><button type="button" className="edit-record" disabled={busy} onClick={()=>void change()}>{label}</button>
     {!platform&&inactive&&<button className="edit-record" type="button" disabled={busy} onClick={()=>void change(true)}>Excluir</button>}</>;
 }
 function edit(operation:string,row:Row){
   if(busy)return;
   start(operation,row);
   requestAnimationFrame(()=>document.querySelector<HTMLInputElement>('.foundation-form input')?.focus());
 }
 function records(f:string){
   if(f==='tenantId')return platformTenants;
   if(f==='establishmentId')return establishments;
   if(tab==='Carteira'&&['accountId','clientAccountId'].includes(f))return rows;
   if((tab==='CRM'&&f==='leadId')||(tab==='Contratos'&&f==='contractId')||(tab==='Onboarding'&&f==='projectId'))return rows;
 }
 // Lists that can be searched by name or code.
 function catalog(f:string):readonly Choice[]|undefined{
   if(f==='unitCode')return unitChoices;
   if(f==='timezone')return timezoneChoices;
   if(tab!=='Carteira')return;
   if(f==='taxRegimeCode')return regimeChoices;
   if(f==='municipalityCode')return cities;
   if(f==='state')return stateChoices;
 }
 // undefined: still loading. null: no access or unavailable.
 function listRows(f:string):Row[]|null|undefined{
   const source=sourceOf(f,context);
   if(!source)return;
   if(!source.path)return rows;
   return source.global&&!isAdmin?null:lists[listKey(source.path)];
 }
 function pick(f:string,value:string){
   const saved=['checklistItemId','batchId'].includes(f)?savedValues(op,listRows(f)?.find(r=>r.id===value)??null):{};
   setForm(old=>({...old,...saved,[f]:value,...(f==='userId'&&op==='revokeRole'?{roleCode:'',departmentCode:''}:{})}));
 }
 return <main className="foundation-shell"><PageHeading id="admin"/>
 <div className="foundation-toolbar"><label>Escritório<select value={tenantId} disabled={busy} onChange={e=>{setTenantId(e.target.value);setRows([]);setEstablishments([]);start(op);}}><option value="">Selecione</option>{memberships.map(m=><option key={m.tenantId} value={m.tenantId}>{m.legalName} · {m.slug}</option>)}</select></label><span>Escritórios disponíveis · {memberships.length}</span></div>
 <ModuleTabs id="admin" active={tab} select={setTab} disabled={busy}/>
 {error&&<div role="alert" className="foundation-alert error">{error}</div>}{message&&<div role="status" className="foundation-alert success">{message}</div>}
 {isAdmin&&tab==='Configurações'&&<IntegrationSettings/>}
 {isAdmin&&tab==='CRM'&&<ServiceInbox/>}
 <section className="foundation-panel"><h2>{views.admin[tab]}</h2>
 <div className="operation-picker" role="group" aria-label="Ações disponíveis">{operations[tab].map(x=>
   <button type="button" key={x.value} aria-pressed={op===x.value} disabled={busy} onClick={()=>start(x.value)}>{pickerLabels[x.value]??x.label}</button>)}</div>
 <form onSubmit={submit} className="foundation-form" aria-label={title}>
   <div className="form-heading"><strong>{title}</strong><small>* Campo obrigatório</small></div>
   {fieldsFor(tab,op).map(f=>{
     const required=['slug','legalName','ownerUserId','companyName','contractNumber','projectCode','title','email','fullName','clientAccountId','leadId','contractId','establishmentId','userId','tenantId','supportUserId','reason','expiresAt','status','checklistItemId','batchId','approvalId','projectId','grantId','invitationId','signedAt','proposalNumber','serviceCode','unitCode','decision','entityType','fileName','roleCode'].includes(f) || (f==='opportunityId'&&op==='convert') || (f==='departmentCode'&&op==='revokeRole') || (f==='cnpj'&&tab==='Carteira') || (f==='accountId'&&op==='updateAccount');
     const choices=fixedOptions(f,context,rows);
     const type=f==='dueAt'&&op==='checklist'?'date':fieldType(f);
     const choicesList=records(f);
     const bind={required,disabled:busy,value:form[f]||defaults[f]||'',name:f};
     const change=(value:string)=>{
       const row=choicesList?.find(r=>r.id===value);
       if(f==='establishmentId'&&profiles.includes(op))void loadProfile(value);
       else if(f==='projectId'&&['checklist','batchStatus'].includes(op))setForm({operation:op,projectId:value});
       else if(f==='leadId')setForm({...form,leadId:value,opportunityId:''});
       else if(row && ['updateAccount','updateEstablishment','update'].includes(op))start(op,row);
       else setForm({...form,[f]:value});
     };
     const data=dataFields[f];
     if(data)return <DataField key={op+f} label={names[f]!} {...data} options={f==='cnaes'&&activities.length?activities:undefined} disabled={busy} value={form[f]??''}
       change={value=>setForm(old=>({...old,[f]:value}))}/>;
     if(f==='slaPolicy')return <label key={f} className="work-field"><span>{names[f]}</span>
       <input type="number" min={1} max={99999} step={1} placeholder="72" disabled={busy} value={policyHours(form[f]??'')} onChange={e=>change(policyHours(form[f]??'',e.target.value))}/></label>;
     const source=sourceOf(f,context);
     if(source){
       const found=listRows(f),waiting=!!source.needs&&!form[source.needs];
       return <Picker key={f} label={names[f]!} required={required} disabled={busy||waiting} options={found?source.choices(found):[]} free={source.free}
         placeholder={waiting?'Escolha antes o projeto':found===undefined?'Carregando…':found===null?'Informe o identificador':found.length?undefined:'Nenhum registro'}
         hint={found===null?'Lista indisponível para o seu acesso.':found&&!source.choices(found).length?'Nenhum registro disponível.':f==='grantId'?'Autorizações vigentes do escritório escolhido no topo.':source.global?'Fora da lista? Informe o identificador.':undefined}
         value={form[f]??''} change={value=>pick(f,value)}/>;
     }
     const list=catalog(f);
     if(list)return <Picker key={f} label={names[f]!} required={required} disabled={busy} options={list} free={['taxRegimeCode','unitCode','timezone'].includes(f)} value={form[f]??''}
       change={value=>setForm(old=>({...old,[f]:value,
         // City and state always agree.
         ...(f==='municipalityCode'&&cities.length?{state:cities.find(c=>c.value===value)?.text.slice(-2)??old.state??''}:{}),
         ...(f==='state'&&!cities.find(c=>c.value===old.municipalityCode)?.text.endsWith('/'+value)?{municipalityCode:''}:{})}))}/>;
     return <label key={f} className="work-field"><span>{names[f]??f}{required&&<b aria-hidden="true"> *</b>}</span>
       {choices?<select {...bind} onChange={e=>change(e.target.value)}>
         {f!=='deploymentMode'&&<option value="">Selecione</option>}
         {choices.map(([value,text])=><option key={value} value={value}>{text}</option>)}</select>
       :choicesList?<select {...bind} onChange={e=>change(e.target.value)}>
         <option value="">{choicesList.length?'Selecione':'Nenhum registro cadastrado'}</option>{choicesList.map(row=><option key={String(row.id)} value={String(row.id)}>{String(row.legalName??row.companyName??row.contractNumber??row.title??row.slug??row.id)}{row.cnpj?' · '+row.cnpj:''}</option>)}</select>
       :<input {...bind} type={type} step={type==='number'?'any':undefined}
          placeholder={formats[f]??''} onChange={e=>change(e.target.value)}/>}
       {f==='cnpj'&&lookup&&op==='establishment'&&tab==='Carteira'&&<button type="button" className="edit-record" disabled={busy||(form.cnpj??'').replace(/[^0-9A-Za-z]/g,'').length!==14} onClick={()=>void findCompany()}>Buscar pelo CNPJ</button>}
     </label>;
   })}
   <div className="work-actions">
     <button type="submit" disabled={busy||(!tenantId&&tab!=='Parceiros')}>{busy?'Processando…':op.startsWith('update')?'Salvar alterações':title}</button>
     <button className="cancel-draft" type="button" disabled={busy} onClick={()=>{start(operations[tab][0].value);setMessage('Edição cancelada. Os registros salvos foram mantidos.');}}>Cancelar edição</button>
   </div>
 </form>
 <h3>{tab==='Carteira'?'Contas de clientes':'Registros'}</h3>
 <Rows key={tab+tenantId} name={tab==='Carteira'?'Contas de clientes':views.admin[tab]} rows={tab==='Parceiros'?platformTenants:rows} extra={row=>lifecycle(tab==='Parceiros'?'tenants':'client-accounts',row)} onEdit={tab==='Carteira'||tab==='Parceiros'?row=>edit(tab==='Carteira'?'updateAccount':'update',row):undefined}/>
 {tab==='Carteira'&&<><h3>Estabelecimentos</h3><Rows name="Estabelecimentos" key={tenantId} rows={establishments} extra={row=>lifecycle('establishments',row)} onEdit={row=>edit('updateEstablishment',row)}/></>}
 </section>
 </main>;
}
function Rows({rows,onEdit,name,extra}:{rows:Row[];extra?:(row:Row)=>ReactNode;onEdit?:(row:Row)=>void;name:string}){
  return <Records name={name} rows={rows} heading={key=>names[key]??displayLabel(key)}
    format={(key,row)=>{
      const value=row[key];
      return typeof value==='string'&&Object.hasOwn(labels,value)?labels[value]!:displayValue(key,value);
    }}
    actions={onEdit?row=><><button type="button" className="edit-record" onClick={()=>onEdit(row)}>Alterar</button>{extra?.(row)}</>:undefined}/>;
}
