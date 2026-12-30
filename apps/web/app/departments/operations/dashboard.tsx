'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { changeQuery } from '@/components/workspace';
import { Icon } from '@/components/icon';
import { areas, modules } from '@/lib/navigation';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useAuth } from '../../../components/auth-provider';
import { OfficeDefaults, type Office } from '../../../components/office-defaults';
import { apiRequest } from '../../../lib/api';
import { navigation, labelOf, type Intent, type Department } from './routines';
import { brl, sum, totals, title, payrollTax, portfolioRows, reports, ReportTable, type Run, type Tax, type Records } from './reports';
import { Advance, ExamplePay, ExampleFinance, cents } from './pay-tools';
import {SiegQueue} from './sieg-queue';
import { CatalogPanel } from './catalog';
import { PeriodWorkflow } from './period-workflow';
import { Advances, type AdvancePaid } from './advances';
import {revenueWindow, type ActionKey } from '../../../lib/department-actions';
import s from './dashboard.module.css';

function LeaveCalendar({data,month}:{data:Records;month:string}){
  if(!data.leaves||!data.staff||data.unavailable?.includes('leaves'))return null;
  const last=new Date(Date.UTC(Number(month.slice(0,4)),Number(month.slice(5)),0)).getUTCDate();
  const reason:Record<string,string>={VACATION:'Férias',UNPAID:'Licença sem remuneração',SICK_LEAVE:'Doença',MATERNITY:'Maternidade',PATERNITY:'Paternidade',OTHER:'Outro afastamento'};
  const staff=data.staff.filter(person=>person.category!=='PRO_LABORE');
  if(!staff.length)return null;
  return <section className={s.box}><h3>Dias por vínculo</h3>
    {staff.map(person=>{
      const periods=data.leaves!.filter(l=>l.employer===person.employer&&l.code===person.code&&['requested','approved'].includes(l.status));
      const segments:{first:number;last:number;label:string}[]=[];
      let paid=0,unpaid=0,review=0,vacation=0;
      const slip=data.runs?.find(r=>r.type==='MONTHLY'&&r.status!=='cancelled'&&r.items?.some(i=>i.employeeId===person.id))?.items.find(i=>i.employeeId===person.id);
      for(let d=1;d<=last;d++){
        const day=month+'-'+String(d).padStart(2,'0');
        if(day<person.admission||(person.termination&&day>person.termination))continue;
        const l=periods.find(p=>p.start<=day&&p.finish>=day);
        const applied=slip?.absencePeriods?.find(p=>p.id===l?.id)?.treatment;
        let label=l?(reason[l.type]??l.type):'Remuneração mensal';
        if(l?.status==='requested'){review++;label+=' · aguarda revisão';}
        else if(l?.type==='VACATION')vacation++;
        else if(l?.type==='UNPAID'||applied==='UNPAID')unpaid++;
        else if(!l||applied==='PAID')paid++;
        else {review++;label+=' · conferir regra';}
        const previous=segments.at(-1);
        if(previous?.label===label)previous.last=d;
        else segments.push({first:d,last:d,label});
      }
      return <details key={person.id}><summary>{person.employer} · {person.code} — {paid} na mensal · {vacation} de férias · {unpaid} sem remuneração · {review} a conferir</summary>
        <ul>{segments.map(p=><li key={p.first}>{p.first}{p.last!==p.first?' a '+p.last:''} · {p.label}</li>)}</ul>
        {slip?.lines?.map((line,i)=><p key={i}>{line.description} · {brl(line.amountCents)}</p>)}
      </details>;
    })}
  </section>;
}

function ReviewPanel({data,section,open,go}:{data:Records;section:string;open:(intent:Intent)=>void;go:(section:string)=>void}){
  const state=data.accounting;
  if(!state||!['close','statements','reconcile','integrations'].includes(section))return null;
  const names={BALANCE_SHEET:'Balanço patrimonial',INCOME_STATEMENT:'DRE',CASH_FLOW:'Fluxo de caixa'};
  const close=section==='close';
  const sources=data.postingSources??[];
  return <section className={s.box}>
    {close&&<><h3>{state.closed?'Competência fechada':'Conferência para fechamento'}</h3>
      {state.sources?.fiscal&&<p><Link href={'/departments/operations?module=fiscal&routine=close&competence='+data.competence}>Conferir e fechar o Fiscal</Link></p>}
      {state.sources?.payroll&&<p><Link href={'/departments/operations?module=payroll&routine=close&competence='+data.competence}>Conferir e fechar a folha</Link></p>}
      {state.pending>0&&<div className={s.command}><button onClick={()=>go('journal')}>Revisar lançamentos ({state.pending})</button></div>}
    </>}
    {(close||section==='integrations')&&!state.closed&&sources.length>0&&<>
      <h3>Origens sem lançamento</h3>
      <div className={s.command}>{sources.map(src=><button key={src.id} onClick={()=>open({
        key:src.kind==='PAYROLL_RUN'?'accountingPayrollPost':src.kind==='ADVANCE_CREDIT'?'accountingAdvancePost':'accountingFiscalPost',target:src.id})}>
        Integrar {src.label} · {brl(src.amount)}</button>)}</div>
    </>}
    {(close||section==='statements')&&data.statements?.map(st=>
      <div key={st.id??st.type} className={s.reviewRow}>
        <span><strong>{names[st.type]}</strong> · {brl(st.total)} · {st.stale?'Desatualizada':title(st.status??'approved')}
          {st.stale&&<> · Diferença {brl(st.difference)}</>}{!st.stale&&st.warnings?.map(w=><span role="note" key={w}> · {w}</span>)}</span>
        {!state.closed&&st.stale&&<button onClick={()=>open({key:'accountingStatement',statement:st.type,revisionId:st.id})}>Gerar nova versão</button>}
        {!state.closed&&!st.stale&&st.status==='requires_review'&&<button onClick={()=>open({key:'accountingExecutionApprove',target:st.id})}>Revisar {names[st.type]}</button>}
      </div>)}
    {(close||section==='reconcile')&&data.reconciliations?.filter(r=>!close||r.status!=='superseded').map(r=>
      <div key={r.id} className={s.reviewRow}>
        <span><strong>Conciliação · {r.account??'Sem conta'}</strong> · {r.id.slice(0,8)} · {r.status==='superseded'?'Substituída':r.stale?'Desatualizada':r.outcome==='RECONCILED'?title(r.status):'Divergência'}
        {' · Diferença '+brl(r.difference)}{r.previous&&' · Substitui '+r.previous.slice(0,8)+' · '+r.reason}</span>
        {!state.closed&&r.status!=='superseded'&&<button onClick={()=>open({key:'accountingReconcile',revisionId:r.id})}>Substituir</button>}
        {!state.closed&&r.status==='requires_review'&&r.outcome==='RECONCILED'&&!r.stale&&<button onClick={()=>open({key:'accountingExecutionApprove',target:r.id})}>Revisar conciliação</button>}
      </div>)}
    {data.unavailable?.some(key=>['reconciliations','postingSources','statements'].includes(key))&&<p role="status">Há dados de revisão indisponíveis. Confira suas permissões.</p>}
  </section>;
}

