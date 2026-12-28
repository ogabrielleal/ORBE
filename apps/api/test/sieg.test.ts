import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {gzipSync} from 'node:zlib';
import {zipSync} from 'fflate';
import {SiegClient,SiegController} from '../src/production/sieg.js';

const scope={establishmentId:'00000000-0000-4000-8000-000000000001',cnpj:'00000000000100',competence:'2026-02',skip:0,
  model:'NFE' as const,direction:'SAIDA' as const};
const xml='<NFe><infNFe><ide><mod>55</mod><dhEmi>2026-02-01</dhEmi></ide><emit><CNPJ>'+scope.cnpj+'</CNPJ></emit></infNFe></NFe>';
function pack(values:string[]){
  const files=Object.fromEntries(values.map((s,i)=>['dir/'+i+'.xml',Buffer.from(s)]));
  return Buffer.from(zipSync(files)).toString('base64');
}
const auth=()=>Response.json({token:'jwt-simulado'});
test('SIEG direto usa POST, JWT em cache, janela de emissão e paginação pelo tamanho recebido',async()=>{
  const requests:{url:string,options:RequestInit}[]=[];
  const client=new SiegClient(async(url,options)=>{
    requests.push({url:String(url),options:options!});
    if(String(url).endsWith('create-jwt'))return auth();
    return requests.length===2?Response.json(pack(Array(50).fill(xml))):Response.json([]);
  });
  const page=await client.download('privada',scope);
  assert.deepEqual([page.files.length,page.nextSkip,page.duplicates],[1,50,49]);
  assert.equal((await client.download('privada',{...scope,skip:50})).nextSkip,null);
  await assert.rejects(client.download('privada',scope),{status:429});
  assert.equal(requests.length,3);
  const [jwt,first,next]=requests;
  assert.equal(jwt!.url,'https://api.sieg.com/api/v1/create-jwt');
  assert.equal(new Headers(jwt!.options.headers).get('X-Access-Mode'),'direct');
  assert.equal(first!.url,'https://api.sieg.com/api/v1/baixar-xmls');
  assert.ok(requests.every(r=>r.options.method==='POST'&&r.options.redirect==='error'));
  const headers=new Headers(first!.options.headers);
  assert.equal(headers.get('Authorization'),'Bearer jwt-simulado');
  assert.equal(headers.get('X-API-Key'),'privada');
  assert.deepEqual(JSON.parse(String(next!.options.body)),{TipoXml:1,Take:50,Skip:50,BaixarEventos:false,CnpjEmit:scope.cnpj,
    DataEmissaoInicio:'2026-02-01T00:00:00',DataEmissaoFim:'2026-02-28T23:59:59.999'});
});
test('O navegador não recebe XML alheio, ambíguo, cancelado ou fora dos filtros',async()=>{
  const data=[xml,xml.replace(scope.cnpj,'11111111000100'),xml.replace('2026-02','2026-03'),xml.replace('55','65'),
    xml.replaceAll('emit','dest'),xml.replace('</NFe>','<cStat>101</cStat></NFe>'),'<root>'+xml+xml+'</root>',
    '<!DOCTYPE NFe>'+xml,'<bad>'];
  const c=new SiegClient(async url=>String(url).endsWith('create-jwt')?auth():Response.json({Mensagens:[pack(data)]}));
  const result=await c.download('privada',scope);
  assert.equal(result.rejected,8);
  assert.deepEqual(result.files.map(f=>Buffer.from(f.base64,'base64').toString()),[xml]);
});
test('NFS-e recebida, gzip e renovação após 401',async()=>{
  const nfse='<NFSe><infNFSe><toma><CNPJ>'+scope.cnpj+'</CNPJ></toma><dhEmi>2026-02-01</dhEmi></infNFSe></NFSe>';
  let calls=0,last;
  const c=new SiegClient(async (u,o)=>{
    calls++;
    if(String(u).endsWith('create-jwt'))return auth();
    last=JSON.parse(String(o!.body));
    return calls===2?new Response(null,{status:401}):Response.json([gzipSync(nfse).toString('base64')]);
  });
  const result=await c.download('privada',{...scope,model:'NFSE',direction:'ENTRADA'});
  assert.equal(result.files.length,1);
  assert.equal(calls,4);
  assert.deepEqual(last,{TipoXml:3,CnpjDest:scope.cnpj,DataEmissaoInicio:'2026-02-01',DataEmissaoFim:'2026-02-28',Take:50,Skip:0,BaixarEventos:false});
});
test('SIEG respeita Retry-After e não repassa erros privados',async()=>{
  let requests=0;
  const c=new SiegClient(async u=>{
    if(String(u).endsWith('create-jwt'))return auth();
    requests++;return new Response('privada',{status:429,headers:{'Retry-After':'90'}});
  });
  for(let i=0;i<2;i++)await assert.rejects(c.download('privada',scope),/89 s|90 s/);
  assert.equal(requests,1);
  for(const data of [{Status:'Erro',Mensagens:['privada']},pack(['x'.repeat(10485761)]),'UEsDBA==']){
    const bad=new SiegClient(async u=>String(u).endsWith('create-jwt')?auth():Response.json(data));
    await assert.rejects(bad.download('privada',scope),(e:Error)=>!e.message.includes('privada'));
  }
});
test('Isolamento de configuração por escritório e empresa, sem CNPJ ou URL do cliente',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'orbe-sieg-'));
  const previous=process.env.ORBE_SIEG_CONFIG_FILE;
  try{
    const file=join(dir,'config.json');
    process.env.ORBE_SIEG_CONFIG_FILE=file;
    await writeFile(file,JSON.stringify({a:{[scope.establishmentId]:{apiKey:'privada'}}}));
    let tenant='a';
    const controller=new SiegController({currentTenantId:()=>tenant,query:async()=>({rows:[{cnpj:scope.cnpj}]})} as never);
    assert.deepEqual(await controller.status(scope.establishmentId),{configured:true});
    await assert.rejects(controller.batch(scope),{status:400});
    const {cnpj,...body}=scope;
    await assert.rejects(controller.batch({...body,url:'https://example.invalid'}),{status:400});
    await assert.rejects(controller.batch({...body,skip:1}),{status:400});
    tenant='b';
    assert.deepEqual(await controller.status(scope.establishmentId),{configured:false});
    await assert.rejects(controller.batch(body),{status:503});
  }finally{
    if(previous===undefined)delete process.env.ORBE_SIEG_CONFIG_FILE;
    else process.env.ORBE_SIEG_CONFIG_FILE=previous;
    await rm(dir,{recursive:true,force:true});
  }
});
