import type { KnowledgePack } from './types.js';

export const MATERIALS_BAKING: KnowledgePack = {
  id: 'materials-baking',
  title: 'Materials and baking',
  about: 'Principled BSDF inputs in 5.x, what survives a .glb or .fbx, colour spaces, normal maps, baking with Cycles, selected to active, and when to reach past ava_bake',
  text: `
## The Principled BSDF in 5.x
A new material already has nodes: a Principled BSDF into a Material Output (tried; \`mat.use_nodes\` still works but Blender warns it goes in 6.0, so leave it out). Find the shader with \`mat.node_tree.nodes['Principled BSDF']\`.
- Input names in 5.3 (tried, they exist): \`Base Color\`, \`Metallic\`, \`Roughness\`, \`IOR\`, \`Alpha\`, \`Normal\`, \`Subsurface Weight\`, \`Specular IOR Level\`, \`Specular Tint\`, \`Transmission Weight\`, \`Coat Weight\`, \`Coat Roughness\`, \`Sheen Weight\`, \`Emission Color\`, \`Emission Strength\`.
- Old names are gone (tried, \`bsdf.inputs.get(...)\` is None): \`Specular\`, \`Emission\`, \`Subsurface\`, \`Transmission\`, \`Clearcoat\`. A script from an old tutorial fails on them.
- Defaults (tried): Roughness 0.5, Metallic 0, IOR 1.5, Emission Strength 0. A glow needs BOTH an Emission Color and a strength above 0.
- Metallic is 0 or 1 for real things (bare metal or not); in between is for a blend such as dusty metal. Roughness does the rest.

## What survives an export, and what does not
A game engine and a .glb do not run Blender's nodes. The glTF exporter "will construct a glTF material based on the nodes it recognizes" (the manual's glTF page): a Principled BSDF with plain values or Image Texture nodes plugged into it, a Normal Map node, an emission. Everything else is lost.
- Tried: a Noise Texture through a Colour Ramp into Base Color exported with NO colour at all (no texture, no colour: the engine shows it white). The same cube with an Image Texture in Base Color exported the picture.
- Tried: a Normal Map node's Strength 0.7 came out as the normal texture's scale 0.7; Roughness 0.25 came out as 0.25.
- Tried: a material with Backface Culling off exports as double sided; turn it on (\`mat.use_backface_culling = True\`) and the .glb asks engines to draw one side only.
- FBX is older: the manual says it has "fixed pipeline-like support of materials" and the exporter converts to it, so expect base colour, a few values and image paths at most.
- So a live look (noise, ramps, maths, mixes, bevel and AO nodes) must be **baked** into images before export. The build report warns when a material is still live. glTF's core channels are base colour, metallic, roughness, baked AO, a tangent-space normal map and emission (the manual).

## Colour spaces: set them BEFORE you fill the image
An image says how its numbers are meant.
- **sRGB** for colour a person looks at: base colour, emission colour. A new 8-bit image is sRGB (tried).
- **Non-Color** for numbers: roughness, metallic, normal maps, AO, masks. \`img.colorspace_settings.name = 'Non-Color'\`.
- Tried: an sRGB image holding 0.5 is read by the shader as 0.216; the same 0.5 in a Non-Color image is read as 0.5. A roughness map left in sRGB makes the surface far shinier than you meant.
- A new 32-bit float image is 'Linear Rec.709' (tried).
- **The trap:** changing the colour space of an image that was made in Blender and not saved wipes its pixels back to the plain colour it was made with (tried: 0.5 became 0.0, and a finished bake turned black). Set the colour space first, then bake or paint; or save it (or \`img.pack()\`) first, which kept the pixels (tried).
- The manual's glTF page asks for Non-Color on metallic/roughness and normal images.

## Normal maps
A normal map image goes Image Texture (Non-Color) → **Normal Map node** → the BSDF's Normal input. A new Normal Map node is in Tangent space (tried), the only kind glTF takes (the manual). A flat surface baked as a normal map is (0.5, 0.5, 1.0), the pale blue (tried). Never plug a normal map straight into Normal, and never put it through a Bump node.

## Baking with Cycles: what it needs
Baking renders a material into an image laid out by the UVs.
- **Cycles only.** The default engine is EEVEE, and baking under it fails: "Current render engine does not support baking" (tried). \`scene.render.engine = 'CYCLES'\` first.
- **UVs.** With none: "No active UV layer found" (tried). The bake lands on the active UV map.
- **An Image Texture node, made the active node, in every material of the object**, with the image to bake into: \`nt.nodes.active = tex_node\`. It need not be connected. Without one the bake is **cancelled quietly**: tried, no error raised, \`{'CANCELLED'}\` returned and only an Info line. Check what \`bpy.ops.object.bake\` returns.
- **The object selected** (and active): "No valid selected objects" otherwise (tried).
- Small and few samples is fine for flat channels: a 32×32 bake took a fraction of a second here. Settings live in \`scene.render.bake\` (margin, cage, selected to active) and the type in the operator: \`bpy.ops.object.bake(type='EMIT')\`.

## Which bake type gives what (tried)
- **EMIT** bakes exactly what reaches an Emission shader: a base colour of (0.8, 0.1, 0.1) came back (0.800, 0.100, 0.100). Route any channel into an Emission shader and bake EMIT for exact numbers. ava_bake does exactly this.
- **DIFFUSE** with only the Color pass (\`use_pass_direct = use_pass_indirect = False\`) gave (0.77, 0.096, 0.096): close, not exact. With direct and indirect on, and no lights, it was black. On a **metal it was black** even with only the Color pass: never bake a metal's colour as DIFFUSE.
- **COMBINED** with no lights and no world: black. It bakes lighting into the picture, which a game model should not have.
- **ROUGHNESS** bakes roughness; **NORMAL** a normal map (tangent space by default); **AO** ambient occlusion.

## Margin: colour past the edge of each island
Engines blur textures at a distance (mip-maps), pulling in pixels just outside each UV island. The bake margin paints colour outward past the edges: tried on a smart-projected cube at 64×64, margin 0 covered 69% of the image and margin 8 covered 81%. The default is 16 px with type 'ADJACENT_FACES' (tried). Islands placed closer than twice the margin bleed into each other; ava_bake bakes with no margin and pads afterwards into empty space only, for that reason.

## Detail from a detailed copy: selected to active
Bake a high-detail version onto a light one: select both, the light one active, \`bpy.ops.object.bake(type=..., use_selected_to_active=True, cage_extrusion=..., max_ray_distance=...)\`. Rays start on the light surface, pushed out by the extrusion, and look inward.
- Tried with two planes 0.05 m apart: detail **outside** the light surface was **missed entirely** with extrusion 0, and found with extrusion 0.1. Detail inside was found either way.
- \`max_ray_distance\` too short misses everything (tried: 0.01 for a 0.05 gap found nothing; 0 means no limit). Set extrusion a little more than the largest gap between the two surfaces, and the ray distance about twice that.
- Too much reach picks up neighbouring parts: a handle's detail lands on the lid.

## ava_bake, ava_bake_from, ava_unwrap: what they do already
- **ava_unwrap()** applies modifiers that add faces (bevel, solidify, boolean and the like), smart-projects every mesh and packs ALL their islands into one square, keeping any old layout as 'LiveUV' so a live shader still reads it.
- **ava_bake()** switches to Cycles, bakes base colour, roughness, metallic through emission (exact; metal stays right), a tangent normal map, and emission, alpha and AO when the look has them; sets colour spaces; pads; saves PNGs in textures/; puts one clean Principled material on the parts and keeps the live ones for a re-bake. It tells you what no image can carry (glass, subsurface, coat, sheen).
- **ava_bake_from(detailed, light)** is selected to active with a reach of 3% of the part's size, and hides the detailed copy.
- **Reach past them** for: one texture set per part instead of one for the whole model; a different size per map; a map they do not make (curvature, a height map, a lit COMBINED bake for a still render); baking with a cage object; or a material that does not end in a Principled BSDF (they refuse it).

## How to check
- Is the look live? \`[n.bl_idname for n in mat.node_tree.nodes]\`: any Noise, Voronoi, Colour Ramp, Math or Mix must be baked before export.
- What is plugged into the shader: \`b = mat.node_tree.nodes['Principled BSDF']; [(s.name, s.links[0].from_node.bl_idname) for s in b.inputs if s.links]\`
- Colour spaces: \`[(i.name, i.colorspace_settings.name) for i in bpy.data.images]\`: only colour images in sRGB.
- A bake worked: \`r = bpy.ops.object.bake(type='EMIT'); assert r == {'FINISHED'}\`, then look at the image's pixels (\`img.pixels[:]\` is slow; use \`img.pixels.foreach_get\` into a numpy array).
- After ava_finish: the report's warnings name every material that is still live.

## The manual
https://docs.blender.org/manual/en/5.3/render/shader_nodes/shader/principled.html
https://docs.blender.org/manual/en/5.3/addons/scene_gltf2.html
https://docs.blender.org/manual/en/5.3/render/cycles/baking.html
https://docs.blender.org/manual/en/5.3/render/shader_nodes/displacement/normal_map.html
https://docs.blender.org/manual/en/5.3/render/color_management/color_spaces.html
https://docs.blender.org/manual/en/5.3/files/import_export/fbx_legacy.html
`,
  checks: String.raw`
import bmesh, os, tempfile, struct
import numpy as np
fresh()
sc = bpy.context.scene; vl = bpy.context.view_layer
mat = bpy.data.materials.new('M')
names = [n.bl_idname for n in mat.node_tree.nodes]
check('new material has Principled and Output', 'ShaderNodeBsdfPrincipled' in names and 'ShaderNodeOutputMaterial' in names, names)
b = mat.node_tree.nodes['Principled BSDF']
want = ['Base Color', 'Metallic', 'Roughness', 'IOR', 'Alpha', 'Normal', 'Subsurface Weight', 'Specular IOR Level', 'Specular Tint',
        'Transmission Weight', 'Coat Weight', 'Coat Roughness', 'Sheen Weight', 'Emission Color', 'Emission Strength']
check('5.x input names exist', all(b.inputs.get(n) is not None for n in want), [n for n in want if b.inputs.get(n) is None])
check('old input names are gone', all(b.inputs.get(n) is None for n in ('Specular', 'Emission', 'Subsurface', 'Transmission', 'Clearcoat')))
check('defaults: roughness 0.5, metallic 0, IOR 1.5, emission strength 0',
      abs(b.inputs['Roughness'].default_value - 0.5) < 1e-6 and b.inputs['Metallic'].default_value == 0 and abs(b.inputs['IOR'].default_value - 1.5) < 1e-6 and b.inputs['Emission Strength'].default_value == 0)
nm = mat.node_tree.nodes.new('ShaderNodeNormalMap')
check('normal map node defaults to tangent space', nm.space == 'TANGENT')
img = bpy.data.images.new('t', 4, 4)
check('new 8-bit image is sRGB', img.colorspace_settings.name == 'sRGB')
check('new float image is Linear Rec.709', bpy.data.images.new('f', 4, 4, float_buffer=True).colorspace_settings.name == 'Linear Rec.709')
img.pixels[:] = [0.5, 0.5, 0.5, 1] * 16
img.colorspace_settings.name = 'Non-Color'
check('changing colour space of an unsaved image wipes it', img.pixels[0] == 0.0, img.pixels[0])
kept = bpy.data.images.new('k', 4, 4); kept.pixels[:] = [0.5, 0.5, 0.5, 1] * 16; kept.pack(); kept.colorspace_settings.name = 'Non-Color'
check('a packed image keeps its pixels', abs(kept.pixels[0] - 0.502) < 0.01, kept.pixels[0])
# a plane with UVs, for baking
def plane(name, z=0.0):
    me = bpy.data.meshes.new(name); me.from_pydata([(-1, -1, z), (1, -1, z), (1, 1, z), (-1, 1, z)], [], [(0, 1, 2, 3)])
    u = me.uv_layers.new(name='UVMap')
    for i, l in enumerate(me.loops):
        u.data[i].uv = [(0.1, 0.1), (0.9, 0.1), (0.9, 0.9), (0.1, 0.9)][l.vertex_index]
    o = bpy.data.objects.new(name, me); sc.collection.objects.link(o); return o
def sel(obs, active):
    for x in sc.objects: x.select_set(x in obs)
    vl.objects.active = active
def target(m, name, data=False):
    t = bpy.data.images.new(name, 32, 32, alpha=True, float_buffer=True); t.generated_color = (0, 0, 0, 0)
    if data: t.colorspace_settings.name = 'Non-Color'
    n = m.node_tree.nodes.new('ShaderNodeTexImage'); n.image = t; m.node_tree.nodes.active = n; return t, n
def read(t):
    a = np.empty(len(t.pixels), dtype=np.float32); t.pixels.foreach_get(a); a = a.reshape(-1, 4); c = a[:, 3] > 0.5
    return (a[c, :3].mean(axis=0) if c.any() else np.zeros(3)), float(c.mean())
p = plane('p'); m = bpy.data.materials.new('P'); p.data.materials.append(m); bp = m.node_tree.nodes['Principled BSDF']
bp.inputs['Base Color'].default_value = (0.8, 0.1, 0.1, 1)
sel([p], p)
check('bake settings defaults', sc.render.bake.margin == 16 and sc.render.bake.margin_type == 'ADJACENT_FACES' and sc.render.bake.target == 'IMAGE_TEXTURES')
check('default engine is EEVEE', sc.render.engine == 'BLENDER_EEVEE', sc.render.engine)
t, n = target(m, 'e')
try:
    bpy.ops.object.bake(type='EMIT'); msg = ''
except RuntimeError as e:
    msg = str(e)
check('baking under EEVEE fails', 'does not support baking' in msg, msg)
sc.render.engine = 'CYCLES'; sc.cycles.samples = 1; sc.cycles.device = 'CPU'; sc.render.bake.margin = 0
p.data.uv_layers.remove(p.data.uv_layers[0])
try:
    bpy.ops.object.bake(type='EMIT'); msg = ''
except RuntimeError as e:
    msg = str(e)
check('baking with no UVs fails', 'No active UV layer' in msg, msg)
bpy.data.objects.remove(p); p = plane('p'); p.data.materials.append(m); sel([p], p)
m.node_tree.nodes.remove(n)
check('no image node: bake is cancelled, not raised', bpy.ops.object.bake(type='EMIT') == {'CANCELLED'})
p.select_set(False)
try:
    bpy.ops.object.bake(type='EMIT'); msg = ''
except RuntimeError as e:
    msg = str(e)
check('nothing selected fails', 'No valid selected objects' in msg, msg)
sel([p], p)
# what each type gives
rb = sc.render.bake
rb.use_pass_direct = False; rb.use_pass_indirect = False; rb.use_pass_color = True
t, n = target(m, 'dc'); bpy.ops.object.bake(type='DIFFUSE'); col, cov = read(t); m.node_tree.nodes.remove(n)
check('DIFFUSE colour pass is close, not exact', abs(col[0] - 0.8) < 0.06 and abs(col[0] - 0.8) > 0.005, col)
rb.use_pass_direct = True; rb.use_pass_indirect = True
t, n = target(m, 'dl'); bpy.ops.object.bake(type='DIFFUSE'); col, _ = read(t); m.node_tree.nodes.remove(n)
check('DIFFUSE lit with no lights is black', col.max() < 1e-4, col)
t, n = target(m, 'cb'); bpy.ops.object.bake(type='COMBINED'); col, _ = read(t); m.node_tree.nodes.remove(n)
check('COMBINED with no lights is black', col.max() < 1e-4, col)
rb.use_pass_direct = False; rb.use_pass_indirect = False
bp.inputs['Metallic'].default_value = 1.0
t, n = target(m, 'mt'); bpy.ops.object.bake(type='DIFFUSE'); col, _ = read(t); m.node_tree.nodes.remove(n)
check('metal baked as DIFFUSE colour is black', col.max() < 1e-4, col)
bp.inputs['Metallic'].default_value = 0.0
out = m.node_tree.nodes['Material Output']; em = m.node_tree.nodes.new('ShaderNodeEmission'); em.inputs['Color'].default_value = (0.8, 0.1, 0.1, 1)
m.node_tree.links.new(em.outputs[0], out.inputs['Surface'])
t, n = target(m, 'em'); bpy.ops.object.bake(type='EMIT'); col, cov0 = read(t); m.node_tree.nodes.remove(n)
check('EMIT bakes the exact colour', np.abs(col - np.array([0.8, 0.1, 0.1])).max() < 1e-3, col)
rb.margin = 8; t, n = target(m, 'em8'); bpy.ops.object.bake(type='EMIT'); _, cov8 = read(t); m.node_tree.nodes.remove(n); rb.margin = 0
check('margin paints past the island edge', cov8 > cov0 + 0.05, (cov0, cov8))
# reading an image through sRGB vs Non-Color
src = bpy.data.images.new('src', 4, 4); src.pixels[:] = [0.5, 0.5, 0.5, 1] * 16
src2 = bpy.data.images.new('src2', 4, 4); src2.colorspace_settings.name = 'Non-Color'; src2.pixels[:] = [0.5, 0.5, 0.5, 1] * 16
st = m.node_tree.nodes.new('ShaderNodeTexImage'); m.node_tree.links.new(st.outputs['Color'], em.inputs['Color'])
reads = []
for s in (src, src2):
    st.image = s; t, n = target(m, 'rd'); bpy.ops.object.bake(type='EMIT'); reads.append(float(read(t)[0][0])); m.node_tree.nodes.remove(n)
check('0.5 in sRGB reads 0.216, in Non-Color 0.5', abs(reads[0] - 0.216) < 0.01 and abs(reads[1] - 0.5) < 0.01, reads)
t, n = target(m, 'wipe'); bpy.ops.object.bake(type='EMIT'); before = float(read(t)[0][0]); t.colorspace_settings.name = 'Non-Color'; after = float(read(t)[0][0]); m.node_tree.nodes.remove(n)
check('changing colour space after a bake wipes it', before > 0.4 and after == 0.0, (before, after))
m.node_tree.links.new(bp.outputs[0], out.inputs['Surface'])
bp.inputs['Roughness'].default_value = 0.3
t, n = target(m, 'rg', True); bpy.ops.object.bake(type='ROUGHNESS'); col, _ = read(t); m.node_tree.nodes.remove(n)
check('ROUGHNESS bakes the roughness', abs(col[0] - 0.3) < 0.02, col)
t, n = target(m, 'nr', True); bpy.ops.object.bake(type='NORMAL'); col, _ = read(t); m.node_tree.nodes.remove(n)
check('flat surface bakes to (0.5, 0.5, 1)', np.abs(col - np.array([0.5, 0.5, 1.0])).max() < 1e-3, col)
# selected to active
def s2a(high, ext, dist):
    t, n = target(m, 's2a'); sel([p, high], p)
    bpy.ops.object.bake(type='EMIT', use_selected_to_active=True, cage_extrusion=ext, max_ray_distance=dist)
    a = np.empty(len(t.pixels), dtype=np.float32); t.pixels.foreach_get(a); m.node_tree.nodes.remove(n)
    return float((a.reshape(-1, 4)[:, 2] > 0.5).mean())
found = {}
for z in (0.05, -0.05):
    h = plane('h', z); mh = bpy.data.materials.new('H'); h.data.materials.append(mh); bh = mh.node_tree.nodes['Principled BSDF']
    bh.inputs['Emission Color'].default_value = (0, 0, 1, 1); bh.inputs['Emission Strength'].default_value = 1
    for ext, dist in ((0, 0), (0.1, 0), (0.1, 0.01), (0.1, 0.2)):
        found[(z, ext, dist)] = s2a(h, ext, dist)
    bpy.data.objects.remove(h)
check('detail outside: missed with extrusion 0', found[(0.05, 0, 0)] == 0.0, found)
check('detail outside: found with extrusion 0.1', found[(0.05, 0.1, 0)] > 0.2 and found[(0.05, 0.1, 0.2)] > 0.2, found)
check('detail inside: found with extrusion 0 or 0.1', found[(-0.05, 0, 0)] > 0.2 and found[(-0.05, 0.1, 0)] > 0.2, found)
check('ray distance too short finds nothing', found[(0.05, 0.1, 0.01)] == 0.0 and found[(-0.05, 0.1, 0.01)] == 0.0, found)
# glTF: what survives
fresh(); sc = bpy.context.scene
def cube(name, x):
    me = bpy.data.meshes.new(name); bm = bmesh.new(); bmesh.ops.create_cube(bm, size=1); bm.to_mesh(me); bm.free(); me.uv_layers.new(name='UVMap')
    o = bpy.data.objects.new(name, me); sc.collection.objects.link(o); o.location.x = x; return o
a = cube('proc', 0); mp = bpy.data.materials.new('Proc'); a.data.materials.append(mp); nt = mp.node_tree
nz = nt.nodes.new('ShaderNodeTexNoise'); cr = nt.nodes.new('ShaderNodeValToRGB')
nt.links.new(nz.outputs['Fac'], cr.inputs['Fac']); nt.links.new(cr.outputs['Color'], nt.nodes['Principled BSDF'].inputs['Base Color'])
c = cube('img', 2); mi = bpy.data.materials.new('Img'); c.data.materials.append(mi); nt = mi.node_tree; bi = nt.nodes['Principled BSDF']
pic = bpy.data.images.new('pic', 8, 8); tn = nt.nodes.new('ShaderNodeTexImage'); tn.image = pic; nt.links.new(tn.outputs['Color'], bi.inputs['Base Color'])
nrm = bpy.data.images.new('nrm', 8, 8); nrm.colorspace_settings.name = 'Non-Color'; tn2 = nt.nodes.new('ShaderNodeTexImage'); tn2.image = nrm
nmap = nt.nodes.new('ShaderNodeNormalMap'); nmap.inputs['Strength'].default_value = 0.7
nt.links.new(tn2.outputs['Color'], nmap.inputs['Color']); nt.links.new(nmap.outputs['Normal'], bi.inputs['Normal'])
bi.inputs['Roughness'].default_value = 0.25; mi.use_backface_culling = True
path = os.path.join(tempfile.mkdtemp(), 't.glb')
bpy.ops.export_scene.gltf(filepath=path, export_format='GLB')
raw = open(path, 'rb').read(); g = json.loads(raw[20:20 + struct.unpack('<I', raw[12:16])[0]])
mats = {x['name']: x for x in g['materials']}
pr = mats['Proc'].get('pbrMetallicRoughness', {})
check('procedural colour does not export', 'baseColorTexture' not in pr and 'baseColorFactor' not in pr, mats['Proc'])
check('image texture in Base Color exports', 'baseColorTexture' in mats['Img']['pbrMetallicRoughness'])
check('normal map exports, strength as scale', abs(mats['Img'].get('normalTexture', {}).get('scale', 0) - 0.7) < 1e-4, mats['Img'])
check('roughness value exports', abs(mats['Img']['pbrMetallicRoughness'].get('roughnessFactor', 0) - 0.25) < 1e-4)
check('backface culling off exports double sided', mats['Proc'].get('doubleSided') is True and not mats['Img'].get('doubleSided'), (mats['Proc'].get('doubleSided'), mats['Img'].get('doubleSided')))
`,
};
