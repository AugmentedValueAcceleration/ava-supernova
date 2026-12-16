// Ava knows her own rooms (16 Dec 2026). Told "an update for our creative
// studio on the blender side", she said the Blender room was the part of
// herself she was least in the loop on. Three fixes: a docs search that returns
// the text, a map of herself in every prompt, and the matching docs put beside
// a message that names one of her rooms.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { searchDocs } from '../src/docs/product-knowledge.js';
import { platformMap, platformMapShort, platformPlaces } from '../src/docs/platform-map.js';
import { getPages } from '../src/docs/corpus.js';
import { addPlatformDocs, placesMentioned, platformDocsBlock, PLATFORM_DOCS_MARKER } from '../src/agent/platform-knowledge.js';
import { DocsLookupTool } from '../src/tools/docs-lookup.js';
import { buildSystemPrompt } from '../src/agent/system-prompt.js';
import { toLeanSystemPrompt, toNoToolsSystemPrompt } from '../src/agent/lean.js';
import { modeAllowedTools } from '../src/agent/agent.js';
import { Conversation } from '../src/agent/conversation.js';
import { isInternalPrimer } from '../src/history/restore.js';
import { isMetaPrefix } from '../src/agent/context-continuity.js';
import { INTERNAL_MARKERS } from '../src/history/conversation-title.js';
import { startsWithContextTag } from '../src/memory/ambient-capture.js';
import { transcriptOf } from '../src/memory-v4/consolidate.js';

const HIS = 'im just sorting an update for our creative studio on the blender side of things';
const named = (text: string) => placesMentioned(text).map((p) => p.name);
const prompt = () => buildSystemPrompt({ cwd: 'C:/x', platform: 'win32', shell: 'bash', permissionMode: 'balanced' } as never);

describe('the docs search', () => {
  it('never returns a bare heading', () => {
    const headings = new Set(getPages('en').flatMap((p) => [...p.body, ...(p.deeper ?? [])]).filter((b) => b.type === 'heading').map((b) => (b as { text: string }).text));
    for (const q of ['creative studio', 'blender room', 'brand kits', 'memory', 'what powers it']) {
      const hits = searchDocs(q, 10);
      expect(hits.length, q).toBeGreaterThan(0);
      for (const h of hits) expect(headings.has(h.text), `${q}: ${h.text}`).toBe(false);
    }
  });

  it('finds the page a question is about', () => {
    expect(searchDocs('creative studio')[0].pageId).toBe('features.creative-studio');
    expect(searchDocs('brand kits')[0].heading).toBe('Brand kits');
    expect(searchDocs('shopping list')[0].pageId).toBe('features.health');
    expect(searchDocs('how do I add an API key')[0].pageId).toMatch(/common-errors|qwen-key/);
    expect(searchDocs(HIS)[0].pageId).toBe('features.creative-studio');
  });

  it('matches the last word of a sentence and a plural', () => {
    expect(searchDocs('studio.')[0].pageId).toBe(searchDocs('studio')[0].pageId);
    expect(searchDocs('brand kit')[0].text).toBe(searchDocs('brand kits')[0].text);
  });

  it('gives docs_lookup the heading and the text under it', async () => {
    const r = await new DocsLookupTool().execute({ query: 'brand kits' }, {} as never);
    expect(r.output).toContain('### Brand kits');
    expect(r.output).toContain('A brand kit holds');
  });
});

