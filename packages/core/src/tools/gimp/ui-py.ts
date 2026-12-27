/**
 * UI pieces, inside GIMP: every state of a button from one drawing, and panels
 * that stretch. Placed into the runner as Python.
 *
 * Why (plan 2026-12-25-gimp-then-blender, part 6): a button's states only work
 * when nothing moves between them, and a panel only stretches when its corners
 * are left alone. Both are measuring, not taste, so they are done and checked
 * here; how the piece looks is hers.
 *
 * The border numbers were checked on 26 Dec 2026: Unity's spriteBorder is left,
 * bottom, right, top; Godot's margins are pixels; Android marks stretch on the
 * left and top edges in black; CSS slices run top, right, bottom, left. Unreal's
 * docs don't say its margin is a share of the image, but its source does
 * (ElementBatcher.cpp multiplies it by the texture's size).
 */
// prettier-ignore
export const UI_PY = String.raw`
# ── UI: reading pixels ───────────────────────────────────────────────────────
UI_STATES = ('normal', 'hover', 'pressed', 'disabled', 'focused', 'selected')

def _bytes(img, most=None):
    """(rgba bytes, width, height) of what shows, colour already multiplied by
    alpha, so see-through pixels are equal whatever colour hides in them."""
    c = img.duplicate()
    try:
        _visible(c)
        lay = _flat(c)
        lay.resize_to_image_size()
        W, H = c.get_width(), c.get_height()
        if most and max(W, H) > most:
            k = most / max(W, H)
            W, H = max(1, round(W * k)), max(1, round(H * k))
            c.scale(W, H)
            lay = c.get_layers()[0]
        return bytes(lay.get_buffer().get(Gegl.Rectangle.new(0, 0, W, H), 1.0, "R'aG'aB'aA u8", Gegl.AbyssPolicy.NONE)), W, H
    finally:
        c.delete()

def _step(a, b):
    """The biggest difference between two rows (or columns) of pixels, 0-255."""
    return max(map(abs, map(int.__sub__, a, b))) if a else 0

def _column_steps(data, W, H):
    cols = [b''.join(data[x * 4 + ch::W * 4] for ch in range(4)) for x in range(W)]
    return [_step(cols[x], cols[x + 1]) for x in range(W - 1)]

def _row_steps(data, W, H):
    rows = [data[y * W * 4:(y + 1) * W * 4] for y in range(H)]
    return [_step(rows[y], rows[y + 1]) for y in range(H - 1)]

def _linear(v):
    return v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4

def _contrast_of(a, b):
    la, lb = (0.2126 * _linear(c[0]) + 0.7152 * _linear(c[1]) + 0.0722 * _linear(c[2]) for c in (a, b))
    return (max(la, lb) + 0.05) / (min(la, lb) + 0.05)

def _rgb(hex_):
    hex_ = str(hex_)
    if not re.fullmatch(r'#[0-9a-fA-F]{6}', hex_):
        raise ValueError(f'"{hex_}" is not a colour like "#2F5D50".')
    return tuple(int(hex_[i:i + 2], 16) / 255 for i in (1, 3, 5))

def _mean_on(data, where, back):
    """The average colour of those pixels, laid on a background, 0-1 each."""
    n = max(1, len(where))
    return tuple(sum(data[i * 4 + ch] + (255 - data[i * 4 + 3]) * back[ch] for i in where) / n / 255 for ch in range(3))

def _body_alpha(data):
    """How solid the piece itself is, 1-255: glass may be a third as solid as a
    plain button, and still has an edge. Its shadow and glow are fainter again."""
    seen = [0] * 32
    for a in data[3::4]:
        if a > 15:
            seen[a >> 3] += a
    return min(255, max(range(32), key=seen.__getitem__) * 8 + 7) if any(seen) else 0

def _as_solid(img):
    """The same picture with the piece itself made solid, so its edge can be found."""
    data, W, H = _bytes(img)
    body = _body_alpha(data)
    lift = bytes(min(255, a * 255 // body) if body else 0 for a in range(256))
    c = Gimp.Image.new(W, H, Gimp.ImageBaseType.RGB)
    lay = Gimp.Layer.new(c, 'Solid', W, H, Gimp.ImageType.RGBA_IMAGE, 100, Gimp.LayerMode.NORMAL)
    c.insert_layer(lay, None, 0)
    full = bytearray(data)
    full[3::4] = data[3::4].translate(lift)
    rect = Gegl.Rectangle.new(0, 0, W, H)
    lay.get_buffer().set(rect, "R'G'B'A u8", bytes(full))
    lay.update(0, 0, W, H)
    return c

def _solid_box(img):
    """The piece itself, leaving out soft shadow and glow: (x, y, w, h)."""
    c = _as_solid(img)
    try:
        lay = c.get_layers()[0]
        c.select_item(Gimp.ChannelOps.REPLACE, lay)
        Gimp.Selection.sharpen(c)
        b = Gimp.Selection.bounds(c)
        return (b[2], b[3], b[4] - b[2], b[5] - b[3]) if b[1] else None
    finally:
        c.delete()

# ── UI: states ───────────────────────────────────────────────────────────────
_STATE_KEYS = ('light', 'saturation', 'opacity', 'move', 'tint', 'ring', 'glow')

def _ring(img, piece, colour, gap, width, inside):
    """A line round the piece (a flat image of it alone), gap away from its edge: drawn four times too big
    and shrunk, because growing a selection leaves jagged curves."""
    W, H = img.get_width(), img.get_height()
    hard = _pixel_info(img) is not None
    k = 1 if hard else max(1, min(4, 4096 // max(W, H)))
    c = _as_solid(piece)
    try:
        c.scale(W * k, H * k)
        art = c.get_layers()[0]
        ring = Gimp.Layer.new(c, 'Ring', W * k, H * k, Gimp.ImageType.RGBA_IMAGE, 100, Gimp.LayerMode.NORMAL)
        c.insert_layer(ring, None, 0)
        Gimp.context_set_foreground(Gegl.Color.new(colour))
        def pick(by):
            c.select_item(Gimp.ChannelOps.REPLACE, art)
            Gimp.Selection.sharpen(c)
            if by > 0:
                Gimp.Selection.grow(c, by)
            elif by < 0:
                Gimp.Selection.shrink(c, -by)
        near, far = round(gap * k), round((gap + width) * k)
        pick(-near if inside else far)
        if Gimp.Selection.is_empty(c):
            return
        ring.edit_fill(Gimp.FillType.FOREGROUND)
        pick(-far if inside else near)
        if not Gimp.Selection.is_empty(c):
            ring.edit_clear()
        Gimp.Selection.none(c)
        c.remove_layer(art)
        c.scale(W, H)
        lay = Gimp.Layer.new_from_drawable(c.get_layers()[0], img)
        img.insert_layer(lay, None, 0)
        lay.set_offsets(0, 0)
    finally:
        c.delete()

def _only(image, names):
    """Just those layers, as one flat image the size of the drawing."""
    img = image.duplicate()
    def lone(l, kept):
        mine = kept or l.get_name() in names
        inside = [lone(c, mine) for c in l.get_children()] if l.is_group() else []
        keep = l.get_visible() and (mine or any(inside))
        l.set_visible(keep)
        return keep
    for l in img.get_layers():
        lone(l, False)
    if not any(l.get_visible() for l in img.get_layers()):
        img.delete()
        raise ValueError(f'The label {sorted(names)} is hidden, so there is nothing to read. Show it, or leave label out.')
    _flat(img).resize_to_image_size()
    return img

def _state_image(image, hide, how, words, room):
    """One state as its own flat image, the same size as the drawing. words = the
    label alone, kept as it was drawn: a pressed button darkens, its words don't."""
    img = image.duplicate()
    for l in _all_layers(img.get_layers()):
        if l.get_name() in hide:
            l.set_visible(False)
    _visible(img)
    lay = _flat(img)
    lay.resize_to_image_size()
    light, sat = float(how.get('light', 0)), float(how.get('saturation', 0))
    if light or sat:
        ava_filter(lay, 'gimp:hue-saturation', apply=True, lightness=light / 100, saturation=sat / 100)
    if how.get('gain'):
        ava_filter(lay, 'gegl:exposure', apply=True, exposure=float(how['gain']))
    if how.get('thicker'):
        under = Gimp.Layer.new_from_drawable(lay, img)
        img.insert_layer(under, None, 1)
        under.set_opacity(60.0)
        lay = _flat(img)
    if how.get('tint'):
        _rgb(how['tint'])
        img.select_item(Gimp.ChannelOps.REPLACE, lay)
        wash = Gimp.Layer.new(img, 'Tint', img.get_width(), img.get_height(), Gimp.ImageType.RGBA_IMAGE, 30, Gimp.LayerMode.NORMAL)
        img.insert_layer(wash, None, 0)
        Gimp.context_set_foreground(Gegl.Color.new(how['tint']))
        wash.edit_fill(Gimp.FillType.FOREGROUND)
        Gimp.Selection.none(img)
        lay = _flat(img)
    if words is not None:
        top = Gimp.Layer.new_from_drawable(words.get_layers()[0], img)
        img.insert_layer(top, None, 0)
        if sat <= -50:   # switched off: the words fade with it
            ava_filter(top, 'gimp:hue-saturation', apply=True, saturation=sat / 100)
        lay = _flat(img)
        lay.resize_to_image_size()
    if how.get('opacity', 100) != 100:
        lay.set_opacity(float(how['opacity']))
    if how.get('ring'):
        piece = img.duplicate()
        for l in piece.get_layers():
            l.set_opacity(100.0)
        try:
            for colour, gap, width, inside in how['ring']:
                _ring(img, piece, colour, gap, width, inside)
        finally:
            piece.delete()
    if how.get('glow'):
        halo = ava_glow(img, None, radius=max(2.0, room['size'] * 0.06), opacity=70.0, colour=how['glow'], name='Glow')
        halo.set_mode(Gimp.LayerMode.NORMAL)
        ava_move(halo, to='bottom')
    move = int(how.get('move', 0))
    if move:
        for l in img.get_layers():
            _, x, y = l.get_offsets()
            l.set_offsets(x, y + move)
    out = _flat(img)
    out.resize_to_image_size()
    out.set_name('Art')
    return img

def ava_ui_states(image, name, label=None, states=UI_STATES, accent=None, change=None, own=None, on='#24242c', stretch=None, final=True, _folder=None):
    """Every state of a button, tab, slot or other control from ONE drawing, each
    file the same size with the piece in the same place, so nothing jumps:
    name-normal.png, name-hover.png, name-pressed.png and so on. Draw the normal
    one; the rest are worked out: hover lighter, pressed darker, disabled grey and
    faint, focused with a ring round it, selected with a line inside its edge.
    label = the layer (or layers) holding the words or symbol: you then also get
    name-blank-normal.png and so on, for words set by the game or app. accent =
    the colour of the focus ring and selected line; without one they are picked
    to show up. change = your own touch to a state, e.g. change=dict(pressed=
    dict(move=3, light=-18), hover=dict(glow="#ffcc66")); it takes light and
    saturation (-100 to 100), opacity (0-100), move (pixels down), tint, ring
    and glow (a colour, or None for no ring). own = states you drew yourself, e.g.
    own=dict(disabled="broken button"), each an image the same size. stretch =
    True, or its borders, when it will be stretched: see ava_ui_panel. It checks
    that the states line up, look different and can be read on 'on', the
    background it will sit on, and shows them all."""
    name = _safe_name(name)
    states = [str(s).lower() for s in ((states,) if isinstance(states, str) else states)]
    change = {str(k).lower(): dict(v) for k, v in (change or {}).items()}
    own = {str(k).lower(): v for k, v in (own or {}).items()}
    for s in [*states, *change, *own]:
        if s not in UI_STATES:
            raise ValueError(f'"{s}" is not a state. They are {", ".join(UI_STATES)}.')
    states = [s for s in UI_STATES if s in states or s in own or s == 'normal']
    for s, how in change.items():
        odd = [k for k in how if k not in _STATE_KEYS]
        if odd:
            raise ValueError(f'change for "{s}" has no setting {odd}. It takes {", ".join(_STATE_KEYS)}.')
    W, H = image.get_width(), image.get_height()
    _not_blank(image, f'{name}-normal.png')
    hide = [l.get_name() for l in ([_named(image, label)] if isinstance(label, (str, Gimp.Item)) else [_named(image, l) for l in (label or [])])]
    box = _solid_box(image)
    if box is None:
        raise ValueError('This piece is see-through all over, so it has no edge to work from. Give it a solid shape.')
    bx, by, bw, bh = box
    back = _rgb(on)
    data, w, h = _bytes(image, 256)
    solid = _body_alpha(data)
    body = [i for i in range(w * h) if data[i * 4 + 3] > solid / 2]
    colour = _mean_on(data, body, back)
    tone = 0.2126 * _linear(colour[0]) + 0.7152 * _linear(colour[1]) + 0.0722 * _linear(colour[2])
    # Glass: what shows through it is most of its colour, so hover makes it more solid.
    glass = solid < 200
    # A pale piece has nowhere lighter to go, so its hover is a shade darker.
    pale = tone > 0.45 and not glass
    # A dark one brightens like a lamp, which leaves black black; lifting it all
    # turned a horror button grey. Near-black all over has nowhere darker to go.
    dark = tone < 0.03 and not glass
    lit = sum(1 for i in body if max(data[i * 4:i * 4 + 3]) > 40) / max(1, len(body)) > 0.15
    line = max(2, round(min(bw, bh) * 0.035)) if _pixel_info(image) is None else 1
    if _set[0]:   # 2 px at real size, the least WCAG asks of a focus line
        line = max(line, math.ceil(2 * _set[0]['at']))
    clear = min(bx, by, W - bx - bw, H - by - bh)
    outside = clear >= line * 3
    if accent:
        _rgb(accent)
    against = lambda c: '#FFFFFF' if _contrast_of((1, 1, 1), c) >= _contrast_of((0.07, 0.07, 0.1), c) else '#121218'
    near = back if outside else colour
    focus = accent or against(near)
    # The selected line sits on the edge, so it has to show against the piece AND what is behind it.
    pick = max(('#FFFFFF', '#121218', '#2F80ED', '#F5A623'), key=lambda c: min(_contrast_of(_rgb(c), colour), _contrast_of(_rgb(c), back)))
    mark = accent if accent and _contrast_of(_rgb(accent), colour) >= 1.6 else pick
    if accent and mark != accent and 'selected' in states and not change.get('selected', {}).get('ring'):
        print(f'"{name}": the accent {accent} is the same colour as the piece, so its selected line is {mark} instead.')
    # Two lines, light and dark, show on any background (W3C technique C40).
    other = '#121218' if _contrast_of(_rgb(focus), (0.07, 0.07, 0.1)) > 4 else '#FFFFFF'
    rings = {'focused': [(other, line * 2, max(1, line // 2), False), (focus, line, line, False)] if outside and clear >= line * 2 + max(1, line // 2)
             else [(focus, line if outside else line + 1, line, not outside)],
             'selected': [(mark, 0, round(line * 1.5), True)]}
    looks = {'normal': {}, 'hover': dict(thicker=True, light=6) if glass else dict(gain=0.75, light=5 if lit else 18) if dark else dict(light=-9 if pale else 12, saturation=6),
             'pressed': dict(gain=-0.8) if dark and lit else dict(light=-24 if pale or glass else 9 if dark else -18),
             'disabled': dict(saturation=-85, opacity=45), 'focused': dict(ring=rings['focused']), 'selected': dict(ring=rings['selected'], light=0 if pale else 5)}
    for s, how in change.items():
        if 'ring' in how:
            if how['ring']:
                _rgb(how['ring'])
                how['ring'] = [(how['ring'], g, wd, i) for _, g, wd, i in rings.get(s, rings['selected'])[-1:]]
        if how.get('glow'):
            _rgb(how['glow'])
        if not 0 < float(how.get('opacity', 100)) <= 100:
            raise ValueError('opacity is 1 to 100.')
        for k in ('light', 'saturation'):
            if not -100 <= float(how.get(k, 0)) <= 100:
                raise ValueError(f'{k} is -100 to 100.')
        move = int(how.get('move', 0))
        room = H - by - bh if move > 0 else by
        if abs(move) > room:
            raise ValueError(f'"{s}" moves {move}px, and there are only {room}px clear {"below" if move > 0 else "above"} the piece, so it would be cut off. Give the drawing more clear space, or move it less.')
        if 'light' in how:   # their own lightness replaces ours, however ours was made
            looks[s] = {k: v for k, v in looks[s].items() if k not in ('gain', 'thicker')}
        looks[s] = {**looks[s], **how}
    warn = lambda t: result['warnings'].append(f'{name}: {t}')
    folder = _folder or ('final/' if final else 'exports/')
    made, flats, blanks = [], {}, {}
    label_art = _only(image, set(hide)) if hide else None
    size = dict(size=min(bw, bh))
    try:
        for s in states:
            for words, keep in ((True, flats), (False, blanks)):
                if not words and not hide:
                    continue
                if s in own:
                    img = _load(own[s])
                    if (img.get_width(), img.get_height()) != (W, H):
                        got = f'{img.get_width()}×{img.get_height()}'
                        img.delete()
                        raise ValueError(f'Your own "{s}" is {got} and the normal one is {W}×{H}. States share one size, or the piece jumps when it changes.')
                    if not words:
                        for l in _all_layers(img.get_layers()):
                            if l.get_name() in hide:
                                l.set_visible(False)
                    _visible(img)
                    _flat(img).resize_to_image_size()
                else:
                    img = _state_image(image, hide, looks[s], label_art if words else None, size)
                keep[s] = img
                made += _save_piece(img, image, folder, f'{name}-{"" if words else "blank-"}{s}')
        if _set[0]:
            made += _save_svg(image, folder, name) + (_save_svg(image, folder, f'{name}-blank', hide) if hide else [])
            _note_control(name, flats, blanks, looks, label_art, next((l for l in _all_layers(image.get_layers()) if l.get_name() in hide and l.is_text_layer()), None) if hide else None)
        # ── the checks ──
        for s in own:
            b = _solid_box(flats[s])
            if b is None or max(abs(p - q) for p, q in zip(b, box)) > 1:
                warn(f'your own "{s}" is not in the same place or not the same shape as the normal one ({b} against {box}, as x, y, width, height), so it will jump. Line it up, unless that is meant.')
        small = {s: _bytes(img, 160) for s, img in flats.items()}
        def changed(a, b, grey):
            (da, n, m), (db, _, _) = small[a], small[b]
            if grey:
                def grey_of(d):
                    r, g, bl, al = d[0::4], d[1::4], d[2::4], d[3::4]
                    return [0.2126 * (r[i] + (255 - al[i]) * back[0]) + 0.7152 * (g[i] + (255 - al[i]) * back[1]) + 0.0722 * (bl[i] + (255 - al[i]) * back[2]) for i in range(n * m)]
                diff = [abs(p - q) > 7 for p, q in zip(grey_of(da), grey_of(db))]
            else:
                diff = [max(abs(da[i + c] - db[i + c]) for c in range(4)) > 9 for i in range(0, n * m * 4, 4)]
            mine = sum(1 for i in range(n * m) if da[i * 4 + 3] > solid / 2)
            return sum(diff) / max(1, mine)
        for i, a in enumerate(states):
            for b in states[i + 1:]:
                if changed(a, b, False) < 0.03:
                    warn(f'"{a}" and "{b}" look the same. Make the difference bigger with change=dict({b}=dict(light=...)), or draw your own.')
                elif a == 'normal' and changed(a, b, True) < 0.03:
                    warn(f'"{b}" differs from "normal" only in colour, so some people will not see it. Change how light it is, or add a line or a mark.')
        if hide:
            ink = _content(label_art)
            word, n, m = _bytes(label_art, 512)
            tall = (ink[3] if ink else 0) / (_set[0]['at'] if _set[0] else 1)
            # Letters with their own outline carry their contrast with them.
            tones = sorted((sum(word[i * 4:i * 4 + 3]), i) for i in range(n * m) if word[i * 4 + 3] > 230)
            ends = [_mean_on(word, [i for _, i in part], back) for part in (tones[:max(1, len(tones) // 8)], tones[-max(1, len(tones) // 8):])] if tones else None
            need = 3.0 if tall >= 18 or _pixel_info(image) is not None else 4.5   # WCAG's large text, about 24px type; pixel art is shown several times bigger
            for s in ([] if ends and _contrast_of(*ends) >= 4.5 else states):
                if s == 'disabled' or s in own:
                    continue
                shift = round(int(looks[s].get('move', 0)) * m / H)
                at = [i for i in range(n * m) if word[i * 4 + 3] > 230 and i + shift * n < n * m]
                at = [i + shift * n for i in at[::max(1, len(at) // 4000)]]
                if not at:
                    break
                got = _contrast_of(_mean_on(_bytes(flats[s], 512)[0], at, back), _mean_on(_bytes(blanks[s], 512)[0], at, back))
                if got < need:
                    warn(f'the label is hard to read when {s}: contrast {got:.1f} to 1, and it needs {need:g}. ' + ('The letters are the same colour as what is behind them: is there a second copy of the words under the label? Images are reopened as you left them, so drawing again adds to them.' if got < 1.15 else 'Make the label lighter or darker, or the piece behind it.'))
        if _contrast_of(colour, back) < 3 and not any(_contrast_of(c, back) >= 3 for c in _edge_colours(flats['normal'], box, back)):
            warn(f'it is hard to see on {on}: under 3 to 1. If it really sits on that colour, give it an edge that stands out; if not, pass on= the right one.')
        if stretch:
            use = blanks.get('normal') or flats['normal']
            pics = {s: blanks.get(s) or flats[s] for s in states}
            if stretch is True:   # one set of borders that suits every state, rings and all
                edges = _suit_all([_borders(pic, None, warn) for pic in pics.values()], W, H)
            else:
                said = []
                edges = _borders(use, stretch, said.append)
                for t in said:
                    warn(t)
                if not said or 'were used instead' in said[0]:   # once for all the states it is true of, not once each
                    spoils = lambda e: [(s, got) for s in states[1:] for got in [[]] if _smears(pics[s], e, got.append) or got]
                    worse = spoils(edges)
                    if worse:   # a ring or a glow reaches further in than the plain one does
                        try:
                            suits = _suit_all([edges, *(_borders(pic, None, warn) for pic in pics.values())], W, H)
                        except ValueError:
                            suits = None
                        if suits and suits[0] + suits[2] < W - 2 and suits[1] + suits[3] < H - 2 and not spoils(suits):
                            edges, worse = suits, []
                    if worse:
                        warn(f'when {", ".join(s for s, _ in worse)}: {worse[0][1][0]}')
            made_json = f'{folder}{name}-borders.json'
            _write_borders(made_json, W, H, edges)
            if _set[0] is None:
                print(f'"{name}" {_ways(edges, W, H)} with borders left {edges[0]}, top {edges[1]}, right {edges[2]}, bottom {edges[3]} px, the same for every state: {made_json}')
            _stretch_sheet(use, edges, name, on)
        if _set[0] is None:
            _states_sheet(flats, name, on)
    finally:
        for img in [*flats.values(), *blanks.values(), *([label_art] if label_art else [])]:
            img.delete()
    if _set[0]:
        return made
    if final:
        _new_finals.extend(f for f in made if f not in _new_finals)
    print(f'AVA_{"FINAL" if final else "EXPORT"}: {len(made)} files for "{name}" in {folder}: {", ".join(states)}{", each with and without its label" if hide else ""}. All {W}x{H}.'
          + ('' if hide else ' No label was named, so if there are words on it, there is no blank version: pass label="the words layer".'))
    return made

def _edge_colours(img, box, back):
    """The colours just inside the left, right, top and bottom edges."""
    data, W, H = _bytes(img)
    x, y, w, h = box
    deep = max(1, min(w, h) // 40)
    spots = [(x + deep, y + h // 2), (x + w - 1 - deep, y + h // 2), (x + w // 2, y + deep), (x + w // 2, y + h - 1 - deep)]
    return [_mean_on(data, [py * W + px], back) for px, py in spots]

def _words_on(sheet, text, x, y, colour):
    lay = Gimp.TextLayer.new(sheet, text, Gimp.context_get_font(), 17, Gimp.Unit.pixel())
    sheet.insert_layer(lay, None, 0)
    lay.set_color(Gegl.Color.new(colour))
    lay.set_offsets(int(x), int(y))

def _block(sheet, x, y, w, h, colour):
    lay = Gimp.Layer.new(sheet, 'bg', max(1, int(w)), max(1, int(h)), Gimp.ImageType.RGBA_IMAGE, 100, Gimp.LayerMode.NORMAL)
    sheet.insert_layer(lay, None, 0)
    Gimp.context_set_foreground(Gegl.Color.new(colour))
    lay.fill(Gimp.FillType.FOREGROUND)
    lay.set_offsets(int(x), int(y))

def _put(sheet, img, x, y, w, h, hard=False):
    lay = Gimp.Layer.new_from_drawable(img.get_layers()[0], sheet)
    sheet.insert_layer(lay, None, 0)
    if (w, h) != (lay.get_width(), lay.get_height()):
        Gimp.context_set_interpolation(Gimp.InterpolationType.NONE if hard else Gimp.InterpolationType.CUBIC)
        lay.scale(max(1, int(w)), max(1, int(h)), False)
        Gimp.context_set_interpolation(Gimp.InterpolationType.CUBIC)
    lay.set_offsets(int(x), int(y))

def _states_sheet(flats, name, on):
    """Every state side by side, on the background they will sit on."""
    first = next(iter(flats.values()))
    W, H = first.get_width(), first.get_height()
    cols = 3 if len(flats) > 2 else len(flats)
    rows = (len(flats) + cols - 1) // cols
    cell, pad = 1024 // cols, 16
    k = min((cell - pad * 2) / W, 420 / H, 4)
    if _pixel_info(first) is not None and k >= 1:
        k = int(k)
    w, h = max(1, round(W * k)), max(1, round(H * k))
    tall = h + pad * 2 + 26
    sheet = Gimp.Image.new(1024, tall * rows, Gimp.ImageBaseType.RGB)
    _block(sheet, 0, 0, 1024, tall * rows, on)
    ink = '#FFFFFF' if _contrast_of((1, 1, 1), _rgb(on)) > 4.5 else '#121218'
    for i, (s, img) in enumerate(flats.items()):
        x, y = (i % cols) * cell, (i // cols) * tall
        _put(sheet, img, x + (cell - w) // 2, y + pad, w, h, hard=_pixel_info(first) is not None)
        _words_on(sheet, s, x + pad, y + pad + h + 6, ink)
    sheet.flatten()
    _save(sheet, f'exports/{name}-states.png')
    _keep_look(sheet, f'{name}: {", ".join(flats)}, on {on}')
    sheet.delete()

# ── UI: panels that stretch ──────────────────────────────────────────────────
_FLAT_STEP, _DETAIL_STEP = 3, 20   # of 255: a smooth gradient steps by 1 or 2; a line or a pattern jumps

def _run_of(steps, length, most):
    """The longest stretch across the middle where neighbours match: (first, last)."""
    best, start = None, None
    for i in range(length):
        if i < length - 1 and steps[i] <= most:
            start = i if start is None else start
            continue
        if start is not None and i - start >= 3 and start < length * 0.75 and i > length * 0.25 and (best is None or i - start > best[1] - best[0]):
            best = (start, i)
        start = None
    return best

def _borders(img, asked, warn):
    """Left, top, right and bottom borders in pixels: hers, checked, or found."""
    data, W, H = _bytes(img)
    if asked is None:
        across = _run_of(_column_steps(data, W, H), W, _FLAT_STEP)
        down = _run_of(_row_steps(data, W, H), H, _FLAT_STEP)
        if across is None and down is None:
            raise ValueError('Its borders could not be found: nothing in the middle is the same side to side or up and down, so there is no plain part to stretch. '
                             'If the middle has a pattern, texture or words, take them out (they go on top, as their own layer), or give the borders yourself: borders=(left, top, right, bottom).')
        # Round ends or an ornament halfway up: it can grow one way only, so the other
        # way is all border but a pixel or two in the middle.
        def edge(run, size):
            if run is None:
                return (size - 2) // 2, size - 2 - (size - 2) // 2
            one = 1 if run[1] - run[0] > 6 else 0   # a pixel to spare, so smoothing never drags a corner in
            return run[0] + one, size - 1 - run[1] + one
        (l, r), (t, bo) = edge(across, W), edge(down, H)
        return (l, t, r, bo)
    b = [int(asked)] * 4 if isinstance(asked, (int, float)) else [int(v) for v in asked]
    if len(b) == 2:
        b = [b[0], b[1], b[0], b[1]]
    if len(b) != 4 or min(b) < 0:
        raise ValueError('borders is one number for all four sides, or (left, top, right, bottom), in pixels.')
    if b[0] + b[2] > W - 2 or b[1] + b[3] > H - 2:
        raise ValueError(f'Those borders leave no middle to stretch: the piece is {W}×{H}, and they take {b[0] + b[2]} across and {b[1] + b[3]} down.')
    said = []
    _smears(img, b, said.append, (data, W, H))
    if said:   # a corner is cut: numbers that hold, where the drawing has them, beat hers with a warning
        try:
            found = _borders(img, None, warn)
        except ValueError:
            found = None
        for better in ([tuple(max(p) for p in zip(b, found)), found] if found else []):
            left = []
            # Past half way it is no corner but an ornament in the middle of a side: held whole, it would sit off the middle.
            if max(better[0], better[2]) < W / 2 and max(better[1], better[3]) < H / 2:
                _smears(img, better, left.append, (data, W, H))
                if not left:
                    warn(f'borders {tuple(b)} cut into its corners and would have spoiled them, so {better} (left, top, right, bottom) were used instead. Clear space and shadow count as part of the border.')
                    return better
        for t in said:
            warn(t)
    return tuple(b)

def _suit_all(found, W, H):
    """One set of borders for every state. Where together they leave no middle one
    way, the piece keeps its size that way."""
    l, t, r, bo = (max(f[i] for f in found) for i in range(4))
    if l + r > W - 2:
        l, r = (W - 2) // 2, W - 2 - (W - 2) // 2
    if t + bo > H - 2:
        t, bo = (H - 2) // 2, H - 2 - (H - 2) // 2
    if l + r == W - 2 and t + bo == H - 2:
        raise ValueError('No borders suit every state: together they leave nothing plain to stretch. Make the drawing bigger, or give stretch=(left, top, right, bottom).')
    return l, t, r, bo

def _ways(b, W, H):
    if b[1] + b[3] >= H - 2:
        return f'gets wider but not taller, so keep it {H} px high; it stretches'
    if b[0] + b[2] >= W - 2:
        return f'gets taller but not wider, so keep it {W} px wide; it stretches'
    return 'stretches'

def _smears(img, b, warn, read=None):
    """Say where stretching would drag something out of shape."""
    data, W, H = read or _bytes(img)
    for steps, lo, hi, way, axis in ((_column_steps(data, W, H), b[0], W - b[2], 'wider', 'x'), (_row_steps(data, W, H), b[1], H - b[3], 'taller', 'y')):
        bad = [i for i in range(lo, min(hi, len(steps) + 1) - 1) if steps[i] > _DETAIL_STEP]
        if bad:
            warn(f'something between {axis} = {bad[0]} and {axis} = {bad[-1] + 1} gets dragged out of shape when it is made {way}. Put a corner or an ornament inside the borders; take a pattern out of the middle.')

def _write_borders(rel, W, H, b):
    st, scales = _set[0], None
    if st:   # the numbers at 1x, and beside them each other scale's
        st['borders'][os.path.basename(rel)[:-len('-borders.json')]] = b
        sized = lambda f: [math.ceil(v * f / st['at']) for v in b]
        scales = {f'{f}x': dict(zip(('left', 'top', 'right', 'bottom'), sized(f))) for f in st['scales'] if f != 1}
        W, H, b = round(W / st['at']), round(H / st['at']), sized(1)
    l, t, r, bo = b
    part = lambda v, of: round(v / of, 5)
    with open(_staged(rel), 'w', encoding='utf-8') as fh:
        json.dump({
            'size': {'w': W, 'h': H}, 'stretches': 'width only' if t + bo >= H - 2 else 'height only' if l + r >= W - 2 else 'both ways', 'smallest': {'w': l + r, 'h': t + bo},
            'borders_px': {'left': l, 'top': t, 'right': r, 'bottom': bo}, **({'borders_px_at': scales} if scales else {}),
            'unity': {'spriteBorder_left_bottom_right_top': [l, bo, r, t], 'meshType': 'Full Rect', 'imageType': 'Sliced'},
            'unreal': {'drawAs': 'Box', 'margin': {'left': part(l, W), 'top': part(t, H), 'right': part(r, W), 'bottom': part(bo, H)},
                       # Seen in 5.8: the default squashes a picture and roughens its glows; these keep it as drawn.
                       'texture': {'compressionSettings': 'UserInterface2D (RGBA)', 'textureGroup': 'UI', 'mipGenSettings': 'NoMipmaps'}},
            'godot': {'NinePatchRect': {'patch_margin_left': l, 'patch_margin_top': t, 'patch_margin_right': r, 'patch_margin_bottom': bo},
                      'StyleBoxTexture': {'texture_margin_left': l, 'texture_margin_top': t, 'texture_margin_right': r, 'texture_margin_bottom': bo}},
            'css': {'border-style': 'solid', 'border-width': f'{t}px {r}px {bo}px {l}px', 'border-image-slice': f'{t} {r} {bo} {l} fill', 'border-image-repeat': 'stretch'},
        }, fh, indent=2)

def _stretched(img, b, w, h):
    """The piece at another size the way an engine draws it: corners as they are,
    sides pulled one way, the middle both."""
    W, H = img.get_width(), img.get_height()
    l, t, r, bo = b
    out = Gimp.Image.new(w, h, Gimp.ImageBaseType.RGB)
    hard = _pixel_info(img) is not None
    for sx, sw, dx, dw in ((0, l, 0, l), (l, W - l - r, l, w - l - r), (W - r, r, w - r, r)):
        for sy, sh, dy, dh in ((0, t, 0, t), (t, H - t - bo, t, h - t - bo), (H - bo, bo, h - bo, bo)):
            if min(sw, sh, dw, dh) < 1:
                continue
            bit = img.duplicate()
            bit.crop(sw, sh, sx, sy)
            _put(out, bit, dx, dy, dw, dh, hard)
            bit.delete()
    _flat(out).resize_to_image_size()
    return out

def _stretch_sheet(img, b, name, on):
    """As made with its cut lines, then wide, tall, and as small as it goes."""
    if _set[0]:   # in a set, the first one is looked at and the rest are only checked
        _set[0]['stretched'] += 1
        if _set[0]['stretched'] > 1:
            return
    W, H = img.get_width(), img.get_height()
    l, t, r, bo = b
    across, down = l + r < W - 2, t + bo < H - 2
    wide, tall = W * 2 if across else W, H * 2 if down else H
    big = (wide, H), (W, tall), (l + r + max(2, (W - l - r) // 8), t + bo + max(2, (H - t - bo) // 8))
    pad = max(8, (W + H) // 24)
    full_w = pad * 4 + max(W + big[0][0], 0) + big[2][0]
    full_h = pad * 3 + H + big[1][1] if down else pad * 2 + H
    # Two rows: as made, wide, small; then tall beside a wide and tall one.
    both = (big[0][0], big[1][1])
    k = min(1024 / full_w, 1024 / full_h, 4)
    hard = _pixel_info(img) is not None
    if hard and k >= 1:
        k = int(k)
    sheet = Gimp.Image.new(1024, max(1, min(1024, round(full_h * k))), Gimp.ImageBaseType.RGB)
    _block(sheet, 0, 0, 1024, sheet.get_height(), on)
    places = [(None, pad, pad), (big[0], pad * 2 + W, pad), (big[2], pad * 3 + W + big[0][0], pad)]
    if down:
        places += [(big[1], pad, pad * 2 + H), (both, pad * 2 + W, pad * 2 + H)]
    for size, x, y in places:
        pic = img if size is None else _stretched(img, b, int(size[0]), int(size[1]))
        w, h = pic.get_width(), pic.get_height()
        _put(sheet, pic, x * k, y * k, w * k, h * k, hard)
        if size is None:
            for px in (l, W - r):
                _block(sheet, (x + px) * k - 1, y * k, 2, H * k, '#FF2FB9')
            for py in (t, H - bo):
                _block(sheet, x * k, (y + py) * k - 1, W * k, 2, '#FF2FB9')
        else:
            pic.delete()
    sheet.flatten()
    _save(sheet, f'exports/{name}-stretched.png')
    _keep_look(sheet, f'{name}: as made with its cut lines in pink, wide, as small as it goes; under it tall, then big both ways, if it stretches that way')
    sheet.delete()

def ava_ui_panel(image, name, borders=None, android=False, on='#24242c', final=True, _folder=None):
    """A panel, frame, bar or button that stretches without spoiling its corners
    (9-slice). Leave borders out and they are found from the drawing, or give
    one number, or (left, top, right, bottom) in pixels. It makes name.png and
    name-borders.json, with the numbers as Unity, Unreal, Godot and CSS each want
    them; android=True adds name.9.png with Android's black guide lines. It is
    stretched wide, tall and small and shown to you, and anything that would be
    dragged out of shape is said. Keep the middle plain: words, icons and
    patterns go on top, as their own piece. on = the background it sits on. For a
    control with states, use ava_ui_states(..., stretch=True) instead."""
    name = _safe_name(name)
    _not_blank(image, f'{name}.png')
    W, H = image.get_width(), image.get_height()
    _rgb(on)
    flat = image.duplicate()
    try:
        _visible(flat)
        _flat(flat).resize_to_image_size()
        b = _borders(flat, borders, lambda t: result['warnings'].append(f'{name}: {t}'))
        folder = _folder or ('final/' if final else 'exports/')
        made = _save_piece(flat, image, folder, name)
        st = _set[0]
        if st:
            made += _save_svg(image, folder, name)
            look = _look_of(flat)
            if look:
                st['panels'][name] = {'size': _size_of(look), 'radius': _one(look['radius']), 'background': _paint(look), **_border_of(look)}
        for f in ((st['scales'] if st else (1,)) if android else ()):
            by = f / st['at'] if st else 1
            pic, w9, h9 = _at_scale(flat, image, by)
            l9, t9, r9, b9 = (math.ceil(v * by) for v in b)
            nine = Gimp.Image.new(w9 + 2, h9 + 2, Gimp.ImageBaseType.RGB)
            _put(nine, pic, 1, 1, w9, h9)
            pic.delete()
            nine.get_layers()[0].resize_to_image_size()
            for x, y, w, h in ((1 + l9, 0, w9 - l9 - r9, 1), (0, 1 + t9, 1, h9 - t9 - b9)):
                _block(nine, x, y, w, h, '#000000')
            _flat(nine)
            made.append(f'{folder}{name}{_tag(f)}.9.png')
            _save(nine, made[-1])
            nine.delete()
        if android:
            if not re.fullmatch(r'[a-z][a-z0-9_]*', name):
                result['warnings'].append(f'{name}: Android only takes small letters, numbers and _ in a file name, so call it "{re.sub(r"[^a-z0-9]+", "_", name.lower())}" for Android.')
        _write_borders(f'{folder}{name}-borders.json', W, H, b)
        _stretch_sheet(flat, b, name, on)
    finally:
        flat.delete()
    if _set[0]:
        return made
    if final:
        _new_finals.extend(f for f in made if f not in _new_finals)
    print(f'AVA_{"FINAL" if final else "EXPORT"}: {", ".join(made)} + {name}-borders.json. Borders: left {b[0]}, top {b[1]}, right {b[2]}, bottom {b[3]} px: it {_ways(b, W, H).split('; ')[0].replace('stretches', 'stretches both ways')}. Never use it smaller than {b[0] + b[2]}x{b[1] + b[3]}.')
    return b
`;
