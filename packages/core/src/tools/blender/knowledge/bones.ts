import type { KnowledgePack } from './types.js';

export const BONES: KnowledgePack = {
  id: 'bones',
  title: 'Bones and armatures',
  about: 'modes, rest pose and pose, head, tail and roll, a bone\'s own axes, parents, connected bones, names and sides, scale',
  text: `
## The three modes, and what each one changes
An armature is an object whose data is a list of bones. What you can touch depends on the mode:
- **Edit Mode** changes the **rest pose**: where each bone sits, how long it is, its roll, its parent. You reach it through \`arm.data.edit_bones\`, and ONLY in Edit Mode: outside it that list is empty (tried: 0 bones in Object and Pose Mode, all of them in Edit Mode). Changing the rest pose of a skinned character moves its skin with it.
- **Pose Mode** changes the **pose**: \`arm.pose.bones[name]\` with location, rotation and scale. This is what animation keys. The rest pose is untouched.
- **Object Mode** moves the whole armature object.
After a change in a script, \`bpy.context.view_layer.update()\` before you read a position back: a value read before the update is the old one (it fooled our own first test).

## Head, tail and roll: a bone's own axes
A bone runs from its **head** to its **tail**. Its own **Y axis points along it**, head to tail. **Roll** turns the bone about that Y axis, and that decides where its X and Z axes point.
- Tried: a bone pointing straight up with roll 0 has its Z axis pointing to -Y (the front, in Blender); with roll 90° the same bone's Z axis points to +X.
- Every rotation on a pose bone happens in **its own axes**. Two arms whose rolls differ bend different ways for the same numbers. That is the whole reason roll matters: a mirrored pair of bones must have mirrored rolls, or "bend the elbow" bends one arm forward and the other sideways.
- When a limb twists the wrong way, check roll first: \`[(b.name, round(math.degrees(b.roll), 1)) for b in arm.data.edit_bones]\` (Edit Mode). Armature ‣ Bone Roll ‣ Recalculate Roll lines rolls up again, but it changes the rest pose: on a rig whose animations already exist, every one of them changes with it.

## A pose is measured from the rest pose
A pose bone with no location, no rotation and scale 1 sits exactly at its rest pose (tried: its matrix equals the rest matrix). So pose values are always "how far from rest", never positions in the world.
- Location on a pose bone moves it **along its own axes**: location (0, 1, 0) slides a bone along its own length (tried: an upright bone's head went from z 1 to z 2).
- \`arm.data.pose_position = 'REST'\` shows the rest pose without losing the pose; set it back to \`'POSE'\`. Use it to compare.

## Parents and connected bones
A child bone follows its parent: turn the parent and the child is carried round with it (tried: a child's head swung from (0, 0, 2) to (0, -1, 1) when its parent turned 90° about X).
- A **connected** child (\`use_connect = True\`) has its head glued to the parent's tail. In Pose Mode its **location does nothing** (tried: it moved 0 m; an unconnected child moved 0.87 m for the same numbers). Connected bones only rotate and scale. To move a bone freely it must not be connected.
- Chains for arms, legs and spines are connected; the hips (pelvis), IK targets and controls are not.
- A new pose bone's rotation mode is **quaternion** (tried). See the posing pack for what that means for keys.

## Names and sides
Blender pairs left and right by name: \`bpy.utils.flip_name\` gives the other side, and mirroring a pose, symmetrising bones and painting weights mirrored all use it. Tried, all flip: \`hand.L\` ↔ \`hand.R\`, \`hand_l\` ↔ \`hand_r\`, \`Hand_L\`, \`upperarm_l\`, \`hand.left\` ↔ \`hand.right\`, \`LeftHand\` ↔ \`RightHand\`, \`hand_L.001\`. A name with no side (\`spine_01\`) stays as it is.
- A game skeleton's names are not yours to change: Unreal's are \`hand_l\`, Unity's and Godot's \`LeftHand\`. Renaming a bone mends the clip it is set to and every clip on an NLA track; a clip on neither keeps the old name and silently moves nothing (the actions pack has the details).

## Deform bones and control bones
\`bone.use_deform\` (on by default, tried) says whether a bone moves the skin. Controls, IK targets and pole targets are not deform bones: turn it off for them, or automatic weights gives them skin too, and a game engine gets bones it does not want.
Bone collections (\`arm.data.collections_all\`, \`bone.collections\`) group bones to show and hide them; they replaced the old bone layers.

## Scale on the armature object
Apply scale before rigging. Tried: with the armature object at scale 2, a pose location of 1 moved the bone 2 m in the world. Every pose number, every export and every engine import is then off by that scale. Check \`arm.scale\` is (1, 1, 1) and \`arm.rotation_euler\` is zero before you build bones; the same for the mesh it will move.

## Apply Pose as Rest Pose: the trap
Pose ‣ Apply ‣ Apply Pose as Rest Pose makes the current pose the new rest pose. **The skinned mesh does not keep that pose**: tried, a mesh posed 90° snapped back to its original unposed shape the moment the pose was applied. If the mesh should keep the new shape, apply its Armature modifier first (that bakes the pose into the mesh), then apply the pose as rest, then add the Armature modifier back. Every clip made for the old rest pose now plays differently.

## How to check a rig
- Rest pose at a glance: \`arm.data.pose_position = 'REST'\`, ava_show(), then back to 'POSE'.
- Each bone's direction and roll: in Edit Mode, \`(b.name, tuple(b.head), tuple(b.tail), math.degrees(b.roll))\`.
- Mirrored pairs: compare each \`.L\`/\`_l\` bone with \`bpy.utils.flip_name\` of it: heads mirrored in X, rolls opposite.
- What moves what: \`[(b.name, b.parent.name if b.parent else None, b.use_connect, b.use_deform) for b in arm.data.bones]\`.
- With ava_ helpers: ava_show_joints() shows the joints over the body, ava_check_bend() bends them.

## The manual
https://docs.blender.org/manual/en/5.3/animation/armatures/bones/structure.html
https://docs.blender.org/manual/en/5.3/animation/armatures/bones/editing/bone_roll.html
https://docs.blender.org/manual/en/5.3/animation/armatures/bones/editing/parenting.html
https://docs.blender.org/manual/en/5.3/animation/armatures/bones/editing/naming.html
https://docs.blender.org/manual/en/5.3/animation/armatures/bones/bone_collections.html
`,
  checks: String.raw`
fresh()
arm = bpy.data.objects.new('Armature', bpy.data.armatures.new('Armature'))
bpy.context.scene.collection.objects.link(arm); bpy.context.view_layer.objects.active = arm
vl = bpy.context.view_layer
check('edit_bones empty outside Edit Mode', len(arm.data.edit_bones) == 0)
bpy.ops.object.mode_set(mode='EDIT')
eb = arm.data.edit_bones.new('upper'); eb.head = (0, 0, 1); eb.tail = (0, 0, 2)
c = arm.data.edit_bones.new('lower'); c.head = (0, 0, 2); c.tail = (0, 1, 2.5); c.parent = eb; c.use_connect = True
d = arm.data.edit_bones.new('loose'); d.head = (0, 0.5, 2); d.tail = (0, 0.5, 3); d.parent = eb
r = arm.data.edit_bones.new('rolled'); r.head = (1, 0, 0); r.tail = (1, 0, 1); r.roll = math.radians(90)
check('edit_bones present in Edit Mode', len(arm.data.edit_bones) == 4)
bpy.ops.object.mode_set(mode='POSE')
check('edit_bones empty in Pose Mode', len(arm.data.edit_bones) == 0)
b = arm.data.bones['upper']
check('Y axis runs head to tail', (Vector(b.matrix_local.col[1][:3]) - Vector((0, 0, 1))).length < 1e-4)
check('upright bone, roll 0: Z points -Y', (Vector(b.matrix_local.col[2][:3]) - Vector((0, -1, 0))).length < 1e-4)
check('upright bone, roll 90: Z points +X', (Vector(arm.data.bones['rolled'].matrix_local.col[2][:3]) - Vector((1, 0, 0))).length < 1e-4)
pb = arm.pose.bones['upper']; vl.update()
check('identity pose equals rest', max(abs(x) for row in (pb.matrix - b.matrix_local) for x in row) < 1e-6)
pb.location = (0, 1, 0); vl.update()
check('pose location moves along own axes', (pb.head - Vector((0, 0, 2))).length < 1e-4, tuple(pb.head))
pb.location = (0, 0, 0); vl.update()
pl = arm.pose.bones['lower']; h0 = pl.head.copy(); pl.location = (0.5, 0.5, 0.5); vl.update()
check('connected bone ignores location', (pl.head - h0).length < 1e-6)
pd = arm.pose.bones['loose']; h1 = pd.head.copy(); pd.location = (0.5, 0.5, 0.5); vl.update()
check('unconnected bone moves by location', abs((pd.head - h1).length - 0.866) < 0.01)
pl.location = (0, 0, 0); pd.location = (0, 0, 0)
check('new pose bone rotation mode is quaternion', pl.rotation_mode == 'QUATERNION')
pb.rotation_mode = 'XYZ'; pb.rotation_euler = (math.radians(90), 0, 0); vl.update()
check('parent rotation carries the child', (pl.head - Vector((0, -1, 1))).length < 1e-4, tuple(pl.head))
arm.data.pose_position = 'REST'; vl.update()
check('REST shows the rest pose', (Vector(pb.matrix.col[1][:3]) - Vector(b.matrix_local.col[1][:3])).length < 1e-6)
arm.data.pose_position = 'POSE'; pb.rotation_euler = (0, 0, 0); vl.update()
pairs = {'hand.L': 'hand.R', 'hand_l': 'hand_r', 'Hand_L': 'Hand_R', 'upperarm_l': 'upperarm_r', 'hand.left': 'hand.right', 'LeftHand': 'RightHand', 'hand_L.001': 'hand_R.001', 'spine_01': 'spine_01'}
for a, z in pairs.items():
    check('flip_name ' + a, bpy.utils.flip_name(a) == z, bpy.utils.flip_name(a))
check('use_deform on by default', b.use_deform is True)
check('bone collections exist', hasattr(arm.data, 'collections_all') and hasattr(b, 'collections'))
arm.scale = (2, 2, 2); pb.location = (0, 1, 0); vl.update()
check('object scale scales pose movement', abs((arm.matrix_world @ pb.head).z - 4) < 1e-4)
arm.scale = (1, 1, 1); pb.location = (0, 0, 0); vl.update()
# Apply Pose as Rest Pose: the skinned mesh loses the pose.
bpy.ops.object.mode_set(mode='OBJECT')
me = bpy.data.meshes.new('m'); me.from_pydata([(0.1, 0, 1.5), (0.1, 0, 2.5)], [], []); ob = bpy.data.objects.new('m', me)
bpy.context.scene.collection.objects.link(ob)
g = ob.vertex_groups.new(name='upper'); g.add([0, 1], 1.0, 'REPLACE')
mo = ob.modifiers.new('Armature', 'ARMATURE'); mo.object = arm; ob.parent = arm
vl.objects.active = arm; bpy.ops.object.mode_set(mode='POSE')
pb.rotation_euler = (math.radians(90), 0, 0); vl.update()
ev = lambda: [ob.matrix_world @ v.co for v in ob.evaluated_get(bpy.context.evaluated_depsgraph_get()).data.vertices]
posed = ev()
check('posed mesh follows the bone', (posed[1] - Vector((0.1, -1.5, 1.0))).length < 1e-3, tuple(posed[1]))
bpy.ops.pose.select_all(action='SELECT'); bpy.ops.pose.armature_apply(selected=False); vl.update()
after = ev()
check('apply pose as rest: mesh snaps back to unposed', (after[1] - Vector((0.1, 0, 2.5))).length < 1e-3, tuple(after[1]))
`,
};
