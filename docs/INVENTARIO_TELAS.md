# Inventário funcional do ORBE 0.20.0

O frontend tem **14 rotas de aplicação**. A [página pública](INTERFACE_E_PAGINA_INICIAL.md) apresenta os serviços. O início do ERP destaca Fiscal, Contábil, Pessoal e Societário. O catálogo completo fica em Todos os módulos. A busca também encontra os 78 processos. Esta revisão cobre o que o código da interface oferece e quais etapas ainda precisam de integração ou de evidência de funcionamento. Abrir a página comprova o acesso à tela. Para aprovar o processo completo, é preciso conferir o resultado persistido, as permissões e as falhas esperadas.

O [mapa de menus e do portal](MENUS_E_PORTAL.md) indica como acessar cada área e quais valores conferir. O [projeto das telas departamentais](PAINEIS_DEPARTAMENTAIS.md) detalha as 39 seções de Pessoal, Contábil e Fiscal, os indicadores e os relatórios.

Consulte o [guia de conferência fiscal, folha e tarefas](FISCAL_PESSOAL_AUTOMACOES.md) para importar XML, revisar os livros, imprimir recibos e verificar as automações.

O [guia de assinatura via Pix e homologação](PIX_E_HOMOLOGACAO.md) descreve planos, acesso, configuração do Inter e testes.

## Mapa das telas

Os caminhos entre crases são relativos ao endereço do frontend. Cada página está em `apps/web/app/<rota>/page.tsx`.

