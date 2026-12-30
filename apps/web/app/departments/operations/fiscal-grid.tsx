'use client';
import {useEffect,useState,type ReactNode} from 'react';
import {newFiscalDocument,newTaxItem,type FormData} from '@/lib/department-actions';
import {codeLabels,codes,guideItem,inspectCodes,type Code,type Guidance} from '@/lib/fiscal-guidance';
import {suggestOperation,type FiscalDocument,type SiegAnalysis} from '@/lib/item-analysis';
import {DetailDialog,rowClick} from '@/components/detail-dialog';
import {benefitsFor,loadLocalRates,percent as asPercent,type LocalRates} from '@/lib/local-rates';
import {CatalogSearch} from './catalog';
import {brl} from './reports';
import s from './workflow.module.css';

const bases={icmsBaseCents:'ICMS',issBaseCents:'ISS',ipiBaseCents:'IPI',pisBaseCents:'PIS',
  cofinsBaseCents:'COFINS',reformBaseCents:'IBS/CBS',isBaseCents:'IS',ibsSimplesCents:'IBS do Simples',cbsSimplesCents:'CBS do Simples',
  icmsCents:'ICMS',icmsSimplesCents:'ICMS do Simples',icmsStBaseCents:'ICMS-ST',icmsStCents:'ICMS-ST',issCents:'ISS',issWithheldCents:'ISS retido',
  ipiCents:'IPI',pisCents:'PIS',cofinsCents:'COFINS',ibsCents:'IBS',cbsCents:'CBS',isCents:'IS'};
