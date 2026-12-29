# Motor Fiscal — especificação determinística

## Entrada mínima

```json
{
  "establishmentId": "UUID",
  "rulePackCode": "FISCAL-<REGIME>-<JURISDICAO>",
  "competence": "AAAA-MM",
  "regimeCode": "REGIME_VALIDADO",
  "jurisdiction": { "type": "FEDERAL|STATE|MUNICIPAL", "code": "BR|UF|CODIGO_MUNICIPIO" },
  "items": [
    { "lineId": "ID_DOCUMENTO_ITEM", "ruleCode": "CODIGO_REGRA", "amountCents": "100000", "rbt12Cents": "12000000" }
  ]
}
```

## Regras suportadas

- `PERCENTAGE`, `WITHHOLDING`, `CREDIT`: base × taxa em basis points.
- `SIMPLES_PROGRESSIVE`: alíquota efetiva = (RBT12 × alíquota nominal − parcela a deduzir) ÷ RBT12; imposto = receita da linha × alíquota efetiva.
- `PRESUMPTIVE`: receita × percentual de presunção × alíquota; adicional configurável acima de limite definido.
- `MVA_ST`: base ajustada por MVA; imposto interno sobre a base ajustada menos imposto próprio configurado.
- `DIFAL`: diferença entre alíquota interna e interestadual, com FCP e partilha opcionais.
- `ANTICIPATION_PARTIAL` e `ANTICIPATION_TOTAL`: base bruta ou ajustada por MVA e dedução interestadual parametrizadas.

## Controles

- Regra precisa existir no pacote ativo para competência e jurisdição.
- RBT12 é obrigatório no cálculo progressivo.
- Alíquotas, presunções, deduções, MVA, FCP, partilha e base de cálculo não são inferidas.
- Resultado guarda memória de cálculo por linha, componentes e total.
- Apuração inicia como `requires_review`; aprovação é etapa separada.

## Não incluído

Classificação automática de CFOP/NCM/CST sem revisão humana (a [análise por item](../../ANALISE_FISCAL.md) compara e sugere, mas não decide), importação XML fiscal, validação completa de crédito, regimes especiais, benefícios, obrigações acessórias e transmissão oficial ainda dependem de módulos/conectores próprios.
