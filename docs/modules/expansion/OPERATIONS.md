# ORBE ERP — G. Expansão de Serviços

Versão do módulo: 0.8.0

## 1. Escopo

A etapa G contém dois módulos de negócio que compartilham autenticação, tenant, GED, workflow, auditoria, outbox e carteira de estabelecimentos:

- **BPO Financeiro:** contas a pagar, contas a receber, importação de extratos, conciliação, lotes de instruções, comprovação de execução e fluxo de caixa.
- **Serviços especializados:** IRPF, consultoria tributária/empresarial, auditoria, perícia contábil e projetos especiais.

A ORBE continua atuando como back-office B2B. Os dados são separados por escritório parceiro e, no BPO, por estabelecimento da carteira.

## 2. Modelo de dados

### 2.1. BPO Financeiro

| Entidade | Finalidade |
|---|---|
| `expansion.bpo_bank_accounts` | Conta bancária identificada somente por dados mascarados e referência de cofre |
| `expansion.bpo_bank_imports` | Controle de importação, hash do arquivo, duplicidades e origem OFX/CSV/manual |
| `expansion.bpo_bank_transactions` | Movimentações importadas, direção, valor, status e conciliação |
| `expansion.bpo_payables` | Compromissos, vencimento, aprovação e saldo pago |
| `expansion.bpo_payments` | Baixas de pagamentos, comprovantes e referência externa |
| `expansion.bpo_receivables` | Recebíveis, vencimento e saldo recebido |
| `expansion.bpo_receipts` | Baixas de recebimentos |
| `expansion.bpo_payment_batches` | Lotes com solicitante, aprovador, exportação e execução reportada |
| `expansion.bpo_payment_batch_items` | Contas incluídas no lote |
| `expansion.bpo_cash_forecasts` | Snapshot da projeção diária e premissas |

### 2.2. Serviços especializados

| Entidade | Finalidade |
|---|---|
| `expansion.engagements` | Projeto/contratação, tipo, escopo, contrato, orçamento, honorários, prazo e estado |
| `expansion.engagement_events` | Histórico imutável de eventos e transições |
| `expansion.engagement_checklist_items` | Gates de implantação, execução, revisão e entrega |
| `expansion.workpapers` | Papéis de trabalho versionados e revisados |
| `expansion.findings` | Achados, critérios, condição, causa, efeito e recomendação |
| `expansion.recommendations` | Ações propostas, benefícios, custos, responsáveis e estado |
| `expansion.deliverables` | Relatórios, laudos, planilhas e entregáveis ligados ao GED |
| `expansion.time_entries` | Horas, custo e aprovação independente |
| `expansion.audit_procedures` | Objetivos, amostras, exceções, evidências e revisão |
| `expansion.expert_cases` | Dossiê pericial, processo, prazos, honorários e laudo |
| `expansion.expert_questions` | Quesitos, respostas e estado |
| `expansion.irpf_cases` | Caso por declarante e ano, sem CPF em claro |
| `expansion.irpf_items` | Rendimentos, deduções, bens, dívidas, pagamentos e dependentes |
| `expansion.irpf_case_documents` | Vínculos com documentos existentes no GED |
| `expansion.irpf_rule_versions` | Regras fiscais anuais, fontes, aprovação e ativação |
| `expansion.irpf_calculations` | Resultado, versão de regra, hash de entrada e revisão |

Não são criadas tabelas paralelas para documentos ou tarefas: os vínculos apontam para `docs.documents` e `ops.work_items`.

## 3. Fluxos BPO

### 3.1. Conta a pagar

1. Criar o compromisso por estabelecimento, valor em centavos e vencimento.
2. O registro entra como `pending_approval`.
3. Um usuário diferente do solicitante aprova.
4. O compromisso fica `approved`; se incluído em lote aprovado, passa a `scheduled`.
5. A ORBE exporta instruções CSV genéricas, sem executar pagamento.
6. O responsável autorizado executa no banco do cliente.
7. A ORBE registra o pagamento com comprovante GED ou transação bancária conciliada.
8. O saldo é atualizado para `partially_paid` ou `paid`.

### 3.2. Conta a receber

1. Criar o recebível e vincular ao estabelecimento.
2. Registrar recebimento total ou parcial com referência e evidência.
3. Ou importar extrato e conciliar a transação com recebível de valor exato.
4. O saldo é atualizado para `partially_received` ou `received`.

### 3.3. Importação e conciliação

- OFX SGML e CSV delimitado por vírgula ou ponto e vírgula.
- CSV aceita cabeçalhos de data, descrição/histórico e valor; datas ISO, `DD/MM/AAAA` ou `AAAAMMDD`; valores com vírgula decimal.
- Hash do arquivo e identificador/hash da transação impedem importação duplicada.
- A conciliação automática exige mesmo estabelecimento, direção compatível, valor exato e uma única conta candidata com vencimento dentro da janela configurada.
- Se houver zero ou mais de uma candidata, a transação permanece sem conciliação para decisão humana.

### 3.4. Projeção de caixa

