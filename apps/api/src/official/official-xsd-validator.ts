import { Injectable } from '@nestjs/common';
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);
export type OfficialSchemaSystem = 'NFE' | 'NFCE' | 'CTE' | 'NFSE_NACIONAL' | 'NFSE_ABRASF' | 'ESOCIAL';
export interface XsdValidationResult {
  valid: boolean;
  schemaInstalled: boolean;
  schemaVersion: string | null;
  schemaFile: string | null;
  schemaPackageHash: string | null;
  errors: string[];
  validator: 'xmlstarlet-libxml2';
}

const SCHEMA_CANDIDATES: Record<OfficialSchemaSystem, string[]> = {
  NFE: ['procNFe_v4.00.xsd', 'nfe_v4.00.xsd', 'enviNFe_v4.00.xsd'],
  NFCE: ['procNFe_v4.00.xsd', 'nfe_v4.00.xsd', 'enviNFe_v4.00.xsd'],
  CTE: ['procCTe_v4.00.xsd', 'cte_v4.00.xsd', 'enviCTe_v4.00.xsd'],
  NFSE_NACIONAL: ['NFSe_v1.02.xsd', 'DPS_v1.02.xsd', 'NFSe_v1.01.xsd', 'DPS_v1.01.xsd'],
  NFSE_ABRASF: ['servico_enviar_lote_rps_envio_v03.xsd', 'nfse_v03.xsd', 'tipos_v03.xsd'],
  ESOCIAL: ['evtAdmissao-v_S_01_03_00.xsd', 'eSocial.xsd', 'envioLoteEventos-v1_1_1.xsd']
};

@Injectable()
export class OfficialXsdValidator {
  private readonly root = resolve(process.env.ORBE_OFFICIAL_SCHEMAS_DIR ?? '../../var/official-schemas');
  private readonly binary = process.env.ORBE_XMLSTARLET_BIN ?? 'xmlstarlet';

