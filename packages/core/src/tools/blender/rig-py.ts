/**
 * Props that move, inside Blender: bones for lids, doors, wheels and drawers,
 * clips with weight, lights that warm up, and the one file Unreal wants for it
 * all (Blender animation plan, Phase 2, 17 Dec 2026). ONE copy, for Headless and
 * MCP; comes with game-py.ts.
 *
 * A clip stays a handful of keys on clean curves in the .blend, so the person
 * can tune it. Every frame is baked only in the exported copy.
 *
 * What Unreal does, tested by importing into 5.8 and 5.9 (17 Dec 2026):
 *  - One .glb with ONE joined mesh gives one skeletal mesh, every clip by name
 *    and length, proper PBR materials, and LODs named LOD0_, LOD1_. The .fbx
 *    gives a plainer material, and its LODs arrive empty or tipped over.
 *  - The rig must be called exactly "Armature", or its name becomes an extra
 *    bone above the root.
 *  - A shape key's movement arrives as a curve. Named "EmissiveStrength" it
 *    drives the imported material's brightness, once the curve is marked
 *    Material on the skeleton. On more than one LOD the curve loses its name.
 *  - UBX_ and friends are not read on a skeletal mesh; Unreal makes a Physics
 *    Asset of its own.
 *
 * Needs game-py.ts's helpers in scope.
 */

