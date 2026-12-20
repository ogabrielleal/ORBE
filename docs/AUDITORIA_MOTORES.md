# ORBE | Auditoria dos motores fiscal e de pessoal

> Registro da revisão anterior. Consulte o [guia atualizado](GUIA_CALCULOS.md) para a migração 020, os cálculos e os limites de homologação.

Revisão do código 0.20.0 com as correções desta entrega. O recorte é o ERP brasileiro para empresas e empregados. Foram considerados os nove métodos fiscais expostos pelo motor, as modalidades de folha e os instrumentos coletivos encontrados no repositório. A cobertura legal muda com atividade, local, regime, data e tipo de vínculo. A lista identifica as lacunas observáveis no ORBE. Não equivale a um catálogo da legislação de cada estado, município e categoria.

**Decisão de uso.** Os motores servem para simular cálculos, testar configurações e revisar lançamentos com dados fictícios. Evitar emissão de guias, transmissão, pagamento de salários e rescisões com base apenas nesses resultados. Os exemplos de configuração do projeto contêm taxas zeradas. Nenhum pacote legal ou instrumento coletivo real foi ativado nesta entrega.

## 1. O que o teste provou

| Caso | Entrada e resultado verificado | Limite |
|---|---|---|
| Adicional sobre base presumida | Duas receitas de R$ 125.000,00 a 32% formam R$ 80.000,00. Com limite de R$ 60.000,00, 15% de imposto e 10% sobre o excedente, o resultado passou de R$ 12.000,00 para R$ 14.000,00. Uma única linha com o mesmo total dá o mesmo resultado nesse caso. | A soma ocorre dentro de uma execução. Consolidar a empresa e o período correto antes de calcular. Não há consolidação automática de competências no trimestre. |
| IRRF de referência | Reproduzidos os exemplos 3 e 4 da Receita. R$ 5.000,00 com desconto simplificado de R$ 607,20 resultou em IRRF zero. R$ 6.000,00 com a contribuição de R$ 649,60 indicada no exemplo resultou em IRRF de R$ 382,88. | A contribuição informada foi reproduzida como dado do exemplo. Não valida simultaneamente o cálculo do INSS. |
| Admissão | Em 17/12, salário de R$ 3.100,00 e divisor de 31 dias, a parcela testada foi R$ 1.500,00. O cálculo rejeita admissão posterior à competência. | É preciso definir o divisor aplicável. Ausências e alterações contratuais no mês exigem tratamento separado. |
| Férias | Com R$ 3.000,00 e 30 dias, a fração exata de 1/3 gera R$ 4.000,00 brutos. Usar 33,33% produziria R$ 3.999,90. | Pacotes já existentes mantêm a taxa configurada. Para um terço exato, usar somente `additionalFractionDivisor: 3`. |
| 13º | R$ 3.000,00 por 10/12 gera R$ 2.500,00. Abatido o adiantamento informado de R$ 1.250,00, restam R$ 1.250,00 antes dos tributos. | Os avos são informados. A origem e a baixa financeira do adiantamento ainda precisam ser conciliadas. |
| Instrumento coletivo | Duas identidades cadastraram, aprovaram e ativaram uma CCT simulada. R$ 1.000,00 com reajuste de 5% passou a R$ 1.050,00. O biênio fictício de 2% acrescentou R$ 21,00. Bruto de R$ 1.071,00 e líquido de R$ 867,51 com duas faixas fictícias de 10% em sequência. | Os percentuais são exclusivos do teste. A prova foi executada com PostgreSQL, isolada em transação e revertida. |
| Rescisão | No banco, 15/30 de saldo e 6/12 de 13º sobre R$ 1.050,00 somaram R$ 1.050,00. O motor rejeita avos superiores ao divisor configurado. | Perfil sintético com duas verbas. Não comprova um termo rescisório completo. |

Evidência reproduzível em [testes de fórmulas](../apps/api/test/calculation-audit.test.ts) e [teste transacional](../scripts/check-departments.mjs). O teste transacional chama os serviços com a identidade de cada participante. Autenticação e telas foram testadas separadamente.

