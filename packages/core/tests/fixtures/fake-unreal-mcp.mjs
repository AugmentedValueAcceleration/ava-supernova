// A pretend Unreal Engine MCP server for the Unreal tests (plan 2026-11-18-unreal).
// Shaped like the real one read from his 5.9 editor on 18 Nov 2026: it reports
// itself as "unreal-mcp", offers four meta-tools, and every inner tool carries
// annotations.accessMode (read / write / execute). Local program (stdio).
//
//   --off             the project's toolset plugins are off: no actor / level / asset toolsets
//   --capture         the editor toolset also has CaptureEditorImage, labelled read (as 5.9 may)
//   --58              shaped like his 5.8 editor (20 Nov 2026): a BLANK name and version, three
//                     meta-tools (describe_toolset, one at a time), 5.8's toolset names, no labels
//   --version <v>     report this engine version (default 5.9.0-test)
//   --late <ms>       an editor still opening its project: list_toolsets is empty for the
//                     first <ms>, and no "tools changed" is sent when they arrive (5.9 full release)
//   --http <port>     serve over HTTP at http://127.0.0.1:<port>/mcp, as the real editor does (0 = any
//                     free port; prints "listening <url>" on stdout) — the panel tests (plan Phase 2)
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { ListToolsRequestSchema, CallToolRequestSchema } from '@modelcontextprotocol/sdk/types.js';

const off = process.argv.includes('--off');
const lateAt = process.argv.indexOf('--late');
const readyAt = Date.now() + (lateAt === -1 ? 0 : Number(process.argv[lateAt + 1]));
const v58 = process.argv.includes('--58');
const versionAt = process.argv.indexOf('--version');
const version = v58 ? '' : versionAt === -1 ? '5.9.0-test' : process.argv[versionAt + 1];

const TOOLSETS = v58 ? {
  'editor_toolset.toolsets.actor.ActorTools': { description: 'Actors.', tools: { get_actor_transform: null, set_actor_transform: null } },
  'editor_toolset.toolsets.scene.SceneTools': { description: 'The level.', tools: { get_current_level: null, add_to_scene_from_asset: null } },
  'EditorToolset.EditorAppToolset': { description: 'The editor.', tools: { StartPIE: null } },
} : {
  'EditorToolset.ActorToolset': {
    description: 'Actors in the open level.',
    tools: { ListActors: 'read', SpawnActor: 'write', DeleteActor: 'write' },
  },
  'EditorToolset.LevelToolset': { description: 'Levels.', tools: { GetCurrentLevel: 'read' } },
  'EditorToolset.EditorAppToolset': { description: 'The editor.', tools: { StartPIE: 'execute', StopPIE: 'write' } },
  'Test.SlowToolset': { description: 'Takes a while.', tools: { Wait: 'read' } },
};
if (process.argv.includes('--capture')) TOOLSETS['EditorToolset.EditorAppToolset'].tools.CaptureEditorImage = 'read';
if (off) {
  delete TOOLSETS['EditorToolset.ActorToolset'];
  delete TOOLSETS['EditorToolset.LevelToolset'];
}

let running = 0;
let most = 0;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const text = (t) => ({ content: [{ type: 'text', text: t }] });

