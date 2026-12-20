/**
 * Blender's manual inside Ava (plan 2026-12-20-blender-knowledge, Phase 1):
 * searched and read on the computer, offline, for the version her tools use.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { searchManual, readManualPage, manualPathFromUrl, loadManual, DesignSearchManualTool } from '../src/tools/blender-manual.js';
import { DesignReadDocsTool } from '../src/tools/design-docs.js';

afterEach(() => vi.restoreAllMocks());

describe('the manual ships and loads', () => {
  it('is Blender 5.3, thousands of sections, credited', () => {
    const m = loadManual();
    expect(m?.version).toBe('5.3');
    expect(m!.sections.length).toBeGreaterThan(5000);
  });
});

describe('search finds the right page', () => {
  const top = (q: string, n = 3) => searchManual(q, n).map((h) => h.path);
  it.each([
    ['bone roll', 'animation/armatures/bones/editing/bone_roll.html'],
    ['automatic weights', 'animation/armatures/skinning/parenting.html'],
    ['uv seams', 'modeling/meshes/uv/'],
    ['shape keys relative', 'animation/shape_keys/'],
    ['geometry nodes realize instances', 'modeling/geometry_nodes/instances'],
    ['cloth cache bake', 'physics/cloth/settings/cache.html'],
    ['drivers', 'animation/drivers/'],
    ['baking textures cycles', 'render/cycles/baking.html'],
  ])('%s', (q, want) => {
    expect(top(q).some((p) => p.startsWith(want)), `${q}: ${top(q).join(', ')}`).toBe(true);
  });
  it('treats bake, baking and baked as one word', () => {
    expect(searchManual('baked textures cycles', 3)[0].path).toBe(searchManual('baking textures cycles', 3)[0].path);
  });
  it('finds nothing for nothing', () => {
    expect(searchManual('', 5)).toEqual([]);
  });
});

describe('reading a page', () => {
  it('maps docs.blender.org manual addresses, any version or latest', () => {
    expect(manualPathFromUrl('https://docs.blender.org/manual/en/latest/animation/armatures/bones/editing/bone_roll.html')).toBe('animation/armatures/bones/editing/bone_roll.html');
    expect(manualPathFromUrl('https://docs.blender.org/manual/en/5.3/a/b.html#c')).toBe('a/b.html#c');
    expect(manualPathFromUrl('https://docs.blender.org/api/current/bpy.ops.html')).toBeNull();
    expect(manualPathFromUrl('https://example.com/manual/en/5.3/a.html')).toBeNull();
  });
  it('reads a whole page in order, or one section and what is under it', () => {
    const page = readManualPage('animation/armatures/bones/editing/bone_roll.html')!;
    expect(page.text.indexOf('Recalculate Roll')).toBeLessThan(page.text.indexOf('Clear Roll'));
    const one = readManualPage('animation/armatures/bones/editing/bone_roll.html#set-roll')!;
    expect(one.text).toContain('Set Roll');
    expect(one.text).not.toContain('Recalculate Roll');
  });
  it('design_read_docs reads the manual from this computer, without the network', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const r = await new DesignReadDocsTool().execute({ url: 'https://docs.blender.org/manual/en/latest/animation/armatures/bones/editing/bone_roll.html' }, {} as never);
    expect(r.success).toBe(true);
    expect(r.output).toContain('from the manual on this computer');
    expect(r.output).toContain('CC-BY-SA 4.0');
    expect(fetchSpy).not.toHaveBeenCalled();
  });
  it('the search tool credits the manual and points at design_read_docs', async () => {
    const r = await new DesignSearchManualTool().execute({ query: 'pole target' });
    expect(r.output).toContain('Blender 5.3 Manual');
    expect(r.output).toContain('https://docs.blender.org/manual/en/5.3/');
    expect(r.output).toContain('design_read_docs');
  });
});

describe('the manual leaves code out', () => {
  it('ships prose only: no Python script blocks', () => {
    const m = loadManual()!;
    expect(m.sections.filter(([, , x]) => /\nimport bpy\b/.test(x)).length).toBe(0);
  });
});
