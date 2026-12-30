'use client';
import {useEffect,useState} from 'react';
import {DetailDialog} from '@/components/detail-dialog';
import {stateNames} from '@/lib/choices';
import {interstateRate,levels,loadLocalRates,percent,rateOn,searchCities,type LocalRates} from '@/lib/local-rates';
import s from './catalog.module.css';

const date=(day:string)=>day.split('-').reverse().join('/');
const size=12;
/** ICMS of the states and ISS of the cities, with the source of each rate. Only for consultation. */
export function LocalRatesPanel({day,state=''}:{day:string;state?:string}){
  const [data,set]=useState<LocalRates>(),[failed,fail]=useState(false),[tab,choose]=useState<'icms'|'iss'>('icms');
  const [query,filter]=useState(''),[page,turn]=useState(0),[open,show]=useState('');
  const [from,origin]=useState('SP'),[to,target]=useState(state||'BA'),[imported,mark]=useState(false);
  useEffect(()=>{let alive=true;loadLocalRates().then(v=>{if(alive)set(v);}).catch(()=>{if(alive)fail(true);});return ()=>{alive=false;};},[]);
  if(failed)return <p role="alert">Não foi possível abrir a tabela de alíquotas. Atualize a página.</p>;
  if(!data)return <p role="status">Carregando alíquotas…</p>;
  const cities=tab==='iss'?searchCities(data.iss,query):[],shown=cities.slice(page*size,page*size+size);
  const selected=tab==='icms'?data.icms.find(x=>x.state===open):undefined,city=tab==='iss'?data.iss.find(c=>c.ibge===open):undefined;
  const target27=data.icms.find(x=>x.state===to)!,inside=rateOn(target27,day).now,between=from===to?undefined:interstateRate(data,from,to,imported);
  return <section className={s.panel} aria-label="Alíquotas locais">
    <div className={s.bar}>
      <button type="button" aria-pressed={tab==='icms'} onClick={()=>{choose('icms');show('');}}>ICMS · 27 estados</button>
      <button type="button" aria-pressed={tab==='iss'} onClick={()=>{choose('iss');show('');}}>ISS · municípios da Bahia</button>
    </div>
    {tab==='icms'?<>
      <div className={s.rates}>
        <label>Origem<select value={from} onChange={e=>origin(e.target.value)}>{data.icms.map(x=><option key={x.state}>{x.state}</option>)}</select></label>
        <label>Destino<select value={to} onChange={e=>target(e.target.value)}>{data.icms.map(x=><option key={x.state}>{x.state}</option>)}</select></label>
        <label className={s.check}><input type="checkbox" checked={imported} onChange={e=>mark(e.target.checked)}/> Mercadoria importada</label>
        <p role="status">{between===undefined?<>Dentro de {to}: <strong>{inside?percent(inside.bps):'—'}</strong></>:
          <>Interestadual <strong>{percent(between)}</strong> · interna em {to} <strong>{inside?percent(inside.bps):'—'}</strong> · diferença <strong>{inside?percent(Math.max(0,inside.bps-between)):'—'}</strong></>}</p>
      </div>
      <p>Alíquota geral em {date(day)}. Produtos com alíquota própria, benefício ou substituição seguem outra regra.</p>
      <ul className={s.list}>{data.icms.map(x=>{
        const {now,next}=rateOn(x,day);
        return <li key={x.state}><button type="button" aria-haspopup="dialog" onClick={()=>show(x.state)}>
          <b>{x.state}</b><strong>{now?percent(now.bps):'—'}</strong>
          <small>{x.fundBps?'mais '+percent(x.fundBps)+' de fundo · ':''}{next?percent(next.bps)+' em '+date(next.from!)+' · ':''}{levels[x.level]}</small></button></li>;
      })}</ul>
    </>:<>
      <label className={s.search}>Município<input type="search" value={query} placeholder="Nome ou código IBGE" onChange={e=>{filter(e.target.value);turn(0);}}/></label>
      <p className={s.notice}>A tabela só gera aviso no cálculo. O valor do ISS vem da nota, e a lei municipal prevalece sobre o cadastro da NFS-e.</p>
      <ul className={s.list}>{shown.map(c=><li key={c.ibge}><button type="button" aria-haspopup="dialog" onClick={()=>show(c.ibge)}>
        <b>{c.city}</b><strong>{c.generalBps===null?'Não localizada':percent(c.generalBps)}</strong>
        <small>{c.items?.length?'Outras alíquotas: '+[...new Set(c.items.map(i=>i.bps))].map(percent).join(', ')+' · ':''}{levels[c.level]}</small></button></li>)}</ul>
      {!shown.length&&<p>Nenhum município encontrado.</p>}
      {cities.length>size&&<div className={s.bar}><button type="button" disabled={!page} onClick={()=>turn(page-1)}>Anterior</button>
        <span>{page+1} de {Math.ceil(cities.length/size)}</span><button type="button" disabled={(page+1)*size>=cities.length} onClick={()=>turn(page+1)}>Próxima</button></div>}
    </>}
    {selected&&<DetailDialog title={'ICMS · '+stateNames[selected.state]} subtitle={'Conferido em '+date(data.checkedAt)} status={levels[selected.level]} close={()=>show('')}>
      <div className={s.catalog}>
        <h4>Alíquota geral</h4>
        {selected.rates.map((r,i)=><p key={i}><strong>{percent(r.bps)}</strong>{r.from?' a partir de '+date(r.from):''}{r.to?' até '+date(r.to):''}</p>)}
        {!!selected.fundBps&&<p>Fundo de combate à pobreza: {percent(selected.fundBps)}, somado à alíquota geral.</p>}
        {!!selected.products?.length&&<><h4>Alíquotas de produtos</h4>{selected.products.map((p,i)=><article className={s.entry} key={i}><div>
          <b>{percent(p.bps)}{p.fundBps?' + '+percent(p.fundBps):''}</b><strong>{p.text}</strong><small>{p.basis}</small></div></article>)}</>}
        {selected.benefits&&<><h4>Carga menor dentro do estado</h4>
          <p>Vale também na antecipação parcial. Confira a descrição, o destinatário e as condições antes de usar.</p>
          {selected.benefits.items.map((b,i)=><article className={s.entry} key={i}><div><b>{percent(b.bps)}</b><strong>{b.text}</strong>
            <small>{b.basis}{b.ncm?' · NCM '+b.ncm.join(', '):' · sem busca por NCM'}{b.except?', exceto '+b.except.join(', '):''}{b.to?' · até '+date(b.to):''}</small>
            {(b.condition||b.capped)&&<small className={s.notice}>{[b.condition,b.capped&&'Crédito da compra limitado à carga'].filter(Boolean).join('. ')}.</small>}</div></article>)}
          <p><a href={selected.benefits.url} target="_blank" rel="noreferrer">{selected.benefits.title} ↗</a></p></>}
        {selected.note&&<p className={s.notice}>{selected.note}</p>}
        <p><a href={selected.url} target="_blank" rel="noreferrer">{selected.basis} ↗</a></p>
      </div></DetailDialog>}
    {city&&<DetailDialog title={'ISS · '+city.city+'/BA'} subtitle={'IBGE '+city.ibge+' · conferido em '+date(city.checkedAt)} status={levels[city.level]} close={()=>show('')}>
      <div className={s.catalog}>
        <h4>{city.generalBps===null?'Alíquota não localizada':(city.level==='LAW'?'Alíquota geral: ':'Alíquota mais comum: ')+percent(city.generalBps)}</h4>
        {city.items?.map((item,i)=><article className={s.entry} key={i}><div><b>{percent(item.bps)}</b>
          <strong>{item.text??'Serviços da LC 116'}</strong><small>{item.codes.join(' · ')}</small></div></article>)}
        {city.level==='REGISTRY'&&<p className={s.notice}>Dado informado pela prefeitura no cadastro nacional. Não é o texto da lei.{city.items?.length?'':' Uma alíquota única pode ser preenchimento padrão.'}</p>}
        {!!city.gaps?.length&&<p className={s.notice}>Sem alíquota no cadastro: {city.gaps.join(' · ')}</p>}
        {city.note&&<p className={s.notice}>{city.note}</p>}
        {city.generalBps!==null&&<p><a href={city.url??data.issSource.url} target="_blank" rel="noreferrer">{city.law??data.issSource.title} ↗</a></p>}
      </div></DetailDialog>}
  </section>;
}