function makeServer() {
const server = new Server({ name: v58 ? '' : 'unreal-mcp', version }, { capabilities: { tools: { listChanged: true } } });

server.setRequestHandler(ListToolsRequestSchema, async () => (v58 ? {
  tools: [
    { name: 'list_toolsets', description: 'List all available toolsets with names and descriptions.', inputSchema: { type: 'object', properties: {} } },
    { name: 'describe_toolset', description: 'Get detailed information about a toolset.', inputSchema: { type: 'object', properties: { toolset_name: { type: 'string' } }, required: ['toolset_name'] } },
    { name: 'call_tool', description: 'Call a tool by name.', inputSchema: { type: 'object', properties: { toolset_name: { type: 'string' }, tool_name: { type: 'string' }, arguments: { type: 'object' } }, required: ['tool_name'] } },
  ],
} : {
  tools: [
    { name: 'call_tool', description: 'Call a tool by name.', inputSchema: { type: 'object', properties: { toolset_name: { type: 'string' }, tool_name: { type: 'string' }, arguments: { type: 'object' } }, required: ['tool_name'] } },
    { name: 'describe_tools', description: 'Schemas.', inputSchema: { type: 'object', properties: { tool_names: { type: 'array', items: { type: 'string' } } }, required: ['tool_names'] }, annotations: { readOnlyHint: true } },
    { name: 'describe_toolsets', description: 'Toolsets.', inputSchema: { type: 'object', properties: { toolset_names: { type: 'array', items: { type: 'string' } } }, required: ['toolset_names'] }, annotations: { readOnlyHint: true } },
    { name: 'list_toolsets', description: 'List toolsets.', inputSchema: { type: 'object', properties: {} }, annotations: { readOnlyHint: true } },
  ],
}));

server.setRequestHandler(CallToolRequestSchema, async (req) => {
  const { name, arguments: args = {} } = req.params;
  if (name === 'list_toolsets') {
    if (Date.now() < readyAt) return text('');
    // Like the real one: "- Name: description", and descriptions may run over lines that also start with "- ".
    return text(Object.entries(TOOLSETS).map(([n, s]) => `- ${n}: ${s.description}\n- Graph\n  more words`).join('\n'));
  }
  if (name === 'describe_toolset') {
    // 5.8: one toolset, as {name, version, description, tools} — no accessMode labels.
    const n = args.toolset_name;
    const s = TOOLSETS[n];
    if (!s) return text(`Toolset '${n}' not found. Available toolsets: ${Object.keys(TOOLSETS).join(', ')}`);
    return text(JSON.stringify({ name: n, version: '1.0', description: s.description, tools: Object.keys(s.tools).map((t) => ({ name: `${n}.${t}`, description: t, inputSchema: { type: 'object' } })) }));
  }
  if (name === 'describe_toolsets') {
    const toolsets = {};
    const errors = {};
    for (const n of args.toolset_names ?? []) {
      const s = TOOLSETS[n];
      if (!s) { errors[n] = `Toolset '${n}' not found.`; continue; }
      toolsets[n] = { name: n, tools: Object.entries(s.tools).map(([t, mode]) => ({ name: `${n}.${t}`, description: t, annotations: { accessMode: mode } })) };
    }
    return text(JSON.stringify({ toolsets, errors }));
  }
  if (name === 'call_tool') {
    const full = args.toolset_name ? `${args.toolset_name}.${args.tool_name}` : args.tool_name;
    running++; most = Math.max(most, running);
    try {
      if (full === 'Test.SlowToolset.Wait') { await sleep(150); return text(`waited; most at once: ${most}`); }
      return text(`ran ${full}`);
    } finally { running--; }
  }
  throw new Error(`unknown tool ${name}`);
});
return server;
}

const httpAt = process.argv.indexOf('--http');
if (httpAt === -1) {
  await makeServer().connect(new StdioServerTransport());
} else {
  // Stateless, one server per request: enough for the editor's own shape (http, no sign-in).
  const { createServer } = await import('node:http');
  const { StreamableHTTPServerTransport } = await import('@modelcontextprotocol/sdk/server/streamableHttp.js');
  const http = createServer(async (req, res) => {
    if (!req.url?.startsWith('/mcp')) { res.writeHead(404).end(); return; }
    let body = '';
    for await (const c of req) body += c;
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    const server = makeServer();
    res.on('close', () => { transport.close(); server.close(); });
    await server.connect(transport);
    await transport.handleRequest(req, res, body ? JSON.parse(body) : undefined);
  });
  http.listen(Number(process.argv[httpAt + 1]) || 0, '127.0.0.1', () => {
    process.stdout.write(`listening http://127.0.0.1:${http.address().port}/mcp
`);
  });
}
