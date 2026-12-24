import { BaseProvider } from '../base-provider.js';
import type { ChatCompletionRequest } from '../types.js';
import type { ModelDefinition, CompletionResponse, StreamChunk } from '../../core/types.js';
import { MISTRAL_MODELS } from './models.js';

type Block = { type?: string; text?: unknown; thinking?: unknown };

/** The text inside a block list, at any depth (thinking blocks nest text blocks). */
function textOf(blocks: unknown): string {
  if (typeof blocks === 'string') return blocks;
  if (!Array.isArray(blocks)) return '';
  return blocks.map((b: Block) => (typeof b?.text === 'string' ? b.text : '')).join('');
}

/**
 * Turn a Mistral block-list `content` into a string `content` plus
 * `reasoning_content`, in place. A string `content` is left exactly as it is.
 */
function flattenBlocks(msg: Record<string, unknown>): void {
  if (!Array.isArray(msg.content)) return;
  let answer = '';
  let thinking = '';
  for (const b of msg.content as Block[]) {
    if (b?.type === 'thinking') thinking += textOf(b.thinking);
    else if (typeof b?.text === 'string') answer += b.text;
  }
  msg.content = answer;
  if (thinking) {
    msg.reasoning_content = (typeof msg.reasoning_content === 'string' ? msg.reasoning_content : '') + thinking;
  }
}

export class MistralProvider extends BaseProvider {
  readonly name = 'mistral';
  readonly displayName = 'Mistral AI';

  protected getDefaultBaseUrl(): string {
    return 'https://api.mistral.ai/v1';
  }

  listModels(): ModelDefinition[] {
    return MISTRAL_MODELS;
  }

  // Mistral's reasoning models (Large 4, Mistral 5 Flash/Nano) send `content`
  // as a LIST of blocks, not a string: `{type:'thinking', thinking:[{type:
  // 'text',text}]}` blocks first, then `{type:'text',text}` for the answer.
  // Callers that read `message.content` as a string (fresh eyes, memory
  // consolidation) saw no answer at all. Flattened here, once, for every
  // caller: the answer becomes `content`, the thinking becomes
  // `reasoning_content`, the field Ava already reads reasoning from.
  protected normalizeResponse(raw: unknown): CompletionResponse {
    const r = raw as { choices?: Array<{ message?: Record<string, unknown> }> };
    for (const c of r?.choices ?? []) {
      if (c.message) flattenBlocks(c.message);
    }
    return raw as CompletionResponse;
  }

  protected normalizeStreamChunk(raw: unknown): StreamChunk {
    const r = raw as { choices?: Array<{ delta?: Record<string, unknown> }> };
    for (const c of r?.choices ?? []) {
      if (c.delta) flattenBlocks(c.delta);
    }
    return raw as StreamChunk;
  }

  // The shared shaper (BaseProvider.transformRequest) handles the date-stamped
  // model-id translation (mistral-large-3 -> mistral-large-2512, etc.) from the
  // single source of truth. Mistral's extra quirks:
  //  - tool_choice "any" instead of OpenAI's "required";
  //  - no `enable_thinking` field at all: sending it is a 422 ("Extra inputs
  //    are not permitted") on every Mistral model, measured 18 Dec 2026. It
  //    has `reasoning_effort`, and each model accepts different values.
  protected transformRequest(request: ChatCompletionRequest): Record<string, unknown> {
    const body = super.transformRequest(request);
    if (request.tool_choice === 'required') {
      body.tool_choice = 'any';
    }
    delete body.enable_thinking;
    if (request.enable_thinking === false) {
      const effort = LIGHTEST_EFFORT[request.model];
      if (effort) body.reasoning_effort = effort;
      // These still think, and Mistral counts it inside max_tokens. A caller's
      // limit is for the reply, so the thinking gets room of its own.
      if (effort === 'low' && typeof body.max_tokens === 'number') body.max_tokens += THINKING_ROOM;
    }
    // Mistral 5 always reasons, and while it does any temperature but 1.0 is
    // a 400 ("temperature is controlled by reasoning_effort"). The shared rule
    // keeps a thinking-off caller's temperature; here thinking is never off.
    if (ALWAYS_REASONING.has(request.model)) delete body.temperature;
    return body;
  }
}

/**
 * The lightest reasoning each model accepts, for a caller that asked for
 * thinking off (the gates, quick classifiers). Measured against the live API
 * on 18 Dec 2026: Small 4 and Medium 3.5 accept "none" (and reject "low");
 * Large 4 and Mistral 5 Flash/Nano reject "none" and go no lower than "low";
 * Large 3 does not take reasoning_effort at all, so it gets nothing.
 * Unlisted ids get nothing either: the model's default, never a 400.
 */
const LIGHTEST_EFFORT: Record<string, 'none' | 'low'> = {
  'mistral-small-4': 'none',
  'mistral-medium-3.5': 'none',
  'mistral-large-4': 'low',
  'mistral-5-flash': 'low',
  'mistral-5-nano': 'low',
};

/**
 * Measured 24 Dec 2026: at "low", Large 4 spent up to 800 tokens thinking
 * before a two-line hint, so a limit of 250 came back empty or cut off.
 */
const THINKING_ROOM = 3000;

/** Models whose reasoning cannot be switched off ("none" is rejected). */
const ALWAYS_REASONING = new Set(['mistral-5-flash', 'mistral-5-nano']);
