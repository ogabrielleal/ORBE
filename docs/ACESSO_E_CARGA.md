# ORBE · Autorização, isolamento e carga

## Cobertura da API

A [matriz de permissões](PERMISSOES_API.tsv) lista método, caminho relativo a `/api/v1`, escopo, permissões, recursos do plano, arquivo, controlador e função. Os códigos separados por vírgula são cumulativos. As linhas refletem o código desta entrega. A revisão dos perfis de negócio de cada cliente continua necessária.

| Escopo | Rotas | Condição aplicada antes da ação |
|---|---:|---|
| public | 5 | Declaração pública explícita e escopo público compatível. Saúde, prontidão, planos Pix, interesse comercial e retorno do Mercado Pago. As verificações do próprio serviço continuam válidas. |
| identity | 4 | Identidade autenticada. Perfil, aceite de convite e duas ações do Pix vinculadas ao usuário. |
| platform | 147 | Identidade ativa e administração global ativa. A verificação do próprio serviço permanece. |
| member | 6 | Escritório ativo, usuário e vínculo ativos, instalação compatível e recurso do plano quando declarado. Catálogo, conhecimento e notificações pessoais. |
| tenant | 339 | Mesmas condições do vínculo, todas as permissões do perfil e do departamento e os recursos contratados exigidos pela operação. |
| **Total** | **501** | **496 privadas e 5 públicas** |

A verificação recusa políticas ausentes ou conflitantes. Os requisitos de classe e método são combinados. A checagem de usuário, vínculo, permissões e plano usa uma consulta dentro da transação do escritório. A API não reutiliza essas decisões entre requisições. Uma conexão com falha na reversão da transação é descartada.

### Evidências

- O teste percorreu as 501 declarações e comparou os metadados da API compilada com a matriz. Acesso anônimo recusado nas 496 privadas. Perfil sem autorização ou vínculo revogado recusado em 492 operações. As quatro rotas individuais exigem autenticação e têm verificações próprias de titularidade.
- Um perfil sintético com todas as permissões no banco temporário e o plano local passaram nas decisões aplicáveis. A suíte também verifica recurso indisponível, permissão adicional ausente, usuário bloqueado, escritório incorreto e restrição por departamento. O perfil fiscal acessou o painel fiscal e teve a folha negada.
- A verificação termina na entrada da ação. O teste usa identidades de controle depois da etapa de login. Nenhuma das 501 funções de negócio é disparada em massa. A navegação autenticada e as operações abaixo têm testes separados.
- A verificação automatizada de código compara as rotas com a matriz. Ao alterar uma autorização, revisar o motivo e o impacto por perfil antes de atualizar a referência com `node scripts/quality-inventory.mjs --write-routes` e conferir a diferença no arquivo.

## Isolamento e operações

O escritório é o limite da autorização já definido no ORBE. Uma empresa é um estabelecimento da carteira. Selecionar uma empresa delimita as consultas que recebem a seleção. A opção de consultar a carteira completa continua disponível para os perfis do escritório. Esta entrega não atribui funcionários do escritório a CNPJs individuais. As pessoas das empresas clientes são limitadas por empresa e setor no [portal](PORTAL_DO_CLIENTE.md). Restrições nominais por CNPJ ainda dependem da definição da carteira permitida por usuário e da cobertura de todas as rotas por esse cadastro.

- **Escritórios.** Um usuário de controle com dois vínculos foi colocado no contexto do segundo escritório. As contas do primeiro ficaram invisíveis, a atualização não atingiu linhas e o PostgreSQL recusou gravar no escritório alheio.
- **Empresas.** A seleção passou a acompanhar os indicadores, projetos, IRPF e detalhes de lotes de pagamento. Testes cruzados usaram dois estabelecimentos com saldos diferentes. As listas e detalhes de IRPF e projetos foram conferidos separadamente. Os dados gerais de IRPF e BPO no painel respeitam os recursos contratados.
- **Conciliação.** A operação automática exige conta bancária ativa. Requisições sem conta recebem erro de validação. Quando a empresa é informada, precisa coincidir com a da conta. A busca lê até 250 movimentos por vez e agrupa candidatos por direção, saldo e dia. Mantém a janela de sete dias para cada lado. A baixa confere novamente o saldo sob bloqueio. Duas execuções simultâneas sobre 255 movimentos geraram uma baixa. O empate ficou pendente e a tentativa de associar um título de outra empresa foi recusada.
- **Documentos.** Download e vínculo exigem aprovação do antivírus. Um anexo de teste pendente foi recusado antes da leitura do arquivo. A varredura de arquivos antigos não foi refeita.
- **Fiscal.** Na cópia, a gravação de 5 mil documentos, a reversão por conflito no fim do lote, a sincronização simulada do SIEG e o fluxo das duas empresas até o diário foram verificados.

