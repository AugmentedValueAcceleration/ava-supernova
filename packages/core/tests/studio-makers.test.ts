// Qwen or MiniMax makes the pictures, clips and voiceovers, on the user's own
// key (plan 2026-12-25-studio-makers).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { finishClip, makeImage, makeVoice, makerChoicesFile, readMakerChoices, resolveMaker, saveMakerChoice, startClip } from '../src/creative/make-media.js';
import { MINIMAX_BASE } from '../src/creative/minimax.js';
import { DASHSCOPE_BASE } from '../src/creative/dashscope.js';
import { MINIMAX_DEFAULT_VOICE, MINIMAX_VOICES, makerOfModel, minimaxVoiceFor, minimaxVoicesFor } from '../src/creative/index.js';
import { DesignGenerateVoiceTool } from '../src/tools/design-studio-tools.js';

const MM = { maker: 'minimax', key: 'mm-user' } as const;
const QW = { maker: 'qwen', key: 'qw-user' } as const;
let dir: string;
let calls: Array<{ url: string; init: RequestInit; body: any }>;

function answers(respond: (url: string) => unknown, status = 200) {
  calls = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit = {}) => {
    calls.push({ url: String(url), init, body: init.body ? JSON.parse(String(init.body)) : undefined });
    return new Response(JSON.stringify(respond(String(url))), { status });
  }));
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'ava-makers-'));
  process.env.AVA_MEDIA_MAKERS_FILE = join(dir, 'media-makers.json');
  answers(() => ({}));
});
afterEach(() => { delete process.env.AVA_MEDIA_MAKERS_FILE; rmSync(dir, { recursive: true, force: true }); vi.unstubAllGlobals(); });

describe('who makes it', () => {
  it('both keys and no choice: Qwen, so nothing changes for people already using it', () => {
    expect(resolveMaker('image', { qwen: 'q', minimax: 'm' })).toEqual({ maker: 'qwen', key: 'q' });
  });
  it('one key: that maker, and neither: nobody', () => {
    expect(resolveMaker('video', { minimax: 'm' })).toEqual({ maker: 'minimax', key: 'm' });
    expect(resolveMaker('video', { qwen: 'q' })).toEqual({ maker: 'qwen', key: 'q' });
    expect(resolveMaker('video', {})).toBeNull();
  });
  it('the choice is kept for each kind on its own', async () => {
    await saveMakerChoice('voice', 'minimax');
    await saveMakerChoice('image', 'qwen');
    expect(readMakerChoices()).toEqual({ voice: 'minimax', image: 'qwen' });
    expect(resolveMaker('voice', { qwen: 'q', minimax: 'm' })?.maker).toBe('minimax');
    expect(resolveMaker('video', { qwen: 'q', minimax: 'm' })?.maker).toBe('qwen');
    // A choice whose key has gone falls to the key they do have.
    expect(resolveMaker('voice', { qwen: 'q' })?.maker).toBe('qwen');
  });
  it('a damaged file is no choice, not a crash', () => {
    writeFileSync(makerChoicesFile(), '{ nope');
    expect(readMakerChoices()).toEqual({});
    writeFileSync(makerChoicesFile(), '{"image":"somebody"}');
    expect(readMakerChoices()).toEqual({});
  });
  it('a saved piece names its own maker', () => {
    expect(['MiniMax-H3-Image', 'speech-2.8-turbo', 'qwen-image-3.0-pro', 'wan3.0-video'].map(makerOfModel)).toEqual(['minimax', 'minimax', 'qwen', 'qwen']);
  });
});

describe('MiniMax', () => {
  it('picture: straight to MiniMax with their key, as a PNG', async () => {
    answers(() => ({ data: [{ url: 'https://mm/i.png' }] }));
    expect(await makeImage(MM, { prompt: 'a comet', size: '1280*720', negativePrompt: 'text' })).toEqual({ url: 'https://mm/i.png', model: 'MiniMax-H3-Image' });
    expect(calls[0].url).toBe(`${MINIMAX_BASE}/v1/images/generations`);
    expect((calls[0].init.headers as any).Authorization).toBe('Bearer mm-user');
    expect(calls[0].body).toMatchObject({ size: '1280x720', output_format: 'png' });
    expect(calls[0].body.prompt).toMatch(/out of the picture: text/);
    await makeImage(MM, { prompt: 'brass', referenceImage: 'data:image/png;base64,AA' });
    expect(calls[1].url).toBe(`${MINIMAX_BASE}/v1/images/edits`);
    expect(calls[1].body.images).toEqual([{ image_url: 'data:image/png;base64,AA' }]);
  });

  it('a failure gives MiniMax\'s own reason, once, and never tries Qwen', async () => {
    answers(() => ({ error: { message: 'insufficient balance' } }), 402);
    await expect(makeImage(MM, { prompt: 'p' })).rejects.toThrow(/402.*insufficient balance/);
    await expect(startClip(MM, { prompt: 'p' })).rejects.toThrow(/insufficient balance/);
    expect(calls).toHaveLength(2);
    expect(calls.every((c) => c.url.startsWith(MINIMAX_BASE))).toBe(true);
  });

  it('voice: a refusal hides inside a 200, and is still a failure', async () => {
    answers(() => ({ base_resp: { status_code: 1004, status_msg: 'invalid api key' } }));
    await expect(makeVoice(MM, { text: 'hi' })).rejects.toThrow(/invalid api key/);
  });

  it('voice: the studio\'s own scale, a language hint, and emotion only when it is one', async () => {
    answers(() => ({ data: { audio: '010203' }, base_resp: { status_code: 0 } }));
    const out = await makeVoice(MM, { text: 'hi', voice: 'English_radiant_girl', volume: 75, speechRate: 9, emotion: 'Happy' });
    expect(out).toMatchObject({ url: 'data:audio/mpeg;base64,AQID', voice: 'English_radiant_girl', model: 'speech-2.8-turbo' });
    expect(calls[0].body.voice_setting).toMatchObject({ vol: 1, speed: 2, emotion: 'happy' });
    await makeVoice(MM, { text: 'hi', volume: 0, emotion: 'wistful', language: 'Welsh' });
    expect(calls[1].body.voice_setting.vol).toBeGreaterThan(0);
    expect(calls[1].body.voice_setting.emotion).toBeUndefined();
    expect(calls[1].body.language_boost).toBe('auto');
  });

  it('clips: 5 to 15 seconds, and a longer one is refused before it is charged', async () => {
    answers(() => ({ task_id: 't1' }));
    expect(await startClip(MM, { prompt: 'p', duration: 2, resolution: '720P', aspect: '9:16' })).toMatchObject({ taskId: 't1', seconds: 5 });
    expect(calls[0].body).toMatchObject({ duration: 5, resolution: '768P', ratio: '9:16' });
    await expect(startClip(MM, { prompt: 'p', duration: 30 })).rejects.toThrow(/up to 15 seconds.*Nothing was made/);
    expect(calls).toHaveLength(1);
  });

  it('clips: a finished one gives its address', async () => {
    vi.useFakeTimers();
    try {
      answers(() => ({ task: { status: 'succeeded', content: { url: 'https://mm/v.mp4' } } }));
      const wait = finishClip(MM, 't1');
      await vi.advanceTimersByTimeAsync(5_000);
      expect(await wait).toBe('https://mm/v.mp4');
    } finally { vi.useRealTimers(); }
  });
});

