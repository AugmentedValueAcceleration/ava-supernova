/**
 * What Ava knows about the common skeletons (Blender animation plan, Phase 3,
 * 17 Dec 2026). FACTS ONLY: bone names, which bone each hangs from, and where
 * each list was read. No positions or shapes: those always come from a real
 * file on their own computer (their Unreal, their game), read when needed.
 *
 * Read from the real thing, never typed from memory:
 *  - Unreal 5 Manny / Quinn, Unreal 4 Mannequin, UEFN Mannequin: exported from
 *    Unreal Engine 5.9's own content and read in Blender 5.3.1. Unreal's "root"
 *    arrives in Blender as the armature object, not a bone; it is written back
 *    here as the bone it is in Unreal. Manny and Quinn share one skeleton.
 *  - MetaHuman body: Unreal Engine 5.9 (MetaHumanCharacter, SKM_Body); only its
 *    size and a few telling names, to recognise it.
 *  - Godot: its humanoid profile, from Godot's source (skeleton_profile.cpp on
 *    master, last changed 25 Feb 2026). Godot maps any skeleton onto it.
 *  - Unity: HumanBodyBones in the Unity 6000.3 scripting reference. Unity maps
 *    any skeleton onto it (the Humanoid avatar).
 * Mixamo is not here: its files need an Adobe account, so it was not read.
 */

type Bones = [name: string, parent: string | null][];

