import type { FiscalDocument,Memory,Source } from '@/lib/item-analysis';
import { fiscalBooks } from './fiscal-books';
import { personnelBooks } from './personnel-books';
import { matchesSearch } from '@/lib/record-list';
import { SearchField } from '@/components/record-list';
import {useState} from 'react';
import {DetailDialog,Facts,ItemList,SourceLinks,Status,rowClick,type DetailItem} from '@/components/detail-dialog';
import {briefColumns} from '@/lib/list-columns';
import {labelOf,type Intent,type Department} from './routines';
import s from './dashboard.module.css';

type Cents=string|null;
export type Staff={id:string;employerId:string;code:string;employer:string;category:string;admission:string;termination:string|null;salary:string;status:string};
export type Slip={socialBase?:Cents;incomeBase?:Cents;incomeMethod?:string;incomeDeduction?:Cents;fgtsBase?:Cents;
  salaryBase?:Cents;dependents?:string|null;cpp?:Cents;rat?:Cents;third?:Cents;employerCost?:Cents;
  lines?:{description:string;amountCents:string;rubricCode?:string;code?:string;nature?:string}[];absencePeriods?:{id:string;treatment:string}[];employeeId:string;code:string;gross:string;net:string;deductions:string;inss:Cents;irrf:Cents;fgts:Cents;advance?:Cents;installment?:string};
export type Run={id:string;type:string;employer:string;net:string;gross:string;deductions:string;charges:Cents;items:Slip[];status:string};
export type Tax={covered?:string[];lines?:Memory[];sources?:Source[];regime?:string;version?:number;id?:string;rbt12?:Cents;code:string|null;status:string;tax:string;credits:string;batch:string|null;base:Cents};
type Entry={id:string;number:string;date:string;description:string;source:string;debit:string;credit:string;status:string};
export type Accounting={sources?:{payroll:boolean;fiscal:boolean};posted:number;pending:number;closed:boolean;accounts:{code:string;name:string;debit:string;credit:string}[];entries:Entry[]};
export type Company={state?:string;city?:string;id:string;name:string;cnpj:string};
type Summary={id:string;inss?:Cents;irrf?:Cents;fgts?:Cents;net?:Cents;staff?:number;runs?:number;posted?:number;pending?:number;debit?:Cents;credit?:Cents;payable?:Cents;credits?:Cents;documents?:number;gross?:Cents};
type Allowance={code:string;minimumServiceMonths?:number;repeatEveryMonths?:number;adjustmentBps?:number;rateBps?:number};
export type Records={
  companies:Company[];company:Company|null;competence:string;portfolio?:Summary[];
  staff?:Staff[];employers?:{id:string;code:string;status:string;closed?:boolean}[];runs?:Run[];
  leaves?:{id:string;code:string;employer:string;type:string;start:string;finish:string;days:number;status:string}[];
  time?:{id:string;code:string;employer:string;date:string;rubric:string;quantity:string;status:string}[];
  agreements?:{id:string;employer:string;code:string;category:string;union:string;start:string;finish:string;status:string;progressions?:Allowance[];extras?:Allowance[]}[];
  accounting?:Accounting;chart?:{accountCode:string;accountName:string;accountType:string;normalSide:string;active:boolean}[];
  assets?:{id:string;code:string;description:string;date:string;cost:string;depreciation:Cents;status:string;runStatus?:string;runId?:string}[];
  ledger?:{reference?:string|null;number:string;code:string;date:string;debit:string;credit:string;description:string}[];
  documents?:FiscalDocument[];
  guidance?:import('@/lib/fiscal-guidance').Guidance;
  bookSettings?:{state?:string;city?:string;code?:string};
  fiscal?:{regime?:string;closed:boolean;pack?:string};
  lots?:{id:string;count:number;status:string}[];
  obligations?:{id:string;obligationCode:string;externalProtocol?:string;dueDate:string;status:string;jurisdictionType:string}[];
  rules?:{pending?:{id:string;number:number;status:string;validFrom:string}[]|null;id:string;code:string;name:string;activeVersion:number;activeVersionId:string;versionStatus:string;status:string}[];
  unavailable?:string[];months?:string[];
  postingSources?:{id:string;kind:string;label:string;amount:string}[];
  reconciliations?:{id:string;account:string|null;outcome:string;status:string;previous:string|null;reason:string|null;difference:string|null;stale:boolean}[];
  statements?:{warnings?:string[];id?:string;status?:string;stale?:boolean;difference?:string;mapping?:import('../../../lib/department-actions').FormData[];type:'BALANCE_SHEET'|'INCOME_STATEMENT'|'CASH_FLOW';start:string|null;total:string;lines:{label:string;amountCents:string}[]}[];
};
const captions:Record<string,string>={preview:'Prévia',draft:'Rascunho',approved:'Aprovado',closed:'Fechado',active:'Ativo',inactive:'Inativo',pending:'Pendente',posted:'Postado',requires_review:'Em revisão',under_review:'Em revisão',in_review:'Em revisão',requested:'Solicitado',cancelled:'Cancelado',validated:'Validado',rejected:'Rejeitado',transmitted:'Transmitido',terminated:'Desligado',in_progress:'Em andamento',prepared:'Preparado',reviewed:'Revisado',received:'Recebido',MONTHLY:'Mensal',ADVANCE:'1ª parcela',FINAL:'Quitação',VACATION:'Férias',THIRTEENTH:'13º salário',PRO_LABORE:'Pró-labore',TERMINATION:'Rescisão',COMPLEMENTARY:'Complementar',DEBIT:'Devedora',CREDIT:'Credora',ASSET:'Ativo',LIABILITY:'Passivo',EQUITY:'Patrimônio líquido',REVENUE:'Receita',EXPENSE:'Despesa',FEDERAL:'Federal',STATE:'Estadual',MUNICIPAL:'Municipal',MANUAL:'Manual',PAYROLL_RUN:'Folha',FISCAL_ASSESSMENT:'Fiscal',ADVANCE_CREDIT:'Crédito da antecipação',DEPRECIATION_RUN:'Depreciação'};
export const title=(value?:string)=>value?captions[value]??value.replaceAll('_',' '):'—';
export const date=(value?:string|null)=>value?value.slice(0,10).split('-').reverse().join('/'):'—';
export function brl(cents:string|bigint|null|undefined){
  if(cents==null)return '—';
  const n=BigInt(cents),v=n<0n?-n:n;
  return (n<0n?'− ':'')+'R$ '+(v/100n).toLocaleString('pt-BR')+','+String(v%100n).padStart(2,'0');
}
export function sum<T>(rows:T[],get:(row:T)=>Cents|undefined){
  return rows.reduce((n,r)=>n+BigInt(get(r)??0),0n);
}
export function payrollTax(items:Slip[],key:'inss'|'irrf'|'fgts'){
  return !items.length||items.some(item=>item[key]==null)?null:sum(items,item=>item[key]);
}
export function runName(r:Run){
  const parts=[...new Set(r.items.map(i=>i.installment).filter(Boolean))];
  return title(r.type)+(parts.length?' · '+parts.map(title).join(' / '):'');
}
type Cell=string|number;
export type Row={cells:Cell[];issued?:string;open?:Intent;more?:Intent[];companyId?:string;filters?:Record<string,string>;
  /** Texto extra para a busca e itens exibidos só no popup. */
  keywords?:string;detail?:{label:string;items:DetailItem[]};
  links?:Source[];receipt?:{heading:string;lines:[string,string][];id:string};};
