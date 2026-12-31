# Plano do portal do cliente

Planejamento de 30/12/2026. As cinco etapas foram implementadas no mesmo dia, e depois as notas em ZIP, a repetição do mês anterior e os avisos por e-mail aos clientes e à equipe; o [guia do portal](PORTAL_DO_CLIENTE.md) descreve o que existe e o que ficou de fora. A tabela **Ponto de partida** mostra a situação anterior. As regras trabalhistas precisam da validação da equipe de Pessoal; o tratamento de dados pessoais, de Segurança, Jurídico e Compliance.

## Ponto de partida

| Tema | Hoje no ORBE | O que falta |
|---|---|---|
| Portal | Quatro abas: nova solicitação, notificações, protocolos e entregas | Início, calendário, notícias e formulários por assunto |
| Acesso | O banco separa escritórios. Dentro do escritório, a lista de protocolos e a de CNPJs não são filtradas por empresa | Vincular cada pessoa às empresas que ela pode ver |
| Cadastro do empregado | Nome, CPF, matrícula, admissão, salário e categoria | Demais dados da admissão, dependentes, jornada e benefícios |
| Férias | Registro do período e cálculo | Períodos aquisitivos, faltas, limite para conceder e fracionamento |
| Rescisão | Cálculo com um perfil de teste, sem aviso prévio nem multa do FGTS | Um perfil aprovado por motivo e cálculo que não grava |
| Lançamentos da folha | O motor aceita rubricas, mas os pacotes de teste não têm nenhuma | Lista de rubricas aprovada, com incidências |
| Documentos | Setor, tipo de arquivo, antivírus e controle de acesso | Empresa, competência, pasta, prévia e publicação automática |
| Relatórios | Tela, CSV e impressão | Geração do arquivo PDF para publicar |
| IA | Desligada, com bloqueio de dados pessoais | Leitura do layout das planilhas de ponto |

**O acesso por empresa vem primeiro.** Sem ele, uma empresa cliente poderia ver protocolos e CNPJs de outra do mesmo escritório.

## Menu do cliente

1. **Início:** o que falta enviar, próximos vencimentos, últimas publicações, solicitações em andamento e notícias.
2. **Pessoal:** funcionários, admissão, férias, rescisão, ponto e lançamentos da folha.
3. **Documentos:** pastas por setor e competência, com prévia ao lado.
4. **Notas fiscais:** envio e consulta por tipo, entrada, saída, prestado e tomado.
5. **Calendário:** impostos, prazos de envio, férias a vencer e fim de experiência.
6. **Solicitações:** protocolos, conversa e pedidos gerais.

### Quem acessa

| Perfil | Vê e faz |
|---|---|
| Responsável da empresa | Tudo da própria empresa e gestão dos acessos |
| Pessoal | Funcionários, solicitações e documentos do setor |
| Financeiro e fiscal | Notas, guias e relatórios fiscais e contábeis |
| Consulta | Só leitura dos setores liberados |

O banco deve aplicar a regra, e não só a tela. Uma pessoa pode ter acesso a mais de uma empresa.

## Fluxo comum das solicitações

Rascunho → Enviado → Em análise → Falta informação ou Aprovado → Concluído.

- O formulário salva o rascunho e mostra só o passo atual.
- Cada regra responde de três formas: **bloqueia**, **avisa** ou **informa**. Um aviso pode seguir com justificativa.
- O escritório confere e aprova. O portal nunca grava direto na folha nem transmite ao eSocial.
- Depois da aprovação, os dados entram no cadastro sem nova digitação.

## Admissão

| Passo | Obrigatório | Opcional ou condicional |
|---|---|---|
| 1. Pessoa | CPF, nome, nascimento, sexo, raça/cor, escolaridade, nacionalidade e endereço | Nome social, estado civil, telefone, e-mail, deficiência e dados de imigrante |
| 2. Contrato | Data de início, cargo e CBO, salário e unidade, tipo de contrato, local e sindicato | Fim do contrato, cláusula de rescisão antecipada, motivo do prazo |
| 3. Jornada | Horas semanais, tipo de jornada, tempo parcial, horário noturno e descrição | Escala e intervalo |
| 4. Benefícios | Opção pelo vale-transporte | Alimentação, refeição, saúde, odontológico, seguro, creche e outros |
| 5. Dependentes | Nenhum | Nome, nascimento, CPF, uso no IRRF e no salário-família |
| 6. Documentos | Definidos pelo escritório | Exame admissional, comprovantes e declaração de vale-transporte |

