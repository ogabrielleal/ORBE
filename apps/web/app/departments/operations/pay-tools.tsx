import {useState} from 'react';
import {useAuth} from '../../../components/auth-provider';
import {apiRequest} from '../../../lib/api';
import {brl,type Staff} from './reports';
import type {Intent,Mode} from './routines';
import s from './dashboard.module.css';

export function cents(value:string){
  if(!/^\d{1,14}([,.]\d{1,2})?$/.test(value.trim()))return undefined;
  const [whole,part='']=value.trim().split(/[,.]/);
  return String(BigInt(whole!)*100n+BigInt(part.padEnd(2,'0')));
}
export function Advance({staff,percent,open}:{staff:Staff[];percent?:string;open?:(i:Intent)=>void}){
  const people=staff.filter(e=>e.category!=='PRO_LABORE');
  const [employee,setEmployee]=useState(people[0]?.id??'');
  const current=people.find(e=>e.id===employee);
  const [rate,setRate]=useState(percent??'');
  const [base,setBase]=useState('');
  const [paid,setPaid]=useState(false);
  const bps=cents(rate);
  const salary=base?cents(base):current?.salary;
  const amount=bps&&BigInt(bps)<=10000n&&salary?(BigInt(salary)*BigInt(bps)+5000n)/10000n:null;
  return <section className={s.widget}>
    <h3>Calcular adiantamento salarial</h3>
    <p>Confira a base de remuneração e o percentual da empresa. Altere o padrão em Configurações.</p>
    <div className={s.inputs}>
      <label>Funcionário<select value={employee} onChange={e=>{setEmployee(e.target.value);setPaid(false);setBase('');}}><option value="">Simulação avulsa</option>{people.map(e=><option key={e.id} value={e.id}>{e.employer} · {e.code}</option>)}</select></label>
      <label>Base em reais<input inputMode="decimal" value={base} placeholder={current?brl(current.salary):'0,00'} onChange={e=>{setBase(e.target.value);setPaid(false);}}/></label>
      <label>Percentual (%)<input inputMode="decimal" value={rate} placeholder="Informe o percentual" onChange={e=>{setRate(e.target.value);setPaid(false);}}/></label>
    </div>
    <p aria-live="polite">Adiantamento <strong>{brl(amount)}</strong></p>
    {rate&&amount===null&&<p>Informe uma base em reais e um percentual de 0 a 100, com até duas casas decimais.</p>}
    {open&&current&&amount!==null&&amount>0n&&<><label><input type="checkbox" checked={paid} onChange={e=>setPaid(e.target.checked)}/> Já paguei este valor ao funcionário</label>
      <button disabled={!paid} onClick={()=>open({key:'payrollCalculate',mode:'MONTHLY',employee,employer:current.employerId,advance:String(amount),label:'Conferir desconto na folha mensal'})}>Levar desconto à folha</button></>}
    <small>A simulação não efetua pagamentos. O desconto só é registrado ao calcular a folha.</small>
  </section>;
}
type Example={totalEarningsCents:string;totalDeductionsCents:string;netCents:string;socialSecurityCents:string;incomeTaxCents:string;fgtsEmployerChargeCents:string};
export function ExamplePay({tenant,month,mode}:{tenant:string;month:string;mode:Mode}){
  const auth=useAuth();
  const [amount,setAmount]=useState('3000,00');
  const [paid,setPaid]=useState('0,00');
  const [days,setDays]=useState('15');
  const [avos,setAvos]=useState('12');
  const [result,setResult]=useState<Example>();
  const [error,setError]=useState('');
  const [busy,setBusy]=useState(false);
  async function run(){
    setBusy(true);setError('');setResult(undefined);
    try{
      const body={competence:month,kind:mode,amount:cents(amount),paid:cents(paid),days:Number(days),avos:Number(avos)};
      setResult(await apiRequest<Example>('/tenants/current/department-dashboard/payroll-demo',await auth.getAccessToken(),{tenantId:tenant,method:'POST',body}));
    }catch(e){setError(e instanceof Error?e.message:'Falha na simulação.');}
    finally{setBusy(false);}
  }
  return <section className={s.widget}><h3>Simulação com regras fictícias</h3>
    <p>Valores ilustrativos, sem gravação ou pagamento. {mode==='TERMINATION'?'O exemplo inclui apenas saldo de salário e 13º proporcional.':''}</p>
    <fieldset disabled={busy} className={s.inputs} onChange={()=>{setResult(undefined);setError('');}}>
      <label>Remuneração (R$)<input inputMode="decimal" value={amount} onChange={e=>setAmount(e.target.value)}/></label>
      {['VACATION','TERMINATION'].includes(mode)&&<label>{mode==='VACATION'?'Dias de férias':'Dias trabalhados'}<input type="number" value={days} min="1" max="30" onChange={e=>setDays(e.target.value)}/></label>}
      {['THIRTEENTH','ADVANCE','TERMINATION'].includes(mode)&&<label>Avos<input type="number" value={avos} min="0" max="12" onChange={e=>setAvos(e.target.value)}/></label>}
      {!['PRO_LABORE','ADVANCE'].includes(mode)&&<label>Adiantamento pago (R$)<input inputMode="decimal" value={paid} onChange={e=>setPaid(e.target.value)}/></label>}
    </fieldset>
    <button disabled={busy} onClick={()=>void run()}>{busy?'Calculando…':'Calcular exemplo'}</button>
    {error&&<p role="alert">{error}</p>}
    {result&&<dl className={s.result}>{[['Proventos',result.totalEarningsCents],['INSS',result.socialSecurityCents],['IRRF',result.incomeTaxCents],['FGTS',result.fgtsEmployerChargeCents],['Total de descontos',result.totalDeductionsCents],['Líquido',result.netCents]].map(([label,value])=><div key={label}><dt>{label}</dt><dd>{brl(value)}</dd></div>)}</dl>}
  </section>;
}

