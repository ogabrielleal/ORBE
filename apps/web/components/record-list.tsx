'use client';

import { Fragment, useId, useState, type ReactNode } from 'react';
import { displayLabel, displayValue } from '../lib/display-labels';
import { initialList, listPage } from '../lib/record-list';
import { Icon } from './icon';

export function SearchField({label,query,change}:{label:string;query:string;change:(query:string)=>void}){
  return <label className="list-search"><Icon name="search" size={17}/>
    <input type="search" aria-label={label} placeholder={label} value={query} onChange={e=>change(e.target.value)}/>
  </label>;
}

type Filters<T>={
  name:string; rows:readonly T[]; describe:(row:T)=>string; facet?:(row:T)=>string; facetLabel?:string;
};
type Column<T>={label:string; text:(row:T)=>string; sort?:(row:T)=>string|number; render?:(row:T)=>ReactNode};
type TableProps<T>={
  name:string;rows:readonly T[];columns:Column<T>[];actions?:(row:T)=>ReactNode;
  details?:(row:T)=>ReactNode;extraSearch?:(row:T)=>string;empty?:string;
};

function useRecords<T>({name,rows,describe,facet,facetLabel}:Filters<T>,columns:Column<T>[]=[]){
  const [state,set]=useState(initialList);
  const [expanded,expand]=useState<T|null>(null);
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

export function RecordTable<T>({name,rows,columns,actions,details,extraSearch,empty='Nenhum registro para exibir.'}:TableProps<T>){
  const id=useId();
  const facet=columns.find(col=>col.label==='Situação')??columns.find(col=>['Departamento','Ambiente','Tipo'].includes(col.label));
  const {toolbar,pages,shown,state,order,expanded,expand}=useRecords({
    name,rows,facet:facet?.text,facetLabel:facet?.label,
    describe:row=>[...columns.map(col=>col.text(row)),extraSearch?.(row)].join(' ')
  },columns);
  if(!rows.length)return <p className="list-empty">{empty}</p>;
  return <div className="records">
    {toolbar}
    {!shown.length?<p className="list-empty">Nenhum resultado. Revise os filtros.</p>:
      <div className="list-scroll" role="region" tabIndex={0} aria-label={name}>
        <table aria-label={name}><thead><tr>
          {columns.map(({label},index)=>{
            const sort=state.sort===index?(state.descending?'descending':'ascending'):'none';
            return <th key={index} scope="col" aria-sort={sort}>
              <button type="button" onClick={()=>order(index)} title={'Ordenar por '+label}>{label}
                <span aria-hidden="true">{sort==='none'?'↕':sort==='ascending'?'↑':'↓'}</span></button>
            </th>;
          })}
          {(actions||details)&&<th scope="col">{actions?'Ações':'Detalhes'}</th>}
        </tr></thead><tbody>{shown.map(({row,index})=>{
          const visible=expanded===row;
          return <Fragment key={index}>
            <tr>{columns.map((col,i)=><td key={i}>{col.render?col.render(row):col.text(row)}</td>)}
              {(actions||details)&&<td>{actions?.(row)}
                {details&&<button className="list-detail" type="button" aria-expanded={visible} aria-controls={id+'-'+index}
                  onClick={()=>expand(visible?null:row)}>{visible?'Fechar':'Ver detalhes'}</button>}
              </td>}
            </tr>
            {details&&<tr id={id+'-'+index} hidden={!visible}><td colSpan={columns.length+1}>{visible&&details(row)}</td></tr>}
          </Fragment>;
        })}</tbody></table>
      </div>}
    {pages}
  </div>;
}

export function Records<T extends Record<string,unknown>>({name,rows,keys,heading=displayLabel,format,empty,actions}:{
  name:string;rows:T[];keys:string[];heading?:(key:string)=>string;format?:(key:string,row:T)=>string;
  empty?:string;actions?:(row:T)=>ReactNode
}){
  return <RecordTable<T> name={name} rows={rows} actions={actions} empty={empty}
    columns={keys.map(key=>({
      label:heading(key),text:row=>format?.(key,row)??displayValue(key,row[key]),
      sort:row=>{
        const value=row[key];
        if(typeof value==='number')return value;
        if(typeof value==='string'){
          if(/(?:_at|At)$/.test(key)&&Number.isFinite(Date.parse(value)))return Date.parse(value);
          if(/^\d{4}-\d\d-\d\d$/.test(value))return value;
          if(/(?:_cents|Cents)$/.test(key)&&/^-?\d+$/.test(value)&&Number.isSafeInteger(Number(value)))return Number(value);
        }
        return format?.(key,row)??displayValue(key,value);
      }
    }))}/>;
}
