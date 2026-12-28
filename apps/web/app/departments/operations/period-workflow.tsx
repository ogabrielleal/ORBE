'use client';
import {useState} from 'react';
import {brl} from './reports';
import Link from 'next/link';
import {layouts,pendingStaff,readPeriodFiles,type Layout} from '@/lib/period-input';
import type {FormData} from '@/lib/department-actions';
import type {Scope} from './dashboard';
import s from './workflow.module.css';

type Data=Scope['records'];
type Department=Scope['department'];
type Step=[string,string,string?];
export function stepsFor(area:Department,data:Data):Step[]{
  if(area==='fiscal'){
    const f=data.fiscal;
    const pending=data.documents?.filter(d=>d.status==='received').length??0;
    const review=f?.taxes.filter(t=>t.status==='requires_review').length;
    const preview=f?.taxes.filter(t=>t.status==='preview').length;
    const duties=data.obligations?.filter(o=>!['transmitted','accepted','canceled','cancelled'].includes(o.status)).length;
    return [
      ['docs','Documentos',pending?pending+' para validar':!data.documents?.length?'Sem documentos':undefined],
      ['settings','Enquadramento',!f?.closed&&!f?.version?'Confira pacote, regime e vigência':undefined],
      ['assess','Apuração',preview?preview+' prévia(s) para conferir':review?review+' em revisão':!f?.taxes.length?'Sem apuração':undefined],
      ['obligations','Obrigações',duties?duties+' pendente(s)':undefined],
      ['close','Fechamento',!f?.closed?'Competência aberta':undefined]
    ];
  }
  if(area==='payroll'){
    const staff=data.staff??[],open=pendingStaff(data),employers=data.employers?.filter(e=>e.status==='active')??[];
    const absences=data.leaves?.filter(l=>l.status==='requested').length??0;
    const time=data.time?.filter(t=>t.status==='pending').length??0;
    const review=data.runs?.filter(r=>['requires_review','approved'].includes(r.status)).length??0;
    const gaps=staff.filter(p=>!p.category||!p.admission||(!Number(p.salary)&&p.category!=='PRO_LABORE')).length;
    const deductions=data.runs?.flatMap(r=>r.items).filter(i=>i.inss==null||i.irrf==null||i.fgts==null).length;
    return [
      ['staff','Vínculos',!employers.length?'Confira o empregador':!staff.length?'Sem pessoas no mês':gaps?gaps+' cadastro(s) incompletos':undefined],
      ['settings','Regras',!data.defaults?.preferences.payrollPack?'Confira o pacote de folha':undefined],
      ['time','Ponto e eventos',time?time+' para revisar':undefined],
      ['vacations','Afastamentos',absences?absences+' para revisar':undefined],
      ['monthly','Folha',open.length?open.length+' sem folha mensal':undefined],
      ['taxes','Encargos',deductions?deductions+' recibo(s) sem detalhamento':undefined],
      ['close','Fechamento',review?review+' processamento(s) a concluir':employers.some(e=>!e.closed)?'Competência aberta':undefined]
    ];
  }
  const a=data.accounting,notes=data.postingSources?.length;
  const rec=data.reconciliations?.filter(r=>r.status!=='superseded'&&(r.stale||r.outcome!=='RECONCILED'||r.status==='requires_review')).length;
  const reports=data.statements?.filter(r=>r.stale||r.status==='requires_review').length;
  return [
    ['accounts','Contas',data.chart&&!data.chart.some(c=>c.active)?'Sem contas ativas':undefined],
    ['integrations','Integração',notes?notes+' origem(ns) sem lançamento':undefined],
    ['journal','Lançamentos',a?.pending?a.pending+' em aberto':!a?.posted?'Sem lançamentos postados':undefined],
    ['reconcile','Conciliação',rec?rec+' para conferir':data.reconciliations?.length===0?'Sem conciliação':undefined],
    ['statements','Demonstrações',reports?reports+' para revisar':undefined],
    ['close','Fechamento',a?.sources?.payroll||a?.sources?.fiscal?'Confira os módulos de origem':!a?.closed?'Competência aberta':undefined]
  ];
}
export function PeriodWorkflow({area,data,go,section}:{area:Department;data:Data;go:(id:string)=>void;section:string}){
  const steps=stepsFor(area,data);
  const unavailable=data.unavailable?.filter(x=>['time','leaves','postingSources','chart','statements','obligations','reconciliations'].includes(x));
  return <section className={s.flow} aria-label="Etapas da competência">
    <div className={s.actions}>
      <strong>Etapas da competência</strong>
      {area!=='accounting'&&<Link href={'/departments/operations?module=accounting&routine=integrations&competence='+data.competence}>Integrar na contabilidade →</Link>}
    </div>
    <div className={s.steps}>{steps.map(([id,label,hint],i)=>
      <button type="button" key={id} onClick={()=>go(id)} aria-current={id===section?'step':undefined}>
        <span>{i+1} · {label}</span><small data-issue={!!hint}>{hint||'Consultar →'}</small>
      </button>)}</div>
    {!!unavailable?.length&&<p className={s.warn}>Algumas consultas falharam. Confira as permissões e atualize o painel antes de fechar.</p>}
  </section>;
}

