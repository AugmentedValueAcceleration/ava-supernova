/**
 * A real Blender behind the MCP connection's shape, for testing what our code
 * does INSIDE an open Blender. Windowless, so no 3D view: pictures of it fail,
 * as they would with no viewport open. Timers run straight after each answer.
 */
import { spawn } from 'node:child_process';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createInterface } from 'node:readline';

const LOOP = String.raw`import bpy, sys, json, io, traceback, contextlib
due = []
# With no window, Blender never clears its own "unsaved" mark, so it is kept here.
dirty = [False]
for h in (bpy.app.handlers.save_post, bpy.app.handlers.load_post):
    h.append(bpy.app.handlers.persistent(lambda *a: dirty.__setitem__(0, False)))
bpy.app.timers.register = lambda f, first_interval=0, persistent=False: due.append(f)
print("@@READY", flush=True)
for line in sys.stdin:
    ns = {"__name__": "__main__", "_dirty": dirty}; said = io.StringIO()
    code = json.loads(line)["code"]
    dirty[0] = dirty[0] or "_ava_mark(" in code
    try:
        with contextlib.redirect_stdout(said):
            exec(code.replace("bpy.data.is_dirty", "_dirty[0]"), ns)
        body = {"status": "ok", "result": ns.get("result", {}), "stdout": said.getvalue()}
    except Exception:
        body = {"status": "error", "message": traceback.format_exc(), "stdout": said.getvalue()}
    while due:
        due.pop(0)()
    sys.stdout.write("\n@@ANSWER" + json.dumps(body, default=str) + "\n"); sys.stdout.flush()
`;

export async function realBlenderConnection(exe: string, dir: string) {
  const py = join(dir, 'real-blender.py');
  await writeFile(py, LOOP);
  const child = spawn(exe, ['-b', '--factory-startup', '--python', py], { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] });
  let answer: ((s: string) => void) | null = null;
  let ready: () => void;
  const started = new Promise<void>((r) => { ready = r; });
  createInterface({ input: child.stdout! }).on('line', (l) => {
    if (l.startsWith('@@READY')) ready();
    if (l.startsWith('@@ANSWER')) answer?.(l.slice('@@ANSWER'.length));
  });
  await started;
  let last: Promise<unknown> = Promise.resolve();
  const raw = (code: string): Promise<string> => {
    const next = last.then(() => new Promise<string>((r) => { answer = r; child.stdin!.write(JSON.stringify({ code }) + '\n'); }));
    last = next;
    return next;
  };
  let open = true;
  return {
    get isOpen() { return open; },
    raw,
    tools: () => [],
    onClose: () => {},
    call: async (tool: string, args: { code?: string }) => (tool === 'execute_blender_code'
      ? { text: await raw(args.code ?? ''), isError: false, images: [] }
      : { text: 'not here', isError: true, images: [] }),
    close: async () => { open = false; child.kill(); },
  };
}