export const UE5_BONES: Bones = [["root",null],["pelvis","root"],["spine_01","pelvis"],["spine_02","spine_01"],["spine_03","spine_02"],["spine_04","spine_03"],["spine_05","spine_04"],["neck_01","spine_05"],["neck_02","neck_01"],["head","neck_02"],["clavicle_l","spine_05"],["upperarm_l","clavicle_l"],["lowerarm_l","upperarm_l"],["lowerarm_twist_02_l","lowerarm_l"],["lowerarm_twist_01_l","lowerarm_l"],["lowerarm_correctiveRoot_l","lowerarm_l"],["lowerarm_in_l","lowerarm_correctiveRoot_l"],["lowerarm_out_l","lowerarm_correctiveRoot_l"],["lowerarm_fwd_l","lowerarm_correctiveRoot_l"],["lowerarm_bck_l","lowerarm_correctiveRoot_l"],["hand_l","lowerarm_l"],["wrist_inner_l","hand_l"],["wrist_outer_l","hand_l"],["index_metacarpal_l","hand_l"],["index_01_l","index_metacarpal_l"],["index_02_l","index_01_l"],["index_03_l","index_02_l"],["middle_metacarpal_l","hand_l"],["middle_01_l","middle_metacarpal_l"],["middle_02_l","middle_01_l"],["middle_03_l","middle_02_l"],["thumb_01_l","hand_l"],["thumb_02_l","thumb_01_l"],["thumb_03_l","thumb_02_l"],["pinky_metacarpal_l","hand_l"],["pinky_01_l","pinky_metacarpal_l"],["pinky_02_l","pinky_01_l"],["pinky_03_l","pinky_02_l"],["ring_metacarpal_l","hand_l"],["ring_01_l","ring_metacarpal_l"],["ring_02_l","ring_01_l"],["ring_03_l","ring_02_l"],["weapon_l","hand_l"],["upperarm_twist_01_l","upperarm_l"],["upperarm_twistCor_01_l","upperarm_twist_01_l"],["upperarm_twist_02_l","upperarm_l"],["upperarm_tricep_l","upperarm_twist_02_l"],["upperarm_bicep_l","upperarm_twist_02_l"],["upperarm_twistCor_02_l","upperarm_twist_02_l"],["upperarm_correctiveRoot_l","upperarm_l"],["upperarm_bck_l","upperarm_correctiveRoot_l"],["upperarm_fwd_l","upperarm_correctiveRoot_l"],["upperarm_in_l","upperarm_correctiveRoot_l"],["upperarm_out_l","upperarm_correctiveRoot_l"],["clavicle_out_l","clavicle_l"],["clavicle_scap_l","clavicle_l"],["clavicle_r","spine_05"],["upperarm_r","clavicle_r"],["lowerarm_r","upperarm_r"],["lowerarm_twist_02_r","lowerarm_r"],["lowerarm_twist_01_r","lowerarm_r"],["lowerarm_correctiveRoot_r","lowerarm_r"],["lowerarm_out_r","lowerarm_correctiveRoot_r"],["lowerarm_in_r","lowerarm_correctiveRoot_r"],["lowerarm_fwd_r","lowerarm_correctiveRoot_r"],["lowerarm_bck_r","lowerarm_correctiveRoot_r"],["hand_r","lowerarm_r"],["wrist_inner_r","hand_r"],["wrist_outer_r","hand_r"],["pinky_metacarpal_r","hand_r"],["pinky_01_r","pinky_metacarpal_r"],["pinky_02_r","pinky_01_r"],["pinky_03_r","pinky_02_r"],["ring_metacarpal_r","hand_r"],["ring_01_r","ring_metacarpal_r"],["ring_02_r","ring_01_r"],["ring_03_r","ring_02_r"],["middle_metacarpal_r","hand_r"],["middle_01_r","middle_metacarpal_r"],["middle_02_r","middle_01_r"],["middle_03_r","middle_02_r"],["index_metacarpal_r","hand_r"],["index_01_r","index_metacarpal_r"],["index_02_r","index_01_r"],["index_03_r","index_02_r"],["thumb_01_r","hand_r"],["thumb_02_r","thumb_01_r"],["thumb_03_r","thumb_02_r"],["weapon_r","hand_r"],["upperarm_twist_01_r","upperarm_r"],["upperarm_twistCor_01_r","upperarm_twist_01_r"],["upperarm_twist_02_r","upperarm_r"],["upperarm_tricep_r","upperarm_twist_02_r"],["upperarm_bicep_r","upperarm_twist_02_r"],["upperarm_twistCor_02_r","upperarm_twist_02_r"],["upperarm_correctiveRoot_r","upperarm_r"],["upperarm_bck_r","upperarm_correctiveRoot_r"],["upperarm_in_r","upperarm_correctiveRoot_r"],["upperarm_fwd_r","upperarm_correctiveRoot_r"],["upperarm_out_r","upperarm_correctiveRoot_r"],["clavicle_out_r","clavicle_r"],["clavicle_scap_r","clavicle_r"],["clavicle_pec_r","spine_05"],["spine_04_latissimus_l","spine_05"],["spine_04_latissimus_r","spine_05"],["clavicle_pec_l","spine_05"],["thigh_r","pelvis"],["calf_r","thigh_r"],["foot_r","calf_r"],["ball_r","foot_r"],["ankle_fwd_r","foot_r"],["ankle_bck_r","foot_r"],["calf_twist_02_r","calf_r"],["calf_twistCor_02_r","calf_twist_02_r"],["calf_twist_01_r","calf_r"],["calf_correctiveRoot_r","calf_r"],["calf_kneeBack_r","calf_correctiveRoot_r"],["calf_knee_r","calf_correctiveRoot_r"],["thigh_twist_01_r","thigh_r"],["thigh_twistCor_01_r","thigh_twist_01_r"],["thigh_twist_02_r","thigh_r"],["thigh_twistCor_02_r","thigh_twist_02_r"],["thigh_correctiveRoot_r","thigh_r"],["thigh_fwd_r","thigh_correctiveRoot_r"],["thigh_bck_r","thigh_correctiveRoot_r"],["thigh_out_r","thigh_correctiveRoot_r"],["thigh_in_r","thigh_correctiveRoot_r"],["thigh_bck_lwr_r","thigh_correctiveRoot_r"],["thigh_fwd_lwr_r","thigh_correctiveRoot_r"],["thigh_l","pelvis"],["calf_l","thigh_l"],["foot_l","calf_l"],["ball_l","foot_l"],["ankle_bck_l","foot_l"],["ankle_fwd_l","foot_l"],["calf_twist_02_l","calf_l"],["calf_twistCor_02_l","calf_twist_02_l"],["calf_twist_01_l","calf_l"],["calf_correctiveRoot_l","calf_l"],["calf_kneeBack_l","calf_correctiveRoot_l"],["calf_knee_l","calf_correctiveRoot_l"],["thigh_twist_01_l","thigh_l"],["thigh_twistCor_01_l","thigh_twist_01_l"],["thigh_twist_02_l","thigh_l"],["thigh_twistCor_02_l","thigh_twist_02_l"],["thigh_correctiveRoot_l","thigh_l"],["thigh_bck_l","thigh_correctiveRoot_l"],["thigh_fwd_l","thigh_correctiveRoot_l"],["thigh_out_l","thigh_correctiveRoot_l"],["thigh_bck_lwr_l","thigh_correctiveRoot_l"],["thigh_in_l","thigh_correctiveRoot_l"],["thigh_fwd_lwr_l","thigh_correctiveRoot_l"],["ik_foot_root","root"],["ik_foot_l","ik_foot_root"],["ik_foot_r","ik_foot_root"],["ik_hand_root","root"],["ik_hand_gun","ik_hand_root"],["ik_hand_l","ik_hand_gun"],["ik_hand_r","ik_hand_gun"],["interaction","root"],["center_of_mass","root"]];

