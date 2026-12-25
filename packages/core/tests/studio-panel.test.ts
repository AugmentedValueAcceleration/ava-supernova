import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import {
  MINIMAX_VOICES, MINIMAX_VOICE_LANGUAGES, PICTURE_SIZES, STARTING_VOICE, TTS_VOICE_CATALOGUE, VOICE_SAMPLES,
  clipCost, clipLengths, clipResolutions, fitClipLength, mediaPanelLine, pictureCost, pictureSize, searchVoices,
  studioLanguages, studioVoice, studioVoices, voiceCost, voiceForLanguage, voiceSampleUrl,
} from '../src/creative/index.js';
import { DesignGenerateImageTool } from '../src/tools/design-studio-tools.js';

const packages = join(__dirname, '..', '..');

describe('what the studio panels offer for each maker', () => {
  it('only offers lengths the maker can do, and shows one that was asked for', () => {
    expect(clipLengths('qwen')).toEqual([5, 10, 15, 30]);
    expect(clipLengths('minimax')).toEqual([5, 10, 15]);
    expect(clipLengths('minimax', 8)).toEqual([5, 8, 10, 15]);
    expect(clipLengths('minimax', 30)).toEqual([5, 10, 15]);
    expect(fitClipLength('minimax', 30)).toBe(15);
    expect(fitClipLength('minimax', 2)).toBe(5);
    expect(fitClipLength('qwen', 30)).toBe(30);
  });

  it('labels the smaller size as what is really made', () => {
    expect(clipResolutions('qwen').map((r) => r.label)).toEqual(['720p', '1080p']);
    expect(clipResolutions('minimax').map((r) => r.label)).toEqual(['768p', '1080p']);
  });

  it('makes pictures at one set of sizes, in both apps and in the tool', () => {
    expect(PICTURE_SIZES).toEqual(['1280*1280', '1664*928', '928*1664']);
    expect(pictureSize('1664*928', '1280*1280')).toBe('1664*928');
    expect(pictureSize('1024*1024', '928*1664')).toBe('928*1664');
    const tool = new DesignGenerateImageTool().schema.parameters as unknown as { properties: { size: { enum: string[] } } };
    expect(tool.properties.size.enum).toEqual([...PICTURE_SIZES]);
  });

  it('starts each maker on a voice it has', () => {
    expect(studioVoice('qwen', STARTING_VOICE.qwen)).not.toBeNull();
    expect(studioVoice('minimax', STARTING_VOICE.minimax)?.name).toBe('Compelling Lady');
    expect(studioVoice('qwen', STARTING_VOICE.minimax)).toBeNull();
    expect(studioVoice('minimax', 'Cherry')).toBeNull();
  });

  it('lists MiniMax voices for one language and every Qwen voice for any', () => {
    expect(studioVoices('qwen', 'German')).toHaveLength(TTS_VOICE_CATALOGUE.length);
    for (const language of MINIMAX_VOICE_LANGUAGES) {
      const ids = studioVoices('minimax', language).map((v) => v.id);
      expect(ids.length).toBeGreaterThan(0);
      expect(MINIMAX_VOICES.filter((v) => ids.includes(v.id)).every((v) => v.language === language)).toBe(true);
    }
    expect(studioLanguages('minimax', 'Swedish')).toContain('Swedish');
    expect(studioLanguages('qwen')).toHaveLength(10);
  });

  it('keeps a like voice when the language changes', () => {
    const german = voiceForLanguage('minimax', 'English_Aussie_Bloke', 'German');
    const picked = MINIMAX_VOICES.find((v) => v.id === german)!;
    expect([picked.language, picked.gender]).toEqual(['German', 'male']);
    expect(voiceForLanguage('minimax', german, 'German')).toBe(german);
    expect(voiceForLanguage('qwen', 'Bellona', 'German')).toBe('Bellona');
  });

  it('finds a voice by any words in its name or description', () => {
    const found = searchVoices(studioVoices('minimax', 'English'), 'australian male');
    expect(found.map((v) => v.id)).toContain('English_Aussie_Bloke');
    expect(searchVoices(found, 'zebra')).toEqual([]);
  });

  it('works out the cost guide from the price pages', () => {
    expect(pictureCost('qwen')).toBe('$0.04-$0.08');
    expect(pictureCost('minimax')).toBe('$0.02');
    expect(clipCost('qwen', 30, '1080p')).toBe('$6.00');
    expect(clipCost('minimax', 5, '720p')).toBe('$0.20');
    expect([voiceCost('qwen'), voiceCost('minimax')]).toEqual(['$0.01', '$0.06']);
  });

  it('tells Ava who is making it and which voice they picked', () => {
    const line = mediaPanelLine('voice', 'minimax', { voice: 'English_Aussie_Bloke', language: 'English' });
    expect(line).toContain('made with: MiniMax');
    expect(line).toContain('[English_Aussie_Bloke]');
    expect(mediaPanelLine('video', 'minimax', { seconds: '5', aspect: '16:9', resolution: '720p' })).toContain('5 to 15');
  });

  // The recordings live in the website's own repo, which is not always checked out beside this one.
  it.skipIf(!existsSync(join(packages, 'web/public/voices')))('has a recording on the website for every voice, and no strays', () => {
    const wanted = [
      ...TTS_VOICE_CATALOGUE.map((v) => voiceSampleUrl('qwen', v.id)),
      ...MINIMAX_VOICES.map((v) => voiceSampleUrl('minimax', v.id)),
    ].map((u) => u.slice(VOICE_SAMPLES.length + 1)).sort();
    expect(new Set(wanted).size).toBe(wanted.length);
    const here = ['qwen', 'minimax'].flatMap((m) => readdirSync(join(packages, 'web/public/voices', m)).map((f) => `${m}/${f}`)).sort();
    expect(here).toEqual(wanted);
  });

  it('is what both apps read, with no list of their own', () => {
    for (const app of ['extension/dashboard-ui/src/pages', 'ide/src/components']) {
      const file = join(packages, app, 'DesignStudio.tsx');
      if (!existsSync(file)) continue;
      const page = readFileSync(file, 'utf8');
      for (const used of ['clipLengths(', 'studioLanguages(', '<VoicePicker', '<MadeWith', 'mediaPanelLine(']) expect(page, `${app} ${used}`).toContain(used);
      expect(page).not.toMatch(/const VOICES|\[5, 10, 15, 30\]/);
    }
  });
});
