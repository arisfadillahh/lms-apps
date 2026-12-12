import { afterEach, expect, it, vi } from 'vitest';

import { getUpcomingLessonReadiness } from '@/lib/services/lessonReadiness';

const { from, computeLessonSchedule } = vi.hoisted(() => ({
    from: vi.fn(),
    computeLessonSchedule: vi.fn(),
}));

vi.mock('server-only', () => ({}));
vi.mock('@/lib/supabaseServer', () => ({ getSupabaseAdmin: () => ({ from }) }));
vi.mock('@/lib/services/lessonScheduler', () => ({
    computeLessonSchedule,
    formatLessonTitle: () => 'Lesson (Part 2)',
}));

afterEach(() => vi.restoreAllMocks());

it('uses the assigned lesson and substitute when checking active upcoming sessions', async () => {
    const weekly = { id: 'weekly', name: 'Weekly', coach_id: 'main', level_id: 'creator', ekskul_lesson_plan_id: null };
    const ekskul = { id: 'ekskul', name: 'Ekskul', coach_id: 'ekskul-coach', level_id: null, ekskul_lesson_plan_id: 'plan' };
    const failed = { ...weekly, id: 'failed' };
    const rows = [
        { id: 'ready', date_time: '2026-12-12T07:00:00.000Z', substitute_coach_id: null, classes: weekly },
        { id: 'invalid', date_time: '2026-12-12T08:00:00.000Z', substitute_coach_id: 'cover', classes: ekskul },
        { id: 'unmapped', date_time: '2026-12-12T09:00:00.000Z', substitute_coach_id: null, classes: weekly },
        { id: 'failed', date_time: '2026-12-12T10:00:00.000Z', substitute_coach_id: null, classes: failed },
    ];
    const query = {
        select: vi.fn().mockReturnThis(),
        eq: vi.fn().mockReturnThis(),
        is: vi.fn().mockReturnThis(),
        gte: vi.fn().mockReturnThis(),
        lt: vi.fn().mockReturnThis(),
        order: vi.fn().mockReturnThis(),
        range: vi.fn().mockResolvedValue({ data: rows, error: null }),
    };
    from.mockReturnValue(query);
    const logError = vi.spyOn(console, 'error').mockImplementation(() => {});
    const slot = (slide_url: string) => ({ block: { id: 'block' }, lessonTemplate: { slide_url } });
    computeLessonSchedule.mockImplementation(async (id: string) => {
        if (id === 'failed') throw new Error('Could not read schedule');
        if (id === 'weekly') return new Map([['ready', slot('https://docs.google.com/presentation/d/lesson/edit')]]);
        return new Map([['invalid', slot('javascript:void(0)')]]);
    });

    const result = await getUpcomingLessonReadiness(new Date('2026-12-12T03:00:00.000Z'));

    expect(from).toHaveBeenCalledWith('sessions');
    expect(query.eq).toHaveBeenCalledWith('status', 'SCHEDULED');
    expect(query.is).toHaveBeenCalledWith('classes.archived_at', null);
    expect(query.gte).toHaveBeenCalledWith('date_time', '2026-12-12T03:00:00.000Z');
    expect(query.lt).toHaveBeenCalledWith('date_time', '2026-12-26T03:00:00.000Z');
    expect(computeLessonSchedule).toHaveBeenCalledTimes(3);
    expect(computeLessonSchedule).toHaveBeenCalledWith('ekskul', null, 'plan');
    expect(logError).toHaveBeenCalledOnce();
    expect(result).toMatchObject([
        { sessionId: 'ready', status: 'PENDING', materialHref: '/admin/curriculum/creator/blocks/block' },
        { sessionId: 'invalid', status: 'MISSING_SLIDE', coachId: 'cover', materialHref: '/admin/ekskul/plan' },
        { sessionId: 'unmapped', status: 'MISSING_LESSON', lessonTitle: null },
        { sessionId: 'failed', status: 'CHECK_FAILED', lessonTitle: null },
    ]);
});
