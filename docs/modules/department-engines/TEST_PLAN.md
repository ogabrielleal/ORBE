# Plano de testes — Departamentos produtivos

## Testes determinísticos puros

`apps/api/test/engines.test.ts` cobre:

1. Percentual fiscal em centavos inteiros.
2. Alíquota efetiva progressiva parametrizada.
3. MVA-ST e DIFAL com componentes explícitos.
4. Rejeição de lançamento desbalanceado.
5. Balancete e depreciação linear limitada.
6. Demonstração financeira por mapeamento explícito.
7. Conciliação ambígua sem baixa automática.
8. Folha mensal com rubricas, contribuição, IRRF e FGTS parametrizados.
9. 13º, férias e rescisão por fórmulas configuradas.
10. Checklist societário que bloqueia documento obrigatório ausente.

## Testes de integração obrigatórios antes de produção

- Aplicar migrations 001–004 em PostgreSQL limpo.
- Validar RLS com dois tenants e tentativas SELECT/INSERT/UPDATE/DELETE cruzadas.
- Verificar que `orbe_app` não é owner, superuser ou BYPASSRLS.
- Criar pacote de regra, impedir autoaprovação, aprovar com segundo usuário e ativar com terceiro usuário.
- Impedir cálculo sem versão ativa, fora da vigência, com regime divergente e jurisdição divergente.
- Impedir sobreposição de vigências.
- Recalcular o mesmo payload e confirmar igualdade de resultado/hash, dada a mesma versão de regras.
- Validar que uma tarefa de outro departamento ou competência não pode ser usada pelo motor.
- Validar transição automática de tarefa `in_progress` para `in_review` e histórico na mesma transação.
- Impedir lançamento desbalanceado, aprovação pelo preparador e postagem sem aprovação.
- Impedir alteração de lançamento postado.
- Validar conciliação com duplicidades e referências conflitantes.
- Validar PII: ausência de CPF/nome em claro no banco, logs, responses e exportações; falha fechada sem chave de criptografia.
- Impedir que usuário de outro tenant consulte folha, empregado, evento ou documento.
- Validar que documento societário recebido não é considerado validado até revisão humana.
- Testar concorrência em ativação de versões, fechamento de folha e depreciação por competência.
- Testar backup/restauração do PostgreSQL e do object storage.

## Testes de homologação legal

Para cada regra legal, manter conjunto de casos oficiais e revisados: valor abaixo/igual/acima de cada faixa, limites, arredondamentos, exceções, retroatividade, competência inicial/final e diferenças entre jurisdições. A aprovação deve ser assinada por responsável técnico habilitado e registrada com a fonte e data de conferência.

## Execução local

Com dependências instaladas: `pnpm --filter @orbe/api test`. A execução completa da API e migrations requer Docker, PostgreSQL e Keycloak. Os testes puros podem ser compilados separadamente com TypeScript e executados em Node.