## Desempenho do PostgreSQL

A [migração 027](../database/migrations/027_bpo_statement_scope.sql) atualiza 16 políticas em oito tabelas de BPO, projetos e IRPF. Preserva as verificações de leitura e gravação, tanto permissivas quanto restritivas. A empresa continua relacionada ao escritório por suas chaves. O identificador assinado do escritório e o vínculo ativo são avaliados em subconsultas independentes da linha, permitindo ao PostgreSQL reutilizar a decisão na mesma instrução. A migração verifica as definições anteriores antes de alterá-las e usa uma transação com limite de espera para bloqueios.

No painel, cada agregado calcula quantidade e saldo na mesma leitura. A consulta de projetos incorpora o resumo financeiro e evita uma segunda requisição na visão geral. A conciliação do BPO substitui uma busca de candidatos por movimento por uma busca por bloco. As baixas continuam individuais para preservar histórico e validação.

### Teste de carga do painel financeiro

Foram usados 2 mil títulos a pagar e 2 mil a receber, divididos entre duas empresas. O ensaio executa o controlador do painel, a autorização, o serviço e o PostgreSQL real em cópia local. Usa 12 conexões, espera de 5 segundos e alterna a empresa a cada chamada. Confere quantidade e saldo em todas as respostas. Cada nível inclui aquecimento e três rodadas de 30 chamadas. Os tempos não incluem navegador, trânsito HTTP nem emissão de tokens.

| Acessos simultâneos | Mediana inicial | Mediana final | P95 inicial | P95 final | Consultas por segundo na rodada final |
|---:|---:|---:|---:|---:|---:|
| 1 | 614,86 ms | 26,84 ms | 690,80 ms | 32,28 ms | 36,5 |
| 10 | 1.625,70 ms | 52,02 ms | 2.047,12 ms | 126,84 ms | 140,3 |
| 30 | Espera excedida | 104,64 ms | Rodada incompleta | 154,59 ms | 193,4 |

A rodada final isolada completou 270 chamadas. P95 representa o tempo que cobriu 95% das respostas. A medição anterior com 30 acessos parou durante o aquecimento por falta de conexão disponível no prazo. Em outra execução concorrendo com outras suítes locais, o P95 com 30 acessos chegou a 910,51 ms. As medições incluem mudanças no código e no PostgreSQL. A carga de papéis do perfil de controle também aumentou para testar a matriz completa. Estes resultados locais não determinam a capacidade do ambiente de produção.

Em uma rodada adicional com a interface em teste, 90 verificações intercalaram usuários, escritórios e vínculos revogados em grupos de 30, compartilhando 12 conexões. Todos os resultados coincidiram com a identidade e o escritório esperados. Essa rodada também completou as 270 chamadas do painel, com P95 de 262,95 ms em 30 acessos.

## Integridade e regressão

Os testes de escrita ocorreram em cópias temporárias removidas após o uso. A migração 027 foi aplicada ao banco local em uma transação. A comparação de quantidade e resumo do conteúdo de 209 tabelas não registrou diferenças no recorte conferido. Foram excluídos as chaves de contexto, os registros de execução de ciclos de cobrança, os eventos automáticos de gestão e a nova linha da migração 027. Nenhuma conta de teste foi adicionada ao banco principal.

A verificação de tipos, a compilação da API e do site, o inventário de qualidade e os 250 testes automatizados passaram. A navegação autenticada percorreu 14 páginas com 323 requisições e zero falhas. O roteiro das cinco abas de Serviços adicionais fez 14 requisições.

## Como reproduzir

1. Rodar `pnpm quality`, `pnpm -r typecheck` e `pnpm test` na raiz do projeto.
2. Com o Docker e os controles locais disponíveis, executar `pnpm test:access`. O comando compila a API, cria uma cópia identificada do PostgreSQL em memória, insere os controles somente nela e remove o contêiner ao terminar. São necessárias duas empresas ativas na carteira de demonstração e um plano com BPO, Fiscal e serviços especializados.
3. Usar `node scripts/check-sieg-disposable.mjs` e `node scripts/check-sieg-disposable.mjs --sync` para os testes fiscais. Os provedores externos são simulados.
4. Com os serviços locais ativos, executar `pnpm test:headers`, `node scripts/check-ui.mjs`, `node scripts/check-reports.mjs` e `node scripts/check-pix-ui.mjs` para a interface local.

## Próxima etapa

Priorizar os testes completos de escrita por perfil nas operações de maior impacto, incluindo concessão e revogação de acesso, lote de pagamento, reabertura de competência e entrega documental. Para dimensionar produção, repetir o ensaio por HTTP autenticado com a distribuição real de empresas, usuários e tamanhos de carteira, acompanhando filas, memória, bloqueios e taxas de erro.
