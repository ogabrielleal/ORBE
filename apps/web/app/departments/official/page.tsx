'use client';
import { RecordTable } from '@/components/record-list';
import { PageHeading, ModuleTabs, useView } from '@/components/workspace';
import { modules, views, viewLink } from '@/lib/navigation';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useAuth } from '../../../components/auth-provider';
import { apiRequest } from '../../../lib/api';

type Membership = { tenantId: string; legalName: string };
type OfficialSubmission = { id: string; systemCode: string; packageType: string; environment: string; status: string; externalSystem: string; externalProtocol?: string | null; receiptNumber?: string | null; createdAt: string };
type Capability = { system: string; capability: string; available: boolean; liveTransmission: boolean | string; next: string };
function transmissionStatus(value: Capability['liveTransmission']) {
  switch (value) {
    case true: return 'Transmissão disponível';
    case 'connector_and_procuration_required': return 'Exige conector e procuração';
    case 'provider_credentials_required': return 'Exige credenciais do provedor';
    case 'official_desktop_pva_required': return 'Transmissão no PVA oficial';
    default: return 'Transmissão oficial não habilitada';
  }
}
const choices=views.official;
const systemNames:Record<string,string>={
  NF_E_NFC_E_CTE_NFSE:'NF-e, NFC-e, CT-e e NFS-e',EFD_ICMS_IPI:'EFD ICMS/IPI',EFD_CONTRIBUICOES:'EFD Contribuições',
  ESOCIAL:'eSocial',REDESIM_JUNTAS_PREFEITURAS:'Redesim, juntas e prefeituras',SPED_PVA:'Programa Validador e Assinador (PVA)'
};
const capabilityNames:Record<string,string>={
  XML_PARSE_XSD_AND_MTLS_ADAPTERS:'Leitura e validação de XML e conexão com os provedores.',
  STRUCTURAL_VALIDATION:'Conferência da estrutura do arquivo.',
  STRUCTURAL_VALIDATION_AND_PVA_HANDOFF:'Conferência da estrutura e preparação para o PVA.',
  XSD_XMLDSIG_MTLS_SOAP_ADAPTER:'Validação de XML, assinatura digital e conexão ao eSocial.',
  CONFIGURABLE_MTLS_REST_ADAPTER:'Conexão configurável com os provedores locais.',
  OFFICIAL_PVA_HANDOFF_AND_EVIDENCE:'Preparação para o PVA e registro de comprovantes.'
};
const nextSteps:Record<string,string>={
  INSTALL_OFFICIAL_XSD_PACKS_AND_CONFIGURE_STATE_OR_MUNICIPAL_CONNECTOR:'Instale os arquivos XSD oficiais e configure a conexão com o estado ou município.',
  PVA_LAYOUT_VALIDATION_AND_SIGNED_SUBMISSION:'Confira o layout no PVA e assine antes do envio.',
  ECD_LAYOUT_PACK_PVA_AND_CERTIFICATE:'Prepare o layout da ECD, o PVA e o certificado.',
  ECF_LAYOUT_PACK_PVA_AND_CERTIFICATE:'Prepare o layout da ECF, o PVA e o certificado.',
  INSTALL_OFFICIAL_XSD_AND_CONFIGURE_PRODUCTION_RESTRICTED_ENDPOINT:'Instale os arquivos XSD oficiais e configure a conexão de produção restrita.',
  CONFIGURE_STATE_JUNTA_AND_MUNICIPAL_PROVIDER_ENDPOINTS:'Configure os endereços dos serviços estaduais, da junta e da prefeitura.',
  VALIDATE_SIGN_AND_TRANSMIT_IN_OFFICIAL_PVA_THEN_REGISTER_RECEIPT:'Valide, assine e transmita pelo PVA oficial. Depois, registre o recibo.'
};
type Operation=keyof typeof choices;
const systems:Record<Operation,string[]>={xml:['NF_E_NFC_E_CTE_NFSE'],sped:['EFD_ICMS_IPI','EFD_CONTRIBUICOES','ECF','SPED_PVA'],ecd:['ECD','SPED_PVA'],esocial:['ESOCIAL'],others:['REDESIM_JUNTAS_PREFEITURAS']};
type Reference={id:string;label:string};
function ReferenceField({label,options,value,onChange,disabled}:{
  label:string;options:Reference[];value:string;onChange:(value:string)=>void;disabled:boolean
}){
  const [manual,setManual]=useState(false);
  const typing=manual||!options.length||Boolean(value&&!options.some(item=>item.id===value));
  return <div className="reference-field">
    <label className="engine-label">{label}
      {typing?<input disabled={disabled} value={value} onChange={e=>onChange(e.target.value)} placeholder="Informe o identificador (UUID)"/>:
        <select disabled={disabled} value={value} onChange={e=>onChange(e.target.value)}>
          <option value="">Selecione</option>
          {options.map(item=><option key={item.id} value={item.id}>{item.label}</option>)}
        </select>}
    </label>
    {!!options.length&&<button type="button" disabled={disabled} onClick={()=>{
      setManual(!typing);
      if(typing&&!options.some(item=>item.id===value))onChange('');
    }}>{typing?'Escolher na lista':'Informar ID'}</button>}
  </div>;
}

