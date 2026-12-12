import { afterEach, describe, expect, it, vi } from 'vitest';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PDFDocument } from 'pdf-lib';
import { googlePages, slideSource, verifyPdf } from '@/lib/services/slideProbe';
import { refreshSlide, slideAvailability } from '@/lib/services/slideCache';
import { resolveClassLessonPreview } from '@/lib/services/coachLessonContent';
import { planLessons } from '@/lib/services/lessonPlan';
import type { ClassLessonRecord } from '@/lib/dao/classLessonsDao';
import type { LessonTemplateRecord } from '@/lib/dao/lessonTemplatesDao';
import type { SessionRecord } from '@/lib/dao/sessionsDao';

vi.mock('server-only', () => ({}));

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('slide access and recovery', () => {
  const root = 'https://docs.google.com/presentation/d/e/abc';
  const tag = '<section class="slide-content" style="background-image: url(' + root +
    '/viewpage?pageid=1&amp;format=png&amp;showText=0)"></section>';

  it('rejects login HTML, non-provider links and a foreign or missing slide', async () => {
    expect(slideSource('https://arbitrary.example.org/a.pdf')).toBeNull();
    expect(slideSource('https://docs.google.com.invalid/presentation/d/e/a/embed')).toBeNull();
    expect(slideSource(root + '/embed')?.url).toBe(root + '/htmlpresent');
    expect(() => googlePages('<title>Sign in</title>', root)).toThrow();
    expect(() => googlePages(tag + tag.replace('abc', 'other'), root)).toThrow();
    expect(() => googlePages(tag + '<section class="slide-content"></section>', root)).toThrow();
    expect(googlePages(tag, root)[0].searchParams.get('showText')).toBe('1');
    await expect(verifyPdf(Buffer.from('login'))).rejects.toThrow();
  });

  it('keeps the last verified file during a failure, scoped to the same URL and session', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'slide-test-'));
    const url = 'https://school.example.org/storage/v1/object/public/reports/lesson-slides/a.pdf';
    try {
      vi.spyOn(process, 'cwd').mockReturnValue(dir);
      vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://school.example.org');
      vi.spyOn(console, 'warn').mockImplementation(() => {});
      const pdf = await PDFDocument.create();
      pdf.addPage();
      const fetchMock = vi.fn().mockResolvedValueOnce(new Response(new Uint8Array(await pdf.save()), {
        headers: { 'content-type': 'application/pdf' },
      })).mockResolvedValueOnce(new Response('Login', { status: 200 }));
      vi.stubGlobal('fetch', fetchMock);
      vi.useFakeTimers({ toFake: ['Date'] });
      expect((await refreshSlide(url)).status).toBe('VERIFIED');
      expect((await slideAvailability(url, 'one')).primary).toBe(url);
      vi.advanceTimersByTime(4 * 3600000);
      expect((await refreshSlide(url)).status).toBe('UNVERIFIED');
      expect((await slideAvailability(url, 'two')).primary).toBe('/api/coach/sessions/two/slide-backup');
      expect((await slideAvailability(url + '?v=2', 'two')).backup).toBeNull();
      expect((await slideAvailability(null, 'one')).status).toBe('MISSING_SLIDE');
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('keeps a part-specific class slide even when the catalog gets a generic deck', () => {
    expect(resolveClassLessonPreview({
      title: 'Kodu (Part 2)', summary: null, slide_url: 'https://example.org/two',
      template_title: 'Kodu', template_summary: null, template_slide_url: 'https://example.org/one',
    }).slideUrl).toBe('https://example.org/two');
  });
});

it('previews the full group, invalidates stale previews, and refuses partial migrations', () => {
  const sessions = ['a', 'b'].map(id => ({ id, date_time: '2026-12-18' })) as SessionRecord[];
  const lessons = sessions.map(({ id }, i) => ({
    id, title: 'P' + i, session_id: id, class_block_id: 'block', order_index: i, lesson_template_id: 't',
  })) as ClassLessonRecord[];
  const next = { id: 't', title: 'New', estimated_meeting_count: 2 } as LessonTemplateRecord;
  const preview = planLessons(sessions, lessons, lessons, next);
  expect(preview.changes.map(c => c.after)).toEqual(['New (Part 1)', 'New (Part 2)']);
  expect(planLessons(sessions, lessons, lessons).changes.map(c => c.after)).toEqual(['P0', 'P1']);
  expect(planLessons(sessions, lessons, lessons, { ...next, slide_url: 'new' }).fingerprint).not.toBe(preview.fingerprint);
  expect(() => planLessons(sessions, lessons, lessons.slice(1))).toThrow();
  expect(() => planLessons(sessions, lessons, lessons, { ...next, estimated_meeting_count: 3 })).toThrow();
});
