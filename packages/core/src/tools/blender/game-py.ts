/**
 * Game-ready models, inside Blender: pivots, collision, LODs and the files each
 * engine wants (Blender room upgrade, Phase 3, 16 Dec 2026). ONE copy, used by
 * Headless, MCP, "Copy to project" and folder downloads.
 *
 * LODs and collision are SETTINGS on a part, made fresh at every export. Kept
 * as objects they would go stale the moment the part changed, show up in the
 * person's Blender, and need hiding from every count and picture.
 *
 * What Unreal does, tested by importing into 5.8 and 5.9 (16 Dec 2026), .glb
 * and .fbx alike:
 *  - LODs group only when named LOD0_Name, LOD1_Name. The common Name_LOD0
 *    arrives as separate meshes.
 *  - Collision is matched by name: UBX_Name_x box, UCX_ convex, USP_ sphere,
 *    UCP_ capsule, where Name is the mesh WITHOUT its LOD0_.
 *  - A normal import moves every part's pivot to the middle of the scene. A
 *    door keeps its hinge only in a file of its own, with the hinge at zero.
 * From the engines' own manuals, not tested here: Unity makes a LOD Group from
 * Name_LOD0, Name_LOD1 in one .fbx and has no names for collision; Godot reads
 * "-convcolonly" at the end of a name and makes its own LODs.
 *
 * Needs `bpy` and `os` in scope.
 */

import { BLENDER_CLIPS_PY, BLENDER_STAGE_PY } from './motion-py.js';
import { BLENDER_RIG_PY } from './rig-py.js';
import { BLENDER_CHARACTER_PY } from './character-py.js';
import { BLENDER_MOVES_PY } from './moves-py.js';
import { BLENDER_BRING_PY } from './bring-py.js';
import { BLENDER_GESTURES_PY } from './gestures-py.js';
import { BLENDER_HOLD_PY } from './hold-py.js';
import { BLENDER_CHECK_MOVE_PY } from './check-move-py.js';

/** Folders made beside a model for where it is going. Ours: rewritten on every save. */
export const ENGINE_DIRS = ['unreal', 'unity', 'godot', 'print'] as const;
export type ModelTarget = (typeof ENGINE_DIRS)[number];

/** Where the agreed brief says the model is going. Free text, so every engine it names. */
export function modelTargets(target: string | undefined): ModelTarget[] {
  const t = (target ?? '').toLowerCase();
  const out: ModelTarget[] = [];
  if (/\bunreal\b|\bue ?[45]\b/.test(t)) out.push('unreal');
  if (/\bunity\b/.test(t)) out.push('unity');
  if (/\bgodot\b/.test(t)) out.push('godot');
  if (/3d[- ]?print|\bprint(?:ed|ing|able|er)?\b|\bstl\b|\b3mf\b|\bslicer\b/.test(t)) out.push('print');
  return out;
}

