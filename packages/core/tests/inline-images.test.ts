// Pictures inside a tool's text become real pictures (1 Dec 2026, plan
// 2026-12-01-compression, step 4). Unreal's viewport capture came back as a
// PNG inside JSON: 5 MB of text Ava could not see, re-sent on every turn.
import { describe, it, expect } from 'vitest';
import { PNG } from 'pngjs';
import { extractInlineImages, mergeImagesIntoMetadata, imageTypeOf, MAX_INLINE_IMAGES } from '../src/agent/inline-images.js';
import { Agent } from '../src/agent/agent.js';
import type { Provider } from '../src/providers/types.js';
import type { ModelDefinition } from '../src/core/types.js';
import { ToolRegistry } from '../src/tools/tool-registry.js';

function pngBase64(width: number, height: number): string {
  const p = new PNG({ width, height });
  for (let i = 0; i < p.data.length; i += 4) { p.data[i] = (i * 7) & 255; p.data[i + 1] = (i * 13) & 255; p.data[i + 2] = (i * 31) & 255; p.data[i + 3] = 255; }
  return PNG.sync.write(p).toString('base64');
}

const CAPTURE = pngBase64(2110, 1188);
const unreal = (b64: string) => `{"returnValue":{"image":{"mimeType":"image/png","data":"${b64}"},"width":2110,"height":1188}}`;
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(3000, 7)]).toString('base64');

describe('extractInlineImages', () => {
  it('takes the PNG out of Unreal\'s JSON and keeps everything else it says', () => {
    const { text, images } = extractInlineImages(unreal(CAPTURE));
    expect(images).toEqual([{ data: CAPTURE, mimeType: 'image/png' }]);
    expect(text).toBe('{"returnValue":{"image":{"mimeType":"image/png","data":"[picture 1, shown to you as an image]"},"width":2110,"height":1188}}');
  });

  it('data: URLs, with their own type', () => {
    const { text, images } = extractInlineImages(`before data:image/jpeg;base64,${JPEG} after`);
    expect(images[0].mimeType).toBe('image/jpeg');
    expect(text).toBe('before [picture 1, shown to you as an image] after');
  });

  it('a long base64 run that is not a picture is left alone', () => {
    const notPicture = Buffer.alloc(4000, 1).toString('base64');
    const s = `{"blob":"${notPicture}"}`;
    expect(extractInlineImages(s)).toEqual({ text: s, images: [] });
  });

  it('at most four pictures from one result; the rest are noted', () => {
    const many = Array.from({ length: 6 }, () => `"${JPEG}"`).join(',');
    const { text, images } = extractInlineImages(many);
    expect(images).toHaveLength(MAX_INLINE_IMAGES);
    expect(text.match(/picture left out/g)).toHaveLength(2);
  });

  it('knows the picture signatures', () => {
    expect(imageTypeOf(CAPTURE)).toBe('image/png');
    expect(imageTypeOf(JPEG)).toBe('image/jpeg');
    expect(imageTypeOf(Buffer.from('GIF89a......').toString('base64'))).toBe('image/gif');
    expect(imageTypeOf(Buffer.from('RIFF\0\0\0\0WEBPVP8 ').toString('base64'))).toBe('image/webp');
    expect(imageTypeOf('AAAAAAAAAAAAAAAAAAAAAAAA')).toBeNull();
  });
});

describe('mergeImagesIntoMetadata', () => {
  it('after any picture the tool returned itself', () => {
    const m = mergeImagesIntoMetadata({ base64_image: 'A', mime_type: 'image/png', other: 1 }, [{ data: 'B', mimeType: 'image/jpeg' }]);
    expect(m).toEqual({ base64_image: 'A', mime_type: 'image/png', other: 1, more_images: ['B'], more_mime_types: ['image/jpeg'] });
  });
  it('first picture when there was none', () => {
    expect(mergeImagesIntoMetadata(undefined, [{ data: 'B', mimeType: 'image/jpeg' }])).toEqual({ base64_image: 'B', mime_type: 'image/jpeg' });
  });
});

describe('the agent turns a capture into a real, resized picture', () => {
  const MODEL: ModelDefinition = { id: 'm', name: 'M', provider: 'mock', contextWindow: 1_000_000, maxOutputTokens: 4096, supportsToolCalls: true };
  const provider = { name: 'mock', displayName: 'Mock', listModels: () => [MODEL] } as unknown as Provider;
  const agentWith = (name: string, output: string) => {
    const registry = new ToolRegistry();
    registry.register({ name, description: 'x', schema: { type: 'object', properties: {} }, riskLevel: 'safe', execute: async () => ({ success: true, output }) } as never);
    const agent = new Agent({ provider, model: MODEL, toolRegistry: registry, cwd: '.', surface: 'cli' });
    return (agent as unknown as { executeToolWithCapture: (n: string, a: object, c: object) => Promise<{ output: string; metadata?: Record<string, unknown> }> }).executeToolWithCapture.bind(agent);
  };

  it('Unreal capture: small text, one picture at most 1024 pixels wide', async () => {
    const r = await agentWith('mcp_unreal_call_tool', unreal(CAPTURE))('mcp_unreal_call_tool', {}, { cwd: '.' });
    expect(r.output.length).toBeLessThan(300);
    expect(r.output).toContain('"width":2110');
    expect(r.metadata?.mime_type).toBe('image/png');
    const png = PNG.sync.read(Buffer.from(r.metadata!.base64_image as string, 'base64'));
    expect(png.width).toBe(1024);
    expect(png.height).toBe(577);
  });

  it('a file she reads keeps its text exactly — that is what she edits', async () => {
    const page = `<img src="data:image/jpeg;base64,${JPEG}">`;
    const r = await agentWith('file_read', page)('file_read', {}, { cwd: '.' });
    expect(r.output).toBe(page);
    expect(r.metadata?.base64_image).toBeUndefined();
  });
});
