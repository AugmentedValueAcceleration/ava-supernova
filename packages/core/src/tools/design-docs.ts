/**
 * Ava's sources of truth for Blender and GIMP (his ask, 4 Nov 2026).
 *
 * She had web search snippets and her memory, which is how a whole logo run
 * went to GIMP 2 calls. Two tools, because they answer different questions:
 *
 *  - design_api_lookup asks the INSTALLED program. It cannot be out of date: it
 *    is the exact version on this machine. Free, offline, needs no brief and
 *    touches no work. For exact calls, arguments and settings.
 *  - design_read_docs opens the OFFICIAL docs, and only those. For how a
 *    feature is meant to be used: techniques and concepts.
 *
 * The query is DATA here, never code. It is handed to a fixed script that only
 * walks names with getattr, so this is not a way to run anything.
 */

import { spawn } from 'node:child_process';
import { writeFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { randomUUID } from 'node:crypto';
import type { Tool, ToolResult, ToolExecutionContext, ToolRiskLevel, ToolOutputTrust } from './types.js';
import type { FunctionSchema } from '../providers/types.js';
import { findBlender, blenderMissingMessage } from './blender/find-blender.js';
import { findGimp, gimpMissingMessage } from './gimp/find-gimp.js';
import { lookupGimpHelper } from './gimp/helper-docs.js';
import { manualCredit, manualPathFromUrl, manualUrl, readManualPage } from './blender-manual.js';

const MAX_LOOKUP = 8_000;
const MAX_PAGE = 14_000;
const START = '@@AVA_LOOKUP_START@@';
const END = '@@AVA_LOOKUP_END@@';

// prettier-ignore
const BLENDER_LOOKUP_PY = String.raw`
import sys, json
import bpy
q = json.loads(sys.argv[sys.argv.index('--') + 1])
out = []
def props(rna, limit=70):
    n = 0
    for p in rna.properties:
        if p.identifier in ('rna_type',) or n >= limit:
            continue
        n += 1
        line = f'  {p.identifier} ({p.type.lower()})'
        if p.type == 'ENUM':
            line += ' one of ' + ', '.join(i.identifier for i in p.enum_items)[:240]
        elif getattr(p, 'default', None) not in (None, ''):
            line += f' default {p.default}'
        if p.description:
            line += ' — ' + p.description[:90]
        out.append(line)
def node(name):
    m = bpy.data.materials.new('AvaLookup'); m.use_nodes = True
    n = m.node_tree.nodes.new(name)
    out.append(f'{name}: {n.bl_label}')
    out.append('Inputs: ' + ', '.join(f'[{i}] {s.name} ({s.type.lower()})' for i, s in enumerate(n.inputs)))
    out.append('Outputs: ' + ', '.join(f'[{i}] {s.name} ({s.type.lower()})' for i, s in enumerate(n.outputs)))
    out.append('Settings:'); props(n.bl_rna, 30)
def run():
    if q.startswith('bpy.ops.'):
        parts = q.split('.')
        mod = getattr(bpy.ops, parts[2], None)
        if mod is None:
            return False
        if len(parts) == 3:
            out.append(f'{q}: ' + ', '.join(n for n in dir(mod) if not n.startswith('_')))
            return True
        op = getattr(mod, parts[3], None)
        if op is None:
            return False
        rna = op.get_rna_type()
        out.append(f'{q}: {rna.description}')
        props(rna)
        return True
    bare = q.split('.')[-1]
    if bare.startswith(('ShaderNode', 'GeometryNode')) or (bare.endswith('Node') and hasattr(bpy.types, bare)):
        if hasattr(bpy.types, bare):
            try:
                node(bare)
                return True
            except Exception:
                pass
    if hasattr(bpy.types, bare):
        c = getattr(bpy.types, bare)
        out.append(f'bpy.types.{bare}: {(c.__doc__ or "").strip()[:200]}')
        if hasattr(c, 'bl_rna'):
            props(c.bl_rna)
        return True
    o = bpy
    parts = q.split('.')
    if parts[0] != 'bpy':
        return False
    for p in parts[1:]:
        if not hasattr(o, p):
            return False
        o = getattr(o, p)
    out.append(f'{q}: {(getattr(o, "__doc__", "") or "").strip()[:400]}')
    out.append(', '.join(n for n in dir(o) if not n.startswith('_'))[:1500])
    return True
def signature(f):
    def one(p):
        d = '' if p.is_required else '=' + (repr(p.default) if hasattr(p, 'default') else '...')
        return f'{p.identifier}{d}'
    gives = [p.identifier for p in f.parameters if p.is_output]
    return '(' + ', '.join(one(p) for p in f.parameters if not p.is_output) + ')' + (' -> ' + ', '.join(gives) if gives else '')
# What belongs to a thing, not to bpy.ops: obj.driver_add(), obj.shape_key_add().
# Each is named once, on the type it comes from.
def members():
    base = [(n, getattr(bpy.types, n)) for n in ('bpy_struct', 'bpy_prop', 'bpy_prop_array', 'bpy_prop_collection') if hasattr(bpy.types, n)]
    for label, c in base:
        for n, v in vars(c).items():
            if not n.startswith('_'):
                yield label, n, 'method', v
    for label in dir(bpy.types):
        c = getattr(bpy.types, label, None); rna = getattr(c, 'bl_rna', None)
        if rna is None or label.startswith('_') or '_OT_' in label or '_PT_' in label or '_MT_' in label:
            continue
        up = rna.base
        theirs = (set(up.functions.keys()), set(up.properties.keys())) if up else (set(), set())
        for f in rna.functions:
            if f.identifier not in theirs[0]:
                yield label, f.identifier, 'function', f
        for p in rna.properties:
            if p.identifier not in theirs[1] and p.identifier != 'rna_type':
                yield label, p.identifier, 'property', p
        known = set(rna.functions.keys()) | set(rna.properties.keys())
        for n, v in vars(c).items():
            if callable(v) and not n.startswith('_') and n not in known and n not in ('bl_rna_get_subclass', 'bl_rna_get_subclass_py'):
                yield label, n, 'method', v
def member():
    """driver_add, Object.shape_key_add or bpy.types.Object.shape_key_add."""
    parts = q.split('.')
    if parts[0] == 'bpy' and parts[1:2] != ['types']:
        return False
    parts = [p for p in parts if p not in ('bpy', 'types')]
    if not parts or len(parts) > 2:
        return False
    want = parts[-1]; owner = parts[0] if len(parts) == 2 else None
    line = set()
    if owner:
        r = getattr(getattr(bpy.types, owner, None), 'bl_rna', None)
        while r is not None:
            line.add(r.identifier); r = r.base
        line |= {'bpy_struct', owner}
    got = [m for m in members() if m[1] == want and (owner is None or m[0] in line)]
    for label, n, kind, v in got[:12]:
        if kind == 'function':
            out.append(f'{label}.{n}{signature(v)}: {v.description}')
            for p in v.parameters:
                if not p.is_output and p.description:
                    out.append(f'  {p.identifier} ({p.type.lower()}): {p.description[:120]}')
        elif kind == 'property':
            out.append(f'{label}.{n} ({v.type.lower()}): {v.description}')
        else:
            out.append(f'{label}.{n}: ' + ' '.join((getattr(v, '__doc__', '') or '').split())[:500])
    if len(got) > 12:
        out.append(f'and on {len(got) - 12} more types: ' + ', '.join(m[0] for m in got[12:60]))
    if any(m[0] == 'bpy_struct' for m in got):
        out.append('(bpy_struct: every object, mesh, material, bone, modifier and setting has it.)')
    return bool(got)
found = False
try:
    found = run() or member()
except Exception as e:
    out.append(f'Lookup failed: {e}')
    found = True
if not found:
    low = q.lower().split('.')[-1]
    hits = [f'bpy.types.{n}' for n in dir(bpy.types) if low in n.lower()][:30]
    for m in dir(bpy.ops):
        if m.startswith('_'):
            continue
        try:
            hits += [f'bpy.ops.{m}.{n}' for n in dir(getattr(bpy.ops, m)) if low in n.lower()]
        except Exception:
            pass
    on = []
    for label, n, kind, v in members():
        if low in n.lower() and f'{label}.{n}' not in on:
            on.append(f'{label}.{n}' + ('' if kind == 'property' else '()'))
    out.append(f'Nothing exact for "{q}". Names containing "{low}": ' + (', '.join(hits[:60]) or ('none among the operators and types' if on else 'none')))
    if on:
        out.append('On things themselves: ' + ', '.join(on[:60]) + (f', and {len(on) - 60} more' if len(on) > 60 else ''))
print('@@AVA_LOOKUP_START@@\n' + '\n'.join(out) + '\n@@AVA_LOOKUP_END@@')
`;

// prettier-ignore
const GIMP_LOOKUP_PY = String.raw`
import os, json
import gi
gi.require_version('Gimp', '3.0'); gi.require_version('Gegl', '0.4')
from gi.repository import Gimp, Gegl, Gio
q = json.loads(os.environ['AVA_GIMP_QUERY'])
out = []
def doc(f):
    d = getattr(f, '__doc__', '') or ''
    return d.strip().splitlines()[0][:170] if d.strip() else ''
CLASSES = [('Gimp.Image', Gimp.Image), ('Gimp.Layer', Gimp.Layer), ('Gimp.Drawable', Gimp.Drawable), ('Gimp.Item', Gimp.Item),
           ('Gimp.TextLayer', Gimp.TextLayer), ('Gimp.Selection', Gimp.Selection), ('Gimp.Path', Gimp.Path), ('Gimp', Gimp)]
# GObject signatures give types only: set_opacity(opacity:float) cannot tell you
# the scale is 0-100, and that one fact cost her about 12 runs. GIMP's procedure
# database has the description and the real range of every argument.
def pdb_info(query):
    parts = query.split('.')
    name = parts[-1].replace('_', '-')
    owner = parts[-2].lower().replace('textlayer', 'text-layer') if len(parts) > 2 else ''
    tries = [f'gimp-{owner}-{name}'] if owner else []
    tries += [f'gimp-{name}'] + [f'gimp-{p}-{name}' for p in ('layer', 'drawable', 'item', 'image', 'selection', 'text-layer', 'context', 'drawable-edit')]
    pdb = Gimp.get_pdb()
    for t in tries:
        if not pdb.procedure_exists(t):
            continue
        p = pdb.lookup_procedure(t)
        out.append(f'GIMP says ({t}): {p.get_blurb()}')
        h = (p.get_help() or '').strip()
        if h:
            out.append(h[:320])
        for a in p.get_arguments():
            lo, hi = getattr(a, 'minimum', None), getattr(a, 'maximum', None)
            rng = f' range {lo:g} to {hi:g}' if lo is not None and hi is not None and abs(lo) < 1e9 and abs(hi) < 1e9 else ''
            out.append(f'  {a.name}{rng}: {a.get_blurb()}'[:200])
        return True
    return False
def op_props(name):
    img = Gimp.Image.new(8, 8, Gimp.ImageBaseType.RGB)
    lay = Gimp.Layer.new(img, 'x', 8, 8, Gimp.ImageType.RGBA_IMAGE, 100, Gimp.LayerMode.NORMAL)
    img.insert_layer(lay, None, 0)
    f = Gimp.DrawableFilter.new(lay, name, '')
    cfg = f.get_config()
    out.append(f'{name} settings (dashes become underscores in ava_filter):')
    for p in cfg.list_properties():
        try:
            d = p.get_default_value()
        except Exception:
            d = ''
        lo, hi = getattr(p, 'minimum', None), getattr(p, 'maximum', None)
        rng = f' range {lo:g} to {hi:g}' if lo is not None and hi is not None and abs(lo) < 1e9 and abs(hi) < 1e9 else ''
        out.append(f'  {p.get_name()} ({p.value_type.name}) default {d}{rng} — {p.get_blurb() or ""}'[:180])
    img.delete()
def filters(word):
    skip = ('-legacy', 'gimp:layer-mode', 'gimp:normal', 'gimp:merge', 'gimp:pass-through', 'gimp:buffer-source', 'gimp:fill-source',
            'gimp:compose-crop', 'gimp:mask-components', 'gimp:anti-erase', 'gimp:behind', 'gimp:erase', 'gimp:overwrite',
            'gimp:replace', 'gimp:dissolve', 'gimp:flood', 'gimp:grow', 'gimp:shrink', 'gimp:border', 'gimp:semi-flatten', 'gimp:threshold-alpha')
    ops = [o for o in Gimp.DrawableFilter.operation_get_available() if not any(o.startswith(s) or o.endswith(s) for s in skip)]
    if word:
        ops = [o for o in ops if word in o]
    out.append(f'Effects for ava_filter{" matching " + repr(word) if word else ""} ({len(ops)}); look one up by name for its settings:')
    out.append(', '.join(sorted(ops)))
def run():
    if q in ('filters', 'effects') or q.startswith(('filters:', 'effects:')):
        filters(q.split(':', 1)[1].strip() if ':' in q else '')
        return True
    if q.startswith(('gegl:', 'gimp:', 'svg:')):
        op_props(q)
        return True
    parts = q.split('.')
    if parts[0] == 'Gimp' and len(parts) > 1:
        o = Gimp
        for p in parts[1:]:
            if not hasattr(o, p):
                return False
            o = getattr(o, p)
        if callable(o) and not isinstance(o, type):
            out.append(doc(o) or q)
            try:
                pdb_info(q)
            except Exception:
                pass
        else:
            out.append(f'{q}: {doc(o)}')
            names = [n for n in dir(o) if not n.startswith('_')]
            caps = [n for n in names if n.isupper()]
            if caps:
                out.append('Values: ' + ', '.join(caps))
            else:
                out.append('Members: ' + ', '.join(n for n in names if n.islower())[:1500])
        return True
    return False
found = False
try:
    found = run()
except Exception as e:
    out.append(f'Lookup failed: {e}')
    found = True
if not found:
    low = q.lower().split('.')[-1]
    hits = []
    seen = set()
    for label, c in CLASSES:
        for n in dir(c):
            if low in n.lower() and not n.startswith('_') and n not in seen:
                seen.add(n)
                hits.append(f'{label}.{n}: {doc(getattr(c, n))}')
    out.append(f'Names containing "{low}":' if hits else f'Nothing found for "{q}".')
    out += hits[:30]
    try:
        pdb_info(q)
    except Exception:
        pass
print('@@AVA_LOOKUP_START@@\n' + '\n'.join(out) + '\n@@AVA_LOOKUP_END@@')
`;

function runLookup(exe: string, args: string[], env: NodeJS.ProcessEnv, signal?: AbortSignal): Promise<string> {
  return new Promise((resolve) => {
    const child = spawn(exe, args, { env, windowsHide: true });
    let out = '';
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { out += d; });
    const timer = setTimeout(() => child.kill(), 90_000);
    signal?.addEventListener('abort', () => child.kill(), { once: true });
    const done = () => { clearTimeout(timer); resolve(out); };
    child.on('close', done);
    child.on('error', done);
  });
}

