
## Release 0.9.0 — P1 Security Foundation

- Signed HMAC-SHA256 request context now gates database identity and tenant GUCs.
- Tenant-scoped tables have restrictive RLS boundary policies; internal global tables have restrictive platform-admin policies.
- `orbe_app` is explicitly non-superuser and `NOBYPASSRLS`; the SECURITY DEFINER owner is non-login.
- Invitation acceptance is bound to the signed identity.
- SLA monitoring requires a configured active platform-admin automation identity and otherwise remains disabled.
- Integration migration 006 now upgrades legacy composite-key tables; migration 008 repeats the schema repair idempotently for existing ledgers.
- Production startup requires HTTPS for OIDC/JWKS and CORS plus PostgreSQL TLS.

**Validation status:** source-level TypeScript transpilation and HMAC test vectors pass. PostgreSQL migrations, RLS smoke tests, Keycloak integration, full typecheck and build still require a real Node 26 / pnpm 12.26.0 / Docker / PostgreSQL environment. See `P1_VALIDATION_REPORT.md`.

# ORBE ERP — Status de implementação

## Versão 0.3.0 — Fundação e Administração

Esta versão implementa o núcleo funcional dos seis módulos da área A. O estado é apresentado em camadas: banco, API, interface, automações e validação operacional. **Implementado em código não significa homologado em ambiente real.**

| Módulo | Banco e API | Interface | Automações | Estado |
|---|---|---|---|---|
| 01 Plataforma e parceiros | Tenants, settings, branding, limits, lifecycle, criação, edição, suspensão, suporte temporário | Console inicial para provisionamento; operações avançadas via API | Provisionamento transacional, suspensão/revogação de suporte, limites padrão | Núcleo implementado; provisionamento de infra dedicada permanece manual |
| 02 Identidade e permissões | OIDC, provisionamento por e-mail verificado, memberships, papéis, permissões, convites e aceite | Console para listar membros, convidar, atribuir/revogar papéis e status | Provisionamento de identidade, convite tokenizado, aceite, vínculo, expiração e revogação | Núcleo implementado; e-mail transacional e Keycloak Admin API ainda pendentes |
| 03 CRM B2B | Leads, contatos, oportunidades, atividades, diagnósticos, propostas e conversão para contrato + onboarding | Console com operações principais | Conversão transacional de oportunidade ganha em conta, contrato rascunho e projeto | Núcleo implementado; cadências de e-mail, proposta PDF e forecasting avançado pendentes |
| 04 Contratos e precificação | Catálogo, contratos, serviços, preços, frequência, cobertura de CNPJs e SLA | Console com criação, serviço, CNPJ e ativação | Bloqueio de ativação sem assinatura, serviço ativo e CNPJ coberto | Núcleo implementado; assinatura eletrônica, motor de preço/reajuste e faturamento recorrente pendentes |
| 05 Onboarding e migração | Projetos, templates, checklists, lotes, aprovação de Go-live | Console com projetos, checklist, lotes e decisão | Checklist automático, validação de pendências e aprovação de Go-live | Núcleo implementado; parser/importador real CSV/XLSX e rollback de migração pendentes |
| 06 Carteira e CNPJs | Contas, estabelecimentos, perfis fiscal, contábil e DP | Console para cadastro e manutenção | Validação CNPJ, FKs compostas e perfis por estabelecimento | Núcleo implementado; importação em lote, histórico temporal completo e enriquecimento cadastral pendentes |

## Automações entregues

