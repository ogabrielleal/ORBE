# Projeto de melhoria do ORBE

A etapa seguinte está registrada em [Autorização, isolamento e carga](ACESSO_E_CARGA.md). Ela inclui a matriz das 487 rotas, as mudanças posteriores na seleção de empresas e a conciliação do BPO. As medições abaixo registram a primeira etapa.

## Decisão e alcance

A primeira entrega reduz buscas repetidas, gravações desnecessárias e o volume de dados carregado pela interface. O próximo ciclo deve começar pela separação entre escritórios, pela segurança dos documentos e pela repetição segura de operações financeiras. Mexer nos cálculos fiscais e trabalhistas exige evidências de cada empresa e aprovação do responsável.

O inventário comparou [o catálogo](modules/catalog.json) com [o registro da API](../apps/api/src/modules/registry.ts). Os 25 módulos têm os mesmos 204 recursos nas duas fontes. O registro ainda marca Fiscal, Contábil, Pessoal, Societário, BPO, Serviços especializados e Assinaturas como parcialmente operacionais. A contagem é de recursos cadastrados. Algumas operações dependem de integrações, permissões e parâmetros locais.

A análise estática percorreu 214 arquivos TypeScript de produção, 1.834 funções e métodos nomeados, 14 páginas e 487 declarações de rotas. O roteiro no navegador visitou as 14 páginas e percorreu abas e processos selecionados. A execução de ponta a ponta foi concentrada nos fluxos descritos abaixo. Cada uma das 487 operações ainda precisa de uma matriz de testes por perfil.

## Medições e correções entregues

| Caminho medido | Antes | Depois | Como interpretar |
|---|---:|---:|---|
| Conciliação de 500 linhas contra 500 lançamentos | 13,33 ms | 1,57 ms | Mediana do motor local |
| Conciliação de 2.000 contra 2.000 | 204,01 ms | 6,81 ms | Queda de 96,7% |
| Folha complementar de 1.000 pessoas | 14,16 ms | 7,24 ms | Recálculo incluído |
| Folha complementar de 5.000 pessoas | 172,77 ms | 30,71 ms | Queda de 82,2% |
| Gravação de 5.000 documentos | 5.000 comandos de inserção | 20 comandos | Apenas as inserções na tabela de documentos |
| Serviços adicionais, abertura e cinco abas | 45 requisições | 15 requisições | Mesmo roteiro local com a mesma conta |

Os tempos são de uma execução de aquecimento e cinco amostras em Windows x64, Node 26.14.0, com entradas sintéticas. A conciliação usou valores únicos em ordem inversa. A folha usou as mesmas regras e uma diferença salarial positiva para todos. Os tempos excluem rede, login e banco. A quantidade de requisições pode variar com os dados e o perfil. Não há medição anterior do tempo total de importação fiscal.

- **Contábil.** O razão passa a ser indexado por centavos exatos, referência e dia. Antes, cada linha varria todo o razão. Agora a busca consulta até 181 dias por linha, conforme a tolerância. O custo adicional de memória é proporcional aos lançamentos. Empates continuam em revisão na ordem original. Com muitos empates, o volume de candidatos ainda pode crescer quadraticamente. Datas inválidas no razão são rejeitadas mesmo sem correspondente bancário.
- **Pessoal.** A folha original e o resultado anterior passam por dois índices por pessoa. A parte de localização passa de duas buscas lineares por correção para uma leitura inicial e duas consultas por pessoa. Duplicidades na origem e resultados ausentes bloqueiam o recálculo.
- **Fiscal.** O lote usa blocos de 250 com parâmetros SQL, conferência da quantidade inserida e a mesma transação. As verificações da empresa, do documento de origem, do hash e do período antecedem a escrita. O painel usa um conjunto de lotes já cobertos para identificar pendências. O navegador reaproveita os relatórios quando as entradas permanecem iguais.
- **BPO.** O painel e as listas deixaram de atualizar o status de todas as contas ao consultar vencimentos. A listagem calcula o atraso e aplica o filtro sem gravá-lo. A baixa e a aprovação continuam ações explícitas. Transações bancárias e lotes de pagamentos passaram a aceitar o filtro da empresa antes do limite de linhas.
- **Serviços adicionais.** A visão geral solicita só indicadores, saldos e oito projetos recentes. Cada aba carrega suas próprias listas e ignora respostas atrasadas ao sair. Trocar de empresa ou escritório limpa os campos em edição. A tela avisa para salvar antes da troca. Projetos e IRPF continuam com listas do escritório.
- **Reuso.** Foram unificadas as verificações de centavos, datas, conflito de chave, documento ativo e aprovado, além da auditoria e da publicação de eventos nos serviços de expansão. Valores numéricos fora do intervalo exato são recusados. Grandes valores em centavos podem ser informados como texto inteiro.

