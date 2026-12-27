import { Injectable } from '@nestjs/common';
import { execFile } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
const execFileAsync = promisify(execFile);

@Injectable()
export class OfficialXmlSignatureVerifier {
  async verify(xml: string, idElement?: string): Promise<{ verified: boolean; report: string }> {
    const caBundle = process.env.ORBE_ICP_BRASIL_CA_BUNDLE;
    if (!caBundle) return { verified: false, report: 'ORBE_ICP_BRASIL_CA_BUNDLE is not configured; XMLDSig trust chain cannot be verified.' };
    const dir = await mkdtemp(join(tmpdir(),'orbe-xmlsig-')); const file = join(dir,'signed.xml');
    try {
      await writeFile(file,xml,{mode:0o600});
      const args=['--verify','--enabled-reference-uris','same-doc','--trusted-pem',caBundle];
      // xmlsec1 does not load the XSD when verifying. Register the same Id attribute used by the signer.
      if(idElement!==undefined){
        if(!/^(?:evt[A-Za-z0-9]+|infDPS|infNFe|infCte)$/.test(idElement))
          return {verified:false,report:'Elemento de assinatura XML inválido.'};
        args.push('--id-attr:Id',idElement);
      }
      if(process.env.ORBE_ICP_BRASIL_CRL_FILE) args.push('--crl-file',process.env.ORBE_ICP_BRASIL_CRL_FILE);
      await execFileAsync(process.env.ORBE_XMLSEC1_BIN ?? 'xmlsec1',[...args,file],{timeout:20_000,maxBuffer:1024*1024,windowsHide:true});
      return { verified:true, report:'XMLDSig signature and certificate trust chain verified by xmlsec1.' };
    } catch (error) {
      const e=error as {stderr?:string;stdout?:string;message?:string};
      return { verified:false, report:String(e.stderr??e.stdout??e.message??'XMLDSig verification failed').slice(0,3000) };
    } finally { await rm(dir,{recursive:true,force:true}); }
  }
}
