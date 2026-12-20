# Arquitetura dos motores determinísticos ORBE

## Contexto

Os motores são módulos de domínio puros em TypeScript, sem dependência de LLM, rede, relógio ou estado global para produzir resultados. A camada de aplicação carrega uma versão aprovada de regras, valida tenant/competência e persiste a execução.

## Componentes

- `money.ts`: centavos inteiros, basis points, divisão racional e arredondamento half-up.
- `canonical.ts`: serialização canônica e SHA-256 para integridade do payload/resultado.
- `fiscal/fiscal.engine.ts`: regras tributárias configuradas e memória por linha.
- `accounting/accounting.engine.ts`: partidas dobradas, balancete, conciliação, depreciação e demonstrações.
- `payroll/payroll.engine.ts`: rubricas, faixas progressivas, folha, 13º, férias e componentes de rescisão.
- `corporate/corporate.engine.ts`: requisitos documentais, prazos calculados e prontidão de revisão.
- `engines.service.ts`: resolução de pacote, validação de vigência, persistência, auditoria e integração com workflow.

## Modelo de regras

Pacotes são escopados por tenant, departamento, regime e jurisdição. Cada versão tem vigência, JSON de regras, referências, autor, aprovador e ativador. Uma versão não pode ser aprovada pelo autor nem ativada pelo aprovador. O cálculo seleciona a versão que cobre integralmente a competência. Versões aprovadas não podem ter conteúdo/fonte alterados.

## Idempotência e rastreabilidade

A execução guarda input JSON, output JSON, hashes, versão da regra, usuário, competência e vínculo opcional com tarefa. Para a mesma entrada canônica e mesma versão, o motor puro deve produzir o mesmo resultado. O ID de execução é novo por solicitação; não é usado como parte do cálculo.

## Dinheiro e arredondamento

Dinheiro é inteiro em centavos. Taxas são basis points (10.000 = 100%). Divisões usam arredondamento half-up. Entradas monetárias decimais em reais não são aceitas diretamente pelo motor; conversão deve ocorrer na camada de importação/validação, com regra explícita.

## Segurança

- Tenant validado no servidor, RLS no PostgreSQL e FKs compostas.
- PII cifrada na aplicação com AES-256-GCM.
- HMAC para indexação de CPF.
- Regra e execução versionadas/auditadas.
- Aprovação e postagem segregadas.
- Sem transmissão automática em portais oficiais nesta release.

## Integração com workflow

Quando uma execução recebe `workItemId`, o serviço verifica departamento, competência e estado `in_progress`/`correction`. Após o cálculo bem-sucedido, registra execução e transiciona a tarefa para `in_review`, com histórico, na mesma transação tenant-scoped.

## Falha fechada

Ausência de regra vigente, regra sem fonte, formato monetário inválido, banda sem cobertura, divergência de departamento/competência, lançamento desbalanceado ou documento societário não validado bloqueiam a operação. O motor não tenta inferir a regra ausente.
