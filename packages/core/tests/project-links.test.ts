// Projects can be declared related, and recall can follow the link.
//
// Cross-project search already existed as `all_projects`, but it was all or
// nothing: this project, or every project ever opened, every hit weighted the
// same. There was no way to say core and web are related, so a match from an
// unrelated side project ranked level with a genuine sibling.
//
// The operator's own setup is the case: core, web, ide, extension and hub
// constantly affect each other. "Editing a guide does nothing until the
// extractor runs in another package" is a fact about the SEAM between two
// projects, and had nowhere to live.

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtemp, rm, mkdir, writeFile, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { MemoryManager } from '../src/memory/memory-manager.js';

let root: string;
let globalDir: string;

/**
 * A real project with one memory in it, written through the manager's own API.
 *
 * An earlier version of this hand-wrote .ava/memory.json, which the v2->v3
 * migration promptly renamed to memory-v2-backup.json during the manager's
 * async init — so the fixture deleted itself and the test failed for a reason
 * that had nothing to do with what it was testing. Going through saveEntry
 * means the fixture is whatever the system actually produces.
 */
async function makeProject(name: string, content: string): Promise<string> {
  const projectRoot = join(root, name);
  await mkdir(join(projectRoot, '.ava'), { recursive: true });
  const m = new MemoryManager({ globalDir, projectRoot });
  await m.saveEntry({ scope: 'project', content, category: 'decision' });
  return projectRoot;
}

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'ava-links-'));
  globalDir = join(root, 'global');
  await mkdir(globalDir, { recursive: true });
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true }).catch(() => {});
});

describe('linking projects', () => {
  it('links both ways, because the useful question runs both ways', async () => {
    const a = await makeProject('core', 'core decides the contract');
    const b = await makeProject('web', 'web pins a published core');
    const m = new MemoryManager({ globalDir, projectRoot: a });

    await m.linkProjects(a, b);

    expect(await m.getRelatedProjects(a)).toContain(b);
    expect(await m.getRelatedProjects(b)).toContain(a);
  });

  it('is idempotent — linking twice does not duplicate', async () => {
    const a = await makeProject('core', 'x');
    const b = await makeProject('web', 'y');
    const m = new MemoryManager({ globalDir, projectRoot: a });

    await m.linkProjects(a, b);
    await m.linkProjects(a, b);

    expect(await m.getRelatedProjects(a)).toEqual([b]);
  });

  it('refuses to link a project to itself', async () => {
    const a = await makeProject('core', 'x');
    const m = new MemoryManager({ globalDir, projectRoot: a });
    await m.linkProjects(a, a);
    expect(await m.getRelatedProjects(a)).toEqual([]);
  });

  it('unlinks both ways', async () => {
    const a = await makeProject('core', 'x');
    const b = await makeProject('web', 'y');
    const m = new MemoryManager({ globalDir, projectRoot: a });

    await m.linkProjects(a, b);
    await m.unlinkProjects(a, b);

    expect(await m.getRelatedProjects(a)).toEqual([]);
    expect(await m.getRelatedProjects(b)).toEqual([]);
  });

  // registerProject rebuilds the entry wholesale on every load. Without
  // carrying the links across they would last exactly one session, which is
  // the kind of bug that looks like the feature never worked.
  it('survives the project being opened again', async () => {
    const a = await makeProject('core', 'x');
    const b = await makeProject('web', 'y');
    const m1 = new MemoryManager({ globalDir, projectRoot: a });
    await m1.linkProjects(a, b);

    // A fresh manager for the same project re-registers it on construction.
    const m2 = new MemoryManager({ globalDir, projectRoot: a });
    // Registration is fire-and-forget. A fixed 50 ms passed on a fast machine
    // and failed on CI's slower one (6 Dec 2026), so wait for the registry
    // to settle instead, up to 3 s.
    let entry: { relatedProjects?: string[] } | undefined;
    for (let i = 0; i < 60; i++) {
      await new Promise(r => setTimeout(r, 50));
      try {
        const registry = JSON.parse(await readFile(join(globalDir, 'projects.json'), 'utf-8'));
        entry = registry.find((p: { path: string }) => p.path === a);
      } catch { entry = undefined; } // mid-write
      if (entry?.relatedProjects?.includes(b)) break;
    }
    expect(entry?.relatedProjects).toContain(b);
    expect(await m2.getRelatedProjects(a)).toContain(b);
  });
});

describe('the registry under concurrent writers', () => {
  // Every MemoryManager registers its project in the background, and the
  // extension and the IDE share the registry. A link saved while registrations
  // are in flight must survive them: before the read-modify-write was locked
  // as one step, a registration could read the file, the link landed, and the
  // registration wrote its stale copy back over it.
  it('keeps a link made while other managers are registering', async () => {
    const a = await makeProject('core', 'x');
    const b = await makeProject('web', 'y');
    const m = new MemoryManager({ globalDir, projectRoot: a });
    const others = await Promise.all(
      Array.from({ length: 8 }, (_, i) => makeProject(`p${i}`, 'z')),
    );

    // Registrations fire from these constructors while the link is written.
    const opened = others.map(p => new MemoryManager({ globalDir, projectRoot: p }));
    opened.push(new MemoryManager({ globalDir, projectRoot: a }));
    await m.linkProjects(a, b);

    // Let every background registration finish: each one bumps lastUsed, so
    // wait until all ten projects are in the file, then a little longer.
    for (let i = 0; i < 60; i++) {
      await new Promise(r => setTimeout(r, 50));
      try {
        const registry = JSON.parse(await readFile(join(globalDir, 'projects.json'), 'utf-8'));
        if (registry.length >= 10) break;
      } catch { /* mid-write */ }
    }
    await new Promise(r => setTimeout(r, 300));

    expect(await m.getRelatedProjects(a)).toContain(b);
    expect(await m.getRelatedProjects(b)).toContain(a);
  });
});

