// open_design_studio told her a button was shown, and no app drew one: the cards
// for the other rooms existed, this one's never did (found 20 Dec 2026). So every
// room hand-off a chat can offer must have something that draws it, in each app.

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { toolPassesModeGate, MODE_ALLOWED_TOOLS } from '../src/agent/agent.js';
import { getTeachModePrefix } from '../src/agent/system-prompt.js';
import { OpenDesignStudioTool, STUDIO_ROOMS } from '../src/tools/open-design-studio.js';

const read = (p: string) => readFileSync(fileURLToPath(new URL(`../../${p}`, import.meta.url)), 'utf8');
const ROOMS = ['open_health_room', 'open_learning_room', 'open_brainstorm_room', 'open_design_studio'];

describe('room hand-offs have a button', () => {
  it('in the extension dashboard', () => {
    const src = read('extension/dashboard-ui/src/chat/components/MessageBubble.tsx');
    for (const tool of ROOMS) expect(src, tool).toContain(`tc.name === '${tool}'`);
  });

  it('the Creative Studio one is drawn in the sidebar too', () => {
    expect(read('extension/webview-ui/src/components/MessageBubble.tsx')).toContain("tc.name === 'open_design_studio'");
  });

  // The IDE is its own repository beside this one; absent in a core-only checkout.
  it('in the IDE, main chat and Learning room', () => {
    let chat: string;
    try { chat = read('ide/src/components/DashboardPages.tsx'); } catch { return; }
    for (const tool of ROOMS) expect(chat, tool).toContain(`tc.name === '${tool}'`);
    expect(read('ide/src/components/LearningRoomChat.tsx')).toContain("tc.name === 'open_design_studio'");
  });

  it('every room she can name opens a view in both apps', () => {
    const files = ['extension/dashboard-ui/src/lib/studio-handoff.ts', 'ide/src/lib/studio-handoff.ts'];
    for (const f of files) {
      let src: string;
      try { src = read(f); } catch { continue; }
      for (const room of STUDIO_ROOMS) expect(src, `${f}: ${room}`).toMatch(new RegExp(`\\b${room}: '`));
    }
    expect((new OpenDesignStudioTool().schema.parameters as any).properties.room.enum).toEqual([...STUDIO_ROOMS]);
  });
});

describe('the Learning room can offer it', () => {
  it('teach mode has the tool and is told when to use it', () => {
    expect(toolPassesModeGate('open_design_studio', MODE_ALLOWED_TOOLS.teach, 'teach')).toBe(true);
    const p = getTeachModePrefix('teach me');
    expect(p).toContain('open_design_studio');
    expect(p).toContain('make it by hand first');
  });
});