/** Values stated in the invoice. They are amounts, not bases. */
const amounts=['ibsSimplesCents','cbsSimplesCents','icmsCents','icmsSimplesCents','icmsStCents','issCents','issWithheldCents','ipiCents','pisCents','cofinsCents','ibsCents','cbsCents','isCents'];
/** Texts and values of the item that the reviewer can rewrite. */
const texts={description:'Descrição',sku:'Código do produto',unit:'Unidade'};
const plain:Record<string,string>={...texts,operation:'Natureza da operação',grossCents:'Valor do item',quantityMilli:'Quantidade',supplierRegime:'Regime do fornecedor',ipiCredit:'Insumo da industrialização',purchaseUse:'Destino da compra'};
const uses:Record<string,string>={RESALE:'Revenda',INPUT:'Insumo da industrialização',USE:'Uso e consumo',ASSET:'Ativo imobilizado'};
const inMeta=(field:string)=>!Object.hasOwn(bases,field)&&!Object.hasOwn(texts,field)&&!['grossCents','quantityMilli'].includes(field);
/** Only a supplier in the Simples states these. */
const stated=['ibsSimplesCents','cbsSimplesCents','icmsSimplesCents'];
/** Invoices that rightly have no base of ICMS or ISS: exempt, substitution, Simples, or a service taken. */
function free(tax:string,meta:FormData,item:FormData){
  if(tax==='ICMS')return !!meta.csosn||['30','40','41','50','51','60','61'].includes(String(meta.cst??'').slice(-2));
  return tax==='ISS'&&(meta.issTreatment==='EXEMPT'||meta.operation==='SERVICO_TOMADO'&&!Number(item.issWithheldCents));
}
const nameOf=(field:string)=>field==='icmsStBaseCents'?'Preço final ou base da substituição (ICMS-ST)':(amounts.includes(field)?'Valor de ':'Base de ')+bases[field as Base];
const percent=(v:unknown)=>(Number(v)/100).toLocaleString('pt-BR')+'%';
function shownValue(field:string,v:unknown){
  if(v==null||v==='')return field==='internalRateBps'?'geral':'ausente';
  if(Object.hasOwn(bases,field)||field==='grossCents')return brl(String(v));
  if(field==='quantityMilli')return (Number(v)/1000).toLocaleString('pt-BR');
  if(field==='internalRateBps'||field==='stMarginBps')return percent(v);
  if(field==='purchaseUse')return uses[String(v)]??String(v);
  return field==='ipiCredit'?(v==='YES'?'sim':'não'):String(v);
}
const labelFor=(field:string)=>Object.hasOwn(bases,field)?nameOf(field):field==='internalRateBps'?'Alíquota do produto no estado':field==='stMarginBps'?'IVA-ST do produto':plain[field]??codeLabels[field as Code];
/** Rates that exist in São Paulo. The API checks them against the pack. */
const productRates=['700','1200','1800','2000','2500','3000'];
const regimes={NORMAL:'Regime regular',SIMPLES:'Simples Nacional',MEI:'MEI'};
type Base=keyof typeof bases;
const fields=Object.keys(bases) as Base[];
/** IVA-ST as a percentage. Keeps what is being typed, such as "28,", and stores hundredths of a percent. */
function Decimal({label,value,save,scale=100,hint}:{label:string;value:string;save:(value:string)=>void;scale?:number;hint?:string}){
  const [typed,type]=useState('');
  const parse=(text:string)=>/\d/.test(text)?String(Math.round(Number(text.replace(',','.'))*scale)):'';
  return <label>{label}<input inputMode="decimal" placeholder="Não informado"
    value={parse(typed)===value?typed:value&&String(Number(value)/scale).replace('.',',')}
    onChange={e=>{const text=e.target.value;if((scale===100?/^\d{0,3}(,\d{0,2})?$/:/^\d{0,10}(,\d{0,3})?$/).test(text)){type(text);save(parse(text));}}}/>
    {hint&&<small>{hint}</small>}</label>;
}
/** Lower load that the state gives to the product. Nothing changes until the reviewer confirms it. */
function LoadHint({state,ncm,day,value,apply}:{state:string;ncm:string;day:string;value:string;apply:(bps:string,basis:string)=>void}){
  const [table,set]=useState<LocalRates>();
  useEffect(()=>{let alive=true;loadLocalRates().then(v=>{if(alive)set(v);}).catch(()=>{});return ()=>{alive=false;};},[]);
  const place=table?.icms.find(x=>x.state===state),found=benefitsFor(place,ncm,day);
  if(!found.length)return null;
  return <div className={s.suggestion}><strong>Este produto pode ter carga menor em {state}</strong>
    {found.map(b=><div key={b.basis}><p>{asPercent(b.bps)} · {b.text}</p><p><a href={place!.benefits!.url} target="_blank" rel="noreferrer">RICMS, {b.basis} ↗</a></p>
      {(b.condition||b.capped)&&<p>{[b.condition,b.capped&&'O crédito da compra fica limitado a essa carga'].filter(Boolean).join('. ')}.</p>}
      {value===String(b.bps)?<p role="status">Carga informada neste item.</p>:<button type="button" onClick={()=>apply(String(b.bps),'RICMS da '+(state==='BA'?'Bahia':state)+', '+b.basis+': carga de '+asPercent(b.bps))}>Confirmar carga de {asPercent(b.bps)}</button>}
    </div>)}</div>;
}
type Props={start?:string;analysis?:SiegAnalysis;docs:FormData[];change:(docs:FormData[])=>void;period:string;guide?:Guidance;
  fill?:(index:number,item:FormData)=>ReactNode;pending?:(index:number,item:FormData)=>boolean;
  details?:(value:FormData,path:string,change:(v:FormData)=>void)=>ReactNode};
function items(doc:FormData){return (doc.normalizedPayload as FormData).items as FormData[];}
function replace(doc:FormData,lines:FormData[]){
  return {...doc,normalizedPayload:{...doc.normalizedPayload as FormData,items:lines}};
}

