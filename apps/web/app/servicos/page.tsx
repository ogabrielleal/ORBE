'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { PixPlans } from './pix-plans';
import { Icon } from '../../components/icon';
import { departments, ProductTour } from './product-tour';
import s from './public.module.css';

function Portrait(){
  const portrait=useRef<HTMLDivElement>(null);
  useEffect(()=>{
    const element=portrait.current!;
    let frame=0;
    const follow=()=>{
      frame=0;
      const distance=Math.min(window.scrollY,window.innerHeight);
      element.style.setProperty('--drift',distance*.15+'px');
    };
    const schedule=()=>{if(!frame)frame=requestAnimationFrame(follow);};
    follow();window.addEventListener('scroll',schedule,{passive:true});
    return ()=>{cancelAnimationFrame(frame);window.removeEventListener('scroll',schedule);};
  },[]);
  return <div className={s.art} ref={portrait} aria-hidden="true">
    <div className={s.halo}/><div className={s.dots}/>
    <svg className={s.orbit} viewBox="0 0 660 660" fill="none">
      <ellipse cx="332" cy="351" rx="352" ry="195" transform="rotate(-27 332 351)" stroke="#008e88" strokeWidth="1.4"/>
      <ellipse cx="332" cy="351" rx="322" ry="285" transform="rotate(26 332 351)" stroke="#fff" strokeWidth="1.7" strokeDasharray="4 9"/>
      <circle cx="58" cy="357" r="8" fill="#03a394"/><circle cx="563" cy="132" r="11" fill="#113b50"/>
    </svg>
    <img className={s.person} src="/orbe/contadora.webp" fetchPriority="high" width="1122" height="1402" alt=""/>
    <svg viewBox="0 0 660 660" className={s.swoop} fill="none">
      <path d="M25 455C1 638 428 551 600 310" stroke="white" strokeWidth="2.4" strokeLinecap="round"/>
      <circle cx="282" cy="524" r="7" fill="#d5fd9e" stroke="white" strokeWidth="2"/>
    </svg>
    <div className={s.floatingChart}>
      <span>Documentos</span><strong>148 <small>recebidos</small></strong>
      <svg viewBox="0 0 145 42" fill="none"><defs><linearGradient id="mint" x2="0" y2="1"><stop stopColor="#00ac90" stopOpacity=".32"/><stop offset="1" stopColor="#00ac90" stopOpacity="0"/></linearGradient></defs>
        <path d="M1 37L25 27L42 32L61 18L86 26L108 10L121 15L144 3V42H1Z" fill="url(#mint)"/>
        <path d="M1 37L25 27L42 32L61 18L86 26L108 10L121 15L144 3" stroke="#008c7f" strokeWidth="3" strokeLinejoin="round"/>
      </svg>
    </div>
    <div className={s.floatingCheck}><i><svg width="23" height="23" viewBox="0 0 24 24" fill="none"><path d="m5 12 5 5L20 6" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round"/></svg></i>
      <span><b>Folha mensal</b><small>Revisão concluída</small></span>
    </div>
  </div>;
}

function PublicHeader(){
  const [open,setOpen]=useState(false);
  const toggle=useRef<HTMLButtonElement>(null);
  return <header className={s.header} onKeyDown={e=>{if(e.key==='Escape'){setOpen(false);toggle.current?.focus();}}}
    onBlur={e=>{if(!e.currentTarget.contains(e.relatedTarget))setOpen(false);}}>
    <div>
      <a href="#topo" aria-label="ORBE · Início" className={s.logo}><img width="120" height="49" alt="ORBE" src="/orbe-logo.png"/></a>
      <button ref={toggle} type="button" aria-label={open?'Fechar menu':'Abrir menu'} aria-expanded={open} aria-controls="public-nav" className={s.menuButton} onClick={()=>setOpen(!open)}><Icon name={open?'close':'menu'} size={22}/></button>
      <nav id="public-nav" data-open={open} aria-label="Serviços" onClick={()=>setOpen(false)}>
        <a href="#demonstracao">Demonstração</a>
        <a href="#fluxo">Como funciona</a>
        <a href="#planos">Planos</a>
        <a href="#duvidas">Dúvidas</a>
        <a href="/portal">Portal do cliente <Icon name="open" size={15}/></a>
      </nav>
      <a className={s.login} href="/inicio">Entrar <Icon name="arrow" size={17}/></a>
    </div>
  </header>;
}

