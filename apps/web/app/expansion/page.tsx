'use client';
import { withInitialView } from '../../lib/initial-selection';

import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '../../components/auth-provider';
import { apiRequest } from '../../lib/api';

type Row = Record<string, any>;
type Membership = { tenantId: string; legalName: string };
type Establishment = { id: string; legalName: string; cnpj: string; status: string };
type Tab = 'overview' | 'bpo' | 'irpf' | 'projects' | 'rules';

const tabs: Array<{ id: Tab; label: string; hint: string }> = [
  { id: 'overview', label: 'Visão geral', hint: 'Indicadores' },
  { id: 'bpo', label: 'BPO Financeiro', hint: 'Financeiro dos clientes' },
  { id: 'irpf', label: 'IRPF', hint: 'Declarações' },
  { id: 'projects', label: 'Consultoria e projetos', hint: 'Auditoria e perícia' },
  { id: 'rules', label: 'Regras IRPF', hint: 'Versionamento' }
];

const irpfRulesExample = '';

export default withInitialView<Tab>(tabs.map(t => t.id), 'overview', ExpansionPage);
function ExpansionPage({initialView}:{initialView:Tab}) {
  const auth = useAuth();
  const [members, setMembers] = useState<Membership[]>([]);
  const [tenant, setTenant] = useState('');
  const [tab, setTab] = useState<Tab>(initialView);
  const [establishments, setEstablishments] = useState<Establishment[]>([]);
  const [selectedEstablishment, setSelectedEstablishment] = useState('');
  const [dashboard, setDashboard] = useState<Row | null>(null);
  const [bpoDashboard, setBpoDashboard] = useState<Row | null>(null);
  const [payables, setPayables] = useState<Row[]>([]);
  const [receivables, setReceivables] = useState<Row[]>([]);
  const [bankAccounts, setBankAccounts] = useState<Row[]>([]);
  const [transactions, setTransactions] = useState<Row[]>([]);
  const [batches, setBatches] = useState<Row[]>([]);
  const [selectedBatchId, setSelectedBatchId] = useState('');
  const [batchDetail, setBatchDetail] = useState<Row | null>(null);
  const [executionReference, setExecutionReference] = useState('');
  const [executionDate, setExecutionDate] = useState(new Date().toISOString().slice(0, 10));
  const [executionProofDocumentId, setExecutionProofDocumentId] = useState('');
  const [selectedPayable, setSelectedPayable] = useState('');
  const [paymentAmount, setPaymentAmount] = useState('');
  const [paymentReference, setPaymentReference] = useState('');
  const [paymentProof, setPaymentProof] = useState('');
  const [selectedReceivable, setSelectedReceivable] = useState('');
  const [receiptAmount, setReceiptAmount] = useState('');
  const [receiptReference, setReceiptReference] = useState('');
  const [receiptProof, setReceiptProof] = useState('');
  const [forecasts, setForecasts] = useState<Row[]>([]);
  const [engagements, setEngagements] = useState<Row[]>([]);
  const [irpfCases, setIrpfCases] = useState<Row[]>([]);
  const [rules, setRules] = useState<Row[]>([]);
  const [selectedCase, setSelectedCase] = useState('');
  const [selectedEngagement, setSelectedEngagement] = useState('');
  const [caseDetail, setCaseDetail] = useState<Row | null>(null);
  const [engagementDetail, setEngagementDetail] = useState<Row | null>(null);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  const [payeeName, setPayeeName] = useState('');
  const [payableDescription, setPayableDescription] = useState('');
  const [payableCategory, setPayableCategory] = useState('operational');
  const [payableDue, setPayableDue] = useState('');
  const [payableAmount, setPayableAmount] = useState('');
  const [payerName, setPayerName] = useState('');
  const [receivableDescription, setReceivableDescription] = useState('');
  const [receivableDue, setReceivableDue] = useState('');
  const [receivableAmount, setReceivableAmount] = useState('');
  const [bankName, setBankName] = useState('');
  const [bankCode, setBankCode] = useState('');
  const [accountName, setAccountName] = useState('');
  const [accountMasked, setAccountMasked] = useState('****1234');
  const [ofxAccount, setOfxAccount] = useState('');
  const [ofxContent, setOfxContent] = useState('');
  const [forecastOpening, setForecastOpening] = useState('');
  const [forecastDays, setForecastDays] = useState('30');
  const [batchIds, setBatchIds] = useState('');

  const [declarantName, setDeclarantName] = useState('');
  const [cpf, setCpf] = useState('');
  const [taxYear, setTaxYear] = useState(String(new Date().getFullYear() - 1));
  const [itemType, setItemType] = useState('income');
  const [itemCategory, setItemCategory] = useState('salary');
  const [itemDescription, setItemDescription] = useState('');
  const [itemAmount, setItemAmount] = useState('');
  const [itemWithheld, setItemWithheld] = useState('0');
  const [itemTaxable, setItemTaxable] = useState(true);
  const [itemDeductible, setItemDeductible] = useState(false);
  const [irpfDocumentId, setIrpfDocumentId] = useState('');
  const [irpfDocumentType, setIrpfDocumentType] = useState('informe_rendimentos');
  const [filingProtocol, setFilingProtocol] = useState('');
  const [filingDate, setFilingDate] = useState(new Date().toISOString().slice(0, 10));
  const [filingReceiptDocumentId, setFilingReceiptDocumentId] = useState('');
  const [ruleJson, setRuleJson] = useState(irpfRulesExample);
  const [ruleSources, setRuleSources] = useState('[]');

  const [serviceType, setServiceType] = useState('tax_consulting');
  const [engagementTitle, setEngagementTitle] = useState('');
  const [engagementClient, setEngagementClient] = useState('');
  const [engagementDue, setEngagementDue] = useState('');
  const [engagementFee, setEngagementFee] = useState('');
  const [workpaperCode, setWorkpaperCode] = useState('WP-001');
  const [workpaperTitle, setWorkpaperTitle] = useState('');
  const [findingCode, setFindingCode] = useState('ACH-001');
  const [findingTitle, setFindingTitle] = useState('');
  const [findingSeverity, setFindingSeverity] = useState('medium');
  const [deliverableCode, setDeliverableCode] = useState('ENT-001');
  const [deliverableTitle, setDeliverableTitle] = useState('');
  const [deliverableDocumentId, setDeliverableDocumentId] = useState('');

  const request = useCallback(async <T,>(path: string, options: { method?: string; body?: unknown; tenant?: boolean } = {}) => {
    const token = await auth.getAccessToken();
    return apiRequest<T>(path, token, { tenantId: options.tenant === false ? undefined : tenant, method: options.method, body: options.body });
  }, [auth, tenant]);

  const refresh = useCallback(async (target: Tab = tab) => {
    if (!tenant) return;
    setError('');
    try {
      const [dash, est] = await Promise.all([
        request<Row>('/tenants/current/expansion/dashboard', { tenant: true }),
        request<Establishment[]>('/tenants/current/establishments', { tenant: true })
      ]);
      setDashboard(dash);
      setEstablishments(est);
      if (!selectedEstablishment && est[0]) setSelectedEstablishment(est[0].id);
      if (target === 'overview' || target === 'bpo') {
        const [bd, p, r, ba, tx, pb, fc] = await Promise.all([
          request<Row>(`/tenants/current/expansion/bpo/dashboard${selectedEstablishment ? `?establishmentId=${selectedEstablishment}` : ''}`, { tenant: true }),
          request<Row[]>(`/tenants/current/expansion/bpo/payables${selectedEstablishment ? `?establishmentId=${selectedEstablishment}` : ''}`, { tenant: true }),
          request<Row[]>(`/tenants/current/expansion/bpo/receivables${selectedEstablishment ? `?establishmentId=${selectedEstablishment}` : ''}`, { tenant: true }),
          request<Row[]>(`/tenants/current/expansion/bpo/bank-accounts${selectedEstablishment ? `?establishmentId=${selectedEstablishment}` : ''}`, { tenant: true }),
          request<Row[]>('/tenants/current/expansion/bpo/bank-transactions?limit=100', { tenant: true }),
          request<Row[]>('/tenants/current/expansion/bpo/payment-batches', { tenant: true }),
          request<Row[]>(`/tenants/current/expansion/bpo/cash-forecasts${selectedEstablishment ? `?establishmentId=${selectedEstablishment}` : ''}`, { tenant: true })
        ]);
        setBpoDashboard(bd); setPayables(p); setReceivables(r); setBankAccounts(ba); setTransactions(tx); setBatches(pb); setForecasts(fc);
        const firstBatch = pb[0]; if (!selectedBatchId && firstBatch) setSelectedBatchId(firstBatch.id);
        if (!selectedPayable && p[0]) setSelectedPayable(p[0].id);
        const firstReceivable = r.find(x => ['open','partially_received','overdue'].includes(x.status)); if (!selectedReceivable && firstReceivable) setSelectedReceivable(firstReceivable.id);
        const firstBankAccount = ba[0]; if (!ofxAccount && firstBankAccount) setOfxAccount(firstBankAccount.id);
      }
      if (target === 'overview' || target === 'projects') {
        const rows = await request<Row[]>('/tenants/current/expansion/engagements?limit=100', { tenant: true });
        setEngagements(rows);
        const firstEngagement = rows[0]; if (!selectedEngagement && firstEngagement) setSelectedEngagement(firstEngagement.id);
        if (selectedEngagement && target === 'projects') { const detail = await request<Row>(`/tenants/current/expansion/engagements/${selectedEngagement}`, { tenant: true }); setEngagementDetail(detail); }
      }
      if (target === 'overview' || target === 'irpf' || target === 'rules') {
        const [cases, versions] = await Promise.all([
          request<Row[]>('/tenants/current/expansion/irpf/cases?limit=100', { tenant: true }),
          request<Row[]>('/tenants/current/expansion/irpf/rule-versions', { tenant: true })
        ]);
        setIrpfCases(cases); setRules(versions);
        const firstCase = cases[0]; if (!selectedCase && firstCase) setSelectedCase(firstCase.id);
        if (selectedCase && target === 'irpf') { const detail = await request<Row>(`/tenants/current/expansion/irpf/cases/${selectedCase}`, { tenant: true }); setCaseDetail(detail); }
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Não foi possível carregar a área de expansão.');
    }
  }, [tenant, tab, request, selectedEstablishment, selectedEngagement, selectedCase, ofxAccount]);

  useEffect(() => {
    if (!auth.authenticated) return;
    void (async () => {
      try {
        const token = await auth.getAccessToken();
        const me = await apiRequest<{ memberships: Membership[] }>('/me', token);
        setMembers(me.memberships);
        const firstMembership = me.memberships[0]; if (firstMembership) setTenant((current) => current || firstMembership.tenantId);
      } catch (e) { setError(e instanceof Error ? e.message : 'Falha ao identificar o escritório.'); }
    })();
  }, [auth.authenticated, auth.getAccessToken]);

  useEffect(() => { if (auth.authenticated && tenant) void refresh(tab); }, [auth.authenticated, tenant, tab, refresh]);
  useEffect(() => {
    if (!tenant || !selectedBatchId || tab !== 'bpo') return;
    void request<Row>(`/tenants/current/expansion/bpo/payment-batches/${selectedBatchId}`, { tenant: true }).then(setBatchDetail).catch((e) => setError(e instanceof Error ? e.message : 'Falha ao abrir lote.'));
  }, [tenant, selectedBatchId, tab, request]);
  useEffect(() => {
    if (!tenant || !selectedCase || tab !== 'irpf') return;
    void request<Row>(`/tenants/current/expansion/irpf/cases/${selectedCase}`, { tenant: true }).then(setCaseDetail).catch((e) => setError(e instanceof Error ? e.message : 'Falha ao abrir caso IRPF.'));
  }, [tenant, selectedCase, tab, request]);
  useEffect(() => {
    if (!tenant || !selectedEngagement || tab !== 'projects') return;
    void request<Row>(`/tenants/current/expansion/engagements/${selectedEngagement}`, { tenant: true }).then(setEngagementDetail).catch((e) => setError(e instanceof Error ? e.message : 'Falha ao abrir projeto.'));
  }, [tenant, selectedEngagement, tab, request]);

  async function action(fn: () => Promise<unknown>, success = 'Operação concluída.') {
    setBusy(true); setError(''); setMessage('');
    try { await fn(); setMessage(success); await refresh(tab); }
    catch (e) { setError(e instanceof Error ? e.message : 'Falha na operação.'); }
    finally { setBusy(false); }
  }

  async function createPayable() {
    await action(() => request('/tenants/current/expansion/bpo/payables', { method: 'POST', body: { establishmentId: selectedEstablishment, payeeName, description: payableDescription, categoryCode: payableCategory, dueDate: payableDue, amountCents: moneyCents(payableAmount) }, tenant: true }), 'Conta a pagar registrada e enviada para aprovação independente.');
    setPayeeName(''); setPayableDescription(''); setPayableAmount('');
  }
  async function createReceivable() {
    await action(() => request('/tenants/current/expansion/bpo/receivables', { method: 'POST', body: { establishmentId: selectedEstablishment, payerName, description: receivableDescription, categoryCode: 'sales', dueDate: receivableDue, amountCents: moneyCents(receivableAmount) }, tenant: true }), 'Conta a receber registrada.');
    setPayerName(''); setReceivableDescription(''); setReceivableAmount('');
  }
  async function createBankAccount() {
    await action(() => request('/tenants/current/expansion/bpo/bank-accounts', { method: 'POST', body: { establishmentId: selectedEstablishment, accountName, bankName, bankCode: bankCode || undefined, accountMasked }, tenant: true }), 'Conta bancária mascarada cadastrada.');
    setAccountName(''); setBankName(''); setBankCode('');
  }
  async function importOfx() {
    await action(() => request(`/tenants/current/expansion/bpo/bank-accounts/${ofxAccount}/import/ofx`, { method: 'POST', body: { content: ofxContent, fileName: 'extrato.ofx' }, tenant: true }), 'Extrato OFX importado com controle de duplicidade.');
    setOfxContent('');
  }
  async function importCsv() {
    await action(() => request(`/tenants/current/expansion/bpo/bank-accounts/${ofxAccount}/import/csv`, { method: 'POST', body: { content: ofxContent, fileName: 'extrato.csv', delimiter: ';' }, tenant: true }), 'Extrato CSV importado com controle de duplicidade.');
    setOfxContent('');
  }
  async function approveBatch(id: string) { await action(() => request(`/tenants/current/expansion/bpo/payment-batches/${id}/approve`, { method: 'POST', tenant: true }), 'Lote aprovado por usuário distinto.'); const detail = await request<Row>(`/tenants/current/expansion/bpo/payment-batches/${id}`, { tenant: true }); setBatchDetail(detail); }
  async function approvePayable(id: string) { await action(() => request(`/tenants/current/expansion/bpo/payables/${id}/approve`, { method: 'POST', tenant: true }), 'Compromisso aprovado por usuário distinto do solicitante.'); }
  async function recordPayment() {
    await action(() => request(`/tenants/current/expansion/bpo/payables/${selectedPayable}/payments`, { method: 'POST', body: { amountCents: moneyCents(paymentAmount), paidAt: new Date().toISOString().slice(0, 10), externalReference: paymentReference, proofDocumentId: paymentProof }, tenant: true }), 'Pagamento registrado com comprovante.');
    setPaymentAmount(''); setPaymentReference(''); setPaymentProof('');
  }
  async function recordReceipt() {
    await action(() => request(`/tenants/current/expansion/bpo/receivables/${selectedReceivable}/receipts`, { method: 'POST', body: { amountCents: moneyCents(receiptAmount), receivedAt: new Date().toISOString().slice(0, 10), externalReference: receiptReference, proofDocumentId: receiptProof }, tenant: true }), 'Recebimento registrado com comprovante.');
    setReceiptAmount(''); setReceiptReference(''); setReceiptProof('');
  }
  async function createForecast() {
    await action(() => request('/tenants/current/expansion/bpo/cash-forecasts', { method: 'POST', body: { establishmentId: selectedEstablishment, startDate: new Date().toISOString().slice(0, 10), days: Number(forecastDays), openingCashCents: moneyCents(forecastOpening) }, tenant: true }), 'Projeção de caixa calculada e arquivada.');
  }
  async function createBatch() {
    const ids = batchIds.split(/[\s,;]+/).map((x) => x.trim()).filter(Boolean);
    await action(async () => { const row = await request<Row>('/tenants/current/expansion/bpo/payment-batches', { method: 'POST', body: { establishmentId: selectedEstablishment, payableIds: ids }, tenant: true }); setSelectedBatchId(row.id); }, 'Lote de pagamentos criado e enviado para aprovação.');
    setBatchIds('');
  }
  async function recordBatchExecution() {
    if (!batchDetail?.items?.length) return;
    await action(() => request(`/tenants/current/expansion/bpo/payment-batches/${selectedBatchId}/execution`, { method: 'POST', body: { executionReference, executedAt: executionDate, proofDocumentId: executionProofDocumentId, payments: batchDetail.items.map((item: Row) => ({ payableId: item.payableId, amountCents: item.amountCents })) }, tenant: true }), 'Execução externa registrada e contas baixadas com comprovante.');
    setExecutionReference(''); setExecutionProofDocumentId('');
    const detail = await request<Row>(`/tenants/current/expansion/bpo/payment-batches/${selectedBatchId}`, { tenant: true }); setBatchDetail(detail);
  }
  async function createIrpfCase() {
    await action(async () => {
      const row = await request<Row>('/tenants/current/expansion/irpf/cases', { method: 'POST', body: { taxYear: Number(taxYear), declarantName, cpf, establishmentId: selectedEstablishment || undefined }, tenant: true });
      setSelectedCase(row.id);
    }, 'Caso IRPF criado. O CPF foi armazenado criptografado.');
    setDeclarantName(''); setCpf('');
  }
  async function addIrpfItem() {
    await action(() => request(`/tenants/current/expansion/irpf/cases/${selectedCase}/items`, { method: 'POST', body: { itemType, categoryCode: itemCategory, description: itemDescription, amountCents: Math.round(Number(itemAmount) * 100), taxWithheldCents: Math.round(Number(itemWithheld) * 100), taxable: itemType === 'income' && itemTaxable, deductible: itemType === 'deduction' && itemDeductible }, tenant: true }), 'Item incluído no dossiê IRPF.');
    setItemDescription(''); setItemAmount(''); setItemWithheld('0');
  }
  async function calculateIrpf() {
    await action(() => request(`/tenants/current/expansion/irpf/cases/${selectedCase}/calculate`, { method: 'POST', body: {}, tenant: true }), 'Cálculo IRPF concluído. Resultado aguardando revisão independente.');
  }
  async function linkIrpfDocument() { await action(() => request(`/tenants/current/expansion/irpf/cases/${selectedCase}/documents`, { method: 'POST', body: { documentId: irpfDocumentId, documentType: irpfDocumentType }, tenant: true }), 'Documento vinculado ao dossiê IRPF.'); setIrpfDocumentId(''); }
  async function approveIrpfCalculation(id: string) { await action(() => request(`/tenants/current/expansion/irpf/cases/${selectedCase}/calculations/${id}/approve`, { method: 'POST', body: { notes: 'Revisão técnica registrada na ORBE.' }, tenant: true }), 'Cálculo aprovado por revisor independente.'); }
  async function recordIrpfFiling() { await action(() => request(`/tenants/current/expansion/irpf/cases/${selectedCase}/filing`, { method: 'POST', body: { filingProtocol, filedAt: filingDate, receiptDocumentId: filingReceiptDocumentId || undefined }, tenant: true }), 'Protocolo de transmissão externa registrado.'); setFilingProtocol(''); }
  async function createRule() {
    await action(() => request('/tenants/current/expansion/irpf/rule-versions', { method: 'POST', body: { taxYear: Number(taxYear), rules: JSON.parse(ruleJson), sourceReferences: JSON.parse(ruleSources) }, tenant: true }), 'Versão de regras criada em rascunho. Exige aprovação e ativação por usuários distintos.');
  }
  async function createEngagement() {
    await action(async () => {
      const row = await request<Row>('/tenants/current/expansion/engagements', { method: 'POST', body: { serviceType, title: engagementTitle, clientName: engagementClient || undefined, establishmentId: selectedEstablishment || undefined, dueDate: engagementDue || undefined, feeCents: moneyCents(engagementFee || '0'), budgetCents: Math.round(Number(engagementFee || 0) * 100) }, tenant: true });
      setSelectedEngagement(row.id);
    }, 'Projeto especializado criado com checklist e trilha de eventos.');
    setEngagementTitle(''); setEngagementClient(''); setEngagementFee('');
  }
  async function createWorkpaper() {
    await action(() => request(`/tenants/current/expansion/engagements/${selectedEngagement}/workpapers`, { method: 'POST', body: { code: workpaperCode, title: workpaperTitle, type: 'analytical', objective: 'Documentar análise, metodologia, evidências e conclusão.' }, tenant: true }), 'Papel de trabalho criado.');
    setWorkpaperTitle('');
  }
  async function createFinding() {
    await action(() => request(`/tenants/current/expansion/engagements/${selectedEngagement}/findings`, { method: 'POST', body: { code: findingCode, title: findingTitle, severity: findingSeverity }, tenant: true }), 'Achado registrado.');
    setFindingTitle('');
  }
  async function createDeliverable() {
    await action(() => request(`/tenants/current/expansion/engagements/${selectedEngagement}/deliverables`, { method: 'POST', body: { code: deliverableCode, type: engagementDetail?.serviceType === 'audit' ? 'audit_report' : engagementDetail?.serviceType === 'expert_accounting' ? 'expert_report' : 'report', title: deliverableTitle, documentId: deliverableDocumentId || undefined }, tenant: true }), 'Entregável criado. Para revisão, vincule um documento do GED.');
    setDeliverableTitle(''); setDeliverableDocumentId('');
  }
  async function downloadBatch(id: string) {
    let warning = '';
    await action(async () => {
      const data = await request<{ fileName: string; csv: string; warning: string }>(`/tenants/current/expansion/bpo/payment-batches/${id}/export`, { method: 'POST', tenant: true });
      const blob = new Blob([data.csv], { type: 'text/csv;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a'); a.href = url; a.download = data.fileName; a.click(); URL.revokeObjectURL(url);
      warning = data.warning;
    }, 'Arquivo de instruções gerado.');
    if (warning) setMessage(warning);
    if (selectedBatchId === id) { const detail = await request<Row>(`/tenants/current/expansion/bpo/payment-batches/${id}`, { tenant: true }); setBatchDetail(detail); }
  }

  if (!auth.authenticated) return <main className="management-shell"><h1>Expansão de serviços ORBE</h1><p>Entre para acessar o BPO Financeiro e os serviços especializados.</p><button onClick={() => void auth.login()}>Entrar</button></main>;

  return <main className="management-shell expansion-shell">
    <header className="management-header"><div><div className="management-eyebrow">ORBE ERP · G. EXPANSÃO DE SERVIÇOS</div><h1>Expansão de serviços</h1><p>BPO financeiro, IRPF, consultoria, auditoria, perícia e projetos especiais integrados ao mesmo núcleo operacional.</p></div><button onClick={() => void auth.logout()}>Sair</button></header>
    <div className="management-toolbar"><label>Escritório parceiro<select value={tenant} onChange={e => setTenant(e.target.value)}>{members.map(m => <option key={m.tenantId} value={m.tenantId}>{m.legalName}</option>)}</select></label><label>Empresa da carteira<select value={selectedEstablishment} onChange={e => setSelectedEstablishment(e.target.value)}><option value="">Todas / não vinculada</option>{establishments.map(e => <option key={e.id} value={e.id}>{e.legalName} · {e.cnpj}</option>)}</select></label><span>{establishments.length} estabelecimento(s) · {members.length} vínculo(s)</span></div>
    <nav className="management-tabs" aria-label="Serviços adicionais">{tabs.map(x => <button key={x.id} aria-pressed={tab===x.id} className={tab === x.id ? 'selected' : ''} onClick={() => setTab(x.id)}>{x.label}<small>{x.hint}</small></button>)}</nav>
    {error && <div className="management-alert error">{error}</div>}{message && <div className="management-alert success">{message}</div>}

    {tab === 'overview' && <>
      <section className="management-kpis">{kpi('Projetos abertos', dashboard?.engagements?.open)}{kpi('Projetos em revisão', dashboard?.engagements?.in_review)}{kpi('Casos IRPF abertos', dashboard?.irpf?.open)}{kpi('Contas a pagar', bpoDashboard?.openPayables)}{kpi('Saldo a receber', money(bpoDashboard?.receivableBalanceCents))}{kpi('Movimentações sem conciliação', bpoDashboard?.unmatchedTransactions)}</section>
      <section className="management-card"><h2>Mapa da etapa G</h2><div className="expansion-feature-grid"><Feature title="BPO Financeiro" text="Contas a pagar e receber, extratos OFX/CSV, conciliação, lotes de pagamento e projeção de caixa."/><Feature title="IRPF" text="Dossiê do declarante, documentos, itens fiscais, regras anuais versionadas, cálculo e aprovação."/><Feature title="Consultoria" text="Escopo, diagnóstico, papéis de trabalho, achados, recomendações e entregáveis."/><Feature title="Auditoria" text="Planejamento, procedimentos, amostras, exceções, evidências e revisão independente."/><Feature title="Perícia contábil" text="Processo, partes, quesitos, respostas, prazos, honorários e relatório técnico."/><Feature title="Projetos especiais" text="Orçamento, horas, responsáveis, checklists, custos e entregáveis controlados."/></div></section>
      <section className="management-card"><h2>Projetos recentes</h2><Rows rows={engagements.slice(0, 8)} empty="Nenhum projeto especializado cadastrado."/></section>
    </>}

    {tab === 'bpo' && <>
      <section className="management-kpis">{kpi('Contas a pagar em aberto', bpoDashboard?.openPayables)}{kpi('Saldo a pagar', money(bpoDashboard?.payableBalanceCents))}{kpi('Contas a receber em aberto', bpoDashboard?.openReceivables)}{kpi('Saldo a receber', money(bpoDashboard?.receivableBalanceCents))}</section>
      <section className="management-card"><h2>Registrar conta a pagar</h2><div className="management-form"><label className="work-field"><span>Fornecedor / favorecido</span><input value={payeeName} onChange={e => setPayeeName(e.target.value)} /></label><label className="work-field"><span>Descrição do compromisso</span><input value={payableDescription} onChange={e => setPayableDescription(e.target.value)} /></label><label className="work-field"><span>Categoria</span><input value={payableCategory} onChange={e => setPayableCategory(e.target.value)} /></label><label className="work-field"><span>Vencimento</span><input type="date" value={payableDue} onChange={e => setPayableDue(e.target.value)}/></label><label className="work-field"><span>Valor em R$</span><input type="number" min="0.01" step="0.01" value={payableAmount} onChange={e => setPayableAmount(e.target.value)} /></label><button disabled={busy || !selectedEstablishment} onClick={() => void createPayable()}>Cadastrar e enviar para aprovação</button><button type="button" className="cancel-draft" disabled={busy} onClick={()=>{setPayeeName('');setPayableDescription('');setPayableCategory('operational');setPayableDue('');setPayableAmount('')}}>Cancelar edição</button></div></section>
      <section className="management-card"><h2>Registrar conta a receber</h2><div className="management-form"><label className="work-field"><span>Cliente / pagador</span><input value={payerName} onChange={e => setPayerName(e.target.value)} /></label><label className="work-field"><span>Descrição / receita</span><input value={receivableDescription} onChange={e => setReceivableDescription(e.target.value)} /></label><label className="work-field"><span>Vencimento</span><input type="date" value={receivableDue} onChange={e => setReceivableDue(e.target.value)}/></label><label className="work-field"><span>Valor em R$</span><input type="number" min="0.01" step="0.01" value={receivableAmount} onChange={e => setReceivableAmount(e.target.value)} /></label><button disabled={busy || !selectedEstablishment} onClick={() => void createReceivable()}>Cadastrar recebível</button><button type="button" className="cancel-draft" disabled={busy} onClick={()=>{setPayerName('');setReceivableDescription('');setReceivableDue('');setReceivableAmount('')}}>Cancelar edição</button></div></section>
      <section className="management-card"><h2>Contas bancárias e importação OFX</h2><p className="management-muted">O sistema guarda apenas identificadores mascarados. Credenciais bancárias não devem ser inseridas neste formulário.</p><div className="management-form"><label className="work-field"><span>Nome da conta</span><input value={accountName} onChange={e => setAccountName(e.target.value)} /></label><label className="work-field"><span>Banco</span><input value={bankName} onChange={e => setBankName(e.target.value)} /></label><label className="work-field"><span>Código do banco (opcional)</span><input value={bankCode} onChange={e => setBankCode(e.target.value)} /></label><label className="work-field"><span>Conta mascarada, ex.: ****1234</span><input value={accountMasked} onChange={e => setAccountMasked(e.target.value)} /></label><button disabled={busy || !selectedEstablishment} onClick={() => void createBankAccount()}>Cadastrar conta</button><button type="button" className="cancel-draft" disabled={busy} onClick={()=>{setAccountName('');setBankName('');setBankCode('');setAccountMasked('****1234')}}>Cancelar edição</button></div><div className="management-form expansion-spaced"><label className="work-field"><span>Conta bancária</span><select value={ofxAccount} onChange={e => setOfxAccount(e.target.value)}>{bankAccounts.map(a => <option key={a.id} value={a.id}>{a.bankName} · {a.accountName}</option>)}</select></label><label className="work-field"><span>Extrato OFX ou CSV</span><textarea value={ofxContent} onChange={e => setOfxContent(e.target.value)} placeholder="Cole o conteúdo do arquivo OFX ou CSV aqui"/></label><button disabled={busy || !ofxAccount || !ofxContent.trim()} onClick={() => void importOfx()}>Importar OFX</button><button disabled={busy || !ofxAccount || !ofxContent.trim()} onClick={() => void importCsv()}>Importar CSV</button><button disabled={busy || !bankAccounts.length} onClick={() => void action(() => request('/tenants/current/expansion/bpo/reconciliations/run', { method: 'POST', body: { accountId: ofxAccount || undefined }, tenant: true }), 'Conciliação automática executada; somente correspondências únicas e exatas foram baixadas.')}>Executar conciliação</button><button type="button" className="cancel-draft" disabled={busy} onClick={()=>{setOfxContent('')}}>Cancelar edição</button></div><Rows rows={bankAccounts} empty="Nenhuma conta bancária cadastrada."/></section>
      <section className="management-card"><h2>Projeção determinística de caixa</h2><div className="management-form"><label className="work-field"><span>Saldo inicial em R$</span><input type="number" step="0.01" value={forecastOpening} onChange={e => setForecastOpening(e.target.value)} /></label><label className="work-field"><span>Dias projetados</span><input type="number" min="1" max="365" value={forecastDays} onChange={e => setForecastDays(e.target.value)} /></label><button disabled={busy || !selectedEstablishment} onClick={() => void createForecast()}>Calcular projeção</button><button type="button" className="cancel-draft" disabled={busy} onClick={()=>{setForecastOpening('');setForecastDays('30')}}>Cancelar edição</button></div><Rows rows={forecasts.slice(0, 5)} empty="Nenhuma projeção calculada."/></section>
      <section className="management-card"><h2>Lote de pagamento</h2><p className="management-muted">Informe os IDs das contas aprovadas, separados por vírgula. A aprovação exige outra pessoa. O arquivo gerado é uma instrução genérica, não um CNAB nem uma ordem bancária.</p><div className="management-form"><label className="work-field"><span>IDs de contas a pagar aprovadas</span><textarea value={batchIds} onChange={e => setBatchIds(e.target.value)} /></label><button disabled={busy || !selectedEstablishment} onClick={() => void createBatch()}>Criar lote</button><button type="button" className="cancel-draft" disabled={busy} onClick={()=>{setBatchIds('')}}>Cancelar edição</button></div><Rows rows={batches} empty="Nenhum lote criado."/><div className="expansion-action-list">{batches.map(b => <div key={b.id}><span>{b.batchCode} · {b.status} · {money(b.totalCents)}</span><button className="mini" onClick={() => setSelectedBatchId(b.id)}>Detalhes</button><button className="mini" disabled={busy || b.status !== 'pending_approval'} onClick={() => void approveBatch(b.id)}>Aprovar</button><button className="mini" disabled={busy || !['approved', 'exported'].includes(b.status)} onClick={() => void downloadBatch(b.id)}>Exportar CSV</button></div>)}</div>{batchDetail && <><h3>Detalhes do lote {batchDetail.batchCode}</h3><Rows rows={batchDetail.items ?? []} empty="Lote sem itens."/><div className="management-form"><label className="work-field"><span>Referência da operação no banco</span><input value={executionReference} onChange={e => setExecutionReference(e.target.value)} /></label><label className="work-field"><span>Data da execução</span><input type="date" value={executionDate} onChange={e => setExecutionDate(e.target.value)}/></label><label className="work-field"><span>ID do comprovante no GED</span><input value={executionProofDocumentId} onChange={e => setExecutionProofDocumentId(e.target.value)} /></label><button disabled={busy || batchDetail.status !== 'exported' || !executionReference || !executionProofDocumentId} onClick={() => void recordBatchExecution()}>Registrar execução bancária externa</button><button type="button" className="cancel-draft" disabled={busy} onClick={()=>{setExecutionReference('');setExecutionDate(new Date().toISOString().slice(0, 10));setExecutionProofDocumentId('')}}>Cancelar edição</button></div></>}</section>
      <section className="management-card"><h2>Contas a pagar</h2><Rows rows={payables} empty="Nenhuma conta a pagar."/><div className="expansion-action-list">{payables.map(p => <div key={p.id}><span>{p.payeeName} · {money(p.remainingCents)} · {p.status}</span><button className="mini" disabled={busy || p.status !== 'pending_approval'} onClick={() => void approvePayable(p.id)}>Aprovar</button></div>)}</div><div className="management-form expansion-spaced"><label className="work-field"><span>Conta a pagar</span><select value={selectedPayable} onChange={e => setSelectedPayable(e.target.value)}><option value="">Conta a pagar</option>{payables.filter(p => ['approved','scheduled','partially_paid','overdue'].includes(p.status)).map(p => <option key={p.id} value={p.id}>{p.payeeName} · {money(p.remainingCents)}</option>)}</select></label><label className="work-field"><span>Valor pago em R$</span><input type="number" min="0.01" step="0.01" value={paymentAmount} onChange={e => setPaymentAmount(e.target.value)} /></label><label className="work-field"><span>Referência bancária</span><input value={paymentReference} onChange={e => setPaymentReference(e.target.value)} /></label><label className="work-field"><span>ID do comprovante no GED</span><input value={paymentProof} onChange={e => setPaymentProof(e.target.value)} /></label><button disabled={busy || !selectedPayable} onClick={() => void recordPayment()}>Registrar pagamento</button><button type="button" className="cancel-draft" disabled={busy} onClick={()=>{setPaymentAmount('');setPaymentReference('');setPaymentProof('')}}>Cancelar edição</button></div><h2>Contas a receber</h2><Rows rows={receivables} empty="Nenhuma conta a receber."/><div className="management-form expansion-spaced"><label className="work-field"><span>Conta a receber</span><select value={selectedReceivable} onChange={e => setSelectedReceivable(e.target.value)}><option value="">Conta a receber</option>{receivables.filter(r => ['open','partially_received','overdue'].includes(r.status)).map(r => <option key={r.id} value={r.id}>{r.payerName} · {money(r.remainingCents)}</option>)}</select></label><label className="work-field"><span>Valor recebido em R$</span><input type="number" min="0.01" step="0.01" value={receiptAmount} onChange={e => setReceiptAmount(e.target.value)} /></label><label className="work-field"><span>Referência do recebimento</span><input value={receiptReference} onChange={e => setReceiptReference(e.target.value)} /></label><label className="work-field"><span>ID do comprovante no GED</span><input value={receiptProof} onChange={e => setReceiptProof(e.target.value)} /></label><button disabled={busy || !selectedReceivable} onClick={() => void recordReceipt()}>Registrar recebimento</button><button type="button" className="cancel-draft" disabled={busy} onClick={()=>{setReceiptAmount('');setReceiptReference('');setReceiptProof('')}}>Cancelar edição</button></div><h2>Movimentações bancárias</h2><Rows rows={transactions} empty="Nenhuma movimentação importada."/></section>
    </>}

    {tab === 'irpf' && <>
      <section className="management-card"><h2>Abrir caso IRPF</h2><div className="management-form"><label className="work-field"><span>Nome do declarante</span><input value={declarantName} onChange={e => setDeclarantName(e.target.value)} /></label><label className="work-field"><span>CPF (criptografado no banco)</span><input value={cpf} onChange={e => setCpf(e.target.value)} /></label><label className="work-field"><span>Ano-calendário</span><input type="number" value={taxYear} onChange={e => setTaxYear(e.target.value)} /></label><button disabled={busy} onClick={() => void createIrpfCase()}>Criar dossiê IRPF</button><button type="button" className="cancel-draft" disabled={busy} onClick={()=>{setDeclarantName('');setCpf('')}}>Cancelar edição</button></div><p className="management-muted">O CPF não aparece nas consultas. O banco guarda ciphertext AES-256-GCM, índice cego HMAC e os quatro últimos dígitos.</p><Rows rows={irpfCases} empty="Nenhum caso IRPF cadastrado."/></section>
      <section className="management-card"><h2>Movimentações do dossiê</h2><div className="management-form"><label className="work-field"><span>Declaração</span><select value={selectedCase} onChange={e => setSelectedCase(e.target.value)}><option value="">Selecione um caso</option>{irpfCases.map(c => <option key={c.id} value={c.id}>{c.declarantName} · {c.taxYear} · ***{c.cpfLast4}</option>)}</select></label><label className="work-field"><span>Tipo de item</span><select value={itemType} onChange={e => {setItemType(e.target.value);setItemTaxable(e.target.value === 'income');setItemDeductible(e.target.value === 'deduction');}}><option value="income">Rendimento</option><option value="deduction">Dedução</option><option value="asset">Bem e direito</option><option value="debt">Dívida e ônus</option><option value="tax_paid">Imposto pago</option><option value="dependent">Dependente</option></select></label><label className="work-field"><span>Categoria / código</span><input value={itemCategory} onChange={e => setItemCategory(e.target.value)} /></label><label className="work-field"><span>Descrição</span><input value={itemDescription} onChange={e => setItemDescription(e.target.value)} /></label><label className="work-field"><span>Valor em R$</span><input type="number" min="0" step="0.01" value={itemAmount} onChange={e => setItemAmount(e.target.value)} /></label><label className="work-field"><span>IR retido em R$</span><input type="number" min="0" step="0.01" value={itemWithheld} onChange={e => setItemWithheld(e.target.value)} /></label><label className="expansion-check"><input type="checkbox" checked={itemTaxable} onChange={e => setItemTaxable(e.target.checked)}/> Tributável</label><label className="expansion-check"><input type="checkbox" checked={itemDeductible} onChange={e => setItemDeductible(e.target.checked)}/> Dedutível</label><button disabled={busy || !selectedCase} onClick={() => void addIrpfItem()}>Adicionar item</button><button disabled={busy || !selectedCase} onClick={() => void calculateIrpf()}>Calcular com regras ativas</button><button type="button" className="cancel-draft" disabled={busy} onClick={()=>{setItemType('income');setItemCategory('salary');setItemDescription('');setItemAmount('');setItemWithheld('0')}}>Cancelar edição</button></div>
        {caseDetail && <><div className="management-muted">Caso: {caseDetail.declarantName} · {caseDetail.taxYear} · ***{caseDetail.cpfLast4} · Status: {caseDetail.status}</div><Rows rows={caseDetail.items ?? []} empty="Nenhum item lançado."/><h3>Últimos cálculos</h3><Rows rows={caseDetail.calculations ?? []} empty="Ainda não calculado."/><h3>Documentos vinculados</h3><Rows rows={caseDetail.documents ?? []} empty="Nenhum documento vinculado."/><div className="management-form"><label className="work-field"><span>ID do documento no GED</span><input value={irpfDocumentId} onChange={e => setIrpfDocumentId(e.target.value)} /></label><label className="work-field"><span>Tipo do documento</span><input value={irpfDocumentType} onChange={e => setIrpfDocumentType(e.target.value)} /></label><button disabled={busy || !selectedCase || !irpfDocumentId} onClick={() => void linkIrpfDocument()}>Vincular documento</button><button type="button" className="cancel-draft" disabled={busy} onClick={()=>{setIrpfDocumentId('');setIrpfDocumentType('informe_rendimentos')}}>Cancelar edição</button></div><h3>Aprovação do cálculo</h3><div className="expansion-action-list">{(caseDetail.calculations ?? []).map((calc: Row) => <div key={calc.id}><span>{calc.id} · {calc.status} · imposto {money(calc.taxDueCents)} · restituição {money(calc.refundCents)}</span><button className="mini" disabled={busy || calc.status !== 'calculated' || !['calculated','in_review'].includes(caseDetail.status)} onClick={() => void approveIrpfCalculation(calc.id)}>Aprovar cálculo</button></div>)}</div><h3>Registro de transmissão externa</h3><p className="management-muted">A declaração deve ser transmitida no canal oficial. A ORBE apenas registra o protocolo e o recibo depois da transmissão.</p><div className="management-form"><label className="work-field"><span>Protocolo oficial</span><input value={filingProtocol} onChange={e => setFilingProtocol(e.target.value)} /></label><label className="work-field"><span>Data da entrega</span><input type="date" value={filingDate} onChange={e => setFilingDate(e.target.value)}/></label><label className="work-field"><span>ID do recibo no GED (opcional)</span><input value={filingReceiptDocumentId} onChange={e => setFilingReceiptDocumentId(e.target.value)} /></label><button disabled={busy || caseDetail.status !== 'approved' || !filingProtocol} onClick={() => void recordIrpfFiling()}>Registrar transmissão</button><button type="button" className="cancel-draft" disabled={busy} onClick={()=>{setFilingProtocol('');setFilingDate(new Date().toISOString().slice(0, 10));setFilingReceiptDocumentId('')}}>Cancelar edição</button></div></>}
      </section>
    </>}

    {tab === 'projects' && <>
      <section className="management-card"><h2>Novo projeto / serviço especializado</h2><div className="management-form"><label className="work-field"><span>Tipo de serviço</span><select value={serviceType} onChange={e => setServiceType(e.target.value)}><option value="tax_consulting">Consultoria tributária</option><option value="business_consulting">Consultoria empresarial</option><option value="audit">Auditoria</option><option value="expert_accounting">Perícia contábil</option><option value="specialized_project">Projeto especializado</option></select></label><label className="work-field"><span>Título do projeto</span><input value={engagementTitle} onChange={e => setEngagementTitle(e.target.value)} /></label><label className="work-field"><span>Cliente / organização</span><input value={engagementClient} onChange={e => setEngagementClient(e.target.value)} /></label><label className="work-field"><span>Prazo de entrega</span><input type="date" value={engagementDue} onChange={e => setEngagementDue(e.target.value)}/></label><label className="work-field"><span>Honorários / orçamento R$</span><input type="number" min="0" step="0.01" value={engagementFee} onChange={e => setEngagementFee(e.target.value)} /></label><button disabled={busy} onClick={() => void createEngagement()}>Criar projeto</button><button type="button" className="cancel-draft" disabled={busy} onClick={()=>{setServiceType('tax_consulting');setEngagementTitle('');setEngagementClient('');setEngagementDue('');setEngagementFee('')}}>Cancelar edição</button></div><Rows rows={engagements} empty="Nenhum projeto cadastrado."/></section>
      <section className="management-card"><h2>Produção do projeto</h2><div className="management-form"><label className="work-field"><span>Projeto</span><select value={selectedEngagement} onChange={e => setSelectedEngagement(e.target.value)}><option value="">Selecione um projeto</option>{engagements.map(x => <option key={x.id} value={x.id}>{x.engagementCode} · {x.title}</option>)}</select></label><label className="work-field"><span>Código do papel de trabalho</span><input value={workpaperCode} onChange={e => setWorkpaperCode(e.target.value)} /></label><label className="work-field"><span>Título do papel de trabalho</span><input value={workpaperTitle} onChange={e => setWorkpaperTitle(e.target.value)} /></label><button disabled={busy || !selectedEngagement} onClick={() => void createWorkpaper()}>Criar papel de trabalho</button><label className="work-field"><span>Código do achado</span><input value={findingCode} onChange={e => setFindingCode(e.target.value)} /></label><label className="work-field"><span>Título do achado</span><input value={findingTitle} onChange={e => setFindingTitle(e.target.value)} /></label><label className="work-field"><span>Gravidade</span><select value={findingSeverity} onChange={e => setFindingSeverity(e.target.value)}><option>low</option><option>medium</option><option>high</option><option>critical</option><option>observation</option></select></label><button disabled={busy || !selectedEngagement} onClick={() => void createFinding()}>Registrar achado</button><label className="work-field"><span>Código do entregável</span><input value={deliverableCode} onChange={e => setDeliverableCode(e.target.value)} /></label><label className="work-field"><span>Título do entregável</span><input value={deliverableTitle} onChange={e => setDeliverableTitle(e.target.value)} /></label><label className="work-field"><span>ID do documento no GED</span><input value={deliverableDocumentId} onChange={e => setDeliverableDocumentId(e.target.value)} /></label><button disabled={busy || !selectedEngagement} onClick={() => void createDeliverable()}>Criar entregável</button><button type="button" className="cancel-draft" disabled={busy} onClick={()=>{setWorkpaperCode('WP-001');setWorkpaperTitle('');setFindingCode('ACH-001');setFindingTitle('');setFindingSeverity('medium');setDeliverableCode('ENT-001');setDeliverableTitle('');setDeliverableDocumentId('')}}>Cancelar edição</button></div>
        {engagementDetail && <><div className="management-muted">{engagementDetail.engagementCode} · {engagementDetail.title} · {engagementDetail.status}</div><h3>Checklist do projeto</h3><div className="expansion-checklist">{(engagementDetail.checklist ?? []).map((item: Row) => <div key={item.id}><span>{item.title}</span><label className="work-field"><span>Situação</span><select value={item.status} onChange={e => void action(() => request(`/tenants/current/expansion/engagements/${selectedEngagement}/checklist/${item.id}`, { method: 'PATCH', body: { status: e.target.value }, tenant: true }), 'Checklist atualizado.')}><option value="pending">Pendente</option><option value="completed">Concluído</option><option value="not_applicable">Não aplicável</option></select></label></div>)}</div><h3>Papéis de trabalho</h3><Rows rows={engagementDetail.workpapers ?? []} empty="Nenhum papel de trabalho."/><h3>Achados</h3><Rows rows={engagementDetail.findings ?? []} empty="Nenhum achado."/><h3>Entregáveis</h3><Rows rows={engagementDetail.deliverables ?? []} empty="Nenhum entregável."/></>}
      </section>
    </>}

    {tab === 'rules' && <>
      <section className="management-card"><h2>Pacotes anuais de regras IRPF</h2><p className="management-muted">Nenhuma alíquota ou dedução legal é presumida pelo sistema. Cadastre regras com fontes oficiais, submeta à aprovação independente e ative a versão para o ano-calendário. Os valores são centavos inteiros.</p><div className="management-form"><label className="work-field"><span>Ano-calendário</span><input type="number" value={taxYear} onChange={e => setTaxYear(e.target.value)} /></label><label className="work-field"><span>Regras em JSON</span><textarea value={ruleJson} onChange={e => setRuleJson(e.target.value)} placeholder="Cole o JSON de regras validado pelo responsável técnico. Não use taxas fictícias."/></label><label className="work-field"><span>Referências normativas oficiais, com URL e data de conferência</span><textarea value={ruleSources} onChange={e => setRuleSources(e.target.value)} /></label><button disabled={busy || !ruleJson.trim()} onClick={() => void createRule()}>Criar versão em rascunho</button><button type="button" className="cancel-draft" disabled={busy} onClick={()=>{setRuleJson(irpfRulesExample);setRuleSources('[]')}}>Cancelar edição</button></div><Rows rows={rules} empty="Nenhuma versão de regras cadastrada."/><div className="expansion-action-list">{rules.map(r => <div key={r.id}><span>IRPF {r.taxYear} · v{r.versionNumber} · {r.status}</span><button className="mini" disabled={busy || !['draft', 'in_review'].includes(r.status)} onClick={() => void action(() => request(`/tenants/current/expansion/irpf/rule-versions/${r.id}/approve`, { method: 'POST', tenant: true }), 'Versão aprovada por revisor independente.')}>Aprovar</button><button className="mini" disabled={busy || r.status !== 'approved'} onClick={() => void action(() => request(`/tenants/current/expansion/irpf/rule-versions/${r.id}/activate`, { method: 'POST', tenant: true }), 'Versão ativada por usuário distinto do autor e aprovador.')}>Ativar</button></div>)}</div></section>
    </>}

    <footer>ORBE ERP · G. Expansão de Serviços · 0.8.0 · Cálculos determinísticos, regras versionadas e aprovação humana.</footer>
  </main>;
}

function kpi(label: string, value: unknown) { return <div key={label}><small>{label}</small><strong>{value == null ? '—' : String(value)}</strong></div>; }
function money(cents: unknown) { if (cents == null) return '—'; const value = Number(cents) / 100; return value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }); }
function moneyCents(value: string) { const raw = String(value ?? '').trim().replace(',', '.'); const match = raw.match(/^(\d+)(?:\.(\d{1,2}))?$/); if (!match) return '0'; return (BigInt(match[1] ?? '0') * 100n + BigInt((match[2] ?? '').padEnd(2, '0') || '0')).toString(); }
function Feature({ title, text }: { title: string; text: string }) { return <article><strong>{title}</strong><p>{text}</p></article>; }
function Rows({ rows, empty }: { rows: Row[]; empty: string }) {
  if (!rows?.length) return <p className="management-muted">{empty}</p>;
  const columns = Object.keys(rows[0] ?? {}).filter(x => !['cpfCiphertext', 'cpfBlindIndex'].includes(x)).slice(0, 9);
  return <div className="management-table"><table><thead><tr>{columns.map(c => <th key={c}>{c}</th>)}</tr></thead><tbody>{rows.map((row, i) => <tr key={String(row.id ?? i)}>{columns.map(c => <td key={c}>{typeof row[c] === 'object' && row[c] !== null ? JSON.stringify(row[c]) : String(row[c] ?? '—')}</td>)}</tr>)}</tbody></table></div>;
}
