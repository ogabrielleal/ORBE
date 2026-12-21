'use client';

import { useState, type FormEvent } from 'react';
import s from './public.module.css';

const areas = {
  payroll: {
    name:'Pessoal',title:'Folha mensal', value:'R$ 36.480,00', hint:'Líquido da folha',
    rows:[['Colaboradores','12'],['Admissões','2'],['Férias no mês','3']],
    description:'Acompanhe admissões, férias, 13º, rescisões e o fechamento da folha.'
  },
  fiscal: {
    name:'Fiscal',title:'Documentos fiscais', value:'148', hint:'Notas recebidas',
    rows:[['Lotes validados','8'],['Apuração de ICMS','Em revisão'],['Obrigações abertas','2']],
    description:'Organize os documentos fiscais e acompanhe a apuração dos tributos e as obrigações de cada empresa.'
  },
  accounting: {
    name:'Contábil',title:'Balancete',value:'86',hint:'Lançamentos contabilizados',
    rows:[['Débitos','R$ 124.800,00'],['Créditos','R$ 124.800,00'],['Diferença','R$ 0,00']],
    description:'Consulte lançamentos, conciliações, saldos por conta e demonstrações por competência.'
  }
};
type Area=keyof typeof areas;
const keys=Object.keys(areas) as Area[];

export default function Services(){
  const [area,setArea]=useState<Area>('payroll');
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const [protocol,setProtocol]=useState('');
  const sample=areas[area];
  async function submit(event:FormEvent<HTMLFormElement>){
    event.preventDefault();
    if(busy||protocol)return;
    const form=new FormData(event.currentTarget);
    const officeName=String(form.get('officeName')).trim();
    const departments=form.getAll('departments');
    if(officeName.length<2)return setError('Informe o nome do escritório.');
    if(!departments.length)return setError('Escolha pelo menos um departamento.');
    setBusy(true);setError('');
    try{
      const response=await fetch((process.env.NEXT_PUBLIC_API_URL??'http://localhost:3001/api/v1')+'/public/service-inquiries',{
        method:'POST',headers:{'Content-Type':'application/json'},credentials:'omit',
        body:JSON.stringify({officeName,email:form.get('email'),departments,companyCount:Number(form.get('companyCount')),contactRequested:form.has('contact')})
      });
      if(!response.ok){
        setError(response.status===429?'Aguarde alguns minutos antes de tentar novamente.':response.status===400?'Revise o nome do escritório, o e-mail e o número de empresas.':'O serviço está indisponível. Tente novamente mais tarde.');
        return;
      }
      const result=await response.json();
      if(!result.protocol)throw new Error();
      setProtocol(result.protocol);
    }catch{setError('Não foi possível confirmar o registro. Verifique sua conexão.');}
    finally{setBusy(false);}
  }
  return <main className={s.page}>
    <header className={s.header}>
      <img width="110" height="45" src="/orbe-logo.png" alt="ORBE"/>
      <nav aria-label="Serviços"><a href="#areas">Departamentos</a><a href="#duvidas">Dúvidas</a>
        <a className={s.outline} href="/portal">Área do cliente ↗</a>
      </nav>
    </header>
    <section className={s.hero} id="areas">
      <div>
        <span className={s.kicker}>Para escritórios de contabilidade</span>
        <h1>A rotina de cada empresa <em>em um só lugar.</em></h1>
        <p>Envie documentos ao ORBE, acompanhe as solicitações do seu escritório e confira as entregas por empresa e competência.</p>
        <a className={s.primary} href="#proposta">Solicitar proposta <span aria-hidden="true">→</span></a>
      </div>
      <div className={s.preview}>
        <div className={s.previewHeader}><b>Departamentos</b><small>Exemplo fictício</small></div>
        <div className={s.choices} role="group" aria-label="Explorar departamentos">
          {keys.map(k=><button key={k} aria-pressed={area===k} onClick={()=>setArea(k)}>{areas[k].name}</button>)}
        </div>
        <div aria-live="polite">
          <div className={s.stat}><strong>{sample.value}</strong>{sample.hint}</div>
          <h2>{sample.title}</h2>
          <dl>{sample.rows.map(([item,value])=><div key={item}><dt>{item}</dt><dd>{value}</dd></div>)}</dl>
          <p>{sample.description}</p>
        </div>
      </div>
    </section>
    <section className={s.quote} id="proposta">
      <div>
        <span className={s.kicker}>Proposta comercial</span>
        <h2>O que seu escritório precisa?</h2>
        <p>Escolha as áreas de interesse e informe quantas empresas pretende atender. O escopo e os valores dependem do volume de trabalho e dos serviços contratados.</p>
        <p>O pedido gera um protocolo para consulta com a equipe comercial. O envio não gera contratação ou cobrança.</p>
      </div>
      <div className={s.form}>
        <div role="status">{protocol&&<><h3>Pedido registrado</h3><p>Guarde o número do protocolo para identificar seu pedido.</p><strong>{protocol}</strong></>}</div>
        {!protocol&&<form onSubmit={submit}>
          <fieldset disabled={busy}>
            <label>Nome do escritório<input name="officeName" autoComplete="organization" minLength={2} maxLength={140} required/></label>
            <label>E-mail para contato<input name="email" autoComplete="email" type="email" maxLength={254} required/></label>
            <label>Quantidade de empresas<input type="number" min={1} max={999999} name="companyCount" inputMode="numeric" required/></label>
            <fieldset className={s.services}>
              <legend>Departamentos de interesse</legend>
              {keys.map(k=><label key={k}><input type="checkbox" name="departments" value={k}/>{areas[k].name}</label>)}
            </fieldset>
            <label><input type="checkbox" name="contact" required/>Autorizo a equipe comercial do ORBE a usar estes dados para entrar em contato sobre a proposta.</label>
            {error&&<p className={s.error} role="alert">{error}</p>}
            <button type="submit" className={s.primary}>{busy?'Registrando…':'Enviar pedido de proposta'}</button>
          </fieldset>
        </form>}
      </div>
    </section>
    <section id="duvidas" className={s.questions}>
      <h2>Dúvidas frequentes</h2>
      <details><summary>Posso solicitar apenas um departamento?</summary><p>Sim. Selecione as áreas de que precisa. A equipe comercial avalia a cobertura e os serviços para cada CNPJ.</p></details>
      <details><summary>Já sou cliente. Como acompanho uma solicitação?</summary><p>Entre na <a href="/portal">área do cliente</a>, escolha seu escritório e abra Protocolos. Os arquivos liberados ficam em Entregas.</p></details>
      <details><summary>Onde envio documentos das empresas?</summary><p>Use a opção Nova solicitação no portal autenticado. O formulário comercial é exclusivo para pedidos de proposta.</p></details>
    </section>
    <footer className={s.header}><strong>ORBE</strong><a href="/portal">Acessar o portal ↗</a></footer>
  </main>;
}
