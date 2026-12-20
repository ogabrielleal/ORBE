# ORBE ERP — H: Gestão SaaS, Assinaturas e Monetização

**Release:** 0.13.0  
**Migrations:** `011_saas_billing_monetization.sql` + `012_saas_h_completion.sql`  
**API module:** `apps/api/src/saas`  
**Web:** `/saas` (administração global) e `/billing` (portal do parceiro)

## 1. Objetivo

Controlar a monetização do ORBE como plataforma B2B multi-tenant: catálogo comercial, versões imutáveis de preços, planos e recursos, adicionais, assinaturas, ciclos recorrentes, faturas, pagamentos, cupons, consumo e limites de utilização.

O módulo H não substitui `FIN` (financeiro interno da operação ORBE) nem `BPO` (financeiro dos clientes finais dos escritórios). H controla a relação comercial entre a ORBE e os escritórios que contratam a plataforma.

## 2. Componentes implementados

| Componente | Responsabilidade |
|---|---|
| Planos e versões | Catálogo, preço em centavos, moeda, periodicidade, trial, carência e limites |
| Features | Catálogo de módulos/recursos incluídos nos planos |
| Add-ons | Serviços adicionais versionados, vinculáveis a planos e assinaturas |
| Assinaturas | Trial, ativa, inadimplente, pausada, cancelada e mudança programada |
| Faturamento | Fatura por ciclo, linhas imutáveis, descontos, tributos configuráveis e vencimento |
| Pagamentos | Tentativas idempotentes, baixa manual e checkout hospedado Mercado Pago |
| Webhooks | Verificação HMAC, janela anti-replay, consulta do pagamento no provedor e conciliação |
| Cupons | Desconto percentual em pontos-base ou valor fixo em centavos; uso único, duração limitada ou permanente |
| Usage metering | Eventos idempotentes, medição por competência, excedentes e limite duro quando não há preço de excedente |
| Entitlements | Consulta de recursos contratados e função `saas.has_feature()` |
| Portal do parceiro | Plano, faturas, consumo, formas de pagamento tokenizadas, add-ons e cancelamento |
| Administração | MRR, ARR, ARPU, churn mensal aproximado, recebíveis, pagamentos, estornos e gestão de assinaturas |
| Auditoria de cobrança | Histórico de ciclos, falhas, execuções e resultados do worker |
| Notificações | Avisos internos idempotentes de assinatura, fatura, pagamento e suspensão via outbox P2 |
| Feature gates | Verificação de entitlement no interceptor para CRM, contratos, onboarding, workflow, produção, portal, GED, suporte, qualidade, notificações e serviços pagos |
| Documento fiscal | Registro de retorno de NFS-e emitida por provedor externo, com referências GED para XML/PDF |

## 3. Fluxo de vida

1. Administrador global cria um plano em rascunho.
2. Cria uma versão de preço, define periodicidade, limites, trial, carência e features.
3. Vincula adicionais compatíveis ainda antes da publicação da versão.
4. Publica a versão. Preço e recursos dessa versão tornam-se imutáveis; alterações comerciais exigem nova versão.
5. Atribui uma versão publicada a um tenant. Se houver `trial_days`, a assinatura inicia em `trialing`; caso contrário, `active`.
6. Os limites quantitativos do plano são aplicados à tabela de limites do tenant por função `SECURITY DEFINER` restrita a platform-admin.
7. O parceiro consulta assinatura, recursos, faturas e consumo no portal `/billing`.
8. O worker executa o ciclo a cada minuto, se `ORBE_AUTOMATION_USER_ID` estiver configurado e for platform-admin. Usa `FOR UPDATE SKIP LOCKED` para reduzir processamento concorrente.
9. Ao encerrar um ciclo, cria a fatura seguinte, aplica mudança programada de plano ou cancela a assinatura ao final do período.
10. Fatura aberta vence em 7 dias. Após o vencimento passa a `overdue`/assinatura `past_due`; a carência vem da versão do plano. Após a carência, a assinatura é pausada.
11. Pagamento confirmado reativa a assinatura quando a fatura fica integralmente quitada.

