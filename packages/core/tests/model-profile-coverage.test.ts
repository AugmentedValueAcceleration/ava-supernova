/* ── Model profiles keep up with the catalogue (his ask, 8 Dec 2026) ─────────
 * When a model, provider or fleet is added or changed, the model-profile
 * editor must change with it. These tests fail the build until it does:
 *   - every model the pickers show says what temperature it takes
 *     (a range, or `fixed` with the reason), unless it is listed below as
 *     checked-and-unconfirmed;
 *   - every provider's fixed reason, and every fleet's note, has its
 *     translation key in all 20 locales, with the English matching the source.
 * What to update is in the comments of each failure message.
 * ────────────────────────────────────────────────────────────────────────── */

import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { profileFleetRows, profileModelRows } from '../src/providers/profile-rows.js';
import { enStrings } from '../src/i18n/locales/en.js';

/**
 * Models whose temperature support is deliberately unconfirmed (so it is never
 * sent). Each entry needs a reason. Remove it once the provider is checked.
 */
const UNCONFIRMED: Record<string, string> = {
  'tencent:hy4': 'Undocumented; the live test waits on a working Tencent key (8 Dec 2026 key returned 401).',
  'tencent:hy4-flash': 'Undocumented; the live test waits on a working Tencent key (8 Dec 2026 key returned 401).',
};

const LOCALES_DIR = join(__dirname, '..', 'src', 'i18n', 'locales');
const localeFiles = readdirSync(LOCALES_DIR).filter((f) => f.endsWith('.ts'));
const has = (file: string, key: string) => readFileSync(join(LOCALES_DIR, file), 'utf8').includes(`'${key}':`);
const en = enStrings as Record<string, string>;

describe('model profiles cover the catalogue', () => {
  const rows = profileModelRows();

  it('reads all 20 locale files', () => {
    expect(localeFiles).toHaveLength(20);
  });

  it('every picker model states its temperature support', () => {
    const missing = rows
      .filter((r) => r.temperature === null && !(r.key in UNCONFIRMED))
      .map((r) => r.key);
    // Fix: add `temperature: { min, max }` or `{ fixed: '<why>' }` to the model in
    // providers/<provider>/models.ts, from the provider's docs. If it truly can't be
    // confirmed yet, add it to UNCONFIRMED above with the reason.
    expect(missing, 'models with no temperature entry').toEqual([]);
  });

  it('the unconfirmed list holds no stale entries', () => {
    const stale = Object.keys(UNCONFIRMED).filter((k) => {
      const row = rows.find((r) => r.key === k);
      return !row || row.temperature !== null;
    });
    // Fix: the model was removed, hidden, or now has a temperature entry — drop it from UNCONFIRMED.
    expect(stale, 'stale UNCONFIRMED entries').toEqual([]);
  });

  it('each provider with a fixed temperature has one reason, translated everywhere', () => {
    const reasons = new Map<string, Set<string>>();
    for (const r of rows) {
      if (r.temperature && 'fixed' in r.temperature) {
        const set = reasons.get(r.provider) ?? new Set<string>();
        set.add(r.temperature.fixed);
        reasons.set(r.provider, set);
      }
    }
    for (const [provider, set] of reasons) {
      const key = `dash.profiles.fixed.${provider}`;
      // The editors translate the reason by provider, so one provider = one reason.
      expect([...set], `${provider}: models give different fixed reasons`).toHaveLength(1);
      // Fix: add `${key}` with the same English as models.ts to en.ts, and translate it in the other 19.
      expect(en[key], `${key} missing or differs from models.ts in en.ts`).toBe([...set][0]);
      const without = localeFiles.filter((f) => !has(f, key));
      expect(without, `${key} missing in`).toEqual([]);
    }
  });

  it('every visible fleet note is translated everywhere and matches profile-rows', () => {
    for (const f of profileFleetRows()) {
      const key = `dash.profiles.fleet_note.${f.key}`;
      // Fix: update FLEET in providers/profile-rows.ts and `${key}` in all 20 locale files together.
      expect(en[key], `${key} missing or differs from profile-rows.ts in en.ts`).toBe(f.note);
      const without = localeFiles.filter((file) => !has(file, key));
      expect(without, `${key} missing in`).toEqual([]);
    }
  });
});
