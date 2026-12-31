<p align="center">
  <img src="docs/images/capa.png" alt="ORBE: ERP para escritórios de contabilidade, com a tela de documentos fiscais" width="100%">
</p>

<p align="center">
  <img alt="Versão 0.20.0" src="https://img.shields.io/badge/vers%C3%A3o-0.20.0-00736d">
  <img alt="Node 26" src="https://img.shields.io/badge/Node-26-124a5b?logo=nodedotjs&logoColor=white">
  <img alt="NestJS 12" src="https://img.shields.io/badge/NestJS-12-124a5b?logo=nestjs&logoColor=white">
  <img alt="Next.js 16" src="https://img.shields.io/badge/Next.js-16-124a5b?logo=nextdotjs&logoColor=white">
  <img alt="PostgreSQL 19" src="https://img.shields.io/badge/PostgreSQL-19-124a5b?logo=postgresql&logoColor=white">
  <img alt="Keycloak 26" src="https://img.shields.io/badge/Keycloak-26-124a5b?logo=keycloak&logoColor=white">
</p>

<p align="center">
  <a href="#telas">Telas</a> ·
  <a href="#o-que-o-orbe-faz">Módulos</a> ·
  <a href="#arquitetura">Arquitetura</a> ·
  <a href="#comece-em-cinco-comandos">Instalação</a> ·
  <a href="#testes">Testes</a> ·
  <a href="#documentação">Documentação</a>
</p>

O ORBE reúne em um só sistema a rotina de um escritório de contabilidade: notas, impostos, folha, lançamentos, processos societários, tarefas e atendimento ao cliente. Cada escritório acessa somente os próprios dados.

> [!IMPORTANT]
> A configuração deste repositório é **local e de demonstração**. Use dados fictícios até validar regras, integrações e permissões. Aprovar uma simulação não autoriza obrigações fiscais ou trabalhistas nem transmissões oficiais.

## Telas

**A lista mostra o essencial. Um clique abre o restante.** Nas telas operacionais, os detalhes e as ações de cada registro ficam em um popup.

| 1. Encontre na lista | 2. Confira e resolva no popup |
|---|---|
| ![Lista de documentos fiscais com emissão, número, valor e situação](docs/images/fiscal-lista.png) | ![Popup de uma nota com itens, tributos e pontos a conferir](docs/images/fiscal-popup.png) |

<details>
<summary><b>Ver mais telas</b></summary>
<br>

| Fila de tarefas | Tarefa aberta |
|---|---|
| ![Fila de tarefas por prazo](docs/images/tarefas.png) | ![Popup da tarefa com checklist e próxima etapa](docs/images/tarefa-popup.png) |

| Financeiro de clientes | No celular |
|---|---|
| ![Popup de conta a pagar com as ações disponíveis](docs/images/financeiro-popup.png) | <img src="docs/images/celular.png" alt="Popup de nota fiscal no celular" width="260"> |

</details>

<sub>Todas as imagens usam dados fictícios.</sub>

## O que o ORBE faz

| Área | Recursos |
|---|---|
| **Fiscal** | Notas e lotes, catálogo, análise dos códigos por item, decisões por produto, apurações, créditos, obrigações e fechamento |
| **Contábil** | Lançamentos, conciliação, balanço e integração com fiscal e folha |
| **Pessoal** | Folha, férias, 13º, rescisões e convenções coletivas |
| **Societário** | Abertura, alterações, exigências e protocolos |
| **Obrigações oficiais** | Importação de XML, validação de SPED e ECD e preparo de eventos do eSocial |
| **Tarefas e documentos** | Fila por prazo, checklist, histórico, comentários e arquivos |
| **Escritório** | Comercial, contratos, implantação, carteira, atendimento, qualidade e equipe |
| **Serviços adicionais** | Financeiro de clientes, IRPF, consultoria, auditoria e projetos |
| **Tecnologia** | Monitoramento, alertas, base de leis, integrações e relatórios |
| **Portal do cliente** | Admissão, férias, rescisão, ponto e lançamentos da folha, documentos em pastas, notas, calendário e notícias |
| **Atendimento ao cliente** | Análise dos pedidos, publicação de documentos e relatórios, avisos e acessos |

