/**
 * What is wrong with a mesh, inside Blender: ONE copy for Headless and MCP
 * (Blender room upgrade, Phase 2, 16 Dec 2026).
 *
 * The checks INFORM, they never block: an open edge is a fault on a crate and
 * exactly right on a leaf. They run on the mesh as it is exported, modifiers
 * applied. ava_clean() repairs what the checks can be sure of, and only when
 * Ava calls it.
 *
 * An engine draws one side of a face and Blender draws both, so what can be
 * SEEN is worked out by looking (_AvaSides), never from the shape alone.
 *
 * Needs `bpy` in scope; ava_clean also needs the helpers' _meshes and _select_only.
 */

// prettier-ignore
export const BLENDER_CHECKS_PY = String.raw`
_AVA_CHECK_MOST = 150000   # faces: past this, the slow checks would hold Blender up

def _ava_islands(bm):
    """Groups of faces joined to each other."""
    seen = set(); out = []
    for f in bm.faces:
        if f.index in seen:
            continue
        seen.add(f.index); stack = [f]; isle = []
        while stack:
            g = stack.pop(); isle.append(g)
            for e in g.edges:
                for h in e.link_faces:
                    if h.index not in seen:
                        seen.add(h.index); stack.append(h)
        out.append(isle)
    return out

def _ava_dirs():
    import math
    from mathutils import Vector
    out = []
    for i in range(24):             # spread evenly over the half of the world in front of a face
        z = 0.12 + 0.86 * (i + 0.5) / 24; r = math.sqrt(1 - z * z); a = i * 2.399963
        out.append(Vector((r * math.cos(a), r * math.sin(a), z)))
    return out

class _AvaSides:
    """Which sides of a face can be SEEN, by looking out from it. Blender draws
    both sides of every face and an engine only the front, so a wall whose back
    can be seen is a hole there and perfect here (the alloy crate, 17 Dec 2026).

    A part is judged on its own, as if what moves apart from it were gone: a
    closed lid hides the inside of a box only until somebody opens it. Other
    parts count as cover only when they sit right against it."""
    def __init__(self, verts, tris, near=None, cover=(), floor=None):
        from mathutils.bvhtree import BVHTree
        self.verts = verts; self.tree = BVHTree.FromPolygons(verts, tris)
        span = [max(v[i] for v in verts) - min(v[i] for v in verts) for i in range(3)] if verts else [1]
        self.size = max(span) or 1.0
        self.near = self.size * 0.03 if near is None else near
        self.cover = cover
        low = min((v[2] for v in verts), default=0.0)
        # Standing on the ground: nobody looks up through the bottom.
        self.grounded = floor is not None and low - floor < self.size * 0.01
        self.dirs = _ava_dirs()

    def open(self, point, normal):
        """Can somebody see this side of the face?"""
        start = point + normal * (self.size * 2e-5)
        turn = normal.to_track_quat('Z', 'Y'); seen = covered = 0
        for d in self.dirs:
            w = turn @ d
            if self.grounded and w.z < 0:
                continue
            if self.tree.ray_cast(start, w)[0] is not None:
                continue
            if any(c.ray_cast(start, w, self.near)[0] is not None for c in self.cover):
                covered += 1
                continue
            seen += 1
        # One stray look past an edge is not a view, nor is the crack round
        # something lying against another part (a hoop on a barrel).
        return seen > 1 and covered < len(self.dirs) / 3

    def in_solid(self, point, normal):
        """Does this side of the face look into the thickness of a wall? From in
        there everything around is the back of something. (A room built to be
        seen from inside looks at the fronts of its other walls.)"""
        start = point + normal * (self.size * 2e-5)
        turn = normal.to_track_quat('Z', 'Y'); backs = 0
        for d in self.dirs:
            w = turn @ d
            _, n, _, _ = self.tree.ray_cast(start, w)
            if n is None:
                return False
            backs += n.dot(w) > 0
        return backs > len(self.dirs) * 0.6

    def right(self, point, normal):
        return self.open(point, normal) and not self.open(point, -normal)

    def inside_out(self, point, normal):
        return self.open(point, -normal) and self.in_solid(point, normal)

def _ava_face_spots(bm):
    """For each face, a point that is really on it (the middle of its largest
    triangle: the middle of a ring is a hole), and every triangle of the mesh."""
    best = {}; tris = []
    for a, b, c in bm.calc_loop_triangles():
        p, q, r = a.vert.co, b.vert.co, c.vert.co
        tris.append((a.vert.index, b.vert.index, c.vert.index))
        size = (q - p).cross(r - p).length
        if size > best.get(a.face.index, (0,))[0]:
            best[a.face.index] = (size, (p + q + r) / 3)
    return {i: s[1] for i, s in best.items()}, tris

def _ava_flipped(bm, o=None):
    """Indexes of faces pointing the wrong way. Only what is certain: a closed
    shape has an inside and an outside; on an open one (a leaf, a sail) only
    faces that disagree with their neighbours count, and the smaller side is
    the one called wrong. What can be seen has the last word: the inner walls of
    a box can pass for a box of their own, which would turn them into the wall."""
    import bmesh
    bm.faces.ensure_lookup_table(); bm.faces.index_update(); bm.normal_update()
    fixed = bm.copy()
    bmesh.ops.recalc_face_normals(fixed, faces=fixed.faces[:])
    fixed.normal_update()
    turned = {i for i, (a, b) in enumerate(zip(fixed.faces, bm.faces)) if a.normal.dot(b.normal) < 0}
    fixed.free()
    wrong = []
    if turned:
        for isle in _ava_islands(bm):
            idx = [f.index for f in isle]
            t = [i for i in idx if i in turned]
            closed = all(len(e.link_faces) == 2 for f in isle for e in f.edges)
            if not closed and len(t) > len(idx) / 2:
                t = [i for i in idx if i not in turned]
            wrong += t
    if len(bm.faces) > _AVA_CHECK_MOST:
        return wrong
    bm.verts.index_update()
    spots, tris = _ava_face_spots(bm)
    co = [v.co.copy() for v in bm.verts]
    by_face = {}
    for t, (a, _, _) in zip(tris, bm.calc_loop_triangles()):
        by_face.setdefault(a.face.index, []).append(t)
    def look(groups):
        """(faces that are certainly right, faces that are certainly inside out)"""
        good = set(); bad = set()
        for idx in groups:
            idx = [i for i in idx if i in spots]
            if not idx:
                continue
            mine = [t for i in idx for t in by_face[i]]
            used = sorted({v for t in mine for v in t}); at = {v: n for n, v in enumerate(used)}
            sides = _AvaSides([co[v] for v in used], [tuple(at[v] for v in t) for t in mine])
            # A dense part: a fair sample says whether to look at every face.
            step = max(1, len(idx) // 4000)
            if step > 1 and not any(i in doubt for i in idx) and not any(sides.inside_out(spots[i], bm.faces[i].normal) for i in idx[::step]):
                continue
            for i in idx:
                n = bm.faces[i].normal
                if i in doubt and sides.right(spots[i], n):
                    good.add(i)
                elif sides.inside_out(spots[i], n):
                    bad.add(i)
        return good, bad
    doubt = set(wrong)
    good, bad = look([[f.index for f in isle] for isle in _ava_islands(bm)])
    if o is not None:               # an inner box that is not joined to its outer one
        g, b = look(_ava_moving_parts(o, bm).values())
        good |= g; bad |= b
    return sorted((doubt | bad) - good)

def _ava_moving_parts(o, bm):
    """The faces of a mesh in the groups that move together: everything, or on
    a rig, the pieces that each follow one bone. A skin bending over several
    bones is one group."""
    rig = any(m.type == 'ARMATURE' for m in o.modifiers) or (o.parent and o.parent_type == 'ARMATURE')
    layer = bm.verts.layers.deform.active
    if not rig or layer is None:
        return {'': [f.index for f in bm.faces]}
    names = [g.name for g in o.vertex_groups]; out = {}
    for isle in _ava_islands(bm):
        bones = set()
        for f in isle:
            for v in f.verts:
                w = {k: x for k, x in v[layer].items() if x > 0.01}
                bones.add(max(w, key=w.get) if w else -1)
                if len(w) > 1:
                    bones.add(-2)
        k = next(iter(bones)) if len(bones) == 1 else -2
        out.setdefault(names[k] if 0 <= k < len(names) else '', []).extend(f.index for f in isle)
    return out

def _ava_uv_overlap(sets):
    """How much of the used texture space is used twice, 0 to 1. sets: one
    (triangles, 3, 2) array of UVs per object, all sharing one texture."""
    import numpy as np
    sets = [s for s in sets if len(s)]
    if not sets:
        return 0.0
    uv = np.concatenate(sets)
    uv = uv - np.floor(uv.mean(axis=1, keepdims=True))      # a texture repeats past its edge
    for R in (1024, 512, 256, 128, 64):
        p = uv * R
        lo = np.clip(np.floor(p.min(axis=1)).astype(np.int64), 0, R - 1)
        hi = np.clip(np.ceil(p.max(axis=1)).astype(np.int64), 1, R)
        w = np.maximum(hi[:, 0] - lo[:, 0], 1); h = np.maximum(hi[:, 1] - lo[:, 1], 1)
        n = w * h
        if n.sum() <= 12_000_000:
            break
    grid = np.zeros(R * R, dtype=np.int64)
    ends = np.cumsum(n); start = 0
    while start < len(n):           # in pieces, so a dense model doesn't fill the memory
        stop = max(start + 1, int(np.searchsorted(ends, (ends[start - 1] if start else 0) + 2_000_000)))
        c = n[start:stop]
        t = np.repeat(np.arange(start, start + len(c)), c)
        k = np.arange(c.sum()) - np.repeat(np.cumsum(c) - c, c)
        x = lo[t, 0] + k % w[t]; y = lo[t, 1] + k // w[t]
        px, py = x + 0.5, y + 0.5
        a, b, d = p[t, 0], p[t, 1], p[t, 2]
        def side(q, r):
            return (r[:, 0] - q[:, 0]) * (py - q[:, 1]) - (r[:, 1] - q[:, 1]) * (px - q[:, 0])
        s1, s2, s3 = side(a, b), side(b, d), side(d, a)
        eps = 1e-4
        inside = ((s1 > eps) & (s2 > eps) & (s3 > eps)) | ((s1 < -eps) & (s2 < -eps) & (s3 < -eps))
        inside &= (x < R) & (y < R)
        grid += np.bincount(y[inside] * R + x[inside], minlength=R * R)
        start = stop
    used = int((grid > 0).sum())
    return float((grid > 1).sum()) / used if used else 0.0

class _AvaChecks:
    """Filled one object at a time while the model is measured, then read as lines."""
    def __init__(self):
        self.found = {}; self.tris = []; self.uv = {}; self.every_uv = []; self.dense = []; self.seen = []

    def note(self, what, name, n=None):
        self.found.setdefault(what, []).append(name if n is None else f'{name} {n}')

    def add(self, o, m):
        import bmesh
        import numpy as np
        self.tris.append((len(m.loop_triangles), o.name))
        if o.type != 'MESH':
            return
        if o.matrix_world.determinant() < 0:
            self.note('mirrored', o.name)
        elif any(abs(s - 1) > 1e-3 for s in o.matrix_world.to_scale()):
            self.note('scaled', o.name)
        if not m.polygons:
            return
        if not any(s.material for s in o.material_slots):
            self.note('bare', o.name)
        if not m.uv_layers:
            self.note('no_uv', o.name)
        else:
            n = len(m.loop_triangles)
            loops = np.empty(n * 3, dtype=np.int32); m.loop_triangles.foreach_get('loops', loops)
            co = np.empty(len(m.loops) * 2, dtype=np.float32); m.uv_layers[0].data.foreach_get('uv', co)
            tri = co.reshape(-1, 2)[loops].reshape(-1, 3, 2).astype(np.float64)
            self.every_uv.append(tri)
            mats = [s.material for s in o.material_slots]
            which = np.empty(n, dtype=np.int32); m.loop_triangles.foreach_get('material_index', which)
            for i, mat in enumerate(mats):
                if mat and mat.get('ava_baked'):
                    self.uv.setdefault(mat.name, []).append(tri[which == i] if len(mats) > 1 else tri)
        if len(m.polygons) > _AVA_CHECK_MOST:
            self.dense.append(o.name)
            return
        bm = bmesh.new()
        try:
            bm.from_mesh(m)
            rims = [e for e in bm.edges if len(e.link_faces) == 1]
            if rims:
                size = max(o.dimensions) or 1.0
                rim = list({v for e in rims for v in e.verts})
                twins = len(bmesh.ops.find_doubles(bm, verts=rim, dist=min(1e-4, size * 1e-4))['targetmap'])
                self.note('open', o.name, f'{len(rims)}' + (f' ({twins} points sit on top of another: ava_clean() joins them)' if twins else ''))
            crowded = sum(1 for e in bm.edges if len(e.link_faces) > 2)
            if crowded:
                self.note('crowded', o.name, crowded)
            loose = sum(1 for v in bm.verts if not v.link_faces)
            if loose:
                self.note('loose', o.name, loose)
            flat = 0
            for f in bm.faces:
                longest = max(e.calc_length() for e in f.edges)
                if f.calc_area() <= 1e-7 * longest * longest:
                    flat += 1
            if flat:
                self.note('flat', o.name, flat)
            wrong = len(_ava_flipped(bm, o))
            if wrong:
                self.note('flipped', o.name, f'{wrong} of {len(bm.faces)}')
            self.remember(o, bm)
        finally:
            bm.free()

    def remember(self, o, bm):
        """Keep each moving part, in world space, to look at once every part is known."""
        bm.transform(o.matrix_world)
        if o.matrix_world.determinant() < 0:
            for f in bm.faces:
                f.normal_flip()
        bm.normal_update(); bm.faces.ensure_lookup_table(); bm.verts.index_update()
        spots, tris = _ava_face_spots(bm)
        owner = {}
        parts = _ava_moving_parts(o, bm)
        for k, idx in parts.items():
            for i in idx:
                owner[i] = k
        mine = {k: [] for k in parts}
        for (a, b, c) in bm.calc_loop_triangles():
            mine[owner[a.face.index]].append((a.vert.index, b.vert.index, c.vert.index))
        co = [v.co.copy() for v in bm.verts]
        for k, idx in parts.items():
            used = sorted({v for t in mine[k] for v in t}); at = {v: n for n, v in enumerate(used)}
            faces = [(spots[i], bm.faces[i].normal.copy(), bm.faces[i].calc_area()) for i in idx if i in spots]
            if faces:
                self.seen.append((f'{o.name} ({k})' if k and len(parts) > 1 else o.name, [co[v] for v in used],
                                  [tuple(at[v] for v in t) for t in mine[k]], faces))

    def see_through(self):
        """Walls with only an outside, whose missing inside can be seen."""
        from mathutils.bvhtree import BVHTree
        if not self.seen:
            return
        floor = min(v.z for _, co, _, _ in self.seen for v in co)
        trees = [BVHTree.FromPolygons(co, tris) for _, co, tris, _ in self.seen]
        boxes = [([min(v[i] for v in co) for i in range(3)], [max(v[i] for v in co) for i in range(3)]) for _, co, _, _ in self.seen]
        budget = max(400, 24000 // len(self.seen))
        for n, (name, co, tris, faces) in enumerate(self.seen):
            lo, hi = boxes[n]; span = sorted(hi[i] - lo[i] for i in range(3))
            if span[0] < span[2] * 0.02:
                continue            # a card: a leaf, a decal, a pane
            near = span[2] * 0.03
            cover = [trees[m] for m, (a, b) in enumerate(boxes) if m != n
                     and all(a[i] - near <= hi[i] and b[i] + near >= lo[i] for i in range(3))]
            sides = _AvaSides(co, tris, near, cover, floor)
            some = faces[::max(1, len(faces) // budget)]
            whole = sum(f[2] for f in some) or 1.0
            bare = sum(f[2] for f in some if sides.open(f[0], -f[1]) and sides.open(f[0], f[1]))
            if bare > whole * 0.01:
                self.note('thin', name, f'{max(1, round(100 * bare / whole))}%')

    def ready_to_bake(self):
        """A bake puts every part in ONE texture, so it is all the parts' UVs
        together that must not overlap, not each part's own."""
        return 'no_uv' not in self.found and _ava_uv_overlap(self.every_uv) <= 0.02

    def lines(self):
        self.see_through(); self.seen = []
        def who(what):
            got = self.found.get(what, [])
            return ', '.join(got[:8]) + (f' and {len(got) - 8} more' if len(got) > 8 else '')
        say = (
            ('flipped', 'Faces pointing the wrong way, invisible or black in an engine: {}. ava_clean() turns them round.'),
            ('thin', 'Walls with only an outside, seen from behind (share of the part): {}. An engine draws one side of a face, so these are holes you look '
                     'straight through, though Blender shows them solid. Give anything that opens or can be looked into an inside of its own: a Solidify '
                     'modifier (thickness in metres, offset -1) or inner walls. Right on a leaf or cloth that gets a two-sided material, or a room only ever seen from inside.'),
            ('open', 'Open edges, where the surface stops: {}. Right on a leaf, cloth or an unseen underside; a hole on anything solid.'),
            ('crowded', 'Edges shared by three or more faces, usually faces left inside the shape: {}.'),
            ('loose', 'Points with no face, left over from editing: {}. ava_clean() removes them.'),
            ('flat', 'Faces with no area, which shade badly: {}. ava_clean() removes them.'),
            ('mirrored', 'Negative scale, which can turn a part inside out in an engine: {}. ava_clean() applies it.'),
            ('scaled', 'Scale not applied, so bevels and physics read the wrong size: {}. ava_clean() applies it.'),
            ('bare', 'No material: {}.'),
            ('no_uv', 'No UVs, which a texture or a bake needs: {}.'),
        )
        out = [text.format(who(what)) for what, text in say if what in self.found]
        for name, sets in self.uv.items():
            part = _ava_uv_overlap(sets)
            if part > 0.02:
                out.append(f'UVs overlap on {name}: {part:.0%} of the texture is shared by different faces, so detail baked for one shows on another. '
                           'ava_unwrap() then ava_bake() gives every face its own space. Fine only if it was meant (a mirrored half).')
        if self.dense:
            out.append(f'Too dense to check for holes and flipped faces (over {_AVA_CHECK_MOST:,} faces): ' + ', '.join(self.dense[:8]) + '.')
        return out

def _ava_joinable(o, bm):
    """Sets of points that may be joined to each other. A piece that is already
    closed has nothing to mend, so it is only tidied within itself: joining it
    to one it touches pinches both (the alloy crate's rim), and joining a lid to
    its base stops it opening."""
    bm.faces.ensure_lookup_table(); bm.faces.index_update()
    part = {i: k for k, idx in _ava_moving_parts(o, bm).items() for i in idx}
    out = []; torn = {}
    for isle in _ava_islands(bm):
        points = {v for f in isle for v in f.verts}
        if any(len(e.link_faces) == 1 for f in isle for e in f.edges):
            torn.setdefault(part[isle[0].index], set()).update(points)
        else:
            out.append(list(points))
    return out + [list(p) for p in torn.values()]

def ava_clean(objects=None, merge=0.0001):
    """Tidy meshes: join points sitting on top of each other (closer than merge,
    in metres; never two solid pieces that only touch, nor parts that move apart),
    remove loose points and faces with no area, turn wrong-way faces
    round, and apply scale. Every shown mesh, or the ones named. It never closes a
    hole or changes the shape. Returns what it did to each."""
    import bmesh
    obs = [o for o in _meshes([objects] if isinstance(objects, str) else objects) if o.type == 'MESH']
    if not obs:
        raise ValueError('ava_clean: no mesh objects to clean')
    if bpy.context.object and bpy.context.object.mode != 'OBJECT':
        bpy.ops.object.mode_set(mode='OBJECT')
    was = [o for o in bpy.context.scene.objects if o.select_get()]
    active = bpy.context.view_layer.objects.active
    did = {}; done = set()
    for o in obs:
        notes = []
        if any(abs(s - 1) > 1e-6 for s in o.scale):
            if o.data.users > 1:
                notes.append('scale NOT applied: its mesh is shared with other objects')
            else:
                _select_only([o])
                bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
                notes.append('scale applied' + (' (it has modifiers: check their widths)' if o.modifiers else ''))
        if o.data.name not in done:
            done.add(o.data.name)
            bm = bmesh.new(); bm.from_mesh(o.data)
            n = len(bm.verts)
            for points in _ava_joinable(o, bm):
                bmesh.ops.remove_doubles(bm, verts=points, dist=merge)
            if len(bm.verts) < n:
                notes.append(f'{n - len(bm.verts)} doubled points joined')
            f = len(bm.faces)
            bmesh.ops.dissolve_degenerate(bm, dist=1e-6, edges=bm.edges[:])
            if len(bm.faces) < f:
                notes.append(f'{f - len(bm.faces)} faces with no area removed')
            # A mesh that is only points and edges is a guide, not leftovers.
            loose = [v for v in bm.verts if not v.link_faces] if bm.faces else []
            if loose:
                bmesh.ops.delete(bm, geom=loose, context='VERTS')
                notes.append(f'{len(loose)} loose points removed')
            wrong = _ava_flipped(bm, o)
            if wrong:
                bm.faces.ensure_lookup_table()
                for i in wrong:
                    bm.faces[i].normal_flip()
                notes.append(f'{len(wrong)} faces turned round')
            if notes:
                bm.to_mesh(o.data); o.data.update()
            bm.free()
        did[o.name] = notes
    for o in bpy.context.scene.objects:
        o.select_set(o in was)
    bpy.context.view_layer.objects.active = active
    for name, notes in did.items():
        if notes:
            print(f'AVA_CLEAN: {name}: ' + ', '.join(notes))
    if not any(did.values()):
        print('AVA_CLEAN: nothing needed tidying')
    return did
`;
