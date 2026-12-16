/* ── Ollama, in its own language (plan 2026-12-08-local-models, part 2) ──────
 *
 * Why this exists. Measured on 8 Dec 2026 against Ollama 0.40.21: through the
 * standard endpoint (/v1/chat/completions) Ollama loads a model with a 4,096
 * window and DROPS what does not fit, with no error. Ava's first request is
 * ~24,400 tokens (system prompt + 69 tools), so it read 2,050 of them: the
 * model never saw most of its instructions or tools. That endpoint ignores a
 * window size in the body (`options.num_ctx` and a top-level `num_ctx` were
 * both tried). Ollama's own /api/chat takes `options.num_ctx`; with 32,768 the
 * same request was read in full (21,712 tokens) and answered properly.
 *
 * So for Ollama, Ava speaks /api/chat and sizes the window to each request.
 *
 * Sizing. Ollama RELOADS a model when num_ctx changes, so the window moves in
 * a few fixed steps and never shrinks for a model while Ava is running: the
 * first long conversation pays one reload, not one per message. It never
 * goes above the model's own maximum (from /api/show). A bigger window costs
 * memory (0.9 GB → 4.3 GB for qwen3:0.6b at 32K); past the graphics card,
 * Ollama moves layers to the CPU, which is slower but still correct.
 */

import { ProviderError } from '../../core/errors.js';
import type { CompletionResponse, Message, ModelDefinition, StreamChunk, ToolCall } from '../../core/types.js';
import type { ChatCompletionRequest } from '../types.js';
import { applyModelProfile } from '../../config/model-profiles.js';
import { untilAborted } from '../abortable.js';
import { GenericProvider, type GenericProviderConfig } from '../generic/index.js';
import { serverRoot } from './index.js';

/** The window steps. 4,096 is not one: it is the size that was silently cutting Ava off. */
export const OLLAMA_WINDOW_STEPS = [8_192, 16_384, 32_768, 65_536, 131_072, 262_144, 524_288, 1_048_576];

/**
 * Tokens a request will take, over-estimated on purpose: measured, Ava's
 * request runs 4.0–4.5 characters per token on Qwen and Gemma tokenizers, so
 * 3.5 leaves room. Too big a window costs memory; too small cuts Ava off.
 */
export function estimateRequestTokens(messages: unknown, tools: unknown): number {
  return Math.ceil((JSON.stringify(messages ?? []).length + JSON.stringify(tools ?? []).length) / 3.5);
}

/** The smallest step that holds the request plus its answer, within the model's maximum. */
export function chooseOllamaWindow(needed: number, modelMax: number, current = 0): number {
  const step = OLLAMA_WINDOW_STEPS.find((s) => s >= needed) ?? OLLAMA_WINDOW_STEPS[OLLAMA_WINDOW_STEPS.length - 1];
  return Math.min(Math.max(step, current), modelMax);
}

type OllamaMessage = {
  role: string;
  content: string;
  images?: string[];
  thinking?: string;
  tool_calls?: Array<{ function: { name: string; arguments: Record<string, unknown> } }>;
  tool_name?: string;
};

function parseArgs(raw: string): Record<string, unknown> {
  try {
    const v = JSON.parse(raw || '{}');
    return v && typeof v === 'object' && !Array.isArray(v) ? v : {};
  } catch {
    return {};
  }
}

