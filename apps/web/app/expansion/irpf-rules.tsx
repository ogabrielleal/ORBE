'use client';

import { useState } from 'react';
import { Facts, SourceLinks } from '@/components/detail-dialog';
import { RecordTable } from '@/components/record-list';
import { displayValue } from '@/lib/display-labels';
import { buildRules, draftFrom, emptyBracket, emptyReference, emptyRules, knownRules, percent, reais, referencesOf, type RulesDraft } from '@/lib/irpf-rules';
import s from './irpf-rules.module.css';

type Version={id:string;taxYear:number;versionNumber:number;status:string;rules:unknown;sourceReferences:unknown;createdAt?:string;approvedAt?:string|null;activatedAt?:string|null};
type Props={rows:Version[];year:string;busy:boolean;create:(body:unknown)=>Promise<boolean>;approve:(id:string)=>void;activate:(id:string)=>void};
const day=(value?:string|null)=>value?new Date(value).toLocaleDateString('pt-BR'):'—';
const plainDay=(value:string)=>value.split('-').reverse().join('/');
const today=()=>new Date().toLocaleDateString('sv-SE');

export function IrpfRulesPanel({rows,year,busy,create,approve,activate}:Props){
  const [draft,setDraft]=useState<RulesDraft>(()=>emptyRules(year)),[open,setOpen]=useState(false),[tried,setTried]=useState(false);
  const built=buildRules(draft,today());
  const set=(fields:Partial<RulesDraft>)=>setDraft(old=>({...old,...fields}));
  const bracket=(index:number,fields:object)=>set({brackets:draft.brackets.map((b,i)=>i===index?{...b,...fields}:b)});
  const source=(index:number,fields:object)=>set({sources:draft.sources.map((b,i)=>i===index?{...b,...fields}:b)});
  function clear(){setDraft(emptyRules(year));setTried(false);}
  async function send(){
    setTried(true);
    if(built.errors.length)return;
    if(await create({taxYear:built.year,rules:built.rules,sourceReferences:built.sources})){clear();setOpen(false);}
  }
  function reuse(row:Version){
    if(!knownRules(row.rules))return;
    setDraft(draftFrom(row.taxYear,row.rules,row.sourceReferences));setTried(false);setOpen(true);
    setTimeout(()=>document.getElementById('irpf-rules-form')?.scrollIntoView({block:'start'}),60);
  }
  const field=(label:string,value:string,change:(value:string)=>void,hint?:string,more:object={})=><label className="work-field"><span>{label}</span>
    <input inputMode="decimal" maxLength={24} value={value} onChange={e=>change(e.target.value)} {...more}/>{hint&&<small>{hint}</small>}</label>;
  const remove=(label:string,run:()=>void)=><button type="button" className={s.remove} aria-label={label} title="Remover" onClick={run}>×</button>;
  return <section className="management-card"><h2>Regras anuais do IRPF</h2>
    <p className="management-muted">Nenhuma alíquota ou dedução é presumida pelo sistema. Cadastre os valores da fonte oficial, peça a aprovação de outra pessoa e ative a versão do ano-calendário.</p>
    <details id="irpf-rules-form" className="form-card" open={open} onToggle={e=>setOpen(e.currentTarget.open)}><summary>Cadastrar versão de regras</summary>
      <fieldset className={s.form} disabled={busy}>
        <div className="management-form">
          {field('Ano-calendário',draft.year,year=>set({year}),undefined,{inputMode:'numeric',maxLength:4})}
          {field('Desconto simplificado (%)',draft.rate,rate=>set({rate}))}
          {field('Limite do desconto simplificado (R$)',draft.cap,cap=>set({cap}))}
          {field('Limite das deduções legais (R$, opcional)',draft.legalCap,legalCap=>set({legalCap}),'Em branco, não há limite total.')}
          {field('Isenção anual (R$, opcional)',draft.exemption,exemption=>set({exemption}),'Base de cálculo até este valor não gera imposto.')}
        </div>
        <fieldset className={s.group}><legend>Faixas da tabela progressiva anual</legend>
          <p>Da menor para a maior. A última faixa não tem limite.</p>
          {draft.brackets.map((row,index)=>{
            const last=index===draft.brackets.length-1,name='Faixa '+(index+1);
            return <div className={s.row} key={index} role="group" aria-label={name}><b>{name}</b>
              {field('Base até (R$)',last?'Sem limite':row.upTo,upTo=>bracket(index,{upTo}),undefined,{disabled:last})}
              {field('Alíquota (%)',row.rate,rate=>bracket(index,{rate}))}
              {field('Parcela a deduzir (R$)',row.deduction,deduction=>bracket(index,{deduction}))}
              {draft.brackets.length>1&&remove('Remover faixa '+(index+1),()=>set({brackets:draft.brackets.filter((_,i)=>i!==index)}))}
            </div>;})}
          <button type="button" className={s.add} disabled={draft.brackets.length>=20} onClick={()=>set({brackets:[...draft.brackets,emptyBracket()]})}>Adicionar faixa</button>
        </fieldset>
        <fieldset className={s.group}><legend>Fontes oficiais</legend>
          {draft.sources.map((row,index)=><div className={s.row} key={index} role="group" aria-label={'Fonte '+(index+1)}><b>Fonte {index+1}</b>
            {field('Título',row.title,title=>source(index,{title}),undefined,{inputMode:'text',maxLength:200})}
            {field('Endereço HTTPS',row.url,url=>source(index,{url}),undefined,{inputMode:'url',maxLength:500,type:'url'})}
            {field('Conferida em',row.checkedAt,checkedAt=>source(index,{checkedAt}),undefined,{type:'date',max:today()})}
            {draft.sources.length>1&&remove('Remover fonte '+(index+1),()=>set({sources:draft.sources.filter((_,i)=>i!==index)}))}
          </div>)}
          <button type="button" className={s.add} disabled={draft.sources.length>=20} onClick={()=>set({sources:[...draft.sources,emptyReference()]})}>Adicionar fonte</button>
        </fieldset>
        {built.notes.length>0&&<div className={s.notes} role="status"><strong>Confira</strong><ul>{built.notes.map(note=><li key={note}>{note}</li>)}</ul></div>}
        {tried&&built.errors.length>0&&<div className={s.errors} role="alert"><strong>Corrija antes de criar</strong><ul>{built.errors.map(error=><li key={error}>{error}</li>)}</ul></div>}
        <div className="work-actions"><button type="button" onClick={()=>void send()}>Criar versão em rascunho</button>
          <button type="button" className="cancel-draft" onClick={clear}>Cancelar edição</button></div>
      </fieldset>
    </details>
    <RecordTable name="regras anuais" rows={rows} empty="Nenhuma versão de regras cadastrada." titleOf={r=>'IRPF '+r.taxYear+' · versão '+r.versionNumber}
      columns={[{label:'Ano-calendário',text:r=>String(r.taxYear)},{label:'Versão',text:r=>String(r.versionNumber),sort:r=>r.versionNumber},
        {label:'Situação',text:r=>displayValue('status',r.status)},{label:'Criada em',text:r=>day(r.createdAt),sort:r=>r.createdAt??''}]}
      details={r=><RulesDetail row={r}/>}
      actions={r=><>
        {['draft','in_review'].includes(r.status)&&<button type="button" disabled={busy} onClick={()=>approve(r.id)}>Aprovar</button>}
        {r.status==='approved'&&<button type="button" disabled={busy} onClick={()=>activate(r.id)}>Ativar</button>}
        {knownRules(r.rules)&&<button type="button" disabled={busy} onClick={()=>reuse(r)}>Usar como base</button>}
      </>}/>
  </section>;
}

