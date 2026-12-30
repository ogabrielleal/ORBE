# Auditoria técnica do código

Revisão de 30/12/2026, com foco em duplicidade, legibilidade, defeitos latentes e desempenho. Os itens das três primeiras seções **já estão aplicados no código**. A última lista o que não foi alterado e por quê.

Os módulos de monitoramento, IA, legislação e os scripts não passaram por esta revisão detalhada.

## Crítico

### C1. Operação que falhava e respondia sucesso

1. **Arquivo / Localização:** `apps/api/src/database/tenant-database.service.ts`, `withTransaction`.
2. **Diagnóstico:** risco de defeito. Se um comando SQL falha e o código ignora o erro, o PostgreSQL responde `ROLLBACK` ao `COMMIT`, sem lançar exceção. A API devolvia sucesso e nada era gravado.
3. **Solução:** conferir a resposta do `COMMIT` e isolar com `savepoint` as etapas cuja falha é tratada.

```ts
const { command } = await client.query('COMMIT');
if (command !== 'COMMIT') throw new InternalServerErrorException('A operação não foi gravada. Tente novamente.');

async savepoint<T>(work: () => Promise<T>): Promise<T> {
  await this.query('SAVEPOINT step');
  try {
    const result = await work();
    await this.query('RELEASE SAVEPOINT step');
    return result;
  } catch (error) {
    await this.query('ROLLBACK TO SAVEPOINT step');
    await this.query('RELEASE SAVEPOINT step');
    throw error;
  }
}
```

### C2. Pagamento do Mercado Pago que nunca era registrado

1. **Arquivo / Localização:** `apps/api/src/saas/saas-billing.service.ts`, `handleMercadoPagoWebhook`; regra nova em `apps/api/src/saas/mercado-pago-payment.ts`.
2. **Diagnóstico:** defeito e função em uma única linha. Um cartão recusado encerrava a tentativa; o pagamento seguinte violava a trava do banco e falhava sempre. Um aviso repetido com outro número creditava de novo. O registro da falha era desfeito junto com a transação.
3. **Solução:** decisão isolada em função pura, consulta ao provedor fora da transação e falha gravada em transação própria.

```ts
export function paymentStep(attempt: Attempt, payment: { id: string; status: string }): PaymentStep {
  const other = attempt.provider_payment_id !== null && attempt.provider_payment_id !== payment.id;
  if (payment.status === 'approved') {
    if (attempt.status === 'approved' && !other) return 'done';
    return attempt.status === 'pending' && !other ? 'approve' : 'review';
  }
  if (payment.status === 'refunded') {
    if (other) return 'ignore';
    return ['pending', 'approved', 'refunded'].includes(attempt.status) ? 'refund' : 'review';
  }
  if (attempt.status === 'pending') return 'note';
  return attempt.status === 'approved' && !other ? 'review' : 'ignore';
}
```

### C3. Lote de pagamento com valor desatualizado

1. **Arquivo / Localização:** `apps/api/src/expansion/bpo-finance.service.ts`, `approvePaymentBatch` e `exportPaymentBatch`.
2. **Diagnóstico:** condição de corrida. Se uma conta recebia baixa parcial depois da criação do lote, o arquivo continuava pedindo ao banco o valor cheio.
3. **Solução:**

```ts
private assertBatchBalance(rows: Record<string, unknown>[]) {
  if (rows.some(row => BigInt(String(row.amount)) !== BigInt(String(row.balance))))
    throw new ConflictException('O saldo de um compromisso mudou depois da criação do lote. Registre os pagamentos individualmente.');
}
```

### C4. Situação errada da nota na SEFAZ

1. **Arquivo / Localização:** `apps/api/src/official/official-integrations.service.ts`, `transmitFiscalXml`; leitura nova em `apps/api/src/official/sefaz-reply.ts`.
2. **Diagnóstico:** defeito. O sistema lia a situação do lote (104), não a da nota, e uma nota autorizada nunca ficava como aceita. O reenvio podia apagar um protocolo válido, e a falta de resposta não deixava registro.
3. **Solução:** ler `infProt`, bloquear o reenvio de documento já enviado e registrar o envio sem resposta.

```ts
const documents = body.match(/<(?:[A-Za-z0-9_]+:)?infProt\b[\s\S]*?<\/(?:[A-Za-z0-9_]+:)?infProt>/gi) ?? [];
const codes = documents.length ? documents.map(xml => tag(xml, 'cStat')) : [tag(body, 'cStat')];
const statusCode = codes.find(code => code !== '100') ?? codes[0] ?? null;
```

### C5. Antivírus que podia travar o envio para sempre

1. **Arquivo / Localização:** `apps/api/src/production/antivirus/clamav-scanner.service.ts`, `assertClean`.
2. **Diagnóstico:** vazamento de recurso. Se o ClamAV fechava a conexão sem responder, a espera nunca terminava e segurava uma das 12 conexões do banco.
3. **Solução:**

