# ORBE · Mapa de navegação e conferência dos dados

## Sequência de implantação

1. Identificar a origem dos indicadores e conferir a separação por escritório, CNPJ, competência e departamento.
2. Organizar acessos laterais, filtros e abas, mantendo a página inicial dedicada à pesquisa, aos atalhos e aos três departamentos.
3. Separar os fluxos de solicitação comercial, login, atendimento, produção e faturamento.
4. Exercitar consultas, configurações, emissão de protocolo e bloqueios com dados fictícios, antes de validar a operação com o escritório.

## Como chegar a cada função

Na [área de trabalho](http://localhost:3000/), abra **Todos os módulos** ou use a busca. Nas áreas internas, o menu lateral organiza os destinos abaixo. Em telas estreitas, **Módulos** expande o menu e **Esc** o fecha. Os painéis de departamento reservam a lateral para rotinas e mantêm **Módulos** no cabeçalho. O acesso aos dados e às operações depende das permissões do usuário e do escritório.

| Área | Caminhos e ações principais |
|---|---|
| [Pessoal](http://localhost:3000/departments/operations?module=payroll) | Funcionários e admissão, folha mensal, adiantamento salarial, férias, afastamentos, 13º, rescisão, pró-labore, impostos e encargos, jornada, sindicatos e convenções. |
| [Contábil](http://localhost:3000/departments/operations?module=accounting) | Lançamentos, plano de contas, balancete e razão, balanço, DRE, DFC, conciliação, imobilizado e integrações. |
| [Fiscal](http://localhost:3000/departments/operations?module=fiscal) | Documentos, lotes, apurações, tributos, obrigações e fechamento. Selecione um tributo para abrir a composição dos valores. |
| [Societário](http://localhost:3000/departments/operations?view=corporateValidate) | Selecione o processo para validar, abrir e acompanhar casos, documentos e protocolos. **Todos os processos** permite filtrar 78 operações por área, incluindo Regras. |
| [Integrações oficiais](http://localhost:3000/departments/official) | XML fiscal, SPED fiscal, ECD contábil, eSocial e outros sistemas. A troca de sistema limpa o documento de origem e o resultado. Confira estabelecimento, competência e ambiente antes da execução. |
| [Produção e GED](http://localhost:3000/operations) | A fila abre os detalhes da tarefa. **Enviar documento para esta tarefa** mostra o vínculo e a finalidade. **Cancelar envio** retira o arquivo ainda não enviado. **Desmarcar tarefa** permite um envio avulso. |
| [Gestão e suporte](http://localhost:3000/management) | Atendimento, qualidade, financeiro do ORBE, RH interno, TI e ativos. |
| [Serviços adicionais](http://localhost:3000/expansion) | BPO financeiro, IRPF, consultoria, projetos e regras de IRPF. O IRPF anual é uma rotina própria. |
| [Administração](http://localhost:3000/admin/foundation) | Parceiros, CRM, contratos, implantação, carteira, usuários e configurações. **Comercial** abre o CRM diretamente. |
| [Tecnologia](http://localhost:3000/technology) | Visão geral, ITSM, integrações, BI e relatórios, conhecimento e notificações. |
| [Faturamento](http://localhost:3000/billing) | Assinatura, adicionais, faturas, consumo e formas de pagamento. A fatura corresponde ao serviço contratado com o ORBE. |
| [Gestão SaaS](http://localhost:3000/saas) | Visão geral, planos, assinaturas, adicionais, faturas, consumo e cupons. |

As [39 seções departamentais](PAINEIS_DEPARTAMENTAIS.md) detalham os relatórios e controles comuns. **Todas as empresas** compara os estabelecimentos ativos do escritório na competência. Os padrões são salvos por estabelecimento. Cada painel mostra seu conjunto de campos. O [editor geral](http://localhost:3000/departments/operations?defaults=open) reúne os três conjuntos.

## Critério para mostrar tributos

| Contexto | Dados que pertencem à tela | Conferência |
|---|---|---|
| Pessoal | INSS retido, IRRF da folha e FGTS. O FGTS integra os encargos. Somá-lo ao total de encargos outra vez duplica o valor. | Conferir a matrícula, a folha, o tipo de pagamento, a situação e o mês. Os totais podem incluir processamentos em revisão. Os [eventos totalizadores do eSocial](https://www.gov.br/trabalho-e-emprego/pt-br/assuntos/inspecao-do-trabalho/escola/e-social-aprenda-ponto-a-ponto/eventos-totalizadores) separam contribuições, imposto retido e FGTS. |
| Fiscal | Tributos das apurações registradas e das prévias de lotes elegíveis. ICMS e IPI pertencem ao contexto da [EFD ICMS/IPI](https://www.gov.br/sped/pt-br/assuntos/escrituracoes-digitais/efd-icms-ipi). | Confira o regime, a jurisdição, a regra aprovada, a operação e o lote. A presença de um tributo na demonstração não indica incidência na empresa. Créditos e débitos são consolidados por código. As prévias ficam fora do saldo registrado. |
| Contábil | Partidas, contas e saldos postados. Uma conta de ICMS a recolher ou um lançamento vindo da folha pode aparecer legitimamente no razão. | Conferir documento de origem, débitos, créditos e situação do lançamento. A [ECD](https://www.gov.br/sped/pt-br/assuntos/escrituracoes-digitais/ecd) reúne os livros e demonstrativos contábeis. |
| Portal e comercial | Serviços disponíveis por CNPJ, pedidos e entregas. A vitrine pública usa exemplos fictícios de cada área. | A área pública não consulta movimento, folha ou clientes do escritório. |

O painel de Pessoal e o Contábil não consultam o endpoint fiscal. A demonstração é separada por departamento. Um traço nos valores de retenções representa informação indisponível. A [conferência de cálculos](GUIA_CALCULOS.md) descreve a abrangência e os limites da homologação.

## Percurso do cliente

1. Na [página de serviços](http://localhost:3000/servicos), explore as três áreas e escolha os departamentos de interesse no pedido. Informe escritório, e-mail e quantidade de empresas. O aceite de contato é obrigatório. Guarde o protocolo gerado.
2. Administradores da plataforma consultam [Comercial → CRM → Pedidos de proposta do site](http://localhost:3000/admin/foundation?view=CRM). O pedido é global, anterior à contratação. Pode ser filtrado, marcado como contatado, encerrado ou reaberto. Essas ações não enviam mensagens nem criam um contrato.
3. No [portal](http://localhost:3000/portal), escolha **Entrar no portal** e autentique-se pelo Keycloak. Uma sessão ativa leva diretamente à central. Use o escritório e o CNPJ correspondentes à demanda.
4. **Nova solicitação** lista serviços de contratos ativos e assinados, com vínculo vigente e processo de entrada publicado. **Geral** permite solicitar atendimento geral. A API reconfere a cobertura ao registrar uma demanda departamental. Se não houver CNPJ ativo, o portal orienta a solicitar o cadastro.
5. **Protocolos** mostra a situação dos pedidos. **Notificações** permite marcar avisos como lidos. **Entregas** permite baixar arquivos autorizados e confirmar recebimento.

As abas de Portal, Produção e Faturamento mantêm os rascunhos ao alternar painéis. Use setas laterais, Home ou End para navegar entre elas. A troca de escritório do portal reinicia o formulário. A implementação usa como referências o [padrão de abas](https://www.w3.org/WAI/ARIA/apg/patterns/tabs/), as orientações para [conteúdo ao passar o mouse ou focar](https://www.w3.org/WAI/WCAG22/Understanding/content-on-hover-or-focus.html), [autenticação](https://www.w3.org/WAI/WCAG22/Understanding/accessible-authentication-minimum.html) e [respostas dos formulários](https://www.w3.org/WAI/tutorials/forms/notifications/) do W3C.

## Validação e limites

- `node scripts/check-ui.mjs` percorre as rotas, abas e processos, verifica a separação dos painéis e usa dados simulados para testar gravações de interface.
- `node scripts/check-public-portal.mjs` valida a entrada e saída pelo Keycloak. Intercepta as gravações do navegador para testar a proposta, o CRM, a solicitação e a seleção de arquivo sem transmitir documentos ou registrar clientes.
- `node scripts/check-departments.mjs` exercita a API em PostgreSQL local dentro de transações revertidas. Abrange cobertura e suspensão do contrato, repetição do pedido com a mesma chave, protocolo, notificação, permissões da caixa de propostas e cenários dos motores.
- A migração 021 cria a caixa de pedidos. O limite de envio público é local ao processo da API. Antes da divulgação externa, revisar a configuração do proxy, o controle de abuso entre instâncias, os responsáveis pelo atendimento e o aviso de privacidade e retenção dos contatos. Esta instalação não contém publicação externa, envio automático de e-mail ou homologação de transmissões oficiais.
