import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { acquireLock, withLock } from '../src/core/file-lock.js';

let dir: string;
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'ava-lock-')); });
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe('file lock', () => {
  it('lets only one writer in at a time, so no update is lost', async () => {
    const file = join(dir, 'count.json');
    writeFileSync(file, '0');
    for (let round = 0; round < 5; round++) {
      await Promise.all(Array.from({ length: 30 }, () => withLock(file, async () => {
        const n = Number(await readFile(file, 'utf-8'));
        await new Promise(r => setTimeout(r, Math.random() * 3));
        await writeFile(file, String(n + 1));
      })));
    }
    expect(readFileSync(file, 'utf-8')).toBe('150');
  }, 60000);

  it('release leaves alone a lock another writer has taken since', async () => {
    const file = join(dir, 'x.json');
    const release = await acquireLock(file);
    writeFileSync(file + '.lock', `${process.pid}:someone-else`);
    await release();
    expect(existsSync(file + '.lock')).toBe(true);
  });

  it('takes over a lock left by a process that is no longer running', async () => {
    const file = join(dir, 'x.json');
    writeFileSync(file + '.lock', '2147483646:gone');
    const start = Date.now();
    const release = await acquireLock(file);
    expect(Date.now() - start).toBeLessThan(2000);
    expect(readFileSync(file + '.lock', 'utf-8')).toMatch(new RegExp(`^${process.pid}:`));
    await release();
    expect(existsSync(file + '.lock')).toBe(false);
  });
});