- Horizonte de 1 a 365 dias.
- Saldo inicial em centavos.
- Recebíveis e pagamentos vencidos são trazidos para o primeiro dia da projeção.
- Saída diária contém recebimentos, pagamentos e saldo projetado.
- Resultado sinaliza menor saldo negativo, sem inventar saldo bancário: o saldo inicial é informado pelo usuário.

## 4. Fluxos IRPF

1. Criar o dossiê com nome, ano e CPF válido.
2. O CPF é criptografado com AES-256-GCM e não é devolvido pela API. Um HMAC é usado para deduplicação por tenant/ano; a interface mostra apenas os quatro últimos dígitos.
3. Cadastrar fontes normativas específicas para a versão de regras anual.
4. Um usuário cria o pacote em rascunho; outro aprova; uma terceira pessoa ativa.
5. Vincular documentos do GED e cadastrar rendimentos, deduções, bens, dívidas, pagamentos e dependentes.
6. O motor `ORBE-IRPF-1` calcula valores em centavos inteiros usando o pacote ativo.
7. O resultado registra o hash da entrada e exige revisão técnica e aprovação independente.
8. A transmissão é feita no canal oficial externo. A ORBE apenas registra o protocolo e o recibo posterior.

**Importante:** o motor atual é um núcleo determinístico parametrizado para base tributável, método de dedução, tabela progressiva e créditos informados. Não cobre sozinho todos os tratamentos especiais, ganhos de capital, atividade rural, exterior, regimes específicos, dependentes e particularidades da declaração. O pacote anual deve ser validado por profissional responsável; não há alíquota ou dedução oficial fictícia pré-carregada.

## 5. Consultoria, auditoria e perícia

- O projeto começa em `draft`, recebe escopo, checklist e responsável.
- A transição para revisão exige conclusão dos itens obrigatórios do checklist.
- A entrega exige ao menos um entregável aprovado e vinculado ao GED.
- O encerramento exige todos os entregáveis entregues e apontamentos de horas decididos.
- Papéis de trabalho, procedimentos de auditoria e entregáveis não podem ser aprovados pelo próprio autor/executor.
- Achados possuem severidade, evidência textual, responsável, prazo e plano de recomendação.
- Procedimentos de auditoria registram população, amostra, exceções, resultado e documento de evidência.
- O dossiê pericial controla papel profissional, processo, prazo, inspeção, quesitos e documento final. Não permite entregar o laudo enquanto houver quesitos pendentes ou sem documento no GED.
- Apontamentos de horas aprovados atualizam o custo real do projeto em centavos.

## 6. Segurança e segregação

- RLS `FORCE ROW LEVEL SECURITY` em todas as tabelas `expansion.*`.
- Políticas exigem `core.current_tenant_id()` e membership ativa.
- Todas as relações entre tabelas do módulo usam chaves compostas com `tenant_id`.
- Permissões específicas: `expansion.read`, `expansion.manage`, `expansion.financial.approve`, `expansion.irpf.manage`, `expansion.irpf.review`, `expansion.rules.manage`, `expansion.workpaper.manage`, `expansion.workpaper.review`, `expansion.deliverable.approve` e `expansion.engagement.manage`.
- O autor não pode aprovar o próprio pacote de regras, cálculo, lote, compromisso, papel de trabalho, procedimento, apontamento ou entregável. A ativação de regras exige terceiro usuário distinto do autor e aprovador.
- Não armazenar senha, token ou número bancário integral. A chave PII deve ser mantida fora do banco e do repositório.

## 7. Integrações e automações

Eventos de negócio são gravados na outbox existente, incluindo criação e transição de projetos, aprovações, importações, conciliações, previsão de caixa, cálculo IRPF e entregas. A outbox fornece o ponto de integração para workers de notificação/BI já previstos no núcleo F; esta etapa não afirma que conectores externos ainda não implantados estão operacionais.

## 8. Rotas

A especificação OpenAPI está em `docs/api/openapi-v0.8.0-g.yaml`. A interface de gestão fica em `/expansion`.

## 9. Checklist de homologação

- [ ] Aplicar migration 007 em banco descartável e em homologação.
- [ ] Executar RLS com dois tenants e tentar ler/alterar IDs cruzados.
- [ ] Validar papéis e departamentos EXPANSION, FINANCE e ACCOUNTING.
- [ ] Testar aprovação por usuários distintos.
- [ ] Importar OFX e CSV reais de pelo menos três instituições.
- [ ] Repetir importação e confirmar zero duplicidade.
- [ ] Testar conciliação ambígua e confirmar que nada é baixado automaticamente.
- [ ] Testar pagamentos parciais e recebimentos parciais.
- [ ] Testar previsão com vencidos e saldo negativo.
- [ ] Configurar chave PII e validar criptografia/backup/rotação.
- [ ] Validar regras IRPF por ano com fontes oficiais e responsável técnico.
- [ ] Revisar cálculos com casos de teste reais anonimizados.
- [ ] Validar fluxos de auditoria e perícia com profissional habilitado.
- [ ] Executar build completo e smoke tests em Node 26, pnpm 12.26.0, PostgreSQL e Docker.
