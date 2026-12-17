import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

let listener: ((event: string, name: string | null) => void) | undefined;
vi.mock('node:fs', async (original) => {
  const fs = await original<typeof import('node:fs')>();
  return { ...fs, watch: (dir: string, cb: (event: string, name: string | null) => void) => { listener = cb; return fs.watch(dir, cb); } };
});
const { watchFileContent } = await import('../src/core/watch-file.js');

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe('watching one file in ~/.ava', () => {
  let dir: string; let file: string; let stop: () => void; let calls: number;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'ava-watch-'));
    file = join(dir, 'fleets.json');
    writeFileSync(file, '{"a":1}');
    calls = 0;
    stop = watchFileContent(file, () => { calls++; }, 40);
  });
  afterEach(() => { stop(); rmSync(dir, { recursive: true, force: true }); });

  it('says nothing for an event with no name, or the same words saved again', async () => {
    listener!('change', null);
    await wait(120);
    writeFileSync(`${file}.tmp`, '{"a":1}'); renameSync(`${file}.tmp`, file);
    await wait(150);
    writeFileSync(join(dir, 'other.json'), 'x');
    await wait(120);
    expect(calls).toBe(0);
  });

  it('tells once when it really changed, even by an event with no name', async () => {
    writeFileSync(`${file}.tmp`, '{"a":2}'); renameSync(`${file}.tmp`, file);
    listener!('change', null);
    await wait(200);
    expect(calls).toBe(1);
  });

  it('tells when the file is made or removed', async () => {
    rmSync(file); await wait(200);
    writeFileSync(file, '{"a":3}'); await wait(200);
    expect(calls).toBe(2);
  });
});
