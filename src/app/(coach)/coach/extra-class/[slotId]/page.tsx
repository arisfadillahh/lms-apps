import Link from 'next/link';
import { notFound } from 'next/navigation';
import { z } from 'zod';
import { getSessionOrThrow } from '@/lib/auth';
import { assertRole } from '@/lib/roles';
import { getCoachExtraRoster } from '@/lib/dao/extraClassDao';
import { coachExtraMark } from '@/lib/services/extraClassActions';
import { formatExtraDate, extraStatusLabels, EXTRA_CLASS_URL } from '@/lib/extraClass';
import ExtraForm from '@/components/extra-class/ExtraForm';

export default async function CoachExtraRosterPage({ params }: { params: Promise<{ slotId: string }> }) {
  const { user } = await assertRole(await getSessionOrThrow(), 'COACH');
  const key = z.string().uuid().safeParse((await params).slotId);
  if (!key.success) notFound();
  const data = await getCoachExtraRoster(key.data, user.id);
  if (!data) notFound();
  const { slot, roster } = data;
  const canMark = Date.parse(slot.starts_at) <= Date.now() && !slot.cancelled_at;
  const markedPresent = roster.filter(row => row.status === 'PRESENT').length;

  return (
    <div className="mx-auto max-w-5xl space-y-6 p-4 sm:p-8">
      <Link href="/coach/extra-class" className="inline-block text-sm font-bold text-emerald-800 underline">Kembali ke Extra Class</Link>
      <header className="flex flex-wrap items-start justify-between gap-3 rounded-2xl bg-slate-900 p-5 text-white sm:p-6">
        <div>
          <h1 className="text-2xl font-black">{formatExtraDate(slot.starts_at)}</h1>
          <p className="mt-1 text-sm text-slate-200">{slot.cancelled_at ? 'Jadwal dibatalkan' : `${roster.length} pendaftar · ${markedPresent} hadir · ${slot.duration_minutes} menit`}</p>
        </div>
        {!slot.cancelled_at && <a href={EXTRA_CLASS_URL} target="_blank" rel="noopener noreferrer" className="rounded-xl bg-emerald-700 px-4 py-2.5 text-sm font-bold text-white hover:bg-emerald-600">Buka Classroom</a>}
      </header>
      {!canMark && !slot.cancelled_at && <p className="text-sm text-slate-600">Presensi bisa diisi setelah jadwal dimulai.</p>}
      <section aria-labelledby="participants-xc">
        <h2 id="participants-xc" className="mb-3 text-lg font-bold text-slate-900">Peserta</h2>
        {!roster.length && <p className="rounded-2xl border border-slate-200 bg-white p-5 text-sm text-slate-600">Belum ada peserta.</p>}
        <ul className="space-y-3">
          {roster.map(row => (
            <li key={row.id} className="flex flex-wrap items-start justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
              <div className="min-w-0">
                <h3 className="font-bold text-slate-900">{row.coder?.full_name ?? 'Siswa'}</h3>
                <p className="mt-1 text-sm font-semibold text-slate-800">{row.lesson_title}</p>
                {row.origin?.sessions && <p className="text-sm text-slate-600">{row.origin.sessions.classes?.name} · Sesi asal {formatExtraDate(row.origin.sessions.date_time)}</p>}
                {row.slide_url && <a href={row.slide_url} target="_blank" rel="noopener noreferrer" className="mt-2 inline-block text-sm font-bold text-emerald-800 underline">Buka Slide</a>}
              </div>
              <div>
                {canMark ? (
                  <ExtraForm action={coachExtraMark} label={`Presensi ${row.coder?.full_name ?? 'siswa'}`}>
                    <input type="hidden" name="booking" value={row.id} />
                    <div className="flex flex-wrap items-center gap-2">
                      <label className="text-sm font-semibold">Presensi
                        <select required name="status" defaultValue={['PRESENT','ABSENT'].includes(row.status) ? row.status : ''} className="ml-2 min-h-10 rounded-lg border border-slate-300 bg-white px-2">
                          <option value="" disabled>{extraStatusLabels[row.status]}</option>
                          <option value="PRESENT">Hadir</option>
                          <option value="ABSENT">Tidak Hadir</option>
                        </select>
                      </label>
                      <button className="min-h-10 rounded-lg bg-emerald-700 px-3 text-sm font-bold text-white hover:bg-emerald-800" type="submit">Simpan</button>
                    </div>
                  </ExtraForm>
                ) : <span className="rounded-full bg-slate-100 px-3 py-1 text-sm text-slate-700">{extraStatusLabels[row.status]}</span>}
              </div>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