/** What the approver has to check, in the same units as the official table. */
function RulesDetail({row}:{row:Version}){
  const {rules}=row,references=referencesOf(row.sourceReferences);
  const linked=references.filter(r=>/^https:\/\//i.test(r.url)),others=references.filter(r=>!/^https:\/\//i.test(r.url));
  const money=(value?:string|null)=>value==null?'Não informado':'R$ '+reais(String(value));
  return <>
    {knownRules(rules)?<>
      <Facts items={[{label:'Desconto simplificado',value:percent(Number(rules.simplifiedDeductionRateBps))+'%'},{label:'Limite do desconto simplificado',value:money(rules.simplifiedDeductionCapCents)},
        {label:'Limite das deduções legais',value:money(rules.legalDeductionCapCents)},{label:'Isenção anual',value:money(rules.annualExemptionCents)},
        {label:'Aprovada em',value:day(row.approvedAt)},{label:'Ativada em',value:day(row.activatedAt)}]}/>
      <h3>Faixas</h3>
      <div className={s.scroll} role="region" tabIndex={0} aria-label="Faixas da tabela"><table><thead><tr><th scope="col">Base até</th><th scope="col">Alíquota</th><th scope="col">Parcela a deduzir</th></tr></thead>
        <tbody>{rules.brackets.map((b,index)=><tr key={index}><td>{b.upToCents==null?'Sem limite':money(b.upToCents)}</td><td>{percent(Number(b.rateBps))}%</td><td>{money(b.deductionCents)}</td></tr>)}</tbody></table></div>
    </>:<><h3>Regras</h3><p>Esta versão tem conteúdo fora do formulário e é mostrada como foi salva.</p><pre className={s.raw}>{JSON.stringify(rules,null,2)}</pre></>}
    <SourceLinks links={linked.map(r=>({url:r.url,title:(r.title||r.url)+(r.checkedAt?' · conferida em '+plainDay(r.checkedAt):'')}))}/>
    {others.length>0&&<ul>{others.map((r,index)=><li key={index}>{[r.title,r.url].filter(Boolean).join(' · ')}</li>)}</ul>}
    {!references.length&&<p>Nenhuma fonte informada nesta versão.</p>}
  </>;
}
