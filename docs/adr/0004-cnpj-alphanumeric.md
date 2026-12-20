# ADR-0004: Support numeric and alphanumeric CNPJ

- Status: Accepted
- Date: 2026-12-04
- Owners: Fiscal, Accounting and Technology

## Context

The Receita Federal began the progressive implementation of alphanumeric CNPJ in July 2026. Existing numeric CNPJs remain valid. The new format keeps 14 positions: the first 12 can contain uppercase letters A-Z and digits 0-9; the final two positions remain numeric check digits.

## Decision

- Store CNPJ as `varchar(14)`, not a numeric type.
- Normalize by removing formatting and converting letters to uppercase.
- Accept `^[A-Z0-9]{12}[0-9]{2}$`.
- Validate the two check digits using modulo 11 and the official ASCII-decimal-minus-48 conversion.
- Preserve leading zeroes.
- Test both legacy numeric and new alphanumeric examples.

## Official references

- https://www.gov.br/receitafederal/pt-br/acesso-a-informacao/acoes-e-programas/programas-e-atividades/cnpj-alfanumerico
- https://www.gov.br/receitafederal/pt-br/centrais-de-conteudo/publicacoes/documentos-tecnicos/cnpj
- https://www.gov.br/receitafederal/pt-br/assuntos/noticias/2026/julho/receita-federal-gera-o-primeiro-cnpj-em-formato-alfanumerico

## Consequences

All imports, exports, API contracts, ERP adapters, validation routines, indexes and reports must treat CNPJ as a 14-character identifier, never as a number.
