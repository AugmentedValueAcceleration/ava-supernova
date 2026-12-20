/**
 * Seeing movement, inside Blender: ONE copy for Headless and MCP (Blender
 * animation plan, Phase 1, 16 Dec 2026).
 *
 * Ava only ever saw still pictures, so a lid that opened downwards through its
 * box looked finished: the script ran without an error. Now a clip that is new
 * or changed comes back as nine moments on one picture, with what moved
 * MEASURED, and with the faults a still picture can't show.
 *
 * CLIPS_PY finds clips, keeps them, and is safe in the person's own open
 * Blender: it reads, and what it adds for an export it takes off again.
 * MOTION_PY plays them. It changes poses and frames, so it only ever runs in a
 * Blender of our own, after the model is saved.
 *
 * Facts it is built on, tested in Blender 5.2.2 and 5.3.1:
 * - an action keeps its curves per slot, in channel bags; it has no curves itself
 * - a part without bones that has two clips exports only the one it is set to,
 *   unless the other is on an NLA track
 * - renaming a bone corrects the clip it is set to and the clips on NLA tracks;
 *   a clip on neither keeps the old name and silently breaks (re-tried 20 Dec)
 */

// prettier-ignore
export const BLENDER_CLIPS_PY = String.raw`
# ── Clips ────────────────────────────────────────────────────────────────────
_AVA_LOOPS = ('idle', 'walk', 'run', 'jog', 'sprint', 'spin', 'loop', 'cycle', 'hover', 'float', 'rotate', 'breath', 'swim', 'fly', 'crawl', 'sway', 'pulse', 'flicker', 'blink', 'bob')

def _ava_curves(action, slot=None):
    """The curves of a clip, for one slot or all of them."""
    out = []
    for layer in getattr(action, 'layers', ()):
        for strip in layer.strips:
            for bag in getattr(strip, 'channelbags', ()):
                if slot is None or bag.slot_handle == slot.handle:
                    out += list(bag.fcurves)
    return out

def _ava_movers():
    """Everything that can hold a clip: (it, the name to call it, what it is)."""
    out = []; seen = set()
    for o in bpy.context.scene.objects:
        out.append((o, o.name, 'object'))
        key = getattr(o.data, 'shape_keys', None) if o.data else None
        if key and key.name not in seen:
            seen.add(key.name); out.append((key, o.name, 'shape'))
    for m in bpy.data.materials:
        out.append((m, m.name, 'look'))
        if m.node_tree:
            out.append((m.node_tree, m.name, 'look'))
    return out

def _ava_resolves(thing, path):
    try:
        thing.path_resolve(path)
        return True
    except Exception:
        return False

def _ava_clips():
    """Every clip and who plays it. 'loose' means the part has another clip on
    at the moment, so nothing in Blender connects the two but their names."""
    clips = {}
    for a in bpy.data.actions:
        if hasattr(a, 'layers'):
            clips[a.name] = {'name': a.name, 'action': a, 'who': [], 'start': a.frame_range[0], 'end': a.frame_range[1]}
    def put(action, slot, thing, label, kind, loose, now):
        c = clips.get(action.name) if action else None
        if c and slot and not any(w['thing'] == thing for w in c['who']):
            c['who'].append({'thing': thing, 'slot': slot, 'label': label, 'kind': kind, 'loose': loose, 'now': now})
    movers = _ava_movers()
    for thing, label, kind in movers:
        ad = thing.animation_data
        if ad:
            put(ad.action, getattr(ad, 'action_slot', None), thing, label, kind, False, True)
            for t in ad.nla_tracks:
                for s in t.strips:
                    put(s.action, getattr(s, 'action_slot', None), thing, label, kind, False, False)
    for c in clips.values():
        for slot in c['action'].slots:
            if any(w['slot'].handle == slot.handle for w in c['who']):
                continue
            paths = [f.data_path for f in _ava_curves(c['action'], slot)]
            fits = [(t, l, k) for t, l, k in movers if getattr(t, 'id_type', '') == slot.target_id_type and paths]
            own = [m for m in fits if m[0].name == slot.name_display]
            if not own and any(p.startswith('pose.bones') for p in paths):
                own = [m for m in fits if any(p.startswith('pose.bones') and _ava_resolves(m[0], p) for p in paths)][:1]
            for t, l, k in own:
                put(c['action'], slot, t, l, k, True, False)
    return sorted(clips.values(), key=lambda c: c['name'].lower())

def _ava_is_loop(clip):
    import re
    # A clip ava_move made says whether it loops: its name is not asked again
    # (a Spin Kick is done once, 18 Dec 2026).
    if clip['action'] is not None and clip['action'].get('ava_move'):
        return bool(clip['action'].use_cyclic)
    words = re.findall(r'[a-z]+', re.sub(r'([a-z])([A-Z])', r'\1 \2', clip['name']).lower())
    return bool(getattr(clip['action'], 'use_cyclic', False)) or any(w == l or w == l + 's' or w == l + 'ing' for w in words for l in _AVA_LOOPS)

def _ava_clip_print(clip):
    """A fingerprint: the same until a key, a handle, the timing or who plays it changes."""
    import hashlib
    import numpy as np
    h = hashlib.sha256()
    h.update(repr((round(clip['start'], 3), round(clip['end'], 3), bool(getattr(clip['action'], 'use_cyclic', False)))).encode())
    for w in sorted(clip['who'], key=lambda w: (w['label'], w['kind'])):
        for c in sorted(_ava_curves(clip['action'], w['slot']), key=lambda c: (c.data_path, c.array_index)):
            h.update(repr((w['label'], c.data_path, c.array_index, c.mute, c.extrapolation, [m.type for m in c.modifiers], _ava_resolves(w['thing'], c.data_path))).encode())
            n = len(c.keyframe_points)
            for what in ('co', 'handle_left', 'handle_right'):
                a = np.empty(n * 2, dtype=np.float32); c.keyframe_points.foreach_get(what, a)
                h.update(np.round(a.astype(np.float64), 3).tobytes())
            h.update(''.join(k.interpolation[:3] for k in c.keyframe_points).encode())
    return h.hexdigest()[:24]

def _ava_clip_prints():
    return {c['name']: _ava_clip_print(c) for c in _ava_clips() if c['who'] and _ava_curves(c['action'])}

def _ava_clip_key(n):
    import re
    return re.sub(r'[^a-z0-9]+', '', str(n).lower())

def _ava_clips_changed(before):
    """The clips a step made or changed: new, or not as they were before it. A
    clip brought in from their own file (ava_bring_clip) is theirs, not made."""
    carried = {_ava_clip_key(n) for n in globals().get('_AVA_CARRIED', ())}
    return sorted(n for n, p in _ava_clip_prints().items()
                  if p != before.get(n) and not n.startswith('~') and _ava_clip_key(n) not in carried)

def _ava_clips_unbriefed(changed, agreed):
    """Of those, the ones with no agreed clip brief (a character's clips only).
    A version made beside an agreed clip to compare ("Swing Heavy" beside
    "Swing") is covered by that clip's brief."""
    ok = [_ava_clip_key(n) for n in agreed if _ava_clip_key(n)]
    return [n for n in changed if not any(_ava_clip_key(n).startswith(k) for k in ok)]

def _ava_motion_notes(look_dir):
    """What was known last time: every clip as it was ('now'), as Ava last saw it ('shown'), as its video has it ('videos')."""
    import json
    try:
        with open(os.path.join(look_dir, 'motion.json'), encoding='utf-8') as f:
            got = json.load(f)
        return {k: dict(got.get(k) or {}) for k in ('now', 'shown', 'videos')}
    except Exception:
        return {'now': {}, 'shown': {}, 'videos': {}}

def _ava_by_hand(look_dir):
    """Clips that are not as the last step left them: the person has tuned them."""
    was = _ava_motion_notes(look_dir)['now']
    return {n: p for n, p in _ava_clip_prints().items() if p != was.get(n)} if was else {}

def _ava_unseen(look_dir, asked):
    """What a step has left new or changed since she last saw it, as requests for a picture."""
    was = _ava_motion_notes(look_dir)['shown']
    have = {a.get('clip') for a in asked}
    new = [n for n, p in _ava_clip_prints().items() if p != was.get(n) and n not in have]
    return [{'kind': 'motion', 'clip': n, 'at': _AVA_ANGLES['three-quarter'], 'said': 'three-quarter', 'label': f'"{n}", three-quarter'} for n in new[:3]]

def _ava_keep_clips():
    """Blender throws away a clip nothing is set to when it saves. Keep every
    one that has keys; deleting a clip is for someone to choose."""
    _ava_glow_link()             # a new or freshly baked light follows the clips too
    for a in bpy.data.actions:
        if a.library is None and not a.use_fake_user and _ava_curves(a):
            a.use_fake_user = True

def _ava_range():
    sc = bpy.context.scene
    return [sc.frame_start, sc.frame_end]

def _ava_fit_timeline(was):
    """Play in Blender runs the length of the clips that are on, not to frame
    250. Only while the range is Blender's own or one set here: a range the
    person chose is left alone. was: the range before her script, which may
    have set one itself."""
    import math
    sc = bpy.context.scene
    if _ava_range() != was:
        sc['ava_timeline'] = _ava_range()
        return
    if was != [1, 250] and was != list(sc.get('ava_timeline', [])):
        return
    if any(not t.mute and len(t.strips) for m, _, _ in _ava_movers() if m.animation_data for t in m.animation_data.nla_tracks):
        return          # they are arranging clips on tracks: the length is theirs
    on = [c for c in _ava_clips() if any(w['now'] for w in c['who']) and c['end'] - c['start'] >= 1]
    if not on:
        return
    sc.frame_start = math.floor(min(c['start'] for c in on)); sc.frame_end = math.ceil(max(c['end'] for c in on))
    sc['ava_timeline'] = _ava_range()
    if not sc.frame_start <= sc.frame_current <= sc.frame_end:
        sc.frame_set(sc.frame_start)

class _AvaEveryClip:
    """While the .glb is written, every clip is on a quiet track of its part, or
    only the one each part is set to would be exported. Taken off afterwards."""
    def __enter__(self):
        self.tracks = []; self.made = []
        for c in _ava_clips():
            for w in c['who']:
                t = w['thing']
                if not w['loose'] or w['kind'] == 'look' or getattr(t, 'type', '') == 'ARMATURE':
                    continue        # a rig's clips are all exported already
                try:
                    if t.animation_data is None:
                        self.made.append(t)
                    ad = t.animation_data_create()
                    if ad.use_tweak_mode:
                        continue
                    track = ad.nla_tracks.new(); track.name = c['name']
                    self.tracks.append((t, track))
                    track.mute = True
                    track.strips.new(c['name'], int(c['start']), c['action']).action_slot = w['slot']
                except Exception as e:
                    print(f'The clip {c["name"]} could not be added to the export of {w["label"]}: {e}')
        return self
    def __exit__(self, *_):
        for t, track in self.tracks:
            try:
                t.animation_data.nla_tracks.remove(track)
            except Exception:
                pass
        for t in self.made:
            t.animation_data_clear()

def _ava_glb_clips(path):
    """What the exported file really holds: {clip: {the parts and bones it moves}}"""
    import json
    import struct
    with open(path, 'rb') as f:
        head = f.read(20)
        j = json.loads(f.read(struct.unpack('<I', head[12:16])[0]))
    return {a.get('name', ''): {j['nodes'][c['target']['node']].get('name', '') for c in a.get('channels', []) if 'node' in c['target']} for a in j.get('animations', [])}

def _ava_clip_report(glb):
    """(the clips in the exported file, what did not come along)"""
    said = []
    clips = [c for c in _ava_clips() if _ava_curves(c['action'])]
    if not clips:
        return [], said
    got = _ava_glb_clips(glb)
    for c in clips:
        if not c['who']:
            said.append(f'The clip "{c["name"]}" is not on any part, so it neither plays nor exports. Put it on one, or delete it.')
            continue
        moved = [w for w in c['who'] if w['kind'] != 'look']
        looks = sorted({w['label'] for w in c['who'] if w['kind'] == 'look'})
        if looks:
            said.append(f'The clip "{c["name"]}" changes a material ({", ".join(looks)}). That plays in Blender only: the .glb carries the movement of parts, bones and shape keys.')
        there = got.get(c['name'], set())
        lost = sorted({w['label'] for w in moved if not there or (getattr(w['thing'], 'type', '') != 'ARMATURE' and w['label'] not in there)
                       if w['kind'] != 'object' or getattr(w['thing'], 'type', '') not in ('CAMERA', 'LIGHT')})
        if lost:
            said.append(f'The clip "{c["name"]}" did not reach the .glb for {", ".join(lost)}. The part may be hidden, or its keys change nothing.')
    if any(c.data_path == '["glow"]' for a in bpy.data.actions for c in _ava_curves(a)):
        said.append('The lights change with the clips in Blender and in Unreal. The .glb has no place for that, so in the 3D view here they stay on.')
    return [n for n in got if n], said + _ava_set_notes()

def _ava_name_clashes():
    """A mesh and a bone with one name: the .fbx reaches Unreal and the part
    stands still, with no warning anywhere (tested in 5.9)."""
    shown = [o for o in bpy.context.scene.objects if _ava_shown(o)]
    meshes = {o.name.lower(): o.name for o in shown if o.type in _AVA_SOLIDS}
    return [f'A part and a bone are both called "{meshes[b.name.lower()]}" (the bone: "{b.name}" on {r.name}). In an .fbx that part will not move in Unreal, with no warning. '
            f'ava_rename_bone("{r.name}", "{b.name}", "{b.name}_bone") puts it right, in every clip.'
            for r in shown if r.type == 'ARMATURE' for b in r.data.bones if b.name.lower() in meshes]

def ava_rename_bone(rig, old, new):
    """Rename a bone in the rig, the weights and EVERY clip. Blender itself only
    corrects the clip the rig is set to, and leaves the others moving nothing."""
    r = bpy.data.objects.get(rig) if isinstance(rig, str) else rig
    if r is None or r.type != 'ARMATURE':
        raise ValueError(f'ava_rename_bone: {rig} is not a rig in this model')
    if old not in r.data.bones:
        raise ValueError(f'ava_rename_bone: {r.name} has no bone called "{old}". It has: ' + ', '.join(b.name for b in r.data.bones[:40]))
    if new in r.data.bones:
        raise ValueError(f'ava_rename_bone: {r.name} already has a bone called "{new}"')
    mine = [(c['action'], w['slot']) for c in _ava_clips() for w in c['who'] if w['thing'] == r]
    r.data.bones[old].name = new
    was = f'pose.bones["{bpy.utils.escape_identifier(old)}"]'; now = f'pose.bones["{bpy.utils.escape_identifier(new)}"]'
    n = 0
    for a, slot in mine:
        hit = False
        for c in _ava_curves(a, slot):
            if c.data_path.startswith(was):
                c.data_path = now + c.data_path[len(was):]
            hit = hit or c.data_path.startswith(now)
        n += hit
    print(f'AVA_RENAME_BONE: {old} is now {new} on {r.name}, with its weights and {n} clip{"" if n == 1 else "s"}')

def ava_show_motion(clip=None, angle='three-quarter', objects=None, frames=None, zoom=1.0, video=False):
    """Bring back nine moments of a clip on one picture, after this step. clip:
    its name (not needed when there is one). objects frames the picture on those
    parts; frames picks the moments, up to 9; video=True also makes an .mp4 of it
    in clips/, for sharing. A clip you changed comes back without asking."""
    have = [c for c in _ava_clips() if c['who'] and _ava_curves(c['action'])]
    names = [c['name'] for c in have]
    want = getattr(clip, 'name', clip)
    if want is None and len(names) == 1:
        want = names[0]
    if want not in names:
        raise ValueError((f'ava_show_motion: there is no clip called "{want}"' if want else 'ava_show_motion: say which clip') +
                         ('. The clips here: ' + ', '.join(names) if names else '. No part of this model has any keys yet'))
    parts = None
    if objects is not None:
        parts = [o if isinstance(o, str) else o.name for o in (objects if isinstance(objects, (list, tuple, set)) else [objects])]
        gone = [n for n in parts if n not in bpy.data.objects]
        if gone:
            raise ValueError(f'ava_show_motion: there is no object called {", ".join(gone)}')
    said, at = _ava_angle(angle)
    _ava_ask({'kind': 'motion', 'clip': want, 'at': at, 'said': said, 'objects': parts, 'zoom': max(0.2, float(zoom)), 'video': bool(video),
              'frames': sorted({int(f) for f in frames})[:9] if frames else None, 'label': f'"{want}", {said}'})
`;

