// Deterministic reading of short item descriptions. An expansion is a hypothesis: the reviewer still confirms the product.
const ignored=new Set('para com dos das por uma produto produtos mercadoria compra venda entrada saida servico servicos'.split(' '));
const fold=(s:string)=>s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
export function stem(word:string){
  if(word.length<=4||/\d/.test(word))return word;
  for(const [end,base] of [['oes','ao'],['aes','ao'],['ais','al'],['eis','el'],['res','r'],['zes','z'],['ns','m'],['s','']] as const)
    if(word.endsWith(end))return word.slice(0,-end.length)+base;
  return word;
}
// Contractions that are not a prefix of the word. Prefixes such as ESF or BORR need no entry.
const contractions:Record<string,string[]>=Object.fromEntries(Object.entries({
  acr:['acucar'],amd:['amido'],arz:['arroz'],bls:['bolsa'],blc:['bloco'],brch:['borracha'],cdn:['caderno'],crdn:['caderno'],
  cmsa:['camisa'],cmst:['camiseta'],cnj:['conjunto'],cjt:['conjunto'],cnt:['caneta'],cnta:['caneta'],crv:['cerveja'],crvj:['cerveja'],
  dtg:['detergente'],dtgt:['detergente'],eqp:['equipamento'],fjo:['feijao'],flh:['folha'],frgo:['frango'],frg:['frango'],
  gfa:['garrafa'],grf:['garrafa','garfo'],lps:['lapis'],lte:['leite'],ltc:['leite'],mcr:['macarrao'],mqn:['maquina'],mrg:['margarina'],
  mtr:['motor'],pca:['peca'],pfs:['parafuso'],prf:['parafuso'],prfs:['parafuso'],ppl:['papel'],qjo:['queijo'],rfg:['refrigerante'],
  sbnt:['sabonete'],shmp:['shampoo','xampu'],tbo:['tubo'],tcd:['tecido'],tns:['tenis'],vdr:['vidro'],vnh:['vinho']
}).map(([short,words])=>[short,words.map(stem)]));
// Packaging, colour and size do not identify the product, unless the catalogue example itself states them.
const qualifiers=new Set(('und unid unidade pct pcs pacote caixa cxa fardo frasco sache lata litro litros grama gramas quilo '+
  'azul azuis verde vermelho vermelha preto preta branco branca amarelo amarela cinza marrom roxo roxa sortido sortida').split(' ').map(stem));
const measure=/^(?:cx|pct|fd|cj|c|x)?\d+(?:x\d+)*(?:un|und|pc|pcs|kg|g|gr|mg|ml|l|lt|lts|cm|mm|m|mt|mts|fl|fls|v|w|x|cx)?$/;

export type Terms={core:Set<string>;extra:Set<string>};
export function describe(text:string):Terms{
  const core=new Set<string>(),extra=new Set<string>();
  for(const raw of fold(text).split(/[^a-z0-9]+/)){
    if(ignored.has(raw)||(raw.length<3&&!/\d/.test(raw)))continue;
    const word=stem(raw);
    (measure.test(raw)||qualifiers.has(word)?extra:core).add(word);
  }
  return {core,extra};
}
export const sameText=(text:string)=>fold(text).split(/[^a-z0-9]+/).filter(Boolean).join(' ');
export function shortens(short:string,word:string,known?:(word:string)=>boolean){
  if(short===word||!/^[a-z]{3,}$/.test(short)||known?.(short))return false;
  return contractions[short]?.includes(word)||(word.length-short.length>=2&&word.startsWith(short));
}

// Cosine over the words, one item word for each word of the example. A single abbreviated word is never enough.
export function compare(item:Terms,sample:Terms,known?:(word:string)=>boolean){
  const left=new Set([...sample.core,...sample.extra]);
  const words=[...item.core,...(sample.extra.size?item.extra:[])];
  const size=Math.sqrt(words.length*left.size);
  const expanded:string[]=[],rest:string[]=[];
  let common=0,exact='';
  for(const word of words){
    if(left.delete(word)){common++;exact=word;}
    else rest.push(word);
  }
  for(const word of rest){
    const full=[...left].filter(w=>shortens(word,w,known));
    // The same abbreviation can stand for two words of the example. Do not choose.
    if(full.length!==1)continue;
    left.delete(full[0]!);common++;expanded.push(word.toUpperCase()+' → '+full[0]);
  }
  const score=size?common/size:0;
  if(score<.7||(common===1&&(expanded.length||size!==1||exact.length<5)))return undefined;
  return {similarity:Math.round(100*score),expanded};
}
