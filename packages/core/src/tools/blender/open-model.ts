/**
 * Ava opens a model's own .blend in their Blender, with its window (his ask,
 * 17 Dec 2026: "her being able to open the blender file will make it less
 * headaches for the user"). The same as the Library's "Open in Blender": the
 * Blender that saved it or a newer one, detached, so closing Ava never closes
 * their work. What they save there is what her next Headless step builds on.
 */

import { existsSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { join } from 'node:path';
import type { Tool, ToolExecutionContext, ToolResult, ToolRiskLevel } from '../types.js';
import type { FunctionSchema } from '../../providers/types.js';
import { blenderFor, OLDER_OK, olderBlenderWarning } from './blender-for-file.js';
import { blenderMissingMessage } from './find-blender.js';
import { BlenderLive } from './live.js';
import { modelsDir, modelSlug } from './paths.js';

/** Starts Blender on the file. Tests put their own in its place. */
export let launchBlender = (exe: string, blend: string, cwd: string): Promise<string | null> => new Promise((done) => {
  try {
    const child = spawn(exe, [blend], { cwd, detached: true, stdio: 'ignore' });
    child.once('error', (e) => done(e.message));
    child.once('spawn', () => { child.unref(); done(null); });
  } catch (e) {
    done((e as Error).message);
  }
});
export const setBlenderLauncher = (f: typeof launchBlender) => { launchBlender = f; };

export class DesignOpenInBlenderTool implements Tool {
  readonly name = 'design_open_in_blender';
  readonly description = 'Open a model\'s .blend in their own Blender, with its window.';
  readonly riskLevel: ToolRiskLevel = 'write';
  readonly requiresConfirmation = false;
  readonly schema: FunctionSchema = {
    name: this.name,
    description:
      'Open a model\'s own .blend in THEIR Blender, in its window, so they can look at it, turn it, or change it by hand. ' +
      'Use it when they ask to open it or see it in Blender, or to offer after a build. Opening changes nothing. ' +
      'What they SAVE there is what your next design_build_model step starts from. The window does not follow your steps: after your next step, it still shows the older version, so say so and open it again for them. ' +
      'In the Blender (MCP) room use design_live_open_model instead.',
    parameters: {
      type: 'object',
      properties: {
        name: { type: 'string', description: 'The model\'s name, e.g. "Dawn Base Body".' },
        older_blender_ok: OLDER_OK,
      },
      required: ['name'],
    },
  };

  async execute(args: Record<string, unknown>, _context: ToolExecutionContext): Promise<ToolResult> {
    const name = String(args.name ?? '').trim();
    const slug = modelSlug(name);
    if (!slug) return { success: false, output: 'Missing `name`.' };
    const live = BlenderLive.current();
    if (live.connection) {
      return { success: false, output: `Nothing was opened: their Blender is connected (the Blender (MCP) room). Use design_live_open_model to open "${name}" there, so it is not open twice.` };
    }
    const dir = join(modelsDir(), slug);
    const blend = join(dir, `${slug}.blend`);
    if (!existsSync(blend)) return { success: false, output: `There is no saved Blender file for "${name}" yet: a build step saves it.` };

    const { install, tooNew, insteadOf } = await blenderFor(blend);
    if (!install) return { success: false, output: `Nothing was opened. ${blenderMissingMessage()}` };
    if (tooNew && args.older_blender_ok !== true) {
      return {
        success: false,
        output: `Nothing was opened. ${olderBlenderWarning(tooNew, install.version)} Tell them that plainly. If they say to open it anyway, send this again with older_blender_ok.`,
      };
    }
    const failed = await launchBlender(install.path, blend, dir);
    if (failed) return { success: false, output: `Blender ${install.version} could not be started: ${failed}` };
    return {
      success: true,
      output: `"${name}" is opening in their Blender ${install.version}` +
        (insteadOf ? ` (not their usual ${insteadOf.version}: it was last saved in a newer one)` : '') +
        `; it can take a few seconds to appear. What they save there is what your next step starts from. After your next step, this window still shows the older version: tell them, and open it again for them.`,
    };
  }
}
