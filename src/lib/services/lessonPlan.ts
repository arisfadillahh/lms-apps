import 'server-only';

import { createHash } from 'node:crypto';
import type { ClassLessonRecord } from '@/lib/dao/classLessonsDao';
import { buildClassLessonTitle } from '@/lib/dao/classLessonsDao';
import type { LessonTemplateRecord } from '@/lib/dao/lessonTemplatesDao';
import type { SessionRecord } from '@/lib/dao/sessionsDao';
import { getSupabaseAdmin } from '@/lib/supabaseServer';

export function planLessons(
  sessions: SessionRecord[], current: ClassLessonRecord[], queue: ClassLessonRecord[],
  latest?: LessonTemplateRecord | null,
) {
  if (!sessions.length || queue.length < sessions.length) {
    throw new Error('Materi belum cukup untuk semua pertemuan. Tambahkan blok berikutnya terlebih dahulu.');
  }
  const pinned = new Map(current.map(lesson => [lesson.session_id, lesson]));
  const start = queue[0];
  const group = current.filter(l => l.class_block_id === start.class_block_id && l.lesson_template_id === start.lesson_template_id)
    .sort((a, b) => a.order_index - b.order_index);
  if (latest && (latest.is_archived || latest.id !== start.lesson_template_id ||
      group.length !== Math.max(1, latest.estimated_meeting_count || 1) ||
      group.some((l, i) => queue[i]?.id !== l.id || i >= sessions.length))) {
    throw new Error('Pilih bagian pertama dengan jumlah pertemuan yang sama untuk memakai versi katalog.');
  }
  const plan = sessions.map((session, i) => {
    const lesson = queue[i];
    const previous = pinned.get(session.id);
    const revision = latest && i < group.length ? {
      title: latest.title, summary: latest.summary, slide_url: latest.slide_url,
      make_up_instructions: latest.make_up_instructions, example_url: latest.example_url,
      example_storage_path: latest.example_storage_path, estimated_meeting_count: latest.estimated_meeting_count,
    } : null;
    return {
      sid: session.id, at_time: session.date_time, previous: previous?.id ?? null,
      before: previous?.title ?? null, lesson: lesson.id, title: lesson.title,
      template: lesson.lesson_template_id, revision,
      new_title: revision ? buildClassLessonTitle(revision.title, group.length, i + 1) : lesson.title,
    };
  });
  return {
    plan,
    fingerprint: createHash('sha256').update(JSON.stringify(plan)).digest('hex'),
    changes: plan.map(row => ({ at: row.at_time, before: row.before, after: row.new_title, revised: !!row.revision })),
  };
}

export async function applyLessonPlan(classId: string, { plan }: ReturnType<typeof planLessons>) {
  const db = getSupabaseAdmin() as unknown as {
    rpc(name: 'apply_lesson_plan', args: { p_class: string; p_plan: typeof plan }):
      Promise<{ data: number | null; error: unknown }>;
  };
  const { data, error } = await db.rpc('apply_lesson_plan', { p_class: classId, p_plan: plan });
  if (error || data !== plan.length) {
    throw new Error('Jadwal atau materi berubah. Muat ulang kelas dan periksa kembali urutannya.');
  }
  return data;
}