## 2. Fiscal por imposto e regime

O [motor fiscal](../apps/api/src/engines/fiscal/fiscal.engine.ts) recebe valores em centavos, regime, jurisdição, competência e código da regra por linha. Os documentos podem ser vinculados a uma apuração. O motor ainda depende de bases e enquadramentos fornecidos por quem prepara os dados. O campo de metadados não decide a tributação.

| Imposto ou regime | Capacidade atual | Falta para concluir |
|---|---|---|
| Simples Nacional e DAS | `SIMPLES_PROGRESSIVE` calcula alíquota efetiva com RBT12, faixa e parcela a deduzir. | Reconstruir RBT12, tratar abertura e receita zero, calcular FS12 e fator R, identificar anexos, segregar receitas, separar monofásicos, ST, exportação e ISS retido. Comparar o resultado por atividade e tributo no PGDAS-D. |
| MEI e SIMEI | Sem método mensal próprio identificado. | Enquadramento, limites, valor fixo por atividade, excessos e desenquadramento. |
| IRPJ presumido | `PRESUMPTIVE` usa percentual de presunção, taxa e adicional com limite. Corrigida a repetição do limite por linha. | Consolidar receitas por atividade, estabelecimentos e período, adicionar receitas não presumidas e ganhos, comprovar tratamento de retenções e deduções. |
| CSLL presumida | Mesmo método com regra independente. | Base por atividade, acréscimos, limites e ajustes próprios. Não reutilizar automaticamente a regra de IRPJ. |
| IRPJ e CSLL no lucro real ou arbitrado | Lançamentos e demonstrações contábeis disponíveis. | Ponte entre resultado contábil e fiscal, adições, exclusões, compensações, prejuízos, estimativas, controles e-Lalur/e-Lacs e bases próprias do arbitramento. |
| PIS/Pasep e Cofins | `PERCENTAGE`, `CREDIT` e `WITHHOLDING` operam sobre valores fornecidos. | Regimes cumulativo e não cumulativo, elegibilidade de créditos, CST, monofásico, alíquota zero, rateios, importação e saldos por contribuição. Conferir EFD-Contribuições. |
| ICMS próprio | Percentual e crédito sobre base informada. | Matriz por UF, data, produto, operação, origem, destino, regime, CFOP, NCM, CST/CSOSN, redução, diferimento, desoneração, estorno e crédito acumulado. |
| ICMS-ST | `MVA_ST` aplica margem e taxa interna e subtrai o imposto próprio estimado. | CEST, acordos entre UFs, MVA ajustada, pauta, PMPF, benefícios, FCP-ST, ressarcimento e complementação. |
| DIFAL, FCP e antecipações | `DIFAL`, `ANTICIPATION_PARTIAL` e `ANTICIPATION_TOTAL` calculam diferenças. Há base bruta ou ajustada, FCP no DIFAL e limite de 100% para partilha. | Determinar destino, consumidor, contribuinte, base simples ou dupla, cálculo por dentro, aplicabilidade da antecipação e recolhimento separado por UF e fundo. |
| IPI | Percentual genérico. | TIPI por vigência, industrialização, importação, equiparação, suspensão, devolução, crédito e conferência com EFD ICMS/IPI. |
| ISS e ISS retido | Percentual e retenção configuráveis. | Regras por município, enquadramento do serviço, local de incidência, deduções, tomador responsável, exportação e conferência da NFS-e e guia. |
| IRRF sobre serviços, CSLL, PIS/Cofins retidos, INSS retido | Retenção declarada como obrigação ou crédito. | Definir fato gerador e responsável, natureza do serviço, dispensas, limites, retenções por favorecido, compensações, cruzamento com EFD-Reinf e DCTFWeb. |
| IBS, CBS e Imposto Seletivo | Sem cálculo específico completo identificado. | Classificação, regime, cronograma, destino, base, reduções, créditos, estornos e conciliação dos campos de documentos eletrônicos com a apuração. |
| Comércio exterior, IOF, II, IE, CIDE e obrigações setoriais | Sem motor especializado identificado. | Antes de incluir no escopo comercial, mapear operações, base aduaneira ou financeira, câmbio, datas, exceções e documentação de cada segmento atendido. |
| IRPF e tributos patrimoniais | Há dossiê de IRPF em Expansão, separado do fiscal empresarial. | Confirmar cobertura de rendimentos, bens e ganhos. Não foi identificado cálculo generalizado de IPTU, IPVA, ITBI, ITCMD ou ITR no motor fiscal. |

