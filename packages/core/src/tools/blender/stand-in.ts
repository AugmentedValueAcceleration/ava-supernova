/**
 * A stand-in: animate on Unreal's mannequin until the character exists
 * (brief plan, Phase 3b — his idea, 18 Dec 2026).
 *
 * A character going to Unreal shares Unreal's mannequin skeleton, so a clip
 * made on Quinn or Manny plays on it. When its clip briefs are agreed but its
 * body is not built yet, the animation does not wait: Quinn (a woman) or Manny
 * (a man) stands in, as a model of its own linked to the character. Its clips
 * belong to the character's clip briefs (the gate reads those), and the card
 * says "made on Quinn". Once the body is on the same skeleton, each clip is
 * brought across and checked on it.
 */

import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import type { Tool, ToolExecutionContext, ToolResult, ToolRiskLevel } from '../types.js';
import type { FunctionSchema } from '../../providers/types.js';
import { appendMaking, avaContext, beforeChange } from '../making-record.js';
import { modelsDir, modelSlug } from './paths.js';
import { readModelBrief, writeModelBrief, type ModelBrief } from './model-brief.js';
import { modelTargets } from './game-py.js';
import { DesignBuildModelTool } from './build-model.js';

/** The character has a body on its skeleton: it has been exported to Unreal as a skinned mesh. */
async function hasBody(slug: string): Promise<boolean> {
  const files = await readdir(join(modelsDir(), slug, 'unreal')).catch(() => [] as string[]);
  return files.some((f) => /^SK_.*\.fbx$/i.test(f));
}

export const standInName = (character: string) => `${character} (stand-in)`;

export class DesignStandInTool implements Tool {
  readonly name = 'design_stand_in';
  readonly description = 'Put Unreal\'s Quinn or Manny in as a stand-in for a character whose body is not built yet, so its animations can be made now.';
  // Builds a model of its own (the mannequin, from their own Unreal files); the character is not touched.
  readonly riskLevel: ToolRiskLevel = 'write';
  readonly requiresConfirmation = false;
  readonly schema: FunctionSchema = {
    name: 'design_stand_in',
    description:
      'For a character going to UNREAL whose body is not built or rigged yet: Unreal\'s mannequin stands in so its animations are made now, on the same skeleton they will play on. ' +
      'mannequin: "quinn" for a woman, "manny" for a man (Quinn is in Unreal 5.9 only). It is a model of its own, "<character> (stand-in)", with the character\'s agreed brief; you make each clip on it with design_build_model(name="<character> (stand-in)") under the CHARACTER\'s agreed clip briefs. ' +
      'Once the character\'s body is built on the same skeleton, bring each clip across onto it (design_get_skeleton(clip=<the stand-in\'s exported clip file>), then ava_bring_clip) and check it there: the clip was shaped to the mannequin\'s proportions, so hands and feet may need a touch-up.',
    parameters: {
      type: 'object',
      properties: {
        name: { type: 'string', description: 'The character\'s name, as its brief has it.' },
        mannequin: { type: 'string', enum: ['quinn', 'manny'], description: '"quinn" for a woman, "manny" for a man.' },
      },
      required: ['name', 'mannequin'],
    },
  };

  async execute(args: Record<string, unknown>, context: ToolExecutionContext): Promise<ToolResult> {
    const name = String(args.name ?? '').trim();
    const slug = modelSlug(name);
    const mannequin = args.mannequin === 'manny' ? 'manny' : args.mannequin === 'quinn' ? 'quinn' : null;
    if (!slug || !mannequin) return { success: false, output: 'Give the character\'s `name` and the `mannequin`: "quinn" for a woman, "manny" for a man.' };
    const who = mannequin === 'quinn' ? 'Quinn' : 'Manny';

    const brief = await readModelBrief(slug);
    if (!brief) return { success: false, output: `There is no model called "${name}".` };
    if (brief.standInFor) return { success: false, output: `"${name}" is already a stand-in.` };
    if (brief.kind !== 'character') return { success: false, output: `"${name}" is not a character: a stand-in is for a character's animations.` };
    if (brief.status !== 'agreed') return { success: false, output: `"${name}"'s brief is still waiting for them to agree it. The stand-in takes the character's agreed brief.` };
    if (!modelTargets(brief.target).includes('unreal')) {
      return { success: false, output: `"${name}" goes to ${brief.target || 'no engine named'}, not Unreal. The mannequin is Unreal's, so a stand-in is for Unreal characters only; this one's animations wait for its body.` };
    }
    if (await hasBody(slug)) {
      return { success: false, output: `"${name}" already has a body on its skeleton. Make its animations on it directly.` };
    }

    const standName = standInName(brief.name);
    const standSlug = modelSlug(standName);
    const existing = await readModelBrief(standSlug);
    if (existing?.standInFor === slug) {
      if (existing.mannequin === mannequin) {
        return { success: true, output: `${who} is already standing in for "${brief.name}" as "${standName}". Make its clips there with design_build_model(name="${standName}").` };
      }
      return { success: false, output: `"${standName}" is already ${existing.mannequin === 'quinn' ? 'Quinn' : 'Manny'}. One stand-in per character: keep working on that one.` };
    }
    if (existing) return { success: false, output: `There is already a model called "${standName}" that is not this character's stand-in. Tell them.` };

    // The character's own agreed brief, on the stand-in: the same character, with no body yet.
    const stand: ModelBrief = {
      ...brief,
      name: standName,
      standInFor: slug,
      mannequin,
      reasoning: `Unreal's ${who} stands in for "${brief.name}" until its body is built: the same skeleton, so every clip made here plays on it.`,
      proposedAt: new Date().toISOString(),
      editedByPerson: undefined,
    };
    await writeModelBrief(standSlug, stand);
    const ai = avaContext(context);
    for (const [dir, side] of [[join(modelsDir(), standSlug), { for: slug }], [join(modelsDir(), slug), { standIn: standSlug }]] as const) {
      await beforeChange(dir, 'blender');
      await appendMaking(dir, { event: 'stand_in_made', by: 'ava', ai: ai.ai, ask: ai.ask, tool: 'blender', mannequin, ...side });
    }

    const built = await new DesignBuildModelTool().execute({
      name: standName, script: `ava_use_rigged(${JSON.stringify(mannequin)})`, description: `${who} as the stand-in for ${brief.name}`,
    }, context);
    if (!built.success) {
      const missing = /no file|no "UE5_|skeletons folder/i.test(built.output);
      return {
        success: false,
        output: `${built.output}${missing ? `\n\n${who} comes from their own Unreal: design_get_skeleton(skeleton="ue5", body="${mannequin}") fetches it once, then call design_stand_in again.` : ''}`,
      };
    }
    return {
      ...built,
      output: `${who} is standing in for "${brief.name}" as "${standName}" (a model of its own; "${brief.name}" is untouched).\n` +
        `Make each clip on it with design_build_model(name="${standName}"), under "${brief.name}"'s agreed clip briefs. Say once: the clip is shaped to ${who}'s proportions, so when "${brief.name}"'s body is built on the same skeleton, each clip is brought across and checked there, and hands and feet may need a touch-up.\n\n${built.output}`,
    };
  }
}