| Rota | O que o usuário pode fazer pela tela | Lacuna ou teste de aceite restante |
|---|---|---|
| `/` | Conhecer o ERP, explorar os vídeos por departamento, solicitar proposta e acessar o sistema ou o portal. | Os pedidos comerciais nos testes são simulados. |
| `/inicio` | Entrar, sair, pesquisar serviços, consultar o catálogo e acessar os quatro departamentos. Os atalhos abrem a carteira, a fila, os documentos, o comercial, as obrigações oficiais, os padrões de cálculo e a revisão do fechamento. | Conferir visibilidade dos atalhos conforme perfil e plano. |
| `/admin/foundation` | Gerir parceiros, usuários e permissões, registrar oportunidades, propostas, contratos, implantação, carteira, perfis departamentais e configuração visual. Alterar contas e estabelecimentos a partir da lista e cancelar a edição local. | Há operações com IDs técnicos e campos JSON digitados à mão. Falta um fluxo web de aceite do convite. Testar a entrega do convite, a conversão de uma oportunidade até a ativação do contrato e a revisão da implantação. |
| `/servicos` | Mesmo conteúdo da página pública. Explorar os departamentos, solicitar uma proposta, obter protocolo e entrar na área do cliente. O administrador global acompanha o pedido no CRM. | Rever privacidade, retenção e controles de tráfego antes de publicação externa. |
| `/portal` | Pedir admissão, férias, rescisão, afastamento e alteração, lançar itens da folha e ponto, consultar documentos em pastas, enviar notas, ver calendário e notícias e cuidar dos acessos da empresa. | Validar verbas, rubricas e benefícios com a equipe de Pessoal. Ver o [guia](PORTAL_DO_CLIENTE.md). |
| `/atendimento` | Analisar pedidos do portal, publicar documentos e relatórios, avisos, datas, benefícios e acessos. | Testar cada decisão com pessoas diferentes antes do uso real. |
| `/admissao` | O candidato preenche os próprios dados por um link de uso único, sem login. | Aprovar o aviso de privacidade e o prazo de guarda. |
| `/protocolos` | Entrar pelo Keycloak, escolher escritório, CNPJ e serviço disponível, registrar solicitação com anexos, consultar protocolos e marcar notificações como lidas, ver os identificadores e baixar os documentos de entregas autorizadas e confirmar recebimento. | Testar o download com usuário autorizado e com acesso revogado. Verificar o destino dos anexos quando o cadastro da solicitação falha depois do envio. |
| `/operations` | Consultar fila e detalhes da tarefa, mudar estado, editar checklist, comentar, enviar arquivos, consultar identificadores do GED, baixar documentos ativos e publicar entrega de tarefa aprovada. | A interface ainda não oferece todas as rotinas da API de atribuições, dependências e aprovações. Testar envio, revisão e entrega com usuários diferentes. |
| `/departments` | Abrir os painéis Fiscal, Contábil e Pessoal, os formulários do Societário, as integrações oficiais ou o portal. | É uma página de navegação. Indicadores de pendências, prazos e fechamentos por competência ainda não aparecem aqui. |
| `/departments/operations` | Consultar [painéis por empresa e competência](GUIA_CALCULOS.md#como-usar-os-painéis), conferir prévias automáticas por lote, lançamentos por conta e valores de cada folha. Executar as 78 operações listadas por área abaixo. Consultar resultados e iniciar as próximas etapas. | Parte das operações exige copiar UUIDs e revisar dados de exemplo. Faltam seleção guiada dos registros relacionados e testes completos de cada fluxo com dados aprovados. |
| `/departments/official` | Selecionar estabelecimento e documento, importar XML fiscal, validar a estrutura de arquivos SPED, preparar eventos do eSocial e consultar pacotes, protocolos e pré-requisitos. | O cadastro de certificados, procurações, conectores e evidências do PVA, a assinatura e a transmissão exigem etapas fora da tela. Seguir o [checklist oficial](official-layouts/P3_OFFICIAL_HOMOLOGATION_CHECKLIST.md) por conector e ambiente. |
| `/management` | Abrir chamados, registrar não conformidades, lançamentos internos, funcionários, ativos e licenças de TI. | Exercitar fechamento de chamados, tratamento das não conformidades e conferência financeira. Confirmar a separação entre dados do escritório e da administração da plataforma. |
| `/technology` | Consultar indicadores, janelas de manutenção, conexões, relatórios e execuções, cadastrar artigos e enviar notificações internas. | Validar as credenciais nos serviços externos, a execução de relatórios, as novas tentativas após falhas e a entrega de mensagens pelos canais contratados. |
| `/expansion` | Gerir BPO financeiro, importar OFX, projetar caixa, registrar lotes, trabalhar com dossiês e regras anuais de IRPF e gerenciar projetos especializados. | O IRPF registra o protocolo de uma transmissão externa. Validar regras e resultados por exercício, conciliação de extratos, aprovação de lotes e rastreabilidade dos projetos. |
| `/saas` | Administrar planos, versões, assinaturas, adicionais, cupons, ciclos de cobrança, baixa manual, estornos, consumo e registro da nota emitida externamente. | Executar ciclos com assinatura de teste, renovação, falha, recuperação e cancelamento. Verificar duplicidade em notificações de pagamento e liberação de funcionalidades conforme o contrato. |
| `/billing` | Consultar assinatura, solicitar alteração e cancelamento, gerir adicionais, conferir faturas e consumo, abrir checkout e registrar referências tokenizadas. | O [fluxo de cobrança](runbooks/saas-billing.md) usa checkout por fatura e mudança de plano para o próximo ciclo. Débito automático recorrente por cartão, prorrata e emissão automática da nota da assinatura permanecem fora desse fluxo. |

## Operações departamentais

O catálogo em [department-actions.ts](../apps/web/lib/department-actions.ts) corresponde aos métodos e caminhos de [engines.controller.ts](../apps/api/src/engines/engines.controller.ts). Os números abaixo contam formulários. Pró-labore e demais folhas especiais compartilham um caminho de API. A apuração manual e a apuração por lote também compartilham um caminho. O painel de padrões por empresa fica no topo, fora da lista. Um formulário disponível pode depender de cadastro prévio, permissões, recursos contratados e aprovação independente.

| Área | Consultas | Comandos | Fluxo a verificar de ponta a ponta |
|---|---:|---:|---|
| Regras | 1 | 4 | Cadastrar pacote, enviar arquivo JSON com versão, vigência e fontes, aprovar e ativar com perfis autorizados. Conferir qual versão é aplicada a cada competência. |
| Fiscal | 4 | 9 | Apurar tributo pelo lote validado e devolver cálculos pendentes para correção. Receber lote, consultar e revisar documentos, calcular e aprovar apuração, criar obrigação, registrar preparo, revisão, aprovação e evidência de transmissão e fechar a competência. Testar documentos duplicados e períodos já fechados. |
| Contábil | 4 | 17 | Comparar competência com referência validada.  Cadastrar contas, validar, aprovar, postar e estornar lançamentos. Integrar fiscal, folha e depreciação. Conferir conciliação, balancete e demonstrativos contra resultados conhecidos. Obter aprovação independente dos demonstrativos e conciliações antes de fechar. |
| Pessoal | 8 | 25 | Fechar rescisão e devolver folhas pendentes para correção. Calcular pró-labore e conferir totais de órgãos por folha fechada.  Cadastrar empregador e colaborador, validar eventos, instrumentos coletivos, reajustes, apontamentos e afastamentos. Calcular e revisar folha mensal, férias, 13º e rescisão. Conferir folha e fechamento por competência. |
| Societário | 2 | 4 | Abrir processo, anexar documentos faltantes, revisar requisitos, registrar protocolo externo, acompanhar exigências e concluir o caso. Conferir rejeições de transições inválidas e de documentos de outro escritório. |
| **Total** | **19** | **59** | **78 operações** |

## Evidência e prioridades

O comando `node --test apps/web/test/*.test.mjs` executa testes locais. Eles verificam a navegação, a busca, os filtros, a paginação e a ordenação, comparam o catálogo com o controlador, verificam parâmetros e corpos das requisições, conferem as duas referências da revisão societária e a evidência específica de cada estado da obrigação fiscal, validam a leitura de JSON para regras e eventos e simulam uma resposta sem assinatura ativa. Também conferem a montagem da aprovação contábil e a integridade dos bytes, o contexto do escritório e a recusa de acesso no download com resposta simulada da API. Esses testes não transmitem documentos e não acessam o banco.

Antes de trabalhar com dados reais, priorizar os seguintes cenários.

1. **Troca de escritório e revogação de acesso.** Em cada tela com seletor, iniciar um cadastro, alternar o escritório e simular demora ou erro na consulta. Conferir se tabelas, arquivos, seleções, rascunhos e mensagens da empresa anterior são limpos. Há telas em que a troca apenas atualiza o identificador e dispara a consulta.
2. **Documentos e aprovações.** Completar o percurso de uma solicitação até a entrega com pelo menos dois perfis. Conferir a leitura dos documentos somente por quem recebeu a autorização e a trilha de auditoria. Incluir rejeição, correção e tentativa de aprovação pelo próprio autor.
3. **Cálculos e obrigações.** Registrar empresa fictícia, competência, versão das regras, fonte, entradas, resultado esperado, resultado obtido e responsável pela conferência. Anexar evidências dos validadores e recibos oficiais antes de liberar cada integração.
4. **Usabilidade e falhas.** Testar teclado, celular, ausência de dados, formulários incompletos, arquivos inválidos, expiração de sessão e repetição de uma operação após perda de conexão. Conferir mensagens, persistência e ausência de duplicidade.