1. Criação de tenant cria settings, limites, branding e membership/papel do administrador inicial na mesma função transacional.
2. Identidade OIDC válida com e-mail verificado provisiona o usuário ORBE na primeira autenticação; sem membership o usuário não acessa dados de tenant.
3. Convite gera token aleatório de 256 bits; somente SHA-256 fica armazenado; validade de sete dias; aceite exige e-mail igual ao autenticado.
4. Expiração de convites pendentes é aplicada na criação de novos convites; revogação destrói o hash utilizável.
5. Atribuição de papel valida lista permitida e membership; o último partner-admin não pode ser removido ou desativado.
6. Acesso de suporte requer platform-admin, usuário ativo, justificativa e expiração máxima de 30 dias; a validação de tenant verifica concessão ativa.
7. Conversão de oportunidade ganha cria conta de cliente, contrato em rascunho, projeto de onboarding e checklist padrão na transação da requisição.
8. Projeto de onboarding cria checklist a partir dos templates ativos.
9. Contrato só ativa com assinatura registrada, ao menos um serviço ativo e pelo menos um estabelecimento coberto.
10. Go-live só pode ser solicitado em etapa piloto, sem itens de checklist pendentes e sem lotes de migração incompletos; ativação exige decisão registrada.
11. CNPJ é validado e normalizado em cadastros e alterações.
12. Referências de usuário em entidades tenant-scoped usam FKs compostas para impedir atribuição entre parceiros.

## Pendências antes de produção

1. Executar `pnpm install` com Node.js 26 e gerar/versionar `pnpm-lock.yaml`.
2. Executar migrations 001 e 002 em banco limpo e em cópia de banco com 001 já aplicado.
3. Executar testes e2e de login, provisionamento, convite, aceite, criação de tenant, contrato e Go-live.
4. Executar testes RLS negativos entre dois tenants para SELECT, INSERT, UPDATE, DELETE, exportações e arquivos.
5. Configurar provedor de e-mail transacional para convites e notificações.
6. Integrar Keycloak Admin API para criação/ativação/desativação de contas e recuperação de acesso administrada.
7. Implementar parser CSV/XLSX, validação linha a linha, importação idempotente e rollback por lote.
8. Provisionar infraestrutura dedicada (banco, Keycloak, storage, secrets, domínio, TLS, backup e monitoramento) por pipeline automatizado.
9. Configurar storage privado para logos e documentos; `logo_storage_key` ainda é metadado.
10. Implementar assinatura eletrônica, reajuste de contrato, motor de precificação e ligação com faturamento.
11. Implementar telas de detalhe/edição e relatórios mais completos para todos os cadastros; o console atual cobre operações essenciais e as APIs suportam operações adicionais.
12. Testar build, migrations, backup/restore, concorrência, carga, segurança e recuperação antes de inserir dados reais.

## Aviso operacional

O código desta versão foi verificado por análise sintática TypeScript/TSX e parsing de JSON/YAML. Não foi possível executar instalação de dependências, build, migrations, PostgreSQL, Keycloak ou Docker nesta sessão. A migration 002 e os fluxos de banco precisam ser executados em ambiente de homologação e revisados por responsável técnico antes de produção.

## Versão 0.4.0 — Portal e Produção (módulos 07, 08 e 09)

| Módulo | Banco e API | Interface | Automações | Estado |
|---|---|---|---|---|
| 07 Portal do parceiro | Solicitações, protocolo, idempotência, consulta, notificações e aprovações | `/portal` com CNPJ, serviço, competência, anexos e protocolos | Valida contrato ativo, CNPJ coberto e serviço; cria tarefa e checklist em transação | Implementado em código; homologação de contrato e tenant pendente |
| 08 GED documental | Reutiliza `docs.documents` e `docs.work_item_documents`; hash, versão-base e classificação departamental | Upload e listagem em `/portal` e `/operations`; download autenticado por API | Deduplicação SHA-256 por tenant, limite de armazenamento, vínculo e auditoria | Implementado com storage local; adapter S3/SeaweedFS, antivírus e upload multipart pendentes |
| 09 Workflow/PCP | Reutiliza `ops.work_items`, `ops.task_assignments`, `ops.work_item_status_history`; adiciona dependências, checklist, comentários, aprovações, SLA e entregas | `/operations` com fila, detalhe, transições, checklist e comentários | Máquina de estados, bloqueio por dependência, aprovação/checklist, atribuição, entrega e confirmação | Implementado em código; distribuição automática por capacidade e calendário útil pendentes |