describe('the map of herself', () => {
  it('has every page in the sidebar', () => {
    const nav = readFileSync(new URL('../../extension/dashboard-ui/src/components/NavSidebar.tsx', import.meta.url), 'utf8');
    const start = nav.indexOf('function getNavItems');
    const labels = [...nav.slice(start, nav.indexOf('if (isAdmin)', start)).matchAll(/\{ page: '[^']+'.*?label: tt\('[^']+', '([^']+)'\)/g)].map((m) => m[1]);
    expect(labels.length).toBeGreaterThanOrEqual(13);
    const names = new Set(platformPlaces().map((p) => p.name));
    for (const l of labels.filter((x) => x !== 'Chat')) expect(names.has(l), `"${l}" is in the sidebar but no docs page has it under places`).toBe(true);
  });

  it('is in the prompt, says what is limited, and stays short', () => {
    expect(prompt()).toContain(platformMap());
    expect(platformMap()).toContain('- Blender room: 3D in the Creative Studio');
    expect(platformMap()).toContain('- Desktop Automation (desktop IDE only, in preview)');
    expect(platformMap().length).toBeLessThan(3600);
  });

  it('is one line for a small model or one without tools, naming no tool', () => {
    for (const small of [toLeanSystemPrompt(prompt()), toNoToolsSystemPrompt(prompt())]) {
      expect(small).toContain(platformMapShort());
      expect(small).not.toContain(platformMap());
    }
    expect(platformMapShort()).not.toMatch(/docs_lookup|release_notes/);
    expect(platformMapShort()).toContain('Blender room');
  });
});

describe('what counts as naming one of her rooms', () => {
  it('hears his sentence', () => {
    expect(named(HIS)).toEqual(expect.arrayContaining(['Creative Studio', 'Blender room']));
  });

  it.each([
    ['how does your library work?', 'Library'],
    ["is there a limit on Ava's memory?", 'Memory'],
    ['the journal in Ava looks different', 'Planner'],
    ['we added folders to the Brainstorm room today', 'Brainstorm'],
    ['I was in the Health & Nutrition room earlier', 'Health & Nutrition'],
    ['switched to Maestro this morning', 'Fleets'],
  ])('hears "%s"', (text, place) => expect(named(text)).toContain(place));

  it.each([
    'install the library and fix the memory leak',
    'our library exports a class, add a method to it',
    'hey ava, fix the memory leak in the settings page',
    'write a workflow for the CI build',
    'add a history tab to my app',
    'build a site for my design studio',
    'put a chest in the 3d room in unreal',
    'open the file src/creative-studio/blender-room/index.ts and src/brand-kit/index.ts',
    'run `open creative studio` please\n```\nblender room\n```',
    'I learned a lot at the studio today',
  ])('leaves "%s" alone', (text) => {
    expect(named(text)).toEqual([]);
    expect(platformDocsBlock(text)).toBe('');
  });
});

describe('looking herself up', () => {
  it.each(['work', 'plan', 'chat', 'teach', 'security', 'write', 'brainstorm'])('is possible in %s', (mode) => {
    const allowed = modeAllowedTools(mode as never);
    expect(allowed?.has('docs_lookup')).toBe(true);
    expect(allowed?.has('release_notes')).toBe(true);
  });
});

describe('the docs put beside the message', () => {
  it('gives her the Blender room for his sentence, within its budget', () => {
    const block = platformDocsBlock(HIS);
    expect(block.startsWith(PLATFORM_DOCS_MARKER)).toBe(true);
    expect(block).toContain('## Creative Studio');
    expect(block).toMatch(/Headless or MCP|In the Blender room she sees the model/);
    expect(block.length).toBeLessThan(3300);
  });

  it('has something for every place, and every page named in one message', () => {
    for (const p of platformPlaces()) {
      const name = p.names[0] ?? `your ${p.also![0]}`;
      expect(platformDocsBlock(`tell me about ${name}`), p.name).toContain(`## ${p.page.title}`);
    }
    const two = platformDocsBlock('move it from the creative studio into your library');
    expect(two).toContain('## Creative Studio');
    expect(two).toContain('## Library');
  });

  it('goes after the message, and is not repeated while she can still see it', () => {
    const c = new Conversation('t');
    c.setSystemPrompt('s');
    c.addUserMessage(HIS);
    expect(addPlatformDocs(c, HIS)).toBe(true);
    const at = c.getMessages();
    expect(at[at.length - 1]).toMatchObject({ role: 'system' });
    expect(at[at.length - 2]).toMatchObject({ role: 'user', content: HIS });
    const first = String(at[at.length - 1].content);
    c.addUserMessage(HIS);
    addPlatformDocs(c, HIS);
    const second = String(c.getMessages().at(-1)!.content);
    if (second.startsWith(PLATFORM_DOCS_MARKER)) {
      const paragraphs = first.split('\n\n').filter((t) => t.length > 200 && !t.startsWith('Their message'));
      for (const t of paragraphs.slice(1)) expect(second).not.toContain(t);
    }
    expect(addPlatformDocs(c, 'fix the build')).toBe(false);
  });

  it('is never treated as something he said', () => {
    const block = platformDocsBlock(HIS);
    expect(isInternalPrimer({ role: 'system', content: block })).toBe(true);
    expect(isMetaPrefix(block)).toBe(true);
    expect(startsWithContextTag(block)).toBe(true);
    expect(INTERNAL_MARKERS.some((m) => block.startsWith(m))).toBe(true);
    expect(transcriptOf([{ role: 'user', content: 'hello there' }, { role: 'system', content: block }])).not.toContain('Creative Studio');
  });
});
