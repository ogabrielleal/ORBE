# ORBE · Mapa de navegação e conferência dos dados

## Como chegar a cada função

A [página pública](http://localhost:3000/) reúne apresentação, demonstração e propostas. Use **Entrar** para abrir o escritório ou **Portal do cliente** para acompanhar solicitações. A [referência de interface](INTERFACE_E_PAGINA_INICIAL.md) explica os formulários, as listas e os vídeos.

No [Início](http://localhost:3000/inicio), use **Todos os módulos** para ver o catálogo. Clique no nome para abrir o módulo ou na seta ao lado para ir direto a uma aba. O título da página confirma onde você está. Em telas estreitas e nos painéis departamentais, **Módulos** abre o menu. Use **Esc** para voltar ao controle anterior.

**Ctrl + K**, **⌘ + K** ou **/** fora dos campos abrem a busca. Digite uma ação, um nome ou uma sigla. As setas para cima e para baixo percorrem os resultados e **Enter** abre o selecionado. A busca ignora acentos. No portal e nas faturas, a lista e a busca mostram só destinos da área do cliente.

| Menu | Uso |
|---|---|
| Trabalho | Início, Tarefas e documentos, Departamentos |
| Rotinas | Fiscal, Contábil, Pessoal, Societário, Todos os processos, Obrigações oficiais |
| Escritório | Atendimento ao cliente, Administração, Gestão interna, Serviços adicionais, Tecnologia, Planos e assinaturas |
| Área do cliente | Portal do cliente, Protocolos e entregas, Assinatura e faturas, Serviços e propostas |

## Nomes e percursos

| Área | Caminhos e ações principais |
|---|---|
| [Início](http://localhost:3000/inicio) | Departamentos, acessos rápidos, fechamento do mês e [Todos os módulos](http://localhost:3000/inicio?modules=all). |
| [Departamentos](http://localhost:3000/departments) | Visão dos quatro departamentos, revisão mensal e links para as demais áreas. |
| [Todos os processos](http://localhost:3000/departments/operations) | Use o filtro da área e escolha um processo. Confira a empresa, a competência e os valores antes de confirmar. |
| [Pessoal](http://localhost:3000/departments/operations?module=payroll) | Funcionários e admissão, folha mensal, adiantamento salarial, férias, afastamentos, 13º, rescisão, pró-labore, impostos e encargos, jornada, sindicatos e convenções. |
| [Contábil](http://localhost:3000/departments/operations?module=accounting) | Lançamentos, plano de contas, balancete e razão, balanço, DRE, DFC, conciliação, imobilizado e integrações. |
| [Fiscal](http://localhost:3000/departments/operations?module=fiscal) | Documentos, lotes, apurações, tributos, obrigações e fechamento. Selecione um tributo para abrir a composição dos valores. |
| [Societário](http://localhost:3000/departments/operations?view=corporateValidate) | Selecione o processo para validar, abrir e acompanhar casos, documentos e protocolos. **Todos os processos** permite filtrar 79 operações por área, incluindo Regras. |
| [Obrigações oficiais](http://localhost:3000/departments/official) | XML fiscal, SPED fiscal, ECD contábil, eSocial e outros sistemas. A troca de sistema limpa o documento de origem e o resultado e volta ao ambiente de homologação. Confira estabelecimento, competência e ambiente antes da execução. |
| [Tarefas e documentos](http://localhost:3000/operations) | A fila abre os detalhes da tarefa. **Enviar documento para esta tarefa** mostra o vínculo e a finalidade. **Cancelar envio** retira o arquivo ainda não enviado. **Desmarcar tarefa** permite um envio avulso. |
| [Gestão interna](http://localhost:3000/management) | Atendimento, Qualidade, Financeiro interno, Equipe e Suporte de TI. |
| [Serviços adicionais](http://localhost:3000/expansion) | Financeiro de clientes (BPO), IRPF, Consultoria e projetos, Regras do IRPF. O IRPF anual é uma rotina própria. |
| [Administração](http://localhost:3000/admin/foundation) | Parceiros, Comercial, Contratos, Implantação, Carteira de clientes, Usuários e Configurações. |
| [Tecnologia](http://localhost:3000/technology) | Visão geral, Manutenção, Integrações, Indicadores e relatórios, Manuais e Notificações. |
| [Assinatura e faturas](http://localhost:3000/billing) | Assinatura, adicionais, faturas, consumo e formas de pagamento. A fatura corresponde ao serviço contratado com o ORBE. |
| [Planos e assinaturas](http://localhost:3000/saas) | Visão geral, planos, assinaturas, adicionais, faturas, consumo e cupons. |
| [Portal do cliente](http://localhost:3000/portal) | Início, Pessoal, Documentos, Notas fiscais, Calendário, Solicitações e Acessos. Veja o [guia do portal](PORTAL_DO_CLIENTE.md). |
| [Protocolos e entregas](http://localhost:3000/protocolos) | Nova solicitação, Notificações, Protocolos e Entregas dos serviços contratados. |
| [Atendimento ao cliente](http://localhost:3000/atendimento) | Solicitações, Publicações, Avisos e calendário, Acessos e empresa. |
| [Serviços e propostas](http://localhost:3000/servicos) | Departamentos disponíveis para proposta, dúvidas e acesso ao portal. |

As [39 seções departamentais](PAINEIS_DEPARTAMENTAIS.md) detalham os relatórios e controles comuns. **Todas as empresas** compara os estabelecimentos ativos do escritório na competência. Os padrões são salvos por estabelecimento. Cada painel mostra seu conjunto de campos. O [editor geral](http://localhost:3000/departments/operations?defaults=open) reúne os três conjuntos.

## Análise dos fluxos e padrão adotado

A revisão abrange as rotas do sistema. A prioridade foi corrigir destinos, agrupar módulos por finalidade e usar uma mesma navegação em todas as páginas autenticadas. Os painéis mantêm a lateral para as rotinas. A página pública usa os nomes comuns nas áreas disponíveis para proposta e mantém a entrada no portal separada da contratação.

| Atrito encontrado | Caminho adotado | Como conferir |
|---|---|---|
| Menus, títulos e atalhos usavam nomes diferentes. | O mesmo catálogo alimenta o menu, os títulos, as abas e a busca. | Digite CRM, GED, BI, ITSM, BPO ou onboarding e confira o destino. |
| O Societário só aparecia no catálogo e em telas internas. | Início → Societário → Processo | O filtro mostra só os processos societários. Todos recupera a lista completa. |
| O atalho de arquivos abria a fila. | Início → [Documentos](http://localhost:3000/operations?view=documents) | Para vincular um arquivo, abra a tarefa em Fila de tarefas e escolha Enviar documento para esta tarefa no popup. |
| Manutenção e chamados de TI se confundiam. | Tecnologia → Manutenção para janelas. Gestão interna → [Suporte de TI](http://localhost:3000/management?view=itsm) para chamados. | O link na tela de manutenção abre a aba de suporte. |
| As três áreas financeiras tinham nomes próximos. | Financeiro interno para o ORBE, Financeiro de clientes para BPO e Assinatura e faturas para o próprio plano. | A administração das assinaturas dos escritórios fica em Planos e assinaturas. |
| A troca de aba se perdia ao recarregar. | A aba ou a rotina faz parte do endereço. | Use Voltar, Avançar e Atualizar. Recarregar não preserva campos sem salvar. |
| A lista e o seletor de rotinas se repetiam no celular. | Um seletor por departamento no celular. Uma lista no computador. | Troque a rotina e confira o título, a empresa e a competência. |
| O fechamento exigia procurar a revisão em três painéis. | Início → Fechamento do mês → Fiscal, Pessoal ou Contábil | Os links abrem a revisão. Nenhum deles executa o fechamento. |

### Ao incluir um módulo

1. Registre o destino, o nome curto e as abas em [navigation.ts](../apps/web/lib/navigation.ts). Mantenha os identificadores existentes e inclua os termos antigos na busca. Use substantivos para os destinos e verbos para as ações. Preserve o nome oficial de cada obrigação.
2. Use o cabeçalho e os controles de [workspace.tsx](../apps/web/components/workspace.tsx). Mostre uma única saída, destaque a opção ativa e coloque a escolha do escritório antes do formulário. Use abas com painéis montados quando a troca precisar conservar o rascunho.
3. Confira a consulta, a edição, o cancelamento, a revisão e o retorno. Em telas estreitas, permita rolagem dentro das tabelas e mantenha os comandos acessíveis. As permissões continuam sob controle da API.
4. Valide o link direto, o histórico e a navegação por teclado. Rode os testes com registros de exemplo antes de habilitar ações de gravação.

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
2. Administradores da plataforma consultam [Administração → Comercial → Pedidos de proposta do site](http://localhost:3000/admin/foundation?view=CRM). O pedido é global, anterior à contratação. Pode ser filtrado, marcado como contatado, encerrado ou reaberto. Essas ações não enviam mensagens nem criam um contrato.
3. No [portal](http://localhost:3000/portal), escolha **Entrar no portal** e autentique-se pelo Keycloak. Uma sessão ativa leva diretamente à central. Escolha a empresa. No primeiro acesso, informe o código do convite.
4. Em **Protocolos e entregas**, **Nova solicitação** lista serviços de contratos ativos e assinados, com vínculo vigente e processo de entrada publicado. **Geral** permite solicitar atendimento geral. A API reconfere a cobertura ao registrar uma demanda departamental. Se não houver CNPJ ativo, o portal orienta a solicitar o cadastro.
5. **Protocolos** mostra a situação dos pedidos. **Notificações** permite marcar avisos como lidos. **Entregas** permite baixar arquivos autorizados e confirmar recebimento.

As abas de Protocolos e entregas, Tarefas e documentos e Assinatura e faturas mantêm os rascunhos ao alternar painéis. Use setas laterais, Home ou End para navegar entre elas. A troca de escritório nessa tela reinicia o formulário. A implementação usa como referências o [padrão de abas](https://www.w3.org/WAI/ARIA/apg/patterns/tabs/), as orientações para [conteúdo ao passar o mouse ou focar](https://www.w3.org/WAI/WCAG22/Understanding/content-on-hover-or-focus.html), [autenticação](https://www.w3.org/WAI/WCAG22/Understanding/accessible-authentication-minimum.html) e [respostas dos formulários](https://www.w3.org/WAI/tutorials/forms/notifications/) do W3C.

## Validação e limites

- `node --test apps/web/test/navigation.test.mjs` verifica rotas, atalhos, nomes antigos, formatação e separação do portal.
- `node scripts/check-2026-ui.mjs --live` confere os dados de controle já cadastrados e os arquivos de relatório.
- `node scripts/check-ui.mjs` percorre as rotas, abas e processos, verifica a separação dos painéis e usa dados simulados para testar gravações de interface.
- `node scripts/check-public-portal.mjs` valida a entrada e saída pelo Keycloak. Intercepta as gravações do navegador para testar a proposta, o CRM, a solicitação e a seleção de arquivo sem transmitir documentos ou registrar clientes.
- `node scripts/check-departments.mjs` exercita a API em PostgreSQL local dentro de transações revertidas. Abrange cobertura e suspensão do contrato, repetição do pedido com a mesma chave, protocolo, notificação, permissões da caixa de propostas e cenários dos motores.
- A migração 021 cria a caixa de pedidos. O limite de envio público é local ao processo da API. Antes da divulgação externa, revisar a configuração do proxy, o controle de abuso entre instâncias, os responsáveis pelo atendimento e o aviso de privacidade e retenção dos contatos. Esta instalação não contém publicação externa, envio automático de e-mail ou homologação de transmissões oficiais.
