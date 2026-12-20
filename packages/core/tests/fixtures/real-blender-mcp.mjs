// The MCP server's place taken by a real Blender with no window (AVA_TEST_BLENDER):
// every execute_blender_code runs there, one call after another in the same
// session, in a namespace of its own, as Blender Lab's add-on runs it. It found
// nothing to say "name '_AvmStage' is not defined" to until 20 Dec 2026: the
// other stand-in never runs the code.
import { spawn } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { ListToolsRequestSchema, CallToolRequestSchema } from '@modelcontextprotocol/sdk/types.js';

const LOOP = String.raw`
import bpy, sys, json, io, traceback, contextlib
later = []
bpy.app.timers.register = lambda f, first_interval=0, persistent=False: later.append(f)   # no window, no event loop: run between calls
for line in sys.stdin:
    said = io.StringIO()
    ns = {'result': {}}
    with contextlib.redirect_stdout(said):
        try:
            exec(json.loads(line), ns)
            got = {'status': 'ok', 'result': json.loads(json.dumps(ns['result'], default=repr))}
        except Exception:
            got = {'status': 'error', 'message': traceback.format_exc()}
    if said.getvalue():
        got['stdout'] = said.getvalue()
    sys.stdout.write('\n@@ANSWER@@' + json.dumps(got) + '\n'); sys.stdout.flush()
    while later:
        try:
            later.pop(0)()
        except Exception:
            traceback.print_exc()
`;
const home = mkdtempSync(join(tmpdir(), 'ava-real-mcp-'));
writeFileSync(join(home, 'loop.py'), LOOP);
const blender = spawn(process.env.AVA_TEST_BLENDER, ['-b', '--factory-startup', '--python', join(home, 'loop.py')], { stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true });
const waiting = [];
createInterface({ input: blender.stdout }).on('line', (l) => { if (l.startsWith('@@ANSWER@@')) waiting.shift()?.(l.slice(10)); });
blender.on('exit', () => { for (const w of waiting.splice(0)) w(JSON.stringify({ status: 'error', message: 'Blender closed.' })); });
const stop = () => { blender.kill(); rmSync(home, { recursive: true, force: true }); };
process.on('exit', stop);
process.stdin.on('close', () => process.exit(0));

const server = new Server({ name: 'blender-mcp', version: '1.0.3' }, { capabilities: { tools: {} } });
server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: [
  { name: 'execute_blender_code', description: 'run', inputSchema: { type: 'object', properties: { code: { type: 'string' } } } },
] }));
server.setRequestHandler(CallToolRequestSchema, async (req) => {
  if (req.params.name !== 'execute_blender_code') return { isError: true, content: [{ type: 'text', text: 'not here' }] };
  const text = await new Promise((ok) => { waiting.push(ok); blender.stdin.write(JSON.stringify(String(req.params.arguments?.code ?? '')) + '\n'); });
  return { content: [{ type: 'text', text }] };
});
await server.connect(new StdioServerTransport());