  async validate(system: OfficialSchemaSystem, xml: string, preferredVersion?: string): Promise<XsdValidationResult> {
    if (!xml || Buffer.byteLength(xml, 'utf8') > 10 * 1024 * 1024) throw new Error('XML is empty or exceeds the 10 MB validation limit.');
    if (/<!DOCTYPE|<!ENTITY/i.test(xml)) throw new Error('DTD and entity declarations are forbidden.');
    const manifestPath = join(this.root, 'manifest.json');
    let manifest: { packages?: Array<{ system: string; version: string; directory: string; status: string; sha256?: string }> };
    try { manifest = JSON.parse(await readFile(manifestPath, 'utf8')); }
    catch { return { valid: false, schemaInstalled: false, schemaVersion: null, schemaFile: null, schemaPackageHash: null, errors: ['Official schema package is not installed.'], validator: 'xmlstarlet-libxml2' }; }

    const inferredVersion = preferredVersion ?? (system === 'NFSE_NACIONAL' ? xml.match(/\bversao=[\"'](1\.0[12])[\"']/i)?.[1] : undefined);
    let packages = (manifest.packages ?? []).filter((item) => (item.system === system || (system === 'NFCE' && item.system === 'NFE')) && item.status === 'installed');
    if(inferredVersion) packages=packages.filter((item)=>item.version.includes(inferredVersion));
    else packages=packages.sort((a,b)=>b.version.localeCompare(a.version));
    const dynamicCandidates = system === 'ESOCIAL' ? this.esocialCandidates(xml) : this.rootCandidates(system, xml);
    for (const pack of packages) {
      const packDirectory = resolve(this.root, pack.directory);
      if (!packDirectory.startsWith(`${this.root}${sep}`) && packDirectory !== this.root) continue;
      for (const candidate of [...dynamicCandidates, ...SCHEMA_CANDIDATES[system]]) {
        const schemaPath = await this.findSchema(packDirectory, candidate);
        if (!schemaPath) continue;
        const work = await mkdtemp(join(tmpdir(), 'orbe-xsd-'));
        const xmlPath = join(work, 'input.xml');
        try {
          await writeFile(xmlPath, xml, { mode: 0o600 });
          const schemaReal = await realpath(schemaPath);
          const baseReal = await realpath(packDirectory);
          if (!schemaReal.startsWith(`${baseReal}${sep}`)) throw new Error('Schema path escaped its installed package directory.');
          try {
            const options={timeout:20_000,maxBuffer:1024*1024,windowsHide:true};
            if(process.env.ORBE_LOCAL_XSD_DOCKER==='1' && process.env.NODE_ENV!=='production'){
              // Dedicated local validator with only the selected schema package and one temporary input.
              const schemaInContainer='/xsd/'+relative(baseReal,schemaReal).split(sep).join('/');
              if([baseReal,work].some(path=>path.includes(',')))throw new Error('Unsupported path in validation volume.');
              await execFileAsync('docker',['--context','default','run','--rm','--pull=never','--network','none','--read-only',
                '--cap-drop=ALL','--security-opt=no-new-privileges','--memory=256m','--pids-limit=32',
                '--mount','type=bind,source='+baseReal+',target=/xsd,readonly',
                '--mount','type=bind,source='+work+',target=/input,readonly',
                'orbe-official-local:validation','xmlstarlet','val','--err','--xsd',schemaInContainer,'/input/input.xml'],options);
            }else{
              await execFileAsync(this.binary,['val','--err','--xsd',schemaReal,xmlPath],options);
            }
            return { valid: true, schemaInstalled: true, schemaVersion: pack.version, schemaFile: basename(schemaReal), schemaPackageHash: pack.sha256 ?? null, errors: [], validator: 'xmlstarlet-libxml2' };
          } catch (error) {
            const e = error as { stdout?: string; stderr?: string; message?: string };
            return { valid: false, schemaInstalled: true, schemaVersion: pack.version, schemaFile: basename(schemaReal), schemaPackageHash: pack.sha256 ?? null, errors: [String(e.stderr ?? e.stdout ?? e.message ?? 'XSD validation failed').slice(0, 4000)], validator: 'xmlstarlet-libxml2' };
          }
        } finally { await rm(work, { recursive: true, force: true }); }
      }
    }
    return { valid: false, schemaInstalled: false, schemaVersion: null, schemaFile: null, schemaPackageHash: null, errors: [`No XSD entry point was found for ${system}. Install the official schema package and map the root schema if the package uses a different filename.`], validator: 'xmlstarlet-libxml2' };
  }

  private rootCandidates(system: OfficialSchemaSystem, xml: string): string[] {
    const root = xml.match(/^\s*(?:<\?xml[^>]*>\s*)?<(?:(?:[A-Za-z_][\w.-]*):)?([A-Za-z_][\w.-]*)\b/)?.[1] ?? '';
    const rootName = root.toLowerCase();
    if (system === 'NFE' || system === 'NFCE') {
      if (rootName === 'envinfe') return ['enviNFe_v4.00.xsd','enviNFe_v4.00.xsd'];
      if (rootName === 'nfe') return ['nfe_v4.00.xsd','procNFe_v4.00.xsd'];
      return ['procNFe_v4.00.xsd','nfe_v4.00.xsd'];
    }
    if (system === 'CTE') {
      if (rootName === 'envicte') return ['enviCTe_v4.00.xsd','cte_v4.00.xsd'];
      if (rootName === 'cte') return ['cte_v4.00.xsd','procCTe_v4.00.xsd'];
      return ['procCTe_v4.00.xsd','cte_v4.00.xsd'];
    }
    if(system==='NFSE_NACIONAL'){
      if(rootName.toLowerCase().includes('evento') || rootName.toLowerCase().includes('pedreg')) return ['pedRegEvento_v1.02.xsd','evento_v1.02.xsd','pedRegEvento_v1.01.xsd'];
      if(rootName.toLowerCase().includes('dps')) return ['DPS_v1.02.xsd','DPS_v1.01.xsd','DPS_v1.02.1.xsd'];
      return ['NFSe_v1.02.xsd','NFSe_v1.01.xsd','NFSe_v1.02.1.xsd'];
    }
    if(system==='NFSE_ABRASF') return ['servico_enviar_lote_rps_envio_v03.xsd','nfse_v03.xsd','tipos_v03.xsd'];
    return [];
  }

  private esocialCandidates(xml: string): string[] {
    const eventTag = xml.match(/<(?:(?:[A-Za-z_][\w.-]*):)?(evt[A-Za-z0-9]+)\b/)?.[1];
    if (!eventTag) return [];
    return [`${eventTag}-v_S_01_03_00.xsd`, `${eventTag}-v_S_01_03_00_2026.xsd`, `${eventTag}.xsd`];
  }

  private async findSchema(directory: string, fileName: string): Promise<string | null> {
    const { readdir, stat } = await import('node:fs/promises');
    const queue = [directory];
    let visited = 0;
    while (queue.length && visited < 5000) {
      const current = queue.shift()!;
      visited++;
      let entries;
      try { entries = await readdir(current, { withFileTypes: true }); } catch { continue; }
      for (const entry of entries) {
        const path = join(current, entry.name);
        if (entry.isDirectory()) queue.push(path);
        else if (entry.isFile() && entry.name.toLowerCase() === fileName.toLowerCase()) return path;
      }
    }
    return null;
  }
}
