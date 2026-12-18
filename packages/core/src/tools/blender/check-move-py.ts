/**
 * Measure a move against what it was meant to do (18 Dec 2026). His call,
 * after Claude made a clean wave by working in a loop: make it, measure it
 * against the intent, fix it, measure again. Without that loop a move gets
 * one guess and never learns it was wrong. Ava says what the move should do
 * in a few plain terms ("by the head, side to side"); this plays the clip and
 * measures each term on the character's own bones, in its own front, left and
 * up, scaled to its height, and says pass or miss with the numbers. The
 * ready-made gestures check themselves the same way on every character.
 */

/** The words a move is checked in, by kind of part: one list for the check in
 * Blender and for the beats in a clip brief (brief plan, Phase 4). */
export const MOVE_TERMS: Record<string, readonly string[]> = {
  hand: ['above head', 'by the head', 'above shoulder', 'low', 'in front', 'behind', 'out to the side', 'across the body',
    'near the hip', 'near the face', 'near the chest', 'side to side', 'up and down', 'forward and back', 'still'],
  foot: ['off the ground', 'on the ground', 'in front', 'behind', 'out to the side', 'side to side', 'up and down', 'forward and back', 'still'],
  hips: ['lower', 'higher', 'forward', 'back', 'side to side', 'up and down', 'forward and back', 'still'],
  head: ['lower', 'higher', 'forward', 'back', 'side to side', 'up and down', 'forward and back', 'still'],
  hands: ['together', 'apart'],
  body: ['turns', 'spins', 'faces back', 'still'],
};
export const MOVE_PARTS = ['hand_l', 'hand_r', 'foot_l', 'foot_r', 'hips', 'head', 'hands', 'body'] as const;
/** The kind of a part: hand_l is a hand. */
export const partKind = (part: string) => (/^(hand|foot)_[lr]$/.test(part) ? part.slice(0, -2) : part);

