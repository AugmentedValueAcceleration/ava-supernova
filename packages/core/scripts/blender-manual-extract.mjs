// Blender's manual, as text, for Ava to search on the computer (plan
// 2026-12-20-blender-knowledge, Phase 1; his call: it ships inside Ava).
//
//   node scripts/blender-manual-extract.mjs <folder> <version>
//
// <folder> is Blender's EPUB manual, unpacked (the .xhtml pages are enough:
// the pictures are left out). Download it from Blender's manual site
// ("Download" → EPUB), unzip it, and point this at the folder holding
// index.xhtml. Writes vendor/blender-manual/manual.json.gz:
//   { version, source, licence, sections: [[url path#id, title, text], ...] }
// one entry per section of every page, in the manual's own words. The
// manual is CC-BY-SA 4.0 by the Blender Documentation Team; LICENSE beside
// the data says so, and every answer from it names the manual.

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const [dir, version] = process.argv.slice(2);
if (!dir || !version) {
  console.error('usage: node scripts/blender-manual-extract.mjs <unpacked manual folder> <version, e.g. 5.3>');
  process.exit(1);
}
const root = fs.existsSync(path.join(dir, 'index.xhtml')) ? dir
  : fs.readdirSync(dir).map((d) => path.join(dir, d)).find((d) => fs.existsSync(path.join(d, 'index.xhtml')));
if (!root) { console.error('No index.xhtml in that folder (or one below it).'); process.exit(1); }

// Pages about writing the manual itself, and the cover pages, teach nothing.
const SKIP = /^(contribute\/|genindex|search|versions|index\.xhtml$)/;

const ENT = { nbsp: ' ', lt: '<', gt: '>', quot: '"', apos: "'", amp: '&', mdash: '—', ndash: '–', hellip: '…', rsquo: '’', lsquo: '‘', ldquo: '“', rdquo: '”', times: '×', deg: '°' };
const decode = (s) => s.replace(/&(#x?[0-9a-f]+|\w+);/gi, (m, e) => {
  if (e[0] === '#') return String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10));
  return ENT[e.toLowerCase()] ?? m;
});

/** One stretch of a page's HTML to plain text: lists and definitions kept readable. */
function toText(html) {
  // Code is left out: the manual's licence excludes its source code and
  // Python scripts, so only its prose ships. The source wraps lines
  // mid-sentence, so those breaks go too.
  const unwrapped = html
    .replace(/<div class="highlight[^"]*"[^>]*>[\s\S]*?<\/div>\s*<\/div>|<pre\b[\s\S]*?<\/pre>/gi, '<p>[A code example is here in the online manual.]</p>')
    .replace(/\s*\n\s*/g, ' ');
  return decode(unwrapped
    .replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, '')
    .replace(/<p class="admonition-title">Reference<\/p>/gi, '')
    .replace(/<p class="admonition-title">([^<]*)<\/p>/gi, '\n$1: ')
    .replace(/<img\b[^>]*>/gi, '')
    .replace(/<dt\b[^>]*>/gi, '\n')
    .replace(/<\/dt>\s*<dd\b[^>]*>/gi, ' — ')
    .replace(/<span class="colon">:<\/span>/gi, ':')
    .replace(/<li\b[^>]*>/gi, '\n- ')
    .replace(/<(br|\/p|\/div|\/li|\/tr|\/h[1-6]|\/pre|\/dd|\/dt|\/figcaption|\/caption)\b[^>]*>/gi, '\n')
    .replace(/<\/t[dh]>/gi, ' | ')
    .replace(/<[^>]+>/g, ''))
    .replace(/¶/g, '')
    .replace(/: — /g, ': ')
    .replace(/[ \t]+/g, ' ').replace(/ ?\n ?/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

/** A page split into its sections: each keeps its own text, not its children's. */
function sections(rel, html) {
  const main = html.match(/<div class="body" role="main">([\s\S]*)<\/div>\s*<\/div>\s*<\/div>/i)?.[1] ?? html;
  const out = [];
  const stack = []; // { id, title, parts }
  const tag = /<section\b[^>]*\bid="([^"]+)"[^>]*>|<\/section>/gi;
  let at = 0, m;
  const add = (chunk) => { if (stack.length) stack[stack.length - 1].parts.push(chunk); };
  const close = () => {
    const s = stack.pop();
    const body = s.parts.join('');
    const heading = body.match(/<h[1-6]\b[^>]*>([\s\S]*?)<\/h[1-6]>/i);
    const title = heading ? toText(heading[1]) : s.id;
    const text = toText(heading ? body.replace(heading[0], '') : body);
    s.title = title;
    const trail = [...stack.map((p) => p.title ?? p.id), title];
    // Its place was kept when it opened, so a page reads in its own order.
    if (text.length >= 40) out[s.slot] = [`${rel}#${s.id}`, trail.join(' › '), text];
  };
  while ((m = tag.exec(main))) {
    add(main.slice(at, m.index));
    at = tag.lastIndex;
    if (m[1]) {
      // A parent's title is known once its heading has passed; read it now so
      // children can carry the trail.
      const parent = stack[stack.length - 1];
      if (parent && !parent.title) {
        const h = parent.parts.join('').match(/<h[1-6]\b[^>]*>([\s\S]*?)<\/h[1-6]>/i);
        if (h) parent.title = toText(h[1]);
      }
      stack.push({ id: m[1], parts: [], slot: out.push(null) - 1 });
    } else if (stack.length) close();
  }
  while (stack.length) close();
  return out.filter(Boolean);
}

const all = [];
let pages = 0;
(function walk(d) {
  for (const f of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, f.name);
    if (f.isDirectory()) { if (!f.name.startsWith('_')) walk(p); continue; }
    if (!f.name.endsWith('.xhtml')) continue;
    const rel = path.relative(root, p).split(path.sep).join('/');
    if (SKIP.test(rel)) continue;
    pages++;
    all.push(...sections(rel.replace(/\.xhtml$/, '.html'), fs.readFileSync(p, 'utf8')));
  }
})(root);

const data = {
  version,
  source: `Blender ${version} Manual (EPUB), https://docs.blender.org/manual/en/${version}/`,
  licence: 'CC-BY-SA 4.0, Blender Documentation Team',
  sections: all,
};
const outDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'vendor', 'blender-manual');
fs.mkdirSync(outDir, { recursive: true });
const json = JSON.stringify(data);
const gz = zlib.gzipSync(json, { level: 9 });
fs.writeFileSync(path.join(outDir, 'manual.json.gz'), gz);
const chars = all.reduce((n, s) => n + s[2].length, 0);
console.log(`${pages} pages, ${all.length} sections, ${(chars / 1e6).toFixed(1)}M characters of text; ${(json.length / 1e6).toFixed(1)} MB as JSON, ${(gz.length / 1e6).toFixed(2)} MB gzipped`);
