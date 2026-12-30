# Regras de 2027

Pesquisa de 29/12/2026. Os rascunhos estão em [regras-2027](regras-2027) e valem para os pacotes de teste. Nenhum foi aprovado ou ativado. A equipe fiscal, a de pessoal, o Jurídico e o Compliance precisam validar antes do uso com clientes. A lista do que cada equipe decide está em [APROVACAO_2027.md](APROVACAO_2027.md).

## Calendário

| Período | Regime normal | Simples Nacional |
|---|---|---|
| Janeiro e fevereiro | PIS e Cofins continuam. CBS e IBS aparecem na nota só como teste, sem cobrança | O DAS continua. Falta ato do CGSN sobre a partilha |
| Março a dezembro | CBS de 10,4% e IBS de 0,1% (0,05% estadual e 0,05% municipal) | DAS com CBS e IBS na partilha |

O adiamento para 1º de março vem de um acordo homologado no STF em 21/12/2026, com efeito imediato. **O Plenário ainda precisa confirmar, sem data marcada.** Se ele mudar a decisão, os rascunhos e a trava do sistema para janeiro e fevereiro precisam ser refeitos.

## Rascunhos

| Arquivo | Conteúdo | O que impede o uso |
|---|---|---|
| `simples-jan-fev` | Anexos I e III até R$ 3,6 milhões, só com ICMS e ISS separados. DIFAL, antecipação, ICMS-ST, ISS retido e ICMS e ISS fora do DAS | Ato do CGSN sobre a partilha e anexo da produção própria |
| `simples-mar-dez` | Anexos I e III de 2027 e 2028, até R$ 4,8 milhões. DIFAL, antecipação, ICMS-ST, ISS retido e ICMS, ISS e IBS fora do DAS | Validação fiscal |
| `presumido-jan-fev` | IRPJ, CSLL, PIS de 0,65% e Cofins de 3% | Validação fiscal |
| `presumido-mar-dez` | IRPJ, CSLL, CBS e IBS | Validação fiscal |
| `real-jan-fev` | IRPJ, CSLL, PIS de 1,65% e Cofins de 7,6% | Definir quais serviços tomados são insumo |
| `real-mar-dez` | IRPJ, CSLL, CBS e IBS | Validação fiscal |
| `folha-geral` e `folha-sn` | IRRF das leis em vigor | Tabela do INSS de 2027 |

## Simples Nacional

- **Receita de 12 meses:** desde 2027, a soma termina dois meses antes da competência. Em março de 2027, vai de 02/2026 a 01/2027. A folha do fator R segue o mesmo período. A tela mostra os meses.
- **Produção própria:** passa do Anexo II para o Anexo I. O Anexo II fica só para produto da Zona Franca de Manaus com IPI mantido, sem regra no pacote.
- **Acima de R$ 3,6 milhões:** informe se ICMS, ISS e IBS ainda são recolhidos no DAS.
  - **Recolhidos no DAS:** esses tributos usam a alíquota efetiva da 5ª faixa, e os federais, a da 6ª.
  - **Fora do DAS:** só os federais entram. Use quando a empresa estiver impedida, mesmo que a receita de 12 meses seja menor. O ICMS, o ISS e o IBS são apurados à parte, como na próxima seção. A CBS continua no DAS.
- **Quando a empresa fica impedida:** no mês seguinte, se a receita do ano passar do limite em mais de 20%. No ano seguinte, se passar em até 20%. O sistema não decide isso sozinho.
- **ISS:** para em 5%, e o excesso vai para os outros tributos. A divisão na 6ª faixa precisa de confirmação fiscal.

## Simples: o que fica fora do DAS

| Situação | O que o sistema faz |
|---|---|
| Cliente reteve todo o ISS | Retira a parcela do ISS do DAS daquela nota |
| Venda com ICMS já pago por substituição (CSOSN 500) | Retira a parcela do ICMS do DAS daquele item |
| Compra de outro estado | Calcula o DIFAL, como tributo separado |
| Compra de outro estado com produto em substituição em SP, sem ICMS retido pelo fornecedor | Calcula a antecipação no lugar do DIFAL |
| Venda em que a empresa cobra ICMS-ST do cliente | Apura o ICMS-ST da nota, em guia própria. O ICMS da própria venda continua no DAS |
| Empresa impedida de recolher ICMS e ISS no DAS | Apura ICMS e ISS pela nota e IBS de 0,1% desde março. Dá crédito de ICMS e IBS nas compras e não calcula o DIFAL de compras |

