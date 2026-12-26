/**
 * A whole UI set, finished in one call (plan 2026-12-25-gimp-then-blender, part
 * 6, step 2): every piece, every state, every scale, one packed sheet for a game
 * or a design file for an app or website. Placed into the runner as Python.
 *
 * The design file is measured from the finished pictures, never typed in beside
 * them, so what gets built in code cannot disagree with what they agreed to.
 */
// prettier-ignore
export const UI_SET_PY = String.raw`
# ── UI: a whole set ──────────────────────────────────────────────────────────
_set = [None]      # while a set is being made: its scales, and what has been made so far
_ui_files = {}     # finished files that belong to a set, and what each one measured

def _rgba(img):
    lay = img.get_layers()[0]
    W, H = img.get_width(), img.get_height()
    return bytes(lay.get_buffer().get(Gegl.Rectangle.new(0, 0, W, H), 1.0, "R'G'B'A u8", Gegl.AbyssPolicy.NONE))

def _write_png(rel, data, W, H):
    """GIMP takes a quarter of a second a file, and a set is hundreds of them."""
    chunk = lambda kind, body: struct.pack('>I', len(body)) + kind + body + struct.pack('>I', zlib.crc32(kind + body))
    rows = b''.join(b'\x00' + data[y * W * 4:(y + 1) * W * 4] for y in range(H))
    with open(_staged(rel), 'wb') as fh:
        fh.write(b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', W, H, 8, 6, 0, 0, 0)) + chunk(b'sRGB', b'\x00')
                 + chunk(b'IDAT', zlib.compress(rows, 9)) + chunk(b'IEND', b''))

def _image_of(data, W, H):
    img = Gimp.Image.new(W, H, Gimp.ImageBaseType.RGB)
    lay = Gimp.Layer.new(img, 'Art', W, H, Gimp.ImageType.RGBA_IMAGE, 100, Gimp.LayerMode.NORMAL)
    img.insert_layer(lay, None, 0)
    lay.get_buffer().set(Gegl.Rectangle.new(0, 0, W, H), "R'G'B'A u8", data)
    lay.update(0, 0, W, H)
    return img

def _at_scale(flat, image, factor):
    """A flat piece at one of the set's scales."""
    W, H = flat.get_width(), flat.get_height()
    w, h = max(1, round(W * factor)), max(1, round(H * factor))
    c = flat.duplicate()
    if (w, h) != (W, H):
        Gimp.context_set_interpolation(Gimp.InterpolationType.NONE if _pixel_info(image) is not None else Gimp.InterpolationType.CUBIC)
        c.scale(w, h)
        Gimp.context_set_interpolation(Gimp.InterpolationType.CUBIC)
    _palette_look(c, image, keep_indexed=False)
    return c, w, h

_tag = lambda f: '' if f == 1 else f'@{f}x'

def _save_piece(flat, image, folder, stem):
    """One finished picture: as it is, or at every scale while a set is being made."""
    st = _set[0]
    if st is None:
        copy = flat.duplicate()
        _palette_look(copy, image, keep_indexed=True)
        _save(copy, f'{folder}{stem}.png')
        copy.delete()
        return [f'{folder}{stem}.png']
    made = []
    for f in st['scales']:
        c, w, h = _at_scale(flat, image, f / st['at'])
        data = _rgba(c)
        c.delete()
        rel = f'{folder}{stem}{_tag(f)}.png'
        _write_png(rel, data, w, h)
        st['art'].setdefault(f, {})[stem] = (data, w, h)
        corners = [data[(y * w + x) * 4 + 3] for x, y in ((0, 0), (w - 1, 0), (0, h - 1), (w - 1, h - 1))]
        st['facts'][rel] = {'w': round(w / f), 'h': round(h / f), 'alpha': True, 'clear_corners': sum(a < 5 for a in corners)}
        made.append(rel)
    st['pixel'][stem] = _pixel_info(image) is not None
    return made

def _only_shapes(image, stem):
    """Nothing here would go into an SVG as a picture."""
    for l in _all_layers(image.get_layers()):
        if not l.get_visible():
            continue
        if l.get_mask() is not None or l.get_filters() or not (l.is_group() or l.is_text_layer() or _is_shape(l)):
            return False
        if l.is_text_layer() and _letters_path(image, l) is None:
            result['warnings'].append(f'"{l.get_name()}" in "{stem}" was resized or painted on after typing, so its words are a picture now and this piece gets no SVG. Type them again at the right size.')
            return False
    return True

def _save_svg(image, folder, stem, hide=()):
    st = _set[0]
    if not _only_shapes(image, stem) or _pixel_info(image) is not None:
        return []
    # The original, never a copy: GIMP forgets a copied copy's words are text.
    off = [l for l in _all_layers(image.get_layers()) if l.get_name() in hide and l.get_visible()]
    try:
        for l in off:
            l.set_visible(False)
        _write_out(image, f'{folder}{stem}.svg', (max(1, round(image.get_width() / st['at'])), max(1, round(image.get_height() / st['at']))))
    finally:
        for l in off:
            l.set_visible(True)
    return [f'{folder}{stem}.svg']

def _hex(c):
    return '#%02X%02X%02X' % tuple(max(0, min(255, round(v))) for v in c[:3])

def _look_of(flat):
    """What a flat piece really looks like, at drawing size: its box, the colour near
    its top and its bottom, how solid it is, how round its corners are, and the line
    round its edge if it has one."""
    box = _solid_box(flat)
    if box is None:
        return None
    x, y, w, h = box
    data, W = _rgba(flat), flat.get_width()
    at = lambda px, py: data[(py * W + px) * 4:(py * W + px) * 4 + 4]
    def row(part):
        yy = y + min(h - 1, max(0, int(h * part)))
        px = [at(xx, yy) for xx in range(x + w // 6, x + w - w // 6)] or [at(x + w // 2, yy)]
        return tuple(sorted(p[c] for p in px)[len(px) // 2] for c in range(4))
    top, low = row(0.15), row(0.85)
    full = max(top[3], low[3], 1)
    # The outside edge to a part of a pixel: half-covered pixels are half in.
    def start(line):
        for i, p in enumerate(line):
            if p[3] > full * 0.05:
                return i + 1 - min(1, p[3] / full) if p[3] < full * 0.95 else i
        return 0
    mid_x, mid_y = x + w // 2, y + h // 2
    left, head = start([at(xx, mid_y) for xx in range(x, x + w // 2)]), start([at(mid_x, yy) for yy in range(y, y + h // 2)])
    right, foot = start([at(xx, mid_y) for xx in range(x + w - 1, x + w // 2, -1)]), start([at(mid_x, yy) for yy in range(y + h - 1, y + h // 2, -1)])
    # A round corner r, g in at a depth of k, has r = k + g + sqrt(2kg): the middle of many rows.
    rounds = []
    for yy in range(y + math.ceil(head), y + h // 2):
        k = yy + 0.5 - y - head
        g = start([at(xx, yy) for xx in range(x, x + w // 2)]) - left
        if g < 0.7:
            break
        rounds.append(k + g + math.sqrt(2 * k * g))
    radius = min((w - left - right) / 2, (h - head - foot) / 2, sorted(rounds)[len(rounds) // 2]) if len(rounds) > 1 else 0
    # A line round the edge: one even colour, unlike the face, as thick at the side as on top.
    def edge(line, face):
        i = next((i for i, p in enumerate(line) if p[3] > full * 0.95), None)
        if i is None:
            return None
        first, n = line[i], 0
        while i + n < len(line) and max(abs(line[i + n][c] - first[c]) for c in range(3)) <= 6:
            n += 1
        thick = n + (1 - (start(line) % 1) if start(line) % 1 else 0)
        return (first, thick) if n and thick <= min(w, h) * 0.12 and max(abs(first[c] - face[c]) for c in range(3)) > 20 else None
    side, over = edge([at(xx, mid_y) for xx in range(x, x + w // 2)], top), edge([at(mid_x, yy) for yy in range(y, y + h // 2)], top)
    line = None
    if side and over and abs(side[1] - over[1]) <= 1.5 and max(abs(side[0][c] - over[0][c]) for c in range(3)) <= 12:
        line = (side[0], (side[1] + over[1]) / 2)
    return dict(box=(x + left, y + head, w - left - right, h - head - foot), top=top, low=low, radius=radius, line=line)

def _one(v):
    """A length at 1x, to the nearest half pixel, said without a needless .0."""
    v = round(v / _set[0]['at'] * 2) / 2
    return int(v) if v == int(v) else v

def _size_of(look):
    return {'w': round(look['box'][2] / _set[0]['at']), 'h': round(look['box'][3] / _set[0]['at'])}

def _border_of(look):
    return {'border': {'colour': _hex(look['line'][0]), 'width': max(1, _one(look['line'][1]))}} if look['line'] else {}

def _paint(look):
    a, b = _hex(look['top']), _hex(look['low'])
    solid = max(look['top'][3], look['low'][3]) / 255
    if solid < 0.99:
        see = lambda c: f'rgb({c[0]} {c[1]} {c[2]} / {round(c[3] / 255, 2)})'
        a, b = see(look['top']), see(look['low'])
    far = max(abs(p - q) for p, q in zip(look['top'][:3], look['low'][:3]))
    return a if far <= 8 else f'linear-gradient({a}, {b})'

def _note_control(name, flats, blanks, looks, label_art, words=None):
    """Measure a control for the design file."""
    st, out = _set[0], {'states': {}}
    for s in flats:
        look = _look_of(blanks.get(s) or flats[s])
        if look is None:
            continue
        how = looks[s]
        if s in ('normal', 'focused', 'selected') and 'size' not in out:
            out['size'] = _size_of(look)
            out['radius'] = _one(look['radius'])
        fade = float(how.get('opacity', 100)) / 100
        if fade < 1:   # said as opacity, so the colour is the one before it was faded
            look = {**look, **{k: (*look[k][:3], min(255, round(look[k][3] / fade))) for k in ('top', 'low')}}
        one = {'background': _paint(look), **(_border_of(look) if not how.get('ring') else {})}
        if fade < 1:
            one['opacity'] = round(fade, 2)
        if how.get('move'):
            one['move_down'] = _one(int(how['move']))
        if how.get('glow'):
            one['glow'] = how['glow']
        if how.get('ring'):
            colour, gap, width, inside = how['ring'][-1]
            one['line'] = {'colour': colour, 'width': max(1, _one(width)), 'gap': _one(gap), 'inside': bool(inside)}
        out['states'][s] = one
    if label_art is not None:
        data, W, H = _bytes(label_art, 512)
        ink = [i for i in range(W * H) if data[i * 4 + 3] > 252] or [i for i in range(W * H) if data[i * 4 + 3] > 200]
        at = _content(label_art)
        if ink and at:
            out['label'] = {'colour': _hex([sorted(data[i * 4 + c] for i in ink)[len(ink) // 2] for c in range(3)]), 'height': _one(at[3])}
            if words is not None:   # so a screen can say something else in the same lettering
                said = str(words.get_text() or '')
                pt = words.get_font_size()[0]
                # Spacing as a share of the letter size, so it holds at any size.
                out['label'].update(font=words.get_font().get_name(), size=_one(pt), spacing=round(words.get_letter_spacing() / pt, 4) if pt else 0,
                                    caps=len(said) > 1 and said.isupper())
    st['controls'][name] = out

def _css_name(s):
    return re.sub(r'[^a-z0-9]+', '-', str(s).lower()).strip('-') or 'x'

def _design_vars(tokens):
    """The kit's colours and fonts, then whatever she adds, as one flat list."""
    out = {}
    st = _set[0]
    used = [_rgb(c) for c in re.findall(r'#[0-9A-Fa-f]{6}', json.dumps([st['controls'], st['panels']]))]
    kit = KIT._need() if KIT else {}
    near = lambda a, b: max(abs(p - q) for p, q in zip(a, b)) < 0.05
    if kit and not any(near(_rgb(c), u) for c in (kit.get('palette') or {}).values() if c for u in used):
        print(f'None of the colours in the kit "{KIT.name}" are in this set, so the design file leaves the kit out.')
        kit = {}
    if kit:
        out.update({f'colour-{_css_name(k)}': str(v) for k, v in (kit.get('palette') or {}).items() if v})
        out.update({f'font-{_css_name(k)}': f'"{v}"' for k, v in (kit.get('fonts') or {}).items() if v})
    def walk(head, v):
        if isinstance(v, dict):
            for k, inner in v.items():
                walk(f'{head}-{_css_name(k)}' if head else _css_name(k), inner)
        elif isinstance(v, (list, tuple)):
            for i, inner in enumerate(v):
                walk(f'{head}-{i + 1}', inner)
        else:
            text = f'{v:g}px' if isinstance(v, (int, float)) and not isinstance(v, bool) else str(v)
            if re.search(r'[;{}<>]|/\*|url\(', text):
                raise ValueError(f'The token {head} has "{text}", which is not a plain CSS value.')
            out[head] = text
    walk('', tokens or {})
    return out

def _css_border(v):
    return f'border: {v["border"]["width"]}px solid {v["border"]["colour"]}' if 'border' in v else ''

def _write_design(folder, name, use, tokens, order):
    st = _set[0]
    var = _design_vars(tokens)
    doc = {'name': name, 'for': use, 'note': 'Sizes are in px at 1x. Measured from the finished pictures by Ava Supernova.',
           'pieces': order, 'variables': var, 'controls': st['controls'], 'panels': st['panels']}
    with open(_staged(f'{folder}{name}-design.json'), 'w', encoding='utf-8') as fh:
        json.dump(doc, fh, indent=2)
    css = [f'/* {name}: the design, measured from the finished pictures. Sizes are at 1x.',
           '   A start to build from: use real buttons, with real words in them. */']
    if var:
        css += [':root {'] + [f'  --{k}: {v};' for k, v in var.items()] + ['}']
    def rule(pick, body):
        if body:
            css.extend(['', f'{pick} {{'] + [f'  {b};' for b in body] + ['}'])
    for n, c in st['controls'].items():
        me, normal = f'.{_css_name(n)}', c['states'].get('normal')
        if not normal or 'size' not in c:
            continue
        rule(me, ['box-sizing: border-box', f'min-width: {c["size"]["w"]}px', f'min-height: {c["size"]["h"]}px', _css_border(normal) or 'border: 0', f'border-radius: {c["radius"]}px',
                  f'background: {normal["background"]}'] + ([f'color: {c["label"]["colour"]}'] if 'label' in c else []))
        for s, pick in (('hover', f'{me}:hover'), ('pressed', f'{me}:active'), ('focused', f'{me}:focus-visible'),
                        ('selected', f'{me}[aria-pressed="true"], {me}[aria-selected="true"], {me}[aria-checked="true"]'), ('disabled', f'{me}:disabled')):
            v = c['states'].get(s)
            if not v:
                continue
            body = [] if v['background'] == normal['background'] else [f'background: {v["background"]}']
            if 'border' in v and v['border'] != normal.get('border'):
                body.append(_css_border(v))
            if 'opacity' in v:
                body.append(f'opacity: {v["opacity"]}')
            if 'move_down' in v:
                body.append(f'transform: translateY({v["move_down"]}px)')
            line = v.get('line')
            if line and line['inside'] and not line['gap']:
                # Over a piece with its own edge, that edge turns too, and the rest goes inside it.
                own = normal.get('border', {}).get('width', 0)
                body += [f'border-color: {line["colour"]}'] * bool(own) + [f'box-shadow: inset 0 0 0 {max(0, line["width"] - own):g}px {line["colour"]}']
            elif line:
                off = -(line['gap'] + line['width']) if line['inside'] else line['gap']
                body += [f'outline: {line["width"]}px solid {line["colour"]}', f'outline-offset: {off}px']
            if 'glow' in v:
                body.append(f'box-shadow: 0 0 {max(6, round(c["size"]["h"] * 0.2))}px {v["glow"]}')
            rule(pick, body)
    for n, p in st['panels'].items():
        rule(f'.{_css_name(n)}', [_css_border(p)] * ('border' in p) + [f'border-radius: {p["radius"]}px', f'background: {p["background"]}'])
    with open(_staged(f'{folder}{name}-design.css'), 'w', encoding='utf-8') as fh:
        fh.write('\n'.join(css) + '\n')

def _pack(items, gap=2):
    """Where each picture goes on one sheet: tallest first, in rows. Returns
    ({name: (x, y)}, width, height)."""
    order = sorted(items, key=lambda n: (-items[n][2], -items[n][1], n))
    area = sum((w + gap) * (h + gap) for _, w, h in items.values())
    widest = max(w for _, w, _ in items.values()) + gap * 2
    best = None
    wide = 64
    while wide < widest or wide * wide < area:
        wide *= 2
    for W in {wide, wide // 2 if wide // 2 >= widest else wide}:
        x, y, tall, spots = gap, gap, 0, {}
        for n in order:
            _, w, h = items[n]
            if x + w + gap > W:
                x, y, tall = gap, y + tall + gap, 0
            spots[n] = (x, y)
            x, tall = x + w + gap, max(tall, h)
        H = y + tall + gap
        if best is None or max(W, H) < max(best[1], best[2]):
            best = (spots, W, H)
    return best

def _packed_sheets(folder, name):
    st, made = _set[0], []
    for f in st['scales']:
        items = st['art'][f]
        spots, W, H = _pack(items)
        if max(W, H) > 8192:
            result['warnings'].append(f'{name}: the sheet at {f}x would be {W}×{H}, too big for many engines, so it was left out. The single files are all there.')
            continue
        page = bytearray(W * H * 4)
        frames = {}
        for n, (data, w, h) in items.items():
            x, y = spots[n]
            for r in range(h):
                at = ((y + r) * W + x) * 4
                page[at:at + w * 4] = data[r * w * 4:(r + 1) * w * 4]
            frames[n] = {'frame': {'x': x, 'y': y, 'w': w, 'h': h}, 'rotated': False, 'trimmed': False,
                         'spriteSourceSize': {'x': 0, 'y': 0, 'w': w, 'h': h}, 'sourceSize': {'w': w, 'h': h}}
            cut = st['borders'].get(re.sub(r'-(?:blank-)?(?:' + '|'.join(UI_STATES) + r')$', '', n))
            if cut:
                frames[n]['borders'] = dict(zip(('left', 'top', 'right', 'bottom'), (math.ceil(v * f / st['at']) for v in cut)))
        rel = f'{folder}{name}-sheet{_tag(f)}.png'
        _write_png(rel, bytes(page), W, H)
        with open(_staged(rel[:-4] + '.json'), 'w', encoding='utf-8') as fh:
            json.dump({'frames': frames, 'meta': {'app': 'Ava Supernova (GIMP)', 'image': os.path.basename(rel), 'format': 'RGBA8888', 'size': {'w': W, 'h': H}, 'scale': str(f)}}, fh, indent=2)
        made.append(rel)
    return made

def _flow(sizes, room):
    x = y = tall = 0
    spots = []
    gap = 14
    for w, h in sizes:
        if x and x + w > room:
            x, y, tall = 0, y + tall + gap, 0
        spots.append((x, y))
        x, tall = x + w + gap, max(tall, h)
    return spots, max((sx + w for (sx, _), (w, _) in zip(spots, sizes)), default=1), y + tall

def _set_sheet(name, order, on):
    """The set together: large on its own background, then on light and on dark."""
    st = _set[0]
    arts = [st['art'][st['scales'][-1]][n] for n in order]
    sizes = [st['art'][1][n][1:] for n in order]
    room = max(max(w for w, _ in sizes), int((sum(w * h for w, h in sizes) * 2.4) ** 0.5))
    spots, fw, fh = _flow(sizes, room)
    hard = all(st['pixel'].get(n) for n in order)
    def fit(w, h):
        k = min(w / fw, h / fh, 6)
        return int(k) if hard and k >= 1 else k
    big, small = fit(984, 600), fit(480, 300)
    top, low = round(fh * big) + 40, round(fh * small) + 32
    sheet = Gimp.Image.new(1024, top + low, Gimp.ImageBaseType.RGB)
    pics = [_image_of(*a) for a in arts]
    for x0, y0, w, h, back, k in ((0, 0, 1024, top, on, big), (0, top, 512, low, '#F6F6F8', small), (512, top, 512, low, '#121218', small)):
        _block(sheet, x0, y0, w, h, back)
        ox, oy = x0 + (w - fw * k) / 2, y0 + (h - fh * k) / 2
        for pic, (sx, sy), (pw, ph) in zip(pics, spots, sizes):
            _put(sheet, pic, ox + sx * k, oy + sy * k, max(1, round(pw * k)), max(1, round(ph * k)), hard)
    for pic in pics:
        pic.delete()
    sheet.flatten()
    _save(sheet, f'exports/{name}-set.png')
    _keep_look(sheet, f'{name}: the whole set together, on {on}, then on light and on dark')
    sheet.delete()

def _set_states_sheet(name, on):
    """Every control's states in rows, so an odd one out shows."""
    st = _set[0]
    rows = [(n, [s for s in UI_STATES if f'{n}-{s}' in st['art'][1]]) for n in st['controls']]
    for page, start in enumerate(range(0, min(len(rows), 12), 6)):
        part = rows[start:start + 6]
        cols = max(len(s) for _, s in part)
        cell = 1024 // cols
        placed, y = [], 0
        for n, states in part:
            _, w, h = st['art'][1][f'{n}-normal']
            k = min((cell - 16) / w, 130 / h, 5)
            k = int(k) if st['pixel'].get(f'{n}-normal') and k >= 1 else k
            placed.append((n, states, y, max(1, round(w * k)), max(1, round(h * k))))
            y += round(h * k) + 66
        sheet = Gimp.Image.new(1024, y, Gimp.ImageBaseType.RGB)
        _block(sheet, 0, 0, 1024, y, on)
        ink = '#FFFFFF' if _contrast_of((1, 1, 1), _rgb(on)) > 4.5 else '#121218'
        for n, states, y0, w, h in placed:
            _words_on(sheet, n, 8, y0 + 6, ink)
            for i, s in enumerate(states):
                pic = _image_of(*st['art'][st['scales'][-1]][f'{n}-{s}'])
                _put(sheet, pic, i * cell + (cell - w) // 2, y0 + 32, w, h, st['pixel'].get(f'{n}-{s}'))
                pic.delete()
                _words_on(sheet, s, i * cell + 8, y0 + h + 36, ink)
        sheet.flatten()
        _save(sheet, f'exports/{name}-set-states{"" if page == 0 else f"-{page + 1}"}.png')
        _keep_look(sheet, f'{name}: every state of {", ".join(n for n, *_ in placed)}')
        sheet.delete()

_PIECE_KEYS = {'control': ('label', 'states', 'accent', 'change', 'own', 'on', 'stretch'), 'panel': ('borders', 'android', 'on'), 'piece': ()}
_PRESS = {'website': (24, 'a web page needs 24 by 24 at least (WCAG)'), 'app': (44, 'iPhone asks for 44 by 44, and Android for 48 by 48'), 'game': (24, 'small for a mouse, and smaller still for a thumb or a pad')}

def ava_ui_set(name, pieces, use='game', on='#24242c', accent=None, scales=(1, 2, 3), drawn_at=None, tokens=None, sheet=None, final=True):
    """A whole UI set finished in one call. pieces = a list, one dict each:
    dict(name="button-play", kind="control", image="play", label="Word",
    stretch=True) with anything ava_ui_states takes; dict(name="panel",
    kind="panel", image="panel") with anything ava_ui_panel takes; or
    dict(name="tick", image="tick") for a plain piece such as a slot, bar, cursor
    or badge. use = "game", "app" or "website". Every piece comes at every scale
    (name.png, name@2x.png, name@3x.png), and as an SVG when it is all shapes. DRAW
    AT THE BIGGEST SCALE: drawn_at says how many times real size your images are
    (3 unless you say otherwise, 1 for pixel art), so a 48 px high button is
    drawn 144 high. A game also gets one packed sheet and its map per scale; an
    app or website gets name-design.css and name-design.json, measured from the
    pictures, to build from in code. tokens = extra design values, e.g.
    dict(space=[4, 8, 16, 24], shadow=dict(card="0 2px 8px rgb(0 0 0 / 0.2)")); the
    brand kit's colours and fonts go in by themselves. on = the background they
    sit on, accent = the focus and selected colour for them all. It checks every
    piece, and shows you the set together and every state. Big sets need
    timeout_seconds=400."""
    name = _safe_name(name)
    use = str(use).lower()
    if use not in _PRESS:
        raise ValueError(f'use is "game", "app" or "website", not "{use}".')
    scales = sorted({int(s) for s in ((scales,) if isinstance(scales, (int, float)) else scales)} | {1})
    if scales[-1] > 8 or scales[0] < 1:
        raise ValueError('scales are whole numbers from 1 to 8, e.g. (1, 2, 3).')
    _rgb(on)
    if not pieces:
        raise ValueError('Give the pieces: a list of dicts, each with a name and an image.')
    plan, seen = [], set()
    for p in pieces:
        p = dict(p)
        n = _safe_name(p.pop('name', ''))
        if n.lower() in seen:
            raise ValueError(f'Two pieces are called "{n}". Each needs its own name, or one writes over the other.')
        seen.add(n.lower())
        kind = str(p.pop('kind', 'control' if any(k in p for k in ('label', 'states', 'change', 'own')) else 'panel' if 'borders' in p or 'android' in p else 'piece')).lower()
        if kind not in _PIECE_KEYS:
            raise ValueError(f'"{n}": kind is "control", "panel" or "piece", not "{kind}".')
        img = p.pop('image', n)
        odd = [k for k in p if k not in _PIECE_KEYS[kind]]
        if odd:
            raise ValueError(f'"{n}" is a {kind}, which takes no {odd}. It takes image{"".join(", " + k for k in _PIECE_KEYS[kind])}.')
        if isinstance(img, str):
            if _safe_name(img) not in _open and _safe_name(img).lower() not in [s.lower() for s in ava_images()]:
                raise ValueError(f'"{n}": there is no image called "{img}". Images here: {ava_images()}.')
            img = ava_image(img)
        plan.append((n, kind, img, p))
    pixel = [_pixel_info(img) is not None for _, _, img, _ in plan]
    if drawn_at is None:
        if any(pixel) and not all(pixel):
            raise ValueError('Some of these are pixel art and some are not, so say drawn_at: how many times real size they are drawn. Or finish them as two sets.')
        drawn_at = 1 if all(pixel) else scales[-1]
    if not 1 <= float(drawn_at) <= 8:
        raise ValueError('drawn_at is 1 to 8.')
    if scales[-1] > drawn_at and not all(pixel):
        result['warnings'].append(f'{name}: drawn at {drawn_at}x, so {scales[-1]}x is enlarged and will look soft. Draw bigger, or leave that scale out.')
    folder = 'final/' if final else 'exports/'
    st = _set[0] = dict(facts={}, scales=scales, at=drawn_at, art={}, pixel={}, borders={}, controls={}, panels={}, stretched=0)
    made, order = [], []
    try:
        for n, kind, img, p in plan:
            back = p.pop('on', on)
            if kind == 'control':
                made += ava_ui_states(img, n, on=back, accent=p.pop('accent', accent), final=False, _folder=folder, **p)
                order.append(f'{n}-normal')
                size = st['controls'].get(n, {}).get('size')
                need, why = _PRESS[use]
                if size and min(size['w'], size['h']) < need:
                    result['warnings'].append(f'{n}: it is {size["w"]}x{size["h"]} px at real size, and {why}. Make it bigger, or keep that much clear, pressable space round it.')
            elif kind == 'panel':
                made += ava_ui_panel(img, n, on=back, final=False, _folder=folder, **p)
                order.append(n)
            else:
                _not_blank(img, f'{n}.png')
                flat = img.duplicate()
                try:
                    _visible(flat)
                    _flat(flat).resize_to_image_size()
                    made += _save_piece(flat, img, folder, n) + _save_svg(img, folder, n)
                finally:
                    flat.delete()
                order.append(n)
        if sheet if sheet is not None else use == 'game':
            made += _packed_sheets(folder, name)
        extra = ''
        if use != 'game':
            _write_design(folder, name, use, tokens, [n for n, *_ in plan])
            extra = f' {name}-design.css and {name}-design.json hold the colours, sizes, corners and states: the design to build in code, where buttons are real buttons.'
        _set_sheet(name, order, on)
        if st['controls']:
            _set_states_sheet(name, on)
        if final:
            _note_set(name, use, [n for n, *_ in plan])
    finally:
        _set[0] = None
    if final:
        _ui_files.update({f: st['facts'].get(f) for f in made})
        _new_finals.extend(f for f in made if f not in _new_finals)
    print(f'AVA_{"FINAL" if final else "EXPORT"}: the set "{name}", {len(plan)} pieces, {len(made)} files in {folder}, at {", ".join(f"{s}x" for s in scales)}: {", ".join(n for n, *_ in plan)}.{extra} '
          'Look at the set together: does every piece belong, with one light, one line weight, one kind of corner? If it does, STOP and show them; nothing else needs exporting.')
    return made
`;
