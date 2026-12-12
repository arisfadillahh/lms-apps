import { readFile } from 'node:fs/promises';
import { getServerAuthSession } from '@/lib/auth';
import { assignedSessionCoachId, canViewSessionAsCoach } from '@/lib/coachSessionAccess';
import { classesDao, coachLeaveDao, sessionsDao } from '@/lib/dao';
import { computeLessonSchedule } from '@/lib/services/lessonScheduler';
import { backupFile, readSlideCheck } from '@/lib/services/slideCache';

export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await getServerAuthSession();
  if (!auth) return new Response(null, { status: 401 });
  if (auth.user.role !== 'COACH') return new Response(null, { status: 403 });
  const { id } = await params;
  const unavailable = () => new Response('PDF tidak tersedia untuk sesi ini.', { status: 404 });
  const session = await sessionsDao.getSessionById(id);
  if (!session || session.status === 'CANCELLED') return unavailable();
  const klass = await classesDao.getClassById(session.class_id);
  if (!klass) return unavailable();
  const leave = await coachLeaveDao.getApprovedLeaveForSession(id);
  const assigned = assignedSessionCoachId(klass.coach_id, session.substitute_coach_id, leave);
  if (!canViewSessionAsCoach(auth.user.id, klass.coach_id, assigned)) return unavailable();

  const schedule = await computeLessonSchedule(klass.id, klass.level_id, klass.ekskul_lesson_plan_id);
  const url = schedule.get(id)?.lessonTemplate.slide_url;
  if (!url || !(await readSlideCheck(url))?.backup) return unavailable();
  const bytes = await readFile(backupFile(url)).catch(() => null);
  if (!bytes) return unavailable();
  return new Response(new Uint8Array(bytes), {
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': 'inline; filename="slide-kelas.pdf"',
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}
