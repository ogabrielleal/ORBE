# Motor de Departamento Pessoal — especificação determinística

## Segurança

- Nome e CPF são cifrados na aplicação com AES-256-GCM.
- CPF é armazenado como HMAC para deduplicação sem persistir o número em claro.
- Eventos contratuais armazenam payload cifrado e hash autenticado.
- A chave `ORBE_PII_ENCRYPTION_KEY` deve ser gerenciada em secret manager e rotacionada com procedimento de migração.
- A API não retorna nome/CPF descriptografados nesta release.

## Folha mensal

- Salário contratual base.
- Rubricas: valor fixo, percentual do salário, quantidade × taxa, horas × divisor × multiplicador.
- Incidências configuráveis por rubrica: contribuição previdenciária, imposto de renda e FGTS.
- Faixas progressivas configuradas por pacote: limite, alíquota e parcela a deduzir.
- Base máxima de contribuição opcional.
- Dedução por dependente e desconto simplificado configuráveis.
- Encargos patronais adicionais configuráveis futuramente por base e taxa; nesta versão o FGTS patronal é calculado diretamente e demais encargos podem ser rubricas de empregador.
- Resultado: bruto, deduções, bases, contribuição, IRRF, FGTS, líquido e encargos.

## Eventos especiais

- 13º: remuneração × avos ÷ divisor definido no pacote.
- Férias: remuneração × dias ÷ divisor + adicional parametrizado.
- Rescisão: componentes configuráveis (saldo de salário, 13º proporcional, férias proporcionais, aviso, valores fixos, percentuais e médias), com natureza de provento/desconto.
- Adiantamento, benefícios, faltas, comissões e adicionais podem ser rubricas com método e incidências explícitos.

## Governança

Folha calculada → revisão independente → aprovação do empregador/parceiro → fechamento. A transmissão de eSocial, DCTFWeb e FGTS Digital ainda não está conectada. Os valores legais precisam estar em pacote oficial homologado; não há alíquotas 2026 pré-carregadas.
