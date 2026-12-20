# Plano de homologação — ORBE ERP 0.6.0

## Pré-condições
- Node.js 26 LTS e pnpm fixado pelo repositório.
- PostgreSQL suportado pelo baseline do projeto (preferência pela mesma versão de produção).
- Migrations 001–005 aplicadas em banco limpo.
- Keycloak configurado; dois tenants de teste; usuários parceiro, suporte, revisor e platform admin.
- Nenhum dado real de folha, saúde, cliente ou financeiro.

## Testes funcionais

### Partner Success
1. Parceiro A cria chamado com prioridade normal; conferir protocolo e prazos.
2. Parceiro A envia mensagem; confirmar que não marca primeira resposta interna.
3. Usuário orbe-support responde com visibilidade partner; confirmar `first_responded_at`.
4. Nota interna enviada por suporte não aparece ao parceiro.
5. Transição para `waiting_partner` pausa os relógios; resposta do parceiro retoma com segundos restantes.
6. Transições inválidas e mensagens em chamado fechado/cancelado são rejeitadas.
7. Resolver chamado permite criar pesquisa; resposta única atualiza satisfação; pesquisa expirada não aceita resposta.
8. Scheduler marca violações e gera eventos de outbox sem duplicidade.
9. Saúde do parceiro é calculada e versionada por tenant, no máximo uma fotografia por hora.

### Qualidade e Compliance
1. Tarefa `in_review` sem aprovação técnica pendente aceita criação de revisão.
2. Revisor deve pertencer ao tenant e ao departamento da tarefa, e não pode ser executor nem autor da solicitação.
3. Revisor designado decide; outro usuário recebe 403.
4. Aprovação decide `technical_release` no workflow e move a tarefa para `approved`.
5. Reprovação cria NC e move a tarefa para `correction`.
6. Uma segunda revisão pode ser aberta após correção e novo status `in_review`.
7. Não conformidade não pode ser fechada com ação não verificada.
8. Ação não pode verificar a própria eficácia.
9. Score de risco é `probability × impact`; valores fora de 1–5 são rejeitados.
10. Ações vencidas são marcadas e publicadas na outbox.

### Financeiro interno ORBE
1. Usuário sem platform admin não lê nem grava nenhuma tabela interna.
2. Criar lançamento grava valor em centavos e status draft.
3. Autor não aprova o próprio lançamento; outro platform admin aprova.
4. Baixa de receita vira received; baixa de despesa vira paid.
5. Importação bancária é idempotente por external_id e hash.
6. Conciliação só ocorre se valor e natureza forem compatíveis; segunda conciliação é rejeitada.
7. Orçamento é criado em draft; autor não aprova o próprio orçamento.
8. DRE gerencial e variação orçamentária retornam base de caixa e período explícitos.
9. Fechamento é bloqueado com lançamentos draft/approved/scheduled/overdue.
10. Trigger rejeita novo lançamento em competência fechada; reabertura exige justificativa e auditoria.

### RH interno ORBE
1. Criar colaborador em preboarding e ativar com evento hired.
2. Registrar afastamento e retorno com justificativa.
3. Requisição de vaga não pode ser aprovada pelo próprio solicitante.
4. Treinamento vencido muda para expired; conclusão atualiza status.
5. Avaliação registra avaliador e período; ciência é rastreada.
6. Desligamento desativa identidade e memberships imediatamente, suspende platform admin e cria evento de revogação de sessão IdP.
7. Desligamento cria chamado ITSM de offboarding.
8. Worker de outbox revoga sessão no Keycloak e confirma o evento.

### ITSM
1. Abrir incidente e validar transições de estado.
2. Comentar e consultar comentários com perfil autorizado.
3. Cadastrar ativo, atribuir somente a colaborador ativo, devolver e registrar movimentações.
4. Ativo não pode ser atribuído a dois colaboradores simultaneamente.
5. Licença não pode exceder seats; revogação libera assento.
6. Mudança exige plano de rollback e aprovação por pessoa diferente do solicitante.
7. Mudança só pode ser agendada após aprovada e implementada após agendada/aprovada.
8. Backup verificado exige checksum e storage reference.
9. Scheduler marca SLA de TI, licença expiring/expired e backup falho.

## Segurança
- Testar tenant A contra todos os IDs de tenant B em suporte, mensagens, pesquisas, revisões, NC, ações e riscos.
- Testar acesso a notas internas como partner-admin e partner-operator.
- Testar tabelas globais como usuário sem `core.platform_admins` (SELECT/INSERT/UPDATE/DELETE devem ser negados por RLS).
- Testar função `core.disable_identity_for_employee` sem platform admin (SQLSTATE 42501).
- Testar `management.run_due_automations` sem platform admin (SQLSTATE 42501).
- Testar `SECURITY DEFINER` com `search_path` fixo e owner `orbe_identity_owner`.
- Testar suporte a sessão/tenant com pool de conexões para provar que `SET LOCAL` não vaza contexto.

## Não funcionais
- Testar concorrência na atribuição de licenças e conciliação bancária.
- Testar múltiplas réplicas do scheduler; lock transacional deve impedir execuções simultâneas.
- Testar retry/outbox e idempotência dos workers externos.
- Restaurar banco e object storage a partir de backup.
- Verificar logs sem segredos, tokens, dados pessoais excessivos ou comentários internos expostos.

## Critério de aceite
A release só pode ser marcada como homologada quando migrations, build, testes unitários, API, E2E, RLS negativo, scheduler, outbox, backup/restore e revisão de permissões passarem em ambiente de homologação.
