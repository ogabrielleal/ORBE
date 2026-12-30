'use client';
import {useEffect,useMemo,useState} from 'react';
import {apiRequest} from '@/lib/api';
import {useAuth} from '../../providers';
import {available,classSource,displayNcm,loadCatalog,ncmSource,searchCatalog,type Catalog} from '@/lib/product-catalog';
import {catalogAction,type FormData} from '@/lib/department-actions';
import {brl,type Records} from './reports';
import {Decisions} from './decisions';
import {LocalRatesPanel} from './local-rates';
import {LegalSearch} from './legal-search';
import s from './catalog.module.css';

const date=(day:string)=>day.split('-').reverse().join('/');
const law='https://www.planalto.gov.br/ccivil_03/leis/lcp/lcp214.htm';
type Props={day:string;model?:string;initial?:string;apply?:(values:FormData,basis:string,url:string)=>void};
export function CatalogSearch({day,model,initial='',apply}:Props){
  const [tab,choose]=useState<'ncm'|'class'>(model==='NFSE'?'class':'ncm');
  const [query,filter]=useState(initial),[page,turn]=useState(0);
  const [data,set]=useState<Catalog>(),[failed,fail]=useState(false),[note,notify]=useState('');
  useEffect(()=>{let active=true;loadCatalog().then(v=>{if(active)set(v);}).catch(()=>{if(active)fail(true);});return ()=>{active=false;};},[]);
  const rows=useMemo(()=>data?searchCatalog(data,query,tab):[],[data,query,tab]);
  const size=6;
  if(failed)return <p role="alert">Não foi possível abrir as tabelas. Atualize a página ou consulte o <a href={ncmSource}>Classif</a> e a <a href={classSource}>SVRS</a>.</p>;
  if(!data)return <p role="status">Carregando tabelas fiscais…</p>;
  return <section className={s.panel} aria-label="Tabelas fiscais">
    <div className={s.bar}>
      {model!=='NFSE'&&<button type="button" aria-pressed={tab==='ncm'} onClick={()=>{choose('ncm');filter('');turn(0);}}>Produtos · NCM</button>}
      <button type="button" aria-pressed={tab==='class'} onClick={()=>{choose('class');filter('');turn(0);}}>IBS e CBS · cClassTrib</button>
      <a href={tab==='ncm'?ncmSource:classSource} target="_blank" rel="noreferrer">{tab==='ncm'?'Classif · Siscomex':'Tabela da SVRS'} ↗</a>
    </div>
    <label className={s.search}>{tab==='ncm'?'Produto ou NCM':'Situação, CST ou cClassTrib'}
      <input type="search" placeholder={tab==='ncm'?'Ex. café torrado ou 0901.21.00':'Ex. alimentação ou 200003'}
        value={query} onChange={e=>{filter(e.target.value);turn(0);}}/></label>
    <p>{rows.length.toLocaleString('pt-BR')} resultado(s) · Referência de {date(data.stamp)}{tab==='ncm'?' · '+data.act:''}</p>
    {day!==data.stamp&&<p className={s.notice}>Confira a vigência em {date(day)}. A tabela baixada não contém todo o histórico nem códigos futuros.</p>}
    {tab==='class'&&<p>Confira a operação, a finalidade, o regime e as exceções legais. A NCM isolada não determina o tratamento de IBS e CBS.</p>}
    {note&&<p role="status" className={s.success}>{note}</p>}
    {rows.slice(page*size,page*size+size).map(row=>{
      const ncm='label' in row,active=available(row,day,model);
      const basis=ncm?row.act+' · NCM '+displayNcm(row.code):'cClassTrib '+row.code+' · LC 214/2025'+(row.annex?' · Anexo '+row.annex:'');
      const url=ncm?ncmSource:row.law;
      return <article key={row.code} className={s.entry}>
        <div><b>{ncm?displayNcm(row.code):row.code+' · CST '+row.code.slice(0,3)}</b>
          <strong>{ncm?row.label:row.name}</strong>
          <small>{ncm?row.path:'Modelos consultados · '+(row.models.join(', ')||'outros')+' · Publicação em '+date(row.published)}</small>
          <small>Desde {date(row.start)}{row.end&&row.end!=='9999-12-31'?' até '+date(row.end):''} · <a target="_blank" rel="noreferrer" href={url}>{basis} ↗</a></small>
          {!active&&<small className={s.notice}>Fora da vigência ou sem indicação para este modelo.</small>}
        </div>
        {apply&&<button type="button" disabled={!active} onClick={()=>{
          apply(ncm?{ncm:row.code}:{taxClass:row.code,reformCst:row.code.slice(0,3)},basis,url);
          notify(basis+' selecionado. Confira o enquadramento antes de salvar.');
        }}>{ncm?'Usar NCM':'Usar CST e classe'}</button>}
      </article>;
    })}
    {!rows.length&&<p>Use parte do código ou menos termos da descrição.</p>}
    {rows.length>size&&<div className={s.bar}>
      <button type="button" disabled={!page} onClick={()=>turn(page-1)}>Anterior</button>
      <span>{page+1} de {Math.ceil(rows.length/size)}</span>
      <button type="button" disabled={(page+1)*size>=rows.length} onClick={()=>turn(page+1)}>Próxima</button></div>}
  </section>;
}

