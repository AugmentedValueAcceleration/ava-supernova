import { readFileSync, watch } from 'node:fs';
import { basename, dirname } from 'node:path';

const contentOf = (file: string): string | null => {
  try { return readFileSync(file, 'utf-8'); } catch { return null; }
};

/**
 * Call `onChange` when what one file SAYS changes, settling `settleMs` after
 * the last event. Returns a function that stops watching.
 *
 * The folder is watched, not the file: our files are replaced on every save
 * (write then rename). But a folder's events are only a hint. When many files
 * are written there at once, Windows sends one event with no name ("something
 * changed"), and a save can write the same words again. Both used to count as
 * a change, so sending a message could restart the chat session while Ava was
 * working (17 Dec 2026). So the file is read, and compared, before anyone is told.
 */
export function watchFileContent(file: string, onChange: () => void, settleMs = 300): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let last = contentOf(file);
  try {
    const w = watch(dirname(file), (_event, name) => {
      if (name && basename(String(name)) !== basename(file)) return;
      clearTimeout(timer);
      timer = setTimeout(() => {
        const now = contentOf(file);
        if (now === last) return;
        last = now;
        onChange();
      }, settleMs);
    });
    w.on('error', () => { /* the folder went away: changes show on the next start */ });
    w.unref?.();
    return () => { clearTimeout(timer); w.close(); };
  } catch {
    return () => {};
  }
}
