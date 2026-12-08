import * as readline from 'node:readline/promises';
import { stdin, stdout } from 'node:process';
import chalk from 'chalk';
import {
  t, testProviderKey, ProviderRegistry, findLocalServers, normaliseBaseUrl, probeLocalServer, saveLocalServerInfo, testLocalModel,
} from '@ava/core';
import type { ConfigManager } from '@ava/core';
import { THEME } from './cli/theme.js';
import { CHAT_PROVIDERS, BRAVE, registryName, type KeyProvider } from './providers-list.js';
import { saveProviderKey, addLocalServer } from './shared.js';

/**
 * First run, key-first — the same order as the extension's and the IDE's key
 * screens. Runs only when this machine has no way to chat at all: a key added
 * in the extension or the IDE is already in the shared keychain, so someone
 * with either app never sees this. Every key is tested before it is saved.
 */
export async function runSetupWizard(config: ConfigManager): Promise<void> {
  const rl = readline.createInterface({ input: stdin, output: stdout });
  const accent = chalk.hex(THEME.accent);
  const dim = chalk.dim;
  const ok = chalk.hex(THEME.success);
  const bad = chalk.hex(THEME.error);

  console.log('');
  console.log(accent.bold('  ' + t('setup.welcome')));
  console.log(dim('  Ava runs on your own AI provider key. It is tested, then kept in your'));
  console.log(dim('  system keychain on this machine — it never comes to us. The extension'));
  console.log(dim('  and the IDE use the same keychain, so you only add a key once.'));
  console.log('');

  CHAT_PROVIDERS.forEach((p, i) => {
    console.log(accent(`  ${i + 1}.`) + chalk.bold(` ${p.name}`) + dim(` — ${p.note}`));
  });
  const localIdx = CHAT_PROVIDERS.length + 1;
  console.log(accent(`  ${localIdx}.`) + chalk.bold(' A local model') + dim(' — Ollama, LM Studio, or any server with the standard API format'));
  console.log(dim(`  ${localIdx + 1}. Skip for now`));
  console.log('');

  const choice = parseInt(await rl.question(accent('  > ') + t('setup.choose')), 10);
  if (isNaN(choice) || choice < 1 || choice > localIdx + 1) {
    console.log(bad('  ' + t('setup.invalid_choice')));
    rl.close();
    return;
  }
  if (choice === localIdx + 1) {
    console.log(dim('\n  Skipped. Run /provider add <name> later.\n'));
    rl.close();
    return;
  }

  if (choice === localIdx) {
    await setUpLocalModel(rl, config);
    rl.close();
    return;
  }

  const selected = CHAT_PROVIDERS[choice - 1];
  const key = await askForWorkingKey(rl, selected);
  if (!key) { rl.close(); return; }

  const registry = new ProviderRegistry();
  registry.register(registryName(selected.id), { apiKey: key });
  const models = registry.get(registryName(selected.id))?.listModels() ?? [];
  if (models.length > 0) {
    await config.set('activeModel', `${registryName(selected.id)}:${models[0].id}`);
    console.log(ok('  ✓ ' + t('setup.complete', { model: models[0].name })));
  }

  // Better web search is one more optional key.
  console.log('');
  console.log(dim(`  ${BRAVE.name}: ${BRAVE.note}`));
  console.log(dim('  ' + t('setup.key_url', { url: BRAVE.url })));
  const brave = (await rl.question(accent('  > ') + 'Brave Search key (Enter to skip): ')).trim();
  if (brave) {
    const r = await testProviderKey('brave', brave);
    if (r.status === 'invalid') console.log(bad(`  ${r.message} Not saved — add it later with /provider add brave.`));
    else { saveProviderKey('brave', brave); console.log(ok('  ✓ Brave Search key saved.')); }
  }

  console.log(dim('  Use /model to see every model your keys unlock.'));
  console.log('');
  rl.close();
}

/** Ask for a key until the provider accepts it (or the user gives up). */
export async function askForWorkingKey(rl: readline.Interface, p: KeyProvider): Promise<string | undefined> {
  const accent = chalk.hex(THEME.accent);
  console.log('');
  console.log(chalk.dim(`  ${p.note}`));
  console.log(chalk.dim('  ' + t('setup.key_url', { url: p.url })));
  for (;;) {
    const key = (await rl.question(accent('  > ') + t('setup.enter_key', { provider: p.name }))).trim();
    if (!key) {
      console.log(chalk.hex(THEME.error)('  ' + t('setup.no_key')));
      return undefined;
    }
    process.stdout.write(chalk.dim('  Testing the key…'));
    const r = await testProviderKey(p.id, key);
    process.stdout.write('\r\x1b[K');
    if (r.status === 'invalid') {
      console.log(chalk.hex(THEME.error)(`  ${r.message}`));
      console.log(chalk.dim('  Paste it again, or press Enter to stop.'));
      continue;
    }
    // 'unverified' is saved: a provider we could not reach is not a key we know is wrong.
    if (r.status === 'unverified') console.log(chalk.dim(`  ${r.message}`));
    saveProviderKey(p.id, key);
    console.log(chalk.hex(THEME.success)(`  ✓ ${p.name} key works and is saved.`));
    return key;
  }
}

