import type { KnowledgePack } from './types.js';

export const RETARGET: KnowledgePack = {
  id: 'retarget',
  title: 'One clip, two skeletons',
  about: 'why a clip breaks on another skeleton (rest pose, roll, A-pose and T-pose, names, sizes, root motion), what ava_bring_clip does, and how to carry a move across in world space and bake it',
  text: `
## Why a clip does not just play on another skeleton
A clip stores **numbers per bone name**: \`pose.bones["upperarm"].rotation_quaternion\`. Those numbers are **"how far from this bone's own rest pose, in this bone's own axes"**. Nothing in them says where the arm ends up in the world. So the same numbers on a different skeleton give a different move whenever the bones differ in any of: where they point at rest, their roll, their name, or their size.

## Rest direction and roll
Tried: one clip turning a bone 90° about its own X, played on three skeletons with a bone of the same name:
- bone pointing up, roll 0: the arm ended pointing to the front (-Y);
- the same bone with roll 90°: it ended pointing to +X, sideways;
- a bone pointing along +X at rest: it ended pointing up (+Z).
Same keys, three different moves, no error. Roll alone is enough to send a move sideways.
- To compare two skeletons, in Edit Mode list each bone's \`head\`, \`tail\` and \`roll\` (or \`bone.matrix_local\` from Object Mode). Bones that match in all three take each other's keys.

## A-pose and T-pose
The arms' rest pose is part of this. A clip made on a **T-pose** skeleton (arms straight out) moves the arm from straight out. On an **A-pose** skeleton (arms about 45° down, as Unreal's mannequins are) those numbers start from somewhere else.
- Tried: keys that bring a T-pose arm straight down by the side, played on an A-pose arm of the same name, left that arm 60° away from down, pointing forward and in across the body. A clip from the wrong pose puts hands through the chest.
- Build for the skeleton the clips were made for. For Unreal that is the A-pose; the character brief says so.

## Names
Channels find bones by name, exactly (case matters).
- Tried: a clip for \`upperarm\` played on a skeleton whose bone is \`upper_arm\` moved nothing, and raised no error. The curve still says it is valid (it is checked against the skeleton it was made on, not this one).
- To find them: for each curve, \`rig.path_resolve(c.data_path)\` in try/except; the ones that fail are bones this skeleton does not have.
- Renaming bones to match is one way; but a game skeleton's names are not yours to change (see the bones pack). Unreal's are \`upperarm_l\`, Unity's and Godot's \`LeftUpperArm\` and so on: a clip between them needs a map of names, not a rename.
- The other skeleton also needs the clip's **slot** set (\`ad.action_slot\`): without it nothing plays at all (see the actions pack).

## Location, size and root motion
- **Pose location is in the bone's own axes too.** Tried: a hips bone keyed \`location (0, 0.1, 0)\` went 10 cm **up** on a skeleton whose hips point up, and 10 cm **forward** on one whose hips point forward. A bob became a lurch.
- **Location is in metres, not in proportion.** Tried: a root keyed to travel 1 m travelled 1 m on a tall skeleton and on one with legs half as long. The short legs then cover the same ground with the same number of steps: the feet slide. Hip height has the same problem: a tall clip's hips on a short body leave the feet in the air or bury them.
- **Root motion** is the travel on the root bone (Unreal's \`root\`, at the floor between the feet). It only comes across if the target has a bone of that name; otherwise the character stays on the spot and the legs walk in place. If the source has no root and keeps its travel on the hips, it plays on the spot in an engine that wants root motion.
- Scale the travel and the hip movement by the ratio of leg lengths (hip to ankle), not of total heights.

## What ava_bring_clip does for you
\`ava_bring_clip("<file>", name="Run")\` (after \`design_get_skeleton(clip=...)\` puts the file in their clips folder) is the retarget, already done properly. From its code:
- It reads the clip's skeleton in the file, stands it where the file put it, and turns it to face the front (-Y) like the character.
- **Same skeleton** (nearly all names and roles match): every bone by name.
- **Another skeleton:** matched by role (hips, spine, head, hands, feet...), arms and legs by direction, and the bones with no partner are **named** in the report. Tell the person those plainly.
- It works in **world space**: each bone's turn from **its own rest**, carried onto the partner's rest, so roll and rest direction differences cancel out. It drives the character's controls (hips, head, hands, feet, elbow and knee targets).
- **Sizes**: the legs set the scale of everything (positions from the hips and ankles, scaled by leg length); arms reach by their own length.
- **Root motion stays root motion**: the clip's root, not its hips, carries the character, scaled the same way.
- It then **thins** the keys to the fewest that stay within \`keep\` metres (1% of the height by default), and reports how many frames became how many keys.

## When it is not enough
- Fingers: a Kimodo clip has none. Use \`ava_hands\`, or \`ava_hold\` for something held.
- A contact that must be exact (hands on a staff, feet on a step) can drift by its thinning: lower \`keep\`, or fix those frames by hand.
- For a skeleton without her controls, or two rigs in the same scene, carry it across yourself **in world space** and bake:
  - The formula, per bone and frame: \`want = src_now @ src_rest.inverted() @ tgt_rest\` (all 3×3 world rotations: the armature's \`matrix_world\` times the pose bone's \`matrix\`, or the bone's \`matrix_local\` for rest). Then set the target's \`pb.matrix\` from it. Tried: on the rolled skeleton above, this sent the arm to the front, exactly where the source's went.
  - **A Copy Rotation constraint in World Space copies the absolute turn, not the change.** Tried: on a bone whose roll differs by 90°, it twisted the bone 90° even at rest. It is right only when the two bones' rest orientations match in the world.
  - **Baking:** \`anim_utils.bake_action(obj, action=None, frames=range(a, b + 1), bake_options=anim_utils.BakeOptions(...))\` with \`do_visual_keying=True\` and \`do_constraint_clear=True\` keys what the constraints produce and then removes them. Tried: it worked in the background, the baked arm moved alone afterwards, and with \`do_clean=True\` channels that did not move kept 2 keys. The new action is called "Action": rename it at once. BakeOptions takes every field by name (only_selected, do_pose, do_object, do_visual_keying, do_constraint_clear, do_parents_clear, do_clean, do_location, do_rotation, do_scale, do_bbone, do_custom_props).
  - A baked clip has a key on every frame: thin it, or let the person know it is for playing, not tuning.

## How to check
- After bringing a clip: the nine moments from the front (\`angle="front"\`), then \`ava_check_move\` with what the clip should do.
- Hands through the body at rest pose of the clip: a rest-pose mismatch (A against T).
- A limb going the right amount the wrong way: roll.
- A part frozen while the rest moves: a name with no partner.
- Feet sliding or floating: size and root motion; CHECK THESE names a sliding foot.
- Compare world directions, not numbers: \`(rig.matrix_world.to_3x3() @ (pb.tail - pb.head)).normalized()\` on both skeletons at the same frame.

## The manual
https://docs.blender.org/manual/en/5.3/animation/armatures/bones/editing/bone_roll.html
https://docs.blender.org/manual/en/5.3/animation/constraints/transform/copy_rotation.html
https://docs.blender.org/manual/en/5.3/editors/nla/editing/strip.html
https://docs.blender.org/manual/en/5.3/animation/actions.html
https://docs.blender.org/manual/en/5.3/files/import_export/bvh.html
`,
  checks: String.raw`
fresh()
from bpy_extras import anim_utils
sc = bpy.context.scene; vl = bpy.context.view_layer
def rig(name, x, bones):
    arm = bpy.data.objects.new(name, bpy.data.armatures.new(name)); sc.collection.objects.link(arm); vl.objects.active = arm
    arm.location = (x, 0, 0)
    bpy.ops.object.mode_set(mode='EDIT')
    for n, h, t, r in bones:
        b = arm.data.edit_bones.new(n); b.head = h; b.tail = t; b.roll = r
    bpy.ops.object.mode_set(mode='OBJECT'); return arm
def dirw(R, n='upperarm'):
    p = R.pose.bones[n]; return (R.matrix_world.to_3x3() @ (p.tail - p.head)).normalized()
def play(R, act):
    ad = R.animation_data_create(); ad.action = act; ad.action_slot = act.slots[0]
def at(f):
    sc.frame_set(f - 1 if f > 1 else f + 1); sc.frame_set(f); vl.update()
near = lambda v, w: (Vector(v) - Vector(w)).length < 1e-3
A = rig('A', 0, [('upperarm', (0, 0, 1), (0, 0, 2), 0)])
B = rig('B', 3, [('upperarm', (0, 0, 1), (0, 0, 2), math.radians(90))])
C = rig('C', 6, [('upperarm', (0, 0, 1), (1, 0, 1), 0)])
D = rig('D', 9, [('upper_arm', (0, 0, 1), (0, 0, 2), 0)])
act = bpy.data.actions.new('Lift'); A.animation_data_create().action = act
pa = A.pose.bones['upperarm']; pa.keyframe_insert('rotation_quaternion', frame=1)
pa.rotation_quaternion = Quaternion((1, 0, 0), math.radians(90)); pa.keyframe_insert('rotation_quaternion', frame=11)
for R in (B, C, D): play(R, act)
at(11)
check('roll 0, up: ends to the front', near(dirw(A), (0, -1, 0)), tuple(dirw(A)))
check('roll 90: same keys end sideways +X', near(dirw(B), (1, 0, 0)), tuple(dirw(B)))
check('bone along +X: same keys end up', near(dirw(C), (0, 0, 1)), tuple(dirw(C)))
pd = D.pose.bones['upper_arm']
check('other bone name: nothing moves', near(D.matrix_world @ pd.tail, (9, 0, 2)))
fc = act.layers[0].strips[0].channelbags[0].fcurves[0]
try:
    D.path_resolve(fc.data_path); ok = True
except Exception:
    ok = False
check('path does not resolve on the other skeleton', not ok)
check('curve still says valid', fc.is_valid)
# world-space delta onto B
B.animation_data.action = None; pbB = B.pose.bones['upperarm']; pbB.rotation_quaternion = (1, 0, 0, 0); vl.update()
restA = (A.matrix_world @ A.data.bones['upperarm'].matrix_local).to_3x3()
restB = (B.matrix_world @ B.data.bones['upperarm'].matrix_local).to_3x3()
want = (A.matrix_world @ pa.matrix).to_3x3() @ restA.inverted() @ restB
m = pbB.matrix.copy(); pbB.matrix = Matrix.Translation(m.translation) @ (B.matrix_world.to_3x3().inverted() @ want).to_4x4(); vl.update()
check('world delta carries the move across roll', near(dirw(B), (0, -1, 0)), tuple(dirw(B)))
# Copy Rotation world copies absolute turn
pbB.rotation_quaternion = (1, 0, 0, 0); A.animation_data.action = None; pa.rotation_quaternion = (1, 0, 0, 0)
c = pbB.constraints.new('COPY_ROTATION'); c.target = A; c.subtarget = 'upperarm'; vl.update()
z = (B.matrix_world.to_3x3() @ pbB.matrix.to_3x3()).col[2]
check('world Copy Rotation twists a rolled bone at rest', near(z, (0, -1, 0)) and near(B.data.bones['upperarm'].matrix_local.col[2][:3], (1, 0, 0)), tuple(z))
pbB.constraints.remove(c)
# T-pose clip on an A-pose arm
d = math.radians(45)
T = rig('T', 0, [('upperarm', (0.2, 0, 1.5), (0.7, 0, 1.5), 0)])
AP = rig('AP', 3, [('upperarm', (0.2, 0, 1.5), (0.2 + 0.5 * math.cos(d), 0, 1.5 - 0.5 * math.sin(d)), 0)])
down = bpy.data.actions.new('Down'); T.animation_data_create().action = down
p = T.pose.bones['upperarm']; rt = T.data.bones['upperarm'].matrix_local.to_3x3()
p.rotation_quaternion = (rt.inverted() @ Matrix.Rotation(math.radians(90), 3, 'Y') @ rt).to_quaternion(); p.keyframe_insert('rotation_quaternion', frame=1)
play(AP, down); at(1)
check('T-pose: arm down by the side', near(dirw(T), (0, 0, -1)), tuple(dirw(T)))
ang = math.degrees(dirw(AP).angle(Vector((0, 0, -1))))
check('A-pose, same keys: 60 deg off, forward and inward', abs(ang - 60) < 0.5 and dirw(AP).y < -0.5 and dirw(AP).x < 0, (ang, tuple(dirw(AP))))
# hips location in bone axes
H1 = rig('H1', 0, [('hips', (0, 0, 1), (0, 0, 1.2), 0)]); H2 = rig('H2', 3, [('hips', (0, 0, 1), (0, -0.2, 1), 0)])
bob = bpy.data.actions.new('Bob'); H1.animation_data_create().action = bob
ph = H1.pose.bones['hips']; ph.location = (0, 0.1, 0); ph.keyframe_insert('location', frame=1)
play(H2, bob); at(1)
check('hips up: location y moves up', near(H1.pose.bones['hips'].head, (0, 0, 1.1)))
check('hips forward: same key moves forward', near(H2.pose.bones['hips'].head, (0, -0.1, 1.0)))
# metres, not proportion
TALL = rig('Tall', 0, [('root', (0, 0, 0), (0, -0.2, 0), 0), ('thigh', (0, 0, 1), (0, 0, 0.5), 0)])
SHORT = rig('Short', 3, [('root', (0, 0, 0), (0, -0.2, 0), 0), ('thigh', (0, 0, 0.5), (0, 0, 0.25), 0)])
for R in (TALL, SHORT):
    vl.objects.active = R; bpy.ops.object.mode_set(mode='EDIT'); R.data.edit_bones['thigh'].parent = R.data.edit_bones['root']; bpy.ops.object.mode_set(mode='OBJECT')
go = bpy.data.actions.new('Go'); TALL.animation_data_create().action = go
pr = TALL.pose.bones['root']; pr.keyframe_insert('location', frame=1); pr.location = (0, 1, 0); pr.keyframe_insert('location', frame=25)
play(SHORT, go); at(25)
tt = (TALL.matrix_world @ TALL.pose.bones['thigh'].head - Vector((0, 0, 1))); ts = (SHORT.matrix_world @ SHORT.pose.bones['thigh'].head - Vector((3, 0, 0.5)))
check('root travel is metres on both sizes', abs(tt.length - 1) < 1e-3 and abs(ts.length - 1) < 1e-3, (tt.length, ts.length))
# bake a constraint to keys
S = rig('S', 0, [('arm', (0, 0, 1), (0, 0, 2), 0)]); BB = rig('BB', 3, [('Arm', (0, 0, 1), (0, 0, 2), 0)])
a = bpy.data.actions.new('Lift2'); S.animation_data_create().action = a; ps = S.pose.bones['arm']
ps.keyframe_insert('rotation_quaternion', frame=1); ps.rotation_quaternion = Quaternion((1, 0, 0), math.radians(90)); ps.keyframe_insert('rotation_quaternion', frame=11)
cc = BB.pose.bones['Arm'].constraints.new('COPY_ROTATION'); cc.target = S; cc.subtarget = 'arm'
vl.objects.active = BB
opts = anim_utils.BakeOptions(only_selected=False, do_pose=True, do_object=False, do_visual_keying=True, do_constraint_clear=True, do_parents_clear=False, do_clean=True, do_location=False, do_rotation=True, do_scale=False, do_bbone=False, do_custom_props=False)
res = anim_utils.bake_action(BB, action=None, frames=range(1, 12), bake_options=opts)
check('bake_action makes an action called Action', res is not None and res.name.startswith('Action'), getattr(res, 'name', None))
check('bake cleared the constraint', len(BB.pose.bones['Arm'].constraints) == 0)
S.animation_data.action = None; ps.rotation_quaternion = (1, 0, 0, 0); at(11)
check('baked bone moves alone', near(dirw(BB, 'Arm'), (0, -1, 0)), tuple(dirw(BB, 'Arm')))
n = sorted(len(f.keyframe_points) for f in anim_utils.action_get_channelbag_for_slot(res, BB.animation_data.action_slot).fcurves)
check('do_clean: still channels keep 2 keys, moving ones every frame', n == [2, 2, 11, 11], n)
`,
};
