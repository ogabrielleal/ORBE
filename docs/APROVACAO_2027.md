# Aprovação das regras de 2027

Situação em 30/12/2026: há 8 rascunhos prontos e nenhum gravado, aprovado ou ativado. **Os pacotes ativos vencem em 31/12/2026. Até a ativação dos novos, os cálculos de janeiro ficam bloqueados.**

Os rascunhos usam os códigos dos pacotes de teste. Esta lista não substitui parecer formal. As regras, contas e fontes estão em [REGRAS_2027.md](REGRAS_2027.md).

## O que pode seguir primeiro

| Rascunho | Vigência | Tributos | Situação |
|---|---|---|---|
| `presumido-jan-fev` | 01/01 a 28/02 | IRPJ, CSLL, PIS, Cofins, ICMS, IPI, ISS, DIFAL e antecipação | Pronto para revisão |
| `real-jan-fev` | 01/01 a 28/02 | IRPJ, CSLL, PIS, Cofins, ICMS, IPI, ISS, DIFAL e antecipação | Depende do item F1 |
| `simples-jan-fev` | 01/01 a 28/02 | DAS, ICMS, ISS, ICMS-ST, DIFAL e antecipação | Depende dos itens F2 e F3 |
| `presumido-mar-dez` | 01/03 a 31/12 | IRPJ, CSLL, CBS, IBS, ICMS, IPI, ISS, DIFAL e antecipação | Pronto para revisão, com prazo até fevereiro |
| `real-mar-dez` | 01/03 a 31/12 | IRPJ, CSLL, CBS, IBS, ICMS, IPI, ISS, DIFAL e antecipação | Pronto para revisão, com prazo até fevereiro |
| `simples-mar-dez` | 01/03 a 31/12 | DAS, IBS, ICMS, ISS, ICMS-ST, DIFAL e antecipação | Pronto para revisão, com prazo até fevereiro |
| `folha-geral` e `folha-sn` | 01/01 a 31/12 | INSS, IRRF e FGTS | Bloqueado pelo item P1 |

## Decisões que impedem a ativação

| Nº | Decisão | Quem decide | Efeito |
|---|---|---|---|
| F1 | Quais serviços tomados dão crédito de PIS e Cofins no Lucro Real | Fiscal | Sem regra, serviço tomado em janeiro e fevereiro não é calculado |
| F2 | Como fica a partilha do DAS em janeiro e fevereiro. Falta ato do CGSN | Fiscal | O valor total não muda. Acima de R$ 3,6 milhões, o cálculo para |
| F3 | Anexo da venda de produção própria no Simples em janeiro e fevereiro | Fiscal | Essa venda não é calculada |
| P1 | Tabela do INSS de 2027. Costuma sair em janeiro | Pessoal | O sistema recusa a aprovação da folha com os limites vazios |
| J1 | Efeito do adiamento da CBS e do IBS para 01/03/2027. O Plenário do STF ainda precisa confirmar | Jurídico | Se mudar, os rascunhos e a trava de janeiro e fevereiro precisam ser refeitos |

## Equipe fiscal

**Geral**

- [ ] Forma de apuração do Lucro Real de cada empresa: trimestral ou anual. O fechamento ainda não exige o IRPJ nesse regime.
- [ ] CSLL do Presumido no 1º trimestre: 10% até fevereiro e 20% desde março. O pacote de março usa 20% em tudo.
- [ ] Divisão do ISS que passa de 5% entre os outros tributos, na última faixa do Simples.
- [ ] Campos do Simples na NF-e (NT 2026.005) no texto oficial. A pesquisa só leu artigos de terceiros.
- [ ] Resolução CGSN 199/2026 no texto oficial. A pesquisa só leu resumos.
- [ ] Saldo de CBS e IBS por empresa. O ORBE ainda soma por estabelecimento.
- [ ] Pagamento ao fornecedor, que é condição para o crédito de CBS e IBS. O sistema não confere.

**ICMS e ISS**

