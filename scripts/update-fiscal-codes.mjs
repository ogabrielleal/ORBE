// Rebuilds the local CFOP and CEST reference from the official Confaz pages. Run it manually and review the diff.
import {writeFileSync} from 'node:fs';
import assert from 'node:assert/strict';

const cfopUrl='https://www.confaz.fazenda.gov.br/legislacao/ajustes/sinief/cfop_cvsn_70_vigente';
const cestUrl='https://www.confaz.fazenda.gov.br/legislacao/convenios/2018/CV142_18';
const entities={nbsp:' ',amp:'&',quot:'"',lt:'<',gt:'>',ordm:'º',ordf:'ª',ndash:'–',mdash:'—'};
const strip=html=>html.replace(/<(style|script)[\s\S]*?<\/\1>/gi,'').replace(/<(s|del|strike)>[\s\S]*?<\/\1>/gi,'').replace(/<[^>]+>/g,' ')
  .replace(/&#(\d+);/g,(_,n)=>String.fromCodePoint(Number(n))).replace(/&(\w+);/g,(m,k)=>entities[k]??m)
  .replace(/\s+/g,' ').trim();
async function page(url){
  const response=await fetch(url,{signal:AbortSignal.timeout(60000)});
  assert.equal(response.status,200,url);
  return response.text();
}
const [cfopPage,cestPage]=await Promise.all([page(cfopUrl),page(cestUrl)]);

const cfop={};
for(const [,text] of cfopPage.matchAll(/<(?:p|td|h\d)\b[^>]*>([\s\S]*?)<\/(?:p|td|h\d)>/gi)){
  const match=strip(text).match(/^([1-7])\.?(\d{3})\s*[-–—]\s*(\S.{4,})$/);
  // Group headings such as 5.100 do not classify an operation. The first text on the page is the one in force.
  if(match&&!match[2].endsWith('00')&&!cfop[match[1]+match[2]])cfop[match[1]+match[2]]=match[3].slice(0,240);
}
// The page also keeps previous wordings. Keep every NCM that was listed, so that the rule only flags what never matched.
const cest={};
for(const [row] of cestPage.matchAll(/<tr[\s\S]*?<\/tr>/gi)){
  const cells=[...row.matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi)].map(cell=>strip(cell[1]));
  const at=cells.findIndex(cell=>/^\d{2}\.\d{3}\.\d{2}$/.test(cell));
  if(at<0||!cells[at+2])continue;
  const code=cells[at].replaceAll('.','');
  const text=cells[at+1];
  const ncm=[...text.matchAll(/\d[\d.]*/g)].map(m=>m[0].replaceAll('.','')).filter(v=>/^\d{2,8}$/.test(v));
  const known=cest[code]??=[[],cells[at+2].slice(0,200)];
  known[0]=[...new Set([...known[0],...ncm])].sort();
}
assert.ok(Object.keys(cfop).length>450,'CFOP incompleto '+Object.keys(cfop).length);
assert.ok(Object.keys(cest).length>900,'CEST incompleto '+Object.keys(cest).length);
for(const code of ['1102','5102','5405','6102','7101'])assert.ok(cfop[code],code);
const sorted=map=>Object.fromEntries(Object.entries(map).sort(([a],[b])=>a.localeCompare(b)));
const data={stamp:new Date().toISOString().slice(0,10),cfopUrl,cestUrl,cfop:sorted(cfop),cest:sorted(cest)};
const lines=map=>Object.entries(map).map(([k,v])=>JSON.stringify(k)+':'+JSON.stringify(v)).join(',\n');
writeFileSync(new URL('../apps/web/public/fiscal/codes.json',import.meta.url),
  `{"stamp":"${data.stamp}","cfopUrl":"${cfopUrl}","cestUrl":"${cestUrl}",\n"cfop":{\n${lines(data.cfop)}\n},\n"cest":{\n${lines(data.cest)}\n}}\n`);
console.log({cfop:Object.keys(cfop).length,cest:Object.keys(cest).length,semNcm:Object.values(cest).filter(c=>!c[0].length).length});
