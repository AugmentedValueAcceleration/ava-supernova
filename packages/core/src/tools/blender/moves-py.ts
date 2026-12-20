/**
 * Blender animation plan, Phase 4 (17 Dec 2026): characters that move. ONE
 * copy, inlined after character-py.ts for Headless and MCP alike.
 *
 * A pose is said in body words (hips up, chest lean, foot forward, hand swing),
 * from the character's resting pose, with its own front (-Y), left (+X) and up.
 * ava_move() keys whole poses on the controls from Phase 3 (pose to pose, the
 * way animators work); ava_walk() and the other starters build their key
 * poses from measured numbers scaled to this body:
 *  - people (Murray; Perry; OUHSC): 117 steps a minute, centre of mass up and
 *    down ~5 cm and side to side ~5-6 cm, pelvis turning ~10 degrees and
 *    dipping ~4, shoulders swinging 20-25 degrees against the legs, stance 60%
 *    of a walking cycle and ~35% of a running one;
 *  - Epic's own clips, measured on the same skeleton in Unreal 5.9: a walking
 *    step every 0.45 s with the hips bobbing 4-6 cm, a running step every
 *    0.31 s with ~9 cm, an idle that barely moves (hips 0.4 cm);
 *  - Williams' method: per step, contact, down, passing, up.
 * Nothing of Epic's is in here: only those measured facts.
 */

