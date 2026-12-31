// Identificadores estáveis preservam os favoritos, inclusive os nomes antigos de abas.
export const modules = {
  home:        { title:'Início', href:'/inicio', icon:'home', hint:'Atalhos para o trabalho diário' },
  tasks:       { title:'Tarefas e documentos', href:'/operations', icon:'check', hint:'Acompanhe a fila, revise tarefas e envie arquivos.' },
  departments: { title:'Departamentos', href:'/departments', icon:'grid', hint:'Escolha uma área para consultar dados ou iniciar um processo.' },
  fiscal:      { title:'Fiscal', href:'/departments/operations?module=fiscal', icon:'note', hint:'Notas fiscais, impostos e obrigações' },
  accounting:  { title:'Contábil', href:'/departments/operations?module=accounting', icon:'book', hint:'Lançamentos, conciliação e balanço' },
  payroll:     { title:'Pessoal', href:'/departments/operations?module=payroll', icon:'people', hint:'Folha, férias, 13º e rescisões' },
  corporate:   { title:'Societário', href:'/departments/operations?view=corporateValidate', icon:'office', hint:'Abertura, alterações e protocolos' },
  processes:   { title:'Todos os processos', href:'/departments/operations', icon:'list', hint:'Escolha a área e o processo. Confira os valores de exemplo antes de enviar.' },
  official:    { title:'Obrigações oficiais', href:'/departments/official', icon:'stamp', hint:'Importe XML, valide arquivos do SPED e prepare eventos do eSocial.' },
  admin:       { title:'Administração', href:'/admin/foundation', icon:'settings', hint:'Gerencie clientes, contratos, usuários e configurações do escritório.' },
  management:  { title:'Gestão interna', href:'/management', icon:'chart', hint:'Acompanhe o atendimento, a qualidade e as equipes do ORBE.' },
  expansion:   { title:'Serviços adicionais', href:'/expansion', icon:'briefcase', hint:'Gerencie o financeiro dos clientes, o IRPF e os projetos de consultoria.' },
  technology:  { title:'Tecnologia', href:'/technology', icon:'monitor', hint:'Gerencie integrações, relatórios, manuais e notificações.' },
  plans:       { title:'Planos e assinaturas', href:'/saas', icon:'layers', hint:'Administre planos, assinaturas e cobranças dos escritórios.' },
  client:      { title:'Atendimento ao cliente', href:'/atendimento', icon:'people', hint:'Analise solicitações, publique documentos e cuide dos acessos do portal.' },
  portal:      { title:'Portal do cliente', href:'/portal', icon:'folder', hint:'Pedidos, documentos, notas e prazos da sua empresa.' },
  orders:      { title:'Protocolos e entregas', href:'/protocolos', icon:'list', hint:'Envie pedidos à produção, acompanhe protocolos e baixe entregas.' },
  billing:     { title:'Assinatura e faturas', href:'/billing', icon:'card', hint:'Consulte seu plano, consumo, faturas e formas de pagamento.' },
  services:    { title:'Serviços e propostas', href:'/servicos', icon:'open', hint:'Conheça os serviços e peça uma proposta.' }
} as const;
export type ModuleId = keyof typeof modules;
export const areas = ['fiscal','accounting','payroll','corporate'] as const;
export const clientGroup = {title:'Área do cliente', ids:['portal','orders','billing','services']} as const;
export const groups = [
  {title:'Trabalho', ids:['home','tasks','departments']},
  {title:'Rotinas', ids:[...areas,'processes','official']},
  {title:'Escritório', ids:['client','admin','management','expansion','technology','plans']},
  clientGroup
] as const satisfies readonly {title:string;ids:readonly ModuleId[]}[];

export const views = {
  tasks: {queue:'Fila de tarefas', documents:'Documentos'},
  admin: {Parceiros:'Parceiros', CRM:'Comercial', Contratos:'Contratos', Onboarding:'Implantação', Carteira:'Carteira de clientes', Usuários:'Usuários', Configurações:'Configurações'},
  management: {support:'Atendimento', quality:'Qualidade', finance:'Financeiro interno', hr:'Equipe', itsm:'Suporte de TI'},
  technology: {overview:'Visão geral', monitoring:'Monitoramento', laws:'Legislação', itsm:'Manutenção', integrations:'Integrações', bi:'Indicadores e relatórios', knowledge:'Manuais', notifications:'Notificações'},
  expansion: {overview:'Visão geral', bpo:'Financeiro de clientes', irpf:'IRPF', projects:'Consultoria e projetos', rules:'Regras do IRPF'},
  official: {xml:'XML fiscal', sped:'SPED fiscal', ecd:'ECD contábil', esocial:'eSocial', others:'Outros sistemas'},
  plans: {overview:'Visão geral', plans:'Planos e preços', subscriptions:'Assinaturas', addons:'Adicionais', invoices:'Faturas', usage:'Consumo', coupons:'Cupons'},
  client: {requests:'Solicitações', publications:'Publicações', news:'Avisos e calendário', access:'Acessos e empresa'},
  portal: {home:'Início', people:'Pessoal', documents:'Documentos', invoices:'Notas fiscais', calendar:'Calendário', requests:'Solicitações', access:'Acessos'},
  orders: {request:'Nova solicitação', notifications:'Notificações', protocols:'Protocolos', deliveries:'Entregas'},
  billing: {subscription:'Assinatura', addons:'Adicionais', invoices:'Faturas', usage:'Consumo', payment:'Formas de pagamento'}
} as const satisfies Partial<Record<ModuleId,Record<string,string>>>;
export type WithViews = keyof typeof views;
export type View<M extends WithViews> = keyof typeof views[M] & string;

