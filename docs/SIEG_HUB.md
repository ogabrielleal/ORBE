# Importação fiscal pelo SIEG Hub

Em **Fiscal → Documentos e lotes → Importar documentos → Buscar no SIEG Hub**, confira a empresa e a competência de emissão. Escolha o modelo e o papel da empresa. Cada clique solicita uma página. A consulta é manual e somente de leitura no provedor. O botão de importação guarda os arquivos aceitos no GED e prepara um rascunho. Descartar o rascunho não exclui os originais do GED.

A tela aceita NF-e, NFC-e, NFS-e, CT-e e CF-e com um documento por XML. Confira separadamente a autorização, a assinatura e possíveis cancelamentos, inclusive os posteriores à emissão. O papel de emitente ou destinatária é um filtro de busca. Confira também o sentido fiscal da operação no rascunho.

## Conexão de parceiro para escritórios

A [documentação de sistemas externos da SIEG](https://integracoes.sieg.com/sistema-externo/docs/introducao-a-api) prevê aprovação do parceiro e consentimento do cliente. A opção de parceiro e o modo direto são independentes. A credencial OAuth de uma empresa conectada tem precedência no download. Se a autorização vencer, a empresa precisa reconectar.

1. Cadastre o sistema na SIEG e informe o endereço público do ORBE seguido de `/sieg-callback.html`. Use HTTPS e a mesma origem da tela que inicia a operação. Evite registrar a query string dessa rota em logs de acesso.
2. Em um arquivo privado fora do repositório, restrito ao serviço da API e ao worker, configure os campos a seguir. O segredo da SIEG e a chave de criptografia nunca devem chegar ao navegador. Use 32 bytes aleatórios codificados em Base64 para a chave de criptografia. Guarde uma cópia protegida. A substituição da chave sem migrar os dados impede a leitura das autorizações existentes.

```json
{
  "clientId": "<identificador do parceiro>",
  "secretKey": "<segredo do parceiro>",
  "redirectUri": "https://erp.example.com/sieg-callback.html",
  "encryptionKey": "<32 bytes aleatórios em Base64>"
}
```

3. Configure `ORBE_SIEG_PARTNER_FILE` com o caminho absoluto desse arquivo na API e no worker e reinicie ambos. A implantação exige a migração 025. O worker usa a identidade de automação do ORBE.
4. Como administrador do escritório com gestão de assinatura e acesso a documentos fiscais, escolha a empresa em **Fiscal → Documentos e lotes → Importar documentos → Buscar no SIEG Hub**. Clique em **Conectar com SIEG** e autorize somente leitura. Mantenha a tela original aberta. Conclua em até dez minutos.
5. A autorização fica vinculada ao escritório, à empresa e ao administrador que autorizou. O servidor guarda o token cifrado. O worker procura autorizações a renovar a cada 15 minutos, a partir do 27º dia. A validade prevista é de 30 dias. Se o administrador perder o acesso, reconecte com uma conta autorizada.
6. Para revogar o acesso, use **Desconectar SIEG**. Se houver uma chave de acesso direto configurada separadamente para a empresa, remova-a também para impedir consultas por essa via.

Nos novos contratos, Profissional, Escritório e Enterprise incluem o conector. No Essencial, contrate o adicional em **Assinatura → Adicionais disponíveis** por R$ 39,90 ao mês. A conta SIEG é contratada pelo escritório. Ao incluir adicionais, as faturas com valor diferente do plano exigem pagamento separado.

O teste local com `node scripts/check-sieg-disposable.mjs --launch` usa respostas simuladas para a troca, a renovação, o download e a revogação. Após aprovação do parceiro, confira o retorno da SIEG, o endereço cadastrado, a renovação e a leitura de uma empresa autorizada antes de liberar a integração externa. A renovação automática da credencial não inicia importações.

## Acesso direto para uso próprio

1. Use o acesso direto de cliente SIEG. Em um arquivo privado fora do repositório e de pastas sincronizadas, grave um objeto JSON por escritório e por estabelecimento. Substitua os identificadores de exemplo pelos UUIDs do ORBE. Restrinja a leitura à conta que executa a API e à administração responsável.
2. Na configuração do servidor da API, defina `ORBE_SIEG_CONFIG_FILE` com o caminho absoluto desse arquivo e reinicie a API. Não coloque a chave em variáveis públicas do navegador, logs ou arquivos versionados. A API relê o arquivo a cada consulta.
3. Use `ORBE_ANTIVIRUS_MODE=clamav` e o host do ClamAV acessível pela API. No ambiente local com a porta 3310 publicada, use `ORBE_CLAMAV_HOST=127.0.0.1`. O Fiscal exige originais com verificação concluída.
4. Com a chave autorizada, confira primeiro uma competência conhecida. Compare chaves, totais e itens com o Cofre do SIEG. A indicação de configuração na tela atesta somente que há uma chave para a empresa. A autenticação real ocorre ao buscar a primeira página.

```json
{
  "<uuid-do-escritorio>": {
    "<uuid-da-empresa-a>": { "apiKey": "<chave-autorizada-a>" },
    "<uuid-da-empresa-b>": { "apiKey": "<chave-autorizada-b>" }
  }
}
```

O ORBE exige acesso ao Fiscal e ao GED, com permissões de gestão dos documentos fiscais, leitura, escrita e download. O servidor obtém o CNPJ numérico de 14 dígitos da empresa ativa no escritório selecionado. O endpoint de configuração devolve apenas a indicação de presença da chave.

O conector segue a [autenticação direta](https://integracoes.sieg.com/clientes-sieg/docs/json-web-token-jwt) e o [download de XMLs](https://integracoes.sieg.com/clientes-sieg/docs/baixar-xmls) do [Swagger do SIEG](https://api.sieg.com/swagger/ui/index). Até 50 documentos por página e duas consultas por minuto por chave. O controle local vale por processo. Se houver várias instâncias, o limite global do provedor continua valendo. Em caso de HTTP 429, aguarde o tempo indicado. Na consulta manual, a repetição de páginas depende do operador.

O servidor lê o ZIP em memória, sem extrair arquivos em disco. Limites de 10 MiB por XML e de 25 MiB descompactados por página. Lotes acima dos limites exigem seleção manual dos arquivos. Arquivos repetidos, inválidos ou fora do filtro são contados na tela. Uma página cheia pode levar a uma página seguinte vazia. Se houver falha de envio ao GED, volte ao início da consulta e repita a página. As chaves e os hashes existentes são conferidos no rascunho.

## Sincronização automática por empresa

1. Aplique a migração `026_sieg_sync`. Configure o acesso de leitura do SIEG na API e no processo de automação. Confira o ClamAV, o armazenamento do GED, o plano e o usuário de automação. O processo deve executar com `ORBE_PROCESS_ROLE=worker` ou `all`.
2. Em **Fiscal → Documentos e lotes → Importar documentos → Buscar no SIEG Hub**, confirme a empresa e conecte a conta. O gestor com acesso ao Fiscal e ao GED pode abrir **Sincronização automática** e escolher **Ativar sincronização**. Cada empresa tem sua própria autorização. Não é preciso deixar a página aberta.
3. Use **Atualizar situação** para consultar o último processamento, a próxima tentativa, os totais acumulados e os 12 arquivos mais recentes. **Pausar sincronização** mantém o histórico e a posição das consultas. Desconectar o parceiro também pausa a empresa.
4. Confira os lotes recebidos antes de validar. O período do lote vem da emissão do documento. O mês selecionado na tela controla apenas a busca manual.

### Como os arquivos são processados

A primeira busca cobre 30 dias, incluindo hoje em São Paulo. Os documentos usam a data de envio ao SIEG e os eventos usam a data do evento. O serviço repete o último dia consultado e o anterior, avança em janelas de até 30 dias e guarda a página por modelo, papel e empresa. O ciclo consulta emitente e destinatário e inclui tomador e remetente para o CT-e. Cada página cheia de 50 registros mantém a janela até terminar. A próxima consulta fica disponível após 32 segundos e o próximo ciclo, uma hora após o término. A fila é verificada a cada 15 segundos. Em caso de limite do provedor, o serviço respeita o tempo de espera e tenta novamente. Outras falhas preservam a posição para a próxima passagem pelo mesmo filtro.

Os originais aceitos passam pelo antivírus e ficam no GED. A mesma chave não cria dois lançamentos na empresa. Uma compra e a venda correspondente podem compartilhar o original em duas empresas do mesmo escritório. O sistema guarda divergências de valores, conteúdo diferente para uma chave existente e emissões de períodos fechados para revisão manual. XMLs ilegíveis, incompatíveis, sem participação confirmada ou eventos não reconhecidos entram no contador de ocorrências ignoradas. Esse contador pode repetir uma ocorrência quando as janelas se sobrepõem.

A [consulta de eventos da SIEG](https://integracoes.sieg.com/clientes-sieg/docs/baixar-eventos) cobre NF-e, NFC-e e CT-e. O ORBE confere chave, emitente, tipo, sequência, ambiente e retorno do protocolo no XML processado. Aceita 110111 e, na NFC-e, 110112. Para CF-e e NFS-e o reconhecimento depende do retorno de `CFeCanc` ou da confirmação de cancelamento ABRASF junto à nota em `CompNfse` na [consulta de XMLs](https://integracoes.sieg.com/clientes-sieg/docs/baixar-xmls). A disponibilidade desses arquivos depende do provedor. Eventos de terceiros precisam de um original identificado na mesma empresa. Confira manualmente eventos anteriores à janela inicial, eventos sem original e layouts municipais não reconhecidos.

O cancelamento impede a validação e retira o documento da prévia. Confira a situação oficial antes de rejeitar a nota e registre a justificativa. Se a nota já foi validada, o sistema protege a aprovação, a contabilização e o fechamento. É possível rejeitá-la em período aberto sem apurações vigentes. Regularize apurações anteriores com a equipe responsável. Nenhum evento estorna lançamentos ou reabre períodos automaticamente. A leitura não substitui a verificação da assinatura e da situação na autoridade fiscal.

## Do XML sincronizado ao lançamento contábil

Em **Fiscal → Documentos e lotes**, abra **SIEG · Conferência fiscal** na empresa e competência de emissão. São exibidos os documentos recebidos que exigem decisão, com prioridade para cancelamentos e divergências. Arquivos retidos no GED por período fechado, falha de conciliação dos totais ou conflito de conteúdo permanecem na lista de arquivos da sincronização para tratamento manual.

- **Classificação por item.** A IA local compara a descrição com exemplos do catálogo aprovado para a empresa, a operação, o regime e a competência. A comparação usa vizinhos mais próximos por similaridade de cosseno. A porcentagem na tela mede semelhança de palavras. A fonte precisa estar na versão aprovada. O serviço confere a vigência da NCM e a compatibilidade da cClassTrib com a data e o modelo na tabela local. Não envia descrições a um serviço externo.
- **Regras entre códigos e memória por produto.** A mesma conferência aponta incoerências entre CFOP, NCM, CEST, CST e cClassTrib e reaproveita decisões aprovadas. Veja [Análise fiscal por item](ANALISE_FISCAL.md).
- **Sem exemplo aprovado.** Para NF-e, NFC-e ou CF-e, uma descrição idêntica à da tabela local após normalização pode trazer a NCM, o ato e o link do Classif. A referência exige conferência manual da classificação e justificativa por item. Descrições genéricas, regras concorrentes ou sem fonte não geram correções automáticas. Confira a atualização das tabelas em [Receita Federal](https://www.gov.br/receitafederal/pt-br/assuntos/aduana-e-comercio-exterior/classificacao-fiscal-de-mercadorias/download-ncm-nomenclatura-comum-do-mercosul).
- **Revisão.** Use **Aplicar sugestão ao item** ou **Aplicar sugestões da nota**. As ações preenchem o formulário e preservam edições existentes. Explique as correções na mensagem. Para itens sem correspondência, com alertas ou com decisão diferente da sugestão, informe a justificativa e a base legal individual. Reabra a conferência se a versão mudar. Se a mudança ocorrer após a validação e antes da apuração, use **Revisar nova versão**. A validação anterior é preservada na auditoria. Se já houver apurações na competência, confira os registros existentes antes de qualquer alteração. A validação registra a decisão, o responsável e as fontes. O XML original fica no GED.
- **Apuração.** Depois da revisão, abra **Conferir impostos**, preencha o histórico necessário e confira a prévia antes de calcular. O motor determinístico usa os itens validados e as bases do documento. O revisor da apuração deve ser diferente do responsável pelo cálculo. Consulte **Conferência por item** para cruzar as referências do catálogo com a regra, o valor e o estado da apuração.
- **Contabilidade.** Após a aprovação, use **Conferir integração contábil**. Confira a empresa, a competência e as contas de débito e crédito, gere a minuta, revise e efetive o lançamento. Novos documentos sincronizados aguardando validação ou rejeição bloqueiam a apuração, a aprovação fiscal e a integração contábil da competência. A sincronização não aprova nem contabiliza por conta própria.

## Teste reproduzível

Com Docker local, contêineres `orbe-postgres` e ClamAV disponíveis, Chrome e dependências do projeto, execute na raiz no PowerShell.

```powershell
pnpm.cmd --filter @orbe/api build
$env:ORBE_BROWSER = 'chrome'
node scripts/check-sieg-disposable.mjs
node scripts/check-sieg-disposable.mjs --sync
node scripts/check-sieg-disposable.mjs --memory
```

Cada execução copia a base local para um PostgreSQL temporário em memória, verifica a identificação da cópia e remove o banco ao terminar. O modo `--sync` usa transações independentes para testar o consentimento simulado de parceiro das duas empresas, os 20 filtros por ciclo, execuções concorrentes, limite de consultas, paginação, duplicidade, períodos fechados, bloqueios e pausa. O teste também verifica a referência de NCM sem regra própria, prepara catálogos temporários para cada empresa e acompanha duas NF-e com dois itens cada até o diário contábil. Usa outubro de 2026 para A e janeiro de 2027 para B, respeitando o fechamento anterior. Confere a rejeição de revisão desatualizada, a ausência de alterações parciais, a identificação dos itens nas linhas de cálculo, os valores em centavos e o bloqueio de duplicidade. O modo padrão reverte a transação ao fim do fluxo fiscal. Usa armazenamento simulado para o GED, ClamAV local, os componentes de leitura do navegador e o serviço fiscal do ORBE. As respostas do SIEG são simuladas, sem envio externo. A prova usa as empresas Controle A e B com o pacote de demonstração de 2026 na versão inicial. Se elas não existirem na base local, o teste as instala apenas na cópia temporária. Se as referências ou períodos fechados mudarem, revise as expectativas do teste.

Em setembro de 2026, cada empresa recebe duas NF-e com dois produtos por nota. A classificação local sugere as NCM 96081000 e 40169200 a partir do catálogo revisado. A simulação do revisor registra as correções antes do DAS. O teste de IBS e CBS usa um cenário separado de tributação regular, com bases sintéticas. Não gera guias, créditos ou lançamentos desses dois tributos no Simples. Veja os arts. 343, 346 e 348 da [LC 214/2025](https://www.planalto.gov.br/ccivil_03/leis/lcp/lcp214.htm).

O controle B possui uma demonstração fechada em novembro de 2026. A tentativa de contabilizar setembro precisa ser recusada. Para testar a integração em aberto, o script repete a importação de B em janeiro de 2027 com uma versão temporária da regra de demonstração. Essa versão serve exclusivamente ao teste técnico. Nenhuma regra de cliente é homologada por esse procedimento.
