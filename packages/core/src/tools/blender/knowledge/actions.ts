import type { KnowledgePack } from './types.js';

export const ACTIONS: KnowledgePack = {
  id: 'actions',
  title: 'Actions, slots and keys',
  about: 'how a clip is kept (action, slot, channel bag, F-curves), keying pose bones, interpolation and easing, frames and seconds, loops, the NLA, several clips on one object, export, renaming bones',
  text: `
## How Blender 5 keeps a clip
A clip is an **action**. Inside it: **layers → strips → channel bags**, one channel bag per **slot**, and the F-curves live in the channel bag. The action itself has no curves any more: \`action.fcurves\` is not empty, it is **gone** (tried: AttributeError, "'Action' object has no attribute 'fcurves'"). Years of examples use it; they fail now.
- The way in: \`from bpy_extras import anim_utils; bag = anim_utils.action_get_channelbag_for_slot(act, obj.animation_data.action_slot)\`, then \`bag.fcurves\` and \`bag.groups\` (tried: the same channel bag as \`act.layers[0].strips[0].channelbags[0]\`).
- A new action has **no slots and no layers**. The first \`keyframe_insert\` makes one layer, one keyframe strip, one slot and its channel bag (tried).
- Keying a pose bone puts its curves in a group named after the bone (tried: group "arm" for \`pose.bones["arm"]\`).
- Keying an object that has no action yet makes one called \`<object>Action\` (tried: "RigAction"). Make and name your own action first, so the clip has the name you mean.

## Slots: which part an action moves
The manual: the action's name says what the animation is, the slot's name says who it is for. One action can move several things, each through its own slot.
- Give the same action to two parts and key each: you get two slots, two channel bags, one layer (tried: slots "OBLid" and "OBLatch"). The identifier starts with the type ("OB" for an object).
- **The trap: giving an action to another object does not choose a slot.** Tried: an action keyed on "Rig", given to "Hero", left \`action_slot\` at None, and Hero did not move at all. Setting \`ad.action_slot = act.slots[0]\` made it play. After every \`ad.action = act\` on something that did not make the clip, set the slot and check \`ad.action_slot\` is not None. \`ad.action_suitable_slots\` lists the ones that fit.
- Two objects on the same slot play the same curves (tried: the slot's \`users()\` listed both).

## Keying pose bones
- \`pb.keyframe_insert("rotation_quaternion", frame=f)\` keys a pose bone; \`arm.keyframe_insert('pose.bones["arm"].rotation_quaternion', frame=f)\` is the same thing from the armature (tried: four curves either way). It returns True when it keyed.
- **Key the rotation the bone actually uses.** A new pose bone is in quaternion mode. Tried: \`rotation_euler\` keys on a quaternion bone are stored and do nothing; the bone did not move. Set \`pb.rotation_mode\` first, or key \`rotation_quaternion\`.
- \`index=\` keys one channel only (\`index=2\` is Z); without it, all of them.

## Interpolation and easing
Each key has an \`interpolation\` for the stretch after it. New keys are **BEZIER** with **AUTO_CLAMPED** handles (tried, and the preferences say the same).
- **BEZIER** eases in and out. Tried over 24 frames from 0 to 1: speed 0.010 a frame next to each key, 0.062 in the middle, six times faster.
- **LINEAR** is one speed all the way (tried: 0.0417 a frame at start, middle and end). Use it for a steady spin, a conveyor, travel.
- **CONSTANT** holds the value until the next key, then jumps (tried: 0 at frame 12.9, 1 at 13). For blinks, snaps, stepped blocking.
- **AUTO_CLAMPED** never overshoots a key. Plain **AUTO** can: tried, keys 0, 1, 1 went up to 1.11 between the two 1s, and keys 0, 1, 0.8 reached 1.056. If a part pokes past where you put it, look at the handle type.
- \`k.easing\` (AUTO, EASE_IN, EASE_OUT, EASE_IN_OUT) applies to the "dynamic" interpolations: SINE, QUAD, CUBIC, QUART, QUINT, EXPO, CIRC, BACK, BOUNCE, ELASTIC. BACK overshoots on purpose; BOUNCE and ELASTIC wobble.
- Before the first key and after the last, a curve holds its end value (tried: constant extrapolation).

## Frames and seconds
Time is in frames; you think in seconds. The rate is \`scene.render.fps / scene.render.fps_base\` (the factory scene is 24 / 1.0; 30 with base 1.001 is 29.97, tried). A key at \`t\` seconds goes at \`frame = 1 + t * fps\`.
- Fractional frames are kept: \`frame=1 + 0.5 * 24\` gave a key at 13.0, and \`frame=7.5\` stays 7.5.
- The scene's play range (\`frame_start\`, \`frame_end\`, 1 to 250 in a factory scene) does not follow the clip. \`act.frame_range\` is where its keys are (tried: (1, 25)).
- Change \`fps\` after keying and every clip plays faster or slower: the keys stay on their frames.

## Loops: the first and last key
A loop's **last key must equal its first**, on every curve, or it pops each time round.
- \`act.use_cyclic = True\` only marks the clip as a loop (her tools read it). By itself it does **not** repeat anything: tried, nothing played past the last key.
- The **Cycles** F-curve modifier makes the curve repeat: \`c.modifiers.new('CYCLES')\` on each curve (tried: frame 31 played frame 7's value).
- It also makes the seam smooth. Tried on a sine-like loop (keys 0, 1, 0, -1, 0): without Cycles the speed next to the seam was 0.074 a frame, because the end keys get flat handles, so the loop stalls there. With Cycles it was 0.248, the same as through the middle. A walk or a spin with a stall at the seam is this.
- Do not key the first and last frame and also count both as frames of play: a 24-frame loop is keys at 1 and 25, playing 1 to 24.

## The NLA: more than one clip on one object
An object plays one **active** action at a time (\`ad.action\`). Other clips go on **NLA tracks** as strips.
- In a script: \`tr = ad.nla_tracks.new(); tr.name = "Walk"; tr.strips.new("Walk", 1, act)\`. The strip picks the slot itself (tried: "OBRig") and is REPLACE, HOLD by default, so after its end it holds the last pose (tried).
- With no active action, the NLA plays. An active action plays **on top** of the tracks and wins where both key the same channels (tried). A higher track beats a lower one; \`mute\` takes a track out; \`is_solo\` plays one alone (tried).
- Push Down and Stash in the Action Editor do the same thing from the UI. \`bpy.ops.nla.action_pushdown\` needs an NLA editor, so in a script build the track yourself.

## Why every clip needs a home
- **An action that nothing uses is thrown away when the file is saved.** Tried: two clips, only one assigned; after save and reopen only that one was left. Set \`act.use_fake_user = True\` on every clip you make, or put it on an NLA track.
- **Export.** The glTF manual: an action is exported if it is the active one or is on an NLA track; "If you have multiple actions you want to export, make sure they are stashed!" Tried in 5.3: for a mesh with no bones, a second clip with only a fake user was **not** exported; on an NLA track (even a muted one) it was. An armature's spare clip was exported without a track, but do not lean on that: give every clip its own NLA track named after it, and both cases work. The legacy FBX exporter wrote every clip that fitted (tried).

## Renaming a bone
Animation finds a bone by **name**, in a text path: \`pose.bones["arm"].rotation_quaternion\`. Rename the bone and Blender rewrites the paths it can reach.
- Tried: renaming "arm" to "forearm" fixed the **active** clip **and** a clip on an **NLA track**. A clip that was on neither kept \`pose.bones["arm"]\` and now moves nothing, with no error.
- So before a rename, put every clip on a track, or use \`ava_rename_bone(rig, old, new)\`, which renames it in every clip.
- To mend one after the fact: give the rig that clip (and its slot), then \`ad.fix_paths_rename_all(prefix="pose.bones", old_name="arm", new_name="forearm")\` (tried: it fixed the stray clip). If the broken clip was played before you mended it, assign it again afterwards (\`ad.action = None\`, then the action and slot): the rig-faults pack has why.

## How to check
- Every clip and who plays it: \`[(a.name, a.users, a.use_fake_user, [s.identifier for s in a.slots]) for a in bpy.data.actions]\`. users 0 and no fake user means it dies at save.
- What a part plays: \`ad.action\`, \`ad.action_slot\` (None means nothing plays), \`[(t.name, [s.action.name for s in t.strips]) for t in ad.nla_tracks]\`.
- Dead curves: for each curve, \`obj.path_resolve(c.data_path)\` inside try/except; a failure is a bone or property that is not there.
- A loop: for each curve, \`c.evaluate(first) == c.evaluate(last)\`, and a CYCLES modifier on it.
- Then look: the nine moments and MOVEMENT numbers are what it really does.

## The manual
https://docs.blender.org/manual/en/5.3/animation/actions.html
https://docs.blender.org/manual/en/5.3/editors/graph_editor/fcurves/editing.html
https://docs.blender.org/manual/en/5.3/editors/graph_editor/fcurves/modifiers.html
https://docs.blender.org/manual/en/5.3/editors/nla/tracks.html
https://docs.blender.org/manual/en/5.3/addons/scene_gltf2.html
`,
  checks: String.raw`
fresh()
import os, json, tempfile
from bpy_extras import anim_utils
sc = bpy.context.scene; vl = bpy.context.view_layer
def rig(name, x=0):
    arm = bpy.data.objects.new(name, bpy.data.armatures.new(name)); sc.collection.objects.link(arm); vl.objects.active = arm
    arm.location = (x, 0, 0)
    bpy.ops.object.mode_set(mode='EDIT'); b = arm.data.edit_bones.new('arm'); b.head = (0, 0, 1); b.tail = (0, 0, 2); bpy.ops.object.mode_set(mode='OBJECT')
    return arm
def tail(arm, n='arm'):
    p = arm.pose.bones[n]; return arm.matrix_world @ p.tail
R = rig('Rig'); pb = R.pose.bones['arm']
pb.keyframe_insert('rotation_quaternion', frame=1)
check('keying with no action makes <object>Action', R.animation_data.action.name == 'RigAction', R.animation_data.action.name)
act = bpy.data.actions.new('Wave')
check('new action: no slots, no layers', len(act.slots) == 0 and len(act.layers) == 0)
try:
    act.fcurves; old = True
except AttributeError:
    old = False
check('action.fcurves is gone', not old)
ad = R.animation_data; ad.action = act
check('assigning a fresh action gives no slot yet', ad.action_slot is None)
pb.rotation_quaternion = (1, 0, 0, 0); pb.keyframe_insert('rotation_quaternion', frame=1)
pb.rotation_quaternion = Quaternion((1, 0, 0), math.radians(90)); ok = pb.keyframe_insert('rotation_quaternion', frame=11)
check('keyframe_insert returns True', ok is True)
check('first key makes one layer, strip, slot', len(act.layers) == 1 and len(act.layers[0].strips) == 1 and len(act.slots) == 1 and ad.action_slot is not None)
bag = anim_utils.action_get_channelbag_for_slot(act, ad.action_slot)
check('anim_utils gives the strip channelbag', bag == act.layers[0].strips[0].channelbags[0])
check('pose bone curves grouped by bone name', [g.name for g in bag.groups] == ['arm'] and len(bag.fcurves) == 4)
k = bag.fcurves[0].keyframe_points[0]
check('new keys BEZIER, AUTO_CLAMPED', k.interpolation == 'BEZIER' and k.handle_left_type == 'AUTO_CLAMPED', (k.interpolation, k.handle_left_type))
check('frame_range is where keys are', tuple(act.frame_range) == (1.0, 11.0), tuple(act.frame_range))
# the same keys from the armature path
a2 = bpy.data.actions.new('Path'); ad.action = a2
R.keyframe_insert('pose.bones["arm"].rotation_quaternion', frame=1)
check('keying via armature path', len(anim_utils.action_get_channelbag_for_slot(a2, ad.action_slot).fcurves) == 4)
# euler keys on a quaternion bone do nothing
a3 = bpy.data.actions.new('Bad'); ad.action = a3
pb.rotation_quaternion = (1, 0, 0, 0); pb.rotation_euler = (0, 0, 0); pb.keyframe_insert('rotation_euler', frame=1)
pb.rotation_euler = (math.radians(90), 0, 0); pb.keyframe_insert('rotation_euler', frame=11)
sc.frame_set(1); sc.frame_set(11); vl.update()
check('euler keys on a quaternion bone move nothing', (tail(R) - Vector((0, 0, 2))).length < 1e-4 and pb.rotation_mode == 'QUATERNION', tuple(tail(R)))
ad.action = act; ad.action_slot = act.slots[0]; sc.frame_set(1); sc.frame_set(11); vl.update()
check('Wave plays: arm points to -Y', (tail(R) - Vector((0, -1, 1))).length < 1e-3, tuple(tail(R)))
# another rig: no slot chosen, nothing plays
H = rig('Hero', 3); had = H.animation_data_create(); had.action = act; sc.frame_set(1); sc.frame_set(11); vl.update()
check('action on another object: slot None, no movement', had.action_slot is None and (tail(H) - Vector((3, 0, 2))).length < 1e-4)
check('action_suitable_slots lists it', [s.identifier for s in had.action_suitable_slots] == ['OBRig'])
had.action_slot = act.slots[0]; sc.frame_set(1); sc.frame_set(11); vl.update()
check('after setting the slot it plays', (tail(H) - Vector((3, -1, 1))).length < 1e-3, tuple(tail(H)))
check('two users on one slot', len(act.slots[0].users()) == 2)
# shared action, two parts, two slots
op = bpy.data.actions.new('Open')
o1 = bpy.data.objects.new('Lid', None); o2 = bpy.data.objects.new('Latch', None)
for o in (o1, o2):
    sc.collection.objects.link(o); o.animation_data_create().action = op; o.keyframe_insert('location', frame=1)
check('two parts get two slots, one layer', [s.identifier for s in op.slots] == ['OBLid', 'OBLatch'] and len(op.layers) == 1 and len(op.layers[0].strips[0].channelbags) == 2)
# interpolation
def curve(name, keys, interp=None, handle=None):
    o = bpy.data.objects.new(name, None); sc.collection.objects.link(o)
    a = bpy.data.actions.new(name); o.animation_data_create().action = a
    for f, v in keys:
        o.location.x = v; o.keyframe_insert('location', index=0, frame=f)
    c = anim_utils.action_get_channelbag_for_slot(a, o.animation_data.action_slot).fcurves[0]
    for kp in c.keyframe_points:
        if interp: kp.interpolation = interp
        if handle: kp.handle_left_type = kp.handle_right_type = handle
    c.update(); return o, c
sp = lambda c, f: c.evaluate(f + 0.5) - c.evaluate(f - 0.5)
o, c = curve('B', [(1, 0), (25, 1)])
check('BEZIER eases: slow near keys, fast in middle', sp(c, 2) < 0.012 and sp(c, 13) > 0.06, (sp(c, 2), sp(c, 13)))
o, c = curve('L', [(1, 0), (25, 1)], 'LINEAR')
check('LINEAR is one speed', abs(sp(c, 2) - sp(c, 13)) < 1e-5 and abs(sp(c, 13) - 1 / 24) < 1e-5)
o, c = curve('C', [(1, 0), (13, 1), (25, 2)], 'CONSTANT')
check('CONSTANT holds then jumps', c.evaluate(12.9) == 0 and c.evaluate(13) == 1)
o, c = curve('AC', [(1, 0), (11, 1), (21, 1)])
check('AUTO_CLAMPED never overshoots', max(c.evaluate(11 + i / 10) for i in range(100)) <= 1.0001)
o, c = curve('AU', [(1, 0), (11, 1), (21, 1)], None, 'AUTO')
check('AUTO overshoots between equal keys', max(c.evaluate(11 + i / 10) for i in range(100)) > 1.1)
check('constant extrapolation outside keys', c.evaluate(-10) == 0 and abs(c.evaluate(40) - 1) < 1e-6)
check('easing enum', set(c.keyframe_points[0].bl_rna.properties['easing'].enum_items.keys()) == {'AUTO', 'EASE_IN', 'EASE_OUT', 'EASE_IN_OUT'})
check('dynamic interpolations exist', {'SINE', 'BACK', 'BOUNCE', 'ELASTIC'} <= set(c.keyframe_points[0].bl_rna.properties['interpolation'].enum_items.keys()))
# frames and seconds
check('factory fps 24 / 1.0, range 1-250', sc.render.fps == 24 and sc.render.fps_base == 1.0 and sc.frame_start == 1 and sc.frame_end == 250)
sc.render.fps = 30; sc.render.fps_base = 1.001
check('30 / 1.001 is 29.97', abs(sc.render.fps / sc.render.fps_base - 29.97) < 0.001)
sc.render.fps = 24; sc.render.fps_base = 1.0
o, c = curve('T', [(1, 0), (1 + 0.5 * 24, 1), (7.5, 0.5)])
check('fractional and seconds frames kept', sorted(kp.co.x for kp in c.keyframe_points) == [1.0, 7.5, 13.0])
# loops
ks = [(1, 0), (7, 1), (13, 0), (19, -1), (25, 0)]
o, c = curve('S', ks); o.animation_data.action.use_cyclic = True
sc.frame_set(31)
check('use_cyclic alone repeats nothing', abs(o.location.x - 0) < 1e-6 and abs(c.evaluate(31)) < 1e-6)
check('no Cycles: loop stalls at the seam', sp(c, 1.5) < 0.1 and abs(sp(c, 13)) > 0.2, (sp(c, 1.5), sp(c, 13)))
o, c = curve('S2', ks); c.modifiers.new('CYCLES'); c.update()
check('Cycles repeats the curve', abs(c.evaluate(31) - 1) < 1e-4)
check('Cycles smooths the seam', sp(c, 1.5) > 0.2, sp(c, 1.5))
# NLA
bpy.data.objects.remove(H)
ad.action = None; tr = ad.nla_tracks.new(); st = tr.strips.new('Wave', 1, act)
check('strip picks the slot, REPLACE, HOLD', st.action_slot is not None and st.blend_type == 'REPLACE' and st.extrapolation == 'HOLD')
pb.rotation_quaternion = (1, 0, 0, 0)
sc.frame_set(1); sc.frame_set(11); vl.update()
check('NLA plays with no active action', (tail(R) - Vector((0, -1, 1))).length < 1e-3)
sc.frame_set(40); vl.update()
check('HOLD keeps the last pose after the strip', (tail(R) - Vector((0, -1, 1))).length < 1e-3)
side = bpy.data.actions.new('Side'); ad.action = side; ad.action_slot = None
pb.rotation_quaternion = (1, 0, 0, 0); pb.keyframe_insert('rotation_quaternion', frame=1)
pb.rotation_quaternion = Quaternion((0, 0, 1), math.radians(-90)); pb.keyframe_insert('rotation_quaternion', frame=11)
sc.frame_set(1); sc.frame_set(11); vl.update()
check('active action wins over the NLA', (tail(R) - Vector((1, 0, 1))).length < 1e-3, tuple(tail(R)))
ad.action = None; t2 = ad.nla_tracks.new(); t2.strips.new('Side', 1, side)
sc.frame_set(1); sc.frame_set(11); vl.update()
check('higher track beats lower', (tail(R) - Vector((1, 0, 1))).length < 1e-3)
t2.mute = True; sc.frame_set(1); sc.frame_set(11); vl.update()
check('muted track drops out', (tail(R) - Vector((0, -1, 1))).length < 1e-3)
t2.mute = False
check('nla pushdown operator exists', hasattr(bpy.ops.nla, 'action_pushdown'))
# rename: active and NLA fixed, a stray clip breaks
stray = bpy.data.actions.new('Stray'); ad.action = stray; pb.keyframe_insert('rotation_quaternion', frame=1)
nod = bpy.data.actions.new('Nod'); ad.action = nod; pb.keyframe_insert('rotation_quaternion', frame=1)
R.data.bones['arm'].name = 'forearm'
P = lambda a: a.layers[0].strips[0].channelbags[0].fcurves[0].data_path
check('rename fixes the active clip', P(nod) == 'pose.bones["forearm"].rotation_quaternion', P(nod))
check('rename fixes a clip on an NLA track', P(act) == 'pose.bones["forearm"].rotation_quaternion', P(act))
check('rename leaves a stray clip broken', P(stray) == 'pose.bones["arm"].rotation_quaternion', P(stray))
try:
    R.path_resolve(P(stray)); res = True
except Exception:
    res = False
check('broken path does not resolve', not res)
ad.action = stray; ad.action_slot = stray.slots[0]
ad.fix_paths_rename_all(prefix='pose.bones', old_name='arm', new_name='forearm')
check('fix_paths_rename_all mends it', P(stray) == 'pose.bones["forearm"].rotation_quaternion')
ad.action = nod
# save drops unused actions
D = tempfile.mkdtemp()
lone = bpy.data.actions.new('Lonely'); kept = bpy.data.actions.new('Kept'); kept.use_fake_user = True
f = os.path.join(D, 't.blend'); bpy.ops.wm.save_as_mainfile(filepath=f); bpy.ops.wm.open_mainfile(filepath=f)
check('unused action lost at save, fake user kept', 'Lonely' not in bpy.data.actions and 'Kept' in bpy.data.actions)
check('NLA clip survives save', 'Wave' in bpy.data.actions)
# export: a mesh with two clips
fresh(); sc = bpy.context.scene
me = bpy.data.meshes.new('m'); me.from_pydata([(0, 0, 0), (1, 0, 0), (0, 1, 0)], [], [(0, 1, 2)])
ob = bpy.data.objects.new('Box', me); sc.collection.objects.link(ob)
for n, z in (('Up', 1), ('Spin', 2)):
    a = bpy.data.actions.new(n); ob.animation_data_create().action = a
    ob.location.z = 0; ob.keyframe_insert('location', index=2, frame=1); ob.location.z = z; ob.keyframe_insert('location', index=2, frame=11)
bpy.data.actions['Up'].use_fake_user = True
def gl(name):
    p = os.path.join(D, name + '.gltf'); bpy.ops.export_scene.gltf(filepath=p, export_format='GLTF_SEPARATE')
    with open(p) as fh:
        return sorted(x['name'] for x in json.load(fh).get('animations', []))
check('mesh: clip with only a fake user is not exported', gl('a') == ['Spin'], gl('a'))
t = ob.animation_data.nla_tracks.new(); t.name = 'Up'; t.strips.new('Up', 1, bpy.data.actions['Up']); t.mute = True
check('mesh: on an NLA track (even muted) it is exported', gl('b') == ['Spin', 'Up'], gl('b'))
p = os.path.join(D, 'p.fbx'); bpy.ops.export_scene.fbx(filepath=p)
before = set(bpy.data.actions); bpy.ops.import_scene.fbx(filepath=p)
got = sorted(a.name.split('|')[-1] for a in bpy.data.actions if a not in before)
check('legacy FBX writes every clip that fits', got == ['Spin', 'Up'], got)
# an armature's spare clip, no track, no user
fresh(); sc = bpy.context.scene; vl = bpy.context.view_layer
arm = bpy.data.objects.new('Rig', bpy.data.armatures.new('Rig')); sc.collection.objects.link(arm); vl.objects.active = arm
bpy.ops.object.mode_set(mode='EDIT'); b = arm.data.edit_bones.new('arm'); b.head = (0, 0, 1); b.tail = (0, 0, 2); bpy.ops.object.mode_set(mode='OBJECT')
for n in ('Wave', 'Nod'):
    a = bpy.data.actions.new(n); arm.animation_data_create().action = a
    arm.pose.bones['arm'].keyframe_insert('rotation_quaternion', frame=1); arm.pose.bones['arm'].keyframe_insert('rotation_quaternion', frame=11)
check('armature spare clip has 0 users', bpy.data.actions['Wave'].users == 0)
check('armature: spare clip still exported to glTF', gl('c') == ['Nod', 'Wave'], gl('c'))
# changing fps leaves keys on their frames
sc.render.fps = 30
c = bpy.data.actions['Nod'].layers[0].strips[0].channelbags[0].fcurves[0]
check('fps change keeps keys on their frames', [kp.co.x for kp in c.keyframe_points] == [1.0, 11.0])
`,
};
