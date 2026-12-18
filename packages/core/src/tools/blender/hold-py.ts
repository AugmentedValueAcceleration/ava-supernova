/**
 * A prop held in the hand (brief plan, Phase 3c, his call, 18 Dec 2026).
 *
 * Found while he tested a Staff Idle on Quinn: ava_hands curls fingers by an
 * amount, blind to what is in the hand, so a grip on a staff was a guess and one
 * hand's fingers kept coming out wrong; and nothing tied the staff to the hand.
 *
 * ava_hold puts a long prop (a staff, a sword, a torch, a handle) across the
 * palm at the hand's knuckles, closes each finger joint by joint until it
 * touches the prop's measured surface (the way a hand closes on something),
 * fixes the prop to the hand bone so it goes where the hand goes, and measures
 * the grip and where the prop goes over the clip. The HAND leads: the prop
 * takes the hand's angle, so a staff stands upright when the hand is posed that
 * way, and the measured angle says how far off it is.
 *
 * For Unreal the prop is written as SM_<Prop>.fbx in the hand bone's own frame:
 * attached to that bone with no offset (a socket on it, or attach to the bone
 * by name), it sits in the hand as it does in Blender. The maths is the FBX
 * exporter's own (Blender 5.3 io_scene_fbx: with our settings its conversion is
 * the axis turn alone, scale 1, and bones get no correction).
 */

