/**
 * Blender animation plan, Phase 5 part 2 (17 Dec 2026): clips made elsewhere
 * (Kimodo in their Unreal, motion capture, another program) brought onto the
 * character so they can be tuned like Ava's own. ONE copy, inlined after
 * moves-py.ts for Headless and MCP alike.
 *
 * The clip drives Ava's controls (hips, spine, head, hands, feet, and the
 * elbow and knee targets), then is thinned to the fewest keys that stay within
 * a centimetre or two of it, so a person can tune it by hand. Same skeleton:
 * bones matched by name, every one carried over. Another skeleton: matched by
 * role (hips, spine, hands, feet ...), arms and legs by direction so different
 * proportions and resting poses still work, and the bones with no partner are
 * named. Root motion stays root motion. The files come from their own
 * computer, into the clips folder beside the skeletons; nothing is shipped.
 */

// prettier-ignore
export const BLENDER_BRING_PY = String.raw`
# ── Clips made elsewhere, brought onto the character (Phase 5) ──────────────

def _avb_dir():
    return os.path.join(os.path.dirname(SKELETONS_DIR), 'clips') if SKELETONS_DIR else ''

def _avb_file(name):
    d = _avb_dir(); s = str(name).lower()
    have = sorted(f for f in os.listdir(d) if f.lower().endswith(('.fbx', '.glb', '.gltf'))) if d and os.path.isdir(d) else []
    for f in have:
        if s in (f.lower(), os.path.splitext(f)[0].lower()):
            return os.path.join(d, f)
    raise ValueError(f'There is no clip "{name}" in their clips folder (they have: {", ".join(have) or "none yet"}). '
                     'design_get_skeleton(clip=...) brings a file in; from their Unreal, the animation is exported as .fbx first')

def _avb_read(path):
    """The file in the scene, as it is: (its rig, [(take, action, slot)], its
    frames a second, everything it added)."""
    sc = bpy.context.scene; timing = (sc.render.fps, sc.render.fps_base)
    before = {k: set(getattr(bpy.data, k)) for k in ('objects', 'actions', 'armatures', 'meshes', 'materials', 'images')}
    try:
        if path.lower().endswith('.fbx'):
            bpy.ops.import_scene.fbx(filepath=path, use_anim=True)
        else:
            bpy.ops.import_scene.gltf(filepath=path)
        fps = sc.render.fps / (sc.render.fps_base or 1.0)
    finally:
        sc.render.fps, sc.render.fps_base = timing          # the file's timing is not the scene's
    came = {k: [x for x in getattr(bpy.data, k) if x not in before[k]] for k in before}
    rigs = [o for o in came['objects'] if o.type == 'ARMATURE']
    if not rigs:
        _avb_drop(came)
        raise ValueError(f'{os.path.basename(path)} has no skeleton in it, so there is no movement to bring')
    src = max(rigs, key=lambda r: len(r.data.bones))
    came['basis'] = [src.matrix_basis.copy()]          # where the file stands it, before any movement
    takes = []
    for a in came['actions']:
        for slot in a.slots:
            paths = [c.data_path for c in _ava_curves(a, slot)]
            if slot.target_id_type == 'OBJECT' and any(p.startswith('pose.bones') for p in paths) and _ava_resolves(src, next(p for p in paths if p.startswith('pose.bones'))):
                takes.append((a.name.split('|')[-1].strip() or a.name, a, slot))
    if not takes:
        _avb_drop(came)
        raise ValueError(f'{os.path.basename(path)} has a skeleton but no movement on it')
    return src, takes, fps, came

def _avb_drop(came):
    for k in ('objects', 'actions', 'meshes', 'armatures', 'materials', 'images'):
        for x in came.get(k, []):
            try:
                getattr(bpy.data, k).remove(x)
            except (ReferenceError, RuntimeError):
                pass

def _avb_world(src, fix):
    """Every bone of the clip's skeleton where it is now, in the world: {name: (position, turn)}."""
    w = fix @ src.matrix_world
    r = w.to_3x3().normalized()
    return {p.name: (w @ p.head, r @ p.matrix.to_3x3().normalized()) for p in src.pose.bones}

def _avb_partners(src, rig, K):
    """Which bones of the clip move which bone of the character: (how,
    {target: [source, ...]}, roles of the source). A spine with fewer bones
    shares its bend out; one with more puts several on one."""
    snames = [b.name for b in src.data.bones]
    tnames = [b.name for b in rig.data.bones if not b.name.startswith(_AVC_TOOLS)]
    skind, ssure, sroles = _avc_identify(snames)
    missing = [r for r in _AVC_NEEDED if r not in sroles]
    if missing:
        raise ValueError(f'The clip\'s skeleton has no bone for {", ".join(_avc_joint_word(r) for r in missing)}, so it cannot be put on a person')
    have = set(snames); mine = set(tnames)
    # The same skeleton: the clip's own bones are the character's (a file for one
    # clip often leaves bones out, as Unreal's do).
    theirs = [n for n in snames if n != 'root']
    if theirs and sum(1 for n in theirs if n in mine) >= 0.9 * len(theirs) and all(sroles.get(r) == K['roles'].get(r) for r in _AVC_NEEDED):
        return 'same', {n: [n] for n in tnames if n in have}, sroles
    R = K['roles']; pair = {}
    for role, b in R.items():
        if role in sroles:
            pair[b] = [sroles[role]]
    def chain(roles, bones, top):
        out = []; n = bones[roles[top]].parent
        while n is not None and n.name != roles['hips']:
            out.append(n.name); n = n.parent
        return list(reversed(out))
    tch = chain(R, rig.data.bones, 'neck' if 'neck' in R else 'head')
    sch = chain(sroles, src.data.bones, 'neck' if 'neck' in sroles else 'head')
    for n in tch:
        pair.pop(n, None)
    if tch and sch:
        for i, n in enumerate(sch):
            j = round(i * (len(tch) - 1) / max(1, len(sch) - 1)) if len(sch) > 1 else len(tch) - 1
            pair.setdefault(tch[j], []).append(n)
    return 'roles', pair, sroles

def _avb_lengths(table, parents):
    """How long each bone is (its head from its parent's head): the same in every frame of a clip."""
    return {n: (table[n][0] - table[p][0]).length for n, p in parents.items() if p and n in table and p in table}

def _avb_facing_fix(table, roles):
    """A half turn if this skeleton faces +Y, so it faces the front (-Y) like the character."""
    import math
    from mathutils import Matrix, Vector
    a = table[roles['foot.L']][0]
    b = table[roles['toes.L']][0] if 'toes.L' in roles and roles['toes.L'] in table else None
    ahead = (b - a).y if b is not None else -(table[roles['foot.L']][1] @ Vector((0, 1, 0))).y
    return Matrix.Rotation(math.pi, 4, 'Z') if ahead > 0 else Matrix.Identity(4)

def _avb_rest_file(path):
    """A skeleton file's resting pose, in the world: {bone: (position, turn)}."""
    before = {k: set(getattr(bpy.data, k)) for k in ('objects', 'actions', 'armatures', 'meshes', 'materials', 'images')}
    sc = bpy.context.scene; timing = (sc.render.fps, sc.render.fps_base)
    try:
        bpy.ops.import_scene.fbx(filepath=path) if path.lower().endswith('.fbx') else bpy.ops.import_scene.gltf(filepath=path)
    finally:
        sc.render.fps, sc.render.fps_base = timing
    came = {k: [x for x in getattr(bpy.data, k) if x not in before[k]] for k in before}
    try:
        rigs = [o for o in came['objects'] if o.type == 'ARMATURE']
        if not rigs:
            return None
        r = max(rigs, key=lambda x: len(x.data.bones))
        if r.animation_data:
            r.animation_data.action = None
        bpy.context.view_layer.update()
        w = r.matrix_world; w3 = w.to_3x3().normalized()
        return {b.name: (w @ b.head_local, (w3 @ b.matrix_local.to_3x3()).normalized()) for b in r.data.bones}, {b.name: (b.parent.name if b.parent else None) for b in r.data.bones}
    finally:
        _avb_drop(came)

def _avb_true_rest(src, first, own, rig):
    """The resting pose the clip was made on. A file with only a clip in it
    has no true one (Blender reads its first pose as rest), so the skeleton is
    found by its bone lengths, which no movement changes: the character's own,
    or one in their skeletons folder. (rest, where it came from)."""
    parents = {b.name: (b.parent.name if b.parent else None) for b in src.data.bones}
    have = _avb_lengths(first, parents)
    def fits(table, par):
        theirs = _avb_lengths(table, par)
        common = [n for n in have if n in theirs and have[n] > 0.01]
        if len(common) < 0.8 * max(1, len([n for n in have if have[n] > 0.01])):
            return None
        # The middle one: a few bones travel in a clip (Unreal's ik_ bones follow the hands and feet).
        errs = sorted(abs(have[n] - theirs[n]) / have[n] for n in common)
        return errs[len(errs) // 2]
    tb = rig.data.bones
    mine = {b.name: (b.head_local.copy(), b.matrix_local.to_3x3().normalized()) for b in tb}
    best = (0.01, None, None)                 # 1% at most
    e = fits(mine, {b.name: (b.parent.name if b.parent else None) for b in tb})
    if e is not None and e < best[0]:
        best = (e, mine, 'the character\'s own skeleton')
    if best[1] is None and SKELETONS_DIR and os.path.isdir(SKELETONS_DIR):
        for f in sorted(os.listdir(SKELETONS_DIR)):
            if f.lower().endswith(('.fbx', '.glb', '.gltf')):
                got = _avb_rest_file(os.path.join(SKELETONS_DIR, f))
                if got:
                    e = fits(*got)
                    if e is not None and e < best[0]:
                        best = (e, got[0], f)
    if best[1] is None:
        return own, 'the clip\'s own file'
    return best[1], best[2]

def ava_bring_clip(clip, name=None, replace=False, keep=None):
    """Put a clip made elsewhere on this character, to be tuned like Ava's own:
      ava_bring_clip("Kimodo_Wave")              # a file in their clips folder
      ava_bring_clip("mocap_run", name="Run")
    The movement drives the controls (hips, spine, head, hands, feet, elbows,
    knees), then is thinned to the fewest keys that stay within keep metres of
    it (default 1% of their height), so it can be tuned by hand. Same skeleton:
    every bone by name. Another skeleton: matched by role, arms and legs by
    direction, and the bones with no partner are named. Root motion stays.
    A file with several takes brings each. A clip tuned by hand is not written
    over: replace=True only when they said so."""
    import json, math, re
    import numpy as np
    from mathutils import Matrix, Vector, Quaternion
    rig = _ava_rig()
    if rig is None or 'ava_skeleton' not in rig:
        raise ValueError('ava_bring_clip: there is no character with controls here. ava_use_rigged() or ava_rig_character() first')
    path = _avb_file(clip)
    K = _avp_body(rig); R = K['roles']; H = K['H']; B = rig.data.bones; pb = rig.pose.bones
    src, takes, sfps, came = _avb_read(path)
    sc = bpy.context.scene
    if not any(_ava_curves(a) for a in bpy.data.actions if a not in came['actions']) and sc.render.fps == 24 and sc.render.fps_base == 1:
        sc.render.fps = 30
    fps = sc.render.fps / (sc.render.fps_base or 1.0)
    tol = float(keep) if keep else 0.01 * H
    made = []; said = []
    kept_pose = {p.name: p.matrix_basis.copy() for p in pb}
    tad = rig.animation_data_create(); was = (tad.action, tad.action_slot) if tad.action else None
    base = rig.location.copy()
    try:
        how, pair, sroles = _avb_partners(src, rig, K)
        sad = src.animation_data_create()
        # The clip's skeleton at rest, standing where its file put it.
        held = [(t, a, s) for t, a, s in takes]
        sad.action = None
        src.matrix_basis = came['basis'][0]
        for p in src.pose.bones:
            p.matrix_basis.identity()
        bpy.context.view_layer.update()
        own0 = {b.name: (src.matrix_world @ b.head_local, (src.matrix_world.to_3x3().normalized() @ b.matrix_local.to_3x3()).normalized()) for b in src.data.bones}
        # It faces the front (-Y) like the character, or is turned to.
        fix = _avb_facing_fix(own0, sroles)
        f3 = fix.to_3x3()
        own = {n: (fix @ p, (f3 @ r).normalized()) for n, (p, r) in own0.items()}
        sad.action = held[0][1]; sad.action_slot = held[0][2]
        sc.frame_set(int(round(held[0][1].frame_range[0])))
        first = _avb_world(src, fix)
        sad.action = None
        rest, rest_from = _avb_true_rest(src, first, own, rig)
        if rest is not own:
            rf = _avb_facing_fix(rest, sroles)
            if rf != Matrix.Identity(4):
                r3 = rf.to_3x3(); rest = {n: (rf @ p, (r3 @ r).normalized()) for n, (p, r) in rest.items()}
            rest = {n: rest.get(n, own[n]) for n in own}
        # Sizes: legs set the height of everything; arms reach by their own length.
        def at(roles, n, table):
            return table[roles[n]][0]
        s_leg = sum((at(sroles, b, rest) - at(sroles, a, rest)).length for a, b in (('thigh.L', 'calf.L'), ('calf.L', 'foot.L')))
        k = K['l']['leg'] / max(1e-6, s_leg)
        s_arm = {s: (at(sroles, f'lower_arm.{S}', rest) - at(sroles, f'upper_arm.{S}', rest)).length + (at(sroles, f'hand.{S}', rest) - at(sroles, f'lower_arm.{S}', rest)).length for s, S, _ in _AVP_SIDES}
        t_arm = {s: K[s]['upper'] + K[s]['fore'] for s, _, _ in _AVP_SIDES}
        s_ankle = (at(sroles, 'foot.L', rest).z + at(sroles, 'foot.R', rest).z) / 2
        t_ankle = (K['l']['ankle'].z + K['r']['ankle'].z) / 2
        s_mid = at(sroles, 'hips', rest).copy(); s_mid.z = 0
        t_mid = B[R['hips']].head_local.copy(); t_mid.z = 0
        def place(p):                     # a point of the clip, on this body
            q = t_mid + (p - s_mid) * k
            q.z = t_ankle + (p.z - s_ankle) * k
            return q
        rootname = 'root' if 'root' in src.pose.bones else None
        sb = src.data.bones
        def bend(t, srcs, now):
            """How this bone turns on its parent, as the clip turns its partner
            (or partners, one after another) on theirs: a basis for the bone."""
            C = Matrix.Identity(3)
            for sn in srcs:
                par = sb[sn].parent.name if sb[sn].parent else None
                Lr = (rest[par][1].inverted() @ rest[sn][1]) if par else rest[sn][1]
                Ln = (now[par][1].inverted() @ now[sn][1]) if par else now[sn][1]
                C = C @ (rest[sn][1] @ (Lr.inverted() @ Ln) @ rest[sn][1].inverted())
            Tt = B[t].matrix_local.to_3x3()
            return (Tt.inverted() @ C @ Tt).normalized()
        def turn_of(t, sn, now):        # a turn in the world, as the partner turned from its rest
            return (now[sn][1] @ rest[sn][1].inverted() @ B[t].matrix_local.to_3x3()).normalized()
        driven = {R['hips'], R.get('head')} | {R.get(f'{p}.{S}') for p in ('upper_arm', 'lower_arm', 'hand', 'thigh', 'calf', 'foot') for S in 'LR'}
        free = [n for n in pair if n not in driven and n in pb and not pb[n].constraints and B[n].use_deform]
        poles = [f'CTRL_{w}_{s}' for w in ('elbow', 'knee') for s in 'lr' if f'CTRL_{w}_{s}' in pb]
        ctrls = ['CTRL_hips', 'CTRL_head'] + [f'CTRL_{p}_{s}' for p in ('hand', 'foot') for s in 'lr']
        # The shin and forearm turn about their own length as the clip has them
        # (Epic's knees and elbows are not perfect hinges; the controls' are).
        twists = [(f'TGT_{mid}_{s}', R[f'{mid}.{S}'], sroles[f'{mid}.{S}'], R[f'{end}.{S}']) for mid, end in (('lower_arm', 'hand'), ('calf', 'foot')) for s, S, _ in _AVP_SIDES
                  if f'TGT_{mid}_{s}' in pb and f'{mid}.{S}' in R and f'{mid}.{S}' in sroles and f'{end}.{S}' in R]
        keyed = [n for n in ctrls + poles + free + [t[0] for t in twists] if n in pb]
        for n in keyed:
            pb[n].rotation_mode = 'QUATERNION'
        def set_world(n, pos, turn):      # a control with no parent, in the rig's own space
            pb[n].matrix_basis = B[n].matrix_local.inverted() @ (Matrix.Translation(pos) @ turn.to_4x4())
        # Where each elbow and knee target sits from its joint at rest: turned
        # as the clip turns the upper arm or thigh, it follows the bend smoothly
        # (taken from where the joint is, it jumps whenever the limb is nearly straight).
        aim = {}
        for s, S, _ in _AVP_SIDES:
            for w, top, mid in (('elbow', 'upper_arm', 'lower_arm'), ('knee', 'thigh', 'calf')):
                n = f'CTRL_{w}_{s}'
                if n in pb:
                    aim[n] = (top, S, (B[n].head_local - B[R[f'{mid}.{S}']].head_local))
        def pole(n, a_t, c_t, now):
            top, S, d = aim[n]
            sn = sroles[f'{top}.{S}']
            turn = now[sn][1] @ rest[sn][1].inverted()
            return (a_t + c_t) / 2 + turn @ d
        for take, act, slot in held:
            nm = name if (name and len(held) == 1) else (f'{name} {take}' if name else (os.path.splitext(os.path.basename(path))[0] if len(held) == 1 else take))
            old = bpy.data.actions.get(nm)
            if old is not None and not replace and _ava_curves(old) and old not in came['actions']:
                if not old.get('ava_print') or old['ava_print'] != _ava_clip_now(old):
                    raise ValueError(f'ava_bring_clip: "{nm}" is not as Ava left it: they tuned it by hand. Bring it under another name, or replace=True if they said to write over it')
            sad.action = act; sad.action_slot = slot
            lo, hi = act.frame_range
            seconds = (hi - lo) / sfps
            frames = list(range(1, 1 + max(1, round(seconds * fps)) + 1))
            times = [lo + (f - 1) * sfps / fps for f in frames]
            def go_to(t):
                sc.frame_set(int(math.floor(t)), subframe=float(t - math.floor(t)))
                return _avb_world(src, fix)
            def root_at(now):
                return now[rootname][0] if rootname else (fix @ src.matrix_world).translation
            # Root motion: the clip's root (not its hips) carries the character.
            tad.action = None
            r0 = root_at(go_to(times[0]))
            trip = []
            for t in times:
                g = (root_at(go_to(t)) - r0) * k; g.z = 0
                trip.append(g)
            moving = max(v.length for v in trip) > 0.05 * H
            dense = []; feats = []
            for i, t in enumerate(times):
                now = go_to(t)
                go = trip[i] if moving else Vector((0, 0, 0))
                for n in keyed:
                    pb[n].matrix_basis.identity()
                rig.location = base
                sh = pair[R['hips']][0]
                set_world('CTRL_hips', place(now[sh][0]) - go, turn_of('CTRL_hips', sh, now))
                for n in free:            # spine, neck, shoulders, toes, fingers: each joint as the clip bends it
                    pb[n].matrix_basis = bend(n, pair[n], now).to_4x4()
                if 'head' in R and R['head'] in pair:
                    pb['CTRL_head'].matrix_basis = bend('CTRL_head', pair[R['head']], now).to_4x4()
                bpy.context.view_layer.update()
                for s, S, _ in _AVP_SIDES:
                    sh_t = pb[f'MCH_upper_arm_{s}'].head.copy()
                    sa, sm, sc_ = (now[sroles[f'{p}.{S}']][0] for p in ('upper_arm', 'lower_arm', 'hand'))
                    hand = sh_t + (sc_ - sa) * (t_arm[s] / max(1e-6, s_arm[s]))
                    set_world(f'CTRL_hand_{s}', hand, turn_of(R[f'hand.{S}'], sroles[f'hand.{S}'], now))
                    if f'CTRL_elbow_{s}' in pb:
                        set_world(f'CTRL_elbow_{s}', pole(f'CTRL_elbow_{s}', sh_t, hand, now), B[f'CTRL_elbow_{s}'].matrix_local.to_3x3())
                    ta, tm, tc = (now[sroles[f'{p}.{S}']][0] for p in ('thigh', 'calf', 'foot'))
                    foot = place(tc) - go
                    set_world(f'CTRL_foot_{s}', foot, turn_of(R[f'foot.{S}'], sroles[f'foot.{S}'], now))
                    if f'CTRL_knee_{s}' in pb:
                        set_world(f'CTRL_knee_{s}', pole(f'CTRL_knee_{s}', pb[f'MCH_thigh_{s}'].head.copy(), foot, now), B[f'CTRL_knee_{s}'].matrix_local.to_3x3())
                bpy.context.view_layer.update()
                for t_, d_, s_, e_ in twists:
                    have = pb[d_].matrix.to_3x3().normalized()
                    want = turn_of(d_, s_, now)
                    # Along the limb, joint to joint (a bone's own axis need not
                    # run along it: Unreal's run along X).
                    axis = (pb[e_].head - pb[d_].head).normalized()
                    q = (want @ have.inverted()).to_quaternion()
                    along = Vector((q.x, q.y, q.z)).dot(axis)            # the twist part of the turn, about the bone's length
                    tw = Quaternion((q.w, *(axis * along))).normalized() if abs(q.w) + abs(along) > 1e-9 else Quaternion()
                    m = pb[t_].matrix.copy()
                    pb[t_].matrix = Matrix.Translation(m.translation) @ (tw.to_matrix() @ m.to_3x3().normalized()).to_4x4()
                    bpy.context.view_layer.update()
                # The wrists as the clip bends them, on the forearm the hand has now.
                for s, S, _ in _AVP_SIDES:
                    ha = R[f'hand.{S}']; par = B[ha].parent
                    rr = par.matrix_local.to_3x3().inverted() @ B[ha].matrix_local.to_3x3() if par else B[ha].matrix_local.to_3x3()
                    pw = pb[par.name].matrix.to_3x3().normalized() if par else Matrix.Identity(3)
                    turn = (pw @ rr @ bend(ha, [sroles[f'hand.{S}']], now)).normalized()
                    set_world(f'CTRL_hand_{s}', pb[f'CTRL_hand_{s}'].matrix.translation.copy(), turn)
                bpy.context.view_layer.update()
                dense.append({n: pb[n].matrix_basis.copy() for n in keyed})
                feats.append(_avb_feats(rig, R, go))
            # Thinned: each curve keeps only the keys its own movement needs (as
            # Blender's Decimate does), then the whole pose is checked against
            # the clip, and tightened until every point is within tol of it.
            F = np.array(feats)
            loops = len(frames) > 2 and float(np.linalg.norm(F[0] - F[-1], axis=1).max()) < tol and not moving
            # Elbows and knees get twice the room: on a limb that is nearly
            # straight, a few millimetres at the hand or foot bend them by more.
            room = np.array([2.0 if r_ in _AVB_MIDDLE else 1.0 for r_ in _avb_feat_roles(R) for _e in (0, 1)])
            act_t = None; scale = 1.0
            for _ in range(6):
                act_t, counts = _avb_write(rig, nm, frames, dense, keyed, trip if moving else None, loops, base, act_t,
                                           0.5 * tol * scale, 1.0 * (tol / H) * scale)
                got = []
                tad.action = act_t; tad.action_slot = act_t.slots[0]
                for f in frames:
                    sc.frame_set(f)
                    got.append(_avb_feats(rig, R, rig.location - base))
                tad.action = None
                err = (np.linalg.norm(np.array(got) - F, axis=2) / room).max(1)
                if float(err.max()) <= tol:
                    break
                scale *= 0.5
            gap = np.linalg.norm(np.array(got) - F, axis=2)
            mid = room > 1.5
            worst = float(gap[:, ~mid].max()); worst_mid = float(gap[:, mid].max()) if mid.any() else 0.0
            per = sorted(counts.values())
            keys = per[len(per) // 2] if per else 0
            act_t.use_frame_range = True
            act_t.frame_start, act_t.frame_end = frames[0], frames[-1]
            travel = (trip[-1].length if moving else 0.0)
            act_t['ava_from'] = json.dumps({'file': os.path.basename(path), 'take': take, 'how': how, 'frames': len(frames), 'keys': keys, 'worst': worst, 'travel': travel})
            act_t['ava_print'] = _ava_clip_now(act_t)
            made.append(act_t)
            said.append(f'"{nm}" from {os.path.basename(path)}' + (f' (take "{take}")' if len(held) > 1 else '') +
                        f': {seconds:.2f} s at {fps:g} frames a second, {len(frames)} frames brought down to {keys} keys on a control (between {per[0]} and {per[-1]}) '
                        f'(hands, feet, hips and head within {worst * 100:.1f} cm of it everywhere, elbows and knees within {worst_mid * 100:.1f} cm)' + (', loops' if loops else '') +
                        (f', moves {travel:.2f} m (root motion)' if moving else ', on the spot'))
        # What has no partner.
        snames = [b.name for b in src.data.bones]
        tnames = [b.name for b in B if not b.name.startswith(_AVC_TOOLS) and b.use_deform]
        used = {x for v in pair.values() for x in v}
        moved = []
        for t_, act, slot in held:
            for c in _ava_curves(act, slot):
                if c.data_path.startswith('pose.bones["') and 'rotation' in c.data_path:
                    bn = c.data_path.split('"')[1]
                    if bn not in used and bn not in moved and c.range()[1] > c.range()[0]:
                        vals = [c.evaluate(x) for x in np.linspace(c.range()[0], c.range()[1], 12)]
                        if max(vals) - min(vals) > 0.05:
                            moved.append(bn)
        # Helper bones (twist, corrective, ik_, weapon and prop sockets) are the
        # engine's to drive: not worth naming.
        rest_t = [n for n in tnames if n not in pair and not pb[n].constraints and not n.startswith('ik_')
                  and not re.search(r'twist|corr|fwd|bck|bend|helper|interaction|center_of_mass|attach|prop|weapon|_in_|_out_|inner|outer|tricep|bicep|pec|lat|deltoid|knee_|ankle_', n, re.I)]
        said.append(f'its resting pose from {rest_from}')
        if how == 'same':
            said.append(f'the same skeleton as the character ({len(pair)} bones by name)')
        else:
            said.append(f'another skeleton, matched by role: {len(pair)} bones (' + ', '.join(f'{"+".join(v)} -> {k_}' for k_, v in list(pair.items())[:8]) + (' ...' if len(pair) > 8 else '') + ')')
        if moved:
            said.append(f'moving bones of the clip with no partner here, so not carried over: {", ".join(moved[:12])}' + (f' and {len(moved) - 12} more' if len(moved) > 12 else ''))
        if rest_t:
            said.append(f'bones of the character the clip does not move, left at rest: {", ".join(rest_t[:12])}' + (f' and {len(rest_t) - 12} more' if len(rest_t) > 12 else ''))
    finally:
        _avb_drop(came)
        for p in pb:
            p.matrix_basis = kept_pose.get(p.name, p.matrix_basis)
        rig.location = base
        if was:
            tad.action, tad.action_slot = was
        elif made:
            tad.action = made[-1]; tad.action_slot = made[-1].slots[0]
            sc.frame_set(int(made[-1].frame_range[0]))
    print('AVA_CLIP: ' + '; '.join(said) + '. Each control is keyed only where its own movement needs it, so it can be tuned by hand in Blender; '
          'motion capture keeps more keys than a clip made pose to pose. keep= (metres) trades closeness for fewer keys. The file itself stays in their clips folder')
    # Theirs, brought in: not a clip she made (the clip-brief check leaves it be until she changes it).
    globals().setdefault('_AVA_CARRIED', set()).update(a.name for a in made)
    return made[0] if len(made) == 1 else made

_AVB_MIDDLE = ('lower_arm.L', 'lower_arm.R', 'calf.L', 'calf.R')

def _avb_feat_roles(R):
    return [r for r in ('hips', 'head') + tuple(f'{p}.{S}' for p in ('lower_arm', 'hand', 'calf', 'foot', 'toes') for S in 'LR') if R.get(r)]

def _avb_feats(rig, R, go):
    """The points that show a pose: the main joints and the ends of the hands
    and feet, where root motion has carried them (a planted foot stays put only
    if the travel between keys is right too)."""
    pb = rig.pose.bones; out = []
    for role in _avb_feat_roles(R):
        n = R[role]
        out.append(list(pb[n].head + go)); out.append(list(pb[n].tail + go))
    return out

def _avb_write(rig, nm, frames, dense, keyed, trip, loops, base, act, tol_loc, tol_turn):
    """The clip on the controls, each curve thinned to the keys it needs:
    (the action, {control: keys it kept})."""
    from mathutils import Vector
    if act is None:
        act = bpy.data.actions.get(nm) or bpy.data.actions.new(nm)
    for s in list(act.slots):
        act.slots.remove(s)
    act.use_fake_user = True; act.use_cyclic = bool(loops)
    ad = rig.animation_data_create(); ad.action = act
    slot = act.slots.new(id_type='OBJECT', name=rig.name); ad.action_slot = slot
    pb = rig.pose.bones
    # Every frame's values, the quaternions kept to the short way round.
    vals = {}
    for n in keyed:
        last = None; locs = []; quats = []
        for d in dense:
            loc, q, _ = d[n].decompose()
            if last is not None and last.dot(q) < 0:
                q.negate()
            last = q; locs.append(loc); quats.append(q)
        for i in range(3):
            vals[(n, 'location', i)] = [v[i] for v in locs]
        for i in range(4):
            vals[(n, 'rotation_quaternion', i)] = [q[i] for q in quats]
        pb[n].matrix_basis = dense[0][n]
        pb[n].keyframe_insert('location', frame=frames[0], group=n)
        pb[n].keyframe_insert('rotation_quaternion', frame=frames[0], group=n)
    if trip is not None:
        rig.location = base + Vector((trip[0].x, trip[0].y, 0))
        rig.keyframe_insert('location', index=0, frame=frames[0], group='Travel')
        rig.keyframe_insert('location', index=1, frame=frames[0], group='Travel')
        vals[('Travel', 'location', 0)] = [base.x + v.x for v in trip]
        vals[('Travel', 'location', 1)] = [base.y + v.y for v in trip]
    rig.location = base
    from bpy_extras import anim_utils
    bag = anim_utils.action_get_channelbag_for_slot(act, slot)
    counts = {}
    for c in bag.fcurves:
        g = c.group.name if c.group else ''
        key = (g, 'location' if c.data_path.endswith('location') else 'rotation_quaternion', c.array_index)
        ys = vals.get(key)
        if ys is None:
            continue
        kept = _avb_thin(c, frames, ys, tol_loc if key[1] == 'location' else tol_turn)
        counts[g] = max(counts.get(g, 0), kept)
        if loops:
            c.modifiers.new('CYCLES')
        c.update()
    counts.pop('Travel', None)
    ad.action = None
    return act, counts

def _avb_thin(c, xs, ys, tol):
    """Keep the fewest keys on this curve that stay within tol of every value
    (smooth keys, as an animator sets them). Returns how many it kept."""
    keep = {0, len(xs) - 1}
    while True:
        ks = sorted(keep)
        c.keyframe_points.clear()
        c.keyframe_points.add(len(ks))
        for kp, i in zip(c.keyframe_points, ks):
            kp.co = (xs[i], ys[i]); kp.interpolation = 'BEZIER'
            kp.handle_left_type = kp.handle_right_type = 'AUTO_CLAMPED'
        c.update()
        add = []
        for a, b in zip(ks, ks[1:]):
            if b - a > 1:
                worst, at = max((abs(c.evaluate(xs[i]) - ys[i]), i) for i in range(a + 1, b))
                if worst > tol:
                    add.append(at)
        if not add:
            return len(ks)
        keep |= set(add)
`;
