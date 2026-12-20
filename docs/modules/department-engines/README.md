# ORBE ERP 0.5.0 — C. Departamentos produtivos e motores determinísticos

## Escopo entregue

Esta versão acrescenta quatro domínios produtivos integrados à Fundação (tenants, memberships, permissões, estabelecimentos) e ao Portal/Workflow/GED (documentos, tarefas, status e evidências):

1. Fiscal: cálculo de tributos a partir de pacotes de regras versionados.
2. Contábil: partidas dobradas, aprovação/postagem, balancete, conciliação, depreciação e demonstrações por mapeamento.
3. Departamento Pessoal: cadastros com PII criptografada, eventos de vínculo, folha mensal, 13º, férias e rescisão configurada.
4. Societário: processos e checklists documentais determinísticos, com revisão de documentos por usuário autorizado.

## Princípio de segurança e exatidão

- Valores monetários trafegam como centavos inteiros (strings decimais inteiras no JSON).
- Taxas são expressas em basis points: 10.000 = 100%.
- Arredondamento monetário: half-up em operações racionais explícitas.
- Nenhuma alíquota legal brasileira é embutida como padrão de produção nesta release.
- Cálculo sem pacote de regra aprovado, ativo e vigente para a competência/regime/jurisdição é bloqueado.
- O autor não pode aprovar a própria versão de regra, lançamento, evento ou apuração.
- Execuções preservam payload, resultado, hashes SHA-256, versão de regra e usuário.
- Se uma execução estiver vinculada a tarefa de produção, a tarefa passa de `in_progress`/`correction` para `in_review` na mesma transação.
- Aprovação técnica não equivale a transmissão oficial, recolhimento ou pagamento.

## Módulos e APIs

Base URL: `/api/v1/tenants/current/engines`

### Regras

- `GET /rules/packs?departmentCode=FISCAL|ACCOUNTING|PAYROLL|CORPORATE`
- `POST /rules/packs`
- `POST /rules/packs/:id/versions`
- `POST /rules/versions/:id/approve`
- `POST /rules/versions/:id/activate`

Toda versão precisa de `schemaVersion: 1`, vigência e pelo menos uma referência HTTPS com título e data de verificação. A ativação exige aprovação por pessoa diferente do autor e impede sobreposição de vigências.

### Fiscal

- `POST /fiscal/calculate`
- `GET /fiscal/assessments`
- `POST /fiscal/assessments/:id/approve`

Métodos determinísticos: percentual, Simples progressivo por RBT12/faixas, presumido, MVA-ST, DIFAL, antecipação parcial/total, retenção e crédito. As fórmulas são parametrizadas; a incidência e os parâmetros precisam estar sustentados pelo pacote legal aprovado.

### Contábil

- `GET|POST /accounting/chart-of-accounts`
- `POST /accounting/journals/validate`
- `GET /accounting/journals`
- `POST /accounting/journals/:id/approve`
- `POST /accounting/journals/:id/post`
- `POST /accounting/trial-balance`
- `POST /accounting/statements/calculate`
- `POST /accounting/fixed-assets`
- `POST /accounting/fixed-assets/:id/depreciation`
- `POST /accounting/reconciliations/calculate`

Lançamentos devem estar balanceados. O motor não posta automaticamente: criação, aprovação e postagem são etapas separadas. Lançamentos postados são imutáveis; correções devem usar estorno/reversão, ainda a ser implementado como fluxo dedicado.

### Departamento Pessoal

- `POST /payroll/employers`
- `POST /payroll/employers/:id/employees`
- `GET /payroll/employers/:id/employees`
- `POST /payroll/employees/:id/events`
- `GET /payroll/employees/:id/events`
- `POST /payroll/employment-events/:id/validate`
- `POST /payroll/employment-events/:id/approve`
- `POST /payroll/calculate`
- `POST /payroll/special-runs/calculate` para `THIRTEENTH`, `VACATION` e `TERMINATION`
- `GET /payroll/runs`
- `POST /payroll/runs/:id/approve`
- `POST /payroll/runs/:id/close`

Rubricas suportadas: fixo, percentual do salário, quantidade × valor unitário e horas × multiplicador (incluindo hora extra parametrizada). Bases de contribuição, IRRF, FGTS e encargos patronais devem ser definidos em pacote aprovado. Dados de nome e CPF são armazenados criptografados com AES-256-GCM; CPF é indexado por HMAC. A chave `ORBE_PII_ENCRYPTION_KEY` é obrigatória em produção.

### Societário

- `GET /corporate/cases`
- `POST /corporate/cases/validate`
- `POST /corporate/cases/:caseId/documents/:documentId/review`

O motor verifica requisitos documentais e datas calculadas a partir do checklist aprovado. A existência de um documento não o torna automaticamente validado. A submissão a órgãos públicos não é automatizada nesta release.

## Integração com o Portal e Workflow

- Documentos permanecem no GED; os motores guardam referência e metadados, não cópias duplicadas.
- CNPJ/estabelecimento, parceiro e membership continuam sendo os cadastros da Fundação.
- Cada cálculo pode receber `workItemId`; a tarefa deve pertencer ao mesmo departamento e estar em execução/correção.
- Resultado cria execução imutável e encaminha a tarefa para revisão.
- Revisão e aprovação não enviam automaticamente declarações ou eventos aos portais oficiais.

## O que esta release ainda não faz

- Não contém tabela legal brasileira completa para todos os regimes, UFs, municípios, atividades, NCM, CFOP, CST, benefícios e vigências.
- Não contém conectores de transmissão para eSocial, DCTFWeb, FGTS Digital, PGDAS-D, SPED, SEFAZ ou prefeituras.
- Não importa automaticamente NF-e/NFC-e/CT-e/NFS-e XML nesta release; a entrada estruturada e os conectores de importação são etapas seguintes.
- Não gera automaticamente todos os livros fiscais, declarações acessórias, guias, DARFs ou documentos de arrecadação.
- Não implementa todas as rubricas, convenções coletivas, médias, afastamentos, incidências e particularidades de rescisão. O motor executa as regras configuradas, não presume o direito aplicável.
- Não implementa contabilização automática completa a partir do Fiscal/DP, ECD/ECF, DFC indireta completa, estornos e encerramento de resultado.
- Não transmite processos societários ou consulta automaticamente Junta Comercial, Redesim, Receita Federal, SEFAZ e prefeituras.
- Não foi homologado em PostgreSQL/Keycloak reais nesta sessão.

## Como adicionar uma regra legal

1. Criar pacote para departamento, regime e jurisdição.
2. Inserir versão com `validFrom`, `validTo`, JSON de regras e fontes oficiais específicas.
3. Submeter para aprovação de profissional habilitado/revisor independente.
4. Ativar a versão com outro usuário.
5. Rodar casos de teste positivos, negativos, limites e regressão.
6. Só então liberar o cálculo para produção.

## Versão

`0.5.0` — motores determinísticos iniciais, schema relacional e API. Ver `docs/modules/department-engines/TEST_PLAN.md` e `database/migrations/004_department_engines.sql`.

## P3 — Production Operations (0.11.0)

P3 adds operational document intake, tax obligations, period close controls, accounting reversals and source posting drafts, payroll time/leave workflows, and corporate protocol transitions. See [`P3_PRODUCTION_OPERATIONS.md`](./P3_PRODUCTION_OPERATIONS.md) for routes, schemas, controls and limitations.
