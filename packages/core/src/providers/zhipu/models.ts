import type { ModelDefinition } from '../../core/types.js';

export const ZHIPU_MODELS: ModelDefinition[] = [
  {
    // GLM-5.4 (z.ai; API opened ~2 Dec 2026) - replaces GLM-5.3 at the same
    // price (his call, 8 Dec 2026; z.ai pricing page read the same day:
    // $1.4 in / $0.26 cached / $4.4 out).
    //
    // READS IMAGES - the first GLM main-line model that does. Set from the
    // vendor AND a live call, per the GLM naming trap: docs.z.ai/guides/llm/
    // glm-5.4 lists input "Video / Image / Text / File", and the chat API
    // reference says multimodal content is "Only supported by the GLM-5.4 and
    // GLM-5.3-Flash series". Live 8 Dec: text, a tool call, and a 256x256 PNG
    // all answered (an 8x8 PNG is refused with 1210 - a size floor, not a
    // missing capability). Max output 131,072 (API reference); temperature
    // 0-1, default 1; thinking enable-only. No official source states open
    // weights or a licence, so we do not claim either.
    id: 'glm-5.4',
    name: 'GLM-5.4',
    provider: 'zhipu',
    contextWindow: 1000000,
    maxOutputTokens: 131072,
    supportsToolCalls: true,
    supportsStreaming: true,
    temperature: { min: 0, max: 1 },
    supportsThinking: true,
    supportsVision: true,
    desktopCapable: true,
    pricing: { inputPerMillion: 1.40, outputPerMillion: 4.40 },
  },
  {
    // GLM-5.3-Flash (z.ai, August 2026) - 320B-A18B MoE, open weights, and
    // the first GLM in our catalogue that genuinely reads images: z.ai lists
    // its input modalities as "Video / Image / Text / File", output text.
    // Checked at docs.z.ai on 2026-09-01, not inferred from the family.
    //
    // "Flash" here is a price tier, not a size tier. It is a reasoning model
    // and it keeps its thinking on - see ZHIPU_REASONING_FLASH in
    // request-shaping/params.ts for why the substring rule does not catch it.
    //
    // Priced at list. There is a launch promotion running to 2026-09-09 at
    // $0.075/M input; putting a promotional rate in the catalogue would leave
    // every receipt wrong the day it lapses.
    id: 'glm-5.3-flash',
    name: 'GLM-5.3 Flash',
    provider: 'zhipu',
    contextWindow: 1000000,
    maxOutputTokens: 128000,
    supportsToolCalls: true,
    supportsStreaming: true,
    temperature: { min: 0, max: 1 },
    supportsThinking: true,
    supportsVision: true,
    desktopCapable: true,
    pricing: { inputPerMillion: 0.15, outputPerMillion: 0.50 },
  },
  {
    // GLM-5.3 - replaced by GLM-5.4 (his call, 8 Dec 2026), same price.
    // Rolled forward, not removed: request-shaping/model-ids sends it as
    // glm-5.4, so a saved choice keeps working. Hidden from the picker;
    // described as what is actually called (5.4 reads images).
    id: 'glm-5.3',
    name: 'GLM-5.3 (now GLM-5.4)',
    provider: 'zhipu',
    contextWindow: 1000000,
    maxOutputTokens: 131072,
    supportsToolCalls: true,
    supportsStreaming: true,
    temperature: { min: 0, max: 1 },
    supportsThinking: true,
    supportsVision: true,
    desktopCapable: true,
    pricing: { inputPerMillion: 1.40, outputPerMillion: 4.40 },
    hiddenFromPicker: true, // replaced - routes to glm-5.4
  },
];