export function ExampleFinance({tenant,month,intent}:{tenant:string;month:string;intent:Intent}){
  const auth=useAuth();
  const tax=intent.key.startsWith('fiscal');
  const kind=intent.statement??intent.key;
  const labels:Record<string,[string,string]>={
    BALANCE_SHEET:['Ativo','Passivo e patrimônio líquido'],INCOME_STATEMENT:['Receitas','Despesas'],CASH_FLOW:['Entradas','Saídas'],
    accountingReconcile:['Extrato','Razão']
  };
  const [one,two]=tax?['Base tributável','Crédito']:labels[kind]??['Débito','Crédito'];
  const [first,setFirst]=useState('1000,00');
  const [second,setSecond]=useState(tax?'20,00':['CASH_FLOW','INCOME_STATEMENT'].includes(kind)?'700,00':'1000,00');
  const [rate,setRate]=useState('10');
  const [busy,setBusy]=useState(false);
  const [result,setResult]=useState<{message?:string;amounts?:Record<string,string>}>();
  async function simulate(){
    setBusy(true);setResult(undefined);
    try{
      const body={competence:month,first:cents(first),second:cents(second),...(tax?{rate:Number(cents(rate))}:{kind})};
      const token=await auth.getAccessToken();
      setResult(await apiRequest('/tenants/current/department-dashboard/'+(tax?'fiscal':'accounting')+'-demo',token,{method:'POST',tenantId:tenant,body}));
    }catch(e){setResult({message:e instanceof Error?e.message:'Erro na simulação.'});}
    finally{setBusy(false);}
  }
  return <section className={s.widget}><h3>{tax?'Exemplo de apuração por percentual':'Exemplo com duas contas'}</h3>
    <p>Simulação simplificada, sem lançamentos. Use uma empresa cadastrada para processar os movimentos reais.</p>
    <fieldset className={s.inputs} disabled={busy} onChange={()=>setResult(undefined)}>
      <label>{one} (R$)<input inputMode="decimal" value={first} onChange={e=>setFirst(e.target.value)}/></label>
      {tax&&<label>Alíquota (%)<input inputMode="decimal" value={rate} onChange={e=>setRate(e.target.value)}/></label>}
      <label>{two} (R$)<input inputMode="decimal" value={second} onChange={e=>setSecond(e.target.value)}/></label>
    </fieldset>
    <button disabled={busy} onClick={()=>void simulate()}>Calcular exemplo</button>
    {result?.message&&<p role="status">{result.message}</p>}
    {result?.amounts&&<dl className={s.result}>{Object.entries(result.amounts).map(([key,value])=><div key={key}><dt>{key}</dt><dd>{brl(value)}</dd></div>)}</dl>}
  </section>;
}