export const UE4_BONES: Bones = [["root",null],["pelvis","root"],["spine_01","pelvis"],["spine_02","spine_01"],["spine_03","spine_02"],["clavicle_l","spine_03"],["upperarm_l","clavicle_l"],["lowerarm_l","upperarm_l"],["hand_l","lowerarm_l"],["index_01_l","hand_l"],["index_02_l","index_01_l"],["index_03_l","index_02_l"],["middle_01_l","hand_l"],["middle_02_l","middle_01_l"],["middle_03_l","middle_02_l"],["pinky_01_l","hand_l"],["pinky_02_l","pinky_01_l"],["pinky_03_l","pinky_02_l"],["ring_01_l","hand_l"],["ring_02_l","ring_01_l"],["ring_03_l","ring_02_l"],["thumb_01_l","hand_l"],["thumb_02_l","thumb_01_l"],["thumb_03_l","thumb_02_l"],["lowerarm_twist_01_l","lowerarm_l"],["upperarm_twist_01_l","upperarm_l"],["clavicle_r","spine_03"],["upperarm_r","clavicle_r"],["lowerarm_r","upperarm_r"],["hand_r","lowerarm_r"],["index_01_r","hand_r"],["index_02_r","index_01_r"],["index_03_r","index_02_r"],["middle_01_r","hand_r"],["middle_02_r","middle_01_r"],["middle_03_r","middle_02_r"],["pinky_01_r","hand_r"],["pinky_02_r","pinky_01_r"],["pinky_03_r","pinky_02_r"],["ring_01_r","hand_r"],["ring_02_r","ring_01_r"],["ring_03_r","ring_02_r"],["thumb_01_r","hand_r"],["thumb_02_r","thumb_01_r"],["thumb_03_r","thumb_02_r"],["lowerarm_twist_01_r","lowerarm_r"],["upperarm_twist_01_r","upperarm_r"],["neck_01","spine_03"],["head","neck_01"],["thigh_l","pelvis"],["calf_l","thigh_l"],["calf_twist_01_l","calf_l"],["foot_l","calf_l"],["ball_l","foot_l"],["thigh_twist_01_l","thigh_l"],["thigh_r","pelvis"],["calf_r","thigh_r"],["calf_twist_01_r","calf_r"],["foot_r","calf_r"],["ball_r","foot_r"],["thigh_twist_01_r","thigh_r"],["ik_foot_root","root"],["ik_foot_l","ik_foot_root"],["ik_foot_r","ik_foot_root"],["ik_hand_root","root"],["ik_hand_gun","ik_hand_root"],["ik_hand_l","ik_hand_gun"],["ik_hand_r","ik_hand_gun"]];

