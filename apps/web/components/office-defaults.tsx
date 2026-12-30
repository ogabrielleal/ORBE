'use client';
import { useSearchParams } from 'next/navigation';
import { useEffect,useState } from 'react';
import { useAuth } from './auth-provider';
import { apiRequest } from '../lib/api';
import { actions, type ActionKey } from '../lib/department-actions';
import { regimeChoices, regimeNames, stateChoices, type Choice } from '../lib/choices';
import { withPack, type Pack } from '../lib/company-setup';
import { Picker, useCities } from './picker';
import { CompanySetup } from './company-setup';
import { CompaniesStatus } from './batch-setup';
import type { Context } from '../lib/batch-setup';

type Prefs=Record<string,string>;
export type Office={id:string;name:string;cnpj:string;revision:number;preferences:Prefs;regime?:string|null;state?:string|null;city?:string|null};
type Department='payroll'|'accounting'|'fiscal';
type Options={packs:Pack[];accounts:{code:string;name:string;type:string}[];obligations:string[];categories:string[]};
const none:Options={packs:[],accounts:[],obligations:[],categories:[]};
const codes=(list:string[]):Choice[]=>list.map(value=>({value,text:value}));
// Account types that normally receive each entry. They come first in the list; the others stay available.
const usual:Record<string,string[]>={debitAccountCode:['EXPENSE','COST'],creditAccountCode:['LIABILITY'],creditDebitAccountCode:['ASSET'],creditCreditAccountCode:['EXPENSE','COST'],
  advanceAccount:['ASSET'],salaryExpenseAccount:['EXPENSE','COST'],employerChargeExpenseAccount:['EXPENSE','COST'],netPayableAccount:['LIABILITY'],deductionsPayableAccount:['LIABILITY'],employerChargesPayableAccount:['LIABILITY']};
type Data={departments?:Department[];offices:Office[];employers:{id:string;establishmentId:string;code:string}[];partners:{id:string;employerId:string;code:string}[]};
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

const creditTaxes=['ICMS','IPI','PIS','COFINS','IBS','CBS'];
/** Amount in reais. Keeps what is being typed and stores cents. */
function Reais({label,value,save}:{label:string;value:string;save:(value:string)=>void}){
  const [typed,type]=useState('');
  const cents=(text:string)=>{const [whole='',part='']=text.split(',');return whole||part?String(BigInt(whole||'0')*100n+BigInt(part.padEnd(2,'0'))):'';};
  return <label className="engine-label">{label}<input inputMode="decimal" placeholder="0,00"
    value={cents(typed)===value?typed:value?(BigInt(value)/100n)+','+String(BigInt(value)%100n).padStart(2,'0'):''}
    onChange={e=>{const text=e.target.value;if(/^\d{0,12}(,\d{0,2})?$/.test(text)){type(text);save(cents(text));}}}/></label>;
}

