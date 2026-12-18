/**
 * The Python that runs inside Blender for design_build_model.
 *
 * Kept as a file-in-a-string so core stays a single bundle (the extension and
 * the IDE sidecar both ship core without loose resource files). Written to
 * the OS temp folder before each run. Proven on Blender 5.2.2 LTS, 3 Nov 2026:
 * a crate built, continued (lid added on top of the saved file), and every
 * guard refusal confirmed — programs, network, native code, writes outside
 * the model folder.
 */
import { KIT_PY } from '../../brand/kit-py.js';
import { BLENDER_FINISH_PY } from './finish-py.js';
import { BLENDER_ART_PY } from './art-py.js';
import { BLENDER_CHECKS_PY } from './checks-py.js';
import { BLENDER_ASK_PY, BLENDER_LOOK_PY } from './look-py.js';

/**
 * The helpers Ava calls from her scripts (ava_unwrap, ava_bake). Shared by
 * Headless (this runner) and MCP (sent ahead of each step to the open
 * Blender), so baking works the same either way — his question, 17 Nov.
 * Needs: bpy, os, ASSET_DIR in scope.
 */
// prettier-ignore
export const BLENDER_HELPERS_PY = String.raw`# ── Helpers Ava calls from her script ────────────────────────────────────────
# Texturing is where she lost twenty minutes on the first real model (3 Nov
# 2026): a beautiful live shader that exports as nothing, a dozen runs on UV
# layout, and Blender reporting only EEVEE when asked which engines exist —
# so she concluded Cycles (which baking needs) was missing. It is not. These
# do the known-good versions of both steps in one line each.

import math as _math

def _meshes(objects):
    if objects is None:
        return [o for o in bpy.context.scene.objects if o.type == 'MESH' and o.visible_get() and not o.hide_render]
    return [bpy.data.objects[o] if isinstance(o, str) else o for o in objects]

def _select_only(obs):
    if bpy.context.object and bpy.context.object.mode != 'OBJECT':
        bpy.ops.object.mode_set(mode='OBJECT')
    for o in bpy.context.scene.objects:
        o.select_set(False)
    for o in obs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = obs[0]

def _keep_live_uvs(obs):
    """Before a new layout goes in, keep the one the live shader was written
    against. A shader can READ its UVs (her barrel told wood from iron by
    position on the layout), so replacing them silently scrambles the look —
    found the first time this ran on a real model, 3 Nov 2026. The old layout
    is copied to 'LiveUV' and every material pointed at it explicitly; the new
    packed layout then takes the FIRST slot, the one game engines read."""
    mats = set()
    for o in obs:
        uvs = o.data.uv_layers
        if not uvs:
            uvs.new(name='UVMap')
            continue
        if 'LiveUV' not in uvs:
            uvs.active = uvs[0]
            uvs.new(name='LiveUV', do_init=True)   # copies the current layout
        uvs.active = uvs[0]
        for sl in o.material_slots:
            if sl.material and sl.material.use_nodes and not sl.material.get('ava_baked'):
                mats.add(sl.material)
    for m in mats:
        nt = m.node_tree
        for n in list(nt.nodes):
            if n.bl_idname == 'ShaderNodeTexCoord' and n.outputs['UV'].links:
                uvn = nt.nodes.new('ShaderNodeUVMap'); uvn.uv_map = 'LiveUV'
                uvn.location = (n.location.x, n.location.y - 180)
                for l in list(n.outputs['UV'].links):
                    nt.links.new(uvn.outputs['UV'], l.to_socket)
            elif n.bl_idname == 'ShaderNodeUVMap' and n.uv_map in ('', 'UVMap'):
                n.uv_map = 'LiveUV'
            elif n.bl_idname == 'ShaderNodeTexImage' and not n.inputs['Vector'].links:
                uvn = nt.nodes.new('ShaderNodeUVMap'); uvn.uv_map = 'LiveUV'
                nt.links.new(uvn.outputs['UV'], n.inputs['Vector'])
    return mats

# Modifiers that add faces of their own. A layout made underneath them leaves
# those faces lying across their neighbours': a crate's glow leaked onto its
# bevelled edges and the inside of its walls (found 17 Dec 2026).
_AVA_ADDS_FACES = ('BEVEL', 'SOLIDIFY', 'BOOLEAN', 'REMESH', 'SKIN', 'SCREW', 'NODES', 'WIREFRAME')

def _ava_settle_shape(obs):
    """Apply each part's modifiers down to the last one that adds faces, so the
    texture is laid out on the surface that is exported."""
    done = []; kept = []
    for o in obs:
        on = [m for m in o.modifiers if m.show_viewport]
        last = max([i for i, m in enumerate(on) if m.type in _AVA_ADDS_FACES], default=-1)
        if last < 0:
            continue
        if o.data.shape_keys or any(m.type == 'ARMATURE' for m in on[:last]):
            kept.append(o.name)
            continue
        if o.data.users > 1:
            o.data = o.data.copy()
        bpy.context.view_layer.objects.active = o
        for n in [m.name for m in on[:last + 1]]:
            bpy.ops.object.modifier_apply(modifier=n)
        done.append(o.name)
    bpy.context.view_layer.objects.active = obs[0]
    if done:
        print(f'AVA_UNWRAP: bevels, thickness and the like are now part of the mesh on {", ".join(done)}, so the texture fits the finished surface. To change one of them, go back to the step before this')
    if kept:
        print(f'AVA_UNWRAP: {", ".join(kept)} has shape keys or bends before its bevels or thickness are added, so those could not be made part of the mesh. Look for texture that lands in the wrong place')

def ava_unwrap(objects=None, margin=0.004, angle=66):
    """Unwrap every mesh (or the ones named) and pack ALL their UV islands into
    one shared 0-1 square with no overlaps — what one texture set for the
    whole asset needs. Safe for a shader that reads its UVs: the old layout is
    kept as 'LiveUV' and the materials keep reading it, so the look does not
    change. Bevels, wall thickness and cut holes are applied first, so finish
    the shape before calling it. Returns the number of objects unwrapped."""
    obs = _meshes(objects)
    if not obs:
        raise ValueError('ava_unwrap: no mesh objects to unwrap')
    _select_only(obs)
    _ava_settle_shape(obs)
    _keep_live_uvs(obs)
    _select_only(obs)
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.smart_project(angle_limit=_math.radians(angle), island_margin=margin)
    bpy.ops.uv.select_all(action='SELECT')
    bpy.ops.uv.pack_islands(margin=margin, rotate=True)
    bpy.ops.object.mode_set(mode='OBJECT')
    print(f'AVA_UNWRAP: {len(obs)} objects packed into one UV square (old layout kept as LiveUV)')
    return len(obs)

def _principled(mat):
    out = next((n for n in mat.node_tree.nodes if n.type == 'OUTPUT_MATERIAL' and n.is_active_output), None) \
        or next((n for n in mat.node_tree.nodes if n.type == 'OUTPUT_MATERIAL'), None)
    if not out or not out.inputs['Surface'].links:
        return None, None
    node = out.inputs['Surface'].links[0].from_node
    return (node if node.type == 'BSDF_PRINCIPLED' else None), out

def _uses(bsdf, name, idle=0.0):
    """Does this material do anything with that input: something plugged in, or a value that isn't the idle one."""
    s = bsdf.inputs.get(name)
    return bool(s) and (bool(s.links) or abs(float(s.default_value) - idle) > 1e-4)

def _glows(bsdf):
    if not _uses(bsdf, 'Emission Strength'):
        return False
    c = bsdf.inputs['Emission Color']
    return bool(c.links) or max(c.default_value[:3]) > 0

# Part of a look that has no picture to go in: say so rather than lose it quietly.
_NO_MAP = (('Transmission Weight', 'see-through glass'), ('Subsurface Weight', 'light passing under the surface (skin, wax)'),
           ('Coat Weight', 'a clear coat'), ('Sheen Weight', 'fabric sheen'))

def _pixels(img):
    import numpy as np
    a = np.empty(len(img.pixels), dtype=np.float32)
    img.pixels.foreach_get(a)
    return a

def _ava_padding(covered, reach):
    """For every pixel, which pixel to copy: itself where something was baked,
    the nearest baked one in the empty space around it. Engines blur textures at
    a distance, so colour must run on past the edge of each island. Blender's own
    padding paints over neighbouring islands when they sit close together: a
    lamp's glow leaked onto its iron posts (found 16 Dec 2026)."""
    import numpy as np
    h, w = covered.shape
    src = np.arange(h * w, dtype=np.int32).reshape(h, w)
    full = covered.copy()
    for _ in range(reach):
        before = full.copy()
        for to, frm in (((slice(1, None), slice(None)), (slice(None, -1), slice(None))),
                        ((slice(None, -1), slice(None)), (slice(1, None), slice(None))),
                        ((slice(None), slice(1, None)), (slice(None), slice(None, -1))),
                        ((slice(None), slice(None, -1)), (slice(None), slice(1, None)))):
            new = before[frm] & ~full[to]
            src[to][new] = src[frm][new]
            full[to] |= new
    return src.ravel()

def ava_bake(objects=None, size=2048, maps=None, samples=16, ao=False, _high=None, _reach=None):
    """Bake the live materials into image textures in ASSET_DIR/textures and
    put a clean, export-ready material on the objects — the step procedural
    shaders need before FBX/glTF, because live nodes do not export.

    Works per channel the proven way: colour, roughness and metal are baked
    through an emission pass (a plain diffuse bake turns metal black); the
    normal pass keeps bumps and carved detail. Glow and see-through parts are
    baked too when a material has them: an Emission map, and the see-through
    part in the alpha of BaseColor. Leave maps out to get every one it needs. The live materials stay in the
    file, so changing the look and calling ava_bake() again re-bakes from them.
    ao=True adds an ambient occlusion map: the soft dark in corners and gaps,
    which .glb carries and engines use.
    Needs non-overlapping UVs across the objects — ava_unwrap() gives that."""
    with _AvaFullGlow():                 # a light that is off at this moment of a clip is not black for good
        files = _ava_bake(objects, size, maps, samples, ao, _high, _reach)
    _ava_glow_link()
    return files

def _ava_bake(objects, size, maps, samples, ao, _high, _reach):
    import os as _os
    obs = _meshes(objects)
    if not obs:
        raise ValueError('ava_bake: no mesh objects to bake')
    for o in obs:
        if not o.data.uv_layers:
            raise ValueError(f'ava_bake: "{o.name}" has no UVs — call ava_unwrap() first')
        o.data.uv_layers.active = o.data.uv_layers[0]   # the bake lands on the first map
        if _high is None and o.get('ava_detail_from'):
            raise ValueError(f'ava_bake: the look of "{o.name}" was baked from {", ".join(o["ava_detail_from"])}. Bake it again with ava_bake_from([...], "{o.name}")')
        # Re-baking: put the live materials back on first.
        src = o.get('ava_live_materials')
        if src and _high is None:
            for i, nm in enumerate(src):
                if nm in bpy.data.materials and i < len(o.material_slots):
                    o.material_slots[i].material = bpy.data.materials[nm]

    # Where the look is read from: the objects themselves, or a detailed version.
    looks = _high or obs
    for o in (_high or []):
        for i, nm in enumerate(o.get('ava_live_materials') or []):
            if nm in bpy.data.materials and i < len(o.material_slots):
                o.material_slots[i].material = bpy.data.materials[nm]
    mats = []
    for o in looks:
        for slot in o.material_slots:
            if slot.material and slot.material not in mats:
                mats.append(slot.material)
    if not mats:
        raise ValueError('ava_bake: the objects have no materials to bake')
    for m in mats:
        m.use_nodes = True
        if _principled(m)[0] is None:
            raise ValueError(f'ava_bake: material "{m.name}" does not end in a Principled BSDF')

    shaders = [(m, _principled(m)[0]) for m in mats]
    if maps is None:
        maps = ['base_color', 'roughness', 'metallic', 'normal']
        if any(_glows(b) for _, b in shaders):
            maps.append('emission')
        if any(_uses(b, 'Alpha', 1.0) for _, b in shaders):
            maps.append('alpha')
    maps = list(maps)
    if ao and 'ao' not in maps:
        maps.append('ao')
    if 'alpha' in maps and 'base_color' not in maps:
        raise ValueError('ava_bake: "alpha" lives in the base colour picture, so bake base_color with it')
    lost = [f'{what} ({m.name})' for m, b in shaders for inp, what in _NO_MAP if _uses(b, inp)]
    lost += [f'displacement ({m.name})' for m, _ in shaders
             if _principled(m)[1].inputs['Displacement'].links]

    sc = bpy.context.scene
    prev_engine = sc.render.engine
    sc.render.engine = 'CYCLES'          # baking is Cycles-only; it IS available
    sc.cycles.device = 'CPU'
    sc.cycles.samples = samples
    sc.render.bake.margin = 0            # padded afterwards, into empty space only
    _select_only(obs)
    canvas = None
    if _high:
        # The pictures land on the light version, through a material of its own.
        canvas = bpy.data.materials.new('AvaCanvas'); canvas.use_nodes = True
        for o in obs:
            o.data.materials.clear(); o.data.materials.append(canvas)
            for p in o.data.polygons:
                p.material_index = 0

    def _bake(**kw):
        if not _high:
            bpy.ops.object.bake(**kw)
            return
        for o in obs:                    # one light part at a time: the active one is what is baked to
            for s in sc.objects:
                s.select_set(s in _high or s == o)
            bpy.context.view_layer.objects.active = o
            r = _reach or max(max(o.dimensions) * 0.03, 1e-4)
            bpy.ops.object.bake(use_selected_to_active=True, cage_extrusion=r, max_ray_distance=r * 2.5, use_clear=False, **kw)

    asset = _os.path.basename(ASSET_DIR.rstrip('\\/'))
    tex_dir = _os.path.join(ASSET_DIR, 'textures')
    _os.makedirs(tex_dir, exist_ok=True)
    SPEC = {
        'base_color': ('Base Color', 'BaseColor', False),
        'roughness':  ('Roughness', 'Roughness', True),
        'metallic':   ('Metallic', 'Metallic', True),
        'normal':     (None, 'Normal', True),
        'emission':   ('Emission Color', 'Emission', True),
        'alpha':      ('Alpha', 'Alpha', True),
        'ao':         (None, 'AO', True),
    }
    images = {}
    glow = 1.0
    cutout = False
    pad = covered = None
    import numpy as np
    for key in maps:
        if key not in SPEC:
            raise ValueError(f'ava_bake: unknown map "{key}" — use base_color, roughness, metallic, normal, emission, alpha, ao')
        socket_name, label, data = SPEC[key]
        # Baked in full range with a see-through background: a glow can be brighter
        # than a picture can hold, and the background shows which pixels are empty.
        img = bpy.data.images.new(f'{asset}_{label}_raw', size, size, alpha=True, float_buffer=True)
        img.generated_color = (0, 0, 0, 0)
        if data:
            img.colorspace_settings.name = 'Non-Color'
        temp = []   # (material, nodes added, links to restore)
        if canvas:
            tn = canvas.node_tree.nodes.new('ShaderNodeTexImage'); tn.image = img
            canvas.node_tree.nodes.active = tn
            temp.append((canvas, [tn], None, None))
        for m in mats:
            nt = m.node_tree
            bsdf, out = _principled(m)
            added = []; restore = None
            if not canvas:
                tn = nt.nodes.new('ShaderNodeTexImage'); tn.image = img
                nt.nodes.active = tn
                added.append(tn)
            if socket_name:
                # Route this channel into an emission shader and bake EMIT:
                # exact values, metal included.
                sock = bsdf.inputs[socket_name]
                em = nt.nodes.new('ShaderNodeEmission'); added.append(em)
                if sock.links:
                    nt.links.new(sock.links[0].from_socket, em.inputs['Color'])
                else:
                    v = sock.default_value
                    em.inputs['Color'].default_value = tuple(v) if hasattr(v, '__len__') else (v, v, v, 1.0)
                if key == 'emission':
                    st = bsdf.inputs['Emission Strength']
                    if st.links:
                        nt.links.new(st.links[0].from_socket, em.inputs['Strength'])
                    else:
                        em.inputs['Strength'].default_value = st.default_value
                restore = out.inputs['Surface'].links[0].from_socket
                nt.links.new(em.outputs['Emission'], out.inputs['Surface'])
            temp.append((m, added, restore, out))
        if socket_name:
            _bake(type='EMIT')
        elif key == 'ao':
            sc.cycles.samples = max(samples, 64)
            _bake(type='AO')
            sc.cycles.samples = samples
        else:
            _bake(type='NORMAL', normal_space='TANGENT')
        for m, added, restore, out in temp:
            if restore is not None:
                m.node_tree.links.new(restore, out.inputs['Surface'])
            for n in added:
                m.node_tree.nodes.remove(n)
        px = _pixels(img).reshape(-1, 4)
        bpy.data.images.remove(img)
        if pad is None:
            covered = px[:, 3] > 0.5
            if _high and not covered.any():
                raise ValueError('ava_bake_from: nothing of the detailed version was found near the light one. Put them in the same place, or raise reach')
            if not covered.any():        # never pad from nothing
                covered[:] = True
            pad = _ava_padding(covered.reshape(size, size), max(8, size // 128))
        if key == 'alpha':
            # Into the colour picture, where .glb, .fbx and the engines look for it.
            a = px[:, 0]
            # Only fully there or fully gone (leaves, a grille): a clean cut-out,
            # which engines draw far better than a blend.
            own = a[covered]
            cutout = float(((own > 0.02) & (own < 0.98)).mean()) < 0.02
            base = images['base_color']
            col = _pixels(base)
            col[3::4] = a[pad]
            base.pixels.foreach_set(col)
            base.update()
            base.save()
            continue
        rgb = px[:, :3]
        if key == 'emission':
            glow = max(1.0, float(rgb[covered].max()))
            rgb = rgb / glow
        rgb = np.clip(rgb, 0.0, 1.0)
        if key in ('base_color', 'emission'):    # colours are stored the way screens show them
            rgb = np.where(rgb <= 0.0031308, rgb * 12.92, 1.055 * np.power(np.maximum(rgb, 1e-8), 1 / 2.4) - 0.055)
        out8 = np.ones((size * size, 4), dtype=np.float32)
        out8[:, :3] = rgb[pad]
        img = bpy.data.images.new(f'{asset}_{label}', size, size, alpha=key == 'base_color' and 'alpha' in maps)
        if data and key != 'emission':
            img.colorspace_settings.name = 'Non-Color'
        img.pixels.foreach_set(out8.ravel())
        img.update()
        img.filepath_raw = _os.path.join(tex_dir, f'{asset}_{label}.png')
        img.file_format = 'PNG'
        img.save()
        images[key] = img

    # The export-ready material: the baked images, nothing live.
    baked = bpy.data.materials.get(f'M_{asset}_Baked') or bpy.data.materials.new(f'M_{asset}_Baked')
    baked.use_nodes = True
    nt = baked.node_tree; nt.nodes.clear()
    for d in list(nt.animation_data.drivers) if nt.animation_data else []:
        nt.animation_data.drivers.remove(d)   # it belonged to the nodes just cleared
    bsdf = nt.nodes.new('ShaderNodeBsdfPrincipled'); bsdf.location = (300, 0)
    out = nt.nodes.new('ShaderNodeOutputMaterial'); out.location = (600, 0)
    nt.links.new(bsdf.outputs['BSDF'], out.inputs['Surface'])
    # A map from an earlier bake that this look no longer has.
    for key in ('emission', 'ao'):
        old = _os.path.join(tex_dir, f'{asset}_{SPEC[key][1]}.png')
        if key not in images and _os.path.exists(old):
            _os.remove(old)
    y = 300
    for key, img in images.items():
        tn = nt.nodes.new('ShaderNodeTexImage'); tn.image = img; tn.location = (-300, y); y -= 280
        if key == 'normal':
            nm = nt.nodes.new('ShaderNodeNormalMap'); nm.location = (0, -500)
            nt.links.new(tn.outputs['Color'], nm.inputs['Color'])
            nt.links.new(nm.outputs['Normal'], bsdf.inputs['Normal'])
        elif key == 'ao':
            # A .glb takes it from this group, by name. The Blender look is unchanged.
            g = bpy.data.node_groups.get('glTF Material Output')
            if g is None:
                g = bpy.data.node_groups.new('glTF Material Output', 'ShaderNodeTree')
                g.interface.new_socket('Occlusion', in_out='INPUT', socket_type='NodeSocketFloat')
            gn = nt.nodes.new('ShaderNodeGroup'); gn.node_tree = g; gn.location = (300, -700)
            nt.links.new(tn.outputs['Color'], gn.inputs['Occlusion'])
        else:
            nt.links.new(tn.outputs['Color'], bsdf.inputs[SPEC[key][0]])
        if key == 'emission':
            bsdf.inputs['Emission Strength'].default_value = glow
        if key == 'base_color' and 'alpha' in maps:
            if cutout:
                cut = nt.nodes.new('ShaderNodeMath'); cut.operation = 'GREATER_THAN'
                cut.inputs[1].default_value = 0.5; cut.location = (0, 500)
                nt.links.new(tn.outputs['Alpha'], cut.inputs[0])
                nt.links.new(cut.outputs[0], bsdf.inputs['Alpha'])
            else:
                nt.links.new(tn.outputs['Alpha'], bsdf.inputs['Alpha'])
    baked['ava_baked'] = True
    if lost:
        baked['ava_lost'] = lost
    elif 'ava_lost' in baked:
        del baked['ava_lost']

    for m in (mats if _high else []):
        m.use_fake_user = True
    for o in obs:
        live = [s.material.name if s.material else '' for s in o.material_slots]
        for nm in ([] if _high else live):
            if nm in bpy.data.materials:
                bpy.data.materials[nm].use_fake_user = True   # kept for re-baking
        if _high:
            o['ava_detail_from'] = [h.name for h in _high]
            if 'ava_live_materials' in o:
                del o['ava_live_materials']
        else:
            o['ava_live_materials'] = live
        for slot in o.material_slots:
            slot.material = baked
    if canvas:
        bpy.data.materials.remove(canvas)

    sc.render.engine = prev_engine
    files = [f'textures/{_os.path.basename(i.filepath_raw)}' for i in images.values()]
    print(f'AVA_BAKE: {len(obs)} objects, {len(mats)} live material(s) -> {", ".join(files)} on {baked.name}'
          + (f' (see-through part is in the alpha of BaseColor, {"as a clean cut-out" if cutout else "blended"})' if 'alpha' in maps else ''))
    return files

def ava_bake_from(detailed, light, size=2048, maps=None, ao=True, reach=None):
    """Bake a very detailed version onto a light one, so the light one looks like
    it: the way game models are made. detailed and light: objects or names (or
    lists), in the same place. The light one needs UVs without overlaps
    (ava_unwrap([light])). reach: how far apart their surfaces may be, in metres
    (3% of its size if left out); raise it when parts are missing, lower it when
    neighbours show up where they should not. The detailed version is then hidden,
    stays in the .blend, and can be baked from again."""
    def named(x):
        return _meshes(list(x) if isinstance(x, (list, tuple, set)) else [x])
    high, low = named(detailed), named(light)
    if set(high) & set(low):
        raise ValueError('ava_bake_from: the same object is in both. Make the light one a separate object')
    for o in high + low:
        o.hide_set(False); o.hide_render = False; o.hide_viewport = False
    was = [(o, o.hide_render) for o in bpy.context.scene.objects if o not in high + low]
    for o, _ in was:                     # nothing else may throw its shadow on the AO map
        if o.type in ('MESH', 'CURVE', 'SURFACE', 'FONT', 'META'):
            o.hide_render = True
    try:
        files = ava_bake(low, size, maps, ao=ao, _high=high, _reach=reach)
    finally:
        for o, h in was:
            o.hide_render = h
    for o in high:
        o.hide_render = True; o.hide_set(True); o['ava_helper'] = True
    print('AVA_BAKE_FROM: ' + ', '.join(o.name for o in high) + ' is hidden now and stays out of the model')
    return files
`;

