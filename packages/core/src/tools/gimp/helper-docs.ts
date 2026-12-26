/**
 * Our own GIMP helpers, looked up.
 *
 * design_api_lookup asked the installed GIMP, which has never heard of
 * ava_shape, so she got nothing back and guessed (25 Dec 2026). The words come
 * from the helpers themselves, so they cannot fall out of step, and every
 * example here is run in real GIMP by a test.
 */

import { GIMP_RUNNER_PY } from './runner-py.js';

/** One working call for each helper. They run in this order, on one image. */
export const HELPER_EXAMPLES: Record<string, string> = {
  ava_image: 'img = ava_image("badge", 512, 512)',
  ava_layer: 'base = ava_layer(img, "Base", fill="#2F5D50")',
  ava_fill: 'ava_fill(ava_layer(img, "Plate"), dict(rect=(56, 56, 400, 400), radius=40), "#3A7061")',
  ava_shape: 'ava_shape(img, "M 256 90 C 330 180, 330 300, 256 400 C 182 300, 182 180, 256 90 Z", fill="#F97316", name="Flame")',
  ava_shape_style: 'ava_shape_style(ava_find(img, "Flame"), fill="#F4E9D8", stroke="#2F5D50", width=6)',
  ava_stem: 'ava_stem(img, "M 256 420 C 250 320, 300 260, 270 170", width=(22, 4), fill="#F4E9D8", name="Stem")',
  ava_leaf: 'ava_leaf(img, base=(262, 320), tip=(350, 250), width=44, bend=10, fill="#F4E9D8", name="Leaf 1")',
  ava_curved_text: 'ava_curved_text(img, "FERNHOLLOW", centre=(256, 256), radius=205, font="Sans-serif Bold", size=44, colour="#F4E9D8", side="top", spacing=4, name="Name")',
  ava_text: 'ava_text(img, "Coffee", font="Sans-serif Bold", size=48, colour="#F4E9D8", x=170, y=430, name="Word")',
  ava_fonts: 'print(ava_fonts("serif")[:5])',
  ava_find: 'print(ava_find(img, "Stem").get_name())',
  ava_group: 'ava_group(img, "Fern", ["Stem", "Leaf 1"])',
  ava_mode: 'ava_mode(ava_find(img, "Plate"), "multiply", opacity=80)',
  ava_filter: 'ava_filter(ava_find(img, "Fern"), "gegl:dropshadow", x=0.0, y=6.0, radius=14.0, name="Shadow")',
  ava_effects: 'print(ava_effects(ava_find(img, "Fern")))',
  ava_effect: 'ava_effect(ava_find(img, "Fern"), "Shadow", radius=8.0)',
  ava_effect_off: 'ava_effect_off(ava_find(img, "Fern"), "Shadow")',
  ava_effect_on: 'ava_effect_on(ava_find(img, "Fern"), "Shadow")',
  ava_effect_remove: 'ava_effect_remove(ava_find(img, "Fern"), "Shadow")',
  ava_gradient: 'ava_gradient(ava_layer(img, "Light"), dict(rect=(56, 56, 400, 120)), "#FFFFFF", "#3A7061", line=(56, 56, 56, 176))',
  ava_stroke: 'ava_stroke(ava_layer(img, "Rim"), dict(ellipse=(40, 40, 432, 432)), "#F4E9D8", width=6)',
  ava_cut: 'ava_cut(ava_find(img, "Rim"), dict(rect=(240, 30, 32, 32)))',
  ava_mask: 'ava_mask(ava_find(img, "Light"), fade=(0, 56, 0, 176))',
  ava_mask_remove: 'ava_mask_remove(ava_find(img, "Light"))',
  ava_copy_layer: 'ava_copy_layer(ava_find(img, "Rim"), "Rim copy")',
  ava_move: 'ava_move(ava_find(img, "Rim copy"), to="bottom")',
  ava_remove: 'ava_remove(ava_find(img, "Rim copy"))',
  ava_merged: 'ava_merged(img, [ava_find(img, "Flame"), ava_find(img, "Word")], "Together")',
  ava_glow: 'ava_glow(img, [ava_find(img, "Flame")], radius=18.0, opacity=40.0, colour="#F97316", name="Glow")',
  ava_pixel: 'print(ava_pixel(img, 256, 256))',
  ava_images: 'print(ava_images())',
  ava_export: 'ava_export(img, "badge-64.png", size=(64, 64))',
  ava_place: 'ava_place(img, "exports/badge-64.png", "Small one")',
  ava_show: 'ava_show(img, crop=(100, 100, 300, 300), on="#101014", label="close up")',
  ava_proof: 'ava_proof(img, on=("#f4f4f4", "#101014"), widths=(120, 64))',
  ava_final: 'ava_final(img, "badge.png", size=(512, 512))',
  ava_icon: 'campfire = ava_icon("campfire", "exports/badge-64.png", size=512)',
  ava_icon_set: 'ava_icon_set(campfire, "campfire", sizes=(512, 64, 32, 16))',
  ava_mark: 'ava_mark(ava_image("Idea A", 1600, 1200), [dict(kind="cut", shape=dict(kind="disc", r=10), hole=dict(kind="leaf", width=6, height=13)), dict(kind="bar", x=11.4, y=14, width=1.2, height=6, colour="#2F5D50")], "#2F5D50")',
  ava_logo: 'ava_logo("Idea A", "Fernhollow", line="Coffee roastery", form="side", font="Bitter SemiBold", colour="#2F5D50", paper="#F4E9D8")',
  ava_logo_set: 'ava_logo_set("Idea A", "fernhollow", size=512)',
  ava_ui_states: 'btn = ava_image("play", 320, 120)\nava_shape(btn, dict(rect=(20, 16, 280, 84), radius=24), fill="#2F5D50", name="Face")\nava_text(btn, "Play", font="Sans-serif Bold", size=44, colour="#FFFFFF", x=112, y=30, name="Word")\nava_ui_states(btn, "button-play", label="Word", accent="#F97316", change=dict(pressed=dict(move=3)), stretch=True)',
  ava_ui_panel: 'panel = ava_image("panel", 240, 200)\nava_shape(panel, dict(rect=(4, 4, 232, 192), radius=28), fill="#24433B", stroke="#F4E9D8", width=6, name="Frame")\nava_ui_panel(panel, "panel")',
  ava_ui_set: 'ava_ui_set("hud", [dict(name="play", kind="control", image="play", label="Word", stretch=True), dict(name="frame", kind="panel", image="panel")], use="game", drawn_at=1, scales=(1,))',
  ava_ui_screen: 'ava_ui_screen("home", "phone", on="#f7f8fb")',
  ava_ui_put: 'ava_ui_screen("home", (300, 200)); ava_ui_put("home", "play", 20, 20)',
  ava_ui_words: 'ava_ui_screen("home", (300, 200)); ava_ui_words("home", "Good morning", 16, 16, size=24)',
  ava_pixel_art: 'ava_pixel_art(ava_image("sprite", 16, 16), palette=8)',
  ava_sheet: 'ava_layer(ava_image("sprite"), "Body", fill="#F97316")\nava_sheet(["sprite", "sprite"], "walk.png", cols=2)',
};