// prettier-ignore
export const BLENDER_RIG_PY = String.raw`
# ── Bones for the parts that move ────────────────────────────────────────────
_AVA_WAYS = {'up': (0, 0, 1), 'down': (0, 0, -1), 'left': (-1, 0, 0), 'right': (1, 0, 0), 'front': (0, -1, 0), 'forward': (0, -1, 0), 'back': (0, 1, 0)}
_AVA_WAY_NAMES = (('right', 'left'), ('back', 'front'), ('up', 'down'))

def _ava_way(x, what):
    from mathutils import Vector
    if isinstance(x, str):
        if x.lower() not in _AVA_WAYS:
            raise ValueError(f'{what}: "{x}" is not a direction. Use ' + ', '.join(k for k in _AVA_WAYS if k != 'forward') + ', or (x, y, z)')
        return Vector(_AVA_WAYS[x.lower()])
    v = Vector(x)
    if v.length < 1e-6:
        raise ValueError(f'{what}: a direction needs a length')
    return v.normalized()

def _ava_goes(v, least=0.1):
    """A move in words: "0.31 m up, 0.25 m back"."""
    most = max(abs(c) for c in v)
    return ', '.join(f'{abs(v[i]):.2f} m {_AVA_WAY_NAMES[i][v[i] < 0]}' for i in sorted(range(3), key=lambda i: -abs(v[i])) if abs(v[i]) > max(most * least, 1e-5)) or 'nowhere'

class _AvaAtRest:
    """Every rig in its resting pose for a moment, so parts are measured closed."""
    def __enter__(self):
        self.was = [(o.data, o.data.pose_position) for o in bpy.context.scene.objects if o.type == 'ARMATURE']
        for d, _ in self.was:
            d.pose_position = 'REST'
        bpy.context.view_layer.update()
        return self
    def __exit__(self, *a):
        for d, p in self.was:
            try:
                d.pose_position = p
            except ReferenceError:
                pass
        bpy.context.view_layer.update()
        return False

def _ava_rig(make=False):
    """The model's rig. One is all an engine takes for one model."""
    rigs = [o for o in bpy.context.scene.objects if o.type == 'ARMATURE' and _ava_shown(o)]
    if len(rigs) > 1:
        mine = [r for r in rigs if any('ava_part' in b for b in r.data.bones)]
        if len(mine) != 1:
            raise ValueError('There is more than one rig here: ' + ', '.join(r.name for r in rigs) + '. A model takes one; join them (Ctrl+J in Blender) or hide the other')
        rigs = mine
    if rigs or not make:
        return rigs[0] if rigs else None
    d = bpy.data.armatures.new('Rig'); r = bpy.data.objects.new('Rig', d)
    bpy.context.scene.collection.objects.link(r)
    r.show_in_front = True
    _ava_edit_bones(r, lambda eb: _ava_upright(eb.new('root'), (0, 0, 0), 0.2))
    return r

def _ava_upright(e, head, length):
    """A bone standing straight up: in an engine its resting turn is all zeros."""
    from mathutils import Vector
    e.head = Vector(head); e.tail = Vector(head) + Vector((0, 0, length)); e.roll = 0
    return e

def _ava_edit_bones(rig, work):
    """Change the bones themselves. What hangs on them stays where it is."""
    vl = bpy.context.view_layer
    with _AvaBench(), _AvaAtRest():
        hung = [(o, o.matrix_world.copy()) for o in bpy.context.scene.objects if o.parent == rig and o.parent_type == 'BONE']
        hid = rig.hide_get(); rig.hide_set(False)
        vl.objects.active = rig
        mirror = rig.data.use_mirror_x; rig.data.use_mirror_x = False
        bpy.ops.object.mode_set(mode='EDIT')
        try:
            out = work(rig.data.edit_bones)
        finally:
            bpy.ops.object.mode_set(mode='OBJECT')
            rig.data.use_mirror_x = mirror; rig.hide_set(hid)
        vl.update()
        for o, m in hung:
            o.matrix_world = m
        vl.update()
    return out

def _ava_root(rig):
    """The bone everything rides on. A lone bone by another name is a part's own
    bone, on a rig made without a root (the engine file gets one)."""
    tops = [b for b in rig.data.bones if b.parent is None]
    return next((b.name for b in tops if b.name.lower() in ('root', 'base', 'body', 'main', 'origin')), None) \
        or next((b.name for b in tops if b.children), None)

def _ava_skin(o, rig):
    """The share of a part each bone holds: {bone: 0..1}; None when it is not skinned."""
    if o.type != 'MESH' or not any(m.type == 'ARMATURE' and m.object == rig for m in o.modifiers):
        return None
    names = {g.index: g.name for g in o.vertex_groups if g.name in rig.data.bones}
    held = {}
    for v in o.data.vertices:
        for g in v.groups:
            if g.group in names and g.weight > 1e-4:
                held[names[g.group]] = held.get(names[g.group], 0) + g.weight
    n = sum(held.values())
    return {k: v / n for k, v in held.items()} if n else {}

def _ava_bone_of(o, rig):
    """The bone that carries this part, through whatever it hangs on. None: no bone."""
    while o is not None:
        if o.parent == rig and o.parent_type == 'BONE':
            return o.parent_bone
        s = _ava_skin(o, rig)
        if s:
            return max(s, key=s.get)
        o = o.parent
    return None

def _ava_near(axis, choices):
    """The choice that lies closest to this line, and which way along it."""
    best = max(range(len(choices)), key=lambda i: abs(axis.dot(choices[i])) - i * 1e-4)
    return choices[best] * (1 if axis.dot(choices[best]) >= 0 else -1)

def _ava_hinge(label, opens, axis, head, mid, pts, size, lines):
    """The line a thing turns round, pointing so that plus opens it."""
    from mathutils import Vector
    way = _ava_way(opens, 'ava_bone') if opens is not None else None
    arm = mid - head
    if axis is not None:
        if isinstance(axis, str) and axis.upper() not in ('X', 'Y', 'Z'):
            raise ValueError(f'ava_bone: axis is "X", "Y", "Z" or a direction (x, y, z), not "{axis}"')
        turn = lines['XYZ'.index(axis.upper())].copy() if isinstance(axis, str) else _ava_way(axis, 'ava_bone')
    else:
        c = arm.cross(way)
        if c.length < size * 0.1:
            raise ValueError(f'ava_bone: {label} turns round ({head.x:.3f}, {head.y:.3f}, {head.z:.3f}), which is ' + ('its own middle' if arm.length < size * 0.1 else f'straight {opens} from its middle')
                             + ', so opening it cannot be worked out from there. Give the hinge (at="back bottom", or ava_pivot first), or the axis for something that spins')
        turn = _ava_near(c, lines).copy()
    if way is not None:
        across = arm - turn * arm.dot(turn)
        tip = mid if across.length > size * 0.05 else max(pts, key=lambda p: p.z) if abs(turn.z) < 0.7 else min(pts, key=lambda p: p.y)
        moved = turn.cross(tip - head)
        if abs(moved.dot(way)) < moved.length * 0.2 or moved.length < 1e-6:
            raise ValueError(f'ava_bone: turning {label} round that axis does not take it {opens}. It goes ' + _ava_goes(moved) + ', or the other way')
        if moved.dot(way) < 0:
            turn = -turn
    return turn

def _ava_bone_there(rig, name, opens, axis, slides):
    """A bone that is there already and holds its share of one joined mesh: learn
    which way it opens, and change nothing about it."""
    from mathutils import Vector
    import math
    b = rig.data.bones[name]; kin = {name} | {k.name for k in b.children_recursive}
    with _AvaAtRest():
        pts = []
        for o in bpy.context.scene.objects:
            if o.type not in _AVA_SOLIDS or not _ava_shown(o):
                continue
            if _ava_skin(o, rig):
                g = {g.index for g in o.vertex_groups if g.name in kin}
                pts += [o.matrix_world @ v.co for v in o.data.vertices if sum(x.weight for x in v.groups if x.group in g) > 0.5]
            elif _ava_bone_of(o, rig) in kin:
                pts += _ava_world_points([o])
        if not pts:
            raise ValueError(f'ava_bone: no part follows the bone {name}')
        lo = Vector([min(p[i] for p in pts) for i in range(3)]); hi = Vector([max(p[i] for p in pts) for i in range(3)])
        mid = (lo + hi) / 2; size = max((hi - lo).length, 1e-4)
        rest = rig.matrix_world @ b.matrix_local
        cols = [c.normalized() for c in rest.to_3x3().col]; head = rest.translation.copy()
        world = [Vector((1, 0, 0)), Vector((0, 1, 0)), Vector((0, 0, 1))]
        turn = _ava_hinge(name, opens, axis, head, mid, pts, size, world + cols) if opens is not None or axis is not None else None
        slide = _ava_way(slides, 'ava_bone') if slides is not None else None
    said = []
    for k, v in (('turn', turn), ('slide', slide)):
        if v is None:
            if 'ava_' + k in b:
                del b['ava_' + k]
            continue
        i = max(range(3), key=lambda i: abs(v.dot(cols[i])))
        if abs(v.dot(cols[i])) < 0.999:
            raise ValueError(f'ava_bone: the bone {name} is not lined up with the way it has to go, so one clean curve cannot move it. Turn the bone in Edit Mode, or give the axis it has: ' + ', '.join(str(tuple(round(x, 2) for x in c)) for c in cols))
        b['ava_' + k] = [i, 1 if v.dot(cols[i]) > 0 else -1]
    # Prove it on the real bone.
    pb = rig.pose.bones[name]; was = [(p, p.matrix_basis.copy()) for p in rig.pose.bones]
    ad = rig.animation_data; act = (ad.action, ad.action_slot) if ad and ad.action else None
    try:
        if act:
            ad.action = None
        for p, _ in was:
            p.matrix_basis.identity()
        from mathutils import Matrix
        for k, amount in (('turn', math.radians(45)), ('slide', size)):
            if 'ava_' + k not in b:
                continue
            i, s = b['ava_' + k]; unit = Vector([s if j == i else 0 for j in range(3)])
            pb.matrix_basis = Matrix.Rotation(amount, 4, unit) if k == 'turn' else Matrix.Translation(unit * amount)
            bpy.context.view_layer.update()
            move = rig.matrix_world @ pb.matrix @ rig.matrix_world.inverted() @ (rig.matrix_world @ b.matrix_local @ rig.matrix_world.inverted()).inverted()
            a = sum((move @ p - p for p in pts), Vector()) / len(pts)
            pb.matrix_basis.identity()
            want = opens if k == 'turn' else slides
            if want is not None and a.length > size * 0.02 and a.dot(_ava_way(want, 'ava_bone')) <= 0:
                raise RuntimeError(f'ava_bone: {name} went the wrong way when it was tried. Tell them; this is a fault in the helper')
            said.append((f'plus opens it: tried at 45 degrees, its middle goes {_ava_goes(a)}' if a.length > size * 0.02 else 'it turns on the spot') if k == 'turn' else f'plus slides it {slides}')
    finally:
        for p, m in was:
            p.matrix_basis = m
        if act:
            ad.action, ad.action_slot = act
        bpy.context.scene.frame_set(bpy.context.scene.frame_current)
    print(f'AVA_BONE: {name} was there already and is left as it is. ' + '; '.join(said).capitalize() + f'. Use its name in ava_clip: "{name}"')
    return name

def ava_bone(part, opens=None, axis=None, at=None, slides=None, name=None, on=None):
    """A bone for a part that moves: a lid, a door, a wheel, a drawer, a latch.
    opens: the way it goes as it opens ("up", "front", "left"...), and from then
    on PLUS degrees always opens it. A wheel: axis="X", opens="front" (its top
    goes to the front). slides="front" for a drawer: plus metres pulls it out.
    It turns where ava_pivot() put its turning point, or at: the same words
    ("back bottom"), a point, or an object's name. axis is only needed when the
    part turns round its own middle. on: the part or bone it rides on, when that is not
    what it is parented to. Call it with the part in its resting position. The
    rig is made for you, and things parented to the part go with it. When a model
    is one joined mesh with a rig of its own, give the bone's name instead:
    ava_bone("lid", opens="up")."""
    from mathutils import Vector, Matrix
    import math
    if opens is None and axis is None and slides is None:
        raise ValueError('ava_bone: say which way it goes. opens="up" for a lid, opens="front" for a door, slides="front" for a drawer, axis="X", opens="front" for a wheel')
    if isinstance(part, str) and part not in bpy.data.objects and _ava_rig() and part in _ava_rig().data.bones:
        return _ava_bone_there(_ava_rig(), part, opens, axis, slides)
    o = _ava_part(part, 'ava_bone')
    if o.type not in _AVA_SOLIDS + ('EMPTY',):
        raise ValueError(f'ava_bone: {o.name} is a {o.type.lower()}, which has no surface to move')
    rig = _ava_rig(True); root = _ava_root(rig)
    with _AvaAtRest():
        pts = _ava_world_points(_ava_family(o) or [o])
        if not pts:
            raise ValueError(f'ava_bone: {o.name} has no surface to measure')
        lo = Vector([min(p[i] for p in pts) for i in range(3)]); hi = Vector([max(p[i] for p in pts) for i in range(3)])
        mid = (lo + hi) / 2; size = max((hi - lo).length, 1e-4)
        had = _ava_bone_of(o, rig)
        skin = _ava_skin(o, rig)
        own = had if had and had != root and (rig.data.bones[had].get('ava_part') in (None, o.name)) and (skin or o.parent == rig) \
            and not any(k != o and k.parent == rig and k.parent_type == 'BONE' and k.parent_bone == had for k in bpy.context.scene.objects) else None
        if skin and max(skin.values()) < 0.999:
            raise ValueError(f'ava_bone: {o.name} is one mesh shared by the bones {", ".join(skin)}. Name the bone that moves instead of the part, e.g. ava_bone("{min(skin, key=skin.get)}", ...)')
        head = _ava_spot(at, _ava_world_points([o]) or pts, 'ava_bone') if at is not None else rig.matrix_world @ rig.data.bones[own].head_local if own else o.matrix_world.translation.copy()
        world = [Vector((1, 0, 0)), Vector((0, 1, 0)), Vector((0, 0, 1))]
        lines = world + [c.normalized() for c in o.matrix_world.to_3x3().col if c.length > 1e-9]
        turn = slide = None
        if slides is not None:
            slide = _ava_way(slides, 'ava_bone')
        if axis is not None or opens is not None:
            turn = _ava_hinge(o.name, opens, axis, head, mid, pts, size, lines)

        # The bone stands upright unless the hinge is tilted; then its X runs along the hinge.
        up = [Vector((1, 0, 0)), Vector((0, 0, 1)), Vector((0, -1, 0))]
        lead = turn if turn is not None else slide
        if max(abs(lead.dot(u)) for u in up) < 0.9999:
            x = lead.copy(); y = (world[2] - x * x.z) if abs(x.z) < 0.9 else (world[1] - x * x.y)
            y.normalize(); up = [x, y, x.cross(y)]
        if own:
            now = (rig.matrix_world @ rig.data.bones[own].matrix_local).to_3x3().normalized()
            fits = all(v is None or max(abs(v.dot(c)) for c in now.col) > 0.9995 for v in (turn, slide))
            used = [c['name'] for c in _ava_clips() for w in c['who'] if w['thing'] == rig and any(f.data_path.startswith(f'pose.bones["{bpy.utils.escape_identifier(own)}"]') for f in _ava_curves(c['action'], w['slot']))]
            if fits:
                up = [c.copy() for c in now.col]
            elif used:
                raise ValueError(f'ava_bone: {own} is turned another way and {", ".join(used)} already uses it, so changing it would change them. Take those clips off first, or give the axis it has')
        def local(v):
            if v is None:
                return None
            i = max(range(3), key=lambda i: abs(v.dot(up[i])))
            if abs(v.dot(up[i])) < 0.9995:
                raise ValueError('ava_bone: it cannot slide at a slant to the way it turns. Give the slide a part and a bone of its own')
            return [i, 1 if v.dot(up[i]) > 0 else -1]
        chan = {'turn': local(turn), 'slide': local(slide)}

        bone = own or name or _ava_plain(o.name).lower() + '_bone'
        if not own:
            taken = {b.name for b in rig.data.bones} | {x.name for x in bpy.data.objects}
            stem = bone; n = 2
            while bone in taken:
                bone = f'{stem}_{n}'; n += 1
        rides = None
        if on is not None:
            rides = on if isinstance(on, str) and on in rig.data.bones else _ava_bone_of(_ava_part(on, 'ava_bone'), rig)
            if rides is None:
                raise ValueError(f'ava_bone: {on} has no bone yet. Give it one first')
        elif not own:
            rides = (had if had != bone else None) or root
        kin = {k.name for k in [o, *o.children_recursive]}
        riders = [b.name for b in rig.data.bones if b.name != bone and 'ava_part' in b and (bpy.data.objects.get(b['ava_part']) or {}).get('ava_from') in kin]

    def build(eb):
        e = eb[bone] if bone in eb else eb.new(bone)
        m = Matrix((up[0], up[1], up[2])).transposed().to_4x4(); m.translation = head
        if not (own and fits):
            e.head = (0, 0, 0); e.tail = (0, 0, size * 0.3)
            e.matrix = rig.matrix_world.inverted() @ m
        elif at is not None:
            by = rig.matrix_world.inverted() @ head - e.head
            e.head += by; e.tail += by
        e.use_connect = False
        if rides:
            e.parent = eb[rides]
        for r in riders:
            eb[r].use_connect = False; eb[r].parent = e
    _ava_edit_bones(rig, build)
    b = rig.data.bones[bone]
    b['ava_part'] = o.name
    for k, v in chan.items():
        if v:
            b['ava_' + k] = v
        elif 'ava_' + k in b:
            del b['ava_' + k]
    pb = rig.pose.bones[bone]
    if not own:
        pb.rotation_mode = 'XYZ'
        with _AvaAtRest():
            was = o.matrix_world.copy()
            if o.parent and o.parent != rig:
                o['ava_from'] = o.parent.name
            for m in [m for m in o.modifiers if m.type == 'ARMATURE' and m.object == rig]:
                o.modifiers.remove(m)        # held by the rig's root until now
            o.parent = rig; o.parent_type = 'BONE'; o.parent_bone = bone
            bpy.context.view_layer.update()
            o.matrix_world = was
    elif chan['turn'] and pb.rotation_mode in ('QUATERNION', 'AXIS_ANGLE') and not used:
        pb.rotation_mode = 'XYZ'

    # Prove it: move the real bone, and measure the real part.
    ad = rig.animation_data; act = (ad.action, ad.action_slot) if ad and ad.action else None
    pose = [(p, p.matrix_basis.copy()) for p in rig.pose.bones]
    said = []
    try:
        if act:
            ad.action = None
        for p, _ in pose:
            p.matrix_basis.identity()
        fam = _ava_family(o) or [o]
        start = _ava_world_points(fam)
        for k, amount in (('turn', math.radians(45)), ('slide', size)):
            if chan[k]:
                i, s = chan[k]
                setattr_to = pb.rotation_euler if k == 'turn' and pb.rotation_mode not in ('QUATERNION', 'AXIS_ANGLE') else pb.location if k == 'slide' else None
                if setattr_to is None:
                    continue
                setattr_to[i] = s * amount
                end = _ava_world_points(fam)
                setattr_to[i] = 0
                a = sum((y - x for x, y in zip(start, end)), Vector()) / len(start)
                if k == 'slide':
                    said.append('plus slides it ' + ', '.join(n for n in [_AVA_WAY_NAMES[j][a[j] < 0] for j in sorted(range(3), key=lambda j: -abs(a[j])) if abs(a[j]) > a.length * 0.1]))
                    if a.dot(slide) <= 0:
                        raise RuntimeError(f'ava_bone: {o.name} went the wrong way when it was tried. Tell them; this is a fault in the helper')
                    continue
                if a.length < size * 0.02:
                    t = max(range(len(start)), key=lambda j: start[j].z) if abs(turn.z) < 0.7 else min(range(len(start)), key=lambda j: start[j].y)
                    said.append(f'it turns on the spot; plus takes its {"top" if abs(turn.z) < 0.7 else "front"} {_ava_goes(end[t] - start[t]).split(",")[0].split(" m ")[-1]}')
                else:
                    said.append(f'plus opens it: tried at 45 degrees, its middle goes {_ava_goes(a)}')
                    if opens is not None and a.dot(_ava_way(opens, 'ava_bone')) <= 0:
                        raise RuntimeError(f'ava_bone: {o.name} went the wrong way when it was tried. Tell them; this is a fault in the helper')
    finally:
        for p, m in pose:
            p.matrix_basis = m
        if act:
            ad.action, ad.action_slot = act
        bpy.context.scene.frame_set(bpy.context.scene.frame_current)
    print(f'AVA_BONE: {o.name} is on {bone}, riding on {b.parent.name if b.parent else "nothing"}, at ({head.x:.3f}, {head.y:.3f}, {head.z:.3f}). ' + '; '.join(said).capitalize()
          + (f'. On it now, as it carries them: {", ".join(riders)}' if riders else ''))
    return bone

# ── Light that moves with the clip ───────────────────────────────────────────
# One number on the rig, "glow", from 0 (off) to 1 (full), keyed like a bone.
# Every glowing material follows it, at its own strength.

def _ava_glow_sockets():
    out = []; seen = set()
    for o in bpy.context.scene.objects:
        if o.type not in _AVA_SOLIDS or not _ava_shown(o):
            continue
        for sl in o.material_slots:
            m = sl.material
            if not m or m.name in seen or not m.node_tree:
                continue
            seen.add(m.name)
            for n in m.node_tree.nodes:
                if n.type == 'BSDF_PRINCIPLED':
                    c, s = n.inputs['Emission Color'], n.inputs['Emission Strength']
                elif n.type == 'EMISSION':
                    c, s = n.inputs['Color'], n.inputs['Strength']
                else:
                    continue
                if c.links or max(c.default_value[:3]) > 0:
                    out.append((m, s, s.path_from_id('default_value')))
    return out

def _ava_glow_drivers():
    """(material, node tree, the driver) for every light that follows the rig."""
    return [(m, m.node_tree, d) for m in bpy.data.materials if m.node_tree and m.node_tree.animation_data
            for d in m.node_tree.animation_data.drivers if any(v.name == 'glow' for v in d.driver.variables)]

def _ava_glow_link():
    """Every glowing material follows the rig: again after a bake made a new one,
    or a light was added. How bright full is stays the material's own number."""
    rig = next((o for o in bpy.context.scene.objects if o.type == 'ARMATURE' and 'glow' in o), None)
    if rig is None:
        return []
    led = {(m.name, d.data_path) for m, _, d in _ava_glow_drivers()}
    for m, s, path in _ava_glow_sockets():
        if (m.name, path) in led or s.links or s.default_value <= 0:
            continue
        m['glow_strength'] = float(s.default_value)
        # Blender does not notice a new property by itself, and a driver that once
        # looked for one it could not find stays switched off.
        m.update_tag(); rig.update_tag(); bpy.context.view_layer.update()
        f = m.node_tree.driver_add(path); d = f.driver
        for x in list(f.modifiers):
            f.modifiers.remove(x)
        d.type = 'SCRIPTED'
        for var, kind, of, p in (('glow', 'OBJECT', rig, '["glow"]'), ('full', 'MATERIAL', m, '["glow_strength"]')):
            v = d.variables.new(); v.name = var; v.type = 'SINGLE_PROP'
            v.targets[0].id_type = kind; v.targets[0].id = of; v.targets[0].data_path = p
        d.expression = 'glow * full'
    return sorted({m.name for m, _, _ in _ava_glow_drivers()})

class _AvaFullGlow:
    """Lights at full while baking or exporting, wherever the clip stands:
    closed, they would come out black for good."""
    def __enter__(self):
        self.off = []
        for m, nt, d in _ava_glow_drivers():
            if not d.mute:
                d.mute = True; self.off.append(d)
            try:
                node = nt.path_resolve(d.data_path.rsplit('.', 1)[0])
                node.default_value = float(m.get('glow_strength', 1.0))
            except Exception:
                pass
        if self.off:
            bpy.context.view_layer.update()
        return self
    def __exit__(self, *a):
        for d in self.off:
            try:
                d.mute = False
            except ReferenceError:
                pass                     # a bake replaced the material
        if self.off:
            bpy.context.view_layer.update()
        return False

# ── Clips ────────────────────────────────────────────────────────────────────

class _AvaQuatCurve:
    """A bone made by hand often turns by quaternions: four curves for one angle.
    This reads them as the one angle, in radians."""
    def __init__(self, curves, i):
        from types import SimpleNamespace as N
        self.w, self.v = curves.get(0), curves.get(i + 1)
        most = self.v or self.w
        self.keyframe_points = [N(co=N(x=p.co.x, y=self.evaluate(p.co.x))) for p in most.keyframe_points]
    def evaluate(self, f):
        import math
        return 2 * math.atan2(self.v.evaluate(f) if self.v else 0.0, self.w.evaluate(f) if self.w else 1.0)

def _ava_channels(rig):
    """What a clip can key: {(bone, 'turn' or 'slide'): (path, index, scale)}"""
    import math
    out = {}
    for b in rig.data.bones:
        at = f'pose.bones["{bpy.utils.escape_identifier(b.name)}"].'
        quat = rig.pose.bones[b.name].rotation_mode == 'QUATERNION'
        for k, path, per in (('turn', 'rotation_quaternion' if quat else 'rotation_euler', math.radians(1)), ('slide', 'location', 1.0)):
            if 'ava_' + k in b:
                i, s = b['ava_' + k]
                out[(b.name, k)] = (at + path, int(i), s * per)
    if 'glow' in rig:
        out[('glow', 'glow')] = ('["glow"]', 0, 1.0)
    return out

def _ava_rig_curves(action, rig):
    """{channel: its curve in this clip}"""
    slot = next((w['slot'] for c in _ava_clips() if c['action'] == action for w in c['who'] if w['thing'] == rig), None)
    if slot is None:
        return {}
    by = {(c.data_path, c.array_index): c for c in _ava_curves(action, slot)}
    out = {}
    for k, (p, i, _) in _ava_channels(rig).items():
        if p.endswith('rotation_quaternion'):
            four = {n: by[(p, n)] for n in range(4) if (p, n) in by}
            if four:
                out[k] = _AvaQuatCurve(four, i)
        elif (p, i) in by:
            out[k] = by[(p, i)]
    return out

def _ava_pose_at(action, rig, end):
    """Where a clip starts (end=False) or ends, in degrees, metres and share of light."""
    ch = _ava_channels(rig); got = _ava_rig_curves(action, rig)
    f = action.frame_range[1 if end else 0]
    return {k: (got[k].evaluate(f) / ch[k][2] if k in got else 0.0) for k in ch}

def _ava_clip_now(action):
    c = next((c for c in _ava_clips() if c['action'] == action), None)
    return _ava_clip_print(c) if c else ''

def _ava_off(k, v):
    return f'{v:.0f} degrees' if k[1] == 'turn' else f'{v * 100:.1f} cm' if k[1] == 'slide' else f'light at {v:.0%}'

def _ava_gaps(rig, action, before):
    """Where a clip does not pick up from the one before it."""
    a = _ava_pose_at(before, rig, True); b = _ava_pose_at(action, rig, False)
    far = {'turn': 0.5, 'slide': 0.001, 'glow': 0.02}
    return [f'{k[0]} is at {_ava_off(k, a[k])} when {before.name} ends, and {action.name} starts it at {_ava_off(k, b[k])}' for k in a if abs(a[k] - b[k]) > far[k[1]]]

def _ava_set_notes():
    """Clips made to follow one another that no longer meet, whoever changed them."""
    out = []
    try:
        rig = _ava_rig()
    except ValueError:
        return out
    for a in (bpy.data.actions if rig else ()):
        b = bpy.data.actions.get(a.get('ava_follows') or '')
        if b and _ava_rig_curves(a, rig) and _ava_rig_curves(b, rig):
            gaps = _ava_gaps(rig, a, b)
            if gaps:
                out.append(f'{a.name} should pick up where {b.name} ends, or it jumps in the game: ' + '; '.join(gaps[:4]) + '.')
    return out

def _ava_key_list(v, what):
    out = []
    for k in v:
        if not isinstance(k, (list, tuple)) or len(k) not in (2, 3):
            raise ValueError(f'ava_clip: {what} takes (seconds, value) pairs, e.g. [(0, 0), (0.8, 100)]')
        if len(k) == 3 and k[2] not in ('smooth', 'even', 'in', 'out', 'snap'):
            raise ValueError(f'ava_clip: {what}: "{k[2]}" is not a way to get there. Use smooth, even, in (gathers speed), out (slows down) or snap')
        out.append((float(k[0]), float(k[1]), k[2] if len(k) == 3 else None))
    if not out or any(b[0] <= a[0] for a, b in zip(out, out[1:])) or out[0][0] < 0:
        raise ValueError(f'ava_clip: the times for {what} must start at 0 or later and go up')
    return out

def _ava_settled(keys, share, fps):
    """The finish that gives weight, inside the time given: past the stop and
    back, or a small bounce when something falls shut."""
    last = next((i for i in range(len(keys) - 1, 0, -1) if abs(keys[i][1] - keys[i - 1][1]) > 1e-6), 0)
    if not last or not share or keys[last][2] is not None:
        return keys, None
    (t0, v0, _), (t1, v1, _) = keys[last - 1], keys[last]
    d = v1 - v0
    if (t1 - t0) * fps < 8:
        return keys, None                # too quick to see
    a = t0 + (t1 - t0) * 0.7; b = t0 + (t1 - t0) * 0.86
    if abs(v1) < 1e-6:
        new = [(a, 0.0, 'in'), (b, -d * share, 'out'), (t1, 0.0, 'in')]; how = 'shuts with a small bounce'
    else:
        new = [(a, v1 + d * share, None), (b, v1 - d * share * 0.3, None), (t1, v1, None)]; how = 'goes a little past and settles'
    return keys[:last] + new + keys[last + 1:], how

def _ava_write(bag, where, ks, fps, label):
    """Keys for one channel: few, clean, and easy to take hold of in Blender."""
    import math
    path, i, per = where
    frames = []
    for t, _, _ in ks:
        f = 1 + round(t * fps)
        frames.append(max(f, frames[-1] + 1) if frames else f)
    def curve(index, value):
        c = bag.fcurves.new(path, index=index, group_name=label)
        for f, (_, v, _) in zip(frames, ks):
            c.keyframe_points.insert(f, value(v * per), options={'FAST'})
        for n, p in enumerate(c.keyframe_points):
            p.handle_left_type = p.handle_right_type = 'AUTO_CLAMPED'
            e = ks[n + 1][2] if n + 1 < len(ks) else None
            p.interpolation = {'even': 'LINEAR', 'snap': 'CONSTANT', 'in': 'QUAD', 'out': 'QUAD'}.get(e, 'BEZIER')
            if e in ('in', 'out'):
                p.easing = 'EASE_IN' if e == 'in' else 'EASE_OUT'
        c.update()
    if not path.endswith('rotation_quaternion'):
        curve(i, lambda v: v)
        return
    if any(abs(b[1] - a[1]) > 180 for a, b in zip(ks, ks[1:])):
        raise ValueError(f'ava_clip: {label} is set to turn by quaternions in Blender, which cannot go more than 180 degrees between two keys. Put a key in between')
    for n in range(4):
        curve(n, lambda v, n=n: math.cos(v / 2) if n == 0 else math.sin(v / 2) if n == i + 1 else 0.0)

def _ava_reversed(action, rig):
    """A clip's moves backwards. The moves she gave when they are as she made
    them; else, tuned by hand, each part's start, end and when it moves."""
    import json
    asked = json.loads(action.get('ava_moves') or 'null')
    if asked and action.get('ava_print') == _ava_clip_now(action):
        long = max(k[-1][0] for k in asked.values())
        return {tuple(n.split('|')): [(long - t, v, None) for t, v, _ in reversed(k)] for n, k in asked.items()}, long
    ch = _ava_channels(rig); fps = bpy.context.scene.render.fps / bpy.context.scene.render.fps_base
    f0, f1 = action.frame_range; out = {}
    for k, c in _ava_rig_curves(action, rig).items():
        v = [(p.co.x, p.co.y / ch[k][2]) for p in c.keyframe_points]
        a, b = v[0][1], v[-1][1]
        go = [x for x, y in v if abs(y - a) <= abs(b - a) * 0.02 + 1e-6] or [f0]
        gone = [x for x, y in v if abs(y - a) >= abs(b - a) * 0.98] or [f1]
        first = max([x for x in go if x < gone[0]] or [f0])
        out[k] = [((f1 - f1) / fps, b, None), ((f1 - gone[0]) / fps, b, None), ((f1 - first) / fps, a, None), ((f1 - f0) / fps, a, None)]
        out[k] = [x for i, x in enumerate(out[k]) if i == 0 or x[0] > out[k][i - 1][0] + 1e-6]
    # It starts moving at once: the settle at the end of theirs is not a wait at the start of this one.
    idle = min([ks[i][0] for ks in out.values() for i in range(len(ks) - 1) if abs(ks[i + 1][1] - ks[i][1]) > 1e-6] or [0.0])
    out = {k: [ks[0], *[(t - idle, v, e) for t, v, e in ks[1:] if t - idle > 1e-6]] for k, ks in out.items()}
    return out, (f1 - f0) / fps - idle

def _ava_glow_on(rig):
    """Give the rig its light, once. Clips made before it keep the lights full."""
    from bpy_extras import anim_utils
    if 'glow' not in rig:
        if not [1 for _, s, _ in _ava_glow_sockets() if not s.links and s.default_value > 0]:
            raise ValueError('ava_clip: nothing on this model glows, so there is no light to change. Give a material an Emission colour and strength first')
        rig['glow'] = 1.0
        rig.id_properties_ui('glow').update(min=0.0, max=10.0, soft_max=1.0, description="The model's lights: 0 off, 1 full")
        for a, s in [(c['action'], w['slot']) for c in _ava_clips() for w in c['who'] if w['thing'] == rig]:
            if _ava_curves(a, s):
                same = a.get('ava_print') == _ava_clip_now(a)
                anim_utils.action_ensure_channelbag_for_slot(a, s).fcurves.new('["glow"]', group_name='Light').keyframe_points.insert(a.frame_range[0], 1.0)
                if same:
                    a['ava_print'] = _ava_clip_now(a)
    _ava_glow_link()

def ava_clip(name, moves=None, glow=None, seconds=None, reverse=None, follows=None, loop=None, settle=0.04, replace=False):
    """Make a clip for the parts that have a bone (ava_bone), or change its length.
      ava_clip("Open", {"Latch": [(0, 0), (0.12, 30)], "Lid": [(0.1, 0), (0.9, 100)]}, glow=[(0.1, 0), (0.7, 1)])
      ava_clip("Close", reverse="Open", seconds=0.6)      # Open backwards, quicker
      ava_clip("Idle open", {...}, follows="Open", loop=True)
      ava_clip("Open", seconds=1.4)                       # the same clip, slower: their tuning is kept
      ava_clip("Open", glow=[(0, 0), (0.5, 1)])           # only the light of a clip that is there
    moves: for each part, (seconds, degrees) with plus opening it, or (seconds,
    metres) for one that slides; {"turn": [...], "slide": [...]} when it does both.
    A third word says how it gets there: smooth, even, in (gathers speed), out
    (slows down), snap. glow: the model's lights, 0 off to 1 full. The last
    move of each part gets weight by itself: a little past and back, or a small
    bounce as it shuts; settle is how much (0 for none, 0.08 for heavy). Parts
    you leave out hold still. follows: starts as that clip ends, and the parts you leave
    out stay as it left them. A clip tuned by hand is not written over: replace=True
    only when they have said so."""
    import json
    from bpy_extras import anim_utils
    sc = bpy.context.scene
    rig = _ava_rig()
    old = bpy.data.actions.get(name)
    if moves is None and glow is None and reverse is None:
        if old is None or seconds is None:
            raise ValueError(f'ava_clip: {"there is no clip called " + name + " to change" if old is None else "say what moves, or give seconds to change its length"}')
        mine = bool(rig) and old.get('ava_print') and old['ava_print'] == _ava_clip_now(old)
        a, b = old.frame_range; fps = sc.render.fps / sc.render.fps_base
        by = float(seconds) * fps / max(b - a, 1e-6)
        for c in _ava_curves(old):
            for k in c.keyframe_points:
                k.co.x, k.handle_left.x, k.handle_right.x = [a + (x - a) * by for x in (k.co.x, k.handle_left.x, k.handle_right.x)]
            c.update()
        if mine:
            old['ava_moves'] = json.dumps({n: [[t * by, v, e] for t, v, e in k] for n, k in json.loads(old['ava_moves']).items()})
            old['ava_print'] = _ava_clip_now(old)
        print(f'AVA_CLIP: "{name}" now takes {float(seconds):.2f} s (it took {(b - a) / fps:.2f} s). Every key moved in step, so its shape is the same')
        return old
    if rig and old is not None and glow is not None and moves is None and reverse is None and seconds is None and _ava_curves(old):
        # Only the light of a clip that is there: every other key stays theirs.
        slot = next((w['slot'] for c in _ava_clips() if c['action'] == old for w in c['who'] if w['thing'] == rig), None)
        if slot is None:
            raise ValueError(f'ava_clip: "{name}" is not a clip of the rig, so its light cannot follow it')
        mine = old.get('ava_print') == _ava_clip_now(old)
        ks = _ava_key_list(glow, 'glow')
        _ava_glow_on(rig)
        bag = anim_utils.action_ensure_channelbag_for_slot(old, slot)
        for c in [c for c in bag.fcurves if c.data_path == '["glow"]']:
            bag.fcurves.remove(c)
        fps = sc.render.fps / sc.render.fps_base; a = old.frame_range[0]
        _ava_write(bag, ('["glow"]', 0, 1.0), [(t + (a - 1) / fps, v, e) for t, v, e in ks], fps, 'Light')
        if mine:
            old['ava_moves'] = json.dumps({**json.loads(old['ava_moves']), 'glow|glow': ks}); old['ava_print'] = _ava_clip_now(old)
        print(f'AVA_CLIP: the light in "{name}" goes ' + ' to '.join(f'{v:.0%}' for _, v, _ in ks) + f' from {ks[0][0]:.2f} to {ks[-1][0]:.2f} s. Nothing else in the clip changed')
        return old
    if rig is None:
        raise ValueError('ava_clip: no part has a bone yet. Give each part that moves one first: ava_bone("Lid", opens="up")')
    if old is not None and not replace and _ava_curves(old):
        if not old.get('ava_print') or old['ava_print'] != _ava_clip_now(old):
            raise ValueError(f'ava_clip: "{name}" is not as ava_clip left it: they tuned it by hand, or it was made another way. Change only the keys they asked about, make a second clip under another name, '
                             'or replace=True if they have said to write over it. seconds=... alone changes its length and keeps their tuning')
    if not any(_ava_curves(a) for a in bpy.data.actions) and sc.render.fps == 24 and sc.render.fps_base == 1:
        sc.render.fps = 30               # the first movement here: what game engines run at
    fps = sc.render.fps / sc.render.fps_base

    want = {}; scale = 1.0
    if reverse is not None:
        src = bpy.data.actions.get(reverse)
        if src is None or not _ava_rig_curves(src, rig):
            raise ValueError(f'ava_clip: there is no clip called "{reverse}" on the rig to turn round')
        if follows is None:
            follows = reverse
        want, long = _ava_reversed(src, rig)
        if seconds:
            scale = float(seconds) / long
        want = {k: [(t * scale, v, e) for t, v, e in ks] for k, ks in want.items()}
    elif seconds is not None:
        raise ValueError('ava_clip: the times in moves set the length. seconds goes with reverse, or on its own to change a clip that is there')
    if glow is not None:
        _ava_glow_on(rig)
        want[('glow', 'glow')] = _ava_key_list(glow, 'glow')
    ch = _ava_channels(rig)
    for part, keys in (moves or {}).items():
        bone = part if part in rig.data.bones else _ava_bone_of(_ava_part(part, 'ava_clip'), rig)
        has = [k for k in ('turn', 'slide') if (bone, k) in ch]
        if not has or (part not in rig.data.bones and rig.data.bones[bone].get('ava_part') != part):
            raise ValueError(f'ava_clip: {part} has no bone of its own that ava_bone() made. Give it one: ava_bone("{part}", opens="up")')
        for k, ks in (keys.items() if isinstance(keys, dict) else [(has[0], keys)]):
            if k not in has:
                raise ValueError(f'ava_clip: {part} was not given a {k}. ava_bone("{part}", {"slides" if k == "slide" else "opens"}=...) adds it')
            want[(bone, k)] = _ava_key_list(ks, part)
    if not want:
        raise ValueError('ava_clip: say what moves')

    before = None
    if follows is not None:
        before = bpy.data.actions.get(follows)
        if before is None or not _ava_rig_curves(before, rig):
            raise ValueError(f'ava_clip: there is no clip called "{follows}" on the rig to follow')
    stay = _ava_pose_at(before, rig, True) if before else {k: 1.0 if k[1] == 'glow' else 0.0 for k in ch}
    for k in ch:
        want.setdefault(k, [(0.0, stay[k], None)])
    long = max(ks[-1][0] for ks in want.values())
    if long * fps < 1:
        raise ValueError('ava_clip: nothing moves: every part has one key')
    if loop is None:
        loop = _ava_is_loop({'name': name, 'action': None})
    for k, ks in want.items():
        d = ks[-1][1] - ks[0][1]
        if loop and abs(d - round(d / 360) * 360 if k[1] == 'turn' else d) > 1e-3:
            raise ValueError(f'ava_clip: "{name}" loops, so {"the light" if k[1] == "glow" else rig.data.bones[k[0]].get("ava_part", k[0])} must end where it starts (or a whole turn on). It starts at {_ava_off(k, ks[0][1])} and ends at {_ava_off(k, ks[-1][1])}')
    asked = {f'{b}|{k}': ks for (b, k), ks in want.items()}

    act = old or bpy.data.actions.new(name)
    if old is not None:
        for s in list(act.slots):
            act.slots.remove(s)
    ad = rig.animation_data_create()
    was = (ad.action, ad.action_slot) if ad.action and ad.action != act else None
    act.use_fake_user = True; act.use_cyclic = bool(loop)
    ad.action = act
    slot = act.slots.new(id_type='OBJECT', name=rig.name); ad.action_slot = slot
    bag = anim_utils.action_ensure_channelbag_for_slot(act, slot)
    said = []; tale = []
    for k, ks in want.items():
        label = 'Light' if k[1] == 'glow' else rig.data.bones[k[0]].get('ava_part', k[0])
        how = None
        if loop and len(ks) == 2 and abs(ks[1][1] - ks[0][1]) >= 360 and ks[1][2] is None:
            ks = [ks[0], (*ks[1][:2], 'even')]      # a wheel keeps its speed across the join
        elif not loop and k[1] != 'glow':
            ks, how = _ava_settled(ks, float(settle), fps)
        _ava_write(bag, ch[k], ks, fps, label)
        if len(ks) > 1:
            a = asked[f'{k[0]}|{k[1]}']
            unit = (lambda v: f'{v:.0f}°') if k[1] == 'turn' else (lambda v: f'{v * 100:.1f} cm') if k[1] == 'slide' else (lambda v: f'{v:.0%}')
            go = [a[0], *[y for x, y in zip(a, a[1:]) if abs(y[1] - x[1]) > 1e-6]]
            when = next((x for x, y in zip(a, a[1:]) if abs(y[1] - x[1]) > 1e-6), a[0])
            tale.append(f'{label} ' + ' to '.join(unit(x[1]) for x in go) + f' from {when[0]:.2f} to {go[-1][0]:.2f} s' + (f', {how}' if how else ''))
    end = max(k.co.x for c in bag.fcurves for k in c.keyframe_points)
    act.use_frame_range = False
    act['ava_moves'] = json.dumps(asked)
    if before:
        act['ava_follows'] = before.name
    elif 'ava_follows' in act:
        del act['ava_follows']
    gaps = _ava_gaps(rig, act, before) if before else []
    if was:
        ad.action, ad.action_slot = was    # the first clip stays on, so the model stands as it did
    else:
        sc.frame_set(1)
    act['ava_print'] = _ava_clip_now(act)
    print(f'AVA_CLIP: "{name}", {(end - 1) / fps:.2f} s at {fps:g} frames a second{", loops" if loop else ""}: ' + '; '.join(tale))
    if gaps:
        print('AVA_CLIP: it does not pick up where the last one ends: ' + '; '.join(gaps))
    return act

# ── The file Unreal wants for a model with a rig ─────────────────────────────

def _ava_stretch_weights(path, by):
    """Shape-key values in a .glb times a number. Blender stops them at 10; a light can be brighter."""
    import json
    import struct
    import numpy as np
    with open(path, 'rb') as f:
        b = bytearray(f.read())
    n = struct.unpack('<I', b[12:16])[0]
    j = json.loads(b[20:20 + n]); at = 20 + n + 8; done = set()
    for a in j.get('animations', []):
        for c in a['channels']:
            o = a['samplers'][c['sampler']]['output']
            if c['target']['path'] == 'weights' and o not in done:
                done.add(o); acc = j['accessors'][o]; v = j['bufferViews'][acc['bufferView']]
                s = at + v.get('byteOffset', 0) + acc.get('byteOffset', 0)
                x = np.frombuffer(bytes(b[s:s + acc['count'] * 4]), dtype='<f4') * by
                b[s:s + acc['count'] * 4] = x.astype('<f4').tobytes()
    with open(path, 'wb') as f:
        f.write(b)

def _ava_unreal_rigged(out_dir, title):
    """One .glb: one mesh on a clean skeleton, its LODs, and every clip."""
    from mathutils import Matrix
    said = []; n = 'SK_' + title
    rig = _ava_rig()
    parts = [o for o in bpy.context.scene.objects if o.type in _AVA_SOLIDS and _ava_shown(o)]
    clips = [(c, w) for c in _ava_clips() for w in c['who'] if w['thing'] == rig and _ava_curves(c['action'], w['slot'])]
    other = sorted({c['name'] for c in _ava_clips() for w in c['who'] if w['thing'] != rig and w['kind'] != 'look' and _ava_curves(c['action'], w['slot'])})
    bones = {o: None if _ava_skin(o, rig) else _ava_bone_of(o, rig) for o in parts}
    arm = None
    with _AvaBench() as b, _AvaAtRest(), _AvaFullGlow():
        try:
            for thing in [x for x in (bpy.data.objects.get('Armature'), bpy.data.armatures.get('Armature')) if x]:
                b.renamed.append((thing, thing.name)); thing.name = '~Armature'
            arm = rig.data.copy(); arm.name = 'Armature'; arm.pose_position = 'POSE'
            r = rig.copy(); r.data = arm; r.name = 'Armature'; b.objects.append(r)
            bpy.context.scene.collection.objects.link(r)
            r.hide_set(False); r.hide_render = False
            place = r.matrix_world.copy()
            if all(abs(s - 1) < 1e-4 for s in place.to_scale()):
                r.parent = None; arm.transform(place); r.matrix_world = Matrix.Identity(4)
            else:
                said.append(f'The rig itself is scaled, which can arrive as a wrong size: apply its scale (Ctrl+A in Blender) with the parts on it.')
            # One root bone with nothing but the model under it.
            tops = [x.name for x in arm.bones if x.parent is None]
            moved = {c.data_path.split('"')[1] for k, w in clips for c in _ava_curves(k['action'], w['slot']) if c.data_path.startswith('pose.bones["')}
            root = tops[0]
            if len(tops) > 1 or (root.lower() != 'root' and root in moved):
                bpy.context.view_layer.objects.active = r
                bpy.ops.object.mode_set(mode='EDIT')
                e = _ava_upright(arm.edit_bones.new('root'), (0, 0, 0), 0.2); root = e.name
                for x in tops:
                    arm.edit_bones[x].parent = e
                bpy.ops.object.mode_set(mode='OBJECT')
            def hold(o, p):
                bone = bones[p]
                if bone is None and _ava_skin(p, rig):
                    for g in [g for g in o.vertex_groups if g.name not in arm.bones]:
                        o.vertex_groups.remove(g)
                    loose = [v.index for v in o.data.vertices if sum(g.weight for g in v.groups) < 1e-4]
                    if loose:
                        (o.vertex_groups.get(root) or o.vertex_groups.new(name=root)).add(loose, 1.0, 'REPLACE')
                    return
                o.vertex_groups.clear()
                o.vertex_groups.new(name=bone or root).add(range(len(o.data.vertices)), 1.0, 'REPLACE')
            made = []; tris = []
            most = max(_ava_lod_count(o) for o in parts)
            for i in range(most + 1):
                o = b.joined(f'LOD{i}_{n}' if most else n, parts, i, Matrix.Identity(4), hold)
                if o is None:
                    break
                o.parent = r; o.modifiers.new('Armature', 'ARMATURE').object = r
                made.append(o); tris.append(_ava_tris(o.data))
            if not made:
                return [], ['There is nothing solid to export.']
            full = 0.0; lit = [m for m, _, _ in _ava_glow_drivers() if m.users]
            lit = [m for m in lit if any(m == s.material for s in made[0].material_slots)]
            if lit and any(c.data_path == '["glow"]' for k, w in clips for c in _ava_curves(k['action'], w['slot'])):
                full = max(m.get('glow_strength', 1.0) for m in lit)
                made[0].shape_key_add(name='Basis'); key = made[0].shape_key_add(name='EmissiveStrength'); key.slider_max = 10
                d = key.driver_add('value').driver; d.type = 'AVERAGE'
                v = d.variables.new(); v.type = 'SINGLE_PROP'; v.targets[0].id = r; v.targets[0].data_path = '["glow"]'
            # Unreal names a clip after the file and then the clip: SK_Chest, _Open.
            used = set()
            for k, _ in clips:
                a = k['action']; b.renamed.append((a, a.name)); a.name = '~' + a.name
            for k, _ in clips:
                new = '_' + _ava_title(k['name'])
                while new in used:
                    new += '_B'
                used.add(new); k['action'].name = new
            b.pick([r] + made)
            path = os.path.join(out_dir, n + '.glb')
            bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', use_selection=True, export_apply=False, export_anim_slide_to_zero=True, export_animations=bool(clips))
            if full:
                _ava_stretch_weights(path, full)
            got = _ava_glb_clips(path)
        finally:
            for o in [x for x in b.objects]:
                try:
                    if o.type == 'ARMATURE':
                        b.objects.remove(o); bpy.data.objects.remove(o)
                except ReferenceError:
                    b.objects.remove(o)
            if arm:
                bpy.data.armatures.remove(arm)
    fps = bpy.context.scene.render.fps / bpy.context.scene.render.fps_base
    line = f'{n}.glb: a skeletal mesh, {tris[0]:,} triangles' + (f', LODs {" / ".join(f"{t:,}" for t in tris[1:])}' if len(tris) > 1 else '') + f', {len(rig.data.bones)} bones'
    there = [(k, '_' + _ava_title(k['name'])) for k, _ in clips]
    if there:
        line += ', with ' + ', '.join(f'{n}{new} {(k["end"] - k["start"]) / fps:.2f} s' for k, new in there if new in got)
    said.insert(0, line + '. Import this one file; every clip is in it.')
    lost = [k['name'] for k, new in there if new not in got]
    if lost:
        said.append(f'{", ".join(lost)} did not reach it.')
    if other:
        said.append(f'{", ".join(other)} moves parts that have no bone, so it is not in this file: give them one with ava_bone() and make it with ava_clip().')
    if full:
        said.append('The light travels as a curve called EmissiveStrength in each clip. In Unreal, once: open the skeleton, find that curve in the Curves list (Anim Curves) and tick Material, and the lights follow the clip. Until then they stay at full.'
                    + (' The materials glow at different strengths and Unreal gives them one while a clip plays: bake them into one to keep the difference.' if max(m.get('glow_strength', 1.0) for m in lit) - min(m.get('glow_strength', 1.0) for m in lit) > 0.01 else ''))
    if _ava_extras()[1]:
        said.append('Your collision shapes are not in it: Unreal reads those on still models only, and makes a Physics Asset of its own for one with bones. Check its shapes there.')
    return [n + '.glb'], said
`;