export class DesignApiLookupTool implements Tool {
  readonly name = 'design_api_lookup';
  readonly description = 'Ask the installed Blender or GIMP exactly how a call, node or filter works. It is the real version on this computer, so it cannot be out of date. Free, instant, and it touches no work.';
  readonly riskLevel: ToolRiskLevel = 'safe';
  readonly requiresConfirmation = false;

  readonly schema: FunctionSchema = {
    name: 'design_api_lookup',
    description:
      'Look up the REAL API in the installed Blender or GIMP before you write a script: no guessing from memory. Needs no brief and changes nothing. ' +
      'Blender: "bpy.ops.object.bake" (an operator and its options), "bpy.ops.uv" (a module\'s operators), "ShaderNodeMix" (a node\'s exact inputs and outputs), "bpy.types.Material" (properties), "driver_add" or "Object.shape_key_add" (what a thing itself can do). ' +
      'GIMP: "ava_shape" (one of your own helpers: how it works, with an example that runs; "ava" lists them all), "Gimp.Image.select_ellipse" (the exact signature), "Gimp.ChannelOps" (values), "Gimp.TextLayer" (members), "gegl:dropshadow" (a filter\'s settings), "filters" or "filters:blur" (every effect, or those matching a word). ' +
      'Any plain word searches the names, e.g. "bake" or "gradient". Use it BEFORE writing a call you are not certain of; use design_read_docs for how a technique is done.',
    parameters: {
      type: 'object',
      properties: {
        tool: { type: 'string', enum: ['blender', 'gimp'], description: 'Which program to ask.' },
        query: { type: 'string', description: 'The name to look up, or a word to search for.' },
      },
      required: ['tool', 'query'],
    },
  };