// prettier-ignore
export const BLENDER_MOVES_PY = String.raw`
# ── Characters that move (Phase 4) ──────────────────────────────────────────

_AVP_SIDES = (('l', 'L', 1), ('r', 'R', -1))

def _avp_rot(lean=0.0, side=0.0, twist=0.0):
    """A turn in the character's own words, in degrees: lean forward, side (the
    top toward their left), twist (the front toward their left)."""
    import math
    from mathutils import Matrix
    return (Matrix.Rotation(math.radians(twist), 3, 'Z') @ Matrix.Rotation(math.radians(side), 3, 'Y')
            @ Matrix.Rotation(math.radians(lean), 3, 'X'))

def _avp_body(rig):
    """The body's own measures, at rest: where the joints are, how long the
    legs and arms are, how wide the body is where the hands hang."""
    import numpy as np
    from mathutils import Vector
    _avc_renew(rig)
    info = _avc_info(rig); R = info['roles']; B = rig.data.bones
    need = ['CTRL_hips', 'CTRL_head'] + [f'CTRL_{p}_{s}' for p in ('hand', 'foot') for s in 'lr'] + [f'MCH_{p}_{s}' for p in ('upper_arm', 'thigh') for s in 'lr']
    gone = [n for n in need if n not in B]
    if gone:
        raise ValueError('The character has no controls yet (' + ', '.join(gone[:3]) + '): fit it with ava_rig_character() first')
    at = lambda n: B[n].head_local.copy()
    H = float(info.get('height') or 1.8)
    K = {'H': H, 'roles': R, 'rig': rig}
    chain = []
    n = B[R['neck']].parent.name if 'neck' in R and B[R['neck']].parent else None
    while n and n != R.get('hips'):
        chain.append(n); n = B[n].parent.name if B[n].parent else None
    K['spine'] = list(reversed(chain))
    with _AvaAtRest():
        V = _avc_points(_avc_body(rig))
    ground = float(V[:, 2].min()) if len(V) else 0.0
    for s, S, sign in _AVP_SIDES:
        k = {'shoulder': at(R[f'upper_arm.{S}']), 'elbow': at(R[f'lower_arm.{S}']), 'hand': at(R[f'hand.{S}']),
             'hip': at(R[f'thigh.{S}']), 'knee': at(R[f'calf.{S}']), 'ankle': at(R[f'foot.{S}'])}
        k['ball'] = at(R[f'toes.{S}']) if f'toes.{S}' in R else k['ankle'] + Vector((0, -0.08 * H, -(k['ankle'].z - ground)))
        back = k['ankle'].y + 0.3 * abs(k['ankle'].y - k['ball'].y)
        k['heel'] = Vector((k['ankle'].x, back, ground))
        k['leg'] = (k['knee'] - k['hip']).length + (k['ankle'] - k['knee']).length
        k['upper'] = (k['elbow'] - k['shoulder']).length; k['fore'] = (k['hand'] - k['elbow']).length
        a, b = k['upper'], k['fore']; d = (k['hand'] - k['shoulder']).length
        import math
        k['elbow0'] = math.degrees(math.acos(max(-1.0, min(1.0, (d * d - a * a - b * b) / (2 * a * b)))))
        K[s] = k
    # How far the hands hang out: just clear of the body where they reach.
    sx = min(abs(K['l']['shoulder'].x), abs(K['r']['shoulder'].x))
    z0 = K['l']['hip'].z - 0.06 * H
    band = V[(np.abs(V[:, 0]) < 0.95 * sx) & (np.abs(V[:, 2] - z0) < 0.06 * H)] if len(V) else V
    K['waist'] = float(np.abs(band[:, 0]).max()) if len(band) else 0.12 * H
    K['ground'] = ground
    K['arm_deg'] = float(info.get('arm_deg') or 45.0)
    for s, S, sign in _AVP_SIDES:
        K[s].update(_avp_hand_frame(rig, R[f'hand.{S}'], K[s], sign))
        K[s]['roll0'] = _avp_rest_roll(rig, R, S)
    return K

_AVP_FINGERS = ('thumb', 'index', 'middle', 'ring', 'pinky', 'little')

def _avp_hand_frame(rig, hand, k, sign):
    """The hand at rest, in the rig: which way the fingers point, which way is
    the thumb side (across the knuckles), which way the palm faces, and the
    finger bones, each chain from the knuckle out."""
    from mathutils import Vector
    B = rig.data.bones; h = B[hand]
    chains = {}
    def walk(b, depth):
        for c in b.children:
            w = next((f for f in _AVP_FINGERS if f in c.name.lower()), None)
            if w and not c.name.startswith(_AVC_TOOLS):
                chains.setdefault(w, []).append(c.name)
            walk(c, depth + 1)
    walk(h, 0)
    for w in chains:                                  # knuckle out: by distance from the wrist
        chains[w].sort(key=lambda n: (B[n].head_local - h.head_local).length)
        # A metacarpal (Unreal 5's *_metacarpal) is part of the palm, not the finger.
        chains[w] = [n for n in chains[w] if 'metacarpal' not in n.lower()] or chains[w]
    base = lambda w: B[chains[w][0]].head_local if chains.get(w) else None
    mid = base('middle') or base('index') or base('ring')
    f = ((mid - h.head_local) if mid is not None else (k['hand'] - k['elbow'])).normalized()
    a, b = base('index'), base('pinky') or base('little') or base('ring')
    across = (a - b) if a is not None and b is not None else (h.matrix_local.to_3x3() @ Vector((1, 0, 0)))
    across = across - f * across.dot(f)
    if across.length < 1e-3 * max(k['fore'], 1e-3):
        # Knuckles all at one point (a rig with stub fingers): the hand bone's own
        # axis that lies most across the hand.
        m = h.matrix_local.to_3x3()
        across = max((m @ Vector(v) for v in ((1, 0, 0), (0, 0, 1), (0, 1, 0))), key=lambda v: (v - f * v.dot(f)).length)
        across = across - f * across.dot(f)
    across = across.normalized()
    palm = f.cross(across).normalized()
    # Which side is the palm: the way the resting fingers curl, else the side the thumb sits.
    tip = None
    for w in ('middle', 'index', 'ring'):
        if chains.get(w):
            tip = B[chains[w][-1]].tail_local - B[chains[w][0]].head_local; break
    side = 0.0
    if tip is not None:
        side = (tip - f * tip.dot(f)).dot(palm)
    if abs(side) < 1e-4 and chains.get('thumb'):
        side = (B[chains['thumb'][-1]].tail_local - h.head_local).dot(palm)
    if side < 0:
        palm = -palm
    return {'f': f, 'across': across, 'palm': palm, 'fingers': chains}


def _avp_rest_roll(rig, R, S):
    """How the forearm is turned at rest, in degrees from its middle: the thumb
    toward the way the elbow bends (bend it, and the thumb is on top). None when
    the rig has no fingers or no elbow target to tell it by."""
    import math
    B = rig.data.bones; s = S.lower(); pole = B.get(f'CTRL_elbow_{s}')
    if pole is None:
        return None
    elbow, hand = B[R[f'lower_arm.{S}']].head_local, B[R[f'hand.{S}']].head_local
    k = _avp_hand_frame(rig, R[f'hand.{S}'], {'hand': hand, 'elbow': elbow, 'fore': (hand - elbow).length}, 1 if S == 'L' else -1)
    if not ({'index'} <= set(k['fingers']) and {'pinky', 'little', 'ring'} & set(k['fingers'])):
        return None
    ks = [B[k['fingers'][w][0]].head_local for w in ('index', 'middle', 'ring', 'pinky', 'little') if k['fingers'].get(w)]
    if max((a - b).length for a in ks for b in ks) < 0.08 * (hand - elbow).length:
        return None                       # knuckles all at one point say nothing of where the thumb is
    ax = (hand - elbow).normalized()
    v = elbow - pole.head_local; v = v - ax * v.dot(ax)
    t = k['across'] - ax * k['across'].dot(ax)
    if v.length < 1e-5 or t.length < 1e-5:
        return None
    return math.degrees(math.atan2(ax.dot(v.cross(t)), v.dot(t)))

def _avp_hang(K, s):
    """The 'out' (degrees) that brings an arm down from the A-pose to hang beside
    the body, clear of it: negative, toward the body."""
    import math
    k = K[s]; sh = k['shoulder']
    reach = (k['hand'] - sh).length
    clear = K['waist'] + 0.035 * K['H']
    drop = sh.x * (1 if s == 'l' else -1)
    want = math.degrees(math.asin(max(-1.0, min(1.0, (clear - drop) / reach))))       # out from straight down
    now = 90.0 - K['arm_deg']                                                           # the A-pose, out from straight down
    return want - now

def _avp_managed(K):
    toes = [K['roles'][f'toes.{S}'] for S in 'LR' if f'toes.{S}' in K['roles']]
    # The elbow and knee targets and the shin and forearm twists too, at rest:
    # a clip brought in moves them, and one made after it must not inherit them.
    poles = [n for n in ('CTRL_elbow_l', 'CTRL_elbow_r', 'CTRL_knee_l', 'CTRL_knee_r', 'TGT_lower_arm_l', 'TGT_lower_arm_r', 'TGT_calf_l', 'TGT_calf_r')
             if n in K['rig'].pose.bones]
    fingers = [n for s in 'lr' for ch in K[s].get('fingers', {}).values() for n in ch]
    fingers += [K['roles'][f'shoulder.{S}'] for S in 'LR' if f'shoulder.{S}' in K['roles']]
    return ['CTRL_hips', 'CTRL_head', 'CTRL_hand_l', 'CTRL_hand_r', 'CTRL_foot_l', 'CTRL_foot_r'] + K['spine'] + toes + poles + fingers

_AVP_WORDS = {
    'hips': ('up', 'forward', 'left', 'lean', 'side', 'twist'),
    'chest': ('lean', 'side', 'twist'),
    'head': ('nod', 'tilt', 'turn'),
    'hand': ('swing', 'out', 'elbow', 'forward', 'up', 'bend', 'tilt', 'palm', 'curl', 'spread', 'index', 'thumb', 'shrug'),
    'foot': ('forward', 'up', 'out', 'heel', 'toe', 'turn'),
    'body': ('turn',),
}

def _avp_check(pose, where):
    for part, v in pose.items():
        kind = part[:-2] if part[-2:] in ('_l', '_r') else part
        if kind not in _AVP_WORDS or (part[-2:] in ('_l', '_r')) != (kind in ('hand', 'foot')):
            raise ValueError(f'{where}: "{part}" is not a part a pose sets. Parts: body, hips, chest, head, hand_l, hand_r, foot_l, foot_r')
        if not isinstance(v, dict):
            raise ValueError(f'{where}: {part} takes words, e.g. {{"{_AVP_WORDS[kind][0]}": ...}}')
        bad = [w for w in v if w not in _AVP_WORDS[kind]]
        if bad:
            raise ValueError(f'{where}: {part} has no "{bad[0]}". It takes: ' + ', '.join(_AVP_WORDS[kind]))

def _avp_apply(rig, K, pose):
    """Put the controls in this pose. Parts it leaves out rest."""
    import math
    from mathutils import Matrix, Vector
    pb = rig.pose.bones; B = rig.data.bones
    L, F, U = Vector((1, 0, 0)), Vector((0, -1, 0)), Vector((0, 0, 1))
    for n in _avp_managed(K):
        pb[n].rotation_mode = 'QUATERNION'
        pb[n].matrix_basis = Matrix.Identity(4)
    def world(n, M):                     # a control with no parent: its place in the rig
        pb[n].matrix_basis = B[n].matrix_local.inverted() @ M
    def about(rest, pivot, R3, move):
        return Matrix.Translation(move) @ Matrix.Translation(pivot) @ R3.to_4x4() @ Matrix.Translation(-pivot) @ rest
    def local(n, R3):                    # a bone that rides on its parent: turned about its own joint
        r = B[n].matrix_local.to_3x3()
        pb[n].matrix_basis = (r.inverted() @ R3 @ r).to_4x4()
    g = lambda part, w: float(pose.get(part, {}).get(w, 0.0))
    world('CTRL_hips', about(B['CTRL_hips'].matrix_local, B['CTRL_hips'].head_local,
                             _avp_rot(g('hips', 'lean'), g('hips', 'side'), g('hips', 'twist')),
                             L * g('hips', 'left') + F * g('hips', 'forward') + U * g('hips', 'up')))
    n = len(K['spine'])
    if n:
        R = _avp_rot(g('chest', 'lean') / n, g('chest', 'side') / n, g('chest', 'twist') / n)
        for b in K['spine']:
            local(b, R)
    local('CTRL_head', _avp_rot(g('head', 'nod'), g('head', 'tilt'), g('head', 'turn')))
    for s, S, sign in _AVP_SIDES:            # the shoulder raised (a shrug): the arm rides on it
        if g('hand_' + s, 'shrug') and f'shoulder.{S}' in K['roles']:
            local(K['roles'][f'shoulder.{S}'], Matrix.Rotation(math.radians(sign * g('hand_' + s, 'shrug')), 3, F))
    bpy.context.view_layer.update()
    top = K['spine'][-1] if K['spine'] else K['roles']['hips']
    chest = pb[top].matrix.to_3x3() @ B[top].matrix_local.to_3x3().inverted()
    for s, S, sign in _AVP_SIDES:
        k = K[s]; hp = 'hand_' + s; ft = 'foot_' + s
        sh = pb[f'MCH_upper_arm_{s}'].head.copy()
        turn = chest @ Matrix.Rotation(math.radians(-g(hp, 'swing')), 3, 'X') @ Matrix.Rotation(math.radians(-sign * g(hp, 'out')), 3, 'Y')
        e = math.radians(g(hp, 'elbow') if 'elbow' in pose.get(hp, {}) else k['elbow0'])
        a, b = k['upper'], k['fore']
        d = math.sqrt(max(1e-8, a * a + b * b + 2 * a * b * math.cos(e)))
        to = sh + turn @ (k['hand'] - k['shoulder']).normalized() * d + F * g(hp, 'forward') + U * g(hp, 'up')
        rest = B['CTRL_hand_' + s].matrix_local
        world('CTRL_hand_' + s, Matrix.Translation(to) @ (turn @ rest.to_3x3()).to_4x4())
        R = Matrix.Identity(3); pivot = k['ankle']
        if g(ft, 'heel'):
            R = Matrix.Rotation(math.radians(g(ft, 'heel')), 3, 'X'); pivot = k['ball']
            # The toes stay flat on the ground while the heel comes up: they
            # bend back at the ball as much as the foot turned over it.
            if f'toes.{S}' in K['roles']:
                local(K['roles'][f'toes.{S}'], R.inverted())
        elif g(ft, 'toe'):
            R = Matrix.Rotation(math.radians(-g(ft, 'toe')), 3, 'X'); pivot = k['heel']
        if g(ft, 'turn'):
            R = Matrix.Rotation(math.radians(sign * g(ft, 'turn')), 3, 'Z') @ R
        world('CTRL_foot_' + s, about(B['CTRL_foot_' + s].matrix_local, pivot, R,
                                      F * g(ft, 'forward') + U * g(ft, 'up') + L * sign * g(ft, 'out')))
    bpy.context.view_layer.update()
    # The knees follow the legs: each knee target turns as the hip-to-ankle
    # line turned from rest, and with the foot's own turn, so a knee always
    # bends forward. Left where it rests, a foot kicked forward and up put the
    # target behind the leg and bent the knee backwards (measured 18 Dec 2026).
    # The elbows keep theirs: from behind the hip they drop the elbow
    # naturally in every arm pose measured (wave, reach, overhead, across).
    for s, S, sign in _AVP_SIDES:
        kn, th, fc = 'CTRL_knee_' + s, 'MCH_thigh_' + s, 'CTRL_foot_' + s
        if kn not in pb or 'MCH_calf_' + s not in B:
            continue
        hip, ank = pb[th].head.copy(), pb[fc].head.copy()
        R3 = (B[fc].head_local - B[th].head_local).rotation_difference(ank - hip).to_matrix()
        if g('foot_' + s, 'turn'):
            R3 = Matrix.Rotation(math.radians(sign * g('foot_' + s, 'turn')), 3, (hip - ank).normalized()) @ R3
        d = B[kn].head_local - B['MCH_calf_' + s].head_local
        world(kn, Matrix.Translation((hip + ank) / 2 + R3 @ d) @ B[kn].matrix_local.to_3x3().to_4x4())
    bpy.context.view_layer.update()
    # The wrists straight: each hand turns as its forearm did, once the elbow
    # has settled (the hand's turn does not move the arm).
    for s in 'lr':
        fa = 'MCH_lower_arm_' + s; n = 'CTRL_hand_' + s
        R = pb[fa].matrix.to_3x3() @ B[fa].matrix_local.to_3x3().inverted()
        world(n, Matrix.Translation(pb[n].head.copy()) @ (R @ B[n].matrix_local.to_3x3()).to_4x4())
    bpy.context.view_layer.update()
    # The wrist, the palm and the fingers, in the hand's own frame as it is now.
    for s, S, sign in _AVP_SIDES:
        k = K[s]; hp = 'hand_' + s
        if 'f' not in k:
            continue
        fa = 'MCH_lower_arm_' + s; n = 'CTRL_hand_' + s
        Rf = pb[fa].matrix.to_3x3() @ B[fa].matrix_local.to_3x3().inverted()
        f, across, palm = Rf @ k['f'], Rf @ k['across'], Rf @ k['palm']
        if g(hp, 'palm'):
            # The forearm turns the palm: toward the front (+), or up when the
            # forearm itself points forward. The elbow only bends: the twist
            # bones take the turn along the forearm (_avc_controls). A skeleton
            # with none shares it between the elbow and the wrist.
            axis = (pb[fa].tail - pb[fa].head).normalized()
            toward = F if abs(axis.dot(F)) < 0.8 else U
            way = 1.0 if axis.cross(palm).dot(toward) > 0 else -1.0
            P = Matrix.Rotation(math.radians(way * g(hp, 'palm')), 3, axis)
            tw = 'TGT_lower_arm_' + s
            if tw in pb and f'MCH_roll_{s}' not in pb:
                half = Matrix.Rotation(math.radians(way * g(hp, 'palm') / 2), 3, axis)
                m = pb[tw].matrix.copy()
                pb[tw].matrix = Matrix.Translation(m.translation) @ (half @ m.to_3x3().normalized()).to_4x4()
            m = pb[n].matrix.copy()
            pb[n].matrix = Matrix.Translation(m.translation) @ (P @ m.to_3x3().normalized()).to_4x4()
            f, across, palm = P @ f, P @ across, P @ palm
            bpy.context.view_layer.update()
        W = Matrix.Identity(3)
        if g(hp, 'bend'):                 # toward the palm (+), back (-)
            W = Matrix.Rotation(math.radians(g(hp, 'bend')), 3, f.cross(palm).normalized()) @ W
        if g(hp, 'tilt'):                 # toward the thumb (+), toward the little finger (-)
            W = Matrix.Rotation(math.radians(g(hp, 'tilt')), 3, f.cross(across).normalized()) @ W
        if g(hp, 'bend') or g(hp, 'tilt'):
            m = pb[n].matrix.copy()
            pb[n].matrix = Matrix.Translation(m.translation) @ (W @ m.to_3x3().normalized()).to_4x4()
            bpy.context.view_layer.update()
        _avp_elbow_round(rig, K, s)
        turns = _avp_finger_turns(rig, K, s, pose.get(hp, {}))
        for b, R3 in turns.items():
            local(b, R3)
        if turns:
            bpy.context.view_layer.update()

_AVP_FOREARM = 90.0        # how far a forearm turns each way from its middle (people: 80-90)

def _avp_roll(rig, K, s):
    """How far the forearm is turned from its middle, in degrees, signed about
    the line from elbow to wrist. None when the body does not say."""
    import math
    if K[s].get('roll0') is None:
        return None
    pb = rig.pose.bones; B = rig.data.bones; fa = 'MCH_lower_arm_' + s; n = 'CTRL_hand_' + s
    turn = lambda b: pb[b].matrix.to_3x3().normalized() @ B[b].matrix_local.to_3x3().inverted()
    ax = (K[s]['hand'] - K[s]['elbow']).normalized()
    q = (turn(fa).inverted() @ turn(n)).to_quaternion()          # in the resting frame
    r = math.degrees(2 * math.atan2(q.x * ax.x + q.y * ax.y + q.z * ax.z, q.w))
    return (r + K[s]['roll0'] + 180.0) % 360.0 - 180.0

_AVP_SHOULDER = 85.0       # how far the upper arm turns about its own length (good moves measured: 85 at most)

def _avp_shoulder_roll(rig, K, s):
    """How far the upper arm is turned about its own length, on the shoulder."""
    import math
    pb = rig.pose.bones; B = rig.data.bones; n = 'MCH_upper_arm_' + s; up = B[n].parent
    if up is None:
        return 0.0
    turn = lambda b: pb[b].matrix.to_3x3().normalized() @ B[b].matrix_local.to_3x3().inverted()
    ax = (K[s]['elbow'] - K[s]['shoulder']).normalized()
    q = (turn(up.name).inverted() @ turn(n)).to_quaternion()
    return (math.degrees(2 * math.atan2(q.x * ax.x + q.y * ax.y + q.z * ax.z, q.w)) + 180.0) % 360.0 - 180.0

def _avp_elbow_round(rig, K, s, most=90):
    """A pose that turns the forearm or the upper arm further than a person's
    goes: the elbow comes round, about the line from shoulder to hand, until
    both are within reach, clear of the body. The hand stays where it is, and a
    pose within reach is left alone. What is left over is kept in K['over']."""
    import math
    from mathutils import Matrix
    pb = rig.pose.bones; n = 'CTRL_elbow_' + s
    if n not in pb:
        return
    R = K['roles']; start = pb[n].matrix.copy()
    sh = pb['MCH_upper_arm_' + s].head.copy(); line = (pb['CTRL_hand_' + s].head - sh).normalized()
    top = R.get('neck') or R['head']
    clear = K['waist'] + 0.02 * K['H']
    def off():                            # degrees past what an arm does: forearm, upper arm
        r = _avp_roll(rig, K, s)
        return max(0.0, abs(r) - _AVP_FOREARM) if r is not None else 0.0, max(0.0, abs(_avp_shoulder_roll(rig, K, s)) - _AVP_SHOULDER)
    def inside():                         # how far the elbow is into the body
        e = pb['MCH_lower_arm_' + s].head; a = pb[R['hips']].head; d = pb[top].head - a
        w = max(0.0, min(1.0, (e - a).dot(d) / max(1e-9, d.length_squared)))
        return max(0.0, clear - (e - (a + d * w)).length)
    was = off()
    if max(was) < 0.5:
        return
    was_in = inside()
    def go(deg):
        T = Matrix.Rotation(math.radians(deg), 4, line)
        pb[n].matrix = Matrix.Translation(sh) @ T @ Matrix.Translation(-sh) @ start
        bpy.context.view_layer.update()
        return sum(off()) + 400.0 / K['H'] * max(0.0, inside() - was_in) + 0.2 * abs(deg)
    tried = {d: go(d) for d in range(-most, most + 1, 15)}
    best = min(tried, key=tried.get)
    for step in (6, 2):
        for d in (best - step, best + step, best - 2 * step, best + 2 * step):
            if abs(d) <= most and d not in tried:
                tried[d] = go(d)
        best = min(tried, key=tried.get)
    go(best)
    over = off()[0]
    if over > 5.0:
        K.setdefault('over', {})[s] = max(over, K.get('over', {}).get(s, 0.0))
    K.setdefault('swung', {})[s] = max(abs(best), K.get('swung', {}).get(s, 0.0))

def _avp_finger_turns(rig, K, s, words):
    """{finger bone: its turn from rest} for one hand's curl, spread, index and
    thumb words, in the rig's frame (the hand's own rest frame): a finger bends
    the same within the hand wherever the arm is. Nothing asked, nothing."""
    import math
    from mathutils import Matrix
    k = K[s]; B = rig.data.bones
    if 'f' not in k:
        return {}
    g = lambda w: float(words.get(w, 0.0))
    curl, spread = g('curl'), g('spread')
    own = {w: g(w) for w in ('index', 'thumb') if w in words}
    if not (curl or spread or own):
        return {}
    fr, ar, pr = k['f'], k['across'], k['palm']       # rest frame: finger bones turn from their own rest
    fan = {'index': 1.0, 'middle': 0.0, 'ring': -0.8, 'pinky': -1.6, 'little': -1.6}
    out = {}
    for w, chain in k['fingers'].items():
        c = own[w] if w in own else curl
        for i, b in enumerate(chain):
            d = (B[b].tail_local - B[b].head_local).normalized()
            if d.cross(pr).length < 0.3 or d.cross(ar).length < 0.3:
                d = fr                    # a finger bone not along the finger (a stub): the hand's own way
            R3 = Matrix.Identity(3)
            if c:
                # A fist bends the joints about 80, 95 and 70 degrees; open (-1) about 15 back.
                most = (80.0, 95.0, 70.0)[min(i, 2)] if c > 0 else 15.0
                amount = c * most * (0.5 if w == 'thumb' else 1.0)
                R3 = Matrix.Rotation(math.radians(amount), 3, d.cross(pr).normalized()) @ R3
            if spread and i == 0 and w in fan:
                R3 = Matrix.Rotation(math.radians(spread * fan[w] / 1.6), 3, d.cross(ar).normalized()) @ R3
            out[b] = R3
    return out

def _avp_legs(rig, K):
    """How far each leg is stretched, as a share of its length (1 = straight)."""
    pb = rig.pose.bones
    return {s: (pb['CTRL_foot_' + s].head - pb['MCH_thigh_' + s].head).length / K[s]['leg'] for s in 'lr'}

def _avp_need(rig, K, pose, most=0.985):
    """How far the hips must come down so neither leg is straighter than most,
    with the character put in this pose."""
    import math
    _avp_apply(rig, K, pose)
    pb = rig.pose.bones; drop = 0.0
    for s in _avp_grounded(pose):
        hip = pb['MCH_thigh_' + s].head; foot = pb['CTRL_foot_' + s].head
        flat = math.hypot(hip.x - foot.x, hip.y - foot.y); want = most * K[s]['leg']
        if flat < want:
            drop = max(drop, hip.z - foot.z - math.sqrt(want * want - flat * flat))
    return drop

def _avp_grounded(pose):
    """The legs whose foot is on the ground in this pose (raised less than 2 cm)."""
    return [s for s in 'lr' if float(pose.get('foot_' + s, {}).get('up', 0.0)) < 0.02]

def _avp_reach(rig, K, pose, most=0.985):
    """Lower the hips until no leg on the ground is straighter than most (a
    straight leg in IK snaps). A foot in the air never pulls the body down (a
    flying kick dragged the hips to the feet, 18 Dec 2026): it is drawn in
    toward the hip instead, just short of straight. Returns how far the hips
    came down, in metres."""
    drop = _avp_need(rig, K, pose, most)
    if drop > 1e-4:
        pose.setdefault('hips', {})['up'] = float(pose.get('hips', {}).get('up', 0.0)) - drop
        _avp_apply(rig, K, pose)
    pb = rig.pose.bones; B = rig.data.bones
    for s in 'lr':
        if s in _avp_grounded(pose):
            continue
        hip = pb['MCH_thigh_' + s].head.copy(); n = 'CTRL_foot_' + s
        foot = pb[n].head.copy(); far = (foot - hip).length; want = most * K[s]['leg']
        if far > want:
            m = pb[n].matrix.copy(); m.translation = hip + (foot - hip) * (want / far)
            pb[n].matrix = m
    bpy.context.view_layer.update()
    return drop

def _avp_key(rig, K, frame, last):
    """Key every control as it stands. Quaternions keep to the short way round."""
    pb = rig.pose.bones
    for n in _avp_managed(K):
        p = pb[n]; q = p.rotation_quaternion.copy()
        if n in last and last[n].dot(q) < 0:
            q.negate(); p.rotation_quaternion = q
        last[n] = q.copy()
        p.keyframe_insert('location', frame=frame, group=n)
        p.keyframe_insert('rotation_quaternion', frame=frame, group=n)

def _avp_meet(c, loop):
    """Where a part moving at one speed (a planted foot) meets a curve, the
    curve arrives and leaves at that speed: no stop, no jolt, no skid. Left to
    themselves, Blender's handles go flat at a turning point, and a foot would
    land still and then jump to the ground's speed."""
    kp = c.keyframe_points; n = len(kp)
    if n < 3:
        return
    def seg(i):                          # the stretch from key i to the next: (straight?, slope, frames)
        if i >= n - 1:
            if not loop:
                return None
            i = 0
        if i < 0:
            if not loop:
                return None
            i = n - 2
        a, b = kp[i].co, kp[i + 1].co
        dx = max(b.x - a.x, 1e-6)
        return (kp[i].interpolation == 'LINEAR', (b.y - a.y) / dx, dx)
    for i in range(n):
        k = kp[i]; before = seg(i - 1); after = seg(i)
        if after and after[0] and before and not before[0]:
            k.handle_left_type = 'FREE'
            k.handle_left = (k.co.x - before[2] / 3, k.co.y - after[1] * before[2] / 3)
        if before and before[0] and after and not after[0]:
            k.handle_right_type = 'FREE'
            k.handle_right = (k.co.x + after[2] / 3, k.co.y + before[1] * after[2] / 3)

# How many frames a part trails the move it rides on (overlap), and whether
# its curve may pass its mark a little and settle back.
_AVP_DRAG = (('CTRL_hand_', 'rotation', 2), ('TGT_lower_arm_', 'rotation', 1), ('CTRL_head', 'rotation', 2))

def _avp_drag(bag, K, fps):
    """Overlap: the wrist, the forearm's turn, the fingers and the head arrive a
    few frames after the move that carries them, and overshoot a touch before
    settling, as loose parts do. The first and last keys stay where they are."""
    fingers = {n for s in 'lr' for ch in K[s].get('fingers', {}).values() for n in ch}
    step = max(1, round(fps / 15))                    # 2 frames at 30 a second
    for c in bag.fcurves:
        n = c.group.name if c.group else ''
        lag = next((d for pre, what, d in _AVP_DRAG if n.startswith(pre) and what in c.data_path), 0)
        if n in fingers:
            lag = 3
        kp = c.keyframe_points
        if not lag or len(kp) < 3:
            continue
        end = kp[-1].co.x
        for k in list(kp)[1:-1]:
            by = min(lag * step / 2, end - 1 - k.co.x)
            if by > 0:
                k.co.x += by; k.handle_left.x += by; k.handle_right.x += by
        for k in kp:
            k.handle_left_type = k.handle_right_type = 'AUTO'
        c.update()

def ava_move(name, keys, loop=None, even=None, travel=0.0, replace=False, about=None, life=True):
    """A clip for the character, pose to pose:
      ava_move("Wave", [(0, {}), (0.4, {"hand_r": {"swing": 20, "out": 80, "elbow": 70}, "chest": {"side": -4}}),
                        (0.7, {"hand_r": {"swing": 20, "out": 70, "elbow": 100}}), (1.2, {})])
    keys: (seconds, pose); a part a pose leaves out is at rest there. Parts and
    their words, from the resting pose, in the character's own front, left, up:
      hips: up, forward, left (metres); lean, side, twist (degrees)
      chest: lean (forward), side (top toward their left), twist (front toward their left), shared along the spine
      head: nod (down), tilt (toward their left), turn (toward their left)
      hand_l / hand_r: swing (forward, about the shoulder), out (away from the body), elbow (degrees bent; 0 straight), forward, up (metres);
        the hand itself, in DEGREES: bend (wrist toward the palm; - back; ~30 is a lot), tilt (toward the thumb; - toward the little finger; ~20),
        palm (the forearm turns the palm toward the front; 80-90 faces it square to the front; - toward the back). The turn runs along the forearm, the elbow only bends, and past about 90
        from the forearm's middle the shoulder helps (the elbow swings); it says so when a palm goes further than an arm can;
        curl is a SHARE, not degrees: 1 a fist, 0 as it rests, -1 flat open; index / thumb: that finger's own curl (a point: curl 1, index -0.3);
        spread (fingers fanned, degrees, ~10-15); shrug (the shoulder raised, degrees, ~15)
      foot_l / foot_r: forward, up, out (metres); heel (lifted, on the ball), toe (toes up, on the heel), turn (toes out)
      body: turn (degrees, the whole character toward their left; - toward their right; any amount: 360
        is a full spin, 540 one and a half). Everything turns with it, so the other parts are still the
        body's own: a foot out to the side is out to the side of the turned body. A pose that leaves the
        turn out keeps the last one: a body that has spun does not turn back on its own. It goes on the
        character itself, so it reaches Unreal as root motion, like travel.
    even: [(part, from_seconds, to_seconds)]: moves at one speed there (a planted
    foot). loop: ends where it starts and plays round (when not said, from the name:
    idle, walk, spin...; a name that is done once, a Spin Kick, does not loop). travel: metres the whole
    character moves forward over the clip (root motion in Unreal); 0 stays on
    the spot. A clip tuned by hand is not written over: replace=True only when
    they said so. life (on unless a starter turns it off): a hand a pose leaves
    out hangs relaxed beside the body instead of in the rig's A-pose, and the
    wrist, fingers and head trail the move by a few frames and settle."""
    import json
    import math
    rig = _ava_rig()
    if rig is None or 'ava_skeleton' not in rig:
        raise ValueError('ava_move: there is no fitted character here. ava_rig_character() first')
    K = _avp_body(rig)
    if not keys or len(keys) < 2:
        raise ValueError('ava_move: give at least two poses, as (seconds, pose)')
    for t, p in keys:
        _avp_check(p, f'ava_move("{name}")')
    times = [float(t) for t, _ in keys]
    if times[0] < 0 or any(b <= a for a, b in zip(times, times[1:])):
        raise ValueError('ava_move: the times must start at 0 or later and go up')
    old = bpy.data.actions.get(name)
    if old is not None and not replace and _ava_curves(old):
        if not old.get('ava_print') or old['ava_print'] != _ava_clip_now(old):
            raise ValueError(f'ava_move: "{name}" is not as Ava left it: they tuned it by hand. Change only what they asked about, make it under another name, or replace=True if they said to write over it')
    sc = bpy.context.scene
    if not any(_ava_curves(a) for a in bpy.data.actions if a != old) and sc.render.fps == 24 and sc.render.fps_base == 1:
        sc.render.fps = 30
    fps = sc.render.fps / sc.render.fps_base
    if loop is None:
        # A loop word in the name, unless the name says it is done once: a Spin
        # Kick is a kick, not a turntable (18 Dec 2026).
        import re
        once = ('kick', 'punch', 'strike', 'attack', 'jump', 'hit', 'throw', 'slash', 'chop', 'dodge', 'land', 'stab', 'block', 'grab', 'cast')
        loop = _ava_is_loop({'name': name, 'action': None}) and not any(w.startswith(o) for w in re.findall(r'[a-z]+', name.lower()) for o in once)
    # The whole body's turn (his call, 18 Dec 2026): a spinning kick could not be
    # made. The hips' twist turned the hips alone, every foot and hand stayed
    # placed in the way it first faced, and a turn stored as a rotation goes the
    # short way round, so a spin could not be keyed at all. It is the character
    # itself turning, in degrees on its own up axis: any amount, and the parts
    # ride on it. Left out, a pose keeps the turn before it.
    turns, t_was = [], 0.0
    for _, p in keys:
        t_was = float(p.get('body', {}).get('turn', t_was)); turns.append(t_was)
    spins = any(abs(t) > 1e-6 for t in turns)
    same = lambda p: json.dumps({k: v for k, v in p.items() if k != 'body'}, sort_keys=True)   # a spin goes round and on
    if loop and same(keys[0][1]) != same(keys[-1][1]):
        raise ValueError(f'ava_move: "{name}" loops, so its last pose must be its first')
    kept = {p.name: p.matrix_basis.copy() for p in rig.pose.bones}
    ad = rig.animation_data_create()
    was = (ad.action, ad.action_slot) if ad.action and ad.action != old else None
    base = rig.location.copy()
    if spins and rig.rotation_mode not in ('XYZ', 'XZY', 'YXZ', 'YZX', 'ZXY', 'ZYX'):
        rig.rotation_mode = 'XYZ'          # turns in degrees past half a circle need angles, not a rotation
    facing = rig.rotation_euler.copy()
    if old is not None:
        for s in list(old.slots):
            old.slots.remove(s)
    act = old or bpy.data.actions.new(name)
    act.use_fake_user = True; act.use_cyclic = bool(loop)
    ad.action = act
    slot = act.slots.new(id_type='OBJECT', name=rig.name); ad.action_slot = slot
    frames = []
    for t in times:
        f = 1 + round(t * fps)
        frames.append(max(f, frames[-1] + 1) if frames else f)
    last = {}; drops = []
    try:
        for f, (_, pose) in zip(frames, keys):
            pose = json.loads(json.dumps(pose))
            if life:
                for s in 'lr':
                    pose.setdefault('hand_' + s, {'out': _avp_hang(K, s), 'elbow': max(K[s]['elbow0'], 15.0)})
            drops.append(_avp_reach(rig, K, pose))
            _avp_key(rig, K, f, last)
        if travel:
            for f in (frames[0], frames[-1]):
                rig.location = base + __import__('mathutils').Vector((0, -float(travel) * (f - frames[0]) / max(1, frames[-1] - frames[0]), 0))
                rig.keyframe_insert('location', index=1, frame=f, group='Travel')
            rig.location = base
        if spins:
            for f, t in zip(frames, turns):
                rig.rotation_euler = facing.copy(); rig.rotation_euler[2] = facing[2] + math.radians(t)
                rig.keyframe_insert('rotation_euler', index=2, frame=f, group='Turn')
            rig.rotation_euler = facing
    finally:
        for p in rig.pose.bones:
            p.matrix_basis = kept.get(p.name, p.matrix_basis)
    from bpy_extras import anim_utils
    bag = anim_utils.action_get_channelbag_for_slot(act, slot)
    flat = {}
    for part, a, b in (even or []):
        n = {'hips': 'CTRL_hips', 'head': 'CTRL_head'}.get(part, 'CTRL_' + part)
        fa, fb = 1 + round(float(a) * fps), 1 + round(float(b) * fps)
        flat.setdefault(n, []).append((fa, fb))
    for c in bag.fcurves:
        n = c.group.name if c.group else ''
        for k in c.keyframe_points:
            k.handle_left_type = k.handle_right_type = 'AUTO_CLAMPED'
            k.interpolation = 'LINEAR' if n == 'Travel' or (n == 'Turn' and loop) or any(fa - 0.5 <= k.co.x < fb - 0.5 for fa, fb in flat.get(n, ())) else 'BEZIER'
        if flat.get(n):
            _avp_meet(c, loop)
        if loop:
            m = c.modifiers.new('CYCLES')
            if n in ('Travel', 'Turn'):        # round again from where it got to
                m.mode_before = m.mode_after = 'REPEAT_OFFSET'
        c.update()
    if life:
        _avp_drag(bag, K, fps)
    act.use_frame_range = True
    act.frame_start, act.frame_end = frames[0], frames[-1]
    act['ava_move'] = json.dumps({'keys': keys, 'loop': bool(loop), 'even': even or [], 'travel': float(travel), 'about': about or {}})
    if was:
        ad.action, ad.action_slot = was
    else:
        sc.frame_set(frames[0])
    act['ava_print'] = _ava_clip_now(act)
    long = (frames[-1] - frames[0]) / fps
    said = [f'"{name}", {long:.2f} s at {fps:g} frames a second, {len(keys)} poses' + (', loops' if loop else '') +
            (f', moves {float(travel):.2f} m forward (root motion)' if travel else ', on the spot') +
            (f', the body turns {max(turns) - min(turns):g} degrees in all' if spins else '')]
    if life:
        said.append('a hand left out hangs relaxed; the wrists, fingers and head trail the move by a few frames and settle')
    if max(drops) > 0.01:
        said.append(f'the hips came down up to {max(drops) * 100:.1f} cm so no leg goes straight (a straight leg snaps)')
    for s, w in (('l', 'left'), ('r', 'right')):
        if s in K.get('over', {}):
            said.append(f'the {w} palm is turned about {K["over"][s]:.0f} degrees further than an arm can, even with the shoulder helping: turn it less (palm), or bring the elbow or hand round')
        elif K.get('swung', {}).get(s, 0.0) > 3:
            said.append(f'the {w} arm is turned further than it goes with the elbow where it was, so the elbow swings round up to {K["swung"][s]:.0f} degrees')
    print('AVA_MOVE: ' + '; '.join(said))
    return act

# ── The Library's cards ─────────────────────────────────────────────────────

def _avp_card_file(name):
    import re
    return (re.sub(r'[^A-Za-z0-9]+', '-', name).strip('-') or 'clip') + '.png'

def _avp_cards(studio, clips, shown, asset_dir, prints, out):
    """A clip on a game skeleton stands on its own: it plays on any character on
    that skeleton, so the Library gives it a card of its own. For each, a still
    from the clip at its most telling moment (the furthest it moves from where it
    starts: the strike of a swing, the stride of a walk), made again only when
    the clip changes, and what the card says, in anims/cards.json. A clip that is
    gone loses its card. (A moving picture was tried first, 17 Dec: his call is a
    still, which every surface shows.)"""
    import json
    folder = os.path.join(asset_dir, 'anims'); path = os.path.join(folder, 'cards.json')
    try:
        with open(path, encoding='utf-8') as f:
            old = {c['name']: c for c in json.load(f).get('cards', [])}
    except Exception:
        old = {}
    rig = _ava_rig()
    mine = [c for c in clips if rig is not None and 'ava_skeleton' in rig and any(w['thing'] == rig for w in c['who'])]
    if not mine and not old:
        return
    kind = _avc_info(rig).get('kind') if mine else None
    sc = bpy.context.scene; fps = sc.render.fps / sc.render.fps_base
    engines = os.path.join(asset_dir, 'unreal')
    made = sorted(os.listdir(engines)) if os.path.isdir(engines) else []
    stage = None; cards = []
    for c in mine:
        n = c['name']; file = _avp_card_file(n); loop = bool(_ava_is_loop(c))
        # 'look' 2 = the see-through still; a card made in an older look is made again.
        if not (old.get(n, {}).get('print') == prints.get(n) and old.get(n, {}).get('look') == 2 and os.path.exists(os.path.join(folder, file))):
            try:
                import numpy as np
                stage = stage or _AvmStage()
                # On a card it stands where it started: a clip that travels would
                # be framed for the whole journey, and faces the front however it
                # turns. The clip keeps its travel and its turn.
                held = [k for k in _ava_curves(c['action']) if k.data_path in ('location', 'rotation_euler') and not k.mute]
                for k in held:
                    k.mute = True
                try:
                    stage.play(c); seen = []
                    for f in _avm_moments(c):
                        stage.at(f); pts = _avl_points(shown)
                        seen.append((f, pts, np.array([tuple(p) for p in pts])))
                    first = seen[0][2]
                    best = max(seen, key=lambda m: float(np.linalg.norm(m[2] - first, axis=1).mean()) if m[2].shape == first.shape else 0.0)
                    stage.at(best[0])
                    pic = studio.shot(best[1], _AVA_ANGLES['three-quarter'], 360, 360, 1.0)
                    os.makedirs(folder, exist_ok=True)
                    _avl_save(pic, os.path.join(folder, file), see_through=True)      # see-through: it sits on the card itself (his call, 17 Dec)
                finally:
                    for k in held:
                        k.mute = False
            except Exception as e:
                out['warnings'].append(f'No picture for the Library card of "{n}": {e}.')
                file = None
        try:
            trip = float(json.loads(c['action'].get('ava_move') or c['action'].get('ava_from') or '{}').get('travel') or 0.0)
        except Exception:
            trip = 0.0
        try:
            came = json.loads(c['action'].get('ava_from') or '{}').get('file')
        except Exception:
            came = None
        fbx = next((f'unreal/{f}' for f in made if f.startswith('A_') and f.endswith('_' + _ava_title(n) + '.fbx')), None)
        cards.append({'name': n, 'seconds': round((c['end'] - c['start']) / fps, 2), 'loop': loop,
                      'skeleton': _AVC_KINDS.get(kind, kind), 'travel_m': round(trip, 2),
                      'preview': f'anims/{file}' if file else None, 'fbx': fbx, 'print': prints.get(n), 'look': 2, 'from': came})
    keep = {os.path.basename(k['preview']) for k in cards if k['preview']}
    if os.path.isdir(folder):
        for f in os.listdir(folder):
            if f.endswith(('.png', '.mp4', '.webm')) and f not in keep:     # .webm/.mp4: cards made before 17 Dec
                os.remove(os.path.join(folder, f))
    os.makedirs(folder, exist_ok=True)
    with open(path, 'w', encoding='utf-8') as f:
        json.dump({'cards': cards}, f, indent=1)

# ── The starters, from measured numbers, scaled to this body ────────────────

def _avp_fps():
    """Frames a second for movement: a scene's first clip moves it from
    Blender's 24 to 30, what game engines run at."""
    sc = bpy.context.scene
    if not any(_ava_curves(a) for a in bpy.data.actions) and sc.render.fps == 24 and sc.render.fps_base == 1:
        sc.render.fps = 30
    return sc.render.fps / sc.render.fps_base

def _avp_mix(K, a, b, x):
    """A pose part way (x, 0 to 1) from pose a to pose b; a part one of them
    leaves out is at rest there (an elbow at rest is bent as the body's is)."""
    out = {}
    for part in set(a) | set(b):
        pa, pb = a.get(part, {}), b.get(part, {})
        rest = lambda w: K[part[-1]]['elbow0'] if w == 'elbow' else 0.0
        out[part] = {w: (1 - x) * float(pa.get(w, rest(w))) + x * float(pb.get(w, rest(w))) for w in set(pa) | set(pb)}
    return out

def _avp_cycle(K, kind, speed, steps, bounce, sway, twist, dip, lean, swing, elbow, lift, stance, heel, toe, arms):
    """One full cycle (two steps) of walking or running, as poses at the moments
    animators key: per step contact, down, passing, up, and where each foot
    lands and leaves the ground, each on a whole frame (a key between frames
    would be rounded, and a planted foot would change speed). Returns (keys,
    even, seconds, stride)."""
    import math
    H = K['H']; fps = _avp_fps()
    N = max(4, 2 * round(60.0 / steps * fps))   # frames in two steps, an even number
    T = N / fps
    S = speed * T                           # a stride: how far the body goes in a cycle
    A = stance * S / 2                      # half of how far a planted foot goes under the body
    # People land closer in than they push off: the foot comes down about 40%
    # of its way in front of the hips (35% running) and leaves well behind,
    # heel high. That is what lets the hips ride high over a near-straight leg.
    ahead = 0.35 if kind == 'run' else 0.4
    shift = (1 - 2 * ahead) * A
    def foot(psi):
        """forward, up, heel, toe for a foot at its own point in the cycle."""
        if psi < stance:
            u = psi / stance
            f = A - 2 * A * u
            h = heel * max(0.0, (u - 0.7) / 0.3)
            t = toe * max(0.0, 1 - u / 0.15)
            return f - shift, 0.0, h, t
        u = (psi - stance) / (1 - stance)
        # It leaves and lands moving with the ground (a curve from behind to
        # ahead whose ends keep the planted foot's speed), so it never skids.
        m = -2 * A * (1 - stance) / stance
        f = (2 * u ** 3 - 3 * u * u + 1) * -A + (u ** 3 - 2 * u * u + u) * m + (-2 * u ** 3 + 3 * u * u) * A + (u ** 3 - u * u) * m
        up = lift * math.sin(math.pi * min(1.0, u * 1.1))
        h = heel * max(0.0, 1 - u / 0.35)
        t = toe * max(0.0, (u - 0.75) / 0.25)
        return f - shift, max(0.0, up), h, t
    moments = set()
    for off in (0.0, 0.5):
        for x in (0.0, 0.125, 0.25, 0.375):                     # contact, down, passing, up
            moments.add(round((off + x) % 1.0, 4))
        moments.add(round((off + stance) % 1.0, 4))              # this foot leaves the ground
        moments.add(round((off + stance + 0.05) % 1.0, 4))       # and just after, as its toes come up
        moments.add(round((off + stance + (1 - stance) / 2) % 1.0, 4))   # highest in the air
    moments = sorted({round(m * N) / N for m in moments} - {1.0}) + [1.0]
    hang = {s: _avp_hang(K, s) for s in 'lr'}
    # How high the hips ride: no higher than lets the front leg reach its foot
    # at contact with the knee a little bent (people's hips never get back to
    # standing height while they walk), and the bounce on top of that.
    low = 0.15 if kind == 'run' else 0.2                   # the lowest moment, in a step
    osc = lambda step: -bounce / 2 * math.cos(2 * math.pi * (step - low))
    def make(p, up):
        q = p % 1.0
        pose = {'hips': {'up': up, 'left': sway * math.cos(2 * math.pi * (q - stance / 2)),
                         'twist': -twist * math.cos(2 * math.pi * q), 'side': -dip * math.cos(2 * math.pi * (q - stance / 2))},
                'chest': {'lean': lean, 'twist': 1.6 * twist * math.cos(2 * math.pi * q), 'side': dip * math.cos(2 * math.pi * (q - stance / 2))},
                'head': {'nod': -lean * 0.6, 'turn': -0.6 * twist * math.cos(2 * math.pi * q)}}
        for s, off in (('l', 0.0), ('r', 0.5)):
            f, u, h, t = foot((q - off) % 1.0)
            pose['foot_' + s] = {'forward': f, 'up': u, **({'heel': h} if h > 0.05 else {'toe': t} if t > 0.05 else {})}
            a = math.cos(2 * math.pi * (q - 0.04))
            sw = (-swing if s == 'l' else swing) * a
            pose['hand_' + s] = {'swing': sw, 'out': hang[s] + arms, 'elbow': elbow + max(0.0, sw) * 0.5}
        return pose
    # Measured on this character: the hips at contact as high as the legs reach.
    rig = K['rig']; kept = {b.name: b.matrix_basis.copy() for b in rig.pose.bones}
    try:
        need = _avp_need(rig, K, make(0.0, 0.0))
    finally:
        for b in rig.pose.bones:
            b.matrix_basis = kept[b.name]
        bpy.context.view_layer.update()
    base = min(-(0.03 if kind == 'run' else 0.01) * H, -need - osc(0.0))
    keys = [(round(p * T, 4), make(p, base + osc((2 * p) % 1.0))) for p in moments]
    even = []
    for s, off in (('l', 0.0), ('r', 0.5)):
        a = off; b = off + stance
        if b <= 1.0:
            even.append(('foot_' + s, a * T, b * T))
        else:
            even.append(('foot_' + s, a * T, T)); even.append(('foot_' + s, 0.0, (b - 1.0) * T))
    return keys, even, T, S

def ava_walk(name='Walk', speed=None, steps=110, bounce=None, sway=None, twist=5.0, dip=3.0, lean=3.0,
             swing=12.0, elbow=15.0, lift=None, travel=False, replace=False):
    """A walking loop on this character, two steps, built from key poses.
    speed in m/s (1.3 for a 1.75 m person, scaled to this one), steps a minute
    (people walk ~117), bounce: how far the hips go up and down (m), sway: side
    to side (m), twist and dip: the pelvis turning and dipping (degrees), lean:
    forward (degrees), swing: the arms (degrees each way), elbow: how bent the
    arms hang, lift: how high a foot clears the ground at its highest (m).
    travel=True: it moves forward (root motion); otherwise on the spot."""
    rig = _ava_rig(); K = _avp_body(rig); k = K['H'] / 1.75
    speed = 1.3 * k if speed is None else float(speed)
    bounce = 0.04 * k if bounce is None else float(bounce)
    sway = 0.02 * k if sway is None else float(sway)
    lift = 0.07 * K['H'] if lift is None else float(lift)
    keys, even, T, S = _avp_cycle(K, 'walk', speed, float(steps), bounce, sway, twist, dip, lean, swing, elbow, lift, 0.6, 50.0, 15.0, 0.0)
    about = dict(kind='walk', speed=speed, steps=steps, bounce=bounce, sway=sway, twist=twist, dip=dip, lean=lean, swing=swing, elbow=elbow, lift=lift)
    act = ava_move(name, keys, loop=True, even=even, travel=S if travel else 0.0, replace=replace, about=about, life=False)
    steps = 120.0 / T
    print(f'AVA_WALK: a step every {T / 2:.2f} s ({steps:.0f} a minute; people ~117, Epic\'s walk 133), {speed:.2f} m/s, a stride of {S:.2f} m; '
          f'hips {bounce * 100:.1f} cm up and down (people ~5 cm), {sway * 100:.1f} cm side to side; arms {swing:g} degrees each way. '
          'Planted feet move at one speed, so they do not slide. The movement comes back with this step: look at the contact and passing poses first')
    return act

def ava_run(name='Run', speed=None, steps=165, bounce=None, lean=9.0, swing=30.0, elbow=85.0, lift=None, travel=False, replace=False):
    """A running loop, two steps, from key poses: speed m/s (3.2 for a 1.75 m
    person, scaled), steps a minute (~165), bounce (m), lean (degrees forward),
    swing and elbow for the arms, lift: how high a foot comes up behind (m)."""
    rig = _ava_rig(); K = _avp_body(rig); k = K['H'] / 1.75
    speed = 3.2 * k if speed is None else float(speed)
    bounce = 0.07 * k if bounce is None else float(bounce)
    lift = 0.16 * K['H'] if lift is None else float(lift)
    keys, even, T, S = _avp_cycle(K, 'run', speed, float(steps), bounce, 0.01 * k, 6.0, 3.0, lean, swing, elbow, lift, 0.35, 50.0, 10.0, 10.0)
    about = dict(kind='run', speed=speed, steps=steps, bounce=bounce, lean=lean, swing=swing, elbow=elbow, lift=lift)
    act = ava_move(name, keys, loop=True, even=even, travel=S if travel else 0.0, replace=replace, about=about, life=False)
    steps = 120.0 / T
    print(f'AVA_RUN: a step every {T / 2:.2f} s ({steps:.0f} a minute; runners ~165, Epic\'s run ~190), {speed:.2f} m/s, a stride of {S:.2f} m, '
          f'both feet off the ground {1 - 2 * 0.35:.0%} of the time; hips {bounce * 100:.1f} cm up and down; leaning {lean:g} degrees. The movement comes back with this step')
    return act

def ava_idle(name='Idle', seconds=4.0, breath=None, shift=None, replace=False):
    """Standing, breathing, the weight moving a little from foot to foot: a loop.
    seconds: one breath and back (people breathe every 3-5 s), breath: how much
    the chest rises (degrees), shift: the hips side to side (m)."""
    rig = _ava_rig(); K = _avp_body(rig); H = K['H']
    breath = 1.2 if breath is None else float(breath)
    shift = 0.008 * H if shift is None else float(shift)
    hang = {s: _avp_hang(K, s) for s in 'lr'}
    def pose(t):
        import math
        b = math.sin(2 * math.pi * t)                      # breath in and out
        w = math.sin(2 * math.pi * t + 0.6)               # the weight, a little behind
        return {'hips': {'left': shift * w, 'up': -0.004 * H, 'side': -0.6 * w},
                'chest': {'lean': -breath * b, 'side': 0.6 * w},
                'head': {'nod': 0.5 * breath * b, 'tilt': -0.4 * w},
                'hand_l': {'out': hang['l'], 'elbow': 12 + 2 * b, 'swing': 1.5 * b},
                'hand_r': {'out': hang['r'], 'elbow': 12 + 2 * b, 'swing': 1.5 * b}}
    s = float(seconds)
    keys = [(s * x, pose(x)) for x in (0.0, 0.25, 0.5, 0.75)] + [(s, pose(0.0))]
    act = ava_move(name, keys, loop=True, replace=replace, about=dict(kind='idle', seconds=s, breath=breath, shift=shift), life=False)
    print(f'AVA_IDLE: one breath every {s:g} s (people 3-5 s), the chest {breath:g} degrees, the weight {shift * 100:.1f} cm side to side. The movement comes back with this step')
    return act

def ava_jump(name='Jump', height=None, crouch=None, weight=1.0, replace=False):
    """A jump on the spot, from key poses: anticipation (crouch, arms back),
    push off (arms up, onto the toes), in the air (feet tucked; keys gather at
    the top), landing (it gives), recovery. height: how high the hips go (m),
    crouch: how low before it (m), weight: 1 normal, more is heavier and slower."""
    rig = _ava_rig(); K = _avp_body(rig); H = K['H']
    height = 0.18 * H if height is None else float(height)
    crouch = 0.12 * H if crouch is None else float(crouch)
    w = max(0.5, float(weight))
    hang = {s: _avp_hang(K, s) for s in 'lr'}
    def arms(swing, elbow, out=0.0):
        return {'hand_' + s: {'swing': swing, 'elbow': elbow, 'out': hang[s] + out} for s in 'lr'}
    import math
    g = 9.81; air = 2 * math.sqrt(2 * height / g)
    t = [0.0, 0.32 * w, 0.42 * w]
    up = t[2] + air / 2; down = t[2] + air
    t += [up - air / 4, up, up + air / 4, down, down + 0.12 * w, down + 0.55 * w]
    fps = _avp_fps(); t = [round(x * fps) / fps for x in t]       # on whole frames, as it plays
    tuck = 0.06 * H
    keys = [
        (t[0], {**arms(0, 15)}),
        (t[1], {'hips': {'up': -crouch, 'forward': 0.02 * H}, 'chest': {'lean': 22}, 'head': {'nod': -12}, **arms(-45, 25)}),
        (t[2], {'hips': {'up': 0.02 * H}, 'chest': {'lean': -4}, 'foot_l': {'heel': 40}, 'foot_r': {'heel': 40}, **arms(70, 20, 10)}),
        (t[3], {'hips': {'up': height * 0.75}, 'foot_l': {'up': height * 0.75 + tuck * 0.5, 'heel': 25}, 'foot_r': {'up': height * 0.75 + tuck * 0.5, 'heel': 25}, **arms(55, 30, 15)}),
        (t[4], {'hips': {'up': height}, 'foot_l': {'up': height + tuck, 'heel': 15}, 'foot_r': {'up': height + tuck, 'heel': 15}, **arms(40, 35, 20)}),
        (t[5], {'hips': {'up': height * 0.75}, 'foot_l': {'up': height * 0.75 + tuck * 0.4, 'heel': 10}, 'foot_r': {'up': height * 0.75 + tuck * 0.4, 'heel': 10}, **arms(25, 30, 25)}),
        (t[6], {'hips': {'up': 0.0}, 'foot_l': {'heel': 20}, 'foot_r': {'heel': 20}, **arms(15, 25, 20)}),
        (t[7], {'hips': {'up': -0.09 * H * w, 'forward': 0.015 * H}, 'chest': {'lean': 16}, 'head': {'nod': -8}, **arms(25, 35, 10)}),
        (t[8], {**arms(0, 15)}),
    ]
    act = ava_move(name, keys, loop=False, replace=replace, about=dict(kind='jump', height=height, crouch=crouch, weight=w), life=False)
    print(f'AVA_JUMP: {t[-1]:.2f} s: crouch {crouch * 100:.0f} cm by {t[1]:.2f} s, off the ground at {t[2]:.2f} s, the hips {height * 100:.0f} cm up at {t[4]:.2f} s '
          f'(in the air {air:.2f} s, as falling would take), landing at {t[6]:.2f} s and giving {0.09 * H * w * 100:.0f} cm. The movement comes back with this step')
    return act

def ava_fall(name='Fall', seconds=0.8, replace=False):
    """Falling through the air, as a loop: legs bent and a little apart, arms up
    and out, moving a little (what a game plays between a jump and landing)."""
    rig = _ava_rig(); K = _avp_body(rig); H = K['H']
    hang = {s: _avp_hang(K, s) for s in 'lr'}
    def pose(x):
        import math
        a = math.sin(2 * math.pi * x)
        return {'hips': {'up': 0.02 * H}, 'chest': {'lean': -6 + 2 * a}, 'head': {'nod': -4},
                'foot_l': {'up': 0.08 * H + 0.015 * H * a, 'forward': 0.03 * H * a, 'out': 0.02 * H, 'heel': 20},
                'foot_r': {'up': 0.08 * H - 0.015 * H * a, 'forward': -0.03 * H * a, 'out': 0.02 * H, 'heel': 20},
                'hand_l': {'out': hang['l'] + 55 + 8 * a, 'swing': 10, 'elbow': 35},
                'hand_r': {'out': hang['r'] + 55 - 8 * a, 'swing': 10, 'elbow': 35}}
    s = float(seconds)
    keys = [(s * x, pose(x)) for x in (0.0, 0.25, 0.5, 0.75)] + [(s, pose(0.0))]
    act = ava_move(name, keys, loop=True, replace=replace, about=dict(kind='fall', seconds=s), life=False)
    print(f'AVA_FALL: falling through the air, a {s:g} s loop: legs bent and apart, arms up and out. The movement comes back with this step')
    return act

def ava_swing(name='Swing', hand='right', weight=1.0, replace=False):
    """A swing with one hand (a sword, an axe, a punch thrown wide), from key
    poses: wind-up, strike, follow-through, recovery. weight: 1 normal; more is
    heavier (a longer wind-up and recovery, a bigger follow-through); less is
    quicker. Short wind-up and strike, long recovery, as fighters move."""
    rig = _ava_rig(); K = _avp_body(rig); H = K['H']
    w = max(0.5, float(weight))
    s = 'r' if str(hand).lower().startswith('r') else 'l'; o = 'l' if s == 'r' else 'r'
    m = 1 if s == 'r' else -1               # the twist that turns toward the swinging side
    hang = {x: _avp_hang(K, x) for x in 'lr'}
    # The front foot steps (lifted, never dragged) into the stance and back out
    # of it; the back foot stays where it stands.
    stance = {'foot_' + o: {'forward': 0.1 * H}}
    lifted = {'foot_' + o: {'forward': 0.05 * H, 'up': 0.04 * H, 'toe': 10}}
    t = [0.0, 0.10 * w, 0.30 * w, 0.30 * w + 0.12 * (0.8 + 0.2 * w), 0.0, 0.0]
    t[4] = t[3] + 0.14 * w; t[5] = t[4] + 0.55 * w
    fps = _avp_fps(); t = [round(x * fps) / fps for x in t]       # on whole frames, as it plays
    keys = [
        (t[0], {'hand_l': {'out': hang['l'], 'elbow': 15}, 'hand_r': {'out': hang['r'], 'elbow': 15}}),
        (t[1], {**lifted, 'hips': {'up': -0.025 * H}, 'hand_' + s: {'out': hang[s] + 20, 'elbow': 40}, 'hand_' + o: {'out': hang[o] + 10, 'swing': 20, 'elbow': 50}}),
        (t[2], {**stance, 'hips': {'up': -0.035 * H, 'forward': -0.02 * H, 'twist': -12 * m}, 'chest': {'twist': -38 * m, 'lean': -4},
                'head': {'turn': 25 * m}, 'hand_' + s: {'swing': -25, 'out': hang[s] + 110, 'elbow': 95}, 'hand_' + o: {'swing': 35, 'out': hang[o] + 15, 'elbow': 60}}),
        (t[3], {**stance, 'hips': {'up': -0.05 * H, 'forward': 0.035 * H, 'twist': 14 * m}, 'chest': {'twist': 40 * m, 'lean': 16},
                'head': {'turn': -20 * m, 'nod': 6}, 'hand_' + s: {'swing': 80, 'out': hang[s] + 25, 'elbow': 10}, 'hand_' + o: {'swing': -10, 'out': hang[o] + 10, 'elbow': 70}}),
        (t[4], {**stance, 'hips': {'up': -0.05 * H, 'forward': 0.03 * H, 'twist': 18 * m}, 'chest': {'twist': (50 + 10 * (w - 1)) * m, 'lean': 20},
                'head': {'turn': -22 * m, 'nod': 8}, 'hand_' + s: {'swing': 45, 'out': hang[s] - 25, 'elbow': 30}, 'hand_' + o: {'swing': -15, 'out': hang[o] + 10, 'elbow': 70}}),
        (t[5], {'hand_l': {'out': hang['l'], 'elbow': 15}, 'hand_r': {'out': hang['r'], 'elbow': 15}}),
    ]
    back = round((t[4] + 0.5 * (t[5] - t[4])) * fps) / fps          # stepping back, half way home
    keys.insert(5, (back, {**_avp_mix(K, keys[4][1], keys[5][1], 0.5), **lifted}))
    act = ava_move(name, keys, loop=False, replace=replace, about=dict(kind='swing', hand=s, weight=w), life=False)
    print(f'AVA_SWING: {t[-1]:.2f} s with the {"right" if s == "r" else "left"} hand: wind-up to {t[2]:.2f} s, the strike lands at {t[3]:.2f} s, '
          f'follow-through to {t[4]:.2f} s, back to rest by {t[5]:.2f} s (weight {w:g}). The movement comes back with this step')
    return act

def ava_hit(name='Hit', side='front', strength=1.0, replace=False):
    """Taking a hit, from key poses: the snap at impact (the body thrown away
    from it, the head behind), a small overshoot, recovery. side: where the hit
    comes from (front, back, left, right). strength: 1 normal, more is harder."""
    rig = _ava_rig(); K = _avp_body(rig); H = K['H']
    k = max(0.3, float(strength))
    hang = {x: _avp_hang(K, x) for x in 'lr'}
    d = str(side).lower()
    lean, sideways = {'front': (-1, 0), 'back': (1, 0), 'left': (0, -1), 'right': (0, 1)}.get(d, (-1, 0))
    rest = {'hand_l': {'out': hang['l'], 'elbow': 15}, 'hand_r': {'out': hang['r'], 'elbow': 15}}
    keys = [
        (0.0, rest),
        (0.07, {'hips': {'forward': 0.03 * H * lean * k, 'left': -0.03 * H * sideways * k, 'up': -0.015 * H * k},
                'chest': {'lean': 18 * lean * k, 'side': 14 * sideways * k}, 'head': {'nod': 22 * lean * k, 'tilt': 18 * sideways * k},
                'hand_l': {'out': hang['l'] + 25 * k, 'swing': -15 * lean * k, 'elbow': 40}, 'hand_r': {'out': hang['r'] + 25 * k, 'swing': -15 * lean * k, 'elbow': 40}}),
        (0.28, {'hips': {'forward': -0.008 * H * lean * k}, 'chest': {'lean': -5 * lean * k, 'side': -4 * sideways * k}, 'head': {'nod': -6 * lean * k},
                'hand_l': {'out': hang['l'] + 8, 'elbow': 25}, 'hand_r': {'out': hang['r'] + 8, 'elbow': 25}}),
        (0.75, rest),
    ]
    act = ava_move(name, keys, loop=False, replace=replace, about=dict(kind='hit', side=d, strength=k), life=False)
    print(f'AVA_HIT: hit from the {d}: thrown back at 0.07 s, a small overshoot at 0.28 s, standing again at 0.75 s (strength {k:g}). The movement comes back with this step')
    return act
`;

