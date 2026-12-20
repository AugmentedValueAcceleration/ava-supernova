import type { KnowledgePack } from './types.js';

export const MODELLING: KnowledgePack = {
  id: 'modelling',
  title: 'Modelling',
  about: 'objects and mesh data, applying scale, the modifier stack and its order, normals and smoothing, booleans, Solidify, merging points, open edges, triangle counts',
  text: `
## Object and mesh: two different things
An object is a place in the world (location, rotation, scale, modifiers). Its mesh (\`o.data\`) is the points and faces. Two objects can share ONE mesh.
- Tried: an object made with \`bpy.data.objects.new('B', a.data)\` shares A's mesh (\`a.data.users\` is 2), and moving a point of A moved the same point of B. Alt+D in Blender does the same. That is right for twenty identical bolts; it is a trap when you meant to change one.
- To change one alone, give it its own copy first: \`o.data = o.data.copy()\`.
- Applying scale to a shared mesh is refused: tried, \`transform_apply\` raised "Cannot apply to a multi user". \`isolate_users=True\` gives the object its own copy first, then applies (tried: A's mesh doubled in size, B's stayed as it was).

## Scale: apply it before modifiers that measure
Modifiers work on the mesh before the object's scale is added, so the scale stretches their widths too.
- Tried: a Bevel of 0.1 m on a cube at scale 2 came out 0.2 m wide in the world. A Solidify of 0.1 m on a plane at scale 3 in Z came out 0.3 m thick. After applying the scale the same bevel was 0.1 m.
- Non-uniform scale makes it worse: a bevel is wider on the stretched side.
- Apply it with \`bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)\` (the object selected and active), or with the data: \`o.data.transform(Matrix.Diagonal(o.scale).to_4x4()); o.scale = (1, 1, 1)\`.
- A negative scale (a mirrored copy) turns the part inside out in an engine: \`o.matrix_world.determinant() < 0\` finds it. ava_clean() applies scale (and leaves a shared mesh alone, saying so).

## The modifier stack runs top to bottom
Each modifier works on what the one above it made. The order changes the shape, not just the speed.
- **Bevel, then Subdivision**: the bevel holds the edges. Tried on a 2 m cube: Bevel (0.1 m, 2 segments) then Subdivision kept the corners at 0.998 m from the centre. Subdivision alone pulled them in to 0.84 m: subdivision rounds and SHRINKS a shape.
- **Subdivision, then Bevel**: the bevel did nothing at all (tried: the same 98 points as Subdivision alone). The Bevel's default limit is Angle (30°), and after subdivision no edge is that sharp.
- **Mirror, then Subdivision**: the two halves are smoothed as one. **Subdivision, then Mirror** leaves a hard ridge on the middle line. Tried on a half roof: the ridge was rounded down to 0.67 m with Mirror first, and stayed a sharp peak at 1.0 m with Subdivision first.
- Move a modifier: \`o.modifiers.move(from_index, to_index)\`, or \`bpy.ops.object.modifier_move_to_index(modifier='Bevel', index=0)\` (both tried). New ones go to the bottom.
- A usual order for a hard-surface part: Mirror, Boolean, Bevel, Subdivision (if any), Solidify where needed, then smoothing last.
- Applying makes it part of the mesh: \`bpy.ops.object.modifier_apply(modifier='Solidify')\` with the object active (tried). Apply from the top down.

## Normals and smooth shading
Every face has a front. Engines draw only the front, so a face turned inside out is a hole there.
- Recalculate: in Edit Mode, all selected, \`bpy.ops.mesh.normals_make_consistent(inside=False)\`; or with bmesh, \`bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])\`. Tried: a cube with one face flipped had 5 of 6 faces pointing out; after recalculating, 6.
- A new mesh is flat shaded (\`me.normals_domain\` is 'FACE'). \`bpy.ops.object.shade_smooth()\` makes every face smooth ('POINT'): a box then looks like a blob.
- **Smooth by Angle** is how 5.x does "auto smooth". \`bpy.ops.object.shade_auto_smooth(angle=math.radians(30))\` adds a "Smooth by Angle" modifier (tried: a geometry nodes modifier; the 12 edges of a cube came out sharp). It is pinned to the bottom of the stack (\`use_pin_to_last\` True): tried, a Weighted Normal added later went above it.
- \`bpy.ops.object.shade_smooth_by_angle(angle=...)\` does it once, with no modifier: it marks the sharp edges on the mesh itself (the \`sharp_edge\` attribute). With data only: \`me.shade_smooth(); me.set_sharp_from_angle(angle=math.radians(30))\` (tried).
- Custom normals (\`me.normals_split_custom_set_from_vertices(...)\`, or the Weighted Normal modifier) make \`me.has_custom_normals\` True and the domain 'CORNER' (tried). Editing the shape after that can leave odd shading; clear them with \`bpy.ops.mesh.customdata_custom_splitnormals_clear()\`.

## Solidify: which way it grows
Solidify gives a surface thickness. Its default **offset is -1: it grows BEHIND the face, against the normal** (tried: a plane facing up, thickness 0.1, went from z 0 down to z -0.1). Offset 0 centres it, +1 grows in front. Flip the normals and it grows the other way (tried).
- For a wall built on its outside surface, keep -1 with the normals pointing out: the thickness goes inward, the outside stays where you put it.

## Booleans: cutters must be closed and face out
The Boolean modifier joins, cuts or keeps the overlap of two shapes. Solvers in 5.3: Exact (the default), Float, Manifold.
- **Shared, coplanar faces**: a cutter whose face lies exactly on a face of the base. Tried: Exact and Manifold cut it right (volume 7.0 of 8); **Float got it wrong** (6.0, with 6 broken edges). Use Exact, or move the cutter a little past the face.
- **An open cutter** (a missing face): tried, Exact gave a wrong shape with broken edges, and **Manifold refused and the whole object vanished** (0 faces; a warning in the log). Close the cutter first.
- **An inside-out cutter** (normals pointing in): tried, Exact cut nothing, Float a sliver, Manifold ADDED to the shape. Recalculate the cutter's normals.
- A clean cutter crossing a face works on all three (tried: 7.5 of 8).
- Hiding the cutter does not stop the cut (tried: hide_set, hide_viewport, hide_render, wire display all kept it). Hide it AND set \`hide_render = True\`, so it stays out of the export (the export leaves out what is hidden).

## Points on top of each other, open edges, broken edges
- **Merge by distance** joins points closer than a distance: \`bmesh.ops.remove_doubles(bm, verts=bm.verts[:], dist=0.0001)\` or, in Edit Mode, \`bpy.ops.mesh.remove_doubles(threshold=0.0001)\`. Tried: a cube split into 24 loose points went back to 8, and its 24 open edges closed.
- **Manifold** means every edge has exactly two faces. With bmesh, \`e.is_manifold\` and \`e.is_boundary\`; in Edit Mode, \`bpy.ops.mesh.select_non_manifold()\` (tried: a cube with a missing face gave 4 such edges both ways).
- Volume is only true for a closed shape: tried, \`bm.calc_volume()\` on a cube with a hole said 6.67, not 8.
- ava_clean() joins doubled points, removes loose points and faces with no area, turns wrong-way faces round and applies scale. It never closes a hole: an open edge that should not be there is for you to fill.

## Topology: craft, not measured
- Quads (four-sided faces) subdivide cleanly and bend well; keep long runs of them (**edge loops**) round anything that bends: elbows, knees, mouth, eyes.
- A **pole** is a point where three, or five and more, edges meet. They are fine on flat parts; keep them away from where the mesh bends or catches light.
- Triangles and n-gons are fine on flat, still parts of a game model; under Subdivision they make pinches.
- To hold an edge under Subdivision, add a loop close to it or a bevel; creases are not carried by every exporter.

## Triangle counts: count the finished mesh
Engines count triangles, after modifiers. Tried: a cube is 12 triangles as data, 192 with a level 2 Subdivision on it. Count the evaluated mesh (see below). The CHECK THESE report after a build lists triangles per part, measured that way.

## How to check
- Shared meshes: \`[(o.name, o.data.name, o.data.users) for o in bpy.context.scene.objects if o.type == 'MESH' and o.data.users > 1]\`
- Unapplied or negative scale: \`[(o.name, tuple(o.scale)) for o in bpy.context.scene.objects if any(abs(s - 1) > 1e-4 for s in o.scale)]\`
- The stack: \`[(m.name, m.type, m.show_viewport) for m in o.modifiers]\`
- Triangles after modifiers: \`e = o.evaluated_get(bpy.context.evaluated_depsgraph_get()); m = e.to_mesh(); m.calc_loop_triangles(); print(len(m.loop_triangles)); e.to_mesh_clear()\`
- Open and broken edges: \`bm = bmesh.new(); bm.from_mesh(o.data); print(sum(e.is_boundary for e in bm.edges), sum(not e.is_manifold for e in bm.edges)); bm.free()\`
- Faces pointing in, on a closed part: \`sum(p.normal.dot(p.center - c) < 0 for p in o.data.polygons)\` with c the part's centre (a rough test: only for convex shapes).
- Then ava_show() to look, and the CHECK THESE report from the build for what the checks found.

## The manual
https://docs.blender.org/manual/en/5.3/modeling/modifiers/introduction.html
https://docs.blender.org/manual/en/5.3/scene_layout/object/editing/apply.html
https://docs.blender.org/manual/en/5.3/modeling/meshes/editing/mesh/normals.html
https://docs.blender.org/manual/en/5.3/modeling/modifiers/generate/booleans.html
https://docs.blender.org/manual/en/5.3/modeling/modifiers/generate/solidify.html
https://docs.blender.org/manual/en/5.3/modeling/meshes/structure.html
`,
  checks: String.raw`
import bmesh
fresh()
sc = bpy.context.scene; vl = bpy.context.view_layer
def cube(name, size=2.0, loc=(0, 0, 0)):
    me = bpy.data.meshes.new(name); bm = bmesh.new(); bmesh.ops.create_cube(bm, size=size); bm.to_mesh(me); bm.free()
    o = bpy.data.objects.new(name, me); sc.collection.objects.link(o); o.location = loc; return o
def plane(name):
    me = bpy.data.meshes.new(name); me.from_pydata([(-1, -1, 0), (1, -1, 0), (1, 1, 0), (-1, 1, 0)], [], [(0, 1, 2, 3)])
    o = bpy.data.objects.new(name, me); sc.collection.objects.link(o); return o
def only(o):
    for x in sc.objects: x.select_set(x == o)
    vl.objects.active = o
def ev(o):
    vl.update(); e = o.evaluated_get(bpy.context.evaluated_depsgraph_get()); m = e.to_mesh(); r = m.copy(); e.to_mesh_clear(); return r
def vol(m):
    bm = bmesh.new(); bm.from_mesh(m); v = bm.calc_volume(signed=True); bad = sum(1 for e in bm.edges if not e.is_manifold); bm.free(); return round(v, 3), bad
# shared mesh
a = cube('A'); b = bpy.data.objects.new('B', a.data); sc.collection.objects.link(b)
check('two objects can share one mesh', a.data.users == 2)
a.data.vertices[0].co.x += 0.5
check('editing a shared mesh changes both', abs(b.data.vertices[0].co.x - (-0.5)) < 1e-6, b.data.vertices[0].co.x)
a.scale = (2, 2, 2); only(a)
try:
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True); refused = False
except RuntimeError as e:
    refused = 'multi user' in str(e)
check('apply scale refused on a shared mesh', refused)
bpy.ops.object.transform_apply(location=False, rotation=False, scale=True, isolate_users=True)
check('isolate_users gives it its own mesh, then applies', a.data.users == 1 and tuple(a.scale) == (1, 1, 1) and abs(b.data.vertices[1].co.x) == 1.0)
# scale changes modifier widths
c = cube('C'); c.scale = (2, 2, 2); bv = c.modifiers.new('B', 'BEVEL'); bv.width = 0.1; bv.segments = 1
xs = sorted({round((c.matrix_world @ v.co).x, 4) for v in ev(c).vertices})
check('bevel 0.1 on scale 2 is 0.2 wide', xs == [-2.0, -1.8, 1.8, 2.0], xs)
check('bevel limit method defaults to angle', bv.limit_method == 'ANGLE', bv.limit_method)
c2 = cube('C2'); c2.scale = (2, 2, 2); only(c2); bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
bv = c2.modifiers.new('B', 'BEVEL'); bv.width = 0.1; bv.segments = 1
xs = sorted({round(v.co.x, 4) for v in ev(c2).vertices})
check('bevel after applying scale is 0.1', xs == [-2.0, -1.9, 1.9, 2.0], xs)
p = plane('P'); p.scale = (1, 1, 3); s = p.modifiers.new('S', 'SOLIDIFY'); s.thickness = 0.1
zs = [(p.matrix_world @ v.co).z for v in ev(p).vertices]
check('solidify 0.1 on scale 3 is 0.3 thick', abs(max(zs) - min(zs) - 0.3) < 1e-4, max(zs) - min(zs))
ng = cube('N'); ng.scale = (-1, 1, 1); vl.update()
check('negative scale shows as negative determinant', ng.matrix_world.determinant() < 0)
ds = cube('DS'); ds.scale = (2, 1, 1); ds.data.transform(Matrix.Diagonal(ds.scale).to_4x4()); ds.scale = (1, 1, 1)
check('applying scale through the data', max(v.co.x for v in ds.data.vertices) == 2.0 and tuple(ds.scale) == (1, 1, 1))
# modifier order
def stack(order, base=None):
    o = base if base else cube('o_' + '_'.join(order))
    for t in order:
        m = o.modifiers.new(t, t)
        if t == 'SUBSURF': m.levels = 2
        if t == 'BEVEL': m.width = 0.1; m.segments = 2
    return ev(o)
bs = stack(('BEVEL', 'SUBSURF')); sb = stack(('SUBSURF', 'BEVEL')); ss = stack(('SUBSURF',))
check('bevel then subdivision holds the corner', max(v.co.x for v in bs.vertices) > 0.99, max(v.co.x for v in bs.vertices))
check('subdivision alone shrinks a cube', abs(max(v.co.x for v in ss.vertices) - 0.8395) < 1e-3, max(v.co.x for v in ss.vertices))
check('subdivision then bevel: the bevel does nothing', len(sb.vertices) == len(ss.vertices) == 98, (len(sb.vertices), len(ss.vertices)))
V = [(x, y, z) for (x, z) in ((0, 1.0), (1, 0.0), (2, 0.0)) for y in (-1, 0, 1)]
F = [(i * 3 + j, i * 3 + j + 3, i * 3 + j + 4, i * 3 + j + 1) for i in range(2) for j in range(2)]
ridge = {}
for order in (('MIRROR', 'SUBSURF'), ('SUBSURF', 'MIRROR')):
    me = bpy.data.meshes.new('roof'); me.from_pydata(V, [], F); o = bpy.data.objects.new('roof', me); sc.collection.objects.link(o)
    for t in order:
        m = o.modifiers.new(t, t)
        if t == 'SUBSURF': m.levels = 3
    r = ev(o); ridge[order[0]] = max(v.co.z for v in r.vertices if abs(v.co.x) < 1e-4 and abs(v.co.y) < 1e-4)
check('mirror first: the middle is smoothed', abs(ridge['MIRROR'] - 0.6667) < 1e-3, ridge)
check('subdivision first: a hard ridge stays', abs(ridge['SUBSURF'] - 1.0) < 1e-4, ridge)
o = plane('mv'); o.modifiers.new('S', 'SOLIDIFY'); o.modifiers.new('B', 'BEVEL')
o.modifiers.move(1, 0); moved = [m.name for m in o.modifiers]
only(o); bpy.ops.object.modifier_move_to_index(modifier='S', index=0); back = [m.name for m in o.modifiers]
check('modifiers.move and modifier_move_to_index reorder', moved == ['B', 'S'] and back == ['S', 'B'], (moved, back))
check('modifier_apply bakes it in', bpy.ops.object.modifier_apply(modifier='S') == {'FINISHED'} and len(o.data.vertices) == 8 and [m.name for m in o.modifiers] == ['B'])
# normals
n = cube('Nrm')
check('new mesh is flat shaded', n.data.normals_domain == 'FACE')
bm = bmesh.new(); bm.from_mesh(n.data); bm.faces.ensure_lookup_table(); bm.faces[0].normal_flip(); bm.to_mesh(n.data); bm.free(); n.data.update()
out = lambda: sum(1 for q in n.data.polygons if q.normal.dot(q.center) > 0)
was = out(); only(n); bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT'); bpy.ops.mesh.normals_make_consistent(inside=False); bpy.ops.object.mode_set(mode='OBJECT')
check('normals_make_consistent turns a flipped face out', was == 5 and out() == 6, (was, out()))
bpy.ops.object.shade_smooth()
check('shade_smooth makes every face smooth', n.data.normals_domain == 'POINT')
bpy.ops.object.shade_auto_smooth(angle=math.radians(30))
sm = n.modifiers.get('Smooth by Angle')
check('auto smooth adds a Smooth by Angle modifier', sm is not None and sm.type == 'NODES')
r = ev(n); sharp = r.attributes.get('sharp_edge')
check('smooth by angle: a cube gets 12 sharp edges', sharp is not None and sum(1 for d in sharp.data if d.value) == 12)
check('smooth by angle is pinned last', sm.use_pin_to_last and (n.modifiers.new('W', 'WEIGHTED_NORMAL') and [m.name for m in n.modifiers][-1] == 'Smooth by Angle'), [m.name for m in n.modifiers])
n2 = cube('N2'); only(n2); bpy.ops.object.shade_smooth_by_angle(angle=math.radians(30))
check('shade_smooth_by_angle marks edges, no modifier', len(n2.modifiers) == 0 and n2.data.attributes.get('sharp_edge') is not None)
n3 = cube('N3'); n3.data.shade_smooth(); n3.data.set_sharp_from_angle(angle=math.radians(30))
check('mesh.set_sharp_from_angle works on data', n3.data.attributes.get('sharp_edge') is not None and n3.data.normals_domain == 'FACE')
n4 = cube('N4'); n4.data.normals_split_custom_set_from_vertices([(0, 0, 1)] * 8)
check('custom normals: corner domain', n4.data.has_custom_normals and n4.data.normals_domain == 'CORNER')
only(n4); bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.customdata_custom_splitnormals_clear(); bpy.ops.object.mode_set(mode='OBJECT')
check('custom normals can be cleared', not n4.data.has_custom_normals)
# solidify direction
for off, lo, hi in ((-1, -0.1, 0.0), (0, -0.05, 0.05), (1, 0.0, 0.1)):
    q = plane('sol'); s = q.modifiers.new('S', 'SOLIDIFY'); s.thickness = 0.1; s.offset = off
    zs = [v.co.z for v in ev(q).vertices]
    check('solidify offset %d spans %s..%s' % (off, lo, hi), abs(min(zs) - lo) < 1e-4 and abs(max(zs) - hi) < 1e-4, (min(zs), max(zs)))
check('solidify offset defaults to -1', q.modifiers.new('T', 'SOLIDIFY').offset == -1.0)
q = plane('flip'); q.data.flip_normals(); s = q.modifiers.new('S', 'SOLIDIFY'); s.thickness = 0.1
zs = [v.co.z for v in ev(q).vertices]
check('flipped normals: solidify grows the other way', abs(min(zs)) < 1e-4 and abs(max(zs) - 0.1) < 1e-4, (min(zs), max(zs)))
# booleans
base = cube('base')
check('boolean solver defaults to exact', base.modifiers.new('t', 'BOOLEAN').solver == 'EXACT'); base.modifiers.clear()
def cut(cutter, solver):
    m = base.modifiers.new('B', 'BOOLEAN'); m.object = cutter; m.operation = 'DIFFERENCE'; m.solver = solver
    r = vol(ev(base)); f = len(ev(base).polygons); base.modifiers.clear(); return r, f
k = cube('k1', 1, (0, 0, 1))
res = {sv: cut(k, sv)[0] for sv in ('EXACT', 'FLOAT', 'MANIFOLD')}
check('clean cut: all solvers agree (7.5)', all(v == (7.5, 0) for v in res.values()), res)
for how in ('hide', 'render', 'wire'):
    if how == 'hide': k.hide_set(True)
    if how == 'render': k.hide_render = True
    if how == 'wire': k.display_type = 'WIRE'
check('hidden cutter still cuts', cut(k, 'EXACT')[0] == (7.5, 0))
bpy.data.objects.remove(k)
k = cube('k2', 1, (0, 0, 0.5))
res = {sv: cut(k, sv)[0] for sv in ('EXACT', 'FLOAT', 'MANIFOLD')}
check('coplanar face: exact and manifold right', res['EXACT'] == (7.0, 0) and res['MANIFOLD'] == (7.0, 0), res)
check('coplanar face: float wrong', res['FLOAT'] != (7.0, 0), res)
bpy.data.objects.remove(k)
k = cube('k3', 1, (0.5, 0.5, 0.5)); bm = bmesh.new(); bm.from_mesh(k.data); bm.faces.ensure_lookup_table()
bmesh.ops.delete(bm, geom=[bm.faces[0]], context='FACES'); bm.to_mesh(k.data); bm.free()
check('open cutter: manifold leaves nothing', cut(k, 'MANIFOLD')[1] == 0)
e3 = cut(k, 'EXACT')[0]
check('open cutter: exact gives broken edges', e3[1] > 0, e3)
bpy.data.objects.remove(k)
k = cube('k4', 1, (0, 0, 1)); k.data.flip_normals()
res = {sv: cut(k, sv)[0][0] for sv in ('EXACT', 'FLOAT', 'MANIFOLD')}
check('inside-out cutter: no solver cuts 7.5', all(v != 7.5 for v in res.values()) and res['EXACT'] == 8.0 and res['MANIFOLD'] > 8.0, res)
# merge and manifold
d = cube('D'); bm = bmesh.new(); bm.from_mesh(d.data); bmesh.ops.split_edges(bm, edges=bm.edges[:])
split = (len(bm.verts), sum(1 for e in bm.edges if e.is_boundary))
bmesh.ops.remove_doubles(bm, verts=bm.verts[:], dist=0.0001)
check('remove_doubles joins a split cube', split == (24, 24) and len(bm.verts) == 8 and all(e.is_manifold for e in bm.edges), split)
bm.free()
bm = bmesh.new(); bm.from_mesh(d.data); bm.to_mesh(d.data); bm.free()
only(d); bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT'); bpy.ops.mesh.remove_doubles(threshold=0.0001); bpy.ops.object.mode_set(mode='OBJECT')
check('mesh.remove_doubles operator works headless', len(d.data.vertices) == 8)
h = cube('H'); bm = bmesh.new(); bm.from_mesh(h.data); bm.faces.ensure_lookup_table(); bmesh.ops.delete(bm, geom=[bm.faces[0]], context='FACES_ONLY'); bm.to_mesh(h.data)
check('a missing face: 4 boundary, 4 non-manifold edges', sum(e.is_boundary for e in bm.edges) == 4 and sum(not e.is_manifold for e in bm.edges) == 4)
check('volume of an open mesh is wrong', abs(bm.calc_volume() - 8) > 1, bm.calc_volume()); bm.free()
only(h); bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_mode(type='EDGE'); bpy.ops.mesh.select_all(action='DESELECT'); bpy.ops.mesh.select_non_manifold(); bpy.ops.object.mode_set(mode='OBJECT')
check('select_non_manifold finds the 4 edges', sum(e.select for e in h.data.edges) == 4)
# triangles
t = cube('T'); t.modifiers.new('s', 'SUBSURF').levels = 2
m = ev(t); m.calc_loop_triangles(); t.data.calc_loop_triangles()
check('triangles: 12 as data, 192 evaluated', len(t.data.loop_triangles) == 12 and len(m.loop_triangles) == 192, (len(t.data.loop_triangles), len(m.loop_triangles)))
`,
};
