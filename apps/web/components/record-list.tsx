'use client';

import { Fragment, useState, type ReactNode } from 'react';
import { displayLabel, displayValue } from '../lib/display-labels';
import { initialList, listPage, sortValueOf } from '../lib/record-list';
import { detailKeys, listKeys, sameRecord, titleKey } from '../lib/list-columns';
import { DetailDialog, Facts, Status, rowClick } from './detail-dialog';
import { Icon } from './icon';

export function SearchField({label,query,change}:{label:string;query:string;change:(query:string)=>void}){
  return <label className="list-search"><Icon name="search" size={17}/>
    <input type="search" aria-label={label} placeholder={label} value={query} onChange={e=>change(e.target.value)}/>
  </label>;
}

type Filters<T>={
  name:string; rows:readonly T[]; describe:(row:T)=>string; facet?:(row:T)=>string; facetLabel?:string;
};
type Column<T>={
  label:string; text:(row:T)=>string; sort?:(row:T)=>string|number; render?:(row:T)=>ReactNode;
  /** Campo exibido só no popup, fora da lista. */
  detail?:boolean; copy?:boolean;
};
type TableProps<T>={
  name:string;rows:readonly T[];columns:Column<T>[];actions?:(row:T)=>ReactNode;
  details?:(row:T)=>ReactNode;titleOf?:(row:T)=>string;extraSearch?:(row:T)=>string;empty?:string;
};

function useRecords<T>({name,rows,describe,facet,facetLabel}:Filters<T>,columns:Column<T>[]=[]){
  const [state,set]=useState(initialList);
  const [expanded,expand]=useState<{row:T;index:number}|null>(null);
  const sorted=state.sort===null?undefined:columns[state.sort];
  const {shown,page,last,from,count,choices,choice}=listPage(rows,state,describe,facet,sorted?.sort??sorted?.text);
  const update=(fields:Partial<typeof state>)=>{expand(null);set(current=>({...current,page:0,...fields}));};
  const toolbar=<div className="list-tools">
    <SearchField label={'Buscar em '+name} query={state.query} change={query=>update({query})}/>
    {choices.length>1&&<label className="list-facet"><span>{facetLabel}</span>
      <select value={choice} onChange={e=>update({choice:e.target.value})}>
        <option value="">Tudo</option>
        {choices.map(item=><option key={item}>{item}</option>)}
      </select></label>}
    {(state.query||choice||sorted)&&<button type="button" className="list-reset" onClick={()=>update(initialList)}>Limpar filtros</button>}
    <small role="status">{count===rows.length?count:count+' de '+rows.length} {rows.length===1?'registro':'registros'}</small>
  </div>;
  const pages=last>0&&<nav className="list-pages" aria-label={'Páginas de '+name}>
    <span>{from+1}–{from+shown.length} de {count}</span>
    <button type="button" disabled={page===0} onClick={()=>update({page:page-1})}>Anterior</button>
    <span>{page+1} / {last+1}</span>
    <button type="button" disabled={page===last} onClick={()=>update({page:page+1})}>Próxima</button>
  </nav>;
  function order(index:number){
    update({sort:index,descending:state.sort===index&&!state.descending});
  }
  return {state,order,toolbar,pages,shown,expanded,expand};
}

export function RecordList<T>({children,...options}:Filters<T>&{children:(row:T)=>ReactNode}){
  const {toolbar,pages,shown}=useRecords(options);
  return <div className="records">{toolbar}
    {shown.length?shown.map(({row,index})=><Fragment key={index}>{children(row)}</Fragment>):<p>Nenhum resultado. Revise os filtros.</p>}
    {pages}
  </div>;
}