export function SavedReview({edit,doc,changes,update,guide,period,amount,reasons,explain,remember,keep}:{doc:FiscalDocument;edit?:boolean;
  reasons:Record<string,string>;explain:(index:number,value:string)=>void;remember:number[];keep:(index:number,on:boolean)=>void;
  amount:(label:string,value:string,save:(value:string)=>void)=>ReactNode;changes:FormData[];
  update:(rows:FormData[])=>void;guide?:Guidance;period:string}){
  if(!doc.explicit||!doc.items?.length)return <p>Documento sem itens individualizados. Confira a origem antes de validar.</p>;
  const lines:FormData[]=doc.items.map(row=>{
    const metadata:FormData={operation:row.operation,origin:row.origin??'',destination:row.destination??'',
      cnae:row.cnae??'',customerType:row.customerType??'',supplierRegime:row.supplierRegime??'',issTreatment:row.issTreatment??'',internalRateBps:row.internalRateBps??'',stMarginBps:row.stMarginBps??'',ipiCredit:row.ipiCredit??'',purchaseUse:row.purchaseUse??''};
    for(const key of codes)metadata[key]=key==='cst'?row.icmsCst??row.cst:row[key]??'';
    return {metadata,description:row.description,sku:row.sku,unit:row.unit,quantityMilli:row.quantity??'',ipiCents:row.ipi??'',pisCents:row.pis??'',cofinsCents:row.cofins??'',grossCents:row.gross??'',reformBaseCents:row.reformBase??'',
      icmsBaseCents:row.icmsBase??'',issBaseCents:row.issBase??'',ipiBaseCents:row.ipiBase??'',
      pisBaseCents:row.pisBase??'',cofinsBaseCents:row.cofinsBase??'',
      isBaseCents:row.isBase??'',ibsCents:row.ibs??'',cbsCents:row.cbs??'',isCents:row.is??'',ibsSimplesCents:row.ibsSimples??'',cbsSimplesCents:row.cbsSimples??'',
      icmsCents:row.icms??'',icmsSimplesCents:row.icmsSimples??'',icmsStBaseCents:row.icmsStBase??'',icmsStCents:row.icmsSt??'',issCents:row.iss??'',issWithheldCents:row.retained??''};
  });
  const edited=structuredClone(lines);
  for(const c of changes){
    const item=edited[Number(c.index)-1]!,field=String(c.field);
    if(!inMeta(field))item[field]=c.after!;
    else (item.metadata as FormData)[field]=c.after!;
  }
  const entry:FormData={documentKey:doc.key,documentType:doc.type,documentNumber:doc.number??'',issuedAt:doc.date,
    grossAmountCents:doc.gross,normalizedPayload:{items:edited,xmlOrigin:!!doc.xmlOrigin}};
  function save(docs:FormData[]){
    update(items(docs[0]!).flatMap((item,i)=>[...codes,'supplierRegime','internalRateBps','stMarginBps','ipiCredit','purchaseUse','operation',...Object.keys(texts),'grossCents','quantityMilli',...fields].flatMap(field=>{
      const read=(row:FormData)=>(inMeta(field)?row.metadata as FormData:row)[field]??'';
      const before=read(lines[i]!),after=read(item);
      return before===after?[]:[{index:i+1,field,before,after}];
    })));
  }
  const analysis=doc.analysis;
  const applicable=analysis?.items.flatMap(x=>x.changes).filter(c=>!changes.some(e=>e.index===c.index&&e.field===c.field))??[];
  function needsReason(i:number,item:FormData){
    const info=analysis?.items[i],meta=item.metadata as FormData;
    return Boolean(doc.synced&&info&&(info.issues.length||info.ambiguous||!info.evidence.length||
      info.evidence.some(hit=>Object.entries(hit.proposed).some(([k,v])=>meta[k]!==v))));
  }
  function fill(i:number,item:FormData){
    const purchase=doc.items![i]!.direction!=='SAIDA';
    const service=doc.type==='NFSE';
    const missing=fields.filter(k=>!lines[i]![k]&&(purchase||!stated.includes(k))&&!(service?/^(icms|ipi)/:/^iss/).test(k));
    const supplier=String((item.metadata as FormData).supplierRegime??'');
    const place=item.metadata as FormData;
    const interstate=purchase&&!service&&!!place.origin&&!!place.destination&&place.origin!==place.destination;
    const difal=interstate&&guide?.rules.some(r=>r.tax==='DIFAL'),advance=interstate&&guide?.rules.some(r=>r.tax==='ANTECIPACAO');
    const home=String((purchase?place.destination:place.origin)??''),others=!service&&!!home&&home!=='SP';
    const put=(next:FormData)=>save([replace(entry,edited.map((row,j)=>i===j?next:row))]);
    const answer=(field:string,value:string)=>put({...item,metadata:{...place,[field]:value}});
    const present=fields.filter(k=>lines[i]![k]);
    const info=analysis?.items[i],manual=needsReason(i,item);
    const inside=!purchase&&!!place.origin&&place.origin===place.destination,resale=interstate&&['','RESALE'].includes(String(place.purchaseUse??''));
    return <>
      {!service&&(inside||resale)&&guide?.rules.some(r=>['ICMS','ANTECIPACAO'].includes(r.tax))&&<LoadHint state={home} ncm={String(place.ncm??'')} day={doc.date.slice(0,10)} value={String(place.internalRateBps??'')}
        apply={(bps,basis)=>{answer('internalRateBps',bps);if(!reasons[i+1]?.trim())explain(i+1,basis);}}/>}
      {info&&<div className={s.suggestion}>
        <strong>Análise fiscal · {info.evidence.some(e=>e.memory)&&!info.ambiguous?'Decisão aprovada para este produto':info.ambiguous?'Revisar alternativas':!info.evidence.length?'Revisão manual':manual?'Conferir divergência':'Códigos de acordo com o catálogo'}</strong>
        {info.evidence.map((hit,j)=><div key={j}>
          <p>{hit.memory?hit.description:hit.tax+' · '+hit.code+' · '+hit.description+' · '+hit.similarity+'% de semelhança textual'}</p>
          {!!hit.expanded?.length&&<p>Abreviações interpretadas · {hit.expanded.join(', ')}</p>}
          {hit.sourceUrl?<a href={hit.sourceUrl} target="_blank" rel="noreferrer">{hit.legalBasis} ↗</a>:<p>{hit.legalBasis}</p>}
          <p>{Object.entries(hit.proposed).map(([k,v])=>codeLabels[k as Code]+' '+v).join(' · ')}</p>
        </div>)}
        {info.changes.map(c=><p key={c.field}>{codeLabels[c.field]} {doc.recheck?'registrado':'do XML'} · {c.before||'Ausente'} → {c.after}</p>)}
        {!!info.checks?.length&&<><p><strong>Conferência entre códigos</strong></p><ul>{info.checks.map(c=><li key={c.rule+c.text}>
          {c.level==='error'?'Incoerência':'Confirmar'} · {c.text} <a href={c.url} target="_blank" rel="noreferrer">{c.basis} ↗</a></li>)}</ul></>}
        {applicable.some(c=>c.index===i+1)&&<button type="button" onClick={()=>update([...changes,...applicable.filter(c=>c.index===i+1)])}>Aplicar sugestão ao item</button>}
        {manual&&<label>Justificativa e base legal do item {i+1}
          <input value={reasons[i+1]??''} maxLength={1000} onChange={e=>explain(i+1,e.target.value)} placeholder="Informe o fundamento se mantiver a divergência ou a revisão for manual"/>
        </label>}
        {!doc.recheck&&!info.evidence.some(e=>e.memory)&&<label className={s.keep}><input type="checkbox" checked={remember.includes(i+1)} onChange={e=>keep(i+1,e.target.checked)}/>
          Lembrar nos próximos documentos, após aprovação de outra pessoa</label>}
      </div>}
      <details open={edit}><summary>Editar dados do item</summary>
        <p>Muda só os dados usados no ORBE. O XML original continua guardado. Chave, data, participantes e total da nota não mudam aqui.</p>
        <div className={s.codes}>
          {Object.entries(texts).map(([k,label])=><label key={k}>{label}<input maxLength={220} value={String(item[k]??'')} onChange={e=>put({...item,[k]:e.target.value})}/></label>)}
          <label>Natureza da operação<input list="fiscal-operations" maxLength={60} value={String(place.operation??'')} onChange={e=>answer('operation',e.target.value)}/>
            <datalist id="fiscal-operations">{[...new Set(guide?.rules.map(r=>r.match.operation).filter(Boolean))].map(v=><option key={v} value={v}/>)}</datalist></label>
          <Decimal label="Quantidade" scale={1000} value={String(item.quantityMilli??'')} save={v=>put({...item,quantityMilli:v})}/>
          <div>{amount('Valor do item',String(item.grossCents??''),v=>{if(v)put({...item,grossCents:v});})}</div>
          {present.map(k=><div key={k}>{amount(nameOf(k),String(item[k]??''),v=>put({...item,[k]:v}))}</div>)}
        </div>
      </details>
      {others&&guide?.rules.some(r=>['ICMS','DIFAL'].includes(r.tax))&&<Decimal label={'Alíquota de ICMS do produto em '+home+' (%)'} value={String(place.internalRateBps??'')}
        save={v=>answer('internalRateBps',v)} hint={'Deixe vazio para usar a alíquota geral do estado.'+(purchase&&home==='BA'?' Some os 2% do fundo de pobreza quando o produto tiver.':'')+' Justifique a base legal na validação.'}/>}
      {purchase&&!service&&guide?.rules.some(r=>['ICMS','DIFAL','ANTECIPACAO'].includes(r.tax))&&<label>Destino da compra<select value={String(place.purchaseUse??'')} onChange={e=>answer('purchaseUse',e.target.value)}>
        <option value="">Conferir pelo CFOP de entrada</option>{Object.entries(uses).map(([id,text])=><option key={id} value={id}>{text}</option>)}</select>
        <small>{home==='BA'&&interstate?'Na Bahia, a revenda paga antecipação e o uso, consumo ou ativo paga DIFAL.':'Uso, consumo e ativo não dão crédito de ICMS nesta apuração.'}</small></label>}
      {purchase&&!service&&guide?.rules.some(r=>r.tax==='IPI')&&<label>A compra é insumo da industrialização?<select value={String(place.ipiCredit??'')} onChange={e=>answer('ipiCredit',e.target.value)}>
        <option value="">Conferir pelo CFOP</option><option value="YES">Sim, dá crédito de IPI</option><option value="NO">Não</option></select></label>}
      {difal&&!others&&<label>Alíquota de ICMS do produto no estado<select value={String(place.internalRateBps??'')} onChange={e=>save([replace(entry,edited.map((row,j)=>i===j?
        {...row,metadata:{...row.metadata as FormData,internalRateBps:e.target.value}}:row))])}>
        <option value="">Geral, de 18%</option>{productRates.map(b=><option key={b} value={b}>{Number(b)/100}%</option>)}</select>
        <small>Usada no DIFAL e na antecipação da compra interestadual. Justifique a base legal na validação.</small></label>}
      {advance&&<Decimal label="IVA-ST do produto no estado (%)" hint={'Preencha se o produto está em substituição tributária em '+home+' e o fornecedor não reteve o ICMS. Zero confirma que não está. Use o índice publicado pelo estado, sem ajuste.'} value={String(place.stMarginBps??'')} save={value=>save([replace(entry,edited.map((row,j)=>i===j?
        {...row,metadata:{...row.metadata as FormData,stMarginBps:value}}:row))])}/>}
      {!!missing.length&&<details><summary>Completar bases e valores ausentes</summary>
      <p>Informe apenas valores confirmados. O zero é um valor informado. Justifique a origem na validação.</p>
      {purchase&&<label>Regime do fornecedor<select value={supplier} onChange={e=>save([replace(entry,edited.map((row,j)=>i===j?
        {...row,metadata:{...row.metadata as FormData,supplierRegime:e.target.value}}:row))])}>
        <option value="">Conferir pela nota</option>{Object.entries(regimes).map(([id,text])=><option key={id} value={id}>{text}</option>)}</select>
        <small>Usado só quando a nota não informa o regime. Fornecedor do Simples exige o valor de CBS e IBS.</small></label>}
      <div className={s.codes}>{missing.map(k=><div key={k}>{amount(nameOf(k),String(item[k]??''),value=>{
        const rows=edited.map((row,j)=>i===j?{...row,[k]:value}:row);
        save([replace(entry,rows)]);
      })}</div>)}</div>
    </details>}</>;
  }
  return <>
    {analysis&&<div className={s.actions}>
      <strong>Análise fiscal · {analysis.pack?analysis.pack+' · versão '+analysis.version:'Sem catálogo vigente'}</strong>
      <span>{analysis.items.length} itens · {analysis.items.filter(x=>x.changes.length||x.issues.length).length} para revisar</span>
      {!!applicable.length&&<button type="button" onClick={()=>update([...changes,...applicable])}>Aplicar sugestões da nota ({applicable.length})</button>}
    </div>}
    <FiscalGrid start={edit?'0-0':''} analysis={analysis} docs={[entry]} change={save} period={period} guide={guide} fill={fill}
      pending={(i,item)=>needsReason(i,item)&&!reasons[i+1]?.trim()}/>
    {!!changes.length&&<div className={s.warn}>
      <strong>Justifique as correções no campo de mensagem e informe a base legal antes de validar.</strong>
      {changes.map(c=><p key={String(c.index)+c.field}>Item {String(c.index)} · {labelFor(String(c.field))} · {shownValue(String(c.field),c.before)} → {shownValue(String(c.field),c.after)}</p>)}
      {doc.analysis?.items.some(x=>x.evidence.some(e=>e.memory)&&x.changes.length)&&<p>As correções de decisões aprovadas foram preenchidas automaticamente. Confira antes de validar.</p>}
      <button type="button" className="secondary" onClick={()=>update([])}>Desfazer correções</button>
    </div>}
  </>;
}

