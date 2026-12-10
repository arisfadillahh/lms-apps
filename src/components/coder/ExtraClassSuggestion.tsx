import Link from 'next/link';
import { CalendarDays } from 'lucide-react';
import { getCoderExtraSuggestion } from '@/lib/services/extraClass';
import { formatExtraDate } from '@/lib/extraClass';

export default async function ExtraClassSuggestion({ coderId }: { coderId: string }) {
  const suggestion = await getCoderExtraSuggestion(coderId).catch(error => {
    console.error('[Extra Class] Dashboard suggestion failed', error);
    return null;
  });
  if (!suggestion || (!suggestion.open && !suggestion.next)) return null;

  return (
    <section className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-sky-200 bg-pastel-blue p-4 text-clevio-navy sm:p-5" aria-labelledby="suggestion-xc">
      <div className="flex min-w-0 items-start gap-3">
        <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-white text-sky-800"><CalendarDays size={21} aria-hidden="true" /></span>
        <div>
          <h2 id="suggestion-xc" className="font-black">{suggestion.open ? 'Kejar materi bareng Coach' : 'Jadwal Extra Class kamu'}</h2>
          <p className="mt-1 text-sm font-semibold text-slate-700">
            {suggestion.open ? `Kamu melewatkan ${suggestion.open} pertemuan. Pilih jadwal Extra Class gratis.` : formatExtraDate(suggestion.next!)}
          </p>
        </div>
      </div>
      <Link className="inline-flex min-h-11 items-center rounded-xl bg-clevio-navy px-4 py-2 text-sm font-bold text-white hover:opacity-90" href="/coder/extra-class">
        {suggestion.open ? 'Pilih Jadwal Extra Class' : 'Lihat Jadwal'}
      </Link>
    </section>
  );
}
