'use client';
import { Records } from '@/components/record-list';
import { PageHeading, ModuleTabs, useView } from '@/components/workspace';
import { modules } from '@/lib/navigation';


import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { useAuth } from '../../components/auth-provider';
import { apiRequest } from '../../lib/api';

type Row = Record<string, any>;
type Membership = { tenantId: string; legalName: string };
type Establishment = { id: string; legalName: string; cnpj: string; status: string };



const irpfRulesExample = '';

export default function ExpansionPage() {
  const auth = useAuth();
  const [members, setMembers] = useState<Membership[]>([]);
  const [tenant, setTenant] = useState('');
  const [portfolio, setPortfolio] = useState<{tenant:string; rows:Establishment[]}>();
  const [choice, setChoice] = useState<string>();
  const [error, setError] = useState('');
  useEffect(() => {
    if (!auth.authenticated) return;
    let active = true;
    void (async () => {
      const token = await auth.getAccessToken();
      const me = await apiRequest<{ memberships: Membership[] }>('/me', token);
      if (!active) return;
      setMembers(me.memberships);
      if (!me.memberships.length) setError('Nenhum escritório disponível.');
      setTenant(current => current || me.memberships[0]?.tenantId || '');
    })().catch(e => { if (active) setError(e instanceof Error ? e.message : 'Falha ao identificar o escritório.'); });
    return () => { active = false; };
  }, [auth.authenticated, auth.getAccessToken]);

  useEffect(() => {
    if (!auth.authenticated || !tenant) return;
    let active = true;
    setError('');
    void (async () => {
      const token = await auth.getAccessToken();
      const rows = await apiRequest<Establishment[]>('/tenants/current/establishments',token,{tenantId:tenant});
      if (active) setPortfolio({tenant,rows});
    })().catch(e => { if (active) setError(e instanceof Error ? e.message : 'Falha ao carregar empresas.'); });
    return () => { active = false; };
  }, [auth.authenticated,auth.getAccessToken,tenant]);

  if (!auth.authenticated) return <main className="management-shell"><h1>{modules.expansion.title}</h1><p>Entre para acessar o Financeiro de clientes e os serviços especializados.</p><button onClick={() => void auth.login()}>Entrar</button></main>;
  const establishments = portfolio?.tenant === tenant ? portfolio.rows : undefined;
  const selectedEstablishment = choice ?? establishments?.[0]?.id ?? '';
  return <main className="management-shell expansion-shell">
    <PageHeading id="expansion"/>
    <div className="management-toolbar">
      <label>Escritório<select value={tenant} onChange={e => {
        setChoice(undefined);
        setPortfolio(undefined);
        setTenant(e.target.value);
      }}>{members.map(m => <option key={m.tenantId} value={m.tenantId}>{m.legalName}</option>)}</select></label>
      <label>Empresa da carteira<select disabled={!establishments} value={selectedEstablishment} onChange={e => setChoice(e.target.value)}>
        <option value="">Todas / não vinculada</option>
        {establishments?.map(e => <option key={e.id} value={e.id}>{e.legalName} · {e.cnpj}</option>)}
      </select></label>
      <span>Empresas ({establishments?.length ?? 0}) · Escritórios ({members.length})</span>
    </div>
    <small>Salve o formulário antes de trocar de escritório ou empresa. A troca limpa os campos em edição.</small>
    {error && <div className="management-alert error">{error}</div>}
    {establishments && <ExpansionWorkspace key={tenant+'|'+selectedEstablishment} tenant={tenant} selectedEstablishment={selectedEstablishment}/>}
  </main>;
}

