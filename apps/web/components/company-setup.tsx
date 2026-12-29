'use client';

import { useEffect, useState } from 'react';
import { useAuth } from './auth-provider';
import { apiRequest } from '../lib/api';
import { confirmed, setupRows, type Pack, type Prefs, type SetupRow, type Suggestions } from '../lib/company-setup';
import type { Choice } from '../lib/choices';
import { DetailDialog } from './detail-dialog';
import s from './company-setup.module.css';

type Props={
  tenant:string;company:{id:string;name:string};draft:Prefs;packs:readonly Pack[];cities:readonly Choice[];
  close:()=>void;save:(preferences:Prefs,company:Prefs)=>Promise<void>;
};
const headings={preferences:'Configurações de cálculo',company:'Cadastro da empresa'};

/** Reads the latest issued notes and the registration, shows where each value came from and saves only what is confirmed. */
export function CompanySetup({tenant,company,draft,packs,cities,close,save}:Props){
  const {getAccessToken}=useAuth();
  const [data,setData]=useState<Suggestions>(),[rows,setRows]=useState<SetupRow[]>([]),[error,setError]=useState(''),[busy,setBusy]=useState(false);
  const cityName=(code:string)=>cities.find(c=>c.value===code)?.text??code;
  useEffect(()=>{
    let alive=true;
    getAccessToken().then(token=>apiRequest<Suggestions>('/tenants/current/calculation-defaults/'+company.id+'/suggestions',token,{tenantId:tenant}))
      .then(found=>{if(alive){setData(found);setRows(setupRows(found,draft,packs,cityName));}})
      .catch(e=>{if(alive)setError(e instanceof Error?e.message:'Não foi possível ler as notas.');});
    return ()=>{alive=false;};
    // The dialog is a snapshot: later edits of the form do not change it.
  },[tenant,company.id,getAccessToken]);
  const result=confirmed(rows,draft,packs);
  const update=(row:SetupRow,fields:Partial<SetupRow>)=>setRows(all=>all.map(r=>r===row?{...r,...fields}:r));
  const name=(row:SetupRow,value:string)=>row.choices.find(c=>c.value===value)?.text??
    (/city|municipality/i.test(row.key)?cityName(value):packs.find(p=>row.key==='fiscalPack'&&p.code===value)?.name)??value;
  async function apply(){
    setBusy(true);setError('');
    try{await save(result.preferences,result.company);close();}
    catch(e){setError(e instanceof Error?e.message:'Não foi possível salvar.');setBusy(false);}
  }
  return <DetailDialog title="Configurar automaticamente" subtitle={company.name} close={close} keepOpen
    actions={<button type="button" disabled={busy||!result.count} onClick={()=>void apply()}>{busy?'Salvando…':'Confirmar e salvar'+(result.count?' ('+result.count+')':'')}</button>}>
    {error&&<p role="alert" className={s.error}>{error}</p>}
    {!data&&!error&&<p role="status">Lendo as últimas notas emitidas…</p>}
    {data&&<>
      <p>{data.notes?'Dados de '+data.notes+' '+(data.notes===1?'nota recente emitida':'notas recentes emitidas')+' pela empresa e do cadastro.':'Nenhuma nota emitida pela empresa pôde ser lida. As sugestões vêm só do cadastro.'}
        {data.unread>0&&' '+data.unread+' não '+(data.unread===1?'pôde':'puderam')+' ser lida'+(data.unread===1?'':'s')+'.'} Nada é salvo antes da sua confirmação, que inclui também o que você já alterou no formulário.</p>
      {!rows.length&&<p>Nenhuma sugestão disponível. Importe uma NF-e ou NFS-e emitida pela empresa, ou preencha pelas listas.</p>}
      {(['preferences','company'] as const).map(target=>{
        const group=rows.filter(r=>r.target===target);
        return group.length>0&&<section key={target}><h3>{headings[target]}</h3>{group.map(row=>{
          const same=row.choices.length===1&&row.choices[0]!.value===row.current;
          const picked=row.choices.find(c=>c.value===row.value);
          return <div key={row.key} className={s.row} data-same={same||undefined}>
            {same?<span className={s.mark} aria-hidden="true">✓</span>:<input type="checkbox" aria-label={'Usar '+row.label} checked={row.selected&&!!row.value} disabled={busy||!row.value}
              onChange={e=>update(row,{selected:e.target.checked})}/>}
            <div><strong>{row.label}</strong>
              {row.choices.length>1||(!row.value&&!same)?<select aria-label={row.label} value={row.value} disabled={busy} onChange={e=>update(row,{value:e.target.value,selected:!!e.target.value})}>
                <option value="">Escolher</option>{row.choices.map(c=><option key={c.value} value={c.value}>{c.text} · {c.source}</option>)}</select>
                :<span>{row.choices[0]!.text}</span>}
              <small>{same?'Já configurado':[picked?.source,row.current?'Atual: '+name(row,row.current):''].filter(Boolean).join(' · ')}</small>
              {row.note&&!same&&<small className={s.note}>{row.note}</small>}
            </div>
          </div>;
        })}</section>;
      })}
    </>}
  </DetailDialog>;
}