## 4. Regras financeiras

- Valores monetários são armazenados em centavos inteiros; não usar `float` para persistência monetária.
- Percentual de cupom é informado em pontos-base: `1000 = 10%`.
- Desconto fixo é informado em centavos.
- Tributo do serviço SaaS é parametrizado por `tax_rate_bps` na versão do plano; não é um motor tributário brasileiro nem substitui a apuração fiscal da ORBE.
- MRR normaliza preço anual em 1/12; ARR é MRR × 12.
- ARPU e churn do painel são indicadores gerenciais aproximados, não substituem relatório financeiro contábil.
- A troca de plano é programada para o próximo ciclo; prorrata/crédito de dias não está implementado.
- Add-ons precisam ter a mesma periodicidade da versão do plano.
- `included_quantity = NULL` em uma feature medida significa franquia ilimitada. Se a franquia é finita e não há preço de excedente, o registro de consumo é bloqueado ao atingir o limite.

## 5. Gateway e segurança de pagamento

### Mercado Pago

O checkout usa a preferência hospedada (`/checkout/preferences`), com `external_reference` apontando para a tentativa de pagamento. O webhook:

1. verifica `x-signature` e `x-request-id` com HMAC-SHA256;
2. exige timestamp dentro da janela de 5 minutos;
3. consulta o pagamento diretamente na API do Mercado Pago;
4. confere `external_reference` e valor em centavos;
5. aplica idempotência pelo identificador do evento;
6. atualiza tentativa, fatura e assinatura; estornos são registrados separadamente sem reabrir faturas imutáveis.

O navegador não recebe o access token do Mercado Pago. O ORBE não coleta nem armazena PAN/CVV. Referências de método de pagamento são criptografadas com AES-256-GCM e possuem hash HMAC para deduplicação.

### Limitações explícitas

- O gateway está integrado para checkout hospedado por fatura; não há débito automático recorrente de cartão por token/preapproval. O worker gera as faturas recorrentes, aplica mudanças de plano e cancelamentos no ciclo, calcula vencimentos/juros/carência e registra cada execução.
- O provedor deve estar configurado e homologado em sandbox antes de produção.
- O modo `manual` registra tentativa e permite baixa administrativa com justificativa.
- A tabela de métodos de pagamento armazena referências tokenizadas, mas o processamento automático futuro dessas referências depende do fluxo de recorrência do provedor.
- O registro de NFS-e armazena o resultado de emissão externa; não transmite NFS-e para prefeitura/SEFAZ.

## 6. Isolamento e permissões

- Tabelas de catálogo global: leitura de catálogo publicado; escrita exclusiva de platform-admin via RLS.
- Tabelas transacionais: `tenant_id`, RLS e membership ativa; platform-admin tem acesso administrativo controlado.
- Webhooks: tabela global restrita a platform-admin; endpoint público valida assinatura antes de processar.
- Portal: `billing.read`, `billing.manage`, `billing.usage.write` conforme ação.
- `@RequireFeatures` e `saas.has_feature()` permitem bloquear recursos que não estão no plano.
- Recursos de CRM, Contratos, Onboarding, Workflow, Fiscal, Contábil, DP, Societário, Portal, GED, Partner Success, Qualidade, Notificações internas, BPO Financeiro, IRPF e Serviços Especializados e Motor de Regras receberam feature gates correspondentes.
- `provider_method_ref` é criptografado; listagens nunca devolvem a referência sensível.

## 7. Endpoints

### Administração global — `/api/v1/platform/saas`