/** What both tools tell her about character movement; the room's guidance has the rest. */
export const MOVES_SHORT =
  'CHARACTER MOVEMENT (a character fitted with ava_rig_character and skinned): the starters build a clip from key poses, from measured numbers scaled to this body, and print what they made: ' +
  'ava_walk(), ava_run(), ava_idle(), ava_jump(), ava_fall() (in the air, a loop), ava_swing(hand="right", weight=1), ava_hit(side="front"). Each takes its own words to tune it: ' +
  'ava_walk(speed=1.1, steps=100, bounce=0.03, swing=15, lean=2, lift=0.1), ava_swing(weight=1.6) for heavier (longer wind-up and recovery), ava_jump(height=0.4); travel=True on walk and run moves the character forward (root motion in Unreal); otherwise on the spot. ' +
  'Your own clip, pose to pose: ava_move("Wave", [(0, {}), (0.4, {"hand_r": {"swing": 20, "out": 80, "elbow": 70}}), (1.2, {})]); parts: hips (up, forward, left m; lean, side, twist deg), chest (lean, side, twist), head (nod, tilt, turn), ' +
  'hand_l/hand_r (swing forward, out, elbow bent; forward, up m; the hand itself: bend (wrist toward the palm, deg), tilt (toward the thumb, deg), palm (degrees the forearm turns the palm to the front: 80-90 faces it square on; about 90 is all a forearm has, after that the elbow swings to help, and it says when it is too far), curl (a share: 1 fist, -1 open flat), spread (fingers fanned, deg)), foot_l/foot_r (forward, up, out m; heel lifted, toe up, turn deg), body (turn: the WHOLE character, degrees toward their left, any amount: 360 a full spin; the other parts ride on it, so a foot out to the side is out to the turned body\'s side; left out, a pose keeps the last turn; reaches Unreal as root motion). The hips\' twist turns the hips alone: a spin, a spinning kick or a turn to face another way is the body\'s turn. A part a pose leaves out is at rest, except a hand, which hangs relaxed (a game move starts and ends from standing, not the rig\'s A-pose; "hand_l": {} gives the A-pose if it is really wanted); the wrists, fingers and head trail the move by a few frames and settle on their own (overlap), so key the big move and let them follow. A gesture lives in the forearm and hand: a wave is the palm to the front, the forearm up, rocking side to side from the elbow with the wrist loose, the body answering it. ' +
  'Making one again writes over it, but a clip they tuned by hand is not written over (replace=True only when they say). Every clip is its own A_<Name>_<Clip>.fbx for Unreal. ' +
  'A clip MADE ELSEWHERE (Kimodo or any animation exported from their Unreal, motion capture, another program), once in their clips folder (design_get_skeleton clip=): ava_bring_clip("<file name>", name="Wave") puts it on this character, driving the same controls, thinned to the fewest keys that stay within ~1% of their height of it (keep= in metres to change that), root motion kept; same skeleton: every bone by name; another: matched by role, and it names the bones with no partner. Then it is tuned like any clip.';