// prettier-ignore
export const BLENDER_RUNNER_PY = String.raw`# Ava's Blender runner. Started by design_build_model as:
#   blender -b [model.blend] --factory-startup --disable-autoexec --python runner.py -- job.json
# It prepares the scene, installs the guard, runs Ava's script, then saves,
# exports and renders a preview. The last line it prints is the result.
import sys, os, json, time, traceback, tempfile, shutil, math

JOB = json.load(open(sys.argv[sys.argv.index('--') + 1], encoding='utf-8'))
ASSET_DIR = os.path.realpath(JOB['assetDir'])
NAME = JOB['name']
SKELETONS_DIR = JOB.get('skeletonsDir') or ''
BLEND = os.path.join(ASSET_DIR, NAME + '.blend')
STARTED = time.time()
result = {'ok': False, 'files': [], 'warnings': []}
${KIT_PY}

def emit():
    sys.stdout.write('\n@@AVA_RESULT@@' + json.dumps(result) + '\n')
    sys.stdout.flush()

import bpy
sys.dont_write_bytecode = True
bpy.context.preferences.filepaths.save_version = 0   # no .blend1 clutter beside the model
BLEND_WAS = os.stat(BLEND).st_mtime_ns if os.path.exists(BLEND) else None

if not JOB['continue']:
    bpy.ops.wm.read_factory_settings(use_empty=True)  # a new canvas: nothing in it
for sc in bpy.data.scenes:
    sc.render.filepath = os.path.join(ASSET_DIR, 'render_')

# ── The guard ────────────────────────────────────────────────────────────────
# Python audit hooks see every file write, process start and network call made
# from Python, and cannot be removed once installed. A guard, not a sandbox:
# Blender's own C code (saving a .blend, writing a render) is not seen here,
# which is why the tool also refuses absolute paths in the script itself.
# Writes are allowed in the model folder and in Blender's OWN per-run temp
# folder (blender_xxxx), not the whole system temp. Python's tempfile is
# pointed there too, so any library that needs scratch space stays inside it.
_BTMP = bpy.app.tempdir or os.path.join(ASSET_DIR, '.tmp')
os.makedirs(_BTMP, exist_ok=True)
tempfile.tempdir = _BTMP
_ALLOWED = [os.path.normcase(os.path.realpath(p)) for p in {ASSET_DIR, _BTMP}]

def _inside(p):
    try:
        rp = os.path.normcase(os.path.realpath(os.fsdecode(p)))
    except Exception:
        return False
    return any(rp == a or rp.startswith(a.rstrip(os.sep) + os.sep) for a in _ALLOWED)

_BLOCKED = {
    'subprocess.Popen': 'starting other programs', 'os.system': 'starting other programs',
    'os.exec': 'starting other programs', 'os.posix_spawn': 'starting other programs',
    'os.spawn': 'starting other programs', 'os.startfile': 'opening files in other programs',
    'os.kill': 'stopping other programs', 'webbrowser.open': 'opening a browser',
    'socket.connect': 'network access', 'socket.bind': 'network access',
    'socket.getaddrinfo': 'network access', 'socket.gethostbyname': 'network access',
    'urllib.Request': 'network access', 'ctypes.dlopen': 'loading native code',
    'ctypes.dlsym': 'calling native code', 'ctypes.call_function': 'calling native code',
    'winreg.CreateKey': 'changing the registry', 'winreg.SetValue': 'changing the registry',
    'winreg.DeleteKey': 'changing the registry', 'winreg.DeleteValue': 'changing the registry',
}
_WRITE_ARGS = {  # event -> indexes of the paths it writes or removes
    'os.remove': (0,), 'os.rmdir': (0,), 'os.mkdir': (0,), 'os.chmod': (0,),
    'os.truncate': (0,), 'os.utime': (0,), 'shutil.rmtree': (0,),
    'os.rename': (0, 1), 'shutil.move': (0, 1), 'shutil.copyfile': (1,),
    'shutil.copytree': (1,), 'os.symlink': (1,), 'os.link': (1,),
}
_WRITE_FLAGS = os.O_WRONLY | os.O_RDWR | os.O_CREAT | os.O_APPEND | os.O_TRUNC

def _refuse(why):
    raise PermissionError(f'Blocked by the Design Studio guard: {why}. '
                          f'Scripts here may only build the model and write inside its own folder (ASSET_DIR).')

def _hook(event, args):
    if event in _BLOCKED and not (_AVA_NATIVE[0] and event.startswith('ctypes.')):
        _refuse(_BLOCKED[event])
    if event == 'open':
        path, mode, flags = (list(args) + [None, None, 0])[:3]
        if path is None or isinstance(path, int):
            return
        writing = (isinstance(mode, str) and any(c in mode for c in 'wax+')) or \
                  (mode is None and isinstance(flags, int) and flags & _WRITE_FLAGS)
        if writing and not _inside(path):
            _refuse(f'writing outside the model folder ({os.fsdecode(path)})')
    elif event in _WRITE_ARGS:
        for i in _WRITE_ARGS[event]:
            if i < len(args) and args[i] is not None and not isinstance(args[i], int) and not _inside(args[i]):
                _refuse(f'changing files outside the model folder ({os.fsdecode(args[i])})')

# Blender's own exporters load native code when first imported (the glTF one
# pulls in ctypes for Draco). Import them BEFORE the guard goes up, so the guard
# only ever sees what Ava's script does.
import ctypes  # noqa: F401
for _mod in ('io_scene_gltf2.blender.exp.export', 'io_scene_fbx.export_fbx_bin', 'io_scene_fbx.import_fbx', 'io_scene_gltf2.blender.imp.blender_gltf'):
    try:
        __import__(_mod)
    except Exception as e:
        result['warnings'].append(f'Could not preload {_mod}: {e}')

${BLENDER_ART_PY}
sys.addaudithook(_hook)

${BLENDER_HELPERS_PY}
${BLENDER_CHECKS_PY}
${BLENDER_FINISH_PY}
${BLENDER_ASK_PY}
${BLENDER_LOOK_PY}
_ava_own_files(ASSET_DIR, JOB['modelsDir'])

# ── Ava's script ─────────────────────────────────────────────────────────────
script_path = os.path.join(ASSET_DIR, 'script.py')
ns = {'__name__': '__main__', '__file__': script_path, 'ASSET_DIR': ASSET_DIR, 'bpy': bpy, 'KIT': KIT,
      'ava_unwrap': ava_unwrap, 'ava_bake': ava_bake, 'ava_bake_from': ava_bake_from, 'ava_pivot': ava_pivot,
      'ava_collision': ava_collision, 'ava_lods': ava_lods, 'ava_clean': ava_clean, 'ava_show': ava_show, 'ava_proof': ava_proof, 'ava_bring_in': ava_bring_in,
      'ava_show_motion': ava_show_motion, 'ava_rename_bone': ava_rename_bone, 'ava_bone': ava_bone, 'ava_clip': ava_clip,
      'ava_skeleton': ava_skeleton, 'ava_rig_character': ava_rig_character, 'ava_use_rigged': ava_use_rigged, 'ava_show_joints': ava_show_joints, 'ava_move_joint': ava_move_joint,
      'ava_skin': ava_skin, 'ava_check_bend': ava_check_bend, 'SKELETONS_DIR': SKELETONS_DIR,
      'ava_move': ava_move, 'ava_walk': ava_walk, 'ava_run': ava_run, 'ava_idle': ava_idle, 'ava_jump': ava_jump, 'ava_fall': ava_fall,
      'ava_swing': ava_swing, 'ava_hit': ava_hit, 'ava_bring_clip': ava_bring_clip, 'ava_gesture': ava_gesture, 'ava_gestures': ava_gestures, 'ava_hands': ava_hands, 'ava_hold': ava_hold, 'ava_check_move': ava_check_move}
_LOOK = os.path.join(ASSET_DIR, '.look')
_RANGE = _ava_range()
try:
    _tuned = _ava_by_hand(_LOOK) if JOB['continue'] else {}
except Exception:
    _tuned = {}
# A character's clips are made only to an agreed clip brief: what each was before her script.
_GATE = JOB.get('clipGate')
try:
    _clips_before = _ava_clip_prints()
except Exception:
    _clips_before = None
try:
    with open(script_path, encoding='utf-8') as f:
        _src = f.read()
    import linecache as _lc   # so an error shows the line it happened on
    _lc.cache['script.py'] = (len(_src), None, _src.splitlines(True), 'script.py')
    code = compile(_src, 'script.py', 'exec')
    exec(code, ns)
except BaseException as e:   # SystemExit included: the saved model must stay as it was
    result['error'] = ''.join(traceback.format_exception(type(e), e, e.__traceback__)[-12:])
    emit()
    sys.exit(0)

try:
    result['clips_changed'] = _ava_clips_changed(_clips_before) if _clips_before is not None else []
except Exception:
    result['clips_changed'] = []
result['clips_carried'] = sorted(globals().get('_AVA_CARRIED', ()))
if _GATE is not None:
    _unbriefed = _ava_clips_unbriefed(result['clips_changed'], _GATE.get('agreed') or [])
    if _unbriefed:
        result['error'] = 'clip-brief-needed'
        result['clips_unbriefed'] = _unbriefed
        emit()
        sys.exit(0)
    # Every clip this run changed, measured against the beats its brief agreed
    # (brief plan, Phase 4): core does it, she does not have to remember.
    _beats = _GATE.get('beats') or {}
    if _beats:
        result['beats'] = []
        for _n in result['clips_changed']:
            _k = _ava_clip_key(_n)
            _owner = max((b for b in _beats if _ava_clip_key(b) and _k.startswith(_ava_clip_key(b))), key=lambda b: len(_ava_clip_key(b)), default=None)
            if _owner is None:
                continue
            try:
                _got = _avk_beats(_n, _beats[_owner])
                result['beats'].append({'clip': _n, 'brief': _owner, 'ok': _got['ok'], 'measured': _got.get('measured', 0), 'missed': _got.get('missed', 0), 'lines': _got['lines']})
            except Exception as _e:
                result['beats'].append({'clip': _n, 'brief': _owner, 'ok': False, 'measured': 0, 'missed': 0, 'lines': [f'could not be measured: {_e}']})

# ── Save, export, measure ────────────────────────────────────────────────────
# The tool kept a copy of the model from before this run and puts it back if
# anything here fails. From this line on the .blend may have been written by US;
# before it, a changed .blend can only be the person saving in their own Blender.
try:
    if (os.stat(BLEND).st_mtime_ns if os.path.exists(BLEND) else None) != BLEND_WAS:
        result['error'] = 'changed-by-person'
        emit()
        sys.exit(0)
    sys.stdout.write('\n@@AVA_SAVING@@\n'); sys.stdout.flush()
    _ava_own_files(ASSET_DIR, JOB['modelsDir'])
    _ava_keep_clips()
    try:
        _ava_fit_timeline(_RANGE)
    except Exception as e:
        result['warnings'].append(f'The timeline could not be set to the length of the clip: {e}')
    bpy.ops.wm.save_as_mainfile(filepath=BLEND)
    result['files'].append(NAME + '.blend')
    _done = ava_finish(ASSET_DIR, NAME, JOB.get('fbx'), JOB.get('targets') or [])
    result['files'] += _done.pop('files')
    result['warnings'] += _done.pop('warnings')
    result.update(_done)
    result['kit_logos'] = list(KIT_LOGOS_USED)
    if _tuned:
        _now = _ava_clip_prints()
        _over = [n for n, p in _tuned.items() if _now.get(n) != p]
        if _over:
            result['warnings'].append(f'They had tuned {", ".join(_over)} by hand since your last step, and this step changed it. Tell them, and that the .blend from before this step is the newest one in versions/.')
except SystemExit:
    raise
except BaseException as e:
    result['error'] = 'The script ran, but saving or exporting failed:\n' + \
        ''.join(traceback.format_exception(type(e), e, e.__traceback__)[-8:])
    emit()
    sys.exit(0)

# ── Preview ──────────────────────────────────────────────────────────────────
# Her own render wins. Anything added for a picture is added AFTER saving, so
# it never ends up in the model.
preview = os.path.join(ASSET_DIR, 'preview.png')
try:
    if os.path.exists(preview) and os.path.getmtime(preview) >= STARTED:
        result['preview'] = 'hers'
    elif 'size_m' in result:
        if ava_preview(preview, result['center'], result['size_m']):
            result['preview_camera'] = 'auto'
        result['preview'] = 'auto'
    if result.get('preview'):      # this run's picture, never one left from before
        result['files'].append('preview.png')
except BaseException as e:
    result['warnings'].append('Preview render failed: ' + str(e))

# The sheet and whatever she asked to see. After the preview: the camera and
# lights it brings are not for the Library's picture.
try:
    _seen = ava_take_looks(_LOOK, os.path.join(ASSET_DIR, NAME + '.glb'), _AVA_LOOKS, JOB.get('sheet', True), True)
    result['looks'] = _seen['looks']; result['warnings'] += _seen['warnings']
    result['motion'] = _seen['motion']; result['checks'] = result.get('checks', []) + _seen['checks']
    result['files'] += [f for f in _seen['files'] if f not in result['files']]
except BaseException as e:
    result['warnings'].append(f'The pictures could not be taken: {e}')

result['ok'] = True
result['seconds'] = round(time.time() - STARTED, 1)
emit()
`;
