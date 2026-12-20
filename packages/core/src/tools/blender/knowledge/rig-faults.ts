import type { KnowledgePack } from './types.js';

export const RIG_FAULTS: KnowledgePack = {
  id: 'rig-faults',
  title: 'Symptom to cause: rigs and animation',
  about: 'fault finding: a mesh that stretches when posed, sweet-wrapper twists, knees that flip, sliding feet, loops that pop, clips that do nothing, parts that do not follow, exports with one clip',
  text: `
## How to use this
Find the symptom, check the likely causes in order, confirm each in Python before you change anything, then fix. Causes marked "tried" were reproduced in Blender 5.3; the rest is advice. After \`bpy.context.view_layer.update()\`, read a deformed mesh with \`ob.evaluated_get(bpy.context.evaluated_depsgraph_get()).data.vertices\`, in the world with \`ob.matrix_world @ v.co\`.

## The mesh stretches or explodes when posed
**1. Moved twice: parented to a bone AND an Armature modifier.**
- Tried: a point that should land at (0, -1, 1) when its bone turned 90° went to (0, 0, 0): the bone carried the object, and the modifier moved its vertices again.
- Confirm: \`ob.parent_type == 'BONE'\` and an ARMATURE modifier on the same object.
- Fix: one or the other. A rigid part (a helmet, a sword) is parented to the bone with no modifier and no weights. A skinned mesh has the modifier and is parented to the armature **object** (\`parent_type 'OBJECT'\`); tried, that combination moves it once and correctly.

**2. Scale on the armature object, especially uneven scale.**
- Tried: armature at scale (1, 1, 3); a 3 m upright limb turned 90° became 1 m long. Uneven scale squashes and stretches every bone that turns. Even scale (2, 2, 2) doubles every pose location (bones pack).
- Confirm: \`arm.scale\`, \`arm.rotation_euler\`, and the same on the mesh; all should be 1 and 0.
- Fix: apply scale and rotation (Object ‣ Apply ‣ All Transforms) **before** rigging. Do it before any clip exists: keys made at the old scale were made for it.

**3. Weights pulled by a far bone.** One vertex with a little weight on a far bone stretches into a spike. Confirm: list a stray vertex's groups and weights (\`[(ob.vertex_groups[g.group].name, g.weight) for g in v.groups]\`). Fix: remove that group from it, or normalise weights.

## The forearm twists like a sweet wrapper
**Cause: one bone takes the whole twist, and the skin between two bones blends their positions.** The Armature modifier mixes vertex positions linearly, so a ring of skin weighted half to each bone shrinks as one bone twists.
- Tried, a ring of radius 0.10 at the wrist, half on each bone: twist 90°, radius 0.071; twist 180°, radius 0 (it collapsed to a point).
- Fix 1: \`mod.use_deform_preserve_volume = True\` (dual quaternion). Tried: radius stayed 0.10 at 90° and 180°. It can bulge at bends; look.
- Fix 2: **twist bones**. Split the forearm's twist over two or three bones (game skeletons have \`lowerarm_twist_01_l\` and the like), so no blend spans more than about 90°.
- **An elbow only bends.** The palm's turn belongs along the forearm: none at the elbow, about half at the middle twist bone, all of it at the one nearest the wrist. Tried on Unreal's Quinn with the palm turned 135°: the whole turn at the elbow squashed 3.8% of the forearm's faces to under half their size and pinched the elbow like a knot; along the twist bones, 1%; with the shoulder helping as well, 0.5%.
- **A forearm turns about 90° each way from its middle** (elbow bent, thumb on top). Further than that the shoulder turns the arm and the elbow swings; keying more at the wrist only wrings it.
- **The same wringing happens at every joint of a limb**, and the cure is the same: let the joint above take the turn. Upper arm: about 85° about its own length, then bring the elbow round (an arm raised to the face with the elbow still aimed back is the usual fault; tried on Quinn, 127° knotted the shoulder). Thigh: about 45°, then turn the whole body. A knee only bends. A foot turned out takes its knee with it.
- Characters with Ava's controls do this by themselves: \`palm\` turns the hand, and the twist bones and then the elbow and shoulder follow. Never key a turn on \`lowerarm\` or \`TGT_lower_arm\` to turn a palm. "The forearm is wrung" in a check names the joint that took too much.
- Also check **roll**: a forearm whose roll is off makes "turn the palm" a twist about the wrong axis. List rolls in Edit Mode (bones pack).

## A knee or elbow bends sideways or flips
**1. The pole angle.** With an IK pole target in front of the knee, the knee points at the pole only when \`pole_angle\` suits the bones' roll.
- Tried, leg bones with roll 0 and the pole in front: \`pole_angle\` -90° put the knee forward, 0° put it out to the side (-X), 90° backwards, 180° the other side. With roll 90°, \`pole_angle\` 0° put it forward.
- Confirm: pose the leg bent and read the knee's head; it should be on the pole's side.
- Fix: try 0, 90, -90, 180 and keep the one that points the joint at the pole. Never leave it at a value that "nearly" works.

**2. No pole, and the rest pose decides.** Without a pole, IK bends the way the joint is bent at rest.
- Tried: rest knee a touch forward, it bent forward; a touch back, it bent backwards; **dead straight, it did not bend at all**.
- Fix: give elbows and knees a small bend at rest, in the right direction (elbow back, knee forward), and a pole.

**3. A flip as the target passes the pole's line**, or a pole placed between the hip and the foot: keep poles well in front of knees and behind elbows, about one limb length away.

## The feet slide
**Cause: the foot's movement on the ground does not cancel the body's travel exactly.**
- Tried: a body travelling 1 m at an even (LINEAR) speed, with a planted foot keyed to go back 1 m under it. With LINEAR keys the foot stayed put in the world; with the default BEZIER keys on the foot it slid up to 0.10 m, because Bezier eases and the body does not.
- Confirm: sample the foot bone's world position over its contact frames; it should not move more than about a centimetre. CHECK THESE says "A foot slides while it is on the ground".
- Fix: same interpolation and timing for the body's travel and the planted foot; in \`ava_move\`, \`even=[("foot_l", from_s, to_s)]\` moves the foot at one speed for those seconds. For an on-the-spot clip, a foot on the ground goes back at exactly the speed the engine will move the character.
- The other cause is size: a clip from a longer-legged skeleton covers too much ground (retarget pack).

## A loop pops
**Cause: the last key differs from the first, on some curve.**
- Tried: a curve looping with the Cycles modifier from 0 to 0.2 jumped 0.2 in a single frame at the seam.
- Confirm: \`[(c.data_path, c.array_index) for c in bag.fcurves if abs(c.evaluate(first) - c.evaluate(last)) > 1e-4]\`.
- Fix: copy the first pose's values to the last key on every curve, and put a CYCLES modifier on each (actions pack: without it the loop also stalls at the seam).
- A walk that travels will not match at the seam by design if the travel is in the clip: keep the travel on the root as root motion, or take it out for an on-the-spot loop. The report says which it is.
- A quaternion and its negative are the same turn, but not the same keys. Tried: a bone keyed 20° at the first frame and the negative of that at the last held still, except at the one frame where the values passed through zero, where the bone broke away for a frame. Keep each key's sign the same as the one before it (if \`q.dot(prev) < 0\`, use \`-q\`).

## A clip does nothing, or stopped working
**1. After a rename.** Tried: renaming a bone fixed the active clip and clips on NLA tracks; a clip on neither kept the old name and moved nothing. Confirm: \`rig.path_resolve(c.data_path)\` fails. Fix: \`ad.fix_paths_rename_all(prefix="pose.bones", old_name=..., new_name=...)\` with that clip assigned, or \`ava_rename_bone\`. If the clip was played while broken, the mended path still did nothing until the action was assigned again (tried): \`ad.action = None\`, then the action and its slot back.
**2. No slot.** Tried: an action given to another object left \`ad.action_slot\` None and nothing played. Fix: \`ad.action_slot = act.slots[0]\` (or the right one).
**3. The wrong rotation channel.** Tried: \`rotation_euler\` keys on a bone in QUATERNION mode moved nothing. Fix: key what \`pb.rotation_mode\` says.
**4. Keys that hold one value.** Confirm: each curve's min and max.
**5. A track or the active action covers it.** An active action and higher NLA tracks win; a muted track plays nothing.

## A part does not follow its bone
- **Vertex group name ≠ bone name.** Names must match exactly. Tried: a group called \`Arm\` for a bone \`arm\` did not follow at all.
- **No weight.** Tried: a vertex in the right group with weight 0 stayed put. Automatic weights can leave a thin or far part with none.
- **The bone does not deform.** Tried: \`bone.use_deform = False\` and the skin stayed put.
- **The modifier has no armature**: tried, \`mod.object = None\` and nothing moved.
- **The part is not skinned at all**: a separate object (an eye, a buckle) needs its own modifier and weights, or bone parenting.
- Confirm in one go: for the mesh, \`[m.object for m in ob.modifiers if m.type == 'ARMATURE']\`, the group names that are not bones (\`{g.name for g in ob.vertex_groups} - {b.name for b in arm.data.bones}\`), and the bone's \`use_deform\`.
- \`ava_show_motion\` reports "These bones move and no part follows them".

## The export plays only one clip
- **Cause: the other clips are not on the object.** Tried, a mesh with two clips: the glTF had only the active one; with the second on an NLA track (even muted) it had both. The glTF manual says the same: stash every action you want exported.
- Also check the clip survived saving: an action with 0 users and no fake user is gone when the file is reopened (actions pack).
- Fix: \`act.use_fake_user = True\` and one NLA track per clip, named as the clip. Confirm by exporting and reading the glTF's \`animations\` list.

## The manual
https://docs.blender.org/manual/en/5.3/modeling/modifiers/deform/armature.html
https://docs.blender.org/manual/en/5.3/animation/constraints/tracking/ik_solver.html
https://docs.blender.org/manual/en/5.3/animation/armatures/skinning/parenting.html
https://docs.blender.org/manual/en/5.3/editors/graph_editor/fcurves/modifiers.html
https://docs.blender.org/manual/en/5.3/addons/scene_gltf2.html
https://docs.blender.org/manual/en/5.3/scene_layout/object/editing/apply.html
`,
  checks: String.raw`
fresh()
import os, json, tempfile
from bpy_extras import anim_utils
sc = bpy.context.scene; vl = bpy.context.view_layer
near = lambda v, w, e=1e-3: (Vector(v) - Vector(w)).length < e
def arm1(name='Rig', bones=(('arm', (0, 0, 1), (0, 0, 2), None, False),)):
    arm = bpy.data.objects.new(name, bpy.data.armatures.new(name)); sc.collection.objects.link(arm); vl.objects.active = arm
    bpy.ops.object.mode_set(mode='EDIT')
    for n, h, t, par, con in bones:
        b = arm.data.edit_bones.new(n); b.head = h; b.tail = t
        if par: b.parent = arm.data.edit_bones[par]; b.use_connect = con
    bpy.ops.object.mode_set(mode='OBJECT'); return arm
def skin(arm, name, pts, groups):
    me = bpy.data.meshes.new(name); me.from_pydata(pts, [], []); ob = bpy.data.objects.new(name, me); sc.collection.objects.link(ob)
    for gname, w in groups:
        g = ob.vertex_groups.new(name=gname); g.add(list(range(len(pts))), w, 'REPLACE')
    m = ob.modifiers.new('Armature', 'ARMATURE'); m.object = arm
    return ob, m
def ev(ob):
    vl.update(); e = ob.evaluated_get(bpy.context.evaluated_depsgraph_get()); return [ob.matrix_world @ v.co for v in e.data.vertices]
# 1. double transform
R = arm1(); pb = R.pose.bones['arm']; pb.rotation_mode = 'XYZ'
good, _ = skin(R, 'good', [(0, 0, 2)], [('arm', 1.0)]); good.parent = R
dbl, _ = skin(R, 'double', [(0, 0, 2)], [('arm', 1.0)])
dbl.parent = R; dbl.parent_type = 'BONE'; dbl.parent_bone = 'arm'; vl.update()
dbl.matrix_parent_inverse = (R.matrix_world @ Matrix.Translation(pb.tail)).inverted()
check('bone parent + modifier: at rest in place', near(ev(dbl)[0], (0, 0, 2)))
pb.rotation_euler = (math.radians(90), 0, 0)
check('object parent + modifier moves once, correctly', near(ev(good)[0], (0, -1, 1)), tuple(ev(good)[0]))
check('bone parent + modifier moves twice', near(ev(dbl)[0], (0, 0, 0)), tuple(ev(dbl)[0]))
pb.rotation_euler = (0, 0, 0)
# 2. uneven armature scale
fresh(); sc = bpy.context.scene; vl = bpy.context.view_layer
R = arm1(); pb = R.pose.bones['arm']; pb.rotation_mode = 'XYZ'; R.scale = (1, 1, 3)
ob, _ = skin(R, 'm', [(0, 0, 3), (0, 0, 6)], [('arm', 1.0)])
r = ev(ob); L0 = (r[1] - r[0]).length
pb.rotation_euler = (math.radians(90), 0, 0); r = ev(ob); L1 = (r[1] - r[0]).length
check('uneven armature scale: 3 m limb becomes 1 m when turned', abs(L0 - 3) < 1e-3 and abs(L1 - 1) < 1e-3, (L0, L1))
# 3. sweet wrapper
fresh(); sc = bpy.context.scene; vl = bpy.context.view_layer
R = arm1(bones=(('upper', (0, 0, 0), (0, 0, 1), None, False), ('lower', (0, 0, 1), (0, 0, 2), 'upper', True)))
pts = [(0.1 * math.cos(a * math.pi / 4), 0.1 * math.sin(a * math.pi / 4), 1.0) for a in range(8)]
ob, m = skin(R, 'ring', pts, [('upper', 0.5), ('lower', 0.5)])
def rad():
    return max(Vector((v.x, v.y)).length for v in ev(ob))
pl = R.pose.bones['lower']; got = {}
for deg in (90, 180):
    pl.rotation_quaternion = Quaternion((0, 1, 0), math.radians(deg))
    m.use_deform_preserve_volume = False; got[('lin', deg)] = rad()
    m.use_deform_preserve_volume = True; got[('pv', deg)] = rad()
check('twist 90: ring shrinks to 0.071', abs(got[('lin', 90)] - 0.0707) < 1e-3, got[('lin', 90)])
check('twist 180: ring collapses', got[('lin', 180)] < 1e-3, got[('lin', 180)])
check('preserve volume keeps the ring', abs(got[('pv', 90)] - 0.1) < 1e-3 and abs(got[('pv', 180)] - 0.1) < 1e-3)
# 4. IK and pole
fresh(); sc = bpy.context.scene; vl = bpy.context.view_layer
def leg(name, kneey, roll=0.0, pole_angle=None):
    arm = bpy.data.objects.new(name, bpy.data.armatures.new(name)); sc.collection.objects.link(arm); vl.objects.active = arm
    bpy.ops.object.mode_set(mode='EDIT')
    t = arm.data.edit_bones.new('thigh'); t.head = (0, 0, 1); t.tail = (0, kneey, 0.5); t.roll = roll
    s = arm.data.edit_bones.new('shin'); s.head = (0, kneey, 0.5); s.tail = (0, 0, 0); s.parent = t; s.use_connect = True; s.roll = roll
    g = arm.data.edit_bones.new('target'); g.head = (0, 0, 0.3); g.tail = (0, 0.1, 0.3)
    p = arm.data.edit_bones.new('pole'); p.head = (0, -1, 0.5); p.tail = (0, -1.1, 0.5)
    bpy.ops.object.mode_set(mode='OBJECT')
    c = arm.pose.bones['shin'].constraints.new('IK'); c.target = arm; c.subtarget = 'target'; c.chain_count = 2
    if pole_angle is not None:
        c.pole_target = arm; c.pole_subtarget = 'pole'; c.pole_angle = math.radians(pole_angle)
    vl.update(); return arm.pose.bones['shin'].head.copy()
check('no pole, rest knee forward: bends forward', leg('a', -0.02).y < -0.3)
check('no pole, rest knee back: bends backwards', leg('b', 0.02).y > 0.3)
check('no pole, dead straight: does not bend', near(leg('c', 0.0), (0, 0, 0.5)))
k = {a: leg('p%d' % a, -0.02, 0.0, a) for a in (-90, 0, 90, 180)}
check('roll 0: pole_angle -90 points knee at pole', k[-90].y < -0.3, tuple(k[-90]))
check('roll 0: pole_angle 0 points knee sideways', k[0].x < -0.3 and abs(k[0].y) < 1e-3, tuple(k[0]))
check('roll 0: pole_angle 90 points knee back', k[90].y > 0.3)
check('roll 0: pole_angle 180 other side', k[180].x > 0.3)
check('roll 90: pole_angle 0 points knee at pole', leg('q', -0.02, math.radians(90), 0).y < -0.3)
# 5. feet slide
fresh(); sc = bpy.context.scene; vl = bpy.context.view_layer
def walker(interp):
    R = arm1('W' + interp, (('root', (0, 0, 0), (0, -0.2, 0), None, False), ('foot', (0, 0, 0.1), (0, -0.1, 0.1), 'root', False)))
    R.animation_data_create().action = bpy.data.actions.new('Step' + interp)
    pr = R.pose.bones['root']; pf = R.pose.bones['foot']
    pr.keyframe_insert('location', frame=1); pr.location = (0, 1, 0); pr.keyframe_insert('location', frame=25)
    pf.keyframe_insert('location', frame=1); pf.location = (0, -1, 0); pf.keyframe_insert('location', frame=25)   # the foot's own +Y points to the front, so -1 is back
    bag = anim_utils.action_get_channelbag_for_slot(R.animation_data.action, R.animation_data.action_slot)
    for c in bag.fcurves:
        for kp in c.keyframe_points:
            kp.interpolation = 'LINEAR' if (c.data_path.startswith('pose.bones["root"]') or interp == 'LINEAR') else 'BEZIER'
    out = []
    for f in range(1, 26):
        sc.frame_set(f); vl.update(); out.append(R.matrix_world @ pf.head)
    return max((p - out[0]).length for p in out)
lin, bez = walker('LINEAR'), walker('BEZIER')
check('planted foot LINEAR under LINEAR travel stays put', lin < 1e-4, lin)
check('planted foot BEZIER under LINEAR travel slides about 0.10 m', 0.08 < bez < 0.12, bez)
# 6. loop pop
o = bpy.data.objects.new('loop', None); sc.collection.objects.link(o); o.animation_data_create().action = bpy.data.actions.new('Loop')
o.location.x = 0; o.keyframe_insert('location', index=0, frame=1); o.location.x = 1; o.keyframe_insert('location', index=0, frame=13); o.location.x = 0.2; o.keyframe_insert('location', index=0, frame=25)
c = anim_utils.action_get_channelbag_for_slot(o.animation_data.action, o.animation_data.action_slot).fcurves[0]; c.modifiers.new('CYCLES'); c.update()
jump = abs(c.evaluate(25) - c.evaluate(25.0001)); check('loop with last key off pops by the difference', abs(jump - 0.2) < 1e-3, jump)
# quaternion sign
R = arm1('Q'); pb = R.pose.bones['arm']
pb.rotation_quaternion = (-1, 0, 0, 0); vl.update()
check('negative quaternion is the same pose', near(R.matrix_world @ pb.tail, (0, 0, 2)))
R.animation_data_create().action = bpy.data.actions.new('Sign')
q = Quaternion((1, 0, 0), math.radians(20))
pb.rotation_quaternion = q; pb.keyframe_insert('rotation_quaternion', frame=1)
pb.rotation_quaternion = -q; pb.keyframe_insert('rotation_quaternion', frame=25)
tl = {}
for f in (7, 12, 13, 19):
    sc.frame_set(f); vl.update(); tl[f] = (R.matrix_world @ pb.tail).copy()
check('q to -q holds still', near(tl[7], tl[19]) and near(tl[7], tl[12]))
check('but breaks for the frame it passes zero', (tl[13] - tl[12]).length > 0.5, tuple(tl[13]))
# 7. clip does nothing
fresh(); sc = bpy.context.scene; vl = bpy.context.view_layer
R = arm1(); pb = R.pose.bones['arm']; ad = R.animation_data_create()
def mk(n):
    a = bpy.data.actions.new(n); ad.action = a; pb.rotation_quaternion = (1, 0, 0, 0); pb.keyframe_insert('rotation_quaternion', frame=1)
    pb.rotation_quaternion = Quaternion((1, 0, 0), math.radians(90)); pb.keyframe_insert('rotation_quaternion', frame=11); pb.rotation_quaternion = (1, 0, 0, 0); return a
stray = mk('Stray'); main = mk('Main')
R.data.bones['arm'].name = 'forearm'
ad.action = stray; ad.action_slot = stray.slots[0]; sc.frame_set(1); sc.frame_set(11); vl.update()
check('renamed bone: stray clip moves nothing', near(R.matrix_world @ R.pose.bones['forearm'].tail, (0, 0, 2)))
ad.fix_paths_rename_all(prefix='pose.bones', old_name='arm', new_name='forearm'); sc.frame_set(1); sc.frame_set(11); vl.update()
check('mended path, played broken before: still nothing', near(R.matrix_world @ R.pose.bones['forearm'].tail, (0, 0, 2)) and stray.layers[0].strips[0].channelbags[0].fcurves[0].data_path == 'pose.bones["forearm"].rotation_quaternion')
ad.action = None; ad.action = stray; ad.action_slot = stray.slots[0]; sc.frame_set(1); sc.frame_set(11); vl.update()
check('assigned again, the mended clip plays', near(R.matrix_world @ R.pose.bones['forearm'].tail, (0, -1, 1)), tuple(R.matrix_world @ R.pose.bones['forearm'].tail))
H = arm1('Hero'); had = H.animation_data_create(); had.action = main
check('action on another rig: no slot', had.action_slot is None)
# 8. part does not follow
fresh(); sc = bpy.context.scene; vl = bpy.context.view_layer
R = arm1(); pb = R.pose.bones['arm']; pb.rotation_mode = 'XYZ'
typo, _ = skin(R, 'typo', [(0, 0, 2)], [('Arm', 1.0)])
zero, _ = skin(R, 'zero', [(0, 0, 2)], [('arm', 0.0)])
noarm, mn = skin(R, 'noarm', [(0, 0, 2)], [('arm', 1.0)]); mn.object = None
ok, _ = skin(R, 'ok', [(0, 0, 2)], [('arm', 1.0)])
pb.rotation_euler = (math.radians(90), 0, 0)
check('group name case differs: does not follow', near(ev(typo)[0], (0, 0, 2)))
check('weight 0: does not follow', near(ev(zero)[0], (0, 0, 2)))
check('modifier with no armature: does not follow', near(ev(noarm)[0], (0, 0, 2)))
check('right name and weight follows', near(ev(ok)[0], (0, -1, 1)))
R.data.bones['arm'].use_deform = False
check('use_deform off: does not follow', near(ev(ok)[0], (0, 0, 2)))
# 9. export with one clip
fresh(); sc = bpy.context.scene
D = tempfile.mkdtemp()
me = bpy.data.meshes.new('m'); me.from_pydata([(0, 0, 0), (1, 0, 0), (0, 1, 0)], [], [(0, 1, 2)])
ob = bpy.data.objects.new('Box', me); sc.collection.objects.link(ob)
for n, z in (('Up', 1), ('Spin', 2)):
    a = bpy.data.actions.new(n); a.use_fake_user = True; ob.animation_data_create().action = a
    ob.location.z = 0; ob.keyframe_insert('location', index=2, frame=1); ob.location.z = z; ob.keyframe_insert('location', index=2, frame=11)
def gl(name):
    p = os.path.join(D, name + '.gltf'); bpy.ops.export_scene.gltf(filepath=p, export_format='GLTF_SEPARATE')
    with open(p) as fh:
        return sorted(x['name'] for x in json.load(fh).get('animations', []))
check('only the active clip exported', gl('a') == ['Spin'], gl('a'))
t = ob.animation_data.nla_tracks.new(); t.name = 'Up'; t.strips.new('Up', 1, bpy.data.actions['Up'])
check('with an NLA track both exported', gl('b') == ['Spin', 'Up'], gl('b'))
`,
};
