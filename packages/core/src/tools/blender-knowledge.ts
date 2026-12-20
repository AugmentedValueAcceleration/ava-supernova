/**
 * Blender knowledge packs (plan 2026-12-20-blender-knowledge, Phase 2 and 3).
 *
 * His observation, 20 Dec 2026: Claude connected to Blender is miles ahead of
 * Ava, and it is understanding, not the model. Her teaching was almost all
 * "call this helper"; nothing said how a rig or an animation really works, so
 * outside the helpers she guessed. Each pack is short, plain writing: how it
 * works, the traps, and how to check it, every claim that can be tried tried in
 * Blender 5.3 (tests/blender-knowledge.test.ts), with the manual pages to read
 * for more.
 *
 * Read on demand, not carried in every message: her prompt lists the packs,
 * and a fault in a check names the pack and section for it.
 */

import type { Tool, ToolResult, ToolRiskLevel, ToolOutputTrust } from './types.js';
import type { FunctionSchema } from '../providers/types.js';
import { KNOWLEDGE_PACKS, type KnowledgePack } from './blender/knowledge/index.js';

/** The packs as her prompt lists them: id and what each is for. */
export function knowledgePackList(): string {
  return KNOWLEDGE_PACKS.map((p) => `${p.id} (${p.about})`).join('; ');
}

/** A pack's section headings, for the list and for a miss. */
function headings(p: KnowledgePack): string[] {
  return [...p.text.matchAll(/^## (.+)$/gm)].map((m) => m[1].trim());
}

/** One section of a pack, by its heading or the start of it. */
function section(p: KnowledgePack, want: string): string | null {
  const w = want.toLowerCase().trim();
  const parts = p.text.split(/^(?=## )/m);
  const hit = parts.find((s) => s.startsWith('## ') && s.slice(3).toLowerCase().startsWith(w))
    ?? parts.find((s) => s.startsWith('## ') && s.split('\n')[0].toLowerCase().includes(w));
  return hit ? hit.trim() : null;
}

export class DesignBlenderKnowledgeTool implements Tool {
  readonly name = 'design_blender_knowledge';
  readonly description = 'Read a Blender knowledge pack: how a part of Blender really works, its traps, and how to check your work.';
  readonly riskLevel: ToolRiskLevel = 'safe';
  readonly requiresConfirmation = false;
  readonly outputTrust: ToolOutputTrust = 'trusted';

  readonly schema: FunctionSchema = {
    name: 'design_blender_knowledge',
    description:
      'Read one of the Blender knowledge packs: how that part of Blender really works, the traps, and how to check your own work, each fact tried in Blender 5.3. ' +
      'Read the pack BEFORE a job the ava_ helpers do not cover (a rig to repair, a tail, an unusual move, a character you did not build, a modifier stack, a bake, a simulation), and whenever a check names one. ' +
      `The packs: ${KNOWLEDGE_PACKS.map((p) => p.id).join(', ')}. With no pack, it lists them; with a section, it reads only that part.`,
    parameters: {
      type: 'object',
      properties: {
        pack: { type: 'string', description: 'Which pack, by its id.', enum: KNOWLEDGE_PACKS.map((p) => p.id) },
        section: { type: 'string', description: 'Only this section, by its heading (or the start of it). Leave out to read the whole pack.' },
      },
    },
  };

  async execute(args: Record<string, unknown>): Promise<ToolResult> {
    const id = String(args.pack ?? '').trim();
    if (!id) {
      return {
        success: true,
        output: 'Blender knowledge packs:\n' + KNOWLEDGE_PACKS.map((p) => `- ${p.id}: ${p.title}. ${p.about}`).join('\n'),
      };
    }
    const p = KNOWLEDGE_PACKS.find((k) => k.id === id);
    if (!p) return { success: false, output: `There is no pack "${id}". The packs: ${KNOWLEDGE_PACKS.map((k) => k.id).join(', ')}.` };
    const want = String(args.section ?? '').trim();
    if (want) {
      const s = section(p, want);
      if (!s) return { success: false, output: `"${p.id}" has no section "${want}". Its sections: ${headings(p).join('; ')}.` };
      return { success: true, output: `# ${p.title} (section)\n\n${s}` };
    }
    return { success: true, output: `# ${p.title}\n\n${p.text.trim()}` };
  }
}

/**
 * Which pack explains a fault (plan Phase 3: "enforced where it counts"). A
 * check that names a fault brings the pack and section with it, so the
 * understanding arrives with the problem, not only when she remembers to look.
 * Matched on the wording of the checks in motion-py, character-py and checks-py.
 */
export const KNOWLEDGE_HINTS: ReadonlyArray<[RegExp, string, string]> = [
  [/knee bends backwards|elbow bends the wrong way/i, 'rig-faults', 'A knee or elbow bends'],
  [/(forearm|shoulder|hip|knee|ankle) is wrung|palm is turned (about \d+ degrees )?further/i, 'rig-faults', 'The forearm twists'],
  [/foot slides/i, 'rig-faults', 'The feet slide'],
  [/jumps when it loops|jumps back each time round/i, 'rig-faults', 'A loop pops'],
  [/slows to a stop each time round/i, 'actions', 'Loops'],
  [/sudden jump in one frame/i, 'actions', 'Interpolation and easing'],
  [/keys for something that is not there|has no keys|keys at one moment only/i, 'rig-faults', 'A clip does nothing'],
  [/keys but no part moves|bones move and no part follows/i, 'rig-faults', 'A part does not follow'],
  [/did not reach the \.glb|is not on any part/i, 'actions', 'Why every clip needs a home'],
  [/hand goes inside the body|parts pass through each other|through the floor/i, 'move-craft', 'Judging a move'],
  [/no longer rest at the skeleton's own turn/i, 'retarget', 'Rest direction and roll'],
  [/moved by a bone of the other side|moved by both .* far apart/i, 'skinning', 'Automatic weights'],
  [/faces pointing the wrong way/i, 'modelling', 'Normals'],
  [/walls with only an outside/i, 'modelling', 'Solidify'],
  [/open edges|three or more faces|points with no face|faces with no area/i, 'modelling', 'Points on top of each other'],
  [/negative scale|scale not applied|rig object is scaled/i, 'modelling', 'Scale'],
  [/no uvs/i, 'uvs', 'Unwrapping from a script'],
  [/uvs overlap/i, 'uvs', 'Overlapping UVs'],
  [/changes a material/i, 'materials-baking', 'What survives an export'],
];

/** The packs and sections behind these check lines, said once each. */
export function knowledgeHints(lines: readonly string[]): string | null {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const line of lines) {
    for (const [re, pack, section] of KNOWLEDGE_HINTS) {
      const key = `${pack}|${section}`;
      if (re.test(line) && !seen.has(key)) { seen.add(key); out.push(`design_blender_knowledge(pack="${pack}", section="${section}")`); }
    }
  }
  return out.length
    ? `To understand these at their cause before you fix them, read: ${out.join('; ')}. A fault you fix without knowing its cause comes back.`
    : null;
}