/**
 * A local model, the way Settings sets one up in the extension and the IDE:
 * look for servers running on this machine first, then show each model with
 * what it can do, then try the chosen one with a real message.
 */
async function setUpLocalModel(rl: readline.Interface, config: ConfigManager): Promise<void> {
  const accent = chalk.hex(THEME.accent);
  const dim = chalk.dim;
  const bad = chalk.hex(THEME.error);
  const ok = chalk.hex(THEME.success);

  console.log('');
  process.stdout.write(dim('  Looking for model servers on this computer…'));
  const found = await findLocalServers();
  process.stdout.write('\r\x1b[K');

  let baseUrl = '';
  if (found.length) {
    console.log(dim('  Running on this computer:'));
    found.forEach((f, i) => console.log(accent(`  ${i + 1}.`) + ` ${f.name}` + dim(` — ${f.baseUrl}, ${f.models.length} model${f.models.length === 1 ? '' : 's'}`)));
    console.log(dim(`  ${found.length + 1}. Another server, by its address`));
    const pick = parseInt((await rl.question(accent('  > ') + 'Choose: ')).trim(), 10);
    if (pick >= 1 && pick <= found.length) baseUrl = found[pick - 1].baseUrl;
    else if (pick !== found.length + 1) { console.log(bad('  Not one of the choices.')); return; }
  } else {
    console.log(dim('  No model server found on the usual ports. Start Ollama or LM Studio and run'));
    console.log(dim('  setup again, or give your server’s address (e.g. http://localhost:11434/v1).'));
  }
  let apiKey: string | undefined;
  if (!baseUrl) {
    const typed = (await rl.question(accent('  > ') + 'Server address: ')).trim();
    try {
      const u = new URL(typed);
      if (u.protocol !== 'http:' && u.protocol !== 'https:') throw new Error('protocol');
    } catch {
      console.log(bad('  That is not an address. It starts with http:// or https://'));
      return;
    }
    baseUrl = normaliseBaseUrl(typed);
    apiKey = (await rl.question(accent('  > ') + 'API key (Enter if your server needs none): ')).trim() || undefined;
  }

  // What the server serves and what each model can do, kept for every Ava app.
  let models: Array<{ id: string; tools?: boolean; vision?: boolean; thinking?: boolean; contextLength?: number }>;
  try {
    const info = await saveLocalServerInfo(await probeLocalServer(baseUrl, apiKey));
    models = info.models.filter((m) => m.chat !== false);
  } catch {
    console.log(bad(`  Could not reach ${baseUrl}.`));
    return;
  }
  if (!models.length) { console.log(bad('  That server has no chat models loaded.')); return; }

  console.log('');
  models.forEach((m, i) => {
    const can = [m.tools === false ? 'no tools: chat only' : m.tools ? 'uses tools' : '', m.vision ? 'sees images' : '', m.thinking ? 'thinks' : '',
      m.contextLength ? `${Math.round(m.contextLength / 1024)}K context` : ''].filter(Boolean).join(' · ');
    console.log(accent(`  ${i + 1}.`) + ` ${m.id}` + (can ? dim(` — ${can}`) : ''));
  });
  const answer = (await rl.question(accent('  > ') + 'Which to use (numbers, e.g. 1 or 1,3): ')).trim();
  const picked = [...new Set(answer.split(/[\s,]+/).map((n) => parseInt(n, 10)).filter((n) => n >= 1 && n <= models.length))].map((n) => models[n - 1].id);
  if (!picked.length) { console.log(bad('  No model chosen.')); return; }

  // The same list and keychain the extension and the IDE use.
  await addLocalServer({ baseUrl, models: picked }, apiKey);
  await config.set('activeModel', `generic:${picked[0]}`);

  process.stdout.write(dim(`  Trying ${picked[0]}…`));
  const test = await testLocalModel({ baseUrl, apiKey, modelId: picked[0] });
  process.stdout.write('\r\x1b[K');
  console.log('');
  if (test.ok) {
    console.log(ok(`  ✓ ${picked[0]} at ${baseUrl} is set up.`));
    const speed = test.tokensPerSecond ? ` · ${test.tokensPerSecond} tokens a second` : '';
    if (test.firstTokenSeconds !== undefined) console.log(dim(`  First word in ${test.firstTokenSeconds.toFixed(1)} s${speed}.`));
  } else {
    console.log(ok(`  ✓ ${picked[0]} at ${baseUrl} is saved.`));
    console.log(bad(`  It did not answer a test message: ${test.error ?? 'no reply'}`));
  }
  console.log('');
}
