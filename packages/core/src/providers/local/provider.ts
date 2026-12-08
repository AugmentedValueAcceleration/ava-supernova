/* The one way every Ava app builds its local provider (plan 2026-12-08-local-models).
 * Ollama and LM Studio get their own adapters, which size the window to each
 * request (part 2); every other server speaks the standard API format. */
import type { Provider } from '../types.js';
import { GenericProvider } from '../generic/index.js';
import { OllamaProvider } from './ollama.js';
import { LmStudioProvider } from './lmstudio.js';
import { localModelDefinitions, readLocalServerInfo } from './index.js';

export function createLocalProvider(opts: { baseUrl: string; apiKey?: string; modelIds: string[]; label?: string }): Provider {
  const config = {
    apiKey: opts.apiKey || 'local',
    baseUrl: opts.baseUrl,
    models: localModelDefinitions(opts.baseUrl, opts.modelIds, opts.label),
  };
  const kind = readLocalServerInfo(opts.baseUrl)?.kind;
  if (kind === 'ollama') return new OllamaProvider(config);
  if (kind === 'lmstudio') return new LmStudioProvider(config);
  return new GenericProvider(config);
}
