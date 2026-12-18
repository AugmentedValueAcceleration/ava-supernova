/**
 * Blender animation plan, Phase 5 (18 Dec 2026): everyday gestures, ready made.
 * His call, after a wave came out "stiff as a corpse", then a karate chop, then
 * a spell: nobody should have to give arm angles for a wave. Each gesture is a
 * few named key poses in ava_move's body words, checked by eye on Unreal 5's
 * Manny until the pictures read as the gesture, built through ava_move (so the
 * hands hang relaxed and the wrists, fingers and head follow through). They
 * double as references: ava_gestures() lists them with their poses, to borrow
 * one inside a move of her own.
 */

// prettier-ignore
export const BLENDER_GESTURES_PY = String.raw`
# ── Everyday gestures (Phase 5) ─────────────────────────────────────────────

_AVG_MIRROR = {'chest': ('side', 'twist'), 'head': ('tilt', 'turn'), 'hips': ('left', 'side', 'twist')}

def _avg_mirror(pose):
    """The same pose done with the other hand: left and right swap, and the body
    turns the other way."""
    out = {}
    for part, v in pose.items():
        v = dict(v)
        for w in _AVG_MIRROR.get(part, ()):
            if w in v:
                v[w] = -v[w]
        out[{'hand_r': 'hand_l', 'hand_l': 'hand_r', 'foot_r': 'foot_l', 'foot_l': 'foot_r'}.get(part, part)] = v
    return out

def _avg_scale(pose, size):
    """Bigger or smaller: the body's lean and turn and the head scale; an arm's
    place stays (a raised hand is raised), so size is put in the rocking."""
    if size == 1.0:
        return pose
    out = {}
    for part, v in pose.items():
        out[part] = {w: (x * size if part in ('chest', 'head', 'hips') else x) for w, x in v.items()}
    return out

def _avg_with(base, **more):
    d = {k: dict(v) for k, v in base.items()}
    for part, words in more.items():
        d.setdefault(part, {}).update(words)
    return d

# The shapes, each for the right hand, checked by eye on Manny. A hand that
# touches the body says where ("_at", below), and is solved for each body.
# "out" is from the rig's A-pose (arms 45 degrees out), so a hand that comes in
# to the body has a negative out.
_AVG_WAVE_UP = {'hand_r': {'swing': 25, 'out': 70, 'elbow': 110, 'palm': 80, 'curl': -0.6, 'spread': 12},
                'chest': {'side': -4, 'twist': -6}, 'head': {'tilt': 4, 'nod': -3}}
_AVG_POINT = {'hand_r': {'swing': 86, 'out': -36, 'elbow': 10, 'palm': 0, 'curl': 1, 'index': -0.3, 'thumb': 0.6},
              'chest': {'twist': -5}, 'head': {'nod': -2}}
_AVG_BECKON = {'hand_r': {'swing': 48, 'out': -38, 'elbow': 70, 'palm': 90, 'curl': -0.4}, 'chest': {'lean': -2}, 'head': {'tilt': 4}}
_AVG_SHRUG = {'hand_r': {'swing': 24, 'out': -18, 'elbow': 85, 'palm': 90, 'curl': -0.5, 'spread': 10, 'shrug': 18},
              'hand_l': {'swing': 24, 'out': -18, 'elbow': 85, 'palm': 90, 'curl': -0.5, 'spread': 10, 'shrug': 18},
              'head': {'tilt': 8}}
_AVG_THUMB = {'hand_r': {'swing': 48, 'out': -42, 'elbow': 85, 'palm': 90, 'curl': 1, 'thumb': -1}, 'head': {'nod': 4}}
_AVG_SALUTE = {'hand_r': {'_at': 'brow', 'palm': -30, 'curl': -1, 'bend': -10}, 'head': {'nod': -2}}
_AVG_BOW = {'chest': {'lean': 32}, 'head': {'nod': 15}, 'hips': {'forward': -0.03, 'lean': 8}}
_AVG_CLAP_OPEN = {'hand_r': {'_at': 'clap_open', 'palm': 0, 'curl': -0.3},
                  'hand_l': {'_at': 'clap_open', 'palm': 0, 'curl': -0.3}}
_AVG_CHEER = {'hand_r': {'swing': 15, 'out': 150, 'elbow': 25, 'curl': 1}, 'hand_l': {'swing': 15, 'out': 150, 'elbow': 25, 'curl': 1},
              'chest': {'lean': -6}, 'head': {'nod': -10}}
_AVG_THINK = {'hand_r': {'_at': 'chin', 'palm': 0, 'curl': 0.6, 'index': 0.2},
              'head': {'tilt': 6, 'nod': 6}}
_AVG_HIPS = {'hand_r': {'_at': 'hips', 'palm': -60, 'curl': 0.4},
             'hand_l': {'_at': 'hips', 'palm': -60, 'curl': 0.4}, 'chest': {'lean': -2}}
_AVG_FACEPALM = {'hand_r': {'_at': 'face', 'palm': 80, 'curl': -0.2}, 'head': {'nod': 18}, 'chest': {'lean': 6}}

# A hand that touches the body ("_at") lands on a spot, not at fixed angles:
# fixed angles that meet on Manny miss on a broader or smaller character (the
# test body's clapping hands stayed 26 cm apart). Each spot: (from, outward,
# forward, up) as a share of the body's height, right hand, measured from the
# poses checked by eye on Manny; then Manny's angles (swing, out, elbow), where
# the solving starts so the arm keeps the same shape. "mid" is the middle of the
# chest at shoulder height. "_wide" moves the spot outward (a bigger clap).
_AVG_SPOTS = {
    'clap': ('mid', 0.0389, 0.1629, -0.1193, 32, -54, 80),
    'clap_open': ('mid', 0.0991, 0.1705, -0.1099, 36, -38, 85),
    'hips': ('hip', 0.0589, 0.0067, 0.0465, -12, -34, 80),
    'chin': ('head', 0.0032, 0.0545, -0.0181, 112, -82, 120),
    'face': ('head', -0.0009, 0.0685, 0.0201, 120, -74, 105),
    'brow': ('head', 0.0258, 0.0474, 0.0616, 136, -62, 100),
}

def _avg_solve(K, spot, wide=0.0):
    """(swing, out, elbow) that put this body's right wrist on the spot. Without
    a body, Manny's own."""
    import math
    from mathutils import Matrix, Vector
    mark, o_out, o_fwd, o_up, sw0, out0, el0 = _AVG_SPOTS[spot]
    if K is None:
        return sw0, out0, el0
    B = K['rig'].data.bones; R = K['roles']; H = K['H']; k = K['r']
    top = B[K['spine'][-1]].head_local if K['spine'] else B[R['neck']].head_local
    base = {'head': B[R['head']].head_local, 'hip': k['hip'], 'mid': Vector((0.0, top.y, top.z))}[mark]
    t = base + Vector((-(o_out + wide) * H, -o_fwd * H, o_up * H))     # right: outward is -x, forward -y
    sh = k['shoulder']; u = (k['hand'] - sh).normalized(); a, b = k['upper'], k['fore']
    d = max(abs(a - b) + 1e-4, min(a + b - 1e-4, (t - sh).length)); w = (t - sh).normalized()
    el = math.degrees(math.acos(max(-1.0, min(1.0, (d * d - a * a - b * b) / (2 * a * b)))))
    def miss(sw, out):
        return (Matrix.Rotation(math.radians(-sw), 3, 'X') @ Matrix.Rotation(math.radians(out), 3, 'Y') @ u - w).length
    best = (miss(sw0, out0), sw0, out0)
    for step, reach in ((3.0, 20), (0.5, 6), (0.1, 5)):
        c_sw, c_out = best[1], best[2]
        for i in range(-reach, reach + 1):
            for j in range(-reach, reach + 1):
                e = miss(c_sw + i * step, c_out + j * step)
                if e < best[0]:
                    best = (e, c_sw + i * step, c_out + j * step)
    return round(best[1], 1), round(best[2], 1), round(el, 1)

def _avg_place(K, keys):
    """The keys with each "_at" hand put on its spot on this body."""
    done = {}; out = []
    for t, pose in keys:
        p = {}
        for part, v in pose.items():
            v = dict(v)
            if '_at' in v:
                key = (v.pop('_at'), round(float(v.pop('_wide', 0.0)), 4))
                if key not in done:
                    done[key] = _avg_solve(K, key[0], key[1])
                sw, o, el = done[key]
                v = dict({'swing': sw, 'out': o, 'elbow': el}, **v)
            v.pop('_wide', None)
            p[part] = v
        out.append((t, p))
    return out

def _avg_keys(kind, times, size, speed):
    """(seconds, pose) for one gesture, right-handed."""
    k = []; t = 0.0
    def at(dt, pose):
        nonlocal t
        t += dt / speed; k.append((round(t, 3), pose))
    k.append((0.0, {}))
    z = size
    if kind == 'wave':
        at(0.35, _AVG_WAVE_UP)
        for _ in range(times):
            at(0.2, _avg_with(_AVG_WAVE_UP, hand_r={'out': 70 + 10 * z, 'elbow': 110 - 10 * z, 'tilt': 10 * z}))
            at(0.2, _avg_with(_AVG_WAVE_UP, hand_r={'out': 70 - 10 * z, 'elbow': 110 + 10 * z, 'tilt': -10 * z}))
        at(0.15, _AVG_WAVE_UP); at(0.45, {})
    elif kind == 'point':
        at(0.3, _AVG_POINT); at(0.7 * max(1, times), _AVG_POINT); at(0.4, {})
    elif kind == 'beckon':
        at(0.3, _AVG_BECKON)
        for _ in range(times):
            at(0.18, _avg_with(_AVG_BECKON, hand_r={'curl': 0.9, 'bend': 20 * z}))
            at(0.18, _AVG_BECKON)
        at(0.35, {})
    elif kind == 'nod':
        for _ in range(times):
            at(0.22, {'head': {'nod': 14 * z}, 'chest': {'lean': 2 * z}}); at(0.22, {'head': {'nod': 1}})
        at(0.2, {})
    elif kind == 'shake':
        for _ in range(times):
            at(0.2, {'head': {'turn': 18 * z}}); at(0.25, {'head': {'turn': -18 * z}})
        at(0.25, {})
    elif kind == 'shrug':
        at(0.3, _AVG_SHRUG); at(0.45 * max(1, times), _AVG_SHRUG); at(0.35, {})
    elif kind == 'thumbs_up':
        at(0.3, _AVG_THUMB); at(0.6 * max(1, times), _AVG_THUMB); at(0.4, {})
    elif kind == 'salute':
        at(0.3, _AVG_SALUTE); at(0.6 * max(1, times), _AVG_SALUTE); at(0.35, {})
    elif kind == 'bow':
        at(0.5, _avg_scale(_AVG_BOW, z)); at(0.5 * max(1, times), _avg_scale(_AVG_BOW, z)); at(0.55, {})
    elif kind == 'clap':
        at(0.25, _AVG_CLAP_OPEN)
        for _ in range(times):
            at(0.13, _avg_with(_AVG_CLAP_OPEN, hand_r={'_at': 'clap'}, hand_l={'_at': 'clap'}))
            at(0.13, _avg_with(_AVG_CLAP_OPEN, hand_r={'_wide': 0.023 * (z - 1)}, hand_l={'_wide': 0.023 * (z - 1)}))
        at(0.3, {})
    elif kind == 'cheer':
        at(0.3, _AVG_CHEER)
        for _ in range(times):
            at(0.2, _avg_with(_AVG_CHEER, hand_r={'elbow': 25 + 30 * z}, hand_l={'elbow': 25 + 30 * z}))
            at(0.2, _AVG_CHEER)
        at(0.4, {})
    elif kind == 'think':
        at(0.4, _AVG_THINK); at(0.8 * max(1, times), _avg_with(_AVG_THINK, head={'tilt': 9, 'nod': 8})); at(0.45, {})
    elif kind == 'look_around':
        for _ in range(times):
            at(0.4, {'head': {'turn': 35 * z}, 'chest': {'twist': 10 * z}})
            at(0.3, {'head': {'turn': 35 * z}, 'chest': {'twist': 10 * z}})
            at(0.5, {'head': {'turn': -35 * z}, 'chest': {'twist': -10 * z}})
            at(0.3, {'head': {'turn': -35 * z}, 'chest': {'twist': -10 * z}})
        at(0.4, {})
    elif kind == 'hands_on_hips':
        at(0.35, _AVG_HIPS); at(0.7 * max(1, times), _AVG_HIPS); at(0.4, {})
    elif kind == 'facepalm':
        at(0.35, _AVG_FACEPALM); at(0.6 * max(1, times), _avg_with(_AVG_FACEPALM, head={'nod': 22})); at(0.4, {})
    return [(t_, _avg_scale(p, z) if kind not in ('bow',) else p) for t_, p in k]

_AVG_KINDS = {
    'wave': ('a friendly wave: hand up beside the head, palm forward, the forearm rocking from the elbow', 2),
    'point': ('pointing ahead with the index finger', 1),
    'beckon': ('"come here": palm up, the fingers curling in', 3),
    'nod': ('a yes nod', 2),
    'shake': ('a no: the head shaking', 2),
    'shrug': ('"who knows": shoulders up, palms up and out', 1),
    'thumbs_up': ('a thumbs up', 1),
    'salute': ('a salute, fingertips to the brow', 1),
    'bow': ('a bow from the waist', 1),
    'clap': ('clapping in front of the chest', 4),
    'cheer': ('both fists up, pumping', 2),
    'think': ('hand to the chin, head tilted', 1),
    'look_around': ('looking one way, then the other', 1),
    'hands_on_hips': ('hands on the hips', 1),
    'facepalm': ('a hand to the face, head dropping', 1),
}

# What each one must do, measured on the character after it is made (ava_check_move).
# Nod, shake, look_around and shrug are turns, which these terms do not measure.
_AVG_EXPECT = {
    'wave': {'hand_r': 'by the head, side to side'},
    'point': {'hand_r': 'in front'},
    'beckon': {'hand_r': 'in front'},
    'thumbs_up': {'hand_r': 'in front'},
    'salute': {'hand_r': 'near the face'},
    'bow': {'head': 'lower, forward'},
    'clap': {'hands': 'together'},
    'cheer': {'hand_r': 'above head', 'hand_l': 'above head'},
    'think': {'hand_r': 'near the face'},
    'hands_on_hips': {'hand_r': 'near the hip', 'hand_l': 'near the hip'},
    'facepalm': {'hand_r': 'near the face'},
}

def _avg_kind(kind):
    k = str(kind).lower().replace(' ', '_').replace('-', '_')
    k = {'thumbsup': 'thumbs_up', 'head_shake': 'shake', 'no': 'shake', 'yes': 'nod', 'come_here': 'beckon'}.get(k, k)
    if k not in _AVG_KINDS:
        raise ValueError(f'ava_gesture: no "{kind}". There are: ' + ', '.join(_AVG_KINDS) + '. Anything else: ava_move() pose by pose, starting from the nearest of these (ava_gestures() gives their poses).')
    return k

def ava_gesture(kind, hand='right', times=None, size=1.0, speed=1.0, name=None, replace=False):
    """An everyday gesture on the character, ready made from checked key poses:
      ava_gesture("wave"), ava_gesture("wave", hand="left", times=3, size=1.4, speed=1.3, name="Big Wave")
    kind: wave, point, beckon, nod, shake, shrug, thumbs_up, salute, bow, clap,
    cheer, think, look_around, hands_on_hips, facepalm (ava_gestures() lists them).
    hand: right or left. times: how many rocks, nods, claps (or how long it holds).
    size: bigger (1.5) or smaller (0.6). speed: livelier (1.4) or slower (0.7).
    Tune it afterwards like any clip, or borrow its poses for a move of your own."""
    k = _avg_kind(kind)
    if hand not in ('right', 'left', 'r', 'l'):
        raise ValueError('ava_gesture: hand is "right" or "left"')
    n = int(times) if times else _AVG_KINDS[k][1]
    rig = _ava_rig()
    if rig is None or 'ava_skeleton' not in rig:
        raise ValueError('ava_gesture: there is no fitted character here. ava_rig_character() first')
    keys = _avg_place(_avp_body(rig), _avg_keys(k, max(1, n), max(0.2, float(size)), max(0.3, float(speed))))
    if hand in ('left', 'l'):
        keys = [(t, _avg_mirror(p)) for t, p in keys]
    title = name or k.replace('_', ' ').title()
    act = ava_move(title, keys, loop=False, replace=replace,
                   about=dict(kind='gesture', gesture=k, hand=hand, times=n, size=size, speed=speed))
    want = dict(_AVG_EXPECT.get(k, {}))
    if hand in ('left', 'l'):
        want = {{'hand_r': 'hand_l', 'hand_l': 'hand_r'}.get(p, p): t for p, t in want.items()}
    if want:
        ava_check_move(title, **want)
    return act

def ava_gestures(kind=None):
    """The ready-made gestures: {name: what it is}. With a kind, its key poses
    (right-handed, fitted to the character here), to borrow inside a move of your own."""
    if kind is None:
        return {k: v[0] for k, v in _AVG_KINDS.items()}
    k = _avg_kind(kind)
    rig = _ava_rig()
    K = _avp_body(rig) if rig is not None and 'ava_skeleton' in rig else None
    return _avg_place(K, _avg_keys(k, _AVG_KINDS[k][1], 1.0, 1.0))

# ── Hands on a clip that has none (18 Dec) ──────────────────────────────────
# Kimodo makes the body on a 30-joint skeleton with little hand detail, so its
# clips come with frozen fingers (his find, in Unreal). This keys the fingers
# alone onto any clip: the body stays exactly as it came.

_AVG_HAND_WORDS = ('curl', 'spread', 'index', 'thumb')

def ava_hands(clip, keys, life=True, replace=False):
    """The fingers of a clip, keyed onto it; nothing else in it changes:
      ava_hands("Cast", [(0, {"hand_r": {"curl": 0.3}, "hand_l": {"curl": 1}}),
                         (0.4, {"hand_r": {"curl": -1, "spread": 15}, "hand_l": {"curl": 1}}),
                         (1.2, {"hand_r": {"curl": 0.3}, "hand_l": {"curl": 1}})])
    keys: (seconds from the clip's start, {hand_r / hand_l: words}). Words: curl
    (a SHARE: 1 a fist, a grip on a staff; 0 as it rests; -1 flat open), spread
    (fanned, degrees, ~10-15), index and thumb (that finger's own curl). A hand
    named in any key gets new fingers for the whole clip; in a key that leaves it
    out it rests (repeat it to hold). A hand never named keeps the clip's own.
    The wrist and arm stay the clip's: change those with ava_move."""
    import json, math
    from mathutils import Matrix
    from bpy_extras import anim_utils
    rig = _ava_rig()
    if rig is None or 'ava_skeleton' not in rig:
        raise ValueError('ava_hands: there is no fitted character here. ava_rig_character() first')
    act = bpy.data.actions.get(clip)
    if act is None or not _ava_curves(act):
        have = [a.name for a in bpy.data.actions if _ava_curves(a)]
        raise ValueError(f'ava_hands: there is no clip "{clip}". Clips here: ' + (', '.join(have) or 'none'))
    if not replace and (not act.get('ava_print') or act['ava_print'] != _ava_clip_now(act)):
        raise ValueError(f'ava_hands: "{clip}" is not as Ava left it: they tuned it by hand. ava_hands rewrites only its fingers; replace=True if they said to')
    if not keys:
        raise ValueError('ava_hands: give at least one key, as (seconds, {"hand_r": {"curl": 1}})')
    sides = []
    for t, pose in keys:
        for part, words in pose.items():
            if part not in ('hand_l', 'hand_r'):
                raise ValueError(f'ava_hands: "{part}" is not a hand. Keys take hand_l and hand_r; the body stays the clip\'s (ava_move changes it)')
            bad = [w for w in words if w not in _AVG_HAND_WORDS]
            if bad:
                raise ValueError(f'ava_hands: {part} has no "{bad[0]}". It takes: ' + ', '.join(_AVG_HAND_WORDS) + ' (the wrist and arm stay the clip\'s)')
            if part[-1] not in sides:
                sides.append(part[-1])
    if not sides:
        raise ValueError('ava_hands: no hand is named in the keys')
    sc = bpy.context.scene; fps = sc.render.fps / sc.render.fps_base
    a, b = int(act.frame_range[0]), int(act.frame_range[1])
    times = [float(t) for t, _ in keys]
    if times[0] < 0 or any(y <= x for x, y in zip(times, times[1:])):
        raise ValueError('ava_hands: the times must start at 0 or later and go up')
    if a + round(times[-1] * fps) > b:
        raise ValueError(f'ava_hands: "{clip}" is {(b - a) / fps:.2f} s long; a key at {times[-1]:.2f} s is past its end')
    keys = [(t, dict(p)) for t, p in keys]
    loop = bool(act.use_cyclic)
    if loop and a + round(times[-1] * fps) < b:
        keys.append(((b - a) / fps, keys[0][1]))      # a loop meets itself: its fingers too
    K = _avp_body(rig); pb = rig.pose.bones; B = rig.data.bones
    slot = act.slots[0]; bag = anim_utils.action_get_channelbag_for_slot(act, slot)
    bones = {s: [n for ch in K[s].get('fingers', {}).values() for n in ch] for s in sides}
    if not any(bones.values()):
        raise ValueError('ava_hands: this character has no finger bones')
    mine = {n for s in sides for n in bones[s]}
    for c in list(bag.fcurves):
        if any(c.data_path.startswith(f'pose.bones["{n}"].') for n in mine):
            bag.fcurves.remove(c)
    ad = rig.animation_data
    was = (ad.action, ad.action_slot)
    kept = {n: (pb[n].rotation_mode, pb[n].matrix_basis.copy()) for n in mine}
    frames = []
    try:
        ad.action = act; ad.action_slot = slot
        last = {}
        for t, pose in keys:
            f = a + round(float(t) * fps)
            f = max(f, frames[-1] + 1) if frames else f
            frames.append(f)
            for s in sides:
                turns = _avp_finger_turns(rig, K, s, pose.get('hand_' + s, {}))
                for n in bones[s]:
                    r = B[n].matrix_local.to_3x3()
                    q = (r.inverted() @ turns.get(n, Matrix.Identity(3)) @ r).to_quaternion()
                    if n in last and last[n].dot(q) < 0:
                        q.negate()
                    last[n] = q.copy()
                    pb[n].rotation_mode = 'QUATERNION'
                    pb[n].location = (0, 0, 0)
                    pb[n].rotation_quaternion = q
                    pb[n].keyframe_insert('rotation_quaternion', frame=f, group=n)
    finally:
        ad.action, ad.action_slot = was
        for n, (mode, m) in kept.items():
            pb[n].rotation_mode = mode; pb[n].matrix_basis = m
    step = max(1, round(fps / 15))
    for c in bag.fcurves:
        if not any(c.data_path.startswith(f'pose.bones["{n}"].') for n in mine):
            continue
        kp = c.keyframe_points
        for k in kp:
            k.interpolation = 'BEZIER'
            k.handle_left_type = k.handle_right_type = 'AUTO_CLAMPED'
        if life and len(kp) >= 3:
            # The fingers trail the hand a few frames and settle, as in ava_move.
            end = kp[-1].co.x
            for k in list(kp)[1:-1]:
                by = min(3 * step / 2, end - 1 - k.co.x)
                if by > 0:
                    k.co.x += by; k.handle_left.x += by; k.handle_right.x += by
            for k in kp:
                k.handle_left_type = k.handle_right_type = 'AUTO'
        if loop and not c.modifiers:
            c.modifiers.new('CYCLES')
        c.update()
    act['ava_hands'] = json.dumps(keys)
    act['ava_print'] = _ava_clip_now(act)
    who = ' and '.join({'r': 'the right hand', 'l': 'the left hand'}[s] for s in sides)
    print(f'AVA_HANDS: "{clip}": {who}, {len(keys)} keys from {times[0]:.2f} to {(frames[-1] - a) / fps:.2f} s; the rest of the clip is as it was' +
          ('; the fingers trail the move by a few frames and settle' if life else ''))
    return act
`;

/** For the build tools' descriptions. */
export const GESTURES_SHORT =
  'GESTURES, ready made (never build these from angles): ava_gesture("wave" | "point" | "beckon" | "nod" | "shake" | "shrug" | "thumbs_up" | "salute" | "bow" | "clap" | "cheer" | "think" | "look_around" | "hands_on_hips" | "facepalm", hand="right", times=None, size=1.0, speed=1.0, name=None). ' +
  'Their words carry the feeling: "a big excited wave" is size=1.4, speed=1.3; "a small shy wave" size=0.6, speed=0.8. ' +
  'A move that is not on the list: start from the nearest one\'s poses (ava_gestures("wave") gives them) inside ava_move(). Big full-body moves (a flying kick, a vault, a dance) come out best generated from real motion (Kimodo in their Unreal) and brought in with ava_bring_clip(), not keyed from angles. ' +
  'HANDS on any clip, the body untouched: ava_hands("Cast", [(0, {"hand_r": {"curl": 0.3}}), (0.4, {"hand_r": {"curl": -1, "spread": 15}}), (1.2, {"hand_r": {"curl": 0.3}})]); words curl (1 fist or a grip, -1 flat open), spread, index, thumb. Kimodo\'s clips come with frozen fingers: give them hands this way.';
