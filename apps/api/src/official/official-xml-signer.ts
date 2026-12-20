import { Injectable } from '@nestjs/common';
import { spawn } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile, chmod } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { execFile } from 'node:child_process';
const execFileAsync = promisify(execFile);

const DSIG_TEMPLATE = `<ds:Signature xmlns:ds="http://www.w3.org/2000/09/xmldsig#"><ds:SignedInfo><ds:CanonicalizationMethod Algorithm="http://www.w3.org/2001/10/xml-exc-c14n#"/><ds:SignatureMethod Algorithm="http://www.w3.org/2001/04/xmldsig-more#rsa-sha256"/><ds:Reference URI=""><ds:Transforms><ds:Transform Algorithm="http://www.w3.org/2000/09/xmldsig#enveloped-signature"/><ds:Transform Algorithm="http://www.w3.org/2001/10/xml-exc-c14n#"/></ds:Transforms><ds:DigestMethod Algorithm="http://www.w3.org/2001/04/xmlenc#sha256"/><ds:DigestValue/></ds:Reference></ds:SignedInfo><ds:SignatureValue/><ds:KeyInfo><ds:X509Data><ds:X509Certificate/></ds:X509Data></ds:KeyInfo></ds:Signature>`;

@Injectable()
export class OfficialXmlSigner {
  async signEsocial(xml: string, pfx: Buffer, passphrase: string, eventTag: string): Promise<string> {
    if (!/^evt[A-Za-z0-9]+$/.test(eventTag)) throw new Error('Unsupported eSocial event tag.');
    if (!xml || Buffer.byteLength(xml,'utf8')>10*1024*1024 || /<!DOCTYPE|<!ENTITY/i.test(xml)) throw new Error('XML is empty, too large or contains forbidden DTD/entity declarations.');
    const escapedTag=eventTag.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
    if (!new RegExp(`<${escapedTag}\\b`).test(xml)) throw new Error(`Expected eSocial event ${eventTag} was not found.`);
    if (/<(?:\w+:)?Signature\b/.test(xml)) throw new Error('XML already contains a Signature element; refusing to sign twice.');
    const eventIdMatch=xml.match(new RegExp(`<${escapedTag}\\b[^>]*\\bId=[\"']([^\"']+)`));
    if(!eventIdMatch?.[1] || !/^ID[A-Z0-9]{34}$/.test(eventIdMatch[1])) throw new Error('eSocial event Id is invalid; expected ID followed by 34 digits.');
    const signatureTemplate=DSIG_TEMPLATE.replace('Reference URI=""',`Reference URI="#${eventIdMatch[1]}"`);
    const closingRoot=xml.match(/<\/(?:[A-Za-z_][\w.-]*:)?eSocial\s*>\s*$/);
    if (!closingRoot || closingRoot.index === undefined) throw new Error('eSocial root closing tag was not found.');
    const prepared=xml.slice(0,closingRoot.index)+signatureTemplate+xml.slice(closingRoot.index);
    const dir=await mkdtemp(join(tmpdir(),'orbe-esocial-sign-'));
    const pfxPath=join(dir,'credential.p12'),keyPath=join(dir,'private-key.pem'),certPath=join(dir,'certificate.pem'),inputPath=join(dir,'unsigned-template.xml'),outputPath=join(dir,'signed.xml');
    try {
      await writeFile(pfxPath,pfx,{mode:0o600});await writeFile(inputPath,prepared,{mode:0o600});
      await this.runOpenSsl(['pkcs12','-in',pfxPath,'-nocerts','-nodes','-passin','stdin','-out',keyPath],passphrase);
      await this.runOpenSsl(['pkcs12','-in',pfxPath,'-clcerts','-nokeys','-passin','stdin','-out',certPath],passphrase);
      await chmod(keyPath,0o600); await chmod(certPath,0o600);
      await execFileAsync(process.env.ORBE_XMLSEC1_BIN??'xmlsec1',[
        '--sign','--enabled-reference-uris','same-doc','--id-attr:Id',eventTag,
        '--privkey-pem',`${keyPath},${certPath}`,'--output',outputPath,inputPath
      ],{timeout:30_000,maxBuffer:2*1024*1024,windowsHide:true});
      const signed=await readFile(outputPath,'utf8');
      if (!/<(?:\w+:)?Signature\b/.test(signed) || !/<(?:\w+:)?SignatureValue>[^<]+<\//.test(signed)) throw new Error('XMLDSig signer did not produce a complete SignatureValue.');
      return signed;
    } finally { await rm(dir,{recursive:true,force:true}); }
  }
  private async runOpenSsl(args:string[],passphrase:string) {
    await new Promise<void>((resolveRun,reject)=>{
      const child=spawn(process.env.ORBE_OPENSSL_BIN??'openssl',args,{stdio:['pipe','ignore','pipe'],windowsHide:true});const errors:Buffer[]=[];
      child.stderr.on('data',(chunk:Buffer)=>errors.push(chunk));child.on('error',reject);child.on('close',(code)=>code===0?resolveRun():reject(new Error(Buffer.concat(errors).toString('utf8').slice(0,2000)||`openssl exited ${code}`)));child.stdin.end(`${passphrase}\n`);
    });
  }
}
