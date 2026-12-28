# Assinatura com Pix e homologação do ORBE

## Fluxo na página inicial

Abra [Planos](http://localhost:3000/#planos). O valor corresponde à primeira mensalidade de um escritório novo. As próximas mensalidades seguem o faturamento do ERP. Não há autorização de débito recorrente nem renovação automática por Pix.

| Plano | Mensalidade | Empresas | Usuários | Documentos |
|---|---:|---:|---:|---:|
| Essencial | R$ 49,90 | 10 | 2 | 5 GB |
| Equipe | R$ 99,90 | 30 | 5 | 20 GB |
| Escritório | R$ 179,90 | 75 | 10 | 50 GB |

O comprador entra com uma conta de e-mail verificado e fornece razão social e CNPJ do novo escritório. Use **Criar conta** na página inicial ou escolha um plano e clique em **Criar conta**. O Keycloak exige a confirmação do e-mail e a definição da senha. Ao voltar, confira o plano selecionado. A conta gratuita identifica o comprador. O acesso ao novo escritório depende do pagamento. Um CNPJ já cadastrado não transfere acesso ao comprador.

O servidor confere o plano e o valor. A cobrança leva razão social, CNPJ e data de Brasília em `solicitacaoPagador` e `infoAdicionais`. A apresentação no aplicativo do pagador depende do banco. A página converte o código do Inter em QR localmente. Quando o Inter retorna apenas a localização, o servidor monta o código dinâmico conforme o [manual do Banco Central, seção sobre QR Code dinâmico](https://www.bcb.gov.br/content/estabilidadefinanceira/pix/Regulamento_Pix/II_ManualdePadroesparaIniciacaodoPix.pdf#page=28).

A tela consulta o estado periodicamente e o processo em segundo plano reconcilia pedidos pendentes mesmo após fechar a aba. A ativação depende de consulta autenticada ao Inter, com conferência do ambiente, identificador, chave, valor, horário, devoluções e identificador único do recebimento. A criação do escritório, do vínculo, dos limites, da assinatura, da primeira fatura paga e do registro de pagamento ocorre em uma transação. A conta recebe o perfil de administrador do próprio escritório e acesso operacional aos departamentos. Aprovações e administração da plataforma continuam separadas. O acesso abre em **Início** quando a confirmação chega com a página aberta.

## Cadastro local e gestão de empresas

No ambiente local, consulte a [caixa de teste](http://127.0.0.1:8025) para abrir o link de verificação. As credenciais locais estão em `%LOCALAPPDATA%/ORBE/local/mailpit-access.txt` no formato usuário e senha separados por dois-pontos. Restrinja esse arquivo ao administrador local. As mensagens ficam no computador e não chegam ao endereço externo. Não use a caixa de teste para usuários reais.

O contêiner local `orbe-mailpit` é separado dos serviços do ERP e reinicia com o Docker. Em uma reinstalação, configure primeiro o SMTP no Keycloak ou restaure a caixa local protegida na rede Docker `orbe-local`. Execute `node scripts/enable-local-signup.mjs` para habilitar cadastro e confirmação no realm local. O comando preserva um servidor SMTP já configurado. Para produção, use SMTP autenticado, domínio de envio verificado e HTTPS.

Na [Carteira](http://localhost:3000/admin/foundation?view=Carteira), cadastre a conta do cliente e depois seus estabelecimentos. **Alterar** edita o cadastro. **Desativar** preserva o histórico e permite reativação. A exclusão é definitiva e só fica disponível após desativar o registro. Vínculos impedem a exclusão. A suspensão de um escritório parceiro é uma ação administrativa separada.

Em [Documentos](http://localhost:3000/operations?view=documents), use **Renomear**, **Arquivar** ou **Restaurar**. O nome deve conservar a extensão. O arquivo arquivado continua armazenado. A remoção de itens em formulários pede confirmação e afeta apenas o rascunho.

## Configurar o Inter

Use as orientações de [integração do Inter Empresas](https://developers.inter.co/) e a [referência Pix Cobrança e tratamento de erros](https://developers.inter.co/references/pix#section/Tratamento-de-erros/Tag-Cob). A chave Pix de destino sozinha não autentica a integração. Confirme que a conta do Inter vinculada à API pode receber na chave indicada.

Configure as variáveis no arquivo privado local ou em um gerenciador de segredos do servidor. Nunca inclua certificados, senhas, chaves ou tokens no repositório, no navegador ou em mensagens de suporte.

| Campo | Uso |
|---|---|
| `ORBE_INTER_MODE` | `off` mantém os preços visíveis e desliga cobranças. `sandbox` habilita homologação. `production` exige servidor em produção. |
| `ORBE_INTER_CLIENT_ID` e `ORBE_INTER_CLIENT_SECRET` | Credenciais do ambiente escolhido, com `cob.write`, `cob.read` e `pix.read`. |
| `ORBE_INTER_CERT_FILE` e `ORBE_INTER_KEY_FILE` | Caminhos absolutos de certificado e chave privada PEM, fora da pasta sincronizada. O servidor e o processo de segundo plano precisam conseguir lê-los. |
| `ORBE_INTER_ACCOUNT` | Conta corrente da integração quando necessário. |
| `ORBE_INTER_SANDBOX_KEY` | Chave específica do ambiente de testes. |
| `ORBE_INTER_PIX_KEY` | Chave do recebedor em produção, mantida separada da de testes. |
| `ORBE_INTER_MERCHANT_NAME` e `ORBE_INTER_MERCHANT_CITY` | Nome e cidade do recebedor para o BR Code, sem acentos, com até 25 e 15 caracteres respectivamente. |

A implantação exige as migrações 022 e 023, modo compartilhado, identidade de automação configurada, API e processo de segundo plano atualizados. Reinicie ambos após alterar as configurações. Use credenciais exclusivas do ambiente selecionado. O aplicativo não solicita autorização para enviar Pix.

## Repetir os testes

- `node scripts/check-pix-ui.mjs` usa o login de desenvolvimento, intercepta o pagamento e testa o QR sem valor bancário.
- `node scripts/check-pix.mjs` exige uma cópia **descartável** do PostgreSQL, `NODE_ENV=test`, `ORBE_DISPOSABLE_DATABASE=yes` e `DATABASE_URL` em 127.0.0.1 com porta diferente da principal. O teste grava uma empresa fictícia na cópia e usa respostas simuladas para verificar a ativação. Descarte a cópia após o teste.
- `node scripts/check-inter-sandbox.mjs` testa a criação de uma cobrança fictícia de R$ 1,00 no Inter em homologação. A opção `--simulate` usa o recurso de pagamento exclusivo do ambiente de testes e requer `pix.write` apenas na integração de homologação. O comando recusa produção e não acessa o banco de dados do ERP.
- Se o Inter recusar o cadastro, confira a chave, o titular, os escopos e o certificado. Depois de uma falha de conexão, consulte o pedido existente antes de repetir. Um identificador, valor ou recebimento divergente exige revisão. Não libere acesso por comprovante ou captura de tela.

## Evidências locais de 27/12/2026

Os controles A e B foram comparados com oito referências em uma cópia isolada. Os 261 campos conferiram. O teste de fechamento e a simulação de envio, consulta, rejeição e processamento de eSocial e NFS-e passaram. As validações dos envelopes eSocial, dos esquemas e da assinatura de teste também passaram. Veja o [roteiro de homologação](official-layouts/HOMOLOGACAO_LOCAL.md) para preparar as fontes de cada cliente.

As consultas sem certificado aos dois serviços de eSocial e ao portal restrito da NFS-e retornaram HTTP 403. Não havia conectores governamentais, procurações, credenciais ou conexões externas ativas cadastradas. O portal do Inter indicava manutenção do ambiente de testes e a tentativa de conexão expirou. Os testes simulados não geraram recibos governamentais, pagamentos bancários ou aceite de clientes.

## Confirmação externa do cadastro

Mantenha o arquivo privado em %LOCALAPPDATA%\ORBE\local\homologacao.env, fora do repositório. Preencha ORBE_SMTP_HOST, ORBE_SMTP_PORT, ORBE_SMTP_USER, ORBE_SMTP_PASSWORD e ORBE_SMTP_FROM. Use porta 465 com TLS ou 587 com STARTTLS. Guarde a senha entre aspas se contiver espaços ou #. O teste de conexão não envia e-mail.

```powershell
$private = Join-Path $env:LOCALAPPDATA 'ORBE\local\homologacao.env'
node scripts/configure-signup-smtp.mjs $private
node scripts/check-inter-sandbox.mjs "--config=$private" --simulate
```

Com a autenticação SMTP conferida, a opção `--apply` no primeiro comando troca a caixa local pelo provedor real apenas no Keycloak do ambiente de desenvolvimento. O comando preserva um provedor externo preexistente. O servidor de autenticação local usa localhost, portanto o link deve ser aberto neste computador. Antes de cadastrar usuários externos, configure os endereços públicos HTTPS do Keycloak, do ERP e os retornos autorizados. Confirme a chegada da mensagem e a abertura do link pelo destinatário.

O segundo comando só aceita configuração sandbox e uma chave Pix de teste diferente da de produção. A confirmação de homologação não cria assinatura real. Falta de credenciais, manutenção ou resposta ausente não constituem aprovação.

O teste `node scripts/check-signup-activation.mjs` requer a mesma cópia descartável descrita para check-pix, Chrome, o ERP local e Mailpit ativo no Keycloak. Execute antes da troca para SMTP real. O teste cadastra e remove uma identidade temporária, confirma o e-mail local, cria uma cobrança simulada com usuário sem privilégios de plataforma e confere a abertura do ERP e a fatura paga na cópia.

## Configuração posterior pela administração

Em Administração → Configurações → Integrações da plataforma, o administrador global salva separadamente e-mail, Pix de homologação e Pix de produção. É possível salvar por etapas. Os campos protegidos ficam em branco ao reabrir. Para excluir um deles, marque **Remover ao salvar**. O estado preenchido indica apenas que os dados obrigatórios estão presentes.

Os rascunhos ficam em `%LOCALAPPDATA%\ORBE\local\settings` no Windows ou `~/ORBE/local/settings` em outros sistemas. Configure `ORBE_SETTINGS_DIR` com um diretório absoluto privado para usar outro local. Use a mesma conta de serviço, diretório e chave de criptografia da API nos comandos abaixo. Mantenha cópias protegidas dos arquivos e da chave `ORBE_BILLING_ENCRYPTION_KEY` separadamente. O armazenamento local pressupõe um único processo de API gravando os rascunhos. Informe caminhos locais absolutos para o certificado e a chave privada, fora do repositório.

Após compilar a API, execute na raiz do projeto apenas o teste desejado.

- `node scripts/configure-signup-smtp.mjs --saved` verifica conexão e autenticação. Acrescente `--send-test` para enviar uma mensagem ao destinatário salvo. Use `--apply` em uma execução separada para aplicar ao Keycloak local após conferir o recebimento.
- `node scripts/check-inter-sandbox.mjs --saved --simulate` cria uma cobrança de teste e solicita pagamento simulado no sandbox do Inter. Use chave exclusiva do sandbox e escopos cob.read, cob.write, pix.read e pix.write. Não use dados de produção.
- `node scripts/check-integration-settings.mjs` verifica o formulário com a mesma base descartável e as condições locais do teste de cadastro, em um diretório temporário.

Para habilitar Pix no ERP depois da validação, copie o arquivo aprovado `sandbox.enc` ou `production.enc` para outro caminho privado exclusivo, protegido contra gravação pela API. Defina `ORBE_INTER_SETTINGS_FILE` com o caminho absoluto dessa cópia e `ORBE_INTER_MODE` com o ambiente correspondente na API e no worker. Reinicie ambos. Alterações posteriores nos rascunhos não substituem a cópia aprovada. Mantenha o modo off até a liberação. O ambiente de produção exige NODE_ENV=production e os demais pré-requisitos do checkout.

## Pix Automático mensal do Inter

Em Administração → Configurações → Integrações da plataforma → Pix · Homologação, preencha também a conta corrente com dígito, a agência e o CNPJ do recebedor de teste. Ao usar variáveis de ambiente, os campos são `ORBE_INTER_ACCOUNT`, `ORBE_INTER_AUTO_BRANCH` e `ORBE_INTER_AUTO_CNPJ`. O CNPJ do recebedor é diferente do campo chave Pix. Para usar o rascunho, publique uma cópia de sandbox.enc conforme descrito acima. O teste lê a configuração ativa da API.

A aplicação sandbox precisa dos escopos cob.read, cob.write, pix.read, pix.write, payloadlocationrec.write, rec.read, rec.write, cobr.read e cobr.write. Abra **Pix Automático · Mensalidades** e execute as etapas na mesma sessão.

1. Gere o QR combinado da Jornada 3 com uma cobrança imediata de R$ 1,00 e uma autorização mensal de R$ 1,00 a partir do mês seguinte. Use somente o simulador.
2. Simule o pagamento e a autorização. A consulta exige recebimento conciliado e recorrência aprovada.
3. Confira a autorização para emitir uma única mensalidade de teste, sem retentativa após vencimento.
4. Simule a liquidação e consulte a cobrança. Só CONCLUIDA com os dados esperados confirma o resultado. Se houver divergência ou interrupção, confira o sandbox antes de repetir a operação.

O ensaio fica na memória da API por até 30 minutos de validade e perde a sessão no reinício. Ele não persiste mandatos nem agenda débitos reais. O checkout de assinaturas usa um fluxo persistente independente desse ensaio.

## Recorrência nas assinaturas

A migração 024 cria as tabelas saas.pix_mandates e saas.pix_renewals. As assinaturas anteriores permanecem sem adesão. O parâmetro ORBE_INTER_AUTOMATIC começa em false. Configure o mesmo ambiente, recebedor, certificado e conta corrente na API e no worker. Após a validação no sandbox, a liberação do checkout exige ORBE_INTER_AUTOMATIC=true nos dois processos e reinício. Em produção confirme os escopos cob.read, cob.write, pix.read, payloadlocationrec.write, rec.read, rec.write, cobr.read e cobr.write. O simulador exige pix.write somente no sandbox.

- Na contratação, a pessoa escolhe explicitamente Pix Automático. O QR da Jornada 3 vincula o pedido à recorrência mensal. Apenas a confirmação do primeiro recebimento em produção ativa o escritório. A recorrência exige autorização separada do banco.
- O ciclo de faturamento usa a fatura mensal com vencimento em sete dias. Cada ciclo e fatura têm uma única ordem, com identificador persistido antes do envio. A emissão exige autorização aprovada, plano e valor compatíveis, saldo integral e vencimento entre dois e dez dias. O worker consulta a ordem pelo mesmo identificador após falha de comunicação. Divergências ficam para conferência sem novo débito.
- A baixa depende da consulta da cobrança e de um recebimento conciliado, com valor, identificador e data conferidos. A política não inclui novas tentativas após vencimento. Consulte a fatura no ERP e o extrato do Inter em caso de divergência.
- Em Assinatura, **Cancelar Pix Automático** interrompe novos agendamentos e solicita o cancelamento no banco. O contrato permanece vigente. A troca de plano, pausa e cancelamento da assinatura também solicitam o encerramento da recorrência. O estado permanece pendente até a consulta ao Inter. Um pagamento já liquidado não é estornado por essa ação.
- Mantenha o worker e o acesso ao Inter disponíveis para processar cancelamentos e conciliações. Desabilitar a oferta no servidor não cancela autorizações bancárias. Não troque a conta de recebimento com cobranças pendentes.

Os testes locais usam cópia descartável do banco e respostas simuladas do Inter. A liberação externa depende da homologação com credenciais válidas.
