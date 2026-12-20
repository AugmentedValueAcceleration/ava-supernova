import type { KnowledgePack } from './types.js';

export const UVS: KnowledgePack = {
  id: 'uvs',
  title: 'UVs',
  about: 'what a UV map is, seams and islands, unwrapping from a script, stretching, texel density, margins, overlaps, several UV maps, UVs in a .glb, and ava_unwrap',
  text: `
## What a UV map is
A UV map lays the surface flat on a square picture: every corner of every face gets a point (u, v) from 0 to 1 on the texture. UVs belong to **face corners (loops)**, not to points: a cube has 8 points and 24 loops, and its UV map holds 24 UVs (tried: \`len(me.uv_layers.active.data) == len(me.loops)\`). That is how one point can sit in two places on the texture: on a seam, its loops on each side have different UVs.
- Read them: \`uv = me.uv_layers.active.data; [tuple(uv[l.index].uv) for l in me.loops]\`. With bmesh: \`L = bm.loops.layers.uv.active; loop[L].uv\`.
- A mesh made with bmesh or \`from_pydata\` has **no UV map** (tried). \`bpy.ops.mesh.primitive_cube_add()\` gives one called 'UVMap' (tried).
- A new map made with \`me.uv_layers.new(name='UVMap')\` puts **every face over the whole square** (tried: all 6 faces of a cube overlap). It is a placeholder, never a layout.

## Seams and islands
A **seam** is an edge where the surface is cut so it can lie flat (\`edge.use_seam\`, or \`e.seam\` in bmesh). Each piece that lies flat is an **island**.
- Tried: a cube cut along 7 edges (four upright, three round the top) unwrapped into ONE island with no stretch at all.
- Tried: a closed cube with no seams. \`bpy.ops.uv.unwrap\` warned "Unwrap failed to solve 1 of 1 island(s), edge seams may need to be added" and fell back to laying each face out on its own. A closed shape needs seams before Unwrap can flatten it.
- Put seams where they will not be seen: under arms, inside legs, along the back, round the bottom, along hard edges where the colour changes anyway.
- \`bpy.ops.uv.seams_from_islands()\` marks seams from an existing layout, for example after Smart UV Project.

## Unwrapping from a script
The UV operators need Edit Mode, the object active, and the faces selected:
\`bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT')\`, the operator, then \`bpy.ops.object.mode_set(mode='OBJECT')\`. All of these ran headless (tried).
- \`bpy.ops.uv.unwrap(method='ANGLE_BASED', margin=0.01)\`: follows your seams. Methods: 'ANGLE_BASED', 'CONFORMAL', 'MINIMUM_STRETCH'. Name it; the operator otherwise reuses the last one used.
- \`bpy.ops.uv.smart_project(angle_limit=math.radians(66), island_margin=0.01)\`: cuts by itself wherever faces turn more than the angle (66° by default, tried). Good for hard-surface props; many small islands on organic shapes.
- \`bpy.ops.uv.cube_project(cube_size=2.0)\`, \`cylinder_project\`, \`sphere_project\`: projections. Tried, a cube-projected cube had faces lying on top of each other: fine for a tiling texture, wrong for a bake.
- \`bpy.ops.uv.lightmap_pack()\`: every face its own island, no overlaps; for light maps.
- Then \`bpy.ops.uv.select_all(action='SELECT'); bpy.ops.uv.pack_islands(margin=..., rotate=True)\` to fit the islands into the square.
- Several objects selected together unwrap into ONE shared square (tried).

## Apply scale before you unwrap
Tried: a cube scaled 4 times in X, scale not applied: Smart UV Project gave its long front face a **square** island, so the texture is stretched four times across it. Unwrap did the same and said "Object has non-uniform scale, unwrap will operate on a non-scaled version of the mesh". Apply scale first (see the modelling pack).

## Stretching: measure it
A texture looks right only where each face keeps its shape on the UV map.
- **Area**: for each face, UV area ÷ 3D area. On a good layout the ratio is the same everywhere. Tried: the 7-seam cube gave ratios all equal (spread 1.0); a cube cut only round its bottom (a box opened at one end, forced flat) spread 1.6 and bent corners by up to 36°. MINIMUM_STRETCH brought the area spread down to 1.13 on the same seams.
- **Angle**: compare each corner's angle in 3D (\`loop.calc_angle()\`) with the same corner on the UV map.
- More or better-placed seams fix stretching; \`bpy.ops.uv.minimize_stretch()\` relaxes a layout.

## Texel density: the same detail everywhere
Texel density is how many texture pixels each metre of surface gets. Parts sharing one texture should match, or a crate's handle looks blurred beside sharp planks.
- Tried: a 1 m cube and a 2 m cube unwrapped TOGETHER got the same UV area per square metre. Unwrapped one at a time, each filled the square: the small one got **4 times** the density of the big one.
- \`bpy.ops.uv.average_islands_scale()\` then \`pack_islands\` evened it out (tried: both 0.0265).
- Give more space on purpose to what is seen close (a face, a hand) and less to what is not (the underside).

## Margins: space between islands
Engines blur textures at a distance, pulling in the colour just outside each island; a bake also paints a margin past each edge. Islands too close bleed into each other.
- \`pack_islands\` margin is not a plain distance by default ('SCALED'). Tried: margin 0.02 left a gap of 0.008 with 'SCALED' and 0.04 with \`margin_method='FRACTION'\` (a margin on every island, so twice it between two).
- Rule of thumb: at least 4–8 pixels between islands at the texture size you will bake. At 1024 pixels, a FRACTION margin of 0.004 gives about 8 px between islands.

## Overlapping UVs
Two faces on the same spot of the texture show the same pixels.
- **Fine** for a tiling texture (planks repeating), and for a mirrored half meant to look the same.
- **Wrong** for a bake (both faces get one result, and the lighting of one shows on the other) and for light maps.
- Tried: a Mirror modifier mirrors the geometry and keeps the UVs where they were, so the two halves overlap (40 UVs, only 20 places). Apply the Mirror before unwrapping when the halves must differ.
- Find overlaps: in Edit Mode, \`bpy.ops.uv.select_overlap()\`. UV sync selection is ON by default in 5.3 (tried), so the result is the selected faces: count \`p.select\` on the mesh (tried: 6 faces on a placeholder map, 0 after Smart UV Project).

## Several UV maps, and which one is used
A mesh can have up to **8** UV maps; a ninth \`uv_layers.new()\` returns None without an error (tried).
- **active** is the one you edit and the one a bake lands on. **active_render** is the one shaders use when no UV Map node names another. The first map made is both; making another active does NOT change active_render (tried).
- **In a .glb, the FIRST map in the list is TEXCOORD_0**, whatever is active or active for render (tried: all four ways), and every map is exported (TEXCOORD_1 and on). Engines read TEXCOORD_0 for the main texture and Unreal's light map often uses the second. Note the glTF file stores v upside down (1 − v); the exporter does that for you.
- To use another map in a material: a UV Map node, \`uvn.uv_map = 'Second'\`, into the Image Texture's Vector input.

## ava_unwrap: what it does, and what it does not
\`ava_unwrap()\` applies the modifiers that add faces (Bevel, Solidify, Boolean, Remesh, Skin, Screw, Geometry Nodes, Wireframe), keeps the old layout as 'LiveUV' (when there was one) so a live shader still reads it, smart-projects every mesh at 66°, and packs ALL their islands into the first map with no overlaps, ready for ava_bake.
- **Mirror is not on its list.** Tried: a half with a Mirror modifier came out of ava_unwrap still mirrored, the two halves sharing one place on the texture. Apply the Mirror first if they must differ.
- It is smart projection: good on props. For a character, mark seams yourself and \`bpy.ops.uv.unwrap\`, then pack.
- It packs everything into one square: texel density is even across parts. Give a part more by scaling its islands after, then pack again.

## How to check
- Has UVs: \`[o.name for o in bpy.context.scene.objects if o.type == 'MESH' and not o.data.uv_layers]\`
- Which maps: \`[(u.name, u.active, u.active_render) for u in me.uv_layers]\`
- Density and stretch per face: \`bm = bmesh.new(); bm.from_mesh(me); L = bm.loops.layers.uv.active\`, then for each face, the UV area (shoelace over \`[l[L].uv for l in f.loops]\`) ÷ \`f.calc_area()\`; compare the smallest and largest.
- Inside the square: \`all(0 <= d.uv.x <= 1 and 0 <= d.uv.y <= 1 for d in me.uv_layers.active.data)\`
- Overlaps: Edit Mode, \`bpy.ops.mesh.select_all(action='DESELECT'); bpy.ops.uv.select_overlap()\`, back to Object Mode, \`sum(p.select for p in me.polygons)\`.
- The build's CHECK THESE report names parts with no UVs and baked textures whose UVs overlap.

## The manual
https://docs.blender.org/manual/en/5.3/modeling/meshes/uv/uv_texture_spaces.html
https://docs.blender.org/manual/en/5.3/modeling/meshes/uv/unwrapping/seams.html
https://docs.blender.org/manual/en/5.3/modeling/meshes/editing/uv.html
https://docs.blender.org/manual/en/5.3/modeling/meshes/uv/editing.html
https://docs.blender.org/manual/en/5.3/editors/uv/overlays.html
https://docs.blender.org/manual/en/5.3/modeling/meshes/uv/workflows/layout.html
`,
  checks: String.raw`
import bmesh, os, tempfile, struct
fresh()
sc = bpy.context.scene; vl = bpy.context.view_layer
def cube(name, size=2.0, loc=(0, 0, 0), uv=True):
    me = bpy.data.meshes.new(name); bm = bmesh.new(); bmesh.ops.create_cube(bm, size=size); bm.to_mesh(me); bm.free()
    o = bpy.data.objects.new(name, me); sc.collection.objects.link(o); o.location = loc
    if uv: me.uv_layers.new(name='UVMap')
    return o
def edit(obs, fn):
    if bpy.context.object and bpy.context.object.mode != 'OBJECT': bpy.ops.object.mode_set(mode='OBJECT')
    for x in sc.objects: x.select_set(x in obs)
    vl.objects.active = obs[0]
    bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT'); r = fn(); bpy.ops.object.mode_set(mode='OBJECT'); return r
def islands(me):
    bm = bmesh.new(); bm.from_mesh(me); L = bm.loops.layers.uv.active; bm.faces.ensure_lookup_table(); seen = set(); n = 0
    for f in bm.faces:
        if f.index in seen: continue
        n += 1; st = [f]; seen.add(f.index)
        while st:
            g = st.pop()
            for l in g.loops:
                for l2 in l.edge.link_loops:
                    h = l2.face
                    if h.index in seen: continue
                    a1, a2, b1, b2 = l[L].uv, l.link_loop_next[L].uv, l2[L].uv, l2.link_loop_next[L].uv
                    if ((a1 - b2).length < 1e-5 and (a2 - b1).length < 1e-5) or ((a1 - b1).length < 1e-5 and (a2 - b2).length < 1e-5):
                        seen.add(h.index); st.append(h)
    bm.free(); return n
def ratios(me):
    bm = bmesh.new(); bm.from_mesh(me); L = bm.loops.layers.uv.active; out = []
    for f in bm.faces:
        uv = [l[L].uv for l in f.loops]
        out.append(abs(sum(uv[i].x * uv[(i + 1) % len(uv)].y - uv[(i + 1) % len(uv)].x * uv[i].y for i in range(len(uv))) / 2) / f.calc_area())
    bm.free(); return out
def worst_angle(me):
    bm = bmesh.new(); bm.from_mesh(me); L = bm.loops.layers.uv.active; w = 0
    for f in bm.faces:
        for l in f.loops:
            u = l.link_loop_prev[L].uv - l[L].uv; v = l.link_loop_next[L].uv - l[L].uv
            w = max(w, abs(l.calc_angle() - u.angle(v)))
    bm.free(); return math.degrees(w)
def overlaps(o):
    sc.tool_settings.use_uv_select_sync = True
    edit([o], lambda: (bpy.ops.mesh.select_all(action='DESELECT'), bpy.ops.uv.select_overlap()))
    return sum(p.select for p in o.data.polygons)
def seams(o, pick):
    bm = bmesh.new(); bm.from_mesh(o.data)
    for e in pick(bm): e.seam = True
    bm.to_mesh(o.data); bm.free()
o = cube('a')
check('UVs live on loops: 24 for a cube of 8 points', len(o.data.uv_layers.active.data) == len(o.data.loops) == 24 and len(o.data.vertices) == 8)
check('a bmesh-made mesh has no UV map', len(cube('nouv', uv=False).data.uv_layers) == 0)
bpy.ops.mesh.primitive_cube_add(size=2); pc = bpy.context.object
check('primitive_cube_add comes with UVMap', [u.name for u in pc.data.uv_layers] == ['UVMap'])
check('sync selection is on by default', sc.tool_settings.use_uv_select_sync is True)
check('a new UV map puts every face over the whole square', overlaps(o) == 6)
# unwrap without and with seams
ns = cube('noseam'); edit([ns], lambda: bpy.ops.uv.unwrap(method='ANGLE_BASED', margin=0.0))
check('closed cube, no seams: each face on its own', islands(ns.data) == 6, islands(ns.data))
cr = cube('cross')
seams(cr, lambda bm: [e for e in bm.edges if abs(e.verts[0].co.z - e.verts[1].co.z) > 1] + [e for e in bm.edges if all(v.co.z > 0 for v in e.verts)][:3])
edit([cr], lambda: bpy.ops.uv.unwrap(method='ANGLE_BASED', margin=0.0)); r = ratios(cr.data)
check('7 seams: one island, no stretch', sum(e.use_seam for e in cr.data.edges) == 7 and islands(cr.data) == 1 and max(r) / min(r) < 1.001 and worst_angle(cr.data) < 0.01, (islands(cr.data), max(r) / min(r)))
bx = cube('box')
seams(bx, lambda bm: [e for e in bm.edges if all(v.co.z < 0 for v in e.verts)] + [e for e in bm.edges if abs(e.verts[0].co.z - e.verts[1].co.z) > 1][:3])
edit([bx], lambda: bpy.ops.uv.unwrap(method='ANGLE_BASED', margin=0.0)); r = ratios(bx.data); spread = max(r) / min(r); ang = worst_angle(bx.data)
check('forced-flat box stretches', spread > 1.4 and ang > 20, (spread, ang))
edit([bx], lambda: bpy.ops.uv.unwrap(method='MINIMUM_STRETCH', margin=0.0)); r = ratios(bx.data)
check('MINIMUM_STRETCH lowers the area spread', max(r) / min(r) < spread - 0.2, max(r) / min(r))
check('smart project angle defaults to 66', abs(math.degrees(bpy.ops.uv.smart_project.get_rna_type().properties['angle_limit'].default) - 66) < 0.01)
sp = cube('smart'); edit([sp], lambda: bpy.ops.uv.smart_project(island_margin=0.02))
check('smart project: no overlaps', overlaps(sp) == 0)
cp = cube('cubep'); edit([cp], lambda: bpy.ops.uv.cube_project(cube_size=2.0))
check('cube project: faces overlap', overlaps(cp) > 0, overlaps(cp))
check('lightmap_pack runs headless', edit([cube('lm')], lambda: bpy.ops.uv.lightmap_pack()) == {'FINISHED'})
check('seams_from_islands runs headless', edit([sp], lambda: bpy.ops.uv.seams_from_islands()) == {'FINISHED'} and any(e.use_seam for e in sp.data.edges))
# scale
def front_wh(o):
    bm = bmesh.new(); bm.from_mesh(o.data); L = bm.loops.layers.uv.active
    f = next(f for f in bm.faces if abs(f.normal.y) > 0.9); us = [l[L].uv for l in f.loops]; bm.free()
    return (max(u.x for u in us) - min(u.x for u in us)) / (max(u.y for u in us) - min(u.y for u in us))
s1 = cube('sc1', 1, (9, 0, 0)); s1.scale = (4, 1, 1); vl.update(); edit([s1], lambda: bpy.ops.uv.smart_project(island_margin=0.0))
check('unapplied scale: smart project gives a 4:1 face a square island', abs(front_wh(s1) - 1) < 1e-3, front_wh(s1))
s2 = cube('sc2', 1, (9, 3, 0)); s2.scale = (4, 1, 1); vl.update()
seams(s2, lambda bm: [e for e in bm.edges if all(v.co.z < 0 for v in e.verts)] + [e for e in bm.edges if abs(e.verts[0].co.z - e.verts[1].co.z) > 0.5][:3])
edit([s2], lambda: bpy.ops.uv.unwrap(method='ANGLE_BASED', margin=0.0))
check('unapplied scale: unwrap ignores it too', abs(front_wh(s2) - 1) < 1e-3, front_wh(s2))
# texel density
dens = lambda o: sum(ratios(o.data)) / len(o.data.polygons)
a1 = cube('t1', 1, (3, 0, 0)); a2 = cube('t2', 2, (6, 0, 0)); edit([a1, a2], lambda: bpy.ops.uv.smart_project(island_margin=0.02))
check('unwrapped together: same density', abs(dens(a1) / dens(a2) - 1) < 0.01, (dens(a1), dens(a2)))
b1 = cube('u1', 1, (3, 3, 0)); b2 = cube('u2', 2, (6, 3, 0))
for x in (b1, b2): edit([x], lambda: bpy.ops.uv.smart_project(island_margin=0.0))
check('unwrapped apart: the small one gets 4x', abs(dens(b1) / dens(b2) - 4) < 0.05, dens(b1) / dens(b2))
edit([b1, b2], lambda: (bpy.ops.uv.select_all(action='SELECT'), bpy.ops.uv.average_islands_scale(), bpy.ops.uv.pack_islands(margin=0.01)))
check('average_islands_scale evens it out', abs(dens(b1) / dens(b2) - 1) < 0.01, dens(b1) / dens(b2))
# margins
def gap(me):
    bm = bmesh.new(); bm.from_mesh(me); L = bm.loops.layers.uv.active; boxes = []
    for f in bm.faces:
        us = [l[L].uv for l in f.loops]; boxes.append((min(u.x for u in us), min(u.y for u in us), max(u.x for u in us), max(u.y for u in us)))
    bm.free(); g = 9.0
    for i in range(len(boxes)):
        for j in range(i + 1, len(boxes)):
            p, q = boxes[i], boxes[j]; g = min(g, max(q[0] - p[2], p[0] - q[2], q[1] - p[3], p[1] - q[3], 0))
    return g
check('pack margin method defaults to SCALED', bpy.ops.uv.pack_islands.get_rna_type().properties['margin_method'].default == 'SCALED')
gaps = {}
for meth in ('SCALED', 'FRACTION'):
    c = cube('pk' + meth); seams(c, lambda bm: bm.edges[:])
    edit([c], lambda: (bpy.ops.uv.unwrap(method='ANGLE_BASED', margin=0.0), bpy.ops.uv.select_all(action='SELECT'), bpy.ops.uv.pack_islands(margin=0.02, margin_method=meth, rotate=False)))
    gaps[meth] = gap(c.data)
check('FRACTION margin 0.02: islands 0.04 apart', abs(gaps['FRACTION'] - 0.04) < 0.002, gaps)
check('SCALED margin 0.02: a smaller gap', gaps['SCALED'] < 0.02, gaps)
# several maps
m = cube('multi', uv=False); me = m.data
f1 = me.uv_layers.new(name='First'); f2 = me.uv_layers.new(name='Second')
check('first map is active and active_render', f1.active and f1.active_render)
me.uv_layers.active = f2
check('making another active does not change active_render', f1.active_render and not f2.active_render)
for d in f1.data: d.uv = (0.1, 0.1)
for d in f2.data: d.uv = (0.3, 0.3)
f2.active_render = True
def texcoords(path):
    raw = open(path, 'rb').read(); n = struct.unpack('<I', raw[12:16])[0]; g = json.loads(raw[20:20 + n]); start = 20 + n + 8
    at = g['meshes'][0]['primitives'][0]['attributes']; out = {}
    for k in ('TEXCOORD_0', 'TEXCOORD_1'):
        acc = g['accessors'][at[k]]; bv = g['bufferViews'][acc['bufferView']]; off = start + bv.get('byteOffset', 0) + acc.get('byteOffset', 0)
        out[k] = tuple(round(x, 3) for x in struct.unpack('<ff', raw[off:off + 8]))
    return out
for x in sc.objects: x.select_set(x == m)
path = os.path.join(tempfile.mkdtemp(), 'uv.glb'); bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', use_selection=True)
tc = texcoords(path)
check('glb: the FIRST map is TEXCOORD_0, even with another active for render', tc['TEXCOORD_0'] == (0.1, 0.9) and tc['TEXCOORD_1'] == (0.3, 0.7), tc)
extra = [me.uv_layers.new(name='x%d' % i) for i in range(7)]
check('at most 8 UV maps; the ninth returns None', len(me.uv_layers) == 8 and extra[-1] is None, len(me.uv_layers))
# mirror overlaps
h = cube('half', uv=False); bm = bmesh.new(); bm.from_mesh(h.data)
bmesh.ops.translate(bm, verts=bm.verts, vec=(1, 0, 0)); bmesh.ops.delete(bm, geom=[f for f in bm.faces if f.normal.x < -0.5], context='FACES'); bm.to_mesh(h.data); bm.free()
h.data.uv_layers.new(name='UVMap'); edit([h], lambda: bpy.ops.uv.smart_project(island_margin=0.02))
h.modifiers.new('M', 'MIRROR'); vl.update()
e = h.evaluated_get(bpy.context.evaluated_depsgraph_get()); em = e.to_mesh(); uvs = [tuple(round(c, 4) for c in d.uv) for d in em.uv_layers[0].data]; e.to_mesh_clear()
check('mirror modifier: the halves share UVs', len(uvs) == 40 and len(set(uvs)) == 20, (len(uvs), len(set(uvs))))
`,
};
