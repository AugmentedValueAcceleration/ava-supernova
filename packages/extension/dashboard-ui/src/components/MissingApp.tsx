import { useEffect, useState } from 'react';
import { missingAppSteps, ROOM_APPS, type RoomApp } from '@ava/core/creative';
import { post } from '../App';
import { tt } from '../i18n';

/** GIMP or Blender isn't on this computer: said as the room opens, with the way to get it. Nothing when it is. */
export function MissingApp({ tool, busy }: { tool: RoomApp; busy: boolean }) {
  const app = ROOM_APPS[tool];
  const [missing, setMissing] = useState(false);
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const check = () => { setChecking(true); post({ type: tool === 'gimp' ? 'get_gimp_status' : 'get_blender_status' }); };
  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      if (e.data?.type !== `${tool}_status`) return;
      setChecking(false); setMissing(!e.data.path); setError(e.data.error ?? null);
    };
    window.addEventListener('message', onMessage);
    setMissing(false); check();
    return () => window.removeEventListener('message', onMessage);
  }, [tool]); // eslint-disable-line react-hooks/exhaustive-deps
  // Back from the installer: look again without being asked.
  useEffect(() => {
    if (!missing) return;
    window.addEventListener('focus', check);
    return () => window.removeEventListener('focus', check);
  }, [missing, tool]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!missing) return null;
  const say = (s: string) => s.replace(/\{app\}/g, app.name);
  const plain = 'rounded-lg border border-[var(--border)] px-3 py-1.5 text-xs font-medium text-[var(--text-secondary)] transition hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] disabled:opacity-50';
  return (
    <div role="status" className="mb-3 shrink-0 rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-3">
      <p className="text-[13px] font-medium text-[var(--text-primary)]">{say(tt('dash.studio.missing.title', '{app} isn’t on this computer yet'))}</p>
      <p className="mt-0.5 text-[12px] text-[var(--text-secondary)]">{say(tt('dash.studio.missing.body', 'Ava makes everything in this room with {app}. It’s free, and takes a few minutes to install.'))}</p>
      <ol className="mt-2 list-decimal space-y-1 pl-5 text-[12px] text-[var(--text-secondary)]">
        {missingAppSteps(tool, navigator.userAgent).map(([key, text]) => <li key={key}>{say(tt(key, text))}</li>)}
      </ol>
      {error && <p className="mt-2 text-[12px] text-red-400">{error}</p>}
      <div className="mt-3 flex flex-wrap gap-2">
        <button onClick={() => post({ type: 'open_url', url: app.url })} className="rounded-lg border border-[var(--accent)]/40 bg-[var(--accent)]/10 px-3 py-1.5 text-xs font-medium text-[var(--accent)] transition hover:bg-[var(--accent)]/20">{say(tt('dash.studio.missing.get', 'Get {app}'))}</button>
        <button onClick={check} disabled={checking} className={plain}>{checking ? tt('dash.studio.missing.checking', 'Looking…') : tt('dash.studio.missing.again', 'Check again')}</button>
        <button onClick={() => post({ type: tool === 'gimp' ? 'choose_gimp_path' : 'choose_blender_path' })} className={plain}>{tt('dash.studio.missing.choose', 'I have it, choose where')}</button>
        <button disabled={busy} onClick={() => window.dispatchEvent(new CustomEvent('ava-design-say', { detail: { text: say(tt('dash.studio.missing.ask', 'Please help me install {app}, one step at a time.')) } }))} className={plain}>{tt('dash.studio.missing.help', 'Ask Ava to help')}</button>
      </div>
    </div>
  );
}
