/**
 * Logos, inside GIMP: a mark drawn from exact parts, an idea laid out in one
 * call, and the whole finished set from the idea they picked. Placed into the
 * runner as Python.
 *
 * Why (plan 2026-12-25-gimp-then-blender, part 4): the first full logo with Ava
 * took 20 min 47 s. Three of its runs went on hand-worked layout (a name that
 * wrapped, a mark running into the letters) and three long scripts drew the same
 * logo again at other shapes. Layout and finishing are arithmetic, so they live
 * here; the idea is hers.
 *
 * The drawing vocabulary of ava_mark is the Logo tab's (mark-primitives.ts).
 * Every file is written as an SVG of plain shapes, and each PNG is that SVG
 * rendered by GIMP, so the two can never differ.
 */
// prettier-ignore
export const LOGO_PY = String.raw`
# ── Logos ────────────────────────────────────────────────────────────────────
# A shape here is dict(c=[(points, closed), ...], fill, stroke, sw, name), where
# points are (handle in, point, handle out): GIMP's own way of keeping a path.
# letters=True is for words: where two letters touch they join, instead of the
# overlap becoming a hole as it does inside one drawn shape.
_LOGO_NOTE = 'ava-logo'
_LOGO_CANVAS = (1600, 1200)
_LOGO_PARTS = ('Mark', 'Name', 'Line', 'Plate')
_LOGO_FORMS = ('side', 'stacked', 'badge', 'block', 'name', 'mark')
_NIGHT = '#121218'
FAVICON_SIZES = (512, 192, 180, 48, 32, 16)

def _hex_of(colour):
    c = colour.get_rgba_with_space(None) if hasattr(colour, 'get_rgba_with_space') else colour.get_rgba()
    return '#%02X%02X%02X' % tuple(int(round(max(0.0, min(1.0, v)) * 255)) for v in tuple(c)[:3])

def _tidy_hex(colour):
    return _hex_of(Gegl.Color.new(str(colour))) if colour else None

def _triples(path):
    out = []
    for st in path.get_strokes():
        got = path.stroke_get_points(st)
        p, closed = list(got[1]), bool(got[2])
        tri = [((p[i], p[i + 1]), (p[i + 2], p[i + 3]), (p[i + 4], p[i + 5])) for i in range(0, len(p) - 5, 6)]
        if len(tri) > 1:
            out.append((tri, closed))
    return out

def _contours(image, d):
    """An SVG path as contours, any arcs worked out by GIMP."""
    svg = f'<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100" viewBox="0 0 100 100"><path d="{_path_d(d)}"/></svg>'
    scratch = Gimp.Image.new(100, 100, Gimp.ImageBaseType.RGB)
    try:
        ok, paths = scratch.import_paths_from_string(svg, len(svg), True, False)
        if not ok or not paths:
            raise ValueError('That path could not be read. It starts with M and holds only path commands, e.g. "M 4 20 C 4 8, 20 8, 20 20 Z".')
        return [c for p in paths for c in _triples(p)]
    finally:
        scratch.delete()

def _affine(contours, a=1.0, b=0.0, c=0.0, d=1.0, e=0.0, f=0.0):
    at = lambda q: (a * q[0] + c * q[1] + e, b * q[0] + d * q[1] + f)
    return [([(at(h), at(p), at(o)) for h, p, o in tri], closed) for tri, closed in contours]

def _placed_at(items, k, dx, dy):
    """Shapes resized by k, then moved."""
    return [dict(i, c=_affine(i['c'], k, 0, 0, k, dx, dy), sw=i['sw'] * k) for i in items]

def _d_of(contours, places=2):
    n = lambda q: f'{q[0]:.{places}f} {q[1]:.{places}f}'
    out = []
    for tri, closed in contours:
        out.append('M' + n(tri[0][1]))
        for i in range(1, len(tri) + (1 if closed else 0)):
            was, now = tri[i - 1], tri[i % len(tri)]
            straight = math.dist(was[2], was[1]) < 1e-6 and math.dist(now[0], now[1]) < 1e-6
            if straight:
                if i < len(tri):
                    out.append('L' + n(now[1]))
            else:
                out.append(f'C{n(was[2])} {n(now[0])} {n(now[1])}')
        if closed:
            out.append('Z')
    return ''.join(out)

def _flat_of(item):
    """An item's outlines as plain polygons, worked out once."""
    if '_flat' in item and item['_flat'][0] is item['c']:
        return item['_flat'][1]
    polys = []
    for tri, _ in item['c']:
        pts = [tri[0][1]]
        for i in range(1, len(tri) + 1):
            p0, h0, h1, p1 = tri[i - 1][1], tri[i - 1][2], tri[i % len(tri)][0], tri[i % len(tri)][1]
            if math.dist(p0, h0) < 1e-6 and math.dist(p1, h1) < 1e-6:
                pts.append(p1)
                continue
            for s in range(1, 9):
                t = s / 8
                u = 1 - t
                pts.append(tuple(u * u * u * p0[a] + 3 * u * u * t * h0[a] + 3 * u * t * t * h1[a] + t * t * t * p1[a] for a in (0, 1)))
        polys.append(pts)
    item['_flat'] = (item['c'], polys)
    return polys

def _box(items):
    """(left, top, width, height) of what shows."""
    xs, ys = [], []
    for i in items:
        half = i['sw'] / 2 if i['stroke'] else 0
        for poly in _flat_of(i):
            for x, y in poly:
                xs += (x - half, x + half)
                ys += (y - half, y + half)
    if not xs:
        return None
    return min(xs), min(ys), max(xs) - min(xs), max(ys) - min(ys)

def _covers(item, q):
    """Is this spot inside the filled shape? A hole is not."""
    if not item['fill']:
        return False
    x, y = q
    inside = False
    for poly in _flat_of(item):
        j = len(poly) - 1
        for i in range(len(poly)):
            (xi, yi), (xj, yj) = poly[i], poly[j]
            if (yi > y) != (yj > y) and x < (xj - xi) * (y - yi) / (yj - yi) + xi:
                inside = not inside
            j = i
    return inside

def _spots(item, n=13):
    """Places spread over an item, to ask what is under it."""
    if '_spots' in item and item['_spots'][0] is item['c']:
        return item['_spots'][1]
    box = _box([item])
    out = []
    if box and item['fill']:
        for a in range(n):
            for b in range(n):
                q = (box[0] + box[2] * (a + 0.5) / n, box[1] + box[3] * (b + 0.5) / n)
                if _covers(item, q):
                    out.append(q)
    if len(out) < 4:   # too thin to hit: use its own edge
        out = [q for poly in _flat_of(item) for q in poly][:80]
    item['_spots'] = (item['c'], out)
    return out

def _beneath(items, n):
    """The item right under most of item n, or None when it sits on the background."""
    spots = _spots(items[n])
    for j in range(n - 1, -1, -1):
        if sum(1 for q in spots if _covers(items[j], q)) >= len(spots) * 0.5:
            return j
    return None

def _light(colour):
    v = [int(colour[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    v = [s / 12.92 if s <= 0.04045 else ((s + 0.055) / 1.055) ** 2.4 for s in v]
    return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2]

def _contrast(a, b):
    hi, lo = sorted((_light(a), _light(b)), reverse=True)
    return (hi + 0.05) / (lo + 0.05)

def _read_shapes(image, layers, part=''):
    """Layers as shapes, bottom first. Anything that is not a shape is an error:
    a logo has to stay sharp at any size."""
    out, bad = [], []
    def walk(ls, inherited):
        for l in reversed(list(ls)):
            if not l.get_visible():
                continue
            name = l.get_name()
            if l.get_filters():
                bad.append(f'"{name}" has an effect on it')
            elif l.get_mask() is not None:
                bad.append(f'"{name}" has a mask')
            elif l.get_opacity() < 99.5:
                bad.append(f'"{name}" is see-through ({l.get_opacity():g}%)')
            elif l.is_group():
                walk(l.get_children(), inherited or name)
            elif _is_shape(l):
                out.append(dict(c=_triples(l.get_path()), fill=_hex_of(l.get_fill_color()) if l.get_enable_fill() else None,
                                stroke=_hex_of(l.get_stroke_color()) if l.get_enable_stroke() else None,
                                sw=float(l.get_stroke_width()) if l.get_enable_stroke() else 0.0, name=name, part=part or inherited or name, letters=l.get_parasite(_CURVED_NOTE) is not None))
            elif l.is_text_layer():
                p = Gimp.Path.new_from_text_layer(image, l)
                out.append(dict(c=_triples(p), fill=_hex_of(l.get_color()), stroke=None, sw=0.0, name=name, part=part or inherited or name, letters=True))
            else:
                bad.append(f'"{name}" is made of pixels')
    walk(layers, '')
    if bad:
        raise ValueError('A logo is all shapes, so it stays sharp at any size: ' + '; '.join(bad[:6]) + '. Draw it with ava_mark, ava_shape, ava_stem or ava_leaf, with no effects.')
    return [i for i in out if i['c'] and (i['fill'] or i['stroke'])]

def _part(image, name):
    return next((l for l in image.get_layers() if l.get_name() == name), None)

def _logo_note(image):
    p = image.get_parasite(_LOGO_NOTE)
    if p is None:
        return None
    try:
        return json.loads(bytes(p.get_data()).decode('utf-8'))
    except Exception:
        return None

def _set_words(text, font, spacing=0.0):
    """Words as shapes, sized so a capital is 100 tall and stands on y = 0."""
    f, used = _font(font)
    pad = Gimp.Image.new(16, 16, Gimp.ImageBaseType.RGB)
    try:
        def outline(s, gap):
            lay = Gimp.TextLayer.new(pad, s, f, 400.0, Gimp.Unit.pixel())
            pad.insert_layer(lay, None, 0)
            if gap:
                lay.set_letter_spacing(float(gap))
            c = _triples(Gimp.Path.new_from_text_layer(pad, lay))
            pad.remove_layer(lay)
            return c
        cap = _box([dict(c=outline('H', 0), stroke=None, sw=0)])
        k = 100 / cap[3]
        base = cap[1] + cap[3]
        c = _affine(outline(str(text), spacing / k), k, 0, 0, k, 0, -base * k)
        box = _box([dict(c=c, stroke=None, sw=0)])
        if box is None:
            raise ValueError(f'"{text}" draws nothing in {used}.')
        # left: how far in the first letter starts, for putting a real text layer in the same place
        return dict(c=_affine(c, e=-box[0]), w=box[2], down=max(0.0, box[1] + box[3]), up=-box[1], k=k, base=base, left=box[0] / k, font=used, text=str(text), spacing=spacing)
    finally:
        pad.delete()

def _as_word(w, colour, k, x, y, part):
    """Set words at a size: x is the left edge, y the line they stand on."""
    return dict(c=_affine(w['c'], k, 0, 0, k, x, y), fill=colour, stroke=None, sw=0.0, name=part, part=part, letters=w.get('letters', True))

def _arrange(form, mark, name, line, colour, line_colour, mark_scale=1.0, gap=1.0):
    """The mark, name and line side by side or stacked, with a capital of the name
    100 tall. Gives the shapes and where each word stands: (size, left, baseline)."""
    items, words = [], {}
    line_k = 0.0
    if name and line:
        line_k = min(0.36, name['w'] * (1.0 if form == 'side' else 0.96) / line['w'])
    drop = max(46.0, name['down'] + 26.0) if name else 0.0   # from the name's baseline to the top of the line
    deep = (drop + 100 * line_k) if line_k else 0.0
    if form == 'name' or not mark:
        wide = max(name['w'], line['w'] * line_k if line_k else 0)
        words['Name'] = (1.0, (wide - name['w']) / 2, 0.0)
        if line_k:
            words['Line'] = (line_k, (wide - line['w'] * line_k) / 2, deep)
    else:
        mx, my, mw, mh = _box(mark)
        if form == 'side':
            tall = (100 + deep) * (1.3 if line_k else 1.62) * mark_scale
            k = min(tall / mh, tall * 1.5 / mw)
            middle = (-100 + deep) / 2
            items += _placed_at(mark, k, -mx * k, middle - (my + mh / 2) * k)
            x = mw * k + 52 * gap
            words['Name'] = (1.0, x, 0.0)
            if line_k:
                words['Line'] = (line_k, x + (name['w'] - line['w'] * line_k) / 2 if line['w'] * line_k > name['w'] * 0.8 else x, deep)
        else:
            tall = min(360.0, max(200.0, name['w'] * 0.46)) * mark_scale
            k = min(tall / mh, tall * 1.6 / mw)
            wide = max(mw * k, name['w'])
            items += _placed_at(mark, k, wide / 2 - (mx + mw / 2) * k, -100 - 56 * gap - (my + mh) * k)
            words['Name'] = (1.0, (wide - name['w']) / 2, 0.0)
            if line_k:
                words['Line'] = (line_k, (wide - line['w'] * line_k) / 2, deep)
    for part, w, c in (('Name', name, colour), ('Line', line, line_colour)):
        if part in words:
            items.append(_as_word(w, c, *words[part], part))
    return items, words

def _swapped(items, ink, paper, also=None):
    """The same shapes for the other background: ink and paper change places."""
    swap = {ink: paper, paper: ink}
    swap.update({_tidy_hex(a): _tidy_hex(b) for a, b in (also or {}).items()})
    return [dict(i, fill=swap.get(i['fill'], i['fill']), stroke=swap.get(i['stroke'], i['stroke'])) for i in items]

# ── The checks ───────────────────────────────────────────────────────────────
def _is_pale(items, paper):
    """Is this mark drawn for a dark ground? Its biggest shape says so."""
    if not items or not paper:
        return False
    def area(i):
        x, y, w, h = _box([i])
        return w * h
    big = max(items, key=area)
    return (big['fill'] or big['stroke']) == paper

def _faint(items, back, where):
    """What gets lost: too close in colour to what is right behind it."""
    out = []
    for n, i in enumerate(items):
        colour = i['fill'] or i['stroke']
        j = _beneath(items, n)
        under = items[j]['fill'] if j is not None else back
        if j is not None and under == colour and items[j]['part'] == i['part']:
            continue   # a leaf on its own stem: meant to join
        if _contrast(colour, under) < 1.7:
            out.append(f'"{i["name"]}" ({colour}) is lost {where}: it sits on {under}.')
    return out

def _logo_faults(image):
    """What is wrong with a logo as it stands, in words she can act on."""
    note = _logo_note(image)
    top = image.get_layers()
    out = []
    said = {}
    for l in _all_layers(top):
        if not l.get_visible():
            if note:
                out.append(f'"{l.get_name()}" is hidden: a leftover. Remove it, or show it if it belongs.')
            continue
        words = None
        if l.is_text_layer():
            words = l.get_text() if hasattr(l, 'get_text') else Gimp.Item.get_by_id(l.get_id()).get_text()
        elif l.get_parasite(_CURVED_NOTE) is not None:
            words = json.loads(bytes(l.get_parasite(_CURVED_NOTE).get_data()).decode('utf-8')).get('text')
        if words:
            said.setdefault(re.sub(r'\W+', '', words).lower(), []).append(l.get_name())
    for words, names in said.items():
        if words and len(names) > 1:
            out.append(f'The same words are there {len(names)} times ({", ".join(chr(34) + n + chr(34) for n in names)}): remove the one that is left over.')
    if note:
        for l in top:
            if l.get_visible() and l.get_name() not in _LOGO_PARTS:
                out.append(f'"{l.get_name()}" is not part of the logo: a stray layer. Remove it, or if it belongs to the mark, ava_move(layer, into="Mark").')
    try:
        items = _read_shapes(image, top)
    except ValueError as e:
        return out + [str(e)]
    W, H = image.get_width(), image.get_height()
    box = _box(items)
    if box and (box[0] < -1 or box[1] < -1 or box[0] + box[2] > W + 1 or box[1] + box[3] > H + 1):
        out.append('Part of the logo runs off the canvas and is cut off.')
    by = {p: [i for i in items if i['part'] == p] for p in _LOGO_PARTS}
    for i in by['Mark']:
        for w in by['Name'] + by['Line']:
            hits = sum(1 for q in _spots(w, 40) if _covers(i, q)) + sum(1 for q in _spots(i, 20) if _covers(w, q))
            if hits > 1:
                out.append(f'The mark runs into the words: "{i["name"]}" touches "{w["name"]}". Give them room.')
                break
        else:
            continue
        break
    if by['Mark'] and by['Plate']:
        m, p = _box(by['Mark']), _box(by['Plate'])
        share = max(m[2], m[3]) / min(p[2], p[3])
        if share < 0.34:
            out.append(f'The mark is only {share * 100:.0f}% of the badge round it, so it will vanish when small. Make it bigger.')
    ink, paper = (note or {}).get('colour'), (note or {}).get('paper')
    out += _faint(items, '#FFFFFF', 'on a light background')
    if ink and paper:
        out += _faint(_swapped(items, ink, paper), _NIGHT, 'on a dark background, where ink and paper change places')
    return out[:8]

# ── The files ────────────────────────────────────────────────────────────────
def _svg_body(items, k=1.0, dx=0.0, dy=0.0):
    out = []
    for i in _placed_at(items, k, dx, dy):
        line = f' stroke="{i["stroke"]}" stroke-width="{i["sw"]:.2f}" stroke-linejoin="round"' if i['stroke'] else ''
        out.append(f'<path fill="{i["fill"] or "none"}" fill-rule="{"nonzero" if i.get("letters") else "evenodd"}"{line} d="{_d_of(i["c"])}"/>')
    return out

def _one_colour(items, colour, tag):
    """The logo in one ink. What sat in another colour on top is cut out, so a pale
    mark on a dark badge becomes a hole in it instead of disappearing."""
    inked = []
    for n, i in enumerate(items):
        own = i['fill'] or i['stroke']
        j = _beneath(items, n)
        inked.append(True if j is None else inked[j] if (items[j]['fill'] or items[j]['stroke']) == own else not inked[j])
    if all(inked) and not any(i['fill'] and i['stroke'] and i['fill'] != i['stroke'] for i in items):
        return _svg_body([dict(i, fill=colour if i['fill'] else None, stroke=colour if i['stroke'] else None) for i in items])
    shade = {True: '#FFFFFF', False: '#000000'}
    cut = [dict(i, fill=shade[on] if i['fill'] else None,
                stroke=shade[on if not i['fill'] or i['fill'] == i['stroke'] else not on] if i['stroke'] else None) for i, on in zip(items, inked)]
    x, y, w, h = _box(items)
    area = f'x="{x - 2:.2f}" y="{y - 2:.2f}" width="{w + 4:.2f}" height="{h + 4:.2f}"'
    return ['<mask id="' + tag + '" maskUnits="userSpaceOnUse" ' + area + '>'] + _svg_body(cut) + ['</mask>', f'<rect {area} fill="{colour}" mask="url(#{tag})"/>']

def _svg_page(body, w, h, title=None):
    named = f'<title>{title.replace("&", "&amp;").replace("<", "&lt;")}</title>' if title else ''
    return f'<svg xmlns="http://www.w3.org/2000/svg" width="{w}" height="{h}" viewBox="0 0 {w} {h}">{named}{"".join(body)}</svg>'

_drawn = [0]
def _draw_svg(svg):
    """An SVG as a GIMP image, at its own size."""
    _drawn[0] += 1
    path = os.path.join(_TMP, f'logo-{_drawn[0]}.svg')
    with open(path, 'w', encoding='utf-8') as fh:
        fh.write(svg)
    return Gimp.file_load(Gimp.RunMode.NONINTERACTIVE, _file(path))

def _too_fine(items):
    """Does this mark turn to mush in a 16px favicon? Tried on 16 marks (25 Dec 2026):
    a fern with a curl scores 0.24 and a hairline ring 0.34; a bold ring, star, leaf
    or five petals 0.59 and up."""
    return sum(_solid_share(items, px) for px in (12, 13, 16)) / 3 < 0.44

def _solid_share(items, px):
    """How much of a mark still draws solid at px pixels."""
    x, y, w, h = _box(items)
    k = px / max(w, h)
    img = _draw_svg(_svg_page(_svg_body(items, k, (px - w * k) / 2 - x * k, (px - h * k) / 2 - y * k), px, px))
    try:
        lay = img.get_layers()[0]
        some = lay.histogram(Gimp.HistogramChannel.ALPHA, 0.15, 1.0)[6]
        full = lay.histogram(Gimp.HistogramChannel.ALPHA, 0.72, 1.0)[6]
        return full / some if some else 0.0
    finally:
        img.delete()

# ── Drawing a mark ───────────────────────────────────────────────────────────
def _mark_d(el):
    """One simple part as SVG path data, in the 24 by 24 box."""
    kind = el.get('kind')
    x, y = float(el.get('x', 12)), float(el.get('y', 12))
    turn = float(el.get('rotate', 0))
    at = lambda r, deg: (x + r * math.cos(math.radians(deg - 90)), y + r * math.sin(math.radians(deg - 90)))
    p = lambda q: f'{q[0]:.4f} {q[1]:.4f}'
    disc = lambda r: f'M{x - r:.4f} {y:.4f}A{r} {r} 0 1 0 {x + r:.4f} {y:.4f}A{r} {r} 0 1 0 {x - r:.4f} {y:.4f}Z'
    if kind == 'disc':
        return disc(float(el['r']))
    if kind == 'ring':
        return disc(float(el['r'])) + disc(max(0.5, float(el['r']) - float(el['thickness'])))
    if kind == 'polygon':
        n = max(3, int(el['sides']))
        return 'M' + 'L'.join(p(at(float(el['r']), turn + 360 * i / n)) for i in range(n)) + 'Z'
    if kind == 'star':
        n = max(3, int(el['points']))
        d = 'M' + p(at(float(el['outer']), turn))
        for i in range(n):
            mid, tip = at(float(el['inner']), turn + 360 * (i + 0.5) / n), at(float(el['outer']), turn + 360 * (i + 1) / n)
            d += f'Q{p(mid)} {p(tip)}' if float(el.get('curve', 0)) > 0 else f'L{p(mid)}L{p(tip)}'
        return d + 'Z'
    if kind == 'arc':
        ro, a, b = float(el['r']), float(el['from'] if 'from' in el else el['from_']), float(el['to'])
        ri = max(0.5, ro - float(el['thickness']))
        big = 1 if abs(b - a) > 180 else 0
        return f'M{p(at(ro, a))}A{ro} {ro} 0 {big} 1 {p(at(ro, b))}L{p(at(ri, b))}A{ri} {ri} 0 {big} 0 {p(at(ri, a))}Z'
    if kind == 'leaf':
        w, h = float(el['width']) * 2 / 3, float(el['height'])
        k = h * 0.36
        return f'M{x} {y + h / 2}C{x - w} {y + k} {x - w} {y - k} {x} {y - h / 2}C{x + w} {y - k} {x + w} {y + k} {x} {y + h / 2}Z'
    if kind == 'bar':
        x, y, w, h = (float(el[k]) for k in ('x', 'y', 'width', 'height'))
        return _shape_d(dict(rect=(x, y, w, h), radius=min(float(el.get('round', 0)), w / 2, h / 2)))
    if kind == 'chevron':
        half, h, t = float(el['width']) / 2, float(el['height']), float(el['thickness'])
        top, foot, long = y - h / 2, y + h / 2, math.hypot(half, h)
        return f'M{x - half} {foot}L{x} {top}L{x + half} {foot}L{x + half - t * long / h} {foot}L{x} {top + t * long / half}L{x - half + t * long / h} {foot}Z'
    if kind == 'drop':
        r = float(el['r'])
        a = math.degrees(math.acos(0.5))
        return f'M{p(at(r * 2, turn))}L{p(at(r, turn + a))}A{r} {r} 0 1 1 {p(at(r, turn - a))}Z'
    if kind == 'crescent':
        r = float(el['r'])
        off = min(max(float(el['thickness']), 1), r * 1.9)
        u, v = at(1, turn), at(1, turn + 90)
        ux, uy, vx, vy = u[0] - x, u[1] - y, v[0] - x, v[1] - y
        h = math.sqrt(max(0.0, r * r - off * off / 4))
        mx, my = x + off / 2 * ux, y + off / 2 * uy
        return f'M{mx - h * vx:.4f} {my - h * vy:.4f}A{r} {r} 0 1 0 {mx + h * vx:.4f} {my + h * vy:.4f}A{r} {r} 0 0 1 {mx - h * vx:.4f} {my - h * vy:.4f}Z'
    if kind == 'wave':
        w, amp, t, n = float(el['width']), float(el['amplitude']), float(el['thickness']), float(el['cycles'])
        steps = max(12, round(n * 12))
        ys = [(x - w / 2 + w * i / steps, y + amp * math.sin(2 * math.pi * n * i / steps)) for i in range(steps + 1)]
        under = [(a, b + t / 2) for a, b in reversed(ys)]
        return _smooth_d([(a, b - t / 2) for a, b in ys]) + f' L {under[0][0]} {under[0][1]} ' + _smooth_d(under, start=False) + ' Z'
    if kind == 'path':
        return el['d']
    raise ValueError(f'A mark has no part called {kind!r}. Parts: disc, ring, polygon, star, arc, leaf, chevron, bar, drop, crescent, wave, cut, radial, mirror, path.')

def _cut_away(base, holes):
    """The shape with the holes taken off it, where they run over its edge: one true
    outline, curves and all, cut where the two cross."""
    k = 60.0
    def turned(contours, way):
        # Outlines run one way round and holes the other, whichever way they were drawn.
        polys, out = [_flat_of(dict(c=[c])) for c in contours], []
        for i, (tri, _) in enumerate(contours):
            pts = polys[i][0]
            area = sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(pts, pts[1:] + pts[:1]))
            deep = sum(1 for j, q in enumerate(polys) if j != i and _covers(dict(c=[contours[j]], fill='#000000', stroke=None, sw=0.0), pts[0]))
            if (area > 0) != ((deep % 2 == 0) == (way > 0)):
                tri = [(o, p, h) for h, p, o in reversed(tri)]
            out.append(tri)
        return out
    solid, off = turned(base, 1), turned(holes, -1)
    # Which way counts as up is the joiner's business: ask it with the shape alone.
    for sign in (1, -1):
        for nudge in (0.0, 0.11, 0.17, 0.29):
            strokes = [([v for t in tri for q in t for v in (q[0] * k, q[1] * k)], True) for tri in solid]
            strokes += [([v for t in tri for q in t for v in (q[0] * k + nudge, q[1] * k + nudge * 0.7)], True) for tri in off]
            got = _join_once(strokes, lambda w: w * sign > 0)
            if got is None or got is strokes:
                continue
            out = [([tuple((pts[j + n] / k, pts[j + n + 1] / k) for n in (0, 2, 4)) for j in range(0, len(pts) - 5, 6)], True) for pts, _ in got]
            if not out:
                continue
            was, now = (dict(c=c, fill='#000000', stroke=None, sw=0.0) for c in (base, out))
            hole = [dict(c=[c], fill='#000000', stroke=None, sw=0.0) for c in holes]
            spots = _spots(was) + [q for h in hole for q in _spots(h)]
            wrong = sum(1 for q in spots if _covers(now, q) != (_covers(was, q) and not any(_covers(h, q) for h in hole)))
            if wrong <= len(spots) * 0.04:
                return out
    raise ValueError('This hole cannot be cut from that shape: it takes all of it away, or only touches it. Make the hole smaller or move it.')

def _mark_parts(image, el, colour):
    """One part, or the several that radial and mirror make: [(contours, colour, name)]."""
    kind = el.get('kind')
    colour = el.get('colour') or el.get('color') or colour
    if kind == 'radial':
        n, out = max(1, int(el['count'])), []
        for i in range(n):
            a = math.radians(float(el.get('rotate', 0)) + 360 * i / n)
            c, s = math.cos(a), math.sin(a)
            out += [(_affine(k, c, s, -s, c, 12 - 12 * c + 12 * s, 12 - 12 * s - 12 * c), col, nm) for k, col, nm in _mark_parts(image, el['of'], colour)]
        return out
    if kind == 'mirror':
        flat = el.get('axis') == 'horizontal'
        one = _mark_parts(image, el['of'], colour)
        return one + [(_affine(k, *((1, 0, 0, -1, 0, 24) if flat else (-1, 0, 0, 1, 24, 0))), col, nm) for k, col, nm in one]
    if kind == 'cut':
        shape, holes = _mark_parts(image, el['shape'], colour), _mark_parts(image, el['hole'], colour)
        if len(shape) != 1:
            raise ValueError('cut takes one shape to cut from; the hole can be several (radial, mirror).')
        base = dict(c=shape[0][0], fill='#000000', stroke=None, sw=0.0)
        through = False
        for h in holes:
            spots = _spots(dict(c=h[0], fill='#000000', stroke=None, sw=0.0))
            if sum(1 for q in spots if not _covers(base, q)) > len(spots) * 0.02:
                through = True
        if through:   # a wave right across a disc, or a bite out of its edge
            return [(_cut_away(shape[0][0], [c for h in holes for c in h[0]]), colour, 'Cut ' + shape[0][2].lower())]
        return [(shape[0][0] + [c for h in holes for c in h[0]], colour, 'Cut ' + shape[0][2].lower())]
    c = _contours(image, _mark_d(el))
    if kind in ('leaf', 'bar', 'chevron', 'wave') and el.get('rotate'):
        a = math.radians(float(el['rotate']))
        cs, s = math.cos(a), math.sin(a)
        c = _affine(c, cs, s, -s, cs, 12 - 12 * cs + 12 * s, 12 - 12 * s - 12 * cs)
    return [(c, colour, kind.capitalize())]

def ava_mark(image, elements, colour='#111111', name='Mark'):
    """Draw a logo's mark from exact parts, as VECTOR shapes: symmetry is arithmetic,
    not guesswork. Everything lives in a box 24 by 24, centre (12, 12), and lands
    in the middle of the image. elements is one or a list of: dict(kind="disc",
    r=10), ring (r, thickness), polygon (r, sides), star (points, outer, inner,
    curve=1 for needle rays), arc (r, thickness, from, to in degrees, 0 is up), leaf (width, height), chevron (width,
    height, thickness), bar (x, y, width, height, round), drop (r), crescent (r,
    thickness), wave (width, amplitude, thickness, cycles), path (d). Each takes x,
    y, rotate and colour. dict(kind="cut", shape=..., hole=...) is NEGATIVE SPACE,
    a hole in the shape, or right across or off its edge; dict(kind="radial", of=..., count=5) repeats round
    the centre; dict(kind="mirror", of=...) reflects left to right. Mixes with
    ava_stem, ava_leaf and ava_shape on the same image. Returns the group."""
    parts = [p for el in ([elements] if isinstance(elements, dict) else list(elements)) for p in _mark_parts(image, el, colour)]
    if not parts:
        raise ValueError('A mark needs at least one part, e.g. dict(kind="disc", r=10).')
    W, H = image.get_width(), image.get_height()
    k = min(W, H) * 0.8 / 24
    seen, made = {}, []
    for c, col, nm in parts:
        seen[nm] = seen.get(nm, 0) + 1
        made.append(ava_shape(image, _d_of(_affine(c, k, 0, 0, k, W / 2 - 12 * k, H / 2 - 12 * k), 3), fill=col, name=nm if seen[nm] == 1 else f'{nm} {seen[nm]}'))
    return ava_group(image, name, made)

# ── One idea ─────────────────────────────────────────────────────────────────
def _put_group(image, name, items):
    made = []
    for i in items:
        made.append(ava_shape(image, _d_of(i['c'], 3), fill=i['fill'], stroke=i['stroke'], width=i['sw'] or 4.0, name=i['name']))
    return ava_group(image, name, made) if made else None

def _put_words(image, w, colour, k, x, y, part):
    """Set words as a real text layer, exactly where the shapes would be."""
    size = 400.0 * w['k'] * k
    f = size / 400.0
    lay = ava_text(image, w['text'], font=w['font'], size=size, colour=colour, name=part, spacing=w['spacing'] * k)
    lay.set_offsets(int(round(x - w['left'] * f)), int(round(y - w['base'] * f)))
    return lay

def _mark_from(image, mark, ink, paper):
    """The mark's shapes in ink: from this image, or from another idea by name.
    What it IS decides, not what was laid out before: she may have redrawn it."""
    src = image if mark is None else ava_image(mark) if isinstance(mark, str) else mark
    group = _part(src, 'Mark')
    items = _read_shapes(src, [group] if group is not None else [l for l in src.get_layers() if l.get_name() not in _LOGO_PARTS], 'Mark')
    note = _logo_note(src)
    if note and _is_pale(items, note['paper']):
        return _swapped(items, note['colour'], note['paper'])
    return _swapped(items, ink, paper) if _is_pale(items, paper) else items

def ava_logo(image, words=None, line=None, form='side', font=None, colour='#111111', paper='#FFFFFF', solid=False, mark=None,
             line_font=None, line_colour=None, spacing=0.0, line_spacing=14.0, mark_scale=1.0, gap=1.0):
    """Lay out a whole logo idea in one call: no measuring. Draw only the mark first,
    anywhere on the image and at any size (ava_mark, ava_stem, ava_leaf, ava_shape);
    this moves it into place and sets the words beside it. image = the idea's image
    or its name; its canvas becomes 1600 by 1200, clear behind. words = the name as it
    should read; line = a short second line, or None. form = "side" (mark left of
    the name), "stacked" (mark above), "badge" (inside a ring, words curved round
    it), "block" (stacked on a solid square), "name" (only the words), "mark" (only
    the mark). colour = the ink, as it looks on a light background; paper = the pale
    colour it swaps with on a dark one. solid=True fills a badge with ink. mark =
    another idea's name, to use its mark. spacing opens up the letters; mark_scale
    and gap (1.0) adjust the mark's size and the room round it. Call it again to
    change anything: it lays the same mark out afresh. Any leftover text, a clash
    or a lost colour is reported after the run. ava_logo_set finishes it."""
    if form not in _LOGO_FORMS:
        raise ValueError(f'form is one of {", ".join(_LOGO_FORMS)}, not {form!r}.')
    if isinstance(image, str):
        image = ava_image(image, *_LOGO_CANVAS)
    ink, paper = _tidy_hex(colour), _tidy_hex(paper)
    if form != 'mark' and not words:
        raise ValueError('words is the name to set, e.g. words="Fernhollow". Only form="mark" goes without.')
    items = [] if form == 'name' else _mark_from(image, mark, ink, paper)
    if form != 'name' and not items:
        raise ValueError('There is no mark yet. Draw it on this image first (ava_mark, ava_stem, ava_leaf or ava_shape), then call ava_logo. For words alone, form="name".')
    solid = bool(solid) if form == 'badge' else form == 'block'
    font = font or (KIT.font('heading') if KIT and (KIT._data.get('fonts') or {}).get('heading') else 'Sans-serif Bold')
    name = _set_words(words, font, float(spacing)) if words else None
    under = _set_words(line, line_font or font, float(line_spacing) / 0.36) if line and words else None
    line_ink = _tidy_hex(line_colour) if line_colour else ink
    for l in list(image.get_layers()):
        image.remove_layer(l)
    W, H = _LOGO_CANVAS
    image.resize(W, H, 0, 0)
    pale = lambda c: (paper if c == ink else ink if c == paper else c) if solid else c
    if solid:
        items = _swapped(items, ink, paper)
    if form == 'mark':
        x, y, w, h = _box(items)
        k = min(W, H) * 0.72 * mark_scale / max(w, h)
        _put_group(image, 'Mark', _placed_at(items, k, W / 2 - (x + w / 2) * k, H / 2 - (y + h / 2) * k))
    elif form == 'badge':
        cx, cy, R = W / 2, H / 2, H * 0.44
        ring = lambda r, t: (dict(ellipse=(cx - r, cy - r, 2 * r, 2 * r)), dict(ellipse=(cx - r + t, cy - r + t, 2 * (r - t), 2 * (r - t))))
        outer, inner, rim = R * 0.965, R * 0.68, R * 0.012
        plate = []
        if solid:
            plate.append(ava_shape(image, dict(ellipse=(cx - R, cy - R, 2 * R, 2 * R)), fill=ink, name='Badge'))
            plate.append(ava_shape(image, ring(R * 0.955, rim), fill=paper, name='Outer line'))
            outer = R * 0.93
        else:
            plate.append(ava_shape(image, ring(R, R * 0.035), fill=ink, name='Ring'))
        plate.append(ava_shape(image, ring(inner, rim), fill=pale(ink), name='Inner line'))
        mid, band = (outer + inner) / 2, outer - inner
        if under:
            for side, x in (('left', cx - mid), ('right', cx + mid)):
                r = band * 0.075
                plate.append(ava_shape(image, dict(ellipse=(x - r, cy - r, 2 * r, 2 * r)), fill=pale(ink), name=f'Dot {side}'))
        ava_group(image, 'Plate', plate)
        size = lambda w, share: 400.0 * w['k'] * band * share / 100
        room = 190 if under else 250
        ava_curved_text(image, words, (cx, cy), mid, font=name['font'], size=size(name, 0.5), colour=pale(ink), side='top', spacing=band * 0.5 * (0.08 + spacing / 100), fit=room, name='Name')
        if under:
            ava_curved_text(image, line, (cx, cy), mid, font=under['font'], size=size(under, 0.34), colour=pale(line_ink), side='bottom', spacing=band * 0.05, fit=118, name='Line')
        x, y, w, h = _box(items)
        k = inner * 1.62 * mark_scale / math.hypot(w, h)
        _put_group(image, 'Mark', _placed_at(items, k, cx - (x + w / 2) * k, cy - (y + h / 2) * k))
    else:
        laid, at = _arrange('stacked' if form == 'block' else form, items, name, under, pale(ink), pale(line_ink), mark_scale, gap)
        x, y, w, h = _box(laid)
        if form == 'block':
            S = H * 0.86
            _put_group(image, 'Plate', [dict(c=_contours(image, _shape_d(dict(rect=((W - S) / 2, (H - S) / 2, S, S), radius=S * 0.07))), fill=ink, stroke=None, sw=0.0, name='Block')])
            k = min(S * 0.76 / w, S * 0.76 / h)
        else:
            k = min(W * 0.84 / w, H * 0.74 / h)
        dx, dy = W / 2 - (x + w / 2) * k, H / 2 - (y + h / 2) * k
        _put_group(image, 'Mark', _placed_at([i for i in laid if i['part'] == 'Mark'], k, dx, dy))
        for part, word, c in (('Name', name, pale(ink)), ('Line', under, pale(line_ink))):
            if part in at:
                s, left, base = at[part]
                _put_words(image, word, c, s * k, left * k + dx, base * k + dy, part)
    said = dict(words=words, line=line if under else None, form=form, colour=ink, paper=paper, solid=solid, spacing=float(spacing), line_spacing=float(line_spacing),
                font=name['font'] if name else None, line_font=under['font'] if under else None, line_colour=line_ink, mark_scale=mark_scale, gap=gap)
    image.attach_parasite(Gimp.Parasite.new(_LOGO_NOTE, Gimp.PARASITE_PERSISTENT, list(json.dumps(said).encode('utf-8'))))
    if items and _too_fine(items):
        called = next((n for n, i in _open.items() if i.get_id() == image.get_id()), words)
        print(f'"{called}": this mark is too fine for a 16px favicon. If they pick it, draw a simpler version (its boldest one or two shapes) for ava_logo_set(small=...).')
    return image

# ── The finished set ─────────────────────────────────────────────────────────
def _canvas(items, size, square=False, margin=0.05):
    """Where shapes go in a file size pixels on its long side: (k, dx, dy, w, h)."""
    x, y, w, h = _box(items)
    long = max(w, h)
    pad = long * margin
    k = size / (long + 2 * pad)
    W, H = (size, size) if square else (max(1, round((w + 2 * pad) * k)), max(1, round((h + 2 * pad) * k)))
    return k, W / 2 - (x + w / 2) * k, H / 2 - (y + h / 2) * k, W, H

def ava_logo_set(image, file, small=None, size=2048, colour=None, paper=None, dark=None, tile=True, only=None, checked=False):
    """EVERY finished file for the logo they picked, in one call: file="fernhollow"
    makes final/fernhollow-logo (as designed), -side, -stacked, -mark and -name,
    each -on-light and -on-dark as SVG and PNG; -logo and -mark in one colour,
    -black and -white; and fernhollow-favicon in every size with an .ico. All
    shapes, all clear behind, PNGs size pixels on the long side. Shows you the lot
    on one sheet, then the favicon blown up. image = the idea ava_logo made (or its
    name). small = a simpler image of the mark for a favicon of 32 pixels and under,
    needed when the run says the mark is too fine. dark = {"#ink": "#other"} when a
    colour needs its own version on dark. tile=False leaves the square off the
    favicon. only=("favicon",) or ("logo", "side", ...) makes just those again. A
    logo you laid out by hand works too, if its layers are grouped as "Mark",
    "Name", "Line" and "Plate"; then give colour= and paper=. It refuses while
    something is wrong with the logo; checked=True goes ahead when you have looked
    and it is meant."""
    image = ava_image(image) if isinstance(image, str) else image
    base = _safe_name(file).lower()
    note = _logo_note(image) or {}
    ink, paper = _tidy_hex(colour) or note.get('colour'), _tidy_hex(paper) or note.get('paper')
    if not ink or not paper:
        raise ValueError('This logo was laid out by hand, so say its two colours: colour="#hex" for the ink on a light background, paper="#hex" for the pale one it swaps with.')
    if isinstance(dark, str):
        # One colour, not a pair: a dark one is the background, which the swap already suits; a pale one is the ink to use there.
        pale = sum(int(_tidy_hex(dark)[n:n + 2], 16) for n in (1, 3, 5)) > 384
        dark = {ink: _tidy_hex(dark)} if pale else None
    wrong = _logo_faults(image)
    if wrong and not checked:
        raise ValueError('Not finished yet, because this logo still has something wrong:\n- ' + '\n- '.join(wrong) + '\nFix it, then call this again. If you have looked and it is meant to be that way, pass checked=True.')
    main = _read_shapes(image, image.get_layers())
    if not main:
        raise ValueError('There is nothing on this image to finish.')
    form = note.get('form')
    group = _part(image, 'Mark')
    mark = _read_shapes(image, [group], 'Mark') if group is not None else []
    if _is_pale(mark, paper):   # it sits on a dark plate: off it, it is ink again
        mark = _swapped(mark, ink, paper)
    # The words are set again from what was asked for: round a badge they are curved.
    def words_of(part, spacing, font):
        l = _part(image, part)
        if l is None:
            return None
        if l.is_text_layer():
            t = l if hasattr(l, 'get_text') else Gimp.Item.get_by_id(l.get_id())
            n = t.get_font().get_name()
            k = _set_words(t.get_text(), _NICE.get(n, n))['k']
            return _set_words(t.get_text(), _NICE.get(n, n), float(t.get_letter_spacing()) * 400.0 * k / float(t.get_font_size()[0]))
        curved = l.get_parasite(_CURVED_NOTE)
        if curved is not None:
            said = json.loads(bytes(curved.get_data()).decode('utf-8'))
            return _set_words(said['text'], said['font'], spacing)
        items = _read_shapes(image, [l], part)   # lettering of her own
        x, y, w, h = _box(items)
        return dict(c=_affine([c for i in items for c in i['c']], 100 / h, 0, 0, 100 / h, -x * 100 / h, -(y + h) * 100 / h), w=w * 100 / h, down=0.0, up=100.0, letters=False)
    name = words_of('Name', note.get('spacing', 0.0), note.get('font'))
    line = words_of('Line', note.get('line_spacing', 14.0) / 0.36, note.get('line_font'))
    line_ink = note.get('line_colour') or ink
    pieces = {'logo': main}
    look = lambda f, m, l: _arrange(f, m, name, l, ink, line_ink, note.get('mark_scale', 1.0) if form in ('side', 'stacked') else 1.0, note.get('gap', 1.0))[0]
    if mark and name:
        if form != 'side':
            pieces['side'] = look('side', mark, line)
        if form != 'stacked':
            pieces['stacked'] = look('stacked', mark, line)
    if mark and form != 'mark':
        pieces['mark'] = mark
    if name and form != 'name':
        pieces['name'] = look('name', [], None)
    want = set(only) if only and not isinstance(only, str) else {only} if only else None
    if want and want - set(pieces) - {'favicon'}:
        raise ValueError(f'only= takes {", ".join(list(pieces) + ["favicon"])}, not {", ".join(sorted(want - set(pieces) - {"favicon"}))}.')
    title = str(note.get('words') or base)
    made, sheet = [], {}
    def write(rel, svg):
        with open(_staged(rel), 'w', encoding='utf-8') as fh:
            fh.write(svg)
        made.append(rel)
    def picture(rel, svg):
        img = _draw_svg(svg)
        _save(img, rel)
        img.delete()
        made.append(rel)
    for piece, items in pieces.items():
        square = piece == 'mark' or (piece == 'logo' and form == 'mark')
        k, dx, dy, W, H = _canvas(items, int(size), square)
        items = _placed_at(items, k, dx, dy)
        looks = {'on-light': _svg_body(items), 'on-dark': _svg_body(_swapped(items, ink, paper, dark))}
        if piece in ('logo', 'mark'):
            looks['black'] = _one_colour(items, '#000000', 'cut')
            looks['white'] = _one_colour(items, '#FFFFFF', 'cut')
        for how, body in looks.items():
            sheet[(piece, how)] = (body, W, H)
            if want is None or piece in want:
                svg = _svg_page(body, W, H, title)
                write(f'final/{base}-{piece}-{how}.svg', svg)
                picture(f'final/{base}-{piece}-{how}.png', svg)
    fav = mark or main
    small_items = None
    if small is not None:
        small_items = _mark_from(ava_image(small) if isinstance(small, str) else small, None, ink, paper)
        if not small_items:
            raise ValueError('small is an image with the simpler mark drawn on it, and that one is empty.')
    fine = _too_fine(small_items or fav)
    if want is None or 'favicon' in want:
        def fav_svg(s):
            items = small_items if small_items and s <= 32 else fav
            x, y, w, h = _box(items)
            if not tile:
                k = s * 0.94 / max(w, h)
                return _svg_page(_svg_body(items, k, s / 2 - (x + w / 2) * k, s / 2 - (y + h / 2) * k), s, s)
            k = s * (0.76 if s <= 32 else 0.68) / max(w, h)
            plate = f'<rect width="{s}" height="{s}" rx="{s * 0.2:.2f}" fill="{ink}"/>'
            return _svg_page([plate] + _svg_body(_swapped(items, ink, paper), k, s / 2 - (x + w / 2) * k, s / 2 - (y + h / 2) * k), s, s)
        for s in FAVICON_SIZES:
            picture(f'final/{base}-favicon-{s}.png', fav_svg(s))
        drawn = {s: _draw_svg(fav_svg(s)) for s in ICO_SIZES}
        _write_ico(drawn[256], f'final/{base}-favicon.ico', None, ICO_SIZES, lambda s: drawn[s])
        for img in drawn.values():
            img.delete()
        made.append(f'final/{base}-favicon.ico')
        if fine:
            result['warnings'].append(f'The favicon is mush at 16px: the {"small version" if small_items else "mark"} is too fine. Draw a simpler one on its own image (its boldest one or two shapes, no thin lines) and run ava_logo_set(..., small=that, only=("favicon",)).')
    _new_finals.extend(f for f in made if f not in _new_finals)
    _logo_sheet(base, sheet, ink)
    if any('favicon' in f for f in made):
        _icon_sheet(f'{base}-favicon', list(FAVICON_SIZES))
    print(f'"{base}" is finished: {len(made)} files in final/ ({", ".join(dict.fromkeys(f.split("/")[1][len(base) + 1:].split("-")[0].split(".")[0] for f in made))}). '
          'Look at the sheet. If it is right, STOP and show them; nothing else needs exporting.')

def _logo_sheet(base, sheet, ink):
    """Everything on one page, light and dark, for her to judge and for the stage."""
    night = ink if _light(ink) < 0.18 else _NIGHT
    W, gap = 1600, 0
    rows = [(460, [('logo', 'on-light', '#FFFFFF'), ('logo', 'on-dark', night)])]
    extra = [p for p in ('side', 'stacked', 'name') if (p, 'on-light') in sheet]
    if extra:
        rows.append((300, [(p, 'on-dark' if n % 2 else 'on-light', night if n % 2 else '#F4F4F6') for n, p in enumerate(extra)]))
    last = [('logo', 'black', '#FFFFFF'), ('logo', 'white', '#6E6E78')]
    if ('mark', 'on-light') in sheet:
        last = [('mark', 'on-light', '#FFFFFF'), ('mark', 'on-dark', night)] + last
    rows.append((300, last))
    body, y, n = [], 0, 0
    for tall, cells in rows:
        wide = W / len(cells)
        for i, (piece, how, back) in enumerate(cells):
            art, w, h = sheet[(piece, how)]
            n += 1
            art = [a.replace('id="cut"', f'id="cut{n}"').replace('url(#cut)', f'url(#cut{n})') for a in art]
            k = min(wide * 0.84 / w, tall * 0.84 / h)
            body.append(f'<rect x="{i * wide:.1f}" y="{y}" width="{wide + 0.5:.1f}" height="{tall}" fill="{back}"/>'
                        f'<g transform="translate({i * wide + (wide - w * k) / 2:.2f} {y + (tall - h * k) / 2:.2f}) scale({k:.5f})">{"".join(art)}</g>')
        y += tall
    img = _draw_svg(_svg_page(body, W, y))
    _save(img, f'exports/{base}-logo-sheet.png')
    _keep_look(img, f'{base}: the whole set on one sheet, on light and dark, and in one colour')
    img.delete()

def _logo_bases(finals):
    """The logo sets among the finished files, by name."""
    return [m.group(1) for m in (re.match(r'final/(.+)-logo-on-light\.png$', f) for f in finals) if m]
`;