export const UEFN_BONES: Bones = [["root",null],["attach","root"],["pelvis","root"],["spine_01","pelvis"],["spine_02","spine_01"],["spine_03","spine_02"],["spine_04","spine_03"],["spine_05","spine_04"],["clavicle_l","spine_05"],["upperarm_l","clavicle_l"],["lowerarm_l","upperarm_l"],["hand_l","lowerarm_l"],["index_metacarpal_l","hand_l"],["index_01_l","index_metacarpal_l"],["index_02_l","index_01_l"],["index_03_l","index_02_l"],["middle_metacarpal_l","hand_l"],["middle_01_l","middle_metacarpal_l"],["middle_02_l","middle_01_l"],["middle_03_l","middle_02_l"],["pinky_metacarpal_l","hand_l"],["pinky_01_l","pinky_metacarpal_l"],["pinky_02_l","pinky_01_l"],["pinky_03_l","pinky_02_l"],["ring_metacarpal_l","hand_l"],["ring_01_l","ring_metacarpal_l"],["ring_02_l","ring_01_l"],["ring_03_l","ring_02_l"],["thumb_01_l","hand_l"],["thumb_02_l","thumb_01_l"],["thumb_03_l","thumb_02_l"],["weapon_l","hand_l"],["lowerarm_twist_01_l","lowerarm_l"],["lowerarm_twist_02_l","lowerarm_l"],["upperarm_twist_01_l","upperarm_l"],["upperarm_twist_02_l","upperarm_l"],["clavicle_r","spine_05"],["upperarm_r","clavicle_r"],["lowerarm_r","upperarm_r"],["hand_r","lowerarm_r"],["index_metacarpal_r","hand_r"],["index_01_r","index_metacarpal_r"],["index_02_r","index_01_r"],["index_03_r","index_02_r"],["middle_metacarpal_r","hand_r"],["middle_01_r","middle_metacarpal_r"],["middle_02_r","middle_01_r"],["middle_03_r","middle_02_r"],["pinky_metacarpal_r","hand_r"],["pinky_01_r","pinky_metacarpal_r"],["pinky_02_r","pinky_01_r"],["pinky_03_r","pinky_02_r"],["ring_metacarpal_r","hand_r"],["ring_01_r","ring_metacarpal_r"],["ring_02_r","ring_01_r"],["ring_03_r","ring_02_r"],["thumb_01_r","hand_r"],["thumb_02_r","thumb_01_r"],["thumb_03_r","thumb_02_r"],["weapon_r","hand_r"],["lowerarm_twist_01_r","lowerarm_r"],["lowerarm_twist_02_r","lowerarm_r"],["upperarm_twist_01_r","upperarm_r"],["upperarm_twist_02_r","upperarm_r"],["neck_01","spine_05"],["neck_02","neck_01"],["head","neck_02"],["thigh_l","pelvis"],["calf_l","thigh_l"],["calf_twist_01_l","calf_l"],["calf_twist_02_l","calf_l"],["foot_l","calf_l"],["ball_l","foot_l"],["thigh_twist_01_l","thigh_l"],["thigh_r","pelvis"],["calf_r","thigh_r"],["calf_twist_01_r","calf_r"],["calf_twist_02_r","calf_r"],["foot_r","calf_r"],["ball_r","foot_r"],["thigh_twist_01_r","thigh_r"],["ik_foot_root","root"],["ik_foot_l","ik_foot_root"],["ik_foot_r","ik_foot_root"],["ik_hand_root","root"],["ik_hand_gun","ik_hand_root"],["ik_hand_l","ik_hand_gun"],["ik_hand_r","ik_hand_gun"],["props_root","root"],["prop_01","props_root"]];

