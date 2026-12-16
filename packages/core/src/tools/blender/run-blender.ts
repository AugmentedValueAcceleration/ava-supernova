/** Start Blender with no window, keep what it says, and stop it on time or when asked. */

import { spawn } from 'node:child_process';

/** The END is kept: the run's result is the last thing Blender prints. */
const MAX_OUTPUT = 400_000;

export function runBlender(exe: string, args: string[], cwd: string, timeoutMs: number, signal?: AbortSignal):
  Promise<{ stdout: string; stderr: string; timedOut: boolean; aborted: boolean }> {
  return new Promise((resolve) => {
    const child = spawn(exe, args, { cwd, windowsHide: true });
    let stdout = '', stderr = '', timedOut = false, aborted = false;
    child.stdout.on('data', (d) => { stdout = (stdout + d).slice(-MAX_OUTPUT); });
    child.stderr.on('data', (d) => { stderr = (stderr + d).slice(-MAX_OUTPUT); });
    const timer = setTimeout(() => { timedOut = true; child.kill(); }, timeoutMs);
    const onAbort = () => { aborted = true; child.kill(); };
    signal?.addEventListener('abort', onAbort, { once: true });
    const done = () => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      resolve({ stdout, stderr, timedOut, aborted });
    };
    child.on('close', done);
    child.on('error', (err) => { stderr += String(err); done(); });
  });
}
