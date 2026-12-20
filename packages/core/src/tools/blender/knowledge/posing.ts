import type { KnowledgePack } from './types.js';

export const POSING: KnowledgePack = {
  id: 'posing',
  title: 'Posing and rotation',
  about: 'pose versus rest, matrix_basis, matrix and world space, quaternion and Euler, why keys spin the long way, gimbal lock, mirroring a pose, pointing a bone at a place',
  text: `
## A pose is measured from the rest pose
Every number on a pose bone (location, rotation, scale) says how far the bone is from its rest pose, in the bone's own axes. All zero (and scale 1) is the rest pose. That is why "rotate X by 30°" bends two bones differently when their rolls differ (see the bones pack).

## Three matrices: which is which
- \`pb.matrix_basis\`: the pose numbers only, as a matrix. Identity at rest, even when the bone lies along Z far from the origin (tried).
- \`pb.matrix\`: where the bone really is, after its parents and constraints, in **armature space** (the rig object's own space). \`pb.head\` and \`pb.tail\` are in the same space.
- World: \`arm.matrix_world @ pb.matrix\`, and \`arm.matrix_world @ pb.tail\` for a point. Tried: with the rig object turned 90°, \`pb.tail\` still read (0, -2, 0) while the world tail was (2, 0, 0). Forget \`matrix_world\` and every "where is the hand" answer is wrong as soon as the rig moves.
- \`arm.convert_space(pose_bone=pb, matrix=M, from_space='POSE', to_space='LOCAL')\` turns one into another. Tried: POSE to LOCAL of \`pb.matrix\` gave exactly \`matrix_basis\`; POSE to WORLD gave exactly \`arm.matrix_world @ pb.matrix\`.
- You can SET \`pb.matrix\`: Blender works out the pose numbers for you, in the bone's own rotation mode (tried: on an Euler bone it wrote \`rotation_euler\`). This is the clean way to put a bone somewhere from a script.
- After any change, \`bpy.context.view_layer.update()\` before you read \`pb.matrix\`, \`pb.head\` or \`pb.tail\`: they are stale until then.

## Rotation modes: the value you set must be the mode the bone uses
A new pose bone is in \`'QUATERNION'\` mode (tried). Its rotation lives in \`rotation_quaternion\` (w, x, y, z). \`rotation_euler\` is a separate set of numbers that the bone IGNORES while it is in quaternion mode.
- Tried: \`rotation_euler = (90°, 0, 0)\` on a quaternion bone moved nothing. Keying it made three \`rotation_euler\` F-curves, and the bone still did not move on any frame. A clip like that plays as a statue, and nothing warns you.
- Switching \`rotation_mode\` CONVERTS the current rotation into the new mode and overwrites the old values there. Tried: a bone at 90° Euler switched to quaternion read (0.707, 0.707, 0, 0); and the 90° Euler value set while in quaternion mode was wiped to 0 when the mode was switched to XYZ.
- So: decide the mode first, then set and key the matching property: \`rotation_quaternion\` for \`'QUATERNION'\`, \`rotation_euler\` for \`'XYZ'\` and the other Euler orders. Check with \`pb.rotation_mode\` before keying.
- Game exporters and engines use quaternions inside; keep the rig's bones in quaternion unless an Euler curve really helps you edit.

## Why keys spin the long way, and how to stop it
Blender interpolates each number of a rotation on its own, in Euler AND in quaternion. Neither takes the short way by itself. Tried, a bone turned about Z between two keys:
- Euler 0° to 270°: halfway it had turned 135°: the long three-quarter turn, not the short 90° back.
- The same two orientations as quaternions from \`.to_quaternion()\`: also 135° halfway. The long way too.
- Euler 170° to -170° (only 20° apart): halfway it swung right back to 0°: a 340° spin. The quaternion pair did the same.
The fix is to make each key **compatible** with the one before it, before you key it:
- Quaternion: \`q.make_compatible(prev)\`. Tried: then 170° to -170° passed through 180°, the short way.
- Euler: \`e.make_compatible(prev)\` turns -170° into 190° next to 170° (tried), and the turn is short.
When you write keys in a loop, keep the last rotation and make every new one compatible with it. A quaternion and its negative are the same pose, so a sign flip between keys is invisible on the frame and a spin in between.

## Gimbal lock (Euler only)
An Euler rotation is three turns in an order: in \`'XYZ'\`, X first, then Y, then Z. When the middle one (Y in XYZ) reaches 90°, the first and last axes line up and one axis is lost. Tried: in XYZ with Y = 90°, X = 30° gave exactly the same orientation as Z = -30°. At Y = 45° they differed. The manual: this "can cause discontinuous interpolations when animating". If a bone must turn near 90° on its middle axis, use quaternion, or pick an Euler order whose middle axis is the one that turns least.

## Mirroring a pose
Mirroring needs mirrored bones: heads mirrored in X and rolls opposite (tried: Armature ‣ Symmetrize, \`bpy.ops.armature.symmetrize()\`, made \`_r\` bones from \`_l\` ones with rolls 25° and -10° becoming -25° and 10°). Then:
- **Copy and Paste Flipped** works from a script (tried): select the source bones (\`pb.select = True\`; in 5.3 \`Bone\` has no \`select\`, \`PoseBone\` has), \`bpy.ops.pose.copy()\`, then \`bpy.ops.pose.paste(flipped=True, selected_mask=False)\`. Bones are matched by flipped name. The right arm landed exactly on the mirror of the left.
- **By hand**, from a bone to \`bpy.utils.flip_name\` of it: location \`(-x, y, z)\`, quaternion \`(w, x, -y, -z)\`, Euler \`(x, -y, -z)\`. Tried: exact for all three. The obvious guess, flipping the location as \`(x, -y, -z)\`, missed by 12 cm.
- Bones without a side (spine, head) mirror onto themselves with the same rule.

## Pointing a bone at a place
To point a bone's Y axis (its length) at a world position:
\`\`\`
t = arm.matrix_world.inverted() @ Vector(target)   # into armature space
M = pb.matrix.copy(); head = M.translation.copy()
turn = Vector(M.col[1][:3]).rotation_difference(t - head)
N = (turn.to_matrix() @ M.to_3x3()).to_4x4(); N.translation = head
pb.matrix = N
bpy.context.view_layer.update()
\`\`\`
Tried: with the rig moved and turned 30°, the bone pointed at the target exactly. In a chain, do the **parent first, update, then the child**. Tried: setting both before an update, in either order, left the child pointing about 43° away from its target. For a bone that should keep pointing at something while it moves, a Damped Track constraint does it live (the IK and constraints pack).

## How to check
- Where a bone really is: \`arm.matrix_world @ pb.head\`, \`arm.matrix_world @ pb.tail\` after an update.
- Its rotation from rest, in its own axes: \`pb.matrix_basis.to_quaternion()\`.
- Mode matches the keys: \`{fc.data_path.split('.')[-1] for fc in curves if pb.name in fc.data_path}\` against \`pb.rotation_mode\`.
- A clip that spins: sample the bone's direction at every frame (\`scene.frame_set(f)\`) and look for a big jump between neighbours.
- With ava_ helpers: ava_show_motion() and ava_check_move() look at a whole clip.

## The manual
https://docs.blender.org/manual/en/5.3/advanced/appendices/rotations.html
https://docs.blender.org/manual/en/5.3/animation/armatures/posing/editing/copy_paste.html
https://docs.blender.org/manual/en/5.3/animation/armatures/posing/introduction.html
https://docs.blender.org/manual/en/5.3/animation/armatures/bones/editing/naming.html
`,
  checks: String.raw`
fresh()
vl = bpy.context.view_layer; sc = bpy.context.scene
arm = bpy.data.objects.new('Rig', bpy.data.armatures.new('Rig'))
sc.collection.objects.link(arm); vl.objects.active = arm
bpy.ops.object.mode_set(mode='EDIT')
a = arm.data.edit_bones.new('upper'); a.head = (0, 0, 0); a.tail = (0, 0, 1)
b = arm.data.edit_bones.new('lower'); b.head = (0, 0, 1); b.tail = (0, 0, 2); b.parent = a; b.use_connect = True
bpy.ops.object.mode_set(mode='POSE')
pu, pl = arm.pose.bones['upper'], arm.pose.bones['lower']
near = lambda A, B, e=1e-5: max(abs(x - y) for r1, r2 in zip(A, B) for x, y in zip(r1, r2)) < e
check('new pose bone is quaternion', pl.rotation_mode == 'QUATERNION')
pu.rotation_quaternion = Quaternion((1, 0, 0), math.radians(90)); vl.update()
check('matrix_basis is identity at rest even off the origin', pl.matrix_basis == Matrix.Identity(4) and not near(pl.matrix, Matrix.Identity(4)))
check('child carried in armature space', (pl.tail - Vector((0, -2, 0))).length < 1e-4, tuple(pl.tail))
check('convert_space POSE to LOCAL is matrix_basis', near(arm.convert_space(pose_bone=pl, matrix=pl.matrix, from_space='POSE', to_space='LOCAL'), pl.matrix_basis))
arm.rotation_euler = (0, 0, math.radians(90)); vl.update()
check('object rotation does not change pb.tail', (pl.tail - Vector((0, -2, 0))).length < 1e-4)
check('world tail needs matrix_world', ((arm.matrix_world @ pl.tail) - Vector((2, 0, 0))).length < 1e-4, tuple(arm.matrix_world @ pl.tail))
check('convert_space POSE to WORLD is matrix_world @ matrix', near(arm.convert_space(pose_bone=pl, matrix=pl.matrix, from_space='POSE', to_space='WORLD'), arm.matrix_world @ pl.matrix))
arm.rotation_euler = (0, 0, 0); pu.rotation_quaternion = (1, 0, 0, 0); vl.update()
# Euler values on a quaternion bone do nothing, even keyed.
pl.rotation_euler = (math.radians(90), 0, 0); vl.update()
check('rotation_euler ignored on a quaternion bone', (pl.tail - Vector((0, 0, 2))).length < 1e-6)
pl.keyframe_insert('rotation_euler', frame=1); sc.frame_set(1)
fcs = arm.animation_data.action.layers[0].strips[0].channelbags[0].fcurves
check('keying it makes rotation_euler curves', len([f for f in fcs if f.data_path.endswith('rotation_euler')]) == 3)
check('keyed euler on a quaternion bone still moves nothing', (pl.tail - Vector((0, 0, 2))).length < 1e-6)
pl.rotation_mode = 'XYZ'
check('switching mode converts and overwrites the euler value', abs(pl.rotation_euler.x) < 1e-6, tuple(pl.rotation_euler))
pl.rotation_euler = (math.radians(90), 0, 0); pl.rotation_mode = 'QUATERNION'
check('switching to quaternion converts the rotation', (Vector(pl.rotation_quaternion) - Vector((0.7071, 0.7071, 0, 0))).length < 1e-3, tuple(pl.rotation_quaternion))

# Interpolation: each number on its own, in both modes.
fresh()
vl = bpy.context.view_layer; sc = bpy.context.scene
arm = bpy.data.objects.new('Rig', bpy.data.armatures.new('Rig'))
sc.collection.objects.link(arm); vl.objects.active = arm
bpy.ops.object.mode_set(mode='EDIT')
e = arm.data.edit_bones.new('b'); e.head = (0, 0, 0); e.tail = (0, 1, 0)
bpy.ops.object.mode_set(mode='POSE')
pb = arm.pose.bones['b']
def turned_at_mid(mode, v0, v1):
    arm.animation_data_clear(); pb.rotation_mode = mode
    prop = 'rotation_quaternion' if mode == 'QUATERNION' else 'rotation_euler'
    setattr(pb, prop, v0); pb.keyframe_insert(prop, frame=1)
    setattr(pb, prop, v1); pb.keyframe_insert(prop, frame=11)
    sc.frame_set(6); vl.update()
    d = Vector(pb.matrix.col[1][:3])
    return round((math.degrees(math.atan2(d.y, d.x)) - 90) % 360, 1)
z = lambda deg: Euler((0, 0, math.radians(deg)))
check('euler 0 to 270: 135 halfway (long way)', turned_at_mid('XYZ', z(0), z(270)) == 135.0)
check('quaternion 0 to 270: also 135 halfway', turned_at_mid('QUATERNION', z(0).to_quaternion(), z(270).to_quaternion()) == 135.0)
check('euler 170 to -170 swings back through 0', turned_at_mid('XYZ', z(170), z(-170)) == 0.0)
q0, q1 = z(170).to_quaternion(), z(-170).to_quaternion()
check('raw quaternion 170 to -170 also through 0', turned_at_mid('QUATERNION', q0, q1) == 0.0)
q1.make_compatible(q0)
check('make_compatible quaternion: short way through 180', turned_at_mid('QUATERNION', q0, q1) == 180.0)
e1 = z(-170); e1.make_compatible(z(170))
check('make_compatible euler: -170 becomes 190', abs(math.degrees(e1.z) - 190) < 1e-3)
check('compatible euler goes the short way', turned_at_mid('XYZ', z(170), e1) == 180.0)
A = Euler((math.radians(30), math.radians(90), 0)).to_matrix()
check('gimbal lock: Y 90, X 30 equals Z -30', near(A, Euler((0, math.radians(90), math.radians(-30))).to_matrix()))
check('no lock at Y 45', not near(Euler((math.radians(30), math.radians(45), 0)).to_matrix(), Euler((0, math.radians(45), math.radians(-30))).to_matrix(), 0.1))

# Mirroring.
fresh()
vl = bpy.context.view_layer; sc = bpy.context.scene
arm = bpy.data.objects.new('Rig', bpy.data.armatures.new('Rig'))
sc.collection.objects.link(arm); vl.objects.active = arm; arm.select_set(True)
bpy.ops.object.mode_set(mode='EDIT')
E = arm.data.edit_bones
sp = E.new('spine'); sp.head = (0, 0, 1); sp.tail = (0, 0, 1.5)
ul = E.new('upperarm_l'); ul.head = (0.2, 0, 1.4); ul.tail = (0.5, 0.05, 1.3); ul.parent = sp; ul.roll = math.radians(25)
ll = E.new('lowerarm_l'); ll.head = ul.tail.copy(); ll.tail = (0.8, 0, 1.3); ll.parent = ul; ll.use_connect = True; ll.roll = math.radians(-10)
bpy.ops.armature.select_all(action='SELECT'); bpy.ops.armature.symmetrize(direction='POSITIVE_X')
rolls = {x.name: round(math.degrees(x.roll), 1) for x in E}
check('symmetrize makes mirrored bones with opposite rolls', rolls.get('upperarm_r') == -25.0 and rolls.get('lowerarm_r') == 10.0, rolls)
bpy.ops.object.mode_set(mode='POSE')
P = arm.pose.bones
mir = lambda p, q: (Vector((-p.x, p.y, p.z)) - q).length
def pose_left():
    for n in ('upperarm_r', 'lowerarm_r'): P[n].rotation_quaternion = (1, 0, 0, 0); P[n].location = (0, 0, 0)
    P['upperarm_l'].rotation_quaternion = Quaternion(Vector((0.3, 0.5, 0.8)).normalized(), 0.9)
    P['upperarm_l'].location = (0.05, 0.02, -0.03)
    P['lowerarm_l'].rotation_quaternion = Quaternion((1, 0, 0), 0.7); vl.update()
pose_left()
for n in ('upperarm_l', 'lowerarm_l'):
    s, d = P[n], P[bpy.utils.flip_name(n)]; q = s.rotation_quaternion; l = s.location
    d.rotation_quaternion = (q.w, q.x, -q.y, -q.z); d.location = (-l.x, l.y, l.z)
vl.update()
check('mirror by hand: quaternion (w,x,-y,-z), location (-x,y,z)', mir(P['lowerarm_l'].tail, P['lowerarm_r'].tail) < 1e-5 and mir(P['upperarm_l'].head, P['upperarm_r'].head) < 1e-5)
l = P['upperarm_l'].location; P['upperarm_r'].location = (l.x, -l.y, -l.z); vl.update()
wrong = mir(P['lowerarm_l'].tail, P['lowerarm_r'].tail)
check('flipping location as (x,-y,-z) is wrong', abs(wrong - 0.123) < 0.005, wrong)
for n in ('upperarm_l', 'lowerarm_l', 'upperarm_r', 'lowerarm_r'): P[n].rotation_mode = 'XYZ'; P[n].location = (0, 0, 0); P[n].rotation_euler = (0, 0, 0)
P['upperarm_l'].rotation_euler = (0.4, -0.3, 0.6); P['lowerarm_l'].rotation_euler = (0.7, 0.2, -0.1)
for n in ('upperarm_l', 'lowerarm_l'):
    r = P[n].rotation_euler; P[bpy.utils.flip_name(n)].rotation_euler = (r.x, -r.y, -r.z)
vl.update()
check('mirror by hand: euler (x,-y,-z)', mir(P['lowerarm_l'].tail, P['lowerarm_r'].tail) < 1e-5)
for n in ('upperarm_l', 'lowerarm_l', 'upperarm_r', 'lowerarm_r'): P[n].rotation_mode = 'QUATERNION'
pose_left()
check('Bone has no select in 5.3, PoseBone has', not hasattr(arm.data.bones['spine'], 'select') and hasattr(P['spine'], 'select'))
for p in P: p.select = p.name.endswith('_l')
bpy.ops.pose.copy(); bpy.ops.pose.paste(flipped=True, selected_mask=False); vl.update()
check('copy then paste flipped mirrors the pose', mir(P['lowerarm_l'].tail, P['lowerarm_r'].tail) < 1e-5)

# Pointing bones at world positions.
fresh()
vl = bpy.context.view_layer; sc = bpy.context.scene
arm = bpy.data.objects.new('Rig', bpy.data.armatures.new('Rig'))
sc.collection.objects.link(arm); vl.objects.active = arm
arm.location = (1, 2, 0); arm.rotation_euler = (0, 0, math.radians(30))
bpy.ops.object.mode_set(mode='EDIT')
a = arm.data.edit_bones.new('upper'); a.head = (0, 0, 1); a.tail = (0, 0, 1.5)
b = arm.data.edit_bones.new('lower'); b.head = (0, 0, 1.5); b.tail = (0, 0, 2); b.parent = a; b.use_connect = True
bpy.ops.object.mode_set(mode='POSE')
P = arm.pose.bones
def aim(pb, target):
    t = arm.matrix_world.inverted() @ Vector(target)
    M = pb.matrix.copy(); head = M.translation.copy()
    turn = Vector(M.col[1][:3]).rotation_difference(t - head)
    N = (turn.to_matrix() @ M.to_3x3()).to_4x4(); N.translation = head
    pb.matrix = N
def off(pb, target):
    d = (arm.matrix_world.to_3x3() @ Vector(pb.matrix.col[1][:3])).normalized()
    return (d - (Vector(target) - arm.matrix_world @ pb.head).normalized()).length
T1, T2 = (1.5, 1.0, 1.2), (0.5, 1.5, 0.3)
aim(P['upper'], T1); vl.update(); aim(P['lower'], T2); vl.update()
check('parent, update, child: both point right', off(P['upper'], T1) < 1e-5 and off(P['lower'], T2) < 1e-5)
for p in P: p.rotation_quaternion = (1, 0, 0, 0)
vl.update(); aim(P['upper'], T1); aim(P['lower'], T2); vl.update()
check('no update between: child is off', off(P['lower'], T2) > 0.5, off(P['lower'], T2))
for p in P: p.rotation_quaternion = (1, 0, 0, 0)
P['upper'].rotation_mode = 'XYZ'; P['upper'].rotation_euler = (0, 0, 0); vl.update()
aim(P['upper'], T1); vl.update()
check('setting pb.matrix writes rotation_euler on an Euler bone', off(P['upper'], T1) < 1e-5 and P['upper'].rotation_euler.x > 1.0, tuple(P['upper'].rotation_euler))
`,
};