export function hasViews(id:ModuleId):id is WithViews {
  return Object.hasOwn(views,id);
}
export function selectedView<M extends WithViews>(id:M, value:string|null):View<M> {
  const options = views[id];
  return (value && Object.hasOwn(options,value) ? value : Object.keys(options)[0]) as View<M>;
}
export function activeModule(path:string, query:Pick<URLSearchParams,'get'>):ModuleId|undefined {
  if(path==='/')return 'services';
  if(path===modules.processes.href){
    const area=query.get('module');
    if(area==='fiscal'||area==='payroll'||area==='accounting')return area;
    if(query.get('view')?.startsWith('corporate') && query.get('group')!=='all')return 'corporate';
  }
  return (Object.keys(modules) as ModuleId[]).find(id=>modules[id].href===path);
}
export function viewLink<M extends WithViews>(id:M, view:View<M>){
  return modules[id].href+'?view='+encodeURIComponent(view);
}

const aliases:Partial<Record<ModuleId,string>> = {
  home:'área de trabalho',tasks:'produção workflow PCP',payroll:'DP departamento pessoal',
  official:'integrações oficiais governo',processes:'operações departamentais',admin:'fundação',
  management:'gestão empresarial suporte',technology:'tecnologia e inteligência',expansion:'expansão',
  portal:'central do cliente admissão férias rescisão',client:'portal do cliente solicitações admissão avisos',orders:'central de solicitações',billing:'faturamento',plans:'gestão SaaS plataforma',corporate:'legalização abrir processo validar checklist'
};
const viewAliases:Partial<{[M in WithViews]:Partial<Record<View<M>,string>>}> = {
  tasks:{documents:'GED arquivo enviar anexar',queue:'produção workflow prazo'},
  admin:{CRM:'CRM leads propostas oportunidades',Usuários:'permissões acessos',Carteira:'CNPJ empresas estabelecimentos',Onboarding:'onboarding migração',Contratos:'preços SLA'},
  management:{support:'chamados parceiro Partner Success',hr:'RH interno pessoas',itsm:'ITSM ativos licenças chamados',finance:'financeiro ORBE',quality:'compliance'},
  expansion:{bpo:'BPO financeiro pagamentos recebimentos caixa',projects:'auditoria perícia serviços especializados'},
  technology:{monitoring:'desempenho performance lentidão erros filas alertas custo IA',laws:'leis normas base legal RAG',itsm:'ITSM janelas',bi:'BI dashboards',knowledge:'base de conhecimento POP',integrations:'conectores APIs',notifications:'alertas'},
  billing:{payment:'cartão'},official:{others:'Redesim juntas'}
};
export const defaultsLink = modules.processes.href+'?defaults=open';
export type Destination={id:ModuleId; title:string; href:string; context:string; keywords?:string};
export function directory(customer:boolean):Destination[]{
  const entries:Destination[]=[];
  for(const group of customer?[clientGroup]:groups){
    for(const id of group.ids){
      const {title,href,hint}=modules[id];
      entries.push({id,title,href,context:group.title,keywords:hint+' '+(aliases[id]??'')});
      if(hasViews(id)){
        const terms:Record<string,string>=viewAliases[id]??{};
        for(const [view,label] of Object.entries(views[id])){
          entries.push({id,title:label,href:href+'?view='+encodeURIComponent(view),context:title,keywords:terms[view]});
        }
      }
    }
  }
  if(!customer)entries.push({id:'processes',title:'Configurações de cálculo',href:defaultsLink,context:modules.processes.title,keywords:'pró-labore contas padrões'});
  return entries;
}
export const processLabel=(label:string)=>label.replace(/^DP · /,'Pessoal · ');
function normalize(text:string){
  return text.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[-/·]+/g,' ').trim();
}
export function findDestinations(entries:Destination[], text:string){
  const query=normalize(text);
  const words=query.split(/\s+/);
  return entries.flatMap(item=>{
    const name=normalize(item.title);
    const full=normalize([name,item.context,item.keywords].join(' '));
    if(!words.every(word=>full.includes(word)))return [];
    const rank=name===query?0:name.startsWith(query)?1:name.includes(query)?2:3;
    return [{item,rank}];
  }).sort((a,b)=>a.rank-b.rank).map(({item})=>item);
}