### Automações entregues em 0.4.0
1. Intake usa `Idempotency-Key`; repetição da mesma chave no tenant retorna protocolo existente.
2. Intake fiscal/contábil/DP exige contrato assinado e ativo, cobertura vigente do estabelecimento e serviço contratado ativo.
3. Intake cria solicitação, tarefa, checklist, vínculos de documentos, histórico, evento SLA e notificação na mesma transação.
4. SLA é derivado de `contracts.sla_policy.defaultHours`, depois `contract_services.scope_config.slaHours`, com fallback provisório de 72 horas.
5. Monitor de SLA roda a cada minuto; avisa nas 24 horas anteriores e registra breach após vencimento; advisory lock impede concorrência entre réplicas.
6. Upload valida MIME permitido, base64, nome, tamanho, limite de armazenamento e hash SHA-256; deduplicação é limitada ao tenant e à classificação departamental.
7. Documento é classificado por departamento e o acesso de usuários departamentais é filtrado pela membership.
8. Máquina de estados impede saltos de etapa; dependências bloqueiam início; checklist obrigatório e aprovação técnica pendente bloqueiam aprovação.
9. Dependências cíclicas são rejeitadas.
10. Atribuição valida membership e compatibilidade do departamento, e notifica o usuário designado.
11. Mudanças relevantes de status e comentários geram notificações in-app ao solicitante.
12. Pacote de entrega só aceita documentos vinculados a tarefas aprovadas do mesmo CNPJ/departamento; publicação move tarefas para entregue e confirmação do parceiro conclui tarefas.

### Pendências antes de produção
1. Instalar dependências com Node.js 26, gerar `pnpm-lock.yaml`, compilar API e Next.js e executar testes.
2. Aplicar migration 003 em banco limpo e banco já migrado; revisar privilégios da função de monitor SLA.
3. Executar `database/tests/portal-production-smoke.sql` e testes negativos RLS entre dois tenants e departamentos.
4. Testar upload/download em storage persistente; migrar para S3/SeaweedFS compartilhado em implantação multi-réplica.
5. Integrar antivírus/sandbox de arquivos; manter arquivos em quarentena até verificação na produção.
6. Substituir base64 JSON por multipart ou upload direto com URL pré-assinada para arquivos maiores.
7. Implementar distribuição automática por capacidade, departamento, especialidade e carteira.
8. Evoluir SLA para calendário de dias úteis, feriados, pausas aprovadas e escalonamentos contratuais.
9. Implementar e-mail transacional; WhatsApp depende de provedor autorizado.
10. Implementar permissão fina por CNPJ para parceiros com operadores restritos a parte da carteira.
11. Criar telas completas de aprovações, gestão de entregas e download de pacotes no portal.
12. Testar backup/restore de metadados e binários, concorrência, carga e segurança antes de dados reais.

## Verificações realizadas em 0.4.0
- Transpilação sintática TS/TSX: zero diagnósticos nos arquivos de aplicação (arquivo gerado `next-env.d.ts` excluído).
- OpenAPI YAML: parse válido, 28 paths.
- Build completo, testes de API, PostgreSQL, Keycloak e Docker não foram executados nesta sessão por ausência do ambiente Node 26/dependências e serviços. Não classificar como homologado até concluir o plano de testes.

## Versão 0.6.0 — D. Atendimento, Qualidade e Gestão Empresarial (módulos 14–18)

