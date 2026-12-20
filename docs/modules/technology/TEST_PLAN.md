# ORBE ERP 0.7.0 — Plano de homologação F

## 1. ITSM
- Criar chamado com cada prioridade e conferir SLA por prioridade.
- Testar transições válidas e inválidas.
- Atribuir ativo apenas a colaborador ativo e ativo disponível.
- Confirmar que solicitante não aprova a própria mudança.
- Registrar backup concluído, falho e verificado.

## 2. Integrações
- Criar conexão com provider existente e rejeitar provider inexistente.
- Rejeitar execução em conexão pausada.
- Repetir Idempotency-Key e confirmar retorno da execução existente.
- Simular falha, dead-letter e retry.
- Validar que worker não lê segredo do banco; resolve `secret_reference` no cofre.
- Testar webhook com HTTP, localhost, IP privado, DNS interno, DNS rebinding e redirecionamento para rede privada.

## 3. BI
- Confirmar que dashboard só executa consultas allowlisted.
- Testar filtro por período e tenant quando métricas tenant-scoped forem adicionadas.
- Confirmar que relatório cria job/outbox, mas não é marcado como concluído antes de gerar artefato.
- Validar permissões de exportação e trilha de auditoria.

## 4. Conhecimento
- Criar artigo e segunda versão.
- Impedir autoaprovação.
- Impedir publicação de versão não aprovada.
- Atribuir leitura e confirmar ciência uma única vez.
- Rejeitar usuário que não recebeu atribuição.

## 5. Notificações
- Criar template por canal.
- Enfileirar evento e repetir idempotency key.
- Testar preferência habilitada/desabilitada.
- Marcar notificação como lida apenas pelo destinatário.
- Simular SMTP/webhook indisponível e validar retry/DLQ quando o worker estiver instalado.

## 6. Segurança e qualidade
- Executar com usuário não-admin e esperar 403 em todas as rotas F.
- Executar com `orbe_app`, nunca superuser, para validar RLS.
- Confirmar que logs não armazenam tokens, senhas ou conteúdo sensível.
- Testar concorrência no outbox e idempotência.
- Executar restore de banco e arquivos em ambiente isolado.
