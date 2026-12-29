'use client';
import {useEffect,useRef,useState,type FormEvent} from 'react';
import {AuthProvider,useAuth} from '../../components/auth-provider';
import {Icon} from '../../components/icon';
import {apiRequest} from '../../lib/api';
import s from './public.module.css';

const fallback=[
  {code:'pix-essencial',name:'Essencial',cents:9990,regularCents:14990,months:6,users:2,companies:10,gb:10},
  {code:'pix-profissional',name:'Profissional',cents:19990,regularCents:29990,months:6,users:5,companies:30,gb:30},
  {code:'pix-escritorio',name:'Escritório',cents:39990,regularCents:59990,months:6,users:10,companies:75,gb:100},
  {code:'pix-enterprise',name:'Enterprise',cents:79990,regularCents:99990,months:6,users:20,companies:150,gb:250}
];
type Plan=typeof fallback[number];
type Catalog={automatic?:boolean;mode:'off'|'sandbox'|'production';plans:Plan[]};
type Order={automatic?:boolean;txid:string;status:'pending'|'expired'|'active'|'simulated'|'review';tenantId?:string;description:string;cents:number;expiresAt:string;pix?:string};
const money=(cents:number)=>(cents/100).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
const endpoint='/checkout/pix';
const key=(p:Plan)=>'orbe.pix.launch.'+p.code;
function Checkout({plan,enabled,automatic}:{plan:Plan;enabled:boolean;automatic?:boolean}){
  const auth=useAuth();
  const [order,show]=useState<Order>();
  const [busy,lock]=useState(false),[message,notify]=useState(''),[qr,image]=useState('');
  const [time,tick]=useState(()=>Date.now());
  const [resume,setResume]=useState(()=>sessionStorage.getItem(key(plan))??'');
  const checking=useRef(false);
  const valid=order?.status==='pending'&&new Date(order.expiresAt).getTime()>time;
  function receive(next:Order){
    show(next);notify('');
    if(next.status==='pending'){
      sessionStorage.setItem(key(plan),next.txid);
      setResume(next.txid);
    }else{
      sessionStorage.removeItem(key(plan));setResume('');
      if(next.status==='active'&&next.tenantId){
        localStorage.setItem('orbe.activeTenant',next.tenantId);
        window.location.assign('/inicio');
      }
    }
  }
  async function check(id:string){
    if(!id||checking.current)return;
    checking.current=true;
    try{
      const token=await auth.getAccessToken();
      receive(await apiRequest<Order>(endpoint+'/'+encodeURIComponent(id)+'/check',token,{method:'POST'}));
    }catch{notify('Não foi possível verificar o Pix. Se já pagou, aguarde a confirmação e não pague novamente.');}
    finally{checking.current=false;}
  }
  useEffect(()=>{
    if(!auth.authenticated||!resume)return;
    if(!order)void check(resume);
    const timer=setInterval(()=>{tick(Date.now());void check(resume);},16000);
    return ()=>clearInterval(timer);
  },[auth.authenticated,resume]);
  useEffect(()=>{
    let active=true;image('');
    if(order?.pix)void import('qrcode').then(module=>module.default.toDataURL(order.pix!,{width:300,margin:4}))
      .then(data=>{if(active)image(data);}).catch(()=>{if(active)notify('Use o código Pix Copia e Cola abaixo.');});
    return ()=>{active=false;};
  },[order?.pix]);
  async function start(e:FormEvent<HTMLFormElement>){
    e.preventDefault();if(busy)return;
    const data=new FormData(e.currentTarget);
    lock(true);notify('');
    try{
      const token=await auth.getAccessToken();
      receive(await apiRequest<Order>(endpoint,token,{method:'POST',body:{
        automatic:data.get('automatic')==='on',plan:plan.code,cents:plan.cents,cnpj:data.get('cnpj'),legalName:data.get('legalName')
      }}));
    }catch(e){notify(e instanceof Error?e.message:'Falha ao solicitar cobrança.');}
    finally{lock(false);}
  }
  if(!auth.authenticated)return <>
    <p>Entre com seu e-mail verificado para vincular o novo escritório à sua conta antes do pagamento.</p>
    <button type="button" className={s.primary} onClick={()=>void auth.register()}>Criar conta</button>
    <button type="button" onClick={()=>void auth.login()}>{enabled?'Entrar para pagar':'Já tenho conta'}</button>
    <p>Confirme seu e-mail para continuar. A criação da conta é gratuita.</p>
  </>;
  return <>
    {!enabled&&<p role="status">Você entrou na sua conta. A assinatura aguarda a disponibilidade do Pix.</p>}
    {enabled&&!order&&!resume&&<form onSubmit={start}>
      <label>Razão social<input name="legalName" autoComplete="organization" minLength={2} maxLength={100} required/></label>
      <label>CNPJ do novo escritório<input name="cnpj" autoComplete="off" placeholder="00.000.000/0000-00" minLength={14} maxLength={18} required/></label>
      <p>O Pix inclui razão social, CNPJ e data. A primeira mensalidade ativa o escritório na sua conta após a confirmação do Inter. Por padrão, as próximas mensalidades serão faturadas sem débito automático.</p>
      {automatic&&<label><input style={{width:'auto'}} type="checkbox" name="automatic"/> Escolher Pix Automático de valor variável. Do 2º ao 6º mês, {money(plan.cents)} por mês. A partir do 7º mês, {money(plan.regularCents)} por mês. Se definir um limite no banco, escolha ao menos {money(plan.regularCents)}. Confirme a autorização no banco junto com o primeiro pagamento. Você pode cancelar em Assinatura.</label>}
      <button className={s.primary} disabled={busy}>{busy?'Gerando cobrança…':'Gerar QR Code · '+money(plan.cents)}</button>
    </form>}
    {order&&<p>{order.description}</p>}
    {order?.automatic&&<p>Pix Automático · Confira no banco a autorização de valor variável e o primeiro pagamento de {money(order.cents)}.</p>}
    {order?.status==='pending'&&<>
      {valid&&order.pix?<div className={s.qr}>
        {qr&&<img src={qr} alt="QR Code da cobrança Pix" width="234" height="234"/>}
        <b>Pix de {money(order.cents)} · válido até {new Date(order.expiresAt).toLocaleTimeString('pt-BR')}</b>
        <label>Pix Copia e Cola<input readOnly value={order.pix} onFocus={e=>e.target.select()}/></label>
        <button className={s.primary} onClick={()=>navigator.clipboard.writeText(order.pix!).then(()=>notify('Código copiado.')).catch(()=>notify('Selecione o código e copie manualmente.'))}>Copiar código Pix</button>
        <p>Confira o beneficiário e o valor no banco antes de pagar.</p>
      </div>:<p>Consultando a cobrança no Inter. Aguarde antes de gerar outro Pix.</p>}
    </>}
    {resume&&<p role="status">Verificação automática em andamento. <button type="button" onClick={()=>void check(resume)}>Verificar agora</button></p>}
    {order?.status==='active'&&<a href="/inicio">Pagamento confirmado · Abrir o ERP</a>}
    {order?.status==='simulated'&&<p>Simulação concluída. Nenhum acesso de produção foi ativado.</p>}
    {order?.status==='review'&&<p>Pedido em conferência. Entre em contato com o atendimento antes de pagar novamente.</p>}
    {order?.status==='expired'&&<button onClick={()=>show(undefined)}>Pix expirado · Gerar nova cobrança</button>}
    {message&&<p role="status">{message}</p>}
  </>;
}