type Checks={simple2026:boolean;checks:{id:string;code:string;pack:string;version:number;tax:string;calculated:string|null;issues:string[]}[]};
export function CatalogPanel({records,tenant,demo}:{records:Records;tenant:string;demo:boolean}){
  const auth=useAuth(),company=records.company,guide=records.guidance;
  const [review,show]=useState<Checks>(),[failed,fail]=useState(false);
  const [tab,select]=useState<'search'|'rates'|'laws'|'company'|'decisions'|'checks'>('search');
  const month=records.competence;
  useEffect(()=>{
    if(!company||demo)return;
    let alive=true;
    const params=new URLSearchParams({establishmentId:company.id,competence:month});
    void auth.getAccessToken().then(token=>apiRequest<Checks>('/tenants/current/department-dashboard/fiscal-review?'+params,
      token,{tenantId:tenant})).then(r=>{if(alive&&Array.isArray(r.checks))show(r);else if(alive)fail(true);}).catch(()=>{if(alive)fail(true);});
    return ()=>{alive=false;};
  },[auth.getAccessToken,tenant,company?.id,month,demo]);
  const linked=guide?.rules.filter(r=>r.description&&r.match.ncm)??[];
  const goods=records.documents?.filter(d=>d.explicit&&!d.cancelled&&d.status!=='rejected'&&['NFE','NFCE','CFE'].includes(d.type)).flatMap(d=>d.items??[])??[];
  return <section className={s.catalog}>
    <header><h3>Catálogo fiscal</h3><span>{records.fiscal?.regime} · {month}</span></header>
    <div className={s.bar}>
      <button type="button" aria-pressed={tab==='search'} onClick={()=>select('search')}>Tabelas oficiais</button>
      <button type="button" aria-pressed={tab==='rates'} onClick={()=>select('rates')}>ICMS e ISS</button>
      <button type="button" aria-pressed={tab==='laws'} onClick={()=>select('laws')}>Legislação</button>
      <button type="button" aria-pressed={tab==='company'} onClick={()=>select('company')}>Produtos da empresa</button>
      <button type="button" aria-pressed={tab==='decisions'} onClick={()=>select('decisions')}>Decisões salvas</button>
      <button type="button" aria-pressed={tab==='checks'} onClick={()=>select('checks')}>Conferir regras</button>
    </div>
    {tab==='search'&&<CatalogSearch day={month+'-01'}/>}
    {tab==='rates'&&<LocalRatesPanel day={month+'-01'}/>}
    {tab==='laws'&&<LegalSearch key={company?.id} day={month+'-01'} state={company?.state} tenant={tenant} regime={records.fiscal?.regime}/>}
    {tab==='company'&&<div className={s.panel}>
      <h4>{guide?guide.pack+' · versão '+guide.version:'Sem pacote vigente'} · {linked.length} classificação(ões)</h4>
      {!linked.length&&<p className={s.notice}>Nenhum produto vinculado a uma regra com descrição e NCM. Cadastre a classificação no pacote e encaminhe a versão para revisão.</p>}
      {linked.map((r,i)=><article key={i} className={s.entry}><div>
        <b>{displayNcm(r.match.ncm!)}</b><strong>{r.description}</strong>
        <small>{r.match.operation} · {r.tax} · {r.code}</small>
        {r.sourceUrl&&<a href={r.sourceUrl} target="_blank" rel="noreferrer">{r.legalBasis} ↗</a>}
      </div></article>)}
      {!demo&&company&&guide&&!records.fiscal?.closed&&<Draft records={records} tenant={tenant}/>}
      <h4>Itens dos documentos da competência</h4>
      {!goods.length&&<p>Sem NF-e ou NFC-e com produtos individualizados. Totais consolidados não identificam a NCM.</p>}
      {goods.map((item,i)=><article className={s.entry} key={i}><div>
        <b>{item.ncm?displayNcm(item.ncm):'NCM ausente'}</b><strong>{item.description||'Sem descrição'}</strong>
        <small>{item.sku} · {item.operation} · {item.taxClass||'Sem cClassTrib'}</small>
      </div><span>{brl(item.gross)}</span></article>)}
    </div>}
    {tab==='decisions'&&(demo||!company?<div className={s.panel}><p>Selecione uma empresa cadastrada para consultar as decisões.</p></div>:<Decisions key={company.id} company={company.id} tenant={tenant}/>)}
    {tab==='checks'&&<div className={s.panel}>
      <h4>Recálculo por versão · {month}</h4>
      {demo||failed?<p role="alert">Conferência indisponível. Confira empresa e permissões.</p>:!review?<p>Conferindo apurações…</p>:<>
        {review.simple2026&&<p className={s.notice}>Simples Nacional em 2026 · as alíquotas de transição de IBS e CBS não se aplicam às operações do optante. <a href={law+'#art348'} target="_blank" rel="noreferrer">LC 214, art. 348, III, c ↗</a></p>}
        {!review.checks.length&&<p>Sem apurações registradas para comparar nesta competência.</p>}
        {review.checks.map(check=><article key={check.id} className={s.entry}><div>
          <b>{check.code}</b><strong>{check.pack} · v{check.version}</strong>
          <small>Registrado {brl(check.tax)} · Recalculado {brl(check.calculated)}</small>
          {check.issues.length?check.issues.map(i=><p key={i} className={s.notice}>{i}</p>):<p className={s.success}>Memória reproduzida sem divergência</p>}
        </div></article>)}
      </>}
      <p>O recálculo usa a entrada e a versão originais. Para homologar, compare com uma apuração independente e registre o aceite do responsável. A consulta não altera o fechamento.</p>
    </div>}
  </section>;
}

