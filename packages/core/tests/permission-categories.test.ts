import { describe, expect, it, vi } from 'vitest';
import { PERMISSION_MODES } from '../src/docs/data/permissions.js';
import { TOOLS } from '../src/docs/data/tools.js';
import { enStrings as en } from '../src/i18n/locales/en.js';
import { registerDesktopTools } from '../src/tools/desktop-tools.js';
import {
  ALL_CATEGORIES, PRESET_CATEGORY_DEFAULTS, effectiveCategoryPermissions, normalizeCategoryPermissions,
  shownPermissionMode, withCategoryPermission,
} from '../src/tools/permission-categories.js';
import { TOOL_CATEGORY_MAP, ToolRegistry } from '../src/tools/tool-registry.js';
import type { Tool } from '../src/tools/types.js';

const tool = (name: string, riskLevel: Tool['riskLevel'] = 'write'): Tool => ({
  name, description: name, riskLevel, requiresConfirmation: true,
  schema: { name, description: name, parameters: { type: 'object', properties: {} } },
  execute: async () => ({ success: true, output: 'ok' }),
});
const setup = (mode: 'strict' | 'balanced' | 'autonomous', answer: unknown = true) => {
  const registry = new ToolRegistry();
  registry.setPermissionMode(mode);
  const ask = vi.fn(async () => answer);
  registry.setConfirmationHandler(ask as never);
  const run = (name: string, args = {}) => registry.execute(name, args, { cwd: '.' });
  return { registry, ask, run };
};

describe('permission categories', () => {
  it('gives every tool a category: one left out would run as a file edit', () => {
    const registry = new ToolRegistry();
    registry.registerBuiltins();
    registerDesktopTools(registry);
    const names = registry.getSchemas({}).map((s) => registry.getTool(s.function.name)!.name);
    expect(names.filter((n) => !(n in TOOL_CATEGORY_MAP) && !/^(desktop|browser)_/.test(n))).toEqual([]);
    for (const n of ['design_live_step', 'design_live_save', 'design_live_open_model', 'design_live_look']) expect(TOOL_CATEGORY_MAP[n]).toBe('blender');
  });

  it('has a label for every category, and docs that agree', () => {
    for (const c of ALL_CATEGORIES) {
      expect((en as Record<string, string>)[`dash.perm.cat.${c}`], c).toBeTruthy();
      expect((en as Record<string, string>)[`dash.audit.cat_${c}`], c).toBeTruthy();
    }
    for (const m of PERMISSION_MODES) expect(m.categories).toEqual(PRESET_CATEGORY_DEFAULTS[m.id]);
    for (const f of TOOLS) expect(f.category, f.name).toBe(TOOL_CATEGORY_MAP[f.name]);
  });

  it('shows what really happens for a category never touched', () => {
    const saved = { shell: 'auto', git: 'auto', web: 'auto' };
    expect(effectiveCategoryPermissions('balanced', saved).database).toBe('always_ask');
    expect(shownPermissionMode('balanced', saved)).toBe('custom');
    expect(shownPermissionMode('balanced', {})).toBe('balanced');
  });

  it('carries a Media choice from before to Blender and Design, once', () => {
    expect(normalizeCategoryPermissions({ media: 'always_ask' })).toEqual({ media: 'always_ask', blender: 'always_ask', design: 'always_ask' });
    const after = withCategoryPermission('balanced', {}, 'media', 'always_ask');
    expect(effectiveCategoryPermissions('balanced', after)).toMatchObject({ media: 'always_ask', blender: 'first_time', design: 'auto' });
  });

  it('keeps the other categories on the chosen mode when one changes', () => {
    const { registry } = setup('balanced');
    registry.setCategoryPermission('shell', 'auto');
    expect(registry.getPermissionMode()).toBe('custom');
    expect(registry.getCategoryPermissions()).toEqual(effectiveCategoryPermissions('balanced', { shell: 'auto' }));
    registry.setPermissionMode('balanced');
    expect(registry.getCategoryPermission('shell')).toBe('always_ask');
  });
});

describe('first time', () => {
  it('asks once, then remembers for the session', async () => {
    const { registry, ask, run } = setup('balanced');
    registry.register(tool('design_live_step', 'dangerous'));
    await run('design_live_step'); await run('design_live_step');
    expect(ask).toHaveBeenCalledTimes(1);
    registry.resetSessionFirstTime();
    await run('design_live_step');
    expect(ask).toHaveBeenCalledTimes(2);
  });

  it('does not remember a no, nor a yes to something that always asks', async () => {
    const no = setup('balanced', false);
    no.registry.register(tool('git_commit'));
    await no.run('git_commit'); await no.run('git_commit');
    expect(no.ask).toHaveBeenCalledTimes(2);
    const yes = setup('balanced');
    yes.registry.register(tool('git_commit'));
    await yes.run('git_commit', { amend: true }); await yes.run('git_commit');
    expect(yes.ask).toHaveBeenCalledTimes(2);
  });

  it('is only once where the button says "Allow once"', async () => {
    const { registry, ask, run } = setup('balanced');
    registry.yesCoversSession = false;
    registry.register(tool('git_commit'));
    await run('git_commit'); await run('git_commit');
    expect(ask).toHaveBeenCalledTimes(2);
  });

  it('Strict still asks before every write', async () => {
    const { registry, ask, run } = setup('strict');
    registry.register(tool('file_write'));
    await run('file_write'); await run('file_write');
    expect(ask).toHaveBeenCalledTimes(2);
  });
});
