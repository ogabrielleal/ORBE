# Especificação funcional — Fundação e Administração

## 1. Plataforma e parceiros

### Funções
- Provisionar escritório parceiro com slug único, razão social, nome fantasia, CNPJ opcional e modo shared/dedicated.
- Vincular um usuário ORBE existente como administrador inicial.
- Listar parceiros, editar dados cadastrais e suspender, reativar ou encerrar.
- Criar configurações padrão, limites e branding no provisionamento.
- Conceder acesso temporário de suporte a usuário interno, com justificativa, aprovação, início e expiração máxima de 30 dias.
- Revogar suporte imediatamente.

### Fluxo de criação
1. Administrador ORBE autenticado solicita criação.
2. API valida papel global por função SECURITY DEFINER.
3. Banco cria tenant e configurações padrão em uma transação.
4. Banco cria membership e papel partner-admin para o usuário inicial.
5. Tenant fica disponível apenas no modo de implantação correspondente.
6. Evento de auditoria deve ser registrado na próxima etapa de hardening.

### Fluxo de suporte
1. Administrador seleciona tenant, usuário interno, justificativa e expiração.
2. Banco valida tenant e usuário ativos.
3. Sistema cria membership temporária e papel somente leitura.
4. Cada consulta protegida valida concessão vigente.
5. Expiração ou revogação bloqueia o contexto de tenant.

## 2. Identidade e autorização

### Funções
- Validar JWT OIDC por JWKS, issuer, audience, authorized party e RS256.
- Exigir e-mail verificado.
- Provisionar usuário interno na primeira autenticação válida.
- Listar memberships do próprio usuário.
- Convidar usuários para tenant com papel permitido e token de uso único de 256 bits, armazenando somente SHA-256.
- Aceitar convite somente com token válido, dentro da validade e e-mail autenticado igual ao convidado.
- Atribuir/revogar papéis de membership.
- Impedir remoção do último partner-admin ativo.

### Fluxo de convite
1. Administrador parceiro informa nome, e-mail, papel e departamento.
2. API cria token aleatório e armazena hash.
3. Token bruto é retornado uma única vez ao solicitante.
4. Envio deve ocorrer por e-mail seguro; integração transacional ainda pendente.
5. Convidado é criado/habilitado no Keycloak e confirma e-mail.
6. Primeiro login provisiona a identidade em `core.users`.
7. Convidado envia token ao endpoint de aceite.
8. Função de banco valida hash, validade e correspondência do e-mail, cria membership e atribui papel, marca convite como aceito e destrói o hash utilizável.

### Segurança
- Keycloak autentica; PostgreSQL e API autorizam.
- `tenant_id` do navegador nunca é prova de autorização.
- O usuário de runtime não é owner nem BYPASSRLS.
- RLS, FKs compostas e autorização na API são controles em camadas.

## 3. CRM B2B

### Funções
- Leads com origem, CNPJ, site, estágio, proprietário, valor estimado e motivo de perda.
- Contatos por lead e identificação de decisores.
- Oportunidades com estágio, probabilidade, valor e data prevista.
- Atividades de ligação, e-mail, reunião, tarefa e nota.
- Diagnósticos operacionais em JSON estruturado.

### Fluxo
Lead recebido → qualificação → diagnóstico → oportunidade → proposta/negociação → ganho/perdido → conversão para contrato e onboarding. A conversão CRM→contrato ainda requer endpoint de integração.

## 4. Contratos, catálogo e precificação

### Funções
- Catálogo global de serviços por departamento.
- Contratos por tenant com número, vigência, status, modelo de preço e SLA.
- Serviços contratados com unidade, preço, quantidade, frequência e configuração de escopo.
- Cobertura de estabelecimentos/CNPJs por contrato.
- Ativação somente após assinatura, serviço ativo e CNPJ coberto.
- Suspensão, expiração e encerramento.

### Fluxo
Rascunho → configurar cliente e CNPJs → adicionar serviços/preços → definir SLA → registrar assinatura → validar prontidão → ativar → alimentar onboarding e faturamento.

## 5. Onboarding e migração

### Funções
- Projeto com código, responsável, datas e escopo.
- Checklist gerado por templates gerais, Fiscal, Contábil, DP, Tecnologia e Qualidade.
- Itens atribuíveis, com prazo, status, notas e evidência.
- Lotes de migração com tipo, nome de arquivo, contagem e relatório de erros.
- Solicitação de Go-live, decisão aprovada/rejeitada e histórico.

### Fluxo
Contrato ganho → projeto → checklist → coleta → parametrização → migração → piloto → checklist completo → lotes concluídos → pedido de Go-live → aprovação → status active.

### Limite atual
O banco e a API controlam lotes e resultados, mas a leitura física de CSV/XLSX, validação por linha, importação transacional e rollback ainda precisam ser desenvolvidos.

## 6. Carteira e CNPJs