/** Ava's messages (standard API format) → Ollama's. */
export function toOllamaMessages(messages: Message[]): OllamaMessage[] {
  const toolNames = new Map<string, string>();
  return messages.map((m): OllamaMessage => {
    if (m.role === 'assistant') {
      for (const c of m.tool_calls ?? []) toolNames.set(c.id, c.function.name);
      return {
        role: 'assistant',
        content: m.content ?? '',
        ...(m.reasoning_content ? { thinking: m.reasoning_content } : {}),
        ...(m.tool_calls?.length
          ? { tool_calls: m.tool_calls.map((c) => ({ function: { name: c.function.name, arguments: parseArgs(c.function.arguments) } })) }
          : {}),
      };
    }
    if (m.role === 'tool') {
      const name = toolNames.get(m.tool_call_id);
      return { role: 'tool', content: m.content, ...(name ? { tool_name: name } : {}) };
    }
    if (typeof m.content === 'string' || m.content === null) return { role: m.role, content: m.content ?? '' };
    // Text parts joined; images as raw base64, the only form Ollama takes.
    const text = m.content.filter((p) => p.type === 'text').map((p) => (p as { text: string }).text).join('\n');
    const images = m.content
      .filter((p) => p.type === 'image_url')
      .map((p) => (p as { image_url: { url: string } }).image_url.url)
      .filter((u) => u.startsWith('data:'))
      .map((u) => u.slice(u.indexOf(',') + 1));
    return { role: m.role, content: text, ...(images.length ? { images } : {}) };
  });
}

interface OllamaChatReply {
  model?: string;
  message?: { content?: string; thinking?: string; tool_calls?: Array<{ id?: string; function?: { name?: string; arguments?: unknown } }> };
  done?: boolean;
  done_reason?: string;
  prompt_eval_count?: number;
  eval_count?: number;
  error?: string;
}

const argsText = (a: unknown) => (typeof a === 'string' ? a : JSON.stringify(a ?? {}));

export class OllamaProvider extends GenericProvider {
  /** The window each model is running with, so it only ever grows (each change is a reload). */
  private readonly windows = new Map<string, number>();
  private readonly ollamaModels: ModelDefinition[];

  constructor(config: GenericProviderConfig) {
    super(config);
    this.ollamaModels = config.models ?? [];
  }

  private chatUrl(): string {
    return `${serverRoot(this.baseUrl)}/api/chat`;
  }

  /** The window this request needs; also what Ava's context limit for the model means in practice. */
  windowFor(request: ChatCompletionRequest, model?: ModelDefinition): number {
    const max = model?.contextWindow ?? 32_000;
    const answer = request.max_tokens ?? model?.maxOutputTokens ?? 4_096;
    const needed = estimateRequestTokens(request.messages, request.tools) + answer + 512;
    const window = chooseOllamaWindow(needed, max, this.windows.get(request.model) ?? 0);
    this.windows.set(request.model, window);
    return window;
  }

  private body(request: ChatCompletionRequest, stream: boolean): Record<string, unknown> {
    const model = this.ollamaModels.find((m) => m.id === request.model);
    const r = request.profile ? applyModelProfile(request, model) : request;
    const options: Record<string, unknown> = { num_ctx: this.windowFor(r, model) };
    if (r.max_tokens) options.num_predict = r.max_tokens;
    if (typeof r.temperature === 'number') options.temperature = r.temperature;
    if (typeof r.top_p === 'number') options.top_p = r.top_p;
    if (r.stop) options.stop = Array.isArray(r.stop) ? r.stop : [r.stop];
    const body: Record<string, unknown> = { model: r.model, messages: toOllamaMessages(r.messages), stream, options };
    if (r.tools?.length && r.tool_choice !== 'none') body.tools = r.tools;
    // Only a model that thinks may be told about thinking: Ollama refuses
    // `think` on one that does not.
    if (model?.supportsThinking) body.think = r.enable_thinking !== false;
    return body;
  }

  private headers(request: ChatCompletionRequest): Record<string, string> {
    return { ...this.getAuthHeaders(), ...(request.turnId ? { 'X-Ava-Turn-Id': request.turnId } : {}) };
  }

