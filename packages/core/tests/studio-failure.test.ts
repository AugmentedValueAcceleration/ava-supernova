/** His ask, 25 Dec 2026: a failed step in the Creative Studio is a plain message, never the printed error. */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { studioFailure, studioFailureText, STUDIO_FAILURE_TEXT, BRIEF_FIRST } from '../src/creative/studio-failure.js';
import { gimpMissingMessage } from '../src/tools/gimp/find-gimp.js';
import { blenderMissingMessage } from '../src/tools/blender/find-blender.js';
import { recordDesignRun, designRunRefusal } from '../src/tools/design-checkin.js';
import { enStrings as en } from '../src/i18n/locales/en.js';

const TRACE = 'Your script stopped with an error in GIMP 3.2.8. Nothing was saved — "Logo" is exactly as it was before this run.\n\nTraceback (most recent call last):\n  File "script.py", line 9\nValueError: nope';
const ctx = () => ({ cwd: '.', sharedState: { designTurnId: 't' } }) as never as Parameters<typeof recordDesignRun>[0];

describe('what a failed studio step shows', () => {
  it('a failed run', () => expect(studioFailure(TRACE)).toBe('kept'));
  it('the third in a row says she is stuck, from the real rule', () => {
    const c = ctx();
    recordDesignRun(c, false); recordDesignRun(c, false);
    expect(studioFailure(`${TRACE}\n\n${recordDesignRun(c, false)}`)).toBe('stuck');
    expect(studioFailure(designRunRefusal(c)!)).toBe('stuck');
  });
  it('stopping to show them is not a failure', () => {
    const c = ctx();
    for (let i = 0; i < 3; i++) recordDesignRun(c, true);
    expect(studioFailure(designRunRefusal(c)!)).toBe('paused');
  });
  it.each([
    ['Nothing was made: "Logo" has no brief yet. Research it, then propose the brief.', 'brief'],
    ['Nothing was built: the brief for "Crate" is still waiting for the person to agree it on the card.', 'brief'],
    ['Nothing is proposed: "Exact sizes" cannot be measured as written', 'brief'],
    ['Stopped before GIMP finished. Nothing new was saved.', 'stopped'],
    ['Tool "design_install_font" was denied by the user.', 'stopped'],
    ['The step stopped with an error in their Blender — anything it did before the error is still in the scene. Nothing was saved.', 'tried'],
    ["Saving stopped part-way through putting this run's files in place, so some files in \"Logo\" changed and some did not.", 'tried'],
    ['Some files could not be put back (another program is using them): a.blend.', 'tried'],
    [undefined, 'tried'],
  ])('%s', (said, want) => expect(studioFailure(said)).toBe(want));
  it('a missing program is named by Ava, from the real messages', () => {
    for (const m of [gimpMissingMessage(null), gimpMissingMessage('flatpak'), gimpMissingMessage('snap'), blenderMissingMessage(false), blenderMissingMessage(true)]) expect(studioFailure(m), m).toBe('setup');
  });
  it('the message never carries the error, and every one is in the language files', () => {
    expect(studioFailureText(TRACE).en).not.toMatch(/Traceback|script|Error|GIMP/);
    for (const { key, en: words } of Object.values(STUDIO_FAILURE_TEXT)) expect((en as Record<string, string>)[key]).toBe(words);
  });
});

describe('both apps use it', () => {
  const read = (p: string) => readFileSync(new URL(`../../${p}`, import.meta.url), 'utf-8');
  it('the step card, the dock and the rail', () => {
    expect(read('extension/dashboard-ui/src/chat/components/ToolCallBlock.tsx')).toContain('inStudio && isFailed');
    expect(read('ide/src/components/DesignStudio.tsx')).toContain('STUDIO_FAILURE_TEXT');
    for (const f of ['extension/dashboard-ui/src/components/NavSidebar.tsx', 'ide/src/components/Sidebar.tsx']) expect(read(f)).toContain('studioFailureText(job.error)');
  });
  it('and both tell her the brief comes before the script', () => {
    expect(BRIEF_FIRST).toContain('refused');
    for (const f of ['extension/dashboard-ui/src/pages/DesignStudio.tsx', 'ide/src/components/ModelRoom.tsx']) expect(read(f).match(/\$\{BRIEF_FIRST\}/g)?.length).toBe(3);
  });
});
