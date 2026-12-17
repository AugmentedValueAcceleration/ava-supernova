/**
 * The made-up body and test skeleton the Blender character and movement tests
 * share. Nobody's real skeleton: every Unreal 5 bone name and parent from the
 * facts, placed on a body made of tubes.
 */
/** A made-up human body and its joints: height h, width w, facing -Y, arms 45 degrees down. */
export const BODY_PY = String.raw`
import bpy, math, json
from mathutils import Vector
def joints(h=1.8, w=1.0):
    k = h / 1.8; J = {}
    J['pelvis'] = (0, 0, 0.95 * k); J['spine_01'] = (0, 0, 1.00 * k); J['spine_03'] = (0, 0, 1.16 * k); J['spine_05'] = (0, 0, 1.32 * k)
    J['neck_01'] = (0, 0, 1.45 * k); J['head'] = (0, 0, 1.56 * k)
    for s, m in (('l', 1), ('r', -1)):
        sh = Vector((m * 0.19 * k * w, 0, 1.40 * k)); d = Vector((m * math.cos(math.radians(45)), 0, -math.sin(math.radians(45))))
        J['clavicle_' + s] = (m * 0.03 * k, 0, 1.40 * k); J['upperarm_' + s] = tuple(sh)
        J['lowerarm_' + s] = tuple(sh + d * 0.28 * k); J['hand_' + s] = tuple(sh + d * 0.54 * k)
        J['thigh_' + s] = (m * 0.10 * k * w, 0, 0.92 * k); J['calf_' + s] = (m * 0.10 * k * w, 0, 0.50 * k)
        J['foot_' + s] = (m * 0.10 * k * w, 0.02 * k, 0.08 * k); J['ball_' + s] = (m * 0.10 * k * w, -0.12 * k, 0.02 * k)
    return J
def body(name, h=1.8, w=1.0):
    """Limbs as tubes, a torso and a head: one mesh. Returns it and its joints."""
    J = joints(h, w); k = h / 1.8; parts = []
    def tube(a, b, r):
        a, b = Vector(a), Vector(b); d = b - a
        bpy.ops.mesh.primitive_cylinder_add(vertices=16, radius=r, depth=d.length, location=(a + b) / 2)
        o = bpy.context.object; o.rotation_mode = 'QUATERNION'; o.rotation_quaternion = d.to_track_quat('Z', 'Y'); parts.append(o)
    def ball(p, r):
        bpy.ops.mesh.primitive_uv_sphere_add(segments=16, ring_count=10, radius=r, location=p); parts.append(bpy.context.object)
    for s in 'lr':
        tube(J['upperarm_' + s], J['lowerarm_' + s], 0.045 * k * w); ball(J['lowerarm_' + s], 0.045 * k * w)
        tube(J['lowerarm_' + s], J['hand_' + s], 0.038 * k * w); ball(J['hand_' + s], 0.03 * k * w)
        hd = (Vector(J['hand_' + s]) - Vector(J['lowerarm_' + s])).normalized()
        bpy.ops.mesh.primitive_cube_add(location=Vector(J['hand_' + s]) + hd * 0.1 * k); h_ = bpy.context.object
        h_.rotation_mode = 'QUATERNION'; h_.rotation_quaternion = hd.to_track_quat('Z', 'Y'); h_.scale = (0.045 * k, 0.016 * k, 0.09 * k); parts.append(h_)
        tube(J['thigh_' + s], J['calf_' + s], 0.07 * k * w); ball(J['calf_' + s], 0.06 * k * w)
        tube(J['calf_' + s], J['foot_' + s], 0.05 * k * w); ball(J['upperarm_' + s], 0.05 * k * w)
        bpy.ops.mesh.primitive_cube_add(location=(J['foot_' + s][0], -0.04 * k, 0.035 * k)); f = bpy.context.object
        f.scale = (0.045 * k * w, 0.12 * k, 0.035 * k); parts.append(f)
    bpy.ops.mesh.primitive_cube_add(location=(0, 0, 1.17 * k)); t = bpy.context.object; t.scale = (0.14 * k * w, 0.10 * k * w, 0.25 * k); parts.append(t)
    tube(J['spine_05'], J['head'], 0.05 * k); ball((0, 0, 1.64 * k), 0.11 * k)
    for o in parts:
        o.select_set(True)
    bpy.context.view_layer.objects.active = parts[0]
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    bpy.ops.object.join(); o = bpy.context.object; o.name = name
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    return o, J
`;

/** A test skeleton with every Unreal 5 bone, written the way Unreal writes one. */
export const SKELETON_PY = String.raw`
import bpy, sys, json
from mathutils import Vector
${BODY_PY}
out, bones = sys.argv[sys.argv.index('--') + 1:]
bones = json.loads(open(bones).read())
bpy.ops.wm.read_factory_settings(use_empty=True)
mesh, J = body('SKM_Test')
d = bpy.data.armatures.new('root'); rig = bpy.data.objects.new('root', d); bpy.context.scene.collection.objects.link(rig)
bpy.context.view_layer.objects.active = rig; bpy.ops.object.mode_set(mode='EDIT')
kids = {}
for n, p in bones:
    kids.setdefault(p, []).append(n)
def place(n, p):
    if n in J:
        return Vector(J[n])
    if n.startswith('ik_') or n in ('interaction',):
        twin = {'ik_hand_gun': 'hand_r', 'ik_hand_l': 'hand_l', 'ik_hand_r': 'hand_r', 'ik_foot_l': 'foot_l', 'ik_foot_r': 'foot_r'}.get(n)
        return Vector(J[twin]) if twin else Vector((0, 0, 0))
    if n == 'center_of_mass':
        return Vector(J['pelvis'])
    at = pos[p]
    main = [c for c in kids.get(p, []) if c in J]
    if 'twist' in n and main:
        return at + (Vector(J[main[0]]) - at) * (0.25 if n.endswith(('01_l', '01_r')) else 0.6)
    return at + Vector((0.004, 0, 0))
pos = {}
for n, p in bones:
    if n == 'root':
        continue
    pos[n] = place(n, p)
    e = d.edit_bones.new(n); e.head = pos[n]; e.tail = pos[n] + Vector((0, 0, 0.05))
for n, p in bones:
    if n != 'root' and p and p != 'root':
        d.edit_bones[n].parent = d.edit_bones[p]
bpy.ops.object.mode_set(mode='OBJECT')
import numpy as np
names = list(J); at = np.array([J[n] for n in names])
groups = {n: mesh.vertex_groups.new(name=n) for n in names}
for v in mesh.data.vertices:
    groups[names[int(np.argmin(((at - np.array(v.co)) ** 2).sum(1)))]].add([v.index], 1.0, 'REPLACE')
mesh.parent = rig; mesh.modifiers.new('Armature', 'ARMATURE').object = rig
bpy.ops.object.select_all(action='SELECT')
bpy.ops.export_scene.fbx(filepath=out, use_selection=True, add_leaf_bones=False, bake_anim=False)
print('MADE', len(d.bones))
`;

