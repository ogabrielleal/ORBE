# ORBE ERP 0.3.0 — Foundation & Administration

## Entregas desta versão

- Migration `002_foundation_admin.sql` com CRM, contratos, serviços, cobertura por CNPJ, onboarding, checklist, migração, Go-live, branding, limites, convites, suporte temporário e políticas RLS.
- Correção da tabela genérica `core.module_records` criada fora da transação da migration 001: RLS reforçada e privilégios de runtime.
- Administração global de tenants: provisionar, listar, editar perfil, alterar status, configurar limites e conceder/revogar suporte temporário.
- Identidade: provisionamento de usuários por token OIDC válido com e-mail verificado, convites de uso único, aceite, membership, papéis e controle de último administrador.
- CRM: leads, contatos, oportunidades, atividades, diagnósticos, propostas e conversão de oportunidade ganha em conta/contrato/onboarding.
- Contratos: catálogo, serviços, preços, frequência, cobertura de CNPJs e pré-condições de ativação.
- Onboarding: projetos, checklist automático, lotes de migração, solicitação e decisão de Go-live.
- Carteira: cadastro/alteração de contas, estabelecimentos e perfis Fiscal, Contábil e DP.
- Aplicação de quotas para usuários, contas de clientes e estabelecimentos.
- Auditoria de ações críticas.
- Console web em `/admin/foundation` com operações administrativas essenciais.
- Documentação funcional, matriz de status, OpenAPI, diagramas e smoke test SQL.

## Validações realizadas

- Transpilação sintática de todos os arquivos TypeScript/TSX: sem diagnósticos sintáticos.
- `node --check` dos scripts de migração e bootstrap.
- Parsing de JSON e YAML.
- Verificação de integridade do pacote final.

## Não executado nesta sessão

- `pnpm install` e geração de lockfile.
- Build Next.js/NestJS com verificação semântica de tipos.
- Inicialização Docker, PostgreSQL e Keycloak.
- Execução das migrations em PostgreSQL real.
- Testes e2e e testes reais de RLS.
- Provisionamento de ambiente dedicado.

Essas etapas são obrigatórias antes de considerar a versão pronta para produção.
