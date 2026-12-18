#!/usr/bin/env node
/**
 * Does Mistral still accept every model id Ava sends it?
 *
 * Reads the BUILT catalogue (run `pnpm build` first), translates each id the
 * way the provider does (resolveApiModel, so `mistral-small-4` is checked as
 * `mistral-small-2603`), and looks each one up in Mistral's live model list,
 * aliases included. Also reports a deprecation date when Mistral states one.
 *
 * Usage (the key is read from the environment, never printed):
 *   MISTRAL_API_KEY=... pnpm mistral:ids
 * Exits 1 when an id is missing, so it can gate a release.
 */
const { MISTRAL_MODELS } = await import('../dist/providers/mistral/models.js');
const { resolveApiModel } = await import('../dist/providers/request-shaping/model-ids.js');

const key = process.env.MISTRAL_API_KEY;
if (!key) {
  console.error('MISTRAL_API_KEY is not set.');
  process.exit(2);
}

const res = await fetch('https://api.mistral.ai/v1/models', { headers: { Authorization: `Bearer ${key}` } });
if (!res.ok) {
  console.error(`Mistral answered ${res.status}; nothing checked.`);
  process.exit(2);
}
const live = new Map();
for (const m of (await res.json()).data ?? []) {
  for (const id of [m.id, ...(m.aliases ?? [])]) live.set(id, m);
}

let missing = 0;
for (const m of MISTRAL_MODELS) {
  const sent = resolveApiModel(m.id);
  const found = live.get(sent);
  const as = sent === m.id ? '' : ` (sent as ${sent})`;
  if (!found) {
    missing++;
    console.log(`MISSING  ${m.id}${as}`);
  } else {
    const dep = found.deprecation ? `  deprecated ${found.deprecation}` : '';
    console.log(`ok       ${m.id}${as}${dep}`);
  }
}
console.log(missing ? `\n${missing} id(s) Mistral no longer accepts.` : '\nEvery id Ava sends is live.');
process.exit(missing ? 1 : 0);