| Módulo | Banco e API | Interface | Automações | Estado |
|---|---|---|---|---|
| 14 Partner Success | Chamados, mensagens públicas/internas, atribuição, prazos, pesquisas e snapshots de saúde | `/management` — abertura e fila de chamados | SLA de primeira resposta/resolução; snapshot horário de saúde; token de pesquisa com hash | Núcleo implementado em código; SMTP/WhatsApp e disparo automático da pesquisa dependem de worker/provedor |
| 15 Qualidade e Compliance | Revisões vinculadas a tarefas/aprovações do workflow, NCs, ações corretivas e matriz de riscos | `/management` — registro e consulta de NCs; APIs para revisão/ações/riscos | Reprovação gera NC e envia tarefa a correção; score de risco = probabilidade × impacto; vencimentos monitorados | Núcleo implementado em código; auditorias independentes, anexos de evidência e relatórios avançados pendentes |
| 16 Financeiro interno ORBE | Contas, centros de custo, lançamentos, orçamento, transações bancárias, conciliação e períodos | `/management` — dashboard, lançamentos e listagem | Aprovação segregada; baixa; vencidos; conciliação por valor/natureza; bloqueio de período fechado | Núcleo gerencial implementado em código; integração bancária, NFS-e, cobrança e razão contábil de partidas dobradas não incluídos |
| 17 RH interno ORBE | Cargos, colaboradores, vagas, treinamentos, avaliações e eventos de ciclo de vida | `/management` — cadastro e listagem de colaboradores | Treinamento vencido; desligamento cria tarefa ITSM e evento outbox de revogação de identidade | Núcleo implementado em código; folha própria da ORBE, e-mail, Keycloak Admin API e workflows completos de recrutamento pendentes |
| 18 ITSM e ativos | Incidentes, chamados, ativos, movimentações, licenças, mudanças, backups e auditoria | `/management` — chamados, ativos e licenças | SLA, licenças expiring/expired, eventos de backup falho, segregação de aprovação de mudança | Núcleo implementado em código; monitoramento real, execução de backup, gestão de endpoint e conectores de infraestrutura pendentes |

### Automações entregues em 0.6.0
1. Chamado Partner Success recebe prazos determinísticos de primeira resposta e resolução por prioridade.
2. Mensagem pública marca primeira resposta; mensagem interna exige perfil de atendimento.
3. Revisão técnica cria aprovação `technical_release` no workflow; apenas revisor designado diferente do solicitante pode decidir.
4. Reprovação da revisão cria não conformidade e move a tarefa para correção; aprovação decide a aprovação do workflow e libera a transição conforme checklist e dependências.
5. Ação corretiva exige resultado de eficácia antes de marcar como verificada.
6. Risco é calculado como probabilidade × impacto, em escala de 1 a 25.
7. Financeiro usa centavos inteiros; aprovação não pode ser feita pelo autor; conciliação só ocorre com valor e natureza compatíveis.
8. Fechamento financeiro é bloqueado enquanto houver lançamentos pendentes e o trigger impede novos lançamentos em competência fechada.
9. Desligamento de colaborador cria evento `identity.disable_and_revoke` na outbox e chamado de offboarding no ITSM.
10. Mudança de TI exige aprovador diferente do solicitante e plano de rollback.
11. Ativos e licenças possuem histórico de atribuição/revogação; limite de assentos é verificado com bloqueio de linha.
12. `management.run_due_automations()` monitora SLA, ações corretivas vencidas, lançamentos vencidos, treinamentos expirados, licenças e backups; lock transacional impede execução simultânea por réplicas.
13. Dados de suporte/qualidade são protegidos por RLS e membership; dados internos de financeiro/RH/ITSM são protegidos por RLS e `core.is_platform_admin()`.

