import { describe, expect, it, vi } from 'vitest';
import type { LessonTemplateRecord } from '@/lib/dao/lessonTemplatesDao';
import { lessonAt, lessonVersionCutoff, resolveWeeklyLessonVersion } from '@/lib/services/lessonVersions';

vi.mock('server-only', () => ({}));

const old = {
  title: 'MakeCode', summary: 'Original', slide_url: 'https://docs.google.com/presentation/d/original/edit?#slide=id.one',
  make_up_instructions: 'Original exercise', example_url: null, example_storage_path: null,
} as LessonTemplateRecord;
const revised = { ...old, title: 'MakeCode introduction', summary: 'Updated', slide_url: 'https://example.com/latest?ref=curriculum' };
const copy = {
  title: 'MakeCode (Part 2)', summary: old.summary, slide_url: 'https://example.com/part-two',
  make_up_instructions: old.make_up_instructions, coach_example_url: null, coach_example_storage_path: null,
};
const sameCatalog = [{ at: 100, content: old }, { at: 300, content: revised }];

describe('curriculum versions for scheduled meetings', () => {
  it('uses the curriculum edit in a class that has yet to reach the lesson and keeps the other class on its taught version', () => {
    expect(resolveWeeklyLessonVersion(revised, copy, sameCatalog, [], 200)).toMatchObject({
      title: old.title, summary: old.summary, slide_url: copy.slide_url,
    });
    expect(resolveWeeklyLessonVersion(revised, copy, sameCatalog, [], Infinity)).toMatchObject({
      title: revised.title, summary: revised.summary, slide_url: revised.slide_url,
    });
    expect(resolveWeeklyLessonVersion(revised, copy, sameCatalog, [], 400).slide_url).toBe(revised.slide_url);
  });

  it('respects a later local edit and a curriculum edit that clears the link', () => {
    const latest = { ...revised, slide_url: null };
    const catalog = [...sameCatalog, { at: 500, content: latest }];
    const snapshots = [
      { at: 101, content: { ...copy } },
      { at: 350, content: { ...copy, slide_url: 'https://example.com/local' } },
    ];
    const local = { ...copy, slide_url: 'https://example.com/local' };
    expect(resolveWeeklyLessonVersion(revised, local, sameCatalog, snapshots, Infinity).slide_url).toBe(local.slide_url);
    expect(resolveWeeklyLessonVersion(latest, local, catalog, snapshots, Infinity).slide_url).toBeNull();
  });

  it('keeps an older class snapshot and does not substitute a catalog deck from a different topic', () => {
    expect(resolveWeeklyLessonVersion(revised, copy, sameCatalog, [], 99).slide_url).toBe(copy.slide_url);
    const unrelated = { ...copy, title: 'GDevelop', slide_url: null };
    expect(resolveWeeklyLessonVersion(revised, unrelated, sameCatalog, [], Infinity).slide_url).toBeNull();
  });

  it('freezes material when a meeting starts and keeps future meetings on the latest plan content', () => {
    const date_time = new Date(200).toISOString();
    expect(lessonVersionCutoff({ date_time, updated_at: date_time, status: 'SCHEDULED' }, 199)).toBe(Infinity);
    expect(lessonVersionCutoff({ date_time, updated_at: date_time, status: 'SCHEDULED' }, 250)).toBe(200);
    expect(lessonAt(revised, sameCatalog, 200).slide_url).toBe(old.slide_url);
    expect(lessonAt(revised, sameCatalog, Infinity).slide_url).toBe(revised.slide_url);
  });
});