export default function OfficialIntegrationsPage() {
  const auth = useAuth();
  const [members, setMembers] = useState<Membership[]>([]);
  const [tenant, setTenant] = useState('');
  const [operation,setOperation]=useView('official');
  const [sourceSystem,setSourceSystem]=useState(operation);
  const [establishmentId, setEstablishmentId] = useState('');
  const [sourceDocumentId, setSourceDocumentId] = useState('');
  const [competence, setCompetence] = useState(()=>new Date().toISOString().slice(0,7));
  const [xmlKind, setXmlKind] = useState('NFE');
  const [spedKind, setSpedKind] = useState('EFD_ICMS_IPI');
  const [eventCode, setEventCode] = useState('S-2200');
  const [environment, setEnvironment] = useState<'HOMOLOGATION'|'PRODUCTION'>('HOMOLOGATION');
  const [submissions, setSubmissions] = useState<OfficialSubmission[]>([]);
  const [capabilities, setCapabilities] = useState<Capability[]>([]);
  const [result, setResult] = useState<unknown>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const [companies,setCompanies]=useState<Reference[]>([]);
  const [documents,setDocuments]=useState<Reference[]>([]);
  const revision=useRef(0);
  const refresh = useCallback(async () => {
    const current=++revision.current;
    if (!auth.authenticated) return;
    const token = await auth.getAccessToken();
    const me = await apiRequest<{ memberships: Membership[] }>('/me', token);
    if(current!==revision.current)return;
    setMembers(me.memberships);
    const selected = tenant || me.memberships.find(m=>m.tenantId===localStorage.getItem('orbe.activeTenant'))?.tenantId || me.memberships[0]?.tenantId || '';
    if (!tenant && selected) setTenant(selected);
    if (selected) {
      const [caps, packages, offices, files] = await Promise.all([
        apiRequest<Capability[]>('/tenants/current/official/capabilities', token, { tenantId: selected }),
        apiRequest<OfficialSubmission[]>('/tenants/current/official/submissions', token, { tenantId: selected }),
        apiRequest<{id:string;legalName:string;cnpj:string}[]>('/tenants/current/establishments',token,{tenantId:selected}).catch(()=>[]),
        apiRequest<{id:string;fileName:string;status:string;uploadedAt:string}[]>('/tenants/current/documents',token,{tenantId:selected}).catch(()=>[])

      ]);
      if(current!==revision.current)return;
      setCompanies(offices.map(o=>({id:o.id,label:o.legalName+' · '+o.cnpj})));
      setDocuments(files.filter(d=>d.status!=='archived').map(d=>({
        id:d.id,label:d.fileName+' · '+new Date(d.uploadedAt).toLocaleString('pt-BR')+' · '+d.id.slice(0,8)
      })));
      setCapabilities(caps);
      setSubmissions(packages);
      setError('');
    }
  }, [auth, tenant]);

  useEffect(() => { void refresh().catch((e) => setError(e instanceof Error ? e.message : 'Não foi possível carregar as integrações oficiais.')); }, [refresh]);

  async function execute() {
    setBusy(true); setError(''); setResult(null);
    try {
      if (!tenant || !establishmentId.trim() || !sourceDocumentId.trim()) throw new Error('Selecione o escritório, o estabelecimento e o documento no GED.');
      const token = await auth.getAccessToken();
      let response: unknown;
      if (operation === 'xml') {
        response = await apiRequest('/tenants/current/official/fiscal/xml/import', token, { tenantId: tenant, method: 'POST', body: { establishmentId, sourceDocumentId, expectedKind: xmlKind } });
      } else if (operation === 'sped'||operation === 'ecd') {
        response = await apiRequest('/tenants/current/official/sped/validate', token, { tenantId: tenant, method: 'POST', body: { establishmentId, sourceDocumentId, kind: operation==='ecd'?'ECD':spedKind, competence } });
      } else {
        response = await apiRequest('/tenants/current/official/esocial/prepare', token, { tenantId: tenant, method: 'POST', body: { establishmentId, sourceDocumentId, eventCode, competence, environment } });
      }
      setResult(response);
      await refresh();
    } catch (e) { setError(e instanceof Error ? e.message : 'Falha ao executar a operação.'); }
    finally { setBusy(false); }
  }

  if(sourceSystem!==operation){
    setSourceSystem(operation);setSourceDocumentId('');setError('');setResult(null);setEnvironment('HOMOLOGATION');
  }
  const packages=submissions.filter(row=>{
    if(row.systemCode==='SPED')return operation===(row.packageType==='ECD'?'ecd':'sped');
    if(row.systemCode==='ESOCIAL')return operation==='esocial';
    if(row.systemCode==='SEFAZ')return operation==='xml';
    return operation==='others';
  });
  if (!auth.authenticated) return <main className="engine-shell"><h1>{modules.official.title}</h1><button onClick={() => void auth.login()}>Entrar</button></main>;

  return <main className="engine-shell">
    <PageHeading id="official"/>
    <section className="engine-toolbar"><label>Escritório<select value={tenant} disabled={busy} onChange={(e) => { revision.current++;setTenant(e.target.value); localStorage.setItem('orbe.activeTenant',e.target.value); setSubmissions([]); setCapabilities([]); setCompanies([]); setDocuments([]); setResult(null); setEstablishmentId(''); setSourceDocumentId(''); }}>{members.map((m) => <option key={m.tenantId} value={m.tenantId}>{m.legalName}</option>)}</select></label><span>Escritórios disponíveis · {members.length}</span></section>
    <ModuleTabs id="official" active={operation} select={setOperation} disabled={busy}/>
    {operation!=='others'&&<section className="engine-card"><h2>{choices[operation]} · Preparar processamento</h2>
      <div className="official-fields">
      <ReferenceField key={tenant} label="Estabelecimento" options={companies} disabled={busy} value={establishmentId}
        onChange={value=>{setEstablishmentId(value);setSourceDocumentId('');setResult(null);}}/>
      <ReferenceField key={tenant+operation} label="Documento de origem" options={documents} disabled={busy} value={sourceDocumentId}
        onChange={value=>{setSourceDocumentId(value);setResult(null);}}/>
      {operation !== 'xml' && <label className="engine-label">Competência<input type="month" value={competence} onChange={(e) => setCompetence(e.target.value)} placeholder="AAAA-MM" /></label>}
      {operation === 'xml' && <label className="engine-label">Layout esperado<select value={xmlKind} onChange={(e) => setXmlKind(e.target.value)}><option value="NFE">NF-e</option><option value="NFCE">NFC-e</option><option value="CTE">CT-e</option><option value="NFSE_NACIONAL">NFS-e Nacional</option><option value="NFSE_ABRASF">NFS-e ABRASF</option></select></label>}
      {operation === 'sped' && <label className="engine-label">Arquivo SPED<select value={spedKind} onChange={(e) => setSpedKind(e.target.value)}><option value="EFD_ICMS_IPI">EFD ICMS/IPI</option><option value="EFD_CONTRIBUICOES">EFD Contribuições</option><option value="ECF">ECF</option></select></label>}
      {operation === 'esocial' && <><label className="engine-label">Evento<select value={eventCode} onChange={(e) => setEventCode(e.target.value)}>{['S-1000','S-1005','S-1010','S-1020','S-2200','S-2205','S-2206','S-2230','S-2299','S-2300','S-2399','S-1200','S-1210','S-1298','S-1299','S-2500','S-2501'].map((code) => <option key={code}>{code}</option>)}</select></label><label className="engine-label">Ambiente<select value={environment} onChange={(e) => setEnvironment(e.target.value as 'HOMOLOGATION'|'PRODUCTION')}><option value="HOMOLOGATION">Homologação</option><option value="PRODUCTION">Produção</option></select></label></>}
      </div>
      <p>Envie o arquivo em <Link href={viewLink('tasks','documents')}>Documentos</Link> e selecione-o acima. Se necessário, informe o ID. O ORBE verifica se o arquivo está ativo e íntegro.</p>
      <div className="engine-actions"><button disabled={busy || !tenant} onClick={() => void execute()}>{busy ? 'Processando...' : {xml:'Importar XML',sped:'Validar arquivo',ecd:'Validar ECD',esocial:'Preparar evento'}[operation]}</button>
      <button className="secondary" disabled={busy} onClick={()=>{setEstablishmentId('');setSourceDocumentId('');setCompetence(new Date().toISOString().slice(0,7));setXmlKind('NFE');setSpedKind('EFD_ICMS_IPI');setEventCode('S-2200');setEnvironment('HOMOLOGATION');setError('');setResult(null);}}>Cancelar edição</button><button className="secondary" onClick={() => void refresh().catch(e => setError(e instanceof Error ? e.message : 'Falha ao atualizar histórico.'))}>Atualizar histórico</button><Link href="/departments" className="engine-link">Voltar aos departamentos</Link></div>
      {error && <div className="engine-alert error">{error}</div>}
      {result !== null && <><h3>Resultado</h3><pre className="engine-result">{JSON.stringify(result, null, 2)}</pre></>}
    </section>}
    <section className="engine-card"><h2>Pacotes e protocolos</h2>{packages.length === 0 ? <p>Nenhum pacote oficial preparado para este sistema no histórico consultado.</p> : <RecordTable name="pacotes e protocolos" rows={packages} columns={[
    {label:'Sistema',text:row=>String(systemNames[row.systemCode]??row.systemCode??'—')},
    {label:'Pacote',text:row=>String(row.packageType??'—')},
    {label:'Ambiente',text:row=>row.environment==='HOMOLOGATION'?'Homologação':row.environment==='PRODUCTION'?'Produção':row.environment},
    {label:'Situação',text:row=>String(row.status??'—')},
    {label:'Protocolo / Recibo',text:row=>String(row.externalProtocol || row.receiptNumber || '—')},
  ]}/>}</section>
    <section className="engine-card"><h2>Capacidades e limites de transmissão</h2><div className="engine-department-grid">{capabilities.filter(item=>systems[operation].includes(item.system)).map((item) => <article className="engine-card" key={item.system}><h3>{systemNames[item.system]??item.system}</h3>
      <p>{capabilityNames[item.capability]??item.capability}</p>
      <strong>{transmissionStatus(item.liveTransmission)}</strong>
      <p>{nextSteps[item.next]??item.next}</p></article>)}</div><p>{(operation==='sped'||operation==='ecd')&&'A validação final depende do PVA oficial. '}{operation==='esocial'&&'O eSocial requer XMLDSig ICP-Brasil, XSD oficial e conector SOAP homologado. '}O registro de protocolos externos não transmite declarações.</p></section>
    <footer>Toda transmissão oficial depende de certificado, autorização, homologação e revisão profissional.</footer>
  </main>;
}
