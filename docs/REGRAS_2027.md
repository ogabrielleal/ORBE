# Regras de 2027

Pesquisa de 29/12/2026. Os rascunhos estão em [regras-2027](regras-2027) e valem para os pacotes de teste. Nenhum foi aprovado ou ativado. A equipe fiscal, a de pessoal, o Jurídico e o Compliance precisam validar antes do uso com clientes.

## Calendário

| Período | Regime normal | Simples Nacional |
|---|---|---|
| Janeiro e fevereiro | PIS e Cofins continuam. CBS e IBS aparecem na nota só como teste, sem cobrança | O DAS continua. Falta ato do CGSN sobre a partilha |
| Março a dezembro | CBS de 10,4% e IBS de 0,1% (0,05% estadual e 0,05% municipal) | DAS com CBS e IBS na partilha |

O adiamento para 1º de março vem de um acordo homologado no STF em 21/12/2026, com efeito imediato. **O Plenário ainda precisa confirmar, sem data marcada.** Se ele mudar a decisão, os rascunhos e a trava do sistema para janeiro e fevereiro precisam ser refeitos.

## Rascunhos

| Arquivo | Conteúdo | O que impede o uso |
|---|---|---|
| `simples-jan-fev` | Anexos I e III até R$ 3,6 milhões, sem divisão por tributo | Ato do CGSN sobre a partilha e anexo da produção própria |
| `simples-mar-dez` | Anexos I e III de 2027 e 2028, até R$ 4,8 milhões | Validação fiscal |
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
  - **Fora do DAS:** só os federais entram. Use quando a empresa estiver impedida, mesmo que a receita de 12 meses seja menor. A apuração de ICMS, ISS e IBS que saem do DAS não está no pacote.
- **Quando a empresa fica impedida:** no mês seguinte, se a receita do ano passar do limite em mais de 20%. No ano seguinte, se passar em até 20%. O sistema não decide isso sozinho.
- **ISS:** para em 5%, e o excesso vai para os outros tributos. A divisão na 6ª faixa precisa de confirmação fiscal.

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

- **Só São Paulo:** empresa de outra UF fica bloqueada e precisa das alíquotas do próprio estado.
- **Alíquota do produto:** a conferência não diz se 12% ou 18% é o certo para a mercadoria. Móveis da posição 9403, por exemplo, usam 12% dentro de SP.
- **ICMS-ST, DIFAL e FCP:** aparecem em aviso e na memória de cálculo, fora do total. O recolhimento é conferido à parte.
- **Compras:** toda compra é tratada como revenda ou insumo. Uso e consumo só dá crédito em 2033. Ativo imobilizado e saída isenta exigem ajuste.
- **Saldo credor do mês anterior e ajustes:** não são somados.
- **IBS e CBS na base:** a SEFAZ/SP entende que entram quando forem exigíveis. Há discussão judicial. O pacote usa a base da nota.

## ISS

- **Serviço prestado:** valor da nota menos o ISS retido pelo cliente.
- **Serviço tomado:** só o ISS retido do prestador, que a empresa recolhe. Vale também no Simples.
- **Alíquota:** entre 2% e 5%. Os subitens 7.02, 7.05 e 16.01 podem ficar abaixo do mínimo.
- **Na capital paulista:** serviços do item 1, como desenvolvimento de sistemas, usam 2,9%, menos o subitem 1.09. O pacote não confere a alíquota de cada município.
- **Sem ISS:** imunidade, exportação e não incidência são lidas da nota.
- **Retenção obrigatória:** a empresa pode dever o ISS mesmo sem retenção na nota. O pacote não verifica isso.
- **ISS fixo de sociedades profissionais:** sem regra.

## Travas

- **Folha:** os limites do INSS estão vazios, e o sistema recusa a aprovação. A portaria costuma sair em janeiro. Não use estimativas.
- **CBS e IBS em janeiro e fevereiro:** o sistema não registra apuração.
- **Simples em janeiro e fevereiro:** o cálculo para acima de R$ 3,6 milhões e na venda de produção própria. Nos dois casos, o valor depende de definição ainda não publicada.
- **Simples acima de R$ 4,8 milhões:** o cálculo para, para revisão da permanência no regime.

## Ainda sem regra

- IPI e Imposto Seletivo.
- ICMS de empresas de outros estados.
- No Simples: ICMS e ISS que saem do DAS, DIFAL, antecipação e desconto do ISS retido pelo cliente.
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
