import type { KnowledgePack } from './types.js';

export const PHYSICS: KnowledgePack = {
  id: 'physics',
  title: 'Physics',
  about: 'cloth, soft body and rigid body from script, point caches and baking, stepping frames in order, collisions and pinning, getting a simulation into a game engine',
  text: `
## Adding physics from a script
- **Cloth**: \`m = ob.modifiers.new('Cloth', 'CLOTH')\`. Settings on \`m.settings\` (\`mass\` 0.3 kg and \`quality\` 5 by default, tried), the cache on \`m.point_cache\`.
- **Soft body**: \`ob.modifiers.new('Softbody', 'SOFT_BODY')\`; settings on \`ob.soft_body\`, the cache on the modifier's \`point_cache\`.
- **Collision** (what cloth and soft bodies bump into): \`ob.modifiers.new('Collision', 'COLLISION')\`; its settings appear on \`ob.collision\` (\`thickness_outer\` 0.02 m by default, tried).
- **Rigid body** is not a modifier: with the object active, \`bpy.ops.rigidbody.object_add(type='ACTIVE')\` (or \`'PASSIVE'\`). It works headless with the object active (tried). The first one creates \`scene.rigidbody_world\` (tried: None before, made by the first add) and puts the object in its collection.
- The manual (Rigid Body ‣ Tips): if a body does not need to change scale during the simulation, apply its scale first. It also says objects under about 20 cm across are unstable, and very small or fast ones can pass through each other.

## Rigid bodies: active, passive, shapes
- **ACTIVE** falls and is pushed. **PASSIVE** stays where it is and others hit it: floors, walls. A passive object you keyframe must have \`rigid_body.kinematic = True\` (Animated), or the manual (Tips) says the solver still treats it as sitting at its start. Tried: a 1 m cube from z 3 came to rest at z 0.5 on a passive plane.
- Defaults (tried): \`mass\` 1 kg, \`collision_shape\` \`'CONVEX_HULL'\`, \`friction\` 0.5, \`restitution\` 0 (no bounce). Shapes: BOX, SPHERE, CAPSULE, CYLINDER, CONE, CONVEX_HULL, MESH, COMPOUND.
- Advice: a convex hull wraps the object like shrink-film, so a bowl or an arch acts solid; use \`'MESH'\` for a hollow passive object and simple shapes where they fit. The manual (Tips) warns mesh shapes have no thickness, so fast objects pass through them more easily. Mass does not change how fast things fall (tried: mass 3 fell the same as mass 1); it matters when bodies push each other.
- **The simulation does not move \`location\`.** Tried: the cube rested at z 0.5 in \`matrix_world\`, while \`ob.location.z\` still said 3. Read \`matrix_world\`, or bake to keys.

## Point caches: the simulation is a recording
Each simulation records frames into a **point cache** (\`frame_start\` 1, \`frame_end\` 250 by default, tried). \`pc.info\` tells you what it holds ("20 frames in memory (59 KiB)").
- **Change a setting and the recording is stale, but still shown.** Tried: after changing cloth mass, frame 20 showed the OLD result and \`pc.info\` said "cache is outdated!". Only going back to \`frame_start\` and stepping again gave the new result.
- **Baking** saves the recording for good: \`with bpy.context.temp_override(point_cache=m.point_cache): bpy.ops.ptcache.bake(bake=True)\` (tried headless, \`is_baked\` True). After a bake, changing a setting does nothing at all: tried, \`is_outdated\` stayed False and the old motion kept playing. Free it first: \`bpy.ops.ptcache.free_bake()\` with the same override (tried: \`is_baked\` went False).
- Rigid bodies share one cache: \`scene.rigidbody_world.point_cache\`. Changing a body set \`is_outdated\` True (tried).

## Step every frame, in order, from the start
A simulation can only work out a frame from the frame before. Go to \`frame_start\`, then \`scene.frame_set(f)\` for every frame in turn. Jumping is wrong, and wrong in different ways:
- **Cloth** jumped from 1 to 20 did ONE big step: tried, its lowest point was z 0.37 instead of 0.02, and \`pc.info\` said "not exact since frame 1".
- **Rigid bodies** do not move at all on a jump: tried, from frame 1 straight to 15 (and then 16) the cube stayed at z 3.0; stepped to 3 and then jumped to 10 it stayed at its frame 3 height.
- Once a range is cached or baked, jumping inside it is fine (tried: baked cloth at 15 read the same after a jump from 1).
- Keep tests short: a 10×10 cloth for 30 frames took well under a second.

## Cloth: pinning, colliding, soft body goals
- **Pin** with a vertex group: \`m.settings.vertex_group_mass = 'pin'\`. Pinned vertices hold their place (weight 1 = fully held). Tried: a grid pinned along one edge hung from it; the pinned edge stayed at z 1.
- A **collision** object stops cloth: tried, a 2 m cloth dropped on a 1 m cube rested at z 0.535 (the top at 0.5 plus the thickness), the edges hanging below.
- Soft bodies have **Goal on by default** (\`use_goal\` True, \`goal_default\` 0.7, tried): with no goal group the whole body is held in place. Tried: with Goal on an icosphere sank 0.02 m in 20 frames; with \`use_goal = False\` it fell 1.7 m. Turn Goal off for a body that should fall, or give it a goal vertex group for the parts that stay.

## Into a game engine
A game engine does not run Blender's simulation. Bake the result into something it plays:
- **Rigid bodies → keyframes.** \`bpy.ops.rigidbody.bake_to_keyframes\` **fails headless** (tried: it calls an internal keyframe operator whose context check fails, "keyframe_insert_by_name.poll() failed"). Do it with data: step the frames and store \`matrix_world\` per frame, \`bpy.ops.rigidbody.object_remove()\`, then for each frame set \`ob.matrix_world\` and \`keyframe_insert('location')\` and \`keyframe_insert('rotation_euler')\` (tried: the keyed cube matched the simulation, frame by frame, and jumping now works). Then it exports like any animation.
- **Cloth → shape keys or Alembic.** \`bpy.ops.object.modifier_apply_as_shapekey(modifier='Cloth', keep_modifier=True)\` with \`temp_override(object=ob, active_object=ob)\` saves the current frame's cloth as a key (tried). One key per frame, keyed on and off, is a morph-target animation: heavy, so keep it to short clips and low vertex counts.
- \`bpy.ops.wm.alembic_export(filepath=…, start=1, end=10, selected=True)\` writes the moving cloth as a vertex cache (tried: a file was written). Whether an engine imports it, and how, is that engine's business: check its docs.
- For a cape or hair on a game character, the usual craft is bones driven by the engine's own physics, not a baked sim: a baked sim cannot react to the player.

## How to check
- What the cache holds: \`(pc.frame_start, pc.frame_end, pc.info, pc.is_baked, pc.is_outdated)\`.
- Step it right: \`sc.frame_set(pc.frame_start)\`, then \`for f in range(pc.frame_start + 1, end + 1): sc.frame_set(f)\`.
- Cloth or soft body shape now: \`ev = ob.evaluated_get(bpy.context.evaluated_depsgraph_get())\`, then \`min((ob.matrix_world @ v.co).z for v in ev.data.vertices)\` (did it go through the floor?).
- Rigid body place now: \`ob.matrix_world.translation\`, never \`ob.location\`.
- Who is in the world: \`[o.name for o in sc.rigidbody_world.collection.objects]\`, \`[(o.name, o.rigid_body.type) for o in sc.objects if o.rigid_body]\`.

## The manual
https://docs.blender.org/manual/en/5.3/physics/baking.html
https://docs.blender.org/manual/en/5.3/physics/rigid_body/world.html
https://docs.blender.org/manual/en/5.3/physics/rigid_body/tips.html
https://docs.blender.org/manual/en/5.3/modeling/modifiers/physics/cloth.html
https://docs.blender.org/manual/en/5.3/physics/cloth/settings/shape.html
https://docs.blender.org/manual/en/5.3/physics/soft_body/forces/exterior.html
`,
  checks: String.raw`
import os, tempfile
fresh()
sc = bpy.context.scene; vl = bpy.context.view_layer
def evz(ob):
    e = ob.evaluated_get(bpy.context.evaluated_depsgraph_get()); return [(ob.matrix_world @ v.co).z for v in e.data.vertices]
def cloth(name, x):
    bpy.ops.mesh.primitive_grid_add(x_subdivisions=8, y_subdivisions=8, size=1, location=(x, 0, 1))
    ob = bpy.context.object; ob.name = name
    g = ob.vertex_groups.new(name='pin'); g.add([i for i, v in enumerate(ob.data.vertices) if v.co.y > 0.49], 1.0, 'REPLACE')
    m = ob.modifiers.new('Cloth', 'CLOTH'); m.settings.vertex_group_mass = 'pin'
    return ob, m
A, ma = cloth('A', 0)
check('cloth defaults', abs(ma.settings.mass - 0.3) < 1e-6 and ma.settings.quality == 5)
check('cache defaults 1..250', ma.point_cache.frame_start == 1 and ma.point_cache.frame_end == 250)
sc.frame_set(1)
for f in range(2, 21): sc.frame_set(f)
stepped = min(evz(A))
pinned = [(A.matrix_world @ v.co).z for v in A.evaluated_get(bpy.context.evaluated_depsgraph_get()).data.vertices]
check('stepped cloth falls', stepped < 0.1, stepped)
check('pinned edge stays at z 1', abs(max(evz(A)) - 1.0) < 1e-4)
check('info reports frames in memory', '20 frames in memory' in ma.point_cache.info, ma.point_cache.info)
B, mb = cloth('B', 3)
sc.frame_set(1); sc.frame_set(20)
check('cloth jump = one big step, different result', min(evz(B)) - stepped > 0.2 and 'not exact' in mb.point_cache.info, (min(evz(B)), mb.point_cache.info))
ma.settings.mass = 5.0; sc.frame_set(20)
check('changed setting: old result still shown, cache outdated', abs(min(evz(A)) - stepped) < 1e-6 and 'outdated' in ma.point_cache.info)
sc.frame_set(1)
for f in range(2, 21): sc.frame_set(f)
check('restepped from the start: new result', abs(min(evz(A)) - stepped) > 0.01)
# collision + bake + shape key + alembic
fresh(); sc = bpy.context.scene
bpy.ops.mesh.primitive_cube_add(size=1, location=(0, 0, 0)); blk = bpy.context.object
blk.modifiers.new('Collision', 'COLLISION')
check('collision settings appear', blk.collision is not None and abs(blk.collision.thickness_outer - 0.02) < 1e-6)
bpy.ops.mesh.primitive_grid_add(x_subdivisions=10, y_subdivisions=10, size=2, location=(0, 0, 1)); cl = bpy.context.object
m = cl.modifiers.new('Cloth', 'CLOTH'); m.point_cache.frame_end = 30
def centre(ob):
    e = ob.evaluated_get(bpy.context.evaluated_depsgraph_get())
    return min((ob.matrix_world @ v.co).z for v in e.data.vertices if abs(v.co.x) < 0.15 and abs(v.co.y) < 0.15)
for f in range(1, 31): sc.frame_set(f)
check('cloth rests on the collision cube', 0.5 < centre(cl) < 0.6 and min(evz(cl)) < 0.4, (centre(cl), min(evz(cl))))
with bpy.context.temp_override(point_cache=m.point_cache):
    r = bpy.ops.ptcache.bake(bake=True)
check('ptcache.bake works headless', r == {'FINISHED'} and m.point_cache.is_baked)
sc.frame_set(15); a15 = centre(cl)
m.settings.mass = 3.0
check('after a bake a setting change does not outdate it', m.point_cache.is_baked and not m.point_cache.is_outdated)
sc.frame_set(1); sc.frame_set(15)
check('jumping inside a bake is fine', abs(centre(cl) - a15) < 1e-6)
with bpy.context.temp_override(object=cl, active_object=cl):
    r = bpy.ops.object.modifier_apply_as_shapekey(modifier='Cloth', keep_modifier=True)
check('cloth frame saved as a shape key', r == {'FINISHED'} and [k.name for k in cl.data.shape_keys.key_blocks] == ['Basis', 'Cloth'] and len(cl.modifiers) == 1)
with bpy.context.temp_override(point_cache=m.point_cache):
    bpy.ops.ptcache.free_bake()
check('free_bake clears it', not m.point_cache.is_baked)
p = os.path.join(tempfile.mkdtemp(), 'c.abc'); bpy.ops.object.select_all(action='DESELECT'); cl.select_set(True)
r = bpy.ops.wm.alembic_export(filepath=p, start=1, end=10, selected=True)
check('alembic export writes a file', r == {'FINISHED'} and os.path.getsize(p) > 1000)
# soft body goal
fresh(); sc = bpy.context.scene
bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=1, location=(0, 0, 2)); s1 = bpy.context.object; s1.modifiers.new('Softbody', 'SOFT_BODY')
bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=1, location=(3, 0, 2)); s2 = bpy.context.object; s2.modifiers.new('Softbody', 'SOFT_BODY'); s2.soft_body.use_goal = False
check('soft body goal on by default', s1.soft_body.use_goal and abs(s1.soft_body.goal_default - 0.7) < 1e-6)
for f in range(1, 21): sc.frame_set(f)
mz = lambda o: sum(evz(o)) / len(evz(o))
check('goal on: held in place', mz(s1) > 1.9, mz(s1))
check('goal off: it falls', mz(s2) < 1.0, mz(s2))
# rigid bodies
fresh(); sc = bpy.context.scene; vl = bpy.context.view_layer
check('no rigid body world at first', sc.rigidbody_world is None)
bpy.ops.mesh.primitive_plane_add(size=10); fl = bpy.context.object
r = bpy.ops.rigidbody.object_add(type='PASSIVE')
check('object_add makes the world', r == {'FINISHED'} and sc.rigidbody_world is not None and fl.name in sc.rigidbody_world.collection.objects)
bpy.ops.mesh.primitive_cube_add(size=1, location=(0, 0, 3)); box = bpy.context.object; bpy.ops.rigidbody.object_add(type='ACTIVE')
rb = box.rigid_body
check('kinematic (Animated) off by default', rb.kinematic is False)
check('rigid body defaults', rb.type == 'ACTIVE' and rb.mass == 1.0 and rb.collision_shape == 'CONVEX_HULL' and abs(rb.friction - 0.5) < 1e-6 and rb.restitution == 0)
check('collision shapes', [e.identifier for e in rb.bl_rna.properties['collision_shape'].enum_items] == ['BOX', 'SPHERE', 'CAPSULE', 'CYLINDER', 'CONE', 'CONVEX_HULL', 'MESH', 'COMPOUND'])
pc = sc.rigidbody_world.point_cache; pc.frame_end = 40
mats = {}
for f in range(1, 41): sc.frame_set(f); mats[f] = box.matrix_world.copy()
check('cube rests on the passive plane', abs(mats[40].translation.z - 0.5) < 0.01, mats[40].translation.z)
check('location is not moved by the sim', abs(box.location.z - 3) < 1e-6)
rb.mass = 3.0
check('changing a body outdates the world cache', pc.is_outdated)
sc.frame_set(1)
for f in range(2, 16): sc.frame_set(f)
check('mass does not change the fall', abs(box.matrix_world.translation.z - mats[15].translation.z) < 1e-3)
rb.mass = 1.0
bpy.ops.object.select_all(action='DESELECT'); box.select_set(True); vl.objects.active = box
try:
    bpy.ops.rigidbody.bake_to_keyframes(frame_start=1, frame_end=40); baked = True
except RuntimeError as e:
    baked = False; msg = str(e)
check('bake_to_keyframes fails headless', not baked and 'keyframe_insert_by_name' in msg)
bpy.ops.rigidbody.object_remove()
check('object_remove takes the rigid body off', box.rigid_body is None)
box.rotation_mode = 'XYZ'
for f, mw in mats.items():
    box.matrix_world = mw; box.keyframe_insert('location', frame=f); box.keyframe_insert('rotation_euler', frame=f)
sc.frame_set(1); sc.frame_set(12)
check('hand-baked keys match the sim, jumping works', (box.matrix_world.translation - mats[12].translation).length < 1e-4)
# rigid body jumps
fresh(); sc = bpy.context.scene
bpy.ops.mesh.primitive_plane_add(size=10); bpy.ops.rigidbody.object_add(type='PASSIVE')
bpy.ops.mesh.primitive_cube_add(size=1, location=(0, 0, 3)); box = bpy.context.object; bpy.ops.rigidbody.object_add(type='ACTIVE')
sc.frame_set(1); sc.frame_set(15); z15 = box.matrix_world.translation.z; sc.frame_set(16)
check('rigid body does not move on a jump', abs(z15 - 3) < 1e-6 and abs(box.matrix_world.translation.z - 3) < 1e-6, (z15, box.matrix_world.translation.z))
`,
};
