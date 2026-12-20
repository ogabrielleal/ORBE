# P3 — Conectores oficiais, certificados, procurações e PVA

Versão do projeto: 0.20.0  
Data de referência dos leiautes: 15/12/2026

## 1. Arquitetura implementada

- Certificados A1 PKCS#12 armazenados com AES-256-GCM e AAD vinculada ao tenant e ao ID do certificado.
- Inspeção de validade, emissor, titular, número de série e fingerprint SHA-256.
- Verificação de revogação por CRL via OpenSSL quando `ORBE_ICP_BRASIL_CA_BUNDLE` e `ORBE_ICP_BRASIL_CRL_FILE` estão configurados. Em produção, a ativação de conectores exige `revocation_status=good`, salvo override explícito `ORBE_REQUIRE_CERT_REVOCATION_CHECK=false`.
- Procurações vinculadas a certificado, CNPJ outorgante, CNPJ representante, escopos, validade e documento comprobatório; ativação exige aprovação humana.
- Transporte HTTPS com mTLS, allowlist de hosts, DNS pinning para IP público, bloqueio de endereços privados/reservados, timeout e limite de resposta.
- Validação XSD via `xmlstarlet`/libxml2 com pacotes oficiais instalados em `ORBE_OFFICIAL_SCHEMAS_DIR`.
- XMLDSig via `xmlsec1`; assinatura e verificação usam certificado ICP-Brasil e cadeia confiável configurada.
- Protocolos, respostas e recibos ficam registrados em `government.submission_packages` e `government.submission_events`.
- RLS/FORCE RLS em credenciais, procurações, conectores, validações XSD e evidências PVA.

## 2. Instalação dos validadores e pacotes XSD

Instale as ferramentas no host/contêiner de API e worker:

```bash
sudo sh scripts/official/install-system-tools.sh
node scripts/official/check-tools.mjs
```

O instalador baixa automaticamente os pacotes XSD oficiais de NFS-e Nacional v1.01/v1.02 e eSocial quando há rede disponível. Os pacotes de NF-e, CT-e e ABRASF são obtidos dos portais oficiais ou do provedor municipal e fornecidos localmente:

```bash
ORBE_NFE_XSD_ZIP=/secure/downloads/PL_010i_v1.02.zip \
ORBE_CTE_XSD_ZIPS=/secure/downloads/CTe_base.zip,/secure/downloads/NT2026.004.zip,/secure/downloads/NT2026.005.zip \
ORBE_NFSE_ABRASF_XSD_ZIP=/secure/downloads/abr asf-provider.zip \
node scripts/official/install-schemas.mjs
```

Corrija o caminho do arquivo ABRASF para o ZIP real do provedor; o nome acima é apenas ilustrativo. O instalador valida caminhos ZIP contra path traversal, calcula SHA-256, cria `manifest.json` e mantém pacotes versionados em diretórios separados.

Variáveis de runtime:

- `ORBE_OFFICIAL_SCHEMAS_DIR`
- `ORBE_XMLSTARLET_BIN`
- `ORBE_XMLSEC1_BIN`
- `ORBE_OPENSSL_BIN`
- `ORBE_ICP_BRASIL_CA_BUNDLE`
- `ORBE_ICP_BRASIL_CRL_FILE`
- `ORBE_REQUIRE_CERT_REVOCATION_CHECK`
- `ORBE_GOVERNMENT_ALLOWED_HOSTS`

A allowlist deve conter somente os hosts oficiais/provedores contratados efetivamente usados. Não use curingas amplos.

## 3. Conectores e escopos

### SEFAZ NF-e/NFC-e/CT-e

- Conectores separados por sistema, UF, ambiente e versão.
- Endpoint SOAP configurável por UF e serviço.
- Certificado A1 obrigatório.
- Procuração aprovada obrigatória, com escopos `NFE_EMIT`, `NFE_CANCEL`, `NFCE_EMIT` ou `CTE_EMIT`.
- XSD e XMLDSig verificados antes do envio.
- O payload de transmissão deve ser lote assinado (`enviNFe`/`enviCTe`), não documento processado (`nfeProc`/`procCTe`).
- O retorno é analisado para protocolo, código de status e recibo; somente cStat 100 com protocolo é marcado automaticamente como aceito.

A NT 2025.002 v1.61, publicada em dezembro de 2026, altera regras de validação relacionadas ao CNPJ alfanumérico; o pacote XML PL 010i v1.02 não deve ser tratado como substituto dessas regras de negócio.

### NFS-e Nacional

