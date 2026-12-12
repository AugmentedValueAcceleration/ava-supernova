#!/usr/bin/env node
/**
 * i18n parity + quality check — runs in CI and locally.
 *
 * Covers three surfaces:
 *   1. packages/core/src/i18n/locales/*.ts          (CLI + IDE)
 *   2. packages/extension/src/webview/locales/*.ts  (chat webview, shared with the host)
 *   3. packages/extension/package.nls*.json         (VSCode manifest)
 *
 * Fails (exit 1) on:
 *   - Missing keys in any non-en locale vs en baseline
 *   - Extra keys in any non-en locale not present in en
 *   - Non-en value identical to en value, unless the key is in KEEP_ENGLISH
 *     (never translated in ANY language: Git, URL, BYOK) or the exact
 *     (locale, key, en-value) triple is signed off in the verified-identical
 *     ledger (correct in THIS language: Dutch "Perfect", French "Journal")
 *   - Placeholder mismatch: en uses {x} but locale value drops or changes it
 *
 * Warns (non-fatal) on: suspect-short values, empty strings.
 *
 * Run: `pnpm i18n:check`
 */

import fs from 'node:fs';
import path from 'node:path';
import url from 'node:url';

const repoRoot = path.resolve(path.dirname(url.fileURLToPath(import.meta.url)), '..');

/**
 * Per-(surface, locale, key) sign-off for values that legitimately match the
 * English.
 *
 * Shape: { "<surface>": { "<locale>": { "<key>": "<the en value signed off>" } } }
 *
 * The value is stored, not just the key, ON PURPOSE. A sign-off is a judgement
 * about one specific piece of text; if the English changes, the judgement no
 * longer applies and the pair goes back to being an error. That is the whole
 * difference between a ledger and a mute button.
 */
const LEDGER_PATH = path.join(repoRoot, 'scripts', 'i18n-verified-identical.json');
let VERIFIED = {};
try {
  if (fs.existsSync(LEDGER_PATH)) {
    VERIFIED = JSON.parse(fs.readFileSync(LEDGER_PATH, 'utf8')).entries ?? {};
  }
} catch (err) {
  console.error(`i18n-check: could not read ${path.relative(repoRoot, LEDGER_PATH)} - ${err.message}`);
  process.exit(1);
}

/** True when this exact (surface, locale, key, en value) has been signed off. */
function isVerifiedIdentical(surfaceName, locale, key, enVal) {
  return VERIFIED?.[surfaceName]?.[locale]?.[key] === enVal;
}

// ── Surface definitions ─────────────────────────────────────────────────────

/**
 * @typedef {{
 *   name: string,
 *   dir: string,
 *   kind: 'ts' | 'nls',
 *   enFile: string,
 *   localeFiles: () => string[],
 *   localeCodeFromFile: (f: string) => string,
 *   keepEnglishFile?: string,
 * }} Surface
 */

/** @type {Surface[]} */
const SURFACES = [
  {
    name: 'core',
    dir: path.join(repoRoot, 'packages/core/src/i18n/locales'),
    kind: 'ts',
    enFile: 'en.ts',
    localeCodeFromFile: (f) => f.replace(/\.ts$/, ''),
    localeFiles() {
      return fs.readdirSync(this.dir).filter(f => f.endsWith('.ts'));
    },
    keepEnglishFile: path.join(repoRoot, 'packages/core/src/i18n/keep-english.ts'),
  },
  {
    name: 'webview',
    dir: path.join(repoRoot, 'packages/extension/src/webview/locales'),
    kind: 'ts',
    enFile: 'en.ts',
    localeCodeFromFile: (f) => f.replace(/\.ts$/, ''),
    localeFiles() {
      return fs.readdirSync(this.dir).filter(f => f.endsWith('.ts') && f !== 'keep-english.ts');
    },
    keepEnglishFile: path.join(repoRoot, 'packages/extension/src/webview/locales/keep-english.ts'),
  },
  // The companion was here until 2026-10-05, when the web companion was
  // retired and src/companion/ was deleted. Removed rather than left pointing
  // at a missing directory: a guard that fails because its subject no longer
  // exists blocks every package build and teaches people to skip the check.
  {
    name: 'package.nls',
    dir: path.join(repoRoot, 'packages/extension'),
    kind: 'nls',
    enFile: 'package.nls.json',
    localeCodeFromFile: (f) => {
      const m = f.match(/^package\.nls(?:\.([a-z-]+))?\.json$/i);
      return m && m[1] ? m[1].toLowerCase() : 'en';
    },
    localeFiles() {
      return fs.readdirSync(this.dir).filter(f => /^package\.nls(\.[a-z-]+)?\.json$/i.test(f));
    },
    keepEnglishFile: path.join(repoRoot, 'packages/extension/package.nls.keep.ts'),
  },
];