export const departments={fiscal:modules.fiscal.title,accounting:modules.accounting.title,payroll:modules.payroll.title};
type Fiscal={taxes:Tax[];regime?:string;pack?:string;jurisdictionType?:string;jurisdictionCode?:string;version?:number;notices:string[];closed:boolean;documents:number;gross:string;batches:number;validated:number;needsRevenue?:boolean;needsPayroll?:boolean;needsSublimit?:boolean};
type Balance={code:string;opening:string;debits:string;credits:string;due:string;closing:string;waiting:string[]};
type Data=Records & {fiscal?:Fiscal;defaults?:Office;balances?:Balance[];advances?:AdvancePaid[]};
type History={rbt12Cents?:string;fs12Cents?:string;sublimitStatus?:string};
export type Scope={demo:boolean;intent:Intent;records:Data;tenant:string;office:Office;month:string;key:ActionKey;department:Department;history:History;line?:Tax;cancel:()=>void;next:(id:string)=>void;setBusy:(busy:boolean)=>void};
const endpoint='/tenants/current/department-dashboard/';
const titles:Record<string,string>={preview:'Prévia',approved:'Aprovado',closed:'Fechado',requires_review:'Em revisão',transmitted:'Transmitido',MONTHLY:'Mensal',ADVANCE:'Adiantamento',VACATION:'Férias',THIRTEENTH:'13º salário',PRO_LABORE:'Pró-labore',TERMINATION:'Rescisão',COMPLEMENTARY:'Complementar'};
const monthPattern=/^[1-9]\d{3}-(0[1-9]|1[0-2])$/;
function monthOf(date:Date){return date.getFullYear()+'-'+String(date.getMonth()+1).padStart(2,'0');}
function cnpj(id:string){return id.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/,'$1.$2.$3/$4-$5');}
// Illustrative data is local to the empty portfolio. It cannot start an operation.
function sample(month:string,second:boolean,department:Department,includePortfolio=true):Data{
  const companies=[{id:'demo1',name:'Aurora · Demonstração',cnpj:'Fictício A'},{id:'demo2',name:'Horizonte · Demonstração',cnpj:'Fictício B'}];
  const gross=(10000000+Number(month.slice(5))*250000)/(second?2:1);
  const salary=second?200000:300000;
  const staff=Array.from({length:second?4:7},(_,i)=>({id:'emp'+i,code:'MAT-00'+(i+1),employer:'Exemplo',employerId:'demo',admission:(i===1?month:'2023-01')+'-01',category:i===0?'PRO_LABORE':'ADMINISTRATIVO',termination:i===2?month+'-25':null,status:i===2?'terminated':'active',salary:String(salary)}));
  function run(type:string,indices:number[],base:number,installment?:string):Run{
    const items=indices.map(i=>{
      const exempt=installment==='ADVANCE',partner=type==='PRO_LABORE';
      const inss=exempt?0:base/100*(partner?11:10),irrf=exempt?0:(base-inss)/10,fgts=exempt||partner?0:base/100*8;
      const advance=installment==='FINAL'?base/2:type==='MONTHLY'&&i===1?base/4:0;
      const deductions=inss+irrf+advance;
      return {employeeId:staff[i]!.id,code:staff[i]!.code,gross:String(base),deductions:String(deductions),net:String(base-deductions),inss:String(inss),irrf:String(irrf),fgts:String(fgts),advance:String(advance),installment};
    });
    return {id:type+(installment??''),type,employer:'Exemplo',status:type==='VACATION'?'requires_review':'closed',items,
      gross:String(sum(items,i=>i.gross)),deductions:String(sum(items,i=>i.deductions)),net:String(sum(items,i=>i.net)),charges:String(sum(items,i=>i.fgts))};
  }
  const runs=[run('MONTHLY',second?[1]:[1,4,5,6],salary),run('VACATION',[3],salary),run('TERMINATION',[2],salary),run('THIRTEENTH',[1],salary/2,'ADVANCE'),run('THIRTEENTH',[1],salary,'FINAL'),run('PRO_LABORE',[0],salary)];
  const taxRows=['ICMS','COFINS','PIS'].map((code,i)=>({code,base:String(gross),batch:'Lote 001',status:i===2?'approved':'preview',tax:String(gross/100*[10,5,2][i]!),credits:i===0?'150000':'0'}));
  const accounts=[{code:'1.1',name:'Bancos',debit:String(gross),credit:'0'},{code:'3.1',name:'Receita de vendas',debit:'0',credit:String(gross)},
    {code:'4.1',name:'Despesas com pessoal',debit:String(salary),credit:'0'},{code:'2.1',name:'Salários a pagar',debit:'0',credit:String(salary)}];
  const entries=[gross,salary].map((n,i)=>({id:'entry'+i,number:'LC-00'+(i+1),date:month+'-10',description:i?'Provisão da folha':'Receita de vendas',source:i?'PAYROLL_RUN':'MANUAL',status:'posted',debit:String(n),credit:String(n)}));
  return {companies,company:null,competence:month,...(department==='payroll'&&{staff,runs,employers:[{id:'demo',code:'Exemplo',status:'active'}],
    leaves:[{id:'lv',code:'MAT-004',type:'VACATION',employer:'Exemplo',start:month+'-01',finish:month+'-15',days:15,status:'approved'}],
    agreements:[{id:'ct',employer:'Exemplo',code:'CCT-01',union:'Sindicato de exemplo',category:'ADMINISTRATIVO',start:month+'-01',finish:'',status:'active',progressions:[{code:'Triênio',minimumServiceMonths:36,adjustmentBps:300}]}],
    time:[{id:'t1',employer:'Exemplo',code:'MAT-002',date:month+'-03',rubric:'Hora extra',quantity:'2000',status:'approved'}],
    }),...(department==='fiscal'&&{fiscal:{gross:String(gross),batches:1,validated:1,documents:1,regime:'Simulação',notices:[],closed:false,taxes:taxRows},
    documents:[{id:'nf1',batch:'Lote 001',key:'Exemplo 001',type:'NF-e',eligible:true,date:month+'-10',gross:String(gross),status:'validated'}],
    lots:[{id:'Lote 001',count:1,status:'validated'}],obligations:[{id:'ob1',obligationCode:'Declaração de exemplo',jurisdictionType:'FEDERAL',dueDate:month+'-20',status:'in_progress'}],
    }),...(department==='accounting'&&{accounting:{posted:entries.length,pending:0,closed:false,accounts,entries},
    assets:[{id:'asset',code:'B-01',description:'Equipamento',date:'2024-01-01',cost:'1200000',depreciation:'20000',status:'active'}],
    ledger:accounts.map((a,i)=>({...entries[Math.floor(i/2)]!,...a})),
    chart:accounts.map((a,i)=>({accountCode:a.code,accountName:a.name,accountType:['ASSET','REVENUE','EXPENSE','LIABILITY'][i]!,normalSide:i%2?'CREDIT':'DEBIT',active:true})),
    }),portfolio:!includePortfolio?[]:companies.map((c,i)=>{
      if(department==='payroll'){
        const rows=sample(month,!!i,'payroll',false).runs!;
        const slips=rows.flatMap(r=>r.items);
        return {id:c.id,net:rows.find(r=>r.type==='MONTHLY')!.net,staff:i?2:5,runs:rows.length,pending:rows.filter(r=>r.status==='requires_review').length,
          inss:String(payrollTax(slips,'inss')),irrf:String(payrollTax(slips,'irrf')),fgts:String(payrollTax(slips,'fgts'))};
      }
      const total=(10000000+Number(month.slice(5))*250000)/(i?2:1);
      return {id:c.id,posted:2,debit:String(total+(i?200000:300000)),credit:String(total+(i?200000:300000)),documents:1,gross:String(total),payable:String(total/50),credits:'0',pending:0};
    })};
}
function Summary({data,area,section,go}:{data:Data;area:Department;section:string;go:(id:string)=>void}){
  const runs=data.runs??[],items=runs.flatMap(r=>r.items),staff=(data.staff??[]).filter(e=>e.category!=='PRO_LABORE');
  const f=data.fiscal,a=data.accounting;
  const cards:[string,string,string,string][]=[];
  const money=(n:bigint|null)=>brl(n);
  const byKind=(type:string)=>runs.filter(r=>r.type===type);
  const net=(type:string)=>byKind(type).length?money(sum(byKind(type),r=>r.net)):'—';
  const add=(id:string,label:string,value:string,hint:string)=>cards.push([id,label,value,hint]);
  if(section==='portfolio'){
    const {total,columns}=portfolioRows(area,data);
    const labels=columns.split('|');
    labels.slice(2).forEach((label,i)=>add('portfolio',label,String(total[i+2]),data.companies.length+' empresas'));
  }else if(area==='payroll'){
    const monthly=byKind('MONTHLY');
    if(section==='overview'||section==='staff'){
      add('staff','Funcionários',String(staff.filter(e=>!e.termination||e.termination.slice(0,7)>data.competence).length),'Vínculos no fim do mês');
      add('staff','Admissões',String(staff.filter(e=>e.admission.startsWith(data.competence)).length),'Na competência');
      add('exit','Desligamentos',String(staff.filter(e=>e.termination?.startsWith(data.competence)).length),'Na competência');
      add('monthly','Folha mensal',net('MONTHLY'),'Líquido mensal');
      add('vacations','Férias',net('VACATION'),byKind('VACATION').length===1?'1 folha':byKind('VACATION').length+' folhas');
      add('thirteenth','13º salário',net('THIRTEENTH'),'Líquido das parcelas');
      add('advance','Adiantamentos',monthly.length?brl(sum(monthly.flatMap(r=>r.items),i=>i.advance)):'—','Descontados na folha');
      add('exit','Rescisões',net('TERMINATION'),'Líquido das rescisões');
      add('partners','Pró-labore',net('PRO_LABORE'),'Líquido dos sócios');
    }else if(section==='taxes'){
      for(const [key,label] of [['inss','INSS retido'],['irrf','IRRF'],['fgts','FGTS · encargo']] as const)add('taxes',label,brl(payrollTax(items,key)),'Inclui folhas em revisão');
    }else{
      const types:Record<string,string>={monthly:'MONTHLY',vacations:'VACATION',exit:'TERMINATION',partners:'PRO_LABORE',thirteenth:'THIRTEENTH'};
      const type=types[section];
      if(type==='THIRTEENTH'){
        for(const [mode,label] of [['ADVANCE','1ª parcela'],['FINAL','Quitação']] as const){
          const group=byKind(type).flatMap(r=>r.items).filter(i=>(i.installment??'FINAL')===mode);
          add(section,label,group.length?brl(sum(group,i=>i.net)):'—',group.length+' pagamentos');
        }
        add(section,'Líquido total',net(type),'Soma das parcelas');
      }else if(type){
        const group=byKind(type);
        add(section,'Proventos',group.length?brl(sum(group,r=>r.gross)):'—',group.length+' folhas');
        add(section,'Descontos',group.length?brl(sum(group,r=>r.deductions)):'—','Inclui retenções');
        add(section,'Líquido',net(type),title(type));
      }else if(section==='close'){
        for(const status of ['requires_review','approved','closed'])add('close',title(status),String(runs.filter(r=>r.status===status).length),'Folhas');
      }
    }
  }else if(area==='accounting'&&a){
    const debit=sum(a.accounts,r=>r.debit),credit=sum(a.accounts,r=>r.credit);
    add('journal','Lançamentos',String(a.posted),'Postados no mês');
    add('balance','Débitos',brl(debit),'Movimento postado');
    add('balance','Créditos',brl(credit),'Movimento postado');
    add('reconcile','Diferença',brl(debit-credit),'Débitos menos créditos');
    add('assets','Imobilizado',data.assets?String(data.assets.length):'—','Bens cadastrados');
    add('close','Pendências',String(a.pending),a.closed?'Competência fechada':'Aguardando postagem');
  }else if(area==='fiscal'&&f){
    const preview=f.taxes.filter(t=>t.status==='preview'),saved=f.taxes.filter(t=>t.status!=='preview');
    add('docs','Documentos',brl(f.gross),f.documents+' em lotes válidos');
    add('taxes','Prévia líquida',preview.length?brl(totals(preview).payable):'—','Ainda sem apuração');
    add('assess','Impostos registrados',saved.length?brl(totals(saved).payable):'—','Saldo devedor por tributo');
    add('taxes','Saldo credor',saved.length?brl(totals(saved).credit):'—','Apurações registradas');
    add('obligations','Obrigações',data.obligations?String(data.obligations.filter(o=>!['transmitted','cancelled'].includes(o.status)).length):'—','Em aberto');
    add('close','Em revisão',String(saved.filter(t=>t.status==='requires_review').length),f.closed?'Competência fechada':'Apurações');
  }
  return cards.length?<div className={s.metrics}>{cards.map(([id,label,value,hint])=>
    <button key={label} onClick={()=>go(id)}><span>{label}</span><strong>{value}</strong><small>{hint}</small></button>)}</div>:null;
}

