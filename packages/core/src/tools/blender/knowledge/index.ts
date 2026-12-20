/** Every Blender knowledge pack, in the order her prompt lists them. */
import type { KnowledgePack } from './types.js';
import { BONES } from './bones.js';
import { SKINNING } from './skinning.js';
import { POSING } from './posing.js';
import { IK_CONSTRAINTS } from './ik-constraints.js';
import { ACTIONS } from './actions.js';
import { MOVE_CRAFT } from './move-craft.js';
import { RETARGET } from './retarget.js';
import { RIG_FAULTS } from './rig-faults.js';
import { MODELLING } from './modelling.js';
import { MATERIALS_BAKING } from './materials-baking.js';
import { UVS } from './uvs.js';
import { GEOMETRY_NODES } from './geometry-nodes.js';
import { SHAPE_KEYS_DRIVERS } from './shape-keys-drivers.js';
import { PHYSICS } from './physics.js';

export type { KnowledgePack } from './types.js';

export const KNOWLEDGE_PACKS: readonly KnowledgePack[] = [
  // Skeletons and animation (his ask, 20 Dec 2026)
  BONES, SKINNING, POSING, IK_CONSTRAINTS, ACTIONS, MOVE_CRAFT, RETARGET, RIG_FAULTS,
  // The rest of Blender (his call: all of them, now)
  MODELLING, MATERIALS_BAKING, UVS, GEOMETRY_NODES, SHAPE_KEYS_DRIVERS, PHYSICS,
];
