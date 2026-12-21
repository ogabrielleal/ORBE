'use client';

import Link from 'next/link';
import { useEffect, useState, type ReactNode } from 'react';
import { useAuth } from '../../../components/auth-provider';
import { OfficeDefaults, type Office } from '../../../components/office-defaults';
import { apiRequest } from '../../../lib/api';
import { actions, type ActionKey } from '../../../lib/department-actions';
import s from './dashboard.module.css';

export const departments={fiscal:'Fiscal',accounting:'Contábil',payroll:'Pessoal'};
type Department=keyof typeof departments;
type Company=Pick<Office,'id'|'name'|'cnpj'>;
type Tax={code:string|null;status:string;tax:string;credits:string;batch:string|null;base:string|null};
type Fiscal={taxes:Tax[];regime?:string;pack?:string;jurisdictionType?:string;jurisdictionCode?:string;version?:number;notices:string[];closed:boolean;documents:number;gross:string;batches:number;validated:number;needsRevenue?:boolean;needsPayroll?:boolean};
type Run={type:string;employer:string;net:string;gross:string;deductions:string;charges:string|null;people:number;status:string};
type Accounting={posted:number;pending:number;closed:boolean;accounts:{code:string;name:string;debit:string;credit:string}[]};
type Data={companies:Company[];company:Company|null;competence:string;fiscal?:Fiscal;accounting?:Accounting;runs?:Run[]};
type History={rbt12Cents?:string;fs12Cents?:string};
export type Scope={tenant:string;office:Office;month:string;key:ActionKey;department:Department;history:History;line?:Tax;cancel:()=>void;setBusy:(busy:boolean)=>void};
const endpoint='/tenants/current/department-dashboard/';
const titles:Record<string,string>={preview:'Prévia',approved:'Aprovado',closed:'Fechado',requires_review:'Em revisão',transmitted:'Transmitido',MONTHLY:'Mensal',ADVANCE:'Adiantamento',VACATION:'Férias',THIRTEENTH:'13º salário',PRO_LABORE:'Pró-labore',TERMINATION:'Rescisão',COMPLEMENTARY:'Complementar'};
const shortcuts:Record<Department,ActionKey[]>={
  fiscal:['fiscalBatch','fiscalFromBatch','fiscalCalculate','fiscalObligation'],
  accounting:['accountingJournal','accountingBalance','accountingReconcile','accountingStatement'],
  payroll:['payrollCalculate','payrollSpecial','partnerPay','payrollEmployee']
};
const monthPattern=/^[1-9]\d{3}-(0[1-9]|1[0-2])$/;
function monthOf(date:Date){return date.getFullYear()+'-'+String(date.getMonth()+1).padStart(2,'0');}
function brl(cents:string|bigint|null|undefined){
  if(cents==null)return '—';
  const n=BigInt(cents),v=n<0n?-n:n;
  return (n<0n?'− ':'')+'R$ '+(v/100n).toLocaleString('pt-BR')+','+String(v%100n).padStart(2,'0');
}
function cents(value:string){
  if(!/^\d{1,14}([,.]\d{1,2})?$/.test(value))return undefined;
  const [whole,part='']=value.split(/[,.]/);
  return String(BigInt(whole!)*100n+BigInt(part.padEnd(2,'0')));
}
function cnpj(id:string){return id.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/,'$1.$2.$3/$4-$5');}
function totals(rows:Tax[]){
  const byCode=new Map<string,bigint>();
  rows.forEach((r,i)=>{
    const key=r.code??'#'+i;
    byCode.set(key,(byCode.get(key)??0n)+BigInt(r.tax)-BigInt(r.credits));
  });
  return [...byCode.values()].reduce((a,n)=>({payable:a.payable+(n>0n?n:0n),credit:a.credit+(n<0n?-n:0n)}),{payable:0n,credit:0n});
}

