/**
 * What is wrong with a mesh, inside Blender: ONE copy for Headless and MCP
 * (Blender room upgrade, Phase 2, 16 Dec 2026).
 *
 * The checks INFORM, they never block: an open edge is a fault on a crate and
 * exactly right on a leaf. They run on the mesh as it is exported, modifiers
 * applied. ava_clean() repairs what the checks can be sure of, and only when
 * Ava calls it.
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

def _ava_flipped(bm):
    """Indexes of faces pointing the wrong way. Only what is certain: a closed
    shape has an inside and an outside; on an open one (a leaf, a sail) only
    faces that disagree with their neighbours count, and the smaller side is
    the one called wrong."""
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
    return wrong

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
        self.found = {}; self.tris = []; self.uv = {}; self.every_uv = []; self.dense = []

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
            wrong = len(_ava_flipped(bm))
            if wrong:
                self.note('flipped', o.name, f'{wrong} of {len(bm.faces)}')
        finally:
            bm.free()

    def ready_to_bake(self):
        """A bake puts every part in ONE texture, so it is all the parts' UVs
        together that must not overlap, not each part's own."""
        return 'no_uv' not in self.found and _ava_uv_overlap(self.every_uv) <= 0.02

    def lines(self):
        def who(what):
            got = self.found.get(what, [])
            return ', '.join(got[:8]) + (f' and {len(got) - 8} more' if len(got) > 8 else '')
        say = (
            ('flipped', 'Faces pointing the wrong way, invisible or black in an engine: {}. ava_clean() turns them round.'),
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

def ava_clean(objects=None, merge=0.0001):
    """Tidy meshes: join points sitting on top of each other (closer than merge,
    in metres), remove loose points and faces with no area, turn wrong-way faces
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
            bmesh.ops.remove_doubles(bm, verts=bm.verts[:], dist=merge)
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
            wrong = _ava_flipped(bm)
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