O [catálogo](docs/modules/catalog.json) descreve os 25 módulos e o estágio de cada um. Alguns ainda são parciais.

## Arquitetura

```mermaid
flowchart LR
    U([Escritório e clientes]) --> WEB[Web<br/>Next.js + React]
    WEB -- login OIDC --> KC[Keycloak]
    WEB -- token + escritório --> API[API<br/>NestJS]
    API -- valida token --> KC
    API --> DB[(PostgreSQL<br/>isolamento por escritório)]
    WK[Worker<br/>filas e automações] --> DB
    API --> ST[Arquivos<br/>disco local ou S3]
    API -. opcional .-> AV[ClamAV]
```

- **Cliente separado por empresa.** Quem é da empresa cliente só lê as empresas e os setores liberados, também por regra do banco.
- **Isolamento em duas camadas.** A API confere o vínculo da pessoa com o escritório, e o PostgreSQL aplica a regra de novo em cada linha (RLS).
- **Cálculo determinístico.** Os motores usam pacotes de regras versionados, com aprovação e fontes. As mesmas entradas geram o mesmo resultado.
- **Revisão independente.** Etapas sensíveis exigem aprovação de uma segunda pessoa.

<details>
<summary><b>Estrutura do repositório</b></summary>

```text
apps/
  api/          API NestJS, motores de cálculo e worker
  web/          interface Next.js
packages/
  contracts/    contratos compartilhados
  ui/           componentes compartilhados
database/       migrações, dados iniciais e testes SQL
infra/          Docker, Keycloak, PostgreSQL e implantação
scripts/        preparação, testes, backup e homologação
docs/           guias, decisões e auditorias
```

</details>

## Comece em cinco comandos

**Você precisa de** Node 26, pnpm 12.26.0 e Docker Desktop com contêineres Linux. No PowerShell, na raiz do projeto:

```powershell
pnpm install --frozen-lockfile
pnpm env:init
./scripts/dev-up.ps1
pnpm build
pnpm dev
```

Esses comandos geram as credenciais locais, criam os bancos, aplicam as migrações e preparam as contas de teste. No Linux ou macOS, troque o terceiro por `bash scripts/dev-up.sh`.

Em outro terminal, depois da compilação, inicie o worker:

```powershell
pnpm worker
```

