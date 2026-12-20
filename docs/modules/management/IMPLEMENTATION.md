# ORBE ERP 0.6.0 — D. Atendimento, Qualidade e Gestão Empresarial

## Escopo

Esta release acrescenta cinco domínios sem duplicar entidades existentes:

1. Partner Success: chamados e mensagens em `support.*`, ligados a CNPJs e tarefas já existentes.
2. Qualidade: revisões, não conformidades, ações corretivas e riscos em `quality.*`, ligados ao `ops.work_items`.
3. Financeiro interno ORBE: contas, centros de custo, lançamentos, orçamento, conciliação bancária e fechamento em `company_finance.*`.
4. RH interno ORBE: cargos, colaboradores, requisições, treinamento, avaliações e ciclo de vida em `hr.*`.
5. ITSM interno ORBE: chamados, ativos, licenças, mudanças, backups e trilha de TI em `itsm.*`.

**Separação importante:** empregados do escritório parceiro continuam no motor de Departamento Pessoal (`PAYROLL`). A tabela `hr.employees` é exclusiva dos colaboradores da própria ORBE. O financeiro interno ORBE também é separado do faturamento contratual de cada parceiro que já reside em `finance.*`.

## Segurança e tenancy

- `support.*` e `quality.*` são tenant-scoped, com `tenant_id`, RLS `ENABLE/FORCE`, membership ativa e chaves estrangeiras compostas onde aplicável.
- `company_finance.*`, `hr.*`, `itsm.*` e `management.*` são dados internos globais da ORBE; seus endpoints usam `@SkipTenant`, mas cada operação abre `withUserContext` e exige `core.is_platform_admin()` no servidor.
- O desligamento interno não chama o Keycloak diretamente. Ele gera evento `identity.disable_and_revoke` na outbox para um worker IdP dedicado. O ticket de offboarding é criado automaticamente.
- Aprovação de lançamentos financeiros, requisições, mudanças e revisões técnicas aplica segregação de funções em operações cobertas.

## Automações

`management.run_due_automations()` é função `SECURITY DEFINER`, propriedade de `orbe_identity_owner` (BYPASSRLS), e exige `core.is_platform_admin()` via `app.user_id`. Ela monitora SLA de suporte e TI, ações corretivas vencidas, lançamentos financeiros vencidos, treinamentos expirados, licenças próximas do vencimento e backups falhos. Eventos externos são gravados na outbox; esta release não entrega SMTP, WhatsApp, IdP session revocation worker nem provedor de alertas.

O scheduler opcional roda a cada cinco minutos quando `ORBE_AUTOMATION_USER_ID` aponta para um usuário interno ativo e cadastrado em `core.platform_admins`. Sem essa variável, a execução é manual pelo endpoint protegido.

## Endpoints principais

### Tenant-scoped
- `/api/v1/tenants/current/support/tickets` (GET/POST)
- `/api/v1/tenants/current/support/tickets/:id` (GET/PATCH)
- `/api/v1/tenants/current/support/tickets/:id/messages` (POST)
- `/api/v1/tenants/current/support/health` (GET)
- `/api/v1/tenants/current/support/health/recalculate` (POST)
- `/api/v1/tenants/current/support/tickets/:id/surveys` (POST)
- `/api/v1/tenants/current/support/surveys/:id/answer` (POST)
- `/api/v1/tenants/current/quality/reviews` (GET/POST)
- `/api/v1/tenants/current/quality/reviews/:id/decision` (POST)
- `/api/v1/tenants/current/quality/nonconformities` (GET/POST)
- `/api/v1/tenants/current/quality/nonconformities/:id` (PATCH)
- `/api/v1/tenants/current/quality/actions` (GET/POST)
- `/api/v1/tenants/current/quality/actions/:id/decision` (POST)
- `/api/v1/tenants/current/quality/risks` (GET/POST)
- `/api/v1/tenants/current/quality/risks/:id` (PATCH)

### Plataforma ORBE — `core.is_platform_admin()` obrigatório
- `/api/v1/platform/company-finance/*`
- `/api/v1/platform/hr/*`
- `/api/v1/platform/itsm/*`

O contrato OpenAPI consolidado está em `docs/api/openapi-v0.6.0.yaml`.

## Regras de negócio

- Chamados possuem prazos de primeira resposta e resolução por prioridade; os prazos são horas corridas configuráveis na criação, não calendário legal de dias úteis.
- O indicador de saúde é uma métrica operacional determinística (versão 1.0), não uma previsão estatística. A fórmula está em `management.rules.ts` e a persistência é recalculada por tenant.
- Revisão técnica deve ser realizada por usuário diferente do executor/autor do trabalho; decisões também exigem ator diferente do revisor designado.
- Não conformidades têm severidade, origem, impacto, dono, prazo e ações corretivas/preventivas com verificação de eficácia.
- Risco = probabilidade (1–5) × impacto (1–5).
- Lançamentos financeiros usam centavos inteiros. O módulo é controle financeiro gerencial interno, não substitui escrituração contábil nem razão de partidas dobradas.
- Conciliação bancária só vincula transação quando valor absoluto e natureza (crédito/receita ou débito/despesa) coincidem.
- Fechamento financeiro bloqueia se existirem lançamentos em rascunho, aprovados, agendados ou vencidos na competência.
- Desligamento de colaborador cria evento de revogação de identidade e chamado de offboarding; o worker de Keycloak ainda precisa consumir a outbox.
- Mudanças de TI exigem aprovador diferente do solicitante e plano de rollback.
- Registro de backup registra evidência declarada pelo sistema externo; a execução real do backup permanece no mecanismo de infraestrutura.

## Limites externos

Ainda exigem conectores/serviços externos: e-mail/WhatsApp, envio real de pesquisas, sincronização de sessões Keycloak, importação direta OFX/CSV pelo browser, execução de backup, integração bancária, folha interna da ORBE, assinatura eletrônica e exportação formal de relatórios fiscais/contábeis.

## Homologação obrigatória

Antes de produção, aplicar migrations 001–005, criar usuário plataforma em `core.platform_admins`, testar dois tenants, testar RLS cruzado, executar testes API e front-end, verificar a função `management.run_due_automations()` com e sem platform admin, validar backup/restore e confirmar que os eventos outbox são consumidos por workers autorizados.

## Bootstrap do primeiro administrador da plataforma

A área interna `/platform/*` não usa papel de tenant: exige um registro ativo em `core.platform_admins`. Após aplicar as migrations e o primeiro login do usuário administrador (para criar `core.users`), executar uma única vez com a role administrativa do banco:

```sql
INSERT INTO core.platform_admins(user_id, created_by)
SELECT id, id
FROM core.users
WHERE lower(email) = lower('admin@seudominio.com')
  AND status = 'active'
ON CONFLICT (user_id) DO UPDATE SET status = 'active';
```

Substitua o e-mail pelo usuário real e restrinja a execução ao responsável de infraestrutura. Não criar uma rota HTTP pública de bootstrap. O desligamento de um colaborador interno desativa a identidade, revoga memberships e suspende o papel de administrador de plataforma no banco imediatamente; a revogação de sessões no Keycloak é enviada pela outbox.