Fonte dos campos: [leiaute S-1.3 do eSocial](https://www.gov.br/esocial/pt-br/documentacao-tecnica/leiautes-esocial-versao-s-1-3-nt-06-2026-rev-09-04-2026/index.html), eventos S-2190 e S-2200.

**Prazos.** O envio deve ocorrer até o dia anterior ao início do trabalho. Com o registro preliminar (S-2190), os demais dados podem seguir até o dia 15 do mês seguinte, ou antes de outro evento do empregado ([manual do eSocial](https://www.gov.br/esocial/pt-br/documentacao-tecnica/manuais/mos-s-1-3-consolidada-ate-a-no-s-1-3-13-2026.pdf)). Por isso haverá dois caminhos: **admissão completa** e **admissão urgente**, com os dados mínimos e cobrança automática do restante.

**Conferências:**
- **Bloqueia:** CPF inválido ou já ativo na empresa, menor de 16 anos que não seja aprendiz, experiência acima de 90 dias.
- **Avisa:** início hoje ou no passado, sem exame admissional, menor de 18 anos, salário abaixo do mínimo ou do piso cadastrado.

**Benefícios.** Cada item vem do catálogo da empresa, com valor, desconto e início. O vale-transporte considera o limite de 6% do salário básico ([Lei 7.418](https://www.planalto.gov.br/ccivil_03/leis/l7418.htm)). As incidências vêm da rubrica aprovada; o cliente não as escolhe.

## Férias

A tela lista os funcionários ativos com dias disponíveis e data-limite. As regras vêm da [CLT](https://www.planalto.gov.br/ccivil_03/decreto-lei/del5452compilado.htm).

| Regra | Artigo | Resposta |
|---|---|---|
| 12 meses de contrato completos | 130 | Bloqueia e mostra a data em que o direito começa |
| Dias conforme faltas: 30, 24, 18 ou 12 | 130 | Limita os dias |
| Mais de 32 faltas | 130 | Encaminha para análise |
| Perda do direito, como licença longa | 133 | Encaminha para análise |
| Até três períodos: um de 14 dias ou mais, os demais de 5 ou mais | 134, § 1º | Bloqueia outra divisão e pede a concordância |
| Não começar nos dois dias antes de feriado ou descanso semanal | 134, § 3º | Bloqueia a data |
| Aviso com 30 dias | 135 | Avisa e pede justificativa |
| Concessão depois do prazo | 137 | Avisa sobre o pagamento em dobro |
| Venda de até 1/3, pedida até 15 dias antes do fim do período aquisitivo | 143 | Limita e avisa |
| Pagamento até 2 dias antes | 145 | Cria a data no calendário |

Férias coletivas, afastamentos e convenção coletiva ficam para análise do escritório. O calendário de feriados precisa incluir os estaduais e municipais.

## Rescisão

1. O cliente escolhe o funcionário, o motivo, a data e o tipo de aviso.
2. O sistema mostra alertas: gestação, acidente, CIPA, afastamento, férias vencidas e contrato por prazo.
3. A prévia traz proventos, descontos, FGTS e o que ainda falta informar.
4. O escritório confere e calcula. A prévia fica marcada como **estimativa** e não vira folha.

- **Prazo:** pagamento e documentos em até dez dias do término do contrato (CLT, art. 477, § 6º).
- **Acordo:** metade do aviso indenizado e da multa do FGTS; demais verbas integrais (art. 484-A).
- **Aviso proporcional:** 30 dias mais 3 por ano, até 90 ([Lei 12.506](https://www2.camara.leg.br/legin/fed/lei/2011/lei-12506-11-outubro-2011-611572-norma-pl.html)).
- **FGTS:** a multa depende do saldo informado. Sem ele, a prévia mostra "falta o saldo" e não inventa valor.
- **Antes de usar:** a equipe de Pessoal precisa aprovar um perfil de verbas para cada motivo.
- **Gestação e saúde:** a pergunta é só se existe impedimento legal, sem diagnóstico.

## Ponto e horários

Três entradas: digitar, importar arquivo ou lançar só o total do mês.

| Arquivo | Como o sistema lê |
|---|---|
| AFD e AEJ | Regra fixa. São [formatos oficiais](https://www.gov.br/trabalho-e-emprego/pt-br/assuntos/inspecao-do-trabalho/fiscalizacao-do-trabalho/rep) e identificam o empregado pelo CPF |
| Planilha ou CSV já conhecido | Modelo salvo da empresa |
| Planilha nova | A IA sugere o significado de cada coluna; uma pessoa confirma e o modelo fica salvo |
| PDF ou foto | Etapa posterior, porque exige reconhecimento de texto e envia mais dados |

**A IA não converte os horários.** Ela recebe só os títulos das colunas e linhas de exemplo com dados trocados, e devolve o mapa das colunas. O código gera o JSON, igual em todos os meses. Assim um horário não é inventado, e o custo ocorre só no primeiro arquivo de cada formato. Enquanto a IA estiver desligada, a pessoa indica as colunas na tela.

```json
{
  "competencia": "2026-12",
  "funcionario": "matricula-0001",
  "dias": [{ "data": "2026-12-01", "marcacoes": ["08:00", "12:00", "13:00", "17:15"], "ocorrencia": null }],
  "origem": { "documento": "id-do-arquivo", "modelo": "planilha-padrao-v1" }
}
```

A conferência aponta marcação ímpar, dia sem registro, data fora do mês, funcionário não encontrado e mais de duas horas extras no dia.

## Lançamentos da folha

A competência aberta aparece com todos os funcionários. O cliente adiciona linhas: funcionário, item, quantidade ou valor, e anexo.

- **Itens:** hora extra, adicional noturno, comissão, prêmio, falta, atraso, adiantamento, vale, empréstimo, pensão, reembolso, plano de saúde e coparticipação.
- **Repetir o mês anterior** para itens fixos e **colar da planilha** para muitos funcionários.
- **Prazo de envio** configurado por empresa. Depois dele, o lançamento vai para análise.
- Antes de fechar, o cliente recebe o resumo da folha e aprova ou pede correção.

## Documentos

- **Pastas:** `Setor / Competência / Tipo / Nome do documento`. São uma organização da tela; o arquivo é guardado uma vez só.
- **Prévia:** PDF, imagem, XML e planilha abrem ao lado da lista, sem baixar.
- **Publicação automática:** cada relatório tem uma regra: publicar ao aprovar, ao fechar ou só manualmente. O padrão será manual.
- **Registro:** quem publicou, quem abriu e quando. Substituir cria nova versão.

| Setor | Exemplos |
|---|---|
| Pessoal | Folha, recibos, guias, férias, rescisões, admissões |
| Fiscal | Notas, livros, apurações, guias, declarações |
| Contábil | Balancete, DRE, balanço, razão |
| Societário | Contrato social, certidões, licenças |

### Notas fiscais

Um envio aceita vários XMLs ou um ZIP. A classificação usa os dados da nota:

| Documento | Pasta |
|---|---|
| NF-e e NFC-e | Saída quando a empresa emite, salvo nota própria de entrada; entrada quando ela é a destinatária |
| NFS-e | Prestado quando a empresa é a prestadora; tomado quando é a tomadora |
| CT-e | Prestado ou tomado, conforme o papel da empresa |
| Evento | Junto da nota, como cancelamento ou carta de correção |

A competência vem da emissão e pode ser corrigida. XML de outra empresa, repetido ou ilegível vai para **A conferir**. PDF sem XML exige classificação manual.

## Calendário e notícias

- **Calendário:** obrigações, guias, envio da folha, férias perto do limite, fim de experiência, exames e certificado digital. Permite filtrar por setor.
- **Notícias:** o escritório publica por empresa, regime ou setor, com data de validade e link. A base de leis pode sugerir um rascunho, que sempre passa por uma pessoa.

## Ideias adicionais

- **Link para o candidato** preencher os próprios dados, de uso único e com prazo.
- **O que falta de você:** uma lista única de pendências, no Início e por e-mail.
- **Prorrogação da experiência**, com alerta antes do fim.
- **Atestados e afastamentos**, sem pedir diagnóstico.
- **Alteração de salário, cargo ou jornada**, com data de início.
- **Guias pagas:** o cliente anexa o comprovante.
- **Resumo do mês:** faturamento, impostos e custo da folha.
- **Assinatura eletrônica** de avisos e recibos.
- **Uso no celular** desde a primeira versão.

## Proteção de dados

- Raça/cor, deficiência, saúde e filiação sindical são dados sensíveis: criptografados, ocultos nas listas e visíveis só a quem precisa.
- O exame admissional registra apenas apto ou inapto.
- Cada consulta a dados de funcionários fica registrada.
- O prazo de guarda por documento precisa ser definido com o Jurídico.
- Nenhum dado pessoal é enviado à IA.

## Etapas

| Etapa | Entrega | Depende de |
|---|---|---|
| 1. Base | Acesso por empresa, Início, calendário e notícias | Tabelas novas no banco |
| 2. Documentos | Pastas, prévia, notas fiscais e publicação | Etapa 1 e geração de PDF |
| 3. Pessoal | Funcionários, admissão, benefícios, férias e lançamentos | Etapa 1 e rubricas aprovadas |
| 4. Rescisão e ponto | Prévia, AFD, AEJ e planilhas com modelo salvo | Etapa 3 e perfis de rescisão aprovados |
| 5. Automação | IA para colunas, link do candidato e assinatura | Aval de Segurança, Jurídico e Compliance |

Cada etapa inclui testes de acesso entre empresas, porque é o maior risco do portal.

## Decisões da equipe

1. Quais perfis de cliente existirão e quem cria os acessos?
2. Quais documentos são exigidos na admissão?
3. Qual é o prazo de envio da folha por empresa?
4. Quais relatórios podem ser publicados sem revisão?
5. Quais avisos trabalhistas devem virar bloqueio?
