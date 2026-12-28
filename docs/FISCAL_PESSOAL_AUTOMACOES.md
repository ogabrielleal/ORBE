# Conferência fiscal, folha e tarefas

Ao alternar entre Tarefas e Fiscal, confira o escritório no seletor. A seleção é lembrada no navegador enquanto o vínculo continuar disponível. Sem seleção válida, a lista prioriza o vínculo ativo mais antigo.

## Documentos e lotes

1. Em [Fiscal → Documentos e lotes](http://localhost:3000/departments/operations?module=fiscal&routine=docs), confira a empresa e a competência. As **Etapas da competência** mostram pendências e levam à rotina correspondente. Também há um atalho em Tarefas → Documentos.
2. Abra **Importar documentos** e use **Anexar XMLs** para um ou vários arquivos. Cada XML deve ter até 10 MB e conter uma NF-e, NFC-e ou NFS-e da empresa. O seletor do GED também permite reaproveitar um arquivo entre os 100 documentos mais recentes. A tela lista as falhas e mantém os válidos no rascunho. O original é guardado no GED durante o envio e permanece lá se a nota for retirada do rascunho.
3. Filtre por nota, descrição ou código e use **Com alertas**. Confira partes, sentido, data, chave, quantidades, descontos, frete e total. Abra **Editar item, bases e valores** para revisar tributos. O leitor de NFS-e prepara uma linha consolidada. Leiautes municipais podem exigir ajustes manuais. A leitura não autentica assinatura nem consulta autorização fiscal.
4. A triagem local classifica a descrição. As sugestões de códigos comparam os termos do item com as descrições das regras do pacote aprovado para a empresa, regime, competência e jurisdição. Confira regra, versão e fontes antes de escolher **Aplicar sugestão ao item**. Ausência de fonte, conflito ou descrição insuficiente deixam a decisão com o revisor. O pacote fornece as referências e o operador confirma a aplicabilidade ao produto.
5. Registre o lote e abra **Corrigir e validar**. Selecione uma nota recebida. Antes da validação, é possível rever os códigos e completar bases ausentes. Justifique as alterações e registre a fonte em **Justificativa / observação**. A conferência verifica o valor anterior, preserva bases já preenchidas, inclusive zero, e mantém o XML original. Rejeições também exigem motivo. Para uma nota já validada, consulte a revisão e a memória da apuração.
6. Em **Apurações**, confira as prévias por tributo. O motor usa as regras da versão aprovada, independentemente do classificador. Para XMLs importados, cada tributo com base própria exige o campo específico. IBS e CBS usam a base comum e o IS tem classificação e base próprias. Em lotes mistos, a separação requer regras explícitas de operação e cobertura pelo pacote. Um item sem enquadramento ou com regras ambíguas exige revisão. Confira a receita e a folha acumuladas quando solicitadas.
7. Em **Relatórios**, compare os valores informados em **IBS, CBS e Imposto Seletivo** com as memórias. Filtre por data, contraparte, CFOP, acumulador, finalidade, lote e situação. Confira a aprovação, as obrigações e as pendências antes de integrar na contabilidade e fechar.

Os links de consulta incluem a [LC 116, arts. 1º, 3º e 6º](https://www.planalto.gov.br/ccivil_03/leis/lcp/lcp116.htm) para serviços, a [LC 87, arts. 2º, 19 e 20](https://www.planalto.gov.br/ccivil_03/leis/lcp/lcp87.htm) para ICMS, a [LC 123, art. 18](https://www.planalto.gov.br/ccivil_03/leis/lcp/lcp123.htm) para o Simples e a [LC 214, art. 4º](https://www.planalto.gov.br/ccivil_03/leis/lcp/lcp214.htm) para consulta sobre IBS e CBS. Confirme a vigência, as exceções e a norma estadual ou municipal da operação. Referências gerais e fontes específicas do pacote devem ser conferidas pelo responsável fiscal.

### Catálogo fiscal por empresa

Abra [Fiscal → Catálogo fiscal](http://localhost:3000/departments/operations?module=fiscal&routine=catalog). A busca funciona localmente. O sistema não envia o texto da nota, o CNPJ nem o cadastro do produto aos portais públicos.

- **Tabelas oficiais** permite consultar NCM por código, descrição e hierarquia. Confira o ato de origem no Classif. Para IBS e CBS, pesquise pelo CST, pela classe ou pela situação. A tela apresenta o dispositivo legal, o anexo quando informado, a vigência e os modelos da tabela consultados pelo ORBE. A classe do IS é independente.
- **Produtos da empresa** mostra os vínculos do pacote e os itens de NF-e e NFC-e da competência. Totais antigos sem itens não são convertidos em produtos. Em **Documentos e lotes**, o botão **Consultar catálogo fiscal** permite selecionar os códigos em uma nota. Selecionar uma classe não comprova que a operação satisfaz as condições da norma.
- **Conferir regras** reproduz as apurações com os dados originais, incluindo os itens anteriores no arredondamento por período. Compara a memória e o valor registrado, confere fontes, aprovação independente, regime e vigência. O resultado é uma verificação técnica. Uma configuração atual diferente da usada na competência também precisa de revisão.

#### Preparar uma versão

1. Selecione a empresa e uma competência aberta coberta pela versão ativa, posterior ao seu mês inicial. Abra **Produtos da empresa → Preparar classificações para revisão**.
2. Selecione uma regra com operação explícita. Preencha a descrição técnica, pesquise a NCM e selecione **Usar NCM**. Quando aplicável, consulte a tabela de IBS/CBS e use **Usar CST e classe**. Revise a base legal e registre as condições específicas. Use **Incluir na revisão** para cada produto.
3. Confira a lista e crie o rascunho. A rotina exige permissões de gestão de documentos e regras. O servidor confere a tabela local, a fonte, a versão e a empresa. Não existe ativação automática. Cada classificação criada nessa tela é restrita ao estabelecimento selecionado. As condições e os parâmetros do cálculo são preservados.
4. Em **Pacotes de regras**, outro responsável deve examinar a versão e as fontes antes de aprovar. A ativação é separada da aprovação. A nova versão vale para o pacote compartilhado, respeitando o vínculo de cada classificação com a empresa e a vigência da versão anterior. Um pacote com versão pendente exige concluir essa revisão antes de gerar outro rascunho.

#### Atualizar as referências locais

A cópia de 27/12/2026 reúne 10.516 NCM de oito dígitos e 173 registros de cClassTrib, incluindo registros com data final. A [Receita Federal](https://www.gov.br/receitafederal/pt-br/assuntos/aduana-e-comercio-exterior/classificacao-fiscal-de-mercadorias/download-ncm-nomenclatura-comum-do-mercosul) disponibiliza a NCM vigente. Consulte o [histórico do Classif](https://portalunico.siscomex.gov.br/classif/#/nomenclatura/avancada?perfil=publico) em outras datas. A [tabela da SVRS](https://dfe-portal.svrs.rs.gov.br/CFF/ClassificacaoTributaria) traz as situações de IBS/CBS. A associação de NCM e cClassTrib depende das características da operação.

Execute `node scripts/update-fiscal-catalog.mjs` para atualizar a cópia pública, ou forneça como argumentos o arquivo JSON original do Classif e o HTML da consulta pública da SVRS. O script verifica os formatos e grava as origens e os hashes em `apps/web/public/fiscal/catalog.json`. O servidor usa esse mesmo arquivo na criação dos rascunhos. Preserve o caminho relativo entre API e Web na instalação. Revise as alterações de vigência e publique a nova cópia com os dois serviços. Nenhuma atualização da tabela edita os pacotes ativos.

### Como vincular produtos à base legal

Em **Pacotes de regras → Adicionar versão**, anexe o JSON do pacote. Se a regra de cálculo já especifica os códigos e possui descrição, a triagem usa esses campos e apresenta as fontes da versão. Para associar produtos distintos à mesma regra sem mudar os critérios do cálculo, inclua a lista opcional `classifications` dentro da regra. Ela deve ter um tributo e uma operação explícita em `match.operation`.

Exemplo fictício de um trecho da regra, exclusivo para testes

```json
{
  "classifications": [
    {
      "description": "Produto sintético de conferência",
      "match": { "ncm": "00000001" },
      "legalBasis": "Referência sintética para teste",
      "sourceUrl": "https://example.invalid/fixture"
    }
  ]
}
```

Registre a fonte no formulário da versão com o título, o mesmo endereço HTTPS e a data da consulta. Use descrições técnicas, códigos verificados e o dispositivo aplicável em cada caso. A aprovação independente verifica formato, vínculo com a referência e compatibilidade com a regra. A equipe fiscal verifica o conteúdo da fonte. Depois da ativação e conforme a vigência, o sistema poderá apresentar a referência ao lado da sugestão. Nenhum código deste exemplo deve ser usado na escrituração de uma empresa.

Na modalidade de IS exclusivamente por unidade, o motor confere quantidade e unidade, sem presumir base monetária. Nas modalidades com parcela percentual, informe a base do IS.

## Livros, acompanhamento e apuração

- **Entradas, saídas e ISS** usam documentos elegíveis, conciliados e com direção identificada. O acompanhamento também mostra pendências e cancelamentos. Saídas tem resumo por situação, Modelo 1 por documento e Modelo 2 por item. Um traço indica informação ausente ou sem aplicação.
- **Configurações da empresa** permite informar o código IBGE do município do ISS, a UF do livro eletrônico e o código da obrigação estadual. O espelho aparece quando a UF coincide com o cadastro e há obrigação estadual correspondente na competência, sem rejeição ou cancelamento. Use a tela de obrigações para consultar o protocolo. Imprimir o espelho não gera arquivo oficial nem transmite dados.
- **Faturamento** separa a movimentação bruta por natureza. A coluna de vendas e serviços considera saídas com descrições reconhecidas de venda, revenda ou prestação. Revise naturezas personalizadas, descontos e devoluções antes de conciliar a receita.
- **Produtos e estoque** agrupa por código, NCM e unidade. O saldo final é uma estimativa da seleção. Depende de código, quantidades, unidade e saldo inicial consistente. Não há conversão de unidades nem baixa física.
- Em [Fiscal → Relatórios](http://localhost:3000/departments/operations?module=fiscal&routine=reports), confira bases, débitos, créditos, saldos, adicional de IRPJ, memórias por regra, Simples, fator R e obrigações. Confira o estado do processamento antes de usar valores de prévia.
- A partilha do DAS depende dos dados da faixa aprovada. O campo opcional `annex` identifica o anexo. Em `dasSharesBps`, os pesos inteiros da parcela líquida devem somar 10.000. Por exemplo, `{"IRPJ":5000,"CSLL":3000,"ISS":2000}` é um cenário artificial de teste, sem validade fiscal. O sistema distribui centavos pelo maior resto. Sem partilha, exibe o total da linha e sinaliza a ausência. Apurações antigas não são recalculadas automaticamente.

## Pessoal

Em [Pessoal → Folha mensal](http://localhost:3000/departments/operations?module=payroll&routine=monthly), confira o empregador, vínculos, afastamentos, ponto e pacote de cálculo. Em **Calcular folha mensal**, preencha os vínculos pendentes ou importe um ou mais CSVs. O preenchimento inicia dependentes e adiantamentos em zero. Confirme cada valor. A importação agrupa as rubricas por matrícula, verifica duplicidades e sinaliza eventos já incluídos pelo ponto aprovado. Revise o processamento, os encargos e o fechamento antes da integração.

### Modelos para importar movimentos

Use **Baixar modelo CSV** no formulário correspondente. Salve em UTF-8 com ponto e vírgula, uma linha por movimento e valores em reais sem separador de milhar. Cada arquivo deve ter até 10 MB. A empresa e a competência (AAAA-MM) devem coincidir com o painel. A importação substitui as linhas do rascunho após confirmação. Uma linha inválida impede a substituição e indica o arquivo e a linha.

| Rotina | Cabeçalho | Conferência |
| --- | --- | --- |
| Folha mensal | `cnpj;competencia;matricula;dependentes;adiantamento;rubrica;quantidade;valor` | Repita os dados da pessoa para cada rubrica. Com quantidade, o valor é unitário. Sem quantidade, é o total do evento. |
| Lançamento | `cnpj;competencia;conta;debito;credito` | Use contas ativas e um lado por linha. As linhas selecionadas formam um único lançamento equilibrado. |
| Conciliação | `cnpj;competencia;conta;id;data;valor;referencia` | Escolha a conta antes do envio. Use identificador único, data AAAA-MM-DD e sinal negativo para um crédito no razão. |

### Conferência da folha

Em [Pessoal → Relatórios](http://localhost:3000/departments/operations?module=payroll&routine=reports), use resumo, extrato e movimentos para comparar valores e rubricas. Informativas dependem da discriminação na origem. Consulte admissões e confira dependentes pela quantidade e pelas rubricas disponíveis, sem relação nominal.

INSS, IRRF, Empresa e FGTS e Analítico GPS usam o processamento escolhido. O analítico deixa a soma em aberto quando faltam parcelas. Ele não emite guia nem deduz compensações. Para conferir os encargos, consulte a [Lei 8.212, art. 22](https://www.planalto.gov.br/ccivil_03/leis/l8212cons.htm) e o regime da empresa.

As provisões mensais são estimativas com base no salário da folha mensal fechada. Confira tempo de vínculo, faltas, afastamentos, médias e convenção antes de contabilizar. Referências para revisão incluem a [CLT, art. 130](https://www.planalto.gov.br/ccivil_03/decreto-lei/del5452.htm), a [Constituição, art. 7º, XVII](https://www2.senado.leg.br/bdsf/bitstream/handle/id/685819/CF88_EC135_2025.pdf#page=18) e a [Lei 4.090, art. 1º](https://www.planalto.gov.br/ccivil_03/leis/l4090.htm).

Em **Recibos de folha** ou **Recibos de adiantamento**, filtre por empregador e matrícula. Use **Imprimir lote** e selecione a impressora ou PDF. São exibidos apenas processamentos fechados. O adiantamento corresponde ao valor compensado na folha mensal. Confira a identificação pelo código do empregador e pela matrícula, além da efetivação do pagamento, antes da assinatura.

## Contábil

Em [Contábil → Integrações](http://localhost:3000/departments/operations?module=accounting&routine=integrations), confira as origens fiscais e da folha ainda sem lançamento. Verifique o plano de contas e as contas de contrapartida antes de integrar. Para movimentos independentes, em **Lançamentos** abra **Validar lançamento**. Revise e aprove antes de postar. Em **Conciliação**, compare o extrato com o razão. Consulte as diferenças, as demonstrações e as pendências das origens antes do fechamento.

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