export type Report={id:string;label:string;sections:string[];columns:string[];rows:Row[];note?:string;group?:(rows:Row[])=>Row[]};
const filled=(rows:[string,string][])=>rows.filter(([,value])=>value&&value!=='—');
const slipItem=(i:Slip):DetailItem=>({title:i.code,amount:brl(i.net),facts:filled([['Proventos',brl(i.gross)],['Descontos',brl(i.deductions)],
  ['INSS',brl(i.inss)],['IRRF',brl(i.irrf)],['FGTS',brl(i.fgts)],['Líquido',brl(i.net)],...(i.lines??[]).map((l):[string,string]=>[l.description,brl(l.amountCents)])])});
const entryRow=(ledger:Records['ledger']=[])=>(e:Entry):Row=>({detail:{label:'Partidas',items:ledger.filter(l=>l.number===e.number&&l.date.slice(0,10)===e.date.slice(0,10)).map(l=>({title:l.code+' · '+l.description,
  amount:BigInt(l.debit)>0n?'D '+brl(l.debit):'C '+brl(l.credit)}))},cells:[date(e.date),e.number,e.description,title(e.source),brl(e.debit),brl(e.credit),title(e.status)],
  open:e.status==='approved'?{key:'accountingPost',target:e.id}:e.status==='posted'?{key:'accountingReverse',target:e.id}:{key:'accountingApprove',target:e.id}});
export function totals(rows:Tax[]){
  const byCode=new Map<string,bigint>();
  rows.forEach((r,i)=>{
    const key=r.code??'#'+i;
    byCode.set(key,(byCode.get(key)??0n)+BigInt(r.tax)-BigInt(r.credits));
  });
  return [...byCode.values()].reduce((a,n)=>({payable:a.payable+(n>0n?n:0n),credit:a.credit+(n<0n?-n:0n)}),{payable:0n,credit:0n});
}