## Segurança e manutenção

A API exige validade e identificação do titular no token, além dos controles já presentes de emissor, público, aplicativo e e-mail confirmado. A conferência de recursos da assinatura agora conta códigos distintos. A API instrui o cliente a não armazenar respostas e a não exibi-las em molduras. O site restringe molduras à própria origem. O retorno do SIEG mantém regras mais restritivas. Os dois serviços omitem a identificação automática do servidor.

O BPO, o IRPF e os projetos especializados exigem arquivos ativos e aprovados pelo antivírus no escritório atual. Arquivos antigos sem resultado de varredura precisam ser verificados antes de um novo vínculo. Os oito arquivos existentes na base local estavam ativos e aprovados na consulta inicial. Nenhum foi reclassificado.

| Indicador pós-correção | Leitura e decisão |
|---|---|
| 5 rotas públicas | Saúde, prontidão, planos Pix, interesse comercial e retorno do Mercado Pago. Manter testes de entrada e de rejeição específicos para cada rota. |
| 154 rotas sem contexto automático de escritório | Incluem as cinco públicas e rotas de plataforma, identidade e contratação. Revisar por responsável e operação. A marcação isolada não determina a autorização efetiva. |
| 327 rotas com permissão declarada e 269 com recurso de plano | Os conjuntos se sobrepõem. Três marcações de plano que o interceptor ignorava na caixa da plataforma foram removidas. O serviço verifica o administrador e as rotas do parceiro mantêm a verificação do plano. |
| 308 usos explícitos de `any` | Começar por cobranças e controladores que recebem dados externos. Substituir por contratos validados durante a execução. |
| 742 linhas acima de 300 caracteres e 41 funções acima de 5.000 caracteres | Priorizar extração de lógica com testes de comportamento. O tamanho indica custo de revisão e não mede sozinho a complexidade. |
| 0 grupos de corpos textualmente idênticos com 100 ou mais caracteres | A comparação inclui funções e métodos nomeados. Não detecta equivalência lógica, pequenas variações ou trechos internos repetidos. |

O maior arquivo de produção é [engines.service.ts](../apps/api/src/engines/engines.service.ts), com cerca de 207 mil caracteres. [Assinaturas](../apps/api/src/saas/saas-billing.service.ts) e [Gestão](../apps/api/src/management/management.service.ts) têm cerca de 77 mil cada. A maior função da interface ainda é o conteúdo de [Serviços adicionais](../apps/web/app/expansion/page.tsx), com cerca de 46 mil caracteres.

Há também regras parecidas com intenções distintas. Os intervalos de nova tentativa de BI e de integrações têm valores iniciais diferentes. Os transportes de governo e de integrações têm verificações próprias de destino. Antes de unificar, registrar os casos permitidos e recusados por conector. O controlador genérico bloqueia os 25 domínios em favor de rotas especializadas. Seu serviço recebe um cursor que ignora. Confirmar consumidores e retirar a implementação inativa sem reabrir gravações paralelas.

## Fluxos e critérios de aceite por módulo

P0 indica uma condição para liberar em produção. P1 indica o próximo ciclo operacional. P2 indica evolução de manutenção ou experiência. A última coluna contém trabalho proposto e critérios para conferência.