### Transações que precisam de cenários próprios

| Família | Evidência de aceite ainda necessária |
|---|---|
| Compra para revenda, insumo, uso, consumo e imobilizado | XML, classificação de cada item, imposto destacado, crédito permitido ou bloqueado e eventual apropriação parcelada. |
| Venda interna, interestadual, presencial e comércio eletrônico | Comparar contribuinte, consumidor final, origem e destino, frete, desconto, seguro, base, tributos e documento autorizado. |
| Serviço prestado e tomado, cessão de mão de obra e empreitada | Validar município, responsabilidade, retenções, valor a pagar/receber e obrigações do prestador e tomador. |
| Frete, transporte, importação e exportação | Cruzar CT-e, NF-e, documentação de comércio exterior e créditos ou desonerações incidentes. |
| Devolução parcial ou total, cancelamento, complemento, substituição e correção | Vincular ao documento original, reverter quantidades e créditos e corrigir o período sem duplicar a apuração. Valores negativos brutos são recusados pelo motor. |
| Remessa e retorno, transferência, industrialização, consignação, bonificação, brinde e amostra | Distinguir circulação física de receita. Validar natureza, suspensão, tributação e vínculo com retorno ou documento subsequente. |
| Adiantamento, faturamento antecipado, pagamento parcial, baixa e estorno financeiro | Separar competência, caixa, emissão e pagamento. Evitar reconhecer duas vezes o mesmo fato. |
| Encerramento e retificação | Controlar saldos anteriores e posteriores, conciliar livros, guias e contabilidade, versionar reprocessamento e guardar recibos. |

**Risco de compensação.** Uma apuração com diferentes `taxCode` declarados é recusada. Regras antigas sem identificador continuam compatíveis e podem misturar saldos. Revisar esses pacotes antes de usá-los. O saldo líquido negativo indica crédito matemático. O sistema não determina, sozinho, seu direito de uso. Também falta impedir reapuração econômica dos mesmos itens em execuções distintas.

## 3. Pessoal por rotina

O [motor de folha](../apps/api/src/engines/payroll/payroll.engine.ts) calcula em centavos. As incidências, faixas, divisores e rubricas vêm do pacote ativo. Uma taxa em pontos-base de 100 corresponde a 1%. Os parâmetros de um instrumento de trabalho precisam ser confirmados para a empresa, categoria, localidade e período.