- **Situação da empresa:** informe no painel se ICMS, ISS e IBS estão fora do DAS. O fechamento confere se o DAS e os outros tributos usaram a mesma situação e exige o que faltar.
- **IBS da empresa impedida:** a nota precisa da classificação tributária e da base de IBS e CBS. Nas compras, o crédito segue o regime do fornecedor, como no Presumido e no Real.
- **Crédito de IBS:** a LC 214, art. 47, § 9º, veda crédito a quem paga IBS e CBS no Simples. O pacote dá o crédito porque, nesse caso, o IBS é pago por fora. O Jurídico precisa confirmar.
- **Retenção parcial de ISS:** o cálculo para até a conferência.
- **Janeiro e fevereiro:** o desconto já funciona, porque a parcela de ICMS e de ISS é igual na tabela antiga e na nova.
- **Exportação, isenção e ISS fixo:** o desconto no DAS não é calculado.

### DIFAL nas compras

Em São Paulo, é a alíquota interna menos a interestadual, vezes o valor da compra. Vale para revenda, insumo, uso e consumo e ativo, mesmo que o fornecedor seja do Simples. O pagamento é em guia própria, até o fim do segundo mês depois da entrada.

- **Alíquota interestadual:** 12%, ou 4% para importados.
- **Alíquota interna:** 18%, a geral do estado, até alguém informar a do produto na revisão da nota. O painel avisa quantos itens usaram a geral.
- **Fica em zero, com aviso:** mercadoria com ICMS retido pelo fornecedor, isenta, imune, suspensa ou não tributada na origem. Confira a tributação em SP.
- **Produto em substituição em SP:** a antecipação já inclui o DIFAL, e os dois nunca somam na mesma compra.
- **Bahia:** tem regra própria. Veja [Bahia](#bahia).
- **Empresa do Simples de outro estado:** o cálculo para.
- **Venda a consumidor final de outro estado:** a SEFAZ/SP entende que o Simples não recolhe esse DIFAL.
- **Base legal:** o STF (Tema 1284) exige lei estadual, segundo o [acórdão reproduzido pelo TJGO](https://www.tjgo.jus.br/images/img/CCS/docs/Tema_1284_STF_1.pdf). O Jurídico precisa confirmar a cobrança.

### Antecipação nas compras

Vale para produto em substituição tributária em SP, comprado de outro estado sem ICMS retido para SP. O pagamento é em guia própria, até o fim do segundo mês depois da entrada.

`Antecipação = valor da compra × (1 + IVA-ST) × alíquota interna − ICMS do fornecedor`

- **IVA-ST:** quem revisa a nota informa o índice original da portaria. Zero confirma que o produto não está em substituição em SP.
- **IVA-ST ajustado:** o sistema calcula quando a alíquota interna é maior que a interestadual. Fornecedor do Simples usa o índice original.
- **Desconto:** o ICMS da nota. De fornecedor do Simples, é a alíquota interestadual sobre o valor da operação.
- **Preço final fixado:** informe o preço no lugar do IVA-ST.
- **Alíquota interna:** 18% até alguém informar a do produto. O painel avisa.
- **O cálculo para** quando a nota indica substituição, não traz ICMS retido e ninguém informou o IVA-ST.
- **O painel avisa** quando um item de outro estado tem CEST e está sem IVA-ST. Sem CEST e sem IVA-ST, o item fica em zero sem aviso no painel.
- **Não conferido:** lista de produtos, índice e data da portaria, e compra para industrialização, que é dispensada. Para insumo, informe zero.
- **Fora da base:** frete pago à parte, e IBS e CBS do fornecedor.
- **Empresa de SP impedida de usar o DAS:** sem regra. O crédito de ICMS para se o IVA-ST foi informado.
- **Mudança em 1º/04/2027:** alimentos e eletroeletrônicos, entre outros itens, saem da substituição em SP pela Portaria SRE 54/2026.

### ICMS-ST nas vendas

- **Valor:** o que foi cobrado do cliente na nota, com o FCP-ST.
- **Conferência:** o sistema refaz a conta pela base da nota e avisa se o valor não fecha. O aviso não bloqueia.
- **Falta o valor:** com CSOSN 201, 202 ou 203, ou CST 10, 30 ou 70, o cálculo para até alguém completar.
- **Venda para outro estado com ICMS-ST:** o cálculo para, porque o imposto é do estado de destino.
- **Não conferido:** venda que deveria ter ICMS-ST e saiu sem.

## CSLL

- **Alíquota:** 9%. Bancos, seguradoras e outras instituições financeiras têm alíquota maior, sem regra no pacote.
- **Presumido:** base de 12% da receita e de 32% nos serviços.
- **Real:** lucro ajustado, com compensação de base negativa limitada a 30%.
- **Receita acima de R$ 5 milhões por ano:** a presunção aumenta 20% sobre o excedente, no IRPJ desde janeiro e na CSLL desde março. Em janeiro e fevereiro, a CSLL usa 10%. O limite é aplicado por trimestre (R$ 1,25 milhão), sem ajuste entre trimestres. Há discussão judicial.
- **1º trimestre no Presumido:** o pacote de março usa 20% no trimestre inteiro. Confira à parte se a receita passar de R$ 1,25 milhão.

## Crédito nas compras, de março em diante

| Fornecedor | Crédito de CBS e IBS |
|---|---|
| Regime regular, ou Simples que optou por pagar CBS e IBS por fora | Integral |
| Simples Nacional | O valor destacado na nota |
| MEI | Nenhum |
| Opção pendente ou regime não informado | O cálculo para até a revisão |

O regime vem da própria nota. Se a nota do Simples não trouxer o valor, informe na revisão do documento, com justificativa. O sistema não confere o pagamento, que também é condição para o crédito.

## ICMS

O pacote usa o valor da nota e confere se a alíquota existe na lei. Ele não escolhe alíquota sozinho.

| Operação | O que o pacote aceita |
|---|---|
| Venda dentro de SP | 7%, 12%, 18%, 20%, 25% ou 30% |
| Venda para Sul e Sudeste, menos ES | 12%, ou 4% em importados |
| Venda para Norte, Nordeste, Centro-Oeste e ES | 7%, ou 4% em importados |
| Compra de fornecedor do regime normal | Crédito do ICMS destacado |
| Compra de fornecedor do Simples | Crédito que a nota permite aproveitar |
| Compra com substituição, isenta ou não tributada | Sem crédito |

- **Outros estados:** o pacote aceita a alíquota geral do estado da empresa e a interestadual. Veja a tabela abaixo.
- **Alíquota do produto:** a conferência não diz se 12% ou 18% é o certo para a mercadoria. Móveis da posição 9403, por exemplo, usam 12% dentro de SP.
- **ICMS-ST, DIFAL e FCP:** aparecem em aviso e na memória de cálculo, fora do total. O recolhimento é conferido à parte.
- **Compras:** toda compra é tratada como revenda ou insumo. Uso e consumo só dá crédito em 2033. Ativo imobilizado e saída isenta exigem ajuste.
- **Ajustes da apuração:** não são somados. O saldo credor passa de um mês para o outro.
- **IBS e CBS na base:** a SEFAZ/SP entende que entram quando forem exigíveis. Há discussão judicial. O pacote usa a base da nota.

### Empresas de outros estados

Alíquota geral em 01/01/2027, pesquisada em 30/12/2026. **A equipe fiscal precisa validar cada estado antes do uso.** Produto com outra alíquota exige informar na revisão da nota, com a base legal.

| Alíquota | Estados |
|---|---|
| 17% | ES, MS (até 10/03/2027), MT, RS, SC |
| 18% | AP, MG, SP |
| 19% | AC, GO, PA, SE |
| 19,5% | PR, RO |
| 20% | AM, CE, DF, PB, RJ, RN, RR, TO |
| 20,5% | AL, BA, PE |
| 22,5% | PI |
| 23% | MA |

- **Interestadual:** 12% na regra geral, 7% do Sul e do Sudeste (menos ES) para o Norte, o Nordeste, o Centro-Oeste e o ES, e 4% para importados ([Resolução 22/1989](https://www2.camara.leg.br/legin/fed/ressen/1989/resolucao-22-19-maio-1989-481183-publicacaooriginal-1-pl.html) e [Resolução 13/2012](https://www.planalto.gov.br/ccivil_03/_ato2011-2014/2012/congresso/rsf-13-2012.htm)). A resolução não cita o ES como exceção de forma expressa; é a leitura corrente.
- **MS:** sobe para 19% em 11/03/2027 ([Lei 6.666/2026](https://assets.imprensaoficial.ms.gov.br/public/prd/Diario%20Oficial/2026/12/11/DO12357_11_12_2026.pdf)). O cálculo usa a data da nota.
- **SE:** um projeto aprovado leva a 20,5% em 01/04/2027. Não encontramos a sanção.
- **SC:** aceita também 12%, usada quando o comprador é contribuinte.
- **AL, RJ e SE:** o fundo de combate à pobreza é cobrado à parte e fica fora do total. No AM, o alcance do fundo não foi confirmado.
- **Só com fonte de terceiros:** MA, PI, PR, RO, RR, RS e TO. Em MT, o texto oficial encontrado é antigo.

## Bahia

Pesquisa de 30/12/2026 na Lei 7.014/1996 e no RICMS (Decreto 13.780/2012). O destino da compra decide o tributo. Informe na revisão da nota, ou o sistema lê o CFOP de entrada.

| Compra de outro estado para | Antecipação | DIFAL | Crédito de ICMS da nota |
|---|---|---|---|
| Revenda | Parcial, ou total se o produto está em substituição | Não | Sim. Na antecipação total, não |
| Insumo da industrialização | Não | Não | Sim |
| Uso e consumo | Não | Sim | Não |
| Ativo imobilizado | Não | Sim. O Simples é dispensado | Fora da apuração, em 48 parcelas |

- **Antecipação parcial:** `valor da compra × alíquota interna − ICMS da origem`, sem margem. No Simples, o desconto é a alíquota interestadual. Em R$ 1.000,00 a 20,5%: R$ 135,00 vindo de SP e R$ 85,00 vindo de GO.
- **Pagamento no prazo:** a empresa do Simples tem desconto de 20%. O painel mostra os dois valores, e a apuração guarda o cheio.
- **Crédito da antecipação parcial:** no regime normal, o valor pago vira crédito de ICMS no mês do pagamento. Aprove a apuração e registre a data e o valor em **Apuração de tributos → Antecipação parcial**, sem juros nem multa. O registro pode ser desfeito enquanto o mês do pagamento estiver aberto. O ORBE não faz o pagamento.
- **Lançamento contábil do crédito:** depois de registrar o pagamento, abra **Contábil → Integração** no mês do pagamento. Escolha a conta de ICMS a recuperar (débito) e a conta em que a antecipação foi lançada (crédito). Outra pessoa aprova, e o Contábil não fecha o mês com crédito sem lançamento postado. Para desfazer o pagamento, estorne antes o lançamento.
- **Antecipação total:** usa a margem da Bahia, com ajuste pela alíquota da origem. Informe a margem original na revisão.
- **DIFAL no regime normal:** base dupla, `(valor − ICMS da origem) ÷ (1 − alíquota interna) × diferença de alíquotas`. Em R$ 1.000,00 vindo de GO, dá R$ 94,09. Outra leitura da lei dá R$ 106,92.
- **DIFAL no Simples:** base simples, só em uso e consumo.
- **Empresa impedida de usar o DAS:** segue a regra do regime normal.
- **Compra sem destino informado:** é tratada como revenda, com aviso.
- **Alíquotas:** 20,5% na regra geral. Cosméticos e refrigerantes somam 2% de fundo de pobreza, e outros produtos têm alíquota própria. Na compra, informe a alíquota com o fundo.
- **Desde 01/01/2027:** pneus, câmaras de ar e água mineral saem da substituição e passam para a antecipação parcial.

**Para a equipe fiscal e o Jurídico confirmarem:**

- O método do DIFAL no regime normal e a base no Simples.
- O desconto quando o fornecedor é do Simples e o comprador é do regime normal.
- IPI e frete na base da antecipação parcial.
- IBS e CBS na base do ICMS da Bahia.
- O crédito do estoque de pneus e água mineral.

### Carga menor de alguns produtos

O RICMS reduz a base de alguns produtos nas vendas dentro da Bahia. A mesma carga vale na antecipação parcial (art. 268, § 3º), menos a de bares e restaurantes. **O sistema sugere pela NCM, e a carga só vale depois que alguém confirma na revisão da nota.**

| Carga | Produtos com busca por NCM | Artigo |
|---|---|---|
| 12% | Fios, arames, telas e pregos de ferro ou aço | 266, II |
| 4% | Barrilha | 266, XLIX |
| 12% | Empilhadeiras, escavadeiras, tratores de esteira e partes | 268, XVI |
| 7% | Pavimentadora e fresadora | 268, XLI |
| 12% | Fios sintéticos e telas para pneus | 268, XLIV |
| 9% | Lentes, armações e óculos, até 31/12/2028 e com credenciamento | 268, XLVI |
| 10% | Borracha GEB | 268, LVIII |
| 12% | Peixes, menos salmão, atum, bacalhau e outros | 268, LXIX |

Outros 11 benefícios aparecem só para consulta em **Catálogo fiscal → ICMS e ISS → BA**, porque não têm NCM no decreto ou dependem de quem vende. A lista não cobre todos os benefícios do RICMS.

- **Exemplo:** pregos de R$ 1.000,00 vindos de SP pagam R$ 135,00 de antecipação. Com a carga de 12% confirmada, R$ 50,00.
- **Crédito da compra:** nos produtos do art. 268, fica limitado à carga da venda (§ 1º). O sistema avisa, mas não faz o estorno.
- **DIFAL:** a carga menor não é sugerida, porque o RICMS só cita a antecipação parcial.
- **Alíquota fora da tabela:** é aceita com justificativa, e o painel avisa.

### Empresas de teste da Bahia

`node scripts/seed-bahia.mjs` simula a carga de três empresas fictícias (Salvador, Feira de Santana e Camaçari), com notas de janeiro e fevereiro de 2027. Use `--apply` para gravar no banco local. `node scripts/check-sieg-disposable.mjs --bahia` testa os dois meses até o fechamento fiscal em uma cópia temporária do banco.

## Tabela de ICMS e ISS

Fica em **Fiscal → Catálogo fiscal → ICMS e ISS**, com a fonte de cada alíquota. Os dados estão em `apps/web/public/fiscal/local-rates.json`.

| Parte | Cobertura | Efeito no cálculo |
|---|---|---|
| ICMS | 27 estados, com data de início e fim | Entra nos rascunhos. Alíquota fora da tabela bloqueia até a revisão |
| ISS | 417 municípios da Bahia | Só gera aviso. O valor vem da nota |

**Origem do ISS:** 410 municípios vêm do cadastro nacional da NFS-e, de 03/09/2026. Salvador, Camaçari, Juazeiro, Eunápolis, Porto Seguro e Cruz das Almas vêm da lei municipal, e Aporá não foi localizado. Fora Salvador, não foi verificado se há lei mais nova.

**Leis procuradas sem sucesso:** Feira de Santana, Vitória da Conquista, Lauro de Freitas, Itabuna, Ilhéus, Jequié, Teixeira de Freitas, Simões Filho, Paulo Afonso e Luís Eduardo Magalhães. Peça a tabela vigente às prefeituras. Em Barreiras e Alagoinhas, a lei encontrada é antiga; ficou o cadastro, com a divergência anotada.

- **O cadastro não é a lei.** Em Salvador, ele traz 5% em tudo, e a lei tem serviços a 2% e 3%. Dos 410 municípios, a maioria tem uma alíquota só, o que pode ser preenchimento padrão.
- **"Mais comum":** o cadastro não informa uma alíquota geral. A tabela mostra a mais frequente.
- **Município da nota:** a conferência usa o local onde o ISS é devido. Notas importadas antes desta versão podem não ter esse dado.

### Quando uma alíquota de ICMS mudar

1. Altere o estado em `local-rates.json`, com data, base legal e endereço da fonte.
2. Gere os rascunhos de novo e simule:

```powershell
node scripts/build-2027-drafts.mjs
```

```powershell
node scripts/prepare-2027.mjs
```

3. Se a versão já estiver ativa, crie uma nova. Outra pessoa precisa aprovar.

### Quando o ISS mudar

Baixe a planilha na [página da NFS-e](https://www.gov.br/nfse/pt-br/biblioteca/aliquotas), extraia e informe o caminho do arquivo da Bahia. Municípios com fonte na lei não são trocados. Reinicie a API para o aviso usar a tabela nova.

```powershell
node scripts/update-iss.mjs C:\caminho\BA.csv
```

## IPI

- **Vendas:** usa o valor da nota. Em janeiro e fevereiro, venda de produção própria sem IPI e sem CST de isenção para o cálculo até a revisão. O pacote não confere a alíquota da TIPI.
- **Compras:** o crédito vale só para insumo da industrialização. O sistema decide pelo CFOP de entrada. Quando a nota traz o CFOP do fornecedor, a revisão pergunta. Fornecedor do Simples não gera crédito ([RIPI, arts. 226 e 228](https://www.planalto.gov.br/ccivil_03/_ato2007-2010/2010/decreto/d7212.htm)).
- **De março em diante:** o IPI fica zerado, exceto para produtos da Zona Franca de Manaus (LC 214/2025, art. 454). O pacote não confere essa lista.

## Saldo credor de um mês para o outro

Vale para ICMS, IPI, PIS, Cofins, CBS e IBS. O crédito que sobra reduz o imposto do mês seguinte. O painel mostra saldo anterior, débitos, créditos, valor a pagar e saldo seguinte.

- **Saldo inicial:** informe em **Configurações de cálculo → Saldo credor inicial** se a empresa já tinha crédito antes do ORBE.
- **Mês anterior aberto:** o saldo aparece como provisório, e o fechamento pede para fechar antes o mês anterior.
- **Mês fechado:** o saldo não muda. Uma diferença posterior entra no próximo mês aberto.
- **CBS e IBS:** o saldo começa em março de 2027.
- **PIS e Cofins:** a sobra depois de fevereiro pode ser compensada com a CBS (LC 214/2025, art. 378), mas o sistema só avisa. A regra para passar o crédito adiante precisa de confirmação fiscal.
- **Por estabelecimento:** CBS e IBS são apurados pela empresa inteira na lei. O ORBE ainda soma só o estabelecimento.
- **Contábil:** o lançamento da compensação não é automático, e os totais da carteira mostram só o mês.

## ISS

- **Serviço prestado:** valor da nota menos o ISS retido pelo cliente.
- **Serviço tomado:** só o ISS retido do prestador, que a empresa recolhe. Vale também no Simples.
- **Alíquota:** entre 2% e 5%. Os subitens 7.02, 7.05 e 16.01 podem ficar abaixo do mínimo.
- **Municípios da Bahia:** o painel compara com a [tabela](#tabela-de-icms-e-iss) e avisa quando a alíquota é outra.
- **Na capital paulista:** serviços do item 1, como desenvolvimento de sistemas, usam 2,9%, menos o subitem 1.09. O sistema não confere essa alíquota.
- **Sem ISS:** imunidade, exportação e não incidência são lidas da nota.
- **Retenção obrigatória:** a empresa pode dever o ISS mesmo sem retenção na nota. O pacote não verifica isso.
- **ISS fixo de sociedades profissionais:** sem regra.

## Travas

- **Folha:** os limites do INSS estão vazios, e o sistema recusa a aprovação. A portaria costuma sair em janeiro. Não use estimativas.
- **CBS e IBS em janeiro e fevereiro:** o sistema não registra apuração.
- **Simples em janeiro e fevereiro:** o cálculo para acima de R$ 3,6 milhões e na venda de produção própria. Nos dois casos, o valor depende de definição ainda não publicada.
- **Simples acima de R$ 4,8 milhões:** o cálculo para, para revisão da permanência no regime.

## Ainda sem regra

- Imposto Seletivo e IPI da importação.
- DIFAL e antecipação fora de SP e da Bahia. No Simples, o cálculo para. No Presumido e no Real, inclusive em SP, o sistema não calcula nem avisa.
- Na Bahia: benefícios que dependem de quem vende, estorno do crédito nos produtos do art. 268 e crédito de ativo em 48 parcelas.
- No Simples: antecipação da empresa de SP impedida de usar o DAS, ICMS-ST para outro estado e estoque na mudança de regime ou de lista.
- CSLL de instituições financeiras e presunção de 38,4%.
- Início de atividade no Simples, com receita proporcional.

## Folha: o que muda além das tabelas

- **Salário mínimo:** R$ 1.743,00 desde 1º/01/2027.
- **Horas extras:** o divisor é 210 na jornada de 42 horas semanais e 200 na de 40 horas. O decreto do salário mínimo usa 200 a partir de 16/12/2027. Rubricas de hora extra precisam de `hourlyDivisors`.

## Fontes

| Tema | Fonte | Oficial |
|---|---|---|
| CBS de referência de 10,5% | [Resolução do Senado 61/2026](https://www2.camara.leg.br/legin/fed/ressen/2026/resolucao-61-10-dezembro-2026-800467-publicacaooriginal-182479-pl.html) | Sim |
| Redução de 0,1 ponto na CBS e alíquotas do IBS | [LC 214/2025, arts. 344 e 347](https://www.planalto.gov.br/ccivil_03/leis/lcp/lcp214.htm) | Sim |
| Janeiro e fevereiro | [Comunicado da Receita e do Comitê Gestor](https://www.gov.br/fazenda/pt-br/canais_atendimento/imprensa/notas-conjuntas/comite-gestor-do-IBS-e-receita-federal-emitem-comunicado-conjunto-sobre-adiamento-da-reforma-tributaria) | Sim |
| Acordo no STF | [Voto do relator](https://cfc.org.br/wp-content/uploads/2026/12/STF_ADI-8053-Ref_Voto_Relator_Toffoli_2026-12-21.pdf) | Documento do STF em site de terceiro |
| Referendo pendente | [Atlas Público](https://atlaspublico.com.br/stf/noticias/toffoli-homologa-acordo-e-adia-para-1-de-marco-de-2027-a-113337) | Não |
| Anexos do Simples | [Resolução CGSN 196/2026](https://www.in.gov.br/web/dou/-/resolucao-cgsn-n-196-de-16-de-novembro-de-2026-745832719) | Sim |
| Sublimite, receita de 12 meses e anexo da produção própria | [Resolução CGSN 190/2026](https://normasinternet2.receita.fazenda.gov.br/#/consulta/externa/152832) | Sim |
| CSLL | [Lei 7.689](https://www.planalto.gov.br/ccivil_03/leis/l7689.htm), [Lei 9.249](https://www.planalto.gov.br/ccivil_03/leis/l9249.htm) e [Lei 9.065](https://www.planalto.gov.br/ccivil_03/leis/l9065.htm) | Sim |
| Acréscimo na presunção | [LC 224/2025](https://www.planalto.gov.br/ccivil_03/leis/lcp/lcp224.htm) e [LC 239/2026](https://www.planalto.gov.br/ccivil_03/leis/lcp/lcp239.htm) | Sim |
| Crédito de fornecedor do Simples | [LC 214/2025, art. 47](https://www.planalto.gov.br/ccivil_03/leis/lcp/lcp214.htm) e [Resolução CGSN 196/2026](https://www.in.gov.br/web/dou/-/resolucao-cgsn-n-196-de-16-de-novembro-de-2026-745832719) | Sim |
| Campos do Simples na NF-e (NT 2026.005) | [Inventti](https://inventti.com.br/reforma-tributaria-nt-2026-005-v1-00-novos-campos-do-simples-nacional-na-nf-e-e-nfc-e/) e [TecnoSpeed](https://blog.tecnospeed.com.br/nt-2026-005-nfe-simples-nacional/) | Não. O texto oficial não abriu na pesquisa |
| DIFAL nas compras do Simples | [LC 123/2006, art. 13](https://www.planalto.gov.br/ccivil_03/leis/lcp/lcp123.htm), [RICMS/SP, art. 115](https://legislacao.fazenda.sp.gov.br/Paginas/art115.aspx) e [Resposta à Consulta 33961/2026](https://legislacao.fazenda.sp.gov.br/Paginas/RC33961_2026.aspx) | Sim |
| Antecipação do ICMS | [RICMS/SP, art. 426-A](https://legislacao.fazenda.sp.gov.br/Paginas/art426a.aspx) e [Resposta à Consulta 34183/2026](https://legislacao.fazenda.sp.gov.br/Paginas/RC34183_2026.aspx) | Sim |
| IVA-ST ajustado e original | [Portaria SRE 59/2023](https://legislacao.fazenda.sp.gov.br/Paginas/Portaria-SRE-59-de-2023.aspx) e [Resposta à Consulta 28293/2023](https://legislacao.fazenda.sp.gov.br/Paginas/RC28293_2023.aspx) | Sim |
| ICMS-ST do substituto no Simples | [Resolução CGSN 140/2018, art. 28](https://normasinternet2.receita.fazenda.gov.br/#/consulta/externa/92278) e [RICMS/SP, art. 268](https://legislacao.fazenda.sp.gov.br/Paginas/art268.aspx) | Sim |
| Produtos que saem da substituição | [Portaria SRE 54/2026](https://legislacao.fazenda.sp.gov.br/Paginas/Portaria-SRE-54-de-2026.aspx) | Sim |
| IBS da empresa impedida | [LC 123/2006, art. 13-A, na redação da LC 214/2025](https://www.planalto.gov.br/ccivil_03/leis/lcp/lcp214.htm) e [Resolução CGSN 190/2026, art. 12](https://normasinternet2.receita.fazenda.gov.br/#/consulta/externa/152832) | Sim |
| ISS retido e substituição no DAS | [LC 123/2006, art. 18, § 4º-A](https://www.planalto.gov.br/ccivil_03/leis/lcp/lcp123.htm) e [Resposta à Consulta 33951/2026](https://legislacao.fazenda.sp.gov.br/Paginas/RC33951_2026.aspx) | Sim |
| Resolução CGSN 199/2026 | [Resumo da Senior](https://documentacao.senior.com.br/exigenciaslegais/noticias/federal/2026/2026-12-23-simples-nacional-resolucao-cgsn-no-199-2026-novas-regras-para-cbs-ibs-gov-br-e-anexos-i-e-v) | Não. Muda o Anexo I só em 2029 e o Anexo V, que os rascunhos não usam |
| ICMS, antecipação e DIFAL na Bahia | [Lei 7.014/1996](https://mbusca.sefaz.ba.gov.br/DITRI/leis/leis_estaduais/legest_1996_7014_icmscomnotas.pdf), [RICMS](https://mbusca.sefaz.ba.gov.br/DITRI/normas_complementares/decretos/decreto_2012_13780_ricms_texto_2021.pdf) e [Decreto 24.942/2026](https://mbusca.sefaz.ba.gov.br/DITRI/normas_complementares/decretos/decreto_2026_24942.pdf) | Sim |
| ISS na Bahia | [Cadastro da NFS-e nacional](https://www.gov.br/nfse/pt-br/biblioteca/aliquotas) | Sim, mas não substitui a lei municipal |
| Alíquotas de ICMS em SP | [RICMS/SP, arts. 52 a 56-C](https://legislacao.fazenda.sp.gov.br/Paginas/art052.aspx) | Sim |
| Crédito de ICMS | [LC 87/1996](https://www.planalto.gov.br/ccivil_03/leis/lcp/lcp87.htm) e [RICMS/SP, art. 63, XI](https://legislacao.fazenda.sp.gov.br/Paginas/art063.aspx) | Sim |
| IBS e CBS na base do ICMS | [SEFAZ/SP, Resposta à Consulta 40123/2026](https://legislacao.fazenda.sp.gov.br/Paginas/RC40123_2026.aspx) | Sim |
| ISS | [LC 116/2003](https://www.planalto.gov.br/ccivil_03/leis/lcp/lcp116.htm) e [Lei 13.701/2003 de São Paulo](https://legislacao.prefeitura.sp.gov.br/leis/lei-13701-de-24-de-dezembro-de-2003/consolidado) | Sim |
| Códigos de ISS na NFS-e | [Manual de integração usado em Duque de Caxias](https://portalcontribuinte.duquedecaxias.rj.gov.br/pdfs/NFS/DocumentacaoNFSePadraoNacional.pdf) | Página de prefeitura. O leiaute nacional não foi conferido |
| PIS e Cofins | [Lei 9.715](https://www.planalto.gov.br/ccivil_03/leis/l9715.htm), [Lei 9.718](https://www.planalto.gov.br/ccivil_03/leis/l9718.htm), [Lei 10.637](https://www.planalto.gov.br/ccivil_03/leis/2002/l10637.htm) e [Lei 10.833](https://www.planalto.gov.br/ccivil_03/leis/2003/l10.833.htm) | Sim |
| IRRF mensal | [Lei 11.482](https://www.planalto.gov.br/ccivil_03/_ato2007-2010/2007/lei/l11482.htm) e [Lei 15.270](https://www.planalto.gov.br/ccivil_03/_ato2023-2026/2025/lei/l15270.htm) | Sim |
| Salário mínimo | [Decreto 13.219/2026](https://www.planalto.gov.br/ccivil_03/_ato2023-2026/2026/decreto/d13219.htm) | Sim |
| Divisor de horas | [Decreto 13.173/2026](https://www.planalto.gov.br/ccivil_03/_ato2023-2026/2026/decreto/d13173.htm) | Sim |

## Como testar e gravar

```powershell
node scripts/prepare-2027.mjs
```

O comando aprova, ativa e calcula dentro de uma transação que é sempre desfeita. Com `--apply`, ele grava só os rascunhos no banco local. A aprovação e a ativação continuam manuais, por pessoas diferentes do autor.
