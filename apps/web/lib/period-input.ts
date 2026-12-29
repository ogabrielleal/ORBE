import type {FormData} from './department-actions';
import type {Records} from '../app/departments/operations/reports';

export const layouts={
  payrollCalculate:'cnpj;competencia;matricula;dependentes;adiantamento;rubrica;quantidade;valor;data_trabalhada',
  accountingJournal:'cnpj;competencia;conta;debito;credito',
  accountingReconcile:'cnpj;competencia;conta;id;data;valor;referencia'
};
export type Layout=keyof typeof layouts;
export function pendingStaff(data:Records,employer?:string){
  const used=new Set(data.runs?.filter(run=>run.type==='MONTHLY'&&!['cancelled','canceled'].includes(run.status))
    .flatMap(run=>run.items.map(item=>item.employeeId)));
  return (data.staff??[]).filter(person=>(!employer||person.employerId===employer)&&['active','leave'].includes(person.status)&&
    person.category!=='PRO_LABORE'&&!used.has(person.id)&&!data.employers?.some(e=>e.id===person.employerId&&(e.closed||e.status!=='active')));
}

function decimal(text:string,scale=2){
  const match=/^(-?)(\d{1,12})(?:[.,](\d+))?$/.exec(text);
  if(!match||(match[3]?.length??0)>scale)throw Error('Valor inválido. Use vírgula decimal, sem milhar.');
  return BigInt(match[1]!+match[2]!+(match[3]??'').padEnd(scale,'0')).toString();
}
function cells(line:string){
  const out:string[]=[];
  let quoted=false,value='';
  for(let i=0;i<line.length;i++){
    const c=line[i];
    if(c==='"'){
      if(quoted&&line[i+1]==='"'){value+='"';i++;}
      else quoted=!quoted;
    }else if(c===';'&&!quoted){out.push(value.trim());value='';}
    else value+=c;
  }
  if(quoted)throw Error('Aspas sem fechamento.');
  return [...out,value.trim()];
}
const clean=(s:string)=>s.replace(/[./\s-]/g,'').toUpperCase();
export function readPeriodFiles(kind:Layout,files:{name:string;text:string}[],data:Records,form:FormData){
  const rows:FormData[]=[],people=new Map<string,FormData>(),unique=new Set<string>();
  const staff=pendingStaff(data,String(form.employerId??''));
  const byCode=new Map<string,typeof staff[number]|null>();
  for(const person of staff)byCode.set(person.code,byCode.has(person.code)?null:person);
  const dates=new Map<string,Set<string>>();
  if(kind==='payrollCalculate'&&(!form.employerId||form.runType!=='MONTHLY'))throw Error('Selecione o empregador da folha mensal.');
  for(const file of files){
    const lines=file.text.replace(/^\uFEFF/,'').split(/\r?\n/);
    const header=lines.shift()?.trim().toLowerCase()??'';
    if(header!==layouts[kind]&&!(kind==='payrollCalculate'&&header+';data_trabalhada'===layouts[kind]))
      throw Error(file.name+' · Use o cabeçalho do modelo.');
    const head=header.split(';');
    for(const [i,line] of lines.entries()){
      if(!line.trim())continue;
      try{
        const parts=cells(line);
        if(kind==='payrollCalculate'&&head.at(-1)==='data_trabalhada'&&parts.length===head.length-1)parts.push('');
        if(parts.length!==head.length)throw Error('Número de colunas incorreto.');
        const get=(name:string)=>parts[head.indexOf(name)]!;
        if(!data.company?.cnpj||clean(get('cnpj'))!==clean(data.company.cnpj)||get('competencia')!==data.competence)
          throw Error('Empresa ou competência divergente.');
        if(kind==='payrollCalculate'){
          const person=byCode.get(get('matricula'));
          if(!person)throw Error('Matrícula ausente, ambígua, inativa ou já processada.');
          const dep=get('dependentes'),advance=decimal(get('adiantamento'));
          if(!/^\d{1,2}$/.test(dep)||BigInt(advance)<0n)throw Error('Confira dependentes e adiantamento.');
          const previous=people.get(person.id);
          if(previous&&(previous.advancePaidCents!==advance||previous.dependentCount!==Number(dep)))throw Error('Dados divergentes na mesma matrícula.');
          const emp=previous??{employeeId:person.id,dependentCount:Number(dep),advancePaidCents:advance,events:[]};
          const rubric=get('rubrica'),qty=get('quantidade'),amount=get('valor');
          const workDate=get('data_trabalhada')??'';
          if(workDate&&(!/^\d{4}-\d\d-\d\d$/.test(workDate)||!workDate.startsWith(data.competence+'-')||
            !Number.isFinite(Date.parse(workDate))||new Date(workDate).toISOString().slice(0,10)!==workDate))
            throw Error('Informe uma data trabalhada da competência em AAAA-MM-DD.');
          const key=person.id+'|'+rubric,seen=dates.get(key)??new Set<string>();
          if(seen.has(workDate)||seen.has('')||(!workDate&&seen.size))throw Error('Rubrica ou matrícula repetida.');
          dates.set(key,seen.add(workDate));
          if(!rubric&&(qty||amount||workDate))throw Error('Informe a rubrica.');
          if(rubric){
            if(form.includeApprovedTimeEntries&&data.time?.some(t=>t.code===person.code&&t.employer===person.employer&&t.rubric===rubric&&t.status==='approved'))
              throw Error('A rubrica já está no ponto aprovado. Confira para evitar duplicidade.');
            const event:FormData={rubricCode:rubric,...(workDate?{workDate}:{})};
            if(qty){
              event.quantityMilli=Number(decimal(qty,3));
              if(event.quantityMilli<=0)throw Error('Quantidade deve ser positiva.');
            }
            if(amount){
              const value=decimal(amount);
              if(BigInt(value)<0n)throw Error('Use valor positivo para a rubrica.');
              event[qty?'unitRateCents':'valueCents']=value;
            }
            (emp.events as FormData[]).push(event);
          }
          if(!previous){people.set(person.id,emp);rows.push(emp);}
        }else if(kind==='accountingJournal'){
          const accountCode=get('conta');
          if(!data.chart?.some(a=>a.active&&a.accountCode===accountCode))throw Error('Conta ausente ou inativa no plano de contas.');
          const debitCents=decimal(get('debito')||'0'),creditCents=decimal(get('credito')||'0');
          if(BigInt(debitCents)<0n||BigInt(creditCents)<0n||(debitCents==='0')===(creditCents==='0'))throw Error('Informe somente débito ou crédito positivo por linha.');
          rows.push({accountCode,debitCents,creditCents});
        }else{
          const date=get('data'),id=get('id');
          if(!get('conta')||get('conta')!==form.accountCode)throw Error('Confira a conta selecionada.');
          if(!id||unique.has(id))throw Error('Identificador ausente ou repetido.');
          if(!date.startsWith(data.competence+'-')||!Number.isFinite(Date.parse(date))||new Date(date).toISOString().slice(0,10)!==date)
            throw Error('Informe uma data válida do mês em AAAA-MM-DD.');
          unique.add(id);
          rows.push({id,date,amountCents:decimal(get('valor')),reference:get('referencia')});
        }
      }catch(error){throw Error(file.name+' · linha '+(i+2)+' · '+(error as Error).message);}
    }
  }
  if(!rows.length)throw Error('Nenhum registro encontrado.');
  if(kind==='accountingJournal'&&rows.reduce((s,r)=>s+BigInt(String(r.debitCents))-BigInt(String(r.creditCents)),0n)!==0n)
    throw Error('Débitos e créditos do lançamento não fecham.');
  return rows;
}