// Independent comparisons across the detailed reports and portfolio aggregates.
// Missing data must not be silently converted to a zero or a successful comparison.
function checks(dept:Department,data:Records,taxes:Tax[],id:string|undefined):Row[]{
  const rows:Row[]=[];
  const portfolio=data.portfolio?.find(r=>r.id===id);
  const compare=(name:string,source:string,first:bigint|Cents|undefined,second:bigint|Cents|undefined)=>{
    const delta=first==null||second==null?null:BigInt(first)-BigInt(second);
    rows.push({cells:[name,source,brl(first),brl(second),brl(delta),delta==null?'Sem base':delta===0n?'Confere':'Divergência']});
  };
  if(dept==='payroll'){
    const runs=data.runs??[];
    const items=runs.flatMap(r=>r.items);
    const monthly=runs.filter(r=>r.type==='MONTHLY');
    if(runs.length){
      compare('Proventos','Folhas × matrículas',sum(runs,r=>r.gross),items.length?sum(items,r=>r.gross):null);
      compare('Descontos','Folhas × matrículas',sum(runs,r=>r.deductions),items.length?sum(items,r=>r.deductions):null);
      compare('Líquido de todas as folhas','Folhas × matrículas',sum(runs,r=>r.net),items.length?sum(items,r=>r.net):null);
    }
    compare('Líquido mensal','Mensal × carteira',monthly.length?sum(monthly,r=>r.net):null,portfolio?.net);
    for(const [key,label] of [['inss','INSS retido'],['irrf','IRRF'],['fgts','FGTS']] as const)
      compare(label,'Matrículas × carteira',payrollTax(items,key),portfolio?.[key]);
  }else if(dept==='fiscal'){
    const docs=data.documents?.filter(d=>d.eligible);
    const saved=taxes.filter(t=>t.status!=='preview');
    const total=totals(saved);
    compare('Documentos válidos','Documentos × carteira',docs?.length?sum(docs,d=>d.gross):null,portfolio?.gross);
    compare('Saldo devedor','Apurações × carteira',saved.length?total.payable:null,portfolio?.payable);
    compare('Saldo credor','Apurações × carteira',saved.length?total.credit:null,portfolio?.credits);
  }else{
    const accounts=data.accounting?.accounts;
    const posted=data.accounting?.entries.filter(e=>e.status==='posted');
    for(const [key,label] of [['debit','Débitos'],['credit','Créditos']] as const){
      const amount=accounts?.length?sum(accounts,a=>a[key]):null;
      compare(label,'Contas × diário postado',amount,posted?.length?sum(posted,e=>e[key]):null);
      compare(label,'Contas × razão',amount,data.ledger?.length?sum(data.ledger,l=>l[key]):null);
      compare(label,'Contas × carteira',amount,portfolio?.posted?portfolio[key]:null);
    }
    if(accounts?.length)compare('Partidas dobradas','Débitos × créditos',sum(accounts,a=>a.debit),sum(accounts,a=>a.credit));
  }
  return rows;
}
export function reports(dept:Department,data:Records,taxes:Tax[],id=data.company?.id):Report[]{
  const out:Report[]=[];
  function add(id:string,label:string,sections:string,columns:string,rows:Row[],note?:string){
    out.push({id,label,sections:sections.split(' '),columns:columns.split('|'),rows,note});
  }
  if(dept==='payroll'){
    const staff=data.staff??[],runs=data.runs??[];
    const staffRow=(e:Staff):Row=>({cells:[e.employer,e.code,title(e.category),date(e.admission),date(e.termination),brl(e.salary)],open:{key:'payrollEvents',target:e.id,label:'Ver eventos'}});
    const employeeCols='Empregador|Matrícula|Categoria|Admissão|Desligamento|Salário cadastrado';
    add('staff','Funcionários','staff',employeeCols,staff.filter(e=>e.category!=='PRO_LABORE').map(staffRow),'Vínculos que passaram pelo mês. O salário exibido é o do cadastro atual.');
    add('hires','Admissões','staff',employeeCols,staff.filter(e=>e.category!=='PRO_LABORE'&&e.admission.startsWith(data.competence)).map(staffRow));
    add('departures','Desligamentos','exit',employeeCols,staff.filter(e=>e.termination?.startsWith(data.competence)).map(staffRow));
    add('owners','Sócios','partners',employeeCols,staff.filter(e=>e.category==='PRO_LABORE').map(staffRow));
    add('employers','Empregadores','staff','Código|Situação',(data.employers??[]).map(e=>({cells:[e.code,title(e.status)],open:{key:'payrollEmployee',target:e.id,label:'Admitir'}})));
    const runRow=(r:Run):Row=>({cells:[runName(r),r.employer,r.items.length,brl(r.gross),brl(r.deductions),brl(r.net),brl(r.charges),title(r.status)],detail:{label:'Pessoas na folha',items:r.items.map(slipItem)},open:{key:'payrollDetails',label:'Detalhar',target:r.id}});
    const cols='Folha|Empregador|Pessoas|Proventos|Descontos|Líquido|Encargos|Situação';
    add('runs','Folhas processadas','close overview',cols,runs.map(runRow));
    for(const [id,label,kind] of [['monthly','Folha mensal','MONTHLY'],['comp','Complementar','COMPLEMENTARY'],['vacations','Férias','VACATION'],['thirteenth','13º salário','THIRTEENTH'],['exit','Rescisões','TERMINATION'],['partners','Pró-labore','PRO_LABORE']] as const)
      add(id,label,id==='comp'?'monthly':id,cols,runs.filter(r=>r.type===kind).map(runRow));
    add('slips','Por funcionário','monthly taxes','Matrícula|Folha|Empregador|Proventos|Descontos|INSS|IRRF|FGTS|Líquido|Situação',runs.flatMap(r=>r.items.map(i=>({cells:[i.code,runName(r),r.employer,brl(i.gross),brl(i.deductions),brl(i.inss),brl(i.irrf),brl(i.fgts),brl(i.net),title(r.status)],
      detail:{label:'Demonstrativo',items:i.lines?.length?[slipItem(i)]:[]}}))));
    add('taxes','Retenções e encargos da folha','taxes','Folha|Empregador|INSS retido|IRRF|FGTS|Encargos totais|Situação',runs.map(r=>({cells:[runName(r),r.employer,brl(payrollTax(r.items,'inss')),brl(payrollTax(r.items,'irrf')),brl(payrollTax(r.items,'fgts')),brl(r.charges),title(r.status)]})),'O FGTS compõe os encargos. Valores em revisão aparecem identificados.');
    add('advances','Adiantamentos descontados','advance','Empregador|Matrícula|Valor descontado|Situação',runs.filter(r=>r.type==='MONTHLY').flatMap(r=>r.items.filter(i=>BigInt(i.advance??0)>0n).map(i=>({cells:[r.employer,i.code,brl(i.advance),title(r.status)]}))));
    add('leaves','Afastamentos','vacations','Empregador|Matrícula|Tipo|Início|Fim|Dias|Situação',(data.leaves??[]).map(l=>({cells:[l.employer,l.code,title(l.type),date(l.start),date(l.finish),l.days,title(l.status)],open:['requested','pending','requires_review'].includes(l.status)?{key:'payrollLeaveReview',target:l.id}:undefined})));
    add('time','Apontamentos','time','Empregador|Matrícula|Data|Rubrica|Quantidade|Situação',(data.time??[]).map(t=>({cells:[t.employer,t.code,date(t.date),t.rubric,(Number(t.quantity)/1000).toLocaleString('pt-BR'),title(t.status)],open:!['approved','rejected'].includes(t.status)?{key:'payrollTimeReview',target:t.id}:undefined})));
    add('agreements','Convenções do período','unions','Sindicato|Acordo|Empregador|Categoria|Início|Fim|Situação',(data.agreements??[]).map(a=>({cells:[a.union,a.code,a.employer,a.category,date(a.start),date(a.finish),title(a.status)],open:a.status==='approved'?{key:'collectiveAgreementActivate',target:a.id}:a.status==='draft'?{key:'collectiveAgreementApprove',target:a.id}:undefined})));
    add('extras','Adicionais e progressões','unions','Acordo|Categoria|Rubrica|Carência|Periodicidade|Percentual',(data.agreements??[]).flatMap(a=>[...(a.progressions??[]),...(a.extras??[])].map(x=>({cells:[a.code,a.category,x.code,(x.minimumServiceMonths??0)+' meses',x.repeatEveryMonths?x.repeatEveryMonths+' meses':'Única',(x.adjustmentBps??x.rateBps)!=null?((x.adjustmentBps??x.rateBps)!/100).toLocaleString('pt-BR')+'%':'—']}))));
  }
  if(dept==='payroll')out.push(...personnelBooks(data));
  if(dept==='accounting'){
    const a=data.accounting,entries=a?.entries??[];
    const cols='Data|Número|Histórico|Origem|Débito|Crédito|Situação',toRow=entryRow(data.ledger);
    add('journal','Diário','journal overview',cols,entries.map(toRow));
    add('pending','Aguardando postagem','close',cols,entries.filter(e=>['draft','validated','approved','requires_review'].includes(e.status)).map(toRow));
    add('integrations','Lançamentos integrados','integrations',cols,entries.filter(e=>e.source&&e.source!=='MANUAL').map(toRow));
    const names={BALANCE_SHEET:'Balanço patrimonial',INCOME_STATEMENT:'DRE',CASH_FLOW:'Fluxo de caixa'};
    const totals={BALANCE_SHEET:'Diferença entre os lados',INCOME_STATEMENT:'Resultado',CASH_FLOW:'Variação de caixa'};
    for(const st of data.statements??[]){
      if(st.stale||st.status==='requires_review')continue;
      const start=st.start==='INCEPTION'?'Início dos registros':st.start??'Início não informado';
      add('statement-'+st.type,names[st.type],'statements','Linha|Valor',
        [...st.lines.map(row=>({cells:[row.label,brl(row.amountCents)]})),{cells:[totals[st.type],brl(st.total)]}],
        'Última versão aprovada · '+start+' até '+data.competence+'. Valores conforme os sinais do mapeamento.'+(st.warnings??[]).map(w=>' '+w).join(''));
    }
    add('balance','Movimento por conta','balance statements accounts close','Conta|Descrição|Débitos|Créditos|Débitos − créditos',(a?.accounts??[]).map(r=>({cells:[r.code,r.name,brl(r.debit),brl(r.credit),brl(BigInt(r.debit)-BigInt(r.credit))]})),'Movimento postado no mês, sem saldo de abertura.');
    add('ledger','Razão','balance reconcile','Conta|Data|Lançamento|Histórico|Débito|Crédito',(data.ledger??[]).map(r=>({cells:[r.code,date(r.date),r.number,r.description,brl(r.debit),brl(r.credit)]})));
    add('chart','Plano de contas','accounts','Código|Conta|Tipo|Natureza|Situação',(data.chart??[]).map(a=>({cells:[a.accountCode,a.accountName,title(a.accountType),title(a.normalSide),a.active?'Ativa':'Inativa']})),'Plano compartilhado pelo escritório.');
    add('assets','Bens e depreciação','assets','Código|Descrição|Aquisição|Custo|Depreciação no mês|Situação',(data.assets??[]).map(a=>({cells:[a.code,a.description,date(a.date),brl(a.cost),brl(a.depreciation),title(a.runStatus??a.status)],open:a.runId?{key:a.runStatus==='approved'?'accountingDepreciationPost':'accountingDepreciationApprove',target:a.runId}:{key:'accountingDepreciate',target:a.id}})));
  }
  if(dept==='fiscal'){
    out.push(...fiscalBooks(data,taxes));
    add('lots','Lotes','docs','Identificador|Documentos|Situação',(data.lots??[]).map(l=>({cells:[l.id,l.count,title(l.status)],detail:{label:'Documentos do lote',items:(data.documents??[]).filter(d=>d.batch===l.id).map(d=>({
      title:d.type+' '+(d.number||d.key),amount:brl(d.gross),facts:filled([['Emissão',date(d.date)],['Situação',d.cancelled?'Cancelado':title(d.status)],['Emitente',d.issuer||'—'],['Destinatário',d.recipient||'—'],['Chave',d.key]])}))}})));
    const history=taxes.some(t=>t.rbt12!=null);
    add('assess','Apurações e prévias','assess taxes close','Tributo|Lote|Base|'+(history?'RBT12|':'')+'Débitos|Créditos|Saldo|Situação',taxes.map(t=>({cells:[t.code??'Sem código',t.batch?.slice(0,8)??'—',brl(t.base),...(history?[brl(t.rbt12)]:[]),brl(t.tax),brl(t.credits),brl(BigInt(t.tax)-BigInt(t.credits)),title(t.status)],open:t.status==='requires_review'&&t.id?{key:'fiscalApprove',target:t.id}:undefined})));
    add('obligations','Agenda de obrigações','obligations close overview','Obrigação|Jurisdição|Vencimento|Situação',(data.obligations??[]).map(o=>({cells:[o.obligationCode,title(o.jurisdictionType),date(o.dueDate),title(o.status)],open:!['transmitted','cancelled'].includes(o.status)?{key:'fiscalObligationTransition',target:o.id}:undefined})));
  }
  add('checks','Conferência da competência','close','Indicador|Origem dos valores|Valor 1|Valor 2|Diferença|Verificação',
    checks(dept,data,taxes,id),'Conferência interna da empresa e competência selecionadas. “Sem base” indica valores indisponíveis para comparar. A conferência externa exige os arquivos de referência.');
  add('rules','Pacotes de regras','rules','Código|Nome|Versão|Situação',(data.rules??[]).map(r=>({cells:[r.code,r.name,r.activeVersion??'—',title(r.versionStatus??r.status)],open:{key:'rulesVersion',target:r.id,label:'Nova versão'}})),'Pacotes do departamento no escritório.');
  const portfolio=portfolioRows(dept,data);
  add('portfolio','Carteira de empresas','portfolio',portfolio.columns,portfolio.rows,{
    payroll:'O líquido mensal inclui apenas folhas mensais. INSS, IRRF e FGTS abrangem todos os processamentos da competência, inclusive em revisão. Um traço indica valor indisponível.',
    fiscal:'Empresas ativas. Os saldos incluem apurações em revisão. As prévias ficam fora dos valores registrados.',
    accounting:'Empresas ativas. Os débitos e créditos consideram os lançamentos postados. Os demais constam nas pendências.'
  }[dept]);
  return out;
}
export function portfolioRows(dept:Department,data:Records){
  const lookup=new Map(data.portfolio?.map(row=>[row.id,row]));
  const records=data.companies.map(c=>({c,r:lookup.get(c.id)}));
  const columns={payroll:'Empresa|CNPJ|Vínculos no fim do mês|Folhas|Líquido mensal|INSS retido|IRRF|FGTS|Em revisão',accounting:'Empresa|CNPJ|Postados|Débitos|Créditos|Pendentes',fiscal:'Empresa|CNPJ|Docs. em lotes válidos|Valor validado|Saldo devedor|Saldo credor|Em revisão'}[dept];
  const rows=records.map(({c,r})=>({companyId:c.id,cells:[c.name,c.cnpj,...(dept==='payroll'?[r?.staff??0,r?.runs??0,brl(r?.net),brl(r?.inss),brl(r?.irrf),brl(r?.fgts)]:dept==='accounting'?[r?.posted??0,brl(r?.debit),brl(r?.credit)]:[r?.documents??0,brl(r?.gross),brl(r?.payable),brl(r?.credits)]),r?.pending??0]}));
  const count=(key:'staff'|'runs'|'posted'|'pending'|'documents')=>records.reduce((n,{r})=>n+(r?.[key]??0),0);
  const amount=(key:'net'|'debit'|'credit'|'gross'|'payable'|'credits')=>brl(records.some(({r})=>r?.[key]!=null)?sum(records,x=>x.r?.[key]):null);
  const taxes=(key:'inss'|'irrf'|'fgts')=>{
    const calculated=records.filter(({r})=>r?.runs);
    return brl(!calculated.length||calculated.some(({r})=>r?.[key]==null)?null:sum(calculated,x=>x.r?.[key]));
  };
  const total=['Total',records.length,...(dept==='payroll'?[count('staff'),count('runs'),amount('net'),taxes('inss'),taxes('irrf'),taxes('fgts')]:dept==='accounting'?[count('posted'),amount('debit'),amount('credit')]:[count('documents'),amount('gross'),amount('payable'),amount('credits')]),count('pending')];
  return {columns,rows:[...rows,{companyId:'',cells:total}],total};
}