  async execute(args: Record<string, unknown>, context: ToolExecutionContext): Promise<ToolResult> {
    const tool = args.tool === 'gimp' ? 'gimp' : 'blender';
    const query = String(args.query ?? '').trim();
    if (!/^[\w.:-]{1,120}$/.test(query)) {
      return { success: false, output: 'Give one name or word to look up, e.g. "bpy.ops.object.bake", "gegl:dropshadow", "ava_shape" or "bake".' };
    }
    // Our own helpers are not in GIMP, so GIMP cannot answer for them.
    const ours = tool === 'gimp' ? lookupGimpHelper(query) : null;
    if (ours?.exact) return { success: true, output: ours.text.slice(0, MAX_LOOKUP) };
    const id = randomUUID();
    const scriptPath = join(tmpdir(), `ava-lookup-${id}.py`);
    let out: string;
    let version: string;
    try {
      if (tool === 'blender') {
        const b = await findBlender();
        if (!b) return { success: false, output: blenderMissingMessage() };
        version = `Blender ${b.version}`;
        await writeFile(scriptPath, BLENDER_LOOKUP_PY, 'utf-8');
        out = await runLookup(b.path, ['-b', '--factory-startup', '--disable-autoexec', '--python', scriptPath, '--', JSON.stringify(query)], process.env, context.signal);
      } else {
        const g = await findGimp();
        if (!g) return { success: false, output: gimpMissingMessage() };
        version = `GIMP ${g.version}`;
        await writeFile(scriptPath, GIMP_LOOKUP_PY, 'utf-8');
        out = await runLookup(g.path, ['-n', '-i', '--batch-interpreter', 'python-fu-eval', '-b', `exec(open(${JSON.stringify(scriptPath)}, encoding='utf-8').read())`, '--quit'], { ...process.env, AVA_GIMP_QUERY: JSON.stringify(query) }, context.signal);
      }
    } finally {
      await rm(scriptPath, { force: true }).catch(() => {});
    }
    const a = out.indexOf(START);
    const b = out.indexOf(END);
    if (a < 0 || b < 0) return { success: false, output: `The lookup did not finish in ${version}. Its last output:\n${out.split(/\r?\n/).slice(-10).join('\n')}` };
    return { success: true, output: `${ours ? `${ours.text}\n\n` : ''}From the installed ${version}:\n${out.slice(a + START.length, b).trim().slice(0, MAX_LOOKUP)}` };
  }
}

