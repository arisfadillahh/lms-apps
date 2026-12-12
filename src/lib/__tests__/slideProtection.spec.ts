import { afterEach, describe, expect, it, vi } from 'vitest';
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { googleSlideCheckUrl } from '@/lib/services/slideProbe';
import { refreshSlide, slideStatus } from '@/lib/services/slideCache';
import { getSlideLink } from '@/lib/slides';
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

describe('slide links and access', () => {
  const url = 'https://docs.google.com/presentation/d/example/edit?resourcekey=key#slide=id.first';

  it('checks only supported Google deck URLs and keeps the link from Kurikulum intact', () => {
    expect(getSlideLink(url)).toBe(url);
    expect(getSlideLink('javascript:alert(1)')).toBeNull();
    expect(googleSlideCheckUrl('https://arbitrary.example.org/a.pdf')).toBeNull();
    expect(googleSlideCheckUrl('https://docs.google.com.invalid/presentation/d/e/a/embed')).toBeNull();
    expect(googleSlideCheckUrl(url)?.href).toBe('https://docs.google.com/presentation/d/example/htmlpresent?resourcekey=key');
  });

  it('stores only status when a deck can be opened and when the same deck later requires login', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'slide-test-'));
    try {
      vi.spyOn(process, 'cwd').mockReturnValue(dir);
      const headers = { 'content-type': 'text/html' };
      const fetchMock = vi.fn()
        .mockResolvedValueOnce(new Response('<section class="slide-content"></section>', { headers }))
        .mockResolvedValueOnce(new Response('<title>Sign in</title>', { headers }));
      vi.stubGlobal('fetch', fetchMock);
      vi.useFakeTimers({ toFake: ['Date'] });
      expect(await slideStatus(null)).toBe('MISSING_SLIDE');
      expect(await slideStatus('https://example.com/slide')).toBe('MANUAL');
      expect(await slideStatus(url)).toBe('PENDING');
      expect(await refreshSlide(url)).toBe('VERIFIED');
      expect(await slideStatus(url)).toBe('VERIFIED');

      vi.advanceTimersByTime(4 * 3600000);
      expect(await refreshSlide(url)).toBe('UNVERIFIED');
      expect(await slideStatus(url)).toBe('UNVERIFIED');

      const cache = join(dir, '.data', 'lesson-slide-checks');
      const files = await readdir(cache);
      expect(files).toEqual([expect.stringMatching(/^[a-f0-9]{64}\.json$/)]);
      expect(JSON.parse(await readFile(join(cache, files[0]), 'utf8'))).toEqual({
        status: 'UNVERIFIED', checkedAt: Date.now(),
      });
      expect(fetchMock).toHaveBeenCalledTimes(2);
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