type Product={rule:string;description:string;legalBasis:string;sourceUrl:string;match:FormData};
function Draft({records,tenant}:{records:Records;tenant:string}){
  const auth=useAuth(),company=records.company!,guide=records.guidance!;
  const choices=[...new Map(guide.rules.filter(r=>r.match.operation).map(r=>[r.code,r])).values()];
  const blank={rule:'',description:'',legalBasis:'',sourceUrl:'',match:{}};
  const [item,edit]=useState<Product>(blank),[products,list]=useState<Product[]>([]);
  const [busy,lock]=useState(false),[error,warn]=useState(''),[version,saved]=useState(0);
  function select(match:FormData,basis:string,url:string){
    if(match.ncm)edit({...item,match,legalBasis:basis,sourceUrl:url});
    else if(item.match.ncm)edit({...item,match:{...item.match,...match},legalBasis:item.legalBasis+' · '+basis,sourceUrl:url});
    else {warn('Selecione a NCM primeiro.');return;}
    warn('');
  }
  async function submit(){
    if(!products.length||busy||version)return;
    lock(true);warn('');
    try{
      const result=await apiRequest<{versionNumber:number}>(catalogAction.path,await auth.getAccessToken(),{
        method:catalogAction.method,tenantId:tenant,body:{establishmentId:company.id,competence:records.competence,pack:guide.pack,baseVersion:guide.version,products}});
      saved(result.versionNumber);
    }catch(e){warn(e instanceof Error?e.message:'Não foi possível preparar a versão.');}
    finally{lock(false);}
  }
  if(version)return <p role="status" className={s.success}>Rascunho v{version} criado. Encaminhe para revisão independente em Pacotes de regras. As classificações só valerão após aprovação e ativação.</p>;
  return <details className={s.draft}><summary>Preparar classificações para revisão</summary>
    <p>A versão preserva o cálculo de {guide.pack}. As novas sugestões ficam vinculadas a {company.name}. Use uma competência aberta posterior ao início da versão ativa.</p>
    <fieldset disabled={busy}>
      <label className={s.search}>Regra e operação
        <select value={item.rule} onChange={e=>edit({...item,rule:e.target.value})}>
          <option value="">Escolha a regra</option>
          {choices.map(r=><option key={r.code} value={r.code}>{r.code} · {r.tax} · {r.match.operation}</option>)}
        </select></label>
      <label className={s.search}>Descrição técnica do produto
        <input maxLength={300} value={item.description} onChange={e=>edit({...item,description:e.target.value})}/></label>
      <CatalogSearch day={records.competence+'-01'} model="NFE" apply={select}/>
      <p>NCM · {String(item.match.ncm??'Selecione na tabela')} · cClassTrib · {String(item.match.taxClass??'Opcional')}</p>
      <label className={s.search}>Base legal e condições de aplicação
        <input maxLength={300} value={item.legalBasis} onChange={e=>edit({...item,legalBasis:e.target.value})}/></label>
      {item.sourceUrl&&<a target="_blank" rel="noreferrer" href={item.sourceUrl}>Conferir fonte ↗</a>}
      <div className={s.bar}><button type="button" disabled={!item.rule||!item.match.ncm||item.description.trim().length<3||item.legalBasis.trim().length<3}
        onClick={()=>{list([...products,item]);edit(blank);warn('');}}>Incluir na revisão</button></div>
      {products.map((p,i)=><article key={i} className={s.entry}><div>
        <b>{String(p.match.ncm)}</b><strong>{p.description}</strong><small>{p.rule} · {p.legalBasis}</small></div>
        <button type="button" onClick={()=>list(products.filter((_,j)=>i!==j))}>Remover</button></article>)}
      <div className={s.bar}><button type="button" disabled={!products.length||busy||!!item.description||!!item.match.ncm||!!item.rule}
        onClick={()=>void submit()}>Criar rascunho da versão ({products.length})</button>
        <button type="button" onClick={()=>edit(blank)}>Limpar produto</button></div>
      {error&&<p className={s.notice} role="alert">{error}</p>}
    </fieldset>
  </details>;
}
