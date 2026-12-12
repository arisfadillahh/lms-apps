import 'server-only';

import { createNotification } from '@/lib/dao/notificationsDao';
import { canAccessMenu } from '@/lib/permissions';
import { getSupabaseAdmin } from '@/lib/supabaseServer';
import { getUpcomingLessonReadiness } from './lessonReadiness';
import { refreshSlide } from './slideCache';

type Lesson = Awaited<ReturnType<typeof getUpcomingLessonReadiness>>[number];

export async function checkUpcomingSlides(now = new Date()) {
  // The service returns sessions nearest first. Never wait for the network on a Coach page.
  const rows = await getUpcomingLessonReadiness(now);
  const links = [...new Set(rows.flatMap(row => row.slideUrl ? [row.slideUrl] : []))];
  const checked = new Map<string, Awaited<ReturnType<typeof refreshSlide>>>();
  for (const link of links) {
    try {
      checked.set(link, await refreshSlide(link));
    } catch {
      console.error('[Slide check] Could not update cache');
    }
  }
  for (const row of rows) {
    if (!row.slideUrl) continue;
    const result = checked.get(row.slideUrl);
    row.status = result?.status ?? 'CHECK_FAILED';
    row.hasBackup = Boolean(result?.backup);
  }
  await notifyCurriculum(rows, now);
  return {
    sessions: rows.length, decks: links.length,
    verified: rows.filter(row => row.status === 'VERIFIED').length,
    backups: rows.filter(row => row.hasBackup).length,
  };
}

async function notifyCurriculum(rows: Lesson[], now: Date) {
  const due = rows.filter(row => row.status !== 'VERIFIED' &&
    Date.parse(row.at) > now.getTime() && Date.parse(row.at) <= now.getTime() + 48 * 3600000);
  if (!due.length) return;
  const { data, error } = await getSupabaseAdmin().from('users')
    .select('id, username, admin_permissions').eq('role', 'ADMIN').eq('is_active', true);
  if (error) throw error;
  const admins = data.filter(user => canAccessMenu(user.username, user.admin_permissions, 'curriculum'));
  for (const row of due) {
    const date = new Date(row.at).toLocaleString('id-ID', {
      timeZone: 'Asia/Jakarta', dateStyle: 'medium', timeStyle: 'short',
    });
    const reason = row.status === 'MISSING_SLIDE' ? 'Konfirmasi apakah slide diperlukan.'
      : row.status === 'MISSING_LESSON' ? 'Lesson belum terpasang.'
        : 'Periksa akses file dan PDF cadangan.';
    for (const admin of admins) {
      await createNotification(admin.id, 'Cek materi sebelum kelas',
        row.className + ' · ' + date + ' WIB. ' + reason, 'SYSTEM', {
          push: false, actionUrl: '/admin/curriculum/material-check',
          dedupeKey: 'lesson-check:' + row.sessionId + ':' + row.at,
        });
    }
  }
}
