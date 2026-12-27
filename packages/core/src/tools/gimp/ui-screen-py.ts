/**
 * Whole screens and pages, laid out from the set's own finished pieces (plan
 * 2026-12-25-gimp-then-blender, part 6, step 3). Placed into the runner as Python.
 *
 * Everything is measured in the units its designer thinks in: the size at 1x. A
 * piece goes where its visible edge should be, not where its picture starts, and it
 * is stretched by its borders the way an engine or a browser would.
 */
// prettier-ignore
export const UI_SCREEN_PY = String.raw`
# ── UI: screens ──────────────────────────────────────────────────────────────
_SCREEN_NOTE = 'ava-ui-screen'
# width, height, then what to keep clear at the top, right, bottom and left, then the scale it is drawn at.
# Phone: status bar and home bar. Game: the 5% a television may hide at each edge.
_SCREENS = {'phone': (393, 852, (59, 0, 34, 0), 2), 'android': (412, 915, (24, 0, 24, 0), 2), 'tablet': (820, 1180, (24, 0, 20, 0), 1),
            'desktop': (1440, 900, (0, 0, 0, 0), 1), 'page': (1440, 2400, (0, 0, 0, 0), 1), 'phone page': (390, 2400, (0, 0, 0, 0), 2),
            'game': (1920, 1080, (54, 96, 54, 96), 1), 'phone game': (852, 393, (0, 59, 21, 59), 2)}
_sets_seen = [None]

def _ui_sets():
    """What the sets in this work are made of, measured when each was finished."""
    if _sets_seen[0] is None:
        try:
            _sets_seen[0] = json.load(open(_where('ui-sets.json'), encoding='utf-8'))
        except Exception:
            _sets_seen[0] = {}
    return _sets_seen[0]

def _note_set(name, use, order):
    st, sets = _set[0], _ui_sets()
    sets[name] = {'use': use, 'pieces': order, 'pixel': [n for n in st['pixel'] if st['pixel'][n]], 'controls': st['controls'], 'panels': st['panels']}
    with open(_staged('ui-sets.json'), 'w', encoding='utf-8') as fh:
        json.dump(sets, fh, indent=2)

def _kit_font(*uses):
    """The kit's font for a use, when it has one and this computer can draw it."""
    fonts = (KIT._need().get('fonts') or {}) if KIT else {}
    for use in uses:
        try:
            if fonts.get(use) and _font(fonts[use]):
                return fonts[use]
        except ValueError:
            pass
    return None

def _screen_note(image):
    p = image.get_parasite(_SCREEN_NOTE)
    return json.loads(bytes(p.get_data()).decode('utf-8')) if p else None

def _keep_screen(image, note):
    image.attach_parasite(Gimp.Parasite.new(_SCREEN_NOTE, Gimp.PARASITE_PERSISTENT, list(json.dumps(note).encode('utf-8'))))

def _on_screen(image):
    image = ava_image(image) if isinstance(image, str) else image
    note = _screen_note(image)
    if note is None:
        raise ValueError('That image is not a screen. Start one with ava_ui_screen("home", "phone").')
    return image, note

def ava_ui_screen(name, size='phone', height=None, on=None, scale=None):
    """Start (or reopen) a whole screen or page to lay pieces out on. size =
    "phone" (393x852), "android" (412x915), "tablet" (820x1180), "desktop"
    (1440x900), "page" (1440 wide), "phone page" (390 wide), "game" (1920x1080),
    "phone game" (852x393), or your own (w, h). height= makes a page as tall as it
    needs. on = the background colour. Put things on it with ava_ui_put and
    ava_ui_words, which count in real-size pixels; anything you draw yourself is
    in drawn pixels, scale times bigger (2 on phones). At the end of the run you
    see it with what the phone or television may cover marked, and what is wrong
    with it. Finish it with ava_final(screen, "home.png")."""
    name = _safe_name(name)
    if isinstance(size, str):
        if size.lower() not in _SCREENS:
            raise ValueError(f'size is one of {", ".join(_SCREENS)}, or (w, h).')
        w, h, safe, k = _SCREENS[size.lower()]
    else:
        (w, h), safe, k = [int(v) for v in size], (0, 0, 0, 0), 1
        if w >= 1280 and abs(w / h - 16 / 9) < 0.01 and any(s['use'] == 'game' for s in _ui_sets().values()):
            # A television's shape with a game's pieces is a game screen, in numbers.
            size, safe = 'game', (round(h * 0.05), round(w * 0.05)) * 2
        elif 340 <= w <= 450 and 1.9 <= h / w <= 2.3 and any(s['use'] == 'app' for s in _ui_sets().values()):
            size, safe, k = 'phone', _SCREENS['phone'][2], 2
    h = int(height or h)
    k = int(scale or k)
    if not (50 <= w * k <= 6000 and 50 <= h * k <= 12000):
        raise ValueError(f'{w}x{h} at {k}x is too big or too small to draw.')
    known = name in _open or any(s.lower() == name.lower() for s in ava_images())
    image = ava_image(name, w * k, h * k)
    note = _screen_note(image)
    if known and note is None:
        raise ValueError(f'"{name}" is already an image here, and not a screen. Give the screen its own name.')
    if note is None:
        note = {'size': size if isinstance(size, str) else 'own', 'scale': k, 'safe': safe, 'puts': {}}
        ava_layer(image, 'Background', fill=on or '#ffffff')
    elif not any(l.get_name() == 'Background' for l in image.get_layers()):   # she cleared it to lay it out afresh
        note['puts'] = {n: p for n, p in note['puts'].items() if any(l.get_name() == n for l in image.get_layers())}
        ava_layer(image, 'Background', fill=on or note.get('on') or '#ffffff')
        image.lower_item_to_bottom(ava_find(image, 'Background'))
    if (image.get_width(), image.get_height()) != (w * note['scale'], h * note['scale']):
        image.resize(w * note['scale'], h * note['scale'], 0, 0)
        back = ava_find(image, 'Background')
        back.resize_to_image_size()
        on = on or note['on']
    if on:
        back = ava_find(image, 'Background')
        Gimp.context_set_foreground(Gegl.Color.new(on))
        back.fill(Gimp.FillType.FOREGROUND)
        note['on'] = on
    note.setdefault('on', '#ffffff')
    _keep_screen(image, note)
    return image

def _clear_put(image, note, called):
    """Putting something again under the same name moves it: never a second copy."""
    at = None
    for l in list(image.get_layers()):
        if l.get_name() in (called, called + ' words'):
            at = image.get_item_position(l) if at is None else at
            image.remove_layer(l)
    note['puts'].pop(called, None)
    return at

def _piece_file(piece, state, blank, want):
    """The finished picture of a piece nearest the scale wanted, never smaller if it can help it."""
    stems = [f'{piece}-blank-{state}'] if blank else []
    stems += [f'{piece}-{state}'] + ([piece] if state == 'normal' else [])
    for stem in stems:
        have = {f: rel for f in range(1, 9) for rel in [f'final/{stem}{_tag(f)}.png'] if _where(rel)}
        if have:
            f = min([f for f in have if f >= want] or [max(have)])
            return have[f], f, 'blank' in stem[len(piece):]
    return None, None, False

def ava_ui_put(screen, piece, x, y, w=None, h=None, state='normal', words=None, called=None, size=None, ink=None, font=None, caps=None):
    """Put a finished piece of this work's set on a screen: its visible edge at
    x, y, and w by h if it stretches, all in real-size pixels. words = what this
    one says, as live text on the blank version ("Save", "New game"); leave it out
    for the words it was drawn with. state = any state it has. called = its name
    here, e.g. "save": put it again under the same name to move it or change
    it. The words are set as the piece's own were: font, size, letter spacing,
    and capitals if those were all capitals (caps=False keeps them as typed).
    size, ink and font change them. Returns (x, y, w, h)."""
    image, note = _on_screen(screen)
    k, piece = note['scale'], _safe_name(piece)
    info = next((dict(s['controls'].get(piece) or {}, pixel=any(p == piece or p.startswith(piece + '-') for p in s['pixel']), control=piece in s['controls']) for s in _ui_sets().values() if piece in s['pieces']), None)
    rel, f, blank = _piece_file(piece, state, words is not None, k)
    if rel is None:
        have = [p for s in _ui_sets().values() for p in s['pieces']]
        raise ValueError(f'There is no finished "{piece}"{"" if state == "normal" else f" in the state {state}"} here. ' + (f'The set has: {", ".join(have)}.' if have else 'Finish the set first with ava_ui_set, then lay out the screen from it.'))
    if words is not None and not blank and (info or {}).get('control') and (info or {}).get('label'):
        raise ValueError(f'"{piece}" has no blank version to put words on.')
    called = _safe_name(called or (words if words else piece))
    if called.lower() == 'background':
        raise ValueError('"Background" is the screen\'s own layer. Call this something else.')
    art = Gimp.file_load(Gimp.RunMode.NONINTERACTIVE, _file(_where(rel)))
    rest, _, _ = _piece_file(piece, 'normal', words is not None, f)
    still = Gimp.file_load(Gimp.RunMode.NONINTERACTIVE, _file(_where(rest))) if rest and rest != rel else art
    hard = bool((info or {}).get('pixel'))
    try:
        W, H = art.get_width(), art.get_height()
        bx, by, bw, bh = _solid_box(still) or (0, 0, W, H)
        to = k / f
        tw, th = round(w * k) if w else round(bw * to), round(h * k) if h else round(bh * to)
        full_w, full_h = round(tw / to) + W - bw, round(th / to) + H - bh
        cuts = _where(f'final/{piece}-borders.json')
        if (abs(full_w - W) > 1 or abs(full_h - H) > 1) and cuts:
            j = json.load(open(cuts, encoding='utf-8'))
            b = [int((j['borders_px'] if f == 1 else j.get('borders_px_at', {}).get(f'{f}x') or {s: v * f for s, v in j['borders_px'].items()})[s]) for s in ('left', 'top', 'right', 'bottom')]
            # One way only: the other way keeps its own size.
            if b[1] + b[3] >= H - 2 and abs(full_h - H) > 1:
                result['warnings'].append(f'{called}: "{piece}" stretches wider but not taller, so it kept its height.')
                full_h, th = H, round(bh * to)
            if b[0] + b[2] >= W - 2 and abs(full_w - W) > 1:
                result['warnings'].append(f'{called}: "{piece}" stretches taller but not wider, so it kept its width.')
                full_w, tw = W, round(bw * to)
            if full_w < b[0] + b[2] or full_h < b[1] + b[3]:
                raise ValueError(f'{called}: {round(tw / k)}x{round(th / k)} is smaller than the corners of "{piece}". The smallest it goes is {j["smallest"]["w"]}x{j["smallest"]["h"]}, clear space included.')
            made = _stretched(art, b, full_w, full_h)
        else:
            if abs((tw / bw) / (th / bh) - 1) > 0.03:
                result['warnings'].append(f'{called}: "{piece}" does not stretch, so {round(tw / k)}x{round(th / k)} squashes it. Give only w or only h, or finish it with stretch=True.')
            if (w is None) != (h is None):   # one side given: the other follows
                r = tw / bw if w else th / bh
                tw, th = round(bw * r), round(bh * r)
            made, full_w, full_h = art.duplicate(), round(W * tw / bw / to), round(H * th / bh / to)
        try:
            at = _clear_put(image, note, called)
            _put(image, made, round(x * k - bx * (tw / (full_w - W + bw) if full_w != W else to)), round(y * k - by * to), round(full_w * to), round(full_h * to), hard)
            lay = image.get_layers()[0]
            lay.set_name(called)
            if at is not None:
                image.reorder_item(lay, None, min(at, len(image.get_layers()) - 1))
        finally:
            made.delete()
    finally:
        if still is not art:
            still.delete()
        art.delete()
    if words:
        lab = (info or {}).get('label') or {}
        want = float(size or lab.get('size') or max(11, th / k * 0.34))
        says = str(words).upper() if (lab.get('caps') if caps is None else caps) else str(words)
        lay = ava_text(image, says, spacing=lab.get('spacing', 0) * want * k, font=font or lab.get('font') or _kit_font('ui', 'body') or 'Sans-serif Bold', size=want * k, colour=ink or lab.get('colour') or '#ffffff', name=called + ' words')
        tx, ty, iw, ih = _ink(image, lay) or (0, 0, lay.get_width(), lay.get_height())
        drop = round((info['states'].get(state) or {}).get('move_down', 0) * k) if info and info.get('states') else 0
        lay.set_offsets(round(x * k + (tw - lay.get_width()) / 2), round(y * k + (th - lay.get_height()) / 2) + drop)
        if state == 'disabled':
            lay.set_opacity(55)
        image.reorder_item(lay, None, _over_piece(image, called))
        if iw > tw - 8 * k:
            result['warnings'].append(f'{called}: "{words}" is {round(iw / k)} px wide and the piece is {round(tw / k)}. Make the piece wider, or say it shorter: other languages run up to a third longer.')
    note['puts'][called] = {'piece': piece, 'box': [x, y, round(tw / k), round(th / k)], 'press': bool((info or {}).get('control')), 'words': words, 'state': state}
    _keep_screen(image, note)
    return (x, y, round(tw / k), round(th / k))

def _ink(image, lay):
    """Where a layer's marks are, inside it: (x, y, w, h), or None when it has none."""
    image.select_item(Gimp.ChannelOps.REPLACE, lay)
    b = Gimp.Selection.bounds(image)
    Gimp.Selection.none(image)
    _, ox, oy = lay.get_offsets()
    return (b[2] - ox, b[3] - oy, b[4] - b[2], b[5] - b[3]) if b[1] else None

def _over_piece(image, called):
    """The place just on top of that piece, for a layer now at the very top."""
    piece = next((l for l in image.get_layers() if l.get_name() == called), None)
    return max(0, image.get_item_position(piece) - 1) if piece else 0

def ava_ui_words(screen, text, x, y, w=None, size=16, colour='#121218', font=None, align='left', called=None, width=None):
    """Real words on a screen, as live text, in real-size pixels: a heading, a
    price, a paragraph. w = the width it wraps in (and that align works in). Put
    it again under the same called= name to change it. Real words only, never
    lorem ipsum: write what this screen would truly say. Returns (x, y, w, h)."""
    image, note = _on_screen(screen)
    k = note['scale']
    w = w or width
    called = _safe_name(called or str(text)[:30])
    at = _clear_put(image, note, called)
    lay = ava_text(image, str(text), font=font or _kit_font('body', 'ui') or 'Sans-serif', size=float(size) * k, colour=colour, x=round(x * k), y=round(y * k), name=called, align=align, width=w * k if w else None)
    if at is not None:
        image.reorder_item(lay, None, min(at, len(image.get_layers()) - 1))
    box = [x, y, round(lay.get_width() / k), round(lay.get_height() / k)]
    note['puts'][called] = {'words': str(text), 'box': box, 'press': False, 'size': float(size)}
    _keep_screen(image, note)
    return tuple(box)

def _glow_cuts(image, puts):
    """Where something soft she painted ends in a hard line the whole way across:
    a step in colour that is even all along, with shading, not flat colour, beside it."""
    bare = image.duplicate()
    for l in bare.get_layers():
        if l.is_text_layer() or l.get_name() in puts:
            l.set_visible(False)
    bare.flatten()
    data, n, m = _bytes(bare, 1024)
    bare.delete()
    grey = [data[i * 4] + data[i * 4 + 1] + data[i * 4 + 2] for i in range(n * m)]
    out = []
    for way, A, B, one, step in (('y', m, n, n, 1), ('x', n, m, 1, n)):
        hits = []
        for a in range(14, A - 14):
            up = down = soft = count = 0
            for b in range(4, B, 8):
                g = lambda d: grey[(a + d) * one + b * step]
                p0, p1, far0, far1 = g(-1), g(1), g(-9), g(9)
                s, before, after = p1 - p0, (p0 - far0) / 4, (far1 - p1) / 4
                count += 1
                up += s - max(before, after, 0) >= 6
                down += -s + min(before, after, 0) >= 6
                soft += abs(far1 - p1) >= 5 or abs(p0 - far0) >= 5
            if max(up, down) >= 0.95 * count and soft >= 0.5 * count:
                hits.append((a, up > down))
        # Up then straight down again is a line she drew, not a glow cut short.
        hits = [h for h in hits if not any(abs(h[0] - o[0]) <= 10 and h[1] != o[1] for o in hits)]
        if hits:
            out.append((way, hits[0][0] * image.get_height() / m if way == 'y' else hits[0][0] * image.get_width() / n))
    return out

def _check_screen(name, image):
    """What is wrong with a screen, and the picture of it with its covered edges marked."""
    note = _screen_note(image)
    k, W, H = note['scale'], image.get_width(), image.get_height()
    warn = lambda t: result['warnings'].append(f'{name}: {t}')
    here = {l.get_name() for l in image.get_layers() if l.get_visible()}
    puts = {n: p for n, p in note['puts'].items() if n in here}
    top, right, bottom, left = note['safe']
    gw, gh = W / k, H / k
    presses = [(n, p['box']) for n, p in puts.items() if p.get('press')]
    phone = note['size'] in ('phone', 'android', 'tablet', 'phone page', 'phone game')
    for n, p in puts.items():
        x, y, w, h = p['box']
        if x < -1 or y < -1 or x + w > gw + 1 or y + h > gh + 1:
            warn(f'"{n}" runs off the edge of the screen.')
        elif (p.get('press') or p.get('words')) and (y < top or x < left or x + w > gw - right or y + h > gh - bottom):
            warn(f'"{n}" sits where {"a television may cut it off" if note["size"] == "game" else "the phone puts its own bars"}: keep {top} px clear at the top, {bottom} at the bottom' + (f' and {left} at the sides.' if left else '.'))
    small = [f'"{n}" ({b[2]}x{b[3]})' for n, b in presses if min(b[2], b[3]) < (44 if phone else 24)]
    if small:
        warn(f'{", ".join(small[:5])}: small to press. {"A finger needs about 44 by 44 (48 on Android)" if phone else "24 by 24 is the least"}, clear space included.')
    for i, (a, p) in enumerate(presses):
        for b, q in presses[i + 1:]:
            if p[0] < q[0] + q[2] and q[0] < p[0] + p[2] and p[1] < q[1] + q[3] and q[1] < p[1] + p[3]:
                warn(f'"{a}" and "{b}" lie on top of each other.')
    for n, p in presses:   # a switch or a button alone in a row of a card
        for m, q in puts.items():
            (x, y, w, h), (X, Y, w2, h2) = p, q['box']
            if m != n and not q.get('press') and X <= x and x + w <= X + w2 and Y <= y and y + h <= Y + h2 and h < h2 <= h * 2.5 and abs((y + h / 2) - (Y + h2 / 2)) > 2:
                warn(f'"{n}" is {abs(round((y + h / 2) - (Y + h2 / 2)))} px off the middle of "{m}", up and down. For the middle, y = {Y + (h2 - h) / 2:g}.')
    for way, at in _glow_cuts(image, puts):
        warn(f'a glow or shade stops dead in a straight line {"right across" if way == "y" else "from top to bottom"} at {way} = {round(at / k)}. Unless an edge is meant there, fade it to nothing: start the gradient in pure black on a screen layer, use ava_mask(fade=...), or make it bigger than the screen.')
    texts = [l for l in _all_layers(image.get_layers()) if l.is_text_layer() and l.get_visible()]
    fake = [l.get_name() for l in texts if re.search(r'\blorem\b|\bipsum\b|\bdolor sit\b', str(l.get_text() or ''), re.I)]
    if fake:
        warn(f'"{fake[0]}" is lorem ipsum. Write what this screen would really say.')
    if texts and not fake:
        bare = image.duplicate()
        for l in _all_layers(bare.get_layers()):
            if l.is_text_layer():
                l.set_visible(False)
        bare.flatten()
        data, n, m = _bytes(bare, 1024)
        bare.delete()
        full = image.duplicate()
        full.flatten()
        seen, _, _ = _bytes(full, 1024)
        full.delete()
        sx, sy = n / W, m / H
        for l in texts:
            ink = _ink(image, l)
            if not ink or l.get_opacity() < 80:   # a disabled control is let off
                continue
            _, ox, oy = l.get_offsets()
            x0, y0, x1, y1 = [max(0, int(v)) for v in ((ox + ink[0]) * sx, (oy + ink[1]) * sy, (ox + ink[0] + ink[2]) * sx, (oy + ink[1] + ink[3]) * sy)]
            under = [yy * n + xx for yy in range(y0, min(m, max(y0 + 1, y1)), 2) for xx in range(x0, min(n, max(x0 + 1, x1)), 2)]
            if not under:
                continue
            if not any(abs(seen[i * 4 + c] - data[i * 4 + c]) > 12 for i in under for c in range(3)):
                warn(f'"{l.get_name()}" cannot be seen: something covers it, or it is the colour of what is behind it.')
                continue
            # With no space named, GIMP hands back linear light, and every ratio comes out wrong.
            colour = tuple(l.get_color().get_rgba_with_space(None)[:3])
            got = _contrast_of(colour, _mean_on(data, under, (1, 1, 1)))
            grey = lambda xx, yy: sum(data[(yy * n + xx) * 4 + c] for c in range(3))
            wide, tall = range(x0, min(n, x1), 3), range(y0, min(m, y1) - 2)
            crossed = any(sum(abs(grey(xx, yy + 2) - grey(xx, yy)) >= 90 for xx in wide) >= 0.5 * len(wide) for yy in tall) if len(wide) > 3 else False
            if crossed:
                warn(f'a line or an edge runs through the words "{l.get_name()}". Move one of them: the words take {round(ink[3] / k)} px, up and down.')
            px = l.get_font_size()[0] / k
            need = 3 if px >= 24 else 4.5
            if got < need and l.get_outline() == Gimp.TextOutline.NONE:
                warn(f'"{l.get_name()}" is hard to read: contrast {got:.1f} to 1, and it needs {need:g}.')
            if px < 11:
                warn(f'"{l.get_name()}" is {px:.0f} px, too small to read comfortably. 12 is about the least, and 16 for reading.')
    shot = image.duplicate()
    shot.flatten()
    fit = min(1024 / W, 1024 / H, 1)
    if fit < 1:
        shot.scale(max(1, int(W * fit)), max(1, int(H * fit)))
    w, h, s = shot.get_width(), shot.get_height(), k * min(fit, 1)
    for x, y, bw, bh in ((0, 0, w, top * s), (0, h - bottom * s, w, bottom * s), (0, top * s, left * s, h - (top + bottom) * s), (w - right * s, top * s, right * s, h - (top + bottom) * s)):
        if min(bw, bh) >= 1:
            _block(shot, x, y, bw, bh, '#FF2D9B')
            shot.get_layers()[0].set_opacity(28)
    shot.flatten()
    _keep_look(shot, f'{name}: the whole screen' + (', with the edges the phone or television may cover in pink (only here, not in the file)' if any(note['safe']) else ''), must=True)
    shot.delete()
`;
