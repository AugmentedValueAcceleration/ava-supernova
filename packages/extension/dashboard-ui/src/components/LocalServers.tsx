import { useEffect, useRef, useState } from 'react';
import { t, tt, useLocale } from '../i18n';
import { post } from '../App';

/* ── Custom Model: your local model servers (plan 2026-12-08-local-models, part 6) ──
 *
 * Several servers at once. Opening the section looks on the usual ports of
 * this machine (the host does it; nothing leaves the machine) and offers what
 * is running, one click to add. Each saved server has its models ticked, its
 * abilities shown, and a Test that sends one real message and times it. The
 * list is ~/.ava/local-servers.json, shared with the IDE; the chat watches it,
 * so a change takes effect without a restart. Mirrored in the IDE
 * (DashboardPages LocalServersSettings).
 */

/** What a local server reported about one model (core LocalModelInfo). */
interface LocalModelInfoView {
  id: string;
  contextLength?: number;
  contextSource?: 'server' | 'user';
  tools?: boolean;
  vision?: boolean;
  thinking?: boolean;
}
interface ServerView { baseUrl: string; models: string[]; label?: string; hasApiKey: boolean; info: LocalModelInfoView[] }
interface Found { baseUrl: string; name: string; models: string[] }
interface TestResult { ok: boolean; reply?: string; firstTokenSeconds?: number; tokensPerSecond?: number; error?: string }

const sameUrl = (a: string, b: string) => a.trim().replace(/\/+$/, '') === b.trim().replace(/\/+$/, '');
const inputCls = 'w-full rounded-md border border-[var(--border-input)] bg-[var(--bg-input)] px-3 py-1.5 font-mono text-xs text-white placeholder-[var(--text-muted)] outline-none transition focus:border-[var(--accent)]';
const quietBtn = 'rounded-md border border-[var(--accent)]/40 bg-[var(--accent)]/10 px-3 py-1.5 text-[11px] font-semibold text-[var(--accent)] transition hover:bg-[var(--accent)]/20 disabled:opacity-40 disabled:cursor-not-allowed';

