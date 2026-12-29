// A lista mostra o essencial. O popup recebe todos os campos que a API devolveu.
const secret=/cipher|blind_?index|password|access_?token|private_?key|secret_?(value|ref)|credential|token$/i;
const nameOf=(key:string)=>key.replace(/([a-z0-9])([A-Z])/g,'$1_$2').toLowerCase();
const isId=(name:string)=>name==='id'||name.endsWith('_id')||name.endsWith('_ids')||/sha256|hash$/.test(name);
const titles=/^(title|subject|name|(legal|full|display|payee|payer|declarant|customer|account|company|product|report)_name)$/;
const longText=/^(description|body|body_markdown|notes?|message|reason|metadata|objective|conclusion)$/;

type Row=Record<string,unknown>;
export function detailKeys(rows:readonly Row[]){
  // Algumas consultas devolvem a mesma coluna como ticket_code e ticketCode.
  const seen=new Map<string,string>();
  for(const row of rows)for(const key of Object.keys(row))if(!seen.has(nameOf(key)))seen.set(nameOf(key),key);
  return [...seen.values()].filter(key=>!secret.test(key));
}

function weight(name:string,hasTitle:boolean){
  if(isId(name))return -1;
  if(titles.test(name))return 100;
  if(longText.test(name))return !hasTitle&&name==='description'?95:2;
  if(name==='status')return 90;
  if(name==='department_code'||name==='category_code'||name==='category')return 30;
  if(name==='slug'||name==='asset_tag'||name==='code'||/_(code|number)$/.test(name))return 80;
  if(/^(remaining|total|fee|result)_cents$/.test(name))return 76;
  if(name==='amount_cents')return 75;
  if(/^(due_date|due_at|tax_year|competence|starts_at)$/.test(name))return 70;
  if(name==='priority'||name==='severity')return 65;
  if(name==='cnpj')return 60;
  if(name==='type'||name.endsWith('_type'))return 50;
  if(name==='establishment_name'||name.endsWith('_email')||name==='email')return 45;
  if(name.endsWith('_cents'))return 40;
  if(/^(created|updated)_at$/.test(name))return 10;
  return 20;
}

export function listKeys(rows:readonly Row[],limit=5){
  const keys=detailKeys(rows).filter(key=>!rows.some(row=>row[key]!==null&&typeof row[key]==='object'));
  const hasTitle=keys.some(key=>titles.test(nameOf(key)));
  const chosen=keys.map((key,index)=>({key,index,score:weight(nameOf(key),hasTitle)}))
    .filter(item=>item.score>=0).sort((a,b)=>b.score-a.score||a.index-b.index).slice(0,limit)
    .sort((a,b)=>Number(a.key==='status')-Number(b.key==='status')||a.index-b.index).map(item=>item.key);
  return chosen.length?chosen:detailKeys(rows).slice(0,limit);
}

export const titleKey=(keys:readonly string[])=>keys.find(key=>titles.test(nameOf(key)));

// Uma atualização em segundo plano não pode trocar o registro aberto por outro.
export function sameRecord(before:unknown,after:unknown){
  if(before===after)return true;
  if(!before||!after||typeof before!=='object'||typeof after!=='object')return false;
  const a=before as Row,b=after as Row;
  return a.id!=null||b.id!=null?a.id===b.id:JSON.stringify(a)===JSON.stringify(b);
}

export type Tone='good'|'wait'|'bad'|'plain';
export function toneOf(text:string):Tone{
  const value=text.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
  if(/cancel|rejeit|reprov|diverg|deslig|vencid|atras|falh|critic|desativ|revogad|substituid/.test(value))return 'bad';
  if(/inativ|arquivad|encerrad|suspens/.test(value))return 'plain';
  if(/revis|pendent|analise|fila|agendad|planej|implant|admiss|solicit|recebid|previa|rascunho|preparad|andamento|aguard|conferir|triagem|execucao|correcao|aberto|parcial|\bfalta/.test(value))return 'wait';
  if(/aprovad|validad|fechad|ativ|confere|postad|pag[oa]\b|transmitid|sem alertas|conclu|entregue|publicad|resolvid|concili|enviad|verificad|\bcomplet[ao]/.test(value))return 'good';
  return 'plain';
}

