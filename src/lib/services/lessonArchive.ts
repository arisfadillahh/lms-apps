import * as lessonTemplatesDao from '@/lib/dao/lessonTemplatesDao';
import * as blocksDao from '@/lib/dao/blocksDao';
import { getSupabaseAdmin } from '@/lib/supabaseServer';

export type LessonArchiveImpact = {
  preservedHistoricalLessons: number;
  removedFutureLessons: number;
  reflowedClasses: number;
};

export async function archiveLessonSafely(lessonId: string): Promise<{
  lesson: Awaited<ReturnType<typeof lessonTemplatesDao.archiveLessonTemplate>>;
  impact: LessonArchiveImpact;
}> {
  const supabase = getSupabaseAdmin();
  // A shared archive changes the catalogue for new plans. Existing class
  // snapshots still refer to this template and keep every planned meeting.
  const { count, error } = await supabase
    .from('class_lessons')
    .select('id', { count: 'exact', head: true })
    .eq('lesson_template_id', lessonId);
  if (error) throw new Error(`Failed to count class lesson snapshots: ${error.message}`);

  const lesson = await lessonTemplatesDao.archiveLessonTemplate(lessonId);
  return {
    lesson,
    impact: { preservedHistoricalLessons: count ?? 0, removedFutureLessons: 0, reflowedClasses: 0 },
  };
}

export async function restoreLessonSafely(lessonId: string) {
  const lesson = await lessonTemplatesDao.restoreLessonTemplate(lessonId);
  await blocksDao.updateBlock(lesson.block_id, { isPublished: true });
  const { syncClassesForBlockTemplate } = await import('@/lib/services/lessonRebalancer');
  await syncClassesForBlockTemplate(lesson.block_id);
  return lesson;
}
