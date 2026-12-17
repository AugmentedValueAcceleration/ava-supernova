/**
 * Seeing a model, inside Blender: the preview, the six-view sheet, and what
 * Ava asks for with ava_show() and ava_proof() (Blender room upgrade, Phase 2,
 * 16 Dec 2026). Before this she saw one angle, and a fault on the back or
 * underneath was the person's to find.
 *
 * Headless takes the pictures in the same run, after saving. MCP takes them in
 * a second Blender with no window, from a copy: their open scene, camera and
 * lights are never touched, and both sides give the same pictures.
 *
 * ASK_PY is what her script sees: it only writes the request down. LOOK_PY
 * takes the pictures, from the model as it is when the step is finished.
 */

import { BLENDER_MOTION_PY } from './motion-py.js';

// prettier-ignore
export const BLENDER_ASK_PY = String.raw`
_AVA_LOOKS = []
# Degrees round the model (0 is the front, -Y; 90 its right, +X) and up.
_AVA_ANGLES = {'three-quarter': (38.66, 26.56), 'behind': (218.66, 26.56), 'front': (0, 0), 'right': (90, 0),
               'back': (180, 0), 'left': (270, 0), 'top': (0, 90), 'underneath': (0, -90)}

def _ava_angle(angle):
    if isinstance(angle, str):
        a = {'side': 'right', 'bottom': 'underneath', 'under': 'underneath', 'rear': 'back', '3/4': 'three-quarter'}.get(angle.lower(), angle.lower())
        if a not in _AVA_ANGLES:
            raise ValueError(f'angle "{angle}" is not one of: ' + ', '.join(_AVA_ANGLES) + '; or give (degrees round, degrees up)')
        return a, list(_AVA_ANGLES[a])
    around, up = angle
    return f'{around:g} round, {up:g} up', [float(around), max(-90.0, min(90.0, float(up)))]

def _ava_ask(look):
    if len(_AVA_LOOKS) >= 4:
        print('AVA_SHOW: four pictures is the most in one run; the rest are left out')
        return
    _AVA_LOOKS.append(look)

def ava_show(objects=None, angle='three-quarter', wireframe=False, alone=False, zoom=1.0, label=None, lod=0, collision=False):
    """Bring back a picture after this step: the whole model, or a close-up of
    the part(s) named. wireframe shows the faces as they are exported; alone
    hides everything else; zoom moves in on the middle of it; lod=1 shows the first
    lighter version; collision draws the collision shapes over it. Up to 4 a run."""
    names = None
    if objects is not None:
        names = [o if isinstance(o, str) else o.name for o in (objects if isinstance(objects, (list, tuple, set)) else [objects])]
        gone = [n for n in names if n not in bpy.data.objects]
        if gone:
            raise ValueError(f'ava_show: there is no object called {", ".join(gone)}. The model has: ' + ', '.join(o.name for o in bpy.context.scene.objects))
    said, at = _ava_angle(angle)
    _ava_ask({'kind': 'show', 'objects': names, 'at': at, 'wireframe': bool(wireframe), 'alone': bool(alone), 'zoom': max(0.2, float(zoom)),
              'lod': max(0, int(lod)), 'collision': bool(collision),
              'label': label or ((', '.join(names) if names else 'Whole model') + f', {said}' + (f', LOD {lod}' if lod else '') + (', wireframe' if wireframe else '') + (', with its collision' if collision else ''))})

def ava_proof(angle='three-quarter'):
    """Bring back the model beside what an engine will really receive: the
    exported .glb, opened again. Detail on the left and not on the right did
    not export."""
    said, at = _ava_angle(angle)
    _ava_ask({'kind': 'proof', 'at': at, 'label': f'Your model beside the exported file, {said}'})
`;

/** The classic 5x7 letters, one number a column: captions without a font file or a second render. */
const LETTERS: Record<string, string> = {
  ' ': '0000000000', '-': '0808080808', '.': '0060600000', ',': '0050300000', '/': '2010080402', ':': '0036360000',
  '(': '001c224100', ')': '0041221c00', '&': '3649552250', "'": '0005030000', _: '4040404040',
  '0': '3e5149453e', '1': '00427f4000', '2': '4261514946', '3': '2141454b31', '4': '1814127f10',
  '5': '2745454539', '6': '3c4a494930', '7': '0171090503', '8': '3649494936', '9': '064949291e',
  A: '7e1111117e', B: '7f49494936', C: '3e41414122', D: '7f4141221c', E: '7f49494941', F: '7f09090901', G: '3e4149497a',
  H: '7f0808087f', I: '00417f4100', J: '2040413f01', K: '7f08142241', L: '7f40404040', M: '7f020c027f', N: '7f0408107f',
  O: '3e4141413e', P: '7f09090906', Q: '3e4151215e', R: '7f09192946', S: '4649494931', T: '01017f0101', U: '3f4040403f',
  V: '1f2040201f', W: '3f4038403f', X: '6314081463', Y: '0708700807', Z: '6151494543',
};

