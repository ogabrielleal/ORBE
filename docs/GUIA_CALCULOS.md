# ORBE · Guia de cálculo e conferência

Para o fluxo atualizado, consulte [Conferência da folha, do Fiscal e do Contábil](FECHAMENTOS.md).

**Situação local** — A migração 020 cria os padrões por estabelecimento. Este guia atualiza a [auditoria inicial](AUDITORIA_MOTORES.md). Os cenários de teste foram simulados e revertidos. Os modelos de exemplo não foram ativados para nenhum cliente. A liberação para produção continua pendente.

## Como usar os painéis

Consulte o [mapa das rotinas, indicadores e relatórios](PAINEIS_DEPARTAMENTAIS.md).

1. Abra a [Carteira](http://localhost:3000/admin/foundation?view=Carteira). Se for o primeiro cadastro, use **Nova conta** e **Cadastrar conta de cliente**. Em **Novo estabelecimento**, escolha a conta, informe o CNPJ e os dados da empresa e confirme o cadastro.
2. Para corrigir um registro, clique na linha da conta ou do estabelecimento e escolha **Alterar** no popup. **Salvar alterações** envia a atualização. **Cancelar edição** descarta apenas o rascunho. Não reverte uma operação já enviada.
3. Abra [Fiscal](http://localhost:3000/departments/operations?module=fiscal), [Contábil](http://localhost:3000/departments/operations?module=accounting) ou [Pessoal](http://localhost:3000/departments/operations?module=payroll). Escolha empresa e competência no topo. O navegador lembra a seleção por escritório. Sem estabelecimentos ativos, aparece uma demonstração local com valores fictícios.
4. Em **Configurações de cálculo**, confira os padrões da empresa. Salve e volte ao painel. A troca de mês, a troca de empresa e o retorno ao painel atualizam os dados. Use **Atualizar** para ver alterações de outra sessão.
5. No Fiscal, em **Apuração por tributo**, alterne entre prévias e registros. Selecione uma barra para ver a base, os débitos, os créditos e o saldo. No Fiscal, **Conferir apuração** abre o formulário com o lote e o tributo selecionados. Verifique os dados antes de registrar. A aprovação é uma etapa separada.

A prévia exige permissão para consultar documentos, ler apurações e calcular tributos. Ela usa o pacote fiscal aprovado para o período, o regime e a jurisdição. Cada lote deve ter revisão concluída. Apenas os documentos validados e íntegros no GED entram na prévia. As regras precisam identificar a operação de cada item sem ambiguidade. O painel exclui da prévia os pares de lote e tributo já registrados e competências fechadas. Se um cálculo registrado não indicar o lote, confira a origem antes de somar valores. Um traço indica que não há resultado disponível.

As informações de RBT12 e FS12 são temporárias. Quando solicitadas, preencha os valores em reais, sem separador de milhares. Cálculos consolidados, como lucro real e presumido, exigem a operação própria. Em Contábil, apenas lançamentos postados compõem o movimento por conta. Em Pessoal, escolha uma folha para conferir os valores daquele processamento. Os encargos da folha ficam separados dos tributos fiscais.

## Como configurar

1. Entre em [Operações departamentais](http://localhost:3000/departments/operations) e abra **Configurações de cálculo** no topo. Escolha o CNPJ. Cadastre primeiro o estabelecimento ativo em Administração → Carteira e o empregador em DP, se necessário. O painel requer gestão de regras e cálculo no departamento correspondente. Veja [Configuração das empresas](CONFIGURACAO_EMPRESAS.md).
2. Defina o empregador, a categoria, o pacote de folha e o perfil de rescisão. Para pró-labore, cadastre a matrícula do sócio com a categoria `PRO_LABORE`. Selecione essa matrícula e informe o valor bruto mensal em reais, por exemplo `2500,00`. O painel guarda um sócio preferencial por estabelecimento. Outros sócios podem ser informados no lançamento.
3. Em Fiscal e contábil, escolha pacote, regime, jurisdição e contas. Para seleção automática de regra, deixe o código da regra vazio. Informe a conta de adiantamentos para contabilizar a primeira parcela e a baixa. Clique em **Salvar como padrão**. Para alterar, edite e salve novamente. **Desfazer alterações** restaura o último padrão salvo.
4. O navegador lembra a empresa selecionada por escritório. O banco guarda os campos compartilhados por estabelecimento e bloqueia sobrescrita de uma edição mais recente. Selecionar empresa e salvar recarregam o formulário. Uma alteração avulsa no lançamento preserva o padrão e o histórico dos cálculos.
5. Crie o pacote em **Regras**, envie a versão em JSON e informe vigência, escopo e fontes. Confira a aprovação independente e a ativação antes de calcular. Novas alíquotas e regras precisam de uma versão com vigência adequada. Mudar o código no painel apenas seleciona o pacote.
6. Escolha o processo, revise a competência, o vínculo, as bases e os valores sugeridos e execute. Confira cada memória de cálculo antes de aprovar, fechar e contabilizar. Os campos monetários da tela usam reais. Os arquivos usam centavos inteiros, de preferência como texto. Uma taxa de 100 pontos-base representa 1%.

## As nove prioridades

| Ordem | Funcionalidade local | O que ainda exige conferência |
|---|---|---|
| 1 | Férias com terço, médias, INSS, IRRF, FGTS e líquido. 13º proporcional, adiantamento e quitação. Rescisão com componentes, grupos de incidência, médias, terço, descontos e multa configurável. | Conferir avos, dias, faltas, médias e pagamentos anteriores. Calcule cada competência do período aprovado e confira a data do pagamento. Validar abono, dobra, aviso projetado e cada motivo de desligamento. |
| 2 | A complementar usa a mensal fechada, preserva a versão de origem e calcula as diferenças de salário e eventos adicionais. | Admite correção positiva por vínculo e origem. Restituições, correções sucessivas, retroativos de instrumentos novos e retificações de obrigações precisam de tratamento próprio. |
| 3 | Folha mensal com rateio de admissão configurável, adiantamento, deduções, INSS, redução de IRRF, FGTS, CPP, RAT com FAP e terceiros. Pró-labore separado com teto usado em outros vínculos. | Revisar o enquadramento patronal por lotação e regime. O modelo utiliza a base previdenciária dos proventos para os encargos. Conferir desoneração, exceções, múltiplos vínculos e retenções na mesma data de pagamento. |
| 4 | Seleção por combinação exata de atributos como CFOP, NCM, CEST, CST, CSOSN, origem, destino, serviço, CNAE, regime e classificação tributária. Rejeita sobreposição, falta de regra e substituição incompatível. | Cada pacote precisa da matriz aplicável de operações. O motor recebe os campos da linha. Não extrai automaticamente toda a tributação de um XML. |
| 5 | Simples por faixa, fator R e segregação configurável. Presumido com adicional acumulado e excesso proporcional por atividade na apuração. Real com adições, exclusões, prejuízos, limite de compensação e adicional. | RBT12, FS12, bases consolidadas, períodos e saldos anteriores são informados. Falta validar início de atividade, ajustes anuais, livros fiscais e apurações completas por regime. |
| 6 | IBS estadual e municipal, CBS, redução e diferimento. IS por percentual, quantidade ou ambos. Débitos e créditos separados por tributo. | Validar tabelas por data, enquadramento, unidade, base legal, exceções e transição. O exemplo usa taxas fictícias. |
| 7 | Instrumento ativo por empregador, categoria e vigência. Piso, progressões, adicionais percentuais recorrentes, limite de ocorrências e reflexos separados em férias, 13º e rescisão. | Conferir sindicato, território, categoria diferenciada, registro, data-base, texto e exceções. A filiação e a abrangência territorial não são inferidas. |
| 8 | Validação estrutural de XML e SPED. Conferência de folha fechada contra valores informados de eSocial, FGTS Digital e DCTFWeb. | Faltam credenciais e autorizações adequadas, retornos oficiais, validação nos programas oficiais e aceite. A conferência local não envia declarações, não baixa guias e não inclui todas as origens da DCTFWeb. |
| 9 | Importação de referência por estabelecimento e competência fechada. Detecta diferença de um centavo, itens ausentes, chaves duplicadas ou período divergente. | Falta comparar com arquivos realmente aprovados pelo responsável contábil. A igualdade de totais agrupados pode ocultar diferenças individuais que se compensam. |

## Casos práticos

**Folha e convenção** — No [modelo de folha](examples/department-engines/payroll-rule-pack.template.json), confira especialmente `employerRates`, incidências, rubricas, regime do sócio e perfis de rescisão. A tabela de 2026 usa o teto e as faixas do [INSS](https://www.gov.br/inss/pt-br/direitos-e-deveres/inscricao-e-contribuicao/tabela-de-contribuicao-mensal) e a tabela de [IRRF da Receita](https://www.gov.br/receitafederal/pt-br/assuntos/meu-imposto-de-renda/tabelas/2026). O perfil EXEMPLO_REVISAO apenas demonstra saldo, 13º e férias indenizadas com terço. Configure verbas adicionais, aviso e multa conforme a modalidade. Os índices patronais do arquivo são ilustrativos.

- Para admitir no curso do mês, escolha o critério `CALENDAR_DAYS` ou `FIXED_30` no pacote. Para mensal, informe o adiantamento efetivamente pago. O valor reduz o líquido e gera uma baixa separada no lançamento contábil.
- O modo `MARGINAL_TRUNCATED` trunca a contribuição em cada faixa. O modo anterior `MARGINAL` arredonda ao final. Confira o [manual do eSocial](https://www.gov.br/esocial/pt-br/documentacao-tecnica/manuais/mos-s-1-3-consolidada-ate-a-no-s-1-3-07-2026.pdf/%40%40download/file#page=131) e as [orientações do FGTS Digital](https://www.gov.br/trabalho-e-emprego/pt-br/servicos/empregador/fgtsdigital/perguntas-frequentes/perguntas-frequentes). A conferência do exemplo 2 da [Receita Federal](https://www.gov.br/receitafederal/pt-br/assuntos/meu-imposto-de-renda/tabelas/exemplos-de-aplicacao-da-lei-15-270-2025) cobre somente o IRRF. Para R$ 4.000,00, a base simplificada ficou em R$ 3.392,80 e a redução absorveu os R$ 114,76 de imposto.
- Para 13º, feche o adiantamento antes da quitação. O motor recupera o bruto dessa parcela para o mesmo vínculo e ano. Adiantamento externo exige valor informado. Na rescisão, confira a parcela recuperada no perfil que inclui o 13º proporcional.
- No cadastro de convenção, anexe o instrumento ao GED. Use 24, 36 ou 60 meses para biênio, triênio ou quinquênio quando a cláusula assim determinar. Preencha o intervalo e o limite de repetições. Zero no intervalo significa adicional único, zero no limite significa sem teto de ocorrências. Marque os reflexos de cada provento. A apuração utiliza meses completos até o fim da competência. Evite lançar o mesmo adicional como progressão incorporada e rubrica recorrente. Um instrumento que só cobre parte do mês bloqueia o cálculo até revisão.
- Na rotina **Conferir folha fechada**, informe exclusivamente os valores compatíveis com a folha e pagamentos selecionados. Compare FGTS sem multa e a parcela previdenciária antes das compensações. Consulte as [origens da DCTFWeb](https://www.gov.br/pt-br/servicos/declarar-debitos-e-creditos-previdenciarios-e-de-outras-entidades-e-fundos).

**Fiscal** — Use o [pacote de simulação](examples/department-engines/fiscal-simulation.json) em uma empresa de testes. Com natureza VENDA_TESTE, cClassTrib 000001 e base de R$ 1.000,00, o resultado simulado é R$ 36,00 estadual mais R$ 9,00 municipal. A regra se aplica apenas ao exemplo. Cada apuração deve reunir os itens do mesmo tributo. Para o IS, 2500 milésimos representam 2,5 unidades. No real, informe um único resultado contábil agregado por tributo. Separe lucro e prejuízo. No presumido, reúna as atividades no mesmo cálculo e configure limite e acréscimo do período. Confira as [orientações da Receita sobre benefícios fiscais](https://www.gov.br/receitafederal/pt-br/centrais-de-conteudo/publicacoes/perguntas-e-respostas/beneficios-fiscais/perguntas-e-respostas-reducao-dos-incentivos-e-beneficios-tributarios-v5-final.pdf/%40%40download/file#page=10), a [LC 214 compilada](https://www.planalto.gov.br/ccivil_03/leis/lcp/lcp214compilado.htm) e a [classificação do documento fiscal](https://dfe-portal.svrs.rs.gov.br/Cff/ValidadorRtcNfe).

**Contábil** — Depois dos fechamentos, use **Comparar competência fechada dos três módulos**. Preencha uma cópia da [referência detalhada](examples/department-engines/period-reference-2026.json) com o identificador do estabelecimento, mês e totais validados. Cada conta deve aparecer uma vez com débitos e créditos postados no mês. Cada tributo deve aparecer uma vez com débito bruto e créditos separados. Para apurações antigas sem identificação, a chave é SEM_CODIGO. Informe uma linha por código de empregador e tipo de folha com bruto, descontos, líquido e encargos. Inclua também inssCents, irrfCents e fgtsCents para conferir os três valores separadamente. O resultado exibe o cálculo do ORBE menos o valor importado. Você pode usar dados anonimizados, sem CPF, senha ou certificado.

## Integração entre férias, 13º, rescisão e folha

**Férias por competência** — Cadastre a data inicial, final e o número de dias corridos em **Solicitar férias/afastamento**. Outro usuário revisa o pedido. Em **Calcular férias, 13º ou rescisão**, escolha Férias e deixe os dias em zero para usar a parte do período aprovado que cabe no mês. Um intervalo de 26 de novembro a 15 de dezembro resulta em 5 dias em novembro e 15 em dezembro. Execute e feche o cálculo de cada competência antes da mensal. Sem concessão aprovada, informar dias positivos gera apenas uma simulação, sem persistir uma folha.

O pacote define `vacationProration` para o saldo salarial. O cálculo usa dias do mês em `CALENDAR_DAYS` ou divisor 30 em `FIXED_30`. A folha mensal guarda a referência do recibo fechado, deduz os dias, acumula a base de INSS e desconta a contribuição já calculada. O IRRF das férias continua separado da folha mensal e incide uma vez sobre o recibo inteiro. Por isso, calcule primeiro a competência de início: ela grava o imposto total e a parte de cada mês. O mês seguinte usa essa parte e, se houver reajuste, retém apenas o complemento. O procedimento contempla uma apuração agrupada por trabalhador e competência. Pagamentos antecipados em caixa, vários recibos independentes, afastamentos concorrentes e diferenças retroativas de férias requerem revisão. Confira o [manual do eSocial sobre a remuneração de férias](https://www.gov.br/esocial/pt-br/documentacao-tecnica/manuais/mos-s-1-3-consolidada-ate-a-no-s-1-3-10-2026-com-marcacoes.pdf/%40%40display-file/file#page=110).

**Avos e desligamento** — Com o cálculo por datas ativado, o sistema conta os meses com ao menos 15 dias de vínculo conforme a [Lei 4.090](https://planalto.gov.br/ccivil_03/leis/l4090.htm). A referência padrão é o último dia da competência. Na primeira parcela, a projeção para dezembro exige a configuração `YEAR_END` ou uma data final explícita. Na rescisão, o limite automático é a data do desligamento. Informe competências sem direito no formato `2026-03,2026-06`. Afastamentos ou faltas que mudem o direito dependem de conferência. Desmarque a opção de datas para inserir avos e dias trabalhados manualmente.

Um perfil com componente `NOTICE_DAYS` pode fornecer `noticeScale` com `initialDays`, `daysPerCompletedYear` e `maximumDays`. Para testar uma escala de 30 dias iniciais, 3 por ano completo e máximo 90, confira a [Lei 12.506](https://www.planalto.gov.br/ccivil_03/_ato2011-2014/2011/lei/l12506.htm) e o instrumento aplicável. O prazo calculado não projeta automaticamente avos de outro ano.

A simulação e a aprovação mantêm a matrícula ativa. Use **Fechar rescisão aprovada e encerrar vínculos** com o ID da folha e confirme as datas. Esse comando tem efeito sobre todos os vínculos da rescisão e exige autorização para fechar folha e gerenciar colaboradores. O fechamento comum recusa rescisão. Se já houver férias ou salário processado no mês de desligamento, confira a composição e as bases. O fluxo bloqueia a combinação automática. A comunicação externa do desligamento permanece separada.

**Correções** — Enquanto o cálculo estiver aguardando revisão, outro usuário pode devolver a folha ou a apuração fiscal para correção com motivo. O histórico permanece disponível. Na folha, os apontamentos processados retornam à situação aprovada para reaproveitamento. O comando não reabre cálculos aprovados ou encerrados.

## Opções do pacote de regras

Estas opções são explícitas. Um pacote já aprovado continua com o resultado anterior até que uma nova versão as declare e passe por aprovação independente.

| Opção | Onde | Efeito |
|---|---|---|
| `reducesBases` | Rubrica de desconto | `true` reduz as bases marcadas em `incidences`, como em faltas e atrasos. Nova versão com desconto e incidência marcada precisa informar `true` ou `false`. |
| `incomeTaxDeduction` | Rubrica de desconto | Deduz o valor da base do IRRF, como na pensão alimentícia. Em férias, 13º, rescisão e pró-labore, informe a pensão no lançamento. |
| `overtimeBase` | Rubrica de provento | Soma o adicional, como periculosidade, ao valor-hora das horas extras. |
| `hourlyDivisors` | Rubrica de hora extra | Lista de `validFrom` e `divisor` em ordem de data. Se o divisor mudar dentro do mês, cada evento precisa da data trabalhada em `workDate`. |
| `excludedTaxes` | Regra `SIMPLES_PROGRESSIVE` | Retira do DAS os tributos indicados, como ICMS por substituição, usando `dasSharesBps` de cada faixa. Substitui `excludedShareBps`, que não permite detalhar a partilha. |
| `revenueLimitCents` | Regra `SIMPLES_PROGRESSIVE` | Interrompe o cálculo quando a RBT12 supera o limite. A revisão da versão alerta quando o campo falta. |
| `sublimitCents` | Regra `SIMPLES_PROGRESSIVE` | Acima dele, o usuário precisa informar se ICMS, ISS e IBS ainda são recolhidos no DAS. O campo de entrada é `sublimitStatus`: `WITHIN` ou `EXCEEDED`. |
| `localTaxes` | Faixa do Simples acima do sublimite | Alíquota, parcela a deduzir e partilha de ICMS, ISS e IBS, que seguem a faixa anterior. |
| `issCapBps` | Regra `SIMPLES_PROGRESSIVE` | Teto do ISS no DAS (500 = 5%). O excesso vai para os outros tributos da faixa. |
| `supplierRegime` | `match` de compras | `NORMAL`, `SIMPLES` ou `MEI`. O sistema lê da nota. Se ela não informar, a pessoa informa na revisão. |
| `creditSource` | Regra `CREDIT` | `DOCUMENT` usa o valor destacado pelo fornecedor do Simples. Sem o valor, ou acima da alíquota regular, o cálculo para. |
| `taxSource` | Regras de ICMS e ISS | `DOCUMENT` usa o imposto da nota e confere a alíquota. `rateBps` é o máximo aceito. Só funciona na apuração por lote. |
| `stateRates` | Regra de ICMS com `taxSource` | UF da empresa e alíquotas internas e interestaduais aceitas. `reduced` lista os destinos com alíquota menor. |
| `sublimitStatus` | Regras fora do DAS | `WITHIN` vale enquanto ICMS e ISS estão no DAS. `EXCEEDED` vale para empresa impedida. |
| `purchaseDifal` | Regra `DIFAL` de compras | UF, alíquotas internas aceitas e alíquota de importados. `internalRateBps` é a geral, usada quando a revisão não informa outra. Só funciona na apuração por lote. Com `reduced`, usa 7% para as origens listadas. Com `useOnly`, cobra só em uso, consumo e ativo. Com `doubleBase`, usa a base dupla. |
| `purchaseAdvance.partial` | Regra `ANTECIPACAO` | Cobra a antecipação parcial na revenda. `presumedCredit` desconta a alíquota interestadual, e `onTimeDiscountBps` só informa o desconto por pagar no prazo. `loads` lista a carga menor por NCM, com base legal e fim da vigência. Ela só vale quando a revisão confirma em `internalRateBps`. |
| `match.destination` | Regras `DIFAL` e `ANTECIPACAO` | Uma regra por estado do comprador. |
| `stateRates.others.internalBps` | Regra `ICMS` | Aceita número ou `{bps, from, to}`. A data da nota escolhe a alíquota. |
| `purchaseAdvance` | Regra `ANTICIPATION_TOTAL` de compras | UF, alíquotas internas aceitas e alíquota de importados. O IVA-ST vem da revisão da nota, em `stMarginBps`. Só funciona na apuração por lote. |
| `saleSubstitution` | Regra `MVA_ST` de vendas | UF e alíquotas internas usadas para conferir o ICMS-ST da nota. Só funciona na apuração por lote. |
| `OUTROS` em `dasSharesBps` | Regra `SIMPLES_PROGRESSIVE` | Soma dos tributos que o pacote não separa. |
| `minimumRateBps` | Regra de ISS com `taxSource` | Alíquota mínima aceita. |
| `NO_INCIDENCE` | Método de regra fiscal | Declara que a operação não gera débito nem crédito do tributo, como compras no DAS. Exige `taxCode`, `match.operation` e a justificativa em `description`, que fica na memória de cálculo. |

No Lucro Presumido, o fechamento fiscal de março, junho, setembro e dezembro exige a apuração consolidada aprovada quando o trimestre teve operações do pacote. Nos demais meses, o tributo não bloqueia.

O saldo de salário na rescisão paga o salário cheio quando todos os dias do mês foram trabalhados, com 28, 29, 30 ou 31 dias.

O sistema não aceita apuração de Imposto Seletivo antes de março de 2027. Confira a situação da cobrança com o responsável tributário antes de ativar qualquer regra de 2027.

Na conciliação, a ordem do extrato não altera o resultado. O movimento de data mais próxima fica com o lançamento e os empates seguem para revisão manual. O balanço e a DRE avisam quando uma conta com saldo está fora do mapa. O aviso não impede a aprovação.

## Lotes fiscais e mapeamentos

Cadastre as informações normalizadas dos documentos na recepção do lote, incluindo natureza da operação e os atributos usados pelo pacote. As informações precisam corresponder ao arquivo ativo, verificado no GED e identificado pelo mesmo hash. Valide cada documento. Em **Apurar tributo pelo lote validado**, informe lote, pacote, código do tributo e jurisdição. Para o Simples, indique RBT12 e FS12 quando aplicável. A base padrão é o valor bruto do documento. O envio de dados normalizados pela API admite `normalizedPayload.items` com `grossCents`, `taxableBaseCents` opcional e `metadata` por linha. A soma dos valores brutos deve coincidir com o documento. Apenas a primeira apuração ativa de um tributo por lote é aceita. Faça apurações consolidadas para os regimes de lucro.

Em **Configurações de cálculo → Contabilização de tributos, créditos e folha**, escolha as contas separadas para tributo devido, saldo a recuperar, adiantamentos, remuneração, encargos, líquido e retenções. Os campos são editáveis por operação. Salve para que os próximos formulários reutilizem os códigos.

## Resultados da execução local

A [conferência de 2026](HOMOLOGACAO_2026.md) mostra as referências, o resultado por empresa e mês e os requisitos para o aceite. Use `pnpm test:2026` com os serviços em execução para repetir o teste de banco, painéis e CSV.

A compilação e a suíte P0–P3 passaram. A última execução de `pnpm test` incluiu 147 testes da API e 20 de web e scripts, com zero falhas. Os 15 testes de formatos oficiais também fazem parte da suíte da API. A verificação de SQL preparou 1.115 consultas estáticas sem erros e executou 14 rotinas de conferência. A cópia cifrada foi restaurada em bancos temporários com 21 migrações e a tabela de reinos do Keycloak.

O navegador completou login e logout, abriu 13 rotas e selecionou 78 processos. Foram registradas 250 requisições sem falha. O teste verificou a abertura dos painéis, a troca de mês e os atalhos do catálogo. Com respostas simuladas, verificou cadastro, cancelamento de edição, alteração de conta, troca de empresa, abertura da apuração por lote e reaplicação de padrões. A integração em PostgreSQL verificou gravação, releitura, conflito de versão e cálculo, com reversão dos dados de teste. Não foram enviadas obrigações nem realizados pagamentos.

### Memórias de cálculo para reprodução

Estes são [casos automatizados](../apps/api/test/special-net.test.ts) do pacote de exemplo de 2026, sem dependentes nem outros descontos. Valores em reais. Os exemplos usam premissas próprias e não representam valores devidos a pessoas reais.

| Cenário | Bruto | INSS | IRRF | Adiantamento descontado | Líquido | FGTS fora do líquido |
|---|---:|---:|---:|---:|---:|---:|
| Férias de 30 dias sobre 3.000,00 com terço | 4.000,00 | 368,58 | 0,00 | 0,00 | 3.631,42 | 320,00 |
| 13º de 12 avos sobre 4.000,00, primeira parcela | 2.000,00 | 0,00 | 0,00 | 0,00 | 2.000,00 | 160,00 |
| Mesmo 13º, quitação sobre o total anual | 4.000,00 | 368,58 | 0,00 | 2.000,00 | 1.631,42 | 160,00 |
| Rescisão de exemplo, salário de 4.000,00, saldo de 15 dias, 6 avos de 13º e 15 dias de férias indenizadas com terço, sem aviso ou multa | 6.666,67 | 311,36 | 0,00 | 0,00 | 6.355,31 | 320,00 |
| Pró-labore, contribuição de 11% e CPP de 20% neste cenário | 4.000,00 | 440,00 | 0,00 | 0,00 | 3.560,00 | 0,00 |

No 13º, o líquido das duas parcelas soma R$ 3.631,42. A quitação considera o valor anual e baixa o adiantamento na conta separada. No pró-labore, o encargo patronal simulado é de R$ 800,00. As bases efetivas devem ser confirmadas pelo responsável. Veja também a [orientação do INSS sobre remuneração de sócios e prestadores](https://www.gov.br/inss/pt-br/noticias/saiba-como-comprovar-as-remuneracoes-de-prestadores-de-servicos).

## Validação técnica reproduzível

- Rode `pnpm homologate:p0-p3` com os serviços de infraestrutura disponíveis e sem outra API na porta 3001. Os cenários de `scripts/check-departments.mjs` usam PostgreSQL local, aprovação por segundo perfil e reversão da transação. No Windows com OneDrive, se a limpeza da pasta gerada `apps/web/.next` falhar, pare o servidor web e renomeie somente essa pasta gerada antes de compilar de novo.
- Depois de subir os serviços, rode `pnpm test:ui`. O teste de interface usa uma empresa simulada para editar padrões sem alterar nenhum CNPJ real. A persistência em PostgreSQL é verificada pelo teste departamental. Abrir uma opção na tela não comprova toda a operação.
- Para repetir o teste de XML, a imagem local usa o Dockerfile de validação e as ferramentas de linha de comando. As versões e endereços dos arquivos públicos estão no [registro de esquemas](official-layouts/official-schema-sources-2026-12-15.json). Na pasta do projeto, o PowerShell pode preparar o ambiente de desenvolvimento com os comandos abaixo. O instalador atualiza o diretório local de esquemas. Confira o manifesto e preserve pacotes particulares antes de uma nova instalação.

```powershell
Get-Content -Raw (Get-ChildItem infra -Recurse -Filter 'Dockerfile.official-runtime').FullName | docker build -t orbe-official-local:validation -
$out = New-Item -ItemType Directory -Path "$PWD\var\official-schemas" -Force
$mount = @('--mount',"type=bind,source=$PWD\scripts\official,target=/app/scripts/official,readonly",'--mount',"type=bind,source=$PWD\docs\official-layouts,target=/app/docs/official-layouts,readonly",'--mount',"type=bind,source=$($out.FullName),target=/app/var/official-schemas")
docker run --rm --network none @mount orbe-official-local:validation node scripts/official/check-tools.mjs
docker run --rm @mount orbe-official-local:validation node scripts/official/install-schemas.mjs
node scripts/official/check-local-xsd.mjs
```

Em desenvolvimento, `ORBE_LOCAL_XSD_DOCKER=1` ativa a validação XSD em contêiner sem rede. O teste exercita rejeições de cinco eventos do eSocial e de DPS NFS-e 1.01 e 1.02. A instalação local ainda precisa dos pacotes de NF-e, CT-e e do provedor ABRASF da região. Assinatura, procuração, conexão oficial, protocolo e retorno precisam de evidências próprias. Registre os resultados no [roteiro de homologação](official-layouts/P3_OFFICIAL_HOMOLOGATION_CHECKLIST.md).

O [mapa de menus e do portal](MENUS_E_PORTAL.md) identifica os critérios de exibição, o fluxo de propostas e os testes com contrato temporário.