// Illustrative data is local to the empty portfolio. It cannot start an operation.
function sample(month:string):Data{
  const gross=10000000+Number(month.slice(5))*250000;
  return {company:null,companies:[],competence:month,
    fiscal:{gross:String(gross),batches:3,validated:3,documents:48,regime:'Simulação',notices:[],closed:false,
      taxes:['ICMS','COFINS','PIS'].map((code,i)=>({code,base:String(gross),batch:null,status:'preview',tax:String(gross/100*[10,5,2][i]!),credits:i===0?'150000':'0'}))},
    accounting:{posted:54,pending:3,closed:false,accounts:[
      {code:'1.1',name:'Bancos',debit:String(gross),credit:'0'},{code:'3.1',name:'Receita de vendas',debit:'0',credit:String(gross)},
      {code:'4.1',name:'Despesas com pessoal',debit:'2400000',credit:'0'},{code:'2.1',name:'Salários a pagar',debit:'0',credit:'2400000'}]},
    runs:[{type:'MONTHLY',employer:'Exemplo',gross:'2400000',deductions:'310000',charges:'540000',net:'2090000',people:8,status:'closed'},
      {type:'VACATION',employer:'Exemplo',gross:'400000',deductions:'45000',charges:'90000',net:'355000',people:1,status:'requires_review'}]};
}
function Cards({items}:{items:[string,string,string][]}){
  return <div className={s.cards}>{items.map(([title,value,hint])=><article key={title}><span>{title}</span><strong>{value}</strong><small>{hint}</small></article>)}</div>;
}
function Figures({data,department}:{data:Data;department:Department}){
  const [index,setIndex]=useState(0);
  const {accounting:a,fiscal:f,runs}=data;
  if(department==='accounting'&&a){
    const debit=a.accounts.reduce((n,r)=>n+BigInt(r.debit),0n);
    const credit=a.accounts.reduce((n,r)=>n+BigInt(r.credit),0n);
    return <>
      <Cards items={[[ 'Débitos',brl(debit),'Lançamentos postados'],['Créditos',brl(credit),'Lançamentos postados'],['Diferença',brl(debit-credit),a.closed?'Competência fechada':'Competência aberta'],['Lançamentos',String(a.posted),a.pending+' pendentes']]}/>
      <section className={s.box}><h2>Movimentação por conta</h2>
        {a.accounts.length?<div className={s.scroll}><table><thead><tr><th>Conta</th><th>Débitos</th><th>Créditos</th></tr></thead>
          <tbody>{a.accounts.map(r=><tr key={r.code}><td>{r.code} · {r.name}</td><td>{brl(r.debit)}</td><td>{brl(r.credit)}</td></tr>)}</tbody></table></div>:<p>Sem lançamentos postados nesta competência.</p>}
      </section></>;
  }
  if(department==='payroll'&&runs){
    const r=runs[index]??runs[0];
    return r?<><label className={s.run}>Folha de pagamento<select value={index} onChange={e=>setIndex(Number(e.target.value))}>
      {runs.map((row,i)=><option key={i} value={i}>{i+1}. {titles[row.type]??row.type} · {row.employer} · {titles[row.status]??row.status}</option>)}</select></label>
      <Cards items={[[ 'Líquido da folha',brl(r.net),titles[r.status]??r.status],['Proventos',brl(r.gross),r.people+' pessoa(s)'],['Descontos',brl(r.deductions),'Na folha selecionada'],['Encargos',brl(r.charges),'Do empregador']]}/></>:<p className={s.box}>Nenhuma folha calculada nesta competência.</p>;
  }
  if(!f)return null;
  const saved=f.taxes.filter(t=>t.status!=='preview'),preview=f.taxes.filter(t=>t.status==='preview');
  return <Cards items={[
    ['Valor dos documentos',brl(f.gross),f.documents===1?'1 documento validado':f.documents+' documentos validados'],
    ['Prévia líquida',preview.length?brl(totals(preview).payable):'—','Lotes ainda sem apuração'],
    ['Impostos registrados',saved.length?brl(totals(saved).payable):'—',saved.filter(t=>t.status==='requires_review').length+' em revisão'],
    ['Lotes validados',f.validated+' de '+f.batches,f.closed?'Competência fechada':'Competência aberta']
  ]}/>;
}

