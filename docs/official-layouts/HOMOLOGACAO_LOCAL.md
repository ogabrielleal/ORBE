# Homologação do ORBE em 26/12/2026

**Resultado parcial.** A conferência técnica dos controles A e B passou. Não há cliente real homologado, transmissão autenticada, autorização, protocolo ou recibo oficial nesta rodada. Os estabelecimentos são fictícios e os dados de referência são internos.

## Conferência dos estabelecimentos

| Controle | Competências de 2026 | Campos comparados | Diferenças | Aceite externo |
|---|---|---:|---:|---|
| A | Janeiro, fevereiro, abril e junho | 126 | 0 | Pendente |
| B | Janeiro, fevereiro, novembro e dezembro | 135 | 0 | Pendente |

Nos dois controles, as versões 1 dos pacotes `DEMO26-FOLHA` e `DEMO26-DAS` correspondem às configurações de cálculo. A conferência incluiu a vigência, o registro de ativação, a separação entre preparação e aprovação das regras e os totais por empregador e tipo de folha, tributo e conta. A comparação da folha incluiu INSS, IRRF e FGTS.

As referências de `var/controle-2026` não atestam o enquadramento de um cliente real. A conferência por matrícula, documento, convenção coletiva e saldos de abertura requer fontes independentes. O [roteiro de aceite por empresa](../HOMOLOGACAO_2026.md#como-concluir-o-aceite-por-empresa) descreve as evidências e a revisão que faltam.

## Serviços oficiais

| Serviço | Teste executado | Situação externa |
|---|---|---|
| eSocial | Envelopes SOAP 1.1 de envio e consulta conferidos contra os WSDL e XSD do Pacote de Comunicação 1.6. Assinatura XMLDSig e validação de um S-1298 sintético com certificado efêmero, sem rede. O verificador recusou o documento alterado. | As duas consultas públicas aos WSDL retornaram HTTP 403 sem certificado. Nenhum evento transmitido. |
| NFS-e Nacional | Teste local de DPS em JSON, GZip e Base64, verificação do ambiente e vínculo da chave à DPS. | A consulta pública à documentação da Sefin restrita retornou HTTP 403 sem certificado. Nenhuma nota emitida. |
| NF-e, NFC-e e CT-e | Os esquemas locais recusaram documentos incompletos. A verificação de ambiente bloqueou um lote com documentos de ambientes diferentes. | Sem UF, autorizador, conector, documento autorizado ou teste de autorização. |
| NFS-e municipal e demais integradores | Inventário da configuração local. | Sem município, provedor, leiaute e credenciais específicos. |
| ECD, ECF e EFD | Conferência dos requisitos do projeto. | Sem arquivo real, validação em PVA/PGE ou recibo. |

A instalação permaneceu sem credenciais, procurações, conectores, importações oficiais e pacotes de transmissão. As consultas externas usaram apenas GET, sem dados dos controles. O código de transporte do ORBE foi corrigido para atender às consultas de endereços IPv4 e IPv6 do Node.js.

Nas simulações do eSocial, o protocolo deixa o lote em acompanhamento. A confirmação exige o retorno de processamento correspondente e o recibo do evento. A rejeição do evento, a espera por processamento e a ausência de resposta foram verificadas separadamente. O serviço bloqueia nova tentativa do mesmo pacote após resposta inconclusiva. Na NFS-e uma chave de acesso não equivale ao aceite nem ao recibo. Os dados de teste foram revertidos.

## Execução e evidências

A compilação da API e a verificação de tipos passaram. Foram aprovados 155 testes da API, incluindo 22 testes de integrações oficiais, e 29 testes de scripts e interface. A verificação SQL preparou 1.136 consultas. Passaram os 21 cenários de fechamento e o roteiro integrado dos departamentos.

Uma instância temporária da API compilada abriu na interface de rede local com a cópia isolada do PostgreSQL. A consulta de prontidão confirmou o banco e as três rotas de capacidades, certificados e conectores retornaram 401 sem sessão. A revisão automática bloqueou o reinício da API principal, que permaneceu na versão carregada anteriormente. Não houve alteração de permissões. O serviço em segundo plano registrou falhas intermitentes de identidade administrativa antes da rodada final. A identidade configurada constava como ativa no banco na conferência.

Foram comparados os resumos de conteúdo de 38 tabelas de folha, fiscal, contabilidade, documentos, regras e integrações governamentais com a cópia. A verificação adicional de 25 itens antes e depois incluiu as identidades do Keycloak. Os conjuntos se sobrepõem. Nenhuma diferença foi identificada nessas verificações.

### Como repetir em uma cópia

- Compile a API com `pnpm --filter @orbe/api build`. Use `NODE_ENV=test` e `DATABASE_URL` da cópia PostgreSQL local em uma porta diferente da instalação principal. Os testes transacionais usam os usuários de controle e fazem reversão.
- Execute `pnpm test:homologation` para as referências locais. Para outro conjunto, passe o caminho da pasta como argumento a `node scripts/check-homologation.mjs`. Use [um arquivo por estabelecimento e competência](../examples/department-engines/period-reference-2026.json). A rotina informa referências ausentes e campos divergentes. Ela não atribui aceite profissional.
- Execute `pnpm test:official` e `pnpm test:official:flow`. O segundo comando usa a cópia e simula transporte, validação, assinatura e respostas. O teste de XMLDSig separado usa as ferramentas reais no contêiner local.
- Execute `node scripts/official/check-local-xsd.mjs` e `node scripts/official/check-esocial-signature.mjs` com a imagem local de validação e os esquemas instalados. O certificado temporário do segundo teste só existe no contêiner sem rede e não tem validade oficial.
- No PowerShell, use `./scripts/official/check-esocial-contract.ps1 -Archive "$env:LOCALAPPDATA/ORBE/local/comunicacao-esocial-homolog-1.6.zip"`. O script confere o hash do arquivo e valida as mensagens contra os contratos.
- O comando opcional `node scripts/official/check-homologation-access.mjs` consulta apenas os três endereços restritos sem credencial. Ele retorna erro para HTTP 403. Não testa emissão, autorização ou processamento.
- Os pacotes adicionais de NF-e 010i v1.03 e CT-e 4.00 NT 2026.004 e 2026.005 ficaram separados em `%LOCALAPPDATA%/ORBE/local/homologacao-xsd-2612` com manifesto e hashes. Não houve troca dos pacotes ativos. OpenSSL, xmlsec1, xmlstarlet e unzip não estavam no PATH nativo da aplicação. O teste isolado usou a imagem Docker de validação. A execução autenticada depende de configurar o ambiente do processo, a cadeia de confiança e as verificações do certificado.

## O que falta para o aceite

1. Identificar a base de homologação autorizada e reunir as referências independentes dos estabelecimentos, as versões de regras, a jurisdição e a revisão do responsável.
2. Configurar os conectores, certificados e procurações aplicáveis no cofre da instalação autorizada. Conferir as permissões, o ambiente dos XMLs e os endereços permitidos antes de qualquer envio.
3. Selecionar lotes de teste autorizados. Transmitir exclusivamente no ambiente restrito, acompanhar o processamento e arquivar os protocolos e recibos efetivamente retornados. Seguir o [roteiro por serviço](P3_OFFICIAL_HOMOLOGATION_CHECKLIST.md).

## Referências técnicas

Os endereços consultados constam nas páginas de [Produção Restrita do eSocial](https://www.gov.br/esocial/pt-br/acesso-ao-sistema/ambiente-de-producao-restrita) e [APIs da NFS-e Nacional](https://www.gov.br/nfse/pt-br/biblioteca/documentacao-tecnica/apis-prod-restrita-e-producao). Os contratos do eSocial foram verificados com o [pacote de comunicação 1.6](https://www.gov.br/esocial/pt-br/documentacao-tecnica/manuais/pacote-de-comunicacao-esocial-v1-6.zip) e o [manual do desenvolvedor 1.16](https://www.gov.br/esocial/pt-br/documentacao-tecnica/manuais/996775-manualorientacaodesenvolvedoresocialv1-16.pdf).

Os esquemas fiscais foram obtidos nos portais da [NF-e](https://www.nfe.fazenda.gov.br/PORTAL/listaConteudo.aspx?tipoConteudo=BMPFMBoln3w=) e do [CT-e](https://www.cte.fazenda.gov.br/portal/listaConteudo.aspx?tipoConteudo=0xlG1bdBass=). Para o ensaio JSON da NFS-e, foi consultada uma [cópia pública da especificação da Sefin](https://github.com/nfse-nacional/nfse-php/blob/main/references/api-specs/production/prod-API-NFS-e-Sefin-Nacional-%28v1%29.json). O contrato efetivo do ambiente restrito ainda precisa de confirmação autenticada.