### Pendências de homologação e integrações externas
1. Instalar dependências e gerar `pnpm-lock.yaml` com a versão fixada de pnpm; executar `pnpm --filter @orbe/api typecheck`, `pnpm --filter @orbe/web typecheck`, builds e testes.
2. Aplicar migrations 001–005 em banco limpo e em clone de banco já migrado; conferir grants, funções `SECURITY DEFINER`, RLS e triggers com `orbe_app` e `orbe_identity_owner`.
3. Testar com dois tenants: não deve haver leitura/escrita cruzada em suporte, mensagens, qualidade, documentos e tarefas.
4. Testar endpoints `/platform/*` com usuário comum e com platform admin; usuário comum deve receber 403 e não ler dados internos.
5. Configurar `ORBE_AUTOMATION_USER_ID` somente para usuário de serviço ativo em `core.platform_admins`; testar scheduler e lock com duas réplicas.
6. Implementar worker seguro da `management.platform_outbox` para e-mail, pesquisa, revogação de sessão Keycloak e alertas; outbox não equivale a envio executado.
7. Integrar OFX/CSV bancário via upload validado, banco/conector, SMTP, NFS-e e armazenamento de evidências de backup.
8. Implementar relatórios completos de DRE/fluxo de caixa, políticas de reabertura, anexos de evidência de qualidade e trilha de ciência de políticas de RH.
9. Revisar contratos, LGPD, papéis de controlador/operador, retenção, dados de RH e política de acesso privilegiado.
10. Testar concorrência, idempotência, backup/restore, carga e segurança antes de produção.

### Limite explícito

A 0.6.0 implementa APIs e fluxos principais em código, mas não deve ser considerada produção homologada. O financeiro interno é gerencial e não substitui escrituração contábil. O ITSM registra evidências de backup, mas não executa o backup. A outbox registra ações externas pendentes, mas não envia e-mail nem revoga sessões sem worker conectado.


## Versão 0.7.0 — F. Tecnologia, Integrações e Inteligência (módulos 18–22)

| Módulo | Núcleo em código | Pendências principais |
|---|---|---|
| 18 ITSM | Extensões de SLA, histórico e manutenção; CRUD base compartilhado com D | Agente real de monitoramento/backup e conectores de infraestrutura |
| 19 Integrações | Providers, conexões, versões de mapeamento, execuções, webhooks e outbox | Workers, adaptadores externos, secret manager e rede segura |
| 20 BI | Métricas, dashboards, relatórios e filas de execução | Worker de relatórios, exportação e data mart |
| 21 Conhecimento | Artigos, versões, aprovação, publicação e ciência | Editor avançado, busca e anexos |
| 22 Notificações | Templates, preferências, eventos, entregas e inbox | SMTP, webhook delivery worker e WhatsApp Business |

A área F é um núcleo de orquestração e administração implementado em código; não equivale à entrega de conectores externos ou workers de terceiros. Consulte `docs/modules/technology/IMPLEMENTATION_STATUS.md`.

## Versão 0.8.0 — G. Expansão de Serviços (módulos 23–24)

| Módulo | Núcleo em código | Pendências principais |
|---|---|---|
| 23 BPO Financeiro | Títulos a pagar/receber, importação OFX/CSV, conciliação, lotes, aprovações e projeção de caixa | Conectores bancários, CNAB homologado, execução bancária, OCR de PDF e conciliação de cartões |
| 24 IRPF e serviços especializados | Dossiês IRPF, regras versionadas, cálculo parametrizado, consultoria, auditoria, perícia, papéis de trabalho e entregáveis | Cobertura fiscal anual completa, integração oficial Receita/PJe, OCR, assinatura e validação profissional |

O módulo 24 não representa cobertura completa de todas as situações do IRPF. A transmissão oficial é externa e os pacotes anuais precisam de validação técnica. Consulte `docs/modules/expansion/OPERATIONS.md`.

## P0 — correções de duplicidade, versões e build

