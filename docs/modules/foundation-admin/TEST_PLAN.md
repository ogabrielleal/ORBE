# Plano de homologação — Foundation & Administration

## Cenários P0 — isolamento e identidade

1. Usuário sem membership tenta acessar um tenant: deve receber 403.
2. Usuário do tenant A consulta ID de conta/estabelecimento do tenant B: deve receber 404/zero linhas, sem vazamento.
3. Usuário do tenant A tenta inserir `client_account` com `tenant_id` de B: deve falhar por RLS.
4. Membership suspensa/revogada tenta acessar API: deve receber 403.
5. Token OIDC sem assinatura válida, issuer correto, audience correta ou e-mail verificado: deve ser recusado.
6. Usuário OIDC válido sem convite consegue autenticar, mas não consegue acessar tenant.
7. Convite expirado, revogado, reutilizado ou com e-mail diferente: deve ser recusado.
8. Convite válido: cria membership e papel uma única vez.
9. Último partner-admin não pode ser suspenso nem ter o papel removido.
10. Acesso de suporte funciona durante a concessão e falha imediatamente após revogação/expiração.

## Cenários P0 — plataforma e contratos

1. Usuário sem platform-admin não lista nem cria tenants.
2. Platform-admin cria tenant e administrador inicial na mesma transação.
3. Tenant suspenso/encerrado não aceita contexto de tenant.
4. Limites de usuários, contas e estabelecimentos bloqueiam criação excedente, inclusive em concorrência.
5. Contrato não ativa sem assinatura, serviço ativo e estabelecimento coberto.
6. Contrato não pode vincular estabelecimento de outro tenant.

## Cenários P1 — CRM e onboarding

1. Lead, contato, oportunidade, diagnóstico, proposta e atividade ficam vinculados ao tenant.
2. Oportunidade não ganha não pode ser convertida.
3. Oportunidade ganha gera conta, contrato rascunho e projeto com checklist.
4. Checklist incompleto bloqueia solicitação de Go-live.
5. Lote de migração incompleto bloqueia Go-live.
6. Projeto fora da etapa piloto não solicita Go-live.
7. Somente papel com `onboarding.approve` decide Go-live.
8. Decisão aprovada ativa o projeto; rejeitada devolve para piloto.

## Cenários P1 — carteira

1. CNPJ numérico e alfanumérico válido é aceito; inválido é recusado.
2. CNPJ duplicado no mesmo tenant é recusado.
3. FK composta impede estabelecimento apontar para conta de outro tenant.
4. Perfis Fiscal, Contábil e DP são isolados por tenant e estabelecimento.
5. Limite de estabelecimentos é aplicado em concorrência.

## Cenários de auditoria e operação

- Confirmar audit event para criação/alteração de tenant, suporte, convite, papel, CRM, contrato, onboarding e carteira.
- Confirmar que tokens, senhas e segredos não aparecem nos logs nem em `audit.events.details`.
- Restaurar backup em ambiente isolado e verificar banco + objetos.
- Verificar idempotência de criação de tarefas e integração quando o outbox/worker for ativado.
