# Importação fiscal pelo SIEG Hub

Em **Fiscal → Documentos e lotes → Importar documentos → Buscar no SIEG Hub**, confira a empresa e a competência de emissão. Escolha o modelo e o papel da empresa. Cada clique solicita uma página. A consulta é manual e somente de leitura no provedor. O botão de importação guarda os arquivos aceitos no GED e prepara um rascunho. Descartar o rascunho não exclui os originais do GED.

A tela aceita NF-e, NFC-e e NFS-e com um documento por XML. CT-e, CF-e e sincronização de eventos ficam fora desse fluxo. Confira separadamente a autorização, a assinatura e possíveis cancelamentos, inclusive os posteriores à emissão. O papel de emitente ou destinatária é um filtro de busca. Confira também o sentido fiscal da operação no rascunho.

## Configurar depois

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

O conector segue a [autenticação direta](https://integracoes.sieg.com/clientes-sieg/docs/json-web-token-jwt) e o [download de XMLs](https://integracoes.sieg.com/clientes-sieg/docs/baixar-xmls) do [Swagger do SIEG](https://api.sieg.com/swagger/ui/index). Até 50 documentos por página e duas consultas por minuto por chave. O controle local vale por processo. Se houver várias instâncias, o limite global do provedor continua valendo. Em caso de HTTP 429, aguarde o tempo indicado. Não há repetição automática de páginas.

O servidor lê o ZIP em memória, sem extrair arquivos em disco. Limites de 10 MiB por XML e de 25 MiB descompactados por página. Lotes acima dos limites exigem seleção manual dos arquivos. Arquivos repetidos, inválidos ou fora do filtro são contados na tela. Uma página cheia pode levar a uma página seguinte vazia. Se houver falha de envio ao GED, volte ao início da consulta e repita a página. As chaves e os hashes existentes são conferidos no rascunho.

## Teste reproduzível

Com as empresas de controle instaladas, Docker local, contêineres `orbe-postgres` e ClamAV disponíveis, Chrome e dependências do projeto, execute na raiz no PowerShell.

```powershell
pnpm.cmd --filter @orbe/api build
$env:ORBE_BROWSER = 'chrome'
node scripts/check-sieg-disposable.mjs
```

O script copia a base local para um PostgreSQL temporário em memória, verifica a identificação da cópia e reverte a transação. Usa armazenamento simulado para o GED, ClamAV local, os componentes de leitura do navegador e o serviço fiscal do ORBE. As respostas do SIEG são simuladas, sem envio externo. A prova depende da configuração das empresas Controle A e B com o pacote de demonstração de 2026 na versão inicial. Se as referências ou períodos fechados mudarem, revise as expectativas do teste.

Em setembro de 2026, cada empresa recebe duas NF-e com dois produtos por nota. A classificação local sugere as NCM 96081000 e 40169200 a partir do catálogo revisado. A simulação do revisor registra as correções antes do DAS. O teste de IBS e CBS usa um cenário separado de tributação regular, com bases sintéticas. Não gera guias, créditos ou lançamentos desses dois tributos no Simples. Veja os arts. 343, 346 e 348 da [LC 214/2025](https://www.planalto.gov.br/ccivil_03/leis/lcp/lcp214.htm).

O controle B possui uma demonstração fechada em novembro de 2026. A tentativa de contabilizar setembro precisa ser recusada. Para testar a integração em aberto, o script repete a importação de B em janeiro de 2027 com uma versão temporária da regra de demonstração. Essa versão serve exclusivamente ao teste técnico. Nenhuma regra de cliente é homologada por esse procedimento.
