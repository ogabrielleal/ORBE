'use client';
import {useState,type ReactNode} from 'react';
import {newFiscalDocument,newTaxItem,type FormData} from '@/lib/department-actions';
import {codeLabels,codes,guideItem,inspectCodes,type Code,type Guidance} from '@/lib/fiscal-guidance';
import {suggestOperation,type FiscalDocument} from '@/lib/item-analysis';
import {brl} from './reports';
import s from './workflow.module.css';

type Props={docs:FormData[];change:(docs:FormData[])=>void;period:string;guide?:Guidance;
  details?:(value:FormData,path:string,change:(v:FormData)=>void)=>ReactNode};
function items(doc:FormData){return (doc.normalizedPayload as FormData).items as FormData[];}
function replace(doc:FormData,lines:FormData[]){
  return {...doc,normalizedPayload:{...doc.normalizedPayload as FormData,items:lines}};
}

export function SavedReview({doc,changes,update,guide,period}:{doc:FiscalDocument;changes:FormData[];
  update:(rows:FormData[])=>void;guide?:Guidance;period:string}){
  if(!doc.explicit||!doc.items?.length)return <p>Documento sem itens individualizados. Confira a origem antes de validar.</p>;
  const lines=doc.items.map(row=>{
    const metadata:FormData={operation:row.operation,origin:row.origin??'',destination:row.destination??'',
      cnae:row.cnae??'',customerType:row.customerType??''};
    for(const key of codes)metadata[key]=key==='cst'?row.icmsCst??row.cst:row[key]??'';
    return {metadata,description:row.description,sku:row.sku,grossCents:row.gross??'',reformBaseCents:row.reformBase??'',
      isBaseCents:row.isBase??'',ibsCents:row.ibs??'',cbsCents:row.cbs??'',isCents:row.is??''};
  });
  const edited=structuredClone(lines);
  for(const c of changes)edited[Number(c.index)-1]!.metadata[String(c.field)]=c.after!;
  const entry:FormData={documentKey:doc.key,documentType:doc.type,documentNumber:doc.number??'',issuedAt:doc.date,
    grossAmountCents:doc.gross,normalizedPayload:{items:edited}};
  function save(docs:FormData[]){
    update(items(docs[0]!).flatMap((item,i)=>codes.flatMap(field=>{
      const before=lines[i]!.metadata[field]??'',after=(item.metadata as FormData)[field]??'';
      return before===after?[]:[{index:i+1,field,before,after}];
    })));
  }
  return <>
    <FiscalGrid docs={[entry]} change={save} period={period} guide={guide}/>
    {!!changes.length&&<div className={s.warn}>
      <strong>Justifique as correções no campo de mensagem e informe a base legal antes de validar.</strong>
      {changes.map(c=><p key={String(c.index)+c.field}>Item {String(c.index)} · {codeLabels[String(c.field) as Code]} · {String(c.before)||'—'} → {String(c.after)||'—'}</p>)}
      <button type="button" className="secondary" onClick={()=>update([])}>Desfazer correções</button>
    </div>}
  </>;
}

