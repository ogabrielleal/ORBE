// Refresh only public nomenclatures. Never upload an XML or customer data.
import {readFile,writeFile,mkdir,rename} from 'node:fs/promises';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';

const urls=['https://portalunico.siscomex.gov.br/classif/api/publico/nomenclatura/download/json',
  'https://dfe-portal.svrs.rs.gov.br/CFF/ClassificacaoTributaria'];
async function source(index){
  if(process.argv[2+index])return readFile(process.argv[2+index],'utf8');
  const res=await fetch(urls[index],{signal:AbortSignal.timeout(60000),redirect:'error'});
  assert.ok(res.ok,'Erro de download '+res.status);
  return res.text();
}
const [json,html]=await Promise.all([source(0),source(1)]);
const input=JSON.parse(json.replace(/^\uFEFF/,''));
const groups=JSON.parse(html.match(/var\s+dadosOriginais\s*=\s*(\[[^\r\n]+\]);/u)?.[1]??'null');
assert.ok(Array.isArray(groups),'Verifique o leiaute da SVRS');
function date(s){
  const d=s.includes('/')?s.split('/').reverse().join('-'):s.slice(0,10);
  assert.equal(new Date(d).toISOString().slice(0,10),d);
  return d;
}
const stamp=date(input.Data_Ultima_Atualizacao_NCM.match(/\d{2}\/\d{2}\/\d{4}/)[0]);
const names=[],codes=new Set();
for(const r of input.Nomenclaturas){
  const code=r.Codigo.replaceAll('.','');
  assert.ok(/^\d{2,8}$/.test(code)&&!codes.has(code)&&r.Descricao);
  codes.add(code);
  const name=r.Descricao.replace(/<\/?i>/g,'').replace(/<sup>/g,'^').replace(/<sub>/g,'_').replace(/<\/su[bp]>/g,'').replace(/^-+\s*/,'').trim();
  if(code.length===8){
    assert.ok(r.Tipo_Ato_Ini&&r.Numero_Ato_Ini&&r.Ano_Ato_Ini&&name);
    names.push([code,name,r.Tipo_Ato_Ini+' '+r.Numero_Ato_Ini+'/'+r.Ano_Ato_Ini,date(r.Data_Inicio),date(r.Data_Fim)]);
  }else names.push([code,name]);
}
const list=groups.flatMap(g=>g.ClassificacoesTributarias.map(c=>{
  assert.ok(/^\d{6}$/.test(c.CodClassTrib)&&c.CodClassTrib.startsWith(g.Cst)&&c.NomeReduzido);
  const link=new URL(c.TexUrlLegislacao);
  assert.equal(link.origin,'https://www.planalto.gov.br');
  return {code:c.CodClassTrib,name:c.NomeReduzido.trim(),start:date(c.DthIniVig),end:c.DthFimVig?date(c.DthFimVig):null,
    published:date(c.DthPublicacao),law:link.href,annex:c.NroAnexo||null,
    models:['Nfe','Nfce','Nfse','Cte'].filter(k=>c['Ind'+k]===true).map(k=>k.toUpperCase())};
}));
assert.ok(names.filter(r=>r[0].length===8).length>10000&&list.length>150);
assert.equal(new Set(list.map(r=>r.code)).size,list.length);
const data={stamp,act:input.Ato,urls,sha256:[json,html].map(s=>createHash('sha256').update(s).digest('hex')),names,list};
const dir=new URL('../apps/web/public/fiscal/',import.meta.url);
await mkdir(dir,{recursive:true});
const target=new URL('catalog.json',dir),temp=new URL('catalog.tmp',dir);
await writeFile(temp,JSON.stringify(data)+'\n');
await rename(temp,target);
console.log(stamp,names.filter(r=>r[0].length===8).length,'NCM',list.length,'cClassTrib');