### Funções
- Contas de clientes finais e estabelecimentos.
- Validação de CNPJ numérico e alfanumérico.
- Perfil fiscal com regime, CNAEs, inscrições e vigência.
- Perfil contábil com plano de contas, centros de custo e estado dos saldos iniciais.
- Perfil DP com sistema, quantidade de empregados, convenções e calendário.
- Status ativo, inativo, onboarding e offboarding.

### Fluxo
Conta cliente → estabelecimento → validação CNPJ → perfis departamentais → contrato/cobertura → calendário → disponibilidade para produção.

## 7. Eventos e automações

| Evento | Automação |
|---|---|
| tenant.created | Configurações, limites e branding padrão |
| invitation.created | Gerar token, expiração e fila para entrega |
| invitation.accepted | Criar membership e papel |
| account.created | Preparar fluxo de cadastro de estabelecimentos |
| establishment.created | Preparar perfil e calendário departamental |
| contract.activated | Preparar projeto de onboarding |
| onboarding.project.created | Instanciar checklist padrão |
| onboarding.go_live.requested | Verificar checklist e lotes |
| onboarding.go_live.approved | Ativar projeto |
| support.granted | Habilitar papel temporário |
| support.expired/revoked | Bloquear contexto de tenant |

A publicação desses eventos em RabbitMQ via outbox e notificações ainda não está implementada nesta versão. Os fluxos transacionais síncronos descritos no código são executados na API/banco.

## 8. Limites, auditoria e governança

- `tenant_limits` controla máximo de usuários, contas de clientes, estabelecimentos e bytes de armazenamento.
- A criação de conta, estabelecimento e convite bloqueia o limite configurado; a linha de limites é bloqueada (`FOR UPDATE`) durante a validação para reduzir condição de corrida.
- A quota de armazenamento já está modelada, mas não é aplicada até o GED/object storage ser implantado.
- Ações críticas de administração global são registradas em `audit.events` pelas funções SQL: criação, alteração, status, limites e concessões/revogações de suporte.
- Ações operacionais de CRM, contratos, onboarding, membership e configurações são registradas em `audit.events` dentro da mesma transação da requisição.
- A trilha registra ator, tenant, ação, tipo/ID de entidade e detalhes não secretos. Tokens, senhas, segredos e documentos pessoais não devem ser colocados no campo `details`.
- Suspender ou encerrar tenant bloqueia o contexto normal de acesso. A reativação exige platform-admin.
- Revogar membership bloqueia acesso no próximo request; tokens OIDC continuam válidos até expirar, mas deixam de autorizar acesso aos dados do tenant.

## 9. Fluxos automáticos ponta a ponta

### 9.1. Lead ganho até onboarding
1. Lead é cadastrado e recebe proprietário.
2. Contato e diagnóstico são anexados.
3. Oportunidade é criada e evolui por etapas.
4. Proposta é criada e atualizada.
5. Oportunidade é marcada como ganha.
6. `POST /crm/opportunities/:id/convert` cria conta do cliente, contrato em rascunho, projeto de onboarding e checklist padrão na mesma transação.
7. Parceiro/ORBE completa dados do contrato, serviços e CNPJs cobertos.
8. Contrato é ativado somente após assinatura, serviço ativo e cobertura de estabelecimento.
9. Onboarding passa por coleta, configuração e piloto.
10. Checklist e lotes de migração devem estar concluídos para solicitar Go-live.
11. A aprovação formal ativa o projeto.

### 9.2. Inclusão de novo CNPJ
1. Criar/selecionar conta de cliente.
2. Criar estabelecimento com CNPJ validado.
3. Banco valida unicidade por tenant e FK para a conta de cliente do mesmo tenant.
4. API aplica limite de estabelecimentos.
5. Configurar perfil Fiscal, Contábil e/ou DP.
6. Vincular CNPJ a contrato vigente.
7. Calendários e tarefas departamentais serão gerados quando o workflow/calendário for implantado.

### 9.3. Inclusão de usuário
1. Administrador verifica limite de usuários.
2. Sistema registra convite e token de uso único.
3. Token é enviado manualmente por canal seguro (provedor de e-mail pendente).
4. Usuário é criado no Keycloak e verifica o e-mail.
5. Primeiro login provisiona identidade ORBE.
6. Usuário aceita o convite com token e tenant.
7. Banco valida e-mail, validade, uso único e tenant ativo.
8. Membership e papel são criados; convite é consumido; auditoria é registrada.

### 9.4. Acesso de suporte
1. Platform-admin informa tenant, usuário, motivo e expiração.
2. Banco valida usuário/tenant ativos e janela de até 30 dias.
3. Papel `orbe-support` somente leitura é atribuído.
4. `has_active_tenant_membership` exige grant vigente para usuários que só possuem o papel de suporte.
5. Ao expirar/revogar, o contexto de tenant é recusado; o registro permanece para auditoria.
