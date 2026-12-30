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

São 43 normas federais, da Bahia e de São Paulo, lidas nas páginas oficiais. Incluem as resoluções CGSN 140 e 190, as leis 8.212, 9.065 e 9.430, duas respostas da SEFAZ/SP e o ISS de Salvador, Camaçari, Juazeiro, Eunápolis, Porto Seguro e São Paulo capital.

1. **Carregar:** `pnpm laws:load` lista as normas. `pnpm laws:load --apply` coleta os textos como rascunho.
2. **Conferir:** em **Tecnologia → Legislação**, abra a norma, compare com a página oficial e aprove ou rejeite.
3. **Buscar:** em **Fiscal → Catálogo fiscal → Legislação**, escreva a dúvida e informe estado e data. Rascunhos aparecem identificados.

**Leis municipais:** para o ISS, escolha o estado e escreva o nome da cidade. Sem a cidade na pergunta, nenhuma lei municipal aparece, para não trocar a regra de uma pela de outra.

Com o worker ligado, cada norma é conferida a cada 7 dias. Se o texto mudar, entra um novo rascunho e o anterior continua valendo até a aprovação.

A versão nova da CGSN 140 marcada para 01/01/2027 entra pela mesma conferência semanal, como rascunho.

**Fora da base:** as demais cidades da Bahia, os outros estados e a lei de ICMS de MS.

### Qualidade da busca

Medição de 30/12/2026 com os 43 textos:

| Perguntas | Artigo certo em 1º | Entre os 3 primeiros | Sem relação, recusadas |
|---|---|---|---|
| 57 usadas para ajustar a busca | 77% | 93% | 11 de 12 |
| 23 novas, medidas antes do último ajuste | 70% | 87% | 4 de 5 |
| 10 novas, em linguagem do dia a dia, medidas depois do último ajuste | 30% | 60% | 2 de 2 |

As duas últimas linhas são a melhor estimativa para perguntas novas. Os conjuntos são pequenos e variam muito: **conte com erro em uma a cada cinco perguntas, e mais quando a pergunta não usa os termos da lei.** A busca não substitui a leitura da lei. O tempo típico no banco foi de cerca de 160 ms.

Para repetir a medição, use `pnpm laws:evaluate`. As perguntas ficam em `scripts/test/rag`: `golden.json` serve para ajustar e `reserved.json` só para medir. Ao errar uma pergunta real, acrescente-a a `golden.json`.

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

Antes de ligar, faça o teste da próxima seção. No Langfuse, o endereço termina em [`/api/public/otel/v1/traces`](https://langfuse.com/integrations/native/opentelemetry/migration-to-v4). O envio leva só códigos, números e o identificador do escritório; ainda não foi testado com um Langfuse real.

## Testar o Gemini com perguntas fictícias

O teste faz 17 perguntas com resposta conhecida e 6 armadilhas, como um assunto fora da base ou um CNPJ fictício. Ele roda em uma cópia temporária do banco: não liga a IA no ORBE nem aprova leis no banco real.

1. **Conferir o teste:** `pnpm ai:trial` usa um modelo simulado. Nada sai do computador.
2. **Testar o modelo real:** depois da aprovação interna, defina `ORBE_AI_APPROVAL`, endereço, chave, modelo e preços. Mantenha `ORBE_AI_MODE=off` e rode `pnpm ai:trial --real`. Se faltar algo, ele diz o que falta e não envia nada.
3. **Conferir as respostas:** o relatório sai em `var/ai-trial`, com resposta, citação e link de cada pergunta.

O modelo recebe só essas perguntas e trechos de leis públicas. O gasto é limitado a US$ 1 por teste.

| Variável | Valor para o Gemini |
|---|---|
| `ORBE_AI_BASE_URL` | `https://generativelanguage.googleapis.com/v1beta/openai` ([documentação](https://ai.google.dev/gemini-api/docs/openai)) |
| `ORBE_AI_MODEL` | `gemini-3.5-flash-lite`, como ponto de partida |
| `ORBE_AI_PRICE_INPUT`, `ORBE_AI_PRICE_OUTPUT` | `0.30` e `2.50`; confirme na [página de preços](https://ai.google.dev/gemini-api/docs/pricing) |

Use uma conta paga: no plano gratuito, o Google [usa os dados para melhorar os produtos](https://ai.google.dev/gemini-api/docs/pricing).

**Última conferência, com modelo simulado:** 14 perguntas respondidas, 3 recusadas porque a busca não achou o trecho, nenhuma errada e as 6 armadilhas recusadas. Isso comprova o teste, não a qualidade do Gemini.

## Automações

`pnpm worker` inicia as automações em um processo separado: tarefas recorrentes, avisos, filas, cobranças e a conferência semanal das leis. SIEG, Pix e e-mail só funcionam depois de configurados. O processo precisa ficar ligado; se parar, o painel abre o alerta **Automações paradas**.

## Testes

| Comando | O que verifica |
|---|---|
| `pnpm test:rag` | Busca, IA simulada, cache, custo, bloqueios e alertas, em banco temporário |
| `pnpm test:monitoring:ui` | Painel, conferência de lei e busca, com o ORBE aberto |
| `pnpm ai:trial` | Perguntas fictícias à IA, com modelo simulado, em banco temporário |
| `pnpm laws:evaluate` | Busca sobre os textos do banco local, só leitura |
