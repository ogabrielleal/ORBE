# Conferência fiscal, folha e tarefas

Ao alternar entre Tarefas e Fiscal, confira o escritório no seletor. A seleção é lembrada no navegador enquanto o vínculo continuar disponível. Sem seleção válida, a lista prioriza o vínculo ativo mais antigo.

## Documentos e lotes

1. Em [Fiscal → Documentos e lotes](http://localhost:3000/departments/operations?module=fiscal&routine=docs), escolha a empresa e a competência. Também há um atalho em Tarefas → Documentos.
2. Em **Receber lote de documentos**, selecione um XML ativo entre os últimos 100 arquivos do escritório. Clique em **Ler itens do XML**. Repita para acrescentar outros arquivos ou preencha os campos manualmente.
3. Confira a chave, as partes, a data, o sentido, as quantidades, os descontos, o frete, as bases e os tributos antes de registrar. O leitor prepara um rascunho de uma NF-e, NFC-e ou NFS-e por arquivo. Exige o CNPJ selecionado como emitente ou destinatário. Na NFS-e, um valor consolidado vira uma linha. Leiautes municipais podem exigir preenchimento manual. O carregamento não verifica assinatura nem consulta autorização na prefeitura ou na Sefaz.
4. Em **Conferência por item**, abra os alertas, confira a regra, a versão e o valor aplicados, quando disponíveis, e consulte as fontes. A triagem local usa um classificador de texto com vocabulário limitado. A sugestão não altera o documento e não aprova o enquadramento. A direção vem dos campos da operação, das partes e do CFOP. Sem dados suficientes, a tela pede confirmação. Um documento antigo sem itens mostra apenas o total.
5. Selecione o período de emissão dentro da competência e filtre por contraparte, CFOP, acumulador, finalidade, lote e situação. Os filtros são aplicados antes dos agrupamentos. **Exportar CSV** e **Imprimir / PDF** abrangem a seleção completa.

Os links de consulta incluem a [LC 116, arts. 1º, 3º e 6º](https://www.planalto.gov.br/ccivil_03/leis/lcp/lcp116.htm) para serviços, a [LC 87, arts. 2º, 19 e 20](https://www.planalto.gov.br/ccivil_03/leis/lcp/lcp87.htm) para ICMS, a [LC 123, art. 18](https://www.planalto.gov.br/ccivil_03/leis/lcp/lcp123.htm) para o Simples e a [LC 214, art. 4º](https://www.planalto.gov.br/ccivil_03/leis/lcp/lcp214.htm) para consulta sobre IBS e CBS. Confirme a vigência, as exceções e a norma estadual ou municipal da operação. Referências gerais e fontes específicas do pacote devem ser conferidas pelo responsável fiscal.

## Livros, acompanhamento e apuração

- **Entradas, saídas e ISS** usam documentos elegíveis, conciliados e com direção identificada. O acompanhamento também mostra pendências e cancelamentos. Saídas tem resumo por situação, Modelo 1 por documento e Modelo 2 por item. Um traço indica informação ausente ou sem aplicação.
- **Configurações da empresa** permite informar o código IBGE do município do ISS, a UF do livro eletrônico e o código da obrigação estadual. O espelho aparece quando a UF coincide com o cadastro e há obrigação estadual correspondente na competência, sem rejeição ou cancelamento. Use a tela de obrigações para consultar o protocolo. Imprimir o espelho não gera arquivo oficial nem transmite dados.
- **Faturamento** separa a movimentação bruta por natureza. A coluna de vendas e serviços considera saídas com descrições reconhecidas de venda, revenda ou prestação. Revise naturezas personalizadas, descontos e devoluções antes de conciliar a receita.
- **Produtos e estoque** agrupa por código, NCM e unidade. O saldo final é uma estimativa da seleção. Depende de código, quantidades, unidade e saldo inicial consistente. Não há conversão de unidades nem baixa física.
- Em [Fiscal → Relatórios](http://localhost:3000/departments/operations?module=fiscal&routine=reports), confira bases, débitos, créditos, saldos, adicional de IRPJ, memórias por regra, Simples, fator R e obrigações. Confira o estado do processamento antes de usar valores de prévia.
- A partilha do DAS depende dos dados da faixa aprovada. O campo opcional `annex` identifica o anexo. Em `dasSharesBps`, os pesos inteiros da parcela líquida devem somar 10.000. Por exemplo, `{"IRPJ":5000,"CSLL":3000,"ISS":2000}` é um cenário artificial de teste, sem validade fiscal. O sistema distribui centavos pelo maior resto. Sem partilha, exibe o total da linha e sinaliza a ausência. Apurações antigas não são recalculadas automaticamente.

## Pessoal

Em [Pessoal → Relatórios](http://localhost:3000/departments/operations?module=payroll&routine=reports), use resumo, extrato e movimentos para comparar valores e rubricas. Informativas dependem da discriminação na origem. Consulte admissões e confira dependentes pela quantidade e pelas rubricas disponíveis, sem relação nominal.

INSS, IRRF, Empresa e FGTS e Analítico GPS usam o processamento escolhido. O analítico deixa a soma em aberto quando faltam parcelas. Ele não emite guia nem deduz compensações. Para conferir os encargos, consulte a [Lei 8.212, art. 22](https://www.planalto.gov.br/ccivil_03/leis/l8212cons.htm) e o regime da empresa.

As provisões mensais são estimativas com base no salário da folha mensal fechada. Confira tempo de vínculo, faltas, afastamentos, médias e convenção antes de contabilizar. Referências para revisão incluem a [CLT, art. 130](https://www.planalto.gov.br/ccivil_03/decreto-lei/del5452.htm), a [Constituição, art. 7º, XVII](https://www2.senado.leg.br/bdsf/bitstream/handle/id/685819/CF88_EC135_2025.pdf#page=18) e a [Lei 4.090, art. 1º](https://www.planalto.gov.br/ccivil_03/leis/l4090.htm).

Em **Recibos de folha** ou **Recibos de adiantamento**, filtre por empregador e matrícula. Use **Imprimir lote** e selecione a impressora ou PDF. São exibidos apenas processamentos fechados. O adiantamento corresponde ao valor compensado na folha mensal. Confira a identificação pelo código do empregador e pela matrícula, além da efetivação do pagamento, antes da assinatura.

## Tarefas e automações

Em [Tarefas](http://localhost:3000/operations), use **Carregar mais tarefas** para avançar em grupos de 50. Contagens, filtros e ordenação consideram as tarefas carregadas. Atualizar reinicia a consulta. Use prazo, departamento, competência, prioridade, cliente e situação para localizar a tarefa. Abra os detalhes para conferir histórico, dependências, checklist e próximas ações permitidas.

O processo de automações executa em separado da API. Verifique se já existe uma instância antes de iniciá-lo. Para execução manual no projeto compilado, use `pnpm --filter @orbe/api worker`. O serviço usa a hora da transação do PostgreSQL para assinar o contexto e descarta conexões interrompidas. Após suspensões, confira erros de conexão, identidade e a execução mais recente. As permissões de cada rotina continuam obrigatórias.

## Verificação local

Com os serviços locais ativos e a conta de desenvolvimento configurada, execute na raiz do projeto.

```sh
pnpm typecheck
pnpm test
node scripts/check-reports.mjs
node scripts/check-ui.mjs
node scripts/check-2026-ui.mjs --live
node scripts/check-public-portal.mjs
```

O teste de relatórios usa login local e respostas simuladas para XML, lotes, folhas e tarefas. A conferência ao vivo lê os registros disponíveis. Os testes não homologam regras de clientes, pagamentos, integrações externas nem transmissões governamentais.
