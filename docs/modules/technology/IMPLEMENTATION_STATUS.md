# F — Status de implementação 0.7.0

| Módulo | Persistência/API | Interface | Automação local | Dependência externa | Status |
|---|---|---|---|---|---|
| 18 ITSM | Extensões de SLA, histórico e manutenção; CRUD base permanece no D | Console F + tela D existente | Trigger de histórico e painel | Agente de monitoramento/backup real | Parcial operacional |
| 19 Integrações | Providers, conexões, mapping versions, runs, webhooks, outbox | Cadastro e fila | Idempotência e retry administrativo | Adaptadores/worker, secret manager e rede segura | Parcial operacional |
| 20 BI | Métricas, dashboards, relatórios, report jobs e agregação protegida | Dashboard inicial | Agregação governada | Worker de relatórios, exportação e data mart | Parcial operacional |
| 21 Conhecimento | Artigos, versões, aprovação, publicação, atribuições e ciência | Biblioteca e criação | Leitura vencida e notificação | Editor rico, busca e anexos | Parcial operacional |
| 22 Notificações | Templates, preferências, eventos, entregas e inbox | Inbox e enqueue | Scheduler in-app | SMTP, webhook e WhatsApp | Parcial operacional |

## Verificações executadas nesta sessão
- 87 arquivos TypeScript/TSX processados pelo compilador TypeScript em modo de transpilation sintática: zero erros de sintaxe.
- 7 arquivos YAML parseados: zero erros.
- 15 arquivos JSON parseados: zero erros.
- 12 verificações determinísticas das funções de regra: 12 aprovadas.
- Migration 006 revisada estruturalmente: 1 BEGIN/COMMIT, 23 tabelas novas, 1 função agregadora, trigger de histórico e políticas RLS.
- Build NestJS/Next.js, typecheck sem dependências, execução PostgreSQL, migrations reais, testes E2E e integração de provedores não executados nesta sessão.

## Definição de pronto
A área F está implementada em código como núcleo administrativo e de orquestração. Não está homologada para produção. Os conectores externos, os workers de entrega e os relatórios precisam de adapters e credenciais de ambiente real.