// prettier-ignore
export const BLENDER_CHECK_MOVE_PY = String.raw`
# ── Measuring a move against what it should do (18 Dec) ─────────────────────

_AVK_TERMS = {k: tuple(v) for k, v in __import__('json').loads(r'''${JSON.stringify(MOVE_TERMS)}''').items()}

def _avk_swings(x, least):
    """How many times x turns back, counting only turns of at least least."""
    n = 0; lo = hi = x[0]; way = 0
    for v in x[1:]:
        if way >= 0 and v < hi - least:
            n += way > 0; way = -1; lo = v
        elif way <= 0 and v > lo + least:
            n += way < 0; way = 1; hi = v
        lo, hi = min(lo, v), max(hi, v)
    return n

def ava_check_move(clip, **parts):
    """Does the clip do what it should? Say it in plain terms, part by part:
      ava_check_move("Wave", hand_r="by the head, side to side")
      ava_check_move("Kick", foot_r="off the ground, in front", hips="still")
      ava_check_move("Clap", hands="together")
    Parts: hand_l, hand_r, foot_l, foot_r, hips, head, hands (the two together), body (the whole character's turn).
    Terms (somewhere in the clip, unless it says all through):
      hand: above head (the wrist over the head joint, fingertips over the top),
        by the head (up beside it), above shoulder, low (below the hips),
        in front, behind, out to the side, across the body (past the middle),
        near the hip, near the face, near the chest;
      foot: off the ground, on the ground (all through), in front, behind, out to the side;
      hips / head: lower, higher, forward, back (than at rest);
      any part: side to side, up and down, forward and back (it goes and comes
        back at least twice), still (all through);
      hands: together (the wrists meet), apart;
      body: turns (a quarter turn or more), spins (most of a full turn, 300 degrees or more),
        faces back (ends turned round, 150 degrees or more), still (no turn).
    Measured on the character's own bones, in its own front, left and up,
    scaled to its height. Prints AVA_CHECK with each term, pass or miss, and
    the numbers; returns {'ok': True/False, 'misses': [...]}. A miss means the
    poses are not doing what was asked: change those poses, make the clip
    again and check again, until every term passes. Then look at it."""
    results = _avk_measure(clip, parts)
    misses = [r for r in results if not r[2]]
    # Short when it passes (the report keeps only the last lines a script prints),
    # the numbers in full for what misses, which is when they are needed.
    if misses:
        line = '; '.join(f'{p} {t}: MISSES, {said}' for p, t, ok, said in misses)
        kept = [f'{p} {t}' for p, t, ok, _ in results if ok]
        print(f'AVA_CHECK: "{clip}" is NOT doing what it should ({len(misses)} of {len(results)} miss): {line}.' + (f' Passes: {", ".join(kept)}.' if kept else '') + ' Change the poses that miss, make it again and check again.')
    else:
        print(f'AVA_CHECK: "{clip}" does what it should: ' + ', '.join(f'{p} {t}' for p, t, _, _ in results))
    return {'ok': not misses, 'misses': [f'{p} {t}: {said}' for p, t, ok, said in misses]}

def _avk_measure(clip, parts, window=None, moment=False):
    """Each term measured: [(part, term, ok, the numbers)]. window: (from, to)
    in seconds from the clip's start, to measure only then (a beat). moment:
    a beat's state, so "on the ground" means down at some point in the window
    (rough timing), not all through it."""
    import math
    import numpy as np
    rig = _ava_rig()
    if rig is None or 'ava_skeleton' not in rig:
        raise ValueError('ava_check_move: there is no fitted character here. ava_rig_character() first')
    act = bpy.data.actions.get(clip)
    if act is None:
        raise ValueError(f'ava_check_move: there is no clip "{clip}". Clips: ' + ', '.join(sorted(a.name for a in bpy.data.actions)[:12]))
    if not parts:
        raise ValueError('ava_check_move: say what it should do, e.g. ava_check_move("Wave", hand_r="by the head, side to side")')
    info = _avc_info(rig); R = info['roles']; s = float(info.get('height') or 1.8) / 1.8
    asked = {}
    for part, terms in parts.items():
        kind = part[:-2] if part[-2:] in ('_l', '_r') and part[:-2] in ('hand', 'foot') else part
        if kind not in _AVK_TERMS or (kind in ('hand', 'foot')) != (part[-2:] in ('_l', '_r')):
            raise ValueError(f'ava_check_move: "{part}" is not a part. Parts: hand_l, hand_r, foot_l, foot_r, hips, head, hands, body')
        got = [t.strip().lower() for t in (terms.split(',') if isinstance(terms, str) else terms) if t.strip()]
        bad = [t for t in got if t not in _AVK_TERMS[kind]]
        if bad:
            raise ValueError(f'ava_check_move: {part} has no "{bad[0]}". It takes: ' + ', '.join(_AVK_TERMS[kind]))
        asked[part] = got
    need = {'hand_l': 'hand.L', 'hand_r': 'hand.R', 'foot_l': 'foot.L', 'foot_r': 'foot.R', 'toes_l': 'toes.L', 'toes_r': 'toes.R',
            'hips': 'hips', 'head': 'head', 'shoulder_l': 'upper_arm.L', 'shoulder_r': 'upper_arm.R', 'hip_l': 'thigh.L', 'hip_r': 'thigh.R'}
    bones = {k: R[v] for k, v in need.items() if R.get(v) in rig.pose.bones}
    for p in ('hips', 'head', 'shoulder_l', 'shoulder_r', 'hip_l', 'hip_r'):
        if p not in bones:
            raise ValueError(f'ava_check_move: this character has no {p.replace("_", " ")} bone to measure from')
    B = rig.data.bones; pb = rig.pose.bones; sc = bpy.context.scene
    rest = {k: np.array(B[n].head_local) for k, n in bones.items()}
    ad = rig.animation_data or rig.animation_data_create()
    was = (ad.action, ad.action_slot); now = sc.frame_current
    a, b = int(act.frame_range[0]), int(act.frame_range[1]); fps = sc.render.fps / sc.render.fps_base
    P = {k: [] for k in bones}; yaw = []
    try:
        ad.action = act; ad.action_slot = act.slots[0]
        for f in range(a, b + 1):
            sc.frame_set(f)
            fwd = rig.matrix_world.to_3x3() @ __import__('mathutils').Vector((0, -1, 0))
            yaw.append(math.atan2(fwd.x, -fwd.y))
            for k, n in bones.items():
                P[k].append(tuple(pb[n].head))
    finally:
        ad.action, ad.action_slot = was
        sc.frame_set(now)
    P = {k: np.array(v) for k, v in P.items()}
    turned = np.degrees(np.unwrap(np.array(yaw))); turned -= turned[0]
    i0 = 0
    if window is not None:
        n = len(yaw)
        i0 = max(0, min(n - 1, int(round(window[0] * fps))))
        i1 = max(i0, min(n - 1, int(round(window[1] * fps))))
        P = {k: v[i0:i1 + 1] for k, v in P.items()}
        turned = turned[i0:i1 + 1]
    at = lambda i: f'{(i + i0) / fps:.2f} s'
    m = lambda v: _avm_m(float(abs(v)))
    wide = float(np.linalg.norm(rest['shoulder_l'] - rest['shoulder_r']))
    mid = (P['shoulder_l'] + P['shoulder_r']) / 2
    results = []
    def put(part, term, ok, said):
        results.append((part, term, bool(ok), said))
    def swing(part, term, x, axis):
        span = float(x.max() - x.min()); n = _avk_swings(list(x), 0.02 * s)
        put(part, term, span >= 0.08 * s and n >= 2, f'goes {m(span)} {axis}, turning back {n} time{"s" if n != 1 else ""} (needs {m(0.08 * s)} and twice)')
    for part, terms in asked.items():
        if part == 'body':
            most = float(np.abs(turned).max()); i = int(np.abs(turned).argmax()); end = float(turned[-1])
            for t in terms:
                if t == 'turns':
                    put(part, t, most >= 80, f'turns at most {most:.0f} degrees, at {at(i)} (needs 80)')
                elif t == 'spins':
                    put(part, t, most >= 300, f'turns at most {most:.0f} degrees, at {at(i)} (needs 300)')
                elif t == 'faces back':
                    back = abs((end + 180) % 360 - 180)
                    put(part, t, back >= 150, f'ends turned {back:.0f} degrees from where it started (needs 150)')
                else:
                    put(part, t, most <= 5, f'turns at most {most:.0f} degrees (still allows 5)')
            continue
        if part == 'hands':
            d = np.linalg.norm(P['hand_l'] - P['hand_r'], axis=1); i, j = int(d.argmin()), int(d.argmax())
            for t in terms:
                if t == 'together':
                    put(part, t, d[i] <= 0.2 * s, f'the wrists come within {m(d[i])} at {at(i)} (needs {m(0.2 * s)})')
                else:
                    put(part, t, d[j] >= 1.6 * wide, f'the wrists are at most {m(d[j])} apart at {at(j)} (needs {m(1.6 * wide)})')
            continue
        S = part[-1] if part[-2:] in ('_l', '_r') else ''
        out = 1.0 if S == 'l' else -1.0
        x = P[part]
        for t in terms:
            if t in ('side to side', 'up and down', 'forward and back'):
                swing(part, t, x[:, {'side to side': 0, 'up and down': 2, 'forward and back': 1}[t]], t)
            elif t == 'still':
                span = float(np.linalg.norm(x - x[0], axis=1).max())
                put(part, t, span <= 0.03 * s, f'moves at most {m(span)} (still allows {m(0.03 * s)})')
            elif t in ('above head', 'by the head', 'above shoulder', 'low'):
                ref = {'above head': P['head'][:, 2], 'by the head': P['head'][:, 2], 'above shoulder': P['shoulder_' + S][:, 2], 'low': P['hips'][:, 2]}[t]
                d = x[:, 2] - ref
                if t == 'low':
                    i = int(d.argmin()); put(part, t, d[i] < 0, f'lowest {m(d[i])} {"below" if d[i] < 0 else "above"} the hips at {at(i)}')
                else:
                    need_ = {'above head': 0.05 * s, 'by the head': -0.15 * s, 'above shoulder': 0.0}[t]
                    i = int(d.argmax()); what = 'the head joint (about ear height)' if 'head' in t else 'the shoulder'
                    put(part, t, d[i] >= need_, f'highest {m(d[i])} {"above" if d[i] >= 0 else "below"} {what} at {at(i)}')
            elif t in ('in front', 'behind', 'forward', 'back'):
                base = mid[:, 1] if part.startswith('hand') else (P['hip_' + S][:, 1] if part.startswith('foot') else rest[part][1] + 0 * x[:, 1])
                d = base - x[:, 1]                                  # + is in front (the front is -Y)
                if t in ('in front', 'forward'):
                    need_ = 0.25 * s if part.startswith('hand') else (0.2 * s if part.startswith('foot') else 0.05 * s)
                    i = int(d.argmax()); put(part, t, d[i] >= need_, f'at most {m(d[i])} {"in front" if d[i] >= 0 else "behind"} at {at(i)} (needs {m(need_)} in front)')
                else:
                    need_ = 0.1 * s if part.startswith(('hand', 'foot')) else 0.05 * s
                    i = int(d.argmin()); put(part, t, -d[i] >= need_, f'at most {m(d[i])} {"behind" if d[i] <= 0 else "in front"} at {at(i)} (needs {m(need_)} behind)')
            elif t == 'out to the side':
                d = out * (x[:, 0] - mid[:, 0]) - (wide / 2 if part.startswith('hand') else 0)
                need_ = 0.3 * s if part.startswith('hand') else 0.15 * s + abs(rest['hip_' + S][0])
                i = int(d.argmax()); put(part, t, d[i] >= need_, f'at most {m(d[i])} out {"past the shoulder" if part.startswith("hand") else "from the middle"} at {at(i)} (needs {m(need_)})')
            elif t == 'across the body':
                d = -out * (x[:, 0] - mid[:, 0]); i = int(d.argmax())
                put(part, t, d[i] >= 0.05 * s, f'at most {m(d[i])} past the middle at {at(i)} (needs {m(0.05 * s)})')
            elif t.startswith('near the'):
                spot = {'near the hip': P['hip_' + S], 'near the face': P['head'], 'near the chest': mid - np.array([0, 0, 0.15 * s])}[t]
                d = np.linalg.norm(x - spot, axis=1); i = int(d.argmin()); need_ = 0.22 * s
                put(part, t, d[i] <= need_, f'comes within {m(d[i])} of the {t[9:]} at {at(i)} (needs {m(need_)})')
            elif t in ('off the ground', 'on the ground'):
                low = np.minimum(x[:, 2], P['toes_' + S][:, 2]) if 'toes_' + S in P else x[:, 2]
                ground = min(rest[part][2], rest['toes_' + S][2]) if 'toes_' + S in rest else rest[part][2]
                d = low - ground; i = int(d.argmax())
                if t == 'off the ground':
                    put(part, t, d[i] >= 0.08 * s, f'lifts at most {m(d[i])} at {at(i)} (needs {m(0.08 * s)})')
                elif moment:
                    j = int(d.argmin()); put(part, t, d[j] <= 0.03 * s, f'lowest {m(d[j])} off the ground at {at(j)} (on the ground allows {m(0.03 * s)})')
                else:
                    put(part, t, d[i] <= 0.03 * s, f'lifts at most {m(d[i])} at {at(i)} (on the ground allows {m(0.03 * s)})')
            elif t in ('lower', 'higher'):
                d = x[:, 2] - rest[part][2]
                i = int(d.argmin() if t == 'lower' else d.argmax()); need_ = 0.05 * s
                ok = -d[i] >= need_ if t == 'lower' else d[i] >= need_
                put(part, t, ok, f'at most {m(d[i])} {"lower" if d[i] < 0 else "higher"} than at rest at {at(i)} (needs {m(need_)})')
    return results

_AVK_AT_THE_BEAT = ('on the ground', 'still')

def _avk_beats(clip, beats):
    """A clip against the beats its brief agreed: each beat's checks measured
    around its time (rough timing: half way to the beats either side, at most
    0.35 s and at least 0.1 s each way; on the ground and still, at the beat). Core runs this after every build that
    changed the clip; she does not have to remember. Prints AVA_BEATS; returns
    {'ok', 'lines'}."""
    sc = bpy.context.scene; fps = sc.render.fps / sc.render.fps_base
    act = bpy.data.actions.get(clip)
    if act is None:
        return {'ok': True, 'lines': []}
    long_ = (act.frame_range[1] - act.frame_range[0]) / fps
    times = [float(b.get('at', 0)) for b in beats]
    lines = []; missed = 0; measured = 0
    for i, b in enumerate(beats):
        t = times[i]; checks = b.get('checks') or {}
        what = str(b.get('what') or '').strip()
        name = f'{t:.2f} s{(" " + what) if what else ""}'
        if not checks:
            continue
        measured += 1
        if t > long_ + 0.05:
            missed += 1
            lines.append(f'{name}: MISSES, the clip is only {long_:.2f} s long (stretch it, or move the beat)')
            continue
        gap = [abs(t - times[j]) / 2 for j in (i - 1, i + 1) if 0 <= j < len(times) and times[j] != t]
        half = max(0.1, min([0.35] + gap))
        # Reaching something (a foot up, a hand by the head) counts anywhere
        # around the beat; a state (on the ground, still) has to be so AT it:
        # "lands at 0.8 s" is not missed because the foot was still coming down at 0.65.
        state, reach = {}, {}
        for p, terms in checks.items():
            ts = [x.strip() for x in (terms.split(',') if isinstance(terms, str) else terms) if x.strip()]
            st = [x for x in ts if x.lower() in _AVK_AT_THE_BEAT]
            rs = [x for x in ts if x.lower() not in _AVK_AT_THE_BEAT]
            if st: state[p] = ', '.join(st)
            if rs: reach[p] = ', '.join(rs)
        got = []
        if reach:
            got += _avk_measure(clip, reach, (max(0.0, t - half), min(long_, t + half)))
        if state:
            near = max(0.1, 2.0 / fps)
            got += _avk_measure(clip, state, (max(0.0, t - near), min(long_, t + near)), moment=True)
        bad = [r for r in got if not r[2]]
        if bad:
            missed += 1
            lines.append(f'{name}: MISSES ' + '; '.join(f'{p} {term}: {said}' for p, term, ok, said in bad) +
                         (' (passes: ' + ', '.join(f'{p} {term}' for p, term, ok, _ in got if ok) + ')' if len(bad) < len(got) else ''))
        else:
            lines.append(f'{name}: hits (' + ', '.join(f'{p} {term}' for p, term, _, _ in got) + ')')
    if measured:
        if missed:
            print(f'AVA_BEATS: "{clip}" misses {missed} of its {measured} agreed beats: ' + ' | '.join(lines))
        else:
            print(f'AVA_BEATS: "{clip}" hits all {measured} agreed beats.')
    return {'ok': not missed, 'measured': measured, 'missed': missed, 'lines': lines}
`;

export const CHECK_MOVE_SHORT =
  'CHECK EVERY MOVE against what it should do, then fix it until it passes: ava_check_move("Wave", hand_r="by the head, side to side"), ava_check_move("Kick", foot_r="off the ground, in front"), ava_check_move("Clap", hands="together"). ' +
  'A spin is the body\'s turn, so check it: ava_check_move("Spin Kick", body="spins", foot_r="off the ground, out to the side"). Terms: body turns / spins / faces back / still; hand above head / by the head / above shoulder / low / in front / behind / out to the side / across the body / near the hip, face or chest; foot off the ground / on the ground / in front / behind / out to the side; hips or head lower / higher / forward / back; any part side to side / up and down / forward and back / still; hands together / apart. ' +
  'A miss names the numbers: change those poses, make it again, check again. Only then look at it. The ready-made gestures check themselves.';