// ── design_read_docs ─────────────────────────────────────────────────────────

/** Official documentation only. Anything else is refused, redirects included. */
const OFFICIAL_HOSTS = ['docs.blender.org', 'developer.blender.org', 'developer.gimp.org', 'docs.gimp.org', 'gegl.org', 'www.gegl.org'];

export function isOfficialDocsUrl(raw: string): boolean {
  try {
    const u = new URL(raw);
    // Blender's developer site: its documentation (release notes), not the old bug tracker.
    if (u.hostname === 'developer.blender.org' && !u.pathname.startsWith('/docs/')) return false;
    return u.protocol === 'https:' && OFFICIAL_HOSTS.includes(u.hostname);
  } catch {
    return false;
  }
}

export function docsHtmlToText(html: string): string {
  // The page's own content when it marks it: otherwise the site menu fills the
  // first screenful and she reads navigation instead of the docs.
  // <article> before <main>: where a page has both, <main> still holds the menu.
  const main = /<article\b[\s\S]*<\/article>/i.exec(html) ?? /<main\b[\s\S]*<\/main>/i.exec(html);
  return (main ? main[0] : html)
    .replace(/<(script|style|nav|header|footer|aside|svg)\b[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<(br|\/p|\/div|\/li|\/tr|\/h[1-6]|\/pre|\/dd|\/dt)\b[^>]*>/gi, '\n')
    .replace(/<a\b[^>]*href="([^"#]+)"[^>]*>([\s\S]*?)<\/a>/gi, '$2')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&')
    .replace(/[ \t]+/g, ' ').replace(/ ?\n ?/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

export class DesignReadDocsTool implements Tool {
  readonly name = 'design_read_docs';
  readonly description = 'Read a page of the official Blender, GIMP or GEGL documentation. Official sites only.';
  readonly riskLevel: ToolRiskLevel = 'safe';
  readonly requiresConfirmation = false;
  readonly outputTrust: ToolOutputTrust = 'untrusted';

  readonly schema: FunctionSchema = {
    name: 'design_read_docs',
    description:
      'Open a page of the OFFICIAL documentation and read it: for how a feature is meant to be used, a technique, or what a setting really does. Only these sites work: ' +
      'docs.blender.org (manual: /manual/en/latest/ ; Python API: /api/current/ , e.g. /api/current/bpy.ops.object.html), ' +
      'developer.blender.org/docs/release_notes/ (what changed in each Blender: /docs/release_notes/5.3/ lists the areas, /docs/release_notes/5.3/python_api/ the changes that break older scripts), ' +
      'docs.gimp.org (the GIMP 3.2 manual: /3.2/en/), developer.gimp.org (Python tutorial: /resource/writing-a-plug-in/tutorial-python/ ; ' +
      'GIMP 2 call to GIMP 3 call table: /resource/gimp3-plug-in-porting-guide/pdb-calls/ ; how GEGL filters work: /resource/writing-a-filter/ ; ' +
      'plug-in basics: /resource/about-plugins/ ; API reference, newest published is 3.0 and 3.2 keeps it: /api/3.0/libgimp/), ' +
      'gegl.org (every filter: /operations/ , e.g. /operations/gegl-dropshadow.html). ' +
      'Find the page with web_search restricted by naming the site, or go straight to a URL you know. For exact arguments use design_api_lookup, which asks the installed version.',
    parameters: {
      type: 'object',
      properties: {
        url: { type: 'string', description: 'The https:// address of the page, on one of the official sites.' },
        offset: { type: 'number', description: 'Character to start from, to read further into a long page. Default 0.' },
      },
      required: ['url'],
    },
  };

  async execute(args: Record<string, unknown>, context: ToolExecutionContext): Promise<ToolResult> {
    let url = String(args.url ?? '').trim();
    if (!isOfficialDocsUrl(url)) {
      return { success: false, output: `That isn't one of the official docs sites. Only ${OFFICIAL_HOSTS.join(', ')} (https) can be read here.` };
    }
    // Blender's manual is here on the computer (20 Dec 2026): read our copy, the
    // version her tools are tested on, offline. A page we don't have goes online.
    const local = manualPathFromUrl(url);
    const page = local ? readManualPage(local) : null;
    if (page) {
      const offset = Math.max(0, Number(args.offset) || 0);
      const slice = page.text.slice(offset, offset + MAX_PAGE);
      const more = offset + MAX_PAGE < page.text.length;
      return {
        success: true,
        output: `${manualUrl(page.version, local!)} (from the manual on this computer)\n\n# ${page.title}\n\n${slice}${more ? `\n\n[The page goes on: ${page.text.length} characters in all. Read on with offset ${offset + MAX_PAGE}.]` : ''}\n\n${manualCredit(page.version)}`,
      };
    }
    try {
      // Follow redirects by hand, so one cannot walk off the official sites.
      let res: Response | undefined;
      for (let hop = 0; hop < 5; hop++) {
        res = await fetch(url, { redirect: 'manual', signal: context.signal ?? AbortSignal.timeout(20_000), headers: { 'user-agent': 'AvaSupernova-Docs' } });
        const next = res.status >= 300 && res.status < 400 ? res.headers.get('location') : null;
        if (!next) break;
        url = new URL(next, url).toString();
        if (!isOfficialDocsUrl(url)) return { success: false, output: 'That page redirects away from the official docs, so it was not opened.' };
      }
      if (!res || !res.ok) return { success: false, output: `The docs site answered ${res?.status ?? 'nothing'} for ${url}. Check the address, or find the page with web_search.` };
      const text = docsHtmlToText(await res.text());
      const offset = Math.max(0, Number(args.offset) || 0);
      const slice = text.slice(offset, offset + MAX_PAGE);
      const more = offset + MAX_PAGE < text.length;
      return {
        success: true,
        output: `${url}\n\n${slice}${more ? `\n\n[The page goes on: ${text.length} characters in all. Read on with offset ${offset + MAX_PAGE}.]` : ''}`,
      };
    } catch (err) {
      return { success: false, output: `Could not open that page: ${err instanceof Error ? err.message : String(err)}` };
    }
  }
}