| Rotina | O que existe ou foi corrigido | O que permanece pendente |
|---|---|---|
| Admissão | Cadastro com CPF validado, dados pessoais cifrados, salário, data e categoria. A folha mensal rejeita admissão futura e exige regra explícita no meio do mês. | Completar validações de vínculo, jornada, piso, experiência, dependentes com vigência, envio e retorno do evento admissional. |
| Mensal | Salário, rubricas fixas ou percentuais, quantidade por valor, horas com divisor e multiplicador, incidências, descontos, encargos e fechamento revisado. | Reconstruir salário histórico por dia e competência, alterações no mês, faltas com redução de bases, DSR, adicional noturno, banco de horas, afastamentos, maternidade e afastamento previdenciário. O cadastro em afastamento pode entrar na folha com salário integral. |
| Adiantamento de salário | Uma rubrica de desconto permite abater valor informado sem reduzir automaticamente as bases do salário bruto. | Calcular percentual, limite, elegibilidade e data conforme instrumento, conciliar pagamentos, impedir segunda baixa e fechar a diferença no mês. |
| INSS do empregado | Tabela por faixa com parcela a deduzir ou modo marginal com teto configurável. | Validar arredondamento com retorno oficial, múltiplos vínculos, categorias, afastamentos, complemento de contribuição e cálculos segregados do 13º. |
| IRRF | O serviço passou a repassar dependentes. Usa a maior dedução entre legal e simplificada quando habilitada, sem somá-las. Redução configurável sobre o rendimento tributável e limitada ao imposto. | Regime de caixa, pagamentos acumulados, pensão, verbas isentas, deduções especiais, datas de pagamento e tributação específica de férias, PLR e 13º. |
| FGTS e encargos patronais | Taxa de FGTS sobre rubricas marcadas. Outros encargos podem ser parametrizados. | Taxas por vínculo, bases separadas, CPP, RAT/FAP, terceiros, desoneração, multa rescisória e conferência com FGTS Digital e DCTFWeb. |
| Férias | Dias, divisor, remuneração e adicional por taxa ou fração exata. Existe gestão de solicitações. | Períodos aquisitivos/concessivos, faltas, médias, fracionamento, abono, dobra, antecipação, reflexos e divisão entre competências. Validar desconto e integração com folha mensal. |
| 13º e primeira parcela | Proporção por avos e abatimento de adiantamento já pago. | Determinar avos mês a mês, períodos de 15 dias ou mais, afastamentos, médias, primeira parcela, saldo, acertos e tributos anuais. |
| Rescisão | Perfil com saldo de salário, aviso, férias e 13º proporcionais, fixos, percentuais e multiplicador de média informada. | Matriz de direitos para dispensa, justa causa, pedido, acordo, término e ruptura antecipada de contrato. Projetar aviso, calcular férias vencidas e proporcionais com terço, estabilidade, indenizações, limites de desconto, FGTS, TRCT e eventos de desligamento. |
| Complementar e retroativos | Existe tipo de processamento complementar. | O mesmo motor começa pelo salário cheio. Não há cálculo seguro apenas da diferença. Reproduzir a folha anterior, confrontar verbas e encargos, descontar pagamentos, retificar eventos e impedir duplicação antes de liberar. |
| Pró-labore, autônomos, aprendiz, estagiários e intermitentes | O banco admite alguns tipos adicionais. | Separar elegibilidade, regras de contribuição, documentos e eventos por vínculo. Não assumir cobertura pela existência de um tipo no banco. |

**Risco no pagamento.** Para férias, 13º e rescisão, o resultado de cada pessoa passou a marcar `taxCalculationPending`. O campo legado `netCents` representa a diferença das verbas configuradas. Ele pode coincidir com o bruto enquanto faltam impostos, médias e reflexos. A tela informa esse limite. Não usar essa prévia como arquivo bancário ou TRCT.

## 4. Sindicato, CCT, ACT e adicionais

O fluxo testado inclui empregador, categoria, documento no GED, vigência, data-base, revisão independente, ativação, proposta de reajuste, aprovação e aplicação. A migração 019 permite preencher o aprovador na primeira aprovação e protege o conteúdo já aprovado. A consulta de reajuste passou a buscar o código de categoria antes de compará-lo ao cadastro.

- **Reajuste e piso.** O cálculo de salário aplica o reajuste geral e as progressões elegíveis, depois o piso. É uma alteração do salário contratual. O modo `CUMULATIVE` soma patamares, enquanto `HIGHEST_THRESHOLD` usa apenas o último patamar atingido.
- **Adicional mensal.** A rubrica pode ser calculada separadamente a cada folha. O motor usa meses completos aferidos no encerramento da competência. Para o teste de um biênio, o primeiro patamar vale 24 meses e a repetição vale 24. Para triênio e quinquênio usam-se 36 e 60. O percentual, a base, o teto e a incidência precisam vir da cláusula. Um limite igual a zero representa ausência de teto de ocorrências. Repetição zero significa parcela única por competência após alcançar o patamar.
- **Exemplo hipotético.** Sobre R$ 3.000,00, um biênio de 2% com repetição e limite de duas ocorrências gera R$ 0,00 antes de 24 meses, R$ 60,00 no primeiro patamar e R$ 120,00 a partir de 48 meses. Não cadastrar ao mesmo tempo uma progressão e uma rubrica para o mesmo direito sem previsão expressa.
- **Controles.** A folha rejeita repetição manual de rubricas reservadas a convenções, inclusive por apontamentos. Instrumento com vigência parcial no mês requer tratamento específico. A seleção não resolve automaticamente duas normas concorrentes na mesma categoria.
- **Lacunas.** Faltam enquadramento por base territorial, função, categoria diferenciada e estabelecimento, precedência e aditivos, cláusulas com valores fixos ou base no piso, suspensões de tempo de serviço, aniversário proporcional no mês, retroatividade e reflexos em férias, 13º, rescisão, horas extras e DSR. Também faltam rotinas próprias de contribuições e descontos sindicais com a documentação aplicável. Não há convenção real anexada nesta revisão.

