/**
 * File Lock — Cross-process write locking for persistence layers.
 *
 * Uses .lock files to prevent concurrent writes to the same file. Lock files
 * are removed on release, or by another writer when the holding process is no
 * longer running or the lock is older than STALE_LOCK_MS.
 *
 * This prevents the CLI, the extension and the IDE from corrupting shared
 * files (memory.json, tasks.json, journal entries, history) when writing
 * simultaneously.
 *
 * Three rules keep two writers out of the same critical section (a lost
 * update was caught 9 Dec 2026: ten tasks written at once, nine on disk):
 *  - A lock that can't be read is NOT stale. Most often it was released a
 *    moment ago and the next writer may already hold a new one; deleting it
 *    would let two writers in. We retry instead.
 *  - On Windows, creating a file while the old one is still being deleted
 *    fails with EPERM/EACCES/EBUSY, not EEXIST. That means "busy", so we
 *    retry rather than going ahead without the lock.
 *  - Each lock carries a token; release and stale removal only delete a lock
 *    whose content still matches what was read, so nobody removes a lock
 *    that another writer has just taken.
 */

import { writeFile, readFile, unlink, stat } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';

const LOCK_TIMEOUT_MS = 10000; // Max time to wait for a lock
const LOCK_RETRY_MS = 50;      // Time between lock attempts
const STALE_LOCK_MS = 30000;   // Lock older than this is considered stale
/** How long a Windows "busy" error is retried before it is treated as a real permission problem. */
const BUSY_RETRY_MS = 2000;

/** Errors Windows gives for a lock file that is still being deleted. */
const BUSY_CODES = new Set(['EPERM', 'EACCES', 'EBUSY']);

/**
 * Acquire an exclusive lock on a file path.
 * Returns a release function that must be called when done.
 */
export async function acquireLock(filePath: string): Promise<() => Promise<void>> {
  const lockPath = filePath + '.lock';
  // "pid:token" — the pid lets other processes spot a dead holder; the token
  // tells this lock apart from a later one taken by the same process.
  const content = `${process.pid}:${randomBytes(8).toString('hex')}`;
  const startTime = Date.now();
  let busySince: number | null = null;
  const release = async () => {
    await unlinkIfUnchanged(lockPath, content);
  };

  while (true) {
    try {
      await writeFile(lockPath, content, { flag: 'wx' });
      return release;
    } catch (err: any) {
      const code = err?.code;
      const waited = Date.now() - startTime;
      // Counted from the first "busy" in a row, not from the start: a writer that
      // had queued for 2 s behind others went ahead without the lock on its first
      // one, and an update was lost (16 Dec 2026).
      busySince = BUSY_CODES.has(code) ? busySince ?? Date.now() : null;
      const busy = code === 'EEXIST'
        || (process.platform === 'win32' && busySince !== null && Date.now() - busySince < BUSY_RETRY_MS);
      if (!busy) {
        // A real error (permissions, disk) — proceed without the lock.
        return async () => {};
      }
      if (code === 'EEXIST') {
        const held = await readLock(lockPath);
        if (held && isStale(held)) {
          await unlinkIfUnchanged(lockPath, held.content);
          continue;
        }
      }
      if (waited > LOCK_TIMEOUT_MS) {
        // A live holder kept it the whole time — proceed without the lock and warn.
        console.warn(`[file-lock] Could not acquire lock for ${filePath} after ${LOCK_TIMEOUT_MS}ms`);
        return async () => {};
      }
      await sleep(LOCK_RETRY_MS);
    }
  }
}

/**
 * Execute a function while holding a file lock.
 * Ensures the lock is always released, even if the function throws.
 */
export async function withLock<T>(filePath: string, fn: () => Promise<T>): Promise<T> {
  const release = await acquireLock(filePath);
  try {
    return await fn();
  } finally {
    await release();
  }
}

interface HeldLock { content: string; mtimeMs: number }

/** The lock as it is now, or null when it can't be read (gone, or mid-write). */
async function readLock(lockPath: string): Promise<HeldLock | null> {
  try {
    const [st, content] = await Promise.all([stat(lockPath), readFile(lockPath, 'utf-8')]);
    return { content, mtimeMs: st.mtimeMs };
  } catch {
    return null;
  }
}

/** Older than STALE_LOCK_MS, or held by another process that is no longer running. */
function isStale(lock: HeldLock): boolean {
  if (Date.now() - lock.mtimeMs > STALE_LOCK_MS) return true;
  const holdingPid = parseInt(lock.content.trim(), 10);
  if (isNaN(holdingPid) || holdingPid === process.pid) return false;
  try {
    process.kill(holdingPid, 0); // Signal 0 = check the process exists
    return false;
  } catch (err: any) {
    // EPERM: it exists but belongs to another user — still alive.
    return err?.code !== 'EPERM';
  }
}

/** Delete the lock only if it still holds `content`. */
async function unlinkIfUnchanged(lockPath: string, content: string): Promise<void> {
  try {
    if ((await readFile(lockPath, 'utf-8')) !== content) return;
    await unlink(lockPath);
  } catch {
    /* already gone, or another writer's — leave it */
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}
