import { describe, expect, it } from 'vitest';

import { resolveLessonPartNumber } from '@/lib/services/lessonPartNumber';
import type { LessonTemplateRecord } from '@/lib/dao/lessonTemplatesDao';
import { resolveClassLessonPreview, resolveCoachClassLessonContent, resolveCoachExampleUrl, resolveCoachLessonOrder, resolveCoachSlideUrl } from '@/lib/services/coachLessonContent';

describe('lesson schedule part numbers', () => {
  it('uses the final part marker for an extended lesson title', () => {
    expect(resolveLessonPartNumber('Enterpreneurship (Part 4) (Part 5)', 5, 4)).toBe(5);
  });

  it('keeps ordinary titles and marker-less grouped lessons stable', () => {
    expect(resolveLessonPartNumber('Full CRUD Firebase (Part 1)', 4, 0)).toBe(1);
    expect(resolveLessonPartNumber('Lesson tanpa marker', 3, 2)).toBe(3);
    expect(resolveLessonPartNumber(null, 1, 0)).toBe(1);
  });

  it('prefers a Weekly class snapshot and falls back to the template URL', () => {
    expect(resolveCoachExampleUrl(' https://example.com/class-game ', 'https://example.com/template-game')).toBe('https://example.com/class-game');
    expect(resolveCoachExampleUrl(null, ' https://example.com/template-game ')).toBe('https://example.com/template-game');
    expect(resolveCoachExampleUrl('  ', null)).toBeNull();
  });
});

describe('Coach lesson slides', () => {
  const current = 'https://docs.google.com/presentation/d/e/new-deck/embed?start=false';
  const snapshot = 'https://docs.google.com/presentation/d/old-deck/embed?start=false';

  it('uses the current deck for the assigned template when a class copy is blank or stale', () => {
    expect(resolveCoachSlideUrl(current, '')).toBe(current);
    expect(resolveCoachSlideUrl(current, snapshot)).toBe(current);
  });

  it('recovers the class copy when the pinned template has no usable slide', () => {
    expect(resolveCoachSlideUrl(null, snapshot)).toBe(snapshot);
    expect(resolveCoachSlideUrl('   ', snapshot)).toBe(snapshot);
    expect(resolveCoachSlideUrl('javascript:void(0)', snapshot)).toBe(snapshot);
  });

  it('keeps genuinely missing material empty', () => {
    expect(resolveCoachSlideUrl(null, '   ')).toBeNull();
  });
});

describe('Coach lesson order', () => {
  const archive = Array.from({ length: 9 }, (_, index) => ({
    block_id: 'game-dev',
    order_index: 1000 + index,
    is_archived: true,
    archived_at: '2026-11-26T00:00:00Z',
  }));

  it('shows all nine archived lessons in their original 1–9 order', () => {
    const otherArchive = { ...archive[0], archived_at: '2026-01-01T00:00:00Z' };
    const otherBlock = { ...archive[0], block_id: 'another-block' };
    const active = { ...archive[0], order_index: 1, is_archived: false };
    const rows = [...archive].reverse().concat(otherArchive, otherBlock, active);
    expect(archive.map(lesson => resolveCoachLessonOrder(lesson, rows))).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
  });

  it('uses the recorded order for active lessons and ordinary archives', () => {
    const active = { ...archive[0], order_index: 4, is_archived: false };
    const ordinaryArchive = { ...archive[0], order_index: 2 };
    expect(resolveCoachLessonOrder(active, [])).toBe(4);
    expect(resolveCoachLessonOrder(ordinaryArchive, [])).toBe(2);
  });
});


it('uses a GDevelop class snapshot and never borrows Canvas assets from a reused template', () => {
  const template = {
    title: 'Canvas Basic', slide_url: 'https://example.com/canvas', example_url: 'https://example.com/canvas-game',
    summary: 'Canvas', make_up_instructions: 'Canvas assignment',
  } as LessonTemplateRecord;
  const result = resolveCoachClassLessonContent(template, {
    title: 'Advance Scripting (Part 1)', summary: 'GDevelop', slide_url: null,
    coach_example_url: null, coach_example_storage_path: null, make_up_instructions: 'GDevelop assignment',
  });
  expect(result).toMatchObject({
    title: 'Advance Scripting', summary: 'GDevelop', slide_url: null, example_url: null,
    make_up_instructions: 'GDevelop assignment',
  });
});

it('keeps the class summary and discards another topic’s slide in the material preview', () => {
  const lesson = {
    title: 'Explore JS in MakeCode (Part 1) (Part 2)',
    summary: 'MakeCode class material',
    slide_url: null,
    template_title: 'Introduction JS GameDev',
    template_summary: 'Canvas material',
    template_slide_url: 'https://example.com/canvas',
  };
  expect(resolveClassLessonPreview(lesson)).toEqual({ summary: 'MakeCode class material', slideUrl: null });
  expect(resolveClassLessonPreview({ ...lesson, template_title: 'Explore JS in MakeCode',
    template_slide_url: 'https://example.com/makecode' })).toEqual({
    summary: 'MakeCode class material', slideUrl: 'https://example.com/makecode',
  });
});
