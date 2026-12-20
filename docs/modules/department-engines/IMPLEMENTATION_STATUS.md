# Status de implementação — C. Departamentos produtivos — 0.11.0

| Área | Código / banco | API / operação | Limites atuais |
|---|---|---|---|
| Fiscal | Motor determinístico, rule packs, apurações, lotes/documentos, obrigações e fechamento | Calcular, revisar documento, gerir obrigação, aprovar apuração, fechar competência e gerar rascunho contábil | Sem parsing oficial de XML, calendário legal completo, guias universais, conectores SEFAZ/SPED ou transmissão oficial |
| Contábil | Plano de contas, partidas dobradas, ativos, depreciação, conciliação, reversões, source postings e fechamento | Validar, aprovar, postar, estornar por novo lançamento, integrar apuração/folha e fechar competência | Sem importação OFX operacional completa, ECD/ECF, encerramento integral de resultado e homologação contábil externa |
| DP | Empregadores, empregados cifrados, eventos, folhas, itens, apontamentos, férias/afastamentos e fechamentos | Cadastro, cálculo mensal/especial, consumo opcional de apontamentos aprovados, revisão de eventos e folhas, detalhamento e fechamento | Sem relógio de ponto, convenções coletivas completas, integração SST e transmissão oficial eSocial/DCTFWeb/FGTS Digital |
| Societário | Casos, checklist, documentos, eventos e protocolos externos | Criar/validar caso, revisar documentos, transicionar estado e registrar protocolo | Sem integração/transmissão automática Redesim, Junta Comercial, Receita Federal ou prefeituras |
| Regras | Pacotes e versões com vigência, fonte e segregação | Criar, aprovar, ativar e consultar | Conteúdo legal depende de revisão por profissional habilitado e fontes oficiais específicas |
| Workflow | Execuções ligadas a tarefas, revisão e histórico | Cálculos encaminham tarefas para revisão | Capacidade/distribuição e automações mais amplas permanecem em P2/integrações |

## P3 acrescentado na versão 0.11.0

- Migration `010_production_operations.sql` com 11 tabelas operacionais e vínculo de lote fiscal à apuração.
- RLS + FORCE RLS + política restritiva de tenant para todas as tabelas novas.
- Lotes fiscais com vínculo GED, idempotência por chave e hash, revisão individual e status consolidado.
- Obrigações fiscais com estados, documentos preparados, comprovantes e protocolos.
- Fechamento fiscal, contábil e de folha com bloqueios por pendências.
- Estorno contábil por novo lançamento balanceado; original postado permanece imutável.
- Rascunhos contábeis a partir de apuração fiscal aprovada e folha fechada, com mapeamento explícito e deduplicação por origem.
- Apontamentos de jornada com revisão independente e consumo opcional na folha mensal.
- Solicitações de férias/afastamentos com verificação de sobreposição.
- Tramitação societária com histórico e registro de protocolo externo.
- Interface de operações em `/departments/operations`.

## Homologação

Testes puros P3 estão em `apps/api/test/department-operations.test.ts`. O smoke test da migration está em `database/tests/010_production_operations_smoke.sql`. A suíte geral do API inclui os testes `test/*.test.ts`.

Build/typecheck integral, migrations PostgreSQL reais, RLS multi-tenant, Keycloak, E2E e integrações oficiais ainda precisam ser executados em ambiente Node 26 + pnpm 12.26 + Docker/PostgreSQL. Não liberar dados reais até essa homologação e validação profissional das regras legais.
