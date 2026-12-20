import type { ToolCallDisplay } from '../types/messages';
import { t, useLocale } from '../i18n';
import { useVSCodeApi } from '../hooks/useVSCodeApi';

/**
 * The sidebar's hand-off to the Creative Studio (open_design_studio). The Studio
 * is on the dashboard, so the button opens the dashboard there, in the right
 * room, with the request as the first message. Mirror of OpenBrainstormRoomCard.
 */
export function OpenDesignStudioCard({ toolCall }: { toolCall: ToolCallDisplay }) {
  useLocale();
  const { postMessage } = useVSCodeApi();
  let room: string | undefined;
  let primer: string | undefined;
  try { const a = JSON.parse(toolCall.arguments); room = a?.room; primer = a?.primer; } catch { /* no args */ }

  return (
    <div className="rounded-xl p-3" style={{ border: '1px solid rgba(168, 85, 247, 0.3)', background: 'rgba(168, 85, 247, 0.06)' }}>
      <div className="mb-1 flex items-center gap-2">
        <span aria-hidden style={{ color: '#a855f7' }}>✦</span>
        <span className="text-[12px] font-semibold" style={{ color: '#cdd6f4' }}>{t('studio.handoff.title')}</span>
      </div>
      <p className="mb-2.5 text-[11px] leading-relaxed" style={{ color: '#a6adc8' }}>{t('studio.handoff.body')}</p>
      <button
        type="button"
        onClick={() => postMessage({ type: 'open_dashboard_page', page: 'creative-studio', room, primer: primer?.trim() || undefined })}
        className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[11px] font-medium text-white"
        style={{ background: '#a855f7', border: 'none', cursor: 'pointer' }}
      >
        {t('studio.handoff.button')} <span aria-hidden>→</span>
      </button>
    </div>
  );
}