export function FiscalGrid({docs,change,period,guide,details}:Props){
  const [search,filter]=useState(''),[alerts,only]=useState(false),[pos,select]=useState('0-0'),[page,turn]=useState(0);
  const rows=docs.flatMap((doc,d)=>items(doc).map((item,i)=>{
    const meta=item.metadata as FormData,service=doc.documentType==='NFSE';
    const issues=inspectCodes(meta,service,!!guide?.rules.some(r=>['IBS','CBS'].includes(r.tax)));
    if(!item.description)issues.unshift('Descrição ausente');
    if((meta.taxClass||meta.reformCst)&&!item.reformBaseCents)issues.push('Base de IBS/CBS ausente');
    if(meta.isClass&&!item.isBaseCents)issues.push('Base do IS ausente');
    if(String(doc.issuedAt).slice(0,7)!==period)issues.push('Emissão fora da competência');
    return {id:d+'-'+i,doc,d,item,i,meta,service,issues};
  }));
  const visible=rows.filter(r=>(!alerts||r.issues.length)&&(!search||
    [r.doc.documentKey,r.doc.documentNumber,r.item.description,r.item.sku,...Object.values(r.meta)].join(' ').toLowerCase().includes(search.toLowerCase())));
  const last=Math.max(0,Math.ceil(visible.length/15)-1),current=Math.min(page,last);
  const shown=visible.slice(current*15,current*15+15);
  const row=rows.find(r=>r.id===pos)??shown[0]??rows[0];
  const suggestions=row?guideItem(String(row.item.description),row.meta,row.service,guide):[];
  const hint=row?suggestOperation(String(row.item.description)):null;
  function put(d:number,doc:FormData){change(docs.map((v,j)=>j===d?doc:v));}
  function putItem(r:typeof rows[number],next:FormData){
    put(r.d,replace(r.doc,items(r.doc).map((v,j)=>r.i===j?next:v)));
  }
  function apply(r:typeof rows[number],values:FormData){
    putItem(r,{...r.item,metadata:{...r.meta,...values}});
  }
  function remove(r:typeof rows[number],whole:boolean){
    if(!window.confirm(whole?'Remover a nota do rascunho? O original permanece no GED.':'Remover este item do rascunho?'))return;
    if(whole)change(docs.filter((_,j)=>j!==r.d));
    else put(r.d,replace(r.doc,items(r.doc).filter((_,j)=>j!==r.i)));
    select('0-0');
  }
  function codeField(r:typeof rows[number],key:Code){
    return <label key={key}>{codeLabels[key]}<input aria-label={codeLabels[key]+' · nota '+(r.d+1)+' item '+(r.i+1)}
      value={String(r.meta[key]??'')} onChange={e=>apply(r,{[key]:e.target.value})}/></label>;
  }
  const count=rows.filter(r=>r.issues.length).length;
  return <div className={s.grid}>
    <div className={s.actions}>
      <strong>{docs.length} nota(s) · {rows.length} item(ns)</strong>
      <input type="search" placeholder="Nota, produto ou código" aria-label="Filtrar itens" value={search} onChange={e=>{filter(e.target.value);turn(0);}}/>
      <button type="button" className="secondary" aria-pressed={alerts} onClick={()=>{only(!alerts);turn(0);}}>{alerts?'Todos os itens':'Com alertas ('+count+')'}</button>
    </div>
    {docs.map((doc,d)=>{
      const sum=items(doc).reduce((n,it)=>n+BigInt(String(it.grossCents||0)),0n);
      return sum===BigInt(String(doc.grossAmountCents||0))?null:<p className={s.warn} key={d}>Nota {String(doc.documentNumber||d+1)} · itens {brl(sum)} e total {brl(String(doc.grossAmountCents))}. Confira descontos, frete, despesas e impostos antes de registrar.</p>;
    })}
    <div className={s.scroll}><table><thead><tr><th>Nota · item</th><th>Descrição e valor</th><th>Operação</th><th>Classificação</th><th>Revisão</th></tr></thead>
      <tbody>{shown.map(r=><tr key={r.id} data-selected={row?.id===r.id} onFocus={()=>select(r.id)}>
        <td>{String(r.doc.documentNumber||r.d+1)} · {r.i+1}<br/>{String(r.doc.documentType)}</td>
        <td>{String(r.item.description||'Sem descrição')}<br/><strong>{brl(String(r.item.grossCents||0))}</strong></td>
        <td>{codeField(r,r.service?'serviceCode':'cfop')}</td>
        <td>{codeField(r,r.service?'taxClass':'ncm')}</td>
        <td><button type="button" className="secondary" onClick={()=>select(r.id)}>{r.issues.length?r.issues.length+' alerta(s)':'Conferir'}</button></td>
      </tr>)}</tbody></table></div>
    {!shown.length&&<p>Nenhum item nesta seleção.</p>}
    {last>0&&<div className={s.actions}><button type="button" disabled={!current} onClick={()=>{turn(current-1);select('');}}>Anterior</button>
      {current+1} de {last+1}<button type="button" disabled={current===last} onClick={()=>{turn(current+1);select('');}}>Próxima</button></div>}
    {row&&<section className={s.inspector} key={row.id}>
      <strong>Nota {String(row.doc.documentNumber||row.d+1)} · Item {row.i+1} · {String(row.item.description)}</strong>
      <p>{String(row.meta.operation||'Natureza não informada')} · IA local · {hint?.label}</p>
      {!!row.issues.length&&<p className={s.warn}>{row.issues.join(' · ')}</p>}
      <div className={s.codes}>{codes.filter(k=>row.service?!['ncm','cfop','cest','csosn','cst','taxClass'].includes(k):!['serviceCode','cfop','ncm'].includes(k)).map(k=>codeField(row,k))}</div>
      <p>Base IBS/CBS {brl(String(row.item.reformBaseCents||'')||null)} · IBS {brl(String(row.item.ibsCents||'')||null)} · CBS {brl(String(row.item.cbsCents||'')||null)} · IS {brl(String(row.item.isCents||'')||null)}</p>
      {suggestions.map(({rule,changes,common})=><div key={rule.code} className={s.suggestion}>
        <strong>{rule.tax} · {rule.code} · {rule.description}</strong>
        <p>Termos em comum · {common.join(', ')}. Confira a operação antes de aplicar.</p>
        {Object.entries(changes).map(([k,v])=><span key={k}>{codeLabels[k as Code]} {String(row.meta[k]||'—')} → {v} </span>)}
        <button type="button" onClick={()=>apply(row,changes)}>Aplicar sugestão ao item</button>
      </div>)}
      {!suggestions.length&&<p>{guide?.sources.length?'Sem correção inequívoca para esta descrição e operação.':'Sem pacote aprovado com fontes para sugerir códigos.'}</p>}
      <div className={s.actions}>{guide&&<strong>{guide.pack} · v{guide.version}</strong>}
        {guide?.sources.map((ref,i)=><a key={i} target="_blank" rel="noreferrer" href={ref.url}>{ref.title} ↗</a>)}
        {!row.service&&<a target="_blank" rel="noreferrer" href="https://portalunico.siscomex.gov.br/classif/">Consultar NCM ↗</a>}
        <a href="https://www.planalto.gov.br/ccivil_03/leis/lcp/lcp214.htm" target="_blank" rel="noreferrer">LC 214 · IBS e CBS ↗</a>
      </div>
      {details&&<>
        <details><summary>Editar dados da nota</summary>
          {details(Object.fromEntries(Object.entries(row.doc).filter(([k])=>k!=='normalizedPayload')),'documents.'+row.d,
            v=>put(row.d,{...row.doc,...v}))}
        </details>
        <details><summary>Editar item, bases e valores</summary>
          {details(row.item,'documents.'+row.d+'.normalizedPayload.items.'+row.i,v=>putItem(row,v))}
        </details>
        <div className={s.actions}>
          <button type="button" className="secondary" onClick={()=>{const lines=items(row.doc);put(row.d,replace(row.doc,[...lines,newTaxItem()]));select(row.d+'-'+lines.length);}}>Adicionar item</button>
          {items(row.doc).length>1&&<button type="button" className="secondary" onClick={()=>remove(row,false)}>Remover item</button>}
          <button type="button" className="secondary" onClick={()=>remove(row,true)}>Remover nota</button>
        </div>
      </>}
    </section>}
    {details&&<button className="secondary" type="button" onClick={()=>{filter('');only(false);select(docs.length+'-0');turn(Math.floor(rows.length/15));
      change([...docs,{...newFiscalDocument(),competence:period,issuedAt:period+'-01'}]);}}>Preencher outra nota manualmente</button>}
  </div>;
}