- `GET dashboard`, `GET features`, `GET plans`, `POST plans`
- `POST plans/{id}/versions`, `POST plan-versions/{id}/publish`, `POST plans/{id}/archive`
- `GET addons`, `POST addons`, `POST addons/{id}/versions`, `POST addon-versions/{id}/publish`
- `POST plan-versions/{planVersionId}/addons/{addonId}`
- `GET promo-codes`, `POST promo-codes`
- `GET subscriptions`, `POST tenants/{tenantId}/subscription`
- `POST subscriptions/{id}/change-plan|cancel|pause|resume|addons`
- `POST subscription-addons/{id}/remove`
- `POST subscriptions/{id}/invoices`, `POST billing-cycle/run`
- `GET invoices`, `GET payment-attempts`, `POST invoices/{id}/void`
- `POST invoices/{id}/tax-document`, `POST payment-attempts/{id}/settle`
- `GET usage`, `GET billing-cycle/runs`, `GET payment-refunds`

### Portal do parceiro — `/api/v1/tenants/current/billing`

- `GET plans`, `GET subscription`, `GET invoices`, `GET invoices/{id}`
- `GET entitlements`, `GET usage`, `POST usage`
- `GET addons`, `POST addons`, `POST change-plan`, `POST cancel`
- `POST invoices/{id}/checkout`
- `GET payment-methods`, `POST payment-methods`, `POST payment-methods/{id}/revoke`

### Webhook público

- `POST /api/v1/public/saas/webhooks/mercado-pago`

## 8. Configuração

| Variável | Uso |
|---|---|
| `ORBE_BILLING_PROVIDER` | `manual` ou `mercado_pago` |
| `ORBE_BILLING_RETURN_URL` | Retorno do checkout; HTTPS em produção |
| `ORBE_BILLING_WEBHOOK_URL` | Endpoint público HTTPS para webhooks Mercado Pago |
| `ORBE_MERCADO_PAGO_ACCESS_TOKEN` | Token privado Mercado Pago, apenas no backend |
| `ORBE_MERCADO_PAGO_WEBHOOK_SECRET` | Segredo de validação HMAC do webhook |
| `ORBE_AUTOMATION_USER_ID` | Obrigatório em produção; usuário de serviço ativo e platform-admin; executa ciclos e webhooks |
| `ORBE_PII_ENCRYPTION_KEY` | Chave AES-256 para dados pessoais do DP/IRPF |
| `ORBE_BILLING_ENCRYPTION_KEY` | Chave AES-256 independente para referências tokenizadas de pagamento |

Não colocar tokens de produção em `.env.example`, Git, logs ou variáveis `NEXT_PUBLIC_*`.

## 9. Homologação obrigatória

1. Executar migrations 011 e 012 em banco limpo e banco atualizado até 010.
2. Verificar RLS com dois tenants e um platform-admin.
3. Confirmar que um tenant não consulta faturas, métodos, eventos de consumo ou assinaturas de outro.
4. Testar plano, versão imutável, add-on, cupom, trial, ciclo mensal e anual.
5. Testar invoice idempotente, valores, descontos, impostos configurados e uso excedente.
6. Testar `FOR UPDATE SKIP LOCKED` com duas réplicas do worker.
7. Testar inadimplência, carência, pausa, pagamento e reativação.
8. Testar Mercado Pago em sandbox: checkout, webhook válido, assinatura inválida, replay, evento duplicado, valor divergente e falha temporária do provedor.
9. Validar o registro de NFS-e com um provedor real antes de chamar isso de emissão fiscal integrada.
10. Executar `database/tests/saas-h-smoke.sql`, typecheck, build e toda a suíte de testes com Node 26 e pnpm 12.26.0.

**Estado desta release:** implementação de código concluída para o escopo descrito; homologação PostgreSQL, build integral, credenciais de gateway, sandbox Mercado Pago e emissão fiscal real permanecem pendentes. A migration 012 concede explicitamente as permissões de leitura necessárias ao `orbe_identity_owner` para as funções `saas.has_feature()` e `saas.apply_subscription_limits()`. Ver `H_VALIDATION_REPORT.md`.