/** [name, parent, required by Godot] */
export const GODOT_BONES: [string, string | null, boolean][] = [["Root",null,false],["Hips","Root",true],["Spine","Hips",true],["Chest","Spine",false],["UpperChest","Chest",false],["Neck","UpperChest",false],["Head","Neck",true],["LeftEye","Head",false],["RightEye","Head",false],["Jaw","Head",false],["LeftShoulder","UpperChest",true],["LeftUpperArm","LeftShoulder",true],["LeftLowerArm","LeftUpperArm",true],["LeftHand","LeftLowerArm",true],["LeftThumbMetacarpal","LeftHand",false],["LeftThumbProximal","LeftThumbMetacarpal",false],["LeftThumbDistal","LeftThumbProximal",false],["LeftIndexProximal","LeftHand",false],["LeftIndexIntermediate","LeftIndexProximal",false],["LeftIndexDistal","LeftIndexIntermediate",false],["LeftMiddleProximal","LeftHand",false],["LeftMiddleIntermediate","LeftMiddleProximal",false],["LeftMiddleDistal","LeftMiddleIntermediate",false],["LeftRingProximal","LeftHand",false],["LeftRingIntermediate","LeftRingProximal",false],["LeftRingDistal","LeftRingIntermediate",false],["LeftLittleProximal","LeftHand",false],["LeftLittleIntermediate","LeftLittleProximal",false],["LeftLittleDistal","LeftLittleIntermediate",false],["RightShoulder","UpperChest",true],["RightUpperArm","RightShoulder",true],["RightLowerArm","RightUpperArm",true],["RightHand","RightLowerArm",true],["RightThumbMetacarpal","RightHand",false],["RightThumbProximal","RightThumbMetacarpal",false],["RightThumbDistal","RightThumbProximal",false],["RightIndexProximal","RightHand",false],["RightIndexIntermediate","RightIndexProximal",false],["RightIndexDistal","RightIndexIntermediate",false],["RightMiddleProximal","RightHand",false],["RightMiddleIntermediate","RightMiddleProximal",false],["RightMiddleDistal","RightMiddleIntermediate",false],["RightRingProximal","RightHand",false],["RightRingIntermediate","RightRingProximal",false],["RightRingDistal","RightRingIntermediate",false],["RightLittleProximal","RightHand",false],["RightLittleIntermediate","RightLittleProximal",false],["RightLittleDistal","RightLittleIntermediate",false],["LeftUpperLeg","Hips",true],["LeftLowerLeg","LeftUpperLeg",true],["LeftFoot","LeftLowerLeg",true],["LeftToes","LeftFoot",false],["RightUpperLeg","Hips",true],["RightLowerLeg","RightUpperLeg",true],["RightFoot","RightLowerLeg",true],["RightToes","RightFoot",false]];

export const UNITY_BONES: string[] = ["Chest","Head","Hips","Jaw","LeftEye","LeftFoot","LeftHand","LeftIndexDistal","LeftIndexIntermediate","LeftIndexProximal","LeftLittleDistal","LeftLittleIntermediate","LeftLittleProximal","LeftLowerArm","LeftLowerLeg","LeftMiddleDistal","LeftMiddleIntermediate","LeftMiddleProximal","LeftRingDistal","LeftRingIntermediate","LeftRingProximal","LeftShoulder","LeftThumbDistal","LeftThumbIntermediate","LeftThumbProximal","LeftToes","LeftUpperArm","LeftUpperLeg","Neck","RightEye","RightFoot","RightHand","RightIndexDistal","RightIndexIntermediate","RightIndexProximal","RightLittleDistal","RightLittleIntermediate","RightLittleProximal","RightLowerArm","RightLowerLeg","RightMiddleDistal","RightMiddleIntermediate","RightMiddleProximal","RightRingDistal","RightRingIntermediate","RightRingProximal","RightShoulder","RightThumbDistal","RightThumbIntermediate","RightThumbProximal","RightToes","RightUpperArm","RightUpperLeg","Spine","UpperChest"];

export const METAHUMAN = { count: 341, marks: ["pinky_03_bulge_l","pinky_02_bulge_l","pinky_01_bulge_l","pinky_01_mcp_l","pinky_01_palm_l","pinky_metacarpal_slide_l"] };

/**
 * What each bone DOES, so a character on one skeleton can be read on another.
 * Roles use one word each: hips, spine, chest, upper_chest, neck, head, then
 * per side (".L" / ".R"): shoulder, upper_arm, lower_arm, hand, thigh, calf,
 * foot, toes, and thumb_1..3, index_1..3, middle_1..3, ring_1..3, little_1..3.
 * Only the side-free and left names are written here; the right is the same
 * with the side swapped (see sideName).
 */
export type SkeletonKind = 'ue5' | 'ue4' | 'uefn' | 'metahuman' | 'godot' | 'unity' | 'rigify';

