'use client';
import { useSearchParams } from 'next/navigation';
import { useEffect,useState } from 'react';
import { useAuth } from './auth-provider';
import { apiRequest } from '../lib/api';
import { actions, type ActionKey } from '../lib/department-actions';

type Prefs=Record<string,string>;
export type Office={id:string;name:string;cnpj:string;revision:number;preferences:Prefs};
type Data={offices:Office[];employers:{id:string;establishmentId:string;code:string}[];partners:{id:string;employerId:string;code:string}[]};
const endpoint='/tenants/current/calculation-defaults';
export function withDefaults(key:ActionKey,office?:Office) {
  const body=structuredClone(actions[key].body);
  if(!office) return body;
  const p=office.preferences;
  if('establishmentId' in body)body.establishmentId=office.id;
  for(const name of ['employerId','categoryCode','regimeCode'])if(name in body && p[name])body[name]=p[name];
  if(key==='fiscalCalculate'||key==='fiscalFromBatch'){
    if(p.fiscalPack)body.rulePackCode=p.fiscalPack;
    if(p.ruleCode&&key==='fiscalCalculate')(body.items as Prefs[])[0]!.ruleCode=p.ruleCode;
    if(p.jurisdictionType && p.jurisdictionCode)body.jurisdiction={type:p.jurisdictionType,code:p.jurisdictionCode};
  }
  if(['payrollCalculate','payrollSpecial','partnerPay'].includes(key)&&p.payrollPack)body.rulePackCode=p.payrollPack;
  if(key==='fiscalFromBatch'&&p.taxCode)body.taxCode=p.taxCode;
  if(key==='accountingPayrollPost'||key==='accountingFiscalPost'){
    for(const field of Object.keys(body)){
      if(field.endsWith('Account')||field.endsWith('AccountCode'))body[field]=p[field]??'';
    }
  }
  if(key==='accountingJournal'){
    const lines=body.lines as Prefs[];
    if(p.debitAccount)lines[0]!.accountCode=p.debitAccount;
    if(p.creditAccount)lines[1]!.accountCode=p.creditAccount;
  }
  if(key==='partnerPay'){
    const item=(body.employees as Prefs[])[0]!;
    item.employeeId=p.partnerId??'';
    item.grossCents=p.proLaboreCents??'0';
  }
  if(key==='payrollSpecial'&&p.terminationCode)(body.employees as Prefs[])[0]!.terminationCode=p.terminationCode;
  return body;
}

