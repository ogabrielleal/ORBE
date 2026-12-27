// Chaves e valores recebidos da API continuam intactos.
const captions:Record<string,string>={
  open_tickets:'Chamados abertos',critical_tickets:'Chamados críticos',overdue_tickets:'Chamados em atraso',
  waiting_partner:'Aguardando parceiro',first_response_overdue:'Primeira resposta em atraso',
  avg_satisfaction:'Satisfação média',sla_pct:'Dentro do prazo (%)',overdue:'Em atraso',
  assets_in_stock:'Ativos em estoque',licenses_expiring:'Licenças a vencer',total_runs:'Execuções de integração',
  queued:'Integrações na fila',failed:'Integrações com falha',published_dashboards:'Painéis publicados',
  queued_reports:'Relatórios na fila',published_articles:'Manuais publicados',pending_reads:'Leituras pendentes',
  queued_events:'Avisos na fila',failed_deliveries:'Falhas de entrega',pending_reviews:'Revisões pendentes',
  open_nonconformities:'Não conformidades abertas',high_severity:'Gravidade alta',overdue_actions:'Ações em atraso',
  critical_risks:'Riscos críticos',overdue_count:'Em atraso',unreconciled_bank_transactions:'Movimentos sem conciliação',
  income_cents:'Receitas',expense_cents:'Despesas',amount_cents:'Valor',active:'Ativos',leave:'Afastados',
  training_overdue:'Treinamentos em atraso',training_assigned:'Treinamentos atribuídos',
  preboarding:'Em admissão',terminated:'Desligados',id:'Identificador',code:'Código',title:'Título',
  subject:'Assunto',description:'Descrição',name:'Nome',status:'Situação',type:'Tipo',priority:'Prioridade',
  severity:'Gravidade',category:'Categoria',start_date:'Início',end_date:'Término',starts_at:'Início',ends_at:'Término',
  due_date:'Vencimento',created_at:'Criado em',updated_at:'Atualizado em',paid_at:'Pago em',due_at:'Prazo',
  ticket_code:'Chamado',employee_code:'Matrícula',department_code:'Departamento',position_title:'Cargo',
  email:'E-mail',work_email:'E-mail de trabalho',full_name:'Nome completo',competence:'Competência',
  entry_type:'Tipo de lançamento',entry_code:'Lançamento',display_name:'Nome',provider:'Provedor',version:'Versão',
  tenant_id:'Escritório',client_account_id:'Cliente',establishment_id:'Estabelecimento',engagement_id:'Projeto',
  engagement_code:'Código do projeto',service_type:'Tipo de serviço',customer_name:'Cliente',supplier_name:'Fornecedor',
  payee_name:'Favorecido',payer_name:'Pagador',metric:'Indicador',result:'Resultado',body:'Conteúdo',
  published_at:'Publicado em',read_at:'Lido em',event_type:'Tipo de aviso',channel:'Canal',message:'Mensagem'
};
function keyOf(key:string){
  return key.replace(/([a-z])([A-Z])/g,'$1_$2').toLowerCase();
}
export function displayLabel(key:string){
  const name=keyOf(key);
  if(Object.hasOwn(captions,name))return captions[name]!;
  return name.replaceAll('_',' ').replace(/^./,c=>c.toUpperCase());
}

const reais=new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'});
export function displayDate(value:unknown){
  if(!value)return '—';
  const raw=String(value);
  if(/^\d{4}-\d\d-\d\d$/.test(raw))return raw.split('-').reverse().join('/');
  const date=new Date(raw);
  return Number.isFinite(date.getTime())?date.toLocaleDateString('pt-BR'):raw;
}
const localDateTime=new Intl.DateTimeFormat('pt-BR',{dateStyle:'short',timeStyle:'short'});
const priorities:Record<string,string>={low:'Baixa',normal:'Normal',medium:'Média',high:'Alta',critical:'Crítica',observation:'Observação'};
export function displayValue(key:string,value:unknown){
  if(value===null||value===undefined)return '—';
  if(typeof value==='object')return JSON.stringify(value);
  if(typeof value==='boolean')return value?'Sim':'Não';
  const name=keyOf(key);
  if(typeof value==='string'){
    if((name==='priority'||name==='severity')&&Object.hasOwn(priorities,value))return priorities[value]!;
    if(name.endsWith('_at')&&/^\d{4}-\d\d-\d\dT/.test(value)&&Number.isFinite(Date.parse(value))){
      return localDateTime.format(new Date(value));
    }
    if(/_(date|on)$/.test(name)&&/^\d{4}-\d\d-\d\d$/.test(value))return displayDate(value);
  }
  if(name.endsWith('_cents')&&/^-?\d+$/.test(String(value))&&Number.isSafeInteger(Number(value))){
    return reais.format(Number(value)/100);
  }
  return String(value);
}