// prettier-ignore
/**
 * One clip at a time: what every export and every measurement needs, so it goes
 * wherever the helpers go, their open Blender included. It was in MOTION_PY,
 * which is only for a Blender of our own, so a save in theirs could not write a
 * character's engine files (20 Dec 2026). Whoever plays a clip in their Blender
 * puts it all back with home().
 */
export const BLENDER_STAGE_PY = String.raw`
# ── One clip at a time ───────────────────────────────────────────────────────
class _AvmStage:
    """One clip at a time, from the same resting pose an engine starts from."""
    def __init__(self):
        sc = bpy.context.scene
        self.fps = sc.render.fps / (sc.render.fps_base or 1.0)
        self.movers = [(t, l, k) for t, l, k in _ava_movers()]
        self.basis = [(o, o.matrix_basis.copy()) for o in sc.objects]
        self.values = [(b, b.value) for t, _, k in self.movers if k == 'shape' for b in t.key_blocks]
        self.frame = (sc.frame_current, sc.frame_subframe)
        self.poses = [(b, b.matrix_basis.copy()) for o in sc.objects if o.type == 'ARMATURE' for b in o.pose.bones]
        self.had = [(t, t.animation_data.action, t.animation_data.action_slot, t.animation_data.use_nla) for t, _, _ in self.movers if t.animation_data]

    def home(self):
        """Everything as it was before the first clip: in MCP this is their own
        open Blender, and it is saved straight after."""
        for t, act, slot, nla in self.had:
            ad = t.animation_data
            if ad:
                ad.action = act
                if act is not None and slot is not None:
                    ad.action_slot = slot
                ad.use_nla = nla
        for o, m in self.basis:
            o.matrix_basis = m
        for b, m in self.poses:
            b.matrix_basis = m
        for b, v in self.values:
            b.value = v
        bpy.context.scene.frame_set(self.frame[0], subframe=self.frame[1])

    def play(self, clip):
        for t, _, _ in self.movers:
            ad = t.animation_data
            if ad:
                ad.use_nla = False
                ad.action = None
        for o, m in self.basis:
            o.matrix_basis = m
            if o.type == 'ARMATURE':
                for b in o.pose.bones:
                    b.matrix_basis.identity()
        for b, v in self.values:
            b.value = v
        for w in clip['who']:
            ad = w['thing'].animation_data_create()
            ad.action = clip['action']; ad.action_slot = w['slot']

    @staticmethod
    def at(frame):
        import math
        bpy.context.scene.frame_set(int(math.floor(frame)), subframe=float(frame - math.floor(frame)))

def _avm_frames(clip, most):
    """Whole frames from the first to the last; every one when there is room."""
    import math
    a, b = math.ceil(clip['start'] - 1e-4), math.floor(clip['end'] + 1e-4)
    n = b - a + 1
    if n <= 1:
        return [a]
    step = max(1, math.ceil(n / most))
    out = list(range(a, b + 1, step))
    return out if out[-1] == b else out + [b]

def _avm_moments(clip, n=9):
    """The first and last frame, the keys (where poses are), then the widest gaps between."""
    import math
    a, b = math.ceil(clip['start'] - 1e-4), math.floor(clip['end'] + 1e-4)
    if b - a + 1 <= n:
        return list(range(a, b + 1))
    keys = sorted({round(k.co.x) for w in clip['who'] for c in _ava_curves(clip['action'], w['slot']) for k in c.keyframe_points if a < k.co.x < b})
    got = {a, b}
    if len(keys) <= n - 2:
        got |= set(keys)
    while len(got) < n:
        s = sorted(got)
        gap, at = max((y - x, x) for x, y in zip(s, s[1:]))
        if gap < 2:
            break
        got.add(at + gap // 2)
    return sorted(got)

def _avm_m(v):
    return f'{v:.2f} m' if abs(v) >= 0.1 else f'{v * 100:.1f} cm' if abs(v) >= 0.01 else f'{v * 1000:.1f} mm'
`;

