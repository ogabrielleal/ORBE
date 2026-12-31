# Portal do cliente

Guia do que está implementado. O [plano](PLANO_PORTAL_CLIENTE.md) explica as escolhas e as fontes.

| Tela | Quem usa | Endereço local |
|---|---|---|
| Portal do cliente | Pessoas da empresa cliente | [/portal](http://localhost:3000/portal) |
| Atendimento ao cliente | Escritório | [/atendimento](http://localhost:3000/atendimento) |
| Dados do candidato | Quem vai ser admitido, por link | `/admissao` |
| Protocolos e entregas | Serviços por contrato, a tela antiga do portal | [/protocolos](http://localhost:3000/protocolos) |

## Dar acesso a um cliente

1. Crie o login da pessoa no Keycloak com o e-mail dela. O cadastro próprio está desligado.
2. Em **Atendimento ao cliente → Acessos e empresa**, escolha a empresa, informe nome, e-mail e perfil e use **Dar acesso**.
3. Envie o código do convite por um canal seguro. O ORBE não manda o código por e-mail, e ele aparece uma vez só.
4. A pessoa entra em `/portal` com o mesmo e-mail e informa o código.

| Perfil | Alcance |
|---|---|
| Responsável | Todos os setores da empresa e os acessos dela. Não cria outro responsável |
| Pessoal | Pessoal e Geral |
| Financeiro e fiscal | Fiscal, Contábil e Geral |
| Consulta | Só leitura dos setores liberados |

Uma pessoa pode ter acesso a várias empresas. Retirar o acesso vale na consulta seguinte. Clientes não contam no limite de usuários do escritório.

**O banco aplica a regra**, e não só a tela: as políticas da [migração 034](../database/migrations/034_client_portal.sql) limitam o cliente às empresas e aos setores liberados. Uma tabela nova com dados do escritório precisa repetir o bloco final dessa migração.

## O que o cliente faz

- **Início:** pedidos, o que espera por ele, documentos recentes, próximas datas e notícias.
- **Pessoal:** funcionários com saldo de férias e data-limite, e os pedidos abaixo.
- **Documentos:** pastas por setor, competência e tipo, com prévia ao lado. Pode enviar arquivos, confirmar leitura, aprovar, pedir correção e assinar.
- **Notas fiscais:** envio de XMLs, soltos ou em ZIP, e consulta por entrada, saída, serviço prestado e tomado. A nota é classificada pelo próprio XML. Uma nota em que o CNPJ da empresa não aparece fica marcada para conferir, e a repetida não entra de novo.
- **Calendário:** feriados, vencimentos, férias, limite para conceder férias, prazos e avisos do escritório.
- **Solicitações:** situação, conversa e histórico.

### Pedidos

Rascunho → Enviado → Em análise → Falta informação, Aprovado ou Recusado.

Depois que a análise começa, o cliente não altera nem cancela o pedido, mas pode mandar mensagem.

Cada conferência **impede**, **avisa** ou **informa**. Um aviso segue com justificativa. As regras rodam de novo na aprovação, porque os fatos podem ter mudado.

| Pedido | O que confere | O que a aprovação grava |
|---|---|---|
| Admissão | CPF, idade, prazo, experiência, exame, salário mínimo e campos do eSocial | Funcionário, evento de admissão e data de fim do contrato |
| Férias | 12 meses de contrato, faltas, divisão, dia de início, aviso, abono e risco de dobro | Período de férias e data de pagamento |
| Rescisão | Estabilidade, prazo, aviso e férias completas não informadas | Evento e prazo de pagamento |
| Lançamentos | Funcionário ativo, valores repetidos, mês fechado e prazo de envio | Lançamentos aprovados, com a rubrica escolhida pelo escritório |
| Ponto | Marcação ímpar, dia vazio e excesso de horas | Horas extras, atrasos e faltas, com a rubrica escolhida |
| Afastamento e alteração | Datas e sobreposição | Afastamento ou evento. Salário e cargo não mudam sozinhos |

- **Admissão urgente:** só o mínimo para o registro. O restante precisa ser completado depois.
- **Link do candidato:** a pessoa preenche os próprios dados sem senha. Vale sete dias e aceita uma resposta.
- **Prévia de rescisão:** é uma estimativa e nunca vira folha. O que falta, como o saldo do FGTS, aparece em **Não entrou no cálculo**.
- **Dados do candidato e da admissão:** ficam cifrados. A lista de pedidos não mostra CPF, raça ou cor nem deficiência.

### Ponto

| Arquivo | Leitura |
|---|---|
| AFD e AEJ | Regra fixa, conforme o formato oficial |
| CSV e XLSX | A pessoa confirma o que é cada coluna. O modelo fica salvo para a próxima planilha igual |

**Sugerir com IA** só aponta as colunas e recebe títulos e exemplos trocados, sem dados pessoais. A IA está desligada; nesse caso o botão avisa, e a escolha é manual. PDF e foto não são lidos.

### Notas em ZIP

Cada XML do ZIP passa pela mesma classificação de uma nota enviada sozinha. Uma nota com problema não impede as outras, e o resumo mostra o que entrou, o que já estava no portal e o que precisa de conferência. O ZIP não fica guardado, só as notas.

| Limite | Valor |
|---|---|
| Tamanho do ZIP | 10 MB |
| XMLs por ZIP | 500 |
| Tamanho de cada XML | 5 MB |
| Total descompactado | 60 MB |

ZIP com senha é recusado. Arquivos que não são XML e ZIPs dentro do ZIP ficam de fora.

### Repetir o mês anterior

Em **Lançamentos da folha**, o botão busca os lançamentos enviados ou aprovados no mês imediatamente anterior. Plano de saúde, empréstimo e pensão já vêm marcados; os outros, como hora extra e comissão, começam desmarcados. Quem não está mais ativo fica de fora. O que já está na lista não se repete, e as observações não são copiadas.

**Confira os valores antes de enviar.** O sistema não sabe se um empréstimo terminou.

## O que o escritório faz

- **Solicitações:** analisa, pede informação, recusa ou aprova.
- **Publicações:** envia arquivos, define se o cliente precisa ler, aprovar ou assinar e gera relatórios em PDF. As notas enviadas pelos clientes aparecem por empresa, com **Importar todas** no Fiscal, até 200 por vez.
- **Avisos e calendário:** publica notícias e datas para todos ou para uma empresa.
- **Acessos e empresa:** acessos, prazo dos lançamentos e benefícios oferecidos na admissão.

### Publicação automática

| Relatório | Quando fica pronto |
|---|---|
| Resumo da folha | Folha aprovada |
| Resumo dos impostos | Mês fiscal fechado |
| Balancete | Mês contábil fechado |

Cada um pode ficar **desligado**, **para revisar** ou **publicado direto**. O padrão é desligado. As automações precisam estar ligadas (`pnpm worker`) e conferem a cada dez minutos.

### Avisos por e-mail

**Começam desligados.** Em **Avisos e calendário → Avisos por e-mail** há uma escolha para os clientes e outra para a equipe:

| Opção | O que faz |
|---|---|
| Desligado | Não prepara nada |
| A cada novidade | No máximo um e-mail por hora para cada pessoa |
| Um resumo por dia | Um e-mail por dia, a partir das 8h de Brasília |

| Para quem | Quando avisa | Como cada pessoa desliga |
|---|---|---|
| Clientes com acesso ativo | Documento ou resposta nova, ainda não lida | No Início do portal |
| Equipe que atende o portal | Solicitação ainda não analisada ou mensagem em pedido aberto | Em **Avisos por e-mail** |

- **Conteúdo:** só a quantidade, o nome do escritório e o link. Nomes, documentos e CNPJ não vão no e-mail.
- **Equipe:** recebe quem tem a permissão de atender o portal. Em **Quem recebe → Escolher setores**, qualquer pessoa que atende o portal define de quais setores cada colega é avisado. Sem escolha, valem todos, e a tela avisa quando um setor fica sem ninguém. Isso muda só o e-mail: o acesso às solicitações continua igual. Pedido que alguém já começou a analisar não gera e-mail, e várias mensagens do mesmo pedido contam uma vez.
- **Ao ligar:** avisos anteriores não são enviados. Os que têm mais de três dias também não.
- **Texto:** um modelo de e-mail com o código `PORTAL_DIGEST` (clientes) ou `PORTAL_TEAM_DIGEST` (equipe), cadastrado em Tecnologia, substitui o texto padrão.

O envio depende das automações ligadas (`pnpm worker`) e de `ORBE_SMTP_HOST` e `ORBE_SMTP_FROM` no servidor. Guarde a senha do e-mail em um cofre, nunca no Git. Sem servidor configurado, nada entra na fila.

## Antes de usar com clientes reais

- **Pessoal:** aprovar as verbas de cada motivo de rescisão, as rubricas da folha e os benefícios. Os pacotes de teste não têm rubricas, então lançamentos e ponto podem ser aprovados, mas não entram na folha.
- **Jurídico e Compliance:** avaliar a assinatura. Ela é um aceite eletrônico simples, com nome, data e código do conteúdo, sem certificado digital.
- **Segurança e Jurídico:** definir o prazo de guarda e quem vê raça ou cor, deficiência e afastamentos.
- **Avisos por e-mail:** validar com Segurança, Jurídico e Compliance o texto, o remetente e o serviço de e-mail, e testar primeiro com um endereço do escritório.
- **2027:** sem a tabela do INSS, a prévia mostra os valores brutos e avisa que faltam os descontos.

## Ainda não faz

- Ler ponto em PDF e foto.
- Colar uma planilha nos lançamentos da folha.
- Avisar a equipe por e-mail quando o cliente pede correção em um documento. Esse aviso aparece só em **Protocolos e entregas**.
- Escolher quem da equipe recebe por empresa.
- Transmitir ao eSocial ou consultar feriados estaduais e municipais. Eles podem ser incluídos em **Avisos e calendário**.

## Testes

```powershell
pnpm test:portal
```

```powershell
pnpm test:portal:ui
```

O primeiro usa uma cópia temporária do banco e tenta ler, com quatro pessoas de empresas e setores diferentes, todas as tabelas do escritório. O segundo percorre as telas com o sistema ligado e intercepta as gravações. A entrega de e-mail é testada em um servidor que só existe dentro do teste.
