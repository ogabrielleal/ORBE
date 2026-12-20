# Runbook — SaaS Billing ORBE

## Antes de ativar um plano

- Criar plano em `/saas`.
- Criar versão com preço em centavos, periodicidade e limites.
- Selecionar features habilitadas.
- Criar e publicar add-ons, se houver.
- Vincular add-ons à versão ainda em rascunho.
- Publicar a versão.
- Atribuir a versão publicada ao tenant.
- Confirmar que `core.tenant_limits` recebeu os limites.
- Conferir `GET /tenants/current/billing/entitlements` com usuário do parceiro.

## Ativar Mercado Pago

1. Definir `ORBE_BILLING_PROVIDER=mercado_pago`.
2. Definir `ORBE_MERCADO_PAGO_ACCESS_TOKEN` no backend.
3. Definir `ORBE_MERCADO_PAGO_WEBHOOK_SECRET`.
4. Definir `ORBE_BILLING_RETURN_URL` HTTPS.
5. Definir `ORBE_BILLING_WEBHOOK_URL` HTTPS e público.
6. Configurar o webhook no painel do provedor.
7. Configurar `ORBE_AUTOMATION_USER_ID` com um usuário de serviço platform-admin.
8. Reiniciar API/worker e testar sandbox.

## Operação diária

- Acompanhar `past_due`, `overdue` e `paused` no painel `/saas`.
- Verificar tentativas de pagamento rejeitadas.
- Não baixar pagamentos sem conferência bancária e justificativa.
- Verificar eventos de webhook com falha e comparar com o pagamento no provedor.
- Não editar manualmente faturas ou linhas diretamente no banco.

## Recuperação

- Reexecutar o ciclo via `POST /api/v1/platform/saas/billing-cycle/run` após corrigir a causa do erro.
- A geração de fatura é idempotente por tenant, assinatura e início de período.
- Webhooks são idempotentes por provedor e evento.
- Se um pagamento foi aprovado no provedor mas não refletiu no ORBE, verificar `saas.webhook_events`, `saas.payment_attempts` e `saas.invoices`; não criar outra cobrança antes de conciliar o evento original.
- Para erro de plano/preço, publicar uma nova versão; versões publicadas são imutáveis.

## Release 0.13.0 — H completion

- Aplicar migrations `011_saas_billing_monetization.sql` e `012_saas_h_completion.sql` em sequência.
- Executar `psql "$DATABASE_URL" -f database/tests/saas-h-smoke.sql` com um usuário que possa inspecionar catálogos e privilégios.
- Confirmar que `ORBE_AUTOMATION_USER_ID` aponta para uma conta de serviço ativa que esteja cadastrada como platform-admin; em produção a variável é obrigatória.
- Gerar `ORBE_BILLING_ENCRYPTION_KEY` separada de `ORBE_PII_ENCRYPTION_KEY`, com 32 bytes aleatórios codificados em base64. Planejar rotação antes de trocar a chave, pois as referências cifradas existentes dependem dela.
- Confirmar que as features contratadas estão publicadas e que as rotas correspondentes retornam 403 quando o tenant não possui entitlement.
- A criação de assinatura sem trial gera a primeira fatura imediatamente; com trial, a primeira fatura é criada no término do período de teste.
- Faturas, pagamentos e suspensão de assinatura geram notificações internas idempotentes para administradores do parceiro.

## Limitações desta release

- Mercado Pago utiliza checkout hospedado por fatura; débito automático recorrente por cartão/preapproval não está implementado.
- A emissão de NFS-e é registrada após emissão por provedor externo; não há transmissão direta à prefeitura.
- Mudanças de plano são programadas para o próximo ciclo; não há cálculo de prorrata/crédito proporcional.
