import {brl,date,runName,title,type Report,type Records,type Row,type Run,type Slip} from './reports';

type Value=string|null|undefined;
const plus=(...values:Value[])=>values.some(x=>x==null)?null:values.reduce<bigint>((n,v)=>n+BigInt(v!),0n);
const nature:Record<string,string>={EARNING:'Provento',DEDUCTION:'Desconto',EMPLOYER_CHARGE:'Encargo',INFORMATIONAL:'Informativa',INFORMATIVE:'Informativa',INFO:'Informativa'};
function movements(i:Slip){
  const rows=(i.lines??[]).map(l=>({code:l.rubricCode??l.code??'—',name:l.description||l.code||'—',
    nature:nature[l.nature??'']??'Componente',amount:l.amountCents}));
  const extras=[['INSS','INSS retido',i.inss],['IRRF','IRRF retido',i.irrf],['FGTS','Depósito de FGTS',i.fgts],
    ['ADVANCE','Adiantamento compensado',i.advance]] as const;
  for(const [code,name,amount] of extras){
    if(amount!=null&&BigInt(amount)!==0n&&!rows.some(l=>l.code===code))
      rows.push({code,name,amount,nature:code==='FGTS'?'Encargo':'Desconto'});
  }
  return rows;
}
function statement(r:Run,i:Slip,advance:boolean):Row['receipt']{
  const values:[string,string][]=advance?[['Adiantamento informado',brl(i.advance)]]:[
    ...movements(i).map((m):[string,string]=>[m.nature+' · '+m.name,brl(m.amount)]),
    ['Proventos',brl(i.gross)],['Descontos',brl(i.deductions)],['Líquido',brl(i.net)]];
  return {id:r.id+' / '+i.code,heading:advance?'Recibo de adiantamento':'Recibo de pagamento · '+runName(r),
    lines:[['Empregador',r.employer],['Matrícula',i.code],...values]};
}
export function personnelBooks(data:Records):Report[]{
  const result:Report[]=[];
  function add(id:string,label:string,areas:string,cols:string,rows:Row[],note?:string){
    result.push({id,label,sections:areas.split(' '),columns:cols.split('|'),rows,note});
  }
  const runs=data.runs??[];
  const all=runs.flatMap(r=>(r.items??[]).map(i=>({i,r,filters:{Empregador:r.employer,Folha:runName(r),Matrícula:i.code,Situação:title(r.status)}})));
  const base='Valores do processamento selecionado. O traço indica que a origem não discriminou o campo.';
  const person='Empregador|Matrícula|Folha|Situação';
  const fields=(r:Run,i:Slip)=>[r.employer,i.code,runName(r),title(r.status)];
  add('pay-summary','Resumo da folha','monthly close','Folha|Empregador|Pessoas|Proventos|Descontos|Informativas|Líquido|Situação',runs.map(r=>{
    const info=(r.items??[]).flatMap(movements).filter(x=>x.nature==='Informativa');
    return {cells:[runName(r),r.employer,r.items?.length??0,brl(r.gross),brl(r.deductions),info.length?brl(plus(...info.map(i=>i.amount))):'—',brl(r.net),title(r.status)]};
  }),base);
  add('extract','Extrato mensal','monthly',person+'|Proventos|Descontos|Adiantamento compensado|Líquido|FGTS',
    all.map(({i,r,filters})=>({filters,cells:[...fields(r,i),brl(i.gross),brl(i.deductions),brl(i.advance),brl(i.net),brl(i.fgts)],
      open:{key:'payrollDetails',target:r.id,label:'Ver folha'}})),base);
  add('rubrics','Movimentos por rubrica','monthly time',person+'|Rubrica|Descrição|Natureza|Valor',
    all.flatMap(({r,i,filters})=>movements(i).map(m=>({filters:{...filters,Natureza:m.nature},cells:[...fields(r,i),m.code,m.name,m.nature,brl(m.amount)]}))),
    'Rubricas do cálculo e retenções discriminadas. Componentes sem natureza explícita precisam de conferência.');
  add('inss','INSS por trabalhador','taxes',person+'|Base previdenciária|INSS retido',
    all.map(({r,i,filters})=>({filters,cells:[...fields(r,i),brl(i.socialBase),brl(i.inss)]})),base);
  add('irrf','IRRF por trabalhador','taxes',person+'|Base IRRF|Método|Dedução|IRRF retido',
    all.map(({r,i,filters})=>({filters,cells:[...fields(r,i),brl(i.incomeBase),i.incomeMethod==='LEGAL'?'Legal':i.incomeMethod==='SIMPLIFIED'?'Simplificado':'—',brl(i.incomeDeduction),brl(i.irrf)]})),base);
  add('costs','Empresa e FGTS','taxes',person+'|CPP|RAT ajustado|Terceiros|Encargos patronais|Base FGTS|FGTS|Bruto + encargos + FGTS',
    all.map(({r,i,filters})=>({filters,cells:[...fields(r,i),brl(i.cpp),brl(i.rat),brl(i.third),brl(i.employerCost),brl(i.fgtsBase),brl(i.fgts),brl(plus(i.gross,i.employerCost,i.fgts))]})),base);
  add('gps','Analítico GPS','taxes close',person+'|Base|Segurado|Empresa|RAT|Terceiros|Soma para conferência',
    all.map(({r,i,filters})=>({filters,cells:[...fields(r,i),brl(i.socialBase),brl(i.inss),brl(i.cpp),brl(i.rat),brl(i.third),brl(plus(i.inss,i.cpp,i.rat,i.third))]})),
    'Apoio à conferência. Não emite guia nem deduz compensações. Sem todas as parcelas a soma fica em aberto.');
  add('dependents','Dependentes','staff taxes',person+'|Quantidade no cálculo|Salário-família|Saúde',
    all.map(({r,i,filters})=>{
      const sum=(pattern:RegExp)=>{const rows=movements(i).filter(m=>pattern.test(m.code+' '+m.name));return rows.length?brl(plus(...rows.map(x=>x.amount))):'—';};
      return {filters,cells:[...fields(r,i),i.dependents??'Não informado',sum(/sal[aá]rio[_ ]fam[ií]lia/i),sum(/sa[uú]de|m[eé]dico|odontol/i)]};
    }),'Quantidade informada na folha e rubricas de apoio. Não há identificação nominal de dependentes neste relatório.');
  const staff=(data.staff??[]).filter(e=>e.category!=='PRO_LABORE');
  const salaries=new Map(all.filter(x=>x.r.type==='MONTHLY'&&x.r.status==='closed').map(x=>[x.i.employeeId,x.i.salaryBase]));
  const reserve=staff.map(e=>{
    const start=data.competence+'-01',last=new Date(Date.UTC(Number(start.slice(0,4)),Number(start.slice(5,7)),0)).toISOString().slice(0,10);
    const days=1+(Date.parse(e.termination&&e.termination<last?e.termination:last)-Date.parse(e.admission>start?e.admission:start))/86400000;
    const salary=salaries.get(e.id);
    const salaryPart=salary!=null?(BigInt(salary)+6n)/12n:null;
    const annual=days>=15?salaryPart:0n;
    const third=salaryPart===null?null:(salaryPart+1n)/3n;
    return {cells:[e.employer,e.code,date(e.admission),days,brl(salary),brl(salaryPart),brl(third),brl(annual),
      days<30||e.termination||data.leaves?.some(l=>l.code===e.code&&l.employer===e.employer)?'Conferir vínculo e afastamentos':'Estimativa']};
  });
  add('reserves','Provisões de férias e 13º','vacations thirteenth close','Empregador|Matrícula|Admissão|Dias no vínculo|Salário-base|Férias (1/12)|Terço|13º (1/12)|Observação',reserve,
    'Estimativa mensal sobre o salário-base da folha fechada. Para o 13º considera 15 dias de vínculo. Revise faltas, períodos aquisitivos, afastamentos, médias, rescisões e convenções antes de contabilizar.');
  for(const advance of [false,true]){
    const people=all.filter(({r,i})=>r.status==='closed'&&(!advance||(r.type==='MONTHLY'&&BigInt(i.advance??0)>0n)));
    add(advance?'advance-receipts':'receipts',advance?'Recibos de adiantamento':'Recibos de folha',advance?'advance':'monthly close',
      person+'|Valor do recibo',people.map(({r,i,filters})=>({filters,cells:[...fields(r,i),brl(advance?i.advance:i.net)],receipt:statement(r,i,advance)})),
      'Somente folhas fechadas. Imprima o lote filtrado com uma via por matrícula e processamento. '+(advance?'Usa o adiantamento compensado na folha mensal. ':'')+'Confira pagamento e identificação antes da assinatura.');
  }
  return result;
}