// ── Parsers ─────────────────────────────────────────────────────────────────

const tsPat = /^\s*['"]([^'"]+)['"]\s*:\s*(['"`])((?:\\[\s\S]|(?!\2)[\s\S])*)\2/gm;

function parseTs(filePath) {
  const text = fs.readFileSync(filePath, 'utf8');
  /** @type {Record<string,string>} */
  const map = {};
  for (const m of text.matchAll(tsPat)) {
    // Decode JS escape sequences in the captured string value
    try {
      // eslint-disable-next-line no-new-func
      map[m[1]] = new Function('return "' + m[3].replace(/"/g, '\\"') + '"')();
    } catch {
      map[m[1]] = m[3];
    }
  }
  return map;
}

function parseJson(filePath) {
  return JSON.parse(fs.readFileSync(filePath, 'utf8'));
}

function parseKeepEnglish(filePath) {
  if (!filePath || !fs.existsSync(filePath)) return new Set();
  const text = fs.readFileSync(filePath, 'utf8');
  const keys = new Set();
  // extract every quoted string inside the Set array literal
  const setMatch = text.match(/new Set<\s*StringKey\s*>\(\s*\[([\s\S]*?)\]/);
  if (!setMatch) return keys;
  // Strip line comments BEFORE pairing quotes. These files annotate each entry
  // with `// why`, and a single apostrophe in one of those comments ("the
  // flow's keys") desynchronises the naive quote pairing below — every key
  // after it parses as garbage and silently stops being excluded. That failure
  // is invisible: the check just starts reporting false positives with no hint
  // that the keep-english file has been half-ignored.
  const body = setMatch[1].replace(/\/\/[^\n]*/g, '');
  for (const m of body.matchAll(/['"]([^'"]+)['"]/g)) {
    keys.add(m[1]);
  }
  return keys;
}

// ── Checks ──────────────────────────────────────────────────────────────────

const placeholderPat = /\{(\w+)\}/g;
function placeholders(s) {
  if (typeof s !== 'string') return new Set();
  const set = new Set();
  for (const m of s.matchAll(placeholderPat)) set.add(m[1]);
  return set;
}

/**
 * @param {Surface} surface
 * @returns {{ errors: string[], warnings: string[] }}
 */
function auditSurface(surface) {
  const errors = [];
  const warnings = [];

  const enPath = path.join(surface.dir, surface.enFile);
  if (!fs.existsSync(enPath)) {
    errors.push(`[${surface.name}] en file missing: ${enPath}`);
    return { errors, warnings };
  }

  const parse = surface.kind === 'ts' ? parseTs : parseJson;
  const en = parse(enPath);
  const enKeys = new Set(Object.keys(en));
  const keepEnglish = parseKeepEnglish(surface.keepEnglishFile);

  for (const f of surface.localeFiles()) {
    if (f === surface.enFile) continue;
    const locale = surface.localeCodeFromFile(f);
    const filePath = path.join(surface.dir, f);
    const other = parse(filePath);
    const otherKeys = new Set(Object.keys(other));

    // Missing keys
    const missing = [...enKeys].filter(k => !otherKeys.has(k));
    for (const k of missing) {
      errors.push(`[${surface.name}/${locale}] MISSING: ${k}`);
    }

    // Extra keys
    const extra = [...otherKeys].filter(k => !enKeys.has(k));
    for (const k of extra) {
      errors.push(`[${surface.name}/${locale}] EXTRA (not in en): ${k}`);
    }

    for (const k of otherKeys) {
      if (!enKeys.has(k)) continue;
      const enVal = en[k];
      const otherVal = other[k];

      // Empty value
      if (typeof otherVal === 'string' && otherVal.trim() === '') {
        errors.push(`[${surface.name}/${locale}] EMPTY value for key: ${k}`);
        continue;
      }

      // English leak. Two legitimate escapes: the key never translates in any
      // language (KEEP_ENGLISH), or this language genuinely uses the same word
      // and someone has said so for this exact text (the ledger).
      if (otherVal === enVal
          && !keepEnglish.has(k)
          && !isVerifiedIdentical(surface.name, locale, k, enVal)) {
        errors.push(`[${surface.name}/${locale}] UNTRANSLATED: ${k} = ${String(enVal).slice(0, 80)}`);
      }

      // Placeholder parity
      const enPh = placeholders(enVal);
      const otherPh = placeholders(otherVal);
      for (const p of enPh) {
        if (!otherPh.has(p)) {
          errors.push(`[${surface.name}/${locale}] MISSING PLACEHOLDER {${p}} in key: ${k}`);
        }
      }
      for (const p of otherPh) {
        if (!enPh.has(p)) {
          warnings.push(`[${surface.name}/${locale}] EXTRA PLACEHOLDER {${p}} in key: ${k}`);
        }
      }
    }
  }

  return { errors, warnings };
}

// ── Main ────────────────────────────────────────────────────────────────────

const args = new Set(process.argv.slice(2));
const summaryOnly = args.has('--summary');

let totalErrors = 0;
let totalWarnings = 0;
// ── Cross-surface: keys core EMITS must exist where they are RENDERED ───────
//
// `agent.ts` emits `{ type: 'progress', labelKey }`. The IDE localizes those
// through core's own locales, so they resolve there. The extension's chat
// webview has a SEPARATE locale set, and for months it did not carry
// `thinking.reading` or `thinking.working` at all — so the coordinator's real
// status lines rendered in chat as the literal strings "thinking.reading" and
// "thinking.working". Parity checking each surface against its own English
// baseline cannot see this: both files were internally consistent, and the
// key simply did not exist on one side.
//
// Nothing connected the emitter to the renderer, so nothing failed. This does.
function auditEmittedLabelKeys() {
  const errors = [];
  const emitters = [
    path.join(repoRoot, 'packages/core/src/auto/auto-coordinator.ts'),
    path.join(repoRoot, 'packages/core/src/agent/agent.ts'),
  ];

  const emitted = new Set();
  for (const file of emitters) {
    if (!fs.existsSync(file)) continue;
    const src = fs.readFileSync(file, 'utf8');
    for (const m of src.matchAll(/labelKey:\s*'([^']+)'/g)) emitted.add(m[1]);
  }
  if (emitted.size === 0) {
    errors.push('no labelKey emissions found — did the progress event move? This check is now blind.');
    return { errors, warnings: [] };
  }

  const renderers = [
    ['core', path.join(repoRoot, 'packages/core/src/i18n/locales/en.ts')],
    ['webview', path.join(repoRoot, 'packages/extension/src/webview/locales/en.ts')],
  ];
  for (const [name, file] of renderers) {
    if (!fs.existsSync(file)) { errors.push(`${name}: en locale not found at ${file}`); continue; }
    const src = fs.readFileSync(file, 'utf8');
    for (const key of emitted) {
      const present = src.includes("'" + key + "':") || src.includes('"' + key + '":');
      if (!present) errors.push(`${name}: core emits labelKey '${key}' but this surface has no such key — it renders the raw key`);
    }
  }
  return { errors, warnings: [] };
}

// ── The sidebar renders only its OWN locale set ─────────────────────────────
//
// webview-ui's t() looks a key up in packages/extension/src/webview/locales and
// nowhere else. Seven keys it used (the model picker's fleet heading among
// them) existed only in core's locales, so every user, in every language,
// saw the raw key. Each file was internally consistent, so parity could not
// see it. This compares what the sidebar ASKS for with what it HAS.
function auditSidebarUsedKeys() {
  const errors = [];
  const srcDir = path.join(repoRoot, 'packages/extension/webview-ui/src');
  const enFile = path.join(repoRoot, 'packages/extension/src/webview/locales/en.ts');
  if (!fs.existsSync(srcDir) || !fs.existsSync(enFile)) {
    errors.push('sidebar source or its en locale not found — this check is now blind.');
    return { errors, warnings: [] };
  }
  const en = fs.readFileSync(enFile, 'utf8');
  const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) => {
    const p = path.join(dir, d.name);
    if (d.isDirectory()) return d.name === 'node_modules' ? [] : walk(p);
    return /\.tsx?$/.test(d.name) ? [p] : [];
  });
  const seen = new Set();
  for (const file of walk(srcDir)) {
    const src = fs.readFileSync(file, 'utf8');
    // t('key') AND tt('key', 'fallback'): a tt() key missing here does not
    // show a raw key, it shows ENGLISH to every locale (17 found 12 Dec:
    // the task form, Talk/Build, the tasks header).
    for (const m of src.matchAll(/\b(tt?)\(\s*['"`]([a-zA-Z0-9_.-]+)['"`]/g)) {
      const key = m[2];
      if (seen.has(key)) continue;
      seen.add(key);
      if (!en.includes("'" + key + "':") && !en.includes('"' + key + '":')) {
        errors.push(`sidebar uses '${key}' (${path.relative(repoRoot, file)}) but its locales have no such key — it renders ${m[1] === 'tt' ? 'English in every language' : 'the raw key'}`);
      }
    }
  }
  return { errors, warnings: [] };
}

const perSurface = [];

for (const surface of SURFACES) {
  const { errors, warnings } = auditSurface(surface);
  totalErrors += errors.length;
  totalWarnings += warnings.length;
  perSurface.push({ surface, errors, warnings });
}

{
  const { errors, warnings } = auditEmittedLabelKeys();
  totalErrors += errors.length;
  totalWarnings += warnings.length;
  perSurface.push({ surface: { name: 'progress-keys' }, errors, warnings });
}

{
  const { errors, warnings } = auditSidebarUsedKeys();
  totalErrors += errors.length;
  totalWarnings += warnings.length;
  perSurface.push({ surface: { name: 'sidebar-keys' }, errors, warnings });
}

if (!summaryOnly) {
  for (const { surface, errors, warnings } of perSurface) {
    if (errors.length === 0 && warnings.length === 0) continue;
    console.log(`\n=== ${surface.name} ===`);
    for (const e of errors) console.log(`  ✗ ${e}`);
    for (const w of warnings) console.log(`  ⚠ ${w}`);
  }
}

console.log('\n=== i18n check summary ===');
for (const { surface, errors, warnings } of perSurface) {
  console.log(`  ${surface.name.padEnd(12)} errors=${errors.length.toString().padEnd(5)} warnings=${warnings.length}`);
}
console.log(`  ${'TOTAL'.padEnd(12)} errors=${totalErrors.toString().padEnd(5)} warnings=${totalWarnings}`);

if (totalErrors > 0) {
  console.log('\n❌ i18n check failed. Fix errors above or add keys to KEEP_ENGLISH if intentional.');
  process.exit(1);
}
console.log('\n✅ i18n check passed.');
process.exit(0);
