import { getSessionOrThrow } from '@/lib/auth';
import { assertRole } from '@/lib/roles';
import { canAccessMenu } from '@/lib/permissions';
import { getExtraAdminData } from '@/lib/dao/extraClassDao';
import { adminExtraSeries, adminExtraSlot } from '@/lib/services/extraClassActions';
import { formatExtraDate, extraLocalDateTime, EXTRA_CLASS_URL } from '@/lib/extraClass';
import ExtraForm from '@/components/extra-class/ExtraForm';
import { notFound } from 'next/navigation';

const field = 'mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900';
const button = 'rounded-lg bg-[#22367b] px-4 py-2.5 text-sm font-bold text-white hover:bg-[#162b46]';
const card = 'rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6';

type Choices = Awaited<ReturnType<typeof getExtraAdminData>>;
type Defaults = { date?: string; time?: string; duration?: number; capacity?: number; coach?: string; level?: string | null };

function ScheduleFields({ coaches, levels, today, values, series }: {
  coaches: Choices['coaches']; levels: Choices['levels']; today: string; values?: Defaults; series?: boolean;
}) {
  return (
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
      <label className="text-sm font-semibold">{series ? 'Berlaku mulai' : 'Tanggal'}<input required type="date" name="date" min={today} defaultValue={values?.date} className={field} /></label>
      <label className="text-sm font-semibold">Jam mulai (WIB)<input required type="time" name="time" defaultValue={values?.time} className={field} /></label>
      <label className="text-sm font-semibold">Coach<select required name="coach" defaultValue={values?.coach ?? ''} className={field}>
        <option value="" disabled>Pilih Coach aktif</option>
        {coaches.map(c => <option key={c.id} value={c.id}>{c.full_name}</option>)}
      </select></label>
      <label className="text-sm font-semibold">Durasi (menit)<input required type="number" min="15" max="240" name="duration" defaultValue={values?.duration ?? 60} className={field} /></label>
      <label className="text-sm font-semibold">Kuota<input required type="number" min="1" max="100" name="capacity" defaultValue={values?.capacity ?? 6} className={field} /></label>
      {series && <label className="text-sm font-semibold">Level<select required name="level" defaultValue={values ? values.level ?? 'ekskul' : ''} className={field}>
        <option value="" disabled>Pilih level</option>
        {levels.map(l => <option key={l.id} value={l.id}>{l.name}</option>)}
        <option value="ekskul">Ekskul tanpa level</option>
      </select></label>}
    </div>
  );
}

export default async function AdminExtraClassPage() {
  const { user } = await assertRole(await getSessionOrThrow(), 'ADMIN');
  if (!canAccessMenu(user.username, user.adminPermissions ?? null, 'extraClass')) notFound();
  const { series, slots, coaches, levels } = await getExtraAdminData();
  const now = new Date();
  const today = extraLocalDateTime(now.toISOString()).slice(0, 10);
  const nextSlots = slots.filter(slot => Date.parse(slot.starts_at) > now.getTime() && !slot.cancelled_at);
  const coachName = new Map(coaches.map(c => [c.id, c.full_name]));
  const trackName = (id: string | null) => id ? levels.find(l => l.id === id)?.name ?? 'Level' : 'Ekskul tanpa level';

  return (
    <div className="mx-auto max-w-6xl space-y-7 p-4 text-slate-900 sm:p-8">
      <header>
        <h1 className="text-3xl font-black tracking-tight">Extra Class</h1>
        <p className="mt-1 text-sm text-slate-600">Atur kelas pendamping gratis. Semua sesi memakai <a className="font-semibold underline" href={EXTRA_CLASS_URL}>Clevio Classroom</a>.</p>
      </header>
      <section className={card}>
        <h2 className="mb-4 text-lg font-bold">Buat jadwal mingguan</h2>
        <ExtraForm action={adminExtraSeries} label="Buat jadwal mingguan">
          <p className="text-sm text-slate-600">Jadwal berulang pada hari yang sama dengan tanggal mulai.</p>
          <ScheduleFields {...{coaches, levels, today}} series />
          <button type="submit" className={button}>Publikasikan jadwal</button>
        </ExtraForm>
      </section>
      <section aria-labelledby="series-list">
        <h2 id="series-list" className="mb-3 text-lg font-bold">Jadwal rutin aktif</h2>
        {!series.length && <p className="rounded-xl border border-slate-200 bg-white p-4 text-sm text-slate-600">Belum ada jadwal rutin.</p>}
        <div className="space-y-3">
          {series.map(item => (
            <details key={item.id} className={card}>
              <summary className="cursor-pointer text-sm font-bold">{trackName(item.level_id)} · {new Intl.DateTimeFormat('id-ID', { weekday: 'long', timeZone: 'Asia/Jakarta' }).format(new Date(item.starts_on))} {item.start_time.slice(0, 5)} WIB · {coachName.get(item.coach_id) ?? 'Coach nonaktif'}</summary>
              <ExtraForm action={adminExtraSeries} label={`Ubah jadwal ${trackName(item.level_id)}`} className="mt-4">
                <input type="hidden" name="series" value={item.id} />
                <p className="text-sm text-slate-600">Slot lama mulai tanggal berlaku akan dibatalkan. Peserta yang terdampak dapat notifikasi untuk pilih ulang.</p>
                <ScheduleFields {...{coaches, levels, today}} series values={{
                  time: item.start_time.slice(0, 5), duration: item.duration_minutes, capacity: item.capacity, coach: item.coach_id, level: item.level_id,
                }} />
                <div className="flex flex-wrap gap-2">
                  <button className={button} type="submit">Ubah jadwal rutin</button>
                  <button className="rounded-lg border border-red-200 px-3 py-2 text-sm font-bold text-red-700" type="submit" name="intent" value="stop" formNoValidate>Hentikan dari tanggal berlaku</button>
                </div>
              </ExtraForm>
            </details>
          ))}
        </div>
      </section>
      <section aria-labelledby="date-list">
        <h2 id="date-list" className="mb-3 text-lg font-bold">Ubah satu tanggal</h2>
        {!nextSlots.length && <p className="rounded-xl border border-slate-200 bg-white p-4 text-sm text-slate-600">Belum ada tanggal yang akan datang.</p>}
        <div className="divide-y divide-slate-200 rounded-2xl border border-slate-200 bg-white">
          {nextSlots.map(slot => {
            const [date, time] = extraLocalDateTime(slot.starts_at).split('T');
            return (
              <details key={slot.id} className="px-4 py-3 sm:px-6">
                <summary className="cursor-pointer text-sm font-semibold">{formatExtraDate(slot.starts_at)} · {trackName(slot.level_id)} · {coachName.get(slot.coach_id) ?? 'Coach nonaktif'}</summary>
                <ExtraForm action={adminExtraSlot} label={`Ubah ${formatExtraDate(slot.starts_at)}`} className="my-3">
                  <input type="hidden" name="slot" value={slot.id} />
                  <ScheduleFields {...{coaches, levels, today}} values={{ date, time, duration: slot.duration_minutes, capacity: slot.capacity, coach: slot.coach_id }} />
                  <div className="flex flex-wrap gap-2">
                    <button className={button} type="submit">Simpan tanggal ini</button>
                    <button className="rounded-lg border border-red-200 px-3 py-2 text-sm font-bold text-red-700" type="submit" name="intent" value="cancel" formNoValidate>Batalkan tanggal ini</button>
                  </div>
                </ExtraForm>
              </details>
            );
          })}
        </div>
      </section>
    </div>
  );
}
