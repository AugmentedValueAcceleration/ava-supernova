// One-time repair of saved chats (1 Dec 2026, plan 2026-12-01-compression,
// step 7). A chat saved with a 5 MB Unreal capture inside a tool result could
// never be compressed again.
import { describe, it, expect } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { PNG } from 'pngjs';
import { repairSavedChats, repairRecord, REPAIR_MARKER, REPAIR_BACKUP_DIR } from '../src/history/repair.js';
import { HistoryStorage } from '../src/history/storage.js';
import type { ConversationRecord } from '../src/history/storage.js';

const CAPTURE = (() => {
  const p = new PNG({ width: 300, height: 200 });
  for (let i = 0; i < p.data.length; i++) p.data[i] = (i * 37) & 255;
  return PNG.sync.write(p).toString('base64');
})();
const glob = Array.from({ length: 30_000 }, (_, i) => `Content/File_${i}.uasset`).join('\n');
const call = (id: string, name: string) => ({ role: 'assistant', content: '', tool_calls: [{ id, type: 'function', function: { name, arguments: '{}' } }] });

function chat(id: string): ConversationRecord {
  return {
    id, createdAt: '', updatedAt: '', title: 'unreal night',
    messages: [
      { role: 'system', content: 'S' },
      { role: 'user', content: 'show me the scene' },
      call('cap', 'mcp_unreal_call_tool') as never,
      { role: 'tool', tool_call_id: 'cap', content: `{"returnValue":{"image":{"mimeType":"image/png","data":"${CAPTURE}"}}}` } as never,
      call('g', 'glob') as never,
      { role: 'tool', tool_call_id: 'g', content: glob } as never,
      call('r', 'file_read') as never,
      { role: 'tool', tool_call_id: 'r', content: `<img src="data:image/png;base64,${CAPTURE}">` } as never,
      { role: 'assistant', content: 'Here it is.' },
    ],
    compaction: { keptFrom: 8, middle: [{ role: 'user', content: 'summary' }], systemNote: '' },
  };
}

function setup() {
  const root = mkdtempSync(join(tmpdir(), 'repair-'));
  const history = join(root, 'history');
  const out = join(root, 'tool-outputs');
  mkdirSync(history);
  writeFileSync(join(history, 'c1.json'), JSON.stringify(chat('c1'), null, 2));
  writeFileSync(join(history, 'small.json'), JSON.stringify({ ...chat('small'), messages: [{ role: 'system', content: 'S' }, { role: 'user', content: 'hi' }] }, null, 2));
  return { root, history, out };
}

describe('repairRecord', () => {
  it('saves the picture out, cuts the glob, leaves the file read and the rest alone', async () => {
    const out = mkdtempSync(join(tmpdir(), 'repair-out-'));
    const r = await repairRecord(chat('c1'), out);
    expect(r).not.toBeNull();
    expect(r!.results).toBe(2);
    expect(r!.pictures).toBe(1);
    const [, , , capture, , globOut, , read, last] = r!.record.messages as Array<{ content: string }>;
    const pic = capture.content.match(/saved at "([^"]+)"/)![1];
    expect(readFileSync(pic).toString('base64')).toBe(CAPTURE);
    expect(capture.content.length).toBeLessThan(400);
    expect(globOut.content.length).toBeLessThan(61_000);
    expect(globOut.content).toMatch(/FULL output \(30,000 lines\) is saved/);
    expect(read.content).toContain(CAPTURE);
    expect(last.content).toBe('Here it is.');
    expect(r!.record.compaction).toEqual(chat('c1').compaction);
  });

  it('a chat with nothing to repair is left alone, and a repaired one is never cut twice', async () => {
    const out = mkdtempSync(join(tmpdir(), 'repair-out-'));
    expect(await repairRecord({ ...chat('x'), messages: [{ role: 'user', content: 'hi' }] }, out)).toBeNull();
    const once = await repairRecord(chat('c1'), out);
    expect(await repairRecord(once!.record, out)).toBeNull();
  });
});

describe('repairSavedChats', () => {
  it('repairs once, backs up the original first, and writes a marker', async () => {
    const { root, history, out } = setup();
    const before = readFileSync(join(history, 'c1.json'), 'utf8');
    const stats = await repairSavedChats(history, out);
    expect(stats).toMatchObject({ chats: 2, repaired: 1, results: 2, pictures: 1 });
    expect(readFileSync(join(root, REPAIR_BACKUP_DIR, 'c1.json'), 'utf8')).toBe(before);
    expect(existsSync(join(root, REPAIR_BACKUP_DIR, 'small.json'))).toBe(false);
    expect(readFileSync(join(history, 'c1.json'), 'utf8').length).toBeLessThan(before.length / 2);
    expect(existsSync(join(history, REPAIR_MARKER))).toBe(true);
    expect(await repairSavedChats(history, out)).toBeNull();
  });

  it('a broken chat file is skipped and the rest still repaired', async () => {
    const { history, out } = setup();
    writeFileSync(join(history, 'broken.json'), '{ not json');
    const stats = await repairSavedChats(history, out);
    expect(stats?.repaired).toBe(1);
    expect(readFileSync(join(history, 'broken.json'), 'utf8')).toBe('{ not json');
  });

  it('the apps wait for it: a chat opened during the repair is the repaired one', async () => {
    const { history } = setup();
    const storage = new HistoryStorage(history);
    await storage.init();
    const rec = await storage.load('c1');
    expect(JSON.stringify(rec).length).toBeLessThan(200_000);
    expect(readdirSync(history)).toContain(REPAIR_MARKER);
  });
});
