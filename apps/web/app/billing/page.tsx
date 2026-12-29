'use client';
import { displayDate as date } from '@/lib/display-labels';
import { Records, RecordTable } from '@/components/record-list';
import { modules } from '@/lib/navigation';
import { PageHeading, Sections } from '@/components/workspace';

import { useCallback,useEffect,useRef,useState } from 'react';
import { useAuth } from '../../components/auth-provider';
import { apiRequest } from '../../lib/api';
import { formatSaasMetric, saasStatusLabel, saasFeatureLabel, saasDisplayValue } from '../../lib/saas-presentation';
import { saasCellText, saasColumns, saasHeading } from '../../lib/saas-table';

type Row=Record<string,any>;
const money=(c:number,currency='BRL')=>new Intl.NumberFormat('pt-BR',{style:'currency',currency}).format((Number(c)||0)/100);
function Table({rows,currency='BRL'}:{rows:Row[];currency?:string}){
  return <Records name="itens da fatura" rows={rows} keys={saasColumns(rows)} heading={saasHeading} empty="Sem itens."
    format={(k,row)=>k.endsWith('_cents')?formatSaasMetric(row[k],'money',typeof row.currency==='string'?row.currency:currency):saasDisplayValue(k,row)??saasCellText(row[k])}/>;
}
export default function BillingPage(){
 const auth=useAuth();
 const [tenant,setTenant]=useState("");
 const [members,setMembers]=useState<Row[]|null>(null);
 const [error,setError]=useState("");
 const [actionBusy,setActionBusy]=useState(false);
 const [draftDirty,setDraftDirty]=useState(false);
 useEffect(()=>{
   let active=true;
   if(!auth.authenticated){setMembers(null);setTenant("");return;}
   setError("");
   void (async()=>{try{const me=await apiRequest<{memberships:Row[]}>("/me",await auth.getAccessToken());
     if(!active)return;setMembers(me.memberships);setTenant(current=>me.memberships.some(member=>member.tenantId===current)?current:me.memberships[0]?.tenantId??"");
   }catch(e){if(active){setMembers(null);setTenant("");setError(e instanceof Error?e.message:"Falha ao carregar escritórios.");}}})();
   return ()=>{active=false;};
 },[auth.authenticated,auth.getAccessToken]);
 function changeOffice(next:string){
   if(next===tenant||actionBusy)return;
   if(draftDirty&&!window.confirm("Há alterações não salvas. Trocar de escritório e descartar somente este rascunho?"))return;
   setDraftDirty(false);setTenant(next);
 }
 if(!auth.authenticated)return <main className="management-shell"><h1>{modules.billing.title}</h1><button onClick={()=>void auth.login()}>Entrar</button></main>;
 return <main className="management-shell saas-shell"><PageHeading id="billing"/>
  <div className="management-toolbar"><label>Escritório<select value={tenant} disabled={!members||actionBusy} onChange={e=>changeOffice(e.target.value)}>
   {(members??[]).map(m=><option key={m.tenantId} value={m.tenantId}>{m.legalName}</option>)}
  </select></label></div>
  {error?<div className="management-alert error" role="alert">{error}</div>:!members?<p role="status">Carregando escritórios...</p>:!tenant?<p>Nenhum escritório vinculado ao usuário.</p>:
   <BillingOffice key={tenant} tenant={tenant} onBusy={setActionBusy} onDraftChange={setDraftDirty}/> }

 </main>;
}

