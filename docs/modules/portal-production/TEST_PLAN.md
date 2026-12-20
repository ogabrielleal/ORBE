# Plano de homologação — Portal e Produção

## Pré-condições
- Aplicar migrations 001, 002 e 003 em PostgreSQL limpo.
- Subir Keycloak e API com `orbe_app` como runtime (sem superuser, owner ou BYPASSRLS).
- Criar dois tenants, dois CNPJs e usuários distintos em cada tenant.
- Criar contrato assinado, ativo, com serviço ativo e CNPJ coberto para cada parceiro.
- Configurar `ORBE_DOCUMENT_STORAGE_PATH` em volume persistente.

## Casos obrigatórios
1. Usuário A lista apenas processos publicados e solicitações do Tenant A.
2. Usuário A tenta consultar CNPJ/documento/tarefa/entrega do Tenant B: deve receber vazio/404/403 sem revelar existência.
3. Upload permitido em MIME suportado e até 10 MB; rejeitar MIME desconhecido, base64 inválido e arquivo acima do limite.
4. Upload duplicado por SHA-256 no mesmo tenant retorna o documento existente sem duplicar metadados.
5. Solicitação sem `Idempotency-Key` é rejeitada; repetir mesma chave não cria segunda solicitação/tarefa.
6. Solicitação fiscal sem contrato ativo, CNPJ coberto ou serviço ativo é rejeitada.
7. Solicitação válida cria protocolo, tarefa, checklist, histórico, vínculo documental e notificação na mesma transação.
8. Documento de Tenant A não pode ser vinculado a tarefa de Tenant B.
9. Transições inválidas (received → approved; completed → in_progress) são rejeitadas.
10. Tarefa com dependência aberta não inicia.
11. Tarefa com checklist obrigatório pendente não aprova.
12. Aprovação técnica pendente impede liberação.
13. Ciclo de dependência é rejeitado.
14. Entrega não aceita documento inexistente nem tarefa de outro CNPJ ou não aprovada.
15. Entrega publicada move tarefas aprovadas para delivered; confirmação do parceiro move para completed.
16. SLA gera aviso na janela de 24 horas e breach após vencimento, uma única vez por tarefa.
16a. Pausar em `waiting_partner` congela o saldo; retomar em `triage` restaura o vencimento pelo saldo restante.
17. API reinicia sem perder arquivos do volume persistente.
18. Testar backup e restauração de metadados e binários juntos.

## Critérios de aceite
- Zero acesso cruzado entre tenants em SELECT, INSERT, UPDATE, DELETE, upload, download, exportação e rotas por ID.
- Nenhuma duplicidade em repetição de intake com mesma idempotency key.
- Toda transição gera histórico e auditoria.
- Toda entrega tem protocolo e lista de documentos.
- Restauração de banco + arquivos validada.
