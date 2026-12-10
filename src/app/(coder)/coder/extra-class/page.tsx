import Link from 'next/link';
import { BookOpen, CalendarDays, Video } from 'lucide-react';
import { getSessionOrThrow } from '@/lib/auth';
import { assertRole } from '@/lib/roles';
import { getCoderExtraPage } from '@/lib/services/extraClass';
import { coderExtraBook, coderExtraCancel } from '@/lib/services/extraClassActions';
import { formatExtraDate, extraStatusLabels, EXTRA_CLASS_URL } from '@/lib/extraClass';
import ExtraForm from '@/components/extra-class/ExtraForm';

const primary = 'inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-clevio-navy px-4 py-2 text-sm font-bold text-white hover:opacity-90';
const materialLink = 'my-3 inline-flex min-h-10 items-center gap-2 text-sm font-bold text-sky-800 underline';
const card = 'rounded-3xl border-2 border-slate-100 bg-white p-4 shadow-sm sm:p-6';

export default async function CoderExtraClassPage() {
  const { user } = await assertRole(await getSessionOrThrow(), 'CODER');
  const { missed, slots, bookings } = await getCoderExtraPage(user.id);
  const now = Date.now();
  const openBookings = bookings.filter(b => b.status === 'BOOKED' &&
    !b.slot.cancelled_at && Date.parse(b.slot.starts_at) + b.slot.duration_minutes * 60000 > now);
  const bookedIds = new Set(openBookings.map(b => b.id));
  const covered = new Map(bookings.filter(b => b.status === 'PRESENT' || bookedIds.has(b.id)).map(b => [b.attendance_id, b]));

  return (
    <div className="mx-auto w-full max-w-5xl flex-1 space-y-6 overflow-y-auto p-4 pb-24 sm:px-8 sm:pt-8 md:pb-8">
      <header>
        <h1 className="flex items-center gap-2 text-3xl font-black tracking-tight text-clevio-navy"><CalendarDays className="text-sky" aria-hidden="true" /> Extra Class</h1>
        <p className="mt-1 text-sm font-semibold text-slate-600">Belajar bareng Coach untuk mengejar materi yang tertinggal. Gratis.</p>
      </header>

      {openBookings.length > 0 && (
        <section aria-labelledby="my-xc">
          <h2 id="my-xc" className="mb-3 text-xl font-black text-clevio-navy">Jadwalku</h2>
          <div className="grid gap-3 sm:grid-cols-2">
            {openBookings.map(b => (
              <article className={card} key={b.id}>
                <h3 className="font-black text-clevio-navy">{b.lesson_title}</h3>
                <p className="mt-1 text-sm text-slate-600">{formatExtraDate(b.slot.starts_at)}</p>
                <div className="mt-4 flex flex-wrap items-start gap-3">
                  <a href={EXTRA_CLASS_URL} className={primary} target="_blank" rel="noopener noreferrer"><Video size={16} aria-hidden="true" /> Gabung Extra Class</a>
                  {Date.parse(b.slot.starts_at) > now && (
                    <ExtraForm action={coderExtraCancel} label={`Batalkan ${b.lesson_title}`}>
                      <input type="hidden" name="booking" value={b.id} />
                      <button type="submit" className="min-h-11 rounded-xl px-3 py-2 text-sm font-bold text-slate-700 underline">Batalkan booking</button>
                    </ExtraForm>
                  )}
                </div>
              </article>
            ))}
          </div>
        </section>
      )}

      <section aria-labelledby="missed-xc">
        <h2 id="missed-xc" className="mb-3 text-xl font-black text-clevio-navy">Materi Tertinggal</h2>
        {!missed.length && <p className={card}>Kamu belum punya pertemuan yang bisa disusul lewat Extra Class.</p>}
        <div className="space-y-3">
          {missed.map(item => {
            const booking = covered.get(item.attendanceId);
            const options = slots.filter(slot => slot.available > 0 &&
              (item.levelId ? slot.level_id === item.levelId : item.classType === 'EKSKUL' && slot.level_id === null));
            return (
              <article key={item.attendanceId} className={card}>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h3 className="text-lg font-black text-clevio-navy">{item.lesson?.title ?? 'Materi belum tersedia'}</h3>
                    <p className="text-sm text-slate-600">{item.className} · {formatExtraDate(item.missedAt)}</p>
                  </div>
                  {booking && <span className="rounded-full bg-pastel-green px-3 py-1 text-xs font-bold text-emerald-800">
                    {booking.status === 'PRESENT' ? 'Sudah ikut Extra Class' : 'Extra Class terjadwal'}
                  </span>}
                </div>
                {item.lesson?.materialId ? (
                  <Link href={`/coder/materials/${item.lesson.materialId}`} className={materialLink}>
                    <BookOpen size={16} aria-hidden="true" /> Buka Materi
                  </Link>
                ) : item.lesson?.slideUrl && (
                  <a href={item.lesson.slideUrl} className={materialLink} target="_blank" rel="noopener noreferrer">
                    <BookOpen size={16} aria-hidden="true" /> Buka Materi
                  </a>
                )}
                {!booking && item.lesson && (!options.length ? (
                  <p className="text-sm text-slate-600">Belum ada jadwal yang tersedia untuk materi ini.</p>
                ) : (
                  <ExtraForm action={coderExtraBook} label={`Daftar Extra Class untuk ${item.lesson.title}`}>
                    <input type="hidden" name="attendance" value={item.attendanceId} />
                    <label className="block text-sm font-bold text-clevio-navy">Pilih jadwal Extra Class
                      <select required name="slot" defaultValue="" className="mt-1 block min-h-11 w-full max-w-xl rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-900">
                        <option value="" disabled>Pilih tanggal</option>
                        {options.map(slot => <option key={slot.id} value={slot.id}>
                          {formatExtraDate(slot.starts_at)} · {slot.duration_minutes} menit · {slot.coach_name} · {slot.available} kursi
                        </option>)}
                      </select>
                    </label>
                    <label className="flex max-w-xl items-start gap-2 rounded-xl bg-pastel-blue p-3 text-sm font-semibold text-slate-800">
                      <input type="checkbox" name="acknowledged" required className="mt-1 size-4 shrink-0 accent-sky-700" />
                      Aku akan belajar dulu dari materi yang tertinggal di LMS. Saat Extra Class, Coach akan bantu bagian yang belum kupahami.
                    </label>
                    <button type="submit" className={primary}>Daftar Extra Class</button>
                  </ExtraForm>
                ))}
              </article>
            );
          })}
        </div>
      </section>
      {bookings.some(b => !bookedIds.has(b.id)) && (
        <section aria-labelledby="history-xc">
          <h2 id="history-xc" className="mb-3 text-xl font-black text-clevio-navy">Riwayat Extra Class</h2>
          <ul className={`${card} divide-y divide-slate-100`}>
            {bookings.filter(b => !bookedIds.has(b.id)).map(b => (
              <li key={b.id} className="flex flex-wrap justify-between gap-2 py-2 text-sm">
                <div><p className="font-bold text-clevio-navy">{b.lesson_title}</p><p className="text-slate-600">{formatExtraDate(b.slot.starts_at)}</p></div>
                <span className="font-semibold text-slate-700">{extraStatusLabels[b.status === 'BOOKED' ? 'UNRECORDED' : b.status]}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
