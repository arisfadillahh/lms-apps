import type { LessonTemplateRecord } from '@/lib/dao/lessonTemplatesDao';
import { normalizeSlideUrl } from '@/lib/slides';

/**
 * Resolve the example project URL shown to Coaches.
 *
 * Weekly class_lessons keep a class-scoped snapshot in coach_example_url,
 * while the curriculum template stores example_url. Prefer the snapshot when
 * it is present, then fall back to the template for older/incomplete rows.
 */
export function resolveCoachExampleUrl(
  classLessonUrl: string | null | undefined,
  templateUrl: string | null | undefined,
): string | null {
  const snapshotUrl = classLessonUrl?.trim();
  if (snapshotUrl) return snapshotUrl;

  const fallbackUrl = templateUrl?.trim();
  return fallbackUrl || null;
}

export function resolveCoachSlideUrl(
  templateUrl: string | null | undefined,
  classLessonUrl: string | null | undefined,
): string | null {
  for (const candidate of [templateUrl, classLessonUrl]) {
    const url = normalizeSlideUrl(candidate);
    if (url && /^https?:\/\//i.test(url)) return url;
  }

  return null;
}

type LessonOrder = Pick<LessonTemplateRecord, 'block_id' | 'order_index' | 'is_archived' | 'archived_at'>;

export function resolveCoachLessonOrder(lesson: LessonOrder, blockLessons: readonly LessonOrder[]): number {
  // Legacy copies reserved positions starting at 1000 to avoid colliding
  // with the active plan. Use their original position within the archived plan.
  if (!lesson.is_archived || lesson.order_index < 1000) return lesson.order_index;

  return 1 + blockLessons.filter(candidate =>
    candidate.is_archived
    && candidate.block_id === lesson.block_id
    && candidate.archived_at === lesson.archived_at
    && candidate.order_index >= 1000
    && candidate.order_index < lesson.order_index
  ).length;
}