// prettier-ignore
export const BLENDER_MOTION_PY = String.raw`
# ── Playing a clip: only in a Blender of our own, after saving ───────────────
_AVM_BENDS = ('ARMATURE', 'LATTICE', 'CURVE', 'HOOK', 'MESH_DEFORM', 'SURFACE_DEFORM', 'CLOTH', 'SOFT_BODY', 'NODES', 'SHRINKWRAP',
              'SIMPLE_DEFORM', 'WAVE', 'DISPLACE', 'CAST', 'WARP', 'CORRECTIVE_SMOOTH', 'BUILD', 'OCEAN', 'FLUID', 'EXPLODE', 'BOOLEAN')

class _AvmPart:
    """Points followed through a clip: the same spots on the surface every frame."""
    def __init__(self, o, deps):
        import numpy as np
        self.o = o; self.name = o.name
        self.bends = any(m.type in _AVM_BENDS and m.show_viewport for m in o.modifiers) or bool(getattr(o.data, 'shape_keys', None))
        ev = o.evaluated_get(deps); me = ev.to_mesh()
        me.calc_loop_triangles()
        self.count = len(me.vertices)
        co = self._co(me)
        tris = np.empty(len(me.loop_triangles) * 3, dtype=np.int32); me.loop_triangles.foreach_get('vertices', tris)
        self.tris = tris.reshape(-1, 3)
        edges = np.empty(len(me.loops), dtype=np.int32); me.loops.foreach_get('edge_index', edges)
        self.closed = len(edges) > 0 and bool((np.bincount(edges, minlength=len(me.edges)) == 2).all())
        rng = np.random.default_rng(7)
        ends = {int(f(co[:, i])) for i in range(3) for f in (np.argmin, np.argmax)}
        some = rng.choice(self.count, min(self.count, 120), replace=False)
        v = np.array(sorted(ends | {int(x) for x in some}))
        idx = [np.stack([v, v, v], 1)]; wt = [np.tile([1.0, 0, 0], (len(v), 1))]
        if len(self.tris):
            p = co[self.tris]
            area = np.linalg.norm(np.cross(p[:, 1] - p[:, 0], p[:, 2] - p[:, 0]), axis=1)
            if area.sum() > 0:
                pick = rng.choice(len(area), 160, p=area / area.sum())
                r = np.sort(rng.random((160, 2)), axis=1)
                idx.append(self.tris[pick]); wt.append(np.stack([r[:, 0], r[:, 1] - r[:, 0], 1 - r[:, 1]], 1))
        self.idx = np.concatenate(idx); self.wt = np.concatenate(wt)
        self.local = self._pick(co); self.co = co
        self.path = []; self.mats = {}; self.shapes = {}
        self.ok = True
        ev.to_mesh_clear()

    @staticmethod
    def _co(me):
        import numpy as np
        a = np.empty(len(me.vertices) * 3, dtype=np.float32); me.vertices.foreach_get('co', a)
        return a.reshape(-1, 3).astype(np.float64)

    def _pick(self, co):
        return (co[self.idx] * self.wt[:, :, None]).sum(1)

    def read(self, deps, frame, whole):
        import numpy as np
        ev = self.o.evaluated_get(deps)
        m = np.array(ev.matrix_world)
        pts = self.local
        if self.bends:
            me = ev.to_mesh()
            if me is None or len(me.vertices) != self.count:
                self.ok = False         # its points come and go, so they can't be followed
            else:
                co = self._co(me); pts = self._pick(co)
                if whole:
                    self.shapes[frame] = co
            ev.to_mesh_clear()
        self.mats[frame] = m
        self.path.append(pts @ m[:3, :3].T + m[:3, 3])

def _avm_turns(P):
    """How the points turn as a solid: (degrees from the start, degrees turned in all, axis, frame index of the most)"""
    import numpy as np
    A = P[0] - P[0].mean(0)
    B = P - P.mean(1, keepdims=True)
    H = np.einsum('ki,fkj->fij', A, B)
    U, _, Vt = np.linalg.svd(H)
    d = np.sign(np.linalg.det(np.einsum('fji,fkj->fik', Vt, U)))
    D = np.tile(np.eye(3), (len(P), 1, 1)); D[:, 2, 2] = np.where(d == 0, 1, d)
    R = np.einsum('fji,fjk,flk->fil', Vt, D, U)
    def angle(M):
        return np.degrees(np.arccos(np.clip((np.trace(M, axis1=1, axis2=2) - 1) / 2, -1, 1)))
    away = angle(R)
    S = np.einsum('fij,fkj->fik', R[1:], R[:-1])
    turn = angle(S)
    ax = np.stack([S[:, 2, 1] - S[:, 1, 2], S[:, 0, 2] - S[:, 2, 0], S[:, 1, 0] - S[:, 0, 1]], 1)
    n = np.linalg.norm(ax, axis=1, keepdims=True); ax = np.divide(ax, n, out=np.zeros_like(ax), where=n > 1e-9)
    if not len(turn) or turn.max() < 1e-3:
        return 0.0, 0.0, '', 0, turn
    main = ax[int(turn.argmax())]
    total = abs(float((turn * np.sign(ax @ main)).sum()))
    i = int(np.abs(main).argmax())
    named = ('X', 'Y', 'Z')[i] if abs(main[i]) > 0.95 else ''
    return float(away.max()), total, named, int(away.argmax()), turn

def _avm_depth(points, part, frame, tree, inverse, scale, least):
    """How far the deepest of these points is inside a closed part."""
    from mathutils import Vector
    import numpy as np
    p = points @ inverse[:3, :3].T + inverse[:3, 3]
    lo, hi = tree['lo'], tree['hi']
    p = p[((p > lo) & (p < hi)).all(1)]
    deep = 0.0
    way = Vector((0.5377, 0.3189, 0.7806))
    for q in p:
        v = Vector(q)
        at, _, _, dist = tree['bvh'].find_nearest(v)
        if at is None or dist * scale <= max(deep, least):
            continue
        hits = 0; o = v.copy()
        for _ in range(64):
            h, _, _, far = tree['bvh'].ray_cast(o, way)
            if h is None:
                break
            hits += 1; o = h + way * 1e-6 * max(1.0, float(np.abs(hi).max()))
        if hits % 2:
            deep = dist * scale
    return deep

def _avm_crossings(parts, moving, frames, size, until):
    """Parts that go into each other during the clip, further than they already were at its start."""
    import time
    import numpy as np
    from mathutils.bvhtree import BVHTree
    least = size * 0.012
    solid = [p for p in parts if p.ok and p.closed and len(p.tris) <= 60000]
    trees = {}
    def tree(p, f):
        k = (p.name, f if p.bends else None)
        if k not in trees:
            co = p.shapes.get(f) if p.bends else p.co
            if co is None:
                return None
            trees[k] = {'bvh': BVHTree.FromPolygons(co.tolist(), p.tris.tolist(), all_triangles=True), 'lo': co.min(0), 'hi': co.max(0)}
        return trees[k]
    found = {}; late = False
    for f, i in frames:
        for b in solid:
            for a in parts:
                if a is b or not a.ok or (a.name not in moving and b.name not in moving):
                    continue
                if time.time() > until:
                    late = True
                    break
                t = tree(b, f)
                m = b.mats[f]
                scale = abs(np.linalg.det(m[:3, :3])) ** (1 / 3)
                if t is None or scale < 1e-9:
                    continue
                d = _avm_depth(a.path[i], b, f, t, np.linalg.inv(m), scale, least)
                found.setdefault(tuple(sorted((a.name, b.name))), {}).setdefault(f, 0.0)
                k = found[tuple(sorted((a.name, b.name)))]
                k[f] = max(k[f], d)
    first = frames[0][0]
    out = []
    for (a, b), by in found.items():
        f = max(by, key=by.get)
        if by[f] > by.get(first, 0.0) + least:
            out.append((by[f], a, b, f))
    return sorted(out, reverse=True), late, sorted(p.name for p in parts if p.ok and not p.closed and p.name in moving)

def _avm_feet(clip, rigs, tracks, frames, loop, said):
    """Feet that slide while they are on the ground."""
    import re
    import numpy as np
    for r in rigs:
        names = [b for b in tracks.get(r.name, {}) if not re.search(r'ctrl|control|pole|ik[_.]?(target|goal)|^ik|^mch|^org', b, re.I)]
        # Helper bones (Unreal's ankle_fwd / ankle_bck, twist and corrective
        # bones) hang off the calf and rightly move while the foot is planted.
        names = [b for b in names if not re.search(r'fwd|bck|twist|corr|helper|bend', b, re.I)]
        feet = [b for b in names if re.search(r'foot|ankle', b, re.I)] or [b for b in names if re.search(r'toe|ball', b, re.I)]
        if not feet or len(frames) < 6:
            continue
        every = np.array([tracks[r.name][b] for b in names])             # bone, frame, (head, tail), xyz
        tall = float(every[:, 0, :, 2].max() - every[:, 0, :, 2].min()) or 1.0
        body = every.mean((0, 2))
        travels = np.linalg.norm(body[-1, :2] - body[0, :2]) > 0.1 * tall
        runs = []
        for b in feet:
            # The foot with its toes: whichever point is lowest is the one on the
            # ground (a heel coming up rolls the foot over the ball, which stays).
            bone = r.data.bones.get(b)
            toes = [c.name for c in bone.children if c.name in tracks[r.name] and re.search(r'toe|ball', c.name, re.I)] if bone else []
            t = np.concatenate([np.array(tracks[r.name][x]) for x in [b] + toes], axis=1); low = t[:, :, 2].argmin(1)
            p = t[np.arange(len(t)), low]
            # On the ground: as low as it stands at rest (a foot only near its
            # own lowest, as in a fall through the air, is not down).
            ends = [e for x in [b] + toes for bb in [r.data.bones.get(x)] if bb for e in (bb.head_local, bb.tail_local)]
            floor = min((r.matrix_world @ e).z for e in ends) if ends else p[:, 2].min()
            down = p[:, 2] < min(floor, p[:, 2].min()) + 0.02 * tall
            # The end that is on the ground: a heel coming up rolls the foot
            # over the ball, and the ankle rightly moves while the ball stays.
            v = np.diff(t[:, :, :2], axis=0)[np.arange(len(t) - 1), low[:-1]]
            runs.append((b, down[:-1] & down[1:], v))
        steps = np.concatenate([v[d] for _, d, v in runs]) if runs else np.zeros((0, 2))
        walking = bool(re.search(r'walk|run|jog|sprint|strafe', clip['name'], re.I))
        with_ground = np.zeros(2) if travels or not walking or not len(steps) else np.median(steps, axis=0)
        slid = []
        for b, d, v in runs:
            far = best = 0.0; at = 0
            for i in range(len(d)):
                step = float(np.linalg.norm(v[i] - with_ground))
                # Faster than 2% of the body a frame is a foot swinging low past
                # the floor, not one sliding on it (Epic's walks skim the floor).
                far = far + step if d[i] and step < 0.02 * tall else 0.0
                if far > best:
                    best, at = far, i + 1
            if best > 0.05 * tall:
                slid.append(f'{b} {_avm_m(best)} by frame {frames[at]}')
        if slid:
            said.append('A foot slides while it is on the ground: ' + '; '.join(slid[:4]) + '.')

def _avm_limbs(r):
    """A character Ava fitted or adopted: the bones the joint checks read. For
    each arm, the way its elbow bends, in the upper arm's own frame (a forearm
    folds toward the front of a hanging arm), so a twisted upper arm carries it
    along. None for any other rig."""
    from mathutils import Vector
    if 'ava_skeleton' not in r:
        return None
    try:
        R = _avc_info(r)['roles']
    except Exception:
        return None
    B = r.data.bones; has = lambda *n: all(x and x in B for x in n)
    front = Vector((0, -1, 0))
    out = {'arms': [], 'legs': [], 'roles': R, 'along': {}, 'turns': [], 'joints': []}
    for S in 'LR':
        a, b, c = R.get(f'upper_arm.{S}'), R.get(f'lower_arm.{S}'), R.get(f'hand.{S}')
        if has(a, b, c):
            k = (B[b].head_local - B[a].head_local).normalized().cross(front)
            if k.length > 0.2:
                out['arms'].append((S, a, b, c, B[a].matrix_local.to_3x3().inverted() @ k.normalized()))
                out['along'][b] = B[b].matrix_local.to_3x3().inverted() @ (B[c].head_local - B[b].head_local)
            if a == (B[b].parent.name if B[b].parent else None):
                # The forearm's turn: each bone from elbow to wrist, and how it lies at rest from its middle.
                ax = (B[c].head_local - B[b].head_local).normalized()
                tw = [n for n, t in _avc_twists(r, {'roles': R}).get(b, []) if B[n].parent.name == b]
                out['turns'].append((S, [a, b] + tw + [c], ax, _avp_rest_roll(r, R, S)))
        t, k, f = R.get(f'thigh.{S}'), R.get(f'calf.{S}'), R.get(f'foot.{S}')
        if has(t, k, f):
            out['legs'].append((S, t, k, f))
            out['along'][k] = B[k].matrix_local.to_3x3().inverted() @ (B[f].head_local - B[k].head_local)
    # Every joint a limb can be wrung at: the bones either side, the limb's line at rest.
    for S in 'LR':
        for what, above, at, below in (('shoulder', None, 'upper_arm', 'lower_arm'), ('hip', 'hips', 'thigh', 'calf'),
                                       ('knee', f'thigh.{S}', 'calf', 'foot'), ('ankle', f'calf.{S}', 'foot', None)):
            b = R.get(f'{at}.{S}'); n = R.get(f'{below}.{S}') if below else None
            a = R.get(above) if above else (B[b].parent.name if has(b) and B[b].parent else None)
            if has(a, b) and (n is None or has(n)):
                line = (B[n].head_local - B[b].head_local) if n else (B[b].head_local - B[a].head_local)
                if line.length > 1e-6:
                    out['joints'].append((S, what, [a, b], line.normalized()))
    return out

# How far each joint turns a limb about its own length before the skin wrings, in
# degrees, and what to do about it. Moves that look right, measured on Quinn 20 Dec
# 2026: shoulder at most 85, hip 30, knee 0, ankle 30; a person's hip goes about 45.
_AVM_WRUNG = {
    'shoulder': (100, 'the upper arm is turned further than a shoulder goes: bring the elbow round (CTRL_elbow), or the hand less far'),
    'hip': (50, 'the thigh is turned further than a hip goes: turn the body with it (body turn), or the foot or the hips less'),
    'knee': (45, 'a knee only bends: the turn belongs at the hip, with the knee target (CTRL_knee) brought round with the foot'),
    'ankle': (50, 'a foot hardly turns on its shin: bring the knee round with it (CTRL_knee), or turn the foot less'),
}

def _avm_turns_along(ev, r, chain, ax):
    """How far each bone of an arm turns on the one before it about the forearm's
    length (a bend is not a turn), in degrees, from the elbow to the wrist."""
    import math
    B = r.data.bones
    T = [ev.pose.bones[n].matrix.to_3x3().normalized() @ B[n].matrix_local.to_3x3().inverted() for n in chain]
    out = []
    for a, b in zip(T, T[1:]):
        q = (a.inverted() @ b).to_quaternion()
        v = math.degrees(2 * math.atan2(q.x * ax.x + q.y * ax.y + q.z * ax.z, q.w))
        out.append((v + 180.0) % 360.0 - 180.0)
    return out

def _avm_joints(rigs, tracks, limbs, axes, frames, wrong):
    """What a body cannot do, on a character: a knee bending backwards (or a
    thigh turned round to fake it, judged against the hips), an elbow bending
    past straight the wrong way (judged against its upper arm), a hand passing
    inside the body. The mesh is one part, so it never passes through itself
    for the parts check; these are read from its bones."""
    import numpy as np
    side = {'L': 'left', 'R': 'right'}
    for r in rigs:
        L = limbs.get(r.name)
        if not L:
            continue
        T = {b: np.array(v)[:, 0] for b, v in tracks[r.name].items()}      # bone heads, frame by frame
        # The shin and the forearm as their own bones carry them (the knee-to-ankle
        # and elbow-to-wrist line at rest, turned with the bone): the foot and the
        # hand are pinned to their controls, so the wrist alone misses a turned
        # forearm, and an Unreal bone's tail does not point at the next joint.
        V = {b: np.array(axes[r.name][('v', b)]) for b in L['along']}
        R = L['roles']; said = []
        def bent(u, f):
            c = np.einsum('ij,ij->i', u, f) / (np.linalg.norm(u, axis=1) * np.linalg.norm(f, axis=1) + 1e-9)
            return np.degrees(np.arccos(np.clip(c, -1, 1)))
        def first(bad, deg):
            i = int(np.argmax(bad)); worst = int(np.argmax(np.where(bad, deg, -1)))
            return f'from frame {frames[i]} (worst {deg[worst]:.0f} degrees at frame {frames[worst]})'
        rate = bpy.context.scene.render.fps / (bpy.context.scene.render.fps_base or 1.0)
        def held(bad):
            """Only where it lasts a tenth of a second: a limb passing through on its way is not wrung."""
            out = np.zeros(len(bad), dtype=bool); i = 0
            while i < len(bad):
                j = i
                while j < len(bad) and bad[j]:
                    j += 1
                if j > i and (frames[j - 1] - frames[i] + 1 >= rate / 10 or len(frames) < 4):
                    out[i:j] = True
                i = max(j, i + 1)
            return out
        if all(R.get(f'thigh.{S}') in T for S in 'LR'):
            Lp = T[R['thigh.L']] - T[R['thigh.R']]; Lp /= np.linalg.norm(Lp, axis=1, keepdims=True) + 1e-9
            for S, t, k, f in L['legs']:
                u, v = T[k] - T[t], V[k]; n = np.cross(u, v); deg = bent(u, v)
                bad = (deg > 15) & (np.einsum('ij,ij->i', n, Lp) / (np.linalg.norm(n, axis=1) + 1e-9) < -0.3)
                if bad.any():
                    said.append(f'The {side[S]} knee bends backwards {first(bad, deg)}: a knee only bends forward. Its target (CTRL_knee_{S.lower()}) is behind the leg there, or the thigh is turned round')
        for S, a, b, c, _ in L['arms']:
            u, v = T[b] - T[a], V[b]; n = np.cross(u, v); deg = bent(u, v)
            K = np.array(axes[r.name][('k', a)])
            bad = (deg > 12) & (np.einsum('ij,ij->i', n, K) / (np.linalg.norm(n, axis=1) + 1e-9) < -0.3)
            if bad.any():
                said.append(f'The {side[S]} elbow bends the wrong way {first(bad, deg)}: the forearm goes past straight, backwards')
        # The forearm wrung: its turn all in one place (20 Dec 2026: 135 degrees at
        # the elbow, seen first in Unreal, for only the bend was measured).
        for S, chain, ax, rest_roll in L['turns']:
            steps = np.unwrap(np.radians(np.array(axes[r.name][('t', S)])), axis=0)      # frame by frame, joint by joint
            steps = np.degrees(steps - np.round(steps[:1] / (2 * np.pi)) * 2 * np.pi)
            some = len(chain) > 3
            at_elbow, at_wrist = np.abs(steps[:, 0]), np.abs(steps[:, -1])
            least = 45 if some else 90
            for what, deg in (('elbow', at_elbow), ('wrist', at_wrist)):
                bad = held(deg > least)
                if bad.any():
                    said.append(f'The {side[S]} forearm is wrung at the {what} {first(bad, deg)}: ' + ('an elbow only bends' if what == 'elbow' else 'a wrist hardly turns') +
                                (f', and the turn belongs along the forearm, on its twist bones ({", ".join(chain[2:-1])})' if some else ', and this skeleton has no twist bones to share the turn: turn the palm less'))
            if rest_roll is not None:
                deg = np.abs(steps.sum(1) + rest_roll)
                bad = held(deg > 110)         # 90, and room for a wrist that settles
                if bad.any():
                    said.append(f'The {side[S]} palm is turned further than an arm can {first(bad, deg)} from its middle, and a forearm goes about 90 each way: turn it less, or let the shoulder bring the elbow round')
        for S, what, _, _ in L['joints']:
            least, why = _AVM_WRUNG[what]; deg = np.abs(np.array(axes[r.name][('j', S, what)]))
            bad = held(deg > least)
            if bad.any():
                said.append(f'The {side[S]} {what} is wrung {first(bad, deg)}: {why}')
        top = R.get('neck') or R.get('head'); hips = R.get('hips')
        if top in T and hips in T and all(R.get(f'upper_arm.{S}') in T for S in 'LR'):
            wide = float(np.linalg.norm(T[R['upper_arm.L']][0] - T[R['upper_arm.R']][0]))
            p0, p1 = T[hips], T[top]; d = p1 - p0
            for S in 'LR':
                h = R.get(f'hand.{S}')
                if h not in T:
                    continue
                w = np.clip(np.einsum('ij,ij->i', T[h] - p0, d) / (np.einsum('ij,ij->i', d, d) + 1e-9), 0, 1)
                gap = np.linalg.norm(T[h] - (p0 + w[:, None] * d), axis=1)
                inside = gap < 0.3 * wide
                if inside.any():
                    i = int(np.argmax(inside))
                    said.append(f'The {side[S]} hand goes inside the body at frame {frames[i]} ({_avm_m(float(gap.min()))} from its middle)')
        wrong.extend(said)

def _avm_look_over(stage, clip, shown, until):
    """Play a clip through and measure it. Returns (what moved, what looks wrong)."""
    import re
    import time
    import numpy as np
    act = clip['action']; name = clip['name']; fps = stage.fps
    wrong = []
    curves = [(w, c) for w in clip['who'] for c in _ava_curves(act, w['slot'])]
    missing = sorted({(re.match(r'pose\.bones\["(.+?)"\]', c.data_path) or [None, c.data_path])[1] + f' on {w["label"]}' for w, c in curves if not _ava_resolves(w['thing'], c.data_path)})
    if missing:
        wrong.append('It has keys for something that is not there (renamed or deleted?): ' + ', '.join(missing[:6]) + '. Those keys move nothing.')
    keyed = sorted({k.co.x for _, c in curves for k in c.keyframe_points})
    if len(keyed) < 2:
        wrong.append('It has ' + ('no keys' if not keyed else 'keys at one moment only') + ', so nothing moves.')
    stage.play(clip)
    frames = _avm_frames(clip, 240)
    stage.at(frames[0])
    deps = bpy.context.evaluated_depsgraph_get()
    parts = []
    for o in shown:
        if o.type == 'MESH':
            try:
                parts.append(_AvmPart(o, deps))
            except Exception:
                pass
    if not parts:
        return f'"{name}": there is no solid part to watch.', wrong
    rigs = [w['thing'] for w in clip['who'] if getattr(w['thing'], 'type', '') == 'ARMATURE']
    tracks = {r.name: {b.name: [] for b in r.pose.bones} for r in rigs}
    limbs = {r.name: _avm_limbs(r) for r in rigs}
    axes = {r.name: {('k', a): [] for _, a, _, _, _ in (limbs[r.name] or {}).get('arms', [])} for r in rigs}
    for r in rigs:
        axes[r.name].update({('v', b): [] for b in (limbs[r.name] or {}).get('along', {})})
        axes[r.name].update({('t', t[0]): [] for t in (limbs[r.name] or {}).get('turns', [])})
        axes[r.name].update({('j', j[0], j[1]): [] for j in (limbs[r.name] or {}).get('joints', [])})
    check = set(_avm_frames(clip, 13))
    began = time.time(); i = 0
    while i < len(frames):
        f = frames[i]
        stage.at(f)
        deps = bpy.context.evaluated_depsgraph_get()
        for p in parts:
            p.read(deps, f, f in check)
        for r in rigs:
            ev = r.evaluated_get(deps)
            for b in ev.pose.bones:
                tracks[r.name][b.name].append((tuple(ev.matrix_world @ b.head), tuple(ev.matrix_world @ b.tail)))
            for _, a, _, _, k in (limbs[r.name] or {}).get('arms', []):
                axes[r.name][('k', a)].append(tuple(ev.matrix_world.to_3x3() @ ev.pose.bones[a].matrix.to_3x3() @ k))
            for b, w in (limbs[r.name] or {}).get('along', {}).items():
                axes[r.name][('v', b)].append(tuple(ev.matrix_world.to_3x3() @ ev.pose.bones[b].matrix.to_3x3() @ w))
            for S, chain, ax, _ in (limbs[r.name] or {}).get('turns', []):
                axes[r.name][('t', S)].append(_avm_turns_along(ev, r, chain, ax))
            for S, what, chain, ax in (limbs[r.name] or {}).get('joints', []):
                axes[r.name][('j', S, what)].append(_avm_turns_along(ev, r, chain, ax)[0])
        i += 1
        if i == 3 and len(frames) > 6:      # a heavy model: fewer frames, and the last one still
            left = max(1.0, (until - time.time()) * 0.6)
            can = int(left / max(1e-4, (time.time() - began) / 3))
            if can < len(frames) - 3:
                rest = frames[3:]; jump = max(2, -(-len(rest) // max(4, can)))
                frames = frames[:3] + [x for x in rest if x in check or (x - rest[0]) % jump == 0 or x == rest[-1]]
    every = all(b - a == 1 for a, b in zip(frames, frames[1:]))
    paths = {p.name: np.array(p.path) for p in parts if p.ok}
    if not paths:
        return f'"{name}": its parts change their points as they play, so it could not be measured. Judge it by the picture.', wrong
    first = np.concatenate([P[0] for P in paths.values()])
    size = float(np.linalg.norm(first.max(0) - first.min(0))) or 1.0
    tiny = size * 0.002
    gone = {n: np.linalg.norm(P - P[0], axis=2).max() for n, P in paths.items()}
    moving = {n for n, d in gone.items() if d > tiny}
    lines = []; spins = []
    for n in sorted(moving, key=lambda n: -gone[n]):
        P = paths[n]; bits = []
        away, total, axis, at, turn = _avm_turns(P)
        about = f' about {axis}' if axis else ''
        if total > 185:
            bits.append(f'turns {total:.0f}°{about} in all'); spins.append((n, total, turn))
        elif away > 1:
            bits.append(f'turns {away:.0f}°{about}' + (f' by frame {frames[at]}' if at < len(frames) - 1 else '') + (' and comes back' if total < away * 0.1 else ''))
        c = P.mean(1) - P[0].mean(0); far = int(np.linalg.norm(c, axis=1).argmax())
        if np.linalg.norm(c[far]) > tiny * 2 and total <= 185:
            way = [(c[far][0], 'right', 'left'), (c[far][1], 'back', 'forward'), (c[far][2], 'up', 'down')]
            go = [f'{_avm_m(abs(v))} {p if v > 0 else q}' for v, p, q in way if abs(v) > max(tiny, np.abs(c[far]).max() * 0.1)]
            bits.append(f'its middle goes {", ".join(go)}' + (f' by frame {frames[far]}' if far < len(frames) - 1 else ''))
        top = P[:, :, 2].max(1); t = int(np.abs(top - top[0]).argmax())
        if abs(top[t] - top[0]) > tiny * 2:
            bits.append(f'its top starts at {_avm_m(top[0])}, is at {_avm_m(top[t])} at frame {frames[t]}' + (f' and ends at {_avm_m(top[-1])}' if t < len(frames) - 1 else ''))
        if not bits:
            bits.append('changes shape')
        lines.append(f'{n} ' + ', '.join(bits))
    still = sorted(set(paths) - moving)
    secs = (frames[-1] - frames[0]) / fps
    loop = _ava_is_loop(clip)
    ends = max((np.linalg.norm(paths[n][-1] - paths[n][0], axis=1).max() for n in moving), default=0.0)
    fact = f'"{name}": frames {frames[0]} to {frames[-1]}, {secs:.2f} s at {fps:g} a second. '
    fact += ('. '.join(lines[:6]) + (f'. {len(lines) - 6} more parts move' if len(lines) > 6 else '') + '. ') if lines else 'Nothing moves. '
    if lines and still:
        fact += f'Still all through: {", ".join(still[:6])}' + (f' and {len(still) - 6} more' if len(still) > 6 else '') + '. '
    if lines:
        fact += 'It ends where it starts' if ends <= size * 0.01 else f'It ends {_avm_m(ends)} from where it starts'
        fact += ', and it is a loop.' if loop else '.'

    if not moving:
        if not missing and len(keyed) >= 2:
            turned = [b for r in rigs for b, t in tracks[r.name].items() if np.abs(np.array(t) - np.array(t[0])).max() > tiny]
            wrong.append(f'It has keys but no part moves. {"These bones move, and no part follows them: " + ", ".join(turned[:6]) + ". Check the weights or what is parented to them." if turned else "Every key holds the same value."}')
        return fact, wrong
    plain = [r for r in rigs if not any(b.constraints for b in r.pose.bones)]
    for r in plain:
        held = {g.name for o in shown if o.type == 'MESH' and any(m.type == 'ARMATURE' and m.object == r for m in o.modifiers) for g in o.vertex_groups}
        held |= {o.parent_bone for o in shown if o.parent == r and o.parent_type == 'BONE'}
        idle = [b.name for b in r.pose.bones if any(c.data_path.startswith(f'pose.bones["{bpy.utils.escape_identifier(b.name)}"]') for w, c in curves if w['thing'] == r)
                and np.abs(np.array(tracks[r.name][b.name]) - np.array(tracks[r.name][b.name][0])).max() > tiny
                and not ({b.name} | {k.name for k in b.children_recursive}) & held]
        if idle:
            wrong.append(f'These bones move and no part follows them: {", ".join(idle[:6])}.')

    if loop:
        shift = np.median(np.concatenate([paths[n][-1] - paths[n][0] for n in paths]), axis=0); shift[2] = 0
        rest = max(np.linalg.norm(paths[n][-1] - paths[n][0] - shift, axis=1).max() for n in moving)
        if ends > size * 0.01:
            if np.linalg.norm(shift) > size * 0.05 and rest <= size * 0.01:
                wrong.append(f'It travels {_avm_m(float(np.linalg.norm(shift)))}, so on the spot it jumps back each time round. Right only if the engine moves the character by it (root motion).')
            else:
                worst = max(moving, key=lambda n: np.linalg.norm(paths[n][-1] - paths[n][0], axis=1).max())
                wrong.append(f'It jumps when it loops: {worst} ends {_avm_m(ends)} from where it starts. Make the last pose the same as the first.')
        else:
            stall = [n for n, total, turn in spins if total > 350 and len(turn) > 5 and max(turn[0], turn[-1]) < 0.4 * turn.mean()]
            if stall:
                wrong.append(f'{", ".join(stall[:4])} slows to a stop each time round instead of turning steadily. LINEAR keys keep it even.')
    if every and len(frames) > 4:
        pops = []
        for n in moving:
            s = np.linalg.norm(np.diff(paths[n], axis=0), axis=2).max(1)
            for k in range(len(s)):
                near = max([s[j] for j in (k - 1, k + 1) if 0 <= j < len(s)])
                if s[k] > size * 0.05 and s[k] > 4 * max(near, tiny):
                    pops.append((s[k], f'{n} {_avm_m(s[k])} between frames {frames[k]} and {frames[k + 1]}'))
        if pops:
            wrong.append('A sudden jump in one frame: ' + '; '.join(t for _, t in sorted(pops, reverse=True)[:4]) + '. Fine for something that snaps; otherwise give it frames to get there.')
    lows = {n: P[:, :, 2].min(1) for n, P in paths.items()}
    ground = min(l[0] for l in lows.values())
    if abs(ground) < size * 0.02:           # it stands on the floor, so the floor means something
        n = min(lows, key=lambda n: lows[n].min()); k = int(lows[n].argmin())
        if lows[n][k] < ground - max(size * 0.01, 0.0005):
            wrong.append(f'{n} goes {_avm_m(float(-lows[n][k]))} through the floor at frame {frames[k]}.')
    _avm_feet(clip, rigs, tracks, frames, loop, wrong)
    _avm_joints(rigs, tracks, limbs, axes, frames, wrong)
    if len(parts) > 1:
        at = [(f, k) for k, f in enumerate(frames) if f in check]
        hits, late, open_ones = _avm_crossings([p for p in parts if p.ok], moving, at, size, until)
        if hits:
            wrong.append('Parts pass through each other: ' + '; '.join(f'{a} and {b}, {_avm_m(d)} deep at frame {f}' for d, a, b, f in hits[:4]) + (f'; and {len(hits) - 4} more' if len(hits) > 4 else '') + '.')
        if late:
            wrong.append('Not every part was checked for passing through another: there are too many. Look closely at the ones that meet.')
        elif open_ones:
            wrong.append(f'These moving parts have open edges, so only what goes into the closed parts could be checked: {", ".join(open_ones[:6])}.')
    return fact, wrong

def _avm_strip(studio, stage, clip, look, shown, folder, file):
    """Nine moments, one fixed camera, read left to right and down."""
    import numpy as np
    picks = look.get('frames') or _avm_moments(clip)
    named = [bpy.data.objects[n] for n in look.get('objects') or [] if n in bpy.data.objects]
    focus = [p for o in named for p in ([o] if o.type in _AVL_SOLID else [k for k in o.children_recursive if k.type in _AVL_SOLID])] or shown
    stage.play(clip)
    pts = []
    for f in picks:
        stage.at(f); pts += _avl_points(focus)
    cols = 3 if len(picks) > 4 else 2 if len(picks) > 1 else 1
    rows = -(-len(picks) // cols)
    c = {3: 340, 2: 511, 1: 720}[cols]; gap = 2
    page = np.full((rows * (c + gap) - gap, cols * (c + gap) - gap, 4), 0.0, dtype=np.float32); page[..., 3] = 1
    for i, f in enumerate(picks):
        stage.at(f)
        a = _avl_card(studio.shot(pts, look['at'], c, c, look.get('zoom', 1.0)))
        _avl_write(a, f'{f}  {(f - picks[0] if look.get("frames") is None else f - clip["start"]) / stage.fps:.2f}s')
        y, x = (i // cols) * (c + gap), (i % cols) * (c + gap)
        page[y:y + c, x:x + c] = a
    _avl_save(page, os.path.join(folder, file))
    return picks, pts

def _avm_film(studio, path, a, b, size):
    """Frames a to b through the camera studio.shot last placed, on an even dark
    background, as an .mp4 for sharing."""
    sc = studio.sc; r = sc.render
    was = (r.image_settings.file_format, r.film_transparent, sc.world, sc.frame_start, sc.frame_end, sc.frame_step, r.resolution_x, r.resolution_y)
    w = sc.world.copy(); sc.world = w
    nt = w.node_tree
    back = next(n for n in nt.nodes if n.type == 'BACKGROUND'); end = next(n for n in nt.nodes if n.type == 'OUTPUT_WORLD')
    dark = nt.nodes.new('ShaderNodeBackground'); dark.inputs['Color'].default_value = (0.024, 0.024, 0.028, 1)
    mix = nt.nodes.new('ShaderNodeMixShader'); ray = nt.nodes.new('ShaderNodeLightPath')
    nt.links.new(ray.outputs['Is Camera Ray'], mix.inputs[0]); nt.links.new(back.outputs[0], mix.inputs[1]); nt.links.new(dark.outputs[0], mix.inputs[2])
    nt.links.new(mix.outputs[0], end.inputs['Surface'])
    os.makedirs(os.path.dirname(path), exist_ok=True)
    try:
        if hasattr(r.image_settings, 'media_type'):
            r.image_settings.media_type = 'VIDEO'
        r.image_settings.file_format = 'FFMPEG'
        r.ffmpeg.format = 'MPEG4'; r.ffmpeg.codec = 'H264'; r.ffmpeg.constant_rate_factor = 'HIGH'
        r.ffmpeg.audio_codec = 'NONE'
        r.film_transparent = False; r.resolution_x = r.resolution_y = size
        sc.frame_start, sc.frame_end, sc.frame_step = a, b, 1
        r.use_file_extension = True
        r.filepath = path
        bpy.ops.render.render(animation=True)
    finally:
        if hasattr(r.image_settings, 'media_type'):
            r.image_settings.media_type = 'IMAGE'
        r.image_settings.file_format = was[0]; r.image_settings.color_mode = 'RGBA'
        r.film_transparent = was[1]; sc.world = was[2]
        sc.frame_start, sc.frame_end, sc.frame_step = was[3], was[4], was[5]
        r.resolution_x, r.resolution_y = was[6], was[7]
        bpy.data.worlds.remove(w)
    if not os.path.exists(path):
        raise RuntimeError('Blender did not write it')

def _avm_video(studio, stage, clip, look, pts, asset_dir):
    """An .mp4 for sharing, on an even dark background."""
    import re
    a, b = int(clip['start']), int(clip['end'])
    if b - a > 600:
        raise RuntimeError(f'it is {b - a + 1} frames long, and 600 is the most for a video here')
    studio.shot(pts, look['at'], 16, 16, look.get('zoom', 1.0))      # puts the camera where the strip has it
    file = (re.sub(r'[^A-Za-z0-9]+', '-', clip['name']).strip('-') or 'clip') + '.mp4'
    _avm_film(studio, os.path.join(asset_dir, 'clips', file), a, b, 1080)
    return 'clips/' + file

def _avm_take(studio, folder, clips, asked, shown, auto, out):
    """Every clip asked for, and with auto every clip that is new or changed since she last saw it."""
    import json
    import time
    notes = _ava_motion_notes(folder)
    clips = [c for c in clips if c['who'] and _ava_curves(c['action'])]
    prints = {c['name']: _ava_clip_print(c) for c in clips}
    try:
        _avp_cards(studio, clips, shown, os.path.dirname(folder), prints, out)
    except Exception as e:
        out['warnings'].append(f'The Library cards for the animations could not be made: {e}.')
    if not clips and not asked:
        return
    by = {c['name']: c for c in clips}
    jobs = [a for a in asked if a['clip'] in by]
    for a in asked:
        if a['clip'] not in by:
            out['warnings'].append(f'No picture of the clip "{a["clip"]}": it is not in the model any more.')
    if auto:
        have = {a['clip'] for a in jobs}
        new = [n for n in prints if prints[n] != notes['shown'].get(n) and n not in have]
        jobs += [{'clip': n, 'at': _AVA_ANGLES['three-quarter'], 'said': 'three-quarter', 'label': f'"{n}", three-quarter'} for n in new[:3]]
        if new[3:]:
            out['motion'].append(f'Also new or changed, and not shown yet: {", ".join(new[3:])}. They come with your next step, or ask with ava_show_motion().')
    same = [n for n in prints if n not in {a['clip'] for a in jobs}] if auto else []
    stage = _AvmStage()
    until = time.time() + 45
    measured = set()
    for k, a in enumerate(jobs):
        c = by[a['clip']]; n = a['clip']
        if n not in measured:
            measured.add(n)
            try:
                fact, wrong = _avm_look_over(stage, c, shown, min(until, time.time() + 20))
                out['motion'].append(fact); out['checks'] += [f'The clip "{n}": {w}' for w in wrong]
            except Exception as e:
                out['warnings'].append(f'The clip "{n}" could not be measured: {e}.')
        file = f'motion{k + 1}.png'
        try:
            picks, pts = _avm_strip(studio, stage, c, a, shown, folder, file)
            out['looks'].append({'file': file, 'label': f'the clip {a["label"]}: frames {", ".join(str(f) for f in picks)}, left to right and down'})
            notes['shown'][n] = prints[n]
            if a.get('video'):
                made = _avm_video(studio, stage, c, a, pts, os.path.dirname(folder))
                out['files'].append(made); notes['videos'][n] = prints[n]
        except Exception as e:
            out['warnings'].append(f'No {"video" if a.get("video") and notes["shown"].get(n) == prints[n] else "picture"} of the clip "{n}": {e}.')
    if same:
        out['motion'].append(f'As you last saw {"it" if len(same) == 1 else "them"}: {", ".join(same)}.')
    old = [n for n, p in notes['videos'].items() if p != prints.get(n)]
    if auto and old:
        out['warnings'].append(f'The video of {", ".join(old)} in clips/ shows the movement from before it changed. If they still want it, make it again with ava_show_motion(..., video=True).')
    notes['now'] = prints
    notes['shown'] = {n: p for n, p in notes['shown'].items() if n in prints}
    with open(os.path.join(folder, 'motion.json'), 'w', encoding='utf-8') as f:
        json.dump(notes, f)
`;

