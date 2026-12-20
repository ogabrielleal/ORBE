# ADR-0009 — Motores determinísticos e pacotes de regras versionados

- Status: Accepted for 0.5.0
- Contexto: cálculos fiscais, contábeis e trabalhistas não podem depender de respostas probabilísticas de IA.
- Decisão: motores puros TypeScript recebem JSON validado e pacote de regras aprovado, versionado e vigente; usam centavos inteiros e basis points; persistem payload/resultado/hash; exigem revisão e aprovação humana quando aplicável.
- Consequências: regras legais são dados versionados, não constantes espalhadas pelo código. A falta de pacote aplicável bloqueia cálculo. A implantação precisa de governança técnica, fontes oficiais e testes de regressão.
- Alternativas rejeitadas: LLM como calculadora; alíquotas hard-coded no código; execução sem memória de cálculo.
