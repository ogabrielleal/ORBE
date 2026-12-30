import { env } from '../config/env.js';

export type Message = {role: 'system' | 'user'; content: string};
export type Completion = {content: string; model: string; inputTokens: number; outputTokens: number};
export type Settings = {url: string; key: string; models: string[]; timeoutMs: number};
export const settings = (): Settings => ({url: env.ORBE_AI_BASE_URL.replace(/\/+$/, ''), key: env.ORBE_AI_API_KEY ?? '',
  models: [env.ORBE_AI_MODEL, env.ORBE_AI_FALLBACK_MODEL].filter(Boolean), timeoutMs: 25_000});

class ModelError extends Error { constructor(readonly retry: boolean) { super('model'); } }
/**
 * Speaks the chat/completions format, accepted by Gemini, LiteLLM and others. Changing the provider is a change of address.
 * The error never carries the body of the response, because it can repeat what was sent.
 */
export async function complete(messages: Message[], schema: object, config: Settings): Promise<Completion> {
  let input = 0, output = 0;
  for (const model of config.models) {
    try {
      const response = await fetch(config.url + '/chat/completions', {method: 'POST', redirect: 'error', signal: AbortSignal.timeout(config.timeoutMs),
        headers: {'content-type': 'application/json', authorization: 'Bearer ' + config.key},
        // No temperature: the recent Gemini models dropped it. The limit leaves room for the reasoning, which is billed as output.
        body: JSON.stringify({model, messages, max_tokens: 4000,
          response_format: {type: 'json_schema', json_schema: {name: 'resposta', strict: true, schema}}})});
      if (!response.ok) throw new ModelError(response.status === 429 || response.status >= 500);
      const data = await response.json() as {choices?: {message?: {content?: unknown}}[]; usage?: {prompt_tokens?: number; completion_tokens?: number; total_tokens?: number}};
      const sent = data.usage?.prompt_tokens ?? 0;
      input += sent;
      // Some providers leave the reasoning out of completion_tokens and count it only in the total.
      output += Math.max(data.usage?.completion_tokens ?? 0, (data.usage?.total_tokens ?? 0) - sent);
      const content = data.choices?.[0]?.message?.content;
      if (typeof content === 'string') return {content, model, inputTokens: input, outputTokens: output};
    } catch (error) {
      // A refused key or request would fail again in the second model.
      if (error instanceof ModelError && !error.retry) break;
    }
  }
  throw new Error('Nenhum modelo respondeu.');
}
