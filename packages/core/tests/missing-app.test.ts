/** GIMP or Blender not on the computer: said first, not after an agreed brief (his ask, 25 Dec 2026). */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { missingAppLine } from '../src/creative/room-app-line.js';
import { missingAppSteps, ROOM_APPS } from '../src/creative/index.js';
import { GIMP_DOWNLOAD_URL } from '../src/tools/gimp/find-gimp.js';
import { BLENDER_DOWNLOAD_URL } from '../src/tools/blender/find-blender.js';
import { enStrings as en } from '../src/i18n/locales/en.js';

const none = async () => null, there = async () => ({ path: 'x' });

describe('a room whose app is missing', () => {
  it('Ava is told before anything else, and to offer help', async () => {
    const gimp = await missingAppLine('gimp', { gimp: none });
    expect(gimp).toContain('GIMP IS NOT ON THIS COMPUTER');
    expect(gimp).toContain('gimp.org');
    expect(gimp).toContain("Don't research, propose a brief or paint anything");
    expect(await missingAppLine('model', { blender: none })).toContain('BLENDER IS NOT ON THIS COMPUTER');
  });
  it('says nothing when it is there, in other rooms, or when it could not look', async () => {
    expect(await missingAppLine('gimp', { gimp: there })).toBe('');
    expect(await missingAppLine('model', { blender: there, gimp: none })).toBe('');
    expect(await missingAppLine('image', { gimp: none, blender: none })).toBe('');
    expect(await missingAppLine(undefined)).toBe('');
    expect(await missingAppLine('gimp', { gimp: async () => { throw new Error('no'); } })).toBe('');
  });
  it('gives the steps for their system', () => {
    const text = (app: 'gimp' | 'blender', ua: string) => missingAppSteps(app, ua).map(([, t]) => t).join(' ');
    expect(text('gimp', 'Mozilla/5.0 (Windows NT 10.0)')).toContain('Windows installer');
    expect(text('blender', 'Mozilla/5.0 (Macintosh; Intel Mac OS X)')).toContain('into Applications');
    expect(text('gimp', 'X11; Linux x86_64')).toContain('Flatpak and Snap versions are sealed off');
    expect(text('blender', 'X11; Linux x86_64')).toContain('or as a Snap');
  });
  it('uses the official links, and every line can be translated', () => {
    expect(ROOM_APPS.gimp.url).toBe(GIMP_DOWNLOAD_URL);
    expect(ROOM_APPS.blender.url.replace(/\/$/, '')).toBe(BLENDER_DOWNLOAD_URL.replace(/\/?\.?$/, ''));
    const words = en as unknown as Record<string, string>;
    for (const app of ['gimp', 'blender'] as const) for (const ua of ['Windows', 'Macintosh', 'Linux']) {
      for (const [key, text] of missingAppSteps(app, ua)) expect(words[key], key).toBe(text);
    }
  });
  it('both apps show it and both hosts tell her', () => {
    const read = (p: string) => readFileSync(new URL(`../../${p}`, import.meta.url), 'utf-8');
    for (const p of ['extension/dashboard-ui/src/components/ModelRoom.tsx', 'ide/src/components/ModelRoom.tsx']) expect(read(p)).toContain('<MissingApp tool={tool} busy={busy} />');
    expect(read('extension/src/webview/AvaViewProvider.ts')).toContain('await missingAppLine(this.activeDesignRoom)');
    expect(read('ide/sidecar/index.mjs')).toContain('core.missingAppLine(data.designRoom)');
  });
});
