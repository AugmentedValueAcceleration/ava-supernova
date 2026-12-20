import type { ToolCallDisplay } from '../../types/messages';
import { t, useLocale } from '../../i18n';
import { Icon } from '../../components/Icon';
import { openStudioWith } from '../../lib/studio-handoff';

/**
 * Handoff card to the Creative Studio, in the main chat and the Learning room.
 * Ava calls open_design_studio when they want something made, or a lesson needs
 * an asset; this is the button it promises. Until 20 Dec 2026 the tool said a
 * button was shown and nothing drew one.
 */
export function OpenDesignStudioCard({ toolCall }: { toolCall: ToolCallDisplay }) {
  useLocale();
  let room: string | undefined;
  let primer: string | undefined;
  try { const a = JSON.parse(toolCall.arguments); room = a?.room; primer = a?.primer; } catch { /* no args */ }

  return (
    <div className="rounded-xl border border-[var(--accent)]/30 bg-[var(--accent)]/[0.06] p-3.5">
      <div className="mb-1 flex items-center gap-2">
        <span className="text-[var(--accent)]" aria-hidden><Icon.palette size={15} /></span>
        <span className="text-[13px] font-semibold text-[var(--text-primary)]">{t('studio.handoff.title')}</span>
      </div>
      <p className="mb-3 text-[11px] leading-relaxed text-[var(--text-muted)]">{t('studio.handoff.body')}</p>
      <button
        type="button"
        onClick={() => openStudioWith(room, primer)}
        className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent)] px-3.5 py-2 text-[12px] font-medium text-white transition hover:opacity-90"
      >
        {t('studio.handoff.button')}
        <Icon.next size={14} />
      </button>
    </div>
  );
}
