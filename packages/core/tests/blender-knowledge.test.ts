/**
 * The Blender knowledge packs (plan 2026-12-20-blender-knowledge): every claim
 * a pack makes that can be tried is tried here, in a real Blender, and every
 * manual page a pack names is in the manual that ships with Ava.
 */
import { describe, it, expect } from 'vitest';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { execFile } from 'node:child_process';
import { KNOWLEDGE_PACKS } from '../src/tools/blender/knowledge/index.js';
import { DesignBlenderKnowledgeTool, knowledgePackList, KNOWLEDGE_HINTS, knowledgeHints } from '../src/tools/blender-knowledge.js';
import { modelCheckLines } from '../src/tools/blender/looks.js';
import { readManualPage, manualPathFromUrl } from '../src/tools/blender-manual.js';
import { findBlender } from '../src/tools/blender/find-blender.js';

const blender = await findBlender();

const PRELUDE = String.raw`import bpy, math, json, sys
from mathutils import Vector, Matrix, Euler, Quaternion
_R = []
def check(name, ok, detail=''):
    _R.append([name, bool(ok), str(detail)])
def fresh():
    bpy.ops.wm.read_factory_settings(use_empty=True)
try:
`;

function runChecks(path: string): Promise<Array<[string, boolean, string]>> {
  return new Promise((ok, bad) => execFile(blender!.path, ['-b', '--factory-startup', '--python', path],
    { timeout: 240_000, maxBuffer: 20 * 1024 * 1024 }, (err, out) => {
      const line = String(out).split('\n').find((l) => l.startsWith('KNOWCHECK'));
      if (!line) return bad(err ?? new Error(String(out).slice(-3000)));
      ok(JSON.parse(line.slice('KNOWCHECK'.length)));
    }));
}

describe('the knowledge packs read well', () => {
  it('have unique ids, a title, a line for the prompt, sections and checks', () => {
    expect(new Set(KNOWLEDGE_PACKS.map((p) => p.id)).size).toBe(KNOWLEDGE_PACKS.length);
    for (const p of KNOWLEDGE_PACKS) {
      expect(p.title.length, p.id).toBeGreaterThanOrEqual(3);
      expect(p.about.length, p.id).toBeGreaterThan(10);
      expect((p.text.match(/^## /gm) ?? []).length, `${p.id} sections`).toBeGreaterThanOrEqual(4);
      expect(p.text, `${p.id} has no stray backslashes`).not.toMatch(/\\`/);
      expect((p.checks.match(/\bcheck\(/g) ?? []).length, `${p.id} checks`).toBeGreaterThanOrEqual(3);
    }
    expect(knowledgePackList()).toContain('bones (');
  });

  it('name only manual pages that ship with Ava', () => {
    for (const p of KNOWLEDGE_PACKS) {
      const urls = p.text.match(/https:\/\/docs\.blender\.org\/manual\/[^\s)]+/g) ?? [];
      expect(urls.length, `${p.id} names manual pages`).toBeGreaterThan(0);
      for (const u of urls) {
        const path = manualPathFromUrl(u);
        expect(path && readManualPage(path), `${p.id}: ${u}`).toBeTruthy();
      }
    }
  });

  it('reads a pack, one section, and lists them', async () => {
    const t = new DesignBlenderKnowledgeTool();
    const list = await t.execute({});
    expect(list.output).toContain('bones');
    const whole = await t.execute({ pack: 'bones' });
    expect(whole.success).toBe(true);
    const one = await t.execute({ pack: 'bones', section: 'apply pose' });
    expect(one.output).toContain('Apply Pose as Rest Pose');
    expect(one.output).not.toContain('## Names and sides');
    expect((await t.execute({ pack: 'nope' })).success).toBe(false);
  });
});

describe('a fault brings its pack with it', () => {
  it('every pointer lands on a real section', async () => {
    const t = new DesignBlenderKnowledgeTool();
    for (const [, pack, section] of KNOWLEDGE_HINTS) {
      const r = await t.execute({ pack, section });
      expect(r.success, `${pack} / ${section}: ${r.output.slice(0, 200)}`).toBe(true);
    }
  });

  it('real check lines name the right pack, once each', () => {
    const h = knowledgeHints([
      'The left knee bends backwards at frame 12: a knee only bends forward.',
      'The right knee bends backwards at frame 14: a knee only bends forward.',
      'A foot slides while it is on the ground: foot_l 4 cm.',
      'Faces pointing the wrong way, invisible or black in an engine: Lid. ava_clean() turns them round.',
      'Scale not applied, so bevels and physics read the wrong size: Box. ava_clean() applies it.',
    ])!;
    expect(h).toContain('section="A knee or elbow bends"');
    expect(h.match(/A knee or elbow bends/g)!.length).toBe(1);
    expect(h).toContain('"The feet slide"');
    expect(h).toContain('pack="modelling", section="Normals"');
    expect(h).toContain('pack="modelling", section="Scale"');
    expect(knowledgeHints(['It all looks fine.'])).toBeNull();
  });

  it('rides in the report Headless and Live both build', () => {
    const lines = modelCheckLines({ checks: ['A foot slides while it is on the ground: foot_r 3 cm.'] });
    expect(lines.join('\n')).toContain('design_blender_knowledge(pack="rig-faults", section="The feet slide")');
  });
});

describe.skipIf(!blender)('every claim a pack tries holds in Blender', () => {
  for (const p of KNOWLEDGE_PACKS) {
    it(p.id, async () => {
      const dir = await mkdtemp(join(tmpdir(), 'ava-know-'));
      try {
        const body = p.checks.split('\n').map((l) => `    ${l}`).join('\n');
        const script = `${PRELUDE}${body}\nexcept Exception as e:\n    import traceback; check('script ran to the end', False, traceback.format_exc()[-1500:])\nprint('KNOWCHECK' + json.dumps(_R))\n`;
        const f = join(dir, 'checks.py'); await writeFile(f, script, 'utf-8');
        const results = await runChecks(f);
        const failed = results.filter(([, ok]) => !ok).map(([n, , d]) => `${n}: ${d}`);
        expect(failed, p.id).toEqual([]);
        expect(results.length).toBeGreaterThanOrEqual(3);
      } finally { await rm(dir, { recursive: true, force: true }); }
    }, 300_000);
  }
});
