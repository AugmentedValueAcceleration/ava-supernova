/**
 * Characters, inside Blender: a real game skeleton fitted to a body, light
 * controls to pose it, skinning, a bend check, and the file Unreal wants
 * (Blender animation plan, Phase 3, 17 Dec 2026). ONE copy, for Headless and
 * MCP; comes with game-py.ts, after rig-py.ts.
 *
 * The skeleton always comes from a real file on their own computer: their own
 * Unreal (exported once and kept in the skeletons folder) or their own game.
 * Our code carries only facts: names, parents and what each bone does
 * (skeleton-facts.ts). No positions or shapes of anyone else's are shipped.
 *
 * Measured in scratch (17 Dec 2026), and the reasons for what follows:
 *  - Unreal's "root" arrives in Blender as the armature OBJECT, not a bone,
 *    and a FBX written back from it lands on Epic's own skeleton to 0.000 cm.
 *    A .glb lands at 1/100 the size, so characters go to Unreal as .fbx.
 *  - Moving every joint while keeping each bone's turn survives a FBX
 *    round trip to 0.0015 in the matrix and 0.3 mm in place, so the bones keep
 *    the template's exact orientations and only their places are fitted.
 *  - In Blender the left and right bones of an Unreal skeleton point opposite
 *    ways along their length, so its bones cannot carry IK themselves: a clean
 *    hidden chain does the IK, and the skeleton's own bones copy it exactly
 *    through a target bone that shares their resting place (MCH_ and TGT_).
 *  - ik_hand_l / ik_foot_l and friends rest exactly on hand_l / foot_l.
 *  - Elbows sit 53.5 to 56% of the way from shoulder to wrist on every body
 *    tried; wrists are found by the narrowest girth, not by a share.
 *
 * Needs game-py.ts's and rig-py.ts's helpers in scope, and SKELETONS_DIR.
 */

import { SKELETON_FACTS_JSON } from './skeleton-facts.js';

