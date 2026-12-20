# ORBE ERP 0.7.0 — F. Tecnologia, Integrações e Inteligência

## Escopo e não duplicação

Esta release conclui a camada F e integra os serviços já existentes:

- **18 — ITSM:** o CRUD de chamados, ativos, licenças, mudanças e registros de backup permanece no módulo D (`ManagementService` e `itsm.*`). F amplia o domínio com histórico, políticas SLA e janelas de manutenção; não cria tabelas duplicadas de chamados/ativos.
- **19 — Hub de Integrações:** providers, conexões, mapeamentos versionados, execuções idempotentes, webhooks e outbox. Reutiliza `management.platform_outbox`.
- **20 — BI:** catálogo de métricas, dashboards, definições/jobs de relatórios, snapshots e agregação operacional protegida. Não aceita SQL arbitrário.
- **21 — Conhecimento:** artigos, versões, aprovação independente, publicação, atribuições de leitura e confirmação de ciência.
- **22 — Notificações:** templates, preferências, eventos, entregas, inbox interno e inbox do parceiro.

## Segurança e isolamento

- Rotas `/platform/technology/*` exigem OIDC e `core.is_platform_admin()` no serviço.
- Rotas `/tenants/current/notifications/*` e `/tenants/current/knowledge/*` usam o tenant context interceptor existente e membership ativa.
- Tabelas novas usam RLS `ENABLE/FORCE`. As políticas tenant-recipient limitam notificações ao destinatário e tenant ativos.
- Segredos não são armazenados em claro. Conexões guardam somente `secret_reference`.
- Payloads de integração são persistidos para o worker, mas a API rejeita chaves que aparentem senha, token, segredo, chave privada ou Authorization.
- Webhooks aceitam HTTPS e rejeitam hostnames locais óbvios. O worker de entrega ainda deve resolver DNS e validar o IP final, bloqueando redes privadas/reservadas para prevenir SSRF e DNS rebinding.
- BI usa função `SECURITY DEFINER` de leitura agregada, que valida administrador da plataforma e tem owner dedicado `orbe_identity_owner`. A role de aplicação não deve ser superuser nem proprietária das tabelas.

## Fluxos automáticos

### ITSM — extensão do módulo D
Chamado criado no módulo D -> aplica política SLA por prioridade -> histórico imutável -> fila e dashboard. F fornece políticas SLA e janelas de manutenção compartilhadas. O CRUD de ativos, licenças, mudanças e backups continua sendo o mesmo do módulo D.

### Integrações
Criar conexão -> associar referência de segredo no cofre -> ativar somente quando o provider possuir adaptador `available` -> criar run com idempotency key -> persistir payload sem segredos -> gravar evento na outbox -> worker/adaptador consome -> registrar resultado -> retry -> dead-letter.
Esta release implementa API, persistência, idempotência, outbox e reprocessamento. Os providers ERP, folha, fiscal, banco, SMTP e webhook genérico estão `planned`; os adaptadores externos não são declarados como operacionais.

### BI
Métrica definida e revisada -> consulta allowlisted -> agregação protegida -> dashboard. Jobs de relatórios são persistidos e publicados na outbox; geração de artefatos depende de worker de relatório.

### Conhecimento
Criar artigo -> gerar versão -> revisor independente decide -> publicar -> atribuir leitura -> confirmar ciência -> monitorar atraso. O autor não pode aprovar a própria versão.

### Notificações
Evento -> preferência -> persistir inbox/delivery -> publicar outbox. O scheduler opcional processa entregas `in_app`, notifica leituras obrigatórias vencidas e licenças próximas do vencimento. SMTP e webhook externo dependem de adaptadores.

## Rotas da API

Prefixo plataforma: `/api/v1/platform/technology`. Todas as rotas exigem administrador ORBE.
- `GET /dashboard`
- `GET|POST /itsm/sla-policies`
- `GET|POST /itsm/maintenance-windows`
- `GET /itsm/tickets/:id/history`
- `GET /integrations/providers`
- `GET|POST /integrations/connections`
- `POST /integrations/connections/:id/status`
- `POST /integrations/connections/:id/mappings`
- `POST /integrations/mappings/:id/publish`
- `POST /integrations/connections/:id/runs`
- `GET /integrations/runs`
- `POST /integrations/runs/:id/result`
- `POST /integrations/runs/:id/retry`
- `GET|POST /integrations/webhooks`
- `POST /integrations/webhooks/:id/status`
- `GET /bi/dashboard`
- `GET|POST /bi/dashboards`
- `POST /bi/reports`
- `POST /bi/reports/:id/run`
- `GET /bi/report-runs`
- `GET|POST /knowledge/articles`
- `GET /knowledge/articles/:id`
- `POST /knowledge/articles/:id/versions`
- `POST /knowledge/versions/:id/decision`
- `POST /knowledge/versions/:id/publish`
- `POST /knowledge/versions/:id/assign-reading`
- `POST /knowledge/versions/:id/acknowledge`
- `GET|POST /notifications/templates`
- `POST /notifications/enqueue`
- `GET /notifications/inbox`
- `GET /notifications/deliveries`
- `POST /notifications/:id/read`
- `POST /notifications/preferences`

Rotas do parceiro, protegidas por tenant context:
- `GET /api/v1/tenants/current/notifications/inbox`
- `POST /api/v1/tenants/current/notifications/:id/read`
- `POST /api/v1/tenants/current/notifications/preferences`
- `GET /api/v1/tenants/current/knowledge/articles`
- `GET /api/v1/tenants/current/knowledge/articles/:id`

## Interface
Console F: `/technology`. O CRUD ITSM principal permanece em `/management`; a aba ITSM do console F só administra políticas SLA e janelas de manutenção.

## Scheduler
`TechnologyAutomationService` roda a cada 60 segundos somente quando `ORBE_AUTOMATION_USER_ID` aponta para um administrador ativo da plataforma. Ele marca leituras obrigatórias vencidas, cria notificações idempotentes para leituras vencidas e licenças que vencem em até 30 dias, e processa entregas `in_app`. Não envia SMTP nem webhooks externos.

## Pendências de homologação e adaptadores
1. Rodar migration 006 em PostgreSQL limpo e atualizado até 005.
2. Executar typecheck, testes, build de API e web com Node/pnpm definidos pelo projeto.
3. Validar RLS usando `orbe_app`, não superuser, e testar leitura cruzada entre tenants.
4. Implementar workers com `FOR UPDATE SKIP LOCKED`, retry, DLQ, métricas e encerramento gracioso.
5. Integrar secret manager e adaptadores reais para SMTP, webhook assinado, ERP, folha, fiscal e banco.
6. Validar DNS/IP final dos webhooks contra SSRF e DNS rebinding.
7. Implementar renderização segura de templates e relatórios com geração de artefatos.
8. Testar backups e restauração reais; registrar backup não executa backup.
9. Configurar monitoramento, retenção, rotação de segredos, SLO e plano de incidentes.

## Critérios de aceite
- Usuário não administrador recebe 403 em todas as rotas de plataforma.
- Parceiro vê somente sua própria inbox e artigos publicados `partner/public`.
- Idempotency key repetida não cria nova execução.
- Conexão não ativa sem adaptador disponível e referência de segredo.
- Autor não aprova a própria versão de artigo.
- Mudança continua aprovada por pessoa diferente do solicitante no módulo D.
- Preferências e destinatário são respeitados.
- Toda ação administrativa crítica gera auditoria.
