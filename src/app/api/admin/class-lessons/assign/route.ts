import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { z } from 'zod';

import { getSessionOrThrow } from '@/lib/auth';
import { assertRole } from '@/lib/roles';
import { classLessonsDao, classesDao, sessionsDao } from '@/lib/dao';
import { recordClassChangeAudit } from '@/lib/dao/classChangeAuditDao';

const assignSchema = z.object({
  lessonId: z.string().uuid(),
  sessionId: z.string().uuid(),
});

export async function POST(request: NextRequest) {
  const session = await getSessionOrThrow();
  await assertRole(session, 'ADMIN');

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
  }

  const parsed = assignSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Validation failed', details: parsed.error.flatten() }, { status: 400 });
  }

  const { lessonId, sessionId } = parsed.data;
  const lesson = await classLessonsDao.getClassLessonById(lessonId);
  if (!lesson) {
    return NextResponse.json({ error: 'Lesson tidak ditemukan' }, { status: 404 });
  }

  if (!lesson.class_block_id) {
    return NextResponse.json({ error: 'Lesson tidak terkait block' }, { status: 400 });
  }

  const classBlock = await classesDao.getClassBlockById(lesson.class_block_id);
  if (!classBlock) {
    return NextResponse.json({ error: 'Block untuk lesson ini tidak ditemukan' }, { status: 404 });
  }

  const targetSession = await sessionsDao.getSessionById(sessionId);
  if (!targetSession) {
    return NextResponse.json({ error: 'Session tidak ditemukan' }, { status: 404 });
  }

  if (targetSession.class_id !== classBlock.class_id) {
    return NextResponse.json({ error: 'Session tidak berada pada kelas yang sama' }, { status: 400 });
  }

  const existingLessonForSession = await classLessonsDao.getClassLessonBySession(sessionId);
  if (lesson.session_id === sessionId) return NextResponse.json({ success: true });
  if (existingLessonForSession || lesson.session_id || targetSession.status !== 'SCHEDULED'
    || Date.parse(targetSession.date_time) <= Date.now()) {
    return NextResponse.json({ error: 'Gunakan pratinjau Ubah Materi Pertemuan untuk mengubah jadwal.' }, { status: 409 });
  }

  await classLessonsDao.assignLessonToSession(lesson.id, sessionId, targetSession.date_time, { onlyIfUnassigned: true });

  try {
    await recordClassChangeAudit({
      classId: classBlock.class_id,
      actorUserId: session.user.id,
      eventType: 'LESSON_REASSIGNED',
      sessionId,
      classLessonId: lesson.id,
      beforeState: {
        selectedLesson: {
          id: lesson.id,
          sessionId: lesson.session_id,
        },
        displacedLesson: null,
      },
      afterState: {
        selectedLesson: { id: lesson.id, sessionId },
        displacedLesson: null,
      },
      context: 'POST /api/admin/class-lessons/assign',
    });
  } catch (auditError) {
    console.error('[class-lessons/assign] Failed to record audit log', auditError);
  }

  // Only sync block statuses — do NOT call autoAssignLessonsForClass here.
  // autoAssignLessonsForClass force-unassigns all future sessions which would
  // immediately override the manual pairing we just saved above.
  try {
    const { syncBlockStatusesForClass } = await import('@/lib/services/lessonAutoAssign');
    await syncBlockStatusesForClass(classBlock.class_id);
  } catch (error) {
    console.error('[class-lessons/assign] Failed to sync block statuses after manual pairing', error);
  }

  return NextResponse.json({ success: true });
}
