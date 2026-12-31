# Interface do ORBE e página pública

## Qual entrada usar

| Caminho local | Uso |
|---|---|
| [Página inicial](http://localhost:3000/) e [Serviços](http://localhost:3000/servicos) | Conhecer o ORBE, ver as demonstrações e pedir uma proposta. |
| [Início do ERP](http://localhost:3000/inicio) | Acessar os departamentos, a busca e o fechamento com a conta do escritório. |
| [Portal do cliente](http://localhost:3000/portal) | Pedidos do Pessoal, documentos, notas, calendário e notícias da empresa. Veja o [guia](PORTAL_DO_CLIENTE.md). |

O botão **Entrar** leva ao ERP. O favorito antigo `/?modules=all` redireciona para `/inicio?modules=all`. O [mapa de menus](MENUS_E_PORTAL.md) e o [inventário](INVENTARIO_TELAS.md) detalham as rotas.

## Como trabalhar nas telas

| Situação | Caminho mais curto |
|---|---|
| Localizar um cliente | Em **Administração → Carteira de clientes**, pesquise parte do nome, combine com **Situação** quando houver mais de uma e clique na linha. O popup mostra todos os dados e o botão **Alterar**. |
| Localizar um processo | Em **Todos os processos**, escolha a área ou **Todos**. Digite palavras como `rescisao ferias` em **Buscar processo**. Confira o formulário antes de executar. |
| Informar um arquivo | Em **Obrigações oficiais**, escolha o estabelecimento e o documento disponível. Ao mudar a empresa, selecione o arquivo novamente. **Informar ID** permite preencher a referência diretamente. |
| Confirmar uma entrega | Em **Protocolos e entregas → Entregas**, confira o arquivo e a solicitação antes da confirmação. Use **ID do documento** para consultar a referência técnica. |
| Conferir uma competência | Nos painéis Fiscal, Contábil e Pessoal, escolha empresa, competência e rotina. Use **Relatórios**, aplique a busca e confira a seleção antes de imprimir ou exportar. |

Os campos têm rótulos, foco visível e indicação de erro. A ação principal vem primeiro e o cancelamento descarta a edição local. Nas tabelas de cadastro, os cabeçalhos ordenam os dados e **Limpar filtros** recupera a ordem inicial. A busca aceita várias palavras fora de ordem, ignora acentos e considera os registros carregados. As listas comuns paginam de dez em dez. Os relatórios preservam a ordem contábil, os totais e a paginação de doze linhas. O CSV contempla todas as linhas filtradas.

Para ampliar a interface, reutilize os [controles](../apps/web/app/controls.css) e os [componentes de lista](../apps/web/components/record-list.tsx). Dê um nome próprio a cada lista. Use as chaves originais da API nas ações e mantenha os rótulos em português na apresentação. Exclua informações sensíveis da busca e das colunas.

## Demonstração e contato

A visita começa com **Solicitar proposta** e **Ver demonstração**. Os três vídeos mostram uma empresa fictícia em Fiscal, Pessoal e Contábil. A rolagem controla o capítulo e a posição do vídeo. Há controles para escolher, reproduzir, pausar e pular a demonstração. Quando o visitante prefere movimento reduzido ou a janela tem menos de 620 pixels de altura, a troca de capítulo é manual.

O formulário solicita nome do escritório, e-mail, número de empresas, departamentos e autorização para contato. A equipe comercial recebe o pedido no CRM. O protocolo identifica a solicitação. O envio do formulário por si só não gera contrato nem cobrança.

Os [arquivos locais de mídia](../apps/web/public/orbe/) incluem dois retratos com transparência, três vídeos MP4 sem áudio de cinco segundos e as capas JPG. Para atualizar os vídeos, edite os exemplos em [render-product-tour.mjs](../scripts/render-product-tour.mjs) e as descrições em [product-tour.tsx](../apps/web/app/servicos/product-tour.tsx). Execute `node scripts/render-product-tour.mjs` com Chrome, Playwright e FFmpeg disponíveis. A variável `FFMPEG` aceita o caminho do executável.

## Testes locais

| Verificação | Cobertura |
|---|---|
| `pnpm test` e `pnpm typecheck` | Regras da API, componentes, navegação, datas, ordenação e filtros. |
| `node scripts/check-ui.mjs` | Acesso, histórico, rotas, abas, catálogo de processos, edição após ordenação e cálculos com cenários simulados. |
| `node scripts/check-public-portal.mjs` | Vídeos, movimento reduzido, menu móvel, proposta, CRM, portal, busca de processos e seleção de documentos. |
| `node scripts/check-2026-ui.mjs --live` | Leitura dos controles de 2026 já instalados, conferência de indicadores, totais e exportações. |

Os testes de navegador exigem a aplicação local e a conta de desenvolvimento. As gravações comerciais e operacionais desses cenários usam respostas simuladas. Os testes de interface não comprovam uma transmissão governamental, uma cobrança externa ou a aprovação das regras de cada cliente.

## Origem dos retratos

A geração de imagens integrada criou dois personagens fictícios sobre fundo transparente. Os arquivos publicados estão em WebP. As instruções originais estão abaixo para manter a direção visual em futuras alterações.

<details>
<summary>Contadora com tablet · contadora.webp</summary>

Create a photoreal high-end Brazilian editorial advertising photograph for the right side of a premium accounting software website. Fully transparent background, real alpha, a single cutout portrait. A Brazilian woman in her mid 30s, warm medium brown skin, dark curly hair with natural volume to her shoulders, subtle petite gold hoop earrings, relaxed elegant pale ice-blue button-down cotton shirt with long sleeves rolled up, untucked over dark tailored trousers. Natural candid open joyful smile showing teeth, eyes looking down and to the viewer's left at a slim dark graphite tablet held securely in her left hand in front of her lower torso, her right index finger poised to tap. Body in a gentle three-quarter turn facing towards the viewer's LEFT. Beautiful directional soft daylight from upper left, dimensional lighting, real pores, crisp hair and textile detail. Show from top of hair to low hips, both elbows and complete tablet must fit fully inside the frame, centered with minimal empty margins. Vertical 4:5 composition. No setting, no text, no graphics, no logos, no labels, no props except the tablet. This is the isolated subject only, with genuine transparent background.

</details>

<details>
<summary>Consultor · consultor.webp</summary>

Photoreal premium editorial campaign photograph of one Brazilian man around age 38, light olive skin, neat dark hair, short beard, thin dark eyeglasses, warm and approachable smiling with confidence. He wears a dark midnight navy casual unstructured suit jacket open over a plain ivory crew neck t-shirt, arms casually folded comfortably, shoulders turned slightly towards the viewer's RIGHT, his face raised and looking slightly towards the right of the frame, natural joyful expression. Authentic human texture, subtle teal edge light, soft diffused daylight from the right, candid lifestyle commercial photography. Compose a single centered head to lower hips portrait with all hair, hands and elbows fully visible inside the frame. Portrait aspect ratio 4:5. Fully transparent background with real alpha around the subject. No background, no objects, no text, graphics, lettering, brands, logos or watermarks, only the isolated cutout person.

</details>

## Lista resumida e popup de detalhes

As telas operacionais mostram na lista até seis colunas essenciais. Um clique na linha, ou o botão **Abrir**, abre um popup com os demais dados e as ações do registro. As setas do rodapé passam para o registro anterior ou seguinte. **Esc** fecha o popup.

- **Fiscal, Contábil e Pessoal.** Cada nota ocupa uma linha em **Documentos recebidos**. O popup traz itens, tributos, pontos a conferir, fontes e **Revisar documento**. **Todas as colunas** exibe a tabela completa. O CSV e a impressão sempre incluem todas as colunas.
- **Filtros.** Busca e situação ficam visíveis. Os demais ficam em **Mais filtros**.
- **Cadastros.** Os formulários de inclusão ficam recolhidos em blocos com **+**.

Para criar outra tela, use `Records` sem a propriedade `keys` ou marque os campos secundários com `detail:true` em `RecordTable`. A escolha das colunas fica em [list-columns.ts](../apps/web/lib/list-columns.ts), que também exclui campos sensíveis. O popup está em [detail-dialog.tsx](../apps/web/components/detail-dialog.tsx).
