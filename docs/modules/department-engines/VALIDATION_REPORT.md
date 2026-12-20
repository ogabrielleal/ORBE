# Relatório de validação técnica — ORBE ERP 0.5.0

## Escopo
Motores determinísticos puros dos domínios Fiscal, Contábil, Departamento Pessoal e Societário.

## Verificações executadas
- Compilação TypeScript isolada dos cinco arquivos puros (`money`, `fiscal`, `accounting`, `payroll`, `corporate`) com `tsc --strict`, target ES2022 e NodeNext: aprovada.
- Testes de fumaça independentes em Node 22 sobre aritmética em centavos, cálculo percentual, ausência de regra fiscal, faixa progressiva, MVA-ST, partidas dobradas, balancete, depreciação, conciliação ambígua, subtotal de demonstração, folha, 13º, férias, rescisão e checklist societário.
- Revisão de teste progressivo: corrigida expectativa do teste para 5.500 centavos, pois RBT12 1.000.000 centavos, alíquota nominal 600 bps e parcela a deduzir 5.000 centavos resultam em alíquota efetiva de 550 bps e imposto de 5.500 centavos sobre base de 100.000 centavos.

## Limitações não homologadas
- Não houve build integral do monorepo: dependências pnpm não instaladas e runtime disponível no ambiente de inspeção não corresponde ao Node 26 declarado pelo projeto.
- Não houve execução das migrations em PostgreSQL real, nem integração real com Keycloak, eSocial, DCTFWeb, FGTS Digital, SPED, SEFAZ ou prefeituras.
- Não foram carregados pacotes legais oficiais de produção. As fórmulas são determinísticas, mas as regras, incidências, faixas, exceções e vigências precisam ser cadastradas, referenciadas e aprovadas por profissional habilitado.

## Interpretação
A aprovação das verificações puras demonstra determinismo das funções testadas para as entradas usadas. Não demonstra conformidade legal universal nem prontidão de produção. Nenhuma apuração, folha ou transmissão deve ser liberada sem pacote de regra aprovado, revisão técnica, autorização e homologação por regime, jurisdição e competência.
