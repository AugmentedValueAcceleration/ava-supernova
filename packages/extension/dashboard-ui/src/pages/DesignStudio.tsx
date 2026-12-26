import { useEffect, useMemo, useRef, useState, useCallback, type ReactNode, type CSSProperties } from 'react';
import { useLibraryFolders, folderContextLine } from './LibraryFolders';
import type { ExtToDashboardMessage, ChatModel } from '../types/messages';
import { post } from '../App';
import { BrandKitsPage, type KitActions } from '../components/BrandKitsPage';
import { BRIEF_FIRST, groupFinals,
  TTS_VOICE_SPEEDS, TTS_VOICE_VOLUMES, voiceSpeechRate, voiceVolume, type MediaMaker,
  PICTURE_SIZES, STARTING_VOICE, clipCost, clipLengths, clipResolutions, fitClipLength, mediaPanelLine, pictureCost, pictureSize, studioLanguages, studioVoice, voiceCost, voiceForLanguage,
} from '@ava/core/creative';
import { MadeWith, VoicePicker, useMakers, type MakerKeys } from '../components/StudioMaker';

import { Chat } from './Chat';
import { ModelSelector } from '../chat/components/ModelSelector';

type DesignModelState = { models: ChatModel[]; activeModel: string | null; needsSetup: boolean };
import { Select } from '../components/Select';
import { t, tt, useLocale } from '../i18n';
import { activeKit, loadKits, upsertKit, connectKitStore, applyStoreKits, storeKits, type BrandKit, type PieceDef } from '../lib/asset-forge/brand-kit';
import { withBrandDirection } from '../lib/asset-forge/generate';
import { DESIGN_GROUPS, KEY_VIEWS, type ViewId } from '../lib/design-types';
import { peekStudioHandoff, takeStudioHandoff, STUDIO_HANDOFF_EVENT } from '../lib/studio-handoff';
import { ModelRoom, roomRoster } from '../components/ModelRoom';
import type { DesignModelSummary } from '../types/messages';
import { toWebp } from '../lib/compress';

/**
 * Creative Studio — where things get made with Ava. Pictures, clips and voices on
 * the Open Canvas (the user's own Qwen or MiniMax key), and the GIMP and Blender
 * rooms (ModelRoom), which make real files on their own computer. Icons and logos
 * are made in the GIMP room: their own tabs went on 26 Dec 2026.
 */

// Collapsed height of the chat dock (just the handle + static composer). The
// dock is bottom-anchored and animates its height to this ⇄ 58%, so the
// composer stays pinned at the bottom while the conversation slides above it.
const DOCK_COLLAPSED = 108;

function clamp(n: number, lo: number, hi: number) { return Math.max(lo, Math.min(hi, n)); }

// Collapsible inspector group — clickable uppercase header + chevron, remembers
// its own open state. defaultOpen=false starts collapsed (the vector styles).
function Section({ title, defaultOpen = true, children }: { title: string; defaultOpen?: boolean; children: ReactNode }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div>
      <button onClick={() => setOpen(o => !o)}
        className="flex items-center justify-between w-full bg-transparent border-none p-0 cursor-pointer" style={{ marginBottom: open ? 9 : 0 }}>
        <span className="text-[10.5px] tracking-[1.2px] uppercase font-medium text-[var(--text-muted)]">{title}</span>
        <span className="text-[8px] text-[var(--text-muted)] transition-transform leading-none" style={{ transform: open ? 'rotate(0deg)' : 'rotate(-90deg)' }}>▼</span>
      </button>
      {open && children}
    </div>
  );
}

// The IDE uses a `CARD_BORDER` const for the soft accent-tinted hairline; the
// extension's equivalent is the --border-card token. Alias it so the ported
// inline-styled players read identically to the IDE source.
const CARD_BORDER = 'var(--border-card)';

// mm:ss for the player time readouts.
function fmtTime(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

// A bespoke horizontal drag bar — pointer capture, like a hue
// slider (onPointerDown → setPointerCapture, onPointerMove while buttons held,
// fraction derived from the track's bounding rect). Accent-filled progress + a
// draggable circular thumb. Used for the video scrubber and the volume control.
function DragBar({ value, onChange, height = 6, thumb = 13, dimTrack = 'var(--bg-input)', accent = 'var(--accent)', title }:
  { value: number; onChange: (v: number) => void; height?: number; thumb?: number; dimTrack?: string; accent?: string; title?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const seek = (clientX: number) => {
    const r = ref.current?.getBoundingClientRect(); if (!r) return;
    onChange(clamp((clientX - r.left) / r.width, 0, 1));
  };
  const pct = clamp(value, 0, 1) * 100;
  return (
    <div ref={ref} title={title}
      onPointerDown={e => { e.currentTarget.setPointerCapture(e.pointerId); seek(e.clientX); }}
      onPointerMove={e => { if (e.buttons) seek(e.clientX); }}
      style={{ position: 'relative', width: '100%', height, borderRadius: 999, cursor: 'pointer', background: dimTrack, border: `1px solid ${CARD_BORDER}`, userSelect: 'none', touchAction: 'none' }}>
      <div style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: `${pct}%`, borderRadius: 999, background: accent, pointerEvents: 'none' }} />
      <div style={{ position: 'absolute', top: '50%', left: `${pct}%`, width: thumb, height: thumb, borderRadius: '50%', background: '#fff', border: `2px solid ${accent}`, boxShadow: '0 1px 4px rgba(0,0,0,0.5)', transform: 'translate(-50%,-50%)', pointerEvents: 'none' }} />
    </div>
  );
}

// A small round transport button (play/pause and friends), accent-tinted.
function TransportButton({ onClick, title, accent = false, children }:
  { onClick: () => void; title: string; accent?: boolean; children: ReactNode }) {
  return (
    <button type="button" onClick={onClick} title={title} aria-label={title}
      style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', width: 38, height: 38, borderRadius: '50%', cursor: 'pointer', flexShrink: 0,
        border: `1px solid ${accent ? 'var(--accent)' : CARD_BORDER}`,
        background: accent ? 'var(--accent)' : 'var(--bg-input)',
        color: accent ? '#0d0916' : 'var(--text-primary)' }}>
      {children}
    </button>
  );
}

const iconBtnStyle: CSSProperties = { display: 'inline-flex', alignItems: 'center', justifyContent: 'center', width: 30, height: 30, borderRadius: 8, cursor: 'pointer', flexShrink: 0, border: `1px solid ${CARD_BORDER}`, background: 'var(--bg-input)', color: 'var(--text-secondary)' };

