export type SaasMetricKind = "count" | "money" | "percent";
export type SaasMetric = {key:string;label:string;description:string;kind:SaasMetricKind;attention?:boolean};
export const saasMetricGroups: ReadonlyArray<{id:string;title:string;description:string;metrics:readonly SaasMetric[]}> = [
  {id:"summary",title:"Panorama do negócio",description:"Os principais indicadores da operação, em um só lugar.",metrics:[
    {key:"active_subscriptions",label:"Assinaturas ativas",description:"Assinaturas que estão em situação ativa neste momento.",kind:"count"},
    {key:"mrr_cents",label:"Receita recorrente mensal (MRR)",description:"Valor mensal contratado, incluindo assinaturas em atraso; planos anuais divididos por 12.",kind:"money"},
    {key:"collected_month_cents",label:"Recebido neste mês",description:"Pagamentos recebidos no mês corrente, registrados nas faturas.",kind:"money"}
  ]},
  {id:"attention",title:"Carteira e pontos de atenção",description:"Situações que ajudam a organizar o acompanhamento comercial e financeiro.",metrics:[
    {key:"trials",label:"Assinaturas em período de teste",description:"Assinaturas ainda no período de experimentação.",kind:"count"},
    {key:"past_due",label:"Assinaturas em atraso",description:"Assinaturas com situação de pagamento em atraso.",kind:"count",attention:true},
    {key:"overdue_invoices",label:"Faturas vencidas",description:"Faturas com vencimento ultrapassado e situação em atraso.",kind:"count",attention:true},
    {key:"canceled_this_month",label:"Cancelamentos neste mês",description:"Assinaturas canceladas no mês corrente.",kind:"count"}
  ]},
  {id:"finance",title:"Receita e retenção",description:"Indicadores financeiros e estimativas. Valores contratados não equivalem à receita contábil reconhecida.",metrics:[
    {key:"open_receivables_cents",label:"Total a receber",description:"Saldo das faturas abertas e vencidas, incluindo encargos e descontando pagamentos.",kind:"money"},
    {key:"arr_cents",label:"Receita recorrente anual (ARR)",description:"Projeção anual do valor recorrente mensal, multiplicado por 12.",kind:"money"},
    {key:"arpu_cents",label:"Receita média por assinatura",description:"Receita recorrente mensal dividida pelas assinaturas ativas e em atraso; zero quando não há base.",kind:"money"},
    {key:"churn_rate_bps",label:"Taxa de cancelamento no mês",description:"Cancelamentos do mês divididos pela soma de ativas, em atraso e canceladas no mês.",kind:"percent"},
    {key:"ltv_estimate_cents",label:"Valor estimado por assinatura (LTV)",description:"Estimativa calculada a partir da receita média e dos cancelamentos; zero quando a base não permite estimar.",kind:"money"}
  ]}
];
const integer=(value:unknown):bigint|null=>{
  if(typeof value==="bigint")return value;
  if(typeof value==="number"&&Number.isSafeInteger(value))return BigInt(value);
  if(typeof value==="string"&&/^-?\d+$/.test(value))return BigInt(value);
  return null;
};
export function formatSaasMetric(value:unknown,kind:SaasMetricKind,currency="BRL"):string {
  const n=integer(value);
  if(n===null)return "Não disponível";
  const number=new Intl.NumberFormat("pt-BR");
  if(kind==="count")return number.format(n);
  const negative=n<0n, magnitude=negative?-n:n;
  const whole=magnitude/100n, fraction=String(magnitude%100n).padStart(2,"0");
  if(kind==="percent")return (negative?"-":"")+number.format(whole)+","+fraction+"%";
  const parts=new Intl.NumberFormat("pt-BR",{style:"currency",currency,minimumFractionDigits:2,maximumFractionDigits:2}).formatToParts(whole);
  return (negative?"-":"")+parts.map(p=>p.type==="fraction"?fraction:p.value).join("");
}
export function saasMetricLabel(key:string):string|undefined{return saasMetricGroups.flatMap(group=>group.metrics).find(metric=>metric.key===key)?.label;}
export function saasMetricIsPositive(value:unknown):boolean{const parsed=integer(value);return parsed!==null&&parsed>0n;}
const statuses:Record<string,string>={active:"Ativo",trialing:"Em período de teste",past_due:"Em atraso",paused:"Pausado",canceled:"Cancelado",cancelled:"Cancelado",draft:"Rascunho",published:"Publicado",archived:"Arquivado",open:"Em aberto",overdue:"Vencida",paid:"Paga",pending:"Pendente",approved:"Aprovado",confirmed:"Confirmado",completed:"Concluído",settled:"Conciliado",failed:"Falhou",rejected:"Rejeitado",refunded:"Estornado",succeeded:"Concluído",running:"Em processamento",issued:"Emitida",submitted:"Enviada",void:"Anulada",inactive:"Inativo",expired:"Expirado",processing:"Em processamento",available:"Disponível"};
export function saasStatusLabel(value:unknown):string{if(value===null||value===undefined)return "—";return statuses[String(value)]??String(value);}
const features:Record<string,string>={"portal.access":"Portal do cliente","documents.storage":"Armazenamento de documentos","contracts.core":"Contratos","onboarding.core":"Implantação","workflow.core":"Fluxo de trabalho","crm.access":"Relacionamento comercial","partner.success":"Suporte ao escritório","quality.controls":"Controles de qualidade","knowledge.base":"Base de conhecimento","notifications.inapp":"Notificações no sistema","services.specialized":"Serviços especializados","engine.rules":"Regras de cálculo","department.fiscal":"Departamento fiscal","department.accounting":"Departamento contábil","department.payroll":"Departamento pessoal","department.corporate":"Departamento societário"};
export function saasFeatureLabel(value:unknown):string{if(value===null||value===undefined)return "—";return features[String(value)]??String(value);}
export function saasDisplayValue(key:string,row:Record<string,unknown>):string|undefined{
  const value=row[key];
  if(value===null||value===undefined)return undefined;
  if(key==="status")return saasStatusLabel(value);
  if(key==="provider"||key==="provider_code")return ({manual:"Pagamento manual",mercado_pago:"Mercado Pago"} as Record<string,string>)[String(value)]??String(value);
  if(key==="feature"||key==="feature_code"||key==="metric_code")return saasFeatureLabel(value);
  if(key==="line_type")return ({base:"Plano",subscription:"Assinatura",recurring:"Recorrência",addon:"Adicional",usage:"Consumo",discount:"Desconto",tax:"Tributos"} as Record<string,string>)[String(value)]??String(value);
  if(key==="cancelAtPeriodEnd"||key==="cancel_at_period_end")return value===true||value==="true"?"Sim":value===false||value==="false"?"Não":String(value);
  if(key==="discount_type")return ({percent:"Percentual",fixed:"Valor fixo"} as Record<string,string>)[String(value)]??String(value);
  if(key==="discount_value")return row.discount_type==="percent"?formatSaasMetric(value,"percent"):row.discount_type==="fixed"?formatSaasMetric(value,"money",typeof row.currency==="string"?row.currency:"BRL"):undefined;
  if(key==="duration_type")return ({once:"Uma cobrança",repeating:"Ciclos limitados",forever:"Durante a assinatura"} as Record<string,string>)[String(value)]??String(value);
  return undefined;
}

// Convert ordinary percent or BRL decimal input to the integer used by the API.
export function parseSaasDiscount(input:string,type:string):number|null{
 const raw=input.trim();if(type!=="percent"&&type!=="fixed")return null;
 if(!/^\d+(?:[.,]\d{1,2})?$/.test(raw))return null;
 const [whole,fraction=""]=raw.replace(",",".").split(".");
 const amount=BigInt(whole!)*100n+BigInt(fraction.padEnd(2,"0"));
 if(amount<=0n||amount>BigInt(Number.MAX_SAFE_INTEGER)||type==="percent"&&amount>10000n)return null;
 return Number(amount);
}
