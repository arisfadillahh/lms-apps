import { beforeEach, describe, expect, it, vi } from 'vitest';
import { syncClassesForBlockTemplate } from '@/lib/services/lessonRebalancer';
import { archiveLessonSafely } from '@/lib/services/lessonArchive';

const mocks = vi.hoisted(() => ({
  from: vi.fn(),
  createClassLessons: vi.fn(),
  listLessonsByBlock: vi.fn(),
  archiveLessonTemplate: vi.fn(),
  autoAssignLessonsForClass: vi.fn(),
}));

vi.mock('@/lib/supabaseServer', () => ({ getSupabaseAdmin: () => ({ from: mocks.from }) }));
vi.mock('@/lib/dao/classLessonsDao', async importOriginal => ({
  ...await importOriginal<typeof import('@/lib/dao/classLessonsDao')>(),
  createClassLessons: mocks.createClassLessons,
}));
vi.mock('@/lib/dao/lessonTemplatesDao', () => ({
  listLessonsByBlock: mocks.listLessonsByBlock,
  archiveLessonTemplate: mocks.archiveLessonTemplate,
}));
vi.mock('@/lib/services/lessonAutoAssign', () => ({
  autoAssignLessonsForClass: mocks.autoAssignLessonsForClass,
}));

const planned = { id: 'planned-block', class_id: 'existing-class', class_lessons: [{ id: 'planned-lesson' }] };
const empty = { id: 'empty-block', class_id: 'new-class', class_lessons: [] };

function mockClassPlans(data: Array<typeof planned | typeof empty>) {
  const limit = vi.fn().mockResolvedValue({ data, error: null });
  const statuses = vi.fn().mockReturnValue({ limit });
  const eq = vi.fn().mockReturnValue({ in: statuses });
  const select = vi.fn().mockReturnValue({ eq });
  mocks.from.mockReturnValue({ select });
  return { statuses, eq };
}

describe('Isolation of saved class lesson plans', () => {
  beforeEach(() => vi.resetAllMocks());

  it('preserves pending class plans when their shared template changes', async () => {
    const { statuses, eq } = mockClassPlans([planned]);

    await syncClassesForBlockTemplate('block-template');

    expect(mocks.from.mock.calls).toEqual([['class_blocks']]);
    expect(eq).toHaveBeenCalledWith('block_id', 'block-template');
    expect(statuses).toHaveBeenCalledWith('status', ['CURRENT', 'UPCOMING']);
    expect(mocks.listLessonsByBlock).not.toHaveBeenCalled();
    expect(mocks.createClassLessons).not.toHaveBeenCalled();
    expect(mocks.autoAssignLessonsForClass).not.toHaveBeenCalled();
  });

  it('keeps a class plan that contains an extension', async () => {
    mockClassPlans([{ ...planned, class_lessons: [{ id: 'extension-lesson' }] }]);

    await syncClassesForBlockTemplate('block-template');

    expect(mocks.createClassLessons).not.toHaveBeenCalled();
    expect(mocks.autoAssignLessonsForClass).not.toHaveBeenCalled();
  });

  it('fills an empty block and uses assignment that preserves existing session links', async () => {
    mockClassPlans([planned, empty]);
    mocks.listLessonsByBlock.mockResolvedValue([{
      id: 'template',
      order_index: 2,
      title: 'MakeCode',
      estimated_meeting_count: 2,
      summary: 'Introduction',
    }]);

    await syncClassesForBlockTemplate('block-template');

    expect(mocks.createClassLessons).toHaveBeenCalledExactlyOnceWith([
      expect.objectContaining({
        class_block_id: 'empty-block',
        lesson_template_id: 'template',
        order_index: 2001,
        title: 'MakeCode (Part 1)',
        summary: 'Introduction',
      }),
      expect.objectContaining({
        class_block_id: 'empty-block',
        lesson_template_id: 'template',
        order_index: 2002,
        title: 'MakeCode (Part 2)',
      }),
    ]);
    expect(mocks.autoAssignLessonsForClass).toHaveBeenCalledExactlyOnceWith('new-class');
  });

  it('archives the catalogue item while keeping its planned class meetings', async () => {
    const eq = vi.fn().mockResolvedValue({ count: 2, error: null });
    const select = vi.fn().mockReturnValue({ eq });
    mocks.from.mockReturnValue({ select });
    const archivedLesson = { id: 'template', is_archived: true };
    mocks.archiveLessonTemplate.mockResolvedValue(archivedLesson);

    await expect(archiveLessonSafely('template')).resolves.toEqual({
      lesson: archivedLesson,
      impact: { preservedHistoricalLessons: 2, removedFutureLessons: 0, reflowedClasses: 0 },
    });

    expect(mocks.archiveLessonTemplate).toHaveBeenCalledExactlyOnceWith('template');
    expect(mocks.from.mock.calls).toEqual([['class_lessons']]);
    expect(select).toHaveBeenCalledWith('id', { count: 'exact', head: true });
    expect(eq).toHaveBeenCalledWith('lesson_template_id', 'template');
    expect(mocks.autoAssignLessonsForClass).not.toHaveBeenCalled();
  });
});