// prettier-ignore
export const BLENDER_GAME_PY = String.raw`
import math
${BLENDER_CLIPS_PY}
${BLENDER_STAGE_PY}
_AVA_SOLIDS = ('MESH', 'CURVE', 'SURFACE', 'FONT', 'META')
_AVA_ENGINES = ${JSON.stringify(ENGINE_DIRS)}
_AVA_ENGINE_NAME = {'unreal': 'Unreal', 'unity': 'Unity', 'godot': 'Godot', 'print': '3D printing'}

def _ava_shown(o):
    """Does this belong in the finished model? Hidden things (a shape that only
    cuts a hole, a reference, an old version) stay in the .blend, not the export."""
    return o.visible_get() and not o.hide_render

def _ava_part(x, what):
    if not isinstance(x, str):
        return x
    if x not in bpy.data.objects:
        raise ValueError(f'{what}: there is no object called {x}. The model has: ' + ', '.join(o.name for o in bpy.context.scene.objects))
    return bpy.data.objects[x]

def _ava_list(x):
    return list(x) if isinstance(x, (list, tuple, set)) else [x]

def _ava_setting(owner, key):
    import json
    try:
        return json.loads(owner.get(key) or 'null')
    except Exception:
        return None

def _ava_family(o):
    """The part and everything shown that hangs off it."""
    return [k for k in [o, *o.children_recursive] if k.type in _AVA_SOLIDS and _ava_shown(k)]

def _ava_world_points(objects):
    """Every point of the parts as exported, in the world."""
    bpy.context.view_layer.update()
    deps = bpy.context.evaluated_depsgraph_get()
    pts = []
    for o in objects:
        ev = o.evaluated_get(deps)
        try:
            m = ev.to_mesh()
        except RuntimeError:
            continue
        if m is None:
            continue
        pts += [ev.matrix_world @ v.co for v in m.vertices]
        ev.to_mesh_clear()
    return pts

# ── Pivots ───────────────────────────────────────────────────────────────────

def _ava_spot(where, pts, what):
    """A place on the parts' outside box, in words, or a point, or an object's place."""
    from mathutils import Vector
    if not isinstance(where, str):
        return Vector(where)
    if where in bpy.data.objects:
        return bpy.data.objects[where].matrix_world.translation.copy()
    if not pts:
        raise ValueError(f'{what}: it has no surface to measure')
    lo = [min(p[i] for p in pts) for i in range(3)]; hi = [max(p[i] for p in pts) for i in range(3)]
    spot = [(a + b) / 2 for a, b in zip(lo, hi)]
    sides = {'left': (0, lo), 'right': (0, hi), 'front': (1, lo), 'back': (1, hi),
             'base': (2, lo), 'bottom': (2, lo), 'floor': (2, lo), 'top': (2, hi)}
    for word in where.lower().replace('-', ' ').replace(',', ' ').split():
        if word in sides:
            i, side = sides[word]; spot[i] = side[i]
        elif word not in ('centre', 'center', 'middle'):
            raise ValueError(f'{what}: "{where}" is not a place. Use words like "base", "centre", "back bottom", "left"; a point (x, y, z) in metres; or an object\'s name')
    return Vector(spot)

def ava_pivot(part=None, where='base', separate=False):
    """Move the point a part turns round and is placed by. Nothing is seen to
    move. where: "base" (middle of the underside), "centre", or sides together
    ("back bottom", "left"), a point (x, y, z) in metres, or an object's name.
    separate=True: this part moves or is placed on its own in the game (a lid, a
    door, a wheel), so engines get it as its own piece with this pivot; the parts
    hanging off it go with it. Set it with the part in its resting position.
    part=None: the whole model is moved so that place is at the world's zero,
    which is the pivot engines give it."""
    from mathutils import Matrix
    bpy.context.view_layer.update()
    if part is None:
        shown = [o for o in bpy.context.scene.objects if o.type in _AVA_SOLIDS and _ava_shown(o)]
        by = -_ava_spot(where, _ava_world_points(shown), 'ava_pivot')
        for o in bpy.context.scene.objects:
            if o.parent is None:
                o.matrix_world = Matrix.Translation(by) @ o.matrix_world
        bpy.context.view_layer.update()
        print(f'AVA_PIVOT: the whole model now stands with its {where if isinstance(where, str) else "chosen point"} at zero')
        return
    o = _ava_part(part, 'ava_pivot')
    to = _ava_spot(where, _ava_world_points(_ava_family(o) or [o]), 'ava_pivot')
    if o.type == 'MESH':
        tied = [m.name for m in o.modifiers if (m.type == 'MIRROR' and not m.mirror_object) or m.type in ('SIMPLE_DEFORM', 'CAST', 'SCREW', 'WAVE')]
        if tied:
            raise ValueError(f'ava_pivot: {o.name} has modifiers that work from its pivot ({", ".join(tied)}), so moving it would change the shape. Apply them first.')
        if o.data.users > 1:
            o.data = o.data.copy()       # the other objects keep their own pivots
        o.data.transform(Matrix.Translation(-(o.matrix_world.inverted() @ to)), shape_keys=True)
        o.data.update()
    elif o.type != 'EMPTY':
        raise ValueError(f'ava_pivot: {o.name} is a {o.type.lower()}. Convert it to a mesh first.')
    kids = [(k, k.matrix_world.copy()) for k in o.children]
    m = o.matrix_world.copy(); m.translation = to
    o.matrix_world = m
    bpy.context.view_layer.update()
    for k, was in kids:
        k.matrix_world = was
    bpy.context.view_layer.update()
    o['ava_separate'] = bool(separate)
    if separate:
        o['ava_rest'] = list(o.matrix_world.to_quaternion())
    elif 'ava_rest' in o:
        del o['ava_rest']
    if not separate:
        del o['ava_separate']
    print(f'AVA_PIVOT: {o.name} turns round ({to.x:.3f}, {to.y:.3f}, {to.z:.3f})' + (', and is its own piece in an engine' if separate else ''))
    for s in getattr(o, 'material_slots', ()):
        if s.material and s.material.node_tree and not s.material.get('ava_baked') and any(
                n.bl_idname == 'ShaderNodeTexCoord' and not n.object and n.outputs['Object'].links for n in s.material.node_tree.nodes):
            print(f'AVA_PIVOT: the pattern in {s.material.name} is drawn from the pivot, so it has shifted. Look at it, or bake before moving the pivot')
            break

# ── Collision and LODs: settings on a part ───────────────────────────────────

def _ava_set_aside(names, what):
    """Her own shapes for collision or a LOD: in the .blend, never in the model."""
    for n in names:
        o = _ava_part(n, what)
        if o.type not in _AVA_SOLIDS:
            raise ValueError(f'{what}: {o.name} has no surface')
        o.hide_render = True; o.hide_set(True)
        o['ava_helper'] = True

def ava_collision(part=None, shape='box'):
    """The simple invisible shape things bump into. part: one part, a list, or
    None for the whole model (each separate piece gets its own). shape: "box", "convex" (a wrapped skin, no
    hollows), "pieces" (a skin round each loose piece), "sphere", "capsule", or a
    list of your own simple objects, one skin each: the way to keep a hollow
    thing hollow (a floor and four walls). Your own objects are hidden and stay
    out of the model. shape=None takes it off. Made fresh at every save, shown by
    ava_show(collision=True)."""
    import json
    kinds = ('box', 'convex', 'pieces', 'sphere', 'capsule')
    if shape is None:
        want = None
    elif isinstance(shape, str) and shape in kinds:
        want = {'shape': shape}
    elif isinstance(shape, str) and shape not in bpy.data.objects:
        raise ValueError(f'ava_collision: "{shape}" is not one of: ' + ', '.join(kinds) + '; or give your own objects')
    else:
        names = [_ava_part(x, 'ava_collision').name for x in _ava_list(shape)]
        _ava_set_aside(names, 'ava_collision')
        want = {'shape': 'own', 'objects': names}
    owners = [bpy.context.scene] if part is None else [_ava_part(x, 'ava_collision') for x in _ava_list(part)]
    for o in owners:
        if want is None:
            if 'ava_collision' in o:
                del o['ava_collision']
        else:
            o['ava_collision'] = json.dumps(want)
    if want and part is not None and _ava_setting(bpy.context.scene, 'ava_collision'):
        print('AVA_COLLISION: the whole model already has a shape, so this one is added to it. ava_collision(None, None) takes the whole-model one off')
    print('AVA_COLLISION: ' + ', '.join('the whole model' if o == bpy.context.scene else o.name for o in owners) + ': '
          + ('none' if want is None else want['shape'] if want['shape'] != 'own' else 'your shapes ' + ', '.join(want['objects'])))

def ava_lods(part=None, levels=(0.5, 0.25, 0.1)):
    """Lighter versions an engine swaps in as the model gets further away.
    levels: how much of the detail each keeps, or your own lighter objects in
    order. part=None sets every part; a named part overrides that. levels=None
    takes them off. Made fresh at every save; see one with ava_show(lod=2).
    Unreal and Unity get them; Godot makes its own."""
    import json
    if levels is None or levels == []:
        want = None
    else:
        levels = _ava_list(levels)
        if len(levels) > 7:
            raise ValueError('ava_lods: seven lighter versions is the most an engine takes')
        if all(isinstance(x, (int, float)) for x in levels):
            if any(not 0 < x < 1 for x in levels) or any(b >= a for a, b in zip(levels, levels[1:])):
                raise ValueError('ava_lods: each level is the share of detail kept, between 0 and 1 and getting smaller, e.g. (0.5, 0.25, 0.1)')
            want = {'keep': [float(x) for x in levels]}
        else:
            names = [_ava_part(x, 'ava_lods').name for x in levels]
            _ava_set_aside(names, 'ava_lods')
            want = {'objects': names}
    if part is None and want and 'objects' in want:
        raise ValueError('ava_lods: name the part your own versions belong to')
    owners = [bpy.context.scene] if part is None else [_ava_part(x, 'ava_lods') for x in _ava_list(part)]
    for o in owners:
        if want is None:
            if 'ava_lods' in o:
                del o['ava_lods']
        else:
            o['ava_lods'] = json.dumps(want)
    if want is None:
        print('AVA_LODS: none')
        return
    parts = [o for o in bpy.context.scene.objects if o.type in _AVA_SOLIDS and _ava_shown(o)] if part is None else owners
    with _AvaBench() as bench:
        most = 1 + max([_ava_lod_count(o) for o in parts] or [0])
        tris = [sum(_ava_tris(bench.mesh(o, i)) for o in parts) for i in range(most)]
        print('AVA_LODS: triangles at each level: ' + ', '.join(f'{i}: {t:,}' for i, t in enumerate(tris))
              + ('. It is already so light that lighter versions gain nothing: ava_lods(levels=None) takes them off' if tris[-1] > tris[0] * 0.8 else ''))

def _ava_lods_of(o):
    return _ava_setting(o, 'ava_lods') or _ava_setting(bpy.context.scene, 'ava_lods')

def _ava_lod_count(o):
    s = _ava_lods_of(o)
    return len(s.get('keep') or s.get('objects') or ()) if s else 0

def _ava_tris(me):
    return sum(len(p.vertices) - 2 for p in me.polygons) if me else 0

# ── Making the pieces ────────────────────────────────────────────────────────

class _AvaBench:
    """Somewhere to make things that are not part of the model, and to leave
    everything as it was: names, selection, mode and all. In MCP this is the
    person's own open Blender."""
    def __enter__(self):
        self.objects = []; self.meshes = []; self.mats = []; self.renamed = []
        vl = bpy.context.view_layer
        self.active = vl.objects.active
        self.mode = self.active.mode if self.active else 'OBJECT'
        if self.mode != 'OBJECT':
            bpy.ops.object.mode_set(mode='OBJECT')
        self.was = [o for o in bpy.context.scene.objects if o.select_get()]
        return self

    def __exit__(self, *a):
        for o in self.objects:
            try:
                bpy.data.objects.remove(o)
            except ReferenceError:
                pass                     # joined into another
        for m in self.meshes:
            try:
                bpy.data.meshes.remove(m)
            except ReferenceError:
                pass
        for thing, name in reversed(self.renamed):
            thing.name = name
        for o in bpy.context.scene.objects:
            o.select_set(o in self.was)
        bpy.context.view_layer.objects.active = self.active
        if self.mode != 'OBJECT' and self.active:
            try:
                bpy.ops.object.mode_set(mode=self.mode)
            except RuntimeError:
                pass
        return False

    def _evaluated(self, o):
        """The part as exported, modifiers and all, as a mesh of our own. Hidden
        helpers are woken for a moment, or Blender has not worked them out."""
        hid = (o.hide_viewport, o.hide_get())
        if any(hid):
            o.hide_viewport = False; o.hide_set(False)
        try:
            bpy.context.view_layer.update()
            deps = bpy.context.evaluated_depsgraph_get()
            try:
                me = bpy.data.meshes.new_from_object(o.evaluated_get(deps), preserve_all_data_layers=True, depsgraph=deps)
            except RuntimeError:
                me = None                # a curve with no thickness
            place = o.evaluated_get(deps).matrix_world.copy()
        finally:
            if any(hid):
                o.hide_set(hid[1]); o.hide_viewport = hid[0]
        if me:
            self.meshes.append(me)
        return me, place

    def mesh(self, o, level=0):
        """The part at a LOD level, in its own space."""
        return self.placed(o, level)[0]

    def placed(self, o, level=0):
        s = _ava_lods_of(o) if level else None
        own = s.get('objects') if s else None
        if own:
            return self._evaluated(_ava_part(own[min(level, len(own)) - 1], 'ava_lods'))
        me, place = self._evaluated(o)
        if me and s:
            # A simple part is already light: past about 24 triangles it would fold flat.
            keep = max(s['keep'][min(level, len(s['keep'])) - 1], 24 / max(_ava_tris(me), 1))
            if keep >= 1:
                return me, place
            t = bpy.data.objects.new('AvaLod', me); self.objects.append(t)
            bpy.context.scene.collection.objects.link(t)
            d = t.modifiers.new('d', 'DECIMATE'); d.ratio = keep; d.use_collapse_triangulate = True
            me, _ = self._evaluated(t)
            self.objects.remove(t); bpy.data.objects.remove(t)   # or it would be in her picture
        return me, place

    def stand(self, name, me, place=None):
        """An object with exactly this name. Anything in the model already called
        that is renamed until we are done: engines match by name."""
        for pool in (bpy.data.objects, bpy.data.meshes):
            old = pool.get(name)
            if old is not None and old != me:
                self.renamed.append((old, old.name)); old.name = '~' + name
        me.name = name
        o = bpy.data.objects.new(name, me)
        self.objects.append(o)
        bpy.context.scene.collection.objects.link(o)
        if place is not None:
            o.matrix_world = place
        return o

    def pick(self, objects):
        for o in bpy.context.scene.objects:
            o.select_set(False)
        for o in objects:
            o.select_set(True)
        bpy.context.view_layer.objects.active = objects[0]

    def joined(self, name, parts, level, frame, hold=None):
        """Several parts as one mesh, measured from the piece's own pivot. hold(new, part)
        puts each on its bone before they are joined."""
        made = []
        for p in parts:
            me, place = self.placed(p, level)
            if not me or not me.polygons:
                continue
            m = frame.inverted() @ place
            me.transform(m)
            if m.determinant() < 0:
                me.flip_normals()
            # The layout engines read is the first one; the live shader's own is of no use to them.
            for uv in [u for u in me.uv_layers if u.name == 'LiveUV']:
                if len(me.uv_layers) > 1:
                    me.uv_layers.remove(uv)
            if me.uv_layers:
                me.uv_layers[0].name = 'UVMap'
            me.update()
            made.append(self.stand(f'AvaPart{len(self.objects)}', me))
            if hold:
                hold(made[-1], p)
        if not made:
            return None
        if len(made) > 1:
            self.pick(made)
            bpy.ops.object.join()
        o = made[0]; me = o.data
        self.objects.remove(o); bpy.data.objects.remove(o)
        return self.stand(name, me)

def _ava_pieces():
    """What an engine gets as one thing: each part marked separate with all that
    hangs off it, and everything else together as the body (None)."""
    out = {None: []}
    for o in bpy.context.scene.objects:
        if o.type in _AVA_SOLIDS and _ava_shown(o):
            p = o
            while p and not p.get('ava_separate'):
                p = p.parent
            out.setdefault(p, []).append(o)
    return {k: v for k, v in out.items() if v}

def _ava_frame(piece):
    """Where the piece is, and how far it has turned since its resting position."""
    from mathutils import Matrix, Quaternion
    if piece is None:
        return Matrix.Identity(4)
    place, turn, _ = piece.matrix_world.decompose()
    rest = Quaternion(piece['ava_rest']) if 'ava_rest' in piece else Quaternion()
    return Matrix.Translation(place) @ (turn @ rest.inverted()).to_matrix().to_4x4()

def _ava_hull(pts, most=48):
    """A convex skin with few points. Engines cut off skins with too many."""
    import bmesh
    from mathutils import Vector
    if len(pts) > most:
        ways = []
        for i in range(most):            # evenly round a sphere, plus straight along each axis
            z = 1 - (2 * i + 1) / most; a = i * 2.399963
            ways.append(Vector((math.cos(a) * math.sqrt(1 - z * z), math.sin(a) * math.sqrt(1 - z * z), z)))
        ways += [Vector(v) for v in ((1, 0, 0), (-1, 0, 0), (0, 1, 0), (0, -1, 0), (0, 0, 1), (0, 0, -1))]
        import numpy as np
        a = np.array([tuple(p) for p in pts])
        pts = [Vector(a[i]) for i in sorted({int(i) for w in ways for i in [np.argmax(a @ np.array(w))]})]
    bm = bmesh.new()
    for p in pts:
        bm.verts.new(p)
    bmesh.ops.remove_doubles(bm, verts=bm.verts[:], dist=1e-5)
    if len(bm.verts) < 4:
        bm.free()
        return None
    got = bmesh.ops.convex_hull(bm, input=bm.verts[:])
    drop = {v for v in got['geom_interior'] + got['geom_unused'] if isinstance(v, bmesh.types.BMVert)}
    drop |= {v for v in bm.verts if not v.link_faces}
    bmesh.ops.delete(bm, geom=list(drop), context='VERTS')
    flat = bm.calc_volume() < 1e-9
    if flat or not bm.faces:
        bm.free()
        return None
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    me = bpy.data.meshes.new('AvaHull'); bm.to_mesh(me); bm.free()
    return me

def _ava_collision_of(bench, piece, parts, said):
    """Every collision shape of a piece: (kind, mesh in the world)."""
    import math as _m
    from mathutils import Matrix, Vector
    asked = [(_ava_setting(o, 'ava_collision'), o, _ava_family(o)) for o in ([piece] if piece and piece not in parts else []) + parts]
    whole = _ava_setting(bpy.context.scene, 'ava_collision')
    if piece is None:
        asked.insert(0, (whole, None, parts))
    elif whole and whole['shape'] != 'own' and not any(s for s, _, _ in asked):
        asked.append((whole, piece, parts))      # a lid of its own needs a shape of its own
    out = []
    for s, o, over in asked:
        if not s:
            continue
        name = o.name if o else 'the whole model'
        over = [k for k in over if k in parts]
        turn = o.matrix_world.to_quaternion().to_matrix().to_4x4() if o else Matrix.Identity(4)
        found = []
        if s['shape'] == 'own':
            for n in s['objects']:
                if n not in bpy.data.objects:
                    said.append(f'The collision shape {n} for {name} is not in the model any more.')
                    continue
                me, place = bench._evaluated(bpy.data.objects[n])
                found.append(('convex', _ava_hull([place @ v.co for v in me.vertices]) if me else None))
        elif s['shape'] == 'pieces':
            import bmesh
            isles = []
            for k in over:
                me, place = bench._evaluated(k)
                if not me:
                    continue
                bm = bmesh.new(); bm.from_mesh(me); seen = set()
                bmesh.ops.remove_doubles(bm, verts=bm.verts[:], dist=1e-5)
                for v in bm.verts:
                    if v in seen:
                        continue
                    seen.add(v); stack = [v]; isle = []
                    while stack:
                        w = stack.pop(); isle.append(place @ w.co)
                        for e in w.link_edges:
                            q = e.other_vert(w)
                            if q not in seen:
                                seen.add(q); stack.append(q)
                    isles.append(isle)
                bm.free()
            def big(i):
                return _m.prod(max(max(p[k] for p in i) - min(p[k] for p in i), 1e-4) for k in range(3))
            isles.sort(key=big, reverse=True)
            if len(isles) > 24:
                said.append(f'{name} has {len(isles)} loose pieces; the 24 biggest have collision.')
            found = [('convex', _ava_hull(i, 24)) for i in isles[:24]]
        else:
            pts = [turn.inverted() @ p for p in _ava_world_points(over)]
            if pts:
                lo = Vector([min(p[i] for p in pts) for i in range(3)]); hi = Vector([max(p[i] for p in pts) for i in range(3)])
                mid = (lo + hi) / 2; half = [max(h, 1e-4) for h in (hi - lo) / 2]
                if s['shape'] == 'convex':
                    me = _ava_hull(pts)
                elif s['shape'] == 'box':
                    me = _ava_hull([mid + Vector((x * half[0], y * half[1], z * half[2])) for x in (-1, 1) for y in (-1, 1) for z in (-1, 1)])
                else:
                    long = half.index(max(half)); r = max(half) if s['shape'] == 'sphere' else max(h for i, h in enumerate(half) if i != long)
                    rise = 0 if s['shape'] == 'sphere' else max(half[long] - r, 0)
                    ring = []
                    for a in range(-90, 91, 30):
                        for b in range(0, 360, 30):
                            v = [r * _m.cos(_m.radians(a)) * _m.cos(_m.radians(b)), r * _m.cos(_m.radians(a)) * _m.sin(_m.radians(b)),
                                 r * _m.sin(_m.radians(a))]
                            for end in ((-1, 1) if a == 0 else (1 if a > 0 else -1,)):
                                w = [v[0], v[1], v[2] + end * rise]
                                ring.append(mid + Vector((w[2], w[0], w[1]) if long == 0 else (w[1], w[2], w[0]) if long == 1 else w))
                    me = _ava_hull(ring, 500)
                if me:
                    me.transform(turn)
                found = [(s['shape'], me)]
        for kind, me in found:
            if me is None:
                said.append(f'A collision shape for {name} is flat, so it was left out.')
                continue
            bench.meshes.append(me)
            out.append((kind, me))
    return out

def _ava_plain(s):
    import re
    return re.sub(r'[^A-Za-z0-9]+', '_', s).strip('_') or 'Part'

def _ava_title(s):
    return '_'.join(w[:1].upper() + w[1:] for w in _ava_plain(s).split('_'))

def _ava_rigged():
    return any(o.type == 'ARMATURE' for o in bpy.context.scene.objects if _ava_shown(o))

def _ava_extras():
    """(has LODs, has collision, has separate pieces)"""
    parts = [o for o in bpy.context.scene.objects if o.type in _AVA_SOLIDS and _ava_shown(o)]
    owners = [bpy.context.scene, *bpy.context.scene.objects]
    return any(_ava_lod_count(o) for o in parts), any(_ava_setting(o, 'ava_collision') for o in owners), any(p is not None for p in _ava_pieces())

def _ava_wants(engine):
    """Does this engine need files of its own, or is the .glb right as it is?"""
    lods, collision, separate = _ava_extras()
    person = _ava_rigged() and _avc_is_character(_ava_rig())
    return {'unreal': lods or collision or separate or _ava_rigged(), 'unity': True, 'godot': collision or person, 'print': True}[engine]

def _ava_write_glb(path):
    bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', use_selection=True, export_apply=False)

def _ava_write_fbx(path):
    bpy.ops.export_scene.fbx(filepath=path, use_selection=True, object_types={'MESH'}, apply_scale_options='FBX_SCALE_ALL',
                             mesh_smooth_type='FACE', path_mode='COPY', embed_textures=True)

def _ava_write_3mf(path, me):
    """The print format that knows its own size. Written by hand: Blender has no
    exporter for it. Points in millimetres."""
    import zipfile
    from xml.sax.saxutils import quoteattr
    me.calc_loop_triangles()
    body = ['<?xml version="1.0" encoding="UTF-8"?>\n<model unit="millimeter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02">'
            f'<resources><object id="1" type="model" name={quoteattr(me.name)}><mesh><vertices>']
    body += [f'<vertex x="{v.co.x * 1000:.5f}" y="{v.co.y * 1000:.5f}" z="{v.co.z * 1000:.5f}"/>' for v in me.vertices]
    body.append('</vertices><triangles>')
    body += ['<triangle v1="{}" v2="{}" v3="{}"/>'.format(*t.vertices) for t in me.loop_triangles]
    body.append('</triangles></mesh></object></resources><build><item objectid="1"/></build></model>')
    with zipfile.ZipFile(path, 'w', zipfile.ZIP_DEFLATED) as z:
        z.writestr('[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
                   '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
                   '<Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/></Types>')
        z.writestr('_rels/.rels', '<?xml version="1.0" encoding="UTF-8"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
                   '<Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>')
        z.writestr('3D/3dmodel.model', '\n'.join(body))

def _ava_unreal_turn(q):
    """Blender's turn as Unreal's Roll, Pitch, Yaw in degrees (Unreal's Y runs the other way)."""
    import math
    w, x, y, z = q.w, -q.x, q.y, -q.z
    flip = max(-1.0, min(1.0, 2 * (z * x - w * y)))
    return tuple(round(math.degrees(v), 2) + 0.0 for v in (math.atan2(-2 * (w * x + y * z), 1 - 2 * (x * x + y * y)), math.asin(flip),
            math.atan2(2 * (w * z + x * y), 1 - 2 * (y * y + z * z))))

def _ava_engine_files(out_dir, engine, name):
    """Write the model the way one engine wants it. Returns (files, lines for the report)."""
    from mathutils import Matrix
    os.makedirs(out_dir, exist_ok=True)
    files = []; said = []
    title = _ava_title(name)
    pieces = _ava_pieces()
    if engine == 'print':
        with _AvaBench() as b:
            o = b.joined(title, [p for parts in pieces.values() for p in parts], 0, Matrix.Identity(4))
            if o is None:
                return files, said
            o.data.materials.clear()
            b.pick([o])
            bpy.ops.wm.stl_export(filepath=os.path.join(out_dir, title + '.stl'), export_selected_objects=True, global_scale=1000.0, apply_modifiers=False)
            _ava_write_3mf(os.path.join(out_dir, title + '.3mf'), o.data)
            size = [(max(v.co[i] for v in o.data.vertices) - min(v.co[i] for v in o.data.vertices)) * 1000 for i in range(3)]
        files += [title + '.stl', title + '.3mf']
        said.append(f'{title}.stl and .3mf: {size[0]:.1f} x {size[1]:.1f} x {size[2]:.1f} mm printed at full size. The .3mf knows its size; for the .stl, choose millimetres.')
        return files, said

    if _ava_rigged() and engine != 'print':
        if _avc_is_character(_ava_rig()):
            files, said = _avc_export(out_dir, title, engine)
            if engine == 'unreal' and files:
                more, told = _avh_unreal(out_dir)
                files += more; said += told
            return files, said
        if engine == 'unreal':
            return _ava_unreal_rigged(out_dir, title)

    base = ('SM_' if engine == 'unreal' else '') + title
    names = {}; used = set()
    for p in pieces:
        n = base if p is None else f'{base}_{_ava_title(p.name)}'
        while n.lower() in used:
            n += '_B'
        used.add(n.lower()); names[p] = n
    with _AvaBench() as b:
        ready = []; shapes_only = []
        for p, parts in pieces.items():
            n = names[p]; frame = _ava_frame(p)
            # An engine file of its own has its pivot at zero; in a shared one the piece stands where it belongs.
            place = None if engine == 'unreal' else frame
            most = 0 if engine == 'godot' else max(_ava_lod_count(o) for o in parts)
            made = []; tris = []
            for i in range(most + 1):
                o = b.joined(f'LOD{i}_{n}' if engine == 'unreal' and most else f'{n}_LOD{i}' if engine == 'unity' and most else n, parts, i, frame)
                if o is None:
                    break
                if place is not None:
                    o.matrix_world = place
                made.append(o); tris.append(_ava_tris(o.data))
            if not made:
                continue
            col = []
            for i, (kind, me) in enumerate(_ava_collision_of(b, p, parts, said), 1):
                me.transform(frame.inverted())
                pre = {'box': 'UBX_', 'sphere': 'USP_', 'capsule': 'UCP_'}.get(kind, 'UCX_')
                col.append(b.stand(f'{pre}{n}_c{i}' if engine == 'unreal' else f'{n}_c{i}-convcolonly' if engine == 'godot' else f'{n}_c{i}', me, place))
            line = f'{tris[0]:,} triangles' + (f', LODs {" / ".join(f"{t:,}" for t in tris[1:])}' if len(tris) > 1 else '')
            if col:
                line += f', {len(col)} collision shape{"s" if len(col) > 1 else ""}'
            if engine == 'unreal':
                b.pick(made + col)
                _ava_write_glb(os.path.join(out_dir, n + '.glb'))
                files.append(n + '.glb')
                if p is not None:
                    at = frame.translation; r = _ava_unreal_turn(frame.to_quaternion())
                    line += f'. Its pivot is kept, so place it at X {at.x * 100:.1f}, Y {-at.y * 100:.1f}, Z {at.z * 100:.1f} cm from the body'
                    if any(abs(v) > 0.05 for v in r):
                        line += f', turned to Roll {r[0]:.1f}, Pitch {r[1]:.1f}, Yaw {r[2]:.1f} as you have it now (all zero is its resting position)'
                said.append(f'{n}.glb: {line}.')
            else:
                said.append(f'{n}: {line}.')
            ready += made if engine == 'unity' else made + col
            if engine == 'unity':
                shapes_only += col
        if engine == 'unity' and ready:
            b.pick(ready); _ava_write_fbx(os.path.join(out_dir, base + '.fbx')); files.append(base + '.fbx')
            if shapes_only:
                b.pick(shapes_only); _ava_write_fbx(os.path.join(out_dir, base + '_Collision.fbx')); files.append(base + '_Collision.fbx')
                said.append(f'Unity has no names for collision, so the shapes are in {base}_Collision.fbx: give each one to a Mesh Collider with Convex ticked.')
        if engine == 'unreal' and any(_ava_lod_count(o) for parts in pieces.values() for o in parts):
            said.append('Unreal turns Nanite on when it imports, and Nanite handles distance by itself: to use these LODs, untick Enable Nanite Support on the mesh.')
        if engine == 'godot' and ready:
            b.pick(ready); _ava_write_glb(os.path.join(out_dir, base + '.glb')); files.append(base + '.glb')
    return files, said

def _ava_swap_in(new, real):
    """The files just made take the place of the old ones, and only now do the old ones go."""
    os.makedirs(real, exist_ok=True)
    made = sorted(os.listdir(new))
    for f in made:
        os.replace(os.path.join(new, f), os.path.join(real, f))
    for f in os.listdir(real):
        if f not in made:
            os.remove(os.path.join(real, f))

def _ava_engines(asset_dir, name, targets):
    """Every engine the brief names, each in its own folder. Returns files, report, warnings.
    Made beside the old files and swapped in when finished: an export that failed
    used to take the files they had with it (20 Dec 2026)."""
    import shutil
    files = []; report = []; warnings = []
    asked = set(targets)
    for e in _AVA_ENGINES:          # no longer in the brief, so not theirs to use
        if e not in asked:
            shutil.rmtree(os.path.join(asset_dir, e), ignore_errors=True)
    lods, collision, separate = _ava_extras()
    if _ava_rigged() and _avc_is_character(_ava_rig()):
        # A character: its own files for each engine (Unity and Godot from their manuals, untested there).
        if (lods or collision) and {'unity', 'godot'} & set(targets):
            report.append('LODs and collision are not in the Unity and Godot files of a character.')
        lods = False
    elif _ava_rigged():
        # Files of their own for these two come once they can be tested there.
        if 'unity' in targets:
            report.append('For Unity: the .fbx (fbx=true) has the rig and every clip. Not tested in Unity here, so check it there.')
        if 'godot' in targets:
            report.append(f'For Godot: {name}.glb has the rig and every clip. Not tested in Godot here, so check it there.')
        if (lods or collision) and {'unity', 'godot'} & set(targets):
            report.append('LODs and collision are not in those two.')
        targets = [t for t in targets if t in ('unreal', 'print')]
        lods = False
    if not targets and (lods or collision or separate):
        warnings.append('LODs, collision or separate pieces are set, but the brief names no engine (Unreal, Unity or Godot), so no engine files were made.')
    for e in targets:
        if not _ava_wants(e):
            shutil.rmtree(os.path.join(asset_dir, e), ignore_errors=True)
            report.append(f'For {_AVA_ENGINE_NAME[e]}: {name}.glb is right as it is.')
            continue
        real = os.path.join(asset_dir, e); new = os.path.join(asset_dir, f'.{e}-new')
        shutil.rmtree(new, ignore_errors=True)
        try:
            got, said = _ava_engine_files(new, e, name)
            _ava_swap_in(new, real)
            files += [f'{e}/{f}' for f in got]
            report.append(f'For {_AVA_ENGINE_NAME[e]}, in {e}/: ' + ' '.join(said))
        except Exception as err:
            old = os.path.isdir(real) and os.listdir(real)
            warnings.append(f'The files for {_AVA_ENGINE_NAME[e]} could not be made: {err}.'
                            + (f' The ones in {e}/ are from an earlier save, without the latest changes: tell them.' if old else ''))
        finally:
            shutil.rmtree(new, ignore_errors=True)
    if 'godot' in targets and lods:
        report.append('Godot makes its own LODs when it imports, so yours are not in its file.')
    return files, report, warnings
${BLENDER_RIG_PY}
${BLENDER_CHARACTER_PY}
${BLENDER_MOVES_PY}
${BLENDER_BRING_PY}
${BLENDER_GESTURES_PY}
${BLENDER_HOLD_PY}
${BLENDER_CHECK_MOVE_PY}
`;