describe('recall across the link', () => {
  it('reaches a related project, and says where the hit came from', async () => {
    const a = await makeProject('core', 'the contract lives here');
    const b = await makeProject('web', 'thermodynamics of the pinned contract');
    const m = new MemoryManager({ globalDir, projectRoot: a });
    await m.linkProjects(a, b);

    const hits = await m.recall({ query: 'thermodynamics', scope: 'related' });
    expect(hits.some(h => h.scope === 'project:web')).toBe(true);
  });

  it('does NOT reach an unrelated project under "related"', async () => {
    const a = await makeProject('core', 'x');
    const b = await makeProject('web', 'thermodynamics');
    const c = await makeProject('unrelated', 'thermodynamics');
    const m = new MemoryManager({ globalDir, projectRoot: a });
    await m.linkProjects(a, b);
    // c is registered but never linked
    new MemoryManager({ globalDir, projectRoot: c });
    await new Promise(r => setTimeout(r, 50));

    const hits = await m.recall({ query: 'thermodynamics', scope: 'related' });
    expect(hits.some(h => h.scope === 'project:unrelated')).toBe(false);
  });

  // Weighted down, not filtered out — the whole point of looking next door is
  // that a much better match there can still be the right answer.
  it('ranks a related hit below the same hit at home', async () => {
    const a = await makeProject('core', 'thermodynamics');
    const b = await makeProject('web', 'thermodynamics');
    const m = new MemoryManager({ globalDir, projectRoot: a });
    await m.linkProjects(a, b);

    const hits = await m.recall({ query: 'thermodynamics', scope: 'related' });
    const home = hits.find(h => h.scope === 'project');
    const sibling = hits.find(h => h.scope === 'project:web');
    expect(home).toBeDefined();
    expect(sibling).toBeDefined();
    expect(home!.relevance).toBeGreaterThan(sibling!.relevance);
  });
});

// ── Seam facts ───────────────────────────────────────────────────────────
//
// The expensive facts in a multi-project setup are the ones invisible from
// inside either project. "Editing a guide does nothing until the extractor
// runs in the other package" cost an hour to rediscover; it is not a fact
// about guides or about the extractor, it is a fact about the gap. Filed
// under either side it reads as a stray detail, and the person standing in
// the other project never meets it.
//
// Recall already crosses a link, but recall needs someone to ask — and the
// defining property of a seam fact is that you do not know it exists until it
// has already cost you the hour. So they are pulled at session start.
describe('seam facts cross the link on their own', () => {
  it('surfaces a seam fact recorded in the linked project', async () => {
    const a = await makeProject('core', 'core holds the contract');
    const b = await makeProject('web', 'web pins a published core');
    const mb = new MemoryManager({ globalDir, projectRoot: b });
    await mb.saveEntry({
      scope: 'project',
      category: 'seam',
      content: 'Editing a guide does nothing until the extractor runs in core.',
    });

    const ma = new MemoryManager({ globalDir, projectRoot: a });
    await ma.linkProjects(a, b);

    const facts = await ma.getRelatedSeamFacts();
    expect(facts).toHaveLength(1);
    expect(facts[0].project).toBe('web');
    expect(facts[0].content).toMatch(/extractor/);
  });

  it('ignores ordinary memories in the linked project', async () => {
    const a = await makeProject('core', 'x');
    const b = await makeProject('web', 'an ordinary decision nobody needs next door');
    const ma = new MemoryManager({ globalDir, projectRoot: a });
    await ma.linkProjects(a, b);

    expect(await ma.getRelatedSeamFacts()).toHaveLength(0);
  });

  it('says nothing when no project is linked', async () => {
    const a = await makeProject('core', 'x');
    const b = await makeProject('web', 'y');
    const mb = new MemoryManager({ globalDir, projectRoot: b });
    await mb.saveEntry({ scope: 'project', category: 'seam', content: 'a seam nobody declared' });

    const ma = new MemoryManager({ globalDir, projectRoot: a });
    expect(await ma.getRelatedSeamFacts()).toHaveLength(0);
  });

  // It rides in front of every session in a linked project. A brief nobody
  // reads because it is long is the same as no brief.
  it('stays small', async () => {
    const a = await makeProject('core', 'x');
    const b = await makeProject('web', 'y');
    const mb = new MemoryManager({ globalDir, projectRoot: b });
    for (let i = 0; i < 8; i++) {
      await mb.saveEntry({ scope: 'project', category: 'seam', content: `seam fact number ${i}` });
    }
    const ma = new MemoryManager({ globalDir, projectRoot: a });
    await ma.linkProjects(a, b);

    expect((await ma.getRelatedSeamFacts()).length).toBeLessThanOrEqual(3);
  });
});
