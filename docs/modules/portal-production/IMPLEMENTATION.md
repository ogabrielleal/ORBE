# ORBE ERP — Portal e Produção (0.4.0)

## Escopo entregue

Esta entrega adiciona a camada de portal, documentos e workflow integrada às tabelas existentes da Fundação. Ela **reutiliza** `core.establishments`, `core.contracts`, `core.contract_services`, `core.contract_establishments`, `ops.process_definitions`, `ops.process_versions`, `ops.work_items`, `ops.work_item_status_history`, `ops.task_assignments`, `docs.documents` e `docs.work_item_documents`. Não cria um segundo cadastro de CNPJ, outro cadastro de documentos nem um segundo motor de tarefas.

### Componentes
- `PortalController`: catálogo de processos publicados, criação e consulta de solicitações, notificações.
- `DocumentsController`: metadados, upload, download autenticado e vínculo a tarefas.
- `WorkflowController`: fila, detalhe, transições, comentários, checklists, atribuições, dependências, aprovações e entregas.
- `ProductionService`: regras transacionais de portal/produção.
- `LocalDocumentStorage`: adapter local de desenvolvimento para armazenamento de binários.
- `SlaMonitorService`: worker periódico que chama função SQL idempotente para avisos e violações de SLA.

## Fluxos integrados

### Solicitação do parceiro
1. Usuário autenticado seleciona o tenant ativo.
2. Seleciona CNPJ, departamento, serviço e competência.
3. Envia arquivos; o backend valida MIME, tamanho, hash e limite do tenant.
4. A API valida se existe contrato ativo, CNPJ coberto e serviço ativo (exceto solicitação geral).
5. Cria `ops.intake_requests` com chave de idempotência.
6. Cria `ops.work_items` vinculada à solicitação, contrato, CNPJ e versão publicada do processo.
7. Vincula documentos de entrada, cria checklist padrão, histórico inicial e evento de SLA.
8. Cria notificação in-app e devolve protocolo.

### Execução e revisão
- A fila usa a tabela existente `ops.work_items`.
- As transições são validadas por máquina de estados; não é permitido saltar diretamente de recebido para aprovado/concluído.
- Tarefas com dependências bloqueadoras não podem iniciar.
- Tarefas não podem ser aprovadas enquanto houver itens obrigatórios pendentes ou aprovação técnica pendente.
- Atribuições usam `ops.task_assignments` e exigem membership no mesmo tenant.
- Comentários do portal são separados por visibilidade; o endpoint atual cria comentários visíveis ao parceiro.

### Entrega e encerramento
- Um pacote de entrega reúne documentos já existentes no GED e tarefas aprovadas do mesmo CNPJ.
- Ao publicar o pacote, tarefas aprovadas associadas são movidas para `delivered`.
- O parceiro confirma recebimento; tarefas entregues associadas são movidas para `completed`.
- Todo evento de transição fica no histórico e é auditado.

### SLA
- A solicitação lê `defaultHours` da política de SLA do contrato, com fallback para `slaHours` do serviço e, por último, 72 horas provisórias.
- O worker verifica a cada minuto os prazos dentro de 24 horas e os prazos vencidos.
- A função SQL usa advisory lock e evento único por tarefa para evitar duplicação entre réplicas.
- O prazo inicial de 72 horas é fallback técnico, não uma regra legal nem substitui SLA contratual validado.

## Rotas

| Método | Rota | Permissão |
|---|---|---|
| GET | `/tenants/current/portal/processes` | `portal.intake.read` |
| GET | `/tenants/current/portal/intake` | `portal.intake.read` |
| POST | `/tenants/current/portal/intake` | `portal.intake.write` + `Idempotency-Key` |
| GET | `/tenants/current/portal/notifications` | `portal.intake.read` |
| POST | `/tenants/current/portal/notifications/:id/read` | `portal.intake.read` |
| GET | `/tenants/current/documents` | `documents.read` |
| POST | `/tenants/current/documents` | `documents.write` |
| GET | `/tenants/current/documents/:id/download` | `documents.download` |
| POST | `/tenants/current/documents/:id/link/:workItemId` | `documents.write` |
| GET | `/tenants/current/workflow/tasks` | `workflow.read` |
| GET | `/tenants/current/workflow/tasks/:id` | `workflow.read` |
| POST | `/tenants/current/workflow/tasks/:id/transitions` | `workflow.transition` |
| POST | `/tenants/current/workflow/tasks/:id/comments` | `workflow.comment` |
| PATCH | `/tenants/current/workflow/tasks/:taskId/checklist/:itemId` | `workflow.checklist` |
| POST | `/tenants/current/workflow/tasks/:id/assignments` | `workflow.assign` |
| POST | `/tenants/current/workflow/tasks/:id/dependencies` | `workflow.dependency` |
| GET | `/tenants/current/workflow/tasks/:id/approvals` | `workflow.read` |
| POST | `/tenants/current/workflow/tasks/:id/approvals` | `workflow.review` |
| POST | `/tenants/current/workflow/approvals/:id/decision` | `portal.approval.write` |
| GET | `/tenants/current/workflow/deliveries` | `portal.delivery.read` |
| POST | `/tenants/current/workflow/deliveries` | `workflow.review` |
| POST | `/tenants/current/workflow/deliveries/:id/acknowledge` | `portal.delivery.acknowledge` |

## Interface web
- `/portal`: solicitações, upload de documentos, protocolos e notificações.
- `/operations`: fila, detalhes, transições, checklists, comentários e envio de documentos.

## Limites conhecidos / próxima evolução
1. O adapter de documentos desta entrega é filesystem local configurado por `ORBE_DOCUMENT_STORAGE_PATH`. Para produção híbrida com múltiplas réplicas, substituir por S3/SeaweedFS compartilhado e persistente; não usar disco efêmero.
2. Upload usa base64 JSON, limitado a 10 MB por arquivo. Evoluir para multipart ou upload direto pré-assinado para volumes maiores.
3. O antivírus ainda não está integrado. Arquivos são limitados por MIME/extensão, mas não passam por varredura antimalware; produção deve bloquear download até varredura.
4. A distribuição de tarefas ainda é manual; a atribuição e as filas estão implementadas, mas regras de balanceamento/capacidade precisam de configuração.
5. O calendário de dias úteis/feriados ainda não ajusta automaticamente o cálculo de SLA. O SLA é timestamp corrido, derivado da política contratual.
6. Notificações são in-app. E-mail/WhatsApp não estão integrados.
7. A visibilidade por CNPJ dentro do mesmo tenant ainda depende de permissões amplas do parceiro; não há grants individuais por estabelecimento.
8. Os módulos Fiscal, Contábil e DP continuam como áreas de produção conectadas ao workflow, não motores de cálculo fiscal/folha implementados nesta entrega.
9. Não foram executados testes com PostgreSQL/Keycloak/Docker reais neste ambiente; a homologação descrita no plano é obrigatória.
