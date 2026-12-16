/**
 * Waiting on something that may never answer.
 *
 * A request is handed an abort signal and is trusted to stop when it fires. On
 * 16 Dec 2026 one did not: with a debugger attached, VS Code's own `fetch`
 * neither answered, failed, nor noticed the signal, so the timeout and the Stop
 * button both did nothing and Ava sat silent for good. These stop the WAIT
 * itself, whatever the thing being waited on does.
 */

/** `work`, or an AbortError the moment `signal` fires — even when `work` never notices. */
export function untilAborted<T>(work: Promise<T>, signal?: AbortSignal | null): Promise<T> {
  if (!signal) return work;
  return new Promise<T>((resolve, reject) => {
    const stop = () => reject(new DOMException('Aborted', 'AbortError'));
    // Both outcomes are always handled, so work left behind cannot surface
    // later as an unhandled rejection.
    work.then(
      (value) => { signal.removeEventListener('abort', stop); resolve(value); },
      (err) => { signal.removeEventListener('abort', stop); reject(err); },
    );
    if (signal.aborted) stop();
    else signal.addEventListener('abort', stop, { once: true });
  });
}

/** Sleep, cut short with an AbortError when `signal` fires. */
export function pause(ms: number, signal?: AbortSignal | null): Promise<void> {
  let timer: ReturnType<typeof setTimeout>;
  const slept = new Promise<void>((resolve) => { timer = setTimeout(resolve, ms); });
  return untilAborted(slept, signal).finally(() => clearTimeout(timer));
}

/** Whether `work` finishes, either way, within `ms`. */
export function settlesWithin(work: Promise<unknown>, ms: number): Promise<boolean> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(false), ms);
    const done = () => { clearTimeout(timer); resolve(true); };
    work.then(done, done);
  });
}
