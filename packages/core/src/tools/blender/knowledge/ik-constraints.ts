import type { KnowledgePack } from './types.js';

export const IK_CONSTRAINTS: KnowledgePack = {
  id: 'ik-constraints',
  title: 'IK, FK and constraints',
  about: 'the IK constraint (chain length, target, pole, pole angle, stretch), FK versus IK, Copy Rotation, Copy Location, Child Of and its inverse, Damped Track, Limit Rotation, baking constraints for export',
  text: `
## FK and IK
- **FK** (forward): you turn each bone yourself, shoulder, then elbow, then wrist. Every key is the bone's own rotation. Good for swings and arcs.
- **IK** (inverse): you move a target and Blender turns the chain so its end reaches it. Good for feet planted on the floor and hands on a rail.
A constraint changes where a bone ends up AFTER its own pose values. Tried: with an IK chain reaching a moved target, the thigh's and calf's own \`rotation_quaternion\` still read (1, 0, 0, 0). The motion is in \`pb.matrix\`, not in the numbers you key.

## The IK constraint
Put it on the LAST bone of the chain (the calf or forearm), never on the foot or hand: \`ik = pose.bones['calf_l'].constraints.new('IK')\`, \`ik.target = rig\`, \`ik.subtarget = 'CTRL_foot_l'\`. With \`use_tail\` on (the default), the calf's tail goes to the target (tried: within 0.1 mm).
- **chain_count** is how many bones it turns, counting up from the owner. **The default is 0, which means every parent up to the root.** Tried: with 0, reaching for the foot swung the hips (their tail moved about 20 cm); with 2, only thigh and calf turned. Always set \`chain_count = 2\` for an arm or a leg.
- **A perfectly straight chain cannot bend.** Tried: a straight leg with its target raised 30 cm stayed straight and stopped 30 cm short. The same leg with its knee 2 cm forward in the rest pose bent forward and reached. Build knees and elbows with a slight bend in the rest pose, in the direction they should bend.
- **use_stretch** is on by default but does nothing on its own: the manual says it applies "only to bones with an IK Stretch value that's greater than 0". Tried: target 50 cm out of reach, \`use_stretch\` on, \`ik_stretch\` 0: the leg stopped 0.499 m short. With \`pb.ik_stretch = 0.1\` on both bones it stretched and reached. Game skeletons should not stretch: leave \`ik_stretch\` at 0 and set \`use_stretch = False\` so it is plain.
- The manual: IK "always run[s] after all other constraints on the affected bones", whatever its place in the stack.

## Pole target and pole angle
A pole target is a bone or object the knee (or elbow) points towards: \`ik.pole_target = rig\`, \`ik.pole_subtarget = 'CTRL_knee_l'\`. **pole_angle** turns the chain about the hip-to-foot line, and the right value depends on the bones' roll. Tried on a leg pointing down with roll 0 and the pole 0.5 m in front (-Y): pole_angle 0° put the knee out to the SIDE, 90° put it backwards, -90° put it forwards at the pole. Nothing errors when it is wrong: the leg just bends sideways. Measure, never guess: after setting it, the knee's offset from the hip-to-foot line must point the same way as the pole's.
- **The flip.** The knee points at the pole's side of the hip-to-foot line. Tried: as the foot target moved forward under the pole, the knee kept pointing at it, until the hip-to-foot line passed the pole; then the knee flipped to bend the other way in one frame. Keep the pole well out in front (0.5 m or more for a person), and move it with the body.
- ava_rig_character() and ava_use_rigged() already make these: an IK on each calf and forearm, chain 2, no stretch, a CTRL_foot and CTRL_hand target, a CTRL_knee or CTRL_elbow pole, and a pole angle worked out so the chain stays exactly where it rests. Pose with those controls. Build your own IK only for a rig they do not make (a robot arm, a creature's extra legs), and test it the way this section says.

## Other constraints you will use
All of these tried on bones or objects in 5.3:
- **Copy Location**: the owner's head goes to the target's head. **Copy Rotation**: the owner takes the target's rotation; spaces default to World and World, mix Replace.
- **Damped Track**: turns the owner so one axis points at the target; the default axis is \`'TRACK_Y'\`, a bone's length, so a head bone looks straight at it. Good for eyes, heads and pistons.
- **Limit Rotation**: \`use_limit_z\`, \`min_z\`, \`max_z\` in radians. On a bone its \`owner_space\` defaults to \`'WORLD'\`, which clamps the wrong axes. Tried: a bone turned 40° about its own Z with a ±20° Z limit in World stayed at 40°; with \`owner_space = 'LOCAL'\` it stopped at 20°. It worked on a quaternion bone too. The bone's own value still read 40°: the limit changes where the bone ends up, not the number you keyed.
- **Child Of**: makes the owner follow a parent you can switch on and off with \`influence\` (a cup picked up by a hand). It stores an **inverse matrix**, the parent's place when it was set, so the owner does not jump. A new Child Of sets it itself on its first update (\`set_inverse_pending\` is on; tried: no jump, and it followed the hand after). The traps: **change the target later and the old inverse stays**: tried, the cup jumped from (1, 0, 0) to (-1, 3, 0). **Clear the inverse** and it jumps by the parent's offset: tried, to (3, 0, 0). After changing a target, set \`con.set_inverse_pending = True\` (tried: back in place). With \`influence\` 0 it is back where it was without the constraint (tried).
- Constraints run top to bottom in \`pb.constraints\`, each on the result of the one above (IK excepted, see above).

## Baking: constraints do not export
Game engines read only the keys on the deform bones, not your constraints and controls. Tried, a leg whose foot control was keyed to rise 30 cm:
- Before baking, the action held only \`CTRL_foot\` location keys; nothing on the thigh or calf.
- \`bpy.ops.nla.bake(frame_start=1, frame_end=10, only_selected=True, visual_keying=True, clear_constraints=True, bake_types={'POSE'})\` with thigh and calf selected (\`pb.select = True\`) keyed location, rotation and scale on both, removed their constraints, and the foot then followed the same path with no IK (tried: exact on every frame).
- Without \`visual_keying\`, the bake keys the bones' own numbers, which are rest: tried, with the constraint then removed the leg stayed straight.
- The bake makes a NEW action and puts it on the rig; the old one, with the control keys, is still in \`bpy.data.actions\` but no longer on the rig. Bake a copy of your work, or set \`use_current_action=True\`.
For a character from ava_rig_character() or ava_use_rigged(), the game export already bakes every clip onto the game skeleton and leaves the controls behind; do not bake those yourself. Bake before export for anything else that is rigged with constraints.

## How to check
- Did IK reach? \`(pb.tail - rig.pose.bones[ik.subtarget].head).length\` after \`bpy.context.view_layer.update()\`: near 0, or the target is out of reach.
- The chain length: \`[(pb.name, c.type, getattr(c, 'chain_count', None)) for pb in rig.pose.bones for c in pb.constraints]\`: every limb IK must say 2.
- Knee towards pole: the knee's offset from the hip-to-foot line and the pole's offset should point the same way (their dot product above 0).
- Constrained or keyed? Compare \`pb.matrix_basis\` (your numbers) with \`rig.data.bones[pb.name].matrix_local.inverted() @ pb.matrix\` (where it ended up). Different means a constraint or a parent is doing the work, and it must be baked before export.
- With ava_ helpers: ava_check_bend() and ava_check_move() show it bent and moving.

## The manual
https://docs.blender.org/manual/en/5.3/animation/constraints/tracking/ik_solver.html
https://docs.blender.org/manual/en/5.3/animation/armatures/posing/bone_constraints/inverse_kinematics/introduction.html
https://docs.blender.org/manual/en/5.3/animation/constraints/relationship/child_of.html
https://docs.blender.org/manual/en/5.3/animation/constraints/tracking/damped_track.html
https://docs.blender.org/manual/en/5.3/animation/constraints/transform/limit_rotation.html
https://docs.blender.org/manual/en/5.3/editors/nla/editing/strip.html
`,
  checks: String.raw`
fresh()
vl = bpy.context.view_layer; sc = bpy.context.scene
arm = bpy.data.objects.new('Rig', bpy.data.armatures.new('Rig'))
sc.collection.objects.link(arm); vl.objects.active = arm
bpy.ops.object.mode_set(mode='EDIT')
E = arm.data.edit_bones
h = E.new('hips'); h.head = (0, 0, 1.0); h.tail = (0, 0, 1.2)
t = E.new('thigh'); t.head = (0.1, 0, 1.0); t.tail = (0.1, -0.02, 0.55); t.parent = h
c = E.new('calf'); c.head = t.tail.copy(); c.tail = (0.1, 0, 0.1); c.parent = t; c.use_connect = True
g = E.new('CTRL_foot'); g.head = (0.1, 0, 0.1); g.tail = (0.1, 0.1, 0.1); g.use_deform = False
p = E.new('CTRL_knee'); p.head = (0.1, -0.5, 0.55); p.tail = (0.1, -0.5, 0.6); p.use_deform = False
ts = E.new('thigh_s'); ts.head = (-0.1, 0, 1.0); ts.tail = (-0.1, 0, 0.55); ts.parent = h
cs = E.new('calf_s'); cs.head = ts.tail.copy(); cs.tail = (-0.1, 0, 0.1); cs.parent = ts; cs.use_connect = True
gs = E.new('CTRL_foot_s'); gs.head = (-0.1, 0, 0.1); gs.tail = (-0.1, 0.1, 0.1); gs.use_deform = False
bpy.ops.object.mode_set(mode='POSE')
P = arm.pose.bones
def put(name, delta):
    pb = P[name]; M = pb.matrix.copy(); M.translation = arm.data.bones[name].head_local + Vector(delta); pb.matrix = M; vl.update()
ik = P['calf'].constraints.new('IK'); ik.target = arm; ik.subtarget = 'CTRL_foot'
check('IK defaults: chain 0, use_tail on, use_stretch on, pole angle 0', ik.chain_count == 0 and ik.use_tail and ik.use_stretch and ik.pole_angle == 0)
iks = P['calf_s'].constraints.new('IK'); iks.target = arm; iks.subtarget = 'CTRL_foot_s'; iks.chain_count = 2
put('CTRL_foot', (0.2, -0.3, 0.3)); put('CTRL_foot_s', (0, 0, 0.3))
check('chain 0 swings the root (hips)', (P['hips'].tail - Vector((0, 0, 1.2))).length > 0.1, tuple(P['hips'].tail))
ik.chain_count = 2; put('CTRL_foot', (0, 0, 0.3))
check('chain 2 leaves the hips alone', (P['hips'].tail - Vector((0, 0, 1.2))).length < 1e-5)
check('IK tip reaches the target', (P['calf'].tail - P['CTRL_foot'].head).length < 1e-3)
check('bent rest knee bends forward', P['calf'].head.y < -0.3, tuple(P['calf'].head))
check('own rotation values stay at rest under IK', P['calf'].rotation_quaternion == Quaternion() and P['thigh'].rotation_quaternion == Quaternion())
check('a straight chain does not bend or reach', abs((P['calf_s'].tail - P['CTRL_foot_s'].head).length - 0.3) < 1e-3 and abs(P['calf_s'].head.y) < 1e-4)
ik.pole_target = arm; ik.pole_subtarget = 'CTRL_knee'
knee = {}
for ang in (0, 90, -90):
    ik.pole_angle = math.radians(ang); vl.update(); knee[ang] = P['calf'].head.copy()
check('pole angle 0: knee goes sideways', abs(knee[0].y) < 0.01 and abs(knee[0].x - 0.1) > 0.2, tuple(knee[0]))
check('pole angle 90: knee goes backwards', knee[90].y > 0.3, tuple(knee[90]))
check('pole angle -90: knee points at the pole in front', knee[-90].y < -0.3 and abs(knee[-90].x - 0.1) < 1e-3, tuple(knee[-90]))
ik.pole_angle = math.radians(-90)
hip = Vector((0.1, 0, 1.0))
def side():
    foot = P['CTRL_foot'].head; line = (foot - hip).normalized()
    k = P['calf'].head - hip; po = P['CTRL_knee'].head - hip
    k = k - line * k.dot(line); po = po - line * po.dot(line)
    return k.normalized(), po.normalized()
dirs = []
for y in (0, -0.3, -0.55, -0.7):
    put('CTRL_foot', (0, y, 0.3)); dirs.append(side())
check('knee always on the pole side of the hip-foot line', all(k.dot(po) > 0.99 for k, po in dirs))
check('knee flips when the hip-foot line passes the pole', dirs[2][0].dot(dirs[3][0]) < -0.9, (tuple(dirs[2][0]), tuple(dirs[3][0])))
ik.pole_target = None; put('CTRL_foot', (0, 0, -0.5))
check('out of reach, ik_stretch 0: no stretch even with use_stretch', abs((P['calf'].tail - P['CTRL_foot'].head).length - 0.499) < 0.002)
P['calf'].ik_stretch = 0.1; P['thigh'].ik_stretch = 0.1; vl.update()
check('with ik_stretch above 0 it stretches to reach', (P['calf'].tail - P['CTRL_foot'].head).length < 0.002)

# Baking.
def leg():
    fresh()
    vl = bpy.context.view_layer; sc = bpy.context.scene
    arm = bpy.data.objects.new('Rig', bpy.data.armatures.new('Rig'))
    sc.collection.objects.link(arm); vl.objects.active = arm; arm.select_set(True)
    bpy.ops.object.mode_set(mode='EDIT')
    E = arm.data.edit_bones
    t = E.new('thigh'); t.head = (0, 0, 1.0); t.tail = (0, -0.02, 0.55)
    c = E.new('calf'); c.head = t.tail.copy(); c.tail = (0, 0, 0.1); c.parent = t; c.use_connect = True
    g = E.new('CTRL_foot'); g.head = (0, 0, 0.1); g.tail = (0, 0.1, 0.1); g.use_deform = False
    bpy.ops.object.mode_set(mode='POSE')
    P = arm.pose.bones
    ik = P['calf'].constraints.new('IK'); ik.target = arm; ik.subtarget = 'CTRL_foot'; ik.chain_count = 2
    P['CTRL_foot'].keyframe_insert('location', frame=1)
    P['CTRL_foot'].location = (0, 0, 0.3); P['CTRL_foot'].keyframe_insert('location', frame=10)
    sc.frame_start, sc.frame_end = 1, 10
    tips = {}
    for f in (1, 5, 10):
        sc.frame_set(f); tips[f] = P['calf'].tail.copy()
    for pb in P: pb.select = pb.name in ('thigh', 'calf')
    return arm, P, sc, tips
paths = lambda a: sorted({fc.data_path for fc in a.layers[0].strips[0].channelbags[0].fcurves})
arm, P, sc, tips = leg()
check('the foot really rises under IK', tips[10].z - tips[1].z > 0.29, (tips[1].z, tips[10].z))
before = paths(arm.animation_data.action); old = arm.animation_data.action.name
check('before baking only the control is keyed', before == ['pose.bones["CTRL_foot"].location'], before)
bpy.ops.nla.bake(frame_start=1, frame_end=10, only_selected=True, visual_keying=True, clear_constraints=True, bake_types={'POSE'})
after = paths(arm.animation_data.action)
check('bake keys thigh and calf', 'pose.bones["calf"].rotation_quaternion' in after and 'pose.bones["thigh"].rotation_quaternion' in after, after)
check('bake removes the constraints', len(P['calf'].constraints) == 0)
err = 0
for f in (1, 5, 10):
    sc.frame_set(f); err = max(err, (P['calf'].tail - tips[f]).length)
check('baked keys reproduce the IK motion', err < 1e-4, err)
check('bake makes a new action; the old one is off the rig', arm.animation_data.action.name != old and old in bpy.data.actions)
arm, P, sc, tips = leg()
bpy.ops.nla.bake(frame_start=1, frame_end=10, only_selected=True, visual_keying=False, clear_constraints=False, bake_types={'POSE'})
P['calf'].constraints.remove(P['calf'].constraints[0])
sc.frame_set(10)
check('without visual keying the bake holds only the rest pose', abs(P['calf'].tail.z - 0.1) < 1e-4, tuple(P['calf'].tail))

# Child Of.
fresh()
vl = bpy.context.view_layer; sc = bpy.context.scene
hand = bpy.data.objects.new('Hand', None); sc.collection.objects.link(hand); hand.location = (2, 0, 0)
other = bpy.data.objects.new('Other', None); sc.collection.objects.link(other); other.location = (0, 3, 0)
def cup(n):
    o = bpy.data.objects.new(n, None); sc.collection.objects.link(o); o.location = (1, 0, 0); vl.update()
    k = o.constraints.new('CHILD_OF'); k.target = hand; vl.update(); return o, k
w = lambda o: o.matrix_world.translation
a, k = cup('A')
check('Child Of sets its own inverse: no jump', (w(a) - Vector((1, 0, 0))).length < 1e-6 and k.set_inverse_pending is False)
hand.location = (2, 0, 1); vl.update()
check('it follows the parent after', (w(a) - Vector((1, 0, 1))).length < 1e-6)
k.influence = 0; vl.update()
check('influence 0: back where it was', (w(a) - Vector((1, 0, 0))).length < 1e-6)
hand.location = (2, 0, 0); vl.update()
b, k = cup('B'); k.inverse_matrix = Matrix.Identity(4); vl.update()
check('cleared inverse: jumps by the parent offset', (w(b) - Vector((3, 0, 0))).length < 1e-6, tuple(w(b)))
d, k = cup('D'); k.target = other; vl.update()
check('changed target keeps the old inverse: jumps', (w(d) - Vector((-1, 3, 0))).length < 1e-6, tuple(w(d)))
k.set_inverse_pending = True; vl.update()
check('set_inverse_pending again puts it back', (w(d) - Vector((1, 0, 0))).length < 1e-6, tuple(w(d)))

# Damped Track, Copy Rotation, Copy Location, Limit Rotation.
arm = bpy.data.objects.new('Rig', bpy.data.armatures.new('Rig'))
sc.collection.objects.link(arm); vl.objects.active = arm
bpy.ops.object.mode_set(mode='EDIT')
E = arm.data.edit_bones
hd = E.new('head'); hd.head = (0, 0, 1.6); hd.tail = (0, 0, 1.8)
s = E.new('src'); s.head = (1, 0, 0); s.tail = (1, 0, 0.5)
d = E.new('dst'); d.head = (2, 0, 0); d.tail = (2, 0, 0.5)
bpy.ops.object.mode_set(mode='POSE')
P = arm.pose.bones
look = bpy.data.objects.new('Look', None); sc.collection.objects.link(look); look.location = (0, -2, 1.7)
dt = P['head'].constraints.new('DAMPED_TRACK'); dt.target = look; vl.update()
check('Damped Track defaults to the Y axis', dt.track_axis == 'TRACK_Y')
check('Damped Track points the bone at the target', (Vector(P['head'].matrix.col[1][:3]).normalized() - (look.location - P['head'].head).normalized()).length < 1e-5)
P['src'].rotation_mode = 'XYZ'; P['src'].rotation_euler = (0, 0, math.radians(40))
cr = P['dst'].constraints.new('COPY_ROTATION'); cr.target = arm; cr.subtarget = 'src'; vl.update()
check('Copy Rotation defaults: World, World, Replace', (cr.owner_space, cr.target_space, cr.mix_mode) == ('WORLD', 'WORLD', 'REPLACE'))
check('Copy Rotation copies the rotation', max(abs(x - y) for r1, r2 in zip(P['dst'].matrix.to_3x3(), P['src'].matrix.to_3x3()) for x, y in zip(r1, r2)) < 1e-5)
cl = P['dst'].constraints.new('COPY_LOCATION'); cl.target = arm; cl.subtarget = 'src'; vl.update()
check('Copy Location puts the head on the target head', (P['dst'].head - P['src'].head).length < 1e-6)
own_z = lambda: math.degrees((arm.data.bones['src'].matrix_local.inverted() @ P['src'].matrix).to_euler().z)
lr = P['src'].constraints.new('LIMIT_ROTATION'); lr.use_limit_z = True; lr.min_z = math.radians(-20); lr.max_z = math.radians(20); vl.update()
check('Limit Rotation on a bone defaults to World space', lr.owner_space == 'WORLD')
check('in World space it does not clamp the bone own Z', abs(own_z() - 40) < 0.01, own_z())
lr.owner_space = 'LOCAL'; vl.update()
check('in Local space it clamps to 20', abs(own_z() - 20) < 0.01, own_z())
check('the bone own value still reads 40', abs(math.degrees(P['src'].rotation_euler.z) - 40) < 1e-4)
P['src'].rotation_mode = 'QUATERNION'; P['src'].rotation_quaternion = Euler((0, 0, math.radians(40))).to_quaternion(); vl.update()
check('Limit Rotation works on a quaternion bone', abs(own_z() - 20) < 0.01, own_z())
`,
};
