// When a step fails in the Creative Studio, what the person is shown.
//
// His ask, 25 Dec 2026: a plain message, never the printed error. "If you're a
// non coder the older printout means nothing to you." Ava still gets the whole
// error, because she needs it to fix the problem, and it stays in the log.
//
// One function for both apps, so they cannot drift. Browser-safe.

export type StudioFailure = 'setup' | 'stopped' | 'brief' | 'paused' | 'stuck' | 'kept' | 'tried';

/** What kind of failure this was, read from what the tool told Ava. */
export function studioFailure(result: string | undefined): StudioFailure {
  const r = String(result ?? '').replace(/^\s*Error:\s*/, '');
  // Most telling first: a third failure in a row also says "Nothing was saved".
  if (/failed runs in a row|failures in a row/.test(r)) return 'stuck';
  if (/^(Not run: you've done|Not run:.*since they last said)/.test(r)) return 'paused';
  if (/^Stopped\b|denied by (?:the )?user|user denied/i.test(r)) return 'stopped';
  if (/isn't installed on this computer|is installed here as a(?:n)? (?:Flatpak|Snap)/.test(r)) return 'setup';
  if (/has no brief yet|(?:brief|agree).{0,80}still waiting|still waiting for (?:the person|them) to agree|brief is missing|brief for a \S+ is missing|clip brief (?:is missing|needs)|The brief starts with|Nothing is proposed|has to be THEIR words/.test(r)) return 'brief';
  // A live Blender step can leave something in the scene, so it is not "unchanged".
  if (/still in the scene|Your steps changed/.test(r)) return 'tried';
  if (/[Nn]othing (?:new )?was saved|exactly as it was before|Nothing was (?:made|built)|The script was not run/.test(r)) return 'kept';
  return 'tried';
}

/** The words, as an i18n key with its English. */
export const STUDIO_FAILURE_TEXT: Record<StudioFailure, { key: string; en: string }> = {
  setup: { key: 'studio.step.setup', en: 'A program this needs could not be found on your computer. Ava will tell you which one.' },
  stopped: { key: 'studio.step.stopped', en: 'Stopped.' },
  brief: { key: 'studio.step.brief', en: 'The brief comes first, so nothing was made yet.' },
  paused: { key: 'studio.step.paused', en: 'Ava has paused to show you where it stands.' },
  stuck: { key: 'studio.step.stuck', en: 'Ava has tried this a few times and is stuck. She will tell you what the problem is.' },
  kept: { key: 'studio.step.kept', en: "That try didn't work. Your work is unchanged, and Ava will look at why." },
  tried: { key: 'studio.step.tried', en: "That step didn't work. Ava will look at why." },
};

export const studioFailureText = (result: string | undefined) => STUDIO_FAILURE_TEXT[studioFailure(result)];

/**
 * For Ava, in the room's context every turn, while no brief is agreed. She lost
 * nearly four minutes writing a script that was then refused (25 Dec 2026), so
 * she is told before she writes it, not after.
 */
export const BRIEF_FIRST = 'NO SCRIPT YET: until they agree the brief, any build is refused, so writing one now is wasted.';