// prettier-ignore
export const BLENDER_HOLD_PY = String.raw`
# ── A prop held in the hand (Phase 3c) ──────────────────────────────────────

def _avh_line(ob):
    """A long prop's line in the world: its centre, which way its top is (the
    end higher up as it stands), where it starts and ends along that line, and
    each point's distance out from the line."""
    import numpy as np
    from mathutils import Vector
    M = ob.matrix_world
    P = np.array([tuple(M @ v.co) for v in ob.data.vertices], dtype=float)
    c = P.mean(0)
    _, _, vt = np.linalg.svd(P - c, full_matrices=False)
    d = vt[0] / np.linalg.norm(vt[0])
    if d[2] < 0 or (abs(d[2]) < 1e-6 and d[0] < 0):
        d = -d
    t = (P - c) @ d
    out = np.linalg.norm((P - c) - np.outer(t, d), axis=1)
    return {'c': Vector(c), 'd': Vector(d), 'lo': float(t.min()), 'hi': float(t.max()), 't': t, 'out': out}

def _avh_radius(L, at_t):
    """Its radius at a point along it: the outer surface of the rings there (a
    plain cylinder has rings at its ends only: the radius between is theirs)."""
    import numpy as np
    n = 24; edges = np.linspace(L['lo'], L['hi'], n + 1); mids, rs = [], []
    for i in range(n):
        m = (L['t'] >= edges[i]) & (L['t'] <= edges[i + 1])
        if m.any():
            mids.append((edges[i] + edges[i + 1]) / 2); rs.append(float(np.percentile(L['out'][m], 75)))
    return float(np.interp(at_t, mids, rs))

def _avh_gap(L, p):
    """How far a point is outside the prop's surface (negative: inside it)."""
    v = p - L['c']; t = v.dot(L['d'])
    tc = min(max(t, L['lo']), L['hi'])
    side = (v - L['d'] * t).length - _avh_radius(L, tc)
    over = max(L['lo'] - t, t - L['hi'], 0.0)
    return max(side, over) if over > 0 else side

_AVH_MOST = (80.0, 95.0, 70.0)          # a fist: the knuckle, middle and end joints
_AVH_THUMB = (55.0, 65.0, 50.0)
_AVH_OPEN = -80.0                       # how far the knuckle opens back before it closes
_AVH_OPEN_NEXT = -20.0                  # and the joints past it (a finger does not bend far back)

def ava_hold(clip, prop, hand='left', at=0.5, top='thumb', replace=False):
    """A long prop (staff, sword, torch, handle) gripped in one hand for a clip:
      ava_hold("Staff Idle", "Staff", hand="left", at=0.55)
    It goes across the palm at the knuckles, each finger closes until it touches
    it, and it is fixed to the hand so it moves with it (in every clip: it is
    in the hand now). at: where along it the hand is, 0 its lower end to 1 its
    top (a staff ~0.5-0.6, a sword's grip ~0.1). top: which end comes out by the
    thumb ("thumb", as a staff or a raised sword is held; "little" for a dagger
    held point down). The hand leads: the prop takes the hand's angle; pose the
    hand (ava_move's palm, bend, tilt) to stand it up. Says how the grip came
    out and where the prop goes over the clip (its angle, its lower end against
    the floor). The fingers of that hand are keyed for the whole clip."""
    import json, math
    import numpy as np
    from mathutils import Matrix, Vector, Quaternion
    from bpy_extras import anim_utils
    rig = _ava_rig()
    if rig is None or 'ava_skeleton' not in rig:
        raise ValueError('ava_hold: there is no fitted character here. ava_use_rigged() or ava_rig_character() first')
    s = {'left': 'l', 'l': 'l', 'right': 'r', 'r': 'r'}.get(str(hand).lower())
    if s is None:
        raise ValueError('ava_hold: hand is "left" or "right"')
    if top not in ('thumb', 'little'):
        raise ValueError('ava_hold: top is "thumb" (the top comes out by the thumb) or "little" (by the little finger, a dagger held point down)')
    at = float(at)
    if not 0.0 <= at <= 1.0:
        raise ValueError('ava_hold: at is a share along the prop, 0 its lower end to 1 its top')
    ob = bpy.data.objects.get(prop)
    things = [o.name for o in bpy.context.scene.objects if o.type == 'MESH' and not any(m.type == 'ARMATURE' for m in o.modifiers)]
    if ob is None:
        raise ValueError(f'ava_hold: there is no "{prop}" here. Things it could hold: ' + (', '.join(things) or 'none: make the prop, or bring it in with ava_bring_in()'))
    if ob.type != 'MESH' or len(ob.data.vertices) < 4:
        raise ValueError(f'ava_hold: "{prop}" is not a solid piece')
    if any(m.type == 'ARMATURE' for m in ob.modifiers):
        raise ValueError(f'ava_hold: "{prop}" is part of the body (skinned to the skeleton), not something held')
    act = bpy.data.actions.get(clip)
    if act is None or not _ava_curves(act):
        have = [a.name for a in bpy.data.actions if _ava_curves(a)]
        raise ValueError(f'ava_hold: there is no clip "{clip}". Clips here: ' + (', '.join(have) or 'none'))
    if not replace and (not act.get('ava_print') or act['ava_print'] != _ava_clip_now(act)):
        raise ValueError(f'ava_hold: "{clip}" is not as Ava left it: they tuned it by hand. ava_hold rewrites only that hand\'s fingers; replace=True if they said to')
    K = _avp_body(rig); k = K[s]; S = s.upper()
    chains = k.get('fingers', {})
    if not [w for w in chains if w != 'thumb']:
        raise ValueError('ava_hold: this character has no finger bones on that hand, so nothing can close on it')
    hb = K['roles'][f'hand.{S}']
    pb = rig.pose.bones; B = rig.data.bones; W = rig.matrix_world
    sc = bpy.context.scene; frame_was = sc.frame_current
    a, b = int(act.frame_range[0]), int(act.frame_range[1])
    fps = sc.render.fps / (sc.render.fps_base or 1.0)
    mine = [n for ch in chains.values() for n in ch]

    # Before anything else, measured as it is now: is it long enough to grip?
    L0 = _avh_line(ob)
    length = L0['hi'] - L0['lo']
    width = 2.0 * float(np.median(L0['out']))
    if length < 3.0 * max(width, 1e-6):
        raise ValueError(f'ava_hold: "{prop}" is {length * 100:.0f} cm long and {width * 100:.0f} cm across: it is held in a fist only when it is long (a staff, a sword, a torch, a handle). A cup or a ball is not gripped this way')

    # This hand's fingers in the clip are replaced: the old ones go first.
    slot = act.slots[0]; bag = anim_utils.action_get_channelbag_for_slot(act, slot)
    for c in list(bag.fcurves):
        if any(c.data_path.startswith(f'pose.bones["{n}"].') for n in mine):
            bag.fcurves.remove(c)
    ad = rig.animation_data_create(); was = (ad.action, ad.action_slot)
    kept = {n: (pb[n].rotation_mode, pb[n].matrix_basis.copy()) for n in mine}
    body = [m for o in _avc_body(rig) for m in o.modifiers if m.type == 'ARMATURE' and m.show_viewport]
    angles = {}; gaps = {}
    try:
        ad.action = act; ad.action_slot = slot
        sc.frame_set(a)
        for m in body:                    # the body need not deform while the fingers search
            m.show_viewport = False
        for n in mine:
            pb[n].rotation_mode = 'QUATERNION'; pb[n].matrix_basis = Matrix.Identity(4)
        # Out of any hand it was in, where it stands now.
        mw = ob.matrix_world.copy(); ob.parent = None; ob.matrix_world = mw
        bpy.context.view_layer.update()
        L0 = _avh_line(ob)

        # The hand as the clip has it at its start.
        Rw = (W @ pb[hb].matrix).to_3x3().normalized() @ (W.to_3x3().normalized() @ B[hb].matrix_local.to_3x3()).inverted()
        f, across, palm = (Rw @ k['f']).normalized(), (Rw @ k['across']).normalized(), (Rw @ k['palm']).normalized()
        knuck = [W @ pb[chains[w][0]].head for w in chains if w != 'thumb']
        kn = sum(knuck, Vector()) / len(knuck)
        Lh = max((kn - W @ pb[hb].head).length, 0.03)
        ft = 0.09 * Lh                    # a finger's half thickness
        pt = 0.15 * Lh                    # the palm's

        # Across the palm at the knuckles, its top out by the thumb (or the little finger).
        tg = L0['lo'] + at * length
        r = _avh_radius(L0, tg)
        centre = kn - f * (0.2 * Lh) + palm * (r + pt)
        want = across if top == 'thumb' else -across
        R = L0['d'].rotation_difference(want).to_matrix().to_4x4()
        grip = L0['c'] + L0['d'] * tg
        ob.matrix_world = Matrix.Translation(centre) @ R @ Matrix.Translation(-grip) @ ob.matrix_world
        bpy.context.view_layer.update()
        L = _avh_line(ob)

        # Each joint closes until that part of the finger touches it, knuckle first.
        def turn(n, axis, ang):            # axis in the bone's own frame
            pb[n].rotation_quaternion = Quaternion(axis, math.radians(ang))
            bpy.context.view_layer.update()
        # Where each finger bone really runs: from its joint to the next joint.
        # A bone's tail is not that: in Unreal's skeletons, read into Blender,
        # it points off to one side (Manny's finger tails, 18 Dec 2026).
        ends = {}
        for w, chain in chains.items():
            for i, n in enumerate(chain):
                hd = B[n].head_local
                if i + 1 < len(chain):
                    ends[n] = B[chain[i + 1]].head_local.copy()
                elif i > 0:
                    ends[n] = hd + (hd - B[chain[i - 1]].head_local) * 0.8
                else:
                    ends[n] = hd + k['f'] * 0.25 * Lh
        def seg(n):
            m = W @ pb[n].matrix @ B[n].matrix_local.inverted()
            return W @ pb[n].head, m @ ends[n]
        def near(n, xs=(0.5, 0.75, 1.0)):
            h, t = seg(n)
            return min(_avh_gap(L, h.lerp(t, x)) for x in xs) - ft
        for w, chain in chains.items():
            most = _AVH_THUMB if w == 'thumb' else _AVH_MOST
            for i, n in enumerate(chain):
                d = (ends[n] - B[n].head_local)
                if d.length < 1e-6:
                    continue
                d = d.normalized()
                if w == 'thumb':
                    # The thumb bends in a plane of its own: it closes toward the prop.
                    pb[n].rotation_quaternion = Quaternion(); bpy.context.view_layer.update()
                    h, t = seg(n); dw = (t - h).normalized()
                    v = h - L['c']; onto = L['c'] + L['d'] * min(max(v.dot(L['d']), L['lo']), L['hi'])
                    toward = onto - h; toward = toward - dw * toward.dot(dw)
                    if toward.length < 1e-6:
                        continue
                    Pw = (W @ pb[n].matrix).to_3x3().normalized()
                    axis = Pw.inverted() @ dw.cross(toward.normalized()).normalized()
                else:
                    axis = B[n].matrix_local.to_3x3().inverted() @ d.cross(k['palm']).normalized()
                axis = axis.normalized()
                top_ang = most[min(i, 2)]
                # The hand opens first (a rest pose can be curled, as Unreal's
                # mannequins are, so the fingers start inside the prop), then closes.
                lo_a, hi_a = (_AVH_OPEN if i == 0 else _AVH_OPEN_NEXT), None
                turn(n, axis, lo_a)
                if near(n) <= 0:
                    # Touching however open it is (a short finger wrapping tight):
                    # where it is least inside, never bent back past that.
                    tries = [lo_a + j * 5.0 for j in range(int((top_ang - lo_a) / 5.0) + 1)]
                    score = {}
                    for ang in tries:
                        turn(n, axis, ang); score[ang] = near(n)
                    lo_a = max(tries, key=lambda x: (round(score[x], 4), -abs(x)))
                else:
                    step = 5.0; ang = lo_a
                    while ang < top_ang:
                        ang = min(top_ang, ang + step); turn(n, axis, ang)
                        if near(n) <= 0:
                            hi_a = ang; break
                        lo_a = ang
                    if hi_a is None:
                        lo_a = top_ang
                    else:
                        for _ in range(6):
                            mid = (lo_a + hi_a) / 2; turn(n, axis, mid)
                            if near(n) <= 0:
                                hi_a = mid
                            else:
                                lo_a = mid
                turn(n, axis, lo_a)
                angles[n] = (axis.copy(), lo_a)
            gaps[w] = min(near(n, (0.3, 0.6, 1.0)) for n in chain)

        # Fixed to the hand: it goes where the hand goes, in every clip.
        mw = ob.matrix_world.copy()
        ob.parent = rig; ob.parent_type = 'BONE'; ob.parent_bone = hb
        ob.matrix_parent_inverse = Matrix.Identity(4)
        bpy.context.view_layer.update()
        ob.matrix_world = mw
        bpy.context.view_layer.update()
        ob['ava_held'] = json.dumps({'hand': s, 'bone': hb, 'clip': clip, 'at': at, 'top': top})

        # The grip, keyed for the whole clip.
        loop = bool(act.use_cyclic)
        for n, (axis, ang) in angles.items():
            q = Quaternion(axis, math.radians(ang))
            pb[n].rotation_mode = 'QUATERNION'; pb[n].location = (0, 0, 0); pb[n].rotation_quaternion = q
            for fr in sorted({a, b}):
                pb[n].keyframe_insert('rotation_quaternion', frame=fr, group=n)
        for c in bag.fcurves:
            if any(c.data_path.startswith(f'pose.bones["{n}"].') for n in mine):
                if loop and not c.modifiers:
                    c.modifiers.new('CYCLES')
                c.update()

        # Where it goes over the clip: its angle, its lower end against the floor.
        Pl = np.array([tuple(v.co) + (1.0,) for v in ob.data.vertices], dtype=float)
        ground = (W @ Vector((0, 0, K['ground']))).z
        lows = []
        step = max(1, round(fps / 10))
        for fr in list(range(a, b + 1, step)) + [b]:
            sc.frame_set(fr)
            M = np.array(ob.matrix_world)
            lows.append((float((Pl @ M.T)[:, 2].min()) - ground, (fr - a) / fps))
        sc.frame_set(a)
        upright = math.degrees(math.acos(min(1.0, abs(_avh_line(ob)['d'].z))))
    finally:
        for m in body:
            m.show_viewport = True
        ad.action, ad.action_slot = was
        for n, (mode, m) in kept.items():
            pb[n].rotation_mode = mode; pb[n].matrix_basis = m
        sc.frame_set(frame_was)
    act['ava_hold'] = json.dumps({'prop': ob.name, 'hand': s, 'at': at, 'top': top})
    act['ava_print'] = _ava_clip_now(act)

    tol = 0.004 * K['H'] / 1.8
    def said(w, g):
        if g > tol:
            return f'{w} {g * 100:.1f} cm off it'
        if g < -tol:
            return f'{w} {-g * 100:.1f} cm into it'
        return f'{w} on it'
    word = {'thumb': 'thumb', 'index': 'index', 'middle': 'middle', 'ring': 'ring', 'pinky': 'little finger', 'little': 'little finger'}
    grip = [said(word.get(w, w), g) for w, g in gaps.items()]
    bad = [w for w, g in gaps.items() if abs(g) > tol]
    low, when = min(lows)
    high = max(l for l, _ in lows)
    if low < -0.01:
        floor = f'its lower end goes {-low * 100:.0f} cm into the floor at {when:.2f} s (raise the hand, or hold it lower down: a smaller at)'
    elif high - low < 0.005:
        floor = f'its lower end stays {low * 100:.0f} cm above the floor'
    else:
        floor = f'its lower end {low * 100:.0f} to {high * 100:.0f} cm above the floor'
    side = {'l': 'left', 'r': 'right'}[s]
    print(f'AVA_HOLD: "{clip}": the {side} hand holds "{ob.name}" {at:.2f} along it, its {"top" if top == "thumb" else "lower end"} by the thumb; '
          f'it is fixed to the hand ({hb}), so it moves with it in every clip. Grip: ' + ', '.join(grip) +
          (' (CHECK THE GRIP: ' + ', '.join(word.get(w, w) for w in bad) + ' did not close on it)' if bad else '') +
          f'. It stands {upright:.0f} degrees from upright at the start; {floor}.')
    return {'grip': gaps, 'upright': upright, 'lowest': low}

def _avh_unreal(out_dir):
    """Each held prop as SM_<Prop>.fbx in its hand bone's own frame: attached
    to that bone in Unreal with no offset, it sits in the hand as it does here.
    The exporter writes a root object as its global matrix (the axis turn; scale
    1 with our settings) times the object's: the object is put at the inverse
    of that, so the file holds the prop in the bone's frame as the skeleton's
    file holds the bone, in centimetres."""
    import json
    from mathutils import Matrix
    from bpy_extras.io_utils import axis_conversion
    rig = _ava_rig(); files = []; said = []
    if rig is None:
        return files, said
    G = axis_conversion(to_forward='-Z', to_up='Y').to_4x4()
    for ob in [o for o in bpy.context.scene.objects if o.get('ava_held') and o.parent == rig and o.type == 'MESH']:
        info = json.loads(ob['ava_held']); hb = info['bone']
        if hb not in rig.pose.bones:
            continue
        bpy.context.view_layer.update()
        rel = (rig.matrix_world @ rig.pose.bones[hb].matrix).normalized().inverted() @ ob.matrix_world
        title = 'SM_' + _ava_title(ob.name)
        me = ob.data.copy(); me.transform(Matrix.Scale(100.0, 4) @ rel)
        o2 = bpy.data.objects.new(title, me)
        bpy.context.scene.collection.objects.link(o2)
        o2.matrix_world = G.inverted()
        try:
            for o in bpy.context.selected_objects:
                o.select_set(False)
            o2.select_set(True); bpy.context.view_layer.objects.active = o2
            bpy.ops.export_scene.fbx(filepath=os.path.join(out_dir, title + '.fbx'), use_selection=True, object_types={'MESH'},
                                     mesh_smooth_type='FACE', path_mode='COPY', embed_textures=True, **_AVC_FBX)
        finally:
            bpy.data.objects.remove(o2); bpy.data.meshes.remove(me)
        files.append(title + '.fbx')
        said.append(f'{title}.fbx: "{ob.name}", held in the {"left" if info["hand"] == "l" else "right"} hand, in the {hb} bone\'s own frame. In Unreal, import it as a static mesh, then attach it to the {hb} bone with no offset '
                    f'(a socket on {hb} with nothing moved, or attach to the bone by name with Snap to Target): it sits in the hand as in Blender. NOT YET CHECKED IN UNREAL: look that the grip lines up the first time.')
    return files, said
`;

/** For the build tools' descriptions. */
export const HOLD_SHORT =
  'HOLDING a long prop (staff, sword, torch, handle) in a hand for a clip: ava_hold("Staff Idle", "Staff", hand="left", at=0.55, top="thumb"). It goes across the palm, each finger closes until it touches it (measured), and it is fixed to the hand so it moves with it. ' +
  'Never curl fingers round a prop by guessing with ava_hands. The HAND leads: the prop takes the hand\'s angle, so pose the hand (ava_move palm/bend/tilt) to stand it up; it says the grip, the prop\'s angle from upright and its lower end against the floor. For Unreal it writes SM_<Prop>.fbx to attach to the hand bone.';
