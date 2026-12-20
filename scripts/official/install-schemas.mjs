import { createHash } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { spawn } from 'node:child_process';
import { pipeline } from 'node:stream/promises';
import { Readable } from 'node:stream';

const root = resolve(process.env.ORBE_OFFICIAL_SCHEMAS_DIR ?? 'var/official-schemas');
const registry = JSON.parse(await readFile('docs/official-layouts/official-schema-sources-2026-12-15.json','utf8'));
const sourceArgs = { NFE: process.env.ORBE_NFE_XSD_ZIP, CTE: (process.env.ORBE_CTE_XSD_ZIPS ?? process.env.ORBE_CTE_XSD_ZIP ?? '').split(',').map((v)=>v.trim()).filter(Boolean), NFSE_NACIONAL: process.env.ORBE_NFSE_XSD_ZIP, NFSE_ABRASF: process.env.ORBE_NFSE_ABRASF_XSD_ZIP, ESOCIAL: process.env.ORBE_ESOCIAL_XSD_ZIP };
const urlOverrides = { NFE: process.env.ORBE_NFE_XSD_URL, CTE: process.env.ORBE_CTE_XSD_URL, NFSE_NACIONAL: process.env.ORBE_NFSE_XSD_URL, NFSE_ABRASF: process.env.ORBE_NFSE_ABRASF_XSD_URL, ESOCIAL: process.env.ORBE_ESOCIAL_XSD_URL };
await mkdir(root,{recursive:true});
const packages=[];
for(const source of registry.sources){
  const localValue=sourceArgs[source.system]; const localPaths=Array.isArray(localValue)?localValue:(localValue?[localValue]:[]); const url=urlOverrides[source.system]??source.downloadUrl;
  if(!localPaths.length&&!url){packages.push({system:source.system,version:source.version,directory:join(source.system.toLowerCase(),source.version.replace(/[^A-Za-z0-9._-]/g,'_')),status:'missing',officialPage:source.officialPage,reason:'Official ZIP must be downloaded from the official portal and supplied via environment variable.'});continue;}
  const temp=resolve(tmpdir(),`orbe-schema-${source.system}-${process.pid}.zip`);
  try{
    const sourceHashes=[];
    if(localPaths.length){
      const staging=join(root,`.${source.system.toLowerCase()}.staging-${process.pid}`);await mkdir(join(root,source.system.toLowerCase()),{recursive:true});await rm(staging,{recursive:true,force:true});await mkdir(staging,{recursive:true});
      for(let index=0;index<localPaths.length;index++){const bytes=await readFile(resolve(localPaths[index]));sourceHashes.push(createHash('sha256').update(bytes).digest('hex'));const tempPart=join(tmpdir(),`orbe-schema-${source.system}-${process.pid}-${index}.zip`);await writeFile(tempPart,bytes,{mode:0o600});try{const listing=await run('unzip',['-Z1',tempPart]);const entries=listing.split(/\r?\n/).filter(Boolean);if(!entries.length||entries.some((entry)=>entry.startsWith('/')||entry.split('/').includes('..')||entry.includes('\\')))throw new Error('Schema ZIP contains unsafe paths.');await run('unzip',['-oq',tempPart,'-d',staging]);}finally{await rm(tempPart,{force:true});}}
      const entries=await run('find',[staging,'-type','f','-name','*.xsd']);if(!entries.trim())throw new Error('Official schema package contains no XSD files.');const directory=join(source.system.toLowerCase(),source.version.replace(/[^A-Za-z0-9._-]/g,'_'));const target=join(root,directory);await rm(target,{recursive:true,force:true});await rename(staging,target);const combinedHash=createHash('sha256').update(sourceHashes.join(':')).digest('hex');packages.push({system:source.system,version:source.version,directory,status:'installed',sha256:combinedHash,sourceFiles:localPaths.map((v)=>basename(v)),sourceHashes,officialPage:source.officialPage,installedAt:new Date().toISOString()});continue;
    }
    else{
      const parsed=new URL(url);
      if(parsed.protocol!=='https:'||!['www.gov.br','www.nfe.fazenda.gov.br','nfe.fazenda.gov.br','www.cte.fazenda.gov.br','cte.fazenda.gov.br'].includes(parsed.hostname))throw new Error(`Untrusted schema download host: ${parsed.hostname}`);
      const response=await fetch(parsed,{redirect:'follow',signal:AbortSignal.timeout(120000)});
      if(!response.ok||!response.body)throw new Error(`Schema download failed with HTTP ${response.status}`);
      const finalUrl=new URL(response.url);if(finalUrl.protocol!=='https:'||!['www.gov.br','www.nfe.fazenda.gov.br','nfe.fazenda.gov.br','www.cte.fazenda.gov.br','cte.fazenda.gov.br'].includes(finalUrl.hostname))throw new Error('Schema download redirected outside official government hosts.');
      await pipeline(Readable.fromWeb(response.body),createWriteStream(temp,{mode:0o600}));
    }
    const info=await stat(temp);if(info.size<1000||info.size>100*1024*1024)throw new Error('Schema ZIP has an invalid size.');
    const listing=await run('unzip',['-Z1',temp]);
    const entries=listing.split(/\r?\n/).filter(Boolean);
    if(!entries.length||entries.some((entry)=>entry.startsWith('/')||entry.split('/').includes('..')||entry.includes('\\')))throw new Error('Schema ZIP contains unsafe paths.');
    const directory=join(source.system.toLowerCase(),source.version.replace(/[^A-Za-z0-9._-]/g,'_'));const target=join(root,directory);const staging=join(root,`.${source.system.toLowerCase()}.staging-${process.pid}`);
    await mkdir(join(root,source.system.toLowerCase()),{recursive:true});
    await rm(staging,{recursive:true,force:true});await mkdir(staging,{recursive:true});
    await run('unzip',['-q',temp,'-d',staging]);
    if(!entries.some((entry)=>entry.toLowerCase().endsWith('.xsd')))throw new Error('Official schema package contains no XSD files.');
    await rm(target,{recursive:true,force:true});await rename(staging,target);
    const hash=createHash('sha256').update(await readFile(temp)).digest('hex');
    packages.push({system:source.system,version:source.version,directory,status:'installed',sha256:hash,sourceUrl:url??'local-file',officialPage:source.officialPage,installedAt:new Date().toISOString(),xsdCount:entries.filter((entry)=>entry.toLowerCase().endsWith('.xsd')).length});
  }catch(error){packages.push({system:source.system,version:source.version,directory:join(source.system.toLowerCase(),source.version.replace(/[^A-Za-z0-9._-]/g,'_')),status:'failed',officialPage:source.officialPage,reason:error instanceof Error?error.message:String(error)});}
  finally{await rm(temp,{force:true});}
}
await writeFile(join(root,'manifest.json'),JSON.stringify({generatedAt:new Date().toISOString(),packages},null,2)+'\n',{mode:0o600});
console.log(JSON.stringify({schemaDirectory:root,packages},null,2));
if(packages.some((item)=>item.status==='failed'))process.exitCode=1;

function run(command,args){return new Promise((resolveRun,reject)=>{const child=spawn(command,args,{stdio:['ignore','pipe','pipe']});const out=[];const err=[];child.stdout.on('data',(chunk)=>out.push(chunk));child.stderr.on('data',(chunk)=>err.push(chunk));child.on('error',reject);child.on('close',(code)=>code===0?resolveRun(Buffer.concat(out).toString('utf8')):reject(new Error(Buffer.concat(err).toString('utf8')||`${command} exited ${code}`)));});}