  override async createCompletion(request: ChatCompletionRequest, signal?: AbortSignal): Promise<CompletionResponse> {
    const body = this.body(request, false);
    const res = await this.fetchWithRetry(this.chatUrl(), { method: 'POST', headers: this.headers(request), body: JSON.stringify(body), signal });
    const raw = (await untilAborted(res.json(), signal)) as OllamaChatReply;
    if (raw.error) throw new ProviderError(`Ollama: ${raw.error}`, this.name);
    const calls: ToolCall[] = (raw.message?.tool_calls ?? []).map((c, i) => ({
      id: c.id || `call_${Date.now().toString(36)}_${i}`,
      type: 'function',
      function: { name: c.function?.name ?? '', arguments: argsText(c.function?.arguments) },
    }));
    const usage = { prompt_tokens: raw.prompt_eval_count ?? 0, completion_tokens: raw.eval_count ?? 0, total_tokens: (raw.prompt_eval_count ?? 0) + (raw.eval_count ?? 0) };
    this.recordSpend(request.model, usage);
    return {
      id: `ollama-${Date.now().toString(36)}`,
      object: 'chat.completion',
      created: Math.floor(Date.now() / 1000),
      model: raw.model ?? request.model,
      choices: [{
        index: 0,
        message: {
          role: 'assistant',
          content: raw.message?.content ?? '',
          ...(raw.message?.thinking ? { reasoning_content: raw.message.thinking } : {}),
          ...(calls.length ? { tool_calls: calls } : {}),
        },
        finish_reason: calls.length ? 'tool_calls' : raw.done_reason === 'length' ? 'length' : 'stop',
      }],
      usage,
    };
  }

  override async *createStreamingCompletion(request: ChatCompletionRequest, signal?: AbortSignal): AsyncGenerator<StreamChunk, void, unknown> {
    const body = this.body(request, true);
    const res = await this.fetchWithRetry(this.chatUrl(), { method: 'POST', headers: this.headers(request), body: JSON.stringify(body), signal });
    if (!res.body) throw new ProviderError('No response body for streaming', this.name);
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    const id = `ollama-${Date.now().toString(36)}`;
    const created = Math.floor(Date.now() / 1000);
    const chunk = (delta: StreamChunk['choices'][number]['delta'], finish: string | null = null, usage?: StreamChunk['usage']): StreamChunk => ({
      id, object: 'chat.completion.chunk', created, model: request.model,
      choices: [{ index: 0, delta, finish_reason: finish }],
      ...(usage ? { usage } : {}),
    });
    let buffer = '';
    let sawFirst = false;
    let toolIndex = 0;
    let usage: StreamChunk['usage'];
    const handle = function* (line: string): Generator<StreamChunk> {
      if (!line.trim()) return;
      let r: OllamaChatReply;
      try { r = JSON.parse(line); } catch { return; }
      if (r.error) throw new ProviderError(`Ollama: ${r.error}`, 'generic');
      const m = r.message ?? {};
      if (m.thinking) yield chunk({ reasoning_content: m.thinking });
      if (m.content) yield chunk({ content: m.content });
      for (const c of m.tool_calls ?? []) {
        yield chunk({ tool_calls: [{ index: toolIndex, id: c.id || `call_${id}_${toolIndex}`, type: 'function', function: { name: c.function?.name ?? '', arguments: argsText(c.function?.arguments) } }] });
        toolIndex++;
      }
      if (r.done) {
        usage = { prompt_tokens: r.prompt_eval_count ?? 0, completion_tokens: r.eval_count ?? 0, total_tokens: (r.prompt_eval_count ?? 0) + (r.eval_count ?? 0) };
        yield chunk({}, toolIndex ? 'tool_calls' : r.done_reason === 'length' ? 'length' : 'stop', usage);
      }
    };
    try {
      while (true) {
        if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
        // Silence budgets: loading a model and reading a long prompt can take
        // minutes on a CPU; after that, a gap this long means it has stalled.
        const budget = sawFirst ? 180_000 : 600_000;
        let timer: ReturnType<typeof setTimeout> | undefined;
        const { done, value } = await untilAborted(Promise.race([
          reader.read().finally(() => clearTimeout(timer)),
          new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new ProviderError(`Ollama sent nothing for ${budget / 1000}s`, this.name)), budget); }),
        ]), signal);
        sawFirst = true;
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() ?? '';
        for (const line of lines) yield* handle(line);
      }
      if (buffer.trim()) yield* handle(buffer);
    } finally {
      this.recordSpend(request.model, usage);
      reader.cancel().catch(() => { /* closed */ });
      reader.releaseLock();
    }
  }
}
