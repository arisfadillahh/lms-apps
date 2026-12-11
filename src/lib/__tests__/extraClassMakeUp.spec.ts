import { createClient } from '@supabase/supabase-js';
import { beforeEach, expect, it, vi } from 'vitest';

import type { Database } from '@/types/supabase';

const mock = vi.hoisted(() => ({
  auth: vi.fn(),
  fetch: vi.fn<typeof fetch>(),
  notify: vi.fn(),
}));

vi.mock('@/lib/auth', () => ({ getSessionOrThrow: mock.auth }));
vi.mock('@/lib/supabaseServer', () => ({ getSupabaseAdmin: () => supabase }));
vi.mock('@/lib/dao', async () => ({
  makeUpTasksDao: await import('@/lib/dao/makeUpTasksDao'),
  classesDao: { getClassById: async () => ({ id: 'class', coach_id: 'coach', name: 'Robotics' }) },
  sessionsDao: { getSessionById: async () => ({ class_id: 'class' }) },
  notificationsDao: { createNotification: mock.notify },
}));

import { POST as review } from '@/app/api/coach/makeup/[id]/review/route';
import { POST as upload } from '@/app/api/coder/makeup/[id]/upload/route';
import { findPendingMakeUpTasksInWindow, listMakeUpTasksByCoder, listTasksForCoach } from '@/lib/dao/makeUpTasksDao';

const supabase = createClient<Database>('https://example.test', 'test-key', { global: { fetch: mock.fetch } });
const dueDate = '2026-12-11T08:00:00Z';
const submittedFiles = [{ name: 'Karya', url: 'https://example.test/karya' }];
const tasks = [
  { id: 'pending', attendance_id: 'absent-1', session_id: 's1', status: 'PENDING_UPLOAD' },
  { id: 'submitted', attendance_id: 'absent-2', session_id: 's2', status: 'SUBMITTED', submission_files: submittedFiles },
  { id: 'booked', attendance_id: 'absent-3', session_id: 's3', status: 'PENDING_UPLOAD' },
  { id: 'corrected', attendance_id: 'present-1', session_id: 's4', status: 'PENDING_UPLOAD' },
].map((task) => ({ ...task, due_date: dueDate, coder_id: 'coder', session: { class_id: 'class' } }));

const extraBooking = (attendance_id: string, status: string, originalStatus: string) => ({
  attendance_id, status, origin: { status: originalStatus }, slot: { starts_at: '2026-12-10T08:00:00Z' },
});

let bookings: ReturnType<typeof extraBooking>[];
const writes = vi.fn();

beforeEach(() => {
  vi.clearAllMocks();
  bookings = [
    extraBooking('absent-1', 'PRESENT', 'ABSENT'),
    extraBooking('absent-2', 'PRESENT', 'EXCUSED'),
    extraBooking('absent-3', 'BOOKED', 'ABSENT'),
    extraBooking('present-1', 'PRESENT', 'PRESENT'),
  ];
  mock.fetch.mockImplementation(async (input, init) => {
    const url = new URL(String(input));
    const filters = url.searchParams;
    switch (url.pathname.split('/').pop()) {
      case 'extra_class_bookings': {
        const attendanceIds = filters.get('attendance_id');
        return Response.json(bookings.filter((booking) =>
          filters.get('status') === `eq.${booking.status}` && attendanceIds?.includes(booking.attendance_id)));
      }
      case 'make_up_tasks': {
        if (init?.method === 'PATCH') {
          writes(filters.get('id'), JSON.parse(String(init.body)));
          return new Response(null, { status: 204 });
        }
        const taskId = filters.get('id');
        if (taskId) return Response.json(tasks.filter((task) => taskId === `eq.${task.id}`));
        if (filters.get('status') === 'eq.PENDING_UPLOAD') {
          return Response.json(tasks.filter((task) => task.status === 'PENDING_UPLOAD'));
        }
        return Response.json(tasks);
      }
      case 'classes':
        return Response.json([{ id: 'class', name: 'Robotics' }]);
      case 'sessions':
        return Response.json(tasks.map((task) => ({ id: task.session_id, class_id: 'class' })));
      default:
        throw new Error(`Unexpected request to ${url.pathname}`);
    }
  });
});

it('completes only the matching XC tasks across the Coder page, Coach queue and reminders', async () => {
  const coderTasks = await listMakeUpTasksByCoder('coder');
  expect(coderTasks.map(({ id, completedViaExtraClass }) => [id, completedViaExtraClass])).toEqual([
    ['pending', true], ['submitted', true], ['booked', false], ['corrected', false],
  ]);
  expect(coderTasks[1]).toMatchObject({ status: 'SUBMITTED', submission_files: submittedFiles });
  expect((await listTasksForCoach('coach')).map((task) => task.id)).toEqual(['booked', 'corrected']);
  expect((await findPendingMakeUpTasksInWindow(dueDate, dueDate)).map((task) => task.id)).toEqual(['booked', 'corrected']);
  expect(writes).not.toHaveBeenCalled();
});

it('returns tasks to their previous state when the Extra Class Coach corrects attendance', async () => {
  bookings[0].status = 'ABSENT';
  bookings[1].status = 'ABSENT';
  const coderTasks = await listMakeUpTasksByCoder('coder');
  expect(coderTasks[0]).toMatchObject({ completedViaExtraClass: false, status: 'PENDING_UPLOAD' });
  expect(coderTasks[1]).toMatchObject({ completedViaExtraClass: false, status: 'SUBMITTED', submission_files: submittedFiles });
  expect((await listTasksForCoach('coach')).map((task) => task.id)).toContain('submitted');
  expect((await findPendingMakeUpTasksInWindow(dueDate, dueDate)).map((task) => task.id)).toContain('pending');
});

it('rejects stale uploads and reviews for XC after checking ownership, and accepts uploads after a correction', async () => {
  const post = (body: unknown) => new Request('https://example.test', { method: 'POST', body: JSON.stringify(body) });
  const uploadTask = () => upload(post({ files: submittedFiles }), { params: Promise.resolve({ id: 'pending' }) });
  const reviewTask = () => review(post({ status: 'REVIEWED' }), { params: Promise.resolve({ id: 'submitted' }) });

  mock.auth.mockResolvedValue({ user: { id: 'other-coder', role: 'CODER' } });
  expect((await uploadTask()).status).toBe(404);
  mock.auth.mockResolvedValue({ user: { id: 'other-coach', role: 'COACH' } });
  expect((await reviewTask()).status).toBe(403);

  mock.auth.mockResolvedValue({ user: { id: 'coder', role: 'CODER' } });
  expect((await uploadTask()).status).toBe(409);
  mock.auth.mockResolvedValue({ user: { id: 'coach', role: 'COACH' } });
  expect((await reviewTask()).status).toBe(409);
  expect(writes).not.toHaveBeenCalled();
  expect(mock.notify).not.toHaveBeenCalled();

  bookings[0].status = 'ABSENT';
  mock.auth.mockResolvedValue({ user: { id: 'coder', role: 'CODER' } });
  expect((await uploadTask()).status).toBe(200);
  expect(writes).toHaveBeenCalledWith('eq.pending', expect.objectContaining({ status: 'SUBMITTED' }));
});
