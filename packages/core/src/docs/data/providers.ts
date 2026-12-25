// Canonical provider + model fact table.
// Pricing is USD per 1M tokens and may drift — verify against provider pages before quoting publicly.
// Update here when models are added, deprecated, or repriced.

export type ProviderKind = 'orchestration' | 'byok';
export type ModelCapability = 'tools' | 'vision' | 'thinking' | 'streaming';

export interface ModelFact {
  id: string;
  displayName: string;
  inputPricePerM: number;
  outputPricePerM: number;
  contextWindow: number;
  capabilities: ModelCapability[];
}

export interface ProviderFact {
  id: string;
  name: string;
  kind: ProviderKind;
  models: ModelFact[];
  notes?: string;
}

export const PROVIDERS: ProviderFact[] = [
  // ── Orchestration ensembles ──────────────────────────────────────────────
  // The 2 routing modes that appear in the model selector (✦ Maestro,
  // ✦ Supernova). Each one is an ensemble — the listed models are the
  // constituent specialists the conductor routes to.
  //
  // Aurora and Longxiang were removed on 2026-10-06 when both fleets went
  // dark. The gate lives in core/src/auto/routing-modes.ts; this file is
  // documentation and simply must not describe what the selector no longer
  // offers.
  {
    id: 'maestro',
    name: '✦ Maestro — Qwen only',
    kind: 'orchestration',
    notes: 'Every model in a Maestro turn is a Qwen model, on your Qwen key. Qwen 3.8 Flash coordinates and handles chat, image reading, image generation and long context; Qwen 3.7 Plus does coding (and the Builder), teaching and brainstorming; Qwen 4 Max leads planning and security. The persona teams run on the model their task is routed to. A fast Qwen 3.7 Flash gate decides whether a turn needs the team at all.',
    models: [
      { id: 'qwen3.8-flash', displayName: 'Qwen 3.8 Flash — coordinator, chat, vision, image generation, long context', inputPricePerM: 0.15, outputPricePerM: 0.47, contextWindow: 1_000_000, capabilities: ['tools', 'vision', 'thinking', 'streaming'] },
      { id: 'qwen3.7-plus', displayName: 'Qwen 3.7 Plus — coding + Builder, planning, security, teaching, brainstorming; fallback for every 3.8 Flash seat', inputPricePerM: 0.40, outputPricePerM: 1.60, contextWindow: 1_000_000, capabilities: ['tools', 'vision', 'thinking', 'streaming'] },
      { id: 'qwen3.7-flash', displayName: 'Qwen 3.7 Flash — intent gate', inputPricePerM: 0.10, outputPricePerM: 0.40, contextWindow: 1_000_000, capabilities: ['tools', 'vision', 'thinking', 'streaming'] },
    ],
  },
  {
    id: 'supernova',
    name: '✦ Supernova — DeepSeek + Qwen',
    kind: 'orchestration',
    notes: 'DeepSeek and Qwen only, on your keys. DeepSeek V4.1 Flash coordinates and does nearly everything — coding (and the Builder), planning, chat, long context, security, teaching and brainstorming. Qwen 3.8 Flash reads and generates images. DeepSeek collapsed V4 Pro into V4.1 Flash on 2026-09-10, so it is one model at one price throughout. The persona teams run on the model their task is routed to; a fast Qwen 3.7 Flash gate decides whether a turn needs the team.',
    models: [
      { id: 'deepseek-flash', displayName: 'DeepSeek V4.1 Flash — coordinator, coding + Builder, planning, chat, long context, security, teaching, brainstorming', inputPricePerM: 0.15, outputPricePerM: 0.60, contextWindow: 1_000_000, capabilities: ['tools', 'vision', 'thinking', 'streaming'] },
      { id: 'qwen3.8-flash', displayName: 'Qwen 3.8 Flash — image reading + image generation', inputPricePerM: 0.15, outputPricePerM: 0.47, contextWindow: 1_000_000, capabilities: ['tools', 'vision', 'thinking', 'streaming'] },
      { id: 'qwen3.7-plus', displayName: 'Qwen 3.7 Plus — fallback for coding, planning and the rest', inputPricePerM: 0.40, outputPricePerM: 1.60, contextWindow: 1_000_000, capabilities: ['tools', 'vision', 'thinking', 'streaming'] },
      { id: 'qwen3.7-flash', displayName: 'Qwen 3.7 Flash — intent gate', inputPricePerM: 0.10, outputPricePerM: 0.40, contextWindow: 1_000_000, capabilities: ['tools', 'vision', 'thinking', 'streaming'] },
    ],
  },
  {
    id: 'aurora',
    name: '✦ Aurora — Mistral only',
    kind: 'orchestration',
    notes: 'Every model in an Aurora turn is a Mistral model, on your Mistral key. Mistral Large 4 coordinates and does the deep work — coding (and the Builder), planning, security, teaching, image reading and long context. Mistral Small 4 handles chat, brainstorming and image-generation requests, and runs the gate that decides whether a turn needs the team. Each falls back to the other. Generating images, video and voiceovers uses your Qwen key.',
    models: [
      { id: 'mistral-large-4', displayName: 'Mistral Large 4 — coordinator, coding + Builder, planning, security, teaching, vision, long context', inputPricePerM: 0.70, outputPricePerM: 2.10, contextWindow: 1_048_576, capabilities: ['tools', 'vision', 'thinking', 'streaming'] },
      { id: 'mistral-small-4', displayName: 'Mistral Small 4 — chat, brainstorm, image generation, intent gate', inputPricePerM: 0.15, outputPricePerM: 0.60, contextWindow: 262_000, capabilities: ['tools', 'vision', 'thinking', 'streaming'] },
    ],
  },
  {
    id: 'minimax',
    name: 'MiniMax',
    kind: 'byok',
    notes: 'BYOK — bring your own MiniMax API key. It covers chat, and makes images, voiceovers and video in the Creative Studio. M4 is the flagship (1M context, reads images); M3.1 Flash is the fast, cheap everyday model (1M context). M4 replaced M3 in December 2026 — a saved M3 choice now runs on M4. M2.7 was retired by MiniMax in November 2026 — a saved M2.7 choice now runs on M3.1 Flash.',
    models: [
      { id: 'MiniMax-M4', displayName: 'MiniMax M4', inputPricePerM: 0.80, outputPricePerM: 3.10, contextWindow: 1_000_000, capabilities: ['tools', 'thinking', 'streaming', 'vision'] },
      { id: 'MiniMax-M3.1-Flash', displayName: 'MiniMax M3.1 Flash', inputPricePerM: 0.15, outputPricePerM: 0.60, contextWindow: 1_048_576, capabilities: ['tools', 'thinking', 'streaming'] },
    ],
  },
  {
    id: 'deepseek',
    name: 'DeepSeek',
    kind: 'byok',
    notes: 'One model: V4.1 Flash — open-weight MIT, 1M context, 384K max output, multimodal, dual thinking modes. DeepSeek still serves V4 Pro, but its own tests put V4.1 Flash ahead on performance, cost and speed, at about a quarter of the price — so a V4 Pro choice is sent to V4.1 Flash. So is every retired id we have shipped (V4 Flash, and the older V3.2 deepseek-chat / deepseek-reasoner), so an old saved setting keeps working. Prices are off-peak; peak (01:00-04:00 and 06:00-10:00 UTC, Mon-Fri) is exactly double.',
    models: [
      { id: 'deepseek-flash', displayName: 'DeepSeek V4.1 Flash', inputPricePerM: 0.15, outputPricePerM: 0.60, contextWindow: 1_000_000, capabilities: ['tools', 'vision', 'thinking', 'streaming'] },
    ],
  },
  // Every model here runs on your own key. The id stays 'qwen-byok' because
  // docs pages link to it.
  {
    id: 'qwen-byok',
    name: 'Qwen (Alibaba Cloud)',
    kind: 'byok',
    notes: 'Bring your own DashScope (international) key. Qwen 4 Max (16 November 2026) is the current flagship. It replaced 3.8 Max on 2026-11-19 — cheaper at $1.50/$4.50, with the same 1M context and 131K output (262K when thinking), and it takes images and video. In Maestro it leads planning and security and stands behind 3.7 Plus for the rest of the deep work; 3.8 Flash coordinates. Prices are Alibaba\'s published international rates; 3.7 Plus is tiered (input rises above 256K tokens) and the figure shown is the base tier. 3.8 Max, 3.5 Plus and 3.5 Flash were retired on 2026-11-19: a saved choice of one of them now runs on 4 Max, 3.7 Plus or 3.8 Flash.',
    models: [
      { id: 'qwen4-max', displayName: 'Qwen 4 Max — Alibaba\'s flagship, 1M context, video in', inputPricePerM: 1.50, outputPricePerM: 4.50, contextWindow: 1_000_000, capabilities: ['tools', 'vision', 'thinking', 'streaming'] },
      { id: 'qwen3.8-flash', displayName: 'Qwen 3.8 Flash — coordinates Maestro', inputPricePerM: 0.15, outputPricePerM: 0.47, contextWindow: 1_000_000, capabilities: ['tools', 'vision', 'thinking', 'streaming'] },
      { id: 'qwen3.7-plus', displayName: 'Qwen 3.7 Plus', inputPricePerM: 0.40, outputPricePerM: 1.60, contextWindow: 1_000_000, capabilities: ['tools', 'vision', 'thinking', 'streaming'] },
    ],
  },
  {
    id: 'kimi',
    name: 'Kimi (Moonshot AI)',
    kind: 'byok',
    notes: 'K3.1 Pro (23 October 2026) is Moonshot\'s flagship: a post-trained K3 with 1M context and native vision, better than K3 and cheaper. Highspeed is the same model about 2-3x faster, at double the price. K3 stays available. K2.7 Code and K2.6 retire at the end of December 2026; if you had one picked, it moves on to K3.1 Pro by itself.',
    models: [
      { id: 'kimi-k3.1-pro', displayName: 'Kimi K3.1 Pro', inputPricePerM: 2.00, outputPricePerM: 10.00, contextWindow: 1_000_000, capabilities: ['tools', 'vision', 'thinking', 'streaming'] },
      { id: 'kimi-k3.1-pro-highspeed', displayName: 'Kimi K3.1 Pro Highspeed', inputPricePerM: 4.00, outputPricePerM: 20.00, contextWindow: 1_000_000, capabilities: ['tools', 'vision', 'thinking', 'streaming'] },
      { id: 'kimi-k3', displayName: 'Kimi K3', inputPricePerM: 3.00, outputPricePerM: 15.00, contextWindow: 1_000_000, capabilities: ['tools', 'vision', 'thinking', 'streaming'] },
    ],
  },
  {
    id: 'mistral',
    name: 'Mistral AI',
    kind: 'byok',
    notes: 'Bring your own Mistral key and pick any of these directly. Mistral retires Medium 3.5 and Large 3 on 30 April 2027 — Large 4 replaces both.',
    models: [
      { id: 'mistral-large-4', displayName: 'Mistral Large 4 (flagship)', inputPricePerM: 0.70, outputPricePerM: 2.10, contextWindow: 1_048_576, capabilities: ['tools', 'vision', 'thinking', 'streaming'] },
      { id: 'mistral-small-4', displayName: 'Mistral Small 4', inputPricePerM: 0.15, outputPricePerM: 0.60, contextWindow: 262_000, capabilities: ['tools', 'vision', 'thinking', 'streaming'] },
      { id: 'mistral-5-flash', displayName: 'Mistral 5 Flash (preview) — agentic and coding work', inputPricePerM: 0.21, outputPricePerM: 0.60, contextWindow: 1_048_576, capabilities: ['tools', 'vision', 'thinking', 'streaming'] },
      { id: 'mistral-5-nano', displayName: 'Mistral 5 Nano (preview) — fast, high-volume work', inputPricePerM: 0.105, outputPricePerM: 0.30, contextWindow: 1_048_576, capabilities: ['tools', 'vision', 'thinking', 'streaming'] },
      // Codestral + Devstral 2 retired 2026-07-23 — superseded by Mistral Small 4.
    ],
  },
  {
    id: 'zhipu',
    name: 'Zhipu AI',
    kind: 'byok',
    notes: 'GLM-5.4 is Zhipu\'s flagship with a 1M-token context window, and the first GLM main-line model that reads images, video and files (verified against Zhipu\'s documentation and a live call, 2026-12-08). It replaced GLM-5.3 at the same price in December 2026 — a saved GLM-5.3 choice now runs on GLM-5.4. GLM-5.3 Flash also takes image and video input; "Flash" there is the price tier, not a smaller model.',
    models: [
      { id: 'glm-5.4', displayName: 'GLM-5.4', inputPricePerM: 1.40, outputPricePerM: 4.40, contextWindow: 1_000_000, capabilities: ['tools', 'vision', 'thinking', 'streaming'] },
      { id: 'glm-5.3-flash', displayName: 'GLM-5.3 Flash', inputPricePerM: 0.15, outputPricePerM: 0.50, contextWindow: 1_000_000, capabilities: ['tools', 'vision', 'thinking', 'streaming'] },
    ],
  },
  {
    id: 'xiaomi',
    name: 'Xiaomi',
    kind: 'byok',
    notes: 'MiMo V2.6 — open weights under MIT, full modality (text, image, video and audio in), 1M context, tuned for long-horizon agentic work. Pro is 1.02T parameters, Flash 309B. UltraSpeed is the SAME Pro model served up to 20x faster at ten times the price, so reach for it only when latency is the product. Released 2026-09-21; V2.5 retired the day after.',
    models: [
      { id: 'mimo-v2.6-pro',            displayName: 'MiMo V2.6-Pro',            inputPricePerM: 0.435, outputPricePerM: 0.87, contextWindow: 1_048_576, capabilities: ['tools', 'vision', 'thinking', 'streaming'] },
      { id: 'mimo-v2.6-flash',          displayName: 'MiMo V2.6-Flash',          inputPricePerM: 0.14,  outputPricePerM: 0.28, contextWindow: 1_048_576, capabilities: ['tools', 'vision', 'thinking', 'streaming'] },
      { id: 'mimo-v2.6-pro-ultraspeed', displayName: 'MiMo V2.6-Pro UltraSpeed', inputPricePerM: 4.35,  outputPricePerM: 8.70, contextWindow: 1_048_576, capabilities: ['tools', 'vision', 'thinking', 'streaming'] },
    ],
  },
  {
    id: 'tencent',
    name: 'Tencent Hunyuan',
    kind: 'byok',
    notes: 'Hunyuan Hy4 (4 November 2026) is Tencent\'s flagship — 1M context, vision and reasoning, built for agentic work. Hy4 Flash is the fast, very cheap one, with the same 1M context and vision. Both are at half price for a limited time (Flash until 30 November, Hy4 until 31 December 2026); the prices shown are the full ones. Hy3 has been replaced: if you had it picked, it moves on to Hy4 by itself. BYOK.',
    models: [
      { id: 'hy4', displayName: 'Hunyuan Hy4', inputPricePerM: 0.834, outputPricePerM: 2.501, contextWindow: 1_048_576, capabilities: ['tools', 'vision', 'thinking', 'streaming'] },
      { id: 'hy4-flash', displayName: 'Hunyuan Hy4 Flash', inputPricePerM: 0.07, outputPricePerM: 0.281, contextWindow: 1_048_576, capabilities: ['tools', 'vision', 'thinking', 'streaming'] },
    ],
  },
  {
    id: 'nvidia',
    name: 'NVIDIA',
    kind: 'byok',
    notes: 'Nemotron 3 Ultra — open-weight MoE (550B total / 55B active), hybrid Transformer-Mamba, frontier reasoning + agent orchestration, 1M context. NVIDIA Open Model License. BYOK only.',
    models: [
      { id: 'nvidia/nemotron-3-ultra-550b-a55b', displayName: 'Nemotron 3 Ultra', inputPricePerM: 0.50, outputPricePerM: 2.20, contextWindow: 1_000_000, capabilities: ['tools', 'thinking', 'streaming'] },
      { id: 'nvidia/nemotron-3.5-super-vl-120b-a12b', displayName: 'Nemotron 3.5 Super VL — 120B total / 12B active, reads images', inputPricePerM: 0.20, outputPricePerM: 0.50, contextWindow: 262_144, capabilities: ['tools', 'vision', 'thinking', 'streaming'] },
      { id: 'nvidia/nemotron-3.5-lightning-30b-a3b', displayName: 'Nemotron 3.5 Lightning — 30B total / 3B active, open weights under OpenMDW-1.1', inputPricePerM: 0.05, outputPricePerM: 0.20, contextWindow: 1_000_000, capabilities: ['tools', 'streaming'] },
    ],
  },
  {
    id: 'custom',
    name: 'Custom (Ollama / LM Studio / vLLM / BYOM)',
    kind: 'byok',
    notes: 'Point Ava at any server in the standard API format — local (Ollama, LM Studio, vLLM on your machine) or remote (private vLLM cluster, self-hosted finetune, OpenRouter, Together). In Settings → Custom Model, in the extension or IDE, Ava finds the servers running on your computer, keeps several at once, and has a Test button that shows the reply and its speed. She reads what each model can do (its context window, tools, images, thinking) and works within it. Pictures for these models are never sent to a cloud model to be described.',
    models: [
      { id: 'custom', displayName: 'Your model', inputPricePerM: 0, outputPricePerM: 0, contextWindow: 32_000, capabilities: ['tools', 'streaming'] },
    ],
  },
];

export const BYOK_PROVIDERS = PROVIDERS.filter(p => p.kind === 'byok');