// Keep all loaded information and unsaved inputs within the authorized office.
function BillingOffice({tenant,onBusy,onDraftChange}:{tenant:string;onBusy:(busy:boolean)=>void;onDraftChange:(dirty:boolean)=>void}){
 const {getAccessToken}=useAuth();
 const [subscription,setSubscription]=useState<Row|null>(null);const [invoices,setInvoices]=useState<Row[]>([]);const [plans,setPlans]=useState<Row[]>([]);const [usage,setUsage]=useState<Row[]>([]);const [methods,setMethods]=useState<Row[]>([]);const [availableAddons,setAvailableAddons]=useState<Row[]>([]);const [activeAddons,setActiveAddons]=useState<Row[]>([]);const [selectedAddon,setSelectedAddon]=useState('');const [addonQty,setAddonQty]=useState('1');const [invoiceDetails,setInvoiceDetails]=useState<Row|null>(null);const [selectedPlan,setSelectedPlan]=useState('');const [tokenRef,setTokenRef]=useState('');const [brand,setBrand]=useState('');const [last4,setLast4]=useState('');const [error,setError]=useState('');const [message,setMessage]=useState('');const [busy,setBusy]=useState(false);
 const [loadStatus,setLoadStatus]=useState<"loading"|"ready"|"error">("loading");
 const revision=useRef(0);
 const actionLock=useRef(false);
 useEffect(()=>{onDraftChange(Boolean(selectedPlan||selectedAddon||addonQty!=="1"||tokenRef||brand||last4));},[selectedPlan,selectedAddon,addonQty,tokenRef,brand,last4,onDraftChange]);
 const req=useCallback(async<T,>(path:string,method="GET",body?:unknown,key?:string)=>{const token=await getAccessToken();return apiRequest<T>(path,token,{tenantId:tenant,method,body,idempotencyKey:key});},[getAccessToken,tenant]);
 const refresh=useCallback(async()=>{
   const requestRevision=++revision.current;setError("");setLoadStatus("loading");
   try{
     const [s,i,p,u,m,a,aa]=await Promise.all([req<Row|null>("/tenants/current/billing/subscription"),req<Row[]>("/tenants/current/billing/invoices"),req<Row[]>("/tenants/current/billing/plans"),req<Row[]>("/tenants/current/billing/usage"),req<Row[]>("/tenants/current/billing/payment-methods"),req<Row[]>("/tenants/current/billing/addons"),req<Row[]>("/tenants/current/billing/addons/active")]);
     if(requestRevision!==revision.current)return;
     setSubscription(s);setInvoices(i);setPlans(p);setUsage(u);setMethods(m);setAvailableAddons(a);setActiveAddons(aa);setLoadStatus("ready");
   }catch(e){if(requestRevision===revision.current){setError(e instanceof Error?e.message:"Não foi possível carregar o faturamento.");setLoadStatus("error");}}
 },[req]);
 useEffect(()=>{void refresh();return()=>{revision.current++;};},[refresh]);
 async function act(fn:()=>Promise<unknown>,ok="Operação concluída."){
   if(actionLock.current||busy||loadStatus!=="ready")return;
   actionLock.current=true;
   onBusy(true);setBusy(true);setError("");setMessage("");
   try{await fn();setMessage(ok);await refresh();}catch(e){setError(e instanceof Error?e.message:"Falha na operação.");}finally{actionLock.current=false;setBusy(false);onBusy(false);}
 }
 return <>
  <div className="management-toolbar"><button disabled={busy||loadStatus==="loading"} onClick={()=>void refresh()}>Atualizar</button></div>
  {error&&<div className="management-alert error" role="alert">{error}</div>}{message&&<div className="management-alert success" role="status">{message}</div>}
  {loadStatus==="loading"&&<p role="status">Carregando faturamento do escritório selecionado...</p>}
  {loadStatus==="error"&&<p>Os dados não estão disponíveis. Atualize para tentar novamente.</p>}
  {loadStatus==="ready"&&
  <Sections id="billing">
  <section className="management-card"><h2>Assinatura atual</h2>{subscription?<div className="saas-summary"><div><small>PLANO</small><strong>{subscription.plan_name}</strong></div><div><small>STATUS</small><strong>{saasStatusLabel(subscription.status)}</strong></div><div><small>VALOR DO PLANO</small><strong>{money(subscription.launch_cents&&subscription.billed_months<=6?subscription.launch_cents:subscription.amount_cents,subscription.currency)} / {subscription.billing_interval==='year'?'ano':'mês'}</strong></div><div><small>PRÓXIMA DATA</small><strong>{date(subscription.current_period_end)}</strong></div><div><small>USUÁRIOS</small><strong>{subscription.max_users}</strong></div><div><small>CNPJs</small><strong>{subscription.max_client_accounts}</strong></div></div>:<p className="management-muted">Ainda não há assinatura provisionada para este escritório. Entre em contato com a ORBE para ativar um plano.</p>}
   {subscription?.launch_cents&&subscription.billed_months<=6&&<p>Oferta de lançamento · mensalidade {subscription.billed_months} de 6. A partir do 7º mês, {money(subscription.amount_cents)} por mês, mais eventuais adicionais.</p>}
   {subscription?.pix_state&&<div className="saas-top-space">
    <h3>Pix Automático</h3>
    <p>{{pending:'Aguardando autorização do banco',approved:'Autorização ativa',canceling:'Cancelamento solicitado ao banco',canceled:'Autorização encerrada',review:'Em conferência',creating:'Em preparação'}[String(subscription.pix_state)]}</p>
    {subscription.pix_last&&<p>Última mensalidade · {{queued:'Na fila',sending:'Em conferência no banco',scheduled:'Enviada ao banco',paid:'Paga',canceled:'Cobrança encerrada',review:'Requer conferência'}[String(subscription.pix_last)]}</p>}
    {['pending','approved','review'].includes(subscription.pix_state)&&<button className="saas-danger" disabled={busy} onClick={()=>{
      if(window.confirm('Cancelar os próximos débitos automáticos e manter a assinatura? Confira no banco os pagamentos já agendados.'))
        void act(()=>req('/tenants/current/billing/pix/cancel','POST',{}),'Cancelamento solicitado. A assinatura continua vigente.');
    }}>Cancelar Pix Automático</button>}
   </div>}
   {subscription&&<div className="management-form saas-top-space"><label className="work-field"><span>Plano</span><select value={selectedPlan} onChange={e=>setSelectedPlan(e.target.value)}><option value="">Solicitar alteração de plano</option>{plans.map(p=><option key={p.version_id} value={p.version_id}>{p.name} · {money(p.amount_cents,p.currency)} / {p.billing_interval==='year'?'ano':'mês'}</option>)}</select></label><div className="work-actions"><button disabled={busy||!selectedPlan} onClick={()=>void act(()=>req('/tenants/current/billing/change-plan','POST',{planVersionId:selectedPlan}),'Alteração de plano agendada para o próximo ciclo.')}>Solicitar alteração</button><button className="saas-danger" disabled={busy||subscription.cancel_at_period_end} onClick={()=>void act(()=>req('/tenants/current/billing/cancel','POST',{atPeriodEnd:true}),'Cancelamento agendado para o fim do período.')}>Cancelar ao fim do período</button></div></div>}
  </section>
  <>{!activeAddons.length&&(!subscription||!availableAddons.length)&&<p>Sem adicionais disponíveis ou contratados.</p>}
  {subscription&&availableAddons.length>0&&<section className="management-card"><h2>Adicionais disponíveis</h2>{subscription.pix_state==='approved'&&<p>Faturas com adicionais exigem pagamento separado. O Pix Automático cobre apenas o plano contratado.</p>}<div className="management-form"><label className="work-field"><span>Adicional</span><select value={selectedAddon} onChange={e=>setSelectedAddon(e.target.value)}><option value="">Selecione um adicional</option>{availableAddons.map(a=><option key={a.version_id} value={a.version_id}>{a.name} · {money(a.amount_cents,a.currency)} / {a.billing_interval==='year'?'ano':'mês'}</option>)}</select></label><label className="work-field"><span>Quantidade</span><input type="number" min="1" value={addonQty} onChange={e=>setAddonQty(e.target.value)} /></label><div className="work-actions"><button disabled={busy||!selectedAddon} onClick={()=>void act(()=>req('/tenants/current/billing/addons','POST',{addonVersionId:selectedAddon,quantity:Number(addonQty)}),'Adicional incluído. A cobrança será considerada no próximo ciclo.')}>Adicionar ao plano</button><button type="button" className="cancel-draft" disabled={busy} onClick={()=>{setAddonQty('1')}}>Cancelar edição</button></div></div></section>}
  {activeAddons.length>0&&<section className="management-card"><h2>Adicionais contratados</h2><RecordTable name="adicionais" rows={activeAddons} columns={[
    {label:'Adicional',text:a=>String(a.name??'—')},
    {label:'Quantidade',text:a=>String(a.quantity??'—')},
    {label:'Preço unitário',text:a=>money(a.amount_cents,a.currency)+' / '+(a.billing_interval==='year'?'ano':'mês'),sort:a=>a.amount_cents??''},
  ]} actions={a=><button className="saas-inline" disabled={busy} onClick={()=>void act(()=>req(`/tenants/current/billing/addons/${a.subscription_addon_id}/remove`,'POST',{}),'Adicional removido para o próximo ciclo.')}>Remover</button>}/></section>}
  </>
  <section className="management-card"><h2>Faturas</h2>{!invoices.length?<p className="management-muted">Nenhuma fatura emitida.</p>:<RecordTable name="faturas" rows={invoices} columns={[
    {label:'Número',text:i=>String(i.invoice_number??'—')},
    {label:'Período',text:i=>date(i.period_start)+' – '+date(i.period_end),sort:i=>i.period_start??''},
    {label:'Vencimento',text:i=>date(i.due_date),sort:i=>i.due_date??''},
    {label:'Situação',text:i=>saasStatusLabel(i.status)},
    {label:'Total',text:i=>money(i.total_cents,i.currency),sort:i=>i.total_cents??''},
    {label:'Pago',text:i=>money(i.paid_cents,i.currency),sort:i=>i.paid_cents??''},
  ]} actions={i=>['open','overdue'].includes(i.status)&&(!i.pix_state||i.pix_state==='canceled')?<button className="saas-inline" disabled={busy} onClick={()=>void act(async()=>{const a=await req<Row>(`/tenants/current/billing/invoices/${i.id}/checkout`,'POST',{},`billing-${i.id}-${Date.now()}`);if(a.checkout_url)window.location.assign(a.checkout_url);else setMessage('Tentativa de pagamento registrada. Aguarde a confirmação da ORBE.');},'Checkout preparado.')}>Pagar</button>:<button className="saas-inline" onClick={()=>void act(async()=>setInvoiceDetails(await req<Row>(`/tenants/current/billing/invoices/${i.id}`)),'Detalhes carregados.')}>Detalhes</button>}/>}{invoiceDetails&&<div className="saas-top-space"><h3>{invoiceDetails.invoice_number} · Detalhes</h3><p>Status: {saasStatusLabel(invoiceDetails.status)} · Total: {money(invoiceDetails.total_cents,invoiceDetails.currency)}</p><Table rows={invoiceDetails.lines??[]} currency={invoiceDetails.currency??"BRL"}/>{invoiceDetails.taxDocument&&<p>Documento fiscal: {saasStatusLabel(invoiceDetails.taxDocument.status)} · Nº {invoiceDetails.taxDocument.document_number??'pendente'}</p>}</div>}</section>
  <section className="management-card"><h2>Consumo contratado</h2><RecordTable name="consumo" rows={usage} columns={[
    {label:'Métrica',text:u=>saasFeatureLabel(u.feature_code)},
    {label:'Competência',text:u=>date(u.month),sort:u=>u.month??''},
    {label:'Quantidade',text:u=>String(u.quantity??'—')},
    {label:'Eventos',text:u=>String(u.events??'—')},
    {label:'Faturados',text:u=>String(u.billed_events??'—')},
  ]}/></section>
  <section className="management-card"><h2>Formas de pagamento</h2><p className="management-muted">Nesta versão, as cobranças são realizadas por fatura e checkout hospedado. Não há débito automático recorrente por cartão. O ORBE não armazena número de cartão nem CVV.</p>{subscription?.provider_code==='mercado_pago'&&<><p className="management-muted">Se o provedor fornecer uma referência tokenizada, ela pode ser guardada de forma criptografada para integração futura; seu cadastro não ativa cobranças automáticas.</p><div className="management-form"><label className="work-field"><span>Referência de pagamento</span><input value={tokenRef} onChange={e=>setTokenRef(e.target.value)} placeholder="Referência/token opaco do provedor"/></label><label className="work-field"><span>Bandeira (opcional)</span><input value={brand} onChange={e=>setBrand(e.target.value)} /></label><label className="work-field"><span>Últimos 4 dígitos</span><input value={last4} onChange={e=>setLast4(e.target.value)} maxLength={4} /></label><div className="work-actions"><button disabled={busy||tokenRef.trim().length<4} onClick={()=>void act(()=>req('/tenants/current/billing/payment-methods','POST',{providerCode:'mercado_pago',providerMethodRef:tokenRef,methodType:'card',brand,last4}),'Referência tokenizada registrada.')}>Registrar referência tokenizada</button><button type="button" className="cancel-draft" disabled={busy} onClick={()=>{setTokenRef('');setBrand('');setLast4('')}}>Cancelar edição</button></div></div></>}{methods.length>0&&<RecordTable name="formas de pagamento" rows={methods} columns={[
    {label:'Provedor',text:m=>String(saasDisplayValue("provider_code",m)??m.provider_code??'—')},
    {label:'Tipo',text:m=>String(m.method_type??'—')},
    {label:'Bandeira',text:m=>String(m.brand??'—')},
    {label:'Final',text:m=>String(m.last4??'—')},
    {label:'Situação',text:m=>saasStatusLabel(m.status)},
  ]} actions={m=><button className="saas-inline" disabled={busy} onClick={()=>void act(()=>req(`/tenants/current/billing/payment-methods/${m.id}/revoke`,'POST',{}),'Forma de pagamento revogada.')}>Revogar</button>}/>}</section>
  </Sections>
  }
 </>;
}
