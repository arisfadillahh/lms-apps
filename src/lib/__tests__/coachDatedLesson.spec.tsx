import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, expect, it, vi } from 'vitest';

const mock = vi.hoisted(() => ({
  klass: vi.fn(), session: vi.fn(), catalog: vi.fn(), block: vi.fn(), schedule: vi.fn(),
  listBlocks: vi.fn(), listClassBlocks: vi.fn(), listSessions: vi.fn(), listCatalogLessons: vi.fn(), readClassPlan: vi.fn(),
}));

vi.mock('server-only', () => ({}));
vi.mock('@/lib/auth', () => ({ getSessionOrThrow: async () => ({ user: { id: 'coach', role: 'COACH' } }) }));
vi.mock('@/lib/supabaseServer', () => ({
  getSupabaseAdmin: () => ({
    from: () => ({ select: () => ({ in: () => ({ order: mock.readClassPlan }) }) }),
  }),
}));
vi.mock('@/lib/dao', () => ({
  classesDao: { getClassById: mock.klass, getClassBlocks: mock.listClassBlocks },
  sessionsDao: { getSessionById: mock.session, listSessionsByClass: mock.listSessions },
  lessonTemplatesDao: { getLessonTemplateById: mock.catalog, listLessonsByBlock: mock.listCatalogLessons },
  blocksDao: { getBlockById: mock.block, listBlocksByLevel: mock.listBlocks },
}));
vi.mock('@/lib/services/lessonScheduler', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/lib/services/lessonScheduler')>(),
  computeLessonSchedule: mock.schedule,
}));
vi.mock('@/app/(coach)/coach/lesson/[id]/ReportLessonButton', () => ({ default: () => null }));

import CoachLessonDetailPage from '@/app/(coach)/coach/lesson/[id]/page';

const oldLink = {
  params: Promise.resolve({ id: 'old-canvas-template' }),
  searchParams: Promise.resolve({ classId: 'class', sessionId: 'session' }),
};
const classLesson = {
  lessonTemplate: { id: 'archived-makecode', block_id: 'block', title: 'Explore JS in MakeCode', summary: 'MakeCode summary', order_index: 1 },
  partNumber: 2,
  totalParts: 2,
};

beforeEach(() => {
  vi.resetAllMocks();
  mock.klass.mockResolvedValue({ id: 'class', type: 'WEEKLY', name: 'Innovator Sabtu', level_id: 'level' });
  mock.session.mockResolvedValue({ id: 'session', class_id: 'class' });
  mock.schedule.mockResolvedValue(new Map([['session', classLesson]]));
});

it('opens the scheduled class lesson even when the link still contains the previous catalog ID', async () => {
  const page = renderToStaticMarkup(await CoachLessonDetailPage(oldLink));
  expect(page).toContain('Explore JS in MakeCode (Part 2)');
  expect(page).toContain('MakeCode summary');
  expect(mock.catalog).not.toHaveBeenCalled();
});

it('does not use a catalog lesson for a dated session outside the class', async () => {
  mock.session.mockResolvedValue({ id: 'session', class_id: 'another-class' });
  await expect(CoachLessonDetailPage(oldLink)).rejects.toThrow('NEXT_HTTP_ERROR_FALLBACK;404');
  expect(mock.schedule).not.toHaveBeenCalled();
  expect(mock.catalog).not.toHaveBeenCalled();
});

it('uses the assigned Ekskul plan without looking up its virtual block as a real catalog block', async () => {
  mock.klass.mockResolvedValue({ id: 'class', type: 'EKSKUL', name: 'Robotics', ekskul_lesson_plan_id: 'plan' });
  mock.schedule.mockResolvedValue(new Map([['session', {
    ...classLesson,
    lessonTemplate: { ...classLesson.lessonTemplate, block_id: 'ekskul-block', title: 'Robot Sensors' },
  }]]));
  const page = renderToStaticMarkup(await CoachLessonDetailPage(oldLink));
  expect(page).toContain('Robot Sensors (Part 2)');
  expect(mock.block).not.toHaveBeenCalled();
});

it('does not fall back to global curriculum when reading a class plan fails', async () => {
  const scheduler = await vi.importActual<typeof import('@/lib/services/lessonScheduler')>('@/lib/services/lessonScheduler');
  mock.listClassBlocks.mockResolvedValue([{ id: 'class-block', block_id: 'block' }]);
  mock.listBlocks.mockResolvedValue([{ id: 'block' }]);
  mock.listSessions.mockResolvedValue([{ id: 'session', date_time: '2026-12-05T01:00:00Z', status: 'COMPLETED' }]);
  mock.readClassPlan.mockResolvedValue({ data: null, error: { message: 'Temporary read failure' } });
  await expect(scheduler.computeLessonSchedule('class', 'level')).rejects.toThrow('Failed to read class lesson plan');
  expect(mock.listCatalogLessons).not.toHaveBeenCalled();
});