```ts
socket.on('close', () => finish(new Error('ClamAV closed the connection without a complete response.')));
```

### C6. Código do convite que não aparecia

1. **Arquivo / Localização:** `apps/web/app/admin/foundation/page.tsx`, `submit`.
2. **Diagnóstico:** defeito. A tela lia o valor antigo de `message` e trocava o código de uso único, exibido uma só vez, por uma mensagem genérica.
3. **Solução:**

```ts
let done = 'Gestão de usuários atualizada.';
if (op === 'invite') { /* … */ done = `Convite criado. Token de uso único: ${r.invitationToken}`; }
setMessage(done);
```

### C7. Texto digitado que se perdia quando a gravação falhava

1. **Arquivo / Localização:** `apps/web/app/expansion/page.tsx`, 17 formulários.
2. **Diagnóstico:** tratamento de erro falho. Os campos eram limpos mesmo com erro. Comprovante e protocolo também permaneciam ao trocar de conta ou de declaração e podiam ir para o registro errado.
3. **Solução:**

```ts
if (await action(() => request(url, options), 'Conta a pagar registrada.')) { setPayeeName(''); setPayableAmount(''); }
useEffect(() => { setPaymentAmount(''); setPaymentReference(''); setPaymentProof(''); }, [selectedPayable]);
```

## Importante

### I1. Pedidos simultâneos

1. **Arquivo / Localização:** `production.service.ts` (`createIntake`, `uploadDocument`, `addDependency`, `createDelivery`), `foundation.service.ts` e `engines.service.ts` (`draftCatalog`).
2. **Diagnóstico:** condição de corrida. Dois cliques podiam falhar com erro interno, ultrapassar a cota de arquivos, criar dependência circular ou remover os dois últimos administradores.
3. **Solução:**

```ts
private async lock(subject: string) {
  await this.db.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))', [this.tenant() + ':' + subject]);
}
```

### I2. Arquivo órfão depois de uma falha

1. **Arquivo / Localização:** `production.service.ts`, `uploadDocument`; `tenant-database.service.ts`, `onRollback`.
2. **Diagnóstico:** tratamento de erro ausente. O arquivo ficava guardado se algo falhasse depois do envio.
3. **Solução:** `this.db.onRollback(() => this.storage.delete(storageKey));`. Se a conexão cair durante o `COMMIT`, o arquivo é mantido, porque a gravação pode ter ocorrido.

### I3. Erro interno sem rastro e dado inválido respondendo 500

1. **Arquivo / Localização:** `common/filters/database-exception.filter.ts` e `engines/domain.ts`.
2. **Diagnóstico:** tratamento de erro falho. A mensagem citava um código para o suporte que não existia, e validações dos motores respondiam erro interno.
3. **Solução:** o registro guarda classe, código e pilha, sem mensagem nem detalhe, que podem conter dados pessoais.

```ts
export function domain<T>(run: () => T): T {
  try { return run(); }
  catch (error) {
    if (error instanceof HttpException) throw error;
    const readable = error instanceof Error && !(error instanceof TypeError);
    throw new BadRequestException(readable ? error.message : 'Dados incompletos ou em formato inválido.');
  }
}
```

### I4. Notificações e relatórios em segundo plano

1. **Arquivo / Localização:** `technology/notification-worker.service.ts` e `bi-report-worker.service.ts`.
2. **Diagnóstico:** o e-mail era enviado com a transação aberta, um erro desfazia o registro do lote e dados entravam no HTML sem tratamento.
3. **Solução:** uma transação curta por entrega, envio fora dela, retomada de entregas paradas há mais de 5 minutos e texto escapado com `escapeHtml`.

### I5. XML repetido que parava a sincronização do SIEG

1. **Arquivo / Localização:** `production/sieg-sync.ts`, `accept`.
2. **Diagnóstico:** defeito. O mesmo arquivo com outra chave violava a unicidade em todos os ciclos.
3. **Solução:** `AND (document_key=$3 OR content_hash=$4) ORDER BY (document_key=$3) DESC LIMIT 1`.

### I6. Endereço interno aceito em webhook

1. **Arquivo / Localização:** `technology/technology.service.ts`, `createWebhookEndpoint`.
2. **Diagnóstico:** segurança. As expressões tinham barras duplicadas e nunca reconheciam IPs privados. O envio já os recusava; agora o cadastro também recusa.
3. **Solução:** `(isIP(host) !== 0 && isPrivateAddress(host))`.

### I7. Vencimento três horas antes

1. **Arquivo / Localização:** `saas/saas-billing.service.ts`; na interface, `lib/dates.ts`.
2. **Diagnóstico:** defeito de fuso. Às 21h de Brasília já é o dia seguinte em UTC: a fatura vencia antes e as telas sugeriam a data de amanhã.
3. **Solução:**

