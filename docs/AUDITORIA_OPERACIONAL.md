# Auditoria operacional

Revisão de 29/12/2026, feita sobre uma auditoria anterior do mesmo dia. Cada achado foi conferido no código, no banco local ou em um teste. A carteira tem 12 empresas fictícias, 1.080 XMLs e 72 trabalhadores.

## Corrigido

| Achado | Causa confirmada | Correção |
|---|---|---|
| Faturamento R$ 673.280,00 menor em outubro e novembro | O relatório ignorava `INDUSTRIALIZACAO` | A operação entra no faturamento quando o CFOP é de venda de produção ou de serviço para terceiros. Remessas, como a 5.901, ficam fora |
| IRPJ do Lucro Real recusado | As regras de IBS e CBS escondiam a regra do resultado | A regra pedida disputa só com as do mesmo tributo |
| Lucro Presumido sem fechamento possível | O fechamento pedia por lote um tributo que só aceita apuração consolidada | A exigência passou para o último mês do trimestre, sobre a apuração consolidada |
| Entradas sem enquadramento | Os pacotes de teste não tinham regra para compra e serviço tomado, e o motor não representava operação sem incidência | Novo método `NO_INCIDENCE`, com justificativa obrigatória. A carga de demonstração ganhou regras de entrada, e o banco local recebeu a versão 2 dos três pacotes, com vigência de outubro a dezembro de 2026 |
| Empresa sem folha não aparecia no Contábil | A consulta só olhava folhas iniciadas, afastamentos e ponto | Trabalhador com vínculo no mês e folha não fechada agora bloqueia o fechamento contábil |
| IRRF de férias R$ 9,07 menor em três meses com reajuste | O terceiro mês ignorava o reajuste já tributado no segundo | O cálculo soma os reajustes dos outros meses. O caso agora resulta em R$ 113,37 |
| API aceitava pacote ou conta inválidos | A conferência existia só na tela | A gravação individual e em lote confere pacote, regra e contas alterados |
| "Todas completas" sugeria empresa pronta | O painel mede só o preenchimento | O texto passou a "Configuração completa" e explica o limite |
| Pacotes terminam em 31/12/2026 | Não há versão para 2027 | O painel avisa 60 dias antes do vencimento. A versão de 2027 continua pendente |

## Conclusões ajustadas ou retiradas

- **"0 de 2.898 itens classificados" não é falha do classificador.** Nenhum pacote de teste tem regras de classificação e a memória de decisões está vazia. Falta conteúdo fiscal validado.
- **O CFOP original já é preservado.** O XML fica intacto no GED. A correção guarda "de → para", motivo, autor e histórico. Falta a equipe usar o fluxo nas entradas.
- **Automações paradas são o comportamento esperado sem o worker.** Ele roda em processo separado, com `pnpm worker`. Neste ambiente, SIEG, Pix e SMTP não estão configurados.
- **Ativar regras de 2027 não invalida 2026.** A versão anterior continua valendo para as competências do seu período.
- **Matriz de rotas:** são 501, não 500.
- **Retirados por falta de critério ou de medição nova:** o semáforo por módulo, a estrutura de pastas sugerida e os números de desempenho, que repetiam [Acesso e carga](ACESSO_E_CARGA.md).

## Pendente

| Prioridade | Item | Depende de |
|---|---|---|
| Alta | Pacotes de 2027. Há [rascunhos com fontes](REGRAS_2027.md) | Tabela do INSS, ato do CGSN, Plenário do STF e aprovação das equipes |
| Alta | Regras de classificação com base legal | Equipe fiscal |
| Alta | Commit das alterações locais e teste de restauração | Decisão do responsável |
| Média | ICMS, IPI e ISS nos pacotes. PIS, Cofins e CSLL só estão nos rascunhos de 2027 | Matriz de operações por empresa |
| Média | IRPJ do Lucro Real não é exigido no fechamento | Definir se a empresa apura por trimestre ou por ano |
| Média | Acesso de cada funcionário por CNPJ | Desenho das carteiras |
| Média | Massa de teste com outras UFs, devoluções, remessas, rescisões e horas extras | Novos XMLs e eventos fictícios |
| Baixa | Dividir `engines.service.ts` e as telas maiores | Fazer por módulo, com os testes atuais |
| Externa | SIEG, Pix, e-mail e transmissões oficiais | Credenciais, Segurança e Compliance |

## Como repetir

```powershell
node scripts/check-sieg-disposable.mjs --close
```

Em uma cópia temporária do banco, o teste cria a nova versão dos pacotes, fecha o Fiscal de novembro nas 12 empresas, confirma o alerta de folha ausente e testa o trimestre do Presumido e o IRPJ do Lucro Real.

Em um banco local instalado antes desta revisão, `node scripts/update-demo-packs.mjs` simula a versão 2 dos pacotes de teste. Com `--apply`, grava.

O resultado prova que o fluxo funciona com regras de simulação. Não valida alíquotas, créditos nem o enquadramento de clientes reais.
