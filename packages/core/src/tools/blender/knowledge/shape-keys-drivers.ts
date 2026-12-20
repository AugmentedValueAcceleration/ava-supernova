import type { KnowledgePack } from './types.js';

export const SHAPE_KEYS_DRIVERS: KnowledgePack = {
  id: 'shape-keys-drivers',
  title: 'Shape keys and drivers',
  about: 'Basis and relative keys, values and sliders, how keys add up, vertex group masks, corrective keys driven by a bone, driver variables and expressions, what reaches a game engine',
  text: `
## Shape keys: the Basis and the keys on top
A shape key stores a second position for every vertex of the same mesh. The first key is the **Basis**: the mesh's rest shape. Every other key is stored as full positions, but it acts as **the difference from its relative key** (the Basis unless you change \`relative_key\`).
- A mesh has no keys until you add one: \`me.shape_keys\` is \`None\` (tried). \`ob.shape_key_add(name='Basis')\` first, then \`k = ob.shape_key_add(name='Smile', from_mix=False)\`.
- Move vertices of a key with \`k.data[i].co\`. The Basis is \`me.shape_keys.reference_key\`; the order is \`me.shape_keys.key_blocks\`.
- **A new key's value is 1.0, not 0** (tried, on keys made by \`shape_key_add\` and by the operator). It looks harmless because a new key equals the Basis, but the moment you move its vertices the change shows at full strength. Set \`k.value = 0\` after you make a key that should start off.
- \`from_mix=True\` copies what you see now (all keys mixed); \`from_mix=False\` copies the Basis. Tried: with two keys at 1, a \`from_mix=True\` key held both moves.
- Shape keys never change \`me.vertices\`: tried, the original vertex stayed at (0, 0, 0) with keys at full. Read the shape you see from the evaluated mesh.

## How values mix
Each key adds **value × (its position − its relative key's position)** to the Basis. Keys add up:
- Tried: one key lifts a vertex 1 m in Z, another moves it 0.5 m in X. Both at 1: the vertex sits at (0.5, 0, 1). One at 0.5: half the move.
- \`value\` is held inside \`slider_min\`…\`slider_max\` (0 and 1 by default). Tried: \`value = 2\` gave 1. Raise \`slider_max\` first; at 2 the move doubled. \`slider_max\` itself stops at 10 (tried: 20 became 10), and \`slider_min\` can go negative (-1 reversed the move).
- \`relative_key\` set to another key measures the move from THAT key. Tried: a key relative to "Up" (lifted 1 m) undid the lift: (0.5, 0, -1) from the Basis. Leave keys relative to the Basis unless you mean it.
- Two keys that both move the same vertex add, so they can overshoot. Check the mix, not each key alone.

## Masks and corrective keys
- \`k.vertex_group = 'name'\` scales the key per vertex by that group's weight. Tried: weight 0.5 → half the move at value 1.
- A **corrective** key fixes a shape that a bone bends badly (an elbow that collapses, a knee that pinches). Pose the bone, sculpt the fix into a key, then let a **driver** turn the key on as the bone bends: 0 at rest, 1 at full bend.
- Craft (manual, Drivers ‣ Workflow & Examples, Improved Mesh Deformation): make the fix at the bend angle where it looks worst, and drive it from that same angle.

## Drivers: a value that follows another value
\`fc = k.driver_add('value'); d = fc.driver\`. A new driver is \`SCRIPTED\` with expression \`'0.0'\` (tried). Add variables, then write the expression in their names.
- **SINGLE_PROP**: any property by path. \`v.targets[0].id = ob; v.targets[0].data_path = '["ctl"]'\` reads a custom property.
- **TRANSFORMS**: a bone's or object's location, rotation or scale. \`t.id = arm; t.bone_target = 'forearm'; t.transform_type = 'ROT_X'; t.transform_space = 'LOCAL_SPACE'\`. Types: LOC_X…, ROT_X/Y/Z/W, SCALE_X…, SCALE_AVG; spaces: WORLD_SPACE, TRANSFORM_SPACE, LOCAL_SPACE. The value is in **radians**, and \`rotation_mode\` 'AUTO' reads a quaternion bone too (tried: 45° as a quaternion gave the same 0.5 as 45° Euler).
- **ROTATION_DIFF**: the angle between two bones or objects, in radians (tried: 45° gave 0.785; at rest it read 0.0004, not exactly 0, so never test it for equality).
- Also LOC_DIFF (distance) and CONTEXT_PROP.
- Tried: \`clamp(rx / radians(90), 0, 1)\` on an elbow's ROT_X gave 0 at 0°, 0.5 at 45°, 1 at 90°, and stayed 1 at 120°.
- \`d.type = 'AVERAGE'\` with one variable passes the value straight through, with no expression at all.

## Simple expressions, and the Auto Run trap
Blender evaluates "simple expressions" itself, without Python: arithmetic, comparisons, \`if … else\`, and functions like \`min max abs sqrt pow sin degrees radians clamp lerp smoothstep\`, the \`frame\` variable (tried: all report \`d.is_simple_expression == True\`). \`c**2\`, \`round()\`, \`float()\` and anything with \`bpy\` are not simple.
- When **Auto Run Python Scripts** is off (the default, and so in a fresh headless Blender), Python expressions are restricted. Tried: \`c * bpy.context.scene.render.fps / 24\` gave 0, \`is_valid\` became False and Blender printed "restricted access disallows name 'context', enable auto-execution to support". \`c**2\` and \`round(c, 1)\` still ran.
- A function you put in \`bpy.app.driver_namespace\` is not saved with the file. Tried: it worked in the session; after saving and reopening, the function was gone, Blender refused the name ("restricted access disallows name 'triple'") and the driver stayed invalid.
- So: keep drivers to simple expressions or AVERAGE. They work on every machine, with no trust prompt.

## A driver updates only when Blender re-evaluates
Setting a driver's source from Python does not run the driver. Tried:
- Read straight after the change: the old value.
- \`ob['ctl'] = 0.6\` then \`scene.frame_set(1)\`: still the old value. A custom property set from Python is not "tagged" as changed.
- \`ob.update_tag()\` then \`bpy.context.view_layer.update()\`: the new value. For a bone's pose, \`view_layer.update()\` or \`frame_set\` was enough.
- Animated sources follow the frame: a bone keyed 0° at frame 1 and 90° at 10 gave the key 0, 0.417, 1 at frames 1, 5, 10.

## What reaches a game engine
- Shape keys export as **morph targets** (glTF): tried, the .glb mesh had all four keys as targets, names in \`extras.targetNames\`.
- **The driver itself does not export**; glTF has no drivers. The exporter **samples** a driven key into the clip instead: tried, the bend clip got a \`weights\` channel. The manual (glTF 2.0, Animations) says this needs the mesh to be a **direct child of the armature** whose bones drive it; tried, with the parent cleared the \`weights\` channel was gone.
- For FBX or any other route, bake the driven value to keys on the key's \`value\` before export, frame by frame, then remove the driver.
- Your props already use this: the light of a glowing part is a shape key named \`EmissiveStrength\`, driven by the rig's \`["glow"]\` property with an AVERAGE driver. The export samples it into each clip; in Unreal the curve then drives the material once it is marked Material on the skeleton.

## How to check
- Keys and values: \`[(k.name, round(k.value, 3), k.relative_key.name, k.vertex_group) for k in me.shape_keys.key_blocks]\`.
- The shape you see: \`ob.evaluated_get(bpy.context.evaluated_depsgraph_get()).data.vertices[i].co\`.
- Drivers and their health: \`[(f.data_path, f.driver.expression, f.driver.is_valid, f.driver.is_simple_expression) for f in me.shape_keys.animation_data.drivers]\`.
- Drive it through: set the bone, \`bpy.context.view_layer.update()\`, read \`k.value\`; do it at rest, half and full bend.

## The manual
https://docs.blender.org/manual/en/5.3/animation/shape_keys/introduction.html
https://docs.blender.org/manual/en/5.3/animation/shape_keys/shape_keys_panel.html
https://docs.blender.org/manual/en/5.3/animation/drivers/drivers_panel.html
https://docs.blender.org/manual/en/5.3/animation/drivers/introduction.html
https://docs.blender.org/manual/en/5.3/animation/drivers/workflow_examples.html
https://docs.blender.org/manual/en/5.3/addons/scene_gltf2.html
`,
  checks: String.raw`
import os, tempfile, struct, json
fresh()
vl = bpy.context.view_layer
me = bpy.data.meshes.new('m'); me.from_pydata([(0, 0, 0), (1, 0, 0), (0, 1, 0)], [], [(0, 1, 2)]); ob = bpy.data.objects.new('m', me)
bpy.context.scene.collection.objects.link(ob); vl.objects.active = ob
check('no shape keys at first', me.shape_keys is None)
b = ob.shape_key_add(name='Basis')
check('first key is the reference', me.shape_keys.reference_key.name == 'Basis' and me.shape_keys.use_relative)
up = ob.shape_key_add(name='Up', from_mix=False); up.data[0].co.z += 1
side = ob.shape_key_add(name='Side', from_mix=False); side.data[0].co.x += 0.5
check('new key value is 1.0', up.value == 1.0 and side.value == 1.0)
bpy.ops.object.shape_key_add(from_mix=False)
check('operator key value is 1.0 too', ob.active_shape_key.value == 1.0)
ob.shape_key_remove(ob.active_shape_key)
check('defaults: slider 0..1, relative to Basis', up.slider_min == 0 and up.slider_max == 1 and up.relative_key.name == 'Basis')
co = lambda: ob.evaluated_get(bpy.context.evaluated_depsgraph_get()).data.vertices[0].co.copy()
check('two keys at 1 add their offsets', (co() - Vector((0.5, 0, 1))).length < 1e-5, tuple(co()))
up.value = 0.5; side.value = 0
check('value 0.5 = half the move', (co() - Vector((0, 0, 0.5))).length < 1e-5)
up.value = 2
check('value clamped to slider_max', up.value == 1.0)
up.slider_max = 2; up.value = 2
check('raised slider_max doubles the move', (co() - Vector((0, 0, 2))).length < 1e-5)
up.slider_max = 20
check('slider_max stops at 10', up.slider_max == 10)
up.slider_min = -1; up.value = -1
check('negative value reverses', (co() - Vector((0, 0, -1))).length < 1e-5)
up.slider_min = 0; up.slider_max = 1; up.value = 1; side.value = 1
mix = ob.shape_key_add(name='Mix', from_mix=True)
check('from_mix copies what you see', (Vector(mix.data[0].co) - Vector((0.5, 0, 1))).length < 1e-5)
check('me.vertices never change', Vector(me.vertices[0].co).length < 1e-6)
ob.shape_key_remove(mix)
side.value = 0
g = ob.vertex_groups.new(name='half'); g.add([0], 0.5, 'REPLACE'); up.vertex_group = 'half'
check('vertex group mask scales the key', (co() - Vector((0, 0, 0.5))).length < 1e-5)
up.vertex_group = ''
side.relative_key = up; up.value = 0; side.value = 1
check('relative_key measures from that key', (co() - Vector((0.5, 0, -1))).length < 1e-5, tuple(co()))
side.relative_key = b; side.value = 0
# Drivers on a custom property
ob['ctl'] = 0.0
k = ob.shape_key_add(name='K'); k.value = 0
d = k.driver_add('value').driver
check('new driver is SCRIPTED 0.0', d.type == 'SCRIPTED' and d.expression == '0.0')
v = d.variables.new(); check('new variable is SINGLE_PROP', v.type == 'SINGLE_PROP')
v.name = 'c'; v.targets[0].id = ob; v.targets[0].data_path = '["ctl"]'; d.expression = 'c * 0.5'
ob['ctl'] = 1.0
check('driver not run until update', k.value == 0.0)
vl.update()
check('view_layer.update runs it', abs(k.value - 0.5) < 1e-5)
ob['ctl'] = 0.6; bpy.context.scene.frame_set(1)
check('custom prop change alone is not seen', abs(k.value - 0.5) < 1e-5, k.value)
ob.update_tag(); vl.update()
check('update_tag + update sees it', abs(k.value - 0.3) < 1e-5, k.value)
simple = ['clamp(c * 2, 0, 1)', 'sin(c) if c > 0 else 0', 'max(c, 0.2)', 'abs(c)', 'pow(c, 2)', 'sqrt(c)', 'degrees(c)', 'smoothstep(0, 1, c)', 'lerp(0, 1, c)', 'frame / 100', 'int(c * 10) / 10']
not_simple = ['c**2', 'round(c, 1)', 'float(c)', 'c * bpy.context.scene.render.fps / 24']
res = {}
for e in simple + not_simple:
    d.expression = e; res[e] = d.is_simple_expression
check('simple expressions', all(res[e] for e in simple), res)
check('not simple', not any(res[e] for e in not_simple), res)
check('Auto Run is off in a fresh Blender', bpy.context.preferences.filepaths.use_scripts_auto_execute is False)
ob['ctl'] = 0.5
def drv(name, e):
    kb = ob.shape_key_add(name=name); kb.value = 0
    dd = kb.driver_add('value').driver; vv = dd.variables.new(); vv.name = 'c'; vv.targets[0].id = ob; vv.targets[0].data_path = '["ctl"]'; dd.expression = e
    return kb, dd
kp, dp = drv('Py', 'c * bpy.context.scene.render.fps / 24')
kq, dq = drv('Pow', 'c**2')
kr, dr = drv('Round', 'round(c, 1)')
ob.update_tag(); vl.update()
check('bpy expression blocked without Auto Run', kp.value == 0.0 and not dp.is_valid)
check('c**2 and round() still run', abs(kq.value - 0.25) < 1e-5 and abs(kr.value - 0.5) < 1e-5)
ka = ob.shape_key_add(name='Avg'); ka.value = 0; da = ka.driver_add('value').driver; da.type = 'AVERAGE'
va = da.variables.new(); va.targets[0].id = ob; va.targets[0].data_path = '["ctl"]'; vl.update()
check('AVERAGE passes the value through', abs(ka.value - 0.5) < 1e-5)
bpy.app.driver_namespace['triple'] = lambda x: x * 3
kt, dt = drv('Fn', 'triple(c) / 10'); vl.update()
check('namespace function works in the session', abs(kt.value - 0.15) < 1e-5)
dd0 = tempfile.mkdtemp(); p = os.path.join(dd0, 'd.blend'); bpy.ops.wm.save_as_mainfile(filepath=p)
del bpy.app.driver_namespace['triple']
bpy.ops.wm.open_mainfile(filepath=p, load_ui=False)
ob = bpy.data.objects['m']; fn = [f for f in ob.data.shape_keys.animation_data.drivers if 'Fn' in f.data_path][0]
check('namespace function lost after reopening', 'triple' not in bpy.app.driver_namespace and not fn.driver.is_valid)
# Corrective key on a bone, ROTATION_DIFF, glTF export
fresh(); vl = bpy.context.view_layer
arm = bpy.data.objects.new('Armature', bpy.data.armatures.new('Armature')); bpy.context.scene.collection.objects.link(arm); vl.objects.active = arm
bpy.ops.object.mode_set(mode='EDIT')
a = arm.data.edit_bones.new('upper'); a.head = (0, 0, 0); a.tail = (0, 0, 1)
c = arm.data.edit_bones.new('lower'); c.head = (0, 0, 1); c.tail = (0, 0, 2); c.parent = a; c.use_connect = True
bpy.ops.object.mode_set(mode='OBJECT')
me = bpy.data.meshes.new('m'); me.from_pydata([(0.1, 0, 0.5), (0.1, 0, 1), (0.1, 0, 1.5)], [], [(0, 1, 2)]); ob = bpy.data.objects.new('m', me)
bpy.context.scene.collection.objects.link(ob); ob.parent = arm
ob.vertex_groups.new(name='upper').add([0, 1, 2], 1.0, 'REPLACE'); ob.modifiers.new('Armature', 'ARMATURE').object = arm
ob.shape_key_add(name='Basis'); fix = ob.shape_key_add(name='ElbowFix'); fix.value = 0; fix.data[1].co.y = -0.2
d = fix.driver_add('value').driver
v = d.variables.new(); v.name = 'rx'; v.type = 'TRANSFORMS'
t = v.targets[0]; t.id = arm; t.bone_target = 'lower'; t.transform_type = 'ROT_X'; t.transform_space = 'LOCAL_SPACE'
check('variable types', [e.identifier for e in v.bl_rna.properties['type'].enum_items] == ['SINGLE_PROP', 'TRANSFORMS', 'ROTATION_DIFF', 'LOC_DIFF', 'CONTEXT_PROP'])
check('transform spaces', [e.identifier for e in t.bl_rna.properties['transform_space'].enum_items] == ['WORLD_SPACE', 'TRANSFORM_SPACE', 'LOCAL_SPACE'])
check('rotation_mode AUTO by default', t.rotation_mode == 'AUTO')
d.expression = 'clamp(rx / radians(90), 0, 1)'
pb = arm.pose.bones['lower']; pb.rotation_mode = 'XYZ'; got = []
for deg in (0, 45, 90, 120):
    pb.rotation_euler = (math.radians(deg), 0, 0); vl.update(); got.append(round(fix.value, 3))
check('corrective key follows the bend', got == [0, 0.5, 1, 1], got)
pb.rotation_mode = 'QUATERNION'; pb.rotation_quaternion = (math.cos(math.radians(22.5)), math.sin(math.radians(22.5)), 0, 0); vl.update()
check('AUTO reads a quaternion bone', abs(fix.value - 0.5) < 1e-3, fix.value)
k2 = ob.shape_key_add(name='Diff'); k2.value = 0; d2 = k2.driver_add('value').driver
v2 = d2.variables.new(); v2.name = 'a'; v2.type = 'ROTATION_DIFF'
v2.targets[0].id = arm; v2.targets[0].bone_target = 'upper'; v2.targets[1].id = arm; v2.targets[1].bone_target = 'lower'; d2.expression = 'a'
vl.update(); check('ROTATION_DIFF in radians', abs(k2.value - math.radians(45)) < 1e-3, k2.value)
pb.rotation_quaternion = (1, 0, 0, 0); vl.update()
check('ROTATION_DIFF at rest is near, not exactly, 0', 0 <= k2.value < 0.01, k2.value)
arm.animation_data_create(); arm.animation_data.action = bpy.data.actions.new('Bend'); pb.rotation_mode = 'XYZ'
for f, deg in ((1, 0), (10, 90)):
    pb.rotation_euler = (math.radians(deg), 0, 0); pb.keyframe_insert('rotation_euler', frame=f)
sc = bpy.context.scene; sc.frame_start = 1; sc.frame_end = 10; got = []
for f in (1, 5, 10):
    sc.frame_set(f); got.append(round(fix.value, 3))
check('driven key follows the animated bone', got == [0, 0.417, 1], got)
def glb(path):
    for o in bpy.data.objects: o.select_set(True)
    bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', use_selection=True, export_animations=True)
    bb = open(path, 'rb').read(); n = struct.unpack('<I', bb[12:16])[0]; return json.loads(bb[20:20 + n])
dd0 = tempfile.mkdtemp(); js = glb(os.path.join(dd0, 'a.glb'))
check('shape keys export as morph targets', js['meshes'][0]['primitives'][0].get('targets') and js['meshes'][0]['extras']['targetNames'] == ['ElbowFix', 'Diff'], js['meshes'][0].get('extras'))
paths = {c['target']['path'] for an in js.get('animations', []) for c in an['channels']}
check('driven key sampled as weights (direct child)', 'weights' in paths, paths)
ob.parent = None
js = glb(os.path.join(dd0, 'b.glb'))
paths = {c['target']['path'] for an in js.get('animations', []) for c in an['channels']}
check('not a direct child: no weights channel', 'weights' not in paths, paths)
`,
};