const run=['Folha','Empregador','Pessoas','Líquido','Situação'];
const people=['Matrícula','Empregador','Admissão','Salário cadastrado'];
const journal=['Data','Número','Histórico','Débito','Situação'];
const book=['Emissão','Documento','CFOP','Valor','ICMS'];
const lines=['Emissão','Documento','Contraparte','Valor','Situação'];
const tax=['Tributo','Débitos','Créditos','Saldo','Situação'];
export const reportColumns:Record<string,string[]>={
  staff:people,hires:people,owners:people,departures:['Matrícula','Empregador','Desligamento','Salário cadastrado'],
  runs:run,monthly:run,comp:run,vacations:run,thirteenth:run,exit:run,partners:run,
  slips:['Matrícula','Folha','Proventos','Líquido','Situação'],
  leaves:['Matrícula','Tipo','Início','Fim','Situação'],
  time:['Matrícula','Data','Rubrica','Quantidade','Situação'],
  agreements:['Sindicato','Acordo','Fim','Situação'],
  extras:['Acordo','Rubrica','Carência','Percentual'],
  'pay-summary':['Folha','Empregador','Proventos','Líquido','Situação'],
  extract:['Matrícula','Folha','Proventos','Líquido','Situação'],
  rubrics:['Matrícula','Rubrica','Descrição','Natureza','Valor'],
  inss:['Matrícula','Folha','Base previdenciária','INSS retido','Situação'],
  irrf:['Matrícula','Folha','Base IRRF','IRRF retido','Situação'],
  costs:['Matrícula','Folha','Encargos patronais','FGTS','Bruto + encargos + FGTS'],
  gps:['Matrícula','Folha','Base','Soma para conferência'],
  dependents:['Matrícula','Folha','Quantidade no cálculo','Situação'],
  reserves:['Matrícula','Salário-base','Férias (1/12)','13º (1/12)','Observação'],
  journal,pending:journal,integrations:journal,
  ledger:['Conta','Data','Histórico','Débito','Crédito'],
  assets:['Código','Descrição','Custo','Depreciação no mês','Situação'],
  documents:['Emissão','Documento','Contraparte','Valor','Situação','Conferência'],
  'review-items':['Documento','Produto ou serviço','Operação','Valor','Situação'],
  reform:['Documento','Produto ou serviço','IBS','CBS','Situação'],
  'book-in':book,'book-out':book,electronic:['Emissão','Documento','Valor','Obrigação','Situação'],
  iss:['Documento','Contraparte','Valor','ISS','ISS retido'],
  'in-services':lines,'out-2':lines,
  'out-1':['Data','Documento','Cliente','Valor','Situação'],
  'out-summary':['Cliente','CFOP','Documentos','Valor','Situação'],
  billing:['Movimento','Natureza','Notas','Valor bruto','Vendas e serviços'],
  products:['Produto','Unidade','Entradas','Saídas','Final estimado'],
  assess:tax,indirect:tax,direct:['Tributo','Débitos','Saldo','Adicional incluído','Situação'],
  'tax-lines':['Tributo','Regra','Base','Valor','Situação'],
  simples:['Regra','Alíquota efetiva','Base','Parcela do DAS','Situação'],
  accessory:['Obrigação','Vencimento','Situação','Protocolo'],
  checks:['Indicador','Valor 1','Valor 2','Diferença','Verificação']
};
const portfolios=[['Empresa','Folhas','Líquido mensal','Em revisão'],['Empresa','Postados','Débitos','Créditos','Pendentes'],
  ['Empresa','Docs. em lotes válidos','Valor validado','Saldo devedor','Em revisão']];

/** Índices das colunas visíveis na lista resumida. */
export function briefColumns(id:string,columns:readonly string[]){
  const all=columns.map((_,index)=>index);
  if(columns.length<=5)return all;
  const names=id==='portfolio'?portfolios.find(set=>set.every(name=>columns.includes(name))):reportColumns[id];
  const chosen=names?all.filter(index=>names.includes(columns[index]!)):[];
  return chosen.length?chosen:[...all.slice(0,4),all.at(-1)!];
}
