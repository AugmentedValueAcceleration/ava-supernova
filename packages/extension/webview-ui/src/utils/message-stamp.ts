// A chat message's time WITH its day (30 Nov 2026, his ask): "15:00 30 Nov".
// 24-hour time, then the day and the month in the app's language. Same in the
// extension's two chats and the IDE, so a conversation from yesterday no
// longer reads as if it happened today.

export function messageStamp(ts: number | undefined, locale: string): string {
  if (!ts) return '';
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  let month: string;
  try { month = d.toLocaleDateString(locale || 'en', { month: 'short' }); } catch { month = d.toLocaleDateString('en', { month: 'short' }); }
  return `${pad(d.getHours())}:${pad(d.getMinutes())} ${d.getDate()} ${month}`;
}
