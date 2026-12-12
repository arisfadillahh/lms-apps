import type { LessonTemplateRecord } from '@/lib/dao/lessonTemplatesDao';
import { getSlideLink } from '@/lib/slides';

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
    const url = getSlideLink(candidate);
    if (url && /^https?:\/\//i.test(url)) return url;
  }

  return null;
}

export type ClassLessonContent = {
  title: string;
  summary: string | null;
  slide_url: string | null;
  coach_example_url: string | null;
  coach_example_storage_path: string | null;
  make_up_instructions: string | null;
};

export function classLessonTopic(title: string): string {
  return title.trim().replace(/(?:\s*\(Part \d+\))+$/i, '');
}

export function resolveClassLessonPreview(lesson: {
  title: string;
  summary: string | null;
  slide_url: string | null;
  template_title: string | null;
  template_summary: string | null;
  template_slide_url: string | null;
}) {
  const title = classLessonTopic(lesson.title);
  const sameTopic = !title || title === lesson.template_title?.trim();
  return {
    summary: lesson.summary ?? (sameTopic ? lesson.template_summary : null),
    slideUrl: resolveCoachSlideUrl(lesson.slide_url, sameTopic ? lesson.template_slide_url : null),
  };
}

export function resolveCoachClassLessonContent(
  template: LessonTemplateRecord,
  snapshot: ClassLessonContent,
): LessonTemplateRecord {
  const title = classLessonTopic(snapshot.title);
  // Only borrow template assets when the snapshot and template teach the same topic.
  const sameTopic = !title || title === template.title.trim();
  const preview = resolveClassLessonPreview({
    ...snapshot,
    template_title: template.title,
    template_summary: template.summary,
    template_slide_url: template.slide_url,
  });

  return {
    ...template,
    title: title || template.title,
    summary: preview.summary,
    make_up_instructions: snapshot.make_up_instructions ?? (sameTopic ? template.make_up_instructions : null),
    example_url: resolveCoachExampleUrl(snapshot.coach_example_url, sameTopic ? template.example_url : null),
    example_storage_path: snapshot.coach_example_storage_path ?? (sameTopic ? template.example_storage_path : null),
    slide_url: preview.slideUrl,
  };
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