```ts
const today = "(now() AT TIME ZONE 'America/Sao_Paulo')::date";
export const today = (now = new Date()) => now.toLocaleDateString('sv-SE'); // interface
```

### I8. Decisão aceita sem conferência

1. **Arquivo / Localização:** `expansion/expansion.service.ts`, três aprovações.
2. **Diagnóstico:** tipagem. O tipo do TypeScript não existe em execução; qualquer texto era aceito como decisão.
3. **Solução:** `if (decision !== 'approved' && decision !== 'rejected') throw new BadRequestException('Decisão inválida.');`

### I9. Resposta atrasada de outra aba

1. **Arquivo / Localização:** `app/management/page.tsx`, `app/technology/page.tsx`, `monitoring.tsx` e `legal-search.tsx`.
2. **Diagnóstico:** condição de corrida. Trocar de aba, período ou pergunta podia mostrar o resultado anterior.
3. **Solução:**

```ts
const current = ++revision.current;
const found = await request();
if (current === revision.current) show(found);
```

### I10. Outras correções da interface e da API

1. **Arquivo / Localização:** `auth-provider.tsx`, `ged-picker.tsx`, `foundation/page.tsx`, `billing/page.tsx`, `technology.service.ts`.
2. **Diagnóstico:** uma falha de rede encerrava a sessão; cancelar a importação mantinha a tela bloqueada; apagar nome fantasia ou inscrição não salvava; aprovar um artigo escondia o que já estava publicado.
3. **Solução:** por exemplo, `if (mounted && !keycloak.authenticated) setStatus('anonymous');` e `WHERE id=$1 AND status<>'published'`.

## Estético e desempenho

### E1. Gravação repetida da folha e do diário

1. **Arquivo / Localização:** `engines/engines.service.ts`; novo `engines/bulk-insert.ts`.
2. **Diagnóstico:** duplicidade e consultas em laço. O mesmo `INSERT` da folha existia três vezes, com um comando por pessoa. A ligação entre apuração e lançamento também estava repetida três vezes.
3. **Solução:** `savePayrollRun`, `postSource` e inserção única com `jsonb_to_recordset`. Uma folha de 1.000 pessoas passa de 1.000 comandos para um.

### E2. Funções repetidas na interface

1. **Arquivo / Localização:** `billing`, `saas`, `catalog`, `local-rates`, `decisions` e `legal-search`.
2. **Diagnóstico:** duplicidade. Moeda e data brasileira estavam escritas em seis arquivos.
3. **Solução:** `lib/money.ts` e `lib/dates.ts`.

### E3. Código morto e nome enganoso

1. **Arquivo / Localização:** `engines.service.ts`, `portfolio-admin.service.ts`, `official-government-adapters.service.ts`, `foundation.service.ts` e `saas/page.tsx`.
2. **Diagnóstico:** sete métodos sem uso, três registros de auditoria gravados em dobro e um `setInterval` que escondia a função do navegador.
3. **Solução:** métodos e duplicatas removidos; o nome passou a `setBillingInterval`.

## Não alterado

### Depende de decisão de negócio

| Ponto | Onde | Situação |
|---|---|---|
| Uso excedente do plano | `saas-billing.service.ts`, `createInvoice` | A conta considera o período que começa, e o excedente do período encerrado não é cobrado |
| Lançamento estornado | `engines.service.ts`, `reverseJournal` | A origem continua ligada ao estorno e não pode ser lançada de novo |
| Segundo pagamento da mesma cobrança | `applyProviderPayment` | Fica registrado como falha para conferência; não há devolução automática |
| Arquivamento de documento | `production.service.ts` | Não verifica todos os usos do arquivo, como recibos e registros de ponto |
| Extratos sobrepostos | `expansion.engines.ts` | O número da linha entra na identificação; o mesmo movimento pode ser importado duas vezes |

### Refatoração maior

- `engines.service.ts` ainda reúne Fiscal, Contábil, Pessoal e Societário. Dividir por departamento, um de cada vez.
- `ExpansionWorkspace` tem cerca de 70 estados. Separar por aba.
- Pix, webhooks de saída e SIEG ainda chamam serviços externos com a transação aberta.
- Várias listas administrativas não têm limite nem paginação.
- `lib/saas-table.ts` e 41 classes de `globals.css` não têm uso identificado. Foram mantidos.

## Como conferir

```powershell
pnpm test
node scripts/check-sieg-disposable.mjs --reliability
```

O segundo comando usa uma cópia temporária do banco para testar pagamentos, lotes, pedidos simultâneos e arquivos. Mercado Pago, SEFAZ e e-mail foram testados só com respostas simuladas.