function Taxes({data,open}:{data:Fiscal;open?:(tax:Tax)=>void}){
  const [filter,setFilter]=useState('all');
  const [index,setIndex]=useState(0);
  const rows=data.taxes.filter(t=>filter==='all'||(filter==='preview')===(t.status==='preview'));
  const current=rows[index]??rows[0];
  const max=rows.reduce((v,r)=>BigInt(r.tax)>v?BigInt(r.tax):v,1n);
  const total=totals(rows);
  return <section className={s.box}>
    <header><div><h2>Impostos por tributo</h2><p>{data.closed?'Competência fiscal encerrada.':'Cálculo automático sobre lotes validados. A prévia não gera lançamentos.'}</p></div>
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
        <dl>{[['Base de cálculo',brl(current.base)],['Débitos',brl(current.tax)],['Créditos',brl(current.credits)],[BigInt(current.tax)<BigInt(current.credits)?'Saldo credor':'Valor líquido',brl(BigInt(current.tax)<BigInt(current.credits)?BigInt(current.credits)-BigInt(current.tax):BigInt(current.tax)-BigInt(current.credits))]].map(([label,value])=><div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
        {open&&current.status==='preview'&&<button className={s.primary} onClick={()=>open(current)}>Conferir apuração</button>}
      </aside>
    </div>:<p className={s.empty}>{data.taxes.length?'Nenhum valor neste filtro.':data.closed?'Sem apurações registradas.':!data.validated?'Receba e valide um lote para calcular os impostos.':'Nenhum tributo calculado. Confira os dados abaixo.'}</p>}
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
  const [scope,setScope]=useState<Scope>();
  const [revenue,setRevenue]=useState('');
  const [salary,setSalary]=useState('');
  const history={rbt12Cents:cents(revenue),fs12Cents:cents(salary)};
  const invalid=Boolean((revenue&&!history.rbt12Cents)||(salary&&!history.fs12Cents));
  function reset(){
    setView('overview');setData(undefined);setScope(undefined);setError('');setSalary('');setRevenue('');setLoading(true);
  }
  function switchTenant(id:string){
    reset();setTenant(id);localStorage.setItem('orbe.activeTenant',id);
    setCompany(localStorage.getItem('orbe:office:'+id)??'');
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
      if(chosen)switchTenant(chosen.tenantId);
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
          if(department!=='fiscal'){
            const taxes=await fiscal(response.company.id).catch(()=>undefined);
            if(taxes?.company?.id===response.company.id)response.fiscal=taxes.fiscal;
          }
        }
        if(alive)setData(response);
      }catch{
        if(alive){setData(undefined);setError('Painel indisponível. Confira a conexão e as permissões do departamento.');}
      }finally{if(alive)setLoading(false);}
    },revenue||salary?320:0);
    return ()=>{alive=false;clearTimeout(timer);};
  },[tenant,company,month,department,view,revision,auth.getAccessToken,revenue,salary]);
  function overview(){
    setLoading(true);setScope(undefined);setView('overview');refresh(n=>n+1);
  }
  async function operate(key:ActionKey,line?:Tax){
    const selected=data?.company;
    if(!selected||busy)return;
    setBusy(true);
    try{
      const token=await auth.getAccessToken();
      const prefs=await apiRequest<{offices:Office[]}>('/tenants/current/calculation-defaults',token,{tenantId:tenant}).catch(()=>undefined);
      const settings=prefs?.offices.find(o=>o.id===selected.id);
      const office:Office=settings??{...selected,preferences:{},revision:0};
      // A fiscal operator can use a preview without access to payroll defaults.
      const fiscal=data?.fiscal;
      if(line && fiscal?.pack && fiscal.regime && fiscal.jurisdictionType && fiscal.jurisdictionCode){
        office.preferences={...office.preferences,fiscalPack:fiscal.pack,regimeCode:fiscal.regime,
          jurisdictionType:fiscal.jurisdictionType,jurisdictionCode:fiscal.jurisdictionCode};
      }
      setScope({office,month,key,department,tenant,history,line,cancel:overview,setBusy});
      setView('operations');
    }catch{setError('Faça login novamente para abrir a operação.');}
    finally{setBusy(false);}
  }
  const demo=!!data&&!data.company&&!data.companies.length;
  const shown=demo?sample(month):data;
  const f=shown?.fiscal;
  const selected=data?.company;
  const area=departments[department];
  if(!auth.authenticated)return <main className="engine-shell"><h1>{area}</h1><button onClick={()=>void auth.login()}>Entrar</button></main>;
  return <main className={s.page}>
    <header className={s.heading}><div><small>ORBE / DEPARTAMENTOS</small><h1>{area}</h1></div>
      <nav aria-label="Departamentos">{Object.entries(departments).map(([id,name])=>
        <Link href={'/departments/operations?module='+id} key={id} aria-current={id===department?'page':undefined}>{name}</Link>)}</nav>
    </header>
    <div className={s.controls}>
      {members.length>1&&<label>Escritório<select disabled={busy} value={tenant} onChange={e=>switchTenant(e.target.value)}>{members.map(m=><option key={m.tenantId} value={m.tenantId}>{m.legalName}</option>)}</select></label>}
      <label className={s.company}>Empresa<select disabled={busy||!selected} value={selected?.id??''} onChange={e=>{reset();setCompany(e.target.value);}}>
        {!selected&&<option value="">{demo?'Empresa de demonstração':'Selecione uma empresa'}</option>}
        {data?.companies.map(c=><option key={c.id} value={c.id}>{c.name} · {cnpj(c.cnpj)}</option>)}
      </select></label>
      <div><label htmlFor="month">Competência</label><div className={s.month}>
        <button aria-label="Mês anterior" disabled={busy||!month} onClick={()=>step(-1)}>‹</button>
        <input id="month" type="month" lang="pt-BR" min="1000-01" max="9999-12" disabled={busy} value={month} onChange={e=>changeMonth(e.target.value)}/>
        <button aria-label="Próximo mês" disabled={busy||!month} onClick={()=>step(1)}>›</button>
      </div></div>
      <button className={s.border} disabled={busy} onClick={()=>tenant?overview():location.reload()}>{view==='overview'?'Atualizar':'Voltar ao painel'}</button>
    </div>
    {error&&<p role="alert" className={s.notices}>{error}</p>}
    {demo&&<div className={s.demo}><span><b>Demonstração</b> · Valores fictícios. Cadastre uma empresa para usar dados reais.</span><Link href="/admin/foundation?view=Carteira">Cadastrar empresa →</Link></div>}
    {selected&&<div className={s.subnav}>
      <span>CNPJ {cnpj(selected.cnpj)}{f?.regime?' · '+f.regime:''}{f?.version?' · '+f.pack+' v'+f.version:''}</span>
      <button disabled={busy} aria-pressed={view==='operations'} onClick={()=>void operate(shortcuts[department][0]!)}>Operações</button>
      <button disabled={busy} aria-pressed={view==='settings'} onClick={()=>{setScope(undefined);setView('settings');}}>Configurações de cálculo</button>
    </div>}
    {view==='settings'&&selected&&<OfficeDefaults key={selected.id} selectedId={selected.id} tenant={tenant} busy={busy} onSaving={setBusy} onSelect={()=>{}}/>}
    {view==='operations'&&scope&&render(scope)}
    {view==='overview'&&<>
      {f?.needsRevenue&&<div className={s.controls}>
        <label>Receita de 12 meses (RBT12 em R$)<input inputMode="decimal" placeholder="Informe a receita" value={revenue} onChange={e=>setRevenue(e.target.value)}/></label>
        {f.needsPayroll&&<label>Folha de 12 meses (FS12 em R$)<input inputMode="decimal" placeholder="Informe a folha" value={salary} onChange={e=>setSalary(e.target.value)}/></label>}
        <small>{invalid?'Use reais com até duas casas decimais, sem milhar.':'Usado só nesta competência. O cálculo é automático.'}</small>
      </div>}
      {loading?<p role="status">Atualizando a competência…</p>:shown&&!invalid&&<>
        <Figures department={department} data={shown}/>
        {f?<Taxes data={f} open={selected&&department==='fiscal'?line=>void operate('fiscalFromBatch',line):undefined}/>:<p>Prévia fiscal indisponível. Confira as permissões fiscais e a conexão.</p>}
        {selected?<section className={s.quick}><h2>Ações rápidas</h2><div>{shortcuts[department].map(key=>
          <button key={key} disabled={busy} onClick={()=>void operate(key)}>{actions[key].label.split(' · ').at(-1)}</button>)}</div></section>:
          <Link className={s.all} href={'/departments/operations?view='+shortcuts[department][0]}>Abrir formulários do departamento →</Link>}
      </>}
    </>}
  </main>;
}