export default function Services(){
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const [protocol,setProtocol]=useState('');
  const root=useRef<HTMLElement>(null);
  useEffect(()=>{
    if(location.hash==='#areas')document.getElementById('demonstracao')?.scrollIntoView();
    const observer=new IntersectionObserver(entries=>{
      for(const entry of entries)if(entry.isIntersecting){
        entry.target.setAttribute('data-visible','true');observer.unobserve(entry.target);
      }
    },{threshold:.12});
    const sections=root.current?.querySelectorAll('[data-reveal]');
    sections?.forEach(el=>{el.setAttribute('data-visible','false');observer.observe(el);});
    return ()=>observer.disconnect();
  },[]);
  useEffect(()=>{
    if(protocol)document.getElementById('pedido-ok')?.focus();
  },[protocol]);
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
  return <main id="topo" className={s.page} ref={root}>
    <PublicHeader/>
    <section className={s.hero}>
      <div className={s.heroInner}>
        <div className={s.pitch}>
          <span className={s.eyebrow}><i/> ERP para escritórios contábeis</span>
          <h1>Seu escritório<br/><em>em sintonia.</em></h1>
          <p>Reúna Fiscal, Pessoal e Contábil em um só lugar. Acompanhe cada empresa do primeiro documento ao fechamento do mês.</p>
          <a className={s.startPrice} href="#planos">A partir de R$ 99,90/mês por 6 meses · Ver planos <Icon name="down" size={17}/></a>
          <div className={s.ctas}>
            <a className={s.primary} href="?assinar=pix-essencial#planos">Criar conta <Icon name="arrow" size={19}/></a>
            <a className={s.watch} href="#demonstracao">
              <i><svg width="15" height="15" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M4 2 14 8 4 14Z"/></svg></i>
              Ver demonstração
            </a>
          </div>
        </div>
        <Portrait/>
      </div>
    </section>
    <div className={s.ribbon}>
      <div>{([['folder','Documentos'],['note','Fiscal'],['people','Pessoal'],['book','Contábil'],['chart','Relatórios']] as const).map(([key,label])=>
        <span key={key}><Icon name={key} size={24}/>{label}</span>)}</div>
    </div>
    <ProductTour/>
    <section className={s.workflow} id="fluxo">
      <div className={s.flowInner}>
        <div className={s.advisor} data-reveal="">
          <div className={s.rings}/><img loading="lazy" width="1122" height="1402" src="/orbe/consultor.webp" alt=""/>
          <div className={s.receipt}><Icon name="folder" size={24}/><span>Portal do cliente<b>Documento recebido</b></span></div>
        </div>
        <div className={s.steps} data-reveal="">
          <span className={s.kicker}>Como funciona</span>
          <h2>Do pedido <em>à entrega.</em></h2>
          <ol>
            <li><h3>O cliente envia pelo portal</h3><p>Ele escolhe a empresa, descreve o pedido e anexa os arquivos. Um protocolo identifica a solicitação.</p></li>
            <li><h3>A equipe acompanha cada tarefa</h3><p>Quem está no escritório consulta o prazo, confere os documentos e encaminha a tarefa para revisão.</p></li>
            <li><h3>A entrega fica registrada</h3><p>O cliente consulta o andamento, baixa os arquivos liberados e confirma o recebimento no portal.</p></li>
          </ol>
          <a href="#proposta" className={s.textLink}>Solicitar proposta <Icon name="arrow"/></a>
        </div>
      </div>
    </section>
    <PixPlans/>
    <section className={s.quote} id="proposta">
      <div className={s.quoteInner}>
        <div data-reveal="">
          <span className={s.kicker}>Proposta comercial</span>
          <h2>Vamos falar do <em>seu escritório?</em></h2>
          <p>Conte quantas empresas você atende e quais áreas quer reunir no ORBE. A equipe comercial usa essas informações para preparar a proposta.</p>
          <p className={s.fine}>Você recebe um protocolo. O pedido não gera contratação nem cobrança.</p>
        </div>
        <div className={s.form}>
          {protocol?<div role="status" id="pedido-ok" tabIndex={-1}><Icon name="check" size={36}/><h3>Pedido registrado</h3>
            <p>Guarde o protocolo para consultar seu pedido com a equipe comercial.</p><strong>{protocol}</strong>
          </div>:<form onSubmit={submit}>
            <fieldset disabled={busy}>
              <label>Nome do escritório<input name="officeName" autoComplete="organization" minLength={2} maxLength={140} required/></label>
              <label>E-mail para contato<input name="email" autoComplete="email" type="email" maxLength={254} required/></label>
              <label>Quantidade de empresas<input type="number" min={1} max={999999} name="companyCount" inputMode="numeric" required/></label>
              <fieldset className={s.services}>
                <legend>Departamentos de interesse</legend>
                {departments.map(({name,code})=><label key={code}><input type="checkbox" name="departments" value={code} onChange={()=>setError('')}/>{name}</label>)}
              </fieldset>
              <label className={s.consent}><input type="checkbox" name="contact" required/>Autorizo a equipe comercial do ORBE a usar estes dados para entrar em contato sobre a proposta.</label>
              {error&&<p className={s.error} role="alert">{error}</p>}
              <button type="submit" className={s.primary}>{busy?'Registrando…':'Enviar pedido de proposta'}<Icon name="arrow" size={19}/></button>
            </fieldset>
          </form>}
        </div>
      </div>
    </section>
    <section id="duvidas" className={s.questions}>
      <div><span className={s.kicker}>Dúvidas frequentes</span><h2>Antes de <em>começar.</em></h2></div>
      <div>
        <details><summary>Posso solicitar apenas um departamento?</summary><p>Sim. Selecione as áreas de que precisa. A equipe comercial avalia a cobertura e os serviços para cada CNPJ.</p></details>
        <details><summary>Como acompanho uma solicitação?</summary><p>Entre no <a href="/portal">Portal do cliente</a>, escolha o escritório e abra Protocolos. Os arquivos liberados ficam em Entregas.</p></details>
        <details><summary>Onde envio documentos das empresas?</summary><p>Use Nova solicitação no portal autenticado. O formulário comercial é exclusivo para pedidos de proposta.</p></details>
        <details><summary>Como acesso o sistema do escritório?</summary><p>Use <a href="/inicio">Entrar no ERP</a> com o e-mail cadastrado pelo administrador do escritório.</p></details>
      </div>
    </section>
    <footer className={s.footer}><a href="#topo" aria-label="Voltar ao topo"><img width="95" height="39" alt="ORBE" src="/orbe-logo.png"/></a>
      <a href="#proposta">Pedir proposta</a><a href="/portal">Portal do cliente ↗</a><a href="/inicio">Entrar no ERP</a>
    </footer>
  </main>;
}