function download(report:Report,rows:Row[],heading:string,month:string){
  const escape=(v:Cell)=>'"'+String(v).replace(/^[\s]*[=+@-]/,"'$&").replaceAll('"','""')+'"';
  const csv=[[heading,report.label,month],report.columns,...rows.map(row=>row.cells)].map(row=>row.map(escape).join(';')).join('\r\n');
  const url=URL.createObjectURL(new Blob(['\ufeff',csv],{type:'text/csv;charset=utf-8'}));
  const a=document.createElement('a');a.href=url;a.download='ORBE-'+report.id+'-'+month+'.csv';a.click();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
}
export function ReportTable({tables,month,heading,open,select,unavailable=[]}:{tables:Report[];month:string;heading:string;open?:(intent:Intent)=>void;select:(id:string)=>void;unavailable?:string[]}){
  const [tab,setTab]=useState('');
  const [filters,setFilters]=useState<Record<string,string>>({});
  const [start,setStart]=useState(''),[end,setEnd]=useState('');
  const [opened,view]=useState<{at:number;key:string}|null>(null),[wide,setWide]=useState(false);
  function clear(){view(null);setStart('');setEnd('');setFilters({});setQuery('');setPage(0);}
  function choose(id:string){setTab(id);clear();}
  const [query,setQuery]=useState('');
  const [page,setPage]=useState(0);
  const report=tables.find(t=>t.id===tab)??tables[0];
  if(!report)return null;
  const fields=Object.keys(report.rows[0]?.filters??{});
  const dated=report.rows.some(r=>!!r.issued);
  const filteredRows=report.rows.filter(r=>(!dated||((!start||(r.issued??'')>=start)&&(!end||(r.issued??'')<=end)))
    &&Object.entries(filters).every(([key,v])=>!v||r.filters?.[key]===v)
    &&matchesSearch([...r.cells,r.keywords,...Object.values(r.filters??{}),...(r.links??[]).map(l=>l.title)].join(' '),query));
  const filtered=report.group?report.group(filteredRows):filteredRows;
  const receipts=filtered.flatMap(r=>r.receipt?[r.receipt]:[]);
  const references=report.rows.some(r=>r.links?.length);
  const criteria=Object.entries(filters).filter(([,v])=>v).map(([key,v])=>key+' · '+v);
  if(dated&&start)criteria.push('Emissão de '+date(start));
  if(dated&&end)criteria.push('Até '+date(end));
  if(query)criteria.push('Busca · '+query);
  const from=Math.min(page,Math.max(0,Math.ceil(filtered.length/12)-1))*12;
  const missing=unavailable.includes(report.id)||(report.id==='accessory'&&unavailable.includes('obligations'))||(report.id==='extras'&&unavailable.includes('agreements'));
  const brief=briefColumns(report.id,report.columns);
  const hides=brief.length<report.columns.length;
  const popup=hides||references||filtered.some(r=>r.detail?.items.length);
  const money=report.columns.map((_,j)=>filtered.some(r=>/R\$/.test(String(r.cells[j])))&&filtered.every(r=>/^(− )?R\$ |^—$/.test(String(r.cells[j]))));
  const nameOf=(row:Row)=>{
    const known=report.columns.findIndex(c=>['Documento','Empresa','Folha','Conta','Produto','Obrigação','Tributo'].includes(c));
    return known>=0?String(row.cells[known]):brief.slice(0,2).map(j=>row.cells[j]).join(' · ');
  };
  const keyOf=(row?:Row)=>JSON.stringify(row?.cells);
  const show=(i:number)=>{const row=filtered[i];if(row){view({at:i,key:keyOf(row)});setPage(Math.floor(i/12));}};
  const at=!opened?-1:keyOf(filtered[opened.at])===opened.key?opened.at:filtered.findIndex(r=>keyOf(r)===opened.key);
  const live=popup?filtered[at]:undefined;
  const chips=['Situação','Conferência','Verificação'],stateAt=report.columns.findIndex(c=>chips.includes(c));
  const facts=live?report.columns.flatMap((label,j)=>j===stateAt?[]:[{label,value:String(live.cells[j])}]):[];
  const optionsOf=(field:string)=>[...new Set(report.rows.map(r=>r.filters?.[field]).filter((v):v is string=>!!v))].sort((a,b)=>a.localeCompare(b,'pt-BR',{numeric:true}));
  const usable=fields.filter(field=>filters[field]||optionsOf(field).length>1);
  const tucked=usable.length+(dated?2:0)>3;
  const hiddenFilters=Object.entries(filters).filter(([key,v])=>v&&key!=='Situação').length+(dated&&start?1:0)+(dated&&end?1:0);
  const facet=(field:string)=><label key={field} className="list-facet"><span>{field}</span>
    <select value={filters[field]??''} onChange={e=>{view(null);setPage(0);setFilters({...filters,[field]:e.target.value});}}>
      <option value="">Tudo</option>{optionsOf(field).map(v=><option key={v} value={v}>{v}</option>)}
    </select></label>;
  const dates=dated&&<>
    <label className="list-facet">Emissão de<input type="date" value={start} max={end||undefined} onChange={e=>{view(null);setStart(e.target.value);setPage(0);}}/></label>
    <label className="list-facet">Emissão até<input type="date" value={end} min={start||undefined} onChange={e=>{view(null);setEnd(e.target.value);setPage(0);}}/></label>
    {start&&end&&start>end&&<span role="alert">A data final deve ser igual ou posterior à inicial.</span>}
  </>;
  return <section className={s.report} data-receipts={receipts.length>0}>
    {tables.length>6&&<label className={s.catalog}>Escolher relatório
      <select value={report.id} onChange={e=>choose(e.target.value)}>
        {tables.map(t=><option key={t.id} value={t.id}>{t.label}</option>)}
      </select></label>}
    {tables.length>1&&tables.length<=6&&<nav className={s.subtabs} aria-label="Relatórios disponíveis">{tables.map(t=><button key={t.id} aria-pressed={report===t} onClick={()=>choose(t.id)}>{t.label}</button>)}</nav>}
    <div className={s.reportHeading}><div><h3>{report.label}</h3><small>{heading} · {month.slice(5)}/{month.slice(0,4)}</small></div>
      <div><button disabled={!filtered.length} onClick={()=>download(report,filtered,heading,month)}>Exportar CSV</button>
      <button disabled={!filtered.length} onClick={()=>window.print()}>{receipts.length?'Imprimir lote ('+receipts.length+')':'Imprimir / PDF'}</button></div></div>
    {report.note&&<p>{report.note}</p>}
    {!!criteria.length&&<small className={s.criteria}>{criteria.join(' • ')}</small>}
    {missing?<p role="status">Dados indisponíveis. Verifique a permissão para esta consulta e atualize o painel.</p>:<>
    {report.rows.length>0&&<div className="list-tools">
      <SearchField label="Filtrar relatório" query={query} change={value=>{setQuery(value);setPage(0);view(null);}}/>
      {(tucked?usable.filter(field=>field==='Situação'):usable).map(facet)}
      {!tucked&&dates}
      {hides&&<button type="button" aria-pressed={wide} onClick={()=>setWide(!wide)}>{wide?'Lista resumida':'Todas as colunas'}</button>}
      {!!criteria.length&&<button className="list-reset" type="button" onClick={clear}>Limpar filtros</button>}
      {tucked&&<details className={s.moreFilters}><summary>Mais filtros{!!hiddenFilters&&' ('+hiddenFilters+' em uso)'}</summary>
        <div>{dates}{usable.filter(field=>field!=='Situação').map(facet)}</div></details>}
    </div>}
    {!!filtered.length&&<div className={s.gridScroll} tabIndex={0}><table aria-label={report.label}><thead><tr>
      {report.columns.map((c,j)=><th key={c} data-money={money[j]||undefined} className={wide||brief.includes(j)?undefined:s.extra}>{c}</th>)}
      {references&&<th className={s.extra}>Fontes</th>}
      {(popup||filtered.some(row=>(open&&row.open)||row.companyId))&&<th className={s.hidePrint}>{popup?'Detalhes':'Ação'}</th>}</tr></thead>
      <tbody>{filtered.map((row,i)=><tr key={i} className={i<from||i>=from+12?s.offPage:undefined} data-open={popup||undefined} onClick={popup?rowClick(()=>show(i)):undefined}>
        {row.cells.map((cell,j)=><td key={j} data-money={money[j]||undefined} className={wide||brief.includes(j)?undefined:s.extra}>
          {chips.includes(report.columns[j]!)&&cell!=='—'&&cell!==''?<Status text={String(cell)}/>:cell}</td>)}
        {references&&<td className={s.extra}><div className={s.citations}>{row.links?.map(link=>
          <a key={link.url} href={link.url} target="_blank" rel="noreferrer" title={link.checkedAt?'Fonte do pacote · '+link.checkedAt:'Referência geral'}>{link.title}</a>)}</div></td>}
        {popup?<td className={s.hidePrint+' '+s.rowActions}>
          {row.companyId&&<button type="button" onClick={()=>select(row.companyId!)}>Abrir empresa</button>}
          <button type="button" aria-haspopup="dialog" aria-label={'Abrir detalhes de '+nameOf(row)} onClick={()=>show(i)}>{row.companyId!==undefined?'Detalhes':'Abrir'} <span aria-hidden="true">›</span></button></td>
          :(open&&row.open||row.companyId)&&<td className={s.hidePrint}>
            {open&&row.open&&<button type="button" onClick={()=>open(row.open!)}>{labelOf(row.open)}</button>}
            {row.companyId&&<button type="button" onClick={()=>select(row.companyId!)}>Abrir empresa</button>}</td>}
      </tr>)}</tbody></table></div>}
    {live&&<DetailDialog title={nameOf(live)} subtitle={report.label+' · '+month.slice(5)+'/'+month.slice(0,4)} status={stateAt<0||live.cells[stateAt]==='—'?undefined:String(live.cells[stateAt])}
      close={()=>view(null)} step={{position:at,count:filtered.length,move:delta=>show(at+delta)}}
      actions={live.companyId?<button type="button" onClick={()=>select(live.companyId!)}>Abrir empresa</button>:
        open&&live.open?<>{[live.open,...live.more??[]].map(intent=><button key={labelOf(intent)} type="button" onClick={()=>open(intent)}>{labelOf(intent)}</button>)}</>:undefined}>
      <Facts items={facts.filter(f=>f.value!=='—'&&f.value!=='').map(f=>({...f,copy:f.label==='Chave'?f.value:undefined}))}/>
      {facts.some(f=>f.value==='—')&&<p className={s.absent}>Sem informação: {facts.filter(f=>f.value==='—').map(f=>f.label).join(', ')}.</p>}
      {live.detail&&<ItemList key={at} {...live.detail}/>}
      <SourceLinks links={live.links}/>
    </DetailDialog>}
    {!filtered.length?<p>{criteria.length?'Nenhum registro corresponde aos filtros.':'Sem registros para esta seleção.'}</p>:
      <div className={s.pagination}><span>{from+1} a {Math.min(from+12,filtered.length)} de {filtered.length}</span>
      {filtered.length>12&&<><button disabled={!page} onClick={()=>setPage(page-1)}>Anterior</button><button disabled={from+12>=filtered.length} onClick={()=>setPage(page+1)}>Próxima</button></>}</div>}
      {!!receipts.length&&<div className={s.receipts}>{receipts.map(receipt=><article key={receipt.id}>
        <h2>{receipt.heading}</h2><p>{heading} · {month.slice(5)}/{month.slice(0,4)}</p>
        <dl>{receipt.lines.map(([label,amount],index)=><div key={index}><dt>{label}</dt><dd>{amount}</dd></div>)}</dl>
        <p>Data do recebimento ____ / ____ / ________</p>
        <p>Nome e assinatura ________________________________________________</p>
        <small>Referência da folha · {receipt.id}</small>
      </article>)}</div>}
    </>}
  </section>;
}