- Corrigidas implementações duplicadas de janelas de manutenção em `TechnologyService`.
- Corrigida rota duplicada de preferências em `TechnologyController`; a rota do parceiro permanece em `PartnerTechnologyController`.
- Versões root/API/Web alinhadas em `0.8.0`; o runtime exigido continua Node.js 26 e pnpm 12.26.0.
- A suíte padrão da API inclui os testes dos motores de expansão.
- Corrigido o mapa de campos da tela de Fundação para usar `Record<string, string>` e fallback string compatível com `.split()`.
- Os sete testes puros de expansão passaram em execução isolada após transpilação sintática.
- Análise sintática TypeScript/TSX e verificação estática de duplicidades: aprovadas.
- **P0 ainda não concluído:** o ambiente disponibilizou Node.js 22.16.0, não tinha pnpm e não alcançou o registry npm. Assim, não foi possível gerar `pnpm-lock.yaml` nem executar typecheck/build/testes completos. Não criar lockfile manual.
- Relatório detalhado: `P0_VALIDATION_REPORT.md`.

## H — Gestão SaaS, Assinaturas e Monetização (0.13.0)

**Estado:** implementação de código concluída para o escopo H; homologação de produção pendente.

- Catálogo global de planos e versões imutáveis.
- Feature entitlements e limites por tenant, aplicados por `saas.has_feature()` e `@RequireFeatures`.
- Add-ons versionados, cupons de uso único/repetido/permanente e assinaturas com trial.
- Faturamento inicial e recorrente, faturas, linhas imutáveis, pagamentos, checkout Mercado Pago e baixa manual.
- Worker de ciclo com `SKIP LOCKED`, carência, suspensão e histórico de execução.
- Portal do parceiro e painel administrativo SaaS.
- Estornos, consumo medido e auditoria.

**Pendências de homologação:** build/typecheck com Node 26 e pnpm 12.26.0; migrations 011/012 em PostgreSQL; RLS com dois tenants; Keycloak; worker multi-réplica; sandbox Mercado Pago e emissão NFS-e externa. Não há débito automático recorrente por cartão/preapproval, transmissão direta de NFS-e nem prorrata nesta release. Ver `docs/modules/saas-billing/IMPLEMENTATION.md` e `H_VALIDATION_REPORT.md`.


## Versão 0.14.0 — Consolidação P3 dos Departamentos Produtivos

| Departamento | Entregas novas | Estado | Pendências principais |
|---|---|---|---|
| Fiscal | Créditos separados dos débitos, lote inicia com zero documentos aceitos, validação de documentos e obrigações reforçada | Parcial operacional | XML bruto, conectores oficiais, SPED e guias homologadas |
| Contábil | Depreciação cumulativa corrigida, data do lançamento vinculada à competência e controles de fechamento | Parcial operacional | ECD/ECF, inventário/custos e homologação anual |
| Departamento Pessoal | Convenções/acordos coletivos, categoria laboral, progressões, reajustes e histórico salarial com aprovação segregada | Parcial operacional | Rubricas adicionais CCT aplicadas automaticamente, eSocial, DCTFWeb, FGTS Digital e biblioteca legal completa |
| Societário | Aprovação bloqueada quando checklist obrigatório ainda não foi validado | Parcial operacional | Redesim, Juntas Comerciais, SEFAZ e prefeituras |

A migration `013_collective_agreements_and_salary_history.sql` cria as tabelas de convenções/acordos e reajustes salariais com RLS/FORCE RLS, permissões por papel e proteção de imutabilidade após aprovação/aplicação. A categoria laboral do empregado é armazenada para impedir aplicação de instrumento coletivo incompatível.

**Validação:** 18 testes unitários de motores e operações departamentais aprovados em execução isolada com transpilation TypeScript; 116 arquivos TS/TSX sem diagnósticos sintáticos. Build integral, typecheck do workspace, migrations reais, PostgreSQL/RLS e conectores oficiais permanecem pendentes por indisponibilidade de Node 26, pnpm, Docker e PostgreSQL neste ambiente.