/**
 * The old way to reach a clip's curves, straight on the action, is gone from
 * Blender 5. It is what years of examples show, so when a script stops on it
 * the report says what to write instead.
 */
export const CURVES_HOW = 'An action has no curves or groups of its own any more: they belong to a slot. ' +
  'from bpy_extras import anim_utils; ad = obj.animation_data; bag = anim_utils.action_get_channelbag_for_slot(ad.action, ad.action_slot); then bag.fcurves.';

export const oldAnimationCode = (error: string): string | null =>
  (/'Action' object has no attribute '(fcurves|groups|id_root)'/.test(error) ? CURVES_HOW : null);

/** How to make and change a clip in the Blender that is installed. Run in a test, so it stays true. */
export const CLIP_HOW = `import bpy, math
o = bpy.data.objects["Blade"]
fps = bpy.context.scene.render.fps
act = bpy.data.actions.new("Spin")            # the clip's name is the action's name
act.use_cyclic = True                         # only on a clip that loops
o.animation_data_create().action = act        # the first key gives the part its own slot
o.rotation_mode = "XYZ"
for t, turn in ((0, 0), (2, 360)):            # seconds, degrees: few keys, so it can be tuned
    o.rotation_euler.z = math.radians(turn)
    o.keyframe_insert("rotation_euler", index=2, frame=1 + t * fps)
from bpy_extras import anim_utils
bag = anim_utils.action_get_channelbag_for_slot(act, o.animation_data.action_slot)
for c in bag.fcurves:
    for k in c.keyframe_points:
        k.interpolation = "LINEAR"            # an even turn; BEZIER eases in and out`;