- [ ] Alíquota de MA, PI, PR, RO, RR, RS e TO. A fonte é de terceiros. Em MT, o texto oficial é antigo.
- [ ] Aumento de SE para 20,5% em 01/04/2027. A sanção não foi encontrada.
- [ ] IBS e CBS na base do ICMS. A SEFAZ/SP entende que entram. O pacote usa a base da nota.
- [ ] Alíquota de 18% usada no DIFAL e na antecipação de SP quando a revisão não informa a do produto.
- [ ] Produtos que saem da substituição em SP em 01/04/2027.
- [ ] Códigos de retenção de ISS no leiaute nacional. Os atuais vêm do manual de uma prefeitura.
- [ ] ISS dos municípios em uso. Faltam as leis de Feira de Santana, Vitória da Conquista, Lauro de Freitas, Itabuna, Ilhéus, Jequié, Teixeira de Freitas, Simões Filho, Paulo Afonso e Luís Eduardo Magalhães.

**Bahia**

- [ ] DIFAL no regime normal: em R$ 1.000,00 vindo de GO, o pacote cobra R$ 94,09. Outra leitura dá R$ 106,92.
- [ ] IPI e frete na base da antecipação parcial. O pacote soma o IPI no regime normal e não soma o frete.
- [ ] Desconto quando o fornecedor é do Simples e o comprador é do regime normal.
- [ ] Cargas menores dos arts. 266 a 268 do RICMS: descrição, NCM e condições de cada grupo.
- [ ] Limite do crédito da compra nos produtos do art. 268 (§ 1º). O sistema avisa, mas não faz o estorno.
- [ ] Carga menor no DIFAL. O pacote não aplica.
- [ ] Crédito do estoque de pneus e água mineral, que saem da substituição em 01/01/2027.

## Equipe contábil

- [ ] Criar no plano de contas de cada empresa a conta de **ICMS a recuperar**.
- [ ] Definir em que conta a antecipação paga é lançada: estoque, custo ou tributo a recuperar. O crédito sai dessa mesma conta.

## Equipe de pessoal

- [ ] Tabela do INSS, teto e limites do pró-labore (P1).
- [ ] IRRF de 2027. O rascunho usa as leis em vigor, porque a página da Receita ainda não saiu.
- [ ] Salário mínimo de R$ 1.743,00 e pisos das convenções coletivas.
- [ ] Divisor de horas extras: 210 ou 200, conforme a jornada.

## Jurídico e Compliance

- [ ] Adiamento da CBS e do IBS (J1).
- [ ] DIFAL do Simples em SP, diante do Tema 1284 do STF.
- [ ] Crédito de IBS da empresa do Simples impedida de usar o DAS (LC 214/2025, art. 47, § 9º).
- [ ] Acréscimo na presunção do Lucro Presumido, em discussão judicial.
- [ ] Registro de quem revisou cada pacote e de quais fontes usou.

## Casos que o pacote não calcula

Confira se algum cliente tem um destes casos antes de ativar:

- Imposto Seletivo e IPI da importação.
- CSLL de instituições financeiras.
- DIFAL e antecipação fora de SP e da Bahia. No Presumido e no Real, inclusive em SP, o sistema não calcula nem avisa.
- Antecipação da empresa de SP impedida de usar o DAS e ICMS-ST para outro estado.
- Exportação, isenção e ISS fixo no DAS.
- Estoque na mudança de regime e início de atividade no Simples.
- Na Bahia, crédito de ativo em 48 parcelas.

## Como ativar

Só depois das decisões acima. Quem aprova precisa ser diferente de quem gravou.

1. Simule. O comando desfaz tudo no fim:

```powershell
node scripts/prepare-2027.mjs
```

2. Grave os rascunhos no banco local. Eles entram como rascunho, sem efeito no cálculo:

```powershell
node scripts/prepare-2027.mjs --apply
```

3. Outra pessoa revisa e aprova cada versão no módulo de regras.
4. Ative a versão de janeiro e fevereiro antes da versão de março. Depois de aprovada, uma versão não muda; uma correção exige versão nova.
5. Apure uma empresa de cada regime e compare com uma conta feita fora do ORBE.
6. Só então libere os demais clientes.

## Registro da revisão

| Rascunho | Revisado por | Data | Fontes conferidas | Decisão |
|---|---|---|---|---|
| `presumido-jan-fev` | | | | |
| `real-jan-fev` | | | | |
| `simples-jan-fev` | | | | |
| `presumido-mar-dez` | | | | |
| `real-mar-dez` | | | | |
| `simples-mar-dez` | | | | |
| `folha-geral` | | | | |
| `folha-sn` | | | | |
