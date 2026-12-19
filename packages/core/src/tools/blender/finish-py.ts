/**
 * Exporting and measuring a model, inside Blender: ONE copy, used by Headless
 * (runner-py.ts) and by MCP (live-tools.ts).
 *
 * They used to have a copy each and drifted apart: MCP exported a bevelled
 * cube with 12 triangles where Headless gave 188, because only one of them
 * applied modifiers (found 16 Dec 2026).
 *
 * Needs `bpy` and `os` in scope, and checks-py.ts for ava_finish. Changes nothing in the scene: the selection is
 * put back, because in MCP it is the person's own open Blender.
 */

import { BLENDER_GAME_PY } from './game-py.js';

// prettier-ignore
export const BLENDER_FINISH_PY = String.raw`
${BLENDER_GAME_PY}

# What makes a look "live": nodes that draw a pattern or work something out.
# None of it exports; it has to be baked into images.
_AVA_LIVE = ('ShaderNodeTexNoise', 'ShaderNodeTexVoronoi', 'ShaderNodeTexWave', 'ShaderNodeTexMusgrave',
             'ShaderNodeTexGradient', 'ShaderNodeTexMagic', 'ShaderNodeTexChecker', 'ShaderNodeTexBrick',
             'ShaderNodeTexWhiteNoise', 'ShaderNodeTexGabor', 'ShaderNodeMath', 'ShaderNodeVectorMath',
             'ShaderNodeValToRGB', 'ShaderNodeBump', 'ShaderNodeMix', 'ShaderNodeMixRGB', 'ShaderNodeMapRange',
             'ShaderNodeHueSaturation', 'ShaderNodeRGBCurve', 'ShaderNodeBrightContrast', 'ShaderNodeInvert',
             'ShaderNodeLayerWeight', 'ShaderNodeFresnel', 'ShaderNodeAmbientOcclusion', 'ShaderNodeBevel')

def _ava_is_live(tree, seen=None):
    """Looks inside node groups too: a noise texture in a group is as lost as one outside it."""
    seen = seen if seen is not None else set()
    if tree is None or tree.name in seen:
        return False
    seen.add(tree.name)
    return any(n.bl_idname in _AVA_LIVE or (n.type == 'GROUP' and _ava_is_live(n.node_tree, seen)) for n in tree.nodes)

def _ava_unbaked(objects):
    return sorted({sl.material.name for o in objects for sl in getattr(o, 'material_slots', ())
                   if sl.material and sl.material.node_tree and not sl.material.get('ava_baked')
                   and _ava_is_live(sl.material.node_tree)})

def _ava_export_fbx(path, **kw):
    """Only what is shown, and no cameras or lights. mesh_smooth_type='FACE':
    without smoothing groups Unreal warns on every part (the wooden crate, 19 Nov)."""
    was = [o for o in bpy.context.scene.objects if o.select_get()]
    active = bpy.context.view_layer.objects.active
    for o in bpy.context.scene.objects:
        o.select_set(_ava_shown(o))
    # Called anything but "Armature", a rig becomes an extra bone above the root in Unreal.
    rigs = [o for o in bpy.context.scene.objects if o.type == 'ARMATURE' and _ava_shown(o)]
    named = [(rigs[0], rigs[0].name)] if len(rigs) == 1 and 'Armature' not in bpy.data.objects else []
    for o, _ in named:
        o.name = 'Armature'
    try:
        with _AvaFullGlow():
            bpy.ops.export_scene.fbx(filepath=path, use_selection=True, object_types={'EMPTY', 'ARMATURE', 'MESH', 'OTHER'},
                                     apply_scale_options='FBX_SCALE_ALL', mesh_smooth_type='FACE', add_leaf_bones=False, **kw)
    finally:
        for o, n in named:
            o.name = n
        for o in bpy.context.scene.objects:
            o.select_set(o in was)
        bpy.context.view_layer.objects.active = active

def _ava_export_glb(path):
    # Every clip, each starting at zero: one keyed from frame 100 would stand still for four seconds first.
    with _AvaEveryClip(), _AvaFullGlow():
        bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', use_selection=False, export_apply=True,
                                  use_visible=True, use_renderable=True, export_anim_slide_to_zero=True)

def _ava_body_height(objs):
    """A character's height for the brief: every skeleton in its rest pose, and
    anything held (ava_hold marks it) left out, so a raised staff or a jump in
    the clip on screen does not count. Top to bottom, in metres."""
    import numpy as np
    def held(o):
        while o is not None:
            if o.get('ava_held'):
                return True
            o = o.parent
        return False
    arms = [o for o in bpy.context.scene.objects if o.type == 'ARMATURE']
    was = [(a.data, a.data.pose_position) for a in arms]
    try:
        for d, _ in was:
            d.pose_position = 'REST'
        bpy.context.view_layer.update()
        deps = bpy.context.evaluated_depsgraph_get()
        lo = hi = None
        for o in objs:
            if held(o):
                continue
            ev = o.evaluated_get(deps)
            try:
                m = ev.to_mesh()
            except RuntimeError:
                continue
            if m is None or not len(m.vertices):
                ev.to_mesh_clear(); continue
            co = np.empty(len(m.vertices) * 3, dtype=np.float64); m.vertices.foreach_get('co', co)
            mw = np.array(ev.matrix_world)
            z = co.reshape(-1, 3) @ mw[2, :3] + mw[2, 3]
            lo = z.min() if lo is None else min(lo, z.min()); hi = z.max() if hi is None else max(hi, z.max())
            ev.to_mesh_clear()
        return None if lo is None else round(float(hi - lo), 3)
    finally:
        for d, p in was:
            d.pose_position = p
        bpy.context.view_layer.update()

def ava_finish(asset_dir, name, fbx, targets=()):
    """Export the .glb (and .fbx), and the files for wherever the brief says it is
    going; measure it, and say what did not come along."""
    import math
    out = {'files': [], 'warnings': []}
    shown = [o for o in bpy.context.scene.objects if _ava_shown(o)]
    solid = ('MESH', 'CURVE', 'SURFACE', 'FONT', 'META')
    left = sorted(o.name for o in bpy.context.scene.objects if o.type in solid and not _ava_shown(o) and not o.get('ava_helper'))
    out['left_out'] = left

    checks = _AvaChecks()
    deps = bpy.context.evaluated_depsgraph_get()
    tris = count = 0
    lo = [math.inf] * 3; hi = [-math.inf] * 3
    for o in shown:
        if o.type not in solid:
            continue
        ev = o.evaluated_get(deps)
        try:
            m = ev.to_mesh()
        except RuntimeError:
            continue          # a curve with no thickness has no surface to measure
        if m is None:
            continue
        m.calc_loop_triangles()
        tris += len(m.loop_triangles)
        count += 1
        try:
            checks.add(o, m)
        except Exception as e:      # a check must never cost them the save
            out['warnings'].append(f'{o.name} could not be checked: {e}')
        for v in m.vertices:
            w = ev.matrix_world @ v.co
            for i in range(3):
                lo[i] = min(lo[i], w[i]); hi[i] = max(hi[i], w[i])
        ev.to_mesh_clear()
    out['objects'] = count
    out['triangles'] = tris
    out['parts'] = [[n, t] for t, n in sorted(checks.tris, reverse=True)]
    try:
        out['checks'] = checks.lines()
    except Exception as e:
        out['checks'] = []; out['warnings'].append(f'The model checks could not finish: {e}')
    if lo[0] != math.inf:
        out['size_m'] = [round(hi[i] - lo[i], 3) for i in range(3)]
        out['center'] = [(hi[i] + lo[i]) / 2 for i in range(3)]
    if any(o.type == 'ARMATURE' for o in bpy.context.scene.objects):
        try:
            h = _ava_body_height([o for o in shown if o.type in solid])
            if h is not None:
                out['height_m'] = h
        except Exception as e:
            out['warnings'].append(f'The height could not be measured in the rest pose: {e}')

    glb = os.path.join(asset_dir, name + '.glb')
    _ava_export_glb(glb)
    out['files'].append(name + '.glb')
    try:
        out['clips'], trouble = _ava_clip_report(glb)
        out['warnings'] += trouble + _ava_name_clashes()
    except Exception as e:
        out['clips'] = []; out['warnings'].append(f'The clips in the export could not be checked: {e}')
    if fbx:
        _ava_export_fbx(os.path.join(asset_dir, name + '.fbx'), path_mode='COPY', embed_textures=True)
        out['files'].append(name + '.fbx')

    made, out['engines'], trouble = _ava_engines(asset_dir, name, list(targets))
    out['files'] += made; out['warnings'] += trouble
    if made and out['clips'] and not _ava_rigged() and any(not f.startswith('print/') for f in made):
        out['warnings'].append(f'The engine files stand still. The movement ({", ".join(out["clips"][:6])}) is in {name}.glb. For Unreal, put each part that moves on a bone (ava_bone, then ava_clip), and its file has the clips too.')

    if left:
        out['warnings'].append('Hidden, so left out of the export (still in the .blend): ' + ', '.join(left[:12])
                               + (f' and {len(left) - 12} more' if len(left) > 12 else '') + '. Unhide anything that belongs in the model.')
    live = _ava_unbaked(shown)
    if live:
        try:
            bake = ('the UVs are ready, so ava_bake() can use them as they are.' if checks.ready_to_bake() else
                    'ava_unwrap() first, so every part has its own space in the texture, then ava_bake().')
        except Exception:
            bake = 'ava_unwrap() if the UVs overlap, then ava_bake().'
        out['warnings'].append(
            'The exported model carries NONE of the live shader detail in ' + ', '.join(live) +
            ' — game engines and the Library viewer will show it flat. Bake it: ' + bake)
    lost = sorted({line for o in shown for sl in getattr(o, 'material_slots', ())
                   if sl.material for line in (sl.material.get('ava_lost') or [])})
    if lost:
        out['warnings'].append('Baked images cannot carry: ' + '; '.join(lost) + '. That part of the look has to be set up in the engine.')

    tex = os.path.join(asset_dir, 'textures')
    if os.path.isdir(tex):
        out['files'] += ['textures/' + f for f in sorted(os.listdir(tex))]
    vids = os.path.join(asset_dir, 'clips')
    if os.path.isdir(vids):
        out['files'] += ['clips/' + f for f in sorted(os.listdir(vids)) if f.endswith('.mp4')]
    # For the making record: fonts and pictures in the model, whoever put them
    # there (her script or the person by hand).
    try:
        out['fonts'] = sorted({(f.name if f.filepath in ('', '<builtin>') else os.path.basename(bpy.path.abspath(f.filepath)))
                               + ('|builtin' if f.filepath in ('', '<builtin>') else '')
                               for f in bpy.data.fonts if f.users})
        _t = os.path.normcase(os.path.abspath(tex))
        out['images_used'] = sorted({os.path.basename(bpy.path.abspath(i.filepath)) for i in bpy.data.images
                                     if i.users and i.filepath and i.source == 'FILE'
                                     and os.path.dirname(os.path.normcase(os.path.abspath(bpy.path.abspath(i.filepath)))) != _t})
    except Exception as e:
        out['warnings'].append(f'Could not list fonts and pictures for the making record: {e}')
    return out
`;
