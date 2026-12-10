import { cache } from 'react';
import {
  listCoderExtraAbsences, listCoderExtraBookings, listExtraAvailability,
} from '@/lib/dao/extraClassDao';
import { isEnrollmentAtSession } from '@/lib/payroll/studentAttendanceState';
import { computeLessonSchedule, formatLessonTitle } from '@/lib/services/lessonScheduler';

export const getEligibleExtraAbsences = cache(async (coderId: string) => {
  const { attendance, enrollments } = await listCoderExtraAbsences(coderId);
  const byClass = new Map(enrollments.map(row => [row.class_id, row]));
  return attendance.filter(({ sessions }) => {
    const enrollment = byClass.get(sessions.classes.id);
    return enrollment && isEnrollmentAtSession(enrollment, sessions.date_time);
  });
});

export async function listExtraMissedMaterials(coderId: string) {
  const absences = await getEligibleExtraAbsences(coderId);
  const classes = new Map(absences.map(({ sessions }) => [sessions.classes.id, sessions.classes]));
  const schedules = new Map(await Promise.all([...classes.values()].map(async c => [
    c.id, await computeLessonSchedule(c.id, c.level_id, c.ekskul_lesson_plan_id),
  ] as const)));
  return absences.map(({ id, sessions }) => {
    const klass = sessions.classes;
    const slot = schedules.get(klass.id)?.get(sessions.id);
    return {
      attendanceId: id,
      className: klass.name,
      classType: klass.type,
      levelId: klass.level_id,
      missedAt: sessions.date_time,
      lesson: slot ? {
        title: formatLessonTitle(slot),
        materialId: klass.ekskul_lesson_plan_id ? slot.lessonTemplate.id : slot.classLessonId,
        slideUrl: safeSlideUrl(slot.lessonTemplate.slide_url),
      } : null,
    };
  });
}

function safeSlideUrl(value: string | null) {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : null;
  } catch {
    return null;
  }
}

export async function getCoderExtraPage(coderId: string) {
  const [missed, slots, bookings] = await Promise.all([
    listExtraMissedMaterials(coderId), listExtraAvailability(), listCoderExtraBookings(coderId),
  ]);
  return { missed, slots, bookings };
}

export async function getCoderExtraSuggestion(coderId: string) {
  const [missed, bookings] = await Promise.all([getEligibleExtraAbsences(coderId), listCoderExtraBookings(coderId)]);
  const now = Date.now();
  const booked = bookings.filter(b => b.status === 'BOOKED' && !b.slot.cancelled_at &&
    Date.parse(b.slot.starts_at) + b.slot.duration_minutes * 60000 > now);
  const coveredIds = new Set([...booked, ...bookings.filter(b => b.status === 'PRESENT')].map(b => b.attendance_id));
  const uncovered = missed.filter(a => !coveredIds.has(a.id));
  return { open: uncovered.length, next: booked.map(b => b.slot.starts_at).sort()[0] ?? null };
}