/** What both tools tell her about movement; the room's guidance has the rest. */
export const CLIPS_SHORT =
  'MOVEMENT: a part that moves gets a bone, then a clip. ava_bone("Lid", opens="up", at="back bottom") puts it on one at its hinge and proves which way is open, so PLUS always opens it; opens="front" for a door, slides="front" for a drawer, axis="X", opens="front" for a wheel. ' +
  'ava_clip("Open", {"Latch": [(0, 0), (0.15, 30)], "Lid": [(0.1, 0), (0.9, 100)]}, glow=[(0.1, 0), (0.7, 1)]) is (seconds, degrees or metres), weight added at the end of each move; glow warms every light on the model. ava_clip("Close", reverse="Open", seconds=0.6); follows="Open" starts a clip where that one ends; loop=True; ava_clip("Open", seconds=1.4) alone changes its length and keeps their tuning. ' +
  'For Unreal the file in unreal/ then has the mesh, LODs and every clip in one. ' +
  'For anything else a clip is an action with a clear name, made with keyframe_insert. One that is new or changed comes back by itself as nine moments on one picture, with what moved measured. ' +
  'ava_show_motion("Open", angle="right") shows it from another side, objects="Lid" closer, frames=[1, 4, 8] at those moments; video=True also writes an .mp4 to clips/ for sharing. ' +
  'Several parts in one clip: give each part the same action, then key it, and each gets its own slot. ' +
  'ava_rename_bone("Rig", "lid", "lid_bone") renames a bone in every clip; renaming it yourself breaks all but one. ' +
  CURVES_HOW;
