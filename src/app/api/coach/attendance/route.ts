import { addDays } from 'date-fns';
import { NextResponse } from 'next/server';
import { z } from 'zod';

import { getSessionOrThrow } from '@/lib/auth';
import {
  attendanceDao,
  classLessonsDao,
  classesDao,
  reportsDao,
  sessionsDao,
  usersDao,
  notificationsDao,
  coachLeaveDao,
} from '@/lib/dao';
import { assertRole } from '@/lib/roles';
import { getAppBaseUrl } from '@/lib/env';
import { computeLessonSchedule } from '@/lib/services/lessonScheduler';
import { sendAbsentNotification } from '@/lib/services/whatsappClient';
import { getInvoiceSettings } from '@/lib/dao/invoicesDao';
import { isMakeUpTaskCompletedViaExtraClass } from '@/lib/dao/makeUpTasksDao';
import { shouldSendParentWhatsappForClass } from '@/lib/classReminderEligibility';
import { hasSessionStarted, SESSION_NOT_STARTED_MESSAGE } from '@/lib/sessionTiming';
import { isEnrollmentAtSession } from '@/lib/payroll/studentAttendanceState';
import { assignedSessionCoachId } from '@/lib/coachSessionAccess';
import { syncStudentAttendancePayroll } from '@/lib/services/payrollStudentAttendanceSync';
import type { Json } from '@/types/supabase';

const markAttendanceSchema = z.object({
  sessionId: z.string().uuid(),
  coderId: z.string().uuid(),
  status: z.enum(['PRESENT', 'LATE', 'EXCUSED', 'ABSENT']),
  reason: z
    .string()
    .max(200)
    .optional()
    .transform((value) => value?.trim() ?? undefined),
});

function buildMakeUpUrl(makeUpTaskId: string): string {
  const base = getAppBaseUrl();
  return `${base}/coder/makeup/${makeUpTaskId}`;
}

async function shouldNotifyForMakeUp(attendanceId: string): Promise<boolean> {
  try {
    return !(await isMakeUpTaskCompletedViaExtraClass(attendanceId));
  } catch (error) {
    console.error('[Attendance] Failed to check Extra Class before sending make-up notification', error);
    return false;
  }
}