- Conectores v1.01 e v1.02 com endpoints de produção distintos.
- Emissão DPS, consulta NFS-e, consulta DPS, parâmetros municipais (convênio, serviço e contribuinte) e eventos.
- XSD selecionado conforme `apiVersion`/atributo `versao` do XML.
- Certificado A1 e procuração aprovada para o CNPJ outorgante.
- Eventos exigem XMLDSig verificada e payload JSON conforme o leiaute oficial vigente.

### NFS-e municipal / ABRASF

- Adaptador SOAP genérico para provedores ABRASF, com XSD local do provedor e `soapBodyElement`, namespace e SOAPAction configurados.
- Adaptador REST configurável para provedores municipais.
- Não existe um endpoint municipal universal; cada prefeitura/provedor precisa de contrato, credencial e homologação próprios.

### eSocial

- Endpoints padrão de envio e consulta definidos por ambiente; podem ser sobrescritos pelo conector.
- Assinatura XMLDSig de eventos com certificado A1 e verificação XSD após assinatura.
- Envio SOAP de lote e consulta do protocolo usando o mesmo certificado.
- A regra do eSocial não exige procuração eletrônica como vínculo formal universal entre transmissor e empregador; por isso o conector eSocial não bloqueia por ausência de procuração. O acesso continua protegido por membership, certificado, CNPJ ativo e permissões ORBE.
- A resposta de envio é registrada como protocolo; a consulta posterior atualiza recibo e situação do evento.

### Redesim, Juntas Comerciais e prefeituras

- Adaptadores REST/SOAP configuráveis com mTLS, allowlist e escopos `REDESIM_VIABILITY`, `REDESIM_REGISTER`, `REDESIM_LICENSE`, `JUNTA_REGISTER`, `JUNTA_CONSULT` e `PREFEITURA_LICENSING`.
- Não há conector universal de Junta Comercial ou prefeitura. Cada integrador estadual/municipal exige endpoint, contrato, certificado, procuração e homologação específicos.

## 4. SPED, ECD e ECF — fluxo PVA

O ORBE valida estrutura de arquivos e prepara o handoff, mas a validação final, assinatura e transmissão ECD/ECF/EFD são realizadas no PVA/PGE oficial. O script `scripts/official/sped-pva-handoff.mjs` copia o arquivo, calcula SHA-256 e cria manifesto com versão PVA e passos de homologação. Ele não simula nem automatiza o PVA.

Versões de referência registradas em 15/12/2026:

| Programa | Versão |
|---|---:|
| EFD ICMS/IPI | 6.2.1 |
| EFD-Contribuições | 6.2.0 |
| ECD | 10.4.1 |
| ECF | 12.2.9 |

O ECD 10.4.1 é indicado para ano-calendário 2025 e situações especiais 2026/anos anteriores. O ECF deve usar a versão aplicável ao ano-calendário/situação especial; verificar a página oficial antes de cada fechamento.

Após validar/transmitir no PVA, carregar no GED o relatório, arquivo assinado e recibo e registrar `POST /tenants/current/official/sped/pva-evidence`. Só então o pacote deve ser marcado como aceito com protocolo/recibo.

## 5. Rotas principais

- `POST /tenants/current/official/credentials`
- `GET /tenants/current/official/credentials`
- `POST /tenants/current/official/procurations`
- `POST /tenants/current/official/procurations/:id/approve`
- `POST /tenants/current/official/connectors`
- `GET /tenants/current/official/connectors`
- `POST /tenants/current/official/connectors/:id/test`
- `POST /tenants/current/official/connectors/:id/activate`
- `POST /tenants/current/official/xml/validate`
- `POST /tenants/current/official/fiscal/xml/imports/:id/transmit`
- `POST /tenants/current/official/connectors/:id/nfse/emit`
- `POST /tenants/current/official/connectors/:id/nfse/consult`
- `POST /tenants/current/official/connectors/:id/nfse/dps-consult`
- `POST /tenants/current/official/connectors/:id/nfse/municipal-parameters`
- `POST /tenants/current/official/connectors/:id/nfse/events`
- `POST /tenants/current/official/esocial/sign`
- `POST /tenants/current/official/esocial/submissions/:id/transmit`
- `POST /tenants/current/official/esocial/submissions/:id/consult`
- `POST /tenants/current/official/sped/pva-evidence`

## 6. Limites de homologação

A implementação de código não significa homologação com SEFAZ, Receita Federal, eSocial, ADN/NFS-e, Redesim, Junta Comercial ou prefeitura. Antes de produção, cada conector precisa de credenciais reais, procuração quando aplicável, certificados válidos e não revogados, XSD oficial correto, endpoint/ambiente aprovado, casos de teste, protocolo e recibo verificáveis.
