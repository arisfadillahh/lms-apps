import 'server-only';

import type { LessonTemplateRecord } from '@/lib/dao/lessonTemplatesDao';
import type { SessionRecord } from '@/lib/dao/sessionsDao';
import { getSlideLink } from '@/lib/slides';
import { getSupabaseAdmin } from '@/lib/supabaseServer';
import type { Database } from '@/types/supabase';
import { classLessonTopic, resolveCoachClassLessonContent, type ClassLessonContent } from './coachLessonContent';

type Source = Database['public']['Tables']['lesson_revisions']['Row']['source'];
export type LessonVersion = { at: number; content: Record<string, unknown> };

export async function loadLessonVersions(source: Source, ids: string[]) {
  const versions = new Map<string, LessonVersion[]>();
  const distinct = [...new Set(ids)];
  for (let start = 0; start < distinct.length; start += 80) {
    const query = getSupabaseAdmin().from('lesson_revisions')
      .select('source_id, content, recorded_at')
      .eq('source', source)
      .in('source_id', distinct.slice(start, start + 80))
      .order('revision', { ascending: true });
    for (let offset = 0; ; offset += 500) {
      const { data, error } = await query.range(offset, offset + 499);
      if (error) throw new Error('Gagal membaca versi materi: ' + error.message);
      for (const row of data) {
        if (!row.content || typeof row.content !== 'object' || Array.isArray(row.content)) continue;
        const list = versions.get(row.source_id) ?? [];
        if (!versions.has(row.source_id)) versions.set(row.source_id, list);
        list.push({ at: Date.parse(row.recorded_at), content: row.content });
      }
      if (data.length < 500) break;
    }
  }
  return versions;
}

export function lessonVersionCutoff(
  session: Pick<SessionRecord, 'date_time' | 'status' | 'updated_at'>,
  now: number,
) {
  const start = Date.parse(session.date_time);
  if (session.status === 'COMPLETED') {
    const completed = Date.parse(session.updated_at);
    return Number.isFinite(completed) ? Math.min(start, completed) : start;
  }
  return start <= now ? start : Infinity;
}

export function lessonAt<T extends object>(current: T, versions: LessonVersion[], cutoff: number): T {
  if (cutoff === Infinity) return current;
  const version = versions.findLast(entry => entry.at <= cutoff) ?? versions[0];
  return version ? { ...current, ...version.content } : current;
}

const fields = [
  ['title', 'title'],
  ['summary', 'summary'],
  ['slide_url', 'slide_url'],
  ['make_up_instructions', 'make_up_instructions'],
  ['example_url', 'coach_example_url'],
  ['example_storage_path', 'coach_example_storage_path'],
] as const;

export function resolveWeeklyLessonVersion(
  template: LessonTemplateRecord,
  snapshot: ClassLessonContent,
  catalog: LessonVersion[],
  classVersions: LessonVersion[],
  cutoff: number,
) {
  const baseline = catalog[0];
  if (!baseline) return resolveCoachClassLessonContent(template, snapshot);

  const classBaseline = classVersions[0]?.at ?? baseline.at;
  const anchor = lessonAt(template, catalog, classBaseline);
  const selected = lessonAt(template, catalog, cutoff);
  const result = resolveCoachClassLessonContent(anchor, snapshot);

  // For sessions that predate versioning, the stored class slide is the only
  // source tied to that session. The initial catalog revision may be newer.
  if (cutoff < baseline.at) {
    return { ...result, slide_url: getSlideLink(snapshot.slide_url) };
  }

  const topic = classLessonTopic(snapshot.title);
  for (const [key, classKey] of fields) {
    let original = classVersions[0];
    for (const version of classVersions) {
      if (version.content[classKey] !== original?.content[classKey] ||
          version.content.lesson_template_id !== original?.content.lesson_template_id) {
        original = version;
      }
    }
    const previous = lessonAt(template, catalog, original?.at ?? classBaseline);
    if (topic !== anchor.title.trim() && topic !== previous.title.trim()) continue;
    if (original && original !== classVersions[0]) Object.assign(result, { [key]: snapshot[classKey] });
    if (original && original.at > cutoff) continue;

    // Apply edits to the same catalog lesson without shifting this session's
    // lesson slot. Null is a valid curriculum edit that clears a field.
    const from = original?.at ?? classBaseline;
    const changed = catalog.some((version, index) => index > 0 && version.at > from &&
      version.at <= cutoff && version.content[key] !== catalog[index - 1].content[key]);
    if (changed) Object.assign(result, { [key]: selected[key] });
  }

  result.slide_url = getSlideLink(result.slide_url);
  return result;
}