export async function POST(request: Request) {
  const session = await getSessionOrThrow();
  const coachSession = await assertRole(session, 'COACH');

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
  }

  const parsed = markAttendanceSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Validation failed', details: parsed.error.flatten() }, { status: 400 });
  }

  const { sessionId, coderId, status } = parsed.data;
  const reason = parsed.data.reason ?? null;

  if ((status === 'ABSENT' || status === 'EXCUSED') && (!reason || reason.length === 0)) {
    return NextResponse.json({ error: 'Reason is required for absent or excused status' }, { status: 400 });
  }

  const sessionRecord = await sessionsDao.getSessionById(sessionId);
  if (!sessionRecord) {
    return NextResponse.json({ error: 'Session not found' }, { status: 404 });
  }

  if (!hasSessionStarted(sessionRecord.date_time)) {
    return NextResponse.json({ error: SESSION_NOT_STARTED_MESSAGE }, { status: 409 });
  }
  if (sessionRecord.status === 'CANCELLED') {
    return NextResponse.json({ error: 'Sesi dibatalkan. Presensi tidak dapat diubah.' }, { status: 409 });
  }

  const classRecord = await classesDao.getClassById(sessionRecord.class_id);
  if (!classRecord) {
    return NextResponse.json({ error: 'Class not found' }, { status: 404 });
  }

  const approvedLeave = await coachLeaveDao.getApprovedLeaveForSession(sessionId);
  const assignedCoachId = assignedSessionCoachId(classRecord.coach_id, sessionRecord.substitute_coach_id, approvedLeave);
  if (assignedCoachId !== coachSession.user.id) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  const enrollments = await classesDao.listEnrollmentsByClass(classRecord.id, { activeCodersOnly: true });
  if (!enrollments.some(enrollment => enrollment.coder_id === coderId && isEnrollmentAtSession(enrollment, sessionRecord.date_time))) {
    return NextResponse.json({ error: 'Coder bukan peserta sesi ini.' }, { status: 403 });
  }

  const sessionDate = new Date(sessionRecord.date_time);
  const makeUpDueDate = addDays(sessionDate, 7).toISOString();

  let classLesson = await classLessonsDao.getClassLessonBySession(sessionId);
  if (!classLesson) {
    const classBlocks = await classesDao.getClassBlocks(classRecord.id);
    const matchingBlock = classBlocks.find(
      (block) =>
        new Date(block.start_date).getTime() <= sessionDate.getTime() &&
        new Date(block.end_date).getTime() >= sessionDate.getTime(),
    );

    if (matchingBlock) {
      const lessons = await classLessonsDao.listLessonsByClassBlock(matchingBlock.id);
      const sortedLessons = lessons.sort((a, b) => a.order_index - b.order_index);
      const alreadyAssigned = sortedLessons.find((lesson) => lesson.session_id === sessionId);
      if (alreadyAssigned) {
        classLesson = alreadyAssigned;
      } else {
        const firstUnassigned = sortedLessons.find((lesson) => lesson.session_id === null);
        if (firstUnassigned) {
          await classLessonsDao.assignLessonToSession(firstUnassigned.id, sessionId, sessionRecord.date_time);
          classLesson = {
            ...firstUnassigned,
            session_id: sessionId,
            unlock_at: sessionRecord.date_time,
          };
        }
      }
    }
  }

  let makeUpInstructions = classLesson?.make_up_instructions ?? null;
  let classLessonId = classLesson?.id ?? null;

  if (classRecord.type === 'EKSKUL' && classRecord.ekskul_lesson_plan_id) {
    const lessonScheduleMap = await computeLessonSchedule(
      classRecord.id,
      classRecord.level_id ?? null,
      classRecord.ekskul_lesson_plan_id,
    );
    const currentLessonSlot = lessonScheduleMap.get(sessionId);
    makeUpInstructions = currentLessonSlot?.lessonTemplate.make_up_instructions ?? makeUpInstructions;
    classLessonId = null;
  }

  const result = await attendanceDao.markAttendance({
    sessionId,
    coderId,
    status,
    reason: reason ?? undefined,
    recordedBy: coachSession.user.id,
    makeUpDueDate,
    createMakeUpTask: status === 'ABSENT' || status === 'EXCUSED',
    classLessonId,
    instructions: makeUpInstructions ?? undefined,
  });

  if (sessionRecord.status === 'COMPLETED') {
    try { await syncStudentAttendancePayroll(sessionId, sessionRecord.date_time); }
    catch { console.error('[Payroll] Attendance saved; sync will retry via cron'); }
  }

  if ((status === 'ABSENT' || status === 'EXCUSED') && result.makeUpTask && await shouldNotifyForMakeUp(result.attendance.id)) {
    const coder = await usersDao.getUserById(coderId);
    try {
      await notificationsDao.createNotification(
        coderId,
        'Tugas susulan baru',
        `Tugas susulan ${classRecord.name} tersedia dan perlu dikumpulkan paling lambat ${new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeZone: 'Asia/Jakarta' }).format(new Date(result.makeUpTask.due_date))}.`,
        'MAKEUP_ASSIGNED',
        {
          actionUrl: '/coder/makeup',
          category: 'TASK',
          priority: 'HIGH',
          dedupeKey: `makeup-assigned-${result.makeUpTask.id}`,
          push: true,
          pushTag: `makeup-${result.makeUpTask.id}`,
        },
      );
    } catch (notificationError) {
      console.error('[Attendance] Failed to notify Coder about make-up task', notificationError);
    }
    const parentPhone = coder?.parent_contact_phone;
    if (parentPhone && shouldSendParentWhatsappForClass(classRecord, 'ABSENCE')) {
      // Check if absent notification is enabled
      const appSettings = await getInvoiceSettings();
      const isAbsentNotifEnabled = appSettings?.enable_absent_notification ?? true;

      if (!isAbsentNotifEnabled) {
        console.log('[Attendance] Absent notification disabled in settings, skipping WA notification');
      } else {
        const logEntry = await reportsDao.logWhatsappEvent({
          category: 'PARENT_ABSENT',
          payload: {
            coderId,
            sessionId,
            makeUpTaskId: result.makeUpTask.id,
            status,
            reason,
            parentPhone,
            instructions: makeUpInstructions,
            dueDate: result.makeUpTask.due_date,
          },
        });

        try {
          const response = await sendAbsentNotification({
            coderFullName: coder.full_name,
            parentName: coder.parent_name || null,
            className: classRecord.name,
            sessionDateTime: sessionRecord.date_time,
            makeUpUrl: buildMakeUpUrl(result.makeUpTask.id),
            parentPhone,
            status,
            reason,
            instructions: makeUpInstructions ?? undefined,
            dueDate: result.makeUpTask.due_date,
          });
          await reportsDao.updateWhatsappLogStatus(logEntry.id, response.success ? 'SENT' : 'FAILED', response as Json);
        } catch (error) {
          await reportsDao.updateWhatsappLogStatus(logEntry.id, 'FAILED', { message: error instanceof Error ? error.message : 'Failed' });
        }
      }
    } else if (parentPhone) {
      console.log('[Attendance] Automatic parent WhatsApp is disabled for this class; PWA make-up notification remains active');
    }
  }

  return NextResponse.json({
    attendance: result.attendance,
    makeUpTaskId: result.makeUpTask?.id ?? null,
  });
}