## 5. Ordem de liberação

1. **Bloquear pagamentos indevidos.** Validar a folha complementar por diferença e os líquidos especiais com incidências por rubrica. Fechar um caso para cada modalidade de término e outro de férias entre dois meses.
2. **Validar o cadastro fiscal.** Fixar uma combinação de regime, atividade, UF e município. Classificar transações e conciliar cada imposto por período, incluindo saídas, entradas, créditos e estornos. Exigir identificação inequívoca dos tributos em novos pacotes.
3. **Validar a categoria real.** Conferir instrumento, cláusula, data-base, piso e elegibilidade. Comparar empregados antes, durante e depois de cada aniversário, com mudanças de categoria e salário.
4. **Reproduzir uma competência anonimizada.** Comparar por rubrica e imposto, com memória de cálculo e divergências justificadas, contra folha, livros e guias aprovados. Obter revisão de profissional responsável e evidências externas por conector. Não houve envio a terceiros nesta etapa.

## Referências para conferência

- A Receita publica a [tabela de IRRF de 2026](https://www.gov.br/receitafederal/pt-br/assuntos/meu-imposto-de-renda/tabelas/2026) e os [exemplos de escolha da dedução e redução mensal](https://www.gov.br/receitafederal/pt-br/assuntos/meu-imposto-de-renda/tabelas/exemplos-de-aplicacao-da-lei-15-270-2025). O INSS mantém a [tabela por competência e orientação para múltiplos vínculos](https://www.gov.br/inss/pt-br/direitos-e-deveres/inscricao-e-contribuicao/tabela-de-contribuicao-mensal).
- As referências de férias, 13º e desligamento estão nas [orientações do Ministério do Trabalho](https://www.gov.br/trabalho-e-emprego/pt-br/acesso-a-informacao/acoes-e-programas/programas-projetos-acoes-obras-e-atividades/proteja/duvidas-frequentes), na [Lei 4.749/1965](https://www.planalto.gov.br/ccivil_03/leis/l4749.htm) e no [manual do eSocial](https://www.gov.br/esocial/pt-br/empresas/manual-web-geral). Conferir cada CCT ou ACT no [Sistema Mediador](https://mediador.trabalho.gov.br/sistemas/mediador/ConsultarInstColetivo/ConsultaFiliacao).
- Para regime e escrituração, consultar a [orientação de IRPJ](https://www.gov.br/receitafederal/pt-br/assuntos/orientacao-tributaria/tributos/IRPJ), o [manual do PGDAS-D](https://www8.receita.fazenda.gov.br/simplesnacional/arquivos/manual/Manual_PGDAS-D_2018_v4.pdf), o [guia da EFD ICMS/IPI](https://www.gov.br/sped/pt-br/assuntos/escrituracoes-digitais/efd-icms-ipi/manuais-e-documentos-tecnicos/guia-pratico-da-efd-icms-ipi-3-2.2/%40%40display-file/file), a [EFD-Reinf](https://www.gov.br/sped/pt-br/assuntos/escrituracoes-digitais/efd-reinf) e as [orientações de documentos fiscais para IBS e CBS](https://www.gov.br/receitafederal/pt-br/assuntos/noticias/2026/dezembro/reforma-tributaria-receita-federal-e-comite-gestor-do-ibs-consolidam-regras-sobre-documentos-fiscais-eletronicos).