// prettier-ignore
export const BLENDER_CHARACTER_PY = String.raw`
# ── Characters: a real skeleton, fitted ──────────────────────────────────────
import json as _avc_json
_AVC_FACTS = _avc_json.loads(r'''${SKELETON_FACTS_JSON}''')
_AVC_BODY = ('hips', 'spine', 'chest', 'upper_chest', 'neck', 'head')
_AVC_LIMB = ('shoulder', 'upper_arm', 'lower_arm', 'hand', 'thigh', 'calf', 'foot', 'toes')
_AVC_NEEDED = ('hips', 'spine', 'head', 'upper_arm.L', 'lower_arm.L', 'hand.L', 'thigh.L', 'calf.L', 'foot.L',
               'upper_arm.R', 'lower_arm.R', 'hand.R', 'thigh.R', 'calf.R', 'foot.R')
_AVC_SAID = {'hips': 'hips', 'spine': 'spine', 'chest': 'chest', 'upper_chest': 'upper chest', 'neck': 'neck', 'head': 'head',
             'shoulder': 'shoulder', 'upper_arm': 'shoulder joint', 'lower_arm': 'elbow', 'hand': 'wrist',
             'thigh': 'hip joint', 'calf': 'knee', 'foot': 'ankle', 'toes': 'ball of the foot'}
_AVC_KINDS = {'ue5': 'Unreal 5 (Manny / Quinn)', 'ue4': 'Unreal 4 Mannequin', 'uefn': 'UEFN Mannequin', 'metahuman': 'MetaHuman body',
              'godot': "Godot's humanoid", 'unity': "Unity's humanoid", 'rigify': 'Rigify (deform bones)', 'own': 'their own'}
_AVC_TOOLS = ('CTRL_', 'MCH_', 'TGT_')

def _avc_side(name):
    """'l', 'r' or None, from the usual ways of writing a side."""
    n = name
    low = n.lower()
    for l, r in (('_l', '_r'), ('.l', '.r'), ('-l', '-r'), (' l', ' r')):
        if low.endswith(l):
            return 'l'
        if low.endswith(r):
            return 'r'
    for l, r in (('left', 'right'), ('l_', 'r_'), ('l.', 'r.')):
        if low.startswith(l):
            return 'l'
        if low.startswith(r):
            return 'r'
    if 'left' in low:
        return 'l'
    if 'right' in low:
        return 'r'
    return None

def _avc_other_side(name):
    """The same bone on the other side, or None."""
    import re
    for a, b in (('_l', '_r'), ('_L', '_R'), ('.L', '.R'), ('.l', '.r'), ('-L', '-R'), ('-l', '-r')):
        if name.endswith(a):
            return name[:-len(a)] + b
        if name.endswith(b):
            return name[:-len(b)] + a
    for a, b in (('Left', 'Right'), ('left', 'right'), ('LEFT', 'RIGHT')):
        if a in name:
            return name.replace(a, b, 1)
        if b in name:
            return name.replace(b, a, 1)
    m = re.match(r'^([LlRr])([_.])', name)
    if m:
        return {'L': 'R', 'R': 'L', 'l': 'r', 'r': 'l'}[m.group(1)] + name[1:]
    return None

def _avc_full_roles(kind):
    out = {}
    for role, bone in _AVC_FACTS['roles'][kind].items():
        out[role] = bone
        if role.endswith('.L'):
            out[role[:-2] + '.R'] = _avc_other_side(bone)
    return out

def _avc_guess_roles(names):
    """Roles by the shape of the names, for a skeleton of their own."""
    import re
    low = {re.sub(r'^(mixamorig[0-9]*:|bip0?1[ _]?|def-|b_|bn_|j_)', '', n.lower()): n for n in names}
    words = {'hips': r'^(pelvis|hips?|root_?hips?)$', 'spine': r'^(spine|spine_?0?1|spine\.?001|torso)$',
             'chest': r'^(chest|spine_?0?2|spine1)$', 'neck': r'^(neck|neck_?0?1)$', 'head': r'^head$',
             'shoulder': r'(clavicle|shoulder)', 'upper_arm': r'(upper_?arm|upperarm|arm_?upper|^arm[._ ]?[lr]?$)',
             'lower_arm': r'(lower_?arm|forearm|fore_?arm|lowerarm)', 'hand': r'^(.*[^a-z])?hand([^a-z].*)?$',
             'thigh': r'(thigh|upper_?leg|upleg)', 'calf': r'(calf|shin|lower_?leg|^leg[._ ]?[lr]?$)',
             'foot': r'^(.*[^a-z])?foot([^a-z].*)?$', 'toes': r'(toe|ball)'}
    out = {}
    for role, pat in words.items():
        hits = [n for k, n in low.items() if re.search(pat, k) and 'twist' not in k and 'ik' not in k.split('_')[:1] and 'corrective' not in k
                and not any(w in k for w in ('index', 'middle', 'ring', 'pinky', 'thumb', 'little'))]
        if role in _AVC_BODY:
            hits = [n for n in hits if _avc_side(n) is None]
            if hits:
                out[role] = min(hits, key=len)
        else:
            for s, S in (('l', 'L'), ('r', 'R')):
                own = [n for n in hits if _avc_side(n) == s]
                if own:
                    out[f'{role}.{S}'] = min(own, key=len)
    return out

def _avc_identify(names):
    """(kind, how sure 0..1, roles) for a set of bone names."""
    have = set(names)
    best = ('own', 0.0, {})
    for kind in _AVC_FACTS['roles']:
        roles = _avc_full_roles(kind)
        hit = [r for r in _AVC_NEEDED if roles.get(r) in have]
        sure = len(hit) / len(_AVC_NEEDED)
        if sure > best[1]:
            best = (kind, sure, {r: b for r, b in roles.items() if b in have})
    kind, sure, roles = best
    if sure >= 0.99 and kind in ('ue5', 'uefn', 'metahuman', 'ue4'):
        # The Unreal family shares names: tell them apart by what else is there.
        if len(have) >= 300 or any(m in have for m in _AVC_FACTS['metahuman']['marks']):
            kind = 'metahuman'
        elif 'props_root' in have or 'attach' in have:
            kind = 'uefn'
        elif 'spine_05' in have:
            kind = 'ue5'
        else:
            kind = 'ue4'
        roles = {r: b for r, b in _avc_full_roles(kind).items() if b in have}
    if sure < 0.99:
        guess = _avc_guess_roles(names)
        if sum(1 for r in _AVC_NEEDED if r in guess) > sure * len(_AVC_NEEDED):
            kind, roles = 'own', guess
            sure = sum(1 for r in _AVC_NEEDED if r in guess) / len(_AVC_NEEDED)
    return kind, sure, roles

def _avc_known_match(kind, names):
    """How the bones compare with the known list for that skeleton: (missing, extra)."""
    lists = {'ue5': _AVC_FACTS['bones']['ue5'], 'ue4': _AVC_FACTS['bones']['ue4'], 'uefn': _AVC_FACTS['bones']['uefn']}
    if kind not in lists:
        return None
    want = {n for n, _ in lists[kind]} - {'root'}
    have = set(names) - {'root'}
    return sorted(want - have), sorted(have - want)

def _avc_files():
    """The skeleton files they have: [(path, kind or None, where it came from)]."""
    out = []
    if not SKELETONS_DIR or not os.path.isdir(SKELETONS_DIR):
        return out
    for f in sorted(os.listdir(SKELETONS_DIR)):
        if f.lower().endswith(('.fbx', '.glb', '.gltf')):
            p = os.path.join(SKELETONS_DIR, f); note = {}
            side = os.path.splitext(p)[0] + '.json'
            if os.path.exists(side):
                try:
                    with open(side, encoding='utf-8') as fh:
                        note = _avc_json.load(fh)
                except Exception:
                    note = {}
            out.append((p, note.get('kind'), note.get('from', '')))
    return out

def _avc_file_for(skeleton):
    """The file for a skeleton they named: a kind ('ue5'), or a file's name."""
    files = _avc_files()
    s = str(skeleton).lower()
    for p, kind, _ in files:
        stem = os.path.splitext(os.path.basename(p))[0].lower()
        if s in (stem, os.path.basename(p).lower()):
            return p, kind
    for p, kind, _ in files:
        if kind == s:
            return p, kind
    have = ', '.join(f'{os.path.basename(p)} ({_AVC_KINDS.get(k, "not identified")})' for p, k, _ in files) or 'none yet'
    raise ValueError(f'There is no "{skeleton}" skeleton in their skeletons folder (they have: {have}). Skeletons come from their own computer: '
                     'design_get_skeleton fetches one from their own Unreal, or reads a file from their own game')

def _avc_import(path):
    """Read a skeleton file into the scene, settled in metres with nothing above
    it (Unreal's arrives under a 1/100 empty, its bones in centimetres).
    Returns (rig, meshes, everything it added, the body's points)."""
    from mathutils import Matrix
    before = set(bpy.data.objects)
    acts = set(bpy.data.actions)
    low = path.lower()
    if low.endswith('.fbx'):
        bpy.ops.import_scene.fbx(filepath=path)
    else:
        bpy.ops.import_scene.gltf(filepath=path)
    # A take that came inside the skeleton file is not a clip she made (the clip-brief check).
    globals().setdefault('_AVA_CARRIED', set()).update(a.name for a in bpy.data.actions if a not in acts)
    came = [o for o in bpy.data.objects if o not in before]
    rigs = [o for o in came if o.type == 'ARMATURE']
    if not rigs:
        for o in came:
            bpy.data.objects.remove(o)
        raise ValueError(f'{os.path.basename(path)} has no skeleton in it')
    rig = max(rigs, key=lambda r: len(r.data.bones))
    meshes = [o for o in came if o.type == 'MESH' and any(m.type == 'ARMATURE' and m.object == rig for m in o.modifiers)]
    bpy.context.view_layer.update()
    pts = _avc_points(meshes, evaluated=False) if meshes else None
    _avc_home(rig, meshes)
    return rig, meshes, came, pts

def _avc_home(rig, meshes):
    """The rig in metres with nothing above it, and the body it moves where it
    was in the world: in the rig's own space, its shape and skinning untouched."""
    from mathutils import Matrix
    bpy.context.view_layer.update()
    world = rig.matrix_world.copy()
    if rig.parent is not None or any(abs(world[i][j] - (1 if i == j else 0)) > 1e-6 for i in range(4) for j in range(4)):
        # The body hangs on the rig: where it is in the world is kept while the
        # rig is settled, so it stays the size it was (Manny came in 100 times
        # too big without this, 17 Dec 2026).
        held = {o: o.matrix_world.copy() for o in meshes}
        rig.parent = None
        rig.data.transform(world)
        rig.matrix_world = Matrix.Identity(4)
        bpy.context.view_layer.update()
        for o, w in held.items():
            o.matrix_world = w
        bpy.context.view_layer.update()
    for o in meshes:
        w = o.matrix_world.copy()
        o.parent = None
        o.data.transform(w); o.matrix_world = Matrix.Identity(4)
        o.parent = rig; o.matrix_parent_inverse = Matrix.Identity(4)
    bpy.context.view_layer.update()

def _avc_points(objects, evaluated=True):
    """Every vertex of these objects, in the world, as an array."""
    import numpy as np
    deps = bpy.context.evaluated_depsgraph_get()
    pts = []
    for o in objects:
        ev = o.evaluated_get(deps) if evaluated else o
        me = ev.to_mesh() if evaluated else o.data
        a = np.empty(len(me.vertices) * 3, dtype=np.float64); me.vertices.foreach_get('co', a)
        a = a.reshape(-1, 3)
        m = np.array(o.matrix_world)
        pts.append(a @ m[:3, :3].T + m[:3, 3])
        if evaluated:
            ev.to_mesh_clear()
    return np.concatenate(pts) if pts else np.zeros((0, 3))

def _avc_heads(rig):
    import numpy as np
    m = rig.matrix_world
    return {b.name: np.array(m @ b.head_local) for b in rig.data.bones}

def _avc_kids(rig):
    k = {b.name: [c.name for c in b.children] for b in rig.data.bones}
    return k

def _avc_under(rig, name):
    """The bone and everything below it."""
    out = []; todo = [name]
    kids = _avc_kids(rig)
    while todo:
        n = todo.pop()
        if n in kids:
            out.append(n); todo += kids[n]
    return set(out)

def _avc_pose_facts(rig, roles):
    """Facing, arm angle and height from the bones alone."""
    import math
    h = _avc_heads(rig)
    out = {}
    if 'hand.L' in roles and 'hand.R' in roles:
        dx = h[roles['hand.L']][0] - h[roles['hand.R']][0]
        out['facing'] = 'front' if dx > 0 else 'back'
    if 'upper_arm.L' in roles and 'lower_arm.L' in roles:
        v = h[roles['lower_arm.L']] - h[roles['upper_arm.L']]
        out['arm_deg'] = math.degrees(math.atan2(-v[2], math.hypot(v[0], v[1])))
    if 'head' in roles:
        out['head_z'] = float(h[roles['head']][2])
    return out

def _avc_pose_word(deg):
    if deg is None:
        return ''
    if abs(deg) < 12:
        return f'a T-pose (arms {deg:.0f} degrees below level)'
    if deg < 70:
        return f'an A-pose (arms {deg:.0f} degrees below level)'
    return f'arms down ({deg:.0f} degrees below level)'

def ava_skeleton(src=None):
    """Read a skeleton and say what it is: the rig in the scene, or a file from
    their skeletons folder ("ue5", or the file's name). Says which known skeleton
    it matches, its size, which way it faces, its pose (A or T), its root and IK
    bones, and how it maps onto Godot's and Unity's humanoid."""
    import numpy as np
    made = []
    try:
        if src is None:
            rig = _ava_rig()
            if rig is None:
                files = _avc_files()
                print('AVA_SKELETON: there is no rig in the scene. Skeleton files they have: ' +
                      (', '.join(f'{os.path.basename(p)} ({_AVC_KINDS.get(k, "not identified")}{", " + w if w else ""})' for p, k, w in files) or 'none yet; design_get_skeleton fetches one'))
                return None
            meshes = [o for o in bpy.context.scene.objects if o.type == 'MESH' and any(m.type == 'ARMATURE' and m.object == rig for m in o.modifiers)]
            pts = _avc_points(meshes) if meshes else None
            where = f'the rig "{rig.name}"'
        else:
            path, _ = _avc_file_for(src) if not os.path.isabs(str(src)) else (src, None)
            rig, meshes, made, pts = _avc_import(path)
            where = os.path.basename(path)
        names = [b.name for b in rig.data.bones if not b.name.startswith(_AVC_TOOLS)]
        kind, sure, roles = _avc_identify(names)
        said = [f'{where}: {len(names)} bones']
        if sure >= 0.99 and kind != 'own':
            said.append(f'it is {_AVC_KINDS[kind]}')
            match = _avc_known_match(kind, names)
            if match:
                miss, extra = match
                if miss or extra:
                    said.append(f'next to the known list it is missing {len(miss)} ({", ".join(miss[:6])}{"..." if len(miss) > 6 else ""}) and has {len(extra)} more ({", ".join(extra[:6])}{"..." if len(extra) > 6 else ""})')
                else:
                    said.append('every bone name and parent of the known list is there')
        else:
            missing = [r for r in _AVC_NEEDED if r not in roles]
            said.append(f'it is not one of the skeletons known here; from its names, {len(_AVC_NEEDED) - len(missing)} of the {len(_AVC_NEEDED)} main bones were found'
                        + (f' (not found: {", ".join(missing)})' if missing else ''))
        top = [b.name for b in rig.data.bones if b.parent is None]
        if any(n.lower() == 'root' for n in top):
            said.append('its root is a bone called root')
        elif kind in ('ue5', 'ue4', 'uefn', 'metahuman'):
            said.append(f'its root is the rig object itself ("{rig.name}"), which is how Unreal\'s root bone arrives in Blender')
        ik = [n for n in names if n.lower().startswith('ik_')]
        if ik:
            said.append(f'IK bones: {", ".join(ik)}')
        if pts is not None and len(pts):
            lo, hi = pts[:, 2].min(), pts[:, 2].max()
            said.append(f'the body in it is {hi - lo:.2f} m tall')
        f = _avc_pose_facts(rig, roles)
        if 'facing' in f:
            said.append('it faces the front (-Y), its left on +X' if f['facing'] == 'front' else 'it faces the BACK (+Y): turn it to face -Y before fitting')
        if f.get('arm_deg') is not None:
            said.append('it stands in ' + _avc_pose_word(f['arm_deg']))
        s = rig.matrix_world.to_scale()
        if src is None and any(abs(x - 1) > 1e-3 for x in s):
            said.append(f'the rig object is scaled ({s.x:.3g}); apply it before exporting')
        if meshes:
            held = set()
            for o in meshes:
                gi = {g.index: g.name for g in o.vertex_groups}
                for v in o.data.vertices:
                    for g in v.groups:
                        if g.weight > 1e-3 and g.group in gi:
                            held.add(gi[g.group])
            main = [roles[r] for r in ('upper_arm.L', 'lower_arm.L', 'thigh.L', 'calf.L') if r in roles]
            bare = [b for b in main if b not in held]
            if bare:
                said.append(f'{", ".join(bare)} carry no skin in it (twist and corrective bones do that job)')
        if roles:
            godot = [r for r in _AVC_FACTS['required']['godot']]
            needed = {'Hips': 'hips', 'Spine': 'spine', 'Head': 'head'}
            for S, s in (('Left', 'L'), ('Right', 'R')):
                needed.update({f'{S}Shoulder': f'shoulder.{s}', f'{S}UpperArm': f'upper_arm.{s}', f'{S}LowerArm': f'lower_arm.{s}', f'{S}Hand': f'hand.{s}',
                               f'{S}UpperLeg': f'thigh.{s}', f'{S}LowerLeg': f'calf.{s}', f'{S}Foot': f'foot.{s}'})
            gone = [g for g in godot if needed.get(g) not in roles]
            said.append("every bone Godot's and Unity's humanoid needs has a match" if not gone else f"for Godot's humanoid it has no match for {', '.join(gone)}")
        print('AVA_SKELETON: ' + '; '.join(said))
        return {'kind': kind, 'bones': len(names), 'roles': roles, **f}
    finally:
        for o in made:
            try:
                d = o.data if o.type in ('MESH', 'ARMATURE') else None
                bpy.data.objects.remove(o)
                if d is not None and d.users == 0:
                    (bpy.data.meshes if isinstance(d, bpy.types.Mesh) else bpy.data.armatures).remove(d)
            except ReferenceError:
                pass

# ── Fitting a skeleton to a body ─────────────────────────────────────────────

def _avc_marks(V):
    """Where the crotch, armpit, neck, fingertip, toe and heel are on a body
    standing on its feet, facing -Y, centred on x = 0."""
    import numpy as np
    lo, hi = V[:, 2].min(), V[:, 2].max(); H = hi - lo; z = V[:, 2] - lo
    mid = V[(np.abs(V[:, 0]) < 0.012 * H) & (z < 0.65 * H)]
    crotch = (mid[:, 2].min() - lo) if len(mid) else 0.47 * H
    L = V[V[:, 0] > 0]; zl = L[:, 2] - lo
    arm = None
    for zz in np.arange(crotch + 0.05 * H, 0.9 * H, 0.004 * H):
        s = np.sort(L[np.abs(zl - zz) < 0.004 * H][:, 0])
        if len(s) < 4:
            continue
        g = np.diff(s); i = g.argmax()
        if g[i] > 0.012 * H and 0.06 * H < s[i] < 0.2 * H and zz < 0.8 * H:
            arm = (zz, s[i])
    armpit, torso_x = arm if arm else (0.75 * H, 0.12 * H)
    best = (1e9, 0.85 * H)
    for zz in np.arange(armpit + 0.03 * H, 0.95 * H, 0.004 * H):
        s = V[(np.abs(z - zz) < 0.004 * H) & (np.abs(V[:, 0]) < torso_x)]
        if len(s) < 4:
            continue
        wd = s[:, 0].max() - s[:, 0].min()
        if wd < best[0]:
            best = (wd, zz)
    neck = best[1]
    tip = V[V[:, 0].argmax()]
    feet = V[(z < 0.06 * H) & (V[:, 0] > 0)]
    toe = feet[:, 1].min() if len(feet) else -0.05 * H
    heel = feet[:, 1].max() if len(feet) else 0.05 * H
    knee = V[(np.abs(z - 0.27 * H) < 0.01 * H) & (V[:, 0] > 0)]
    legx = knee[:, 0].mean() if len(knee) else 0.06 * H
    def width(zz):
        s = V[(np.abs(z - zz) < 0.006 * H) & (np.abs(V[:, 0]) < torso_x)]
        if len(s) < 3:
            return 0.2 * H, 0.12 * H, 0.0
        return s[:, 0].max() - s[:, 0].min(), s[:, 1].max() - s[:, 1].min(), s[:, 1].mean()
    return dict(V=V, lo=lo, H=H, crotch=crotch, armpit=armpit, neck=neck, tip=tip, toe=toe, heel=heel, legx=legx, torso_x=torso_x,
                hip=width(crotch + 0.04 * H), chest=width(armpit - 0.04 * H), found_arm=arm is not None)

def _avc_zmap(zr, R, T):
    import numpy as np
    a = [0, R['crotch'], R['armpit'], R['neck'], R['H']]; b = [0, T['crotch'], T['armpit'], T['neck'], T['H']]
    return np.interp(zr, a, b) + T['lo']

def _avc_centre(V, p, axis, H, r):
    """The middle of the body's cross-section through p, across the axis."""
    import numpy as np
    a = axis / np.linalg.norm(axis); d = V - p; along = d @ a
    near = V[(np.abs(along) < 0.006 * H) & (np.linalg.norm(d - np.outer(along, a), axis=1) < r * H)]
    if len(near) < 6:
        return p
    c = near.mean(0)
    return p + (c - p) - np.dot(c - p, a) * a

def _avc_girth(V, p, a, H):
    import numpy as np
    d = V - p; al = d @ a; sl = d[np.abs(al) < 0.004 * H]
    if len(sl) < 6:
        return 9
    r = np.linalg.norm(sl - np.outer(sl @ a, a), axis=1); r = r[r < 0.08 * H]
    return np.percentile(r, 90) if len(r) else 9

def _avc_shoulder(V, T, m):
    """The shoulder joint: on the line of the upper arm, halfway up the shoulder."""
    import numpy as np
    H = T['H']; lo = T['lo']; A = V[V[:, 0] * m > T['torso_x'] + 0.004 * H]
    c = []
    for k in (0.03, 0.09):
        zz = lo + T['armpit'] - k * H; sl = A[np.abs(A[:, 2] - zz) < 0.006 * H]
        sl = sl[sl[:, 0] * m < T['torso_x'] + 0.12 * H]
        if len(sl) > 4:
            c.append(sl.mean(0))
    band = V[(V[:, 0] * m > T['torso_x']) & (V[:, 0] * m < T['torso_x'] + 0.06 * H) & (V[:, 2] - lo > T['armpit'])]
    top = band[:, 2].max() - lo if len(band) else T['armpit'] + 0.1 * H
    zs = lo + T['armpit'] + 0.5 * (top - T['armpit'])
    if len(c) < 2:
        return None
    a, b = c[0], c[1]
    if abs(a[2] - b[2]) < 1e-6:
        return None
    t = (zs - a[2]) / (a[2] - b[2])
    return a + (a - b) * t

def _avc_rot(a, b):
    """The turn that takes direction a onto direction b."""
    import numpy as np
    a = a / np.linalg.norm(a); b = b / np.linalg.norm(b); v = np.cross(a, b); c = np.dot(a, b)
    if c < -0.999:
        return -np.eye(3)
    K = np.array([[0, -v[2], v[1]], [v[2], 0, -v[0]], [-v[1], v[0], 0]])
    return np.eye(3) + K + K @ K / (1 + c)

def _avc_fit(R, RJ, T, roles, under, twins):
    """Every bone's new place: the template's body R with its joints RJ, onto the
    body T. under: {bone: the set at and below it}. twins: {bone: the bone it
    rests exactly on}."""
    import numpy as np
    F = {}
    sx = lambda zr: np.interp(zr, [R['crotch'], R['armpit']], [T['hip'][0] / R['hip'][0], T['chest'][0] / R['chest'][0]])
    sy = lambda zr: np.interp(zr, [R['crotch'], R['armpit']], [T['hip'][1] / R['hip'][1], T['chest'][1] / R['chest'][1]])
    side_of = {}
    for S in ('L', 'R'):
        for role in ('upper_arm', 'thigh'):
            b = roles.get(f'{role}.{S}')
            for n in (under.get(b, set()) if b else ()):
                side_of[n] = (role, S)
    def body(p, n):
        zr = p[2] - R['lo']
        fam = side_of.get(n)
        if fam and fam[0] == 'thigh' and zr < R['crotch'] * 1.05:
            q = np.array([p[0] * T['legx'] / R['legx'], p[1], _avc_zmap(zr, R, T)])
            foot = roles.get(f'foot.{fam[1]}')
            if foot and n in under.get(foot, ()):
                f = (T['heel'] - T['toe']) / (R['heel'] - R['toe']); q[1] = T['heel'] - (R['heel'] - p[1]) * f
            else:
                q[1] = p[1] * sy(zr)
            return q
        return np.array([p[0] * sx(zr), (p[1] - R['chest'][2]) * sy(zr) + T['chest'][2], _avc_zmap(zr, R, T)])
    for n, p in RJ.items():
        if np.linalg.norm(p) < 1e-3:
            F[n] = p.copy(); continue
        fam = side_of.get(n)
        if fam and fam[0] == 'upper_arm':
            s = 1 if fam[1] == 'L' else -1
            mm = np.array([s, 1, 1]); Sr = RJ[roles[f'upper_arm.{fam[1]}']]; St = body(Sr, '')
            Fr = R['tip'] * mm; Ft = T['tip'] * mm
            dr = Fr - Sr; dt = Ft - St; t = np.dot(p - Sr, dr) / np.dot(dr, dr); perp = (p - Sr) - t * dr
            F[n] = St + t * dt + _avc_rot(dr, dt) @ perp * (np.linalg.norm(dt) / np.linalg.norm(dr))
        else:
            F[n] = body(p, n)
    V = T['V']; H = T['H']
    for S in ('L', 'R'):
        m = 1 if S == 'L' else -1
        up, lw, hd = roles.get(f'upper_arm.{S}'), roles.get(f'lower_arm.{S}'), roles.get(f'hand.{S}')
        if up and lw and hd:
            sh = _avc_shoulder(V, T, m)
            if sh is None:
                sh = F[up]
            tip = T['tip'] * np.array([m, 1, 1]); a = (tip - sh) / np.linalg.norm(tip - sh)
            L = np.linalg.norm(tip - sh); best = (9, None); side = V[V[:, 0] * m > 0]
            for f in np.arange(0.55, 0.9, 0.01):
                q = sh + a * L * f; g = _avc_girth(side, q, a, H)
                if g < best[0]:
                    best = (g, q)
            wr = best[1] if best[1] is not None else F[hd]
            el = sh + 0.545 * (wr - sh)
            for _ in range(2):
                el = _avc_centre(V, el, wr - sh, H, 0.05); wr = _avc_centre(V, wr, wr - el, H, 0.035)
            d_sh = sh - F[up]; d_el = el - F[lw]; d_wr = wr - F[hd]
            for n in under[up] - under[lw]:
                F[n] = F[n] + d_sh
            for n in under[lw] - under[hd]:
                F[n] = F[n] + d_el
            for n in under[hd]:
                F[n] = F[n] + d_wr
        th, ca, ft = roles.get(f'thigh.{S}'), roles.get(f'calf.{S}'), roles.get(f'foot.{S}')
        if th and ca and ft:
            side = V[V[:, 0] * m > 0]
            hip, kn, an = F[th], F[ca], F[ft]
            for _ in range(2):
                kn = _avc_centre(side, kn, an - hip, H, 0.06); an = _avc_centre(side, an, kn - an, H, 0.045)
            dk = kn - F[ca]; da = an - F[ft]
            for n in under[ca] - under[ft]:
                F[n] = F[n] + dk
            for n in under[ft]:
                F[n] = F[n] + np.array([da[0], 0, 0])
    _avc_anchor(RJ, F, roles, under)
    for n, t in twins.items():
        if t in F:
            F[n] = F[t].copy()
    return F

def _avc_segments(roles):
    """The limb lengths, as (bone at the start, bone at the end)."""
    out = []
    for S in ('L', 'R'):
        for a, b in (('upper_arm', 'lower_arm'), ('lower_arm', 'hand'), ('thigh', 'calf'), ('calf', 'foot')):
            if f'{a}.{S}' in roles and f'{b}.{S}' in roles:
                out.append((roles[f'{a}.{S}'], roles[f'{b}.{S}']))
    return out

def _avc_anchor(RJ, F, roles, under):
    """Twist and corrective bones keep their share of the way along their limb,
    and their distance from it in step with its length."""
    import numpy as np
    mains = set(roles.values())
    for a, b in _avc_segments(roles):
        A0, B0, A1, B1 = RJ[a], RJ[b], F[a], F[b]
        d0 = B0 - A0; d1 = B1 - A1
        if np.linalg.norm(d0) < 1e-6 or np.linalg.norm(d1) < 1e-6:
            continue
        turn = _avc_rot(d0, d1); k = np.linalg.norm(d1) / np.linalg.norm(d0)
        for n in under[a] - under[b]:
            if n in mains:
                continue
            t = np.dot(RJ[n] - A0, d0) / np.dot(d0, d0); perp = (RJ[n] - A0) - t * d0
            F[n] = A1 + t * d1 + turn @ perp * k

def _avc_twins(rig, roles):
    """Bones that rest exactly on another (Unreal's ik_hand_l on hand_l)."""
    body = _avc_under(rig, roles['hips']) if 'hips' in roles else set()
    by = {}
    for b in rig.data.bones:
        key = tuple(round(x, 4) for x in b.matrix_local.translation) + tuple(round(x, 3) for r in b.matrix_local.to_3x3() for x in r)
        by.setdefault(key, []).append(b.name)
    out = {}
    for group in by.values():
        if len(group) < 2:
            continue
        main = [n for n in group if n in body]
        if len(main) == 1:
            for n in group:
                if n != main[0]:
                    out[n] = main[0]
    return out

def _avc_centred(V):
    import numpy as np
    cx = (V[:, 0].min() + V[:, 0].max()) / 2
    return V - np.array([cx, 0, 0]), cx

def _avc_facing(V):
    """'front' when the toes point to -Y."""
    import numpy as np
    lo = V[:, 2].min(); H = V[:, 2].max() - lo; z = V[:, 2] - lo
    feet = V[z < 0.05 * H]; shins = V[(z > 0.12 * H) & (z < 0.2 * H)]
    if not len(feet) or not len(shins):
        return 'front'
    return 'front' if (feet[:, 1].mean() - shins[:, 1].mean()) < 0 else 'back'

def _avc_off_word(s):
    """How far off the middle, in words (9.0 from _avc_off_centre: not inside the body at all)."""
    return 'outside the body' if s >= 9 else f'{s:.0%} of its thickness off the middle'

def _avc_off_centre(rig, roles, V):
    """How far each limb joint sits from the middle of the limb, as a share of
    its thickness: [(role, share)]."""
    import numpy as np
    h = _avc_heads(rig); H = V[:, 2].max() - V[:, 2].min(); out = []
    # Not the ankle: across it the cut takes in the heel, so its middle is not the joint's.
    pairs = {'lower_arm': ('upper_arm', 'hand'), 'hand': ('lower_arm', None), 'calf': ('thigh', 'foot')}
    for S in ('L', 'R'):
        m = 1 if S == 'L' else -1
        side = V[V[:, 0] * m > 0]
        for role, (a, b) in pairs.items():
            n = roles.get(f'{role}.{S}'); pa = roles.get(f'{a}.{S}'); pb = roles.get(f'{b}.{S}') if b else None
            if not n or not pa:
                continue
            p = h[n]; axis = (h[pb] - h[pa]) if pb else (p - h[pa])
            if np.linalg.norm(axis) < 1e-6:
                continue
            ax = axis / np.linalg.norm(axis)
            d = side - p; al = d @ ax; sl = d[np.abs(al) < 0.006 * H]
            if len(sl) < 6:
                out.append((f'{role}.{S}', 9.0)); continue
            perp = sl - np.outer(sl @ ax, ax); r = np.linalg.norm(perp, axis=1)
            sl = perp[r < 0.08 * H]
            if len(sl) < 6:
                out.append((f'{role}.{S}', 9.0)); continue
            c = sl.mean(0); rad = np.percentile(np.linalg.norm(sl - c, axis=1), 90) or 1e-6
            out.append((f'{role}.{S}', float(np.linalg.norm(c) / rad)))
    return out

def _avc_joint_word(role):
    base, _, s = role.partition('.')
    return ({'L': 'left ', 'R': 'right '}.get(s, '')) + _AVC_SAID.get(base, base)

# ── Putting it on the body ───────────────────────────────────────────────────

def _avc_info(rig):
    if rig is None or 'ava_skeleton' not in rig:
        raise ValueError('This rig was not fitted by ava_rig_character(), so it has no joints to move. ava_skeleton() reads it')
    return _avc_json.loads(rig['ava_skeleton'])

def _avc_body(rig=None):
    """The meshes that make up the character."""
    out = []
    for o in bpy.context.scene.objects:
        if o.type != 'MESH' or not _ava_shown(o) or o.name.startswith(('UBX_', 'UCX_', 'USP_', 'UCP_', 'LOD')):
            continue
        arm = [m for m in o.modifiers if m.type == 'ARMATURE']
        if rig is None and arm:
            continue
        if rig is not None and arm and not any(m.object == rig for m in arm):
            continue
        out.append(o)
    return out

def _avc_subtrees(rig):
    """{bone: the set at and below it}, all at once."""
    kids = _avc_kids(rig); out = {}
    def walk(n):
        s = {n}
        for c in kids[n]:
            s |= walk(c)
        out[n] = s
        return s
    for b in rig.data.bones:
        if b.parent is None:
            walk(b.name)
    return out

def _avc_place(rig, F, scale=None):
    """Move bones to new places, each keeping its exact turn."""
    from mathutils import Matrix, Vector
    inv = rig.matrix_world.inverted()
    def work(eb):
        for e in eb:
            e.use_connect = False
        for e in eb:
            if e.name in F:
                rot = e.matrix.to_3x3(); ln = e.length
                e.matrix = Matrix.Translation(inv @ Vector(F[e.name])) @ rot.to_4x4()
                e.length = ln * (scale or 1)
    _ava_edit_bones(rig, work)

def _avc_short(rig, info):
    """Unreal's helper bones drawn short: the IK bones on the hand they rest on
    and as long as it, their roots, interaction and center_of_mass a tenth of the
    body. Blender guesses their length on import (ik_hand_gun 48 cm, ik_hand_root
    1.16 m from the floor, the same in Epic's own file) and they read as wrong.
    Only the length: each keeps its start and its turn, and Unreal never reads
    a bone's length (asked for 17 Dec 2026)."""
    H = float(info.get('height') or 1.8)
    twins = info.get('twins', {})
    main = set(info.get('roles', {}).values())
    tops = [b.name for b in rig.data.bones if b.parent is None and b.name not in main and not b.name.startswith(_AVC_TOOLS)]
    want = {}
    for b in rig.data.bones:
        n = b.name
        if n in twins and twins[n] in rig.data.bones:
            want[n] = rig.data.bones[twins[n]].length
        elif n.lower().startswith('ik_') or n in tops:
            want[n] = 0.1 * H
    want = {n: L for n, L in want.items() if L > 1e-4 and abs(rig.data.bones[n].length - L) > 1e-4}
    if not want:
        return 0
    def work(eb):
        for e in eb:
            if e.name in want:
                e.length = want[e.name]
    _ava_edit_bones(rig, work)
    return len(want)

def _avc_main_bones(info):
    return {r: b for r, b in info['roles'].items() if r.split('.')[0] in _AVC_BODY + _AVC_LIMB}

def ava_rig_character(mesh=None, skeleton='ue5'):
    """Fit a real game skeleton to the character: the skeleton from their own
    file ("ue5", "ue4", "uefn", or the name of a file in their skeletons folder),
    every bone placed on this body with the skeleton's own names, parents and
    turns, and light controls to pose it (CTRL_hand, CTRL_foot, CTRL_hips,
    CTRL_head, and the elbow and knee targets). mesh: the character's part(s);
    all of them if not given. The character stands facing the front (-Y), feet
    on the ground, arms away from the body. Look at the joints next
    (ava_show_joints), move any that are off (ava_move_joint), then ava_skin()."""
    import numpy as np
    if _ava_rig() is not None:
        raise ValueError('There is a rig here already. ava_move_joint() moves its joints; to fit again, remove the rig first')
    if mesh is None:
        body = _avc_body()
    else:
        names = [m if isinstance(m, str) else m.name for m in (mesh if isinstance(mesh, (list, tuple, set)) else [mesh])]
        gone = [n for n in names if n not in bpy.data.objects]
        if gone:
            raise ValueError(f'ava_rig_character: there is no object called {", ".join(gone)}')
        body = [bpy.data.objects[n] for n in names]
    body = [o for o in body if o.type == 'MESH']
    if not body:
        raise ValueError('ava_rig_character: there is no mesh to fit a skeleton to')
    V = _avc_points(body)
    if _avc_facing(V) != 'front':
        raise ValueError('The character faces the back (+Y). Turn it to face the front (-Y) and apply the turn, then fit')
    path, _ = _avc_file_for(skeleton)
    rig, tmeshes, came, tpts = _avc_import(path)
    try:
        names = [b.name for b in rig.data.bones]
        kind, sure, roles = _avc_identify(names)
        missing = [r for r in _AVC_NEEDED if r not in roles]
        if missing:
            raise ValueError(f'{os.path.basename(path)}: no bone was found for {", ".join(_avc_joint_word(r) for r in missing)}, so it cannot be fitted')
        if not tmeshes:
            raise ValueError(f'{os.path.basename(path)} has a skeleton but no body skinned to it. Fitting needs both: export the skeletal mesh (SKM_), not only the skeleton')
        f0 = _avc_pose_facts(rig, roles)
        if f0.get('facing') == 'back':
            raise ValueError(f'The skeleton in {os.path.basename(path)} faces +Y; fitting needs it facing -Y')
        RV, rcx = _avc_centred(tpts)
        TV, tcx = _avc_centred(V)
        if kind == 'metahuman' and (RV[:, 2].max() - RV[:, 2].min()) < 1.5:
            pass
        R = _avc_marks(RV); T = _avc_marks(TV)
        RJ = {n: p - np.array([rcx, 0, 0]) for n, p in _avc_heads(rig).items()}
        under = _avc_subtrees(rig)
        twins = _avc_twins(rig, roles)
        F = _avc_fit(R, RJ, T, roles, under, twins)
        F = {n: p + np.array([tcx, 0, 0]) for n, p in F.items()}
        k = T['H'] / R['H']
        _avc_place(rig, F, k)
        for o in tmeshes:
            d = o.data; bpy.data.objects.remove(o)
            if d.users == 0:
                bpy.data.meshes.remove(d)
        for o in came:
            try:
                if o != rig and o.name in bpy.data.objects:
                    bpy.data.objects.remove(o)
            except ReferenceError:
                pass
        came = []
    except Exception:
        for o in came:
            try:
                bpy.data.objects.remove(o)
            except ReferenceError:
                pass
        raise
    root_name = rig.name
    rig.name = 'Rig'; rig.data.name = 'Rig'
    rig.show_in_front = True
    rig['ava_skeleton'] = _avc_json.dumps({'kind': kind, 'file': os.path.basename(path), 'roles': roles, 'object': root_name,
                                           'root_bone': any(b.name.lower() == 'root' and b.parent is None for b in rig.data.bones),
                                           'height': float(T['H']), 'twins': twins, 'arm_deg': f0.get('arm_deg')})
    _avc_short(rig, _avc_info(rig))
    rig['ava_turns'] = _avc_json.dumps(_avc_turns(rig))
    _avc_record(rig, _avc_info(rig))
    for o in body:
        w = o.matrix_world.copy(); o.parent = rig; o.matrix_world = w
    _avc_controls(rig)
    said = [f'{_AVC_KINDS.get(kind, kind)} from {os.path.basename(path)}, {len(names)} bones, fitted to a body {T["H"]:.2f} m tall (the skeleton\'s own was {R["H"]:.2f} m)']
    f1 = _avc_pose_facts(rig, roles)
    if f1.get('arm_deg') is not None and f0.get('arm_deg') is not None:
        gap = f1['arm_deg'] - f0['arm_deg']
        said.append(f'its arms are {abs(gap):.0f} degrees {"lower" if gap > 0 else "higher"} than the skeleton\'s own pose' if abs(gap) >= 8 else 'its arms are in the skeleton\'s own pose')
    if not T['found_arm']:
        said.append('the arms touch the body, so the shoulders are a guess: look at them closely')
    off = [(r, s) for r, s in _avc_off_centre(rig, roles, V) if s > 0.35]
    if off:
        said.append('not in the middle of the limb: ' + ', '.join(f'{_avc_joint_word(r)} ({_avc_off_word(s)})' for r, s in off))
    said.append('controls: CTRL_hand_l/r and CTRL_foot_l/r pull the arms and legs (the elbows and knees point at CTRL_elbow and CTRL_knee), CTRL_hips carries the body, CTRL_head turns the head; the spine, shoulders and fingers turn by their own bones')
    print('AVA_CHARACTER: ' + '; '.join(said) + '. Look at the joints next with ava_show_joints(), move any that are off with ava_move_joint(), then ava_skin()')
    return rig

def ava_use_rigged(src=None):
    """Use a rigged character AS IT IS: its skeleton, body and skinning kept
    exactly (no bone moved, renamed or added to what it deforms), with Ava's
    light controls on top so it can be posed and animated like one she rigged
    (CTRL_hand, CTRL_foot, CTRL_hips, CTRL_head; ava_walk(), ava_move() ...).
    src: "manny" or "quinn" (Unreal 5's mannequins, from their OWN Unreal by
    design_get_skeleton: Epic's, under Epic's licence, never ours), another file
    in their skeletons folder by name, the path of their own rigged .fbx/.glb,
    or None for a rigged character already in the scene."""
    import numpy as np
    from mathutils import Matrix
    if _ava_rig() is not None and 'ava_skeleton' in _ava_rig():
        raise ValueError('This character already has Ava\'s controls. To start again, remove the rig first')
    came = []; epic = False
    if src is None:
        rigs = [o for o in bpy.context.scene.objects if o.type == 'ARMATURE' and _ava_shown(o)]
        if not rigs:
            raise ValueError('ava_use_rigged: there is no rigged character here. Name one: "manny", "quinn", a file in their skeletons folder, or their own .fbx / .glb')
        rig = max(rigs, key=lambda r: len(r.data.bones))
        where = f'the rig "{rig.name}"'
        _avc_home(rig, [o for o in bpy.context.scene.objects if o.type == 'MESH' and any(m.type == 'ARMATURE' and m.object == rig for m in o.modifiers)])
    else:
        name = str(src)
        if name.lower() in ('manny', 'quinn'):
            name = 'UE5_' + name.capitalize()
        path = name if os.path.isabs(name) else _avc_file_for(name)[0]
        if not os.path.exists(path):
            raise ValueError(f'ava_use_rigged: there is no file {path}')
        epic = os.path.dirname(os.path.abspath(path)) == os.path.abspath(SKELETONS_DIR or '') and os.path.basename(path).upper().startswith(('UE5_', 'UE4_', 'UEFN_'))
        sc = bpy.context.scene; timing = (sc.render.fps, sc.render.fps_base)
        try:
            rig, meshes, came, _ = _avc_import(path)
        finally:
            sc.render.fps, sc.render.fps_base = timing      # the file's own timing is not the scene's
        where = os.path.basename(path)
        # Unreal's file arrives under a 1/100 empty: settled by the import; the
        # empty goes.
        for o in list(came):
            if o.type == 'EMPTY' and o.name in bpy.data.objects:
                bpy.data.objects.remove(o)
    meshes = [o for o in bpy.context.scene.objects if o.type == 'MESH' and any(m.type == 'ARMATURE' and m.object == rig for m in o.modifiers)]
    if not meshes:
        raise ValueError(f'{where} has a skeleton but no body skinned to it. Bring the skeletal mesh (SKM_), not only the skeleton')
    names = [b.name for b in rig.data.bones if not b.name.startswith(_AVC_TOOLS)]
    kind, sure, roles = _avc_identify(names)
    missing = [r for r in _AVC_NEEDED if r not in roles]
    if missing:
        raise ValueError(f'{where}: no bone was found for {", ".join(_avc_joint_word(r) for r in missing)}, so Ava\'s controls cannot go on it. ava_skeleton() shows what it has')
    f0 = _avc_pose_facts(rig, roles)
    if f0.get('facing') == 'back':
        raise ValueError(f'{where} faces the back (+Y). Turn it to face the front (-Y) and apply the turn, then use it')
    V = _avc_points(meshes, evaluated=False)
    H = float(V[:, 2].max() - V[:, 2].min())
    root_name = rig.name
    rig.name = 'Rig'; rig.data.name = 'Rig'
    rig.show_in_front = True
    twins = _avc_twins(rig, roles)
    rig['ava_skeleton'] = _avc_json.dumps({'kind': kind, 'file': where, 'roles': roles, 'object': root_name,
                                           'root_bone': any(b.name.lower() == 'root' and b.parent is None for b in rig.data.bones),
                                           'height': H, 'twins': twins, 'arm_deg': f0.get('arm_deg'), 'as_is': True})
    _avc_short(rig, _avc_info(rig))
    rig['ava_turns'] = _avc_json.dumps(_avc_turns(rig))
    _avc_record(rig, _avc_info(rig))
    _avc_controls(rig)
    said = [f'{_AVC_KINDS.get(kind, kind or "a skeleton not identified")} from {where}, {len(names)} bones, {H:.2f} m tall, used as it is: its skeleton, body and skinning unchanged']
    if epic:
        said.append('it is Epic\'s mannequin, from their own Unreal, under Epic\'s licence (not ours): what is made on it is theirs to use in their Unreal projects')
    said.append('controls: CTRL_hand_l/r and CTRL_foot_l/r pull the arms and legs (the elbows and knees point at CTRL_elbow and CTRL_knee), CTRL_hips carries the body, CTRL_head turns the head')
    print('AVA_CHARACTER: ' + '; '.join(said) + '. Make it move next (ava_walk, ava_move ...); no ava_skin() is needed')
    return rig

def _avc_widget(name, kind, size=1.0):
    """A shape for a control, kept out of the scene (only the bone uses it)."""
    import math
    full = f'AvaWidget_{name}'
    o = bpy.data.objects.get(full)
    if o is not None:
        return o
    me = bpy.data.meshes.new(full)
    if kind == 'circle':
        n = 24; vs = [(math.cos(i / n * 2 * math.pi) * size, 0, math.sin(i / n * 2 * math.pi) * size) for i in range(n)]
        es = [(i, (i + 1) % n) for i in range(n)]
    elif kind == 'ring':
        n = 32; vs = [(math.cos(i / n * 2 * math.pi) * size, math.sin(i / n * 2 * math.pi) * size, 0) for i in range(n)]
        es = [(i, (i + 1) % n) for i in range(n)]
    else:   # a small diamond
        s = size
        vs = [(s, 0, 0), (-s, 0, 0), (0, s, 0), (0, -s, 0), (0, 0, s), (0, 0, -s)]
        es = [(0, 2), (2, 1), (1, 3), (3, 0), (0, 4), (4, 1), (1, 5), (5, 0), (2, 4), (4, 3), (3, 5), (5, 2)]
    me.from_pydata(vs, es, [])
    o = bpy.data.objects.new(full, me)
    return o

def _avc_signed(u, v, normal):
    a = u.angle(v)
    return -a if u.cross(v).angle(normal) < 1 else a

def _avc_pole_angle(base, tip, pole):
    """The pole angle that keeps an IK chain exactly where it rests."""
    n = (tip.tail - base.head).cross(pole - base.head)
    axis = n.cross(base.tail - base.head)
    return _avc_signed(base.x_axis, axis, base.tail - base.head)

def _avc_roll_bones(rig, info):
    """The forearm's twist bones and the share of the hand's turn each takes:
    {'l': [(bone, share)]}. The share grows from the elbow, and the one nearest
    the wrist takes it all, for the skin beyond it moves with it alone."""
    roles = info['roles']; out = {}
    with _AvaAtRest():
        tw = _avc_twists(rig, info)
    for S, s in (('L', 'l'), ('R', 'r')):
        got = [(n, t) for n, t in tw.get(roles.get(f'lower_arm.{S}'), []) if 0.02 < t < 1.02 and rig.data.bones[n].parent.name == roles[f'lower_arm.{S}']]
        if got and f'hand.{S}' in roles:
            out[s] = [(n, t / got[-1][1]) for n, t in got]
    return out

def _avc_renew(rig):
    """A character whose controls are from before the forearm's twist bones
    turned (20 Dec 2026) gets them, so a move made on it now is made right. Its
    clips are not touched and play as they did: a turn keyed at the elbow stays
    there until she makes the clip again (his call: Ava fixes them, not the
    tool). True when the controls were made again."""
    if not _avc_is_character(rig):
        return False
    B = rig.data.bones
    if not any(f'CTRL_hand_{s}' in B and f'MCH_roll_{s}' not in B for s in _avc_roll_bones(rig, _avc_info(rig))):
        return False
    _avc_controls(rig)
    old = []
    for a in bpy.data.actions:
        for c in _ava_curves(a):
            if 'TGT_lower_arm_' in c.data_path and c.data_path.endswith('rotation_quaternion') and c.array_index and 'ava_move' in a \
                    and any(abs(k.co.y) > 0.05 for k in c.keyframe_points):
                old.append(a.name); break
    print('AVA_ARMS: this character now turns its palms along the forearm, on the twist bones: a move made from here on bends the elbow and no more'
          + (f'. Made before that, with the turn still at the elbow, where it wrings the arm: {", ".join(old)}. They play as they did; make each again with ava_move to put it right' if old else ''))
    return True

def _avc_controls(rig):
    """The light controls, made again from where the joints are now. A pose
    already on the controls is kept."""
    from mathutils import Vector, Matrix
    info = _avc_info(rig); roles = info['roles']; twins = info.get('twins', {})
    H = info.get('height', 1.8)
    kept = {p.name: p.matrix_basis.copy() for p in rig.pose.bones if p.name.startswith('CTRL_')}
    for p in rig.pose.bones:
        for c in [c for c in p.constraints if c.name.startswith('Ava ')]:
            p.constraints.remove(c)
    poles = {}
    rolls = _avc_roll_bones(rig, info)
    def work(eb):
        for e in [e for e in eb if e.name.startswith(_AVC_TOOLS)]:
            eb.remove(e)
        def copy(name, of, parent=None):
            e = eb.new(name); s = eb[of]
            e.head = s.head; e.tail = s.tail; e.roll = s.roll
            e.parent = eb[parent] if parent else None; e.use_deform = False
            return e
        def chain(name, a, b, parent):
            e = eb.new(name); e.head = eb[a].head.copy(); e.tail = eb[b].head.copy()
            e.parent = eb[parent] if parent else None; e.use_deform = False
            return e
        if 'hips' in roles:
            c = copy('CTRL_hips', roles['hips']); c.length = 0.18 * H
        if 'head' in roles:
            par = eb[roles['head']].parent
            copy('CTRL_head', roles['head'], par.name if par else None)
        for S, s in (('L', 'l'), ('R', 'r')):
            for top, mid, end, pole, back in (('upper_arm', 'lower_arm', 'hand', 'elbow', 1), ('thigh', 'calf', 'foot', 'knee', -1)):
                a, b, c = roles.get(f'{top}.{S}'), roles.get(f'{mid}.{S}'), roles.get(f'{end}.{S}')
                if not (a and b and c):
                    continue
                par = eb[a].parent
                m1 = chain(f'MCH_{top}_{s}', a, b, par.name if par else None)
                m2 = chain(f'MCH_{mid}_{s}', b, c, m1.name)
                m2.use_connect = True
                copy(f'TGT_{top}_{s}', a, m1.name); copy(f'TGT_{mid}_{s}', b, m2.name)
                copy(f'CTRL_{end}_{s}', c)
                # How far the hand is turned about the forearm: the forearm's own
                # frame carried by the hand, its bend at the wrist taken back out.
                if top == 'upper_arm' and rolls.get(s):
                    for n, at, par_ in ((f'MCH_wrist_{s}', m2.tail, f'CTRL_{end}_{s}'), (f'MCH_roll_{s}', m2.head, m2.name)):
                        e = eb.new(n); e.head = at; e.tail = at + (m2.tail - m2.head); e.roll = m2.roll
                        e.parent = eb[par_]; e.use_deform = False
                    for n, _ in rolls[s]:
                        copy('TGT_' + n, n, f'MCH_roll_{s}')
                # The elbow or knee target: away from the bend, one limb's length out.
                mid_pt = (m1.head + m2.tail) / 2; out = m1.tail - mid_pt
                way = Vector((0, back, 0))
                if out.length > 0.01 * H and out.normalized().dot(way) > -0.2:
                    way = out.normalized()
                spot = m1.tail + way * max(m1.length, 0.15 * H)
                p = eb.new(f'CTRL_{pole}_{s}'); p.head = spot; p.tail = spot + Vector((0, 0, 0.05 * H)); p.use_deform = False
                poles[(top, s)] = (m1.name, m2.name, p.name, spot.copy())
        for name, (m1, m2, p, spot) in poles.items():
            poles[name] = (m1, m2, p, _avc_pole_angle(eb[m1], eb[m2], spot))
        # Bone collections: the controls in sight, the workings out of it.
        return None
    _ava_edit_bones(rig, work)
    arm = rig.data
    cols = {n: (arm.collections.get(n) or arm.collections.new(n)) for n in ('Controls', 'Workings')}
    cols['Workings'].is_visible = False
    for b in arm.bones:
        if b.name.startswith('CTRL_'):
            cols['Controls'].assign(b)
        elif b.name.startswith(('MCH_', 'TGT_')):
            cols['Workings'].assign(b)
    pb = rig.pose.bones
    def follow(bone, of, label='Ava follow'):
        if bone in pb and of in pb:
            c = pb[bone].constraints.new('COPY_TRANSFORMS'); c.name = label; c.target = rig; c.subtarget = of
    for (top, s), (m1, m2, p, angle) in poles.items():
        ik = pb[m2].constraints.new('IK'); ik.name = 'Ava IK'; ik.target = rig; ik.subtarget = 'CTRL_' + ('hand' if top == 'upper_arm' else 'foot') + '_' + s
        ik.pole_target = rig; ik.pole_subtarget = p; ik.pole_angle = angle; ik.chain_count = 2; ik.use_stretch = False
        S = s.upper(); mid = 'lower_arm' if top == 'upper_arm' else 'calf'; end = 'hand' if top == 'upper_arm' else 'foot'
        follow(roles[f'{top}.{S}'], f'TGT_{top}_{s}'); follow(roles[f'{mid}.{S}'], f'TGT_{mid}_{s}')
        follow(roles[f'{end}.{S}'], f'CTRL_{end}_{s}')
    # The forearm turns along its length, as an arm does: the elbow only bends,
    # and each twist bone takes its share of the hand's turn, all of it by the
    # wrist (20 Dec 2026: the whole turn sat at the elbow and wrung the body).
    for s, got in rolls.items():
        if f'MCH_roll_{s}' not in pb:
            continue
        p = pb[f'MCH_roll_{s}']
        c = p.constraints.new('COPY_ROTATION'); c.name = 'Ava roll'; c.target = rig; c.subtarget = f'MCH_wrist_{s}'
        c = p.constraints.new('DAMPED_TRACK'); c.name = 'Ava along'; c.target = rig; c.subtarget = f'CTRL_hand_{s}'; c.track_axis = 'TRACK_Y'
        for n, share in got:
            c = pb[n].constraints.new('COPY_TRANSFORMS'); c.name = 'Ava twist'; c.target = rig; c.subtarget = 'TGT_' + n; c.influence = share
    if 'hips' in roles:
        follow(roles['hips'], 'CTRL_hips')
    if 'head' in roles:
        follow(roles['head'], 'CTRL_head')
    for twin, of in twins.items():
        follow(twin, of, 'Ava twin')
    shapes = {'CTRL_hips': ('ring', 0.16 * H), 'CTRL_head': ('ring', 0.07 * H)}
    for p in pb:
        if p.name.startswith('CTRL_'):
            kind, size = shapes.get(p.name, ('ring', 0.05 * H) if p.name.startswith(('CTRL_hand', 'CTRL_foot')) else ('diamond', 0.02 * H))
            w = _avc_widget(f'{kind}_{size:.3f}', kind, size)
            p.custom_shape = w; p.use_custom_shape_bone_size = False
            if p.name in kept:
                p.matrix_basis = kept[p.name]
    bpy.context.view_layer.update()

def _avc_role_of(info, joint):
    """A joint by its bone name or in words: "left elbow", "knee.R", "hips"."""
    roles = info['roles']
    if joint in roles.values():
        return next(r for r, b in roles.items() if b == joint), joint
    if joint in roles:
        return joint, roles[joint]
    w = str(joint).lower().replace('_', ' ').strip()
    side = 'L' if w.startswith('left ') or w.endswith(' l') or w.endswith('.l') else 'R' if w.startswith('right ') or w.endswith(' r') or w.endswith('.r') else None
    w = w.replace('left ', '').replace('right ', '').removesuffix('.l').removesuffix('.r').removesuffix(' l').removesuffix(' r').strip()
    words = {v: k for k, v in _AVC_SAID.items()}
    words.update({'shoulder joint': 'upper_arm', 'upper arm': 'upper_arm', 'lower arm': 'lower_arm', 'forearm': 'lower_arm', 'hip joint': 'thigh',
                  'hip': 'thigh', 'leg': 'thigh', 'ball': 'toes', 'toe': 'toes', 'pelvis': 'hips', 'collarbone': 'shoulder', 'clavicle': 'shoulder'})
    base = words.get(w)
    if base is None:
        raise ValueError(f'ava_move_joint: "{joint}" is not a joint known here. Say it like "left elbow", "right knee", "hips", or give the bone\'s name')
    role = base if base in _AVC_BODY else (f'{base}.{side}' if side else None)
    if role is None:
        raise ValueError(f'ava_move_joint: say which side: "left {w}" or "right {w}"')
    if role not in roles:
        raise ValueError(f'ava_move_joint: this skeleton has no bone for the {w}')
    return role, roles[role]

def _avc_frame(d):
    """Two directions across a limb, the same every time for the same limb."""
    import numpy as np
    u = d / np.linalg.norm(d)
    ref = np.array([0.0, 0.0, 1.0]) if abs(u[2]) < 0.9 else np.array([1.0, 0.0, 0.0])
    v = np.cross(u, ref); v /= np.linalg.norm(v)
    return u, v, np.cross(u, v)

def _avc_record(rig, info):
    """Where each twist and corrective bone sits along its limb, kept on the rig."""
    import numpy as np
    roles = info['roles']; h = _avc_heads(rig); under = _avc_subtrees(rig)
    mains = set(_avc_main_bones(info).values()); out = {}
    for a, b in _avc_segments(roles):
        d = h[b] - h[a]; L = np.linalg.norm(d)
        if L < 1e-6:
            continue
        u, v, w = _avc_frame(d)
        for n in under[a] - under[b]:
            if n in mains:
                continue
            q = h[n] - h[a]
            out[n] = [a, b, float(q @ u / L), float(q @ v / L), float(q @ w / L), [float(x) for x in h[n]]]
    rig['ava_anchors'] = _avc_json.dumps(out)

def _avc_settle(rig):
    """After joints moved (by Ava or by hand): twist bones back in step with
    their limb, Unreal's ik bones on their hand and foot, the controls made
    again. A twist bone they placed by hand keeps its place."""
    import numpy as np
    info = _avc_info(rig)
    if 'ava_anchors' not in rig:
        _avc_record(rig, info)
    with _AvaAtRest():
        h = _avc_heads(rig); anchors = _avc_json.loads(rig['ava_anchors']); F = {}
        for n, (a, b, t, pv, pw, was) in anchors.items():
            if n not in h or a not in h or b not in h:
                continue
            if np.linalg.norm(h[n] - np.array(was)) > 1e-3:
                continue                      # moved by hand: theirs
            d = h[b] - h[a]; L = np.linalg.norm(d)
            if L < 1e-6:
                continue
            u, v, w = _avc_frame(d)
            p = h[a] + L * (t * u + pv * v + pw * w)
            if np.linalg.norm(p - h[n]) > 1e-5:
                F[n] = p
        for twin, of in info.get('twins', {}).items():
            if twin in h and of in h and np.linalg.norm(h[twin] - h[of]) > 1e-5:
                F[twin] = h[of]
        if F:
            _avc_place(rig, F)
        _avc_short(rig, info)
        _avc_record(rig, info)
    _avc_controls(rig)
    return len(F)

def ava_move_joint(joint, to=None, by=None, mirror=True):
    """Move one joint of a fitted character: joint in words ("left elbow",
    "right knee", "hips") or the bone's name; to=(x, y, z) in metres, or
    by=(x, y, z). The other side moves to match unless mirror=False. What hangs
    on the joint goes with it, twist bones keep their share of the limb, and
    the controls are made again. Skin made by ava_skin() is made again too;
    weights painted by hand are kept and it says so."""
    import numpy as np
    from mathutils import Vector
    rig = _ava_rig(); info = _avc_info(rig); roles = info['roles']
    if (to is None) == (by is None):
        raise ValueError('ava_move_joint: give to=(x, y, z) or by=(x, y, z)')
    role, bone = _avc_role_of(info, joint)
    jobs = [(role, bone, to, by)]
    if mirror and '.' in role:
        other = role[:-1] + ('R' if role.endswith('L') else 'L')
        if other in roles:
            flip = lambda v: None if v is None else (-v[0], v[1], v[2])
            jobs.append((other, roles[other], flip(to), flip(by)))
    hand_made = _avc_hand_painted(rig)
    with _AvaAtRest():
        h = _avc_heads(rig)
        under = _avc_subtrees(rig)
        mains = _avc_main_bones(info)
        main_set = set(mains.values())
        segs = _avc_segments(roles)
        anchored = set()
        for a, b in segs:
            anchored |= {n for n in under[a] - under[b] if n not in main_set}
        F = {}
        said = []
        for r, b, t, d in jobs:
            new = np.array(t, dtype=float) if t is not None else h[b] + np.array(d, dtype=float)
            delta = new - h[b]
            below = set()
            for m in main_set:
                if m != b and m in under[b]:
                    below |= under[m]
            for n in ({b} | (under[b] - below - anchored)):
                F[n] = h[n] + delta
            said.append(f'{_avc_joint_word(r)} to ({new[0]:.3f}, {new[1]:.3f}, {new[2]:.3f})')
        _avc_place(rig, F)
    _avc_settle(rig)
    if _avc_skinned_by_us(rig):
        if hand_made:
            said.append(f'the weights on {", ".join(hand_made)} were painted by hand, so they were kept: run ava_skin(again=True) to make them again for the new joints')
        else:
            ava_skin(quiet=True); said.append('the skin was made again')
    with _AvaAtRest():
        V = _avc_points(_avc_body(rig))
        off = [(r_, s) for r_, s in _avc_off_centre(rig, roles, V) if r_ in [j[0] for j in jobs]]
    if off:
        said.append('now ' + ', '.join(f'{_avc_joint_word(r_)} {_avc_off_word(s)}' for r_, s in off))
    print('AVA_JOINT: moved ' + '; '.join(said))

# ── Skin ─────────────────────────────────────────────────────────────────────

def _avc_skin_sig(o):
    """A short fingerprint of a mesh's weights, to tell hand painting apart."""
    import hashlib
    h = hashlib.sha1()
    names = {g.index: g.name for g in o.vertex_groups}
    for v in o.data.vertices:
        for g in sorted(v.groups, key=lambda g: g.group):
            if g.weight > 1e-4:
                h.update(f'{v.index}:{names.get(g.group)}:{g.weight:.3f};'.encode())
    return h.hexdigest()[:16]

def _avc_skinned_by_us(rig):
    return 'ava_skin_sig' in rig

def _avc_hand_painted(rig):
    """The meshes whose weights changed since ava_skin() made them."""
    if 'ava_skin_sig' not in rig:
        return []
    sig = _avc_json.loads(rig['ava_skin_sig'])
    return [n for n, s in sig.items() if n in bpy.data.objects and _avc_skin_sig(bpy.data.objects[n]) != s]

def _avc_heat_bones(rig, info):
    """The bones the heat gives skin to: the main joints, the fingers, and the
    bones between the hand and the fingers. Twist bones get their share after."""
    roles = info['roles']
    out = set(roles.values())
    hands = {roles.get('hand.L'), roles.get('hand.R')} - {None}
    for b in rig.data.bones:
        if b.parent and b.parent.name in hands and any(c.name in out for c in b.children):
            out.add(b.name)
    return {b for b in out if b in rig.data.bones}

def _avc_twists(rig, info):
    """For each limb bone, its twist bones in order along it: {bone: [(twist, share along)]}."""
    import numpy as np
    roles = info['roles']; h = _avc_heads(rig); out = {}
    for a, b in _avc_segments(roles):
        d = h[b] - h[a]; L2 = float(np.dot(d, d))
        if L2 < 1e-9:
            continue
        found = []
        for c in rig.data.bones[a].children_recursive:
            n = c.name
            if 'twist' in n.lower() and 'cor' not in n.lower() and c.use_deform:
                found.append((n, float(np.dot(h[n] - h[a], d) / L2)))
        if found:
            out[a] = sorted(found, key=lambda x: x[1])
    return out

def ava_skin(again=False, quiet=False):
    """Skin the character to its fitted skeleton: weights from Blender's bone
    heat on the main joints and fingers, each limb's weight shared along its
    twist bones, and the nearest bone for anything the heat missed. Weights
    painted by hand are kept unless again=True."""
    import numpy as np
    rig = _ava_rig(); info = _avc_info(rig)
    body = _avc_body(rig)
    if not body:
        raise ValueError('ava_skin: there is no mesh on the character to skin')
    painted = _avc_hand_painted(rig)
    if painted and not again:
        print(f'AVA_SKIN: the weights on {", ".join(painted)} were painted by hand, so they were kept. ava_skin(again=True) makes them again')
        return
    _avc_settle(rig)
    heat = _avc_heat_bones(rig, info)
    vl = bpy.context.view_layer
    was = {b.name: b.use_deform for b in rig.data.bones}
    missed = {}
    with _AvaBench(), _AvaAtRest():
        for o in body:
            for g in [g for g in o.vertex_groups if g.name in rig.data.bones]:
                o.vertex_groups.remove(g)
            for m in [m for m in o.modifiers if m.type == 'ARMATURE']:
                o.modifiers.remove(m)
        try:
            for b in rig.data.bones:
                b.use_deform = b.name in heat
            for o in vl.objects:
                o.select_set(False)
            hid = [(o, o.hide_get()) for o in body + [rig]]
            for o, _ in hid:
                o.hide_set(False)
            for o in body:
                o.select_set(True)
            rig.select_set(True); vl.objects.active = rig
            bpy.ops.object.parent_set(type='ARMATURE_AUTO', keep_transform=True)
            for o, hd in hid:
                o.hide_set(hd)
        finally:
            for b in rig.data.bones:
                b.use_deform = was.get(b.name, b.use_deform)
        h = _avc_heads(rig); twists = _avc_twists(rig, info)
        tails = {n: np.array(rig.matrix_world @ rig.data.bones[n].tail_local) for n in heat}
        kids = {n: [c.name for c in rig.data.bones[n].children if c.name in heat] for n in heat}
        for o in body:
            mw = np.array(o.matrix_world)
            co = np.empty(len(o.data.vertices) * 3); o.data.vertices.foreach_get('co', co)
            co = co.reshape(-1, 3) @ mw[:3, :3].T + mw[:3, 3]
            groups = {g.name: g for g in o.vertex_groups}
            idx = {g.index: g.name for g in o.vertex_groups}
            # Anything the heat missed takes its nearest bone.
            lost = [v.index for v in o.data.vertices if sum(g.weight for g in v.groups if idx.get(g.group) in heat) < 1e-3]
            if lost:
                missed[o.name] = len(lost)
                segs = []
                for n in heat:
                    end = h[kids[n][0]] if len(kids[n]) == 1 else tails[n]
                    segs.append((n, h[n], end))
                for i in lost:
                    p = co[i]; best = (1e9, None)
                    for n, a, b in segs:
                        d = b - a; t = np.clip(np.dot(p - a, d) / max(np.dot(d, d), 1e-12), 0, 1)
                        dist = np.linalg.norm(p - (a + t * d))
                        if dist < best[0]:
                            best = (dist, n)
                    (groups.get(best[1]) or o.vertex_groups.new(name=best[1])).add([i], 1.0, 'REPLACE')
                groups = {g.name: g for g in o.vertex_groups}; idx = {g.index: g.name for g in o.vertex_groups}
            # Each limb's weight shared along its twist bones.
            for a, tw in twists.items():
                if a not in groups:
                    continue
                b = next((s[1] for s in _avc_segments(info['roles']) if s[0] == a), None)
                d = h[b] - h[a]; L2 = float(np.dot(d, d))
                stops = [(a, 0.0)] + tw
                ga = groups[a]
                for v in o.data.vertices:
                    w = next((g.weight for g in v.groups if g.group == ga.index), 0.0)
                    if w < 1e-4:
                        continue
                    t = float(np.dot(co[v.index] - h[a], d) / L2)
                    share = {}
                    if t <= stops[0][1]:
                        share[stops[0][0]] = 1.0
                    elif t >= stops[-1][1]:
                        share[stops[-1][0]] = 1.0
                    else:
                        for (n0, t0), (n1, t1) in zip(stops, stops[1:]):
                            if t0 <= t <= t1:
                                f = (t - t0) / max(t1 - t0, 1e-6); share[n0] = 1 - f; share[n1] = share.get(n1, 0) + f
                                break
                    for n, s in share.items():
                        g = groups.get(n) or o.vertex_groups.new(name=n); groups[n] = g
                        if n == a:
                            g.add([v.index], w * s, 'REPLACE')
                        else:
                            g.add([v.index], w * s, 'ADD')
            # A bone of one side never moves the other side.
            H = info.get('height', 1.8); mid = (co[:, 0].min() + co[:, 0].max()) / 2
            for g in o.vertex_groups:
                s = _avc_side(g.name)
                if s and g.name in rig.data.bones:
                    wrong = np.nonzero((co[:, 0] - mid) * (1 if s == 'l' else -1) < -0.02 * H)[0].tolist()
                    if wrong:
                        g.remove(wrong)
            for v in o.data.vertices:
                if not any(gg.weight > 1e-4 for gg in v.groups):
                    hips = groups.get(info['roles'].get('hips'))
                    if hips:
                        hips.add([v.index], 1.0, 'REPLACE')
            vl.objects.active = o
            for g in [g for g in o.vertex_groups if g.name in rig.data.bones and not rig.data.bones[g.name].use_deform]:
                o.vertex_groups.remove(g)
    rig['ava_skin_sig'] = _avc_json.dumps({o.name: _avc_skin_sig(o) for o in body})
    if not quiet:
        said = f'{", ".join(o.name for o in body)} skinned to {len(heat)} bones, each limb shared along its twist bones'
        if missed:
            said += '; ' + ', '.join(f'{n}: {k} vertices the heat missed took their nearest bone' for n, k in missed.items())
        print(f'AVA_SKIN: {said}. Check the bends next: ava_check_bend()')

# ── Does it bend well? ───────────────────────────────────────────────────────

# (bend, the bone that turns, degrees, which way, the crease a well-made game
# character shows there too: measured on Epic's Quinn with Epic's own weights)
_AVC_BENDS = (('elbows', 'lower_arm', 110, -1, 0.20), ('knees', 'calf', 110, 1, 0.16), ('shoulders', 'upper_arm', 60, 0, 0.02),
              ('hips', 'thigh', 70, -1, 0.02), ('wrists', 'hand', 80, 2, 0.02), ('spine', 'spine', 30, -1, 0.02))

def _avc_bend(rig, info, which=None):
    """Pose the skeleton's own bones into the test bends (controls left aside).
    Returns the constraints it muted, to give back to _avc_unbend."""
    from mathutils import Matrix, Vector
    roles = info['roles']; muted = []
    for p in rig.pose.bones:
        for c in p.constraints:
            if c.name.startswith('Ava ') and not c.mute:
                c.mute = True; muted.append(c)
        p.matrix_basis = Matrix.Identity(4)
    bpy.context.view_layer.update()
    for name, role, deg, way, _ in _AVC_BENDS:
        if which and name not in which:
            continue
        for S in (('L', 'R') if role not in _AVC_BODY else ('',)):
            r = f'{role}.{S}' if S else role
            if r not in roles or roles[r] not in rig.pose.bones:
                continue
            pb = rig.pose.bones[roles[r]]
            kid = next((roles[k] for k in (f'hand.{S}' if role == 'lower_arm' else f'foot.{S}' if role == 'calf' else f'lower_arm.{S}' if role == 'upper_arm' else f'calf.{S}' if role == 'thigh' else 'chest' if role == 'spine' else '',) if k in roles), None)
            at = pb.head.copy()
            if role == 'hand':
                up = rig.pose.bones[roles[f'lower_arm.{S}']]
                axis = (at - up.head).normalized()
            else:
                there = rig.pose.bones[kid].head if kid else pb.tail
                along = (there - at).normalized()
                if way == 0:
                    axis = along.cross(Vector((0, 0, 1)))
                else:
                    axis = along.cross(Vector((0, way, 0)))
                if axis.length < 1e-4:
                    axis = Vector((1, 0, 0))
                axis.normalize()
            import math
            # All in the rig's own space: heads, the axis and the turn.
            turn = Matrix.Translation(at) @ Matrix.Rotation(math.radians(deg), 4, axis) @ Matrix.Translation(-at)
            pb.matrix = turn @ pb.matrix
            bpy.context.view_layer.update()
    return muted

def _avc_unbend(rig, muted, kept):
    for c in muted:
        c.mute = False
    for p in rig.pose.bones:
        p.matrix_basis = kept.get(p.name, p.matrix_basis)
    bpy.context.view_layer.update()

def _avc_faces(objs):
    """Every face's normal and area, evaluated (as it bends)."""
    import numpy as np
    deps = bpy.context.evaluated_depsgraph_get(); out = []
    for o in objs:
        ev = o.evaluated_get(deps); me = ev.to_mesh()
        me.calc_loop_triangles()
        n = len(me.loop_triangles)
        co = np.empty(len(me.vertices) * 3); me.vertices.foreach_get('co', co)
        mw = np.array(o.matrix_world); co = co.reshape(-1, 3) @ mw[:3, :3].T + mw[:3, 3]
        tri = np.empty(n * 3, dtype=np.int64); me.loop_triangles.foreach_get('vertices', tri); tri = tri.reshape(-1, 3)
        ev.to_mesh_clear()
        a, b, c = co[tri[:, 0]], co[tri[:, 1]], co[tri[:, 2]]
        cr = np.cross(b - a, c - a); area = np.linalg.norm(cr, axis=1) / 2
        out.append((tri, cr / np.maximum(area[:, None] * 2, 1e-12), area, (a + b + c) / 3))
    return out

def _avc_strays(rig, info, body):
    """Weights that reach across: the left side on a right bone, or a bone far
    from the one that holds most of a vertex."""
    import numpy as np
    roles = info['roles']; H = info.get('height', 1.8)
    par = {b.name: (b.parent.name if b.parent else None) for b in rig.data.bones}
    def hops(a, b):
        up = {}; n = a; k = 0
        while n:
            up[n] = k; n = par.get(n); k += 1
        n = b; k = 0
        while n and n not in up:
            n = par.get(n); k += 1
        return (up[n] + k) if n else 99
    across = 0; far = {}; heads = _avc_heads(rig)
    for o in body:
        mw = o.matrix_world; idx = {g.index: g.name for g in o.vertex_groups}
        for v in o.data.vertices:
            x = (mw @ v.co).x
            ws = sorted(((g.weight, idx.get(g.group)) for g in v.groups if g.weight > 0.1 and idx.get(g.group) in rig.data.bones), reverse=True)
            if not ws:
                continue
            for w, n in ws:
                s = _avc_side(n)
                if (s == 'l' and x < -0.03 * H) or (s == 'r' and x > 0.03 * H):
                    across += 1; break
            top = ws[0][1]
            for w, n in ws[1:]:
                if hops(top, n) > 6 and np.linalg.norm(heads[top] - heads[n]) > 0.25 * H:
                    k = tuple(sorted((top, n))); far[k] = far.get(k, 0) + 1
    return across, far

def _avc_bend_scores(rig, info, body):
    """[(bend, degrees, share of faces near the joint that turn inside out, share that squash flat)]"""
    import numpy as np
    roles = info['roles']; H = info.get('height', 1.8); out = []
    kept = {p.name: p.matrix_basis.copy() for p in rig.pose.bones}
    with _AvaAtRest():
        rest = _avc_faces(body)
    h = _avc_heads(rig)
    try:
        for name, role, deg, _, crease in _AVC_BENDS:
            muted = _avc_bend(rig, info, (name,))
            try:
                now = _avc_faces(body)
            finally:
                _avc_unbend(rig, muted, kept)
            joints = [h[roles[r]] for r in roles if r.split('.')[0] == role]
            folded = 0; near_n = 0; squashed = 0
            for (tri, n0, a0, c0), (_, n1, a1, c1) in zip(rest, now):
                near = np.zeros(len(tri), dtype=bool)
                for j in joints:
                    near |= np.linalg.norm(c0 - j, axis=1) < 0.08 * H
                near &= a0 > 1e-12
                if not near.any():
                    continue
                near_n += int(near.sum())
                folded += int(((np.einsum('ij,ij->i', n0, n1) < -0.2) & near).sum())
                squashed += int(((a1 < a0 * 0.25) & near).sum())
            if near_n:
                out.append((name, deg, folded / near_n, squashed / near_n, crease))
    finally:
        _avc_unbend(rig, [], kept)
    return out

def ava_check_bend():
    """Bend the character at the elbows, knees, shoulders, hips, wrists and
    spine, and say where the skin folds or pinches, and where weights reach
    across (one leg moving the other). Brings back a picture of the bends."""
    import numpy as np
    rig = _ava_rig(); info = _avc_info(rig); roles = info['roles']
    body = [o for o in _avc_body(rig) if any(m.type == 'ARMATURE' and m.object == rig for m in o.modifiers)]
    if not body:
        raise ValueError('ava_check_bend: the character is not skinned yet; ava_skin() first')
    said = []
    for name, deg, folded, squashed, crease in _avc_bend_scores(rig, info, body):
        over = folded + squashed - crease
        word = 'clean' if over < 0.05 else 'a little pinching' if over < 0.12 else 'folds over'
        said.append(f'{name} at {deg} degrees: {word}' + ('' if word == 'clean' else f' ({folded:.0%} of the faces round the joint turn inside out, {squashed:.0%} squash flat)'))
    across, far = _avc_strays(rig, info, body)
    if across:
        said.append(f'{across} vertices on one side are moved by a bone of the other side (usually legs or arms that touch the body or each other; part them or paint those weights)')
    for (a, b), k in sorted(far.items(), key=lambda x: -x[1])[:4]:
        if k >= 20:
            said.append(f'{k} vertices are moved by both {a} and {b}, which are far apart in the skeleton')
    _ava_ask({'kind': 'bend', 'label': 'The character bent at the elbows, knees, shoulders, hips and spine'})
    print('AVA_BEND: ' + '; '.join(said) + '. The picture of the bends comes back with this step')

def ava_show_joints():
    """Bring back the joints drawn on the character, from the front and the
    side, to see that each sits in the middle of its limb."""
    _ava_ask({'kind': 'joints', 'label': 'The joints on the character, front and side'})

# ── The pictures for joints and bends (taken after the step, from a copy) ───

def _avc_dot(a, x, y, r, col):
    import numpy as np
    h, w = a.shape[:2]
    y0, y1, x0, x1 = max(0, int(y - r)), min(h, int(y + r) + 1), max(0, int(x - r)), min(w, int(x + r) + 1)
    if y0 >= y1 or x0 >= x1:
        return
    yy, xx = np.mgrid[y0:y1, x0:x1]
    d = np.hypot(yy - y, xx - x)
    a[y0:y1, x0:x1, :3][d <= r] = (0, 0, 0)
    a[y0:y1, x0:x1, :3][d <= r - 1.5] = col

def _avc_line(a, p, q, col, width=1.5):
    import numpy as np
    n = int(max(abs(q[0] - p[0]), abs(q[1] - p[1]))) + 1
    for t in np.linspace(0, 1, n):
        x = p[0] + (q[0] - p[0]) * t; y = p[1] + (q[1] - p[1]) * t
        y0, y1, x0, x1 = int(y - width), int(y + width) + 1, int(x - width), int(x + width) + 1
        if 0 <= y0 and y1 <= a.shape[0] and 0 <= x0 and x1 <= a.shape[1]:
            a[y0:y1, x0:x1, :3] = col

def _avc_project(studio, p, w, h):
    from bpy_extras.object_utils import world_to_camera_view
    from mathutils import Vector
    c = world_to_camera_view(studio.sc, studio.cam, Vector(p))
    return c.x * w, (1 - c.y) * h

def _avc_look(studio, folder, file, look, shown):
    """'joints': the joints over the body; 'bend': the body bent."""
    import numpy as np
    rig = _ava_rig()
    info = _avc_info(rig); roles = info['roles']
    mains = _avc_main_bones(info)
    kept = {p.name: p.matrix_basis.copy() for p in rig.pose.bones}
    muted = []
    w, h = 400, 720
    views = ((0, 0), (90, 0)) if look['kind'] == 'joints' else ((0, 0), (90, 0), (38.66, 15))
    page = np.zeros((h, w * len(views) + 2 * (len(views) - 1), 4), dtype=np.float32); page[..., 3] = 1
    try:
        if look['kind'] == 'bend':
            muted = _avc_bend(rig, info)
        else:
            for p in rig.pose.bones:
                p.matrix_basis = kept[p.name]
            rig.data.pose_position = 'REST'
        bpy.context.view_layer.update()
        pts = _avl_points(shown)
        heads = _avc_heads(rig)
        for i, at in enumerate(views):
            a = _avl_card(studio.shot(pts, at, w, h))
            if look['kind'] == 'joints':
                lines = []
                for r, b in mains.items():
                    bone = rig.data.bones[b]; par = bone.parent
                    while par is not None and par.name not in mains.values():
                        par = par.parent
                    if par is not None:
                        lines.append((par.name, b))
                for pa, b in lines:
                    _avc_line(a, _avc_project(studio, heads[pa], w, h), _avc_project(studio, heads[b], w, h), (1, 1, 1))
                for r, b in mains.items():
                    col = (0.2, 0.85, 1.0) if r.endswith('.L') else (1.0, 0.55, 0.15) if r.endswith('.R') else (1.0, 0.9, 0.2)
                    x, y = _avc_project(studio, heads[b], w, h)
                    _avc_dot(a, x, y, 6, col)
                _avl_write(a, ('front: blue is their left, orange their right' if i == 0 else 'right side'), k=1)
            else:
                _avl_write(a, ('front', 'right side', 'three-quarter')[i], k=1)
            page[:, i * (w + 2):i * (w + 2) + w] = a
    finally:
        rig.data.pose_position = 'POSE'
        _avc_unbend(rig, muted, kept)
    _avl_save(page, os.path.join(folder, file))

# ── The file Unreal wants for a character ───────────────────────────────────

def _avc_turns(rig):
    """Each skeleton bone's resting turn, to notice one that changed."""
    return {b.name: [round(x, 5) for x in b.matrix_local.to_quaternion()] for b in rig.data.bones if not b.name.startswith(_AVC_TOOLS)}

def _avc_is_character(rig):
    return rig is not None and 'ava_skeleton' in rig

def _avc_posed(rig):
    """A pose someone set: a bone turned more than 0.05 degrees or moved more
    than 0.1 mm. Smaller is rounding left by putting the test bends back (found
    17 Dec 2026 in his Dawn Base Body: 0.03 mm), which wrote a "Pose" file of
    a character no one had posed."""
    import math
    return any(p.matrix_basis.to_quaternion().angle > math.radians(0.05) or p.matrix_basis.translation.length > 1e-4
               for p in rig.pose.bones)

def _avc_bake(src, dst, names, frames, name, scale=1.0, carry=None):
    """A new clip on dst: its bones keyed to where src's bones really are
    (controls and all), frame by frame. dst is src at this scale. A bone dst
    has and src does not (a root added for an engine) stays at rest. carry: the
    bone the character's travel goes on; without one it goes on dst itself."""
    import numpy as np
    from mathutils import Matrix
    act = bpy.data.actions.new(name)
    ad = dst.animation_data_create(); ad.action = act
    rest = {n: dst.data.bones[n].matrix_local for n in names}
    par = {}
    for n in names:
        up = dst.data.bones[n].parent
        par[n] = up.name if up and up.name in rest else None
    for n in names:
        dst.pose.bones[n].rotation_mode = 'QUATERNION'
    sc = bpy.context.scene
    trip = []                       # the character itself going somewhere, or turning: root motion
    def rel(M):                     # where it is now against where the clip starts, in the file's units
        R0 = trip[0].to_quaternion()
        t = R0.inverted() @ (M.translation - trip[0].translation) * scale
        return Matrix.Translation(t) @ (R0.inverted() @ M.to_quaternion()).to_matrix().to_4x4()
    for f in frames:
        sc.frame_set(int(f))
        trip.append(src.matrix_world.copy())
        pose = {}
        for n in names:
            sb = src.pose.bones.get(n)
            if sb is None:
                pose[n] = rest[n].copy(); continue
            m = sb.matrix.copy(); m.translation = m.translation * scale; pose[n] = m
        if carry:               # the whole skeleton goes with its root
            go = rel(trip[-1])
            for n in names:
                pose[n] = go @ pose[n]
        for n in names:
            p = par[n]
            if p:
                basis = (rest[p].inverted() @ rest[n]).inverted() @ (pose[p].inverted() @ pose[n])
            else:
                basis = rest[n].inverted() @ pose[n]
            loc, rot, sca = basis.decompose()
            if all(abs(x - 1) < 1e-3 for x in sca):     # arithmetic, not a real stretch
                basis = Matrix.LocRotScale(loc, rot, None)
            pb = dst.pose.bones[n]; pb.matrix_basis = basis
            for what in ('location', 'rotation_quaternion', 'scale'):
                pb.keyframe_insert(what, frame=f - frames[0] + 1, group=n)
    # In Unreal the rig object is the root bone, so travel goes on it, from
    # where the clip starts, in the file's units. So does the body's turn (18
    # Dec 2026), frame by frame in angles that carry on past a half turn.
    went = max((v.translation - trip[0].translation).length for v in trip) > 1e-5
    spun = max(trip[0].to_quaternion().rotation_difference(v.to_quaternion()).angle for v in trip) > 1e-4
    if not carry and (went or spun):
        dst.rotation_mode = 'XYZ'; e = None
        for f, v in zip(frames, trip):
            r = rel(v); dst.location = r.translation
            dst.keyframe_insert('location', frame=f - frames[0] + 1, group='root')
            if spun:
                e = r.to_euler('XYZ', e) if e else r.to_euler('XYZ')
                dst.rotation_euler = e
                dst.keyframe_insert('rotation_euler', frame=f - frames[0] + 1, group='root')
        dst.location = (0, 0, 0); dst.rotation_euler = (0, 0, 0)
    ad.action = None
    for n in names:                 # back at rest: the file's resting skeleton is read from here
        dst.pose.bones[n].matrix_basis.identity()
    return act

# Written as Epic writes its own: centimetres, a unit of 1, the root unscaled.
# (Blender's exporter otherwise puts a scale of 100 on the root, which Unreal
# keeps on the root's track: measured 17 Dec 2026.)
_AVC_FBX = dict(apply_unit_scale=False, global_scale=0.01, apply_scale_options='FBX_SCALE_NONE')

# Unity reads one unit as one metre (its manual: "1 m in the game world to be 1
# unit in the imported file"); written at full size so nothing is left scaled.
_AVC_FBX_UNITY = dict(apply_unit_scale=True, apply_scale_options='FBX_SCALE_ALL')

def _avc_unreal(out_dir, title):
    return _avc_export(out_dir, title, 'unreal')

def _avc_export(out_dir, title, engine='unreal'):
    """The character's mesh on its own game skeleton, every clip and a set pose
    baked onto that skeleton, the controls left behind. Unreal: SK_ .fbx and an
    A_ .fbx per clip. Unity: the same in metres, as its manual describes (mesh
    in one file, each animation in its own). Godot: one .glb with every clip.
    Unity and Godot are written from their manuals, not tested in them."""
    from mathutils import Matrix
    rig = _ava_rig(); info = _avc_info(rig)
    unreal = engine == 'unreal'
    n = ('SK_' if unreal else '') + title; said = []
    big = 100.0 if unreal else 1.0
    body = [o for o in _avc_body(rig) if any(m.type == 'ARMATURE' and m.object == rig for m in o.modifiers)]
    if not body:
        return [], ['The character is not skinned, so there is nothing to export on its skeleton yet: ava_skin() first.']
    names = [b.name for b in rig.data.bones if not b.name.startswith(_AVC_TOOLS)]
    clips = [(c, w) for c in _ava_clips() for w in c['who'] if w['thing'] == rig and _ava_curves(c['action'], w['slot'])]
    posed = not clips and _avc_posed(rig)
    turned = []
    if 'ava_turns' in rig:
        was = _avc_json.loads(rig['ava_turns'])
        from mathutils import Quaternion
        for b, q in _avc_turns(rig).items():
            if b in was and Quaternion(was[b]).rotation_difference(Quaternion(q)).angle > 0.01:
                turned.append(b)
    match = _avc_known_match(info['kind'], names)
    obj_name = 'Armature' if info.get('root_bone') or not unreal else info.get('object') or 'root'
    carry = None; added = None
    if not unreal:
        # Root motion in Unity and Godot is read from a bone, so the travel goes
        # on the root bone; a skeleton whose root became the object gets one back.
        carry = next((b.name for b in rig.data.bones if b.parent is None and b.name.lower() == 'root'), None)
        if carry is None:
            added = info.get('object') or 'root'
            while added in rig.data.bones:
                added += '_'
            carry = added
    sc = bpy.context.scene; frame = sc.frame_current
    stage = _AvmStage() if clips else None
    kept = {p.name: p.matrix_basis.copy() for p in rig.pose.bones}
    arm = None; baked = []; trips = {}; loops = {}; keyed = names; bones_out = names
    with _AvaBench() as b:
        try:
            for thing in [x for x in (bpy.data.objects.get(obj_name), bpy.data.armatures.get(obj_name)) if x]:
                b.renamed.append((thing, thing.name)); thing.name = '~' + obj_name
            arm = rig.data.copy(); arm.name = obj_name
            r = rig.copy(); r.data = arm; r.name = obj_name; r.animation_data_clear(); b.objects.append(r)
            r.matrix_world = Matrix.Identity(4)       # the skeleton at home, even if a clip has it mid-walk
            sc.collection.objects.link(r)
            r.hide_set(False); r.hide_viewport = False
            for p in r.pose.bones:
                for c in list(p.constraints):
                    p.constraints.remove(c)
                p.custom_shape = None
            bpy.context.view_layer.objects.active = r
            bpy.ops.object.mode_set(mode='EDIT')
            for e in [e for e in arm.edit_bones if e.name.startswith(_AVC_TOOLS)]:
                arm.edit_bones.remove(e)
            if added:
                tops = [e for e in arm.edit_bones if e.parent is None]
                e = arm.edit_bones.new(added); e.head = (0, 0, 0); e.tail = (0, 0, 0.2); e.roll = 0.0
                for t in tops:
                    t.parent = e
            bpy.ops.object.mode_set(mode='OBJECT')
            keyed = ([added] if added else []) + names
            bones_out = keyed
            for c in list(arm.collections_all):
                arm.collections.remove(c)
            arm.pose_position = 'POSE'
            # Built in centimetres and written with no unit change: Unreal then reads
            # every bone, key and vertex as it is, and its root keeps a scale of 1
            # (written in metres, Unreal put a scale of 100 on the root's track).
            if unreal:
                arm.transform(Matrix.Scale(100.0, 4))
            fps = sc.render.fps / (sc.render.fps_base or 1.0)
            if clips:
                used = set()
                for k, w in clips:
                    stage.play(k)
                    nm = _ava_title(k['name'])
                    while nm in used:
                        nm += '_B'
                    used.add(nm)
                    baked.append((nm, _avc_bake(rig, r, keyed, _avm_frames(k, 100000), '~' + nm, big, carry), (k['end'] - k['start']) / fps))
                    loops[nm] = bool(_ava_is_loop(k))
                    where = f'pose.bones["{carry}"].location' if carry else 'location'
                    ends = [(c.evaluate(c.range()[0]), c.evaluate(c.range()[1])) for c in _ava_curves(baked[-1][1]) if c.data_path == where]
                    if ends:
                        go = sum((b - a) ** 2 for a, b in ends) ** 0.5 / big
                        if go > 1e-4:
                            trips[nm] = go
            elif posed:
                baked.append(('Pose', _avc_bake(rig, r, keyed, [frame], '~Pose', big, carry), 0.0))
            with _AvaAtRest():
                def hold(o, p):
                    for g in [g for g in o.vertex_groups if g.name not in arm.bones]:
                        o.vertex_groups.remove(g)
                    loose = [v.index for v in o.data.vertices if sum(g.weight for g in v.groups) < 1e-4]
                    if loose:
                        home = info['roles'].get('hips', names[0])
                        (o.vertex_groups.get(home) or o.vertex_groups.new(name=home)).add(loose, 1.0, 'REPLACE')
                for o in body:
                    for m in o.modifiers:
                        if m.type == 'ARMATURE':
                            m.show_viewport = False; m.show_render = False
                try:
                    mesh = b.joined(n, body, 0, Matrix.Identity(4), hold)
                finally:
                    for o in body:
                        for m in o.modifiers:
                            if m.type == 'ARMATURE':
                                m.show_viewport = True; m.show_render = True
            if mesh is None:
                return [], ['There is nothing solid to export.']
            # The body on its skeleton, not where the last clip left the character
            # (a travelling walk put it 1.39 m ahead of its bones, 17 Dec 2026).
            mesh.data.transform(rig.matrix_world.inverted())
            if unreal:
                mesh.data.transform(Matrix.Scale(100.0, 4))
            mesh.parent = r; mesh.modifiers.new('Armature', 'ARMATURE').object = r
            tris = _ava_tris(mesh.data)
            # The mesh and its skeleton in one file, every clip in a file of its
            # own, as Epic ships its own characters: with a clip in the same file,
            # Unreal took the clip's first frame as the skeleton's resting pose.
            b.pick([r, mesh])
            if engine == 'godot':
                # One .glb, each clip a track of its own named as it plays; a
                # name ending in -loop is how Godot's glTF import sets looping.
                ad = r.animation_data_create(); ad.action = None
                for nm, act, _ in baked:
                    tr = ad.nla_tracks.new(); tr.name = nm + ('-loop' if loops.get(nm) else '')
                    lo, hi = act.frame_range
                    st = tr.strips.new(tr.name, int(round(lo)), act)
                    if hasattr(st, 'action_slot') and act.slots and st.action_slot is None:
                        st.action_slot = act.slots[0]
                bpy.ops.export_scene.gltf(filepath=os.path.join(out_dir, n + '.glb'), export_format='GLB', use_selection=True,
                                          export_apply=False, export_animations=bool(baked), export_animation_mode='NLA_TRACKS')
                for tr in list(ad.nla_tracks):
                    ad.nla_tracks.remove(tr)
                written = [n + '.glb']
                baked_files = []
            else:
                bpy.ops.export_scene.fbx(filepath=os.path.join(out_dir, n + '.fbx'), use_selection=True, object_types={'ARMATURE', 'MESH'},
                                         add_leaf_bones=False, use_armature_deform_only=False, bake_anim=False, use_mesh_modifiers=False,
                                         **(_AVC_FBX if unreal else _AVC_FBX_UNITY))
                written = [n + '.fbx']
                baked_files = baked
            b.pick([r])
            for nm, act, _ in baked_files:
                r.location = (0, 0, 0)          # a clip that does not travel must not keep where the last one ended
                r.animation_data_create().action = act
                f = f'A_{title}_{nm}.fbx' if unreal else f'{title}_{nm}.fbx'
                # The exporter writes the scene's frames, not the clip's: each
                # clip gets its own length (a swing written with a walk's frames
                # came out the walk's length, 17 Dec 2026).
                span = (sc.frame_start, sc.frame_end)
                lo, hi = act.frame_range
                sc.frame_start, sc.frame_end = int(round(lo)), max(int(round(lo)), int(round(hi)))
                # The exporter names the take after the scene, and Unity names the
                # clip after the take: "Walk", not "Scene".
                called = sc.name
                if not unreal:
                    sc.name = nm
                try:
                    bpy.ops.export_scene.fbx(filepath=os.path.join(out_dir, f), use_selection=True, object_types={'ARMATURE'}, add_leaf_bones=False,
                                             use_armature_deform_only=False, bake_anim=True, bake_anim_use_all_actions=False, bake_anim_use_nla_strips=False,
                                             bake_anim_force_startend_keying=True, bake_anim_simplify_factor=0.0,
                                             **(_AVC_FBX if unreal else _AVC_FBX_UNITY))
                finally:
                    sc.frame_start, sc.frame_end = span
                    sc.name = called
                written.append(f)
            if r.animation_data:
                r.animation_data.action = None
        finally:
            for nm, act, _ in baked:
                try:
                    bpy.data.actions.remove(act)
                except ReferenceError:
                    pass
            for o in [x for x in b.objects if x.type == 'ARMATURE']:
                b.objects.remove(o); bpy.data.objects.remove(o)
            if arm:
                try:
                    bpy.data.armatures.remove(arm)
                except ReferenceError:
                    pass
            for p in rig.pose.bones:
                p.matrix_basis = kept.get(p.name, p.matrix_basis)
            if stage:
                stage.home()
            else:
                sc.frame_set(frame)
    kind = _AVC_KINDS.get(info["kind"], info["kind"])
    def clip(nm, s, f=None):
        if not s:
            return (f or nm) + ' (the pose set on the controls, one frame)'
        bits = [f'{s:.2f} s'] + (['loops'] if loops.get(nm) else []) + ([f'moves {trips[nm]:.2f} m forward on its root bone'] if nm in trips else [])
        return (f or nm) + f' ({", ".join(bits)})'
    if unreal:
        said.append(f'{n}.fbx: a skeletal mesh on the {kind} skeleton from {info["file"]}, {tris:,} triangles, {len(names)} bones. In Unreal, import it and pick that skeleton (for Manny and Quinn: SK_Mannequin) to share its animations, or leave the skeleton empty to give it its own.')
        if baked:
            said.append('Each clip is a file of its own, to import onto the same skeleton after it: ' + ', '.join(clip(nm, s, f'A_{title}_{nm}.fbx') for nm, _, s in baked) + '.')
            if trips:
                said.append('A clip that moves carries it on its root bone, as Epic\'s own walks do: to have Unreal move the character by it (root motion), tick Enable Root Motion on that clip in Unreal; left off, it plays on the spot and the game moves the character.')
    elif engine == 'unity':
        said.append(f'{n}.fbx: the character on its {kind} skeleton, {tris:,} triangles, {len(bones_out)} bones, in metres. NOT TESTED IN UNITY: written as Unity\'s manual describes, so check it there.')
        said.append('In Unity, on its Rig tab choose Humanoid and Create From This Model; Unity asks for a T-pose, and if it says the character is not in one, Pose > Enforce T-Pose fixes that.')
        if baked:
            said.append('Each clip is a file of its own: ' + ', '.join(clip(nm, s, f'{title}_{nm}.fbx') for nm, _, s in baked) + f'. On each one\'s Rig tab choose Humanoid and Copy From Other Avatar, with {n}\'s avatar.')
            if trips:
                said.append('A clip that moves carries it on the root bone; Unity\'s Apply Root Motion on the Animator decides whether the character is moved by it.')
    else:
        said.append(f'{n}.glb: the character on its {kind} skeleton, {tris:,} triangles, {len(bones_out)} bones' + (', and every clip as an animation of its own: ' + ', '.join(clip(nm, s) for nm, _, s in baked) if baked else '') + '. NOT TESTED IN GODOT: written as Godot\'s manual describes, so check it there.')
        if any(loops.values()):
            said.append('A looping clip\'s name ends in -loop, which Godot\'s import reads as Loop and takes off the name.')
        said.append('To share animations with other humanoid characters, give it a Bone Map with SkeletonProfileHumanoid in Godot\'s Advanced Import Settings.')
        if trips:
            said.append(f'A clip that moves carries it on the "{carry}" bone: set that bone as the Root Motion Track on the AnimationTree or AnimationPlayer to have it move the character.')
    if added:
        said.append(f'The skeleton\'s root was the rig itself, as Unreal reads it, so a "{added}" bone was added at the floor for {_AVA_ENGINE_NAME[engine]}.')
    if match and unreal:
        miss, extra = match
        if miss:
            said.append(f'It is missing {len(miss)} of that skeleton\'s bones ({", ".join(miss[:6])}), so Unreal may refuse to put it on that skeleton.')
        if extra:
            said.append(f'It has {len(extra)} bones that skeleton does not ({", ".join(extra[:6])}); Unreal adds them to the skeleton.')
    if turned:
        said.append(f'{", ".join(turned[:6])} no longer rest at the skeleton\'s own turn, so its animations will play those wrong.')
    return written, said
`;

/** The character helpers in one paragraph, for the build tools' descriptions. */
export const CHARACTERS_SHORT =
  'CHARACTERS: a game skeleton from their own computer (design_get_skeleton), fitted to the body. ava_skeleton("ue5") says what a skeleton is; ' +
  'ava_rig_character(skeleton="ue5") fits it to the character (standing, facing -Y, arms away from the body) with controls CTRL_hand/foot/hips/head; ' +
  'ava_show_joints() brings back the joints over the body; ava_move_joint("left elbow", by=(0, 0.02, 0)) moves one, mirrored; ' +
  'ava_skin() skins it; ava_check_bend() bends it and brings back the picture. ' +
  'A character that is ALREADY rigged (their own .fbx/.glb, or Manny or Quinn from their own Unreal when there is no character): ava_use_rigged("manny" | "quinn" | file | None for the one in the scene) keeps its skeleton, body and skinning exactly and adds the same controls; no fitting or skinning. For Unreal: SK_<Name>.fbx, and A_<Name>_<Clip>.fbx for each clip or set pose. For Unity: <Name>.fbx and <Name>_<Clip>.fbx, in metres; for Godot: one <Name>.glb with every clip (a looping one named -loop). Unity and Godot files are written from their manuals and NOT tested in them: say so.';
