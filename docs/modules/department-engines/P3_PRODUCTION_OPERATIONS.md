# ORBE ERP 0.11.0 — P3 Production Operations

## Objetivo

P3 acrescenta rotinas operacionais para Fiscal, Contábil, Departamento Pessoal e Societário. As novas funções reaproveitam tenants, memberships, GED, motores determinísticos, workflow e trilha de auditoria existentes.

## Migration

- `database/migrations/010_production_operations.sql`
- `database/tests/010_production_operations_smoke.sql`
- O smoke test ampliado de segurança está em `database/tests/security-p1-smoke.sql`.

A migration cria tabelas com RLS + FORCE RLS e política restritiva `tenant_boundary_restrictive`. O teste SQL deve ser executado após 001–010 em banco isolado.

## Fiscal

- Receber lotes de documentos fiscais normalizados vinculados a documentos já armazenados no GED.
- Validar/rejeitar individualmente os documentos e consolidar o status do lote.
- Registrar obrigações por CNPJ, competência, jurisdição e vencimento.
- Controlar transições `pending -> in_progress -> prepared -> reviewed -> approved -> transmitted` (com cancelamento permitido antes da aprovação).
- Exigir documento preparado e, na transmissão registrada, protocolo externo e comprovante GED.
- Fechar competência apenas quando documentos, apurações e obrigações cadastrados estiverem resolvidos.
- Associar lote fiscal validado à apuração por `documentBatchId`.

**Limite:** o endpoint de lote recebe metadados fiscais normalizados. Ele não faz parsing de XML bruto, consulta SEFAZ, calcula sozinho o enquadramento fiscal nem transmite declarações. A captura/normalização deve vir de adaptador homologado ou processo validado.

## Contábil

- Estorno de lançamento postado por meio de novo lançamento inverso, sem editar o original.
- Aprovação e postagem do estorno permanecem etapas independentes.
- Geração de rascunhos contábeis a partir de apuração fiscal aprovada e folha fechada, com mapeamento explícito de contas.
- Deduplicação de integração por origem em `accounting.source_postings`.
- Depreciação agora exige revisão independente; o saldo acumulado do ativo só é atualizado após aprovação. O lançamento de despesa/depreciação acumulada é gerado como rascunho e precisa ser aprovado/postado.
- Fechamento de competência bloqueado por lançamentos não postados, conciliações pendentes, execuções de motor em revisão, depreciações aprovadas ainda sem lançamento e balancete de movimentos postados desbalanceado.

Os rascunhos integrados não são contabilizados automaticamente; ainda precisam de aprovação e postagem.

## Departamento Pessoal

- Apontamentos de jornada/variáveis com rubrica, quantidade em milésimos e valor unitário opcional.
- Revisão por usuário diferente do criador.
- Inclusão opcional de apontamentos aprovados no cálculo mensal usando `includeApprovedTimeEntries: true`.
- Apontamentos incluídos passam para `processed` e ficam vinculados à folha gerada, impedindo reutilização.
- Solicitações de férias/afastamentos com prevenção de sobreposição e revisão independente.
- Consulta detalhada dos itens de uma folha.
- Fechamento da competência bloqueado por folhas não fechadas, apontamentos pendentes/aprovados não consumidos e solicitações de afastamento ainda não revisadas.

**Limite:** os apontamentos alimentam rubricas parametrizadas no pacote de regras; férias/afastamentos são registrados e revisados, mas ainda não geram eventos de folha automaticamente. Não há relógio de ponto, integração SST ou transmissão eSocial/DCTFWeb/FGTS Digital nesta etapa.

## Societário

- Transições controladas de estado do processo.
- Registro de protocolo externo e sistema de origem.
- Histórico de movimentações e atualização do status do protocolo.
- Aprovação bloqueada enquanto houver documento vinculado não validado.

**Limite:** protocolo é registrado pelo usuário; não há integração automática com Redesim, Junta Comercial, Receita Federal ou prefeituras.

## Endpoints adicionados

Base: `/api/v1/tenants/current/engines`

### Fiscal
- `POST /fiscal/documents/batches`
- `GET /fiscal/documents/batches`
- `GET /fiscal/documents`
- `POST /fiscal/documents/:id/review`
- `POST /fiscal/obligations`
- `GET /fiscal/obligations`
- `POST /fiscal/obligations/:id/transition`
- `POST /fiscal/periods/close`

### Contábil
- `GET /accounting/depreciations`
- `POST /accounting/depreciations/:id/approve`
- `POST /accounting/source-postings/depreciation/:id`
- `POST /accounting/journals/:id/reverse`
- `GET /accounting/source-postings`
- `POST /accounting/source-postings/fiscal/:id`
- `POST /accounting/source-postings/payroll/:id`
- `POST /accounting/periods/close`

### Departamento Pessoal
- `GET /payroll/runs/:id`
- `POST /payroll/employees/:id/time-entries`
- `GET /payroll/time-entries`
- `POST /payroll/time-entries/:id/review`
- `POST /payroll/employees/:id/leave-periods`
- `GET /payroll/leave-periods`
- `POST /payroll/leave-periods/:id/review`
- `POST /payroll/periods/close`

### Societário
- `GET /corporate/cases/:caseId/protocols`
- `POST /corporate/cases/:caseId/transition`

Interface de operações: `/departments/operations`.

## Validações automatizadas

- `apps/api/test/department-operations.test.ts` cobre validação de lotes fiscais, transições societárias, balanceamento de integrações contábeis e validação de apontamentos.
- A suíte padrão `pnpm --filter @orbe/api test` inclui `test/*.test.ts`, portanto inclui os testes P3.
- `pnpm --filter @orbe/api test:department-operations` executa apenas os testes puros P3.

## Fora do escopo / homologação pendente

- Parsing e validação fiscal de XML por schema oficial e assinatura.
- Pacotes legais completos por regime, UF, município e vigência.
- Conectores e transmissão oficial para SEFAZ, SPED, eSocial, DCTFWeb, FGTS Digital, Redesim, Juntas Comerciais e prefeituras.
- Testes reais de PostgreSQL, RLS, migrations, Keycloak e build integral nesta sessão.
- Homologação profissional das regras tributárias, contábeis e trabalhistas antes de uso com dados reais.
