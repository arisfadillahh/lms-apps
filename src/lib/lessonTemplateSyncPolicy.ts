export type ClassLessonSyncCandidate = {
  session_id: string | null;
};

export type LessonSessionSnapshot = {
  id: string;
  date_time: string;
  status: 'SCHEDULED' | 'COMPLETED' | 'CANCELLED';
};

/** A class can teach a complete version that is no longer in the shared curriculum. */
export function usesArchivedLessonPlan(
  lessons: ReadonlyArray<{ lesson_templates: { is_archived: boolean } | null }>,
): boolean {
  return lessons.length > 0 && lessons.every((lesson) => lesson.lesson_templates?.is_archived === true);
}

export function hasLessonStarted(
  lessons: ClassLessonSyncCandidate[],
  sessionsById: ReadonlyMap<string, LessonSessionSnapshot>,
  now: Date = new Date(),
): boolean {
  const nowMs = now.getTime();

  return lessons.some((lesson) => {
    if (!lesson.session_id) return false;
    const session = sessionsById.get(lesson.session_id);
    if (!session || session.status === 'CANCELLED') return false;
    if (session.status === 'COMPLETED') return true;

    const sessionMs = new Date(session.date_time).getTime();
    return Number.isFinite(sessionMs) && sessionMs <= nowMs;
  });
}