const FINGERS = ['thumb', 'index', 'middle', 'ring', 'little'] as const;
function ueFingers(): Record<string, string> {
  const out: Record<string, string> = {};
  for (const f of FINGERS) for (const n of [1, 2, 3]) out[`${f}_${n}.L`] = `${f === 'little' ? 'pinky' : f}_0${n}_l`;
  return out;
}
function humanoidFingers(thumb: [string, string, string]): Record<string, string> {
  const out: Record<string, string> = {};
  const parts = ['Proximal', 'Intermediate', 'Distal'];
  for (const f of FINGERS) for (const n of [1, 2, 3]) {
    const w = f === 'thumb' ? thumb[n - 1] : parts[n - 1];
    out[`${f}_${n}.L`] = `Left${f[0].toUpperCase()}${f.slice(1)}${w}`;
  }
  return out;
}
const UE_BODY = {
  hips: 'pelvis', spine: 'spine_01', neck: 'neck_01', head: 'head',
  'shoulder.L': 'clavicle_l', 'upper_arm.L': 'upperarm_l', 'lower_arm.L': 'lowerarm_l', 'hand.L': 'hand_l',
  'thigh.L': 'thigh_l', 'calf.L': 'calf_l', 'foot.L': 'foot_l', 'toes.L': 'ball_l',
};
const HUMANOID_BODY = {
  hips: 'Hips', spine: 'Spine', chest: 'Chest', upper_chest: 'UpperChest', neck: 'Neck', head: 'Head',
  'shoulder.L': 'LeftShoulder', 'upper_arm.L': 'LeftUpperArm', 'lower_arm.L': 'LeftLowerArm', 'hand.L': 'LeftHand',
  'thigh.L': 'LeftUpperLeg', 'calf.L': 'LeftLowerLeg', 'foot.L': 'LeftFoot', 'toes.L': 'LeftToes',
};
export const ROLES: Record<SkeletonKind, Record<string, string>> = {
  ue5: { ...UE_BODY, chest: 'spine_03', upper_chest: 'spine_05', ...ueFingers() },
  uefn: { ...UE_BODY, chest: 'spine_03', upper_chest: 'spine_05', ...ueFingers() },
  ue4: { ...UE_BODY, chest: 'spine_02', upper_chest: 'spine_03', ...ueFingers() },
  // MetaHuman bodies use the Unreal 5 names for the body bones.
  metahuman: { ...UE_BODY, chest: 'spine_03', upper_chest: 'spine_05', ...ueFingers() },
  godot: { ...HUMANOID_BODY, ...humanoidFingers(['Metacarpal', 'Proximal', 'Distal']) },
  unity: { ...HUMANOID_BODY, ...humanoidFingers(['Proximal', 'Intermediate', 'Distal']) },
  rigify: {
    hips: 'DEF-spine', spine: 'DEF-spine.001', chest: 'DEF-spine.002', upper_chest: 'DEF-spine.003', neck: 'DEF-spine.004', head: 'DEF-spine.006',
    'shoulder.L': 'DEF-shoulder.L', 'upper_arm.L': 'DEF-upper_arm.L', 'lower_arm.L': 'DEF-forearm.L', 'hand.L': 'DEF-hand.L',
    'thigh.L': 'DEF-thigh.L', 'calf.L': 'DEF-shin.L', 'foot.L': 'DEF-foot.L', 'toes.L': 'DEF-toe.L',
    ...Object.fromEntries(FINGERS.flatMap((f) => [1, 2, 3].map((n) => [`${f}_${n}.L`, f === 'thumb' ? `DEF-thumb.0${n}.L` : `DEF-f_${f === 'little' ? 'pinky' : f}.0${n}.L`]))),
  },
};

/** Everything Blender's Python needs, as one JSON string. */
export const SKELETON_FACTS_JSON = JSON.stringify({
  bones: { ue5: UE5_BONES, ue4: UE4_BONES, uefn: UEFN_BONES, godot: GODOT_BONES.map(([n, p]) => [n, p]) },
  required: { godot: GODOT_BONES.filter((b) => b[2]).map((b) => b[0]) },
  unity: UNITY_BONES,
  metahuman: METAHUMAN,
  roles: ROLES,
});