export function FiscalGrid({start='',docs,change,period,guide,details,fill,analysis,pending}:Props){
  const [browse,openCatalog]=useState('');
  const [search,filter]=useState(''),[alerts,only]=useState(false),[pos,select]=useState(start),[page,turn]=useState(0);
  const rows=docs.flatMap((doc,d)=>items(doc).map((item,i)=>{
    const meta=item.metadata as FormData,service=doc.documentType==='NFSE';
    const taxes=new Set(guide?.rules.filter(r=>!r.match.operation||r.match.operation===meta.operation).map(r=>r.tax));
    const issues=inspectCodes(meta,service,taxes.has('IBS')||taxes.has('CBS'));
    if(doc.documentType==='CTE'){
      for(const name of ['NCM ausente','CST ou CSOSN ausente']){
        const idx=issues.indexOf(name);if(idx>=0)issues.splice(idx,1);
      }
    }
    const info=analysis?.items[i];
    if(info){
      for(const issue of info.issues)if(!issues.includes(issue))issues.push(issue);
      if(info.changes.some(c=>meta[c.field]!==c.after))issues.push(info.evidence.some(e=>e.memory)?'Divergência com a decisão aprovada':'Divergência com o catálogo aprovado');
    }
    if(guide?.rules.length&&!taxes.size)issues.push('Operação sem enquadramento no pacote');
    if(!item.description)issues.unshift('Descrição ausente');
    const xml=(doc.normalizedPayload as FormData).xmlOrigin===true;
    if((meta.taxClass||meta.reformCst||(xml&&(taxes.has('IBS')||taxes.has('CBS'))))&&!item.reformBaseCents&&!item.cbsSimplesCents)issues.push('Base de IBS/CBS ausente');
    const selective=guide?.rules.filter(r=>r.tax==='IS'&&r.match.taxClass===meta.isClass);
    const perUnit=selective?.length&&selective.every(r=>r.unitOnly);
    if(!perUnit&&(meta.isClass||(xml&&taxes.has('IS')))&&!item.isBaseCents)issues.push('Base do IS ausente');
    if(xml)for(const tax of ['ICMS','ISS','IPI','PIS','COFINS']){
      if(taxes.has(tax)&&!free(tax,meta,item)&&!item[tax.toLowerCase()+'BaseCents'])issues.push('Base de '+tax+' ausente');
    }
    if(!doc.documentKey)issues.push('Chave da nota ausente');
    if(String(doc.issuedAt).slice(0,7)!==period)issues.push('Emissão fora da competência');
    return {id:d+'-'+i,doc,d,item,i,meta,service,issues};
  }));
  const visible=rows.filter(r=>(!alerts||r.issues.length)&&(!search||
    [r.doc.documentKey,r.doc.documentNumber,r.item.description,r.item.sku,...Object.values(r.meta)].join(' ').toLowerCase().includes(search.toLowerCase())));
  const last=Math.max(0,Math.ceil(visible.length/15)-1),current=Math.min(page,last);
  const shown=visible.slice(current*15,current*15+15);
  // O item aberto continua no popup mesmo que a correção o tire do filtro.
  const row=rows.find(r=>r.id===pos),place=visible.findIndex(r=>r.id===pos);
  const suggestions=row&&!analysis?guideItem(String(row.item.description),row.meta,row.service,guide):[];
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
    select('');
  }
  function codeField(r:typeof rows[number],key:Code){
    return <label key={key}>{codeLabels[key]}<input aria-label={codeLabels[key]+' · nota '+(r.d+1)+' item '+(r.i+1)}
      value={String(r.meta[key]??'')} onChange={e=>apply(r,{[key]:e.target.value})}/></label>;
  }
  const count=rows.filter(r=>r.issues.length).length;
  return <div className={s.grid}>
    <div className={s.actions}>
      <strong>{docs.length} nota(s) · {rows.length} item(ns)</strong>
      <input type="search" placeholder="Nota, produto ou código" aria-label="Filtrar itens" value={search} onChange={e=>{filter(e.target.value);turn(0);select('');}}/>
      <button type="button" className="secondary" aria-pressed={alerts} onClick={()=>{only(!alerts);turn(0);select('');}}>{alerts?'Todos os itens':'Com alertas ('+count+')'}</button>
    </div>
    {docs.map((doc,d)=>{
      const sum=items(doc).reduce((n,it)=>n+BigInt(String(it.grossCents||0)),0n);
      return sum===BigInt(String(doc.grossAmountCents||0))?null:<p className={s.warn} key={d}>Nota {String(doc.documentNumber||d+1)} · itens {brl(sum)} e total {brl(String(doc.grossAmountCents))}. Confira descontos, frete, despesas e impostos antes de registrar.</p>;
    })}
    <div className={s.scroll}><table><thead><tr><th>Nota · item</th><th>Descrição</th><th>Códigos</th><th>Valor</th><th>Revisão</th></tr></thead>
      <tbody>{shown.map(r=><tr key={r.id} data-selected={row?.id===r.id} onClick={rowClick(()=>select(r.id))}>
        <td>{String(r.doc.documentType)} {String(r.doc.documentNumber||r.d+1)} · {r.i+1}</td>
        <td>{String(r.item.description||'Sem descrição')}</td>
        <td>{(r.service?['serviceCode','taxClass'] as const:['cfop','ncm'] as const).map(k=>r.meta[k]&&codeLabels[k]+' '+r.meta[k]).filter(Boolean).join(' · ')||'—'}</td>
        <td><strong>{brl(String(r.item.grossCents||0))}</strong></td>
        <td><button type="button" className="secondary" aria-haspopup="dialog" aria-label={'Conferir nota '+(r.d+1)+' item '+(r.i+1)} onClick={()=>select(r.id)}>{r.issues.length?r.issues.length+' alerta(s)':'Conferir'}</button>
          {pending?.(r.i,r.item)&&<small className={s.pending}>Justificativa pendente</small>}</td>
      </tr>)}</tbody></table></div>
    {!shown.length&&<p>Nenhum item nesta seleção.</p>}
    {last>0&&<div className={s.actions}><button type="button" disabled={!current} onClick={()=>{turn(current-1);select('');}}>Anterior</button>
      {current+1} de {last+1}<button type="button" disabled={current===last} onClick={()=>{turn(current+1);select('');}}>Próxima</button></div>}
    {row&&<DetailDialog title={'Nota '+String(row.doc.documentNumber||row.d+1)+' · Item '+(row.i+1)+' · '+String(row.item.description||'Sem descrição')}
      subtitle={String(row.doc.documentType)+' · '+brl(String(row.item.grossCents||0))} status={row.issues.length?row.issues.length+' a conferir':'Sem alertas'} close={()=>select('')}
      step={place<0?undefined:{position:place,count:visible.length,move:delta=>{const next=visible[place+delta];if(next){select(next.id);turn(Math.floor((place+delta)/15));}}}}>
      <div className={s.inspector+' '+s.grid} key={row.id}>
      <p>{String(row.meta.operation||'Natureza não informada')} · IA local · {hint?.label}</p>
      {!!row.issues.length&&<p className={s.warn}>{row.issues.join(' · ')}</p>}
      <div className={s.codes}>{codes.filter(k=>row.service?!['ncm','cfop','cest','csosn','cst'].includes(k):k!=='serviceCode').map(k=>codeField(row,k))}</div>
      <p>Base IBS/CBS {brl(String(row.item.reformBaseCents||'')||null)} · IBS {brl(String(row.item.ibsCents||'')||null)} · CBS {brl(String(row.item.cbsCents||'')||null)} · IS {brl(String(row.item.isCents||'')||null)}</p>
      <details onToggle={e=>openCatalog(e.currentTarget.open?row.id:'')}>
        <summary>Consultar catálogo fiscal</summary>
        {browse===row.id&&<CatalogSearch day={String(row.doc.issuedAt||period+'-01')} model={String(row.doc.documentType)}
          initial={String(row.service?row.meta.taxClass||'':row.meta.ncm||row.item.description||'')}
          apply={values=>apply(row,values)}/>}
      </details>
      {fill?.(row.i,row.item)}
      {suggestions.map(({rule,changes,common})=><div key={rule.code} className={s.suggestion}>
        <strong>{rule.tax} · {rule.code} · {rule.description}</strong>
        {rule.legalBasis&&rule.sourceUrl&&<p><a href={rule.sourceUrl} target="_blank" rel="noreferrer">{rule.legalBasis} ↗</a></p>}
        <p>Termos em comum · {common.join(', ')}. Confira a operação antes de aplicar.</p>
        {Object.entries(changes).map(([k,v])=><span key={k}>{codeLabels[k as Code]} {String(row.meta[k]||'—')} → {v} </span>)}
        <button type="button" onClick={()=>apply(row,changes)}>Aplicar sugestão ao item</button>
      </div>)}
      {!analysis&&!suggestions.length&&<p>{!guide?.sources.length?'Sem pacote aprovado com fontes para sugerir códigos.':
        !guide.rules.some(r=>r.description&&codes.some(k=>r.match[k]))?'O pacote não tem descrições com códigos para sugerir. Confira a classificação manualmente ou revise o pacote de regras.':
        'Sem correção inequívoca para esta descrição e operação.'}</p>}
      <div className={s.actions}>{!analysis&&guide&&<strong>{guide.pack} · v{guide.version}</strong>}
        {!analysis&&guide?.sources.map((ref,i)=><a key={i} target="_blank" rel="noreferrer" href={ref.url}>{ref.title} ↗</a>)}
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
          <button type="button" className="secondary" onClick={()=>{const lines=items(row.doc);put(row.d,replace(row.doc,[...lines,newTaxItem()]));filter('');only(false);turn(Math.floor((rows.findIndex(r=>r.d===row.d)+lines.length)/15));select(row.d+'-'+lines.length);}}>Adicionar item</button>
          {items(row.doc).length>1&&<button type="button" className="secondary" onClick={()=>remove(row,false)}>Remover item</button>}
          <button type="button" className="secondary" onClick={()=>remove(row,true)}>Remover nota</button>
        </div>
      </>}
    </div></DetailDialog>}
    {details&&<button className="secondary" type="button" onClick={()=>{filter('');only(false);select(docs.length+'-0');turn(Math.floor(rows.length/15));
      change([...docs,{...newFiscalDocument(),competence:period,issuedAt:period+'-01'}]);}}>Preencher outra nota manualmente</button>}
  </div>;
}