function ExpansionWorkspace({tenant,selectedEstablishment}:{tenant:string;selectedEstablishment:string}) {
  const auth = useAuth();
  const [revision, reload] = useState(0);
  const [tab, setTab] = useView('expansion');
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

  useEffect(() => {
    let active = true;
    setError('');
    const base = '/tenants/current/expansion';
    const scoped = (path:string) => base+path+(selectedEstablishment
      ? (path.includes('?')?'&':'?')+'establishmentId='+encodeURIComponent(selectedEstablishment) : '');
    const bpo = (path:string) => scoped('/bpo/'+path);
    async function loadTab() {
      if (tab === 'overview') {
        const [dash, recent] = await Promise.all([
          request<Row>(scoped('/dashboard')), request<Row[]>(scoped('/engagements?limit=8'))
        ]);
        if (!active) return;
        setDashboard(dash);
        setBpoDashboard(dash.bpo ? {openPayables:dash.bpo.open_payables,receivableBalanceCents:dash.bpo.receivable_balance_cents,
          unmatchedTransactions:dash.bpo.unmatched_bank_transactions} : null);
        setEngagements(recent);
      } else if (tab === 'bpo') {
        const [balances, p, r, accounts, tx, batches, forecasts] = await Promise.all([
          request<Row>(bpo('dashboard')), request<Row[]>(bpo('payables')), request<Row[]>(bpo('receivables')),
          request<Row[]>(bpo('bank-accounts')), request<Row[]>(bpo('bank-transactions?limit=100')),
          request<Row[]>(bpo('payment-batches')), request<Row[]>(bpo('cash-forecasts'))
        ]);
        if (!active) return;
        setBpoDashboard(balances);
        setPayables(p); setReceivables(r); setBankAccounts(accounts);
        setTransactions(tx); setBatches(batches); setForecasts(forecasts);
        setSelectedBatchId(id => id || batches[0]?.id || '');
        setSelectedPayable(id => id || p[0]?.id || '');
        setSelectedReceivable(id => id || r.find(x => ['open','partially_received','overdue'].includes(x.status))?.id || '');
        setOfxAccount(id => id || accounts[0]?.id || '');
      } else if (tab === 'projects') {
        const rows = await request<Row[]>(scoped('/engagements?limit=100'));
        if (!active) return;
        setEngagements(rows);
        setSelectedEngagement(id => id || rows[0]?.id || '');
      } else if (tab === 'irpf') {
        const cases = await request<Row[]>(scoped('/irpf/cases?limit=100'));
        if (!active) return;
        setIrpfCases(cases);
        setSelectedCase(id => id || cases[0]?.id || '');
      } else if (tab === 'rules') {
        const versions = await request<Row[]>(base+'/irpf/rule-versions');
        if (active) setRules(versions);
      }
    }
    void loadTab().catch(e => { if (active) setError(e instanceof Error ? e.message : 'Falha ao carregar os serviços.'); });
    return () => { active = false; };
  }, [tab, selectedEstablishment, request, revision]);

  useEffect(() => {
    const detail = tab === 'bpo' ? {id:selectedBatchId, path:'bpo/payment-batches', show:setBatchDetail}
      : tab === 'irpf' ? {id:selectedCase, path:'irpf/cases', show:setCaseDetail}
      : tab === 'projects' ? {id:selectedEngagement, path:'engagements', show:setEngagementDetail} : undefined;
    if (!detail) return;
    detail.show(null);
    if (!detail.id) return;
    let active = true;
    void request<Row>('/tenants/current/expansion/'+detail.path+'/'+encodeURIComponent(detail.id) +
      (selectedEstablishment ? '?establishmentId='+encodeURIComponent(selectedEstablishment) : ''))
      .then(row => { if (active) detail.show(row); })
      .catch(e => { if (active) setError(e instanceof Error ? e.message : 'Falha ao abrir os detalhes.'); });
    return () => { active = false; };
  }, [selectedBatchId, selectedCase, selectedEngagement, tab, request, revision, selectedEstablishment]);

  async function action(fn: () => Promise<unknown>, success = 'Operação concluída.') {
    setBusy(true); setError(''); setMessage('');
    try { await fn(); setMessage(success); reload(n => n + 1); }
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
  async function approveBatch(id: string) {
    await action(() => request(`/tenants/current/expansion/bpo/payment-batches/${id}/approve`, { method: 'POST' }), 'Lote aprovado por usuário distinto.');
  }
  async function recordBatchExecution() {
    if (!batchDetail?.items?.length) return;
    await action(() => request(`/tenants/current/expansion/bpo/payment-batches/${selectedBatchId}/execution`, { method: 'POST', body: { executionReference, executedAt: executionDate, proofDocumentId: executionProofDocumentId, payments: batchDetail.items.map((item: Row) => ({ payableId: item.payableId, amountCents: item.amountCents })) }, tenant: true }), 'Execução externa registrada e contas baixadas com comprovante.');
    setExecutionReference(''); setExecutionProofDocumentId('');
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
    await action(() => request(`/tenants/current/expansion/engagements/${selectedEngagement}/deliverables`, { method: 'POST', body: { code: deliverableCode, type: engagementDetail?.serviceType === 'audit' ? 'audit_report' : engagementDetail?.serviceType === 'expert_accounting' ? 'expert_report' : 'report', title: deliverableTitle, documentId: deliverableDocumentId || undefined }, tenant: true }), 'Entregável criado. Para revisão, vincule um arquivo da área Documentos.');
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
  }



  return <>
    <ModuleTabs id="expansion" active={tab} select={setTab} disabled={busy}/>
    {error && <div className="management-alert error">{error}</div>}{message && <div className="management-alert success">{message}</div>}

    {tab === 'overview' && <>
      <section className="management-kpis">{kpi('Projetos abertos', dashboard?.engagements?.open)}{kpi('Projetos em revisão', dashboard?.engagements?.in_review)}{kpi('Casos IRPF abertos', dashboard?.irpf?.open)}{kpi('Contas a pagar', bpoDashboard?.openPayables)}{kpi('Saldo a receber', money(bpoDashboard?.receivableBalanceCents))}{kpi('Movimentações sem conciliação', bpoDashboard?.unmatchedTransactions)}</section>
      <section className="management-card"><h2>Serviços disponíveis</h2><div className="expansion-feature-grid"><Feature title="Financeiro de clientes" text="Contas a pagar e receber, extratos OFX/CSV, conciliação, lotes de pagamento e projeção de caixa."/><Feature title="IRPF" text="Dossiê do declarante, documentos, itens fiscais, regras anuais versionadas, cálculo e aprovação."/><Feature title="Consultoria" text="Escopo, diagnóstico, papéis de trabalho, achados, recomendações e entregáveis."/><Feature title="Auditoria" text="Planejamento, procedimentos, amostras, exceções, evidências e revisão independente."/><Feature title="Perícia contábil" text="Processo, partes, quesitos, respostas, prazos, honorários e relatório técnico."/><Feature title="Projetos especiais" text="Orçamento, horas, responsáveis, checklists, custos e entregáveis controlados."/></div></section>
      <section className="management-card"><h2>Projetos recentes</h2><Rows name="projetos recentes" rows={engagements.slice(0, 8)} empty="Nenhum projeto especializado cadastrado."/></section>
    </>}

    {tab === 'bpo' && <>
      <section className="management-kpis">{kpi('Contas a pagar em aberto', bpoDashboard?.openPayables)}{kpi('Saldo a pagar', money(bpoDashboard?.payableBalanceCents))}{kpi('Contas a receber em aberto', bpoDashboard?.openReceivables)}{kpi('Saldo a receber', money(bpoDashboard?.receivableBalanceCents))}</section>
      <section className="management-card"><h2>Contas a pagar</h2><Rows name="contas a pagar" rows={payables} empty="Nenhuma conta a pagar." actions={p => <>
        {p.status === 'pending_approval' && <button type="button" disabled={busy} onClick={() => void approvePayable(p.id)}>Aprovar</button>}
        {payable.includes(p.status) && <button type="button" disabled={busy} onClick={() => { setSelectedPayable(p.id); reveal('pay-form'); }}>Registrar pagamento</button>}
        {p.status === 'approved' && <button type="button" disabled={busy} onClick={() => { setBatchIds(ids => ids.includes(p.id) ? ids : [ids.trim(), p.id].filter(Boolean).join(', ')); reveal('batch-form'); }}>Incluir no lote</button>}</>}/><details className="form-card" id="pay-form"><summary>Registrar pagamento</summary><div className="management-form expansion-spaced"><label className="work-field"><span>Conta a pagar</span><select value={selectedPayable} onChange={e => setSelectedPayable(e.target.value)}><option value="">Conta a pagar</option>{payables.filter(p => payable.includes(p.status)).map(p => <option key={p.id} value={p.id}>{p.payeeName} · {money(p.remainingCents)}</option>)}</select></label><label className="work-field"><span>Valor pago em R$</span><input type="number" min="0.01" step="0.01" value={paymentAmount} onChange={e => setPaymentAmount(e.target.value)} /></label><label className="work-field"><span>Referência bancária</span><input value={paymentReference} onChange={e => setPaymentReference(e.target.value)} /></label><label className="work-field"><span>ID do comprovante</span><input value={paymentProof} onChange={e => setPaymentProof(e.target.value)} /></label><div className="work-actions"><button disabled={busy || !selectedPayable} onClick={() => void recordPayment()}>Registrar pagamento</button><button type="button" className="cancel-draft" disabled={busy} onClick={()=>{setPaymentAmount('');setPaymentReference('');setPaymentProof('')}}>Cancelar edição</button></div></div></details><h2>Contas a receber</h2><Rows name="contas a receber" rows={receivables} empty="Nenhuma conta a receber." actions={r => ['open','partially_received','overdue'].includes(r.status) &&
        <button type="button" disabled={busy} onClick={() => { setSelectedReceivable(r.id); reveal('receipt-form'); }}>Registrar recebimento</button>}/><details className="form-card" id="receipt-form"><summary>Registrar recebimento</summary><div className="management-form expansion-spaced"><label className="work-field"><span>Conta a receber</span><select value={selectedReceivable} onChange={e => setSelectedReceivable(e.target.value)}><option value="">Conta a receber</option>{receivables.filter(r => ['open','partially_received','overdue'].includes(r.status)).map(r => <option key={r.id} value={r.id}>{r.payerName} · {money(r.remainingCents)}</option>)}</select></label><label className="work-field"><span>Valor recebido em R$</span><input type="number" min="0.01" step="0.01" value={receiptAmount} onChange={e => setReceiptAmount(e.target.value)} /></label><label className="work-field"><span>Referência do recebimento</span><input value={receiptReference} onChange={e => setReceiptReference(e.target.value)} /></label><label className="work-field"><span>ID do comprovante</span><input value={receiptProof} onChange={e => setReceiptProof(e.target.value)} /></label><div className="work-actions"><button disabled={busy || !selectedReceivable} onClick={() => void recordReceipt()}>Registrar recebimento</button><button type="button" className="cancel-draft" disabled={busy} onClick={()=>{setReceiptAmount('');setReceiptReference('');setReceiptProof('')}}>Cancelar edição</button></div></div></details><h2>Movimentações bancárias</h2><Rows name="movimentações bancárias" rows={transactions} empty="Nenhuma movimentação importada."/></section>
      <details className="management-card form-card"><summary>Registrar conta a pagar</summary><div className="management-form"><label className="work-field"><span>Fornecedor / favorecido</span><input value={payeeName} onChange={e => setPayeeName(e.target.value)} /></label><label className="work-field"><span>Descrição do compromisso</span><input value={payableDescription} onChange={e => setPayableDescription(e.target.value)} /></label><label className="work-field"><span>Categoria</span><input value={payableCategory} onChange={e => setPayableCategory(e.target.value)} /></label><label className="work-field"><span>Vencimento</span><input type="date" value={payableDue} onChange={e => setPayableDue(e.target.value)}/></label><label className="work-field"><span>Valor em R$</span><input type="number" min="0.01" step="0.01" value={payableAmount} onChange={e => setPayableAmount(e.target.value)} /></label><div className="work-actions"><button disabled={busy || !selectedEstablishment} onClick={() => void createPayable()}>Cadastrar e enviar para aprovação</button><button type="button" className="cancel-draft" disabled={busy} onClick={()=>{setPayeeName('');setPayableDescription('');setPayableCategory('operational');setPayableDue('');setPayableAmount('')}}>Cancelar edição</button></div></div></details>
      <details className="management-card form-card"><summary>Registrar conta a receber</summary><div className="management-form"><label className="work-field"><span>Cliente / pagador</span><input value={payerName} onChange={e => setPayerName(e.target.value)} /></label><label className="work-field"><span>Descrição / receita</span><input value={receivableDescription} onChange={e => setReceivableDescription(e.target.value)} /></label><label className="work-field"><span>Vencimento</span><input type="date" value={receivableDue} onChange={e => setReceivableDue(e.target.value)}/></label><label className="work-field"><span>Valor em R$</span><input type="number" min="0.01" step="0.01" value={receivableAmount} onChange={e => setReceivableAmount(e.target.value)} /></label><div className="work-actions"><button disabled={busy || !selectedEstablishment} onClick={() => void createReceivable()}>Cadastrar recebível</button><button type="button" className="cancel-draft" disabled={busy} onClick={()=>{setPayerName('');setReceivableDescription('');setReceivableDue('');setReceivableAmount('')}}>Cancelar edição</button></div></div></details>
      <section className="management-card"><h2>Contas bancárias e importação OFX</h2><p className="management-muted">O sistema guarda apenas identificadores mascarados. Credenciais bancárias não devem ser inseridas neste formulário.</p><div className="management-form"><label className="work-field"><span>Nome da conta</span><input value={accountName} onChange={e => setAccountName(e.target.value)} /></label><label className="work-field"><span>Banco</span><input value={bankName} onChange={e => setBankName(e.target.value)} /></label><label className="work-field"><span>Código do banco (opcional)</span><input value={bankCode} onChange={e => setBankCode(e.target.value)} /></label><label className="work-field"><span>Conta mascarada, ex.: ****1234</span><input value={accountMasked} onChange={e => setAccountMasked(e.target.value)} /></label><div className="work-actions"><button disabled={busy || !selectedEstablishment} onClick={() => void createBankAccount()}>Cadastrar conta</button><button type="button" className="cancel-draft" disabled={busy} onClick={()=>{setAccountName('');setBankName('');setBankCode('');setAccountMasked('****1234')}}>Cancelar edição</button></div></div><div className="management-form expansion-spaced"><label className="work-field"><span>Conta bancária</span><select value={ofxAccount} onChange={e => setOfxAccount(e.target.value)}>{bankAccounts.map(a => <option key={a.id} value={a.id}>{a.bankName} · {a.accountName}</option>)}</select></label><label className="work-field"><span>Extrato OFX ou CSV</span><textarea value={ofxContent} onChange={e => setOfxContent(e.target.value)} placeholder="Cole o conteúdo do arquivo OFX ou CSV aqui"/></label><div className="work-actions"><button disabled={busy || !ofxAccount || !ofxContent.trim()} onClick={() => void importOfx()}>Importar OFX</button><button disabled={busy || !ofxAccount || !ofxContent.trim()} onClick={() => void importCsv()}>Importar CSV</button><button disabled={busy || !ofxAccount} onClick={() => void action(() => request('/tenants/current/expansion/bpo/reconciliations/run', { method: 'POST', body: { accountId: ofxAccount, establishmentId: selectedEstablishment || undefined }, tenant: true }), 'Conciliação automática executada; somente correspondências únicas e exatas foram baixadas.')}>Executar conciliação</button><button type="button" className="cancel-draft" disabled={busy} onClick={()=>{setOfxContent('')}}>Cancelar edição</button></div></div><Rows name="contas bancárias" rows={bankAccounts} empty="Nenhuma conta bancária cadastrada."/></section>
      <section className="management-card"><h2>Projeção de caixa</h2><details className="form-card"><summary>Calcular nova projeção</summary><div className="management-form"><label className="work-field"><span>Saldo inicial em R$</span><input type="number" step="0.01" value={forecastOpening} onChange={e => setForecastOpening(e.target.value)} /></label><label className="work-field"><span>Dias projetados</span><input type="number" min="1" max="365" value={forecastDays} onChange={e => setForecastDays(e.target.value)} /></label><div className="work-actions"><button disabled={busy || !selectedEstablishment} onClick={() => void createForecast()}>Calcular projeção</button><button type="button" className="cancel-draft" disabled={busy} onClick={()=>{setForecastOpening('');setForecastDays('30')}}>Cancelar edição</button></div></div></details><Rows name="projeções de caixa" rows={forecasts.slice(0, 5)} empty="Nenhuma projeção calculada."/></section>
      <section className="management-card"><h2>Lote de pagamento</h2><p className="management-muted">Informe os IDs das contas aprovadas, separados por vírgula. A aprovação exige outra pessoa. O arquivo gerado é uma instrução genérica, não um CNAB nem uma ordem bancária.</p><details className="form-card" id="batch-form"><summary>Criar lote</summary><div className="management-form"><label className="work-field"><span>IDs de contas a pagar aprovadas</span><textarea value={batchIds} onChange={e => setBatchIds(e.target.value)} /></label><div className="work-actions"><button disabled={busy || !selectedEstablishment} onClick={() => void createBatch()}>Criar lote</button><button type="button" className="cancel-draft" disabled={busy} onClick={()=>{setBatchIds('')}}>Cancelar edição</button></div></div></details><Rows name="lotes" rows={batches} empty="Nenhum lote criado." actions={b => <>
        {b.status === 'pending_approval' && <button type="button" disabled={busy} onClick={() => void approveBatch(b.id)}>Aprovar</button>}
        {['approved', 'exported'].includes(b.status) && <button type="button" disabled={busy} onClick={() => void downloadBatch(b.id)}>Exportar CSV</button>}
        <button type="button" onClick={() => { setSelectedBatchId(b.id); reveal('batch-detail'); }}>Itens e execução</button></>}/>{batchDetail && <><h3 id="batch-detail">Itens do lote {batchDetail.batchCode}</h3><Rows name="itens do lote" rows={batchDetail.items ?? []} empty="Lote sem itens."/><div className="management-form"><label className="work-field"><span>Referência da operação no banco</span><input value={executionReference} onChange={e => setExecutionReference(e.target.value)} /></label><label className="work-field"><span>Data da execução</span><input type="date" value={executionDate} onChange={e => setExecutionDate(e.target.value)}/></label><label className="work-field"><span>ID do comprovante</span><input value={executionProofDocumentId} onChange={e => setExecutionProofDocumentId(e.target.value)} /></label><div className="work-actions"><button disabled={busy || batchDetail.status !== 'exported' || !executionReference || !executionProofDocumentId} onClick={() => void recordBatchExecution()}>Registrar execução bancária externa</button><button type="button" className="cancel-draft" disabled={busy} onClick={()=>{setExecutionReference('');setExecutionDate(new Date().toISOString().slice(0, 10));setExecutionProofDocumentId('')}}>Cancelar edição</button></div></div></>}</section>
    </>}

    {tab === 'irpf' && <>
      <section className="management-card"><details className="form-card"><summary>Abrir caso IRPF</summary><div className="management-form"><label className="work-field"><span>Nome do declarante</span><input value={declarantName} onChange={e => setDeclarantName(e.target.value)} /></label><label className="work-field"><span>CPF (criptografado no banco)</span><input value={cpf} onChange={e => setCpf(e.target.value)} /></label><label className="work-field"><span>Ano-calendário</span><input type="number" value={taxYear} onChange={e => setTaxYear(e.target.value)} /></label><div className="work-actions"><button disabled={busy} onClick={() => void createIrpfCase()}>Criar dossiê IRPF</button><button type="button" className="cancel-draft" disabled={busy} onClick={()=>{setDeclarantName('');setCpf('')}}>Cancelar edição</button></div></div></details><p className="management-muted">O CPF não aparece nas consultas. O banco guarda ciphertext AES-256-GCM, índice cego HMAC e os quatro últimos dígitos.</p><Rows name="casos de IRPF" rows={irpfCases} empty="Nenhum caso IRPF cadastrado." actions={c => <button type="button" onClick={() => { setSelectedCase(c.id); reveal('case-detail'); }}>Abrir dossiê</button>}/></section>
      <section className="management-card"><h2 id="case-detail">Movimentações do dossiê</h2><div className="management-form"><label className="work-field"><span>Declaração</span><select value={selectedCase} onChange={e => setSelectedCase(e.target.value)}><option value="">Selecione um caso</option>{irpfCases.map(c => <option key={c.id} value={c.id}>{c.declarantName} · {c.taxYear} · ***{c.cpfLast4}</option>)}</select></label><label className="work-field"><span>Tipo de item</span><select value={itemType} onChange={e => {setItemType(e.target.value);setItemTaxable(e.target.value === 'income');setItemDeductible(e.target.value === 'deduction');}}><option value="income">Rendimento</option><option value="deduction">Dedução</option><option value="asset">Bem e direito</option><option value="debt">Dívida e ônus</option><option value="tax_paid">Imposto pago</option><option value="dependent">Dependente</option></select></label><label className="work-field"><span>Categoria / código</span><input value={itemCategory} onChange={e => setItemCategory(e.target.value)} /></label><label className="work-field"><span>Descrição</span><input value={itemDescription} onChange={e => setItemDescription(e.target.value)} /></label><label className="work-field"><span>Valor em R$</span><input type="number" min="0" step="0.01" value={itemAmount} onChange={e => setItemAmount(e.target.value)} /></label><label className="work-field"><span>IR retido em R$</span><input type="number" min="0" step="0.01" value={itemWithheld} onChange={e => setItemWithheld(e.target.value)} /></label><label className="expansion-check"><input type="checkbox" checked={itemTaxable} onChange={e => setItemTaxable(e.target.checked)}/> Tributável</label><label className="expansion-check"><input type="checkbox" checked={itemDeductible} onChange={e => setItemDeductible(e.target.checked)}/> Dedutível</label><div className="work-actions"><button disabled={busy || !selectedCase} onClick={() => void addIrpfItem()}>Adicionar item</button><button disabled={busy || !selectedCase} onClick={() => void calculateIrpf()}>Calcular com regras ativas</button><button type="button" className="cancel-draft" disabled={busy} onClick={()=>{setItemType('income');setItemCategory('salary');setItemDescription('');setItemAmount('');setItemWithheld('0')}}>Cancelar edição</button></div></div>
        {caseDetail && <><div className="management-muted">Caso: {caseDetail.declarantName} · {caseDetail.taxYear} · ***{caseDetail.cpfLast4} · Status: {caseDetail.status}</div><Rows name="itens do caso" rows={caseDetail.items ?? []} empty="Nenhum item lançado."/><h3>Últimos cálculos</h3><Rows name="últimos cálculos" rows={caseDetail.calculations ?? []} empty="Ainda não calculado." actions={calc => calc.status === 'calculated' && ['calculated','in_review'].includes(caseDetail.status) &&
          <button type="button" disabled={busy} onClick={() => void approveIrpfCalculation(calc.id)}>Aprovar cálculo</button>}/><h3>Documentos vinculados</h3><Rows name="documentos vinculados" rows={caseDetail.documents ?? []} empty="Nenhum documento vinculado."/><div className="management-form"><label className="work-field"><span>ID do documento</span><input value={irpfDocumentId} onChange={e => setIrpfDocumentId(e.target.value)} /></label><label className="work-field"><span>Tipo do documento</span><input value={irpfDocumentType} onChange={e => setIrpfDocumentType(e.target.value)} /></label><div className="work-actions"><button disabled={busy || !selectedCase || !irpfDocumentId} onClick={() => void linkIrpfDocument()}>Vincular documento</button><button type="button" className="cancel-draft" disabled={busy} onClick={()=>{setIrpfDocumentId('');setIrpfDocumentType('informe_rendimentos')}}>Cancelar edição</button></div></div><h3>Registro de transmissão externa</h3><p className="management-muted">A declaração deve ser transmitida no canal oficial. A ORBE apenas registra o protocolo e o recibo depois da transmissão.</p><div className="management-form"><label className="work-field"><span>Protocolo oficial</span><input value={filingProtocol} onChange={e => setFilingProtocol(e.target.value)} /></label><label className="work-field"><span>Data da entrega</span><input type="date" value={filingDate} onChange={e => setFilingDate(e.target.value)}/></label><label className="work-field"><span>ID do recibo (opcional)</span><input value={filingReceiptDocumentId} onChange={e => setFilingReceiptDocumentId(e.target.value)} /></label><div className="work-actions"><button disabled={busy || caseDetail.status !== 'approved' || !filingProtocol} onClick={() => void recordIrpfFiling()}>Registrar transmissão</button><button type="button" className="cancel-draft" disabled={busy} onClick={()=>{setFilingProtocol('');setFilingDate(new Date().toISOString().slice(0, 10));setFilingReceiptDocumentId('')}}>Cancelar edição</button></div></div></>}
      </section>
    </>}

    {tab === 'projects' && <>
      <section className="management-card"><details className="form-card"><summary>Novo projeto ou serviço especializado</summary><div className="management-form"><label className="work-field"><span>Tipo de serviço</span><select value={serviceType} onChange={e => setServiceType(e.target.value)}><option value="tax_consulting">Consultoria tributária</option><option value="business_consulting">Consultoria empresarial</option><option value="audit">Auditoria</option><option value="expert_accounting">Perícia contábil</option><option value="specialized_project">Projeto especializado</option></select></label><label className="work-field"><span>Título do projeto</span><input value={engagementTitle} onChange={e => setEngagementTitle(e.target.value)} /></label><label className="work-field"><span>Cliente / organização</span><input value={engagementClient} onChange={e => setEngagementClient(e.target.value)} /></label><label className="work-field"><span>Prazo de entrega</span><input type="date" value={engagementDue} onChange={e => setEngagementDue(e.target.value)}/></label><label className="work-field"><span>Honorários / orçamento R$</span><input type="number" min="0" step="0.01" value={engagementFee} onChange={e => setEngagementFee(e.target.value)} /></label><div className="work-actions"><button disabled={busy} onClick={() => void createEngagement()}>Criar projeto</button><button type="button" className="cancel-draft" disabled={busy} onClick={()=>{setServiceType('tax_consulting');setEngagementTitle('');setEngagementClient('');setEngagementDue('');setEngagementFee('')}}>Cancelar edição</button></div></div></details><Rows name="projetos" rows={engagements} empty="Nenhum projeto cadastrado." actions={x => <button type="button" onClick={() => { setSelectedEngagement(x.id); reveal('project-detail'); }}>Abrir produção</button>}/></section>
      <section className="management-card"><h2 id="project-detail">Produção do projeto</h2><div className="management-form"><label className="work-field"><span>Projeto</span><select value={selectedEngagement} onChange={e => setSelectedEngagement(e.target.value)}><option value="">Selecione um projeto</option>{engagements.map(x => <option key={x.id} value={x.id}>{x.engagementCode} · {x.title}</option>)}</select></label><label className="work-field"><span>Código do papel de trabalho</span><input value={workpaperCode} onChange={e => setWorkpaperCode(e.target.value)} /></label><label className="work-field"><span>Título do papel de trabalho</span><input value={workpaperTitle} onChange={e => setWorkpaperTitle(e.target.value)} /></label><div className="work-actions"><button disabled={busy || !selectedEngagement} onClick={() => void createWorkpaper()}>Criar papel de trabalho</button></div><label className="work-field"><span>Código do achado</span><input value={findingCode} onChange={e => setFindingCode(e.target.value)} /></label><label className="work-field"><span>Título do achado</span><input value={findingTitle} onChange={e => setFindingTitle(e.target.value)} /></label><label className="work-field"><span>Gravidade</span><select value={findingSeverity} onChange={e => setFindingSeverity(e.target.value)}><option value="low">Baixa</option><option value="medium">Média</option><option value="high">Alta</option><option value="critical">Crítica</option><option value="observation">Observação</option></select></label><div className="work-actions"><button disabled={busy || !selectedEngagement} onClick={() => void createFinding()}>Registrar achado</button></div><label className="work-field"><span>Código do entregável</span><input value={deliverableCode} onChange={e => setDeliverableCode(e.target.value)} /></label><label className="work-field"><span>Título do entregável</span><input value={deliverableTitle} onChange={e => setDeliverableTitle(e.target.value)} /></label><label className="work-field"><span>ID do documento</span><input value={deliverableDocumentId} onChange={e => setDeliverableDocumentId(e.target.value)} /></label><div className="work-actions"><button disabled={busy || !selectedEngagement} onClick={() => void createDeliverable()}>Criar entregável</button><button type="button" className="cancel-draft" disabled={busy} onClick={()=>{setWorkpaperCode('WP-001');setWorkpaperTitle('');setFindingCode('ACH-001');setFindingTitle('');setFindingSeverity('medium');setDeliverableCode('ENT-001');setDeliverableTitle('');setDeliverableDocumentId('')}}>Cancelar edição</button></div></div>
        {engagementDetail && <><div className="management-muted">{engagementDetail.engagementCode} · {engagementDetail.title} · {engagementDetail.status}</div><h3>Checklist do projeto</h3><div className="expansion-checklist">{(engagementDetail.checklist ?? []).map((item: Row) => <div key={item.id}><span>{item.title}</span><label className="work-field"><span>Situação</span><select value={item.status} onChange={e => void action(() => request(`/tenants/current/expansion/engagements/${selectedEngagement}/checklist/${item.id}`, { method: 'PATCH', body: { status: e.target.value }, tenant: true }), 'Checklist atualizado.')}><option value="pending">Pendente</option><option value="completed">Concluído</option><option value="not_applicable">Não aplicável</option></select></label></div>)}</div><h3>Papéis de trabalho</h3><Rows name="papéis de trabalho" rows={engagementDetail.workpapers ?? []} empty="Nenhum papel de trabalho."/><h3>Achados</h3><Rows name="achados" rows={engagementDetail.findings ?? []} empty="Nenhum achado."/><h3>Entregáveis</h3><Rows name="entregáveis" rows={engagementDetail.deliverables ?? []} empty="Nenhum entregável."/></>}
      </section>
    </>}

    {tab === 'rules' && <>
      <section className="management-card"><h2>Pacotes anuais de regras IRPF</h2><p className="management-muted">Nenhuma alíquota ou dedução legal é presumida pelo sistema. Cadastre regras com fontes oficiais, submeta à aprovação independente e ative a versão para o ano-calendário. Os valores são centavos inteiros.</p><details className="form-card"><summary>Cadastrar versão de regras</summary><div className="management-form"><label className="work-field"><span>Ano-calendário</span><input type="number" value={taxYear} onChange={e => setTaxYear(e.target.value)} /></label><label className="work-field"><span>Regras em JSON</span><textarea value={ruleJson} onChange={e => setRuleJson(e.target.value)} placeholder="Cole o JSON de regras validado pelo responsável técnico. Não use taxas fictícias."/></label><label className="work-field"><span>Referências normativas oficiais, com URL e data de conferência</span><textarea value={ruleSources} onChange={e => setRuleSources(e.target.value)} /></label><div className="work-actions"><button disabled={busy || !ruleJson.trim()} onClick={() => void createRule()}>Criar versão em rascunho</button><button type="button" className="cancel-draft" disabled={busy} onClick={()=>{setRuleJson(irpfRulesExample);setRuleSources('[]')}}>Cancelar edição</button></div></div></details><Rows name="regras anuais" rows={rules} empty="Nenhuma versão de regras cadastrada." actions={r => <>
        {['draft', 'in_review'].includes(r.status) && <button type="button" disabled={busy} onClick={() => void action(() => request(`/tenants/current/expansion/irpf/rule-versions/${r.id}/approve`, { method: 'POST', tenant: true }), 'Versão aprovada por revisor independente.')}>Aprovar</button>}
        {r.status === 'approved' && <button type="button" disabled={busy} onClick={() => void action(() => request(`/tenants/current/expansion/irpf/rule-versions/${r.id}/activate`, { method: 'POST', tenant: true }), 'Versão ativada por usuário distinto do autor e aprovador.')}>Ativar</button>}</>}/></section>
    </>}

    <footer>Cálculos determinísticos, regras versionadas e aprovação humana.</footer>
  </>;
}

function kpi(label: string, value: unknown) { return <div key={label}><small>{label}</small><strong>{value == null ? '—' : String(value)}</strong></div>; }
function money(cents: unknown) { if (cents == null) return '—'; const value = Number(cents) / 100; return value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }); }
function moneyCents(value: string) { const raw = String(value ?? '').trim().replace(',', '.'); const match = raw.match(/^(\d+)(?:\.(\d{1,2}))?$/); if (!match) return '0'; return (BigInt(match[1] ?? '0') * 100n + BigInt((match[2] ?? '').padEnd(2, '0') || '0')).toString(); }
function Feature({ title, text }: { title: string; text: string }) { return <article><strong>{title}</strong><p>{text}</p></article>; }
function Rows({name,rows=[],empty,actions}:{name:string;rows:Row[];empty?:string;actions?:(row:Row)=>ReactNode}){
  return <Records name={name} rows={rows} empty={empty} actions={actions}/>;
}
const payable = ['approved','scheduled','partially_paid','overdue'];
// A ação do popup leva ao formulário correspondente, já com o registro selecionado.
function reveal(id: string) {
  setTimeout(() => {
    const target = document.getElementById(id);
    if (target instanceof HTMLDetailsElement) target.open = true;
    target?.scrollIntoView({ block: 'start' });
    target?.querySelector<HTMLElement>('input,textarea')?.focus({ preventScroll: true });
  }, 60);
}
