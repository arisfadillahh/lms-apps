import Link from 'next/link';

import PageHead from '@/components/admin/PageHead';
import { getSessionOrThrow } from '@/lib/auth';
import { canAccessMenu } from '@/lib/permissions';
import { assertRole } from '@/lib/roles';
import { getUpcomingLessonReadiness } from '@/lib/services/lessonReadiness';
import { getSupabaseAdmin } from '@/lib/supabaseServer';

const statusLabels = {
    VERIFIED: 'Slide dan PDF cadangan siap',
    MANUAL: 'Perlu dicek langsung dengan akses Coach',
    PENDING: 'Menunggu pemeriksaan akses',
    UNVERIFIED: 'Akses atau pembuatan PDF gagal. Cek tautan dan izin file.',
    MISSING_SLIDE: 'Slide belum tersedia',
    MISSING_LESSON: 'Materi belum tersedia',
    CHECK_FAILED: 'Gagal memeriksa materi',
};

const indonesia = new Intl.DateTimeFormat('id-ID', {
    timeZone: 'Asia/Jakarta',
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
});

export default async function LessonReadinessPage() {
    const { user } = await assertRole(await getSessionOrThrow(), 'ADMIN');
    const rows = await getUpcomingLessonReadiness();
    const missing = rows.filter(row => row.status !== 'VERIFIED');
    const coachIds = [...new Set(missing.map(row => row.coachId))];
    const { data: coaches, error } = coachIds.length
        ? await getSupabaseAdmin().from('users').select('id, full_name').in('id', coachIds)
        : { data: [], error: null };
    if (error) throw new Error(`Gagal membaca daftar Coach: ${error.message}`);
    const names = new Map(coaches.map(coach => [coach.id, coach.full_name]));
    const canManageClasses = canAccessMenu(user.username, user.adminPermissions ?? null, 'classes');
    const canManageEkskul = canAccessMenu(user.username, user.adminPermissions ?? null, 'ekskul');

    return (
        <section>
            <PageHead title="Cek Materi Sebelum Kelas" desc="Jadwal Weekly dan Ekskul selama 14 hari ke depan."
                actions={<Link href="/admin/curriculum" className="btn">Kurikulum</Link>} />
            <div className="card card-p">
                <h2 className="text-lg font-bold">{missing.length} dari {rows.length} sesi perlu dicek</h2>
                <p className="muted mt-1">Pemeriksaan otomatis memakai akses tanpa login. File terbatas perlu dicek dengan akun Coach. Untuk kegiatan seperti pitching atau refleksi, konfirmasi dulu apakah slide diperlukan.</p>
                {missing.length === 0 ? (
                    <p className="mt-4">{rows.length ? 'Semua sesi memiliki slide terverifikasi dan PDF cadangan.' : 'Belum ada sesi pada periode ini.'}</p>
                ) : (
                    <ul className="mt-4 divide-y divide-slate-200">
                        {missing.map(row => (
                            <li key={row.sessionId} className="flex flex-wrap items-start justify-between gap-3 py-3">
                                <div className="min-w-0">
                                    <p className="text-xs muted"><time dateTime={row.at}>{indonesia.format(new Date(row.at))} WIB</time> · {row.className}{names.get(row.coachId) ? ` · ${names.get(row.coachId)}` : ''}</p>
                                    {row.lessonTitle && <h3 className="mt-1 font-semibold wrap-anywhere">{row.lessonTitle}</h3>}
                                    <p className="mt-1 text-sm font-semibold text-amber-800">{statusLabels[row.status]}{row.hasBackup && ' PDF cadangan tersedia.'}</p>
                                </div>
                                <div className="flex flex-wrap gap-2">
                                    {canManageClasses && <Link href={`/admin/classes/${row.classId}`} className="btn">Buka kelas</Link>}
                                    {row.materialHref && (!row.materialHref.startsWith('/admin/ekskul/') || canManageEkskul) &&
                                        <Link href={row.materialHref} className="btn">Buka kurikulum</Link>}
                                </div>
                            </li>
                        ))}
                    </ul>
                )}
            </div>
        </section>
    );
}
