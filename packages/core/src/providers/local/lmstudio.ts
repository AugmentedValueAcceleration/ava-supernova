/* ── LM Studio: load the model with a window that fits (plan 2026-12-08-local-models, part 2) ──
 *
 * Measured live on 8 Dec 2026 (LM Studio, its REST API v1):
 *  - A request for a model that is not loaded makes LM Studio load it by
 *    itself at 8,192 — and Ava's first request (24,444 tokens) is then
 *    REFUSED: 400 "request (24444 tokens) exceeds the available context size
 *    (8192 tokens)". Not silent like Ollama, but Ava just fails.
 *  - POST /api/v1/models/load {model, context_length} on a model that is
 *    already loaded makes a SECOND copy ("qwen/qwen3-0.6b:2"), it does not
 *    resize the first. Loading took 45 s for a 0.6B model.
 *  - After unloading the small copy (POST /api/v1/models/unload
 *    {instance_id}), a request by the model's own key reached the 32,768 copy
 *    and all 24,444 tokens were read.
 *
 * So before each request Ava checks the loaded window (GET /api/v1/models,
 * one local call) and, when it is too small, swaps the copy for one that fits:
 * unload, then load at the next window step, never past the model's maximum
 * and never smaller than before. Each swap is a reload, so it happens once
 * per step, not per message.
 */

import type { CompletionResponse, ModelDefinition, StreamChunk } from '../../core/types.js';
import type { ChatCompletionRequest } from '../types.js';
import { logger } from '../../core/logger.js';
import { GenericProvider, type GenericProviderConfig } from '../generic/index.js';
import { serverRoot } from './index.js';
import { chooseOllamaWindow as chooseWindow, estimateRequestTokens } from './ollama.js';

interface LmsModel { key?: string; type?: string; max_context_length?: number; loaded_instances?: Array<{ id?: string; config?: { context_length?: number } }> }

export class LmStudioProvider extends GenericProvider {
  private readonly lmsModels: ModelDefinition[];
  /** The window each model was last loaded with by Ava; only ever grows. */
  private readonly windows = new Map<string, number>();
  /** One load at a time per model: two requests must not both swap it. */
  private readonly busy = new Map<string, Promise<void>>();

  constructor(config: GenericProviderConfig) {
    super(config);
    this.lmsModels = config.models ?? [];
  }

  private api(path: string): string {
    return `${serverRoot(this.baseUrl)}/api/v1${path}`;
  }

  private async post(path: string, body: unknown, timeoutMs: number): Promise<Response> {
    return fetch(this.api(path), { method: 'POST', headers: this.getAuthHeaders(), body: JSON.stringify(body), signal: AbortSignal.timeout(timeoutMs) });
  }

  /** Make sure the model is loaded with a window that holds this request. Never throws: if LM Studio cannot be asked, the request goes as it is. */
  async ensureWindow(request: ChatCompletionRequest): Promise<void> {
    const id = request.model;
    const prior = this.busy.get(id);
    if (prior) await prior.catch(() => {});
    const run = this.fit(request).catch((err) => logger.warn(`[lmstudio] could not size the window for ${id}: ${err?.message ?? err}`));
    this.busy.set(id, run);
    await run;
    if (this.busy.get(id) === run) this.busy.delete(id);
  }

  private async fit(request: ChatCompletionRequest): Promise<void> {
    const id = request.model;
    const def = this.lmsModels.find((m) => m.id === id);
    const res = await fetch(this.api('/models'), { headers: this.getAuthHeaders(), signal: AbortSignal.timeout(5000) });
    if (!res.ok) return;
    const all = ((await res.json()) as { models?: LmsModel[] }).models ?? [];
    const model = all.find((m) => m.key === id || m.loaded_instances?.some((i) => i.id === id));
    if (!model?.key) return;
    const max = model.max_context_length ?? def?.contextWindow ?? 32_768;
    const answer = request.max_tokens ?? def?.maxOutputTokens ?? 4_096;
    const needed = Math.min(estimateRequestTokens(request.messages, request.tools) + answer + 512, max);
    const instances = model.loaded_instances ?? [];
    const biggest = Math.max(0, ...instances.map((i) => i.config?.context_length ?? 0));
    if (biggest >= needed) return;

    const target = chooseWindow(needed, max, this.windows.get(id) ?? 0);
    logger.info(`[lmstudio] ${model.key}: loaded window ${biggest || 'none'} < needed ~${needed}; reloading at ${target}`);
    // A second load makes a second copy rather than resizing, so the small one goes first.
    for (const inst of instances) {
      if (inst.id) await this.post('/models/unload', { instance_id: inst.id }, 60_000).catch(() => null);
    }
    const loaded = await this.post('/models/load', { model: model.key, context_length: target }, 15 * 60_000);
    if (!loaded.ok) throw new Error(`load failed (HTTP ${loaded.status}) ${(await loaded.text()).slice(0, 200)}`);
    this.windows.set(id, target);
  }

  override async createCompletion(request: ChatCompletionRequest, signal?: AbortSignal): Promise<CompletionResponse> {
    await this.ensureWindow(request);
    return super.createCompletion(request, signal);
  }

  override async *createStreamingCompletion(request: ChatCompletionRequest, signal?: AbortSignal): AsyncGenerator<StreamChunk, void, unknown> {
    await this.ensureWindow(request);
    yield* super.createStreamingCompletion(request, signal);
  }
}