| Módulo | Recursos | Fluxo principal | Próxima entrega e aceite |
|---|---:|---|---|
| Plataforma e parceiros | 3 | Escritório → configuração → suporte | P0 · Registrar responsável, motivo e encerramento de cada acesso de suporte. Verificar revogação. |
| Identidade | 4 | Convite → vínculo → perfil → sessão | P0 · Testar usuário inativo, vínculo revogado, plano e departamento incompatíveis. Bloqueio antes da operação. |
| CRM | 6 | Interesse → oportunidade → proposta | P1 · Repetir a mesma entrada com identificador de origem e conferir que só um negócio foi gerado. |
| Contratos | 4 | Serviço → preço → contrato → prazo | P1 · Preservar o valor contratado após mudar a tabela. Comparar renovação e histórico. |
| Implantação | 4 | Projeto → migração → checklist → início | P1 · Retomar lote parcial sem duplicar empresas. Expor pendências que impedem a conclusão. |
| Carteira | 5 | Cliente → empresa → perfis por competência | P0 · Testar desativação com histórico e impedir uso de perfil de outra empresa. |
| Portal | 3 | Solicitação → aprovação → entrega | P0 · Validar destinatário e vínculo em cada entrega e download, inclusive após revogação. |
| Documentos | 3 | Anexo → varredura → versão → retenção | P0 · Cobrir todos os vínculos com testes de arquivo pendente, indisponível, reprovado e válido. |
| Tarefas | 5 | Processo → dependência → responsável → conclusão | P1 · Duas pessoas tentam concluir a mesma tarefa. Conferir transição única e histórico. |
| Fiscal | 20 | XML ou SIEG → itens → revisão → apuração → diário | P0 · Comparar competência, itens, bases, reforma e cancelamentos com controles aprovados por empresa. |
| Contábil | 17 | Origens → conciliação → balancete → fechamento | P0 · Garantir equilíbrio, estorno rastreável, revisão dos empates e bloqueio após fechamento. |
| Pessoal | 21 | Vínculo → movimentos → folha → encargos → diário | P0 · Validar diferenças, afastamentos, férias e rescisões com exemplos aprovados por empresa. |
| Societário | 12 | Processo → protocolo → licença → renovação | P1 · Reprocessar uma resposta externa sem duplicar o protocolo. Alertar vencimentos. |
| Atendimento | 5 | Chamado → atribuição → prazo → pesquisa | P1 · Testar pausa, reabertura, calendário e visibilidade das mensagens por cliente. |
| Qualidade | 6 | Revisão → não conformidade → ação → eficácia | P1 · Exigir evidência e segregação entre executor e revisor nas etapas críticas. |
| Financeiro interno | 11 | Fatura → recebimento → banco → fechamento | P0 · Simular liquidação duplicada e estorno. Conferir saldo, histórico e período fechado. |
| RH interno | 7 | Admissão → função → treinamento → saída | P0 · Conferir revogação de acesso e visibilidade de dados após desligamento. |
| TI e ativos | 9 | Incidente → mudança → ativo → recuperação | P1 · Restaurar uma cópia isolada e registrar tempo e integridade. Conferir dupla aprovação. |
| Integrações | 10 | Credencial → fila → envio → retorno → retomada | P0 · Verificar identidade, renovação, limites, duplicatas e retomada por conector em ambiente autorizado. |
| BI | 4 | Indicador → relatório → processamento → entrega | P1 · Medir pico de memória e duração em exportações grandes. Isolar resultados por escritório. |
| Conhecimento | 3 | Artigo → aprovação → versão → leitura | P2 · Garantir que a ciência identifique a versão lida e que rascunhos fiquem restritos. |
| Notificações | 4 | Preferência → modelo → fila → entrega | P1 · Conferir destinatário, canal, consentimento e reenvio sem duplicar a mensagem. |
| BPO financeiro | 10 | Extrato → conciliação → lote → aprovação → baixa | P0 · Testar duas empresas com contas semelhantes, baixa parcial e duas aprovações concorrentes. |
| Serviços especializados | 16 | IRPF ou projeto → evidência → revisão → entrega | P0 · Verificar sigilo de documentos e escopo das listas. Separar abas em componentes próprios. |
| Planos e cobrança | 12 | Plano → Pix → ativação → renovação → cancelamento | P0 · Validar retornos assinados e reconciliação com o provedor autorizado. Repetir retorno sem nova ativação. |

