import 'server-only';

import { getSupabaseAdmin } from '@/lib/supabaseServer';
import { slideAvailability } from './slideCache';
import { resolveCoachSlideUrl } from './coachLessonContent';
import { computeLessonSchedule, formatLessonTitle } from './lessonScheduler';

export async function getUpcomingLessonReadiness(now = new Date()) {
    const db = getSupabaseAdmin();
    const until = new Date(now.getTime() + 14 * 24 * 60 * 60 * 1000);
    const sessionsQuery = db.from('sessions')
        .select('id, date_time, substitute_coach_id, classes!inner(id, name, coach_id, level_id, ekskul_lesson_plan_id)')
        .eq('status', 'SCHEDULED')
        .is('classes.archived_at', null)
        .gte('date_time', now.toISOString())
        .lt('date_time', until.toISOString())
        .order('date_time')
        .order('id');

    type Session = NonNullable<Awaited<typeof sessionsQuery>['data']>[number];
    const byClass = new Map<string, Session[]>();
    for (let offset = 0; ; offset += 500) {
        const { data, error } = await sessionsQuery.range(offset, offset + 499);
        if (error) throw new Error(`Gagal membaca jadwal kelas: ${error.message}`);
        for (const session of data) {
            const existing = byClass.get(session.classes.id);
            if (existing) existing.push(session);
            else byClass.set(session.classes.id, [session]);
        }
        if (data.length < 500) break;
    }

    const rows: Array<{
        sessionId: string;
        at: string;
        classId: string;
        className: string;
        coachId: string;
        lessonTitle: string | null;
        materialHref: string | null;
        slideUrl: string | null;
        hasBackup: boolean;
        status: 'VERIFIED' | 'MANUAL' | 'PENDING' | 'UNVERIFIED' | 'MISSING_SLIDE' | 'MISSING_LESSON' | 'CHECK_FAILED';
    }> = [];
    const classSessions = [...byClass.values()];
    for (let offset = 0; offset < classSessions.length; offset += 4) {
        await Promise.all(classSessions.slice(offset, offset + 4).map(async (sessions) => {
            const klass = sessions[0].classes;
            const schedule = await computeLessonSchedule(klass.id, klass.level_id, klass.ekskul_lesson_plan_id)
                .catch(error => {
                    console.error('[Lesson readiness] Failed to check class', klass.id, error);
                    return null;
                });
            for (const session of sessions) {
                const slot = schedule?.get(session.id);
                const materialHref = klass.ekskul_lesson_plan_id
                    ? `/admin/ekskul/${klass.ekskul_lesson_plan_id}`
                    : klass.level_id && slot
                        ? `/admin/curriculum/${klass.level_id}/blocks/${slot.block.id}`
                        : null;
                const slideUrl = resolveCoachSlideUrl(slot?.lessonTemplate.slide_url, null);
                const availability = await slideAvailability(slideUrl, session.id);
                rows.push({
                    slideUrl,
                    hasBackup: Boolean(availability.backup),
                    sessionId: session.id,
                    at: session.date_time,
                    classId: klass.id,
                    className: klass.name,
                    coachId: session.substitute_coach_id ?? klass.coach_id,
                    lessonTitle: slot ? formatLessonTitle(slot) : null,
                    materialHref,
                    status: !schedule ? 'CHECK_FAILED' : !slot ? 'MISSING_LESSON'
                        : availability.status,
                });
            }
        }));
    }

    return rows.sort((a, b) => a.at.localeCompare(b.at));
}
