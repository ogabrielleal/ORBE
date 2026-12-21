'use client';
import { useCallback, useEffect, useState } from 'react';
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
type Operation = 'xml' | 'sped' | 'esocial';

export default function OfficialIntegrationsPage() {
  const auth = useAuth();
  const [members, setMembers] = useState<Membership[]>([]);
  const [tenant, setTenant] = useState('');
  const [operation, setOperation] = useState<Operation>('xml');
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

  const refresh = useCallback(async () => {
    if (!auth.authenticated) return;
    const token = await auth.getAccessToken();
    const me = await apiRequest<{ memberships: Membership[] }>('/me', token);
    setMembers(me.memberships);
    const selected = tenant || me.memberships[0]?.tenantId || '';
    if (!tenant && selected) setTenant(selected);
    if (selected) {
      const [caps, packages] = await Promise.all([
        apiRequest<Capability[]>('/tenants/current/official/capabilities', token, { tenantId: selected }),
        apiRequest<OfficialSubmission[]>('/tenants/current/official/submissions', token, { tenantId: selected })
      ]);
      setCapabilities(caps);
      setSubmissions(packages);
      setError('');
    }
  }, [auth, tenant]);

  useEffect(() => { void refresh().catch((e) => setError(e instanceof Error ? e.message : 'Não foi possível carregar as integrações oficiais.')); }, [refresh]);

  async function execute() {
    setBusy(true); setError(''); setResult(null);
    try {
      if (!tenant || !establishmentId.trim() || !sourceDocumentId.trim()) throw new Error('Selecione o escritório e informe os UUIDs do estabelecimento e do documento no GED.');
      const token = await auth.getAccessToken();
      let response: unknown;
      if (operation === 'xml') {
        response = await apiRequest('/tenants/current/official/fiscal/xml/import', token, { tenantId: tenant, method: 'POST', body: { establishmentId, sourceDocumentId, expectedKind: xmlKind } });
      } else if (operation === 'sped') {
        response = await apiRequest('/tenants/current/official/sped/validate', token, { tenantId: tenant, method: 'POST', body: { establishmentId, sourceDocumentId, kind: spedKind, competence } });
      } else {
        response = await apiRequest('/tenants/current/official/esocial/prepare', token, { tenantId: tenant, method: 'POST', body: { establishmentId, sourceDocumentId, eventCode, competence, environment } });
      }
      setResult(response);
      await refresh();
    } catch (e) { setError(e instanceof Error ? e.message : 'Falha ao executar a operação.'); }
    finally { setBusy(false); }
  }

  if (!auth.authenticated) return <main className="engine-shell"><h1>Integrações oficiais</h1><button onClick={() => void auth.login()}>Entrar</button></main>;

  return <main className="engine-shell">
    <header className="engine-header"><div><div className="engine-eyebrow">ORBE / DEPARTAMENTOS</div><h1>Obrigações e integrações oficiais</h1><p>Importação XML, validação estrutural SPED e preparação de eventos eSocial.</p></div><button onClick={() => void auth.logout()}>Sair</button></header>
    <section className="engine-toolbar"><label>Escritório parceiro<select value={tenant} disabled={busy} onChange={(e) => { setTenant(e.target.value); setSubmissions([]); setCapabilities([]); setResult(null); setEstablishmentId(''); setSourceDocumentId(''); }}>{members.map((m) => <option key={m.tenantId} value={m.tenantId}>{m.legalName}</option>)}</select></label><span>{members.length} escritório(s)</span></section>
    <section className="engine-card"><h2>Preparar processamento</h2>
      <label className="engine-label">Operação<select value={operation} onChange={(e) => {setOperation(e.target.value as Operation);setResult(null);setError('');}}><option value="xml">Importar XML fiscal</option><option value="sped">Validar SPED / ECD / ECF</option><option value="esocial">Preparar evento eSocial</option></select></label>
      <label className="engine-label">Estabelecimento (UUID)<input value={establishmentId} onChange={(e) => setEstablishmentId(e.target.value)} placeholder="UUID do estabelecimento" /></label>
      <label className="engine-label">Documento de origem no GED (UUID)<input value={sourceDocumentId} onChange={(e) => setSourceDocumentId(e.target.value)} placeholder="UUID do documento já armazenado no GED" /></label>
      {operation !== 'xml' && <label className="engine-label">Competência<input type="month" value={competence} onChange={(e) => setCompetence(e.target.value)} placeholder="AAAA-MM" /></label>}
      {operation === 'xml' && <label className="engine-label">Layout esperado<select value={xmlKind} onChange={(e) => setXmlKind(e.target.value)}><option value="NFE">NF-e</option><option value="NFCE">NFC-e</option><option value="CTE">CT-e</option><option value="NFSE_NACIONAL">NFS-e Nacional</option><option value="NFSE_ABRASF">NFS-e ABRASF</option></select></label>}
      {operation === 'sped' && <label className="engine-label">Arquivo SPED<select value={spedKind} onChange={(e) => setSpedKind(e.target.value)}><option value="EFD_ICMS_IPI">EFD ICMS/IPI</option><option value="EFD_CONTRIBUICOES">EFD Contribuições</option><option value="ECD">ECD</option><option value="ECF">ECF</option></select></label>}
      {operation === 'esocial' && <><label className="engine-label">Evento<select value={eventCode} onChange={(e) => setEventCode(e.target.value)}>{['S-1000','S-1005','S-1010','S-1020','S-2200','S-2205','S-2206','S-2230','S-2299','S-2300','S-2399','S-1200','S-1210','S-1298','S-1299','S-2500','S-2501'].map((code) => <option key={code}>{code}</option>)}</select></label><label className="engine-label">Ambiente<select value={environment} onChange={(e) => setEnvironment(e.target.value as 'HOMOLOGATION'|'PRODUCTION')}><option value="HOMOLOGATION">Homologação</option><option value="PRODUCTION">Produção</option></select></label></>}
      <p>O arquivo precisa estar previamente armazenado no GED, ativo e íntegro. O ORBE recupera o conteúdo e confere seu SHA-256.</p>
      <div className="engine-actions"><button disabled={busy || !tenant} onClick={() => void execute()}>{busy ? 'Processando...' : {xml:'Importar XML',sped:'Validar arquivo',esocial:'Preparar evento'}[operation]}</button>
      <button className="secondary" disabled={busy} onClick={()=>{setEstablishmentId('');setSourceDocumentId('');setCompetence(new Date().toISOString().slice(0,7));setXmlKind('NFE');setSpedKind('EFD_ICMS_IPI');setEventCode('S-2200');setEnvironment('HOMOLOGATION');setError('');setResult(null);}}>Cancelar edição</button><button className="secondary" onClick={() => void refresh().catch(e => setError(e instanceof Error ? e.message : 'Falha ao atualizar histórico.'))}>Atualizar histórico</button><Link href="/departments" className="engine-link">Voltar aos departamentos</Link></div>
      {error && <div className="engine-alert error">{error}</div>}
      {result !== null && <><h3>Resultado</h3><pre className="engine-result">{JSON.stringify(result, null, 2)}</pre></>}
    </section>
    <section className="engine-card"><h2>Pacotes e protocolos</h2>{submissions.length === 0 ? <p>Nenhum pacote oficial preparado para este escritório.</p> : <div className="engine-table-wrap"><table className="engine-table"><thead><tr><th>Sistema</th><th>Pacote</th><th>Ambiente</th><th>Status</th><th>Protocolo / Recibo</th></tr></thead><tbody>{submissions.map((row) => <tr key={row.id}><td>{row.systemCode}</td><td>{row.packageType}</td><td>{row.environment}</td><td>{row.status}</td><td>{row.externalProtocol || row.receiptNumber || '—'}</td></tr>)}</tbody></table></div>}</section>
    <section className="engine-card"><h2>Capacidades e limites de transmissão</h2><div className="engine-department-grid">{capabilities.map((item) => <article className="engine-card" key={item.system}><h3>{item.system}</h3><p>{item.capability}</p><strong>{transmissionStatus(item.liveTransmission)}</strong><p>Próximo requisito: {item.next}</p></article>)}</div><p>SPED/ECD/ECF precisam passar pelo PVA oficial. eSocial requer XMLDSig ICP-Brasil, XSD oficial e conector SOAP homologado. O cadastro de protocolos registra resultados obtidos fora do ORBE; não transmite declarações automaticamente.</p></section>
    <footer>ORBE ERP · P3 · Toda transmissão oficial depende de certificado, autorização, homologação e revisão profissional.</footer>
  </main>;
}
