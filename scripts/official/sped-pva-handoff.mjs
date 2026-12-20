import { createHash } from 'node:crypto';
import { copyFile, mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import { basename, resolve, join } from 'node:path';

const args=Object.fromEntries(process.argv.slice(2).map((item)=>{const index=item.indexOf('=');return index<0?[item.replace(/^--/,'')]:[item.slice(2,index),item.slice(index+1)];}));
const kind=args.type;const input=resolve(args.input??'');const output=resolve(args.output??'./var/sped-pva-handoff');
const registry={
 EFD_ICMS_IPI:{version:'6.2.1',page:'https://www.gov.br/receitafederal/pt-br/centrais-de-conteudo/download/sped/efdi/efd/'},
 EFD_CONTRIBUICOES:{version:'6.2.0',page:'https://www.gov.br/receitafederal/pt-br/centrais-de-conteudo/download/sped/efdc'},
 ECD:{version:'10.4.1',page:'https://www.gov.br/receitafederal/pt-br/centrais-de-conteudo/download/sped/ecd'},
 ECF:{version:'12.2.9',page:'https://www.gov.br/receitafederal/pt-br/centrais-de-conteudo/download/sped/ecf'}
};
if(!registry[kind]||!args.input)throw new Error('Usage: node scripts/official/sped-pva-handoff.mjs --type=ECD|ECF|EFD_ICMS_IPI|EFD_CONTRIBUICOES --input=/path/file.txt [--output=/path] [--package-id=uuid]');
const info=await stat(input);if(!info.isFile()||info.size===0||info.size>200*1024*1024)throw new Error('SPED input must be a non-empty file up to 200 MB.');
const bytes=await readFile(input);const hash=createHash('sha256').update(bytes).digest('hex');
await mkdir(output,{recursive:true});const staged=join(output,basename(input));await copyFile(input,staged);
const manifest={createdAt:new Date().toISOString(),packageId:args['package-id']??null,type:kind,pvaVersion:registry[kind].version,officialPvaPage:registry[kind].page,inputFile:basename(input),stagedFile:basename(staged),sizeBytes:bytes.length,sha256:hash,steps:['Open the staged file in the official PVA/PGE for this type.','Run all validations and resolve every blocking error.','Sign and transmit through the official PVA using an authorized certificate.','Export the PVA validation report, signed file and official receipt.','Upload the evidence to the ORBE GED and register it through POST /tenants/current/official/sped/pva-evidence.'],status:'STAGED_FOR_OFFICIAL_PVA',transmissionStatus:'NOT_TRANSMITTED_BY_THIS_SCRIPT'};
await writeFile(join(output,'handoff-manifest.json'),JSON.stringify(manifest,null,2)+'\n',{mode:0o600});
await writeFile(join(output,'README.txt'),`ORBE SPED PVA handoff\nType: ${kind}\nPVA: ${registry[kind].version}\nSHA-256: ${hash}\n\nThis script only stages and hashes the file. It does not emulate, automate or certify the official PVA. Validate, sign and transmit in the official PVA, then register the returned evidence in ORBE.\n`);
console.log(JSON.stringify({output,manifest},null,2));