describe('Qwen is as it was', () => {
  it('voice, picture and a 30-second clip go to Qwen with their key', async () => {
    answers((url) => (url.includes('video') ? { output: { task_id: 'w1' } } : { output: { audio: { url: 'https://q/a.wav' }, url: 'https://q/i.png' } }));
    expect(await makeVoice(QW, { text: 'hi', voice: 'Bellona', emotion: 'happy' })).toMatchObject({ url: 'https://q/a.wav', voice: 'Bellona' });
    expect(calls[0].body.input).not.toHaveProperty('emotion');
    await makeImage(QW, { prompt: 'p' });
    expect(await startClip(QW, { prompt: 'p', duration: 30 })).toMatchObject({ taskId: 'w1', seconds: 30 });
    expect(calls.every((c) => c.url.startsWith(DASHSCOPE_BASE))).toBe(true);
  });
});

describe('MiniMax voices', () => {
  it('every id is there once', () => {
    expect(new Set(MINIMAX_VOICES.map((v) => v.id)).size).toBe(MINIMAX_VOICES.length);
    expect(MINIMAX_VOICES.length).toBe(331);
    expect(MINIMAX_VOICES.some((v) => v.id === MINIMAX_DEFAULT_VOICE)).toBe(true);
  });
  it('a language has its own, or the English ones', () => {
    expect(minimaxVoicesFor('German').every((v) => v.language === 'German')).toBe(true);
    expect(minimaxVoicesFor('Welsh')[0].language).toBe('English');
  });
  it('a Qwen voice becomes the same gender here, and a made-up one is nobody', () => {
    expect(minimaxVoiceFor('Vincent', 'German')).toMatchObject({ gender: 'male', language: 'German' });
    expect(minimaxVoiceFor('Cherry')?.id).toBe(MINIMAX_DEFAULT_VOICE);
    expect(minimaxVoiceFor(undefined)?.id).toBe(MINIMAX_DEFAULT_VOICE);
    expect(minimaxVoiceFor('Gandalf')).toBeNull();
  });
});

describe('Ava choosing a voice', () => {
  const run = (args: Record<string, unknown>, keys: Record<string, string>) => {
    const sent: any[] = [];
    const sharedState = { getProviderKey: (p: string) => keys[p], designControl: async (_c: string, a: any) => { sent.push(a); return { ok: true }; } };
    return new DesignGenerateVoiceTool().execute(args, { cwd: dir, sharedState } as never).then((r) => ({ r, sent }));
  };
  it('"list" shows the voices of whoever is making it, and makes nothing', async () => {
    const mm = await run({ script: '', voice: 'list', language: 'German' }, { minimax: 'm' });
    expect(mm.r.output).toMatch(/MiniMax is making voiceovers[\s\S]*German_/);
    expect(mm.sent).toHaveLength(0);
    expect((await run({ script: '', voice: 'list' }, { qwen: 'q' })).r.output).toMatch(/Qwen is making[\s\S]*Bellona/);
  });
  it('a voice that maker does not have is refused with the ones it does', async () => {
    const { r, sent } = await run({ script: 'hi', voice: 'English_radiant_girl' }, { qwen: 'q' });
    expect(r.success).toBe(false);
    expect(r.output).toMatch(/nothing was made or charged[\s\S]*Bellona/);
    expect(sent).toHaveLength(0);
  });
  it('a right one goes to the canvas', async () => {
    const { r, sent } = await run({ script: 'hi', voice: 'Radiant Girl' }, { minimax: 'm' });
    expect(r.success).toBe(true);
    expect(sent[0].voice).toBe('English_radiant_girl');
  });
});