// ── Bespoke Video player ────────────────────────────────────────────────────
// Dark stage + hand-built transport (NO <video controls>). A hidden <video ref>
// is wired so the controls "just work" the day a real src is set; with no src we
// drive a fake playhead over the chosen placeholder duration so the design is
// fully feelable. Scrubber = DragBar.
function VideoStage({ durationSec, src, generating, onDownload }: { durationSec: number; src?: string; generating?: boolean; onDownload?: () => void }) {
  const [playing, setPlaying] = useState(false);
  const [progress, setProgress] = useState(0); // 0..1
  const [volume, setVolume] = useState(0.8);
  const [muted, setMuted] = useState(false);
  const [isMax, setIsMax] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const rafRef = useRef<number>(0);
  const lastRef = useRef<number>(0);

  const hasSrc = () => !!videoRef.current?.currentSrc;

  // A fresh clip arrived → rewind the transport so it plays the new one from 0.
  useEffect(() => { setPlaying(false); setProgress(0); }, [src]);

  // Fake playhead — advance progress over durationSec while playing and no real
  // clip is loaded. A real <video> drives progress via onTimeUpdate instead.
  useEffect(() => {
    if (!playing || hasSrc()) return;
    lastRef.current = performance.now();
    const tick = (now: number) => {
      const dt = (now - lastRef.current) / 1000; lastRef.current = now;
      setProgress(p => {
        const next = p + dt / Math.max(0.1, durationSec);
        if (next >= 1) { setPlaying(false); return 1; }
        return next;
      });
      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafRef.current);
  }, [playing, durationSec]);

  // Keep the (optional) real element in sync with our controls.
  useEffect(() => { if (videoRef.current) videoRef.current.volume = muted ? 0 : volume; }, [volume, muted]);

  const toggle = () => {
    const v = videoRef.current;
    setPlaying(prev => {
      const next = !prev;
      if (next && progress >= 1) setProgress(0);
      if (v && hasSrc()) { if (next) void v.play().catch(() => {}); else v.pause(); }
      return next;
    });
  };
  const seek = (frac: number) => {
    setProgress(frac);
    const v = videoRef.current;
    if (v && hasSrc() && Number.isFinite(v.duration)) v.currentTime = frac * v.duration;
  };
  const onTimeUpdate = () => {
    const v = videoRef.current;
    if (v && hasSrc() && Number.isFinite(v.duration) && v.duration > 0) setProgress(v.currentTime / v.duration);
  };
  // "Fullscreen" = maximise within the panel. The real Fullscreen API is blocked
  // inside the VS Code webview (sandboxed iframe), so we fill the surface via a
  // fixed overlay instead — reliable on both the extension and the IDE.
  const toggleMax = () => setIsMax(m => !m);
  useEffect(() => {
    if (!isMax) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setIsMax(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isMax]);

  const cur = progress * durationSec;

  return (
    <div style={isMax
      ? { position: 'fixed', inset: 0, zIndex: 2147483000, background: '#000', padding: 16, display: 'flex', flexDirection: 'column', gap: 12 }
      : { flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', gap: 12 }}>
      {/* Stage — clean dark (not the transparency checker; video isn't transparent) */}
      <div ref={stageRef} style={{ flex: 1, minHeight: 220, borderRadius: 12, border: `1px solid ${CARD_BORDER}`, position: 'relative', overflow: 'hidden', display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'radial-gradient(120% 120% at 50% 30%, #171021, #0c0814)' }}>
        <video ref={videoRef} src={src || undefined} onTimeUpdate={onTimeUpdate} onEnded={() => setPlaying(false)} playsInline
          style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'contain', background: 'transparent' }} />
        {!src && (
          <div style={{ position: 'relative', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10, textAlign: 'center', padding: '0 32px', pointerEvents: 'none' }}>
            <svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="var(--accent)" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <rect x="2" y="5" width="15" height="14" rx="2" /><path d="m17 9 5-3v12l-5-3" />
            </svg>
            <div style={{ fontSize: 13.5, color: 'var(--text-secondary)' }}>{tt('dash.studio.video.empty','Your video will appear here')}</div>
            <div style={{ fontSize: 12, color: 'var(--text-muted)', maxWidth: 320, lineHeight: 1.6 }}>{tt('dash.studio.video.empty_hint','Tell Ava what you want below. She makes it and it plays here.')}</div>
          </div>
        )}
        {generating && (
          <div style={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 12, background: 'rgba(12,8,20,0.74)', backdropFilter: 'blur(2px)' }}>
            <div className="animate-spin" style={{ width: 26, height: 26, borderRadius: '50%', border: '2px solid var(--border-card)', borderTopColor: 'var(--accent)' }} />
            <div style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>Generating your video… this can take a minute or two.</div>
          </div>
        )}
      </div>

      {/* Transport chrome — bespoke, always visible so the design is feelable */}
      <div style={{ borderRadius: 12, border: `1px solid ${CARD_BORDER}`, background: 'rgba(20,13,32,0.7)', padding: '12px 14px', display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <TransportButton onClick={toggle} title={playing ? 'Pause' : 'Play'} accent>
            {playing
              ? <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="6" y="5" width="4" height="14" rx="1" /><rect x="14" y="5" width="4" height="14" rx="1" /></svg>
              : <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5v14l11-7z" /></svg>}
          </TransportButton>
          <div style={{ flex: 1, minWidth: 0 }}>
            <DragBar value={progress} onChange={seek} title={tt('dash.studio.transport.scrub','Scrub')} />
          </div>
          <span style={{ fontSize: 11, fontFamily: 'monospace', color: 'var(--text-secondary)', whiteSpace: 'nowrap' }}>{fmtTime(cur)} / {fmtTime(durationSec)}</span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <button type="button" onClick={() => setMuted(m => !m)} title={muted ? 'Unmute' : 'Mute'} aria-label={muted ? 'Unmute' : 'Mute'} style={iconBtnStyle}>
            {muted || volume === 0
              ? <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M11 5 6 9H2v6h4l5 4z" /><line x1="22" y1="9" x2="16" y2="15" /><line x1="16" y1="9" x2="22" y2="15" /></svg>
              : <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M11 5 6 9H2v6h4l5 4z" /><path d="M15.5 8.5a5 5 0 0 1 0 7" /></svg>}
          </button>
          <div style={{ width: 96 }}>
            <DragBar value={muted ? 0 : volume} onChange={v => { setVolume(v); setMuted(false); }} height={5} thumb={11} title={tt('dash.studio.transport.volume','Volume')} />
          </div>
          <div style={{ flex: 1 }} />
          <button type="button" onClick={toggleMax} title={isMax ? 'Restore (Esc)' : 'Maximise'} aria-label={isMax ? 'Restore' : 'Maximise'} style={iconBtnStyle}>
            {isMax
              ? <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M8 3v3a2 2 0 0 1-2 2H3" /><path d="M21 8h-3a2 2 0 0 1-2-2V3" /><path d="M3 16h3a2 2 0 0 1 2 2v3" /><path d="M16 21v-3a2 2 0 0 1 2-2h3" /></svg>
              : <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M8 3H5a2 2 0 0 0-2 2v3" /><path d="M21 8V5a2 2 0 0 0-2-2h-3" /><path d="M3 16v3a2 2 0 0 0 2 2h3" /><path d="M16 21h3a2 2 0 0 0 2-2v-3" /></svg>}
          </button>
          <button type="button" onClick={onDownload} disabled={!src || !onDownload} title={tt('ext.studio.download_copy','Download a copy')} aria-label={tt('ext.studio.download_copy','Download a copy')}
            style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '7px 14px', borderRadius: 8, cursor: src && onDownload ? 'pointer' : 'default', opacity: src && onDownload ? 1 : 0.45, fontSize: 12, fontWeight: 600, border: '1px solid color-mix(in srgb, var(--accent) 40%, transparent)', background: 'color-mix(in srgb, var(--accent) 12%, transparent)', color: 'var(--accent)' }}>
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 3v12" /><path d="m7 10 5 5 5-5" /><path d="M5 21h14" /></svg>
            Download
          </button>
        </div>
      </div>
    </div>
  );
}

// ── Bespoke Waveform (voice) player ─────────────────────────────────────────
// The signature element: a custom-drawn waveform on a devicePixelRatio-aware
// <canvas>. Bars are a DETERMINISTIC function of index (no Math.random → stable
// render). The waveform IS the scrubber: pointer down/move on it seeks (same
// setPointerCapture technique as DragBar). Played bars bright accent,
// unplayed dimmed. No <audio controls> — a fake playhead sweeps on play.
function deterministicAmp(i: number): number {
  // Layered sines over the bar index → an organic-but-stable envelope in 0..1.
  const a = Math.sin(i * 0.45) * 0.5 + 0.5;
  const b = Math.sin(i * 0.13 + 1.7) * 0.5 + 0.5;
  const c = Math.sin(i * 0.9 + 0.3) * 0.25 + 0.25;
  return clamp(0.12 + (a * 0.55 + b * 0.3 + c * 0.15) * 0.88, 0.06, 1);
}

// A short display name for a generated voiceover, derived from its script.
function deriveVoiceTitle(script: string): string {
  const clean = script.replace(/\s+/g, ' ').trim();
  if (!clean) return 'Voiceover';
  const words = clean.split(' ');
  return words.length > 6 ? words.slice(0, 6).join(' ') + '…' : words.join(' ');
}

// Short display name for any generated clip, derived from its prompt.
function deriveMediaTitle(text: string, fallback = 'Clip'): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean) return fallback;
  const words = clean.split(' ');
  return words.length > 6 ? words.slice(0, 6).join(' ') + '…' : words.join(' ');
}

function WaveformPlayer({ voiceName, title, durationSec, src, generating, onDownload }: { voiceName: string; title?: string; durationSec: number; src?: string; generating?: boolean; onDownload?: () => void }) {
  const [playing, setPlaying] = useState(false);
  const [progress, setProgress] = useState(0);
  const [realDur, setRealDur] = useState(0); // real <audio> duration once loaded (0 = not yet)
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const audioRef = useRef<HTMLAudioElement>(null);
  const rafRef = useRef<number>(0);
  const lastRef = useRef<number>(0);
  const progressRef = useRef(0);
  useEffect(() => { progressRef.current = progress; }, [progress]);

  // True once a real clip is loaded — then the <audio> drives progress and the
  // fake sweep stays off (mirror of VideoStage.hasSrc).
  const hasSrc = () => !!audioRef.current?.currentSrc;
  // A fresh clip arrived → rewind the transport so it plays the new one from 0.
  useEffect(() => { setPlaying(false); setProgress(0); setRealDur(0); }, [src]);

  const draw = useCallback(() => {
    const canvas = canvasRef.current; if (!canvas) return;
    const cssW = canvas.clientWidth, cssH = canvas.clientHeight;
    if (cssW === 0 || cssH === 0) return;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(cssW * dpr); canvas.height = Math.round(cssH * dpr);
    const ctx = canvas.getContext('2d'); if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cssW, cssH);
    let accent = getComputedStyle(canvas).getPropertyValue('--accent').trim();
    if (!accent) accent = '#c9a2ff';
    const barW = 3, gap = 2, step = barW + gap;
    const count = Math.max(1, Math.floor(cssW / step));
    const mid = cssH / 2;
    const p = progressRef.current;
    for (let i = 0; i < count; i++) {
      const amp = deterministicAmp(i);
      const h = Math.max(2, amp * (cssH * 0.86));
      const x = i * step;
      const played = (i + 0.5) / count <= p;
      ctx.globalAlpha = played ? 1 : 0.26;
      ctx.fillStyle = accent;
      const y = mid - h / 2;
      const r = Math.min(1.5, barW / 2);
      ctx.beginPath();
      ctx.moveTo(x + r, y);
      ctx.arcTo(x + barW, y, x + barW, y + h, r);
      ctx.arcTo(x + barW, y + h, x, y + h, r);
      ctx.arcTo(x, y + h, x, y, r);
      ctx.arcTo(x, y, x + barW, y, r);
      ctx.closePath();
      ctx.fill();
    }
    // Playhead line.
    ctx.globalAlpha = 1;
    const px = clamp(p, 0, 1) * cssW;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(px - 0.75, 0, 1.5, cssH);
  }, []);

  // Redraw on progress change.
  useEffect(() => { draw(); }, [progress, draw]);
  // Redraw on resize (ResizeObserver) + once on mount.
  useEffect(() => {
    draw();
    const el = wrapRef.current; if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => draw());
    ro.observe(el);
    return () => ro.disconnect();
  }, [draw]);

  // Fake playhead sweep on play — ONLY when no real clip is loaded. With real
  // audio, onTimeUpdate drives progress instead (mirror of VideoStage).
  useEffect(() => {
    if (!playing || hasSrc()) return;
    lastRef.current = performance.now();
    const tick = (now: number) => {
      const dt = (now - lastRef.current) / 1000; lastRef.current = now;
      setProgress(pr => {
        const next = pr + dt / Math.max(0.1, durationSec);
        if (next >= 1) { setPlaying(false); return 1; }
        return next;
      });
      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafRef.current);
  }, [playing, durationSec]);

  // The real duration once loaded wins over the placeholder so the clock + scrub
  // math track actual playback.
  const dur = realDur > 0 ? realDur : durationSec;

  const toggle = () => {
    const a = audioRef.current;
    setPlaying(prev => {
      const next = !prev;
      if (next && progressRef.current >= 1) setProgress(0);
      if (a && hasSrc()) {
        if (next) { if (progressRef.current >= 1) a.currentTime = 0; void a.play().catch(() => {}); }
        else a.pause();
      }
      return next;
    });
  };
  const seek = (clientX: number) => {
    const r = canvasRef.current?.getBoundingClientRect(); if (!r) return;
    const frac = clamp((clientX - r.left) / r.width, 0, 1);
    setProgress(frac);
    const a = audioRef.current;
    if (a && hasSrc() && Number.isFinite(a.duration)) a.currentTime = frac * a.duration;
  };
  const onTimeUpdate = () => {
    const a = audioRef.current;
    if (a && hasSrc() && Number.isFinite(a.duration) && a.duration > 0) setProgress(a.currentTime / a.duration);
  };
  const onLoadedMeta = () => {
    const a = audioRef.current;
    if (a && Number.isFinite(a.duration) && a.duration > 0) setRealDur(a.duration);
  };

  const cur = progress * dur;

  return (
    <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', gap: 14, justifyContent: 'center' }}>
      {/* Real audio — hidden; the bespoke transport below drives it. */}
      <audio ref={audioRef} src={src || undefined} onLoadedMetadata={onLoadedMeta} onTimeUpdate={onTimeUpdate} onEnded={() => setPlaying(false)} style={{ display: 'none' }} />
      <div style={{ borderRadius: 14, border: `1px solid ${CARD_BORDER}`, background: 'radial-gradient(120% 140% at 50% 0%, #171021, #0c0814)', padding: 20, display: 'flex', flexDirection: 'column', gap: 16 }}>
        {/* Waveform = scrubber. A generating overlay dims it while Ava synthesises. */}
        <div ref={wrapRef} style={{ position: 'relative', width: '100%', height: 120 }}>
          <canvas ref={canvasRef}
            onPointerDown={e => { e.currentTarget.setPointerCapture(e.pointerId); seek(e.clientX); }}
            onPointerMove={e => { if (e.buttons) seek(e.clientX); }}
            style={{ width: '100%', height: '100%', display: 'block', cursor: src ? 'pointer' : 'default', touchAction: 'none' }} />
          {generating && (
            <div style={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 10, background: 'rgba(12,8,20,0.66)', backdropFilter: 'blur(2px)', borderRadius: 10 }}>
              <div className="animate-spin" style={{ width: 24, height: 24, borderRadius: '50%', border: '2px solid var(--border-card)', borderTopColor: 'var(--accent)' }} />
              <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>Voicing your read…</div>
            </div>
          )}
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
          <TransportButton onClick={toggle} title={playing ? 'Pause' : 'Play'} accent>
            {playing
              ? <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="6" y="5" width="4" height="14" rx="1" /><rect x="14" y="5" width="4" height="14" rx="1" /></svg>
              : <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5v14l11-7z" /></svg>}
          </TransportButton>
          <div style={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>
            <span style={{ fontSize: 13, color: 'var(--text-primary)', fontWeight: 500, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{title || voiceName}</span>
            <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>{title ? voiceName : 'Voiceover preview'}</span>
          </div>
          <div style={{ flex: 1 }} />
          <span style={{ fontSize: 11, fontFamily: 'monospace', color: 'var(--text-secondary)', whiteSpace: 'nowrap' }}>{fmtTime(cur)} / {fmtTime(dur)}</span>
          <button type="button" onClick={onDownload} disabled={!src || !onDownload} title={tt('ext.studio.download_copy','Download a copy')} aria-label={tt('ext.studio.download_copy','Download a copy')}
            style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '7px 14px', borderRadius: 8, cursor: src && onDownload ? 'pointer' : 'default', opacity: src && onDownload ? 1 : 0.45, fontSize: 12, fontWeight: 600, border: '1px solid color-mix(in srgb, var(--accent) 40%, transparent)', background: 'color-mix(in srgb, var(--accent) 12%, transparent)', color: 'var(--accent)' }}>
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 3v12" /><path d="m7 10 5 5 5-5" /><path d="M5 21h14" /></svg>
            Download
          </button>
        </div>
      </div>
      <div style={{ textAlign: 'center', fontSize: 12, color: 'var(--text-muted)' }}>{src ? 'Play or scrub the waveform to hear the read.' : 'No audio yet — ask Ava for a voiceover and it plays here.'}</div>
    </div>
  );
}

