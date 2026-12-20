# Societário e Legalização — motor determinístico

O motor não interpreta juridicamente o ato societário. Ele aplica um checklist de requisitos previamente aprovado por tipo de processo e jurisdição.

- Pacote de regras contém lista de documentos obrigatórios/opcionais e deslocamento de prazo em dias.
- Cada processo é ligado a um estabelecimento/CNPJ.
- Documento recebido fica em estado `received`; não é considerado válido até revisão por usuário autorizado.
- Pendência de documento obrigatório mantém processo em `pending_documents`.
- Quando todos os documentos obrigatórios estiverem validados, o processo passa a `ready_review`.
- Revisões e alterações geram eventos auditáveis.

Não há protocolo automático em Junta Comercial, Redesim, Receita Federal, SEFAZ ou prefeituras nesta release.
