import { isRevenue } from '@/lib/revenue';
import {codeLabels,type Code} from '@/lib/fiscal-guidance';
import {analyzeItem,type Source,type TaxItem} from '@/lib/item-analysis';
import {brl,date,title,type Records,type Report,type Row,type Tax} from './reports';

const pct=(value?:number|string)=>value==null?'—':(Number(value)/100).toLocaleString('pt-BR',{maximumFractionDigits:4})+'%';
const value=(v?:number|string)=>v==null?'—':brl(String(v));
const qty=(v:string|bigint|null)=>v==null?'—':(Number(v)/1000).toLocaleString('pt-BR',{maximumFractionDigits:3});
function distinct(links:Source[]){return [...new Map(links.map(l=>[l.url,l])).values()];}
function groups<T>(rows:T[],key:(r:T)=>string){
  const parts=new Map<string,T[]>();
  for(const r of rows){const k=key(r);if(!parts.has(k))parts.set(k,[]);parts.get(k)!.push(r);}
  return [...parts.values()];
}
export function fiscalBooks(data:Records,taxes:Tax[]):Report[]{
  const books:Report[]=[];
  function add(id:string,label:string,sections:string,columns:string,rows:Row[],note?:string,group?:Report['group']){
    books.push({id,label,sections:sections.split(' '),columns:columns.split('|'),rows,note,group});
  }
  const config=data.bookSettings,office=data.company;
  const regime=data.fiscal?.regime??taxes[0]?.regime??'';
  const city=config?.city||office?.city;
  const details=taxes.flatMap(t=>(t.lines??[]).map(l=>({t,l})));
  const byId=new Map(groups(details,r=>r.l.lineId).map(g=>[g[0]!.l.lineId,g]));
  const lines=(data.documents??[]).flatMap(d=>(d.items??[]).map(i=>{
    const a=analyzeItem(d,i,office?.cnpj??'',regime,city);
    const applied=byId.get(d.id+'-'+i.index)??[];
    const notes=[...a.reasons];
    const analysis=d.analysis??d.reviewed?.analysis,entry=analysis?.items[i.index-1];
    const decision=d.reviewed?.decisions[i.index-1];
    if(entry){
      const changes=entry.changes.map(c=>codeLabels[c.field as Code]+' '+(c.before||'—')+' → '+c.after);
      notes.push([d.synced?'SIEG':'Análise fiscal',analysis?.version?'v'+analysis.version:'',decision?(decision.accepted?'Catálogo confirmado':'Decisão manual'):'A conferir',
        changes.length?'Sugestão original · '+changes.join(', '):'',decision?.reason].filter(Boolean).join(' · '));
      if(!decision)notes.push(...entry.issues);
    }
    if(!applied.length)notes.push('Sem cálculo vinculado a este item.');
    if(d.message)notes.push(d.message);
    if(a.cancelled)notes.push('Cancelado. Fora da escrituração válida.');
    if(!d.eligible&&!a.cancelled)notes.push('Fora do total validado. Confira lote e arquivo de origem.');
    const rules=applied.map(({l,t})=>[t.code,l.ruleCode,t.version?'v'+t.version:'',title(t.status),brl(l.taxCents)].filter(Boolean).join(' · ')).join(' / ');
    const evidence=[...entry?.evidence??[],...(entry?.checks??[]).map(c=>({legalBasis:c.basis,sourceUrl:c.url}))].filter(e=>e.sourceUrl).map(e=>({title:e.legalBasis,url:e.sourceUrl}));
    const refs=distinct([...evidence,...applied.flatMap(x=>x.t.sources??[]),...a.references]);
    const party=a.direction==='Entrada'?d.issuer:a.direction==='Saída'?d.recipient:d.recipient||d.issuer;
    const status=a.cancelled?'Cancelado':title(d.status);
    const kind=a.service?(a.direction==='Entrada'?'Serviço tomado':a.direction==='Saída'?'Serviço prestado':'Serviço'):a.direction;
    const filters={Origem:d.synced?'SIEG':'Outras fontes','Cliente / contraparte':party||'Sem CNPJ',CFOP:i.cfop||'Sem CFOP',Acumulador:i.accumulator||'Sem acumulador',
      Finalidade:i.purpose||'Não informada',Situação:status,Operação:kind,'Lote':d.batch,
      Conferência:notes.length?'Revisar':'Sem alertas'};
    return {i,a,d,rules,refs,notes,filters,status,party:party||'—',kind,ref:(d.number||d.key)+(d.series?' / '+d.series:''),item:i.description||i.sku||i.operation||'Sem descrição'};
  }));
  type Line=typeof lines[number];
  // Uma nota conferida também pode ser corrigida enquanto o mês está aberto. A API exige justificativa e confere as apurações.
  function review(d:NonNullable<Records['documents']>[number]):Pick<Row,'open'|'more'>{
    if(data.fiscal?.closed||!['received','validated','rejected'].includes(d.status)||(d.cancelled&&d.status==='rejected'))return {};
    return {open:{key:'fiscalReview',target:d.id,label:d.cancelled?'Conferir cancelamento':'Corrigir e validar'},
      more:d.cancelled||!d.explicit?[]:[{key:'fiscalReview',target:d.id,label:'Editar dados da nota',edit:true}]};
  }
  function row(x:Line,cells:Row['cells']):Row{
    return {cells,issued:x.d.date.slice(0,10),filters:x.filters,...review(x.d)};
  }
  // Uma linha por nota. O popup traz os itens, os pontos de revisão, os tributos e as fontes.
  const shown=(rows:[string,string][])=>rows.filter(([,v])=>v&&v!=='—');
  const noteItem=(x:Line)=>({title:(x.d.explicit?'Item '+x.i.index:'Total do documento')+' · '+x.item,amount:brl(x.i.gross),
    tags:[x.kind,x.i.cfop&&'CFOP '+x.i.cfop,x.i.ncm&&'NCM '+x.i.ncm,x.i.serviceCode&&'Serviço '+x.i.serviceCode,x.i.cst&&'CST / CSOSN '+x.i.cst].filter((v):v is string=>!!v),
    notes:x.notes,links:x.refs,facts:shown([...(x.d.invoiceTotal&&x.i.index===1?[['Total da nota com IPI e ICMS-ST',brl(x.d.invoiceTotal)] as [string,string]]:[]),['Natureza',x.i.operation],['Código do produto',x.i.sku],['Quantidade',x.i.quantity==null?'—':qty(x.i.quantity)+' '+x.i.unit],
      ['Base informada',brl(x.i.base)],['ICMS',brl(x.i.icms)],['IPI',brl(x.i.ipi)],['PIS',brl(x.i.pis)],['COFINS',brl(x.i.cofins)],['ISS',brl(x.i.iss)],['ISS retido',brl(x.i.retained)],
      ['IBS',brl(x.i.ibs)],['CBS',brl(x.i.cbs)],['Imposto Seletivo',brl(x.i.is)],['Regra e valor',x.rules],
      ['Sugestão da IA local',x.a.prediction.label+(x.a.prediction.terms.length?' · '+x.a.prediction.terms.join(', '):'')]])});
  const byNote=new Map(groups(lines,x=>x.d.id).map(g=>[g[0]!.d.id,g]));
  const docRef=(d:Records['documents'] extends (infer D)[]|undefined?D:never)=>d.type+' '+(d.number?d.number+(d.series?' / '+d.series:''):d.key.length>24?'…'+d.key.slice(-9):d.key);
  add('documents','Documentos recebidos','docs','Emissão|Documento|Contraparte|Emitente|Destinatário|Operação|Itens|Valor|Situação|Conferência|Lote|No total validado|Chave',
    (data.documents??[]).map(d=>{
      const g=byNote.get(d.id)??[],first=g[0],points=g.reduce((n,x)=>n+x.notes.length,0);
      const state=d.cancelled?'Cancelado':title(d.status),check=!g.length?'—':points?points+(points===1?' ponto a conferir':' pontos a conferir'):'Sem alertas';
      const cells=[date(d.date),docRef(d),first?.party??(d.recipient||d.issuer||'—'),d.issuer||'—',d.recipient||'—',
        [...new Set(g.map(x=>x.kind))].join(' / ')||'—',g.length||'—',brl(d.gross),state,check,d.batch,d.eligible==null?'—':d.eligible?'Sim':'Não',d.key];
      return {...(first?row(first,cells):{cells,issued:d.date.slice(0,10),...review(d)}),
        filters:{Origem:d.synced?'SIEG':'Outras fontes',Tipo:d.type,'Cliente / contraparte':first?.party??'—',Situação:state,Operação:first?.kind??'—',Lote:d.batch,Conferência:points?'Revisar':'Sem alertas'},
        keywords:g.map(x=>[x.item,x.i.sku,x.i.cfop,x.i.ncm,...x.notes].join(' ')).join(' '),
        detail:{label:'Itens da nota',items:g.map(noteItem)}};
    }),'Clique em um documento para ver itens, tributos, pontos de revisão e fontes.');
  const checking='IA local de triagem por texto. A sugestão não altera o cadastro. Confira a versão aplicada, a legislação vigente, as exceções e a norma da UF ou do município antes de validar.';
  add('review-items','Conferência por item','docs','Documento|Item|Operação|Produto ou serviço|Valor|Situação|Sugestão da IA|Pontos de revisão|Regra e valor|Base legal para consulta|Chave',
    lines.map(x=>({...row(x,[x.ref,x.d.explicit?x.i.index:'Total',x.kind,x.item,brl(x.i.gross),x.status,
      x.a.prediction.label+(x.a.prediction.terms.length?' · '+x.a.prediction.terms.join(', '):''),x.notes.join(' ')||'Sem alertas',x.rules||'—',
      x.refs.map(r=>r.title).join(' / '),x.d.key]),links:x.refs})),checking);
  add('reform','IBS, CBS e Imposto Seletivo','reports','Documento|Item|Produto ou serviço|CST IBS/CBS|cClassTrib|Base IBS/CBS|IBS|CBS|cClassTrib IS|Base IS|IS|Situação',
    lines.filter(x=>x.i.taxClass||x.i.isClass||x.i.reformCst||x.i.reformBase!=null||x.i.isBase!=null).map(x=>row(x,[
      x.ref,x.i.index,x.item,x.i.reformCst||'—',x.i.taxClass||'—',brl(x.i.reformBase),brl(x.i.ibs),brl(x.i.cbs),x.i.isClass||'—',
      brl(x.i.isBase),brl(x.i.is),x.status])), 'Valores informados no documento. Consulte as memórias de apuração para comparar os cálculos.');
  const accepted=lines.filter(x=>x.a.valid);
  const bookNote='Competência selecionada. Apenas lotes validados com totais conciliados e sentido identificado. Um traço indica informação ausente. Confira os demais registros em Conferência por item.';
  const columns='Emissão|Documento|Série|Item|Emitente|Destinatário|CFOP|CST / CSOSN|NCM|Valor|Base informada|ICMS|IPI|PIS|COFINS|Regra e valor';
  const bookRow=(x:Line)=>row(x,[date(x.d.date),x.d.number||x.d.key,x.d.series||'—',x.i.index,x.d.issuer||'—',x.d.recipient||'—',x.i.cfop||'—',
    x.i.cst||'—',x.i.ncm||'—',brl(x.i.gross),brl(x.i.base),brl(x.i.icms),brl(x.i.ipi),brl(x.i.pis),brl(x.i.cofins),x.rules||'—']);
  for(const direction of ['Entrada','Saída']){
    const incoming=direction==='Entrada';
    add(incoming?'book-in':'book-out','Livro de '+direction+'s','docs',columns,
      accepted.filter(x=>!x.a.service&&x.a.direction===direction).map(bookRow),bookNote);
  }
  add('iss','Livro de serviços e ISS','docs taxes','Emissão|Documento|Operação|Contraparte|Serviço|Município|Valor|Base|ISS|ISS retido|Conferência',
    accepted.filter(x=>x.a.service).map(x=>row(x,[date(x.d.date),x.ref,x.kind,x.party,x.i.serviceCode||'—',x.i.city||'—',brl(x.i.gross),
      brl(x.i.base),brl(x.i.iss),brl(x.i.retained),city&&city===x.i.city?'Município coincidente':'Conferir município'])),
    'Município de referência da empresa · '+(city||'não cadastrado')+'. Valores informados na origem. Confira incidência e retenção conforme a lei municipal.');
  const obligation=data.obligations?.find(o=>o.jurisdictionType==='STATE'&&o.obligationCode===config?.code&&!['cancelled','rejected'].includes(o.status));
  if(office?.state&&config?.state===office.state&&obligation){
    add('electronic','Livro eletrônico · '+office.state,'docs obligations',columns+'|Obrigação|Situação|Protocolo',
      accepted.filter(x=>!x.a.service).map(x=>({...bookRow(x),cells:[...bookRow(x).cells,obligation.obligationCode,title(obligation.status),obligation.externalProtocol||'—']})),
      'Espelho para conferência da obrigação parametrizada. A emissão deste relatório não gera arquivo oficial nem transmite dados.');
  }
  const detail=(x:Line)=>row(x,[date(x.d.date),x.ref,x.party,x.i.cfop||'—',x.i.accumulator||'—',x.i.purpose||'—',x.status,x.item,
    brl(x.i.gross),brl(x.i.base),brl(x.i.icms),brl(x.i.ipi),brl(x.i.pis),brl(x.i.cofins),brl(x.i.iss),brl(x.i.retained)]);
  const dcols='Emissão|Documento|Contraparte|CFOP|Acumulador|Finalidade|Situação|Descrição|Valor|Base|ICMS|IPI|PIS|COFINS|ISS|ISS retido';
  const outgoing=lines.filter(x=>x.a.direction==='Saída');
  const allNote='Inclui pendências e cancelamentos para consulta. Consulte o livro para ver apenas os registros válidos.';
  add('in-services','Entradas e serviços','docs',dcols,lines.filter(x=>x.a.direction==='Entrada'||x.a.service).map(detail),allNote);
  // Filtrar antes de agrupar mantém os subtotais consistentes com o arquivo exportado.
  const lineIndex=new Map<Row,Line>();
  const source=(x:Line)=>{const r=detail(x);lineIndex.set(r,x);return r;};
  const expand=(rs:Row[])=>rs.map(r=>lineIndex.get(r)!);
  const total=(g:Line[],field:keyof TaxItem)=>g.some(x=>x.i[field]==null)?'—':brl(g.reduce((s,x)=>s+BigInt(x.i[field]!),0n));
  add('out-1','Saídas · Modelo 1','docs','Data|Documento|Cliente|Itens|Valor|Base|Situação',outgoing.map(source),allNote,
    rs=>groups(expand(rs),x=>x.d.id).map(g=>{const x=g[0]!;return {detail:{label:'Itens da nota',items:g.map(noteItem)},cells:[date(x.d.date),x.ref,x.party,g.length,total(g,'gross'),total(g,'base'),x.status]};}));
  add('out-summary','Saídas · Resumo','docs','Cliente|CFOP|Acumulador|Situação|Documentos|Valor|Base|ICMS|ISS',outgoing.map(source),
    'Valores acumulados por situação. Cancelamentos ficam em grupo próprio.',
    rs=>groups(expand(rs),x=>JSON.stringify([x.party,x.i.cfop,x.i.accumulator,x.status])).map(g=>{
      const x=g[0]!;return {cells:[x.party,x.i.cfop||'—',x.i.accumulator||'—',x.status,new Set(g.map(y=>y.d.id)).size,total(g,'gross'),total(g,'base'),total(g,'icms'),total(g,'iss')]};
    }));
  add('out-2','Saídas · Modelo 2','docs',dcols,outgoing.map(detail),allNote);
  const revenue=(x:Line)=>isRevenue(x.a.direction,x.i.operation,x.i.cfop);
  add('billing','Demonstrativo de faturamento','docs close','Movimento|Natureza|Notas|Valor bruto|Vendas e serviços|Base|ICMS|ISS|Retido',
    accepted.map(source),'Vendas e serviços soma apenas saídas válidas com natureza reconhecida de venda, revenda ou serviço prestado. Industrialização entra quando o CFOP é de venda de produção ou de serviço para terceiros. Confira as demais naturezas no valor bruto. Não equivale à receita líquida.',
    rs=>groups(expand(rs),x=>JSON.stringify([x.kind,x.i.operation,revenue(x)])).map(g=>({cells:[g[0]!.kind,g[0]!.i.operation||'A verificar',new Set(g.map(x=>x.d.id)).size,
      total(g,'gross'),revenue(g[0]!)?total(g,'gross'):'—',total(g,'base'),total(g,'icms'),total(g,'iss'),total(g,'retained')]})));
  add('products','Produtos e estoque','docs','Produto|NCM|Unidade|Documentos|Entradas|Saídas|Variação|Inicial|Final estimado|ICMS|PIS|COFINS',
    accepted.filter(x=>!x.a.service).map(source),'Movimentação fiscal da seleção, sem conversão de unidades. O saldo exige quantidade, unidade, código do produto e um saldo inicial consistente.',
    rs=>groups(expand(rs),x=>JSON.stringify([x.i.sku||x.d.id+'#'+x.i.index,x.i.ncm,x.i.unit])).map(g=>{
      const first=g[0]!,known=g.every(x=>x.i.quantity!=null&&x.i.unit);
      const units=(kind:string)=>g.reduce((s,x)=>s+(x.a.direction===kind?BigInt(x.i.quantity??0):0n),0n);
      const plus=units('Entrada'),minus=units('Saída');
      const starts=new Set(g.map(x=>x.i.opening).filter(v=>v!=null));
      const initial=starts.size===1&&first.i.sku?BigInt([...starts][0]!):null;
      return {cells:[first.i.sku||first.item,first.i.ncm||'—',first.i.unit||'—',g.map(x=>x.ref).join(', '),
        qty(known?plus:null),qty(known?minus:null),qty(known?plus-minus:null),qty(initial),qty(initial!=null&&known?initial+plus-minus:null),
        total(g,'icms'),total(g,'pis'),total(g,'cofins')]};
    }));
  const memoryNote='Valores do motor por competência. Prévias, registros em revisão e aprovações ficam separados. A diferença entre débitos e créditos é para conferência.';
  const aggregate=(rows:Tax[])=>groups(rows,t=>JSON.stringify([t.regime,t.code,t.status])).map(g=>{
    const t=g[0]!,sum=(k:'tax'|'credits'|'base')=>g.reduce((n,r)=>n+BigInt(r[k]??0),0n);
    const extra=g.flatMap(x=>x.lines??[]).map(l=>l.components.additionalTaxCents).filter(v=>v!=null);
    return {filters:{Tributo:t.code||'Sem código',Situação:title(t.status)},cells:[t.regime||regime||'—',t.code||'—',title(t.status),
      g.some(x=>x.base==null)?'—':brl(sum('base')),brl(sum('tax')),brl(sum('credits')),brl(sum('tax')-sum('credits')),
      extra.length?brl(extra.reduce<bigint>((s,n)=>s+BigInt(n),0n)):'—']};
  });
  const taxCols='Regime|Tributo|Situação|Base|Débitos|Créditos|Saldo|Adicional incluído';
  add('indirect','ICMS, IPI, PIS e COFINS','assess taxes',taxCols,aggregate(taxes.filter(t=>/ICMS|IPI|PIS|COFINS/i.test(t.code??''))),memoryNote);
  add('direct','IRPJ, adicional e CSLL','assess taxes',taxCols,aggregate(taxes.filter(t=>/IRPJ|CSLL/i.test(t.code??''))),memoryNote);
  add('tax-lines','Memória por tributo','assess taxes','Tributo|Regime|Origem|Regra|Método|Base|Débito ou crédito|Valor|Base adicional|Adicional|Situação|Componentes',
    details.map(({t,l})=>({filters:{Tributo:t.code||'—',Situação:title(t.status)},links:t.sources,cells:[t.code||'—',t.regime||regime||'—',l.lineId,l.ruleCode,
      l.formula||l.method,brl(l.baseCents),l.balanceTreatment==='CREDIT'?'Crédito':'Débito',brl(l.taxCents),value(l.components.additionalBaseCents),
      value(l.components.additionalTaxCents),title(t.status),Object.entries(l.components).map(([k,v])=>k+' = '+(k.endsWith('Cents')?value(v):k.endsWith('Bps')?pct(v):v)).join(' · ')]})),memoryNote);
  add('simples','Simples Nacional e DAS','assess taxes','Regra|Anexo da fonte|RBT12|Folha 12 meses|Fator R|Limite|Alíquota nominal|Dedução|Alíquota efetiva|Base|Parcela do DAS|Situação',
    details.filter(({l})=>l.method==='SIMPLES_PROGRESSIVE').map(({t,l})=>{
      const c=l.components,r=Number(c.rbt12Cents);
      const annex=[...new Set((t.sources??[]).flatMap(src=>src.title.match(/anexo\s+[ivx]+\b/ig)??[]))];
      return {links:t.sources,cells:[l.ruleCode,c.annex??(annex.length===1?annex[0]!:'Verificar regra'),value(c.rbt12Cents),value(c.fs12Cents),
        c.fs12Cents!=null&&r>0?pct(Number(c.fs12Cents)*10000/r):'—',pct(c.factorRThresholdBps),pct(c.nominalRateBps),value(c.deductionCents),
        c.effectiveRateNumerator!=null&&r>0?pct(Number(c.effectiveRateNumerator)/r):'—',brl(l.baseCents),brl(l.taxCents),title(t.status)]};
    }),'Composição do DAS por linha da apuração. O anexo indicado é o citado na fonte do pacote. Confira a partilha por tributo no demonstrativo oficial.');
  add('das-parts','Partilha do DAS','assess taxes','Regra|Origem|Tributo|Parcela|Situação',
    details.filter(({l})=>l.method==='SIMPLES_PROGRESSIVE').flatMap(({l,t})=>{
      const split=Object.entries(l.components).filter(([k])=>/^das[A-Z]+Cents$/.test(k));
      if(!split.length)return [{cells:[l.ruleCode,l.lineId,'Partilha não informada',brl(l.taxCents),title(t.status)],links:t.sources}];
      return split.map(([k,v])=>({cells:[l.ruleCode,l.lineId,k.slice(3,-5),value(v),title(t.status)],links:t.sources}));
    }),'Somente percentuais de partilha registrados na faixa do pacote aprovado. Sem partilha, a linha mostra o valor integral. Confira o demonstrativo oficial.');
  add('accessory','Obrigações acessórias','obligations close','Obrigação|Jurisdição|Vencimento|Situação|Protocolo|Livro eletrônico',
    (data.obligations??[]).map(o=>({cells:[o.obligationCode,title(o.jurisdictionType),date(o.dueDate),title(o.status),o.externalProtocol||'—',o.id===obligation?.id&&office?.state===config?.state?config?.state||'—':'—']})),
    'Para habilitar o livro, informe a UF da empresa e o código da obrigação estadual em Configurações. A obrigação deve existir na competência.');
  return books;
}
