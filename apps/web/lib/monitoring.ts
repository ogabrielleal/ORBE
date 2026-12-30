// Textos e contas do painel de monitoramento e da legislação.
import { modules, type ModuleId } from './navigation.ts';

export type Measure={name:string;requests:number;rejected:number;failed:number;max:number;average:number;p50:number;p95:number};
export type Point=Measure&{at:string};
export type Alert={id:string;code:string;severity:'warning'|'critical';message:string;openedAt:string;resolvedAt:string|null;acknowledgedAt:string|null};
export type Component={code:string;name:string;status:'ok'|'warning'|'down'|'off';detail:string;latency:number|null};
export type Queue={code:string;name:string;pending:number;failed:number;oldest:number};
export type AiUse={office:string;routine:string;calls:number;cached:number;refused:number;failed:number;inputTokens:number;outputTokens:number;costUsd:number;average:number};
export type Overview={hours:number;checkedAt:string|null;summary:Measure|null;routes:Measure[];sql:Measure[];web:Measure[];offices:Measure[];
  ai:AiUse[];alerts:Alert[];series:Point[];components:Component[];queues:Queue[]};

export const componentStatus:Record<Component['status'],string>={ok:'Ativo',warning:'Conferir',down:'Com falha',off:'Não configurado'};
export const time=(ms:number)=>ms<1000?Math.round(ms)+' ms':(ms/1000).toLocaleString('pt-BR',{maximumFractionDigits:1})+' s';
export const count=(value:number)=>value.toLocaleString('pt-BR');
export const share=(part:number,total:number)=>total?(part/total*100).toLocaleString('pt-BR',{maximumFractionDigits:1})+'%':'—';
export const usd=(value:number)=>'US$ '+value.toLocaleString('pt-BR',{minimumFractionDigits:2,maximumFractionDigits:value<1?4:2});
export const waiting=(seconds:number)=>seconds<60?'menos de 1 min':seconds<3600?Math.round(seconds/60)+' min':seconds<172800?Math.round(seconds/3600)+' h':Math.round(seconds/86400)+' dias';
export const moment=(value:string|null)=>value?new Date(value).toLocaleString('pt-BR',{day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'}):'—';
export const routine=(code:string)=>code==='legal-answer'?'Resposta sobre a legislação':code;
export function screenName(name:string){
  const [kind,id='']=name.split(':');
  return (modules[id as ModuleId]?.title??id)+' · '+(kind==='open'?'abrir a tela':'cada consulta');
}
/** Limite do eixo em um número redondo, para as linhas de apoio serem fáceis de ler. */
export function ceiling(value:number){
  if(value<=0)return 100;
  const unit=10**Math.floor(Math.log10(value));
  return [1,2,2.5,5,10].map(n=>n*unit).find(n=>n>=value)!;
}
const STEPS:Record<number,number>={1:5,24:60,168:360};
/** Um período sem uso interrompe a linha. Ligar os pontos inventaria uma medição. */
export function segments(points:readonly Point[],hours:number){
  const gap=(STEPS[hours]??60)*60_000*1.5,out:Point[][]=[];
  for(const point of points){
    const line=out.at(-1),before=line?.at(-1);
    if(line&&before&&Date.parse(point.at)-Date.parse(before.at)<=gap)line.push(point);
    else out.push([point]);
  }
  return out;
}

export type LawSource={id:string;code:string;title:string;url:string;jurisdiction:string;topics:string[];active:boolean;checkedAt:string|null;
  checkStatus:'same'|'changed'|'loaded'|'failed'|null;checkError:string|null;versionId:string|null;number:number|null;
  status:'draft'|'approved'|'replaced'|'rejected'|null;characters:number|null;collectedAt:string|null;effectiveFrom:string|null;approved:boolean};
export function lawStatus(source:Pick<LawSource,'status'|'approved'>){
  if(!source.status)return 'Sem texto';
  if(source.status==='draft')return source.approved?'Mudou, conferir':'Aguardando conferência';
  return source.status==='approved'?'Aprovado':source.approved?'Aprovado, mudança rejeitada':'Rejeitado';
}
export const checkText=(source:Pick<LawSource,'checkStatus'|'checkError'>)=>source.checkStatus==='failed'?'Falhou: '+(source.checkError??'sem resposta')
  :source.checkStatus==='same'?'Sem mudança':source.checkStatus==='changed'?'O texto mudou':source.checkStatus==='loaded'?'Primeira leitura':'Nunca verificada';
export const refusals:Record<string,string>={
  no_source:'Não há texto aprovado que responda a essa pergunta.',not_found:'Os trechos encontrados não respondem à pergunta.',
  personal_data:'A pergunta tem CPF, CNPJ, contato, cartão ou credencial. Retire esse dado e pergunte de novo.',
  instruction:'A pergunta tem um comando para a inteligência artificial. Escreva só a dúvida.',
  budget:'O limite mensal de gasto do escritório foi atingido.',model:'O serviço de inteligência artificial não respondeu.',
  unsupported_number:'A resposta trazia um número que não está na lei e foi descartada.',
  false_citation:'A resposta citava um texto que não está na lei e foi descartada.',
  no_citation:'A resposta veio sem citação e foi descartada.',invalid_format:'A resposta veio fora do formato e foi descartada.'};