### Ajustes transversais incluídos em 0.14.0
- O runner de migrations agora executa o conteúdo da migration e o registro do ledger na mesma transação; marcadores `BEGIN/COMMIT` internos são normalizados para evitar transações aninhadas.
- O mapeamento de porta de gerenciamento 9000 do Keycloak foi removido do host para evitar conflito com a API S3 do MinIO.
- Ambos os ajustes estão aplicados no código, mas dependem de execução Docker/PostgreSQL para homologação.

## Versão 0.20.0 — Formatos oficiais e prontidão de integração P3

| Departamento | Banco e API | Interface | Automação | Estado |
|---|---|---|---|---|
| Fiscal — XML | Importação de NF-e/NFC-e, CT-e e NFS-e ABRASF a partir do GED, SHA-256, normalização e deduplicação | `/departments/official` | Validação de XML, CNPJ, chave e competência | Implementado em código; XSD e conectores SEFAZ/municípios pendentes |
| Fiscal — SPED | Pacotes de validação EFD ICMS/IPI e EFD Contribuições | `/departments/official` | Contagem 9900, bloco 9 e total 9999 | Pré-validação estrutural; PVA oficial obrigatório |
| Contábil — ECD/ECF | Pacotes de validação e rastreamento | `/departments/official` | Conferência estrutural de registros e contagens | Pré-validação estrutural; layouts anuais e PVA obrigatório |
| DP — eSocial | Preparação e rastreamento de XML por evento | `/departments/official` | Verificação do evento, Id e presença de Signature | Preflight implementado; XMLDSig, XSD, SOAP/mTLS e homologação pendentes |
| Societário — protocolos | Rastreamento de pacotes/protocolos externos | Console de integrações oficiais | Histórico de protocolos e recibos | Registro implementado; conectores Redesim/Juntas/Prefeituras pendentes |

### Pendências P3 remanescentes

1. Gerar e versionar `pnpm-lock.yaml` após instalação em Node 26/pnpm 12.26.0.
2. Executar typecheck, build e suíte completa no monorepo.
3. Aplicar migration 016 em PostgreSQL e executar o smoke test 016 + teste de isolamento entre tenants.
4. Homologar parser com amostras oficiais de cada leiaute e fornecedor, incluindo variantes municipais NFS-e além de ABRASF.
5. Validar EFD, ECD e ECF no PVA oficial da versão/ano correspondente; a validação do ORBE é estrutural e não substitui o PVA.
6. Implementar assinatura e verificação XMLDSig ICP-Brasil, XSDs oficiais versionados e conector SOAP/mTLS do eSocial.
7. Implementar adaptadores SEFAZ por UF, NFS-e por município/provedor, Redesim e Juntas Comerciais.
8. Homologar certificados, procurações, ambientes de homologação/produção, protocolos, recibos e retificações.
9. Aprovação técnica profissional dos cálculos e obrigações antes da operação com dados reais.

**Aviso:** o estado `prepared`, `awaiting_signature` ou `submitted_externally` não significa transmissão oficial pelo ORBE. O registro de protocolo/recibo é informado a partir do sistema oficial externo. Não habilitar transmissão de produção sem assinatura, XSD, certificado e homologação do provedor.


## P3 Official Integrations — 0.20.0

Implemented in code: encrypted PKCS#12 certificate vault, certificate validity inspection, approved procuration records bound to a certificate, HTTPS/mTLS transport with host allowlist and DNS private-address rejection, XML XSD validation through xmlstarlet/libxml2, XMLDSig signing/verification through xmlsec1, configurable SEFAZ SOAP connectors, NFS-e Nacional v1.01/v1.02 connector routes, municipal parameter lookups, NFS-e event submission, eSocial signed SOAP submission, SPED PVA evidence registry, and Redesim/Junta/prefeitura configurable REST/SOAP connectors.

Not homologated: actual government endpoints, certificates, procurations, ICP-Brasil revocation status, state/municipal provider contracts, PVA execution, official receipts and production authorization. ECD/ECF full record generation from the accounting ledger remains subject to record mapping and PVA validation; the official PVA remains the final validation/signature/transmission step.
