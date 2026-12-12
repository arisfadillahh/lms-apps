import { expect, it, vi } from 'vitest';
import { checkUpcomingSlides } from '@/lib/services/lessonPreflight';

const m = vi.hoisted(() => ({
  schedule: vi.fn(), refresh: vi.fn(), notify: vi.fn(), users: vi.fn(),
}));
vi.mock('server-only', () => ({}));
vi.mock('@/lib/services/lessonReadiness', () => ({ getUpcomingLessonReadiness: m.schedule }));
vi.mock('@/lib/services/slideCache', () => ({ refreshSlide: m.refresh }));
vi.mock('@/lib/dao/notificationsDao', () => ({ createNotification: m.notify }));
vi.mock('@/lib/supabaseServer', () => ({ getSupabaseAdmin: () => ({
  from: () => ({ select: () => ({ eq: () => ({ eq: m.users }) }) }),
}) }));

it('checks a shared deck once and only alerts curriculum admins about unresolved classes within 48h', async () => {
  const now = new Date('2026-12-12T01:00:00Z');
  const near = { sessionId: 'first', at: '2026-12-13T01:00:00Z', className: 'Weekly', slideUrl: 'deck' };
  m.schedule.mockResolvedValue([
    near, { ...near, sessionId: 'second' },
    { ...near, sessionId: 'empty', slideUrl: null, status: 'MISSING_SLIDE' },
    { ...near, sessionId: 'later', at: '2026-12-14T01:00:01Z', slideUrl: 'later' },
  ]);
  m.refresh.mockResolvedValueOnce({ status: 'VERIFIED', backup: {} }).mockResolvedValueOnce({ status: 'UNVERIFIED' });
  m.users.mockResolvedValue({ data: [
    { id: 'curriculum', username: 'staff', admin_permissions: { menus: ['curriculum'] } },
    { id: 'finance', username: 'billing', admin_permissions: { menus: ['payments'] } },
  ] });
  expect(await checkUpcomingSlides(now)).toEqual({ sessions: 4, decks: 2, verified: 2, backups: 2 });
  expect(m.refresh).toHaveBeenCalledTimes(2);
  expect(m.notify).toHaveBeenCalledOnce();
  expect(m.notify).toHaveBeenCalledWith('curriculum', expect.any(String), expect.stringContaining('Weekly'), 'SYSTEM', {
    push: false, actionUrl: '/admin/curriculum/material-check', dedupeKey: 'lesson-check:empty:' + near.at,
  });
});
