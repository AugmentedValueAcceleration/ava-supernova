/**
 * Their own art, inside Blender (Blender room upgrade, Phase 4, 16 Dec 2026):
 * ava_bring_in() loads a picture or a model from the model's references/
 * folder. ONE copy, used by Headless, MCP and the pictures of their art.
 *
 * Also _ava_own_files(): a model folder has to stand on its own. A bake links
 * its textures by full path once the .blend has been saved, so a copy of the
 * folder went on reading the ORIGINAL's textures (found 16 Dec 2026, in every
 * model made so far). Links inside the folder are made relative before every
 * save, and links into the model it was copied from are pointed at its own copy.
 *
 * Needs `bpy`, `os` and ASSET_DIR in scope.
 */

// prettier-ignore
export const BLENDER_ART_PY = String.raw`
from mathutils import Vector as _AvaVector

def _ava_inside(folder, path):
    a = os.path.normcase(os.path.abspath(folder)); b = os.path.normcase(os.path.abspath(path))
    return b == a or b.startswith(a.rstrip(os.sep) + os.sep)

def _ava_own_files(asset_dir, models_dir):
    """Every file this model uses, read from its own folder and by relative link."""
    blend = bpy.data.filepath
    if not blend or os.path.normcase(os.path.dirname(os.path.abspath(blend))) != os.path.normcase(os.path.abspath(asset_dir)):
        return          # a first save makes the links relative by itself
    for kind, field in (('images', 'filepath_raw'), ('libraries', 'filepath'), ('fonts', 'filepath'),
                        ('sounds', 'filepath'), ('movieclips', 'filepath')):
        for b in getattr(bpy.data, kind, ()):
            raw = getattr(b, field, '')
            if not raw or raw == '<builtin>' or getattr(b, 'library', None) or (kind == 'images' and b.source in ('GENERATED', 'VIEWER')):
                continue
            full = os.path.abspath(bpy.path.abspath(raw))
            if not _ava_inside(asset_dir, full) and _ava_inside(models_dir, full):
                own = os.path.join(asset_dir, *os.path.relpath(full, models_dir).split(os.sep)[1:])
                if os.path.isfile(own):
                    full = own
            if _ava_inside(asset_dir, full):
                link = '//' + os.path.relpath(full, asset_dir).replace(os.sep, '/')
                if link != raw:
                    try:
                        setattr(b, field, link)
                    except Exception as e:
                        print(f'AVA: the link to {os.path.basename(full)} could not be updated: {e}')

_AVA_PICTURES = ('.png', '.jpg', '.jpeg', '.webp', '.tga', '.tif', '.tiff', '.exr', '.hdr')
_AVA_NATIVE = [False]     # Headless only: a compressed .glb needs Blender's own decoder

def ava_bring_in(file, as_guide=False):
    """Bring in something they added with "Add your art", from references/.
    A picture: returns the image, ready for an Image Texture. A model (.glb, .fbx,
    .obj): returns its objects, at the size they were made. as_guide=True is for
    building against: it stays in the .blend but out of the finished model."""
    home = os.path.join(ASSET_DIR, 'references')
    rel = str(file).replace('\\', '/')
    rel = rel.split('references/', 1)[1] if 'references/' in rel else rel
    path = os.path.normpath(os.path.join(home, rel))
    if not _ava_inside(home, path) or not os.path.isfile(path):
        have = sorted(os.path.relpath(os.path.join(d, f), home).replace(os.sep, '/') for d, _, fs in os.walk(home) for f in fs)
        same = [h for h in have if h.lower().split('/')[-1] == rel.lower()]     # an .obj sits in a folder of its own
        if len(same) == 1:
            rel = same[0]; path = os.path.join(home, *rel.split('/'))
    if not _ava_inside(home, path) or not os.path.isfile(path):
        raise ValueError(f'ava_bring_in: there is no "{file}" in their art. It has: {", ".join(have) or "nothing yet"}')
    # A picture Ava found is for looking: only to build against, never in the model itself.
    if os.path.relpath(path, home).replace(os.sep, '/').startswith('found/') and not as_guide:
        raise ValueError(f'ava_bring_in: "{file}" is a picture you found, for looking only. Use it with as_guide=True to build against; it goes into the model only if they add it themselves with Add your art.')
    ext = os.path.splitext(path)[1].lower()
    if ext in _AVA_PICTURES:
        img = bpy.data.images.load(path, check_existing=True)
        if as_guide:
            e = bpy.data.objects.new('Guide ' + os.path.basename(path), None)
            e.empty_display_type = 'IMAGE'; e.data = img
            bpy.context.scene.collection.objects.link(e)
            e.hide_render = True; e['ava_helper'] = True
        print(f'AVA_BRING_IN: picture {rel}, {img.size[0]} x {img.size[1]}')
        return img
    if ext not in ('.glb', '.gltf', '.fbx', '.obj'):
        raise ValueError(f'ava_bring_in: "{ext}" is not a picture or a model that can be brought in')
    if bpy.context.object and bpy.context.object.mode != 'OBJECT':
        bpy.ops.object.mode_set(mode='OBJECT')
    was = set(bpy.data.objects); pics = set(bpy.data.images)
    _AVA_NATIVE[0] = True
    try:
        if ext in ('.glb', '.gltf'):
            bpy.ops.import_scene.gltf(filepath=path)
        elif ext == '.obj':
            bpy.ops.wm.obj_import(filepath=path)
        elif 'fbx_import' in dir(bpy.ops.wm):
            bpy.ops.wm.fbx_import(filepath=path)
        else:
            bpy.ops.import_scene.fbx(filepath=path)
    finally:
        _AVA_NATIVE[0] = False
    new = [o for o in bpy.data.objects if o not in was]
    if not new:
        raise ValueError(f'ava_bring_in: nothing came out of {rel}')
    bpy.context.view_layer.update()
    lo = [float('inf')] * 3; hi = [float('-inf')] * 3; tris = 0
    for o in new:
        if o.type != 'MESH':
            continue
        o.data.calc_loop_triangles(); tris += len(o.data.loop_triangles)
        for c in o.bound_box:
            w = o.matrix_world @ _AvaVector(c)
            for i in range(3):
                lo[i] = min(lo[i], w[i]); hi[i] = max(hi[i], w[i])
    if as_guide:
        for o in new:
            o.hide_render = True; o['ava_helper'] = True
    size = ' x '.join(f'{hi[i] - lo[i]:.3f}' for i in range(3)) + ' m' if tris else 'no surface'
    print(f'AVA_BRING_IN: {rel}: {len(new)} objects ({", ".join(o.name for o in new[:8])}{", ..." if len(new) > 8 else ""}), {tris} triangles, {size}'
          + (', as a guide: it stays out of the finished model' if as_guide else ''))
    lost = sorted({os.path.basename(i.filepath) for i in bpy.data.images if i not in pics and i.source == 'FILE'
                   and not i.packed_file and not os.path.isfile(bpy.path.abspath(i.filepath))})
    if lost:
        print('AVA_BRING_IN: its textures did not come with it: ' + ', '.join(lost) + '. Ask them to add those pictures too')
    return new
`;