export function LocalServers() {
  useLocale();
  const [servers, setServers] = useState<ServerView[] | null>(null);
  const [found, setFound] = useState<Found[] | null>(null);
  const [looking, setLooking] = useState(true);
  const [lmStudioOff, setLmStudioOff] = useState(false);
  const [address, setAddress] = useState('');
  // Servers being added: detected first, then saved with every model ticked.
  const [adding, setAddingState] = useState<Record<string, string>>({});
  const addingRef = useRef<Record<string, string>>({});
  const setAdding = (next: Record<string, string>) => { addingRef.current = next; setAddingState(next); };

  useEffect(() => {
    post({ type: 'load_local_servers' });
    const onMessage = (event: MessageEvent) => {
      const msg = event.data;
      if (msg?.type === 'local_servers') setServers(Array.isArray(msg.servers) ? msg.servers : []);
      else if (msg?.type === 'local_servers_found') { setFound(Array.isArray(msg.found) ? msg.found : []); setLmStudioOff(msg.lmStudioOff === true); setLooking(false); }
      else if (msg?.type === 'local_models_detected') {
        const key = Object.keys(addingRef.current).find(k => sameUrl(k, msg.baseUrl ?? ''));
        if (!key) return;
        const next = { ...addingRef.current };
        if (msg.errorCode || !Array.isArray(msg.models)) next[key] = detectError(msg);
        else {
          delete next[key];
          post({ type: 'save_local_server', baseUrl: key, models: msg.models });
        }
        setAdding(next);
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, []);

  const lookAgain = () => { setLooking(true); post({ type: 'find_local_servers' }); };
  const add = (baseUrl: string) => {
    const url = baseUrl.trim();
    if (!url) return;
    setAdding({ ...addingRef.current, [url]: '' });
    post({ type: 'detect_local_models', baseUrl: url });
  };
  const notSaved = (found ?? []).filter(f => !(servers ?? []).some(s => sameUrl(s.baseUrl, f.baseUrl)));

  return (
    <div className="mb-4 rounded-xl border border-[var(--border-card)] bg-[var(--bg-card)] p-5">
      <div className="flex items-start gap-3">
        <span className="text-[22px]">🦙</span>
        <div className="flex-1">
          <div className="flex items-center gap-2">
            <p className="text-sm font-semibold">{t('dash.settings.custom_model_title')}</p>
            {!!servers?.some(s => s.models.length > 0) && (
              <span className="rounded bg-emerald-500/10 px-2 py-0.5 text-[9px] font-bold uppercase tracking-wide text-emerald-400 border border-emerald-500/30">
                {t('dash.settings.configured')}
              </span>
            )}
          </div>
          <p className="mt-1 text-xs text-[var(--text-muted)]">{t('dash.settings.custom_model_desc')}</p>
        </div>
      </div>

      {/* Running on this machine, not yet added */}
      <div className="mt-4">
        <div className="mb-1.5 flex items-center gap-2">
          <p className="text-xs font-medium">{tt('dash.settings.local_found_title', 'Running on this computer')}</p>
          <span className="flex-1" />
          <button onClick={lookAgain} disabled={looking} className="text-[10px] text-[var(--text-muted)] transition hover:text-[var(--text-secondary)] disabled:opacity-40">
            {looking ? tt('dash.settings.local_looking', 'Looking…') : tt('dash.settings.local_look_again', 'Look again')}
          </button>
        </div>
        {!looking && lmStudioOff && (
          <p className="mb-1 text-[10px] text-amber-400">{tt('dash.settings.local_lmstudio_off', 'LM Studio is open, but its server is off. In LM Studio, open Model Server on the left and switch on the toggle at the top, then try again.')}</p>
        )}
        {!looking && notSaved.length === 0 && !(lmStudioOff && (found?.length ?? 0) === 0) && (
          <p className="text-[10px] text-[var(--text-muted)]">
            {(found?.length ?? 0) > 0
              ? tt('dash.settings.local_found_all_added', 'Every server running here is added.')
              : tt('dash.settings.local_found_none', 'No model server found on the usual ports. Start Ollama or LM Studio, then look again.')}
          </p>
        )}
        {notSaved.map(f => (
          <div key={f.baseUrl} className="mb-1 flex items-center gap-2 rounded-md border border-[var(--border-input)] bg-[var(--bg-input)] px-3 py-1.5 text-xs">
            <span className="font-semibold">{f.name}</span>
            <span className="font-mono text-[var(--text-muted)]">{f.baseUrl}</span>
            <span className="text-[10px] text-[var(--text-muted)]">{tt('dash.settings.local_models_count', '{n} models').replace('{n}', String(f.models.length))}</span>
            <span className="flex-1" />
            {adding[f.baseUrl] ? <span className="text-[10px] text-red-400">{adding[f.baseUrl]}</span> : null}
            <button onClick={() => add(f.baseUrl)} disabled={f.baseUrl in adding && !adding[f.baseUrl]} className={quietBtn}>
              {f.baseUrl in adding && !adding[f.baseUrl] ? tt('dash.settings.local_adding', 'Adding…') : tt('dash.settings.local_add', 'Add')}
            </button>
          </div>
        ))}
      </div>

      {/* Saved servers */}
      {(servers ?? []).map(s => <ServerCard key={s.baseUrl} server={s} />)}

      {/* Any other server, on this machine or elsewhere */}
      <div className="mt-4">
        <p className="mb-1 text-xs font-medium">{tt('dash.settings.local_add_by_address', 'Add a server by its address')}</p>
        <div className="flex items-center gap-2">
          <input value={address} onChange={e => setAddress(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && address.trim()) { add(address); setAddress(''); } }} placeholder="http://localhost:11434/v1" spellCheck={false} className={inputCls} />
          <button onClick={() => { add(address); setAddress(''); }} disabled={!address.trim()} className={quietBtn}>{tt('dash.settings.local_add', 'Add')}</button>
        </div>
        {Object.entries(adding).filter(([url, err]) => err && !(found ?? []).some(f => sameUrl(f.baseUrl, url))).map(([url, err]) => (
          <p key={url} className="mt-1 text-[11px] text-red-400"><span className="font-mono">{url}</span>: {err}</p>
        ))}
        <p className="mt-1 text-[10px] text-[var(--text-muted)]">
          Ollama: <code className="text-white">http://localhost:11434/v1</code>. LM Studio: <code className="text-white">http://localhost:1234/v1</code>.
          Remote: <code className="text-white">https://your-host/v1</code>.
        </p>
      </div>

      <div className="mt-3 flex">
        <span className="flex-1" />
        <a href="https://ollama.com/download" target="_blank" rel="noreferrer" className="text-[10px] text-[var(--text-muted)] transition hover:text-[var(--text-secondary)]">
          {t('dash.settings.get_ollama')}
        </a>
      </div>
    </div>
  );
}

function detectError(msg: { errorCode?: string; error?: string }): string {
  if (msg.errorCode === 'no_url') return tt('dash.settings.local_enter_url', 'Enter the server’s address first.');
  if (msg.errorCode === 'lmstudio_off') return tt('dash.settings.local_lmstudio_off', 'LM Studio is open, but its server is off. In LM Studio, open Model Server on the left and switch on the toggle at the top, then try again.');
  const base = tt('dash.settings.local_unreachable', 'Could not reach that server.');
  return msg.error ? `${base} (${msg.error})` : base;
}

/** One saved server: its models (ticked = in the picker), their abilities and a Test each. */
function ServerCard({ server }: { server: ServerView }) {
  const [models, setModels] = useState<string[]>(() => [...new Set([...server.models, ...server.info.map(i => i.id)])]);
  const [ticked, setTicked] = useState<Set<string>>(() => new Set(server.models));
  const [info, setInfo] = useState<Record<string, LocalModelInfoView>>(() => indexInfo(server.info));
  const [label, setLabel] = useState(server.label ?? '');
  const [manual, setManual] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [detecting, setDetecting] = useState(false);
  const [error, setError] = useState('');
  const [savedTick, setSavedTick] = useState(0);
  const [tests, setTests] = useState<Record<string, TestResult | 'running'>>({});

  // A save here (or in the IDE) sends the list again: take what is now saved.
  useEffect(() => {
    setTicked(new Set(server.models));
    setLabel(server.label ?? '');
    setInfo(indexInfo(server.info));
    setModels(prev => [...new Set([...prev, ...server.models, ...server.info.map(i => i.id)])]);
  }, [server]);

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      const msg = event.data;
      if (!msg || !sameUrl(msg.baseUrl ?? '', server.baseUrl)) return;
      if (msg.type === 'local_models_detected') {
        setDetecting(false);
        if (msg.errorCode) { setError(detectError(msg)); return; }
        setError('');
        const ids: string[] = Array.isArray(msg.models) ? msg.models : [];
        setModels(prev => [...new Set([...ids, ...prev.filter(m => ticked.has(m))])]);
        setInfo(indexInfo(msg.info));
      } else if (msg.type === 'local_model_tested') {
        setTests(prev => ({ ...prev, [msg.modelId]: msg.result }));
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [server.baseUrl, ticked]);

  const toggle = (id: string) => setTicked(prev => { const n = new Set(prev); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const detect = () => { setDetecting(true); setError(''); post({ type: 'detect_local_models', baseUrl: server.baseUrl, apiKey: apiKey.trim() || undefined }); };
  const test = (id: string) => { setTests(prev => ({ ...prev, [id]: 'running' })); post({ type: 'test_local_model', baseUrl: server.baseUrl, modelId: id }); };
  const chosen = [...ticked, ...(manual.trim() && !ticked.has(manual.trim()) ? [manual.trim()] : [])];
  const save = () => {
    post({ type: 'save_local_server', baseUrl: server.baseUrl, models: chosen, label: chosen.length === 1 ? label.trim() || undefined : undefined, apiKey: apiKey.trim() || undefined });
    setManual('');
    setApiKey('');
    setSavedTick(n => n + 1);
    setTimeout(() => setSavedTick(n => n + 1), 1800);
  };

  return (
    <div className="mt-3 rounded-lg border border-[var(--border-input)] p-3">
      <div className="flex items-center gap-2">
        <span className="font-mono text-xs text-white">{server.baseUrl}</span>
        <span className="flex-1" />
        <button onClick={detect} disabled={detecting} className={quietBtn}>
          {detecting ? t('dash.settings.detecting') : t('dash.settings.detect_models')}
        </button>
        <button onClick={() => post({ type: 'remove_local_server', baseUrl: server.baseUrl })} className="rounded-md border border-red-500/30 px-3 py-1.5 text-[11px] font-medium text-red-400 transition hover:bg-red-500/10">
          {t('dash.settings.remove')}
        </button>
      </div>
      {error && <p className="mt-2 text-[11px] text-red-400">{error}</p>}

      {models.length > 0 && (
        <div className="mt-2 flex max-h-56 flex-col gap-1 overflow-y-auto rounded-md border border-[var(--border-input)] bg-[var(--bg-input)] p-2">
          {models.map(id => {
            const r = tests[id];
            return (
              <div key={id} className="text-xs">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <label className="flex cursor-pointer items-center gap-2">
                    <input type="checkbox" checked={ticked.has(id)} onChange={() => toggle(id)} />
                    <span className="font-mono text-white">{id}</span>
                  </label>
                  <LocalModelAbilities info={info[id]} onContext={n => post({ type: 'set_local_model_context', baseUrl: server.baseUrl, modelId: id, contextLength: n })} />
                  <span className="flex-1" />
                  <button onClick={() => test(id)} disabled={r === 'running'} className="rounded border border-[var(--border-input)] px-2 py-px text-[10px] text-[var(--text-secondary)] transition hover:border-[var(--accent)] disabled:opacity-40">
                    {r === 'running' ? tt('dash.settings.local_testing', 'Testing…') : tt('dash.settings.local_test', 'Test')}
                  </button>
                </div>
                {r && r !== 'running' && <TestLine result={r} />}
              </div>
            );
          })}
        </div>
      )}

      <div className="mt-3 grid grid-cols-2 gap-3">
        <div>
          <p className="mb-1 text-xs font-medium">{t('dash.settings.model_name')} <span className="font-normal text-[var(--text-muted)]">{t('dash.settings.optional_paren')}</span></p>
          <input value={manual} onChange={e => setManual(e.target.value)} placeholder="qwen3:8b" spellCheck={false} className={inputCls} />
          <p className="mt-1 text-[10px] text-[var(--text-muted)]">{t('dash.settings.model_name_hint')} <code className="text-white">ollama list</code></p>
        </div>
        {chosen.length === 1 ? (
          <div>
            <p className="mb-1 text-xs font-medium">{t('dash.settings.display_name')} <span className="font-normal text-[var(--text-muted)]">{t('dash.settings.optional_paren')}</span></p>
            <input value={label} onChange={e => setLabel(e.target.value)} placeholder={t('dash.settings.display_name_placeholder')} spellCheck={false} className={inputCls} />
            <p className="mt-1 text-[10px] text-[var(--text-muted)]">{t('dash.settings.display_name_hint')}</p>
          </div>
        ) : <div />}
        <div className="col-span-2">
          <p className="mb-1 text-xs font-medium">{t('dash.settings.api_key')} <span className="font-normal text-[var(--text-muted)]">{t('dash.settings.api_key_optional')}</span></p>
          <input type="password" value={apiKey} onChange={e => setApiKey(e.target.value)} placeholder={server.hasApiKey ? t('dash.settings.api_key_saved_placeholder') : t('dash.settings.api_key_empty_placeholder')} spellCheck={false} autoComplete="off" className={inputCls} />
        </div>
      </div>

      <div className="mt-3">
        <button onClick={save} className="rounded-md bg-[var(--accent)] px-4 py-1.5 text-[11px] font-semibold text-white transition hover:bg-[var(--accent-hover)]">
          {savedTick % 2 === 1 ? t('dash.settings.saved_check') : t('dash.settings.save')}
        </button>
      </div>
    </div>
  );
}

function TestLine({ result }: { result: TestResult }) {
  if (!result.ok) return <p className="mt-0.5 pl-6 text-[10px] text-red-400">{tt('dash.settings.local_test_failed', 'No answer: {e}').replace('{e}', result.error ?? '')}</p>;
  const first = (result.firstTokenSeconds ?? 0).toFixed(1);
  const timing = result.tokensPerSecond
    ? tt('dash.settings.local_test_result', 'First word in {s} s · {r} tokens a second').replace('{s}', first).replace('{r}', String(Math.round(result.tokensPerSecond)))
    : tt('dash.settings.local_test_result_short', 'First word in {s} s').replace('{s}', first);
  return (
    <p className="mt-0.5 pl-6 text-[10px] text-[var(--text-muted)]">
      <span className="text-emerald-400">✓</span> {timing}{result.reply ? <> · <span className="italic text-[var(--text-secondary)]">“{result.reply.slice(0, 120)}”</span></> : null}
    </p>
  );
}

function indexInfo(raw: unknown): Record<string, LocalModelInfoView> {
  const out: Record<string, LocalModelInfoView> = {};
  if (Array.isArray(raw)) for (const m of raw) if (m && typeof m.id === 'string') out[m.id] = m as LocalModelInfoView;
  return out;
}

/**
 * A detected model's abilities, as its server reported them. When the server
 * cannot say how much context the model holds, the user types it once; Ava
 * otherwise has to guess, and a wrong guess either wastes the window or
 * overfills it.
 */
function LocalModelAbilities({ info, onContext }: { info?: LocalModelInfoView; onContext: (n: number | null) => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  const chip = 'rounded border border-[var(--border-input)] px-1.5 py-px text-[10px] text-[var(--text-secondary)]';
  const fromServer = !!info?.contextLength && info.contextSource === 'server';
  const commit = () => {
    if (draft === null) return;
    const n = Number(draft.replace(/[^\d]/g, ''));
    onContext(draft.trim() === '' ? null : Number.isFinite(n) && n > 0 ? n : null);
    setDraft(null);
  };
  return (
    <>
      {fromServer ? (
        <span className={chip}>{tt('dash.settings.local_context', '{n} context').replace('{n}', info!.contextLength!.toLocaleString())}</span>
      ) : (
        <span className="flex items-center gap-1 text-[10px] text-[var(--text-muted)]">
          {tt('dash.settings.local_context_ask', 'Context size (tokens):')}
          <input
            value={draft ?? (info?.contextLength ? String(info.contextLength) : '')}
            onChange={e => setDraft(e.target.value)}
            onBlur={commit}
            onKeyDown={e => { if (e.key === 'Enter') commit(); }}
            inputMode="numeric"
            placeholder="32000"
            className="w-20 rounded border border-[var(--border-input)] bg-transparent px-1.5 py-px font-mono text-[10px] text-white outline-none focus:border-[var(--accent)]"
          />
        </span>
      )}
      {info?.tools === true && <span className={chip}>{tt('dash.settings.local_tools', 'uses tools')}</span>}
      {info?.tools === false && <span className="rounded border border-amber-500/30 px-1.5 py-px text-[10px] text-amber-400">{tt('dash.settings.local_no_tools', 'no tools: chat only')}</span>}
      {info?.vision && <span className={chip}>{tt('dash.settings.local_vision', 'sees images')}</span>}
      {info?.thinking && <span className={chip}>{tt('dash.settings.local_thinking', 'thinks')}</span>}
    </>
  );
}