// Lista curta: com campos extras ou detalhes, a linha abre um popup que reúne os dados e as ações.
export function RecordTable<T>({name,rows,columns,actions,details,titleOf,extraSearch,empty='Nenhum registro para exibir.'}:TableProps<T>){
  const brief=columns.filter(col=>!col.detail);
  const popup=!!details||brief.length<columns.length;
  const status=columns.find(col=>col.label==='Situação');
  const facet=status??columns.find(col=>['Departamento','Ambiente','Tipo'].includes(col.label));
  const {toolbar,pages,shown,state,order,expanded,expand}=useRecords({
    name,rows,facet:facet?.text,facetLabel:facet?.label,
    describe:row=>[...columns.map(col=>col.text(row)),extraSearch?.(row)].join(' ')
  },brief);
  if(!rows.length)return <p className="list-empty">{empty}</p>;
  const heading=titleOf??((row:T)=>brief[0]?.text(row)??name);
  const at=!expanded?-1:sameRecord(expanded.row,rows[expanded.index])?expanded.index:rows.findIndex(row=>sameRecord(expanded.row,row));
  const live=rows[at];
  const position=shown.findIndex(item=>item.index===at);
  return <div className="records">
    {toolbar}
    {!shown.length?<p className="list-empty">Nenhum resultado. Revise os filtros.</p>:
      <div className="list-scroll" role="region" tabIndex={0} aria-label={name}>
        <table aria-label={name}><thead><tr>
          {brief.map(({label},index)=>{
            const sort=state.sort===index?(state.descending?'descending':'ascending'):'none';
            return <th key={index} scope="col" aria-sort={sort}>
              <button type="button" onClick={()=>order(index)} title={'Ordenar por '+label}>{label}
                <span aria-hidden="true">{sort==='none'?'↕':sort==='ascending'?'↑':'↓'}</span></button>
            </th>;
          })}
          {(actions||popup)&&<th scope="col">{popup?'Detalhes':'Ações'}</th>}
        </tr></thead><tbody>{shown.map(({row,index})=>
          <tr key={index} data-open={popup||undefined} onClick={popup?rowClick(()=>expand({row,index})):undefined}>
            {brief.map((col,i)=><td key={i}>{col.render?col.render(row):popup&&col===status&&col.text(row)!=='—'?<Status text={col.text(row)}/>:col.text(row)}</td>)}
            {popup?<td><button className="list-detail" type="button" aria-haspopup="dialog" aria-label={'Abrir detalhes de '+heading(row)}
              onClick={()=>expand({row,index})}>Abrir <span aria-hidden="true">›</span></button></td>:actions&&<td>{actions(row)}</td>}
          </tr>)}</tbody></table>
      </div>}
    {pages}
    {popup&&live!==undefined&&<DetailDialog title={heading(live)} subtitle={name.replace(/^./,c=>c.toUpperCase())}
      status={status&&status.text(live)!=='—'?status.text(live):undefined}
      close={()=>expand(null)} actions={actions?.(live)}
      step={position<0?undefined:{position,count:shown.length,move:delta=>{const next=shown[position+delta];if(next)expand(next);}}}>
      {details?details(live):<Facts items={columns.filter(col=>col!==status).map(col=>({label:col.label,
        value:col.render?col.render(live):col.text(live),copy:col.copy&&col.text(live)!=='—'?col.text(live):undefined}))}/>}
    </DetailDialog>}
  </div>;
}

function Nested({value}:{value:object}){
  const line=(item:unknown)=>item!==null&&typeof item==='object'
    ?detailKeys([item as Record<string,unknown>]).map(key=>displayLabel(key)+': '+displayValue(key,(item as Record<string,unknown>)[key])).join(' · ')
    :String(item??'—');
  const rows=Array.isArray(value)?value:[value];
  return rows.length?<ul>{rows.map((item,index)=><li key={index}>{line(item)}</li>)}</ul>:<>—</>;
}

/** Sem keys, a lista escolhe os campos principais e deixa os demais no popup. */
export function Records<T extends Record<string,unknown>>({name,rows,keys,heading=displayLabel,format,empty,actions}:{
  name:string;rows:T[];keys?:string[];heading?:(key:string)=>string;format?:(key:string,row:T)=>string;
  empty?:string;actions?:(row:T)=>ReactNode
}){
  const brief=keys??listKeys(rows);
  const all=keys??[...brief,...detailKeys(rows).filter(key=>!brief.includes(key))];
  const main=titleKey(brief)??brief[0];
  const show=(key:string,row:T)=>format?.(key,row)??displayValue(key,row[key]);
  return <RecordTable<T> name={name} rows={rows} actions={actions} empty={empty} titleOf={main?row=>show(main,row):undefined}
    columns={all.map(key=>{
      const text=(row:T)=>show(key,row);
      const detail=!brief.includes(key);
      return {label:heading(key),text,detail,copy:key==='id',sort:(row:T)=>sortValueOf(key,row[key],text(row)),
        render:detail?(row:T)=>{
          const value=row[key];
          return value!==null&&typeof value==='object'?<Nested value={value}/>:text(row);
        }:undefined};
    })}/>;
}