// prettier-ignore
export const BLENDER_LOOK_PY = String.raw`
${BLENDER_MOTION_PY}
_AVL_LETTERS = ${JSON.stringify(LETTERS)}
_AVL_SOLID = ('MESH', 'CURVE', 'SURFACE', 'FONT', 'META')

def ava_preview(path, center, size_m):
    """The Library's picture. Her camera if she set one, else a three-quarter
    view; her lights if she has any. Call AFTER saving: what it adds is not
    part of the model. Returns True when the camera was ours."""
    from mathutils import Vector
    scene = bpy.context.scene
    auto = scene.camera is None
    if auto:
        c = Vector(center); size = max(size_m) or 1.0
        cam_data = bpy.data.cameras.new('AvaPreviewCam'); cam_data.lens = 50
        cam = bpy.data.objects.new('AvaPreviewCam', cam_data)
        scene.collection.objects.link(cam)
        cam.location = c + Vector((1.0, -1.25, 0.8)).normalized() * size * 2.6
        cam.rotation_euler = (c - cam.location).to_track_quat('-Z', 'Y').to_euler()
        cam_data.clip_end = size * 100
        scene.camera = cam
    if not any(o.type == 'LIGHT' for o in scene.objects):
        for nm, rot, energy in (('AvaKey', (0.9, 0.2, 0.8), 4.0), ('AvaFill', (1.1, -0.3, -2.4), 1.5)):
            ld = bpy.data.lights.new(nm, 'SUN'); ld.energy = energy
            lo_ = bpy.data.objects.new(nm, ld); lo_.rotation_euler = rot
            scene.collection.objects.link(lo_)
    if scene.world is None:
        scene.world = bpy.data.worlds.new('AvaPreviewWorld')
    r = scene.render
    r.resolution_x = r.resolution_y = 1024; r.resolution_percentage = 100
    r.film_transparent = True
    r.image_settings.file_format = 'PNG'; r.image_settings.color_mode = 'RGBA'
    r.filepath = path
    bpy.ops.render.render(write_still=True)
    return auto

def _avl_points(objects):
    from mathutils import Vector
    bpy.context.view_layer.update()
    deps = bpy.context.evaluated_depsgraph_get()
    pts = []
    for o in objects:
        if o.type in _AVL_SOLID:
            ev = o.evaluated_get(deps)
            pts += [ev.matrix_world @ Vector(c) for c in ev.bound_box]
    return pts

class _AvlStudio:
    """Even light that follows the camera, so the back and the underneath are as
    easy to read as the front, and her own lights don't hide anything."""
    def __init__(self, folder):
        self.folder = folder; self.n = 0
        self.sc = sc = bpy.context.scene
        r = sc.render
        r.use_compositing = False; r.use_sequencer = False
        for e in ('BLENDER_EEVEE', 'BLENDER_EEVEE_NEXT'):
            try:
                r.engine = e
                break
            except TypeError:
                pass
        try:
            sc.eevee.taa_render_samples = 16
        except Exception:
            pass
        for o in sc.objects:
            if o.type == 'LIGHT':
                o.hide_render = True
        w = bpy.data.worlds.new('AvaLookWorld'); w.use_nodes = True
        bg = next((n for n in w.node_tree.nodes if n.type == 'BACKGROUND'), None)
        if bg:
            bg.inputs['Color'].default_value = (0.62, 0.64, 0.68, 1); bg.inputs['Strength'].default_value = 0.55
        sc.world = w
        self.cam = bpy.data.objects.new('AvaLookCam', bpy.data.cameras.new('AvaLookCam'))
        sc.collection.objects.link(self.cam)
        sc.camera = self.cam
        self.suns = []
        for energy, turn in ((2.6, (-0.75, -0.55)), (0.9, (0.35, 0.95))):
            ld = bpy.data.lights.new('AvaLookSun', 'SUN'); ld.energy = energy; ld.angle = 0.2
            s = bpy.data.objects.new('AvaLookSun', ld)
            sc.collection.objects.link(s)
            self.suns.append((s, turn))
        r.resolution_percentage = 100; r.film_transparent = True; r.use_border = False
        r.image_settings.file_format = 'PNG'; r.image_settings.color_mode = 'RGBA'

    def shot(self, pts, at, w, h, zoom=1.0):
        """One picture as an array of rows from the top, fitted to the points."""
        import math
        import numpy as np
        from mathutils import Euler, Vector
        around, up = math.radians(at[0]), math.radians(at[1])
        toward = Vector((math.sin(around) * math.cos(up), -math.cos(around) * math.cos(up), math.sin(up)))
        if at[1] >= 89.9:
            rot = Euler((0, 0, 0)).to_quaternion()
        elif at[1] <= -89.9:
            rot = Euler((math.pi, 0, 0)).to_quaternion()
        else:
            rot = (-toward).to_track_quat('-Z', 'Y')
        mid = Vector([(min(p[i] for p in pts) + max(p[i] for p in pts)) / 2 for i in range(3)])
        seen = [rot.inverted() @ (p - mid) for p in pts]
        reach = max(v.length for v in seen) or 0.5
        cam = self.cam.data
        wide = max(w, h)
        if abs(at[0] % 90) < 0.01 and (abs(at[1]) < 0.01 or abs(at[1]) > 89.9):
            # Straight on: no perspective, so proportions can be judged.
            cam.type = 'ORTHO'
            cam.ortho_scale = max(max(abs(v.x) for v in seen) * 2 * wide / w, max(abs(v.y) for v in seen) * 2 * wide / h, reach * 0.02) * 1.14 / zoom
            away = reach * 3
        else:
            cam.type = 'PERSP'; cam.lens = 60; cam.sensor_width = 36; cam.sensor_fit = 'AUTO'
            half = 36 / 2 / 60
            away = max(max(abs(v.x) / (half * w / wide), abs(v.y) / (half * h / wide)) + v.z for v in seen) * 1.1
            away = max(away, reach * 0.1) / zoom
        self.cam.location = mid + toward * away
        self.cam.rotation_mode = 'QUATERNION'; self.cam.rotation_quaternion = rot
        cam.clip_start = max(away * 0.002, 1e-5); cam.clip_end = away + reach * 50
        for s, (a, b) in self.suns:
            s.rotation_mode = 'QUATERNION'
            s.rotation_quaternion = rot @ Euler((a, b, 0)).to_quaternion()
        r = self.sc.render
        r.resolution_x = w; r.resolution_y = h
        self.n += 1
        path = os.path.join(self.folder, f'_shot{self.n}.png')
        r.filepath = path
        bpy.ops.render.render(write_still=True)
        img = bpy.data.images.load(path, check_existing=False)
        a = np.empty(len(img.pixels), dtype=np.float32); img.pixels.foreach_get(a)
        a = a.reshape(img.size[1], img.size[0], 4)[::-1].copy()
        bpy.data.images.remove(img)
        os.remove(path)
        return a

def _avl_card(a, dark=0.17):
    """The picture on an even dark card, so light and dark parts both show."""
    import numpy as np
    out = np.ones_like(a)
    out[..., :3] = a[..., :3] * a[..., 3:4] + dark * (1 - a[..., 3:4])
    return out

def _avl_write(a, text, x=8, y=8, k=2):
    """Caption on a dark strip, so it reads on any picture."""
    import numpy as np
    text = ''.join(c if c in _AVL_LETTERS else ' ' for c in text.upper())[:max(1, (a.shape[1] - 2 * x) // (6 * k))]
    bits = np.zeros((7, len(text) * 6), dtype=bool)
    for i, c in enumerate(text):
        for col in range(5):
            v = int(_AVL_LETTERS[c][col * 2:col * 2 + 2], 16)
            for row in range(7):
                bits[row, i * 6 + col] = bool(v >> row & 1)
    bits = bits.repeat(k, 0).repeat(k, 1)
    a[y - 4:y + bits.shape[0] + 4, x - 4:x + bits.shape[1] + 2, :3] *= 0.25
    part = a[y:y + bits.shape[0], x:x + bits.shape[1], :3]
    part[bits[:part.shape[0], :part.shape[1]]] = 1.0

def _avl_save(a, path, see_through=False):
    img = bpy.data.images.new('AvaLookOut', a.shape[1], a.shape[0], alpha=see_through)
    img.pixels.foreach_set(a[::-1].ravel())
    img.filepath_raw = path; img.file_format = 'PNG'; img.save()
    bpy.data.images.remove(img)

def _avl_wire(objects, size, clay_too=True, colour=(0.01, 0.02, 0.05, 1)):
    """The faces as exported: clay, with every edge drawn on it. Returns the stand-ins."""
    deps = bpy.context.evaluated_depsgraph_get()
    clay = bpy.data.materials.new('AvaClay'); clay.use_nodes = True
    b = next(n for n in clay.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
    b.inputs['Base Color'].default_value = (0.62, 0.62, 0.64, 1); b.inputs['Roughness'].default_value = 0.8
    ink = bpy.data.materials.new('AvaInk'); ink.use_nodes = True
    nt = ink.node_tree; nt.nodes.clear()
    em = nt.nodes.new('ShaderNodeEmission'); em.inputs['Color'].default_value = colour
    nt.links.new(em.outputs[0], nt.nodes.new('ShaderNodeOutputMaterial').inputs['Surface'])
    made = []
    for o in objects:
        if o.type not in _AVL_SOLID:
            continue
        ev = o.evaluated_get(deps)
        for mat, wire in (((clay, False),) if clay_too else ()) + ((ink, True),):
            me = bpy.data.meshes.new_from_object(ev)
            if me is None:
                continue
            me.materials.clear(); me.materials.append(mat)
            for p in me.polygons:
                p.material_index = 0
            me.transform(ev.matrix_world)      # so every line is the same width, whatever the scale
            n = bpy.data.objects.new('AvaWire', me)
            bpy.context.scene.collection.objects.link(n)
            if wire:
                md = n.modifiers.new('w', 'WIREFRAME'); md.thickness = size * 0.0035
                md.use_even_offset = False; md.use_replace = True
            made.append(n)
    return made

def _avl_live_look(objects):
    """Put the live materials back on baked objects, to compare the bake with
    what it was baked from. Returns how to undo it."""
    undo = []
    for o in objects:
        src = o.get('ava_live_materials')
        if src:
            for i, nm in enumerate(src):
                if nm in bpy.data.materials and i < len(o.material_slots):
                    undo.append((o, i, o.material_slots[i].material))
                    o.material_slots[i].material = bpy.data.materials[nm]
    return undo

def _avl_proof(studio, folder, file, look, shown, whole, glb):
    import numpy as np
    if not glb or not os.path.exists(glb):
        raise RuntimeError('there is no exported file to open')
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=glb)
    came = [o for o in bpy.data.objects if o not in before]
    for o in came:
        o.hide_render = True
    undo = _avl_live_look(shown)
    try:
        left = _avl_card(studio.shot(whole, look['at'], 510, 640))
        for o, n, mat in undo:
            o.material_slots[n].material = mat
        for o in shown:
            o.hide_render = True
        for o in came:
            o.hide_render = o.type == 'LIGHT'
        right = _avl_card(studio.shot(whole, look['at'], 510, 640))
    finally:
        for o in came:
            bpy.data.objects.remove(o)
        for o in shown:
            o.hide_render = False
    _avl_write(left, 'your model' + (' before the bake' if undo else ''))
    _avl_write(right, 'what the engine gets')
    page = np.zeros((640, 1022, 4), dtype=np.float32); page[..., 3] = 1
    page[:, :510] = left; page[:, 512:] = right
    _avl_save(page, os.path.join(folder, file))

def _avl_show(studio, folder, file, look, shown):
    wanted = look['objects'] or []
    gone = [n for n in wanted if n not in bpy.data.objects]
    if gone:
        raise RuntimeError(f'{", ".join(gone)} is not in the model any more')
    named = [bpy.data.objects[n] for n in wanted]
    # A named group (an empty) means the parts inside it.
    parts = [p for o in named for p in ([o] if o.type in _AVL_SOLID else [k for k in o.children_recursive if k.type in _AVL_SOLID])]
    if named and not parts:
        raise RuntimeError(f'{", ".join(wanted)} has no surface to show')
    was = [(o, o.hide_render, o.hide_viewport, o.hide_get()) for o in parts]
    for o in parts:     # a hidden cutter can still be looked at
        o.hide_viewport = False; o.hide_set(False); o.hide_render = False
    now = parts if parts and look['alone'] else shown + [o for o in parts if o not in shown]
    off = []; made = []; bench = None
    try:
        pts = _avl_points(parts or shown)
        size = max(max(p[k] for p in pts) - min(p[k] for p in pts) for k in range(3))
        as_is = now
        if look.get('lod') or look.get('collision'):
            bench = _AvaBench(); bench.__enter__()
        if look.get('lod'):
            most = max([_ava_lod_count(o) for o in now] or [0])
            if not most:
                raise RuntimeError('it has no LODs set; ava_lods() sets them')
            if look['lod'] > most:
                raise RuntimeError(f'there are {most} lighter versions, so LOD {look["lod"]} does not exist')
            now = []
            for i, o in enumerate(as_is):
                me, place = bench.placed(o, look['lod'])
                if me:
                    now.append(bench.stand(f'AvaLook{i}', me, place))
            made += now
        if look['wireframe']:
            deps = bpy.context.evaluated_depsgraph_get()
            faces = sum(len(o.evaluated_get(deps).data.polygons) for o in now if o.type == 'MESH')
            if faces > 120000:
                raise RuntimeError(f'{faces:,} faces are too many to draw as a wireframe; name one part and use alone=True')
            drawn = _avl_wire(now, size / look['zoom'])
            for o in made:
                o.hide_render = True
            made = made + drawn
        if look.get('collision'):
            said = []; shapes = []
            for p, own in _ava_pieces().items():
                if any(o in as_is for o in own):
                    shapes += [bench.stand(f'AvaShape{len(shapes)}_{i}', me) for i, (_, me) in enumerate(_ava_collision_of(bench, p, own, said))]
            if not shapes:
                raise RuntimeError('it has no collision set; ava_collision() sets it')
            bpy.context.view_layer.update()
            drawn = _avl_wire(shapes, size / look['zoom'] * 1.6, False, (0.1, 1.0, 0.25, 1))
            for o in shapes:
                o.hide_render = True
            made_over = drawn
        else:
            made_over = []
        for o in set(shown + parts):
            if made or o not in now:
                off.append((o, o.hide_render)); o.hide_render = True
        a = _avl_card(studio.shot(pts, look['at'], 1024, 1024, look['zoom']))
        for n in made_over:
            bpy.data.objects.remove(n)
    finally:
        theirs = set(bench.objects) if bench else set()
        for n in made:
            if n not in theirs:
                bpy.data.objects.remove(n)
        if bench:
            bench.__exit__()
        for o, h in off:
            o.hide_render = h
        for o, r_, v_, h_ in was:
            o.hide_render = r_; o.hide_set(h_); o.hide_viewport = v_
    _avl_write(a, look['label'], x=12, y=12, k=3)
    _avl_save(a, os.path.join(folder, file))

def ava_take_looks(folder, glb, asked, sheet=True, motion=None):
    """The six-view sheet and everything asked for, into folder. Never fails the
    run: a picture that can't be taken is a warning. motion: clips that are new or
    changed come too (with the sheet, unless said otherwise)."""
    import numpy as np
    out = {'looks': [], 'warnings': [], 'motion': [], 'checks': [], 'files': []}
    clips = _ava_clips()      # before a proof opens the export, which brings its own copies
    moving = [a for a in asked if a['kind'] == 'motion']; asked = [a for a in asked if a['kind'] != 'motion']
    os.makedirs(folder, exist_ok=True)
    for f in os.listdir(folder):
        if f.endswith('.png'):
            os.remove(os.path.join(folder, f))
    shown = [o for o in bpy.context.scene.objects if _ava_shown(o) and o.type in _AVL_SOLID]
    if not shown:
        return out
    studio = _AvlStudio(folder)
    whole = _avl_points(shown)
    if sheet:
        try:
            c = 340; gap = 2
            page = np.zeros((c * 2 + gap, c * 3 + gap * 2, 4), dtype=np.float32); page[..., 3] = 1
            for i, (name, said) in enumerate((('front', 'front'), ('right', 'right side'), ('behind', 'from behind'),
                                              ('back', 'back'), ('top', 'top'), ('underneath', 'underneath'))):
                a = _avl_card(studio.shot(whole, _AVA_ANGLES[name], c, c))
                _avl_write(a, said)
                y, x = (i // 3) * (c + gap), (i % 3) * (c + gap)
                page[y:y + c, x:x + c] = a
            _avl_save(page, os.path.join(folder, 'sheet.png'))
            out['looks'].append({'file': 'sheet.png', 'label': 'the six-view sheet (front, right side, from behind; back, top, underneath)'})
        except Exception as e:
            out['warnings'].append(f'The six-view sheet could not be taken: {e}')
    for i, look in enumerate(asked):
        file = f'look{i + 1}.png'
        try:
            if look['kind'] == 'proof':
                _avl_proof(studio, folder, file, look, shown, whole, glb)
            elif look['kind'] in ('joints', 'bend'):
                _avc_look(studio, folder, file, look, shown)
            else:
                _avl_show(studio, folder, file, look, shown)
            out['looks'].append({'file': file, 'label': look['label']})
        except Exception as e:
            out['warnings'].append(f'No picture of "{look["label"]}": {e}.')
    # Last: playing a clip leaves the model in another pose.
    try:
        _avm_take(studio, folder, clips, moving, shown, sheet if motion is None else motion, out)
    except Exception as e:
        out['warnings'].append(f'The movement could not be looked at: {e}')
    return out
`;