export function PixPlans(){
  const [catalog,set]=useState<Catalog>({mode:'off',plans:fallback});
  const [chosen,choose]=useState('');
  const dialog=useRef<HTMLDialogElement>(null);
  const selected=catalog.plans.find(p=>p.code===chosen);
  useEffect(()=>{
    const controller=new AbortController();
    const api=process.env.NEXT_PUBLIC_API_URL??'http://localhost:3001/api/v1';
    void fetch(api+endpoint+'/plans',{cache:'no-store',signal:controller.signal}).then(async r=>{
      if(!r.ok)return;
      const result=await r.json() as Catalog;
      if(result.plans.length===4&&result.plans.every(p=>p.months===6&&p.regularCents>p.cents))set(result);
    }).catch(()=>{}).finally(()=>{
      if(!controller.signal.aborted)choose(new URLSearchParams(location.search).get('assinar')?.replace(/^pix-equipe$/,'pix-profissional')??'');
    });
    return ()=>controller.abort();
  },[]);
  useEffect(()=>{if(selected&&!dialog.current?.open)dialog.current?.showModal();},[selected]);
  function change(code:string){
    const url=new URL(location.href);
    if(code)url.searchParams.set('assinar',code);else url.searchParams.delete('assinar');
    history.replaceState(history.state,'',url);choose(code);
  }
  return <section className={s.prices} id="planos">
    <div className={s.priceIntro}>
      <span className={s.kicker}>Oferta de lançamento · Novas assinaturas</span>
      <h2>Seis meses com <em>desconto.</em></h2>
      <p>Fiscal, Pessoal, Contábil e Societário em todos os planos. O conector requer conta própria na SIEG.</p>
    </div>
    <div className={s.plans}>
      {catalog.plans.map(p=><article key={p.code} data-featured={p.code==='pix-profissional'}>
        <span className={s.saving}>{p.code==='pix-profissional'?'Recomendado · ':''}Economize {money((p.regularCents-p.cents)*p.months)}</span>
        <h3>{p.name}</h3>
        <div className={s.offerPrice}><strong>{money(p.cents)}</strong> / mês</div>
        <p className={s.terms}>Por {p.months} meses<br/>Depois, {money(p.regularCents)}/mês</p>
        <ul>{['Até '+p.companies+' empresas',p.users+' usuários',p.gb+' GB para documentos',p.code==='pix-essencial'?'SIEG opcional · + R$ 39,90/mês':'Conector SIEG incluído'].map(text=>
          <li key={text}><Icon name="check" size={18}/>{text}</li>)}</ul>
        <button onClick={()=>change(p.code)}>Escolher {p.name} <Icon name="arrow" size={18}/></button>
      </article>)}
    </div>
    <p className={s.paymentNote}>Pagamento via Pix · {catalog.mode==='production'?'Acesso após confirmação do Banco Inter':catalog.mode==='sandbox'?'Ambiente de testes. Sem cobrança real.':'Integração bancária em configuração. Solicite sua proposta.'}</p>
    <dialog ref={dialog} className={s.pixDialog} aria-labelledby="pix-title" onClose={()=>change('')}>
      {selected&&<>
        <div><b>Pix · Banco Inter</b><button aria-label="Fechar pagamento" onClick={()=>dialog.current?.close()}><Icon name="close"/></button></div>
        <h3 id="pix-title">{selected.name} · {money(selected.cents)}/mês</h3>
        <p>Preço de lançamento nas primeiras {selected.months} mensalidades, incluindo a de hoje. A partir do 7º mês, {money(selected.regularCents)}/mês.</p>
        {catalog.mode==='sandbox'&&<strong>Homologação · Não efetue pagamento real.</strong>}
        {catalog.mode==='off'&&<p>As cobranças via Pix estão em configuração. Você pode pedir uma proposta para até {selected.companies} empresas sem realizar um pagamento.</p>}
        <AuthProvider><Checkout automatic={catalog.automatic} plan={selected} enabled={catalog.mode!=='off'}/></AuthProvider>
        <a href="#proposta" onClick={()=>dialog.current?.close()}>Falar com a equipe comercial</a>
      </>}
    </dialog>
  </section>;
}
