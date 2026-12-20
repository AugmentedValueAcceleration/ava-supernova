import type { KnowledgePack } from './types.js';

export const SKINNING: KnowledgePack = {
  id: 'skinning',
  title: 'Skinning',
  about: 'the Armature modifier, vertex groups and weights, how Blender blends them, automatic weights and when they fail, preserve volume, bones per vertex for engines, testing a bend',
  text: `
## How a mesh follows bones
Skinning is two things on the mesh object:
- an **Armature modifier** whose \`object\` is the rig, and
- **vertex groups named exactly like the bones**. A vertex in group \`lowerarm_l\` with weight 1 moves with bone \`lowerarm_l\`.
The name match is exact and case-sensitive: tried, a vertex in group \`Lower\` did not move when bone \`lower\` turned. A group whose name is not a bone does nothing at all, so a typo fails silently.
Parent ‣ With Automatic Weights (\`bpy.ops.object.parent_set(type='ARMATURE_AUTO')\`, mesh selected, rig active) makes both. Tried, the modifier it adds has \`use_vertex_groups\` on, \`use_bone_envelopes\` off and \`use_deform_preserve_volume\` off. Keep the Armature modifier first in the modifier stack, so it moves the mesh before anything else works on it.

## Weights: what the numbers do
A weight is 0 to 1. Tried: \`group.add([i], 1.5, 'REPLACE')\` stored 1.0, so you cannot push past 1.
Blender **divides by the total** of a vertex's weights before it moves it. Tried, all at a 90° bend:
- weight 0.3 on one bone alone moved the vertex exactly as far as weight 1.0;
- 0.3 + 0.3 on two bones gave the same place as 0.5 + 0.5.
So in Blender only the **ratios** matter, and an un-normalised mesh can look right here and still be wrong elsewhere. Game engines and exporters expect each vertex's weights to add up to 1: normalise before export (Weights ‣ Normalize All, \`bpy.ops.object.vertex_group_normalize_all(lock_active=False)\`; tried, weights 0.6, 0.5, 0.3, 0.1 became 0.4, 0.333, 0.2, 0.067).
A vertex with no weight on any deforming bone does not move at all. It stays behind when the character walks away: that is the stretched spike you see in a broken skin.

## Deform bones and control bones
Only bones with \`use_deform\` on move skin. Tried: a vertex weighted 1.0 to a control bone with \`use_deform = False\` stayed still while that bone moved 1 m. Automatic weights makes groups only for deform bones (tried: the rig had \`upper\`, \`lower\` and \`CTRL_x\`; the mesh got groups \`upper\` and \`lower\`). So turn deform off on controls, IK targets and poles BEFORE you skin, or they get skin and an engine gets bones it does not want.

## Automatic weights: what it does and when it fails
The manual: it works out each bone's influence "based on the distance from those vertices to a particular bone ('bone heat' algorithm)", and "can often lead to armatures which do not deform child objects in ways you would want". What we tried in Blender 5.3:
- On a clean tube with two bones, the joint vertices got 0.5 and 0.5, and every vertex's weights added up to between 0.986 and 1.000. Close to normalised, not exactly.
- **A separate piece inside the same object, hidden from the bones behind other skin, broke the WHOLE object.** A small cube joined into a tube, off to one side: Blender printed "Bone Heat Weighting: failed to find solution for one or more bones" and all 1,768 vertices got no weights, not just the cube's 8. The same cube as its own object, skinned at the same time, was weighted fine. Separate buttons, eyes, belts and armour pieces are the usual culprits: make them their own objects, or join them so they touch the body.
- **Parts that overlap get weights from each other.** Two legs as one object, each 20 cm across: overlapping by 2 cm, 506 of 3,520 vertices took weight from the other leg's bones; with a 1 cm gap, none did. Legs that touch, arms against the body, fingers that touch: part them in the rest pose before skinning.
- An open tube (no caps), every edge split, two pieces crossing each other, an object scale of 0.01 with the size in the mesh, and a whole setup 2 mm tall all weighted without trouble. So when automatic weights fails, look for a stray hidden piece first, not scale. Apply scale anyway (the bones pack says why).
- **It overwrites hand-painted work.** Tried: a group named after a bone, painted with 0.123, was replaced. A group whose name is not a bone (\`keep_me\`) was left alone. The manual warns the same.

## What ava_skin and ava_check_bend already do
ava_skin() uses Blender's bone heat on the main joints and fingers, shares each limb's weight along its twist bones, and gives the nearest bone anything the heat missed, so the whole-object failure above is caught for you. It keeps weights painted by hand unless you pass again=True. ava_check_bend() bends elbows, knees, shoulders, hips, wrists and spine, says where the skin folds or pinches, and counts vertices moved by a bone of the other side. Use them first. Use what is in this pack when you skin something they do not cover (a prop, a creature, a mechanical part), or to find out WHY a bend is wrong.

## Preserve Volume
Plain blending (linear) pulls joint skin towards the bone as it bends. Tried, vertices 0.2 m from the joint, weighted 0.5 and 0.5: at a 90° bend they sat 0.141 m from the joint, at 150° only 0.052 m: the joint thins to nothing. With \`use_deform_preserve_volume = True\` they stayed at 0.2 m both times. The manual: without it "rotations at joints tend to scale down the neighboring geometry"; with it there is a jump when a joint passes 180°. Turn it on for limbs that bend far. Whether a game engine does the same blending is the engine's choice, not Blender's: check your engine, and judge the bend you will see there.

## Bones per vertex, for game engines
Most game engines take only a few bones per vertex and drop the rest. Blender's glTF exporter writes 4 by default (tried: \`export_influence_nb\` defaults to 4), and the manual says models "may appear incorrectly in many viewers with value different to 4 or 8". For Unreal, Unity or Godot, check what your engine's import takes; do not trust a number from memory. To keep only the strongest: \`bpy.ops.object.vertex_group_limit_total(limit=4)\` (tried: from five weights it kept the four highest), then Normalize All, then bend again.

## How to check
- What a vertex follows: \`[(ob.vertex_groups[g.group].name, round(g.weight, 3)) for g in ob.data.vertices[i].groups]\`
- \`ob.vertex_groups['upper'].weight(i)\` raises RuntimeError "Vertex not in group" when the vertex is not in it (tried): use the line above to look, not \`weight()\`.
- Vertices that follow nothing: \`[v.index for v in ob.data.vertices if sum(g.weight for g in v.groups if ob.vertex_groups[g.group].name in arm.data.bones) < 1e-4]\` must be empty.
- Most bones on one vertex: \`max(len(v.groups) for v in ob.data.vertices)\`.
- Test a bend yourself: turn the bone, \`bpy.context.view_layer.update()\`, then read the moved mesh: \`dg = bpy.context.evaluated_depsgraph_get(); pts = [ob.matrix_world @ v.co for v in ob.evaluated_get(dg).data.vertices]\`. \`ob.data.vertices\` alone is the rest shape and never moves. Compare distances from the joint before and after; then look with ava_show().

## The manual
https://docs.blender.org/manual/en/5.3/modeling/modifiers/deform/armature.html
https://docs.blender.org/manual/en/5.3/animation/armatures/skinning/parenting.html
https://docs.blender.org/manual/en/5.3/sculpt_paint/weight_paint/editing.html
https://docs.blender.org/manual/en/5.3/scene_layout/object/editing/cleanup.html
https://docs.blender.org/manual/en/5.3/addons/scene_gltf2.html
`,
  checks: String.raw`
def setup(k=1.0, ctrl=False):
    fresh()
    arm = bpy.data.objects.new('Rig', bpy.data.armatures.new('Rig'))
    bpy.context.scene.collection.objects.link(arm); bpy.context.view_layer.objects.active = arm
    bpy.ops.object.mode_set(mode='EDIT')
    a = arm.data.edit_bones.new('upper'); a.head = (0, 0, 0); a.tail = (0, 0, k)
    b = arm.data.edit_bones.new('lower'); b.head = (0, 0, k); b.tail = (0, 0, 2 * k); b.parent = a; b.use_connect = True
    if ctrl:
        c = arm.data.edit_bones.new('CTRL_x'); c.head = (0.5, 0, 0); c.tail = (0.5, 0, 0.3); c.use_deform = False
    bpy.ops.object.mode_set(mode='OBJECT')
    return arm
def tube(k=1.0, caps=True, r=0.2, x=0.0):
    bpy.ops.mesh.primitive_cylinder_add(vertices=16, radius=r * k, depth=2 * k, location=(x, 0, k), end_fill_type='NGON' if caps else 'NOTHING')
    o = bpy.context.object
    bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.mesh.subdivide(number_cuts=9); bpy.ops.object.mode_set(mode='OBJECT')
    return o
def join(objs):
    vl = bpy.context.view_layer
    for x in vl.objects: x.select_set(False)
    for o in objs: o.select_set(True)
    vl.objects.active = objs[0]; bpy.ops.object.join(); return objs[0]
def skin(arm, objs):
    vl = bpy.context.view_layer
    for x in vl.objects: x.select_set(False)
    for o in objs: o.select_set(True)
    arm.select_set(True); vl.objects.active = arm
    bpy.ops.object.parent_set(type='ARMATURE_AUTO')
def unweighted(o):
    return sum(1 for v in o.data.vertices if sum(g.weight for g in v.groups) < 1e-4)
def moved(ob):
    dg = bpy.context.evaluated_depsgraph_get()
    return [ob.matrix_world @ v.co for v in ob.evaluated_get(dg).data.vertices]

# Automatic weights on a clean tube.
arm = setup(ctrl=True); cyl = tube(); skin(arm, [cyl])
mo = [m for m in cyl.modifiers if m.type == 'ARMATURE']
check('auto weights adds an Armature modifier', len(mo) == 1 and mo[0].object == arm)
check('modifier: vertex groups on, envelopes off, preserve volume off', mo[0].use_vertex_groups and not mo[0].use_bone_envelopes and not mo[0].use_deform_preserve_volume)
check('groups only for deform bones', sorted(g.name for g in cyl.vertex_groups) == ['lower', 'upper'], [g.name for g in cyl.vertex_groups])
sums = [sum(g.weight for g in v.groups) for v in cyl.data.vertices]
check('auto weights add up to about 1', 0.98 < min(sums) and max(sums) < 1.0001, (min(sums), max(sums)))
mid = [v for v in cyl.data.vertices if abs(v.co.z) < 0.05][0]
check('joint vertex is 0.5 and 0.5', all(abs(g.weight - 0.5) < 0.01 for g in mid.groups) and len(mid.groups) == 2)
top = max(cyl.data.vertices, key=lambda v: v.co.z)
try:
    cyl.vertex_groups['upper'].weight(top.index); raised = False
except RuntimeError:
    raised = True
check('weight() raises for a vertex not in the group', raised)
g2 = cyl.vertex_groups.new(name='test'); g2.add([0], 1.5, 'REPLACE')
check('weight is clamped to 1', abs(g2.weight(0) - 1.0) < 1e-6, g2.weight(0))
gl = bpy.ops.export_scene.gltf.get_rna_type().properties['export_influence_nb'].default
check('glTF exporter writes 4 bones per vertex by default', gl == 4, gl)

# How the Armature modifier blends weights.
arm = setup(ctrl=True)
me = bpy.data.meshes.new('p'); me.from_pydata([(0.1, 0, 1.5)] * 6, [], []); ob = bpy.data.objects.new('p', me)
bpy.context.scene.collection.objects.link(ob)
G = {n: ob.vertex_groups.new(name=n) for n in ('upper', 'lower', 'CTRL_x', 'Lower')}
G['lower'].add([0], 1.0, 'REPLACE')
G['lower'].add([1], 0.3, 'REPLACE')
G['lower'].add([2], 0.3, 'REPLACE'); G['upper'].add([2], 0.3, 'REPLACE')
G['lower'].add([3], 0.5, 'REPLACE'); G['upper'].add([3], 0.5, 'REPLACE')
G['CTRL_x'].add([4], 1.0, 'REPLACE')
G['Lower'].add([5], 1.0, 'REPLACE')
m = ob.modifiers.new('Armature', 'ARMATURE'); m.object = arm
bpy.context.view_layer.objects.active = arm; bpy.ops.object.mode_set(mode='POSE')
arm.pose.bones['lower'].rotation_quaternion = Quaternion((1, 0, 0), math.radians(90))
arm.pose.bones['CTRL_x'].location = (0, 1, 0)
bpy.context.view_layer.update()
p = moved(ob)
check('weight 1.0 follows the bone', (p[0] - Vector((0.1, -0.5, 1.0))).length < 1e-4, tuple(p[0]))
check('weight 0.3 alone moves like 1.0', (p[1] - p[0]).length < 1e-4, tuple(p[1]))
check('0.3+0.3 lands where 0.5+0.5 does', (p[2] - p[3]).length < 1e-4 and (p[2] - Vector((0.1, -0.25, 1.25))).length < 1e-4, tuple(p[2]))
check('group of a non-deform bone does nothing', (p[4] - Vector((0.1, 0, 1.5))).length < 1e-6)
check('group names are case-sensitive', (p[5] - Vector((0.1, 0, 1.5))).length < 1e-6)

# Preserve volume.
arm = setup()
me = bpy.data.meshes.new('pv'); me.from_pydata([(0, 0.2, 1), (0, -0.2, 1)], [], []); ob = bpy.data.objects.new('pv', me)
bpy.context.scene.collection.objects.link(ob)
for n in ('upper', 'lower'): ob.vertex_groups.new(name=n).add([0, 1], 0.5, 'REPLACE')
m = ob.modifiers.new('Armature', 'ARMATURE'); m.object = arm
pl = arm.pose.bones['lower']
res = {}
for ang in (90, 150):
    pl.rotation_quaternion = Quaternion((1, 0, 0), math.radians(ang))
    for pv in (False, True):
        m.use_deform_preserve_volume = pv; bpy.context.view_layer.update()
        res[(ang, pv)] = min((q - Vector((0, 0, 1))).length for q in moved(ob))
check('linear blend thins the joint at 90 deg', abs(res[(90, False)] - 0.141) < 0.002, res[(90, False)])
check('linear blend thins the joint more at 150 deg', abs(res[(150, False)] - 0.052) < 0.002, res[(150, False)])
check('preserve volume keeps the joint thickness', abs(res[(90, True)] - 0.2) < 0.002 and abs(res[(150, True)] - 0.2) < 0.002, (res[(90, True)], res[(150, True)]))

# A hidden separate piece in the same object breaks the whole object.
arm = setup(); t = tube(); bpy.ops.mesh.primitive_cube_add(size=0.2, location=(1.5, 0, 1.5))
whole = join([t, bpy.context.object]); skin(arm, [whole])
check('hidden piece: the WHOLE object gets no weights', unweighted(whole) == len(whole.data.vertices) == 1768, (unweighted(whole), len(whole.data.vertices)))
arm = setup(); t = tube(); bpy.ops.mesh.primitive_cube_add(size=0.2, location=(1.5, 0, 1.5)); cube = bpy.context.object
skin(arm, [t, cube])
check('same piece as its own object is weighted', unweighted(t) == 0 and unweighted(cube) == 0)

# Things that did NOT break automatic weights.
arm = setup(); t = tube(caps=False); skin(arm, [t]); ok1 = unweighted(t) == 0
arm = setup(); t = tube(); t.scale = (0.01, 0.01, 0.01); t.data.transform(Matrix.Scale(100, 4)); skin(arm, [t]); ok2 = unweighted(t) == 0
arm = setup(0.001); t = tube(0.001); skin(arm, [t]); ok3 = unweighted(t) == 0
arm = setup(); t = tube(); bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT'); bpy.ops.mesh.edge_split(type='EDGE'); bpy.ops.object.mode_set(mode='OBJECT'); skin(arm, [t]); ok4 = unweighted(t) == 0
check('open tube, scale 0.01, 2 mm tall, split edges all weighted', ok1 and ok2 and ok3 and ok4, (ok1, ok2, ok3, ok4))

# Overlapping legs take weights from each other; a gap stops it.
def legs(x):
    fresh()
    arm = bpy.data.objects.new('Rig', bpy.data.armatures.new('Rig'))
    bpy.context.scene.collection.objects.link(arm); bpy.context.view_layer.objects.active = arm
    bpy.ops.object.mode_set(mode='EDIT')
    for s, sx in (('l', x), ('r', -x)):
        a = arm.data.edit_bones.new('thigh_' + s); a.head = (sx, 0, 2); a.tail = (sx, 0, 1)
        b = arm.data.edit_bones.new('calf_' + s); b.head = (sx, 0, 1); b.tail = (sx, 0, 0); b.parent = a; b.use_connect = True
    bpy.ops.object.mode_set(mode='OBJECT')
    o = join([tube(r=0.1, x=x), tube(r=0.1, x=-x)])
    hp = o.vertex_groups.new(name='thigh_l'); hp.add([0], 0.123, 'REPLACE')
    keep = o.vertex_groups.new(name='keep_me'); keep.add([0], 0.4, 'REPLACE')
    skin(arm, [o])
    cross = 0
    for v in o.data.vertices:
        side = 'l' if (o.matrix_world @ v.co).x > 0 else 'r'
        if any(o.vertex_groups[g.group].name.endswith('_r' if side == 'l' else '_l') and g.weight > 0.01 for g in v.groups):
            cross += 1
    return o, cross
o, cross = legs(0.09)
check('overlapping legs share weights', cross > 300, cross)
o, cross = legs(0.105)
check('a 1 cm gap: no shared weights', cross == 0, cross)
w0 = {o.vertex_groups[g.group].name: g.weight for g in o.data.vertices[0].groups}
check('auto weights replace a hand-painted bone group', abs(w0.get('thigh_l', 0) - 0.123) > 1e-3, w0)
check('a group not named after a bone is kept', abs(w0.get('keep_me', 0) - 0.4) < 1e-6, w0)

# Limit Total and Normalize All.
fresh()
me = bpy.data.meshes.new('q'); me.from_pydata([(0, 0, 0)], [], []); ob = bpy.data.objects.new('q', me)
bpy.context.scene.collection.objects.link(ob); bpy.context.view_layer.objects.active = ob; ob.select_set(True)
for n, w in (('a', 0.5), ('b', 0.3), ('c', 0.1), ('d', 0.05), ('e', 0.6)): ob.vertex_groups.new(name=n).add([0], w, 'REPLACE')
bpy.ops.object.vertex_group_limit_total(limit=4)
names = sorted(ob.vertex_groups[g.group].name for g in ob.data.vertices[0].groups)
check('limit total keeps the 4 highest', names == ['a', 'b', 'c', 'e'], names)
bpy.ops.object.vertex_group_normalize_all(lock_active=False)
ws = {ob.vertex_groups[g.group].name: round(g.weight, 3) for g in ob.data.vertices[0].groups}
check('normalize all makes them add up to 1', abs(sum(ws.values()) - 1) < 0.002 and ws['e'] == 0.4 and ws['c'] == 0.067, ws)
`,
};