Abra [localhost:3000](http://localhost:3000) e clique em **Entrar**. Use `localhost`, e não o IP, para preservar a origem cadastrada no Keycloak.

| Conta de teste | Senha: variável no `.env` | Uso |
|---|---|---|
| `gabriel@orbe.local` | `ORBE_DEV_USER_PASSWORD` | Administração da demonstração |
| `revisor@orbe.local` | `ORBE_DEV_REVIEWER_PASSWORD` | Revisão independente |

> [!WARNING]
> Cada instalação gera senhas diferentes no `.env`. Nunca publique esse arquivo, os logs ou os backups, e guarde as chaves de recuperação em outro lugar.

<details>
<summary><b>Parar e retomar</b></summary>

Use Ctrl+C para parar a API, a interface e o worker. Para parar os contêineres sem perder os dados:

```powershell
docker compose --env-file .env -f infra/docker/docker-compose.yml stop
```

Para retomar, suba os serviços abaixo, aguarde o Keycloak e rode `pnpm dev` e `pnpm worker` em terminais distintos:

```powershell
docker compose --env-file .env -f infra/docker/docker-compose.yml up -d postgres keycloak
```

</details>

<details>
<summary><b>Armazenamento S3 e antivírus</b></summary>

O ambiente básico grava documentos no disco e deixa o antivírus desligado. Para iniciar os serviços de teste:

```powershell
docker compose --env-file .env -f infra/docker/docker-compose.yml up -d --wait
pnpm storage:init
```

Iniciar os serviços não muda a aplicação. Para usá-los, ajuste `ORBE_DOCUMENT_STORAGE_DRIVER` e `ORBE_ANTIVIRUS_MODE` no `.env`.

</details>

<details>
<summary><b>O pnpm não está instalado?</b></summary>

Use `npx --yes pnpm@12.26.0` no lugar de `pnpm`. Os scripts de infraestrutura também chamam o pnpm e precisam dele no PATH.

</details>

## Testes

| Comando | O que verifica |
|---|---|
| `pnpm typecheck` | Tipos do TypeScript em todo o projeto |
| `pnpm test` | Regras da API, da interface e dos scripts |
| `pnpm test:sql` | Consultas estáticas no banco migrado |
| `pnpm test:departments` | Fluxos dos quatro departamentos, com reversão no banco local |
| `pnpm test:ui` | Login, rotas, abas, consultas e saída, com as aplicações ativas |
| `pnpm test:portal` | Acesso entre empresas, pedidos e relatórios do portal, em banco temporário |
| `pnpm test:rag` | Busca nas leis e proteções da IA, em banco temporário |
| `pnpm homologate:p0-p3` | Validação integrada local, com as portas das aplicações livres |
| `pnpm backup` | Backup cifrado com teste de restauração |

Os testes de departamentos usam a API compilada. Os de interface usam o Chrome no Windows. Em outros sistemas, instale o Chromium com `pnpm exec playwright install chromium`. Para conferir a API, abra [a verificação de prontidão](http://localhost:3001/api/v1/health/ready).

## Documentação

| Quero… | Leia |
|---|---|
| Usar as telas e os menus | [Interface](docs/INTERFACE_E_PAGINA_INICIAL.md) · [Menus e portal](docs/MENUS_E_PORTAL.md) |
| Configurar empresas por lista, notas ou CNPJ | [Configuração das empresas](docs/CONFIGURACAO_EMPRESAS.md) |
| Usar o portal e atender os pedidos | [Portal do cliente](docs/PORTAL_DO_CLIENTE.md) |
| Conferir os códigos das notas | [Análise fiscal por item](docs/ANALISE_FISCAL.md) |
| Entender os cálculos | [Guia de cálculo](docs/GUIA_CALCULOS.md) · [Regras de 2027](docs/REGRAS_2027.md) · [Aprovação de 2027](docs/APROVACAO_2027.md) · [Auditoria dos motores](docs/AUDITORIA_MOTORES.md) · [Auditoria operacional](docs/AUDITORIA_OPERACIONAL.md) · [Auditoria do código](docs/AUDITORIA_TECNICA.md) |
| Acompanhar o desempenho, pesquisar leis ou preparar a IA | [Monitoramento, legislação e IA](docs/IA_E_MONITORAMENTO.md) |
| Fechar uma competência | [Fechamentos](docs/FECHAMENTOS.md) · [Painéis departamentais](docs/PAINEIS_DEPARTAMENTAIS.md) |
| Conhecer a arquitetura | [Visão geral](docs/architecture/overview.md) · [Decisões](docs/adr) |
| Revisar acesso e isolamento | [Acesso e carga](docs/ACESSO_E_CARGA.md) · [Matriz das 573 rotas](docs/PERMISSOES_API.tsv) · [Isolamento](docs/security/tenant-isolation.md) |
| Integrar com terceiros | [SIEG Hub](docs/SIEG_HUB.md) · [Pix](docs/PIX_E_HOMOLOGACAO.md) |
| Homologar obrigações oficiais | [Checklist](docs/official-layouts/P3_OFFICIAL_HOMOLOGATION_CHECKLIST.md) · [Homologação 2026](docs/HOMOLOGACAO_2026.md) |
| Saber o que falta | [Plano de melhorias](docs/PLANO_MELHORIAS_ORBE.md) · [Limites da validação](docs/VALIDACAO_LOCAL.md) |
