# ORBE | Evidências locais

> Registro da revisão anterior. Consulte o [guia atualizado](GUIA_CALCULOS.md) para a migração 021, os cálculos e os limites de homologação.

## Atualização da execução

A [conferência atual](GUIA_CALCULOS.md#resultados-da-execução-local) registra 21 migrações, 167 testes da suíte principal, 1.115 consultas estáticas e 78 opções de processo. O [registro por empresa e competência](HOMOLOGACAO_2026.md) detalha os 261 campos de referência, a folha, os painéis e os arquivos CSV.

O [mapa de navegação](MENUS_E_PORTAL.md) cobre as 13 rotas, a separação dos setores, o login do cliente e a página de serviços. A verificação de restauração local confirmou 21 migrações e a tabela de reinos do Keycloak.

## Execução anterior

A base de partida foi preservada no commit `ef2a5f1` e na tag `snapshot-0.20.0`. O desenvolvimento foi validado com Node 26.14.0, pnpm 12.26.0, PostgreSQL 19, Keycloak 26.8.2 e Docker Desktop. O pnpm foi executado com a versão fixada pelo projeto, sem substituir o executável que acompanha o Codex.

| Verificação | Resultado | Limite |
|---|---|---|
| Instalação com lockfile, TypeScript e compilação | Aprovados no monorepositório. | Ambiente Windows local. O fluxo remoto do GitHub Actions não foi executado. |
| Migrações | Aplicadas as 17 originais corrigidas, a 018 e a 019. A 018 corrige a unicidade dos envios por ambiente e o monitor de prazos. A 019 corrige a aprovação inicial da CCT. | Reexecução confirmou o registro das migrações. O segundo banco limpo foi testado até a 018. A 019 foi testada como atualização e por restauração. |
| Testes automatizados | 106 execuções no comando da API e 19 em web e scripts. Nenhuma falha. | Contagem do executor. Há casos sobrepostos. |
| PostgreSQL | 14 scripts SQL passaram. Preparadas 1.044 consultas estáticas com zero erros. | Preparação verifica sintaxe, objetos e parâmetros. Não executa todas as consultas com dados nem cobre SQL dinâmico. |
| Isolamento | Teste de leitura e escrita com dois escritórios. O mesmo usuário, autorizado nos dois, ficou restrito ao escritório selecionado. | Cobertura dos casos SQL testados, sem auditoria externa de segurança. |
| Integração local | `pnpm homologate:p0-p3` concluído, incluindo verificação de prontidão, serviços, banco e regras. | Sem certificado real, autorização governamental, pagamento, notificação ou transmissão externa. |
| Navegador | Login pelo Keycloak, 12 rotas, 30 abas, 71 opções de processo, 15 consultas departamentais sem ID, logout. A última execução observou 123 respostas da API sem erro. | Os 52 comandos não foram todos submetidos pelo navegador. Os 4 GET que exigem um registro prévio não foram exercitados pelo teste das opções. O número de chamadas varia com as atualizações automáticas. |
| Cópia de segurança | Arquivo local cifrado, integridade conferida e restauração temporária de ORBE e Keycloak bem-sucedida com 19 migrações. | Não comprova recuperação de um ambiente de produção nem cópia remota. |

## Fluxos departamentais exercitados

1. **Fiscal.** Regra, aprovação por outra identidade, ativação, apuração fictícia, bloqueio de fechamento com pendência, aprovação, fechamento e recusa de recálculo.
2. **Pessoal.** Admissão, documento de referência simulado, aprovação e ativação da CCT, reajuste, biênio, folha, revisão e fechamento. Também foram verificadas prévias de férias, 13º com adiantamento e rescisão dentro de uma transação revertida.
3. **Contábil.** Lançamento balanceado, bloqueio antes da aprovação e da integração, postagem independente, integração de fiscal e folha, conciliação exata, balanço de teste, revisão e fechamento.
4. **Societário.** Abertura com exigência, recusa de avanço prematuro, vínculo de metadados de documento, revisão independente, protocolo fictício, análise, aprovação e encerramento.

A rotina de [integração departamental](../scripts/check-departments.mjs) testa os serviços e usa duas identidades no banco. O [teste de navegador](../scripts/check-ui.mjs) usa o administrador de demonstração. A trilha completa por usuário, órgão, cliente e competência continua no [inventário de telas](INVENTARIO_TELAS.md) e na [auditoria de motores](AUDITORIA_MOTORES.md).

## Pontos de manutenção

O driver PostgreSQL 8 emite aviso de consultas simultâneas sobre o mesmo cliente. Revisar antes da atualização para a próxima versão principal. O Node também avisa sobre a detecção automática do formato de módulo nos arquivos TypeScript da interface importados pelos testes. Esses avisos não interromperam a execução.