export function OfficeDefaults({tenant,busy,onSelect,selectedId,onSaving,department}:{department?:Department;selectedId?:string;onSaving?:(busy:boolean)=>void;tenant:string;busy:boolean;onSelect:(o?:Office)=>void}){
  const auth=useAuth();
  const params=useSearchParams();
  const [panelOpen,setPanelOpen]=useState(!!selectedId||params.get('defaults')==='open');
  const [data,setData]=useState<Data>();
  const [active,setActive]=useState<Office>();
  const [draft,setDraft]=useState<Prefs>({});
  const [saving,setSaving]=useState(false);
  const [message,setMessage]=useState('');
  const [amount,setAmount]=useState('');
  const [options,setOptions]=useState(none);
  const [setup,openSetup]=useState(false);
  const cities=useCities();
  const shows=(name:Department,from=data)=>(!department||department===name)&&(from?.departments?.includes(name)??true);
  const storageKey='orbe:office:'+tenant;
  function choose(office?:Office,from=data){
    const next:Prefs={...office?.preferences};
    // A single employer or partner needs no choice. It is saved only with the form.
    if(office&&from&&shows('payroll',from)){
      const employers=from.employers.filter(e=>e.establishmentId===office.id);
      if(!next.employerId&&employers.length===1)next.employerId=employers[0]!.id;
      const partners=from.partners.filter(p=>p.employerId===next.employerId);
      if(!next.partnerId&&partners.length===1)next.partnerId=partners[0]!.id;
    }
    setActive(office);setDraft(next);onSelect(office);setMessage('');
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
      if(saved)choose(saved,response);
    }).catch(()=>{if(active)setMessage('Configuração indisponível. Confira a conexão e as permissões para editar os padrões da empresa.');});
    // Without the lists the fields accept typed codes, as before.
    void auth.getAccessToken().then(token=>apiRequest<Options>(endpoint+'/options',token,{tenantId:tenant})).then(lists=>{if(active)setOptions({...none,...lists});}).catch(()=>{});
    return ()=>{active=false;};
  },[tenant,selectedId]);
  async function store(draft:Prefs,registration:Prefs={}){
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
      choose(next);
      if(Object.keys(registration).length)try{
        await apiRequest('/tenants/current/establishments/'+active.id,await auth.getAccessToken(),{tenantId:tenant,method:'PATCH',body:registration});
      }catch(e){throw new Error('Os padrões foram salvos, mas o cadastro da empresa não. '+(e instanceof Error?e.message:''));}
      setMessage('Padrões salvos para esta empresa.');
    }
    finally{setSaving(false);onSaving?.(false);}
  }
  const save=()=>store(draft).catch(e=>setMessage(e instanceof Error?e.message:'Não foi possível salvar.'));
  const set=(name:string,value:string)=>setDraft(old=>({...old,[name]:value}));
  function pick(name:string,label:string,list:readonly Choice[],extra:{free?:boolean;hint?:string;change?:(value:string)=>void}={}){
    return <Picker label={label} value={draft[name]??''} options={list} change={value=>set(name,value)} {...extra}/>;
  }
  function account(name:string,label:string){
    const first=usual[name]??[];
    const list=[...options.accounts].sort((a,b)=>Number(first.includes(b.type))-Number(first.includes(a.type)));
    return pick(name,label,list.map(a=>({value:a.code,text:a.code+' · '+a.name})));
  }
  const packs=(name:string)=>options.packs.filter(p=>p.department===name);
  const own=active?.regime;
  const fiscalPacks=packs('fiscal').sort((a,b)=>Number(b.regime===own)-Number(a.regime===own));
  const packText=(p:Pack):Choice=>({value:p.code,text:p.name,hint:p.regime&&p.department==='fiscal'?regimeNames[p.regime]??p.regime:undefined});
  const fiscalPack=fiscalPacks.find(p=>p.code===draft.fiscalPack),payrollPack=packs('payroll').find(p=>p.code===draft.payrollPack);
  const jurisdiction={FEDERAL:[{value:'BR',text:'BR · Brasil'}],STATE:stateChoices,MUNICIPAL:cities}[draft.jurisdictionType??'']??[];
  const scope:Context={areas:(['fiscal','payroll','accounting'] as const).filter(name=>shows(name)),packs:options.packs,accounts:options.accounts,employers:data?.employers??[]};
  function valueText(name:string,value:string){
    if(name==='issCity'||(name==='jurisdictionCode'&&value.length===7))return cities.find(c=>c.value===value)?.text??value;
    if(name==='regimeCode')return regimeNames[value]??value;
    if(name==='jurisdictionType')return {FEDERAL:'Federal',STATE:'Estadual',MUNICIPAL:'Municipal'}[value]??value;
    if(name==='employerId')return data?.employers.find(e=>e.id===value)?.code??value;
    if(name.endsWith('Pack'))return options.packs.find(p=>p.code===value)?.name??value;
    if(name.endsWith('Account')||name.endsWith('AccountCode')){const found=options.accounts.find(a=>a.code===value);return found?found.code+' · '+found.name:value;}
    return value;
  }
  return <><details className="engine-card" open={panelOpen} onToggle={e=>setPanelOpen(e.currentTarget.open)}>
    <summary style={{cursor:'pointer',fontWeight:700}}>Configurações de cálculo · {active?.name??'Selecionar empresa'}</summary>
    <p>Escolher outra empresa ou salvar redefine o formulário atual. Alterar um lançamento não muda o padrão.</p>
    <fieldset disabled={saving||busy} style={{border:0,padding:0,minWidth:0}}>
    {!selectedId&&<label className="engine-label">Empresa e CNPJ<select value={active?.id??''} onChange={e=>choose(data?.offices.find(o=>o.id===e.target.value))}>
      <option value="">Sem padrão</option>{data?.offices.map(o=><option key={o.id} value={o.id}>{o.name} · {o.cnpj}</option>)}</select></label>}
    {data&&!data.offices.length&&<p>Cadastre um estabelecimento ativo em Administração → Carteira antes de salvar padrões.</p>}
    {active&&<>
      {shows('payroll')&&<>
      <h3>Folha e pró-labore</h3>
      <div className="engine-department-grid">
        <label className="engine-label">Empregador<select value={draft.employerId??''} onChange={e=>{setDraft({...draft,employerId:e.target.value,partnerId:''});setAmount('');}}>
        <option value="">Escolher</option>{data?.employers.filter(e=>e.establishmentId===active.id).map(e=><option key={e.id} value={e.id}>{e.code}</option>)}</select></label>
        <label className="engine-label">Sócio (matrícula)<select value={draft.partnerId??''} onChange={e=>{setDraft({...draft,partnerId:e.target.value});setAmount('');}}>
        <option value="">Escolher</option>{data?.partners.filter(e=>e.employerId===draft.employerId).map(e=><option key={e.id} value={e.id}>{e.code}</option>)}</select></label>
        <label className="engine-label">Pró-labore mensal (R$)<input disabled={!draft.partnerId} inputMode="decimal" value={amount} onChange={e=>setAmount(e.target.value)}/></label>
        <label className="engine-label">Adiantamento salarial (% de 0 a 100)<input inputMode="decimal" maxLength={6} value={draft.advancePercent??''} onChange={e=>set('advancePercent',e.target.value)}/></label>
        {pick('payrollPack','Pacote de folha',packs('payroll').map(packText))}
        {pick('categoryCode','Categoria laboral',codes(options.categories),{free:true})}
        {pick('terminationCode','Perfil de rescisão',codes(payrollPack?.terminations??[]))}
      </div>
      <p>Cadastre o sócio com a categoria PRO_LABORE. As alíquotas e incidências vêm do pacote aprovado.</p>
      </>}
      {shows('fiscal')&&<>
      <h3>Apuração fiscal</h3>
      <div className="engine-actions"><button type="button" className="secondary" aria-haspopup="dialog" onClick={()=>openSetup(true)}>Configurar automaticamente</button></div>
      <div className="engine-department-grid">
        {pick('fiscalPack','Pacote fiscal',fiscalPacks.map(packText),{change:value=>setDraft(withPack(draft,fiscalPacks.find(p=>p.code===value),value)),
          hint:fiscalPack&&own&&fiscalPack.regime!==own?'O cadastro da empresa indica '+(regimeNames[own]??own)+'. Confira o pacote.':undefined})}
        {pick('ruleCode','Regra fiscal',codes([...new Set(fiscalPack?.rules.map(r=>r.code))]))}
        {pick('taxCode','Tributo para lote validado',codes([...new Set(fiscalPack?.rules.flatMap(r=>r.tax?[r.tax]:[]))]))}
        {pick('issCity','Município do ISS',cities,{hint:'Padrão da empresa. Vale o município informado na nota.'})}
        {pick('electronicBookState','UF do livro eletrônico',stateChoices)}
        {pick('electronicBookCode','Obrigação estadual do livro',codes(options.obligations),{free:true})}
      </div>
      <details>
        <summary style={{cursor:'pointer'}}>Regime e jurisdição · {[regimeNames[draft.regimeCode??'']??draft.regimeCode,draft.jurisdictionCode].filter(Boolean).join(' · ')||'não definidos'}</summary>
        <p>O pacote fiscal preenche estes campos. Altere só se o pacote não informar.</p>
        <div className="engine-department-grid">
        {pick('regimeCode','Regime tributário',regimeChoices,{free:true})}
        <label className="engine-label">Jurisdição<select value={draft.jurisdictionType??''} onChange={e=>setDraft({...draft,jurisdictionType:e.target.value,jurisdictionCode:e.target.value==='FEDERAL'?'BR':''})}>
          <option value="">Escolher</option><option value="FEDERAL">Federal</option><option value="STATE">Estadual</option><option value="MUNICIPAL">Municipal</option></select></label>
        {pick('jurisdictionCode','Local da jurisdição',jurisdiction,{free:true})}
        </div>
      </details>
      <details>
        <summary style={{cursor:'pointer'}}>Saldo credor inicial · {draft.openingCreditMonth||'não informado'}</summary>
        <p>Use só se a empresa já tinha crédito antes do primeiro mês apurado no ORBE. Depois disso, o saldo passa de um mês para o outro automaticamente.</p>
        <div className="engine-department-grid">
          <label className="engine-label">Mês em que o saldo começa a valer<input type="month" value={draft.openingCreditMonth??''} onChange={e=>set('openingCreditMonth',e.target.value)}/></label>
          {creditTaxes.map(tax=><Reais key={(active?.id??'')+tax} label={'Saldo de '+tax+' (R$)'} value={draft['openingCredit'+tax+'Cents']??''} save={v=>set('openingCredit'+tax+'Cents',v)}/>)}
        </div>
      </details></>}
      {shows('accounting')&&<>
      <h3>Contas para lançamentos</h3>
      <div className="engine-department-grid">
        {account('debitAccount','Conta de débito')}{account('creditAccount','Conta de crédito')}
      </div>
      <details>
        <summary style={{cursor:'pointer'}}>Contabilização de tributos, créditos e folha</summary>
        <p>Escolha as contas do plano. As mais usadas em cada caso aparecem primeiro. Revise os lançamentos antes de aprovar.</p>
        <div className="engine-department-grid">
          {account('debitAccountCode','Imposto devido · débito')}{account('creditAccountCode','Imposto devido · crédito')}
          {account('creditDebitAccountCode','Saldo a recuperar · débito')}{account('creditCreditAccountCode','Saldo a recuperar · crédito')}
          {account('advanceAccount','Adiantamentos a empregados')}{account('salaryExpenseAccount','Despesa de remuneração')}
          {account('employerChargeExpenseAccount','Despesa de encargos patronais')}{account('netPayableAccount','Líquido a pagar')}
          {account('deductionsPayableAccount','Descontos e retenções')}{account('employerChargesPayableAccount','Encargos a recolher')}
        </div>
      </details></>}
      <div className="engine-actions"><button type="button" onClick={()=>void save()}>Salvar como padrão</button>
      <button type="button" className="secondary" onClick={()=>choose(active)}>Desfazer alterações</button></div>
    </>}
    </fieldset>{message&&<p role="status">{message}</p>}
    {setup&&active&&<CompanySetup tenant={tenant} company={active} draft={draft} packs={options.packs} cities={cities} close={()=>openSetup(false)} save={store}/>}
  </details>
  {panelOpen&&data&&data.offices.length>1&&<CompaniesStatus tenant={tenant} companies={data.offices} context={scope} openId={active?.id} busy={busy||saving} text={valueText}
    open={selectedId?undefined:id=>choose(data.offices.find(o=>o.id===id))}
    saved={rows=>{
      const merge=(office:Office):Office=>({...office,...rows.find(r=>r.id===office.id)});
      setData(prev=>prev&&({...prev,offices:prev.offices.map(merge)}));
      // The open form is reloaded only when its company received the model.
      if(active&&rows.some(r=>r.id===active.id))choose(merge(active));
    }}/>}
  </>;
}
