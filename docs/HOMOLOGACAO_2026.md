# ORBE | Conferência de Pessoal, Fiscal e Contábil em 2026

**Situação** — Os controles técnicos passaram. A conferência de clientes e o aceite do responsável permanecem pendentes. A base local de desenvolvimento agora contém os dois controles persistentes, com 13 processamentos de folha, 8 apurações e 31 lançamentos. As empresas A e B são fictícias. As tabelas públicas e as hipóteses comerciais usadas nos cálculos estão identificadas abaixo.

## Verificação do catálogo e da transição tributária

A conferência de 27/12/2026 reproduziu as oito memórias do DAS no banco isolado. A comparação de Pessoal, Fiscal e Contábil verificou 126 campos do Controle A e 135 do Controle B. Não houve divergência. O teste `scripts/check-homologation.mjs` também calcula o DAS desses controles diretamente sobre as vendas validadas e a RBT12 informada, pelas três primeiras faixas do [Anexo I da LC 123](https://www.planalto.gov.br/ccivil_03/leis/lcp/lcp123.htm). Essas hipóteses se limitam aos controles de comércio integralmente tributado.

Para os dois controles optantes pelo Simples, a verificação de transição em 2026 exige ausência de cobrança adicional pelas alíquotas dos arts. 343 e 346, conforme a [LC 214/2025, art. 348, III, c](https://www.planalto.gov.br/ccivil_03/leis/lcp/lcp214.htm#art348). O registro do IS antes de 2027 é bloqueado conforme o [art. 126, I, b do ADCT](https://www.planalto.gov.br/ccivil_03/constituicao/emendas/emc/emc132.htm). O motor permite simulações isoladas para testar versões. Simular uma fórmula não autoriza registrá-la na competência.

As oito vendas de controle são consolidadas, sem mercadorias individualizadas. A seleção de NCM, o vínculo legal e a revisão independente foram exercitados com dados de teste em transação revertida. Os controles não comprovam a classificação de produtos reais, a opção tributária em 2027, as regras específicas de clientes ou a aceitação de obrigações por um órgão externo. Consulte o [guia do catálogo](FISCAL_PESSOAL_AUTOMACOES.md#catálogo-fiscal-por-empresa).

## Onde consultar os controles gravados

1. Abra [Pessoal](http://localhost:3000/departments/operations?module=payroll&competence=2026-01), [Fiscal](http://localhost:3000/departments/operations?module=fiscal&competence=2026-01) ou [Contábil](http://localhost:3000/departments/operations?module=accounting&competence=2026-01). Estes links selecionam janeiro de 2026.
2. Selecione **Controle A · Teste ORBE** ou **Controle B · Teste ORBE**. Use os botões **Meses com movimento** logo abaixo da seleção de empresa. Eles mostram até 24 competências recentes do módulo. Janeiro e fevereiro permitem comparar as duas empresas em **Todas as empresas**. Nos demais meses de controle, só uma tem movimento.
3. Em **Relatórios → Conferência da competência**, verifique a coluna **Diferença**. Para ver os detalhes, abra **Por funcionário** no Pessoal, **Apurações e prévias** no Fiscal ou **Movimento por conta**, **DRE**, **Balanço patrimonial** e **Fluxo de caixa** no Contábil. Os demonstrativos mostram a última versão aprovada de cada tipo. Use **Exportar CSV** para levar a seleção para a planilha.

| Empresa | Mês de 2026 | Evento principal | Líquidos de todas as folhas | DAS | Débitos = créditos | Resultado |
| --- | --- | --- | ---: | ---: | ---: | ---: |
| A | Janeiro | Folha mensal | 3.631,42 | 5.320,00 | 109.640,00 | 90.360,00 |
| A | Fevereiro | Adiantamento de R$ 1.000,00 | 2.631,42 | 3.922,00 | 79.242,00 | 61.758,00 |
| A | Abril | Férias de 30 dias | 4.662,72 | 3.720,00 | 69.479,99 | 50.520,01 |
| A | Junho | Rescisão e nova admissão | 8.986,73 | 3.210,00 | 65.516,67 | 35.483,33 |
| B | Janeiro | Folha mensal com IRRF | 4.973,39 | 400,00 | 16.880,00 | 3.120,00 |
| B | Fevereiro | Adiantamento de R$ 1.200,00 | 3.773,39 | 480,00 | 20.160,00 | 5.040,00 |
| B | Novembro | Mensal e primeira parcela do 13º | 7.973,39 | 480,00 | 22.200,00 | 4.800,00 |
| B | Dezembro | Mensal, quitação do 13º e pró-labore | 11.906,76 | 960,00 | 43.680,00 | 4.320,00 |

Valores em reais. A coluna de líquidos soma todos os processamentos do mês. O indicador **Folha mensal** exclui as folhas especiais. Em abril, por exemplo, esse indicador é zero e o líquido está em **Férias**. Em dezembro, os R$ 11.906,76 se dividem entre folha mensal de R$ 4.973,39, quitação do 13º de R$ 1.973,39 e pró-labore de R$ 4.959,98.

Os oito períodos estão fechados para preservar os cálculos. Para confrontar os três módulos, abra **Contábil → Revisão e fechamento → Comparar competência fechada dos três módulos**. Em `var/controle-2026` há um JSON por empresa e mês, por exemplo `controle-A-2026-01.json`. Os arquivos usam os identificadores da instalação local e valores esperados em centavos. Esses controles permitem verificar o funcionamento interno. O aceite de um cliente exige referências de origem independente.

### Movimentação fiscal e contábil acrescentada às folhas especiais

| Empresa | Competência | Vendas à vista | RBT12 informada | Variação de caixa |
| --- | --- | ---: | ---: | ---: |
| A | 04/2026 | 60.000,00 | 420.000,00 | 60.000,00 |
| A | 06/2026 | 50.000,00 | 450.000,00 | 49.000,00 |
| B | 11/2026 | 12.000,00 | 42.000,00 | 12.000,00 |
| B | 12/2026 | 24.000,00 | 34.000,00 | 24.000,00 |

As vendas desses quatro meses são hipóteses complementares para permitir a consulta dos três módulos. A RBT12 é uma entrada do cenário. Cada venda tem um arquivo JSON de controle no GED, sem valor fiscal. Cada competência tem uma apuração de DAS, lançamentos postados e três demonstrações aprovadas. O adiantamento do 13º em novembro foi reconhecido no ativo e baixado na quitação de dezembro. Os saldos a pagar são provisões de teste. Não houve transmissão nem pagamento.

## Conferência integrada de janeiro e fevereiro

Os valores estão em reais. A e B simulam comércio no Simples Nacional, Anexo I, com receita integralmente tributável, sem substituição, monofásico ou segregações adicionais. RBT12 e salários são entradas de controle. Para cada empresa, o teste processou um vínculo mensal sem dependentes. Não há CPP, RAT ou terceiros adicionais fora do DAS neste cenário. O encargo da folha aqui é o FGTS. Os adiantamentos de fevereiro foram pagos e baixados no próprio mês.

| Empresa | Mês | Bruto | Adiantado | INSS | IRRF | FGTS | Líquido |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| A | Janeiro | 4.000,00 | 0,00 | 368,58 | 0,00 | 320,00 | 3.631,42 |
| A | Fevereiro | 4.000,00 | 1.000,00 | 368,58 | 0,00 | 320,00 | 2.631,42 |
| B | Janeiro | 6.000,00 | 0,00 | 641,50 | 385,11 | 480,00 | 4.973,39 |
| B | Fevereiro | 6.000,00 | 1.200,00 | 641,50 | 385,11 | 480,00 | 3.773,39 |

| Empresa | Mês | Vendas | RBT12 | DAS | Débitos = créditos | Resultado do mês | Variação de caixa |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| A | Janeiro | 100.000,00 | 300.000,00 | 5.320,00 | 109.640,00 | 90.360,00 | 100.000,00 |
| A | Fevereiro | 70.000,00 | 350.000,00 | 3.922,00 | 79.242,00 | 61.758,00 | 69.000,00 |
| B | Janeiro | 10.000,00 | 120.000,00 | 400,00 | 16.880,00 | 3.120,00 | 10.000,00 |
| B | Fevereiro | 12.000,00 | 120.000,00 | 480,00 | 20.160,00 | 5.040,00 | 10.800,00 |

**Carteira das duas empresas** — Em janeiro, o líquido mensal soma R$ 8.604,81, o DAS soma R$ 5.720,00 e cada lado do movimento contábil soma R$ 126.520,00. Em fevereiro, os mesmos indicadores somam R$ 6.404,81, R$ 4.402,00 e R$ 99.402,00. Em cada mês, o INSS soma R$ 1.010,08, o IRRF soma R$ 385,11 e o FGTS soma R$ 800,00.

**Critério contábil** — As vendas foram recebidas à vista. Folha, FGTS e DAS ficaram provisionados, com pagamento apenas dos adiantamentos. O resultado deduz DAS, bruto e FGTS das vendas. O caixa deduz os adiantamentos das entradas. O balanço de controle inclui o resultado acumulado no confronto entre os lados. O teste exige diferença zero. As demonstrações usam mapeamentos simplificados, sem estoques, custos de mercadorias, outras despesas ou saldos anteriores a janeiro.

No balancete da A em fevereiro, os débitos são R$ 79.242,00 no mês e R$ 188.882,00 desde janeiro. O caixa abre com R$ 100.000,00 e fecha com R$ 169.000,00. O motor separa abertura, débito e crédito mensais, acumulados e saldo final pela natureza da conta. A distinção segue a estrutura do [registro I155 da ECD](https://www.gov.br/receitafederal/pt-br/centrais-de-conteudo/publicacoes/manuais/sped/manuais-ecd/versao-atual/manual_de_orientacao_da_ecd_leiaute_9_atualizacao_nov_2024.pdf#page=132). As rotinas de DRE e fluxo de caixa na tela sugerem o mês selecionado. Confira o início do intervalo ao pedir um acumulado.

## Pessoal em outras competências

Cada cenário abaixo teve cálculo, revisão por outra identidade de teste, fechamento e conferência dos valores por processamento. Os valores de INSS, IRRF e FGTS da carteira incluem os processamentos do período. O indicador **Folha mensal** soma somente os líquidos mensais.

| Empresa e mês | Processamento | INSS | IRRF | FGTS | Líquido |
| --- | --- | ---: | ---: | ---: | ---: |
| A em abril | Férias de 30 dias sobre R$ 4.000,00 com terço | 548,16 | 122,45 | 426,66 | 4.662,72 |
| A em abril | Saldo de salário após 30 dias de férias em abril | 0,00 | 0,00 | 0,00 | 0,00 |
| A em junho | Rescisão em 15/06 com 6 avos de 13º e 15 dias de férias indenizadas | 311,36 | 0,00 | 320,00 | 6.355,31 |
| A em junho | Outro vínculo admitido em 16/06 com salário de R$ 8.000,00 e adiantamento de R$ 1.000,00 | 368,58 | 0,00 | 320,00 | 2.631,42 |
| B em novembro | Primeira parcela do 13º sobre R$ 6.000,00 | 0,00 | 0,00 | 240,00 | 3.000,00 |
| B em dezembro | Segunda parcela do 13º com baixa da primeira | 641,50 | 385,11 | 240,00 | 1.973,39 |
| B em novembro e dezembro | Folha mensal de cada mês | 641,50 | 385,11 | 480,00 | 4.973,39 |
| B em dezembro | Pró-labore de R$ 6.000,00 | 660,00 | 380,02 | 0,00 | 4.959,98 |

O perfil rescisório é um exemplo com três verbas, sem aviso ou multa. Os 15 dias indenizados foram informados como hipótese. O teste não apura o histórico aquisitivo do trabalhador. O 13º considera 12 avos e as duas parcelas líquidas somam R$ 4.973,39. O teste isolado de pró-labore com CPP de 20% verifica ainda R$ 1.200,00 patronais em cenário separado. Os testes de biênio, triênio, quinquênio, limite de repetições, reflexos e diferenças utilizam instrumentos simulados. Percentuais e direitos exigem a CCT aplicável à categoria, à localidade e à vigência.

**Memória de conferência** — A contribuição sobre R$ 6.000,00 é a soma de R$ 121,57, R$ 115,36, R$ 174,17 e R$ 230,40. Consulte a [tabela do INSS](https://www.gov.br/inss/pt-br/direitos-e-deveres/inscricao-e-contribuicao/tabela-de-contribuicao-mensal) e a [orientação do eSocial sobre truncamento em cada faixa](https://www.gov.br/esocial/pt-br/empresas/perguntas-frequentes/historico-de-perguntas-frequentes). O IRRF usa a dedução legal de R$ 641,50, base de R$ 5.358,50, imposto de R$ 564,86 e redução de R$ 179,75, conforme a [tabela da Receita para 2026](https://www.gov.br/receitafederal/pt-br/assuntos/meu-imposto-de-renda/tabelas/2026). A suíte também reproduz isoladamente o IRRF de R$ 382,88 com a contribuição de R$ 649,60 informada no [exemplo da Receita](https://www.gov.br/receitafederal/pt-br/assuntos/meu-imposto-de-renda/tabelas/exemplos-de-aplicacao-da-lei-15-270-2025).

Nos controles de empregado comum, os 8% de [FGTS](https://www.fgts.gov.br/Paginas/subpaginas/recolhimento-empregado.aspx) são encargo do empregador. Para o sócio, o teste considera [retenção de 11%](https://www.gov.br/inss/pt-br/noticias/saiba-como-comprovar-as-remuneracoes-de-prestadores-de-servicos), sem outros vínculos. O [pacote de parâmetros](examples/department-engines/payroll-rule-pack.template.json) serve como modelo, com encargos ajustados expressamente no teste.

## Conferência fiscal

No controle A de janeiro, o cálculo é (R$ 300.000,00 × 7,30% − R$ 5.940,00) ÷ R$ 300.000,00 = 5,32%. Aplicado sobre R$ 100.000,00, o DAS é R$ 5.320,00. O cenário adapta os números do [manual do PGDAS-D](https://www8.receita.fazenda.gov.br/SimplesNacional/Arquivos/manual/Manual_PGDAS-D_2018_v4.pdf#page=105) às faixas do [Anexo I da LC 123](https://planalto.gov.br/ccivil_03/leis/lcp/lcp123.htm). Em fevereiro, a alíquota efetiva aplicada foi de 5,602857…%. O cálculo preserva a precisão até o valor em centavos.

Os demais casos abaixo são testes isolados do motor. Cada linha usa uma base de R$ 10.000,00 nas condições indicadas. Os valores não integram o DAS das empresas A e B.

| Caso | Parâmetros e resultado de controle |
| --- | --- |
| ICMS | Operação interna em São Paulo sujeita à [alíquota geral de 18%](https://legislacao.fazenda.sp.gov.br/Paginas/art052.aspx). Débito de R$ 1.800,00, crédito admitido de R$ 720,00 sobre entrada de R$ 4.000,00 e saldo de R$ 1.080,00. O teste pressupõe o direito ao crédito. |
| PIS e Cofins | Bases já ajustadas, sem tratamento especial. No [regime cumulativo](https://www.gov.br/receitafederal/pt-br/assuntos/orientacao-tributaria/declaracoes-e-demonstrativos/ecf/perguntas-e-respostas-pj-2023.pdf#page=626), 0,65% e 3% resultam em R$ 65,00 e R$ 300,00 em apurações separadas. |
| CSLL | Comércio com [base presumida de 12% e alíquota de 9%](https://www.gov.br/receitafederal/pt-br/assuntos/orientacao-tributaria/tributos/CSLL), sem acréscimo por excesso de receita. Base de R$ 1.200,00 e contribuição de R$ 108,00. |
| IBS e CBS | Destaques teóricos de R$ 10,00 de IBS estadual e R$ 90,00 de CBS pelas [alíquotas de transição de 2026](https://planalto.gov.br/ccivil_03/constituicao/emendas/emc/emc132.htm). A verificação cobre o destaque. O recolhimento depende do caso aplicável. |

Outros testes exercitam fator R, lucro real, IRPJ presumido e adicional, retenções, créditos, antecipação, ST, DIFAL, FCP, reduções, diferimento e imposto seletivo com parâmetros simulados. A apuração integrada usa um lote validado por empresa e mês com metadados de controle. Permanecem fora dessa evidência o XML de um cliente, múltiplos lotes consolidados em uma declaração, benefícios, todas as combinações de CFOP, classificação, produtos, serviços, ISS municipal e operações interestaduais concretas.

## Correções e evidências

- O motor do Simples e do lucro presumido distribui os centavos por regra dentro da mesma apuração. Antes, duas linhas de uma mesma base podiam produzir R$ 0,02 quando a base consolidada dava R$ 0,01. A memória identifica a regra selecionada automaticamente.
- O Fiscal usa o mesmo critério de lote validado e origem íntegra na carteira e na prévia. Prévias ficam fora do total registrado. Créditos de tributos distintos permanecem separados.
- O balancete separa o movimento do mês do saldo acumulado. A composição de demonstrações rejeita contas inexistentes, contas repetidas e subtotais com sobreposição. A fila de lançamentos a postar inclui os validados.
- A carteira mostra separadamente o líquido mensal e os valores de INSS, IRRF e FGTS das folhas. A conferência externa aceita os três campos por empregador e tipo de folha e sinaliza cobertura parcial em arquivos antigos. Há teste de divergências que se compensam no total.
- Voltar da carteira para a mesma empresa mantém os dados e o seletor utilizável. **Relatórios → Conferência da competência** permite ver e exportar as diferenças internas em cada módulo. **Sem base** exige verificar a origem ou processar os registros faltantes. Um zero apurado é um valor válido.

| Execução local | Resultado |
| --- | --- |
| Compilação, tipagem, verificações P0–P3 e SQL | Passaram. 1.115 consultas estáticas verificadas. |
| `pnpm test` | 147 testes na API e 20 na web e scripts, sem falhas ou casos ignorados. |
| `pnpm test:ui` | Login e logout, 13 rotas e 250 requisições sem falha. |
| `pnpm test:2026` | 261 campos após fechamento integrado. São 112 em janeiro e fevereiro e 149 nas outras quatro competências. |
| Navegador no mesmo comando | 73 indicadores, 136 verificações internas e 71 exportações CSV. Três desses arquivos incluem diferenças intencionais de R$ 0,01 e valor ausente, detectados também nas telas. |
| `pnpm test:2026:live` | 73 indicadores, 136 verificações e 92 arquivos CSV com dados obtidos pela API local, incluindo 24 demonstrativos aprovados. |

A [carga local](../scripts/seed-2026.mjs) usa `pnpm seed:2026` para instalar os controles somente na base de desenvolvimento. O comando requer a API compilada, armazenamento local e ClamAV local na porta configurada. Os documentos passam pelo serviço de upload e verificação. Uma segunda execução preserva os cadastros existentes e verifica os dados. A conferência posterior à gravação comparou 261 valores e verificou os oito arquivos no GED. O comando `pnpm test:2026:live` usa a base gravada e as respostas HTTP do sistema.

Para repetir o teste isolado, use a base local de desenvolvimento migrada e inicializada com as identidades de teste, Keycloak, API compilada e interface ativa. Execute os comandos da tabela na raiz. O [teste de integração](../scripts/check-departments.mjs) chama os serviços e controladores no PostgreSQL e reverte a transação. O [roteiro de valores](../scripts/verify-2026.mjs) contém as entradas e expectativas em centavos. Após a reversão, o [navegador](../scripts/check-2026-ui.mjs) faz login no Keycloak local e reproduz as respostas limitadas aos controles para conferir os painéis e arquivos. Essa etapa separada não atesta um fluxo HTTP completo com dados de cliente persistidos.

## Como concluir o aceite por empresa

1. Escolha um estabelecimento real, o mês e a data de pagamento. Confirme enquadramento, regime, UF, município, atividades, pacotes de regras aprovados e valores de abertura. Use uma cópia de homologação autorizada. A tela de demonstração tem dados fictícios.
2. Reúna os relatórios conferidos fora do ORBE. Para **Pessoal**, inclua folha analítica por matrícula, eventos, CCT e aditivos, sócios e comprovantes de adiantamentos, retornos ou totalizadores eSocial, FGTS Digital e DCTFWeb aplicáveis. Para **Fiscal**, reúna XML, registros, estornos, créditos, memórias de apuração, histórico de receitas e guias. Para **Contábil**, use plano de contas, balancete com abertura e movimento, diário, razão, DRE, balanço e fluxo de caixa. Identificadores anônimos estáveis bastam para a conferência. Não envie senhas, chaves privadas ou certificados.
3. Selecione a mesma empresa e competência nos três módulos. Recalcule com as bases documentadas e abra **Relatórios → Conferência da competência**. Compare os detalhes por matrícula, documento e conta, inclusive quando os totais coincidirem. Corrija a origem e repita a conferência antes do fechamento.
4. Após a revisão e o fechamento do Fiscal, Contábil e de todos os empregadores aplicáveis, use **Contábil → Revisão e fechamento → Comparar competência fechada dos três módulos**. Copie o [modelo preenchido para A em janeiro](examples/department-engines/period-reference-2026.json). Substitua o UUID do estabelecimento, competência, códigos e valores pelas referências independentes. Os códigos em inglês no exemplo identificam as contas de controle. Cada valor monetário é um texto em centavos sem separador.
5. Use uma linha por conta com débitos e créditos do mês, uma por tributo com débito bruto e créditos separados e uma por combinação de empregador e tipo de folha. Para conferir integralmente a folha, inclua `inssCents`, `irrfCents` e `fgtsCents` em cada linha. A diferença é o valor calculado menos a referência. Investigue toda chave ausente, divergência e cobertura parcial. O comparador agrupa os registros. Diferenças individuais podem se compensar.
6. Arquive a versão das regras, as evidências por período, a identificação do revisor e o aceite. A conferência local não transmitiu declarações, emitiu guias nem efetuou pagamentos. Validações oficiais seguem o [roteiro específico](official-layouts/P3_OFFICIAL_HOMOLOGATION_CHECKLIST.md).
