import type { KnowledgePack } from './types.js';

export const MOVE_CRAFT: KnowledgePack = {
  id: 'move-craft',
  title: 'The craft of a move',
  about: 'timing and spacing, key poses, anticipation, follow-through and overlap, arcs, weight, easing, holds and moving holds, and how to judge a move from the nine moments and its numbers',
  text: `
## What makes a move read
A move is believed when it has **weight** and **intent**. The script running without an error says nothing about either. This pack is mostly craft: the animator's principles, and how to use them with your tools. Where a part of it can be tried in Blender, it was (marked "tried").

## Timing and spacing
- **Timing** is how long a move takes: the frames between key poses. **Spacing** is how far it goes on each frame between them. Two moves with the same timing feel different if the spacing differs.
- Think in seconds, key in frames: \`frame = 1 + seconds * fps\`. The same seconds give the same feel at 24 or 30 a second; the same frame numbers do not.
- Bezier keys give **slow in and slow out** on their own. Tried, 0 to 1 over 24 frames: 4% of the way at an eighth of the time, 16% at a quarter, 50% at half, 84% at three quarters. Most of the travel is in the middle.
- LINEAR spacing is even. It looks mechanical on a body and right on a machine, a wheel or a conveyor.
- The dynamic interpolations give other spacings. Tried, QUAD: EASE_IN reached 25% at half time (slow start, fast finish, like a fall), EASE_OUT 75% (fast start, slow finish, like a throw landing), EASE_IN_OUT 50%.
- Reference timing her starters are built on (measured, from \`moves-py.ts\`): people walk about 117 steps a minute, a walking step about every 0.45 s with the hips bobbing 4 to 6 cm, a running step about every 0.31 s with about 9 cm; an idle barely moves (hips 0.4 cm); people breathe every 3 to 5 s.

## Pose to pose
Animators block the **key poses** first, judge them as stills, then add in-betweens only where the move needs them.
- A walk step, per leg (Williams): **contact** (heel strikes, legs widest), **down** (weight lands, hips lowest), **passing** (the free leg passes the standing one, hips rising), **up** (pushing off, hips highest). Two steps make the loop.
- A strike or swing: wind-up (anticipation), strike (fast, few frames), follow-through, recovery. The recovery is longer than the strike.
- A jump: crouch, push off, in the air (keys gather at the top: it hangs), landing (it gives), recovery.
- With \`ava_move\` this is exactly the form: \`(seconds, pose)\` pairs. Start from the nearest gesture's poses (\`ava_gestures("wave")\`), make the main poses, look, then add in-betweens. Few keys keep it tunable; never a key on every frame.
- The manual's keyframe types label keys for you and for them: Keyframe, Breakdown, Moving Hold, Extreme, Jitter. A label changes nothing in the motion (tried: setting \`k.type = "MOVING_HOLD"\` left the curve the same).

## Anticipation, follow-through, overlap
- **Anticipation**: a small move the other way before the big one. Crouch before a jump, wind back before a throw. Without it a big move looks like it came from nowhere.
- **Follow-through**: the move carries on past its end and settles. An arm passes the strike point, a lid bounces a little at its stop. The BACK interpolation does this on one curve: tried, EASE_OUT to 1 peaked at 1.10 and came back to 1 at the key (\`k.back\` sets how far; 1.70 by default).
- **Overlapping action**: loose parts arrive later than what carries them. The wrist after the forearm, the head after the chest, hair after the head. Do it by moving the follower's keys a few frames later. Tried: moving a curve's keys 3 frames later moved its peak exactly 3 frames later (with auto handles, \`c.update()\` remakes the handles).
- \`ava_move\` already adds overlap with \`life=True\` (on by default): the wrists, fingers and head trail the move by a few frames and settle. Key the big move and let them follow; don't fight it with keys of your own on the same parts.
- **Secondary motion** is what the main move causes: the body answering an arm's wave, a breath under an idle, a sway in a held prop. It is small. If it draws the eye first, it is too big.

## Arcs
Living things move in arcs, because joints turn. Keyed rotations arc on their own: tried, a bone turned 90° about its head had its tip on a circle all the way (still 1 m from the head halfway through, at 45°).
- **Positions keyed between two points go in a straight line.** Tried: a point keyed from one place to another was exactly on the straight line halfway. Her hand and foot controls are positions, so a hand moving from the hip to above the head goes in a straight line unless a middle pose bows it out. For a reach, a wave, a swing, add a pose in the middle that is off the straight line.
- Judge arcs on the nine moments: the hand's places should lie on a smooth curve, not a line and not a zigzag.

## Weight
- **Heavy things start slowly and stop slowly**; light things start and stop quickly. Give a heavy move longer ease at both ends, and longer between poses. A heavy landing sinks further and takes longer to recover.
- Heavy contact: frames on the ground before it moves again. A heavy door swings slowly and settles; a latch snaps.
- Her tools take this as a number: \`ava_swing(weight=1.6)\` has a longer wind-up and recovery and a bigger follow-through; \`ava_jump(weight=...)\`; \`ava_clip\` adds settle at the end of each move. Raise it for something heavy, 0 for a machine.
- A small quick part leads (a latch pops, then the lid). Small things are fast, big things are slow.

## Holds and moving holds
- A **true hold** (the same value on two keys) is dead still between them: tried, speed 0 all the way through. On a body that reads as a freeze, the "mannequin" look.
- A **moving hold**: the second key a touch further along. Tried: keys 1 then 1.03 ten frames apart still moved (0.0073 a frame at the start, easing down to nearly nothing). The pose is held and the body stays alive. Use one whenever a character pauses for more than a few frames.
- **CONSTANT** holds then jumps (tried). Good for a blink, a snap, a stepped first pass of key poses; never for a body's final move.
- A one-frame jump is only right for something that snaps. CHECK THESE names "a sudden jump in one frame": give it frames unless the snap is the point.

## Judging a move with your tools
You cannot watch it play. You get **nine moments** (the first frame, the last, the keys, then the widest gaps between) and **MOVEMENT** numbers: which part, how far, which way. Read both.
- **Say what it should do, then measure it:** \`ava_check_move("Wave", hand_r="by the head, side to side")\`. The words are fixed: a hand is above head, by the head, above shoulder, low, in front, behind, out to the side, across the body, near the hip, face or chest; a foot off the ground, on the ground, in front, behind, out to the side; hips and head lower, higher, forward, back; any part side to side, up and down, forward and back (at least twice), still; hands together or apart; body turns, spins (300° or more), faces back. A miss comes with numbers. Change the poses that miss, run it again, until every term passes.
- **Silhouette**: in each of the nine moments, would the pose read as a black shape? Arms against the body read as nothing. Pick the angle that shows it: \`ava_show_motion("Swing", angle="front")\`; in the three-quarter view the near arm looks short and low.
- **Spacing in the moments**: parts bunched up near the keys and spread in between is ease. Equal gaps on a body is a robot. A big gap in one pair of moments is a pop.
- **Loops**: the report says when it does not end where it starts, and when a spin slows to a stop each time round (LINEAR keys keep it even).
- **Faults first**: CHECK THESE names a knee bending backwards, an elbow past straight, a hand inside the body, a foot sliding or through the floor. Fix those before the feel.
- **The beats in the clip brief** are the key poses with times. Hit the beats first; craft the spacing between them second.

## How to check
- Ease: for a curve \`c\`, compare \`c.evaluate(f + 0.5) - c.evaluate(f - 0.5)\` next to a key and in the middle. Near zero at both ends is ease; equal everywhere is linear.
- A hold that should breathe: the same check inside it should not be exactly 0.
- Arcs: sample a control's world position at several frames; the middle ones should sit off the line between the first and last.
- Overlap: the frame of a follower's peak should be a few frames after its leader's.
- Then the picture and \`ava_check_move\`, every time.

## The manual
https://docs.blender.org/manual/en/5.3/animation/keyframes/introduction.html
https://docs.blender.org/manual/en/5.3/editors/graph_editor/fcurves/editing.html
https://docs.blender.org/manual/en/5.3/animation/in_betweens.html
https://docs.blender.org/manual/en/5.3/animation/motion_paths.html
`,
  checks: String.raw`
fresh()
from bpy_extras import anim_utils
sc = bpy.context.scene; vl = bpy.context.view_layer
def curve(name, keys, interp=None, easing=None):
    o = bpy.data.objects.new(name, None); sc.collection.objects.link(o)
    a = bpy.data.actions.new(name); o.animation_data_create().action = a
    for f, v in keys:
        o.location.x = v; o.keyframe_insert('location', index=0, frame=f)
    c = anim_utils.action_get_channelbag_for_slot(a, o.animation_data.action_slot).fcurves[0]
    for k in c.keyframe_points:
        if interp: k.interpolation = interp
        if easing: k.easing = easing
    c.update(); return o, c
sp = lambda c, f: c.evaluate(f + 0.5) - c.evaluate(f - 0.5)
o, c = curve('B', [(1, 0), (25, 1)])
at = [round(c.evaluate(1 + 24 * t), 2) for t in (0.125, 0.25, 0.5, 0.75)]
check('bezier spacing 4/16/50/84 percent', at == [0.04, 0.16, 0.5, 0.84], at)
check('bezier eases near keys', sp(c, 2) < 0.2 * sp(c, 13), (sp(c, 2), sp(c, 13)))
o, c = curve('L', [(1, 0), (25, 1)], 'LINEAR')
check('linear even spacing', abs(sp(c, 2) - sp(c, 13)) < 1e-5)
q = {}
for e in ('EASE_IN', 'EASE_OUT', 'EASE_IN_OUT'):
    o, c = curve('Q' + e, [(1, 0), (25, 1)], 'QUAD', e); q[e] = round(c.evaluate(13), 3)
check('QUAD easings at half time 25/75/50', q == {'EASE_IN': 0.25, 'EASE_OUT': 0.75, 'EASE_IN_OUT': 0.5}, q)
o, c = curve('BK', [(1, 0), (25, 1)], 'BACK', 'EASE_OUT')
top = max(c.evaluate(1 + i / 10) for i in range(241))
check('BACK overshoots then lands', 1.09 < top < 1.11 and abs(c.evaluate(25) - 1) < 1e-5, top)
check('BACK default amount 1.70', abs(c.keyframe_points[0].back - 1.70158) < 1e-3)
o, c = curve('C', [(1, 0), (13, 1), (25, 2)], 'CONSTANT')
check('CONSTANT holds then jumps', c.evaluate(12.9) == 0 and c.evaluate(13) == 1)
o, c = curve('H', [(1, 0), (11, 1), (21, 1), (31, 0)])
check('true hold is dead still', all(abs(sp(c, f)) < 1e-9 for f in (12, 16, 20)))
o, c = curve('MH', [(1, 0), (11, 1), (21, 1.03), (31, 0)])
s = [sp(c, f) for f in (12, 16, 20)]
check('moving hold still moves', s[0] > 0.005 and s[1] > 0.001 and s[2] >= 0, s)
before = [c.evaluate(f) for f in range(1, 32)]
for k in c.keyframe_points: k.type = 'MOVING_HOLD'
c.update()
check('keyframe type is only a label', [c.evaluate(f) for f in range(1, 32)] == before)
o, c = curve('SH', [(1, 0), (7, 1), (13, 0)])
pk = lambda c: max(range(0, 300), key=lambda i: c.evaluate(i / 10)) / 10
p0 = pk(c)
for k in c.keyframe_points: k.co.x += 3
c.update()
check('moving keys 3 frames moves the peak 3 frames', p0 == 7.0 and pk(c) == 10.0, (p0, pk(c)))
# arcs
arm = bpy.data.objects.new('R', bpy.data.armatures.new('R')); sc.collection.objects.link(arm); vl.objects.active = arm
bpy.ops.object.mode_set(mode='EDIT'); b = arm.data.edit_bones.new('arm'); b.head = (0, 0, 1); b.tail = (0, 0, 2); bpy.ops.object.mode_set(mode='OBJECT')
pb = arm.pose.bones['arm']; pb.keyframe_insert('rotation_quaternion', frame=1)
pb.rotation_quaternion = Quaternion((1, 0, 0), math.radians(90)); pb.keyframe_insert('rotation_quaternion', frame=11)
sc.frame_set(6); vl.update()
check('keyed rotation arcs: tip stays 1 m from pivot at 45 deg', abs((pb.tail - pb.head).length - 1) < 1e-4 and (pb.tail - Vector((0, -0.7071, 1.7071))).length < 1e-3, tuple(pb.tail))
e = bpy.data.objects.new('hand', None); sc.collection.objects.link(e)
e.location = (0, 0, 2); e.keyframe_insert('location', frame=1); e.location = (0, -1, 1); e.keyframe_insert('location', frame=11)
for k in anim_utils.action_get_channelbag_for_slot(e.animation_data.action, e.animation_data.action_slot).fcurves:
    for kp in k.keyframe_points: kp.interpolation = 'LINEAR'
sc.frame_set(6); vl.update()
check('keyed position goes straight', (e.location - Vector((0, -0.5, 1.5))).length < 1e-4, tuple(e.location))
`,
};
