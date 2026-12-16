/** A writer that has queued a while meets Windows' "busy" answer: it must keep waiting, not go ahead without the lock. */
import { expect, it, vi } from 'vitest';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const fake = vi.hoisted(() => ({ busyOnceAfter: Infinity, met: false }));
vi.mock('node:fs/promises', async (original) => {
  const real = await original<typeof import('node:fs/promises')>();
  return {
    ...real,
    writeFile: async (...a: Parameters<typeof real.writeFile>) => {
      if (String(a[0]).endsWith('.lock') && Date.now() > fake.busyOnceAfter && !fake.met) {
        fake.met = true;
        throw Object.assign(new Error('being deleted'), { code: 'EPERM' });
      }
      return real.writeFile(...a);
    },
  };
});

it.skipIf(process.platform !== 'win32')('counts "busy" from when it began, not from when the writer joined the queue', async () => {
  const { acquireLock } = await import('../src/core/file-lock.js');
  const dir = await mkdtemp(join(tmpdir(), 'ava-lock-'));
  const file = join(dir, 'x.json');
  const first = await acquireLock(file);
  let held = true;
  fake.busyOnceAfter = Date.now() + 2300;
  setTimeout(() => { held = false; void first(); }, 3000);
  const second = await acquireLock(file);
  expect(fake.met).toBe(true);
  expect(held).toBe(false);
  await second();
  await rm(dir, { recursive: true, force: true });
}, 20_000);