export interface HelperDoc { name: string; call: string; about: string }

/** Every helper her scripts can use, read out of the runner itself. */
export function gimpHelpers(): HelperDoc[] {
  const src = GIMP_RUNNER_PY.replace(/\r\n/g, '\n');
  const offered = new Set([...src.matchAll(/'(ava_\w+)': \1\b/g)].map((m) => m[1]));
  const out: HelperDoc[] = [];
  for (const m of src.matchAll(/^def (ava_\w+)\(((?:(?!\):\n)[\s\S])*)\):\n\s+"""([\s\S]*?)"""/gm)) {
    if (!offered.has(m[1])) continue;
    out.push({ name: m[1], call: `${m[1]}(${m[2].replace(/\s+/g, ' ').replace(/, _\w+=[^,)]*/g, '')})`, about: m[3].replace(/\s+/g, ' ').trim() });
  }
  return out;
}

const said = (h: HelperDoc) => `${h.call}\n  ${h.about}${HELPER_EXAMPLES[h.name] ? `\n  Example:\n  ${HELPER_EXAMPLES[h.name].replace(/\n/g, '\n  ')}` : ''}`;

/**
 * The answer for a helper's name, or null when it isn't about our helpers.
 * `exact` means there is no need to ask GIMP as well.
 */
export function lookupGimpHelper(query: string): { text: string; exact: boolean } | null {
  const q = query.trim().toLowerCase().replace(/^gimp\./, '').replace(/\(.*$/, '');
  const all = gimpHelpers();
  if (/^ava_?\*?$/.test(q) || q === 'helpers') {
    return { exact: true, text: `Your helpers in design_build_image (look one up by name for how it works and an example):\n${all.map((h) => h.call).join('\n')}` };
  }
  const one = all.find((h) => h.name === q);
  if (one) return { exact: true, text: said(one) };
  const word = q.replace(/^ava_/, '').replace(/[^a-z0-9]+/g, '');
  if (word.length < 3) return null;
  const near = all.filter((h) => h.name.replace(/_/g, '').includes(word));
  if (near.length) return { exact: q.startsWith('ava_'), text: `Your own helper${near.length > 1 ? 's' : ''} for this:\n${near.map(said).join('\n')}` };
  return q.startsWith('ava_') ? { exact: true, text: `There is no helper called ${q}. These are all of them:\n${all.map((h) => h.call).join('\n')}` } : null;
}