## Sequência proposta de execução

1. **Acesso e integridade · API e testes.** Associar cada rota ao responsável, papel, escritório, empresa, recurso do plano e evidência. Começar pelas 154 exceções ao contexto automático. Bloquear entregas com regressão de autorização ou lançamento repetido.
2. **Medição operacional · Banco e operações.** Coletar duração mediana e percentil 95 por tela e consulta, tamanho das filas, tempo de espera e memória. Usar massa anonimizada, 1, 10 e 30 sessões e três repetições. Comparar planos de consulta antes de propor índices. Excluir documentos e credenciais da telemetria.
3. **BPO e relatórios · Financeiro e interface.** A conciliação bancária do BPO ainda busca candidatos por transação e bloqueia a seleção inteira. Separar em blocos, preservar a ordem e impedir baixa dupla. Nos relatórios, separar paginação visual e impressão integral. Confirmar os mesmos totais com 10 mil linhas.
4. **Manutenção · Equipe de produto.** Extrair Fiscal, Contábil e Pessoal do serviço central em entregas independentes. Dividir as abas de Serviços adicionais e Assinaturas. Acompanhar a redução de funções extensas e de tipos genéricos. Não misturar refatoração com revisão de regras tributárias.
5. **Homologação · Responsáveis de cada empresa.** Anexar referências, competências, versões, diferenças e aprovação humana. Só marcar o conector como homologado com comprovante do ambiente externo autorizado.

## Reprodução e evidências

- `pnpm quality` compara os catálogos e analisa sintaxe, métodos duplicados em classes, instruções de depuração e metadados contraditórios de rotas. O fluxo de integração contínua agora executa essa verificação. O relatório completo sai com `node scripts/quality-inventory.mjs --json`. Os indicadores de tamanho, duplicação textual e tipos são informativos. A verificação é específica do projeto e não cobre todas as regras de um analisador geral.
- `pnpm benchmark:engines` compila a API, mede os motores e confere a saída. `pnpm -r typecheck` e `pnpm test` verificam tipos e regressões. Foram 201 testes da API e 46 de scripts e interface, todos aprovados.
- `pnpm test:headers` requer API e site ativos. Confere a prontidão, a recusa de acesso anônimo a dados pessoais, a página inicial e o retorno do SIEG.
- `node scripts/check-ui.mjs`, `node scripts/check-reports.mjs` e `node scripts/check-pix-ui.mjs` usam login de desenvolvimento e simulações em ações de escrita. As duas rodadas após a otimização registraram 323 e 324 requisições, ambas com zero falhas nas 14 páginas. Os relatórios e o Pix têm roteiros separados.
- `node scripts/check-sieg-disposable.mjs` exige Docker e os serviços locais de teste. Cria um PostgreSQL temporário a partir da base local. Validou duas empresas, um lote de 5.000 documentos com centavos acima do limite exato de números comuns, conflito no último bloco, reversão, recusa de arquivo pendente, bloqueio da própria aprovação e leitura de vencimentos sem alterar a situação gravada. Duas execuções do lote levaram 3,34 s e 4,63 s em condições diferentes.
- Repetir o comando anterior com `--sync` para sincronização e cancelamentos ou `--launch` para consentimento, Pix e recorrência. SIEG e Banco Inter foram simulados. O PostgreSQL foi executado de fato na cópia temporária. Não houve envio governamental, pagamento real ou homologação externa.
- A conferência de integridade compara quantidade e resumo do conteúdo em 208 tabelas. Exclui o esquema público, as chaves de contexto, as execuções de ciclos de cobrança e os eventos automáticos de gestão. A comparação final não apontou diferenças nesse recorte.