function PayTaxes({runs,go}:{runs:Run[];go:(id:string)=>void}){
  const items=runs.flatMap(r=>r.items);
  return <section className={s.taxStrip}><div><h3>Impostos e encargos</h3><small>Inclui folhas em revisão</small></div>
    {([['inss','INSS retido'],['irrf','IRRF'],['fgts','FGTS · encargo']] as const).map(([key,label])=>
      <button key={key} onClick={()=>go('taxes')}><span>{label}</span><b>{brl(payrollTax(items,key))}</b></button>)}</section>;
}

function Taxes({data,balances=[],open,children}:{children?:ReactNode;data:Fiscal;balances?:Balance[];open?:(tax:Tax)=>void}){
  const [filter,setFilter]=useState('all');
  const [index,setIndex]=useState(0);
  const rows=data.taxes.filter(t=>filter==='all'||(filter==='preview')===(t.status==='preview'));
  const current=rows[index]??rows[0];
  const max=rows.reduce((v,r)=>BigInt(r.tax)>v?BigInt(r.tax):v,1n);
  const total=totals(rows);
  return <section className={s.box}>
    <header><div><h2>Apuração por tributo</h2><p>{data.closed?'Competência fiscal encerrada.':'Cálculo automático sobre lotes validados. A prévia não gera lançamentos.'}</p></div>
      <select aria-label="Exibir impostos" value={filter} onChange={e=>{setFilter(e.target.value);setIndex(0);}}>
        <option value="all">Todos os valores</option><option value="preview">Somente prévias</option><option value="saved">Registrados</option>
      </select></header>
    {current?<div className={s.breakdown}>
      <div><div className={s.barTitle}>Débitos por apuração</div>
        <div className={s.rows}>{rows.map((t,i)=><button key={i} aria-pressed={current===t} onClick={()=>setIndex(i)}>
          <span><b>{t.code??'Sem código'}</b> <small>{titles[t.status]??t.status}{t.batch?' · '+t.batch.slice(0,8):''}</small></span><b>{brl(t.tax)}</b>
          <span className={s.track}><i style={{width:Number(BigInt(t.tax)*10000n/max)/100+'%'}}/></span></button>)}</div>
        {filter!=='all'&&<p>Saldo devedor {brl(total.payable)} · Saldo credor {brl(total.credit)}</p>}
      </div>
      <aside><h3>{current.code??'Detalhamento'} <small>{titles[current.status]??current.status}</small></h3>
        <dl>{[['Base de cálculo',brl(current.base)],...(current.rbt12!=null?[['Receita de 12 meses (RBT12)',brl(current.rbt12)]]:[]),['Débitos',brl(current.tax)],['Créditos',brl(current.credits)],[BigInt(current.tax)<BigInt(current.credits)?'Saldo credor':'Valor líquido',brl(BigInt(current.tax)<BigInt(current.credits)?BigInt(current.credits)-BigInt(current.tax):BigInt(current.tax)-BigInt(current.credits))]].map(([label,value])=><div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
        {open&&current.status==='preview'&&<button className={s.primary} onClick={()=>open(current)}>Conferir apuração</button>}
      </aside>
    </div>:<p className={s.empty}>{data.taxes.length?'Nenhum valor neste filtro.':data.closed?'Sem apurações registradas.':!data.validated?'Receba e valide um lote para calcular os impostos.':'Nenhum tributo calculado. Confira os dados abaixo.'}</p>}
    {balances.length>0&&<><h3>Saldo com os meses anteriores</h3>
      <p>O crédito que sobra em um mês reduz o imposto do seguinte. {balances.some(b=>b.waiting.length)?'Há saldo provisório, porque um mês anterior ainda está aberto.':''}</p>
      <div className={s.gridScroll}><table aria-label="Saldo com os meses anteriores"><thead><tr><th>Tributo</th><th>Saldo anterior</th><th>Débitos</th><th>Créditos</th><th>A pagar</th><th>Saldo para o próximo mês</th></tr></thead>
        <tbody>{balances.map(b=><tr key={b.code}><td>{b.code}{b.waiting.length?' · provisório':''}</td>{[b.opening,b.debits,b.credits,b.due,b.closing].map((v,i)=><td key={i} data-money>{brl(v)}</td>)}</tr>)}</tbody></table></div></>}
    {children}
    {data.notices.length>0&&<div className={s.notices}><strong>Para conferir</strong><ul>{data.notices.map(n=><li key={n}>{n}</li>)}</ul></div>}
  </section>;
}

export function Dashboard({department,render}:{department:Department;render:(scope:Scope)=>ReactNode}){
  const auth=useAuth();
  const [members,setMembers]=useState<{tenantId:string;legalName:string}[]>([]);
  const [tenant,setTenant]=useState('');
  const [month,setMonth]=useState('');
  const [company,setCompany]=useState('');
  const [data,setData]=useState<Data>();
  const [busy,setBusy]=useState(false);
  const [loading,setLoading]=useState(true);
  const [error,setError]=useState('');
  const [view,setView]=useState<'overview'|'settings'|'operations'>('overview');
  const [revision,refresh]=useState(0);
  const [reportId,setReportId]=useState('');
  const sections=navigation(department);
  const requested=useSearchParams().get('routine');
  const section=sections.find(item=>item.id===requested)?.id??'overview';
  const expectedSection=useRef(section);
  function setSection(id:string){
    expectedSection.current=id;
    changeQuery({routine:id==='overview'?null:id});
  }
  const [example,setExample]=useState<Intent>();
  const [demoId,setDemoId]=useState('demo1');
  const [scope,setScope]=useState<Scope>();
  const [revenue,setRevenue]=useState('');
  const [salary,setSalary]=useState('');
  const [sublimit,setSublimit]=useState('');
  const history={rbt12Cents:cents(revenue),fs12Cents:cents(salary),sublimitStatus:sublimit||undefined};
  const invalid=Boolean((revenue&&!history.rbt12Cents)||(salary&&!history.fs12Cents));
  function reset(initial=false){
    setExample(undefined);if(!initial&&section==='settings')setSection('overview');setView('overview');setData(undefined);setScope(undefined);setError('');setSalary('');setRevenue('');setSublimit('');setLoading(true);
  }
  function switchTenant(id:string,initial=false){
    reset(initial);setTenant(id);localStorage.setItem('orbe.activeTenant',id);
    setCompany(localStorage.getItem('orbe:office:'+id)??'');
    const link=initial?new URLSearchParams(window.location.search).get('competence'):null;
    if(link&&monthPattern.test(link)){
      localStorage.setItem('orbe:month:'+id,link);
      const url=new URL(window.location.href);
      url.searchParams.delete('competence');
      window.history.replaceState(window.history.state,'',url);
    }
    const saved=localStorage.getItem('orbe:month:'+id)??'';
    setMonth(monthPattern.test(saved)?saved:monthOf(new Date()));
  }
  function changeMonth(value:string){
    if(!monthPattern.test(value)||value===month)return;
    reset();setMonth(value);localStorage.setItem('orbe:month:'+tenant,value);
  }
  function step(delta:number){
    changeMonth(monthOf(new Date(Number(month.slice(0,4)),Number(month.slice(5))-1+delta,1)));
  }
  useEffect(()=>{
    if(!auth.authenticated)return;
    let alive=true;
    void auth.getAccessToken().then(token=>apiRequest<{memberships:typeof members}>('/me',token)).then(me=>{
      if(!alive)return;
      setMembers(me.memberships);
      const chosen=me.memberships.find(m=>m.tenantId===localStorage.getItem('orbe.activeTenant'))??me.memberships[0];
      if(chosen)switchTenant(chosen.tenantId,true);
      else {setLoading(false);setError('Nenhum escritório vinculado ao usuário.');}
    }).catch(()=>{if(alive){setLoading(false);setError('Não foi possível carregar os escritórios.');}});
    return ()=>{alive=false;};
  },[auth.authenticated,auth.getAccessToken]);
  useEffect(()=>{
    if(!tenant||!month||view!=='overview')return;
    let alive=true;
    setError('');
    setLoading(true);
    const timer=setTimeout(async()=>{
      try{
        const token=await auth.getAccessToken();
        const input={competence:month,establishmentId:company||undefined};
        const fiscal=(id?:string)=>apiRequest<Data>(endpoint+'fiscal',token,{tenantId:tenant,method:'POST',body:{...input,establishmentId:id,...history}});
        const response=department==='fiscal'?await fiscal(input.establishmentId):
          await apiRequest<Data>(endpoint+department+'?'+new URLSearchParams({competence:month,...(company?{establishmentId:company}:{})}),token,{tenantId:tenant});
        if(!alive)return;
        if(!response.company&&company){
          localStorage.removeItem('orbe:office:'+tenant);setCompany('');return;
        }
        if(response.company){
          localStorage.setItem('orbe:office:'+tenant,response.company.id);
          const query='?'+new URLSearchParams({competence:month,establishmentId:response.company.id});
          const engines='/tenants/current/engines/';
          const sources:Record<string,string>={rules:engines+'rules/packs?departmentCode='+department.toUpperCase()};
          if(department==='payroll')Object.assign(sources,{leaves:endpoint+'leaves'+query,time:endpoint+'time'+query,agreements:endpoint+'agreements'+query});
          if(department==='accounting')Object.assign(sources,{chart:engines+'accounting/chart-of-accounts',assets:endpoint+'assets'+query,statements:endpoint+'statements'+query,reconciliations:endpoint+'reconciliations'+query,postingSources:endpoint+'posting-sources'+query});
          if(department==='fiscal')sources.obligations=engines+'fiscal/obligations'+query;
          response.unavailable=[];
          await Promise.all(Object.entries(sources).map(async([key,url])=>{
            try{
              const rows=await apiRequest<unknown[]>(url,token,{tenantId:tenant});
              if(!Array.isArray(rows))throw Error();
              Object.assign(response,{[key]:rows});
            }catch{response.unavailable!.push(key);}
          }));
          if(department==='payroll'){
            const prefs=await apiRequest<{offices:Office[]}>('/tenants/current/calculation-defaults',token,{tenantId:tenant}).catch(()=>undefined);
            response.defaults=prefs?.offices.find(o=>o.id===response.company?.id);
          }
        }
        if(alive)setData(response);
      }catch{
        if(alive){setData(undefined);setError('Painel indisponível. Confira a conexão e as permissões do departamento.');}
      }finally{if(alive)setLoading(false);}
    },revenue||salary?320:0);
    return ()=>{alive=false;clearTimeout(timer);};
  },[tenant,company,month,department,view,revision,auth.getAccessToken,revenue,salary,sublimit]);
  function overview(){
    setLoading(true);setScope(undefined);setView('overview');refresh(n=>n+1);
  }
  const demo=!!data&&!data.company&&!data.companies.length;
  const shown = useMemo(() => demo ? sample(month, demoId==='demo2', department) : data,
    [demo, month, demoId, department, data]);
  const f=department==='fiscal'?shown?.fiscal:undefined;
  const selected=data?.company;
  const area=departments[department];
  const current=sections.find(s=>s.id===section)??sections[0]!;
  const activeCompany=demo?shown?.companies.find(c=>c.id===demoId):selected;
  const tables = useMemo(() => shown ? reports(department, shown, f?.taxes ?? [], activeCompany?.id) : [],
    [department, shown, f?.taxes, activeCompany?.id]);
  const visible=tables.filter(t=>section==='reports'?t.id!=='portfolio':t.sections.includes(section));
  const selectedReport=tables.find(t=>t.id===reportId);
  // Voltar e Avançar não devem manter o formulário de outra rotina.
  useEffect(()=>{
    if(expectedSection.current!==section){
      expectedSection.current=section;setReportId('');setScope(undefined);setExample(undefined);
      if(section!=='settings'&&view!=='overview')overview();
    }
  },[section]);
  useEffect(()=>{
    if(section==='settings'&&data&&view==='overview')setView('settings');
  },[section,data,view]);
  function go(id:string){
    if(busy)return;
    setReportId('');setSection(id);setScope(undefined);setExample(undefined);
    if(id==='settings'&&data)setView('settings');
    else if(view!=='overview')overview();
    requestAnimationFrame(()=>document.getElementById('moduleContent')?.focus({preventScroll:true}));
  }
  function choose(id:string){
    if(id==='all'){go('portfolio');return;}
    if(activeCompany?.id===id){
      // Returning to the same company must not clear data without triggering a fetch.
      if(section==='portfolio')go('overview');
      return;
    }
    if(demo){setDemoId(id);setScope(undefined);setView('overview');setExample(undefined);}
    else{reset();setCompany(id);}
    if(section==='portfolio'||section==='settings')setSection('overview');
  }
  async function operate(intent:Intent,line?:Tax){
    if(!shown||busy)return;
    const {key}=intent;
    const consult:Partial<Record<ActionKey,string>>={payrollRuns:'runs',payrollTimeEntries:'time',payrollLeaves:'leaves',
      payrollAgreements:'agreements',fiscalDocuments:'documents',fiscalAssessments:'assess',fiscalObligations:'obligations',
      fiscalBatches:'lots',accountingJournals:'journal',accountingSourcePostings:'integrations',accountingDepreciations:'assets',
      accountingAccounts:'chart',rulesList:'rules',payrollEmployees:'staff'};
    const report=consult[key];
    if(report){go('reports');setReportId(report);return;}
    if(demo&&((intent.mode&&intent.mode!=='COMPLEMENTARY')||['fiscalCalculate','fiscalFromBatch','accountingJournal','accountingStatement','accountingReconcile','accountingBalance'].includes(key))){
      setExample(intent);setScope(undefined);setView('overview');return;
    }
    setBusy(true);setExample(undefined);
    try{
      let settings=shown.defaults;
      if(selected&&!settings){
        const token=await auth.getAccessToken();
        const prefs=await apiRequest<{offices:Office[]}>('/tenants/current/calculation-defaults',token,{tenantId:tenant}).catch(()=>undefined);
        settings=prefs?.offices?.find(o=>o.id===selected.id);
      }
      const office:Office={...(settings??{...activeCompany!,revision:0}),preferences:{...settings?.preferences}};
      const employers=shown.employers?.filter(e=>e.status==='active')??[];
      if(intent.employer)office.preferences.employerId=intent.employer;
      if(!office.preferences.employerId&&employers.length===1)office.preferences.employerId=employers[0]!.id;
      if(line&&f?.pack&&f.regime&&f.jurisdictionType&&f.jurisdictionCode){
        Object.assign(office.preferences,{fiscalPack:f.pack,regimeCode:f.regime,jurisdictionType:f.jurisdictionType,jurisdictionCode:f.jurisdictionCode});
      }
      setScope({office,month,key,department,tenant,history,line,cancel:overview,next:id=>{setReportId('');setSection(id);overview();},setBusy,intent,records:shown,demo});
      setView('operations');
    }catch{setError('Faça login novamente para abrir a operação.');}
    finally{setBusy(false);}
  }
  const heading=(demo?'DEMONSTRAÇÃO · ':'')+(section==='portfolio'?'Todas as empresas':(activeCompany?.name??'')+' · '+(activeCompany?.cnpj??''));
  const shortcuts:Record<Department,string[]>={payroll:['staff','monthly','vacations','thirteenth','exit'],accounting:['journal','balance','statements','reconcile'],fiscal:['docs','assess','obligations']};
  const quick=shortcuts[department].map(id=>sections.find(item=>item.id===id)!);
  if(!auth.authenticated)return <main className="engine-shell"><h1>{area}</h1><button onClick={()=>void auth.login()}>Entrar</button></main>;
  return <main className={s.page}>
    <header className={s.heading}><h1>{area}</h1>
      <nav aria-label="Departamentos">{areas.map(id=>
        <Link href={modules[id].href} key={id} aria-current={id===department?'page':undefined}>{modules[id].title}</Link>)}</nav>
    </header>
    <div className={s.controls}>
      {members.length>1&&<label>Escritório<select disabled={busy} value={tenant} onChange={e=>switchTenant(e.target.value)}>{members.map(m=><option key={m.tenantId} value={m.tenantId}>{m.legalName}</option>)}</select></label>}
      <label className={s.company}>Empresa<select disabled={busy||!activeCompany} value={section==='portfolio'?'all':activeCompany?.id??''} onChange={e=>choose(e.target.value)}>
        {activeCompany&&<option value="all">Todas as empresas · {shown?.companies.length}</option>}
        {!activeCompany&&<option value="">Selecione uma empresa</option>}
        {shown?.companies.map(c=><option key={c.id} value={c.id}>{c.name}{demo?'':' · '+cnpj(c.cnpj)}</option>)}
      </select></label>
      <div><label htmlFor="month">Competência</label><div className={s.month}>
        <button aria-label="Mês anterior" disabled={busy||!month} onClick={()=>step(-1)}>‹</button>
        <input id="month" type="month" lang="pt-BR" min="1000-01" max="9999-12" disabled={busy} value={month} onChange={e=>changeMonth(e.target.value)}/>
        <button aria-label="Próximo mês" disabled={busy||!month} onClick={()=>step(1)}>›</button>
      </div></div>
      <button className={s.border} disabled={busy} onClick={()=>{if(!tenant){location.reload();return;}setExample(undefined);if(view!=='overview')setSection('overview');overview();}}>{view==='overview'?'Atualizar':'Voltar ao painel'}</button>
    </div>
    {view==='overview'&&section!=='portfolio'&&!!shown?.months?.length&&
      <nav className={s.periods} aria-label="Competências com movimento">
        <strong>Meses com movimento</strong>
        {shown.months.slice().reverse().map(value=><button type="button" key={value} aria-pressed={value===month}
          disabled={busy||loading} onClick={()=>changeMonth(value)}>{value.slice(5)+'/'+value.slice(0,4)}</button>)}
      </nav>}
    {error&&<p role="alert" className={s.notices}>{error}</p>}
    {demo&&<div className={s.demo}><span><b>Demonstração</b> · Dados fictícios, sem gravação.</span><Link href="/admin/foundation?view=Carteira">Cadastrar empresa →</Link></div>}
    <div className={s.shell}>
      <label className={s.mobileNav}>Rotinas de {area}<select value={section} disabled={busy} onChange={e=>go(e.target.value)}>{sections.map(item=><option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
      <nav className={s.sidebar} aria-label={'Rotinas de '+area}>
        {sections.map((item,i)=><button key={item.id} disabled={busy} aria-current={item.id===section?'page':undefined}
          onClick={()=>go(item.id)}><span aria-hidden="true">{i===0?<Icon name="home" size={16}/>:item.id==='settings'?<Icon name="settings" size={16}/>:String(i).padStart(2,'0')}</span>{item.name}</button>)}
        <Link href={"/departments/official?view="+({payroll:"esocial",accounting:"ecd",fiscal:"xml"})[department]}>{({payroll:"eSocial",accounting:"ECD contábil",fiscal:"XML fiscal"})[department]} ↗</Link>
      </nav>
      <div id="moduleContent" tabIndex={-1} className={s.content}>
        <div className={s.sectionHead}><div><h2>{current.name}</h2><small>{section==='portfolio'?shown?.companies.length+' empresas ativas':demo?activeCompany?.name:selected?'CNPJ '+cnpj(selected.cnpj)+(f?.regime?' · '+f.regime:'')+(f?.version?' · '+f.pack+' v'+f.version:''):''}</small></div>
          <div>{view!=='overview'||example?<button disabled={busy} onClick={()=>{setExample(undefined);overview();}}>Voltar à consulta</button>:<>
            <button disabled={busy} onClick={()=>go('reports')}>Relatórios</button>
            <button disabled={busy} onClick={()=>go('settings')}>Configurações de cálculo</button>
          </>}</div>
        </div>
        {view==='settings'&&<>{selected?<OfficeDefaults department={department} key={department+selected.id} selectedId={selected.id} tenant={tenant} busy={busy} onSaving={setBusy} onSelect={()=>{}}/>:
          <section className={s.box}><h3>Padrões por empresa</h3><p>Cadastre a empresa para salvar {({payroll:'empregador, sócio, pró-labore, adiantamento, categoria e regras de folha',fiscal:'regime, jurisdição, tributo e regras fiscais',accounting:'contas de débito, crédito e integração dos lançamentos'})[department]}.</p><Link href="/admin/foundation?view=Carteira">Cadastrar empresa</Link></section>}
          <button className={s.border} onClick={()=>go('rules')} disabled={busy}>Gerenciar pacotes de regras</button></>}
        {view==='operations'&&scope&&render(scope)}
        {view==='overview'&&<>
          {f?.needsRevenue&&<div className={s.controls}>
            <label>Receita de 12 meses (RBT12 em R$)<input inputMode="decimal" placeholder="Informe a receita" value={revenue} onChange={e=>setRevenue(e.target.value)}/></label>
            {f.needsPayroll&&<label>Folha de 12 meses (FS12 em R$)<input inputMode="decimal" placeholder="Informe a folha" value={salary} onChange={e=>setSalary(e.target.value)}/></label>}
            {f.needsSublimit&&<label>ICMS, ISS e IBS<select value={sublimit} onChange={e=>setSublimit(e.target.value)}>
              <option value="">Não informado</option><option value="WITHIN">Recolhidos no DAS</option><option value="EXCEEDED">Fora do DAS (empresa impedida)</option></select></label>}
            <small>Some de {revenueWindow(month)}.{f.needsSublimit?' Acima de R$ 3,6 milhões, informe se ICMS, ISS e IBS ainda são recolhidos no DAS.':''}</small>
            <small>{invalid?'Use reais com até duas casas decimais, sem milhar.':'Usado só nesta competência. O cálculo é automático.'}</small>
          </div>}
          {shown?.unavailable?.includes('statements')&&section==='statements'&&<p role="status">Não foi possível consultar os demonstrativos aprovados.</p>}
          {loading?<p role="status">Atualizando a competência…</p>:shown&&!invalid&&<div key={[activeCompany?.id,month,section,revision].join(':')}>
            {!demo&&!['portfolio','reports','rules'].includes(section)&&<PeriodWorkflow area={department} data={shown} go={go} section={section}/>}
            {section==='overview'?<div className={s.command}>
              {quick.map(item=><button key={item.id} disabled={busy} onClick={()=>{setSection(item.id);void operate(item.options[0]!);}}>{item.id==='thirteenth'?'13º · 1ª parcela':labelOf(item.options[0]!)}</button>)}
            </div>:current.options.length>0&&<div className={s.command}>{current.options.map((intent,i)=>
              <button key={i} disabled={busy} onClick={()=>void operate(intent)}>{labelOf(intent)}</button>)}</div>}
            {example&&!example.mode&&<ExampleFinance key={example.statement??example.key} tenant={tenant} month={month} intent={example}/>}
            {example?.mode&&<ExamplePay key={example.mode} mode={example.mode} tenant={tenant} month={month}/>}
            {department==='payroll'&&['vacations','monthly','close'].includes(section)&&<LeaveCalendar data={shown} month={month}/>}
            {section==='advance'&&<Advance staff={shown.staff??[]} percent={demo?'30':shown.defaults?.preferences.advancePercent} open={demo?undefined:operate}/>}
            {department==='fiscal'&&!demo&&['docs','assess','overview'].includes(section)&&<SiegQueue
              documents={shown.documents??[]} taxes={f?.taxes??[]} month={month} busy={busy} assess={section==='assess'}
              review={target=>void operate({key:'fiscalReview',target})} go={go}/>}
            {department==='fiscal'&&section==='catalog'&&<CatalogPanel records={shown} tenant={tenant} demo={demo}/>}
            {!['catalog','reports','rules','docs','obligations','assess','journal','accounts','assets','integrations','reconcile','statements'].includes(section)&&<Summary data={shown} area={department} section={section} go={go}/>}
            {section==='overview'&&department==='payroll'&&<PayTaxes runs={shown.runs??[]} go={go}/>}
            {department==='payroll'&&section==='overview'&&<p className={s.caption}>Valores líquidos por rotina. Incluem folhas em revisão. Selecione um indicador para conferir os registros.</p>}
            {section==='overview'&&department==='accounting'&&<section className={s.box}><h3>Movimentação por conta</h3>
              {shown.accounting?.accounts.slice(0,5).map(a=><button key={a.code} className={s.account} onClick={()=>go('balance')}><span>{a.code} · {a.name}</span><b>{brl(BigInt(a.debit)-BigInt(a.credit))}</b></button>)}
              {!shown.accounting?.accounts.length&&<p>Sem lançamentos postados nesta competência.</p>}</section>}
            {f&&['overview','taxes','assess','close'].includes(section)&&<Taxes data={f} balances={shown.balances} open={selected?line=>void operate({key:'fiscalFromBatch'},line):undefined}>
              {!demo&&<Advances rows={shown.advances??[]} tenant={tenant} closed={f.closed} done={overview}/>}</Taxes>}
            {section==='unions'&&<p className={s.caption}>Confira a categoria, a vigência, as progressões por tempo de serviço e os adicionais. Biênios, triênios e quinquênios dependem das regras do instrumento cadastrado.</p>}
            {department==='accounting'&&!demo&&<ReviewPanel data={shown} section={section} open={operate} go={go}/>}
            {section==='close'&&<p className={s.caption}>Confira os registros pendentes antes de aprovar ou fechar a competência.</p>}
            {section==='rules'&&demo&&<Link href="/departments/operations?view=rulesCreate">Abrir cadastro de regras do escritório →</Link>}
            {visible.length>0&&<ReportTable key={reportId} tables={section==='reports'&&selectedReport?[selectedReport,...visible.filter(t=>t!==selectedReport)]:visible} heading={heading} month={month} open={demo?undefined:operate} select={choose} unavailable={shown.unavailable}/>}
          </div>}
        </>}
      </div>
    </div>
  </main>;
}
