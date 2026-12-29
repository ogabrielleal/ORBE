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
  published_at:'Publicado em',read_at:'Lido em',event_type:'Tipo de aviso',channel:'Canal',message:'Mensagem',
  remaining_cents:'Saldo',total_cents:'Total',category_code:'Categoria',amount_paid_cents:'Valor pago',amount_received_cents:'Valor recebido',
  payable_code:'Conta',receivable_code:'Conta',batch_code:'Lote',item_count:'Itens',items:'Itens',payable_id:'Conta a pagar',payable_status:'Situação da conta',
  bank_name:'Banco',bank_code:'Código do banco',branch_masked:'Agência',account_name:'Conta',account_masked:'Número da conta',account_type:'Tipo de conta',
  bank_account_id:'Conta bancária',posted_at:'Lançado em',external_id:'Identificador externo',approved_at:'Aprovado em',approved_by:'Aprovado por',
  requested_by:'Solicitado por',created_by:'Criado por',reviewed_by:'Revisado por',reviewed_at:'Revisado em',exported_at:'Exportado em',completed_at:'Concluído em',
  opening_cash_cents:'Saldo inicial',projected_closing_cents:'Saldo final projetado',minimum_balance_cents:'Menor saldo',expected_receipts_cents:'Recebimentos previstos',
  expected_payments_cents:'Pagamentos previstos',period_start:'Início do período',period_end:'Fim do período',generated_at:'Gerado em',
  declarant_name:'Declarante',cpf_last4:'Final do CPF',tax_year:'Ano-calendário',tax_due_cents:'Imposto devido',refund_cents:'Restituição',result_cents:'Resultado',
  taxable_income_cents:'Rendimento tributável',taxable_base_cents:'Base tributável',tax_withheld_cents:'IR retido',deduction_cents:'Deduções',
  filing_protocol:'Protocolo',filed_at:'Entregue em',item_type:'Tipo de item',taxable:'Tributável',deductible:'Dedutível',version_number:'Versão',
  file_name:'Arquivo',document_id:'Documento',document_type:'Tipo de documento',client_name:'Cliente',fee_cents:'Honorários',budget_cents:'Orçamento',
  actual_cost_cents:'Custo realizado',service_code:'Código do serviço',workpaper_code:'Papel de trabalho',workpaper_type:'Tipo de papel',finding_code:'Achado',
  deliverable_code:'Entregável',deliverable_type:'Tipo de entregável',objective:'Objetivo',conclusion:'Conclusão',scope:'Escopo',
  assigned_user_id:'Responsável',assigned_to:'Responsável',assignee_user_id:'Responsável',owner_user_id:'Responsável',requester_user_id:'Solicitante',reviewer_user_id:'Revisor',
  first_response_due_at:'Prazo da primeira resposta',first_responded_at:'Primeira resposta em',resolution_due_at:'Prazo da solução',resolved_at:'Resolvido em',closed_at:'Encerrado em',
  nc_code:'Não conformidade',origin:'Origem',cost_center_name:'Centro de custo',employment_type:'Vínculo',ticket_type:'Tipo de chamado',asset_tag:'Patrimônio',asset_type:'Tipo de ativo',
  product_name:'Produto',vendor:'Fornecedor',seats:'Assentos',system_code:'Sistema',provider_code:'Provedor',mode:'Modo',config:'Configuração',last_run_at:'Última execução',
  verified_at:'Verificado em',activated_at:'Ativado em',report_code:'Relatório',row_count:'Linhas',error_summary:'Falha',audience:'Público',body_markdown:'Conteúdo',
  recipient_user_id:'Destinatário',sent_at:'Enviado em',source_references:'Fontes',source_domain:'Origem dos dados',rules:'Regras',notes:'Observações',currency:'Moeda',
  finished_at:'Concluído em',started_at:'Iniciado em',legal_name:'Razão social',trade_name:'Nome fantasia',cnpj:'CNPJ'
};
const statuses:Record<string,string>={
  open:'Aberto',new:'Novo',pending:'Pendente',pending_approval:'Aguardando aprovação',waiting_approval:'Aguardando aprovação',awaiting_approval:'Aguardando aprovação',
  approved:'Aprovado',rejected:'Rejeitado',draft:'Rascunho',active:'Ativo',inactive:'Inativo',in_progress:'Em andamento',in_review:'Em revisão',review:'Em revisão',
  requires_review:'Em revisão',under_analysis:'Em análise',analysis:'Em análise',investigating:'Em análise',triage:'Triagem',received:'Recebido',requested:'Solicitado',
  waiting_partner:'Aguardando cliente',waiting_internal:'Aguardando equipe',waiting_user:'Aguardando usuário',resolved:'Resolvido',closed:'Fechado',completed:'Concluído',
  cancelled:'Cancelado',canceled:'Cancelado',paid:'Pago',partially_paid:'Parcialmente pago',partially_received:'Parcialmente recebido',overdue:'Em atraso',scheduled:'Agendado',
  exported:'Exportado',executed:'Executado',execution_reported:'Execução registrada',reconciled:'Conciliado',matched:'Conciliado',unmatched:'Pendente de conciliação',posted:'Postado',
  calculated:'Calculado',filed:'Entregue',superseded:'Substituído',archived:'Arquivado',published:'Publicado',queued:'Na fila',running:'Em execução',processing:'Em execução',
  succeeded:'Concluído',success:'Concluído',failed:'Falhou',dead_letter:'Falhou',sent:'Enviado',delivered:'Entregue',read:'Lido',planned:'Planejado',planning:'Em planejamento',
  documents_pending:'Aguardando documentos',awaiting_documents:'Aguardando documentos',pending_documents:'Aguardando documentos',intake:'Triagem',collecting:'Coleta de documentos',
  onboarding:'Em implantação',offboarding:'Em encerramento',suspended:'Suspenso',terminated:'Desligado',preboarding:'Em admissão',leave:'Afastado',retired:'Desativado',
  disabled:'Desativado',error:'Com falha',expired:'Vencido',validated:'Validado',transmitted:'Transmitido',not_applicable:'Não se aplica',reopened:'Reaberto',verified:'Verificado',ready_review:'Pronto para revisão',protocolled:'Protocolado',requirement:'Em exigência'
};
const kinds:Record<string,string>={
  expense:'Despesa',income:'Receita',transfer:'Transferência',adjustment:'Ajuste',operational:'Operacional',fiscal:'Fiscal',accounting:'Contábil',payroll:'Departamento Pessoal',
  billing:'Financeiro',technical:'Técnico',complaint:'Reclamação',other:'Outro',incident:'Incidente',request:'Solicitação',sales:'Vendas',tax_consulting:'Consultoria tributária',
  business_consulting:'Consultoria empresarial',audit:'Auditoria',expert_accounting:'Perícia contábil',specialized_project:'Projeto especializado',
  deduction:'Dedução',asset:'Bem e direito',debt:'Dívida e ônus',tax_paid:'Imposto pago',dependent:'Dependente',internal:'Interno',execution:'Execução'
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
    if((name==='status'||name.endsWith('_status'))&&Object.hasOwn(statuses,value))return statuses[value]!;
    if(/^(category|category_code|origin|audience|(entry|item|service|ticket)_type)$/.test(name)&&Object.hasOwn(kinds,value))return kinds[value]!;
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
