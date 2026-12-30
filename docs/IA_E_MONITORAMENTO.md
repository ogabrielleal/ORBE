# Monitoramento, legislação e IA

Situação em 30/12/2026:

- **Monitoramento:** em uso.
- **Base de leis e busca:** em uso, sem IA. Os textos ainda são rascunhos e precisam de conferência.
- **IA:** a base está pronta, mas **desligada**. Foi testada só com um modelo simulado, nunca com o Gemini ou outro modelo real.

A IA nunca calcula imposto nem altera documento, conforme a [decisão 0009](adr). Ela só resume trechos de lei, e uma pessoa confere.

## Monitoramento

Abra **Tecnologia → Monitoramento**. O painel é da administração da plataforma e mostra:

- tempo de resposta e falhas por rota e por escritório;
- consultas lentas ao banco, sem os valores pesquisados;
- situação dos serviços, das filas e das automações;
- tempo sentido nas telas;
- chamadas, custo e recusas da IA.

As medições são guardadas por 30 dias, e os alertas encerrados, por 180.

| Alerta | Quando abre |
|---|---|
| Falhas na API | Mais de 5% das chamadas em 15 minutos, com ao menos 20 chamadas |
| API lenta | 5% das chamadas acima de 2 segundos |
| Serviço fora do ar | Duas verificações seguidas sem resposta; a verificação é feita a cada minuto |
| Automações paradas | `pnpm worker` não iniciado ou sem sinal há mais de 3 minutos |
| Fila parada | Item esperando há mais de 15 minutos, ou com falha |
| Lei alterada | O texto oficial mudou e aguarda conferência |

**Limite:** o painel não avisa se o próprio ORBE cair. Em produção, use também um verificador externo que consulte `/api/v1/health/ready`.

## Base de leis

São 31 normas federais, da Bahia e de São Paulo, lidas nas páginas oficiais.

1. **Carregar:** `pnpm laws:load` lista as normas. `pnpm laws:load --apply` coleta os textos como rascunho.
2. **Conferir:** em **Tecnologia → Legislação**, abra a norma, compare com a página oficial e aprove ou rejeite.
3. **Buscar:** em **Fiscal → Catálogo fiscal → Legislação**, escreva a dúvida e informe estado e data. Rascunhos aparecem identificados.

Com o worker ligado, cada norma é conferida a cada 7 dias. Se o texto mudar, entra um novo rascunho e o anterior continua valendo até a aprovação.

**Fora da base:** resoluções CGSN 140 e 190, leis municipais da Bahia, respostas da SEFAZ/SP, Lei 9.065 e a lei de ICMS de MS.

### Qualidade da busca

Medição de 30/12/2026 com os 31 textos:

| Perguntas | Artigo certo em 1º | Entre os 3 primeiros | Sem relação, recusadas |
|---|---|---|---|
| 18 usadas para ajustar a busca | 78% | 100% | 4 de 4 |
| 15 reservadas, não usadas no ajuste | 53% | 73% | 3 de 3 |

A segunda linha é a melhor estimativa para perguntas novas: **em cerca de uma a cada quatro, o artigo certo não fica entre os três primeiros.** A busca não substitui a leitura da lei. O tempo típico no banco foi de cerca de 30 ms.

Para repetir a medição, use `pnpm laws:evaluate`. As perguntas ficam em `scripts/test/rag`. Ao errar uma pergunta real, acrescente-a ao arquivo.

## O que foi feito de cada tecnologia pedida

| Pedido | O que existe agora | Quando adotar a ferramenta |
|---|---|---|
| **Langfuse + OpenTelemetry** | Custo, tokens e tempo por escritório e rotina ficam no ORBE. O envio no formato aberto OTLP está pronto e desligado | Quando a equipe precisar comparar versões de prompt. O [Langfuse próprio](https://langfuse.com/self-hosting/deployment/docker-compose.md) exige vários serviços |
| **Ragas no CI** | Avaliação própria, sem IA, incluída no CI: reprova se a busca piorar, responder fora do tema ou misturar estados | Quando houver respostas reais para avaliar. As amostras saem em `var/rag-eval/samples.jsonl` |
| **Cache semântico no Redis** | Cache no PostgreSQL por 7 dias, só para a mesma pergunta, data, estado, regime e versão da lei | Com mais de um servidor ou volume alto. Cache por semelhança pode trocar a resposta de um estado pela de outro |
| **LiteLLM** | Conexão no mesmo formato, com modelo reserva | Depois de avaliar a segurança: houve [versões comprometidas em 2026](https://docs.litellm.ai/blog/security-incident-oct-21-2026) |
| **Guardrails AI** | Bloqueio de instruções escondidas e conferência da resposta | Se as regras próprias não bastarem |
| **Presidio** | Detecção de CPF, CNPJ, cartão, chave de acesso, e-mail, telefone, placa e credenciais | Antes de enviar texto livre de clientes. Hoje **nomes e endereços não são reconhecidos** |

Langfuse, Ragas, Redis, LiteLLM, Guardrails AI e Presidio **não foram instalados**.

## Como a IA evita resposta inventada

1. Recusa perguntas com dado pessoal, credencial ou tentativa de mudar as instruções.
2. Usa só textos **aprovados**, do estado e da data informados. Sem trecho seguro, não chama o modelo.
3. Respeita o limite mensal por escritório.
4. Só mostra a resposta se as citações forem cópias literais e se cada número estiver nos trechos citados.
5. Registra custo, tempo e motivo da recusa, sem guardar a pergunta nesse registro.

Isso reduz o risco, mas não o elimina: o modelo pode citar um trecho verdadeiro e interpretá-lo mal. O cache guarda a resposta e os trechos, não a pergunta.

## Ligar a IA

Só depois da validação de Segurança, Jurídico e Compliance, incluindo contrato, local de processamento e retenção no provedor.

1. Aprove as leis que ela poderá usar.
2. Guarde a chave no cofre e entregue-a ao servidor por variável de ambiente. Nunca a envie ao Git.
3. Preencha as variáveis e reinicie a API.

| Variável | Conteúdo |
|---|---|
| `ORBE_AI_MODE` | `on` para ligar |
| `ORBE_AI_APPROVAL` | Referência da aprovação interna |
| `ORBE_AI_BASE_URL`, `ORBE_AI_API_KEY`, `ORBE_AI_MODEL` | Endereço compatível com o formato da OpenAI, chave e modelo |
| `ORBE_AI_FALLBACK_MODEL` | Modelo reserva, opcional |
| `ORBE_AI_PRICE_INPUT`, `ORBE_AI_PRICE_OUTPUT` | Preço em dólar por milhão de tokens |
| `ORBE_AI_MONTHLY_USD` | Limite mensal por escritório |
| `ORBE_OTEL_ENDPOINT`, `ORBE_OTEL_AUTHORIZATION` | Envio opcional do rastreio |

Comece com perguntas fictícias e confira cada resposta. No Langfuse, o endereço termina em [`/api/public/otel/v1/traces`](https://langfuse.com/integrations/native/opentelemetry/migration-to-v4). O envio leva só códigos, números e o identificador do escritório; ainda não foi testado com um Langfuse real.

## Testes

| Comando | O que verifica |
|---|---|
| `pnpm test:rag` | Busca, IA simulada, cache, custo, bloqueios e alertas, em banco temporário |
| `pnpm test:monitoring:ui` | Painel, conferência de lei e busca, com o ORBE aberto |
| `pnpm laws:evaluate` | Busca sobre os textos do banco local, só leitura |