export function PeriodInput({scope,kind,form,edit,lock}:{scope:Scope;kind:Layout;form:FormData;edit:(next:FormData)=>void;lock:(busy:boolean)=>void}){
  const [error,warn]=useState(''),[message,notice]=useState('');
  const data=scope.records,monthly=kind==='payrollCalculate';
  const key=monthly?'employees':kind==='accountingJournal'?'lines':'bank';
  const staff=monthly?pendingStaff(data,String(form.employerId??'')):[];
  const selected=(form[key] as FormData[]);
  function replace(rows:FormData[]){
    if(!window.confirm('Usar '+rows.length+' registro(s) no lugar das linhas deste rascunho? Confira antes de executar.'))return;
    edit({...form,[key]:rows});notice(rows.length+' registro(s) preparados. Revise os valores e as referências.');warn('');
  }
  async function read(files:File[]){
    if(!files.length)return;
    lock(true);warn('');notice('');
    try{
      if(files.some(file=>!file.size||file.size>10485760||!/\.csv$/i.test(file.name)))throw Error('Use CSV de até 10 MB por arquivo.');
      const input=await Promise.all(files.map(async f=>({name:f.name,text:await f.text()})));
      replace(readPeriodFiles(kind,input,data,form));
    }catch(e){warn((e as Error).message);}
    finally{lock(false);}
  }
  return <div className={s.importer}>
    {monthly&&<div className={s.actions}>
      <button type="button" disabled={!form.employerId||!staff.length} onClick={()=>replace(staff.map(p=>({
        employeeId:p.id,advancePaidCents:'0',dependentCount:0,events:[]
      })))}>Preencher vínculos pendentes ({staff.length})</button>
      <small>Confira dependentes, adiantamentos e ponto antes de calcular. Os valores iniciais são zero.</small>
    </div>}
    <div className={s.actions}><label className="work-field">Importar {monthly?'movimentos da folha':kind==='accountingJournal'?'linhas do lançamento':'extrato'} em CSV
      <input type="file" multiple accept=".csv,text/csv" onChange={e=>{void read(Array.from(e.target.files??[]));e.target.value='';}}/>
    </label>
    <a download={key+'.csv'} href={'data:text/csv;charset=utf-8,'+encodeURIComponent('\uFEFF'+layouts[kind]+'\r\n')}>Baixar modelo CSV ↓</a></div>
    <small>Use ponto e vírgula, competência AAAA-MM e valores em reais sem milhar. {monthly?'Repita a matrícula por rubrica. Com quantidade, o valor é unitário. Sem quantidade, é o total da rubrica.':kind==='accountingJournal'?'As linhas compõem um único lançamento.':'Use datas AAAA-MM-DD e valores negativos para créditos no razão.'}</small>
    {kind==='accountingJournal'&&<p>Diferença entre débitos e créditos · {brl(selected.reduce((n,r)=>n+BigInt(String(r.debitCents||0))-BigInt(String(r.creditCents||0)),0n))}</p>}
    {message&&<p role="status">{message}</p>}
    {error&&<p role="alert">{error}</p>}
  </div>;
}
