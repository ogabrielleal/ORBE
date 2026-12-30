# Análise fiscal por item

O ORBE compara os códigos de cada item da nota, aponta incoerências com a fonte legal e reaproveita decisões que duas pessoas já conferiram. As regras são determinísticas: a mesma nota, com as mesmas tabelas e decisões, produz o mesmo resultado. Nenhuma descrição é enviada a serviço externo.

A análise vale para NF-e, NFC-e e CF-e. Ela é obrigatória para validar documentos sincronizados pelo SIEG. Nos importados manualmente e ainda não validados, serve de apoio.

## Como usar

1. Em **Fiscal → Documentos e lotes**, abra a nota e escolha **Revisar itens**.
2. Clique em um item. O popup mostra os códigos, as correções no formato "de → para" e a **Conferência entre códigos**, com a fonte de cada ponto.
3. Corrija ou justifique. **Incoerência** indica códigos que não combinam. **Confirmar** indica algo que depende de um fato fora da nota.
4. Marque **Lembrar nos próximos documentos** para propor a decisão como padrão daquele produto.
5. Outra pessoa abre **Fiscal → Catálogo fiscal → Decisões salvas** e aprova ou rejeita. Quem propôs não pode aprovar.

Depois da aprovação, a próxima nota igual já vem com a correção preenchida. A pessoa responsável ainda valida a nota.

## Corrigir ou editar uma nota

Abra a nota em **Documentos e lotes** e escolha **Corrigir e validar** ou **Editar dados da nota**. Também dá para começar pelo botão **Corrigir e validar** da rotina. A lista mostra primeiro as notas que aguardam conferência e depois as já conferidas.

- **O que pode ser editado:** descrição, código, unidade, quantidade, natureza, códigos fiscais, valor do item, bases e impostos. A soma dos itens precisa continuar igual ao total.
- **O que não muda:** chave, data, participantes, total da nota e o XML original.
- **Nota já validada ou rejeitada:** exige justificativa. O histórico guarda o valor anterior, o novo e quem alterou.
- **Quando é recusado:** mês fechado, nota cancelada ou mês com apuração. Devolva a apuração para correção antes.

**Destino da compra:** nas entradas, informe se é revenda, insumo, uso e consumo ou ativo. Isso define crédito de ICMS, antecipação e DIFAL. Na Bahia, veja as [regras do estado](REGRAS_2027.md#bahia).

## Quando a decisão é reutilizada

Todas as condições precisam ser iguais: empresa, produto (GTIN ou código interno), descrição, modelo do documento, natureza da operação, regime, UFs de origem e destino e códigos informados na nota (os mesmos de antes ou já corrigidos). Nas compras, o fornecedor também faz parte da identificação.

Se uma condição mudar, a decisão não é aplicada e a tela informa o que mudou. Uma incoerência ou um alerta novo também devolve o item para revisão. A validade termina em 31/12 do ano da nota, porque as regras da reforma mudam ao longo da transição. A decisão pode ser encerrada antes, com motivo.

## Descrições abreviadas

O sistema reconhece abreviações como `CANETA ESF AZUL` ao comparar com os exemplos aprovados e com a tabela da NCM. Uma única palavra abreviada não basta. Quando a abreviação combina com mais de um produto, não há sugestão. Descrições como `PEÇA DIV` precisam de informação do cliente.

## O que é comparado

| Assunto | Conferência |
|---|---|
| CFOP | Existência na tabela, entrada ou saída, operação interna, interestadual ou exterior, uso em cupom, devolução e substituição tributária |
| Regime | CST ou CSOSN compatível com o regime do emitente |
| NCM | Existência, vigência e coerência com a descrição |
| CEST | Existência, correspondência com a NCM e ausência em operação com substituição tributária |
| IBS e CBS | Presença, combinação de CST e cClassTrib, vigência, modelo do documento e anexos ligados à NCM |
| GTIN | Dígito verificador |

## Tabelas

`apps/web/public/fiscal/codes.json` reúne 647 CFOP e 1.054 CEST publicados pelo Confaz. Para atualizar, execute na raiz e revise a diferença antes de publicar:

```powershell
node scripts/update-fiscal-codes.mjs
```

NCM e cClassTrib usam as [referências locais do catálogo](FISCAL_PESSOAL_AUTOMACOES.md#atualizar-as-referências-locais).

## Limites

- A análise mostra incoerências. Ela não prova que a classificação está correta.
- Corrigir no ORBE não altera a nota emitida. Avalie com o cliente se cabe carta de correção, nota complementar ou outra regularização.
- Benefícios fiscais, alíquotas e regras próprias de cada UF não são conferidos.
- O GTIN não é consultado no cadastro nacional, porque o serviço exige certificado digital.
- A equipe fiscal precisa validar as regras antes do uso com clientes reais.

## Instalação e teste

A função usa a migração `028_product_decisions`. Aplique com `pnpm db:migrate` antes de iniciar a nova versão da API.

```powershell
node scripts/check-sieg-disposable.mjs --memory
```

O teste copia a base local para um PostgreSQL temporário e confere proposta, segunda aprovação, reutilização, mudança de condição, encerramento e isolamento entre empresas e escritórios.
