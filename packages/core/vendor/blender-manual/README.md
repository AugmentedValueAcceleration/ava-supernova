# Bundled: the Blender Manual, as text

Blender's own manual, so Ava can search it and read it on the computer, offline
and for the Blender version her tools are tested on (`src/tools/blender-manual.ts`).
His call, 20 Dec 2026: it ships inside Ava.

- `manual.json.gz`: every section of every page, in the manual's own words:
  `{ version, source, licence, sections: [[page.html#section, title trail, text]] }`.
  The pictures are left out; the text is all here.
- Made by `scripts/blender-manual-extract.mjs` from the EPUB Blender publishes
  (docs.blender.org, Download, EPUB), unpacked. A new Blender is one run of it.

**Licence.** The Blender Manual is by the Blender Documentation Team, licensed
CC-BY-SA 4.0 (see `LICENSE`). This is an adaptation: the text extracted from the
EPUB, without its pictures and page layout. It is shared under the same licence.
Every answer Ava gives from it names "Blender Manual" and the version.