const BOTH_KEYS: MakerKeys = { qwen: true, minimax: true };

export function DesignStudio({ onRegisterDesignChatDispatch, designModelState, onSwitchDesignModel, userName, userAvatarUrl, makerKeys = BOTH_KEYS }: {
  onRegisterDesignChatDispatch?: (dispatch: (msg: ExtToDashboardMessage) => void) => void;
  designModelState?: DesignModelState;
  onSwitchDesignModel?: (id: string) => void;
  userName?: string | null;
  userAvatarUrl?: string | null;
  /** With neither, the lanes that make pictures, clips and voiceovers (KEY_VIEWS) are greyed out. */
  makerKeys?: MakerKeys;
}) {
  useLocale();  // re-render Studio labels when the language changes
  const [kit, setKit] = useState<BrandKit>(() => activeKit());     // the ACTIVE kit
  const [openKit, setOpenKit] = useState<BrandKit | null>(null);           // kit open on the page, for Ava's context
  // Clicking a piece: the right room, a clean stage, and Ava told what it's for.
  // Pieces made on the kit itself stay here, in the chat.
  const openPiece = (k: BrandKit, piece: PieceDef) => {
    if (k.pieces?.[piece.id]?.state !== 'agreed') post({ type: 'brand_kit_piece', id: k.id, piece: piece.id, state: 'in_progress' });
    if (piece.room === 'gimp' || piece.room === 'blender') {
      setPieceStart(true);
      setView(piece.room === 'gimp' ? 'gimp' : 'model');
    }
    setDockOpen(true);
    window.setTimeout(() => window.dispatchEvent(new CustomEvent('ava-design-say', { detail: { text: `Let's make the "${piece.label}" for the "${k.name}" kit (kit ${k.id}, piece ${piece.id}).` } })), 150);
  };
  // Agreeing is their click. Ava hears once it's really done.
  const pendingAgree = useRef<string | null>(null);
  useEffect(() => {
    const onChange = () => {
      if (!pendingAgree.current) return;
      const done = loadKits().find(k => k.id === pendingAgree.current);
      if (done && done.status !== 'proposed') {
        pendingAgree.current = null;
        window.dispatchEvent(new CustomEvent('ava-design-say', { detail: { text: `I've agreed the "${done.name}" kit.` } }));
      }
    };
    window.addEventListener('ava-kit-changed', onChange);
    return () => window.removeEventListener('ava-kit-changed', onChange);
  }, []);
  const openPieceRef = useRef(openPiece);
  openPieceRef.current = openPiece;
  const kitActions = useMemo<KitActions>(() => ({
    link: (id, link, project) => post({ type: 'brand_kit_link', id, link, project }),
    agree: (id) => { pendingAgree.current = id; post({ type: 'brand_kit_agree', id }); },
    startPiece: (k, piece) => openPieceRef.current(k, piece),
    withAva: (project) => {
      setDockOpen(true);
      window.dispatchEvent(new CustomEvent('ava-design-say', { detail: { text: project ? `Let's make a brand kit for my project "${project.name}" (${project.path}).` : "Let's make a new brand kit." } }));
    },
    logoFromLibrary: (kitId, path) => post({ type: 'brand_kit_logo_from_library', kitId, path }),
    loadFonts: () => new Promise((resolve) => {
      const requestId = String(Date.now()) + Math.random();
      const onReply = (e: MessageEvent) => {
        if (e.data?.type !== 'brand_kit_fonts' || e.data.requestId !== requestId) return;
        window.removeEventListener('message', onReply);
        resolve({ installed: e.data.installed, ours: e.data.ours ?? [], google: e.data.google });
      };
      window.addEventListener('message', onReply);
      post({ type: 'brand_kit_fonts', requestId });
    }),
    installFont: (family) => new Promise((resolve) => {
      const requestId = String(Date.now()) + Math.random();
      const onReply = (e: MessageEvent) => {
        if (e.data?.type !== 'brand_kit_font_installed' || e.data.requestId !== requestId) return;
        window.removeEventListener('message', onReply);
        resolve({ ok: e.data.ok, message: e.data.message });
      };
      window.addEventListener('message', onReply);
      post({ type: 'brand_kit_font_install', requestId, family });
    }),
    pieceFromLibrary: (kitId, piece, path) => post({ type: 'brand_kit_piece_library', kitId, piece, path }),
    pieceUpload: (kitId, piece, name, dataUrl) => post({ type: 'brand_kit_piece_upload', kitId, piece, name, dataUrl }),
    pieceRemoveFile: (kitId, piece, file) => post({ type: 'brand_kit_piece_remove', kitId, piece, file }),
    toSrc: (value) => value,
    loadLibrary: (everything) => new Promise((resolve) => {
      const requestId = String(Date.now()) + Math.random();
      const onReply = (e: MessageEvent) => {
        if (e.data?.type !== 'brand_kit_library' || e.data.requestId !== requestId) return;
        window.removeEventListener('message', onReply);
        resolve(e.data.choices);
      };
      window.addEventListener('message', onReply);
      post({ type: 'brand_kit_library', requestId, everything });
    }),
  }), []);
  // The shared store. Its answers, and changes from Ava or the other app, land
  // here; the kit open in the drawer follows unless it was just deleted.
  useEffect(() => {
    const onKits = (e: MessageEvent) => {
      if (e.data?.type !== 'brand_kits') return;
      applyStoreKits(e.data.kits as BrandKit[], e.data.activeId as string | null, e.data.project ?? null, { kinds: e.data.kinds, pieces: e.data.pieces, corePieces: e.data.corePieces, projects: e.data.projects ?? [] });
      setKit(activeKit());
    };
    window.addEventListener('message', onKits);
    connectKitStore(
      (kits, activeId) => post({ type: 'brand_kits_connect', kits, activeId }),
      (change) => post(change.op === 'save' ? { type: 'brand_kit_save', kit: change.kit } : change.op === 'delete' ? { type: 'brand_kit_delete', id: change.id } : { type: 'brand_kit_set_active', id: change.id }),
    );
    return () => window.removeEventListener('message', onKits);
  }, []);
  // Always the same place on entry: Video, on the Open Canvas. Every room is one
  // click away, so a fixed start beats trying to remember the last one.
  const [view, setView] = useState<ViewId>(() => {
    try {
      // "Open the kit" from the Brainstorm room lands on Brand Kits, once.
      const asked = sessionStorage.getItem('ava-design-open-view');
      if (asked) { sessionStorage.removeItem('ava-design-open-view'); return asked as ViewId; }
      // A hand-off from the main chat or a lesson names its room.
      const handed = peekStudioHandoff()?.view;
      if (handed) return handed as ViewId;
      return sessionStorage.getItem('ava-open-work') ? 'gimp' : 'video';
    } catch { return 'video'; }
  });
  // Without a Qwen or MiniMax key the image, video and voice lanes can't make
  // anything, so the Studio opens on GIMP instead, which needs neither.
  const hasMakerKey = makerKeys.qwen || makerKeys.minimax;
  const needsKey = (id: ViewId) => !hasMakerKey && KEY_VIEWS.includes(id);
  const { makerOf, choose: chooseMaker } = useMakers(makerKeys);
  useEffect(() => { if (view !== 'gimp' && view !== 'model') setPieceStart(false); }, [view]);
  useEffect(() => { if (needsKey(view)) setView('gimp'); }, [hasMakerKey, view]);  // eslint-disable-line react-hooks/exhaustive-deps
  // Which room the Design Architect chat reflects: greeting, chips, heading and persona.
  const designRoom = view;
  // The model on the 3D room's stage — its brief goes to Ava with every turn.
  const [activeModel, setActiveModel] = useState<DesignModelSummary | null>(null);
  // Library folders: when the piece on the stage is in one, Ava is told so (Phase 3).
  const { folders: libraryFolders, plans: libraryPlans } = useLibraryFolders();
  const [designBusy, setDesignBusy] = useState(false);
  const [roomWork, setRoomWork] = useState<string[]>([]);
  // A kit piece was just opened: its room starts on a clean stage.
  const [pieceStart, setPieceStart] = useState(false);

  // ── Video lane (Wan 2.5 via host: submit → poll → clip) ──
  // 2-30s. The old '5 | 10' was wan2.5's ceiling, which outlived the model by
  // two generations because it had been written down in six places.
  const [videoDuration, setVideoDuration] = useState('5');
  const [videoAspect, setVideoAspect] = useState('16:9');
  const [videoResolution, setVideoResolution] = useState('1080p');
  const [videoSrc, setVideoSrc] = useState<string | null>(null);
  const [videoGenerating, setVideoGenerating] = useState(false);

  // ── Image lane (free-form, reuses the icon /api/asset-forge/image route but
  // full-frame — NO matte, NO armature) ──
  const [imageSize, setImageSize] = useState<string>(PICTURE_SIZES[0]);
  const [imageSrc, setImageSrc] = useState<string | null>(null);
  const [imageGenerating, setImageGenerating] = useState(false);

  // ── Voice lane (Qwen3-TTS via host: synchronous synth → audio URL) ──
  // One picked voice for each maker, so switching back finds the old one still picked.
  const [voicePicks, setVoicePicks] = useState<Record<MediaMaker, string>>(STARTING_VOICE);
  const voiceMaker = makerOf('voice');
  const voiceName = voicePicks[voiceMaker];
  const setVoiceName = (id: string) => setVoicePicks((p) => ({ ...p, [voiceMaker]: id }));
  const [voiceUsed, setVoiceUsed] = useState(''); // the name shown in the player: whoever read this one
  const [voiceTitle, setVoiceTitle] = useState(''); // the generated voiceover's name (from its script)
  // The words she actually voiced, shown under the waveform. The IDE had this
  // and the extension did not, which is the kind of drift that makes one
  // surface quietly better than the other.
  const [voiceScript, setVoiceScript] = useState('');
  const [voiceLanguage, setVoiceLanguage] = useState('English');
  // Delivery, as WORDS. 'neutral'/'normal' produce no instruction at all —
  // better than telling the model to do nothing in particular.
  // No emotion dial any more: this speech model ignores written tone
  // direction, so the one that used to sit here did nothing at all. Tone comes
  // from the voice now. Pace and volume are the two that genuinely work.
  const [voiceSpeed, setVoiceSpeed] = useState('normal');
  const [voiceLoudness, setVoiceLoudness] = useState('normal');
  const [voiceSrc, setVoiceSrc] = useState<string | null>(null);
  const [voiceGenerating, setVoiceGenerating] = useState(false);

  // The maker can change here or in the other app: the panel only ever shows what the one picked can do.
  const videoMaker = makerOf('video');
  useEffect(() => { setVideoDuration((s) => String(fitClipLength(videoMaker, Number(s)))); }, [videoMaker]);
  useEffect(() => {
    const language = studioLanguages(voiceMaker).includes(voiceLanguage) ? voiceLanguage : 'English';
    setVoiceLanguage(language);
    setVoicePicks((p) => ({ ...p, [voiceMaker]: voiceForLanguage(voiceMaker, p[voiceMaker], language) }));
  }, [voiceMaker]);  // eslint-disable-line react-hooks/exhaustive-deps

  const [dockOpen, setDockOpen] = useState(false);
  // Unread badge: Ava produced content while the dock was collapsed. We never
  // force the dock open on her activity — we flag it and let the operator open it.
  const [unread, setUnread] = useState(false);
  const dockOpenRef = useRef(dockOpen);
  dockOpenRef.current = dockOpen;
  useEffect(() => { if (dockOpen) setUnread(false); }, [dockOpen]);
  // New brief: open the chat, ready to type.
  useEffect(() => {
    const onNew = () => {
      setDockOpen(true);
      window.setTimeout(() => document.querySelector<HTMLTextAreaElement>('[data-design-dock] textarea')?.focus(), 80);
    };
    // A card waiting for a decision takes the screen; what they say back,
    // including agreeing it, brings the chat up again.
    const onCard = () => setDockOpen(false);
    const onSay = () => setDockOpen(true);
    window.addEventListener('ava-design-new', onNew);
    window.addEventListener('ava-design-card', onCard);
    window.addEventListener('ava-design-say', onSay);
    return () => {
      window.removeEventListener('ava-design-new', onNew);
      window.removeEventListener('ava-design-card', onCard);
      window.removeEventListener('ava-design-say', onSay);
    };
  }, []);
  // A hand-off from the main chat or a lesson (open_design_studio): open its
  // room and send the request as their first message here. Taken once.
  useEffect(() => {
    const take = (opening: boolean) => {
      const h = takeStudioHandoff();
      if (!h) return;
      // On opening, the first view already came from it (useState above).
      if (h.view && !opening) setView(h.view as ViewId);
      setDockOpen(true);
      if (!h.primer) return;
      const text = h.primer;
      // Once the room has rendered, so the message goes with the right room.
      window.setTimeout(() => window.dispatchEvent(new CustomEvent('ava-design-say', { detail: { text } })), 150);
    };
    take(true);
    const onHandoff = () => take(false);
    window.addEventListener(STUDIO_HANDOFF_EVENT, onHandoff);
    return () => window.removeEventListener(STUDIO_HANDOFF_EVENT, onHandoff);
  }, []);
  // Keep the conversation mounted through the slide-down so the collapse
  // animates too (not just the expand): true while open, and for one transition
  // after it closes, then it unmounts leaving the static composer.
  const [renderConv, setRenderConv] = useState(false);
  useEffect(() => {
    if (dockOpen) { setRenderConv(true); return; }
    const t = window.setTimeout(() => setRenderConv(false), 320);
    return () => window.clearTimeout(t);
  }, [dockOpen]);
  // The real Ava avatar — the host injects it as a webview URI on #root, the
  // same one the chat bubbles use (relative paths don't load in a webview).
  const avaAvatarUri = typeof document !== 'undefined' ? document.getElementById('root')?.dataset.avaAvatarUri : '';

  // ── Image lane resolver — the host answers with `asset_forge_result`. ──
  type ImageOutcome = { ok: boolean; dataUrl?: string; error?: string; model?: string };
  const imageResolverRef = useRef<((r: ImageOutcome) => void) | null>(null);
  const pendingImageRef = useRef(false);
  const lastImageTitleRef = useRef('Image'); // names the "Download a copy" file for the current image
  // What the right-hand panel is set to, in one line, sent with every design-lane
  // turn. This is the half that was missing: the dials were only ever a silent
  // fallback, so Ava designed blind and her arguments always won. Now she sees
  // them, works from them, and may change them when the design calls for it.
  const designPanel = useMemo(() => {
    if (view === 'model' || view === 'gimp') {
      // She sees the card as it stands — including his edits — every turn.
      const roster = roomRoster(roomWork);
      if (!activeModel) return `${roster} Nothing is on the stage: they are starting something new here. Ask what they want to make; a new piece needs a NEW name, because the same name continues the old work. ${BRIEF_FIRST}`;
      const b = activeModel.brief;
      const head = `${view === 'gimp' ? 'Work' : 'Model'} on the stage: "${activeModel.name}"${activeModel.brief?.stand_in_for ? ` (a STAND-IN: Unreal's ${activeModel.brief.mannequin === 'manny' ? 'Manny' : 'Quinn'} for the character "${activeModel.brief.stand_in_for}"; its clips are that character's)` : activeModel.brief?.kind ? ` (a ${activeModel.brief.kind})` : ''} (${activeModel.built ? 'made' : 'not made yet'})`;
      if (!b) return `${roster} ${head} · no brief yet. ${BRIEF_FIRST}${activeModel.found?.length ? ` · pictures you found, on the card: ${activeModel.found.map((p) => p.file).join(', ')}` : ''}`;
      const status = b.status === 'agreed' ? 'brief AGREED by them' : `brief waiting for their agreement${b.edited_by_person ? ' — THEY EDITED IT, work from their version' : ''}. ${BRIEF_FIRST}`;
      const art = (activeModel.references?.length ? ` · their art in references/: ${activeModel.references.join(', ')}` : '')
        + (activeModel.found?.length ? ` · pictures you found, on the card: ${activeModel.found.map((p) => p.file).join(', ')}` : '')
        + (activeModel.clips?.length ? ` · ANIMATIONS, each with its own clip brief: ${activeModel.clips.map((c) => `"${c.clip}" (${c.status === 'agreed' ? `AGREED${c.made ? ', made' : ''}` : 'waiting for their agreement'}${c.edited_by_person ? ', THEY EDITED IT, work from their version' : ''}: ${c.fields.map((f) => `${f.label}: ${f.value}`).join('; ')})`).join(' · ')}` : '');
      const opt = activeModel.options;
      const waiting = !opt ? '' : opt.picked === undefined
        ? ` · OPTIONS ON THE STAGE waiting for their pick: ${opt.question} (${opt.items.map((o) => `"${o.label}"`).join(', ')})`
        : ` · THEY CHOSE "${opt.items[opt.picked]?.label}", which is the model now; the other versions are still there: ${opt.items.filter((_, i) => i !== opt.picked).map((o) => `"${o.label}"`).join(', ')}`;
      const finals = activeModel.finals?.length ? ` · marked final: ${groupFinals(activeModel.finals).map(({ item, files }) => files.length > 1 ? `${item.file} (${files.length} files: every size or version of it)` : item.file).join(', ')}` : '';
      const designs = (activeModel.versions?.length ?? 0) > 1 ? ` · designs on their tiles: ${activeModel.versions!.map((d, i) => `${String.fromCharCode(65 + i)} = ${d.name}`).join(', ')}${activeModel.main ? ` · THEIR MAIN DESIGN: ${activeModel.main}` : ''}` : '';
      return `${roster} ${head} · ${status}${art}${finals}${designs}${waiting}${folderContextLine(libraryFolders, activeModel.creative_id, libraryPlans)} · ${b.fields.map((f) => `${f.label}: ${f.value}`).join(' · ')}`;
    }
    if (view === 'brandkit') {
      const names = (storeKits() ?? []).map(k => `"${k.name}"${k.status === 'proposed' ? ' (proposed, waiting for them)' : ''}`).join(', ');
      return `Their kits: ${names || 'none yet'}.${openKit ? ` Open on the page: "${openKit.name}" [${openKit.id}].` : ''}`;
    }
    if (view === 'image') return mediaPanelLine('image', makerOf('image'), { size: imageSize });
    if (view === 'video') return mediaPanelLine('video', videoMaker, { seconds: videoDuration, aspect: videoAspect, resolution: videoResolution });
    if (view === 'voice') return mediaPanelLine('voice', voiceMaker, { voice: voiceName, language: voiceLanguage });
    return undefined;
  }, [view, activeModel, libraryFolders, libraryPlans, roomWork, openKit, kit, makerOf('image'), videoMaker, voiceMaker, voiceName, voiceLanguage, imageSize, videoDuration, videoAspect, videoResolution]);
  // The host makes the picture and posts it back here. We put it on the canvas
  // AND resolve whatever generation is awaiting (Ava's tool).
  useEffect(() => {
    const handler = (e: MessageEvent) => {
      const m = e.data as { type?: string; success?: boolean; dataUrl?: string; error?: string; model?: string };
      if (!m || m.type !== 'asset_forge_result' || !pendingImageRef.current) return;
      pendingImageRef.current = false;
      setImageGenerating(false);
      const ok = !!m.success && !!m.dataUrl;
      if (ok) { setImageSrc(m.dataUrl!); setDockOpen(false); } // image ready → slide the chat down, reveal it
      const resolveImg = imageResolverRef.current;
      if (resolveImg) {
        imageResolverRef.current = null;
        resolveImg(ok ? { ok: true, dataUrl: m.dataUrl, model: m.model } : { ok: false, error: m.error || 'Image generation failed' });
      }
    };
    window.addEventListener('message', handler);
    return () => window.removeEventListener('message', handler);
  }, []);

  // ── Video lane wiring ──
  // One video in flight → one parked resolver. runVideoGeneration posts to the
  // host and awaits `asset_forge_video_result`; the listener below fulfils it.
  type VideoOutcome = { ok: boolean; url?: string; error?: string };
  const videoResolverRef = useRef<((r: VideoOutcome) => void) | null>(null);
  const lastVideoTitleRef = useRef('Video'); // names the "Download a copy" file for the current clip
  // Submit a Wan 2.5 job to the host (POST + poll) and await the finished clip.
  // `resolution` is the exact route value ('720P' | '1080P'); duration is 5 | 10.
  const runVideoGeneration = (
    prompt: string, duration: string, aspect: string, resolution: string,
    // The design tool call this render is answering, when there is one. Sent so
    // the HOST can resolve the tool and save to the Library itself the moment
    // the clip lands - neither may depend on this component still holding the
    // resolver ref minutes later. See the note on the host handler.
    designRequestId?: string,
    // The name Ava gave it, for the Library. Absent = derived from the prompt.
    name?: string,
  ): Promise<VideoOutcome> => {
    return new Promise<VideoOutcome>((resolve) => {
      // Persist the finished clip to the local gallery before resolving, so every
      // caller (Ava's tool + the UI Generate button) saves it — video is costly
      // and used to evaporate on navigation. Lands in the Library's Video section.
      const title = name || deriveMediaTitle(prompt, 'Video');
      lastVideoTitleRef.current = title;
      // NO library save here any more. The host does it the moment the poll
      // finishes, because this ref is asked to survive minutes of waiting and
      // does not survive a remount - when it went, the clip played on the stage
      // and was never saved. Saving in both places would just duplicate the card.
      videoResolverRef.current = resolve;
      setVideoSrc(null);
      setVideoGenerating(true);
        post({ type: 'asset_forge_video', body: { prompt, duration: Number(duration), aspect, resolution }, designRequestId, title } as any);
    });
  };
  // The host runs submit+poll and posts the finished clip URL back. We drop it on
  // the stage AND resolve whatever generation is awaiting (the design tool).
  useEffect(() => {
    const handler = (e: MessageEvent) => {
      const m = e.data as { type?: string; success?: boolean; url?: string; error?: string };
      if (!m || m.type !== 'asset_forge_video_result') return;
      setVideoGenerating(false);
      const ok = !!m.success && !!m.url;
      if (ok) { setVideoSrc(m.url!); setDockOpen(false); } // clip ready → slide the chat down, reveal it
      const resolve = videoResolverRef.current;
      if (resolve) {
        videoResolverRef.current = null;
        resolve(ok ? { ok: true, url: m.url } : { ok: false, error: m.error || 'Video generation failed' });
      }
    };
    window.addEventListener('message', handler);
    return () => window.removeEventListener('message', handler);
  }, []);

  // ── Image lane wiring (mirror of runVideoGeneration) ──
  // Park a resolver + raise pendingImageRef, then post an asset_forge_generate
  // with matte:false and NO referenceImage (free-form, no armature, no matte).
  // The shared asset_forge_result listener above routes the result back here.
  const runImageGeneration = (prompt: string, size: string, name?: string): Promise<ImageOutcome> => {
    return new Promise<ImageOutcome>((resolve) => {
      // Auto-save to the local library on success, like video/voice — every caller
      // (Ava's tool + the UI Generate button) persists it into creative/images/.
      const title = name || deriveMediaTitle(prompt, 'Image');
      lastImageTitleRef.current = title;
      imageResolverRef.current = (r) => {
        if (r.ok && r.dataUrl) saveToLibrary(r.dataUrl, title, 'image', r.model);
        resolve(r);
      };
      pendingImageRef.current = true;
      setImageSrc(null);
      setImageGenerating(true);
      // Layer the active brand (style words + palette) onto the free-form prompt
      // — the active kit shapes everything the studio makes. Title stays off the
      // user's original words, above.
      const branded = withBrandDirection(prompt, { styleTags: kit.styleTags, palette: kit.palette });
      post({ type: 'asset_forge_generate', body: { prompt: branded, size, matte: false } } as any);
    });
  };

  // ── Voice lane wiring (mirror of runVideoGeneration — its OWN resolver, no
  // collision with image/video) ──
  // One voiceover in flight → one parked resolver. runVoiceGeneration posts to
  // the host and awaits `asset_forge_voice_result`; the listener below fulfils
  // it. Qwen3-TTS is synchronous host-side, so this returns in a few seconds.
  type VoiceOutcome = { ok: boolean; url?: string; error?: string };
  const voiceResolverRef = useRef<((r: VoiceOutcome) => void) | null>(null);
  const runVoiceGeneration = (
    script: string, voice: string, language: string,
    // The two delivery parameters the speech model actually reads. Undefined
    // means "leave it alone", which is not the same as sending a neutral
    // number — the default volume is 75, not 50.
    speechRate?: number, volume?: number,
    // The design tool call this read answers, when there is one. The host
    // resolves it directly — see the note below.
    designRequestId?: string,
    // The name Ava gave it, for the Library. Absent = derived from the script.
    name?: string,
    // MiniMax only.
    emotion?: string,
  ): Promise<VoiceOutcome> => {
    return new Promise<VoiceOutcome>((resolve) => {
      // NO Library save here — same reason as video. This ref is read AFTER the
      // stage has already updated, so when it is gone (a remount) the read plays
      // and is silently never saved. The host saves it and answers the design
      // tool; TTS is synchronous so the window is small, but it is the identical
      // bug that lost a clip today.
      voiceResolverRef.current = resolve;
      setVoiceSrc(null);
      setVoiceGenerating(true);
      post({
        type: 'asset_forge_voice',
        body: { text: script, voice, language_type: language, speech_rate: speechRate, volume, emotion },
        designRequestId, title: name || deriveVoiceTitle(script),
      } as any);
    });
  };
  // The host synthesises and posts the finished audio URL back. We drop it on the
  // waveform stage AND resolve whatever generation is awaiting (the design tool).
  useEffect(() => {
    const handler = (e: MessageEvent) => {
      const m = e.data as { type?: string; success?: boolean; url?: string; error?: string };
      if (!m || m.type !== 'asset_forge_voice_result') return;
      setVoiceGenerating(false);
      const ok = !!m.success && !!m.url;
      if (ok) { setVoiceSrc(m.url!); setDockOpen(false); } // audio ready → slide the chat down, reveal it
      const resolve = voiceResolverRef.current;
      if (resolve) {
        voiceResolverRef.current = null;
        resolve(ok ? { ok: true, url: m.url } : { ok: false, error: m.error || 'Voice generation failed' });
      }
    };
    window.addEventListener('message', handler);
    return () => window.removeEventListener('message', handler);
  }, []);

  // Save an image to the local creative library. WebP-compress it first — lossless
  // (q1.0, alpha-safe) for icons/flat art, high-quality lossy (q0.9) for photos —
  // then hand the host the smaller bytes. toWebp falls back to the original on any
  // failure, so a save never breaks. Tagged with the active view's design type
  // (icon / image / logo / …) so the Library sorts it into the bucket it was made
  // in. Defaults to the current canvas — every save happens while its lane is active.
  // `aiModel` is the model that generated it (from the host's result), for the
  // making record. Every picture saved here was generated.
  const saveToLibrary = async (dataUrl: string, title: string, designType: ViewId = view, aiModel?: string) => {
    const encoded = await toWebp(dataUrl, designType === 'image' ? 0.9 : 1.0);
    const ext = encoded.startsWith('data:image/webp') ? 'webp' : 'png';
    post({ type: 'save_creative_to_disk', url: encoded, filename: `${title}.${ext}`, assetType: 'image', designType, prompt: title, origin: 'generated', aiModel } as any);
  };
  // Media (video / voiceover) save straight to the local creative gallery — no
  // saveMediaToLibrary lived here and is gone: both callers (video and voice)
  // now save HOST-side, because a save posted from the canvas hung off a
  // resolver ref that does not survive a remount — which is how a rendered clip
  // came to play on the stage and never reach the Library. The host holds the
  // url, the prompt and the title, so it saves them itself.
  // "Download a copy" — export a generated asset (data: or remote URL) to a
  // location the user picks. Library-save is automatic; this button is only for
  // getting a copy out to disk. The host decodes/fetches and pops a Save dialog.
  const saveAssetCopy = (url: string, filename: string) => {
    post({ type: 'save_asset_copy', url, filename } as any);
  };

  // ── Design Architect tool bridge ──────────────────────────────────────────
  // Ava's design_* tools post a `design_tool` command (via the host); we run it
  // against this canvas using the same code the UI uses, then reply. Held in a
  // ref reassigned every render so it always closes over fresh state.
  const cmdHandlerRef = useRef<(m: { requestId: string; command: string; args: Record<string, unknown> }) => void>(() => {});
  cmdHandlerRef.current = async (m) => {
    const reply = (ok: boolean, data?: unknown, error?: string) =>
      post({ type: 'design_tool_result', requestId: m.requestId, ok, data, error } as any);
    const args = m.args || {};
    try {
      if (m.command === 'brand_kit') {
        // Everything else in design_brand_kit goes straight to the store. Assigning
        // what's on the canvas is the one action only the canvas can do.
        const targetId = typeof args.kit_id === 'string' ? args.kit_id : undefined;
        const find = (id?: string): BrandKit => (id ? loadKits().find(k => k.id === id) : undefined) ?? (args.kit as BrandKit | undefined) ?? activeKit();
        {
          const slot = (['primary', 'mark', 'light', 'dark'] as const).find(s => s === args.slot) ?? 'primary';
          const asset = imageSrc;
          if (!asset) { reply(false, undefined, 'There is no picture on the canvas to use. Make one in the Image room first. A logo made in the GIMP room is saved to a kit from there instead.'); return; }
          const target = find(targetId);
          const next: BrandKit = { ...target, logo: { ...(target.logo ?? {}), [slot]: asset } };
          upsertKit(next);
          if (next.id === activeKit().id) setKit(next);
          reply(true, { name: next.name, slot });
        }
        return;
      }
      if (m.command === 'generate_video') {
        // The name Ava suggested for it (29 Nov 2026); without one, the old derived name.
        const name = typeof args.name === 'string' && args.name.trim() ? args.name.replace(/\s+/g, ' ').trim().slice(0, 80) : undefined;
        const prompt = typeof args.prompt === 'string' ? args.prompt.trim() : '';
        if (!prompt) { reply(false, undefined, 'A prompt is required to generate a video.'); return; }
        setView('video');
        // Her length goes through as asked: one that is too long for the maker
        // comes back refused, with the reason, instead of being cut and charged.
        const asked = Number(args.duration);
        const dur = String(Number.isFinite(asked) && asked > 0 ? Math.round(asked) : Number(videoDuration));
        setVideoDuration(String(fitClipLength(videoMaker, Number(dur))));
        // Aspect + resolution both go to Wan (mapped to its `size` param
        // server-side), so 9:16 genuinely renders vertical.
        const asp = typeof args.aspect === 'string' && ['16:9', '9:16', '1:1'].includes(args.aspect) ? args.aspect : videoAspect;
        setVideoAspect(asp);
        const resArg = typeof args.resolution === 'string' && args.resolution.includes('1080') ? '1080p'
          : typeof args.resolution === 'string' && args.resolution.includes('720') ? '720p'
          : videoResolution;
        setVideoResolution(resArg);
        const wanRes = resArg === '1080p' ? '1080P' : '720P'; // route: '480P' | '720P' | '1080P'
        const out = await runVideoGeneration(prompt, dur, asp, wanRes, m.requestId, name);
        if (out.ok) reply(true, { duration: Number(dur) });
        else reply(false, undefined, out.error || 'Video generation failed.');
        return;
      }
      if (m.command === 'generate_image') {
        // The name Ava suggested for it (29 Nov 2026); without one, the old derived name.
        const name = typeof args.name === 'string' && args.name.trim() ? args.name.replace(/\s+/g, ' ').trim().slice(0, 80) : undefined;
        const prompt = typeof args.prompt === 'string' ? args.prompt.trim() : '';
        if (!prompt) { reply(false, undefined, 'A prompt is required to generate an image.'); return; }
        setView('image');
        const size = pictureSize(args.size, imageSize);
        setImageSize(size);
        const out = await runImageGeneration(prompt, size, name);
        if (out.ok) reply(true, {});
        else reply(false, undefined, out.error || 'Image generation failed.');
        return;
      }
      if (m.command === 'generate_voice') {
        // The name Ava suggested for it (29 Nov 2026); without one, the old derived name.
        const name = typeof args.name === 'string' && args.name.trim() ? args.name.replace(/\s+/g, ' ').trim().slice(0, 80) : undefined;
        const script = typeof args.script === 'string' ? args.script.trim() : '';
        if (!script) { reply(false, undefined, 'A script is required to generate a voiceover.'); return; }
        setView('voice');
        // Sync the inspector to what she's voicing (voice + spoken language).
        const picked = typeof args.voice === 'string' ? studioVoice(voiceMaker, args.voice) : null;
        const voice = picked?.id ?? voiceName;
        setVoiceName(voice);
        setVoiceUsed(studioVoice(voiceMaker, voice)?.name ?? voice); // freeze the voice shown in the player
        setVoiceTitle(name || deriveVoiceTitle(script)); // her name for it, or one from its script
        setVoiceScript(script);                  // and keep the words themselves
        const language = typeof args.language === 'string' && args.language.trim() ? args.language.trim() : voiceLanguage;
        setVoiceLanguage(language);
        // Ava's own numbers WIN; the dials are the fallback, so a read she has
        // not directed follows the panel instead of ignoring it, and two things
        // never steer one control at once.
        const rate = typeof args.speech_rate === 'number' ? args.speech_rate : voiceSpeechRate(voiceSpeed);
        const vol = typeof args.volume === 'number' ? args.volume : voiceVolume(voiceLoudness);
        const emotion = typeof args.emotion === 'string' && args.emotion.trim() ? args.emotion.trim() : undefined;
        const out = await runVoiceGeneration(script, voice, language, rate, vol, m.requestId, name, emotion);
        if (out.ok) reply(true, { voice });
        else reply(false, undefined, out.error || 'Voice generation failed.');
        return;
      }
      reply(false, undefined, `Unknown design command: ${m.command}`);
    } catch (e) {
      reply(false, undefined, e instanceof Error ? e.message : 'Design command failed');
    }
  };
  useEffect(() => {
    const onMsg = (e: MessageEvent) => {
      const m = e.data as { type?: string; requestId?: string; command?: string; args?: Record<string, unknown> };
      if (m?.type === 'design_tool' && m.requestId && m.command) {
        cmdHandlerRef.current({ requestId: m.requestId, command: m.command, args: m.args ?? {} });
      }
    };
    window.addEventListener('message', onMsg);
    return () => window.removeEventListener('message', onMsg);
  }, []);

  return (
    <div className="flex flex-1 min-h-0 overflow-hidden">
      {/* LEFT RAIL — the three areas, permanently separate */}
      <nav className="w-[220px] shrink-0 border-r border-[var(--border-card)] flex flex-col p-3 overflow-y-auto">
        {DESIGN_GROUPS.map(g => (
          <div key={g.label} className="mb-3.5">
            <div className="flex items-center gap-1.5 px-2.5 pb-1.5 text-[10px] tracking-[1.4px] uppercase font-semibold" style={{ color: g.accent }}>
              <span className="w-[3px] h-3 rounded" style={{ background: g.accent }} />{tt(g.labelKey, g.label)}
            </div>
            {g.items.map(it => {
              const on = view === it.id;
              // Badged items aren't built yet, and these lanes can't run without
              // a key — inactive so the nav never implies something works
              // when it doesn't.
              const keyless = needsKey(it.id);
              const disabled = !!it.badge || keyless;
              return (
                <button key={it.id} onClick={disabled ? undefined : () => setView(it.id)} disabled={disabled}
                  title={keyless ? t('dash.studio.needs_key_tip') : undefined}
                  className={`flex items-center gap-2 w-full px-2.5 py-[7px] rounded-lg text-[12.5px] text-left border ${
                    disabled ? 'opacity-45 cursor-default border-transparent bg-transparent text-[var(--text-secondary)] font-light'
                    : on ? 'cursor-pointer border-[var(--accent)]/40 bg-[var(--accent)]/12 text-[var(--accent)] font-normal'
                    : 'cursor-pointer border-transparent bg-transparent text-[var(--text-secondary)] font-light hover:text-[var(--text-primary)]'
                  }`}>
                  {it.id === 'model' ? tt('dash.studio.asset.model_both', 'Blender (Headless/MCP)') : tt('dash.studio.asset.' + it.id, it.label)}
                  {it.badge && <span className="ml-auto text-[9px] tracking-wider text-[var(--text-muted)] border border-[var(--border-card)] px-1.5 rounded-full">{tt('dash.studio.soon', it.badge)}</span>}
                  {!it.badge && keyless && <span className="ml-auto text-[9px] tracking-wider text-[var(--text-muted)] border border-[var(--border-card)] px-1.5 rounded-full whitespace-nowrap">{t('dash.studio.needs_key')}</span>}
                </button>
              );
            })}
          </div>
        ))}
        <div className="mt-auto border-t border-[var(--border-card)] pt-2">
          <button onClick={() => setView('brandkit')}
            className={`flex items-center gap-2 w-full px-2.5 py-[7px] rounded-lg text-[12.5px] text-left cursor-pointer border ${
              view === 'brandkit' ? 'border-[var(--accent)]/40 bg-[var(--accent)]/12 text-[var(--accent)]' : 'border-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}>
            Brand Kit
            <span className="ml-auto flex gap-[3px]">
              <span className="w-[9px] h-[9px] rounded-full" style={{ background: kit.palette.primary }} />
              <span className="w-[9px] h-[9px] rounded-full" style={{ background: kit.palette.accent }} />
            </span>
          </button>
        </div>
      </nav>

      {/* CENTRE — the stage. The designer dock OVERLAYS the lower part when
          expanded (the canvas stays full-size behind it); relative anchors it.
          paddingBottom reserves room for the collapsed dock so the canvas
          content never hides behind the static composer. */}
      <div className="flex-1 flex flex-col min-w-0 relative" style={{ paddingBottom: DOCK_COLLAPSED }}>
        {/* TOP BAR — the model dropdown, always visible. */}
        <div className="flex items-center gap-3 px-6 py-2 border-b border-[var(--border-card)] shrink-0">
          <ModelSelector
            models={designModelState?.models ?? []}
            activeModel={designModelState?.activeModel ?? null}
            needsSetup={designModelState?.needsSetup ?? false}
            onSwitch={(id) => onSwitchDesignModel?.(id)}
            onOpenDashboard={() => {}}
          />
          <div className="flex-1" />
        </div>
        {view === 'video' ? (
          <div className="flex-1 min-h-0 px-6 py-5 flex flex-col overflow-hidden">
            <div className="mb-3.5">
              <h2 className="text-[17px] font-normal text-[var(--text-primary)]">{tt('dash.studio.video.title', 'Video')}</h2>
              <p className="text-[12px] text-[var(--text-muted)] mt-0.5">{tt('dash.studio.video.subtitle', 'Describe a shot — Ava generates a short clip and it plays in this bespoke stage.')}</p>
            </div>
            <VideoStage durationSec={Number(videoDuration)} src={videoSrc ?? undefined} generating={videoGenerating} onDownload={videoSrc ? () => saveAssetCopy(videoSrc, `${lastVideoTitleRef.current || 'video'}.mp4`) : undefined} />
          </div>
        ) : view === 'voice' ? (
          <div className="flex-1 min-h-0 px-6 py-5 flex flex-col overflow-hidden">
            <div className="mb-3.5">
              <h2 className="text-[17px] font-normal text-[var(--text-primary)]">{tt('dash.studio.voice.title', 'Voiceover')}</h2>
              <p className="text-[12px] text-[var(--text-muted)] mt-0.5">{tt('dash.studio.voice.subtitle', 'Talk to Ava — she writes the read, directs the delivery, and voices it as a waveform you can scrub.')}</p>
            </div>
            <WaveformPlayer voiceName={voiceUsed || (studioVoice(voiceMaker, voiceName)?.name ?? voiceName)} title={voiceTitle} durationSec={8} src={voiceSrc ?? undefined} generating={voiceGenerating} onDownload={voiceSrc ? () => saveAssetCopy(voiceSrc, `${voiceTitle || 'voiceover'}.mp3`) : undefined} />
          </div>
        ) : view === 'image' ? (
          <div className="flex-1 min-h-0 px-6 py-5 flex flex-col overflow-hidden">
            <div className="mb-3.5">
              <h2 className="text-[17px] font-normal text-[var(--text-primary)]">{tt('dash.studio.image.title', 'Image')}</h2>
              <p className="text-[12px] text-[var(--text-muted)] mt-0.5">{tt('dash.studio.image.subtitle', 'Free-form — a hero shot, illustration, background or scene. Describe it; Ava composes it and it appears here.')}</p>
            </div>
            <div className="flex-1 min-h-[240px] rounded-xl border border-[var(--border-card)] flex items-center justify-center relative overflow-hidden" style={{ background: 'radial-gradient(120% 120% at 50% 30%, #171021, #0c0814)' }}>
              {imageSrc && <img src={imageSrc} alt={tt('dash.studio.generated_image','Generated image')} className="max-w-full max-h-full object-contain" />}
              {!imageSrc && !imageGenerating && (
                <div className="flex flex-col items-center gap-2.5 text-center px-8 pointer-events-none">
                  <svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="var(--accent)" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <rect x="3" y="3" width="18" height="18" rx="2" /><circle cx="9" cy="9" r="2" /><path d="m21 15-3.5-3.5a2 2 0 0 0-3 0L5 21" />
                  </svg>
                  <div className="text-[13.5px] text-[var(--text-secondary)]">{tt('ext.studio.image_empty','Your image will appear here')}</div>
                  <div className="text-[12px] text-[var(--text-muted)] max-w-[320px] leading-relaxed">{tt('ext.studio.image_empty_hint','Describe it — Ava composes it and it appears here.')}</div>
                </div>
              )}
              {imageGenerating && (
                <div className="absolute inset-0 flex flex-col items-center justify-center gap-3" style={{ background: 'rgba(12,8,20,0.74)', backdropFilter: 'blur(2px)' }}>
                  <div className="w-[26px] h-[26px] rounded-full border-2 border-[var(--border-card)] border-t-[var(--accent)] animate-spin" />
                  <div className="text-[12.5px] text-[var(--text-secondary)]">Composing your image…</div>
                </div>
              )}
            </div>
            {imageSrc && (
              <div className="flex justify-end mt-3">
                <button type="button" onClick={() => saveAssetCopy(imageSrc, `${lastImageTitleRef.current || 'image'}.${imageSrc.startsWith('data:image/webp') ? 'webp' : 'png'}`)} title={tt('ext.studio.download_copy','Download a copy')} aria-label={tt('ext.studio.download_copy','Download a copy')}
                  style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '7px 14px', borderRadius: 8, cursor: 'pointer', fontSize: 12, fontWeight: 600, border: '1px solid color-mix(in srgb, var(--accent) 40%, transparent)', background: 'color-mix(in srgb, var(--accent) 12%, transparent)', color: 'var(--accent)' }}>
                  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 3v12" /><path d="m7 10 5 5 5-5" /><path d="M5 21h14" /></svg>
                  Download
                </button>
              </div>
            )}
          </div>
        ) : view === 'model' ? (
          <ModelRoom key="blender" tool="blender" startFresh={pieceStart} busy={designBusy} onActiveModel={setActiveModel} onRoster={setRoomWork} />
        ) : view === 'gimp' ? (
          <ModelRoom key="gimp" tool="gimp" startFresh={pieceStart} busy={designBusy} onActiveModel={setActiveModel} onRoster={setRoomWork} />
        ) : view === 'brandkit' ? (
          <BrandKitsPage actions={kitActions} onOpenKit={setOpenKit} />
        ) : null}

        {/* DESIGN ARCHITECT DOCK — bottom-anchored. The composer stays STATIC at
            the bottom while the conversation slides UP above it: the dock grows
            upward (height animates COLLAPSED ⇄ 58%), so the composer never moves.
            Auto: slides up when you focus the composer to type, slides down when
            a piece finishes generating. The height transition IS the slide. */}
        <div data-design-dock
          className="absolute left-0 right-0 bottom-0 z-30 flex flex-col overflow-hidden transition-[height] duration-300 ease-out"
          style={{ height: dockOpen ? '58%' : DOCK_COLLAPSED, background: 'rgba(13,9,22,0.97)' }}
        >
          {/* one clean expand/hide handle, just above the static composer */}
          <div className="shrink-0 flex justify-center pt-1.5 pb-1 border-t border-[var(--accent)]/25">
            <button onClick={() => setDockOpen(v => !v)}
              className={`flex items-center gap-1.5 px-3 py-1 rounded-full border text-[11px] transition ${unread && !dockOpen ? 'border-[var(--accent)] text-[var(--accent)]' : 'border-[var(--border-card)] text-[var(--text-muted)] hover:text-[var(--text-secondary)]'}`}
              style={{ background: 'rgba(13,9,22,0.92)' }}>
              <span className="w-[14px] h-[14px] rounded-full overflow-hidden inline-flex items-center justify-center text-[8px] font-semibold text-white" style={{ background: 'linear-gradient(135deg, var(--accent), #6366f1)' }}>
                {avaAvatarUri ? <img src={avaAvatarUri} alt="" className="w-full h-full object-cover" onError={e => { (e.currentTarget as HTMLImageElement).style.display = 'none'; }} /> : 'A'}
              </span>
              {unread && !dockOpen ? 'Ava replied' : 'Design Architect'}
              {unread && !dockOpen && <span className="w-[6px] h-[6px] rounded-full animate-pulse" style={{ background: 'var(--accent)' }} aria-hidden="true" />}
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ transform: dockOpen ? 'rotate(180deg)' : 'none' }} aria-hidden="true"><polyline points="18 15 12 9 6 15" /></svg>
            </button>
          </div>
          {/* messages (flex-1) sit above the composer, which is pinned to the
              bottom. renderConv keeps them mounted through the slide-down so the
              collapse animates too — justify-end keeps the composer flush at the
              bottom when collapsed (no dead space below it). */}
          <div className="flex-1 min-h-0 overflow-hidden flex flex-col justify-end">
            <Chat
              lane="design"
              designRoom={designRoom}
              designPanel={designPanel}
              isActive
              hideHeader
              hideMessages={!renderConv}
              onRegisterDispatch={onRegisterDesignChatDispatch ?? (() => {})}
              onComposerFocus={() => setDockOpen(true)}
              suppressAutoFocus
              onActivity={() => { if (!dockOpenRef.current) setUnread(true); }}
              onBusyChange={setDesignBusy}
              userName={userName ?? null}
              userAvatarUrl={userAvatarUrl ?? null}
            />
          </div>
        </div>
      </div>

      {/* RIGHT RAIL — the inspector (video lane) */}
      {view === 'video' && (
        <aside className="w-[320px] shrink-0 border-l border-[var(--border-card)] flex flex-col min-h-0">
          <div className="flex-1 overflow-y-auto p-4 flex flex-col gap-[18px]">
            <Section title={tt('dash.studio.output', 'Output')}>
              <MadeWith maker={videoMaker} keys={makerKeys}
                cost={t('dash.studio.cost.clip', { price: clipCost(videoMaker, Number(videoDuration), videoResolution), seconds: videoDuration })}
                onChoose={(m) => chooseMaker('video', m)} />
              <div className="flex items-center justify-between text-[12px] text-[var(--text-secondary)] py-[5px]">
                <span>{tt('dash.studio.video.duration', 'Duration')}</span>
                <Select size="sm" className="w-[118px]" value={videoDuration} onChange={v => setVideoDuration(v)}
                  options={clipLengths(videoMaker, Number(videoDuration)).map(secs => ({ value: String(secs), label: `${secs}s` }))} />
              </div>
              <div className="flex items-center justify-between text-[12px] text-[var(--text-secondary)] py-[5px]">
                <span>{tt('dash.studio.video.aspect', 'Aspect ratio')}</span>
                <Select size="sm" className="w-[118px]" value={videoAspect} onChange={v => setVideoAspect(v)}
                  options={[{ value: '16:9', label: '16:9' }, { value: '9:16', label: '9:16' }, { value: '1:1', label: '1:1' }]} />
              </div>
              <div className="flex items-center justify-between text-[12px] text-[var(--text-secondary)] py-[5px]">
                <span>{tt('dash.studio.video.resolution', 'Resolution')}</span>
                <Select size="sm" className="w-[118px]" value={videoResolution} onChange={v => setVideoResolution(v)}
                  options={clipResolutions(videoMaker)} />
              </div>
            </Section>

            <p className="text-[10.5px] text-[var(--text-muted)] m-0">{tt('dash.studio.video.hint', 'Talk to Ava — she directs the shot and generates it.')}</p>
          </div>
        </aside>
      )}

      {/* RIGHT RAIL — the inspector (voice lane) */}
      {view === 'voice' && (
        <aside className="w-[320px] shrink-0 border-l border-[var(--border-card)] flex flex-col min-h-0">
          <div className="flex-1 overflow-y-auto p-4 flex flex-col gap-[18px]">
            <Section title={tt('dash.studio.voice.voice', 'Voice')}>
              <MadeWith maker={voiceMaker} keys={makerKeys} cost={t('dash.studio.cost.voice', { price: voiceCost(voiceMaker) })}
                onChoose={(m) => chooseMaker('voice', m)} />
              <div className="flex items-center justify-between text-[12px] text-[var(--text-secondary)] py-[5px]">
                <span>{tt('dash.studio.voice.language', 'Language')}</span>
                <Select size="sm" className="w-[150px]" value={voiceLanguage} onChange={v => { setVoiceLanguage(v); setVoiceName(voiceForLanguage(voiceMaker, voiceName, v)); }}
                  options={studioLanguages(voiceMaker, voiceLanguage).map(l => ({ value: l, label: l }))} />
              </div>
              <div className="mt-2"><VoicePicker maker={voiceMaker} language={voiceLanguage} value={voiceName} onChange={setVoiceName} /></div>
              <p className="text-[10.5px] text-[var(--text-muted)] mt-2">{t('dash.studio.voice.about')}</p>
            </Section>

            {/* Delivery — the two controls that are REAL.
                There was an Emotion dial here, and both dials were turned into
                an English sentence and sent as `instructions`. That worked on
                qwen3-tts-instruct-flash. Qwen retired it, and the replacement
                accepts `instructions` and ignores them — so both dials silently
                did nothing, which teaches people the whole panel is decorative.
                Emotion is gone rather than relabelled: tone has no numeric
                equivalent here, and comes from the VOICE above. Pace and volume
                map to measured numeric parameters. See core/creative. */}
            {/* What she actually said, beside the waveform of her saying it.
                A TRANSCRIPT, not an input: the operator cuts this audio by hand
                and wants the words next to it, selectable. The IDE shipped this
                as a read-only <textarea> whose placeholder invited typing and
                then ignored it; neither surface does that now. */}
            <Section title={tt('dash.studio.voice.script', 'Script')}>
              <div className={`w-full min-h-[56px] px-3 py-[9px] rounded-lg text-[12px] leading-[1.5] bg-[var(--bg-input)] border border-[var(--border-card)] whitespace-pre-wrap break-words select-text ${voiceScript ? 'text-[var(--text-primary)]' : 'text-[var(--text-muted)] italic'}`}>
                {voiceScript || tt('dash.studio.voice.script_empty', 'Nothing voiced yet.')}
              </div>
            </Section>

            <Section title={tt('dash.studio.voice.delivery', 'Delivery')}>
              <div className="flex items-center justify-between text-[12px] text-[var(--text-secondary)] py-[5px]">
                <span>{tt('dash.studio.voice.pace', 'Pace')}</span>
                <Select size="sm" className="w-[150px]" value={voiceSpeed} onChange={v => setVoiceSpeed(v)}
                  options={TTS_VOICE_SPEEDS.map(v => ({ value: v, label: tt(`dash.studio.voice.pace_${v}`, v) }))} />
              </div>
              <div className="flex items-center justify-between text-[12px] text-[var(--text-secondary)] py-[5px]">
                <span>{tt('dash.studio.voice.volume', 'Volume')}</span>
                <Select size="sm" className="w-[150px]" value={voiceLoudness} onChange={v => setVoiceLoudness(v)}
                  options={TTS_VOICE_VOLUMES.map(v => ({ value: v, label: tt(`dash.studio.voice.vol_${v}`, v) }))} />
              </div>
            </Section>

            <p className="text-[10.5px] text-[var(--text-muted)] m-0">{tt('dash.studio.voice.foot', 'Talk to Ava — she writes the read, directs the delivery, and voices it.')}</p>
          </div>
        </aside>
      )}

      {/* RIGHT RAIL — the inspector (image lane) */}
      {view === 'image' && (
        <aside className="w-[320px] shrink-0 border-l border-[var(--border-card)] flex flex-col min-h-0">
          <div className="flex-1 overflow-y-auto p-4 flex flex-col gap-[18px]">
            <Section title={tt('dash.studio.output', 'Output')}>
              <MadeWith maker={makerOf('image')} keys={makerKeys} cost={t('dash.studio.cost.picture', { price: pictureCost(makerOf('image')) })}
                onChoose={(m) => chooseMaker('image', m)} />
              <div className="flex items-center justify-between text-[12px] text-[var(--text-secondary)] py-[5px]">
                <span>{tt('dash.studio.image.size', 'Size')}</span>
                <Select size="sm" className="w-[130px]" value={imageSize} onChange={v => setImageSize(v)}
                  options={PICTURE_SIZES.map((value, i) => ({ value, label: [t('dash.studio.image.square'), '16:9', '9:16'][i] }))} />
              </div>
            </Section>

            <p className="text-[10.5px] text-[var(--text-muted)] m-0">{tt('dash.studio.image.hint', 'Talk to Ava — she composes the image and renders it.')}</p>
          </div>
        </aside>
      )}

    </div>
  );
}
