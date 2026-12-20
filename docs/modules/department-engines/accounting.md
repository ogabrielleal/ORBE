# Motor Contábil — especificação determinística

## Funções

1. Plano de contas por tenant, com natureza, tipo, conta pai e status.
2. Validação de partidas dobradas: cada linha tem exatamente débito ou crédito positivo; total de débitos = total de créditos.
3. Lançamento entra como `validated`; preparador não pode aprovar o próprio lançamento.
4. Postagem só ocorre depois de aprovação; lançamento postado é imutável.
5. Balancete consulta movimentos postados até a competência informada.
6. Depreciação linear: base depreciável = custo − residual; quota do período = base depreciável × meses do período ÷ vida útil, limitada ao saldo ainda depreciável.
7. Conciliação bancária exata por valor, data e referência quando disponível; ambiguidades vão para revisão, nunca são baixadas automaticamente.
8. Demonstrações por mapeamento explícito de contas para linhas e subtotais; nenhuma conta é presumida como pertencente a uma linha.

## Entrada de lançamento

```json
{
  "establishmentId": "UUID",
  "competence": "AAAA-MM",
  "entryDate": "AAAA-MM-DD",
  "description": "Histórico",
  "lines": [
    { "accountCode": "1.1.01", "debitCents": "10000", "creditCents": "0" },
    { "accountCode": "3.1.01", "debitCents": "0", "creditCents": "10000" }
  ]
}
```

## Limites

Ainda não há integração automática completa de lançamentos fiscais e trabalhistas, importador OFX, política de estornos/reversões, ECD/ECF ou mapeamentos contábeis oficiais prontos. Demonstrações dependem de plano de contas e mapeamento revisados.