export function OfficeDefaults({tenant,busy,onSelect,selectedId,onSaving,department}:{department?:'payroll'|'accounting'|'fiscal';selectedId?:string;onSaving?:(busy:boolean)=>void;tenant:string;busy:boolean;onSelect:(o?:Office)=>void}){
  const auth=useAuth();
  const params=useSearchParams();
  const [panelOpen,setPanelOpen]=useState(!!selectedId||params.get('defaults')==='open');
  const [data,setData]=useState<Data>();
  const [active,setActive]=useState<Office>();
  const [draft,setDraft]=useState<Prefs>({});
  const [saving,setSaving]=useState(false);
  const [message,setMessage]=useState('');
  const [amount,setAmount]=useState('');
  const storageKey='orbe:office:'+tenant;
  function choose(office?:Office){
    setActive(office);setDraft(office?.preferences??{});onSelect(office);setMessage('');
    setAmount(office?.preferences.proLaboreCents?(Number(office.preferences.proLaboreCents)/100).toFixed(2).replace('.',','):'');
    if(office)localStorage.setItem(storageKey,office.id);else localStorage.removeItem(storageKey);
  }
  useEffect(()=>{
    if(!tenant)return;
    let active=true;
    void auth.getAccessToken().then(token=>apiRequest<Data>(endpoint,token,{tenantId:tenant})).then(response=>{
      if(!active)return;
      setData(response);
      const saved=response.offices.find(o=>o.id===(selectedId??localStorage.getItem(storageKey)));
      if(saved)choose(saved);
    }).catch(()=>{if(active)setMessage('Configuração indisponível. Confira a conexão e as permissões para editar os padrões da empresa.');});
    return ()=>{active=false;};
  },[tenant,selectedId]);
  async function save(){
    if(!active)return;
    setSaving(true);onSaving?.(true);setMessage('');
    try{
      const preferences=Object.fromEntries(Object.entries(draft).filter(([k,v])=>k!=='proLaboreCents' && v.trim()));
      if(department&&department!=='payroll'){
        if(draft.proLaboreCents)preferences.proLaboreCents=draft.proLaboreCents;
      }else if(amount.trim()){
        if(!/^\d+([,.]\d{1,2})?$/.test(amount.trim()))throw new Error('Use reais sem separador de milhares, como 2500,00.');
        const [whole,part='']=amount.trim().split(/[,.]/);
        preferences.proLaboreCents=String(BigInt(whole!)*100n+BigInt(part.padEnd(2,'0')));
      }
      const result=await apiRequest<Pick<Office,'revision'|'preferences'>>(endpoint,await auth.getAccessToken(),{
        tenantId:tenant,method:'PUT',body:{establishmentId:active.id,revision:active.revision,preferences}});
      const next={...active,...result};
      setData(prev=>prev&&({...prev,offices:prev.offices.map(o=>o.id===next.id?next:o)}));
      choose(next);setMessage('Padrões salvos para esta empresa.');
    }catch(e){setMessage(e instanceof Error?e.message:'Não foi possível salvar.');}
    finally{setSaving(false);onSaving?.(false);}
  }
  function field(name:string,label:string){
    return <label className="engine-label">{label}<input maxLength={80} value={draft[name]??''}
      onChange={e=>setDraft({...draft,[name]:e.target.value})}/></label>;
  }
  return <details className="engine-card" open={panelOpen} onToggle={e=>setPanelOpen(e.currentTarget.open)}>
    <summary style={{cursor:'pointer',fontWeight:700}}>Configurações de cálculo · {active?.name??'Selecionar empresa'}</summary>
    <p>Escolher outra empresa ou salvar redefine o formulário atual. Alterar um lançamento não muda o padrão.</p>
    <fieldset disabled={saving||busy} style={{border:0,padding:0,minWidth:0}}>
    {!selectedId&&<label className="engine-label">Empresa e CNPJ<select value={active?.id??''} onChange={e=>choose(data?.offices.find(o=>o.id===e.target.value))}>
      <option value="">Sem padrão</option>{data?.offices.map(o=><option key={o.id} value={o.id}>{o.name} · {o.cnpj}</option>)}</select></label>}
    {data&&!data.offices.length&&<p>Cadastre um estabelecimento ativo em Administração → Carteira antes de salvar padrões.</p>}
    {active&&<>
      {(!department||department==='payroll')&&<>
      <h3>Folha e pró-labore</h3>
      <div className="engine-department-grid">
        <label className="engine-label">Empregador<select value={draft.employerId??''} onChange={e=>{setDraft({...draft,employerId:e.target.value,partnerId:''});setAmount('');}}>
        <option value="">Escolher</option>{data?.employers.filter(e=>e.establishmentId===active.id).map(e=><option key={e.id} value={e.id}>{e.code}</option>)}</select></label>
        <label className="engine-label">Sócio (matrícula)<select value={draft.partnerId??''} onChange={e=>{setDraft({...draft,partnerId:e.target.value});setAmount('');}}>
        <option value="">Escolher</option>{data?.partners.filter(e=>e.employerId===draft.employerId).map(e=><option key={e.id} value={e.id}>{e.code}</option>)}</select></label>
        <label className="engine-label">Pró-labore mensal (R$)<input disabled={!draft.partnerId} inputMode="decimal" value={amount} onChange={e=>setAmount(e.target.value)}/></label>
        {field('advancePercent','Adiantamento salarial (% de 0 a 100)')}
        {field('payrollPack','Código do pacote de folha')}{field('categoryCode','Categoria laboral')}{field('terminationCode','Perfil de rescisão')}
      </div>
      <p>Cadastre o sócio com a categoria PRO_LABORE. As alíquotas e incidências vêm do pacote aprovado.</p>
      </>}
      {(!department||department==='fiscal')&&<>
      <h3>Apuração fiscal</h3>
      <div className="engine-department-grid">
        {field('fiscalPack','Código do pacote fiscal')}{field('regimeCode','Regime tributário')}{field('ruleCode','Regra fiscal')}
        <label className="engine-label">Jurisdição<select value={draft.jurisdictionType??''} onChange={e=>setDraft({...draft,jurisdictionType:e.target.value})}>
          <option value="">Escolher</option><option value="FEDERAL">Federal</option><option value="STATE">Estadual</option><option value="MUNICIPAL">Municipal</option></select></label>
        {field('issCity','Município do ISS (código IBGE)')}
        {field('electronicBookState','UF do livro eletrônico (ex. SP)')}
        {field('electronicBookCode','Obrigação estadual do livro (código)')}
        {field('jurisdictionCode','Código da jurisdição')}{field('taxCode','Tributo para lote validado')}
      </div></>}
      {(!department||department==='accounting')&&<>
      <h3>Contas para lançamentos</h3>
      <div className="engine-department-grid">
        {field('debitAccount','Conta de débito')}{field('creditAccount','Conta de crédito')}
      </div>
      <details>
        <summary style={{cursor:'pointer'}}>Contabilização de tributos, créditos e folha</summary>
        <p>Preencha os códigos do plano de contas. Revise os lançamentos antes de aprovar.</p>
        <div className="engine-department-grid">
          {field('debitAccountCode','Imposto devido · débito')}{field('creditAccountCode','Imposto devido · crédito')}
          {field('creditDebitAccountCode','Saldo a recuperar · débito')}{field('creditCreditAccountCode','Saldo a recuperar · crédito')}
          {field('advanceAccount','Adiantamentos a empregados')}{field('salaryExpenseAccount','Despesa de remuneração')}
          {field('employerChargeExpenseAccount','Despesa de encargos patronais')}{field('netPayableAccount','Líquido a pagar')}
          {field('deductionsPayableAccount','Descontos e retenções')}{field('employerChargesPayableAccount','Encargos a recolher')}
        </div>
      </details></>}
      <div className="engine-actions"><button type="button" onClick={()=>void save()}>Salvar como padrão</button>
      <button type="button" className="secondary" onClick={()=>choose(active)}>Desfazer alterações</button></div>
    </>}
    </fieldset>{message&&<p role="status">{message}</p>}
  </details>;
}
