# ORBE ERP 0.20.0

Monorepositório com API NestJS, frontend Next.js, PostgreSQL, autenticação Keycloak e worker. A configuração deste repositório é local. Use dados fictícios até validar as regras, integrações e permissões para o escopo contratado.

- [Guia dos três módulos, padrões e comparação de competências](docs/GUIA_CALCULOS.md)
- [Auditoria de cálculos fiscais, folha e convenções](docs/AUDITORIA_MOTORES.md)
- [Autorização, isolamento e testes de carga](docs/ACESSO_E_CARGA.md) · [Matriz das 487 rotas](docs/PERMISSOES_API.tsv)
- [Plano de melhorias, medições e testes dos 25 módulos](docs/PLANO_MELHORIAS_ORBE.md)
- [Inventário inicial de telas](docs/INVENTARIO_TELAS.md)
- [Validação técnica e limites da entrega](docs/VALIDACAO_LOCAL.md)
- [Checklist para integrações oficiais](docs/official-layouts/P3_OFFICIAL_HOMOLOGATION_CHECKLIST.md)

## Primeiro uso no Windows

Use Node 26, pnpm 12.26.0 e Docker Desktop com contêineres Linux. Na raiz do projeto, abra o PowerShell. Os comandos abaixo geram as credenciais locais, criam os bancos, aplicam as migrações e preparam usuários de teste.

```powershell
pnpm install --frozen-lockfile
pnpm env:init
./scripts/dev-up.ps1
pnpm build
pnpm dev
```

Para Linux ou macOS, substitua o script PowerShell por `bash scripts/dev-up.sh`. Se o pnpm não estiver instalado, use `npx --yes pnpm@12.26.0` no lugar de `pnpm` ou instale a versão indicada. Os scripts de infraestrutura que invocam pnpm precisam dele no PATH.

Em outro terminal, após a compilação, rode `pnpm worker`. O ambiente básico usa documentos locais e antivírus desligado. Para iniciar também os serviços de teste do armazenamento S3 e ClamAV, rode os comandos abaixo. Iniciar os serviços não muda o driver de armazenamento da aplicação.

```powershell
docker compose --env-file .env -f infra/docker/docker-compose.yml up -d --wait
pnpm storage:init
```

Acesse a [página pública do ORBE](http://localhost:3000). Clique em **Entrar** para abrir o [início do ERP](http://localhost:3000/inicio) com autenticação pelo Keycloak. A opção **Sair** do escritório retorna à página pública. Veja o [guia de interface e demonstração](docs/INTERFACE_E_PAGINA_INICIAL.md). Use localhost para preservar a origem cadastrada no Keycloak. As senhas estão no arquivo privado `.env` na raiz. Cada instalação gera valores diferentes.

| Conta de teste | Variável da senha | Uso |
|---|---|---|
| gabriel@orbe.local | ORBE_DEV_USER_PASSWORD | Administração da demonstração e preparação |
| revisor@orbe.local | ORBE_DEV_REVIEWER_PASSWORD | Revisão independente no escritório de teste |

O escritório `orbe-demo` possui um plano privado gratuito e cobrança manual. A rotina de bootstrap sincroniza as senhas com o arquivo de ambiente e configura o administrador local como identidade de automação. Use-a exclusivamente no ambiente de demonstração. Não publique o arquivo de ambiente, os logs ou os backups. Preserve as chaves de recuperação separadamente.

## Retomar e parar

Com os bancos já inicializados, inicie o Docker e rode `docker compose --env-file .env -f infra/docker/docker-compose.yml up -d postgres keycloak`. Aguarde o Keycloak, depois execute `pnpm dev` e `pnpm worker` em terminais distintos. Para parar processos no terminal, use Ctrl+C. O comando `docker compose --env-file .env -f infra/docker/docker-compose.yml stop` preserva os volumes.

## Verificação

| Comando | O que verifica |
|---|---|
| `pnpm typecheck`, `pnpm build` e `pnpm test` | TypeScript, compilação, regras da API, web e scripts |
| `pnpm test:sql` | Preparação das consultas estáticas contra o banco migrado |
| `pnpm test:departments` | Quatro departamentos sobre o código compilado, com reversão das operações no banco local |
| `pnpm test:ui` | Login, rotas, abas, consultas sem ID e logout. Requer aplicações ativas e Chrome no Windows ou Chromium instalado com `pnpm exec playwright install chromium` |
| `pnpm homologate:p0-p3` | Validação integrada local com rebuild, bootstrap e serviços temporários da API e do worker. Execute com as portas das aplicações livres. O navegador é testado em separado. |
| `pnpm backup` | Backup cifrado com teste de restauração em bancos temporários |

Para revisão manual, consulte [a prontidão da API](http://localhost:3001/api/v1/health/ready). Os pacotes de regras nos exemplos são modelos para configuração. A aprovação técnica de uma simulação não autoriza obrigações fiscais, trabalhistas ou transmissões oficiais.
