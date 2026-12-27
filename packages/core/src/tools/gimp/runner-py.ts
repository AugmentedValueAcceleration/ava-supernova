/**
 * The Python that runs inside GIMP for design_build_image. A string so core
 * stays a single bundle; written to the OS temp folder before each run.
 * Proven on GIMP 3.2.6, 4 Nov 2026: an icon built, reopened and added to, a
 * second image joining the set, and every guard refusal confirmed.
 */
import { KIT_PY } from '../../brand/kit-py.js';
import { LOGO_PY } from './logo-py.js';
import { UI_PY } from './ui-py.js';
import { UI_SET_PY } from './ui-set-py.js';
import { UI_SCREEN_PY } from './ui-screen-py.js';

// prettier-ignore
export const GIMP_RUNNER_PY = String.raw`# Ava's GIMP runner. Started by design_build_image as:
#   gimp-console -i --batch-interpreter python-fu-eval -b "exec(open(r'runner.py').read())" --quit
# with AVA_GIMP_JOB pointing at the job file. It installs the guard, runs Ava's
# script, then saves every image she touched as .xcf, exports a PNG of each and
# builds a preview. The last line it prints is the result.
import math, sys, os, re, json, time, traceback, shutil, struct, zlib
import gi
gi.require_version('Gimp', '3.0')
gi.require_version('Gegl', '0.4')
from gi.repository import Gimp, Gegl, Gio

JOB = json.load(open(os.environ['AVA_GIMP_JOB'], encoding='utf-8'))
ASSET_DIR = os.path.realpath(JOB['assetDir'])
STARTED = time.time()
result = {'ok': False, 'files': [], 'warnings': [], 'images': [], 'report': [], 'looks': []}
${KIT_PY}

def emit():
    sys.stdout.write('\n@@AVA_RESULT@@' + json.dumps(result) + '\n')
    sys.stdout.flush()

# ── The guard ────────────────────────────────────────────────────────────────
# Same as Blender's. GIMP's own file plug-ins run in other processes and are
# not seen here, which is why the tool also refuses absolute paths in the
# script itself. A guard, not a sandbox.
_TMP = os.path.join(ASSET_DIR, '.tmp')
os.makedirs(_TMP, exist_ok=True)
import tempfile
tempfile.tempdir = _TMP
_ALLOWED = [os.path.normcase(ASSET_DIR)]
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
_WRITE_ARGS = {
    'os.remove': (0,), 'os.rmdir': (0,), 'os.mkdir': (0,), 'os.chmod': (0,),
    'os.truncate': (0,), 'os.utime': (0,), 'shutil.rmtree': (0,),
    'os.rename': (0, 1), 'shutil.move': (0, 1), 'shutil.copyfile': (1,),
    'shutil.copytree': (1,), 'os.symlink': (1,), 'os.link': (1,),
}
_WRITE_FLAGS = os.O_WRONLY | os.O_RDWR | os.O_CREAT | os.O_APPEND | os.O_TRUNC
def _refuse(why):
    raise PermissionError(f'Blocked by the Design Studio guard: {why}. '
                          f'Scripts here may only make the image and write inside its own folder (ASSET_DIR).')
def _hook(event, args):
    if event in _BLOCKED:
        _refuse(_BLOCKED[event])
    if event == 'open':
        path, mode, flags = (list(args) + [None, None, 0])[:3]
        if path is None or isinstance(path, int):
            return
        writing = (isinstance(mode, str) and any(c in mode for c in 'wax+')) or \
                  (mode is None and isinstance(flags, int) and flags & _WRITE_FLAGS)
        if writing and not _inside(path):
            _refuse(f'writing outside the folder ({os.fsdecode(path)})')
    elif event in _WRITE_ARGS:
        for i in _WRITE_ARGS[event]:
            if i < len(args) and args[i] is not None and not isinstance(args[i], int) and not _inside(args[i]):
                _refuse(f'changing files outside the folder ({os.fsdecode(args[i])})')

# GIMP opens and saves files in its own plug-in processes, which the hook above
# never sees. So its loaders and savers are wrapped: open only files in this
# work (references/ included) or the linked kit's logos; save only inside the
# work; and no running GIMP's file, eval or web procedures directly. Every
# load and save is also CHECKED: since GIMP 3.2.6 a failed save returns False
# and says nothing in headless mode, and a missing file loads as None (both
# seen on 3.2.6, 13 Dec 2026). Installed just before her script runs.
_KIT_FILES = set()
for _p in ((JOB.get('kit') or {}).get('logos') or {}).values():
    if isinstance(_p, str):
        _KIT_FILES.add(os.path.normcase(os.path.realpath(_p)))

def _gpath(f):
    try:
        return f.get_path() if hasattr(f, 'get_path') else os.fsdecode(f)
    except Exception:
        return None

def _rel(f):
    p = _gpath(f) or '?'
    try:
        r = os.path.relpath(p, ASSET_DIR).replace(os.sep, '/')
    except ValueError:
        return p
    return r[len('.stage/'):] if r.startswith('.stage/') else p if r.startswith('..') else r

def _may_open(f):
    p = _gpath(f)
    if p and (_inside(p) or os.path.normcase(os.path.realpath(p)) in _KIT_FILES):
        return
    _refuse(f'opening a file outside this work ({p}). Bring their art in with the Add your art button; it lands in references/')

def _may_save(f):
    p = _gpath(f)
    if not p or not _inside(p):
        _refuse(f'saving outside this work ({p})')

_g_load, _g_load_layer, _g_load_layers, _g_save = Gimp.file_load, Gimp.file_load_layer, Gimp.file_load_layers, Gimp.file_save
_g_lookup = Gimp.PDB.lookup_procedure

def _cannot_open(f):
    return ValueError(f'GIMP could not open {_rel(f)}: the file is missing, or it is not an image GIMP can read.')

def _file_load(mode, f):
    _may_open(f)
    img = _g_load(mode, f)
    if img is None:
        raise _cannot_open(f)
    return img

def _file_load_layer(mode, image, f):
    _may_open(f)
    lay = _g_load_layer(mode, image, f)
    if lay is None:
        raise _cannot_open(f)
    return lay

def _file_load_layers(mode, image, f):
    _may_open(f)
    lays = _g_load_layers(mode, image, f)
    if not lays:
        raise _cannot_open(f)
    return lays

def _file_save(mode, image, f, options):
    _may_save(f)
    if not _g_save(mode, image, f, options) or not os.path.exists(_gpath(f)):
        raise RuntimeError(f'GIMP could not write {_rel(f)}. Check the name ends in a type GIMP can save, such as .png, .jpg or .webp.')
    return True

_PROC_BLOCKED = re.compile(r'^(gimp-)?file-|^gimp-xcf-|^gimp-quit$|eval|^python-fu|^script-fu|^plug-in-script-fu|web-page|-(load|save|export)$')

def _lookup(self, name):
    if isinstance(name, str) and _PROC_BLOCKED.search(name):
        _refuse(f'running "{name}" directly. Open and save through ava_image, ava_place, ava_export and ava_final')
    return _g_lookup(self, name)

def _guard_method(name, write=False):
    orig = getattr(Gimp.Image, name, None)
    if orig is None:
        return
    def wrapped(self, f, *a, **k):
        (_may_save if write else _may_open)(f)
        return orig(self, f, *a, **k)
    setattr(Gimp.Image, name, wrapped)

def _install_gimp_guard():
    Gimp.file_load, Gimp.file_load_layer, Gimp.file_load_layers, Gimp.file_save = _file_load, _file_load_layer, _file_load_layers, _file_save
    Gimp.PDB.lookup_procedure = _lookup
    for n in ('import_paths_from_file', 'convert_color_profile_from_file', 'set_color_profile_from_file', 'set_simulation_profile_from_file'):
        _guard_method(n)
    _guard_method('export_path_to_file', write=True)

# ── The holding area ─────────────────────────────────────────────────────────
# Everything a run writes waits in .stage/ and is moved into place only when
# the whole run has worked, so a failed run really leaves the work as it was.
# Before this, ava_export and ava_final wrote straight away and a later error
# left their files behind while the room said nothing was saved (13 Dec 2026).
_STAGE = os.path.join(ASSET_DIR, '.stage')
_COMMITTING = os.path.join(_STAGE, '.committing')
if os.path.exists(_COMMITTING):
    result['warnings'].append('The run before this one was stopped while its files were being put in place, so some files here may be from that run and some from the one before it. Look at the work before going on.')
shutil.rmtree(_STAGE, ignore_errors=True)

def _staged(rel):
    full = os.path.join(_STAGE, rel)
    os.makedirs(os.path.dirname(full), exist_ok=True)
    return full

def _save(img, rel):
    Gimp.file_save(Gimp.RunMode.NONINTERACTIVE, img, _file(_staged(rel)), None)

def _where(rel):
    """A file of this work as it will be after this run: written this run, else saved before."""
    for base in (_STAGE, ASSET_DIR):
        full = os.path.join(base, rel)
        if os.path.exists(full):
            return full
    return None

def _out_name(filename):
    filename = str(filename)
    parts = filename.replace('\\', '/').split('/')
    if len(parts) > 1 and all(re.fullmatch(r'[\w-][\w .@-]*', p) for p in parts):
        # A folder of her own: the file still goes where exports and finals live.
        result['warnings'].append(f'"{filename}": files go in one folder, so it is called "{parts[-1]}".')
        filename = parts[-1]
    if not filename or os.path.basename(filename) != filename or filename in ('.', '..'):
        raise ValueError(f'"{filename}" is not a file name. Give the name only, like "icon-64.png".')
    return filename

def _commit():
    """Move this run's files into place. Only called once everything worked."""
    open(_COMMITTING, 'w').close()
    vdir = os.path.join(ASSET_DIR, 'versions')
    stamp = time.strftime('%Y%m%d-%H%M%S')
    finals = None
    for root, _dirs, files in os.walk(_STAGE):
        for fn in files:
            src = os.path.join(root, fn)
            rel = os.path.relpath(src, _STAGE)
            if rel in ('.committing', 'finals.json'):
                if rel == 'finals.json':
                    finals = src
                continue
            dst = os.path.join(ASSET_DIR, rel)
            if os.sep not in rel and fn.endswith('.xcf') and os.path.exists(dst):   # keep the last 5 versions
                os.makedirs(vdir, exist_ok=True)
                shutil.copy2(dst, os.path.join(vdir, f'{fn[:-4]}.{stamp}.xcf'))
                old = sorted(f for f in os.listdir(vdir) if f.startswith(fn[:-4] + '.'))
                for f in old[:-5]:
                    os.remove(os.path.join(vdir, f))
            os.makedirs(os.path.dirname(dst), exist_ok=True)
            os.replace(src, dst)
    if finals:   # last, so a run that fails part-way can't add a final
        os.replace(finals, os.path.join(ASSET_DIR, 'finals.json'))
    shutil.rmtree(_STAGE, ignore_errors=True)

# ── The words people reach for ───────────────────────────────────────────────
# layer.left, layer.width, image.layers: GIMP 2's names, and the natural ones.
# GIMP 3 has only get_ calls, and each guess cost a whole run (25 Dec 2026), so
# they simply work here.
for _c, _words in ((Gimp.Item, {'name': (lambda o: o.get_name(), lambda o, v: o.set_name(v)),
                                'visible': (lambda o: o.get_visible(), lambda o, v: o.set_visible(v))}),
                   (Gimp.Drawable, {'width': (lambda o: o.get_width(), None), 'height': (lambda o: o.get_height(), None),
                                    'left': (lambda o: o.get_offsets()[1], None), 'top': (lambda o: o.get_offsets()[2], None),
                                    'offsets': (lambda o: tuple(o.get_offsets()[1:3]), None)}),
                   (Gimp.Layer, {'opacity': (lambda o: o.get_opacity(), lambda o, v: o.set_opacity(_opacity(v)))}),
                   (Gimp.Image, {'width': (lambda o: o.get_width(), None), 'height': (lambda o: o.get_height(), None),
                                 'layers': (lambda o: o.get_layers(), None)})):
    for _w, (_get, _set) in _words.items():
        if not hasattr(_c, _w):
            setattr(_c, _w, property(_get, _set))
_not_found = []   # what ava_find looked for in vain, for the error if it mattered

# ── Helpers ──────────────────────────────────────────────────────────────────
_open = {}   # name -> Gimp.Image she touched this run
_placed = []  # files brought in with ava_place, for the making record
result['fonts'] = {}
# The fonts Ava brings (our-fonts.ts), and GIMP's own names for them: it calls
# our Bitter SemiBold "Bitter Thin SemiBold".
_OURS = JOB.get('fonts') or []
_NICE = {o['gimp']: o['name'] for o in _OURS}
_typed_ours = set()   # hers, in words the person could retype

def _file(path):
    return Gio.File.new_for_path(path)

def _fonts_in(img):
    """Every font used by a text layer in the saved image, inside groups too:
    hers or ones the person typed by hand. For the making record."""
    found = set()
    def walk(layers):
        for l in layers:
            try:
                if l.is_group():
                    walk(l.get_children())
                elif l.is_vector_layer() and l.get_parasite('ava-curved-text') is not None:
                    found.add(json.loads(bytes(l.get_parasite('ava-curved-text').get_data()).decode('utf-8'))['font'])
                elif l.is_text_layer():
                    t = l if hasattr(l, 'get_font') else Gimp.Item.get_by_id(l.get_id())
                    n = t.get_font().get_name()
                    found.add(_NICE.get(n, n))
                    if n in _NICE:
                        _typed_ours.add(n)
            except Exception:
                found.add('?')
    walk(img.get_layers())
    return sorted(found)

def _safe_name(name):
    n = ''.join(c if c.isalnum() or c in '-_' else '-' for c in str(name))
    while '--' in n:
        n = n.replace('--', '-')
    n = n.strip('-')
    if not n:
        raise ValueError('an image needs a name')
    return n

def ava_image(name=None, width=1024, height=1024):
    """The image called 'name' in this piece of work: opens its saved .xcf —
    including anything the person changed by hand in GIMP — or makes a new
    transparent one the first time. With no name, the work's only image, or the
    one named after the work. Call once per image; a set is several names.
    Everything you touch is saved and exported after your script. Each run is a
    new GIMP: this is the only way to reach saved work."""
    saved = sorted(f[:-4] for f in os.listdir(ASSET_DIR) if f.endswith('.xcf'))
    if name is None:
        name = saved[0] if len(saved) == 1 else JOB.get('name') or 'image'
    name = _safe_name(name)
    if name in _open:
        return _open[name]
    # One piece of work splitting into two files cost her eight runs: a name
    # that differs only in case or punctuation is the same image.
    same = [s for s in saved if s.lower().replace('-', '') == name.lower().replace('-', '')]
    if same:
        name = same[0]
    if name in _open:
        return _open[name]
    xcf = os.path.join(ASSET_DIR, name + '.xcf')
    if os.path.exists(xcf):
        img = Gimp.file_load(Gimp.RunMode.NONINTERACTIVE, _file(xcf))
    else:
        img = Gimp.Image.new(width, height, Gimp.ImageBaseType.RGB)
        if saved:
            result['warnings'].append(f'ava_image("{name}") started a NEW image. This work already has: {saved}. If this is a new piece of the set, carry on; if you meant one of those, use its exact name.')
    _open[name] = img
    return img

def ava_layer(image, name='Layer', fill=None, mode=None, opacity=None):
    """A new transparent layer the size of the image, on top. fill = a colour
    like '#f0a24b' floods it. mode = how it blends with what is under it, e.g.
    'multiply', 'screen', 'overlay', 'soft light' (see ava_mode); opacity 0-100."""
    w, h = image.get_width(), image.get_height()
    lay = Gimp.Layer.new(image, name, w, h, Gimp.ImageType.RGBA_IMAGE, 100, Gimp.LayerMode.NORMAL)
    image.insert_layer(lay, None, 0)
    if fill:
        Gimp.context_set_foreground(Gegl.Color.new(fill))
        lay.fill(Gimp.FillType.FOREGROUND)
    ava_mode(lay, mode, opacity)
    return lay

# ── Blend modes ──────────────────────────────────────────────────────────────
# The words people use, mapped to GIMP 3.2's modes (all checked on 3.2.6, 14 Dec
# 2026). The *_LEGACY ones are left out: they are GIMP 2's maths.
_MODE_WORDS = {'normal': 'NORMAL', 'multiply': 'MULTIPLY', 'screen': 'SCREEN', 'overlay': 'OVERLAY',
               'soft light': 'SOFTLIGHT', 'hard light': 'HARDLIGHT', 'add': 'ADDITION', 'addition': 'ADDITION',
               'subtract': 'SUBTRACT', 'darken': 'DARKEN_ONLY', 'lighten': 'LIGHTEN_ONLY', 'difference': 'DIFFERENCE',
               'exclusion': 'EXCLUSION', 'dodge': 'DODGE', 'burn': 'BURN', 'linear light': 'LINEAR_LIGHT',
               'vivid light': 'VIVID_LIGHT', 'pin light': 'PIN_LIGHT', 'hard mix': 'HARD_MIX', 'linear burn': 'LINEAR_BURN',
               'divide': 'DIVIDE', 'grain extract': 'GRAIN_EXTRACT', 'grain merge': 'GRAIN_MERGE',
               'colour': 'HSL_COLOR', 'color': 'HSL_COLOR', 'hue': 'LCH_HUE', 'saturation': 'HSV_SATURATION',
               'luminosity': 'LUMINANCE', 'luminance': 'LUMINANCE', 'pass through': 'PASS_THROUGH'}
_MODES = {k.replace(' ', ''): getattr(Gimp.LayerMode, v) for k, v in _MODE_WORDS.items() if hasattr(Gimp.LayerMode, v)}

def _mode(mode, layer):
    m = _MODES.get(re.sub(r'[\s_-]', '', str(mode).lower()))
    if m is None:
        raise ValueError(f'No blend mode called "{mode}". Modes: {", ".join(sorted(set(_MODE_WORDS) - {"color", "addition", "luminance"}))}.')
    if m == Gimp.LayerMode.PASS_THROUGH and not layer.is_group():
        # On one layer it could only ever mean Normal, so it is not worth a failed run.
        result['warnings'].append(f'"pass through" is only for groups, so "{layer.get_name()}" was left as Normal. To let several layers blend on their own, put them in one: ava_group(image, "Glow", ["Layer A", "Layer B"], mode="pass through").')
        return Gimp.LayerMode.NORMAL
    return m

def _opacity(op):
    op = float(op)
    if 0 < op <= 1:
        raise ValueError(f'opacity is 0-100, so {op:g} would be invisible. Did you mean {op * 100:g}?')
    if not 0 <= op <= 100:
        raise ValueError(f'opacity is 0-100, not {op:g}.')
    return op

def ava_mode(layer, mode=None, opacity=None):
    """Change how a layer (or group) blends with what is under it, and/or its
    opacity (0-100). Modes: normal, multiply (darkens: shadows, ink), screen
    (lightens: glows), overlay and soft light (contrast, texture), add, darken,
    lighten, difference, dodge, burn, colour, hue, saturation, luminosity, and
    more; "pass through" for groups. Only what you give changes."""
    if mode is not None:
        layer.set_mode(_mode(mode, layer))
    if opacity is not None:
        layer.set_opacity(_opacity(opacity))
    return layer

# ── Groups ───────────────────────────────────────────────────────────────────
# A group is a folder in GIMP's Layers panel. An effect on a group covers all of
# it, so one shadow sits under a whole badge (checked on 3.2.6, 14 Dec 2026: it
# survives save and reopen, and the group's size follows what is in it).
def _within(item, group):
    """True if item is group itself or anywhere inside it."""
    while item is not None:
        if item.get_id() == group.get_id():
            return True
        item = item.get_parent()
    return False

def ava_group(image, name='Group', layers=None, mode=None, opacity=None):
    """Put layers in a group, keeping their order; the group takes the place of
    the top one. layers = names or layers; none makes an empty group on top.
    Add more with ava_move(layer, into=group). Effects (ava_filter), masks
    (ava_mask), modes and opacity on the group cover everything in it."""
    items = [_named(image, l) for l in (layers or [])]
    order = {l.get_id(): i for i, l in enumerate(_all_layers(image.get_layers()))}
    items = sorted({l.get_id(): l for l in items}.values(), key=lambda l: order[l.get_id()])
    g = Gimp.GroupLayer.new(image, name)
    if items:
        image.insert_layer(g, items[0].get_parent(), image.get_item_position(items[0]))
    else:
        image.insert_layer(g, None, 0)
    for i, l in enumerate(items):
        image.reorder_item(l, g, i)
    g.set_name(name)
    ava_mode(g, mode, opacity)
    return g

def ava_place(image, path, name=None):
    """Bring an image file into 'image' as a new layer — a Blender render, a
    generated reference, another piece of the set. 'path' inside ASSET_DIR."""
    full = path if os.path.isabs(path) else (_where(path) or os.path.join(ASSET_DIR, path))
    # A picture she found is for looking (plan G2): it goes into the work only
    # if they bring it in with Add your art, which is their say-so.
    if os.path.normcase(os.path.abspath(full)).startswith(os.path.normcase(os.path.abspath(os.path.join(ASSET_DIR, 'references', 'found'))) + os.sep):
        raise PermissionError('A picture you found is for looking, not for putting into the work: compare with ava_show(image, on="references/found/...") instead. '
                              'If they want it in the work, they add it with Add your art.')
    lay = Gimp.file_load_layer(Gimp.RunMode.NONINTERACTIVE, image, _file(full))
    # The making record lists what was brought in. A kit logo is named by KIT.
    inside = os.path.normcase(os.path.abspath(full)).startswith(os.path.normcase(os.path.abspath(ASSET_DIR)) + os.sep)
    rel = os.path.relpath(full, ASSET_DIR).replace(os.sep, '/') if inside else os.path.basename(full)
    if rel not in _placed:
        _placed.append(rel)
    if name:
        lay.set_name(name)
    image.insert_layer(lay, None, 0)
    return lay

# Effects stay LIVE (13 Dec 2026, his call): a named, non-destructive filter on
# the layer, saved in the .xcf, which the person can change in GIMP and she can
# change in one small step next run. Seen on 3.2.6: a live shadow spreads past
# the layer's edge, survives save and reopen, and text stays editable under it.
_EFFECT_NAMES = {'dropshadow': 'Shadow', 'gaussian-blur': 'Blur', 'color-overlay': 'Colour', 'long-shadow': 'Long shadow'}

def _set_props(f, op, props):
    cfg = f.get_config()
    names = [p.name for p in cfg.list_properties()]
    props = {k.replace('_', '-'): v for k, v in props.items()}
    if 'std-dev-x' in names and 'radius' not in names:   # a blur has two sizes, and one word for both
        for word in ('radius', 'size', 'std-dev'):
            if word in props:
                r = props.pop(word)
                props = {'std-dev-x': r, 'std-dev-y': r, **props}
    for k, v in props.items():
        if k not in names:
            raise ValueError(f'"{op}" has no setting "{k}". Its settings: {names}.')
        if isinstance(v, str) and v.startswith('#'):
            v = Gegl.Color.new(v)
        # Out of range, GIMP keeps the old value and only mutters: the effect then does nothing.
        spec = next(p for p in cfg.list_properties() if p.name == k)
        low, high = getattr(spec, 'minimum', None), getattr(spec, 'maximum', None)
        if k == 'opacity' and isinstance(v, (int, float)) and isinstance(high, (int, float)) and high <= 2 and high < v <= 100:
            v = v / 100   # said as a percentage
        if isinstance(v, (int, float)) and not isinstance(v, bool) and isinstance(low, (int, float)) and isinstance(high, (int, float)) and not low <= v <= high:
            raise ValueError(f'"{k}" of "{op}" goes from {low:g} to {high:g}, so {v:g} is not possible.')
        cfg.set_property(k, v)
    f.update()

_FILTER_WORDS = {w: 'gegl:gaussian-blur' for w in ('gauss', 'gaussian', 'blur', 'gauss-blur')}
_FILTER_WORDS.update({w: 'gegl:dropshadow' for w in ('drop-shadow', 'shadow')})

def ava_filter(layer, op, name=None, apply=False, **props):
    """An effect on a layer, e.g. ava_filter(lay, 'gegl:dropshadow', x=4.0, y=4.0,
    radius=8.0). It stays EDITABLE: a named, live effect the person can change in
    GIMP, and you can change next run with ava_effect. apply=True bakes it into
    the pixels instead, only when a next step needs those pixels. Underscores in
    setting names become dashes."""
    if apply:
        _pixels(layer, 'apply=True')
    op = _FILTER_WORDS.get(op.split(':')[-1].lower().replace('_', '-').replace(' ', '-'), op)
    if ':' not in op and 'gegl:' + op in Gimp.DrawableFilter.operation_get_available():
        op = 'gegl:' + op
    short = op.split(':')[-1]
    base = name or _EFFECT_NAMES.get(short) or short.replace('-', ' ').capitalize()
    taken = {f.get_name() for f in layer.get_filters()}
    label, i = base, 2
    while label in taken:
        label, i = f'{base} {i}', i + 1
    try:
        f = Gimp.DrawableFilter.new(layer, op, label)
    except TypeError:
        key = short[:4]
        near = [o for o in Gimp.DrawableFilter.operation_get_available() if key in o][:12]
        raise ValueError(f'There is no filter called "{op}". Close matches: {near}. design_api_lookup("filters") lists them all, and design_api_lookup("{op}") shows the settings of one.')
    _set_props(f, op, props)
    if apply:
        layer.merge_filter(f)
    else:
        layer.append_filter(f)
    return layer

def _effect(layer, name):
    fs = layer.get_filters()
    for f in fs:
        if f.get_name() == name:
            return f
    raise ValueError(f'"{layer.get_name()}" has no effect called "{name}". Its effects: {[f.get_name() for f in fs] or "none"}.')

def ava_effects(layer):
    """The live effects on a layer, newest (top of the stack) first, as GIMP lists
    them: (name, filter, on)."""
    return [(f.get_name(), f.get_operation_name(), f.get_visible()) for f in layer.get_filters()]

def ava_effect(layer, name, **props):
    """Change an effect already on a layer, e.g. ava_effect(lay, 'Shadow',
    radius=4.0, opacity=0.4) for a softer shadow. Only what you name changes."""
    f = _effect(layer, name)
    _set_props(f, f.get_operation_name(), props)
    return layer

def ava_effect_off(layer, name):
    """Switch an effect off without losing it; ava_effect_on brings it back."""
    _effect(layer, name).set_visible(False)
    return layer

def ava_effect_on(layer, name):
    """Show an effect again after ava_effect_off."""
    _effect(layer, name).set_visible(True)
    return layer

def ava_effect_remove(layer, name):
    """Take an effect off the layer for good."""
    _effect(layer, name).delete()
    return layer

def ava_find(image, name):
    """The layer or group called 'name' in an image, inside groups too, e.g. to
    change its effects. None if there isn't one, so "if ava_find(img, 'Old'):" works."""
    try:
        return _named(image, name)
    except ValueError as e:
        _not_found.append(str(e))
        return None

# SVG and PDF keep the layers apart instead of flattening, so vector shapes stay
# shapes. Seen on 3.2.6 (13 Dec 2026): a vector layer becomes a real <path>,
# a text layer a <text> naming its font, hidden layers are left out, and
# anything else (painted layers, any layer with an effect) becomes an embedded
# picture. Scaling the image turns text into pictures, and SVG has no blend
# modes, so both are handled here rather than left to surprise anyone.
_VECTOR_EXT = ('.svg', '.pdf')

def _all_layers(layers):
    for l in layers:
        yield l
        if l.is_group():
            yield from _all_layers(l.get_children())

def _is_shape(l):
    return l.is_vector_layer() and not l.is_rasterized()

def _shown(layers):
    """The layers really seen: visible, inside visible groups."""
    for l in layers:
        if l.get_visible():
            yield l
            if l.is_group():
                yield from _shown(l.get_children())

def _bake_for_vector(img):
    """SVG and PDF leave out masks and a group's own effects, so the shape comes
    out whole (seen on 3.2.6, 14 Dec 2026). Turn those parts into pictures of how
    they really look, so the file matches the image. Returns why, by name."""
    why = {}
    def walk(layers):
        for l in list(layers):
            if not l.get_visible():
                continue
            if l.is_group():
                if l.get_filters() or l.get_mask() is not None:
                    merged = l.merge()
                    if merged.get_mask() is not None:
                        merged.remove_mask(Gimp.MaskApplyMode.APPLY)
                    why[merged.get_name()] = 'its group has an effect or a mask'
                else:
                    walk(l.get_children())
            elif l.get_mask() is not None:
                if l.get_apply_mask():
                    l.remove_mask(Gimp.MaskApplyMode.APPLY)
                    why[l.get_name()] = 'it has a mask'
                else:
                    l.remove_mask(Gimp.MaskApplyMode.DISCARD)
    walk(img.get_layers())
    return why

def _letters_path(img, t):
    """The letters of a text layer as a path, or None when its words were resized
    or painted on after typing: GIMP still calls it text, but it is pixels."""
    try:
        return Gimp.Path.new_from_text_layer(img, t)
    except TypeError:
        return None

def _text_to_outlines(img, why):
    """Swap each visible text layer for a vector shape of its letters, so the
    SVG looks the same on a computer without the font. Effects stay on text."""
    for t in [l for l in _all_layers(img.get_layers()) if l.is_text_layer() and l.get_visible()]:
        if t.get_filters():
            continue   # it becomes a picture either way
        path = _letters_path(img, t)
        if path is None:
            flat = Gimp.Layer.new(img, t.get_name(), t.get_width(), t.get_height(), Gimp.ImageType.RGBA_IMAGE, t.get_opacity(), t.get_mode())
            img.insert_layer(flat, t.get_parent(), img.get_item_position(t))
            _, ox, oy = t.get_offsets()
            flat.set_offsets(ox, oy)
            area = Gegl.Rectangle.new(0, 0, t.get_width(), t.get_height())
            flat.get_buffer().set(area, "R'G'B'A u8", bytes(t.get_buffer().get(area, 1.0, "R'G'B'A u8", Gegl.AbyssPolicy.NONE)))
            flat.update(0, 0, t.get_width(), t.get_height())
            why[t.get_name()] = 'its words were resized or painted on after typing, which turns them into a picture: type them again at the right size'
            img.remove_layer(t)
            continue
        img.insert_path(path, None, 0)
        path.set_name(t.get_name())
        v = Gimp.VectorLayer.new(img, path)
        img.insert_layer(v, t.get_parent(), img.get_item_position(t))
        v.set_fill_color(t.get_color())
        v.set_enable_fill(True)
        v.set_enable_stroke(False)
        v.refresh()
        v.set_name(t.get_name())
        v.set_opacity(t.get_opacity())
        v.set_mode(t.get_mode())
        img.remove_layer(t)

def _vector_notes(img, rel, why=None):
    """What the file really holds, so nobody is told 'SVG' about a picture."""
    why = why or {}
    seen = list(_shown(img.get_layers()))
    shown = [l for l in seen if not l.is_group()]
    pictures, modes = [], []
    for l in seen:
        if l.get_mode().value_nick not in ('normal', 'pass-through'):
            modes.append(f'"{l.get_name()}" ({l.get_mode().value_nick})')
    for l in shown:
        if l.get_filters():
            pictures.append(f'"{l.get_name()}" (it has an effect)')
        elif l.get_name() in why:
            pictures.append(f'"{l.get_name()}" ({why[l.get_name()]})')
        elif not (_is_shape(l) or l.is_text_layer()):
            pictures.append(f'"{l.get_name()}"')
    if modes and rel.endswith('.svg'):
        result['warnings'].append(f'{rel}: SVG has no blend modes, so {", ".join(modes)} show as Normal there. Check it looks right, or keep this piece as PNG.')
    if pictures:
        kind = 'all pictures' if len(pictures) == len(shown) else 'pictures inside it'
        result['warnings'].append(f'{rel} has {kind}, not shapes: {", ".join(pictures)}. Those parts look right at this size but go soft when enlarged. Draw them with ava_shape to keep them sharp.')

def _write_out(image, rel, size, quality=None, lossless=False, sizes=None):
    filename = os.path.basename(rel)
    _visible(image)
    copy = image.duplicate()
    low = filename.lower()
    if low.endswith(_VECTOR_EXT):
        if quality is not None or lossless or sizes is not None:
            copy.delete()
            raise ValueError('quality=, lossless= and sizes= are for picture files (.webp, .avif, .ico); an SVG or PDF keeps its shapes as they are.')
        if low.endswith('.pdf') and size:
            copy.delete()
            raise ValueError("A PDF keeps the image's own size, because resizing turns text and shapes into pictures. Leave out size=, or export a PNG at that size.")
        why = _bake_for_vector(copy)
        # SVG text is always outlines: GIMP 3.2.6 writes a <text> with the layer's top
        # as its baseline, so it lands too high, and it needs the font installed.
        if low.endswith('.svg'):
            _text_to_outlines(copy, why)
        _vector_notes(copy, rel, why)
        _save(copy, rel)
        copy.delete()
        if low.endswith('.svg'):   # size it in pixels, not GIMP's inches: the drawing itself is never resized
            w, h = (int(size[0]), int(size[1])) if size else (image.get_width(), image.get_height())
            full = _staged(rel)
            with open(full, encoding='utf-8') as fh:
                svg = fh.read()
            head = re.search(r'<svg\b[^>]*>', svg)
            if head:
                tag = re.sub(r'\swidth="[^"]*"', f' width="{w}"', head.group(0), count=1)
                tag = re.sub(r'\sheight="[^"]*"', f' height="{h}"', tag, count=1)
                svg = svg[:head.start()] + tag + svg[head.end():]
                with open(full, 'w', encoding='utf-8') as fh:
                    fh.write(svg)
        return
    if quality is not None or lossless:
        if not low.endswith(_QUALITY_EXT):
            copy.delete()
            raise ValueError('quality= and lossless= are for .webp and .avif. PNG, GIF and ICO are always lossless.')
    if sizes is not None and not low.endswith('.ico'):
        copy.delete()
        raise ValueError('sizes= is for .ico, which holds several sizes in one file. For one exact size, use size=(w, h).')
    if low.endswith('.psd'):
        # Layered, for people who work in Photoshop. Seen on 3.2.6 (14 Dec 2026):
        # groups stay groups, effects are baked in, and text becomes pixels.
        lost = [l.get_name() for l in _all_layers(copy.get_layers()) if l.is_text_layer()]
        if lost:
            result['warnings'].append(f'{rel}: text in a PSD is pixels, so {", ".join(lost[:6])} can\'t be retyped there; effects are baked in too. The .xcf keeps them editable.')
        if size:
            _scale(copy, image, int(size[0]), int(size[1]))
        _save(copy, rel)
        copy.delete()
        return
    _flat(copy)
    if low.endswith('.ico'):
        copy.delete()
        _write_ico(image, rel, size, sizes)
        return
    if size:
        _scale(copy, image, int(size[0]), int(size[1]))
    _palette_look(copy, image, keep_indexed=low.endswith(('.png', '.gif')))
    if low.endswith('.gif'):
        lay = copy.get_layers()[0]
        if lay.has_alpha() and lay.histogram(Gimp.HistogramChannel.ALPHA, 1 / 255, 254 / 255)[6] > 0.001:
            result['warnings'].append(f'{rel}: GIF transparency is on or off, so soft edges get a hard rim. Use PNG or WebP where soft edges matter.')
    if quality is not None or lossless:
        q = float(quality if quality is not None else 100)
        if not 0 <= q <= 100:
            copy.delete()
            raise ValueError(f'quality is 0-100, not {q:g}.')
        if low.endswith('.webp'):
            _export_with(copy, rel, 'file-webp-export', lossless=bool(lossless), quality=q, **({'alpha-quality': 100.0} if lossless else {}))
        else:
            _export_with(copy, rel, 'file-heif-av1-export', lossless=bool(lossless), quality=int(round(q)))
    else:
        _save(copy, rel)
    copy.delete()

_QUALITY_EXT = ('.webp', '.avif')

def _flat(img):
    """Merge what shows into one layer and drop the hidden ones, so the copy
    is exactly that one layer (merging leaves hidden layers behind)."""
    merged = img.merge_visible_layers(Gimp.MergeType.CLIP_TO_IMAGE)
    for l in img.get_layers():
        if l.get_id() != merged.get_id():
            img.remove_layer(l)
    return merged
ICO_SIZES = (16, 24, 32, 48, 64, 128, 256)

def _export_with(img, rel, proc, **props):
    """Save with an exporter's own settings (quality, lossless). GIMP's file
    procedures are refused to scripts; this is the one checked way in."""
    f = _file(_staged(rel))
    _may_save(f)
    p = _g_lookup(Gimp.get_pdb(), proc)
    if p is None:
        raise RuntimeError(f'This GIMP has no exporter for {os.path.splitext(rel)[1]}.')
    cfg = p.create_config()
    cfg.set_property('run-mode', Gimp.RunMode.NONINTERACTIVE)
    cfg.set_property('image', img)
    cfg.set_property('file', f)
    for k, v in props.items():
        cfg.set_property(k.replace('_', '-'), v)
    r = p.run(cfg)
    if r.index(0) != Gimp.PDBStatusType.SUCCESS or not os.path.exists(_gpath(f)):
        raise RuntimeError(f'GIMP could not write {_rel(f)}.')

def _scale(img, src, w, h):
    """Scale for export: hard pixels for pixel art, smooth otherwise."""
    pixel = _pixel_info(src) is not None
    if pixel:
        W, H = src.get_width(), src.get_height()
        if w % W or h % H or w // W != h // H:
            result['warnings'].append(f'{w}×{h} is not a whole-number multiple of the {W}×{H} pixel art, so some pixels come out wider than others. Use {W * 2}×{H * 2}, {W * 4}×{H * 4} and so on.')
    Gimp.context_set_interpolation(Gimp.InterpolationType.NONE if pixel else Gimp.InterpolationType.CUBIC)
    big = max(img.get_width(), img.get_height())
    img.scale(w, h)
    Gimp.context_set_interpolation(Gimp.InterpolationType.CUBIC)
    if _crisp[0] and not pixel and max(w, h) <= 64 and big >= 4 * max(w, h):
        for l in img.get_layers():
            ava_filter(l, 'gegl:unsharp-mask', apply=True, std_dev=0.6, scale=0.45)

def _write_ico(image, rel, size, sizes, pick=None):
    """One .ico holding every size (seen on 3.2.6: one layer per size, up to
    256). Each size is drawn from the full image and centred if not square."""
    if size:
        raise ValueError('An .ico holds several sizes: give sizes=(16, 32, 48, 256), not size=.')
    W, H = image.get_width(), image.get_height()
    want = sorted({int(s) for s in (sizes or [s for s in ICO_SIZES if s <= max(W, H)] or [16])})
    if any(s < 1 or s > 256 for s in want):
        raise ValueError('ICO sizes are 1 to 256 pixels.')
    big = max(want)
    ico = Gimp.Image.new(big, big, Gimp.ImageBaseType.RGB)
    for s in reversed(want):
        src = pick(s) if pick else image
        c = src.duplicate()
        _visible(c)
        _flat(c)
        sw, sh = src.get_width(), src.get_height()
        k = s / max(sw, sh)
        w, h = max(1, round(sw * k)), max(1, round(sh * k))
        if (w, h) != (sw, sh):
            _scale(c, src, w, h)
        c.resize(s, s, (s - w) // 2, (s - h) // 2)
        lay = c.get_layers()[0]
        lay.resize_to_image_size()
        _palette_look(c, src, keep_indexed=False)
        lay = c.get_layers()[0]
        new = Gimp.Layer.new_from_drawable(lay, ico)
        ico.insert_layer(new, None, 0)
        new.set_offsets(0, 0)
        new.set_name(f'{s}x{s}')
        c.delete()
    if any(s > max(W, H) for s in want) and _pixel_info(image) is None:
        result['warnings'].append(f'{rel}: the image is {W}×{H}, so the {[s for s in want if s > max(W, H)]} sizes are enlarged and may look soft.')
    _save(ico, rel)
    ico.delete()

# ── Pixel art ────────────────────────────────────────────────────────────────
# Kept on the image itself (a note saved in the .xcf), so every later run and
# every export stays hard-edged without her having to remember it.
_PIXEL_NOTE = 'ava-pixel-art'

def _pixel_info(image):
    try:
        p = image.get_parasite(_PIXEL_NOTE)
        return json.loads(bytes(p.get_data()).decode('utf-8')) if p is not None else None
    except Exception:
        return None

def _palette_colours(palette):
    if palette is None or isinstance(palette, int):
        return None
    if palette == 'kit':
        if not KIT:
            raise ValueError('There is no brand kit for this project, so palette="kit" has nothing to use. Ask them whether to link one, or give the colours.')
        return [str(c) for c in KIT._need()['palette'].values()]
    cols = [str(c) for c in palette]
    if not cols or not all(re.fullmatch(r'#[0-9a-fA-F]{6}', c) for c in cols):
        raise ValueError('palette is a number of colours (2-256), "kit", or a list of "#RRGGBB" colours.')
    return cols

def ava_pixel_art(image, on=True, palette=None, dither=False):
    """Make this image PIXEL ART, from now on and in every later run: shapes,
    strokes and text get hard edges (no smoothing), exports scale by whole
    pixels (nearest neighbour), and the look is held to a palette if you give
    one: a number of colours (e.g. 16), "kit" for the brand kit's colours, or a
    list of "#RRGGBB". dither=True mixes colours in a pattern where a palette
    is short of a shade. The .xcf keeps full colour, so the palette can change.
    on=False turns it off."""
    if not on:
        image.detach_parasite(_PIXEL_NOTE)
        return image
    if isinstance(palette, int) and not 2 <= palette <= 256:
        raise ValueError('A palette is 2 to 256 colours.')
    _palette_colours(palette)   # checked now, not at export
    note = json.dumps({'palette': palette, 'dither': bool(dither)}).encode('utf-8')
    image.attach_parasite(Gimp.Parasite.new(_PIXEL_NOTE, Gimp.PARASITE_PERSISTENT, list(note)))
    return image

def _smooth(image):
    """Antialiasing follows the image: off for pixel art."""
    Gimp.context_set_antialias(_pixel_info(image) is None)

def _palette_look(copy, image, keep_indexed):
    """Hold a flattened copy to the image's pixel-art palette, if it has one."""
    info = _pixel_info(image)
    if not info or info.get('palette') is None:
        return
    dither = Gimp.ConvertDitherType.FS if info.get('dither') else Gimp.ConvertDitherType.NONE
    cols = _palette_colours(info['palette'])
    if cols is None:
        copy.convert_indexed(dither, Gimp.ConvertPaletteType.GENERATE, int(info['palette']), False, True, '')
    else:
        pal = Gimp.Palette.new(f'ava-{os.getpid()}-{time.time_ns()}')
        try:
            for c in cols:
                pal.add_entry(c, Gegl.Color.new(c))
            copy.convert_indexed(dither, Gimp.ConvertPaletteType.CUSTOM, 0, False, True, pal.get_name())
        finally:
            pal.delete()
    if not keep_indexed:
        copy.convert_rgb()

# ── Sprite sheets ────────────────────────────────────────────────────────────
def _frame_image(f):
    if isinstance(f, Gimp.Image):
        return f
    if isinstance(f, str) and os.path.splitext(f)[1]:
        return Gimp.file_load(Gimp.RunMode.NONINTERACTIVE, _file(_path(f)))
    name = _safe_name(f)
    if name not in _open and name not in ava_images():
        raise ValueError(f'No image called "{f}". Images here: {ava_images()}. A frame is an image name, an image, or a file like exports/walk-1.png.')
    return ava_image(name)

def ava_sheet(frames, filename, cols=None, padding=0, cell=None, final=False):
    """Pack frames into one sprite sheet plus a JSON map of where each sits
    (the TexturePacker "hash" layout that Phaser, PixiJS, Godot and Unity
    importers read). frames = a list of image names, images or files in the
    work, in order; or ONE image, whose visible top-level layers become the
    frames, bottom layer first (as GIMP plays animations). cols = frames per row (default: near square);
    padding = empty pixels round each cell; cell = (w, h), default the largest
    frame; each frame is centred in its cell. filename ends .png or .webp
    (lossless). final=True makes it a finished file, as ava_final does."""
    filename = _out_name(filename)
    low = filename.lower()
    if not low.endswith(('.png', '.webp')):
        raise ValueError('A sprite sheet is .png or .webp: both keep every pixel exact.')
    padding = int(padding)
    flats, names, owners = [], [], []
    if isinstance(frames, Gimp.Image):
        src = frames
        tops = [l for l in reversed(src.get_layers()) if l.get_visible()]   # GIMP's own order: bottom layer is frame 1
        if len(tops) < 2:
            raise ValueError('That image has fewer than two visible layers to use as frames. Give a list of images instead.')
        for i, lay in enumerate(tops):
            c = src.duplicate()
            for j, l in enumerate(c.get_layers()):
                l.set_visible(l.get_visible() and j == src.get_item_position(lay))
            flats.append((c, c.merge_visible_layers(Gimp.MergeType.CLIP_TO_IMAGE)))
            names.append(lay.get_name())
            owners.append(src)
    else:
        if not frames:
            raise ValueError('Give the frames: a list of image names, images or files.')
        for f in frames:
            img = _frame_image(f)
            c = img.duplicate()
            _visible(c)
            flats.append((c, c.merge_visible_layers(Gimp.MergeType.CLIP_TO_IMAGE)))
            names.append(f if isinstance(f, str) else next((n for n, o in _open.items() if o == img), f'frame-{len(names) + 1}'))
            owners.append(img)
    names = [os.path.splitext(os.path.basename(str(n)))[0] for n in names]
    seen = {}
    for i, n in enumerate(names):
        if n in seen:
            seen[n] += 1
            names[i] = f'{n}-{seen[n]}'
        else:
            seen[n] = 1
    cw, ch = (int(cell[0]), int(cell[1])) if cell else (max(c.get_width() for c, _ in flats), max(c.get_height() for c, _ in flats))
    too_big = [names[i] for i, (c, _) in enumerate(flats) if c.get_width() > cw or c.get_height() > ch]
    if too_big:
        for c, _ in flats:
            c.delete()
        raise ValueError(f'{too_big} are larger than the {cw}×{ch} cell. Leave out cell= to fit the largest, or make those frames smaller.')
    n = len(flats)
    cols = int(cols) if cols else max(1, int(n ** 0.5 + 0.999))
    rows = (n + cols - 1) // cols
    W, H = padding + cols * (cw + padding), padding + rows * (ch + padding)
    sheet = Gimp.Image.new(W, H, Gimp.ImageBaseType.RGB)
    base = Gimp.Layer.new(sheet, 'Sheet', W, H, Gimp.ImageType.RGBA_IMAGE, 100, Gimp.LayerMode.NORMAL)
    sheet.insert_layer(base, None, 0)
    out = {'frames': {}, 'meta': {'app': 'Ava Supernova (GIMP)', 'image': filename, 'format': 'RGBA8888',
                                  'size': {'w': W, 'h': H}, 'scale': '1', 'cell': {'w': cw, 'h': ch},
                                  'columns': cols, 'padding': padding, 'order': names}}
    for i, (c, merged) in enumerate(flats):
        x = padding + (i % cols) * (cw + padding)
        y = padding + (i // cols) * (ch + padding)
        # The merged frame, not get_layers()[0]: hidden layers stay in the copy.
        lay = Gimp.Layer.new_from_drawable(merged, sheet)
        sheet.insert_layer(lay, None, 0)
        lay.set_visible(True)
        _, mx, my = merged.get_offsets()
        lay.set_offsets(x + (cw - c.get_width()) // 2 + mx, y + (ch - c.get_height()) // 2 + my)
        out['frames'][names[i]] = {'frame': {'x': x, 'y': y, 'w': cw, 'h': ch}, 'rotated': False, 'trimmed': False,
                                   'spriteSourceSize': {'x': 0, 'y': 0, 'w': cw, 'h': ch}, 'sourceSize': {'w': cw, 'h': ch}}
        c.delete()
    sheet.merge_visible_layers(Gimp.MergeType.CLIP_TO_IMAGE)
    _palette_look(sheet, owners[0], keep_indexed=low.endswith('.png'))
    rel = ('final/' if final else 'exports/') + filename
    if low.endswith('.webp'):
        _export_with(sheet, rel, 'file-webp-export', lossless=True, quality=100.0, **{'alpha-quality': 100.0})
    else:
        _save(sheet, rel)
    sheet.delete()
    jrel = os.path.splitext(rel)[0] + '.json'
    with open(_staged(jrel), 'w', encoding='utf-8') as fh:
        json.dump(out, fh, indent=2)
    if final:
        _new_finals.append(rel)
    print(f'AVA_{"FINAL" if final else "EXPORT"}: {rel} + {os.path.basename(jrel)} ({n} frames, {cols}x{rows} of {cw}x{ch})')
    return rel

def ava_export(image, filename, size=None, quality=None, lossless=False, sizes=None):
    """Export a copy into ASSET_DIR/exports — size=(w, h) for an exact size;
    PNG keeps transparency. .svg and .pdf keep shapes sharp at any size (see
    ava_shape). .webp and .avif take quality=0-100 or lossless=True; .ico holds
    several sizes, sizes=(16, 32, 48, 256); .gif is one frame; .psd keeps the
    layers for Photoshop. The layered source is untouched."""
    filename = _out_name(filename)
    _write_out(image, 'exports/' + filename, size, quality, lossless, sizes)
    print(f'AVA_EXPORT: exports/{filename}')
    return 'exports/' + filename


_new_finals = []
_screen_finals = {}   # finished screens, and how many times real size each is drawn

def _final_facts(rel):
    if _ui_files.get(rel):   # a set measured it as it wrote it
        return {'file': rel, 'type': 'png', 'ui': True, **_ui_files[rel]}
    out = _facts_of(rel)
    if rel in _screen_finals:
        out['scale'] = _screen_finals[rel]
    if rel in _ui_files:
        out['ui'] = True
        m = re.search(r'@(\d)x(?:\.9)?\.\w+$', rel)
        if m and 'w' in out:   # name@2x.png is the same piece, twice the size
            out['w'], out['h'] = round(out['w'] / int(m.group(1))), round(out['h'] / int(m.group(1)))
    return out

def _facts_of(rel):
    """A finished file as it is on disk: its type, size and whether its corners
    are see-through. A sprite sheet is measured by its cell. Never fails the run."""
    out = {'file': rel, 'type': os.path.splitext(rel)[1].lower().lstrip('.').replace('jpeg', 'jpg')}
    full = _where(rel)
    try:
        if not full:
            out['error'] = 'not found'; return out
        sheet = os.path.splitext(full)[0] + '.json'
        if os.path.exists(sheet):
            meta = json.load(open(sheet, encoding='utf-8')).get('meta', {})
            if 'cell' not in meta:   # a UI set's packed sheet: its size is whatever fits
                return {**out, 'ui': True, 'packed': True}
            out['sheet'] = True
            out['w'], out['h'] = int(meta['cell']['w']), int(meta['cell']['h'])
        if out['type'] == 'pdf':
            return out
        if out['type'] == 'svg':
            head = re.search(r'<svg\b[^>]*>', open(full, encoding='utf-8').read())
            wh = [re.search(r'\s%s="([\d.]+)' % k, head.group(0)) if head else None for k in ('width', 'height')]
            if all(wh):
                out['w'], out['h'] = round(float(wh[0].group(1))), round(float(wh[1].group(1)))
            return out
        img = Gimp.file_load(Gimp.RunMode.NONINTERACTIVE, _file(full))
        try:
            if out['type'] == 'ico':
                out['sizes'] = sorted({(l.get_width(), l.get_height()) for l in img.get_layers()})
                return out
            if not out.get('sheet'):
                out['w'], out['h'] = img.get_width(), img.get_height()
                if rel.endswith('.9.png'):   # Android's guide lines are a pixel all round, not part of the picture
                    out['w'], out['h'] = out['w'] - 2, out['h'] - 2
                    return out
            lay = img.merge_visible_layers(Gimp.MergeType.CLIP_TO_IMAGE) if len(img.get_layers()) > 1 else img.get_layers()[0]
            out['alpha'] = bool(lay.has_alpha())
            if out['alpha']:
                W, H = img.get_width(), img.get_height()
                corners = [(0, 0), (W - 1, 0), (0, H - 1), (W - 1, H - 1)]
                out['clear_corners'] = sum(1 for x, y in corners if lay.get_pixel(x, y).get_rgba()[3] < 0.02)
            else:
                out['clear_corners'] = 0
        finally:
            img.delete()
    except Exception as e:
        out['error'] = str(e)[:200]
    return out

def _one_each(finals):
    """The finished files with an icon's sizes (fire-64.png, fire.ico) as one, its largest."""
    sizes = {}
    for f in finals:
        m = re.match(r'(.*?)-(\d{2,4})(?:x\2)?\.(?:png|webp)$', f)
        if m and int(m.group(2)) >= 16:   # "idea-1" and "idea-2" are two ideas, not two sizes
            sizes.setdefault(m.group(1), []).append((int(m.group(2)), f))
    hide = set()
    for base, got in sizes.items():
        if len(got) > 1:
            hide |= {f for _, f in got} - {max(got)[1]} | {base + '.ico'}
    # A control's states are one control: its normal one stands for them.
    for f in finals:
        if re.search(r'@\dx(?:\.9)?\.png$', f) or (f.endswith('.svg') and any(o in finals for o in (f[:-4] + '.png', f[:-4] + '-normal.png', re.sub(r'-blank\.svg$', '-normal.png', f)))):
            hide.add(f)
            continue
        m = re.match(r'(.*?)-(?:blank-)?(hover|pressed|disabled|focused|selected|normal)\.png$', f)
        if m and f'{m.group(1)}-normal.png' in finals and f != f'{m.group(1)}-normal.png':
            hide.add(f)
        elif f.endswith('.9.png') and f[:-6] + '.png' in finals:
            hide.add(f)
    return [f for f in finals if f not in hide]

def _not_blank(image, filename):
    """A finished file is never empty: she once cleared a whole layer by mistake and
    every size of a good icon was replaced with nothing (25 Dec 2026)."""
    if _content(image) is None:
        raise ValueError(f'"{image.get_name()}" is completely empty, so {filename} was not made and nothing was saved. Something in this run cleared it: edit_clear with no selection wipes the whole layer.')

def ava_final(image, filename, size=None, quality=None, lossless=False, sizes=None):
    """Make a finished file: the real thing, not a test. It goes in final/, shows
    on the stage and in the Library, and is what brand kits offer. Use it when
    the piece is done and they are happy. A run that fails adds nothing.
    File types and settings as for ava_export."""
    filename = _out_name(filename)
    _not_blank(image, filename)
    _write_out(image, 'final/' + filename, size, quality, lossless, sizes)
    _new_finals.append('final/' + filename)
    screen = None if size else _screen_note(image)
    if screen:
        _screen_finals['final/' + filename] = screen['scale']
    print(f'AVA_FINAL: final/{filename}')
    return 'final/' + filename


# ── Drawing helpers ──────────────────────────────────────────────────────────
# Her first logo lost 5 of 11 runs to GIMP 2 habits: a tuple where 3.2 wants
# separate numbers, Image.select_all, ChannelOps.ADD_EXCLUDE, layer.name. These
# are the verified 3.2 calls behind one shape vocabulary, so a step spends its
# run on the design and not on the API (4 Nov 2026).
Gimp.context_set_antialias(True)

_OPS = {'replace': Gimp.ChannelOps.REPLACE, 'add': Gimp.ChannelOps.ADD,
        'subtract': Gimp.ChannelOps.SUBTRACT, 'intersect': Gimp.ChannelOps.INTERSECT}

# An SVG path the way people write one: "M 10 10 C ...", a whole <path d="...">,
# or dict(svg=...), dict(d=...), dict(path=...). A bare string used to be read as
# a list of points and stopped the run with "could not convert string to float".
_PATH_START = re.compile(r'\s*[Mm]\s*[-+]?[\d.]+[\s,]*[-+]?[\d.]+[\s,]*[-+\dA-Za-z]')

def _is_path(s):
    return isinstance(s, str) and ('<path' in s or '<svg' in s or bool(_PATH_START.match(s)))

def _path_d(s):
    s = str(s).strip()
    if '<' in s:
        s = ' '.join(re.findall(r'\sd\s*=\s*["\']([^"\']+)["\']', s))
    if not re.match(r'[Mm][^<>&"]*$', s, re.S):
        raise ValueError('That is not an SVG path. It starts with M and holds only path commands, e.g. "M 10 10 C 40 0, 60 0, 90 10 Z".')
    return s

def _shape_dict(shape):
    """A path under any of its usual names, as dict(svg=...)."""
    if _is_path(shape):
        return {'svg': _path_d(shape)}
    if isinstance(shape, dict):
        for k in ('svg', 'd', 'path'):
            if k in shape:
                return {'svg': _path_d(shape[k])}
        for k in ('points', 'polygon'):
            if k in shape:
                return list(shape[k])
        if 'rect' not in shape and 'ellipse' not in shape:   # the way other tools say it
            g = lambda *names: next((shape[n] for n in names if n in shape), None)
            x, y, w, h, r = g('x'), g('y'), g('w', 'width'), g('h', 'height'), g('r', 'radius')
            if None not in (x, y, w, h):
                round_ = str(shape.get('kind') or shape.get('type') or 'rect').lower() in ('ellipse', 'circle', 'oval')
                return {'ellipse': (x, y, w, h)} if round_ else {'rect': (x, y, w, h), 'radius': r or 0}
            if None not in (g('cx'), g('cy'), r):
                return {'ellipse': (g('cx') - r, g('cy') - r, 2 * r, 2 * r)}
    return shape

def _flat_points(shape):
    """[x1, y1, x2, y2, ...] or [(x1, y1), (x2, y2), ...], as one flat list."""
    out = []
    for n in shape:
        if isinstance(n, (list, tuple)):
            out += [float(v) for v in n]
        else:
            out.append(float(n))
    return out

def _select(image, shape, op='replace'):
    mode = _OPS[op]
    shape = _shape_dict(shape)
    if isinstance(shape, (str, Gimp.Item)):   # a layer: its own outline
        image.select_item(mode, _named(image, shape))
    elif isinstance(shape, dict):
        if 'rect' in shape:
            x, y, w, h = shape['rect']
            r = shape.get('radius', 0)
            if r:
                image.select_round_rectangle(mode, x, y, w, h, r, r)
            else:
                image.select_rectangle(mode, x, y, w, h)
        elif 'ellipse' in shape:
            x, y, w, h = shape['ellipse']
            image.select_ellipse(mode, x, y, w, h)
        elif 'svg' in shape:
            w, h = image.get_width(), image.get_height()
            svg = f'<svg xmlns="http://www.w3.org/2000/svg" width="{w}" height="{h}" viewBox="0 0 {w} {h}"><path d="{shape["svg"]}"/></svg>'
            ok, paths = image.import_paths_from_string(svg, len(svg), True, False)
            if not ok or not paths:
                raise ValueError('That SVG path could not be read. Use d-attribute syntax: "M 10 10 C 40 0, 60 0, 90 10 Z"')
            image.select_item(mode, paths[0])
            for p in paths:
                image.remove_path(p)
        else:
            raise ValueError('A shape is a list of points, or rect=(x,y,w,h), ellipse=(x,y,w,h), or svg="M ... Z"')
    else:
        pts = _flat_points(shape)
        if len(pts) < 6 or len(pts) % 2:
            raise ValueError('A polygon is a flat list: [x1, y1, x2, y2, x3, y3, ...]')
        image.select_polygon(mode, pts)

def _shapes(shape):
    if isinstance(shape, list) and shape and all(isinstance(s, (dict, str)) for s in shape):
        return tuple(shape)
    if isinstance(shape, tuple) and shape and all(isinstance(s, (int, float)) or (isinstance(s, (list, tuple)) and len(s) == 2) for s in shape):
        return (list(shape),)   # points in a tuple are one shape, not many
    return shape if isinstance(shape, tuple) else (shape,)

def _select_shapes(image, shape):
    _smooth(image)
    for i, s in enumerate(_shapes(shape)):
        _select(image, s, 'replace' if i == 0 else 'add')
    # GIMP treats "nothing selected" as "everything": a shape off the canvas
    # would fill or clear the whole layer.
    if not Gimp.Selection.bounds(image)[1]:
        raise ValueError('That shape covers nothing on the canvas: it is outside the image, or the layer it names is empty.')

def _pixels(layer, what):
    """Pixel tools: refuse groups (no pixels of their own) and vector shapes."""
    if layer.is_group():
        raise ValueError(f'"{layer.get_name()}" is a group, which has no pixels of its own, so {what} has nothing to work on. Use a layer inside it, or ava_layer for a new one.')
    _keep_shape(layer, what)

def ava_fill(layer, shape, colour):
    """Fill a shape on a layer. shape: [x1,y1,x2,y2,...], dict(rect=(x,y,w,h),
    radius=12), dict(ellipse=(x,y,w,h)), or dict(svg="M 10 10 C ... Z") for
    smooth curves. Several shapes as a tuple are filled together. A layer (or its
    name) is a shape too: its own outline."""
    _pixels(layer, 'ava_fill')
    image = layer.get_image()
    _select_shapes(image, shape)
    Gimp.context_set_foreground(Gegl.Color.new(colour))
    layer.edit_fill(Gimp.FillType.FOREGROUND)
    Gimp.Selection.none(image)
    return layer

def ava_cut(layer, shape):
    """Remove a shape from a layer for good: real transparency, for negative
    space. To hide part of a layer and keep it, use ava_mask."""
    _pixels(layer, 'ava_cut')
    image = layer.get_image()
    _select_shapes(image, shape)
    layer.edit_clear()
    Gimp.Selection.none(image)
    return layer

def _line(line, y0, y1):
    if line is None:
        if y0 is None or y1 is None:
            raise ValueError('Say where it runs: y0= and y1= for top to bottom, or line=(x0, y0, x1, y1) for any direction.')
        return 0.0, float(y0), 0.0, float(y1)
    if len(line) != 4:
        raise ValueError('line is (x0, y0, x1, y1): where it starts and where it ends, in image pixels.')
    return tuple(float(n) for n in line)

def _gradient_on(drawable, kind, line):
    # GIMP measures a gradient from the drawable's own corner (seen on 3.2.6, 14
    # Dec 2026), so image coordinates are moved by the layer's offset.
    _, ox, oy = drawable.get_offsets()
    x0, y0, x1, y1 = line
    drawable.edit_gradient_fill(kind, 0.0, False, 1, 0.0, False, x0 - ox, y0 - oy, x1 - ox, y1 - oy)

def ava_gradient(layer, shape, start, end, y0=None, y1=None, line=None, radial=False):
    """Fill a shape with a gradient between two colours. y0, y1: top to bottom,
    start colour at row y0, end colour by row y1. line=(x0, y0, x1, y1): any
    direction, start colour at the first point, end colour at the second.
    radial=True with line: start colour at the centre (x0, y0), end colour from
    the distance of (x1, y1) outward. Good for edge light, metal, a glowing core.
    For a glow on a 'screen' or 'addition' layer, end it in pure black #000000:
    any other dark colour leaves a hard edge where the shape stops."""
    _pixels(layer, 'ava_gradient')
    if radial and line is None:
        raise ValueError('A radial gradient needs line=(cx, cy, x, y): its centre, and a point where the end colour is reached.')
    line = _line(line, y0, y1)
    image = layer.get_image()
    _select_shapes(image, shape)
    Gimp.context_set_foreground(Gegl.Color.new(start))
    Gimp.context_set_background(Gegl.Color.new(end))
    Gimp.context_set_gradient_fg_bg_rgb()
    _gradient_on(layer, Gimp.GradientType.RADIAL if radial else Gimp.GradientType.LINEAR, line)
    Gimp.Selection.none(image)
    return layer

# ── Strokes and masks ────────────────────────────────────────────────────────
_JOINS = {'round': Gimp.JoinStyle.ROUND, 'sharp': Gimp.JoinStyle.MITER, 'miter': Gimp.JoinStyle.MITER, 'bevel': Gimp.JoinStyle.BEVEL}

def ava_stroke(layer, shape, colour='#000000', width=4.0, join='round'):
    """Paint a line along the edge of a shape on a normal layer: an outline, a
    frame, a ring. shape = any ava_fill shape, or a layer (or its name) to trace
    its outline, e.g. ava_stroke(ava_layer(img, 'Outline'), 'Logo', '#000', 6).
    The line is centred on the edge; width in pixels; join = 'round', 'sharp' or
    'bevel' corners. For a line that stays sharp at any size, use
    ava_shape(stroke=...); for text, ava_text(outline=...)."""
    _pixels(layer, 'ava_stroke')
    if join not in _JOINS:
        raise ValueError(f"join is 'round', 'sharp' or 'bevel', not {join!r}.")
    image = layer.get_image()
    _select_shapes(image, shape)
    Gimp.context_set_line_width(float(width))
    Gimp.context_set_stroke_method(Gimp.StrokeMethod.LINE)
    Gimp.context_set_line_join_style(_JOINS[join])
    Gimp.context_set_foreground(Gegl.Color.new(colour))
    layer.edit_stroke_selection()
    Gimp.Selection.none(image)
    return layer

def ava_mask(layer, show=None, hide=None, fade=None, radial=False, soft=0.0):
    """Hide part of a layer WITHOUT erasing it: a mask the person can repaint or
    switch off in GIMP. Works on text, vector shapes and groups too, and they
    stay editable. show=shape: only that part shows. hide=shape: all but that
    part shows. fade=(x0, y0, x1, y1): fully shown at the first point, gone by
    the second, any direction; radial=True fades from the centre (x0, y0) out to
    the distance of (x1, y1). They combine, e.g. show= a circle with a fade.
    Shapes as ava_fill, or a layer (or its name) to clip to its outline.
    soft = pixels the shape's edge softens over. Calling it again starts the
    mask afresh; ava_mask_remove takes it away."""
    if show is None and hide is None and fade is None:
        raise ValueError('Say what to hide: show=shape, hide=shape and/or fade=(x0, y0, x1, y1).')
    image = layer.get_image()
    if layer.get_mask() is not None:
        layer.remove_mask(Gimp.MaskApplyMode.DISCARD)
    mask = layer.create_mask(Gimp.AddMaskType.BLACK if show is not None else Gimp.AddMaskType.WHITE)
    layer.add_mask(mask)
    def paint(shape, colour):
        _select_shapes(image, shape)
        if soft:
            Gimp.Selection.feather(image, float(soft))
        Gimp.context_set_foreground(Gegl.Color.new(colour))
        mask.edit_fill(Gimp.FillType.FOREGROUND)
        Gimp.Selection.none(image)
    if show is not None:
        paint(show, '#ffffff')
    if hide is not None:
        paint(hide, '#000000')
    if fade is not None:
        line = _line(fade, None, None)
        # Multiply, so a fade on top of show= or hide= keeps their shape.
        Gimp.context_set_paint_mode(Gimp.LayerMode.MULTIPLY)
        Gimp.context_set_foreground(Gegl.Color.new('#ffffff'))
        Gimp.context_set_background(Gegl.Color.new('#000000'))
        Gimp.context_set_gradient_fg_bg_rgb()
        try:
            _gradient_on(mask, Gimp.GradientType.RADIAL if radial else Gimp.GradientType.LINEAR, line)
        finally:
            Gimp.context_set_paint_mode(Gimp.LayerMode.NORMAL)
    return layer

def ava_mask_remove(layer):
    """Take a layer's mask away, so all of it shows again."""
    if layer.get_mask() is None:
        raise ValueError(f'"{layer.get_name()}" has no mask.')
    layer.remove_mask(Gimp.MaskApplyMode.DISCARD)
    return layer

# ── Vector shapes ────────────────────────────────────────────────────────────
# A vector layer is a path with a fill and a stroke: sharp at any size, editable
# in GIMP, and a real <path> in an SVG (13 Dec 2026). Same shape words as ava_fill.
def _num(n):
    return f'{float(n):g}'

def _shape_d(shape):
    shape = _shape_dict(shape)
    if isinstance(shape, (str, Gimp.Item)):
        raise ValueError(f'"{shape if isinstance(shape, str) else shape.get_name()}" is a layer, and a vector shape needs an outline to draw: points, rect=(x,y,w,h), ellipse=(x,y,w,h), or an SVG path like "M 10 10 C 40 0, 60 0, 90 10 Z".')
    if isinstance(shape, dict):
        if 'rect' in shape:
            x, y, w, h = [float(n) for n in shape['rect']]
            r = min(float(shape.get('radius', 0)), w / 2, h / 2)
            if not r:
                return f'M {_num(x)} {_num(y)} H {_num(x + w)} V {_num(y + h)} H {_num(x)} Z'
            a = f'A {_num(r)} {_num(r)} 0 0 1'
            return (f'M {_num(x + r)} {_num(y)} H {_num(x + w - r)} {a} {_num(x + w)} {_num(y + r)} '
                    f'V {_num(y + h - r)} {a} {_num(x + w - r)} {_num(y + h)} H {_num(x + r)} {a} {_num(x)} {_num(y + h - r)} '
                    f'V {_num(y + r)} {a} {_num(x + r)} {_num(y)} Z')
        if 'ellipse' in shape:
            x, y, w, h = [float(n) for n in shape['ellipse']]
            rx, ry, cy = w / 2, h / 2, y + h / 2
            a = f'A {_num(rx)} {_num(ry)} 0 1 0'
            return f'M {_num(x)} {_num(cy)} {a} {_num(x + w)} {_num(cy)} {a} {_num(x)} {_num(cy)} Z'
        if 'svg' in shape:
            return shape['svg']
        raise ValueError('A shape is a list of points, or rect=(x,y,w,h), ellipse=(x,y,w,h), or svg="M ... Z"')
    pts = _flat_points(shape)
    if len(pts) < 6 or len(pts) % 2:
        raise ValueError('A polygon is a flat list: [x1, y1, x2, y2, x3, y3, ...]')
    return 'M ' + ' L '.join(f'{_num(pts[i])} {_num(pts[i + 1])}' for i in range(0, len(pts), 2)) + ' Z'

def _style(lay, fill, stroke, width):
    if fill is not None:
        lay.set_enable_fill(bool(fill))
        if fill:
            lay.set_fill_color(Gegl.Color.new(fill))
    if stroke is not None:
        lay.set_enable_stroke(bool(stroke))
        if stroke:
            lay.set_stroke_color(Gegl.Color.new(stroke))
    if width is not None:
        lay.set_stroke_width(float(width))
    lay.refresh()

def ava_shape(image, shape, fill='#ffffff', stroke=None, width=4.0, name='Shape'):
    """A VECTOR shape on its own new layer: sharp at any size, editable in GIMP,
    a real shape in an SVG. Same shapes as ava_fill, and an SVG path can be given
    as it is: "M 10 10 C 40 0, 60 0, 90 10 Z". Several in a tuple make one shape,
    and WHERE THEY OVERLAP BECOMES A HOLE (a ring from two ellipses); to join
    pieces that overlap, make each its own ava_shape and ava_group them. fill and
    stroke are colours, or None for none; width is the stroke width in pixels."""
    if not fill and not stroke:
        raise ValueError('A shape with no fill and no stroke shows nothing. Give fill="#hex" or stroke="#hex".')
    if _pixel_info(image) is not None:
        raise ValueError('This image is pixel art, and a vector shape is always smooth-edged. Draw it with ava_fill on a layer instead, which keeps hard pixels.')
    d = ' '.join(_shape_d(s) for s in _shapes(shape))
    w, h = image.get_width(), image.get_height()
    svg = f'<svg xmlns="http://www.w3.org/2000/svg" width="{w}" height="{h}" viewBox="0 0 {w} {h}"><path d="{d}"/></svg>'
    ok, paths = image.import_paths_from_string(svg, len(svg), True, False)
    if not ok or not paths:
        raise ValueError('That shape could not be read. An SVG path uses d-attribute syntax: "M 10 10 C 40 0, 60 0, 90 10 Z"')
    path = paths[0]
    path.set_name(name)
    lay = Gimp.VectorLayer.new(image, path)
    image.insert_layer(lay, None, 0)
    lay.set_name(name)
    _style(lay, fill or False, stroke or False, width)   # None here means none, not "leave as is"
    return lay

def ava_shape_style(layer, fill=None, stroke=None, width=None):
    """Change a vector shape's fill, stroke or stroke width; only what you give
    changes. fill=False or stroke=False takes it away."""
    if not _is_shape(layer):
        raise ValueError(f'"{layer.get_name()}" is not a vector shape. ava_shape makes one.')
    _style(layer, fill, stroke, width)
    return layer

def _keep_shape(layer, what):
    """Pixel tools turn a vector shape into a picture for good: say so instead."""
    if _is_shape(layer):
        raise ValueError(f'"{layer.get_name()}" is a vector shape, and {what} would turn it into pixels for good, so it would no longer be sharp or a shape in an SVG. '
                         'Change it with ava_shape_style, add another ava_shape, or use a normal layer (ava_layer) for painted work.')

def ava_fonts(match=''):
    """The fonts you can use here whose name contains 'match': the ones that come
    with you, and the ones installed."""
    names = {_NICE.get(f.get_name(), f.get_name()) for f in Gimp.fonts_get_list(match)}
    if match and _OURS:
        here = {f.get_name() for f in Gimp.fonts_get_list('')}
        names |= {o['name'] for o in _OURS if str(match).lower() in o['name'].lower() and o['gimp'] in here}
    return sorted(names)

def _our_font(asked, how):
    """One of hers, by its full name or its family, as GIMP's font and its name."""
    for o in _OURS:
        if o[how].lower() == asked.lower():
            Gimp.fonts_get_list(o['gimp'])
            f = Gimp.Font.get_by_name(o['gimp'])
            if f is not None:
                return f, o['name']
    return None

# ── Layers ───────────────────────────────────────────────────────────────────
# Thirteen of the title logo's 24 failed runs were guesses at these jobs:
# layer.duplicate, lower_layer, layer.remove, moving layers between images.

def _named(image, ref):
    if not isinstance(ref, str):
        return ref
    alls = list(_all_layers(image.get_layers()))
    for l in alls:
        if l.get_name() == ref:
            return l
    raise ValueError(f'No layer called "{ref}". Layers here: {[l.get_name() for l in alls][:60]}')

def ava_copy_layer(layer, name=None, into=None):
    """Copy a layer, on top of its own image or of another one (into=image)."""
    dest = into or layer.get_image()
    copy = Gimp.Layer.new_from_drawable(layer, dest)
    dest.insert_layer(copy, None, 0)
    _, x, y = layer.get_offsets()
    copy.set_offsets(x, y)
    if name:
        copy.set_name(name)
    return copy

def ava_remove(layer):
    """Delete a layer."""
    if layer is None:   # ava_remove(ava_find(img, "Old")) when there is no "Old"
        return
    layer.get_image().remove_layer(layer)

def _kids(image, parent):
    return parent.get_children() if parent is not None else image.get_layers()

def _same(a, b):
    return (a.get_id() if a is not None else None) == (b.get_id() if b is not None else None)

def ava_move(layer, to=None, above=None, below=None, into=None):
    """Change a layer's place: to='top' / to='bottom' of its own group (or of the
    image), above=other or below=other (joining other's group if it is in one),
    into=group to go on top inside a group, or into=image to come out of every
    group onto the top of the image."""
    image = layer.get_image()
    parent = layer.get_parent()
    if into is not None:
        dest = None if isinstance(into, Gimp.Image) else _named(image, into)
        if dest is not None:
            if not dest.is_group():
                raise ValueError(f'"{dest.get_name()}" is not a group. ava_group makes one.')
            if _within(dest, layer):
                raise ValueError('A group cannot go inside itself.')
        image.reorder_item(layer, dest, 0)
        return layer
    if to in ('top', 'bottom'):
        image.reorder_item(layer, parent, 0 if to == 'top' else len(_kids(image, parent)) - 1)
        return layer
    if above is None and below is None:
        raise ValueError("Say where: to='top', to='bottom', above=layer, below=layer or into=group")
    ref = _named(image, above if above is not None else below)
    if _within(ref, layer):
        raise ValueError(f'"{ref.get_name()}" is inside "{layer.get_name()}", so it cannot go above or below it.')
    dest = ref.get_parent()
    rpos = image.get_item_position(ref)
    if _same(dest, parent):
        now = image.get_item_position(layer)
        pos = (rpos if rpos < now else rpos - 1) if above is not None else (rpos + 1 if rpos < now else rpos)
        last = len(_kids(image, dest)) - 1
    else:
        pos = rpos if above is not None else rpos + 1
        last = len(_kids(image, dest))
    image.reorder_item(layer, dest, max(0, min(last, pos)))
    return layer

def _visible(image):
    if not any(l.get_visible() for l in image.get_layers()):
        raise ValueError('Nothing is visible in this image: every layer is hidden, or it has no layers.')

def ava_merged(image, layers=None, name='Merged'):
    """A merged copy of some layers as ONE new layer on top of the same image,
    leaving the originals editable. layers = names or layers; default is
    everything visible. This is the safe way to derive a glow or a shadow."""
    copy = image.duplicate()
    if layers is not None:
        keep = {l if isinstance(l, str) else l.get_name() for l in layers}
        alls = [l.get_name() for l in _all_layers(copy.get_layers())]
        missing = keep - set(alls)
        if missing:
            raise ValueError(f'No layer called {sorted(missing)}. Layers here: {alls[:60]}')
        # A named group brings everything in it; a named layer inside a group
        # brings that group along (switched on) but none of its other layers.
        def show(l, kept):
            on = kept or l.get_name() in keep
            if l.is_group():
                inner = [show(c, on) for c in l.get_children()]
                on = on or any(inner)
            l.set_visible(on)
            return on
        for l in copy.get_layers():
            show(l, False)
    _visible(copy)
    merged = copy.merge_visible_layers(Gimp.MergeType.CLIP_TO_IMAGE)
    lay = Gimp.Layer.new_from_drawable(merged, image)
    image.insert_layer(lay, None, 0)
    _, x, y = merged.get_offsets()
    lay.set_offsets(x, y)
    lay.set_name(name)
    lay.set_mode(Gimp.LayerMode.NORMAL)
    lay.set_opacity(100.0)
    lay.set_visible(True)
    copy.delete()
    return lay

def ava_glow(image, layers=None, radius=24.0, opacity=50.0, colour=None, name='Glow'):
    """A real glow on its own switchable layer: a blurred merged copy, in Screen
    mode. Call it twice for a tight bloom plus a wide halo. opacity is 0-100."""
    if 0 < opacity <= 1:
        raise ValueError(f'opacity is 0-100, so {opacity} would be invisible. Did you mean {opacity * 100:g}?')
    lay = ava_merged(image, layers, name)
    lay.resize_to_image_size()   # a blur cannot spread past the layer's edge
    if colour:
        ava_filter(lay, 'gegl:color-overlay', name='Glow colour', value=colour)
    ava_filter(lay, 'gegl:gaussian-blur', name='Glow blur', std_dev_x=float(radius), std_dev_y=float(radius))
    lay.set_mode(Gimp.LayerMode.SCREEN)
    lay.set_opacity(float(opacity))
    return lay

def ava_pixel(image, x, y):
    """The colour you would really see at x, y in the whole image, as '#RRGGBB',
    or '#RRGGBBAA' where it isn't solid. Image coordinates, all layers combined."""
    copy = image.duplicate()
    _visible(copy)
    merged = copy.merge_visible_layers(Gimp.MergeType.CLIP_TO_IMAGE)
    _, ox, oy = merged.get_offsets()
    w, h = merged.get_width(), merged.get_height()
    lx, ly = int(x) - ox, int(y) - oy
    if not (0 <= lx < w and 0 <= ly < h):
        copy.delete()
        return '#00000000'
    c = merged.get_pixel(lx, ly)
    copy.delete()
    r, g, b, a = c.get_rgba_with_space(None)
    hex_ = '#%02X%02X%02X' % tuple(int(round(max(0.0, min(1.0, v)) * 255)) for v in (r, g, b))
    return hex_ if a >= 0.999 else hex_ + '%02X' % int(round(a * 255))

_TEST_NAMES = ('test', 'compare', 'comparison', 'thumb', 'proof', 'tmp', 'temp', 'scratch', 'draft', 'check', 'trial')

def _is_test(name):
    low = name.lower()
    return any(low == t or low.startswith((t + '-', t + '_', t + ' ')) for t in _TEST_NAMES)

def ava_images():
    """The saved images in this work, by name."""
    names = {f[:-4] for f in os.listdir(ASSET_DIR) if f.endswith('.xcf')}
    if os.path.isdir(_STAGE):
        names |= {f[:-4] for f in os.listdir(_STAGE) if f.endswith('.xcf')}
    return sorted(names)

# ── Seeing the work ──────────────────────────────────────────────────────────
# She only ever got the preview: every image in the folder on one sheet at
# 256px. Her exports and comparison sheets never reached her, so she measured
# pixels instead of looking (4 Nov 2026).
_LOOK_DIR = os.path.join(ASSET_DIR, '.look')
MAX_LOOKS = 4
_looks = []

def _path(p):
    full = p if os.path.isabs(p) else (_where(p) or next((f for d in ('exports', 'final', 'references') for f in [_where(f'{d}/{p}')] if f), None) or os.path.join(ASSET_DIR, p))
    if not os.path.exists(full):
        raise ValueError(f'There is no file at {p}. Paths are relative to the work, e.g. exports/name.png or references/art.png.')
    return full

def _load(what):
    if isinstance(what, str) and not _where(what) and not os.path.isabs(what):
        # An image of this work by its name, "Idea A", as well as a file.
        plain = lambda s: s.lower().replace('-', '').replace(' ', '')
        name = next((n for n in [*_open, *ava_images()] if plain(n) == plain(what)), None)
        if name in _open:
            return _open[name].duplicate()
        if name:
            what = name + '.xcf'
    if isinstance(what, Gimp.Item):   # one layer or group, on its own
        src = what.get_image()
        img = Gimp.Image.new(src.get_width(), src.get_height(), src.get_base_type())
        ava_copy_layer(what, into=img).set_visible(True)
        return img
    if isinstance(what, str):
        return Gimp.file_load(Gimp.RunMode.NONINTERACTIVE, _file(_path(what)))
    return what.duplicate()

def _is_colour(on):
    return isinstance(on, str) and on.startswith('#')

def _keep_look(img, label, must=False):
    if len(_looks) >= MAX_LOOKS and not must:
        result['warnings'].append(f'Only {MAX_LOOKS} looks come back per run; "{label}" was left out.')
        return
    os.makedirs(_LOOK_DIR, exist_ok=True)
    path = os.path.join(_LOOK_DIR, f'{len(_looks) + 1}.png')
    Gimp.file_save(Gimp.RunMode.NONINTERACTIVE, img, _file(path), None)
    _looks.append({'file': os.path.basename(path), 'label': label})

def ava_show(what, crop=None, on='#24242c', label=None):
    """Look at something as it really is, up to 1024px: an image, or a file such
    as 'exports/logo.png'. crop=(x, y, w, h) zooms in. on= is what shows through
    transparency: a colour, or a picture in the work such as
    'references/title.png'. Hidden layers stay hidden. Up to 4 come back to you."""
    if isinstance(what, (list, tuple, dict)) and not isinstance(what, Gimp.Item):
        # What ava_ui_set hands back: its sheets are among the looks already.
        result['warnings'].append('ava_show looks at one image or file at a time, so that list was passed over. A finished set comes back to you without asking.')
        return
    img = _load(what)
    _visible(img)
    if isinstance(what, Gimp.Image) and _pixel_info(what):
        img.merge_visible_layers(Gimp.MergeType.CLIP_TO_IMAGE)
        _palette_look(img, what, keep_indexed=False)
    if crop:
        x, y, w, h = [int(n) for n in crop]
        img.crop(w, h, x, y)
    W, H = img.get_width(), img.get_height()
    _lay_on(img, on)
    img.flatten()
    k = 1024 / max(W, H)
    if k < 1 or crop:
        k = min(k, 8)
        Gimp.context_set_interpolation(Gimp.InterpolationType.NONE if k > 1 else Gimp.InterpolationType.CUBIC)
        img.scale(max(1, int(W * k)), max(1, int(H * k)))
        Gimp.context_set_interpolation(Gimp.InterpolationType.CUBIC)
    _keep_look(img, label or (what if isinstance(what, str) else what.get_name() if isinstance(what, Gimp.Item) else 'the image'))
    img.delete()

def _beside_look(theirs, ours):
    """What they were inspired by on the left, what was just finished on the right:
    does it share the feel, and could anyone mistake one for the other?"""
    ours = [f for f in ours if f.lower().endswith(('.png', '.jpg', '.webp')) and '-sheet' not in f][:9]
    if not ours:
        return
    sheet = Gimp.Image.new(1024, 640, Gimp.ImageBaseType.RGB)
    _lay_on(sheet, '#808080')
    for x0, files in ((0, theirs), (516, ours)):
        cols = 1 if len(files) == 1 else 2 if len(files) <= 4 else 3
        rows = -(-len(files) // cols)
        cw, ch = 508 // cols, 640 // rows
        for i, f in enumerate(files):
            lay = Gimp.file_load_layer(Gimp.RunMode.NONINTERACTIVE, sheet, _file(_where(f)))
            sheet.insert_layer(lay, None, 0)
            k = min((cw - 20) / lay.get_width(), (ch - 20) / lay.get_height(), 3)
            w, h = max(1, int(lay.get_width() * k)), max(1, int(lay.get_height() * k))
            lay.scale(w, h, False)
            lay.set_offsets(x0 + (i % cols) * cw + (cw - w) // 2, (i // cols) * ch + (ch - h) // 2)
    line = Gimp.Layer.new(sheet, 'line', 4, 640, Gimp.ImageType.RGBA_IMAGE, 100, Gimp.LayerMode.NORMAL)
    sheet.insert_layer(line, None, 0)
    Gimp.context_set_foreground(Gegl.Color.new('#FFFFFF'))
    line.fill(Gimp.FillType.FOREGROUND)
    line.set_offsets(510, 0)
    sheet.flatten()
    # Never left out, however many looks she asked for: it is the check that keeps this honest.
    os.makedirs(_LOOK_DIR, exist_ok=True)
    path = os.path.join(_LOOK_DIR, 'beside.png')
    Gimp.file_save(Gimp.RunMode.NONINTERACTIVE, sheet, _file(path), None)
    _looks.append({'file': 'beside.png', 'label': 'left, what inspired it; right, what you just finished'})
    sheet.delete()
    result['beside'] = True

def _lay_on(img, back):
    """Put a colour or a picture behind everything, as a real bottom layer, so
    Screen glows and the like composite against it as they will in use."""
    W, H = img.get_width(), img.get_height()
    if _is_colour(back):
        bg = Gimp.Layer.new(img, 'bg', W, H, Gimp.ImageType.RGBA_IMAGE, 100, Gimp.LayerMode.NORMAL)
        img.insert_layer(bg, None, len(img.get_layers()))
        Gimp.context_set_foreground(Gegl.Color.new(back))
        bg.fill(Gimp.FillType.FOREGROUND)
    else:
        bg = Gimp.file_load_layer(Gimp.RunMode.NONINTERACTIVE, img, _file(_path(back)))
        img.insert_layer(bg, None, len(img.get_layers()))
        bg.scale(W, H, False)
        bg.set_offsets(0, 0)

def ava_proof(what, on=None, widths=(256, 120, 64), label=None):
    """The proof sheet: the piece, cropped tight, composited large on each
    background, with its real small sizes in true pixels below. on= colours
    and/or pictures in the work, e.g. ('references/title.png', '#101014'); with
    none, the kit's own surface beside plain light and mid, so work is tested
    where it will live. Hide any backdrop layer first. Saved as
    exports/proof.png and shown to you."""
    if on is None:
        on = (KIT.colour('surface'), '#f4f4f4', '#808080') if KIT else ('#f4f4f4', '#808080', '#101014')
    src = _load(what)
    _visible(src)
    W, H = src.get_width(), src.get_height()
    merged = src.merge_visible_layers(Gimp.MergeType.CLIP_TO_IMAGE)
    src.select_item(Gimp.ChannelOps.REPLACE, merged)
    bounds = Gimp.Selection.bounds(src)
    src.delete()
    x1, y1, x2, y2 = bounds[2:6] if bounds[1] else (0, 0, W, H)
    pad = max(x2 - x1, y2 - y1) // 24
    x1, y1, x2, y2 = max(0, x1 - pad), max(0, y1 - pad), min(W, x2 + pad), min(H, y2 + pad)
    sw, sh = x2 - x1, y2 - y1
    os.makedirs(_LOOK_DIR, exist_ok=True)
    backs = [on] if isinstance(on, str) else list(on)
    cw, big, strip = 1024 // len(backs), 300, 170
    sheet = Gimp.Image.new(cw * len(backs), big + strip, Gimp.ImageBaseType.RGB)
    def place(path, w, h, x, y):
        lay = Gimp.file_load_layer(Gimp.RunMode.NONINTERACTIVE, sheet, _file(path))
        sheet.insert_layer(lay, None, 0)
        lay.scale(w, h, False)
        lay.set_offsets(x, y)
    pixel = isinstance(what, Gimp.Image) and _pixel_info(what) is not None
    Gimp.context_set_interpolation(Gimp.InterpolationType.NONE if pixel else Gimp.InterpolationType.CUBIC)
    left_out = set()
    for i, back in enumerate(backs):
        x0 = i * cw
        tile = _load(what)
        _lay_on(tile, back)
        tile.flatten()
        # On a picture the large view is the whole frame, the piece where it
        # really sits; a tight crop of a picture only reads as a patch.
        full_path = None
        if not _is_colour(back):
            full_path = os.path.join(_LOOK_DIR, f'proof-{i}-full.png')
            Gimp.file_save(Gimp.RunMode.NONINTERACTIVE, tile, _file(full_path), None)
        tile.crop(sw, sh, x1, y1)
        tile_path = os.path.join(_LOOK_DIR, f'proof-{i}.png')
        Gimp.file_save(Gimp.RunMode.NONINTERACTIVE, tile, _file(tile_path), None)
        tile.delete()
        bg = Gimp.Layer.new(sheet, 'bg', cw, big + strip, Gimp.ImageType.RGBA_IMAGE, 100, Gimp.LayerMode.NORMAL)
        sheet.insert_layer(bg, None, 0)
        Gimp.context_set_foreground(Gegl.Color.new(back if _is_colour(back) else '#101014'))
        bg.fill(Gimp.FillType.FOREGROUND)
        bg.set_offsets(x0, 0)
        big_w, big_h = (W, H) if full_path else (sw, sh)
        k = min((cw - 24) / big_w, (big - 24) / big_h)
        w, h = max(1, int(big_w * k)), max(1, int(big_h * k))
        place(full_path or tile_path, w, h, x0 + (cw - w) // 2, (big - h) // 2)
        px, py, row = x0 + 12, big + 8, 0
        for wide in widths:
            wide = int(wide)
            h = max(1, round(sh * wide / sw))
            if px > x0 + 12 and px + wide > x0 + cw - 8:
                px, py, row = x0 + 12, py + row + 10, 0
            if wide > cw - 20 or py + h > big + strip - 6:
                left_out.add(wide)
                continue
            place(tile_path, wide, h, px, py)
            px += wide + 12
            row = max(row, h)
    if left_out:
        result['warnings'].append(f'The proof sheet had no room for widths {sorted(left_out)}px. Use fewer backgrounds or show that size with ava_show.')
    Gimp.context_set_interpolation(Gimp.InterpolationType.CUBIC)
    sheet.flatten()
    _save(sheet, 'exports/proof.png')
    print('AVA_EXPORT: exports/proof.png')
    _keep_look(sheet, label or f'proof sheet, small widths {list(widths)}px')
    sheet.delete()

# ── Icons, finished ──────────────────────────────────────────────────────────
# One icon needed six exports, an .ico and a proof, written out by hand each time,
# and a 16px smudge still went out unseen: at its real size it is too small to
# judge on a sheet. These do the set, and show the tiny ones blown up.
ICON_SIZES = (1024, 512, 256, 128, 64, 32, 16)
_crisp = [False]

def _content(img):
    """Where the art really is: (x, y, width, height), or None when it is empty."""
    c = img.duplicate()
    try:
        _visible(c)
        c.select_item(Gimp.ChannelOps.REPLACE, c.merge_visible_layers(Gimp.MergeType.CLIP_TO_IMAGE))
        b = Gimp.Selection.bounds(c)
        return (b[2], b[3], b[4] - b[2], b[5] - b[3]) if b[1] else None
    finally:
        c.delete()

def ava_icon(name, art, size=1024, margin=0.06, glow=None, glow_strength=55.0):
    """A finished-size icon from cut-out art: opens the image called 'name', puts
    'art' ("art/campfire.png") in it as the layer "Art", centred and as big as
    the margin allows (0.06 = 6% clear each side). Every icon in a set made this
    way sits at the same size. glow="#hex" puts a soft glow of that colour BEHIND
    the art, on its own layer, with room left for it; glow_strength (0-100) is how
    strong, so there is never a filter to look up. Run again with new art, it
    swaps that layer and keeps the rest. Returns the image, for ava_icon_set."""
    if not 0 <= float(margin) < 0.45:
        raise ValueError(f'margin is a share of the icon, 0 to 0.45, not {margin}.')
    if glow:
        margin = max(float(margin), 0.1)
    image = ava_image(name, size, size)
    old = next((l for l in _all_layers(image.get_layers()) if l.get_name() == 'Art'), None)
    lay = ava_place(image, art)
    if old is not None:
        image.reorder_item(lay, old.get_parent(), image.get_item_position(old))
        image.remove_layer(old)
    lay.set_name('Art')
    W, H = image.get_width(), image.get_height()
    k = min(W * (1 - 2 * margin) / lay.get_width(), H * (1 - 2 * margin) / lay.get_height())
    if k > 1.35:
        result['warnings'].append(f'{art} is only {lay.get_width()}×{lay.get_height()}, so it was enlarged {k:.1f} times and will look soft at {W}×{H}.')
    w, h = max(1, round(lay.get_width() * k)), max(1, round(lay.get_height() * k))
    lay.scale(w, h, False)
    lay.set_offsets((W - w) // 2, (H - h) // 2)
    if glow:
        for l in _all_layers(image.get_layers()):
            if l.get_name() == 'Glow':
                l.get_image().remove_layer(l)
        halo = ava_glow(image, [lay], radius=W * 0.03, opacity=float(glow_strength), colour=glow, name='Glow')
        halo.set_mode(Gimp.LayerMode.NORMAL)   # behind the art, on nothing: there is nothing to screen
        ava_move(halo, below=lay)
    return image

def ava_icon_set(image, name, sizes=ICON_SIZES, ico=True, small=None, small_to=32):
    """Every finished file for one icon, in final/: name-1024.png down to
    name-16.png, and name.ico for Windows. small = a simpler image of the same
    icon, used for small_to pixels and under, for when fine detail turns to mush.
    Shows you 64, 32 and 16 blown up, on light and on dark: look at those before
    you say it is done."""
    name = _safe_name(name)
    sizes = sorted({int(s) for s in ((sizes,) if isinstance(sizes, (int, float)) else sizes)}, reverse=True)
    W, H = image.get_width(), image.get_height()
    if W != H:
        raise ValueError(f'An icon is square, and this image is {W}×{H}.')
    if small is not None and small.get_width() != small.get_height():
        raise ValueError('The small version has to be square too.')
    if sizes[0] > W and _pixel_info(image) is None:
        result['warnings'].append(f'"{name}" is {W}×{H}, so the sizes over that are enlarged and may look soft.')
    pick = lambda s: small if small is not None and s <= small_to else image
    _crisp[0] = True   # shrinking this far blurs: put a little edge back
    try:
        for s in sizes:
            ava_final(pick(s), f'{name}-{s}.png', size=(s, s))
        if ico:
            _write_ico(image, f'final/{name}.ico', None, [s for s in (16, 24, 32, 48, 64, 128, 256)], pick)
            _new_finals.append(f'final/{name}.ico')
            print(f'AVA_FINAL: final/{name}.ico')
    finally:
        _crisp[0] = False
    box = _content(image)
    if box and max(box[2], box[3]) < W * 0.7:
        result['warnings'].append(f'"{name}" fills only {round(100 * max(box[2], box[3]) / W)}% of its icon, so it will look small beside others. ava_icon sizes it for you.')
    _icon_sheet(name, sizes)
    print(f'"{name}" is finished: every size is made. Look at the sheet. If it reads well, STOP here and show them. For a flaw only you can see up close, tell them in one line and let them decide; if the art itself is wrong, paint it again. Never retouch its pixels by script.')

def _icon_sheet(name, sizes):
    tiny = [s for s in (64, 32, 16) if s in sizes] or sizes[-3:]
    row, big, blown = 260, 236, 200
    sheet = Gimp.Image.new(1024, row * 2, Gimp.ImageBaseType.RGB)
    def put(s, w, x, y, how):
        lay = Gimp.file_load_layer(Gimp.RunMode.NONINTERACTIVE, sheet, _file(_where(f'final/{name}-{s}.png')))
        sheet.insert_layer(lay, None, 0)
        Gimp.context_set_interpolation(how)
        lay.scale(w, w, False)
        lay.set_offsets(x, y)
    for i, back in enumerate(('#f6f6f8', '#121218')):
        y0 = i * row
        bg = Gimp.Layer.new(sheet, 'bg', 1024, row, Gimp.ImageType.RGBA_IMAGE, 100, Gimp.LayerMode.NORMAL)
        sheet.insert_layer(bg, None, 0)
        Gimp.context_set_foreground(Gegl.Color.new(back))
        bg.fill(Gimp.FillType.FOREGROUND)
        bg.set_offsets(0, y0)
        put(next((s for s in reversed(sizes) if s >= big), sizes[0]), big, 12, y0 + 12, Gimp.InterpolationType.CUBIC)
        x = 268
        for s in tiny:
            put(s, blown, x, y0 + 30, Gimp.InterpolationType.NONE)
            x += blown + 12
        y = y0 + 40
        for s in tiny:
            put(s, s, 920, y, Gimp.InterpolationType.NONE)
            y += s + 16
    Gimp.context_set_interpolation(Gimp.InterpolationType.CUBIC)
    sheet.flatten()
    _keep_look(sheet, f'{name}: large, then {", ".join(str(s) for s in tiny)}px blown up, then those at their real size; on light and on dark')
    sheet.delete()

${LOGO_PY}
${UI_PY}
${UI_SET_PY}
${UI_SCREEN_PY}
# ── The report after every run ───────────────────────────────────────────────
# What the file really is, so a mistake shows without guessing: her glow sat at
# opacity 0.55 of 100 for about 12 runs, and opaque layers hid her wordmark for 12.
_REPORT_CAP = 120

def _report(name, img):
    W, H = img.get_width(), img.get_height()
    lines, warns = [f'{name} ({W}×{H}), top layer first; what is in a group is indented under it:'], []
    info = _pixel_info(img)
    if info is not None:
        pal = info.get('palette')
        lines.append('  pixel art: hard edges, whole-pixel scaling' + ('' if pal is None else f', palette {pal if isinstance(pal, (int, str)) else str(len(pal)) + " colours"}{" dithered" if info.get("dither") else ""}'))
    layers = img.get_layers()
    total = sum(1 for _ in _all_layers(layers))
    state = {'hiding': None, 'listed': 0}
    logo = _logo_note(img) is not None   # laid out by ava_logo: its parts are enough to name
    def walk(items, depth, seen):
        for l in items:
            if state['listed'] >= _REPORT_CAP:
                return
            state['listed'] += 1
            n = l.get_name()
            _, x, y = l.get_offsets()
            w, h = l.get_width(), l.get_height()
            op, on = l.get_opacity(), l.get_visible()
            mode = l.get_mode().value_nick
            group = l.is_group()
            ink = None
            if not group:
                try:
                    ink = (l.histogram(Gimp.HistogramChannel.ALPHA, 0.0, 1.0)[1] / 255) if l.has_alpha() else 1.0
                except Exception:
                    pass
            kind = f'group of {len(l.get_children())}, ' if group else 'text, ' if l.is_text_layer() else 'vector shape, ' if _is_shape(l) else ''
            try:
                fx = [f'{f.get_name()} ({f.get_operation_name().split(":")[-1]}{"" if f.get_visible() else ", off"})' for f in l.get_filters()]
            except Exception:
                fx = []
            mask = l.get_mask()
            if not (logo and depth):
              lines.append('  ' * (depth + 1) + f'"{n}" {kind}{w}×{h} at {x},{y} · {mode} · opacity {op:g} · {"on" if on else "HIDDEN"}' +
                         (f' · covers {ink * w * h / (W * H) * 100:.1f}% of the canvas' if ink is not None else '') +
                         (f' · effects: {", ".join(fx)}' if fx else '') +
                         ((' · mask' if l.get_apply_mask() else ' · mask (off)') if mask is not None else ''))
            shows = seen and on
            if shows:
                if state['hiding']:
                    if depth == 0 and (ink or group):
                        warns.append(f'"{n}" cannot be seen: "{state["hiding"]}" is solid and sits on top of it.')
                else:
                    if 0 < op <= 1:
                        warns.append(f'"{n}" opacity is {op:g}, and the scale is 0-100, so it is almost invisible. Did you mean {op * 100:g}?')
                    if ink == 0:
                        warns.append(f'"{n}" is empty: nothing is on it.')
                    if group and not l.get_children():
                        warns.append(f'"{n}" is an empty group: nothing is in it.')
                    if w and h and (x >= W or y >= H or x + w <= 0 or y + h <= 0):
                        warns.append(f'"{n}" is completely off the canvas.')
                    if depth == 0 and mask is None and ink is not None and ink > 0.995 and op >= 99.9 and mode == 'normal' and x <= 0 and y <= 0 and x + w >= W and y + h >= H:
                        state['hiding'] = n
            if group:
                walk(l.get_children(), depth + 1, shows)
    walk(layers, 0, True)
    if total > state['listed']:
        lines.append(f'  … and {total - state["listed"]} more layers not listed.')
    if not any(l.get_visible() for l in layers):
        warns.append('Every layer is hidden, so this image exports as nothing.')
    return lines, warns

_ALIGN = {'left': 'LEFT', 'centre': 'CENTER', 'center': 'CENTER', 'right': 'RIGHT', 'justify': 'FILL'}

def _font(font):
    """The installed font. A family with no weight ("Bookman Old Style") means its
    regular one, and the run says which; anything else missing is an error."""
    # GIMP 3.2.8 loads fonts in the background: get_by_name answers None until
    # they are in, while fonts_get_list waits for them (tested 14 Dec 2026).
    font = str(font).strip()
    Gimp.fonts_get_list(font)
    f = Gimp.Font.get_by_name(font)
    if f is not None:
        return f, _NICE.get(font, font)
    mine = _our_font(font, 'name')
    if mine:
        return mine
    names = ava_fonts(font)
    low = font.lower()
    same = [n for n in names if n.lower() == low]
    family = [n for n in names if n.lower().startswith(low + ' ')]
    plain = [n for w in ('regular', 'normal', 'book', 'roman', 'medium') for n in family if n.lower() == f'{low} {w}']
    hit = (same or plain or [None])[0]
    if hit is None:
        mine = _our_font(font, 'family')
        if mine:
            note = f'"{font}" comes with you in one weight, so it was drawn as "{mine[1]}". Right for names and headings; for running text or another weight, ask whether you may install the family.'
            if note not in result['warnings']:
                result['warnings'].append(note)
            return mine
    if hit is None and len(family) == 1:
        hit = family[0]
    if hit is not None:
        f = Gimp.Font.get_by_name(hit) or (_our_font(hit, 'name') or [None])[0]
        if f is not None:
            note = f'Font "{font}" was drawn as "{hit}".' + (f' Its other weights: {", ".join(n for n in family if n != hit)[:300]}.' if len(family) > 1 else '')
            if not same and note not in result['warnings']:
                result['warnings'].append(note)
            return f, hit
    near = family[:12] or ava_fonts(font.split()[0])[:12]
    raise ValueError(f'No font called "{font}". Close matches: {near}. If this is the font they agreed, ask them whether you may install it, then use design_install_font.')

def ava_text(image, text, font='Sans-serif Bold', size=96, colour='#ffffff', x=0, y=0, name=None, spacing=0.0,
             line_spacing=0.0, align='left', width=None, outline=None, outline_width=4.0):
    """A real, editable text layer: the person can retype it in GIMP. size is
    in pixels; spacing adds letter spacing; line_spacing adds space between
    lines (pixels, can be negative). align = 'left', 'centre', 'right' or
    'justify'. width = a box that wide: long text wraps inside it and its
    height fits the text. outline = a colour for a live outline around the
    letters, outline_width pixels, drawn outward so the letters keep their
    weight. Check names with ava_fonts('rajdhani')."""
    f, _ = _font(font)
    key = str(align).lower()
    if key not in _ALIGN:
        raise ValueError(f"align is 'left', 'centre', 'right' or 'justify', not {align!r}.")
    lay = Gimp.TextLayer.new(image, text, f, float(size), Gimp.Unit.pixel())
    image.insert_layer(lay, None, 0)
    lay.set_color(Gegl.Color.new(colour))
    if _pixel_info(image) is not None:
        lay.set_antialias(False)
    if spacing:
        lay.set_letter_spacing(float(spacing))
    if line_spacing:
        lay.set_line_spacing(float(line_spacing))
    if key != 'left':
        lay.set_justification(getattr(Gimp.TextJustification, _ALIGN[key]))
    if outline:
        lay.set_outline(Gimp.TextOutline.STROKE_FILL)
        lay.set_outline_color(Gegl.Color.new(outline))
        lay.set_outline_width(float(outline_width), Gimp.Unit.pixel())
        lay.set_outline_direction(Gimp.TextOutlineDirection.OUTER)
    if width:
        # A fixed box wraps the text; its height is then fitted to what it
        # holds, measured while the layer still sits at 0,0.
        lay.resize(float(width), float(max(1000, image.get_height() * 4)))
        image.select_item(Gimp.ChannelOps.REPLACE, lay)
        b = Gimp.Selection.bounds(image)
        Gimp.Selection.none(image)
        pad = 6 + (float(outline_width) if outline else 0)
        lay.resize(float(width), float(b[5] + pad) if b[1] else float(size) * 1.5)
    lay.set_offsets(int(x), int(y))
    lay.set_name(name or text[:40])
    return lay

# ── Text round a curve ───────────────────────────────────────────────────────
# Every badge needs it, and there was no helper: three of the seven failed runs
# on the first full logo were this, worked out by hand (25 Dec 2026).
_CURVED_NOTE = 'ava-curved-text'
_BIG = 1000.0   # letters are measured large, so spacing is not rounded to whole pixels

def _glyph(image, ch, f):
    """One letter's outline at _BIG pixels: [(points, closed), ...]."""
    lay = Gimp.TextLayer.new(image, ch, f, _BIG, Gimp.Unit.pixel())
    image.insert_layer(lay, None, 0)
    path = Gimp.Path.new_from_text_layer(image, lay)
    out = []
    for st in path.get_strokes():
        got = path.stroke_get_points(st)
        out.append((list(got[1]), bool(got[2])))
    image.remove_layer(lay)
    return _joined(out)

def _joined(strokes):
    for nudge in (0.0, 0.11, 0.17, 0.29):
        # Parts lying exactly along each other have no crossing to cut at: moved a
        # ten-thousandth of the letter apart, they do.
        moved = strokes if not nudge else [([v + nudge * (math.cos(k * 2.4 + 0.7) if n % 2 else math.sin(k * 2.4 + 0.7)) for n, v in enumerate(pts)], closed) for k, (pts, closed) in enumerate(strokes)]
        out = _join_once(moved)
        if out is not None:
            return strokes if out is moved else out
    return strokes

def _join_once(strokes, solid=lambda w: w != 0):
    """Overlapping strokes as one outline, for a letter or a whole word. Many fonts draw a letter as
    parts laid over each other, and GIMP leaves a hole wherever two parts cross.
    The curves stay curves: they are cut where they cross, and the bits inside go."""
    mix = lambda a, b, t: (a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t)
    def cut(c, t):
        ab, bc, cd = mix(c[0], c[1], t), mix(c[1], c[2], t), mix(c[2], c[3], t)
        abc, bcd = mix(ab, bc, t), mix(bc, cd, t)
        m = mix(abc, bcd, t)
        return (c[0], ab, abc, m), (m, bcd, cd, c[3])
    curves, segs, lines = [], [], []
    for k, (pts, closed) in enumerate(strokes):
        tri = [(tuple(pts[j:j + 2]), tuple(pts[j + 2:j + 4]), tuple(pts[j + 4:j + 6])) for j in range(0, len(pts) - 5, 6)]
        ring = [(a[1], a[2], b[0], b[1]) for a, b in zip(tri, tri[1:] + tri[:1]) if a[1] != b[1]]
        for n, c in enumerate(ring):
            line, at = [c[0]], len(curves)
            for i in range(1, 13):
                line.append(cut(c, i / 12)[0][3] if i < 12 else c[3])
            lines.append(line)
            for i in range(12):
                segs.append((line[i], line[i + 1], at, i / 12))
            curves.append((c, k, n, len(ring)))
    splits = {}
    segs.sort(key=lambda s: min(s[0][0], s[1][0]))   # so each looks only at those it could reach
    for i, (a, b, ca, ta) in enumerate(segs):
        ax0, ax1, ay0, ay1 = min(a[0], b[0]), max(a[0], b[0]), min(a[1], b[1]), max(a[1], b[1])
        for j in range(i + 1, len(segs)):
            p, q, cb, tb = segs[j]
            if min(p[0], q[0]) > ax1:
                break
            if ca == cb or max(p[0], q[0]) < ax0 or max(p[1], q[1]) < ay0 or min(p[1], q[1]) > ay1:
                continue
            _, k1, n1, size = curves[ca]
            _, k2, n2, _ = curves[cb]
            if k1 == k2 and (n1 - n2) % size in (1, size - 1):
                continue
            rx, ry, sx, sy = b[0] - a[0], b[1] - a[1], q[0] - p[0], q[1] - p[1]
            d = rx * sy - ry * sx
            if abs(d) < 1e-9:
                continue
            u = ((p[0] - a[0]) * sy - (p[1] - a[1]) * sx) / d
            v = ((p[0] - a[0]) * ry - (p[1] - a[1]) * rx) / d
            if 0 <= u < 1 and 0 <= v < 1:
                at = (a[0] + rx * u, a[1] + ry * u)
                splits.setdefault(ca, []).append((ta + u / 12, at))
                splits.setdefault(cb, []).append((tb + v / 12, at))
    if not splits:
        return strokes
    def inside(x, y):
        w = 0
        for a, b, _, _ in segs:
            if (a[1] <= y) != (b[1] <= y) and (a[0] + (y - a[1]) * (b[0] - a[0]) / (b[1] - a[1])) > x:
                w += 1 if b[1] > a[1] else -1
        return solid(w)
    keep = []
    for n, (c, _, _, _) in enumerate(curves):
        done, rest, parts = 0.0, c, []
        for t, at in sorted(splits.get(n, [])) + [(1.0, None)]:
            # Judged on the same straight steps the crossings were found on.
            g = min(11.999, (done + t) * 6)
            a, b = lines[n][int(g)], lines[n][int(g) + 1]
            where = (mix(a, b, g % 1), (b[0] - a[0], b[1] - a[1]))
            if at is None:
                parts.append((rest, where))
                break
            one, two = cut(rest, max(0.0, min(1.0, (t - done) / (1 - done))) if done < 1 else 1.0)
            parts.append(((one[0], one[1], one[2], at), where))
            rest, done = (at, two[1], two[2], two[3]), t
        for c, ((x, y), (dx, dy)) in parts:
            if math.dist(c[0], c[3]) < 0.02 and math.dist(c[0], c[1]) < 0.02:
                continue
            far = math.hypot(dx, dy) or 1.0
            ox, oy = -dy / far * 0.01, dx / far * 0.01
            if inside(x + ox, y + oy) != inside(x - ox, y - oy):
                keep.append(c)
    out = []
    while keep:
        loop = [keep.pop(0)]
        while math.dist(loop[-1][3], loop[0][0]) > 0.6:
            near = min(keep, key=lambda c: math.dist(c[0], loop[-1][3]), default=None)
            if near is None or math.dist(near[0], loop[-1][3]) > 0.6:
                return None   # edges lying exactly on each other
            keep.remove(near)
            loop.append(near)
        pts = []
        for was, c in zip(loop[-1:] + loop[:-1], loop):
            pts += [*was[2], *c[0], *c[1]]
        if len(loop) > 1:
            out.append((pts, True))
    return out

def ava_curved_text(image, text, centre, radius, font='Sans-serif Bold', size=96, colour='#ffffff', side='top', spacing=0.0, at=0.0, fit=None, name=None):
    """Text round a circle, as one VECTOR shape: sharp at any size and a real shape
    in an SVG. centre=(x, y) of the circle; radius runs to the MIDDLE of the
    capitals, so top and bottom text with the same radius sit in the same band.
    side='top' reads over the top, 'bottom' under the bottom, both left to right.
    size is in pixels, spacing adds pixels between letters, at turns it that many
    degrees clockwise. fit=150 shrinks it if it would take up more than 150
    degrees. The run prints how many degrees it covers, so you can balance the
    other side. It can't be retyped in GIMP: to change the words, remove it and
    call this again."""
    if side not in ('top', 'bottom'):
        raise ValueError(f"side is 'top' or 'bottom', not {side!r}.")
    if _pixel_info(image) is not None:
        raise ValueError('This image is pixel art, and curved text is always smooth-edged. Use ava_text there.')
    text = str(text)
    if not text.strip():
        raise ValueError('There is no text to draw.')
    if '\n' in text:
        raise ValueError('Curved text is one line. Call it once for each line, with a different radius.')
    cx, cy = float(centre[0]), float(centre[1])
    radius, size, spacing = float(radius), float(size), float(spacing)
    if radius <= 0 or size <= 0:
        raise ValueError('radius and size are pixels, more than 0.')
    f, used = _font(font)
    wide = lambda s: float(Gimp.text_get_extents_font(s, _BIG, f)[1]) if s else 0.0
    ends = [wide(text[:i + 1]) for i in range(len(text))]
    k = size / _BIG
    total = lambda kk: ends[-1] * kk + spacing * kk / k * (len(text) - 1)
    covers = math.degrees(total(k) / radius)
    if fit and covers > float(fit):
        k *= float(fit) / covers
        spacing *= float(fit) / covers
        result['warnings'].append(f'"{text}" would cover {covers:.0f} degrees, so it was drawn at {k * _BIG:.0f}px instead of {size:g}px to fit {float(fit):g}.')
        size = k * _BIG
        covers = float(fit)
    if covers > 345:
        raise ValueError(f'"{text}" at {size:g}px would go {covers:.0f} degrees round a circle of radius {radius:g}. Use size={size * 300 / covers:.0f} or less, a bigger radius, or fit=300.')
    # Letters are measured on a scratch image, so nothing is left behind in theirs.
    pad = Gimp.Image.new(16, 16, Gimp.ImageBaseType.RGB)
    try:
        caps = [p[i + 1] for p, _ in _glyph(pad, 'H', f) for i in range(0, len(p), 2)]
        base = float(Gimp.text_get_extents_font('H', _BIG, f)[3])
        middle = (min(caps) + max(caps)) / 2 if caps else base * 0.65
        width = ends[-1] * k + spacing * (len(text) - 1)
        seen, placed, d = {}, [], []
        for i, ch in enumerate(text):
            if ch.isspace():
                continue
            if ch not in seen:
                seen[ch] = (_glyph(pad, ch, f), wide(ch))
            strokes, adv = seen[ch]
            mid = (ends[i] - adv / 2) * k + spacing * i - width / 2
            a = mid / radius + (math.radians(float(at)) if side == 'top' else -math.radians(float(at)))
            if side == 'top':
                px, py, turn = cx + radius * math.sin(a), cy - radius * math.cos(a), a
            else:
                px, py, turn = cx + radius * math.sin(a), cy + radius * math.cos(a), -a
            c, s_ = math.cos(turn), math.sin(turn)
            def put(x, y):
                lx, ly = x - adv / 2, y - middle
                return (px / k + lx * c - ly * s_, py / k + lx * s_ + ly * c)
            placed += [([v for j in range(0, len(pts) - 1, 2) for v in put(pts[j], pts[j + 1])], closed) for pts, closed in strokes]
        # Letters that touch, as in a script, become one piece too.
        say = lambda x, y: f'{x * k:.3f} {y * k:.3f}'
        for pts, closed in _joined(placed):
            # GIMP keeps each point as handle in, point, handle out.
            tri = [pts[j:j + 6] for j in range(0, len(pts) - 5, 6)]
            if len(tri) < 2:
                continue
            d.append('M ' + say(tri[0][2], tri[0][3]))
            for n in range(1, len(tri) + (1 if closed else 0)):
                was, now = tri[n - 1], tri[n % len(tri)]
                d.append(f'C {say(was[4], was[5])} {say(now[0], now[1])} {say(now[2], now[3])}')
            d.append('Z')
    finally:
        pad.delete()
    lay = ava_shape(image, ' '.join(d), fill=colour, name=name or text[:40])
    note = json.dumps({'text': text, 'font': used, 'size': round(size, 2), 'radius': radius, 'side': side}).encode('utf-8')
    lay.attach_parasite(Gimp.Parasite.new(_CURVED_NOTE, Gimp.PARASITE_PERSISTENT, list(note)))
    print(f'Curved text "{text}" covers {covers:.0f} degrees of the circle ({side}).')
    return lay

# ── Stems and leaves ─────────────────────────────────────────────────────────
def _along(image, line):
    """Points evenly spaced along a smooth line: an SVG path (left open), or the
    points it should pass through."""
    line = _shape_dict(line)
    if isinstance(line, dict) and 'svg' in line:
        d = line['svg']
    else:
        flat = _flat_points(line)
        if len(flat) < 4 or len(flat) % 2:
            raise ValueError('The line is an SVG path like "M 100 400 C 120 300, 200 200, 320 180", or points to pass through: [(100, 400), (160, 280), (320, 180)].')
        d = _smooth_d([(flat[i], flat[i + 1]) for i in range(0, len(flat), 2)])
    w, h = image.get_width(), image.get_height()
    svg = f'<svg xmlns="http://www.w3.org/2000/svg" width="{w}" height="{h}" viewBox="0 0 {w} {h}"><path d="{d}"/></svg>'
    ok, paths = image.import_paths_from_string(svg, len(svg), True, False)
    if not ok or not paths:
        raise ValueError('That line could not be read. Write it like "M 100 400 C 120 300, 200 200, 320 180".')
    ids = paths[0].get_strokes()
    flat = list(paths[0].stroke_interpolate(ids[0], 0.2)[0]) if ids else []
    for p in paths:
        image.remove_path(p)
    if len(ids) > 1:
        raise ValueError('A stem follows one line: use a single M. Call it once for each stem.')
    pts = []
    for i in range(0, len(flat) - 1, 2):
        q = (flat[i], flat[i + 1])
        if not pts or math.dist(pts[-1], q) > 0.01:
            pts.append(q)
    if len(pts) < 2:
        raise ValueError('That line has no length.')
    return pts

def _smooth_d(pts, start=True):
    """A smooth curve through points, as SVG path commands. Each handle is a third
    of its own stretch, so points set unevenly still make a round curve."""
    d = [f'M {pts[0][0]:.3f} {pts[0][1]:.3f}'] if start else []
    def way(i):
        a, b = pts[max(i - 1, 0)], pts[min(i + 1, len(pts) - 1)]
        c = pts[i]
        if 0 < i < len(pts) - 1:   # the nearer neighbour counts for more
            p, q = math.dist(a, c) or 1e-6, math.dist(c, b) or 1e-6
            x = (c[0] - a[0]) / p * q + (b[0] - c[0]) / q * p
            y = (c[1] - a[1]) / p * q + (b[1] - c[1]) / q * p
        else:
            x, y = b[0] - a[0], b[1] - a[1]
        m = math.hypot(x, y) or 1
        return x / m, y / m
    ways = [way(i) for i in range(len(pts))]
    if len(pts) > 2:   # the ends carry the bend on instead of starting straight
        for i, j in ((0, 1), (len(pts) - 1, len(pts) - 2)):
            (x, y), (u, v) = ways[i], ways[j]
            k = 2 * (x * u + y * v)
            ways[i] = (k * x - u, k * y - v)
    for i in range(len(pts) - 1):
        b, c = pts[i], pts[i + 1]
        turn = max(-1.0, min(1.0, ways[i][0] * ways[i + 1][0] + ways[i][1] * ways[i + 1][1]))
        h = math.dist(b, c) / 3 * (2 / (1 + math.sqrt((1 + turn) / 2)))   # a true arc's handle, for its turn
        h = min(h, math.dist(b, c) * 0.6)
        d.append(f'C {b[0] + ways[i][0] * h:.3f} {b[1] + ways[i][1] * h:.3f} {c[0] - ways[i + 1][0] * h:.3f} {c[1] - ways[i + 1][1] * h:.3f} {c[0]:.3f} {c[1]:.3f}')
    return ' '.join(d)

def ava_stem(image, line, width=(24, 4), fill='#ffffff', name='Stem', ends='round'):
    """A line that swells and tapers, as a VECTOR shape: stems, tendrils, curls,
    brush-like strokes. line is an SVG path left open ("M 100 400 C 120 300, 200
    200, 320 180") or points for it to pass through smoothly. width is one number,
    or the thickness along the way, start to end: (24, 4) tapers, (4, 30, 4)
    swells in the middle; 0 makes a point. ends='round' or 'flat'."""
    if ends not in ('round', 'flat'):
        raise ValueError(f"ends is 'round' or 'flat', not {ends!r}.")
    pts = _along(image, line)
    widths = [float(v) for v in (width if isinstance(width, (list, tuple)) else (width, width))]
    if len(widths) == 1:
        widths *= 2
    if any(v < 0 for v in widths) or max(widths) <= 0:
        raise ValueError('width is a thickness in pixels, e.g. width=(24, 4).')
    dist = [0.0]
    for a, b in zip(pts, pts[1:]):
        dist.append(dist[-1] + math.dist(a, b))
    long = dist[-1]
    count = int(min(96, max(12, long / 10)))
    even, j = [], 0
    for i in range(count + 1):
        want = long * i / count
        while j < len(dist) - 2 and dist[j + 1] < want:
            j += 1
        t = (want - dist[j]) / ((dist[j + 1] - dist[j]) or 1)
        even.append((pts[j][0] + (pts[j + 1][0] - pts[j][0]) * t, pts[j][1] + (pts[j + 1][1] - pts[j][1]) * t))
    def half(u):
        x = u * (len(widths) - 1)
        i = min(int(x), len(widths) - 2)
        t = x - i
        if len(widths) > 2:   # ease through the middle ones, so there is no kink
            t = t * t * (3 - 2 * t)
        return (widths[i] + (widths[i + 1] - widths[i]) * t) / 2
    left, right, dirs = [], [], []
    for i, p in enumerate(even):
        a, b = even[max(i - 1, 0)], even[min(i + 1, count)]
        m = math.dist(a, b) or 1
        tx, ty = (b[0] - a[0]) / m, (b[1] - a[1]) / m
        h = half(i / count)
        dirs.append((tx, ty, h))
        left.append((p[0] - ty * h, p[1] + tx * h))
        right.append((p[0] + ty * h, p[1] - tx * h))
    folded = any((q[i + 1][0] - q[i][0]) * dirs[i][0] + (q[i + 1][1] - q[i][1]) * dirs[i][1] < -0.05 for q in (left, right) for i in range(count))
    if folded:
        result['warnings'].append(f'"{name}": a bend is tighter than the line is thick, so its inside edge folds over. Make it thinner there, or open the bend.')
    def cap(p, tx, ty, h, to):
        """From one side of an end to the other: a half circle, a flat end or a point."""
        if ends == 'flat' or h < 0.2:
            return f'L {to[0]:.3f} {to[1]:.3f}'
        nx, ny, q = -ty * h, tx * h, 0.5523
        fx, fy = tx * h, ty * h
        return (f'C {p[0] + nx + fx * q:.3f} {p[1] + ny + fy * q:.3f} {p[0] + fx + nx * q:.3f} {p[1] + fy + ny * q:.3f} {p[0] + fx:.3f} {p[1] + fy:.3f} '
                f'C {p[0] + fx - nx * q:.3f} {p[1] + fy - ny * q:.3f} {p[0] - nx + fx * q:.3f} {p[1] - ny + fy * q:.3f} {p[0] - nx:.3f} {p[1] - ny:.3f}')
    tx, ty, h = dirs[-1]
    d = [_smooth_d(left), cap(even[-1], tx, ty, h, right[-1]), _smooth_d(right[::-1], start=False)]
    tx, ty, h = dirs[0]
    d += [cap(even[0], -tx, -ty, h, left[0]), 'Z']
    return ava_shape(image, ' '.join(d), fill=fill, name=name)

def ava_leaf(image, base, tip, width=40, bend=0.0, fill='#ffffff', name='Leaf'):
    """A leaf (or petal, flame, drop of light) as a VECTOR shape: pointed at both
    ends, from base=(x, y) to tip=(x, y), width pixels at its widest. bend curves
    it sideways by that many pixels: positive bends to the right when you look
    from base to tip, negative to the left."""
    bx, by, tx, ty = float(base[0]), float(base[1]), float(tip[0]), float(tip[1])
    long = math.dist((bx, by), (tx, ty))
    if long < 1 or float(width) <= 0:
        raise ValueError('A leaf needs base and tip apart from each other, and a width in pixels.')
    ux, uy = (tx - bx) / long, (ty - by) / long
    at = lambda u, off: f'{bx + ux * long * u - uy * off:.3f} {by + uy * long * u + ux * off:.3f}'
    h, b = float(width) / 1.5, float(bend) / 0.75   # a curve reaches 3/4 of its handles
    d = f'M {bx:.3f} {by:.3f} C {at(0.22, b + h)} {at(0.66, b + h)} {tx:.3f} {ty:.3f} C {at(0.66, b - h)} {at(0.22, b - h)} {bx:.3f} {by:.3f} Z'
    return ava_shape(image, d, fill=fill, name=name)

shutil.rmtree(_LOOK_DIR, ignore_errors=True)
_install_gimp_guard()
sys.addaudithook(_hook)

# ── Ava's script ─────────────────────────────────────────────────────────────
script_path = os.path.join(ASSET_DIR, 'script.py')
ns = {'__name__': '__main__', '__file__': script_path, 'ASSET_DIR': ASSET_DIR,
      'Gimp': Gimp, 'Gegl': Gegl, 'Gio': Gio, 'os': os, 'math': math, 'KIT': KIT,
      'ava_copy_layer': ava_copy_layer, 'ava_remove': ava_remove, 'ava_move': ava_move, 'ava_merged': ava_merged,
      'ava_glow': ava_glow, 'ava_pixel': ava_pixel, 'ava_images': ava_images, 'ava_show': ava_show, 'ava_proof': ava_proof, 'ava_final': ava_final,
      'ava_icon': ava_icon, 'ava_icon_set': ava_icon_set, 'ava_mark': ava_mark, 'ava_logo': ava_logo, 'ava_logo_set': ava_logo_set,
      'ava_ui_states': ava_ui_states, 'ava_ui_panel': ava_ui_panel, 'ava_ui_set': ava_ui_set,
      'ava_ui_screen': ava_ui_screen, 'ava_ui_put': ava_ui_put, 'ava_ui_words': ava_ui_words,
      'ava_image': ava_image, 'ava_layer': ava_layer, 'ava_place': ava_place,
      'ava_filter': ava_filter, 'ava_effect': ava_effect, 'ava_effects': ava_effects, 'ava_effect_off': ava_effect_off,
      'ava_effect_on': ava_effect_on, 'ava_effect_remove': ava_effect_remove, 'ava_find': ava_find, 'ava_export': ava_export, 'ava_fill': ava_fill, 'ava_cut': ava_cut,
      'ava_gradient': ava_gradient, 'ava_text': ava_text, 'ava_fonts': ava_fonts,
      'ava_curved_text': ava_curved_text, 'ava_stem': ava_stem, 'ava_leaf': ava_leaf,
      'ava_shape': ava_shape, 'ava_shape_style': ava_shape_style, 'ava_mode': ava_mode, 'ava_group': ava_group,
      'ava_stroke': ava_stroke, 'ava_mask': ava_mask, 'ava_mask_remove': ava_mask_remove,
      'ava_pixel_art': ava_pixel_art, 'ava_sheet': ava_sheet}

def _by_name(helper):
    """An image can be said by its name wherever a helper takes one."""
    def call(*args, **more):
        said = args[0] if args else more.get('image')
        if isinstance(said, str):
            plain = lambda s: s.lower().replace('-', '').replace(' ', '')
            real = next((n for n in [*_open, *ava_images()] if plain(n) == plain(said)), None)
            if real is None:
                raise ValueError(f'There is no image called "{said}" here. This work has: {sorted({*_open, *ava_images()})}. ava_image("{said}") starts a new one.')
            if args:
                args = (ava_image(real), *args[1:])
            else:
                more['image'] = ava_image(real)
        return helper(*args, **more)
    call.__name__, call.__doc__ = helper.__name__, helper.__doc__
    return call

def _only_a_look(helper):
    """Looking never undoes the work: her fixes were lost three times over to a wrong
    name in the last line (26 Dec 2026)."""
    def call(*args, **more):
        try:
            return helper(*args, **more)
        except Exception as e:
            result['warnings'].append(f'{helper.__name__} could not show that, and everything else went ahead: {str(e)[:300]}')
    call.__name__, call.__doc__ = helper.__name__, helper.__doc__
    return call

for _n, _h in list(ns.items()):   # the logo helpers take a name themselves, and start a new image from it
    if _n.startswith('ava_') and _n not in ('ava_logo', 'ava_logo_set') and _h.__code__.co_argcount and _h.__code__.co_varnames[0] == 'image':
        ns[_n] = _by_name(_h)
for _n in ('ava_show', 'ava_proof'):
    ns[_n] = _only_a_look(ns[_n])
try:
    with open(script_path, encoding='utf-8') as f:
        source = f.read()
    try:
        code = compile(source, 'script.py', 'exec')
    except SyntaxError:
        # dict(kind="arc", from=20): "from" is Python's own word, so it could not be written that way.
        if not re.search(r'\bfrom\s*=(?!=)', source):
            raise
        code = compile(re.sub(r'\bfrom\s*=(?!=)', 'from_=', source), 'script.py', 'exec')
    exec(code, ns)
except BaseException as e:   # the saved work must stay as it was
    result['error'] = ''.join(traceback.format_exception(type(e), e, e.__traceback__)[-12:])
    if 'NoneType' in str(e) and _not_found:
        result['error'] += f'\nava_find came back with nothing earlier in this script: {_not_found[-1]}'
    shutil.rmtree(_STAGE, ignore_errors=True)
    shutil.rmtree(_TMP, ignore_errors=True)
    emit()
    raise SystemExit(0)

# ── Save, export, preview ────────────────────────────────────────────────────
try:
    if not _open:
        raise RuntimeError('The script made no image. Start with: img = ava_image("name", 512, 512)')
    saved_any = False
    for name, img in _open.items():
        if not img.get_layers():
            # Saving one crashes GIMP's PNG writer, and an empty file on the
            # stage is what split the title logo in two.
            result['warnings'].append(f'"{name}" has no layers, so it was not saved. Saved images here: {ava_images()}.')
            continue
        saved_any = True
        _save(img, name + '.xcf')
        copy = img.duplicate()
        copy.merge_visible_layers(Gimp.MergeType.CLIP_TO_IMAGE)
        _palette_look(copy, img, keep_indexed=True)
        _save(copy, name + '.png')
        copy.delete()
        result['images'].append({'name': name, 'width': img.get_width(), 'height': img.get_height(),
                                 'layers': len(img.get_layers())})
        lines, warns = _report(name, img)
        if _logo_note(img) is not None or (_part(img, 'Mark') is not None and _part(img, 'Name') is not None):
            warns = warns + [f'{name}: {w}' for w in _logo_faults(img)]
        result['report'] += lines
        result['warnings'] += warns
        result['fonts'][name] = _fonts_in(img)
    # Hers and nowhere on this computer: when it is installed too, GIMP lists it twice.
    if _typed_ours:
        listed = [f.get_name() for f in Gimp.fonts_get_list('')]
        result['ourFonts'] = sorted(_NICE[n] for n in _typed_ours if listed.count(n) < 2)
    if not saved_any:
        raise RuntimeError(f'Nothing to save: no image here has any layers. Saved images in this work: {ava_images()}. Open one by name, or add a layer.')
    # Finals are put in place last, so a failed run can't add one.
    finals_path = os.path.join(ASSET_DIR, 'finals.json')
    try:
        finals = json.load(open(finals_path, encoding='utf-8'))
    except Exception:
        finals = []
    finals += [f for f in _new_finals if f not in finals]
    if _new_finals:
        with open(_staged('finals.json'), 'w', encoding='utf-8') as fh:
            json.dump(finals, fh, indent=2)
        result['newFinals'] = _new_finals
        result['words'] = [str(l.get_text() or '')[:400] for img in _open.values() for l in _all_layers(img.get_layers()) if l.is_text_layer() and l.get_visible()][:200]
        # Each new final as it really is, for the brief's exact sizes (plan G3).
        result['finalFacts'] = [_final_facts(r) for r in _new_finals]
    # Preview: the finished files once there are any. Until then, the piece being
    # worked on: what this run touched, leaving out her tests, so the person can
    # always tell what the focus is. Every image at once told them nothing.
    # One icon in seven sizes is one thing to look at: the largest stands for it.
    # A logo's 30 files are one sheet, on light and on dark.
    sets = [b for b in _logo_bases(finals) if _where(f'exports/{b}-logo-sheet.png')]
    shown = [_where(f'exports/{b}-logo-sheet.png') for b in sets]
    shown += [_where(f) for f in _one_each([f for f in finals if not any(f.startswith(f'final/{b}-') for b in sets)]) if _where(f)]
    if not sets:
        # A UI set is one thing to look at too: the set together, then any screens made from it.
        ui = [(n, s) for n, s in _ui_sets().items() if _where(f'exports/{n}-set.png') and any(f'final/{p}.png' in finals or f'final/{p}-normal.png' in finals for p in s['pieces'])]
        if ui:
            part = lambda f: any(re.match(r'final/' + re.escape(p) + r'(?:-(?:blank-)?(?:' + '|'.join(UI_STATES) + r')|-blank)?(?:@\dx)?(?:\.9)?\.\w+$', f) for _, s in ui for p in s['pieces']) or any(re.match(r'final/' + re.escape(n) + r'-sheet(?:@\dx)?\.png$', f) for n, _ in ui)
            shown = [_where(f'exports/{n}-set.png') for n, _ in ui] + [_where(f) for f in _one_each([f for f in finals if not part(f)]) if _where(f)]
    if not shown:
        saved_names = ava_images()
        pieces = [n for n in saved_names if not _is_test(n)]
        focus = [n for n in pieces if n in _open] or pieces or saved_names
        try:
            chosen = json.load(open(os.path.join(ASSET_DIR, 'main.json'), encoding='utf-8'))
            if chosen in saved_names:
                focus = [chosen]
        except Exception:
            pass
        shown = [_where(n + '.png') for n in focus if _where(n + '.png')]
    names = shown
    cols = (min(len(names), 3) if len(names) <= 6 else 6) or 1
    rows = (len(names) + cols - 1) // cols
    cell = 768 if len(names) == 1 else 512 if len(names) <= 6 else 256
    sheet = Gimp.Image.new(cols * cell, rows * cell, Gimp.ImageBaseType.RGB)
    bg = Gimp.Layer.new(sheet, 'bg', cols * cell, rows * cell, Gimp.ImageType.RGBA_IMAGE, 100, Gimp.LayerMode.NORMAL)
    sheet.insert_layer(bg, None, 0)
    # Left empty on purpose: transparency stays real, so the room can show it.
    for i, n in enumerate(names):
        lay = Gimp.file_load_layer(Gimp.RunMode.NONINTERACTIVE, sheet, _file(n))
        sheet.insert_layer(lay, None, 0)
        w, h = lay.get_width(), lay.get_height()
        k = min((cell - 16) / w, (cell - 16) / h)
        nw, nh = max(1, int(w * k)), max(1, int(h * k))
        lay.scale(nw, nh, False)
        lay.set_offsets((i % cols) * cell + (cell - nw) // 2, (i // cols) * cell + (cell - nh) // 2)
    sheet.merge_visible_layers(Gimp.MergeType.CLIP_TO_IMAGE)
    _save(sheet, 'preview.png')
    sheet.delete()
    # What comes back to her: what she asked to see, else what this run touched.
    try:
        for name, img in list(_open.items()):
            if _screen_note(img):
                _check_screen(name, img)
        if not _looks:
            for name, img in list(_open.items())[:MAX_LOOKS]:
                if img.get_layers() and any(l.get_visible() for l in img.get_layers()):
                    ava_show(img, label=name)
        if _new_finals and JOB.get('inspired'):
            _beside_look(JOB['inspired'], _one_each(_new_finals))
        result['looks'] = _looks
    except Exception as e:
        result['warnings'].append(f'Could not prepare the look: {e}')
    # Everything worked: now, and only now, the work changes.
    _commit()
    result['committed'] = True
    result['files'] = sorted(f for f in os.listdir(ASSET_DIR) if f.endswith(('.xcf', '.png')))
    ex = os.path.join(ASSET_DIR, 'exports')
    if os.path.isdir(ex):
        result['files'] += ['exports/' + f for f in sorted(os.listdir(ex))]
    result['placed'] = _placed
    result['kit_logos'] = list(KIT_LOGOS_USED)
    result['ok'] = True
    result['seconds'] = round(time.time() - STARTED, 1)
except BaseException as e:
    result['error'] = 'The script ran, but saving failed:\n' + \
        ''.join(traceback.format_exception(type(e), e, e.__traceback__)[-8:])
    if os.path.exists(_COMMITTING):
        result['partial'] = True   # part-way through putting files in place: leave the marker
    else:
        shutil.rmtree(_STAGE, ignore_errors=True)
shutil.rmtree(_TMP, ignore_errors=True)
emit()
for img in list(_open.values()):
    try:
        img.delete()
    except Exception:
        pass
`;
