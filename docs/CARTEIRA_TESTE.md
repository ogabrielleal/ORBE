# Carteira local de simulação

Use o [painel operacional](http://localhost:3000/departments/operations?module=fiscal&competence=2026-10) com o usuário local do escritório de demonstração. Selecione uma empresa cujo nome termine em TESTE.

| Regime | Serviços | Comércio | Indústria | Mista |
|---|---|---|---|---|
| Simples Nacional | Ipê | Aurora | Pinha | Orvalho |
| Lucro Real | Brisa | Serra | Cedro | Horizonte |
| Lucro Presumido | Lua | Estrela | Jatobá | Pontal |

Cada estabelecimento tem seis vínculos, um perfil fiscal, um empregador, um plano de contas compartilhado e parâmetros próprios. Os nomes e identificadores foram gerados para testes. Uma eventual coincidência com um cadastro real não indica vínculo.

## Roteiro

1. Em outubro de 2026, abra o Fiscal. Confira os lotes separados de 12 entradas e 18 saídas por empresa. Na mista, as saídas incluem revenda, produção própria e serviços. Confira os cálculos de DAS ou de IBS e CBS sobre o lote de saídas.
2. Na mesma competência, confira a folha mensal em revisão e o lançamento contábil de receita com duas partidas. O lançamento representa o total das saídas. Não representa a integração de todos os tributos ou o fechamento do período.
3. Use novembro para simular novas apurações com lotes já validados. Confira o enquadramento das entradas separadamente. Para o cenário do Simples, o exemplo de outubro usa RBT12 de R$ 350.000,00 e arredondamento por lote. O enquadramento de serviços no Anexo III é uma premissa do teste.
4. Em dezembro, entre em Documentos e lotes. Há dois documentos por lote aguardando revisão. Os lotes incompletos ficam fora da prévia até a conferência.
5. Para testar a importação, extraia `var/carteira-teste/xml-novos-setembro.zip`, escolha setembro de 2026 e selecione apenas os XMLs da empresa e do sentido desejados. O arquivo `xml-importados.zip` reproduz os documentos já gravados e serve para conferência e detecção de duplicidade.

## Limites

Os XMLs simplificados exercitam o leitor do ORBE. Não possuem assinatura, autorização ou validade fiscal. Mantenha os dados de teste fora das transmissões externas. Os parâmetros são exemplos com vigência em 2026. A referência das faixas dos anexos I a III é a [LC 123](https://www.planalto.gov.br/ccivil_03/leis/lcp/lcp123.htm). As apurações do teste aguardam revisão. Lucro Real e Presumido exigem conferência consolidada de IRPJ e CSLL em separado. A homologação de 2027 está pendente.

## Repetição dos testes

Em uma instalação local nova, com o banco migrado, o escritório de demonstração provisionado, Chrome e ClamAV disponíveis, compile a API e use `pnpm seed:portfolio`. O comando recusa uma carteira que já tenha estabelecimentos. O cenário antigo de duas empresas de controle usa `pnpm seed:2026` em um ambiente separado.

Com a API, a interface e o Keycloak locais ativos, execute `pnpm test:portfolio` antes de alterar as amostras. O teste autentica o usuário, abre os três módulos e consulta a API de cada empresa nas competências previstas.
