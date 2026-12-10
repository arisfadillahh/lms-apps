import Link from 'next/link';
import { CalendarDays } from 'lucide-react';
import { getSessionOrThrow } from '@/lib/auth';
import { assertRole } from '@/lib/roles';
import { listCoachExtraSlots, listExtraAvailability } from '@/lib/dao/extraClassDao';
import { formatExtraDate } from '@/lib/extraClass';

export default async function CoachExtraClassPage() {
  const { user } = await assertRole(await getSessionOrThrow(), 'COACH');
  const [slots, availability] = await Promise.all([listCoachExtraSlots(user.id), listExtraAvailability()]);
  const seats = new Map(availability.map(s => [s.id, s.available]));

  return (
    <div className="mx-auto max-w-5xl space-y-5 p-4 sm:p-8">
      <header>
        <h1 className="flex items-center gap-3 text-3xl font-black tracking-tight text-slate-900"><CalendarDays className="text-emerald-600" aria-hidden="true" /> Extra Class</h1>
        <p className="mt-1 text-sm text-slate-600">Buka jadwal untuk melihat peserta, materi yang tertinggal, dan presensi.</p>
      </header>
      {!slots.length && <p className="rounded-2xl border border-slate-200 bg-white p-5 text-sm text-slate-600">Belum ada jadwal Extra Class untukmu.</p>}
      <ul className="space-y-3">
        {slots.map(slot => {
          const available = seats.get(slot.id);
          return (
            <li key={slot.id}>
              <Link href={`/coach/extra-class/${slot.id}`} className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm hover:border-emerald-400 sm:p-5">
                <div><p className="font-bold text-slate-900">{formatExtraDate(slot.starts_at)}</p><p className="text-sm text-slate-600">{slot.duration_minutes} menit</p></div>
                {available !== undefined && <span className="rounded-full bg-emerald-50 px-3 py-1 text-sm font-bold text-emerald-800">{slot.capacity - available}/{slot.capacity} peserta</span>}
              </Link>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
