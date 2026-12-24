import { t } from '../i18n';
import { dueLessons, warmUpLesson } from '@ava/core/learning';

/**
 * One quiet line on a course: what is worth another look, and a way to do it.
 * No counts, no dates, no streaks. Only for courses they are doing or have
 * finished: one they paused is left in peace. The extension and the IDE each
 * have this same file.
 */
export function WorthALook({ course, onWarmUp }: {
  course: { status: string; modules?: Array<{ lessons?: unknown[] }> };
  onWarmUp: () => void;
}) {
  if (course.status !== 'active' && course.status !== 'completed') return null;
  const due = dueLessons(course).map((d) => d.lesson.title);
  if (due.length === 0) return null;
  const names = due.slice(0, 2).join(', ') + (due.length > 2 ? ` +${due.length - 2}` : '');
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '2px 10px', marginTop: 8, fontSize: 11, lineHeight: 1.6 }}>
      <span style={{ color: '#7f849c' }}>{t('learning.courses.worth_look', { lessons: names })}</span>
      {warmUpLesson(course).steps.length > 0 && (
        <button
          type="button"
          onClick={(e) => { e.stopPropagation(); onWarmUp(); }}
          onKeyDown={(e) => e.stopPropagation()}
          style={{ background: 'transparent', border: 'none', padding: 0, fontSize: 11, fontWeight: 600, color: 'var(--accent)', cursor: 'pointer' }}
        >
          {t('learning.courses.warm_up')}
        </button>
      )}
    </div>
  );
}
