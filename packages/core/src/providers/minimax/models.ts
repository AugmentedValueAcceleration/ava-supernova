import type { ModelDefinition } from '../../core/types.js';

// BYOK only — users supply their own MiniMax API key. The managed/platform
// catalog carries no MiniMax models; on our stack MiniMax is bring-your-own-key.
export const MINIMAX_MODELS: ModelDefinition[] = [
  // MiniMax M4 — flagship (launched 2026-12-03), replaces M3 (his call, 8 Dec
  // 2026, knowing it costs ~2.6x M3). Natively multimodal, 1M context. Facts from
  // platform.minimax.io (read 8 Dec 2026): $0.80 in / $3.10 out / $0.05 cache
  // read, no tiers; temperature fixed at 1; thinking always on (adaptive, depth
  // default max — left at the provider default, as for every model). Output
  // ceiling not published: measured 8 Dec — 262,144 accepted, 262,145 refused
  // ("does not support max tokens > 262144"). Live-tested 8 Dec: text, tool
  // call and image input all work.
  {
    id: 'MiniMax-M4',
    name: 'MiniMax M4',
    provider: 'minimax',
    contextWindow: 1000000,
    maxOutputTokens: 262144,
    supportsToolCalls: true,
    supportsStreaming: true,
    temperature: { fixed: 'MiniMax fixes temperature at 1; any value sent has no effect.' },
    supportsThinking: true,
    supportsVision: true,
    pricing: { inputPerMillion: 0.80, outputPerMillion: 3.10 },
  },
  // MiniMax M3.1 Flash (released 2026-10-19) — "ultra-efficient open-weight
  // model for everyday work", 1M context, tunable thinking depth. $0.15/$0.60,
  // no tiers (MiniMax pricing overview, read 2026-11-01). It is where MiniMax
  // itself routes M2.5/M2.7 traffic, so it takes their place here too.
  //
  // supportsVision FALSE on the same asymmetric rule as M2.7 below: the pages
  // call it "multimodal" without saying image input, and the release note says
  // nothing of it. maxOutputTokens is not published for it; M3's figure is used.
  {
    id: 'MiniMax-M3.1-Flash',
    name: 'MiniMax M3.1 Flash',
    provider: 'minimax',
    contextWindow: 1048576,
    maxOutputTokens: 128000,
    supportsToolCalls: true,
    supportsStreaming: true,
    temperature: { fixed: 'MiniMax fixes temperature at 1; any value sent has no effect.' },
    supportsThinking: true,
    supportsVision: false,
    pricing: { inputPerMillion: 0.15, outputPerMillion: 0.60 },
  },
  // MiniMax M3 — replaced by M4 (his call, 8 Dec 2026; MiniMax lists M3 as
  // Legacy). Rolled forward, not removed: request-shaping/model-ids sends it as
  // MiniMax-M4, so a saved choice keeps working. Hidden from the picker; priced
  // as what is actually called.
  {
    id: 'MiniMax-M3',
    name: 'MiniMax M3 (now M4)',
    provider: 'minimax',
    contextWindow: 1000000,
    maxOutputTokens: 262144,
    supportsToolCalls: true,
    supportsStreaming: true,
    temperature: { fixed: 'MiniMax fixes temperature at 1; any value sent has no effect.' },
    supportsThinking: true,
    supportsVision: true,
    pricing: { inputPerMillion: 0.80, outputPerMillion: 3.10 },
    hiddenFromPicker: true, // replaced — routes to MiniMax-M4
  },
  // MiniMax M2.7 and M2.7 Highspeed — RETIRED by MiniMax: closed to new users
  // 2026-10-19, shut down 2026-11-18. Rolled forward, not removed (the
  // qwen3.7-max precedent): request-shaping/model-ids sends both ids as
  // MiniMax-M3.1-Flash, so a saved choice keeps working, on a better model for
  // half the price. Hidden from the picker; priced as what is actually called.
  {
    id: 'MiniMax-M2.7',
    name: 'MiniMax M2.7 (now M3.1 Flash)',
    provider: 'minimax',
    contextWindow: 1048576,
    maxOutputTokens: 128000,
    supportsToolCalls: true,
    supportsStreaming: true,
    supportsThinking: true,
    supportsVision: false,
    pricing: { inputPerMillion: 0.15, outputPerMillion: 0.60 },
    hiddenFromPicker: true, // retired upstream — routes to MiniMax-M3.1-Flash
  },
  {
    id: 'MiniMax-M2.7-highspeed',
    name: 'MiniMax M2.7 Highspeed (now M3.1 Flash)',
    provider: 'minimax',
    contextWindow: 1048576,
    maxOutputTokens: 128000,
    supportsToolCalls: true,
    supportsStreaming: true,
    supportsThinking: true,
    supportsVision: false,
    pricing: { inputPerMillion: 0.15, outputPerMillion: 0.60 },
    hiddenFromPicker: true, // retired upstream — routes to MiniMax-M3.1-Flash
  },
];
