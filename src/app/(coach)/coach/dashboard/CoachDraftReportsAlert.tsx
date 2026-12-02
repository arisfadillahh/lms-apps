import Link from 'next/link';
import { getDraftReportsForCoach } from '@/lib/services/coach';

export default async function CoachDraftReportsAlert({ coachId, ownClasses }: { coachId: string; ownClasses?: Parameters<typeof getDraftReportsForCoach>[1] }) {
  const draftReports = await getDraftReportsForCoach(coachId, ownClasses);

  if (!draftReports || draftReports.length === 0) return null;

  return (
    <div className="bg-amber-50 border border-amber-200 rounded-3xl p-5 md:p-6 shadow-sm flex flex-col gap-4 @min-[32rem]:flex-row @min-[32rem]:items-center @min-[32rem]:justify-between bg-[url('/noise.png')]">
      <div className="flex min-w-0 items-start gap-3 md:gap-4 @min-[32rem]:items-center">
        <div className="w-10 h-10 md:w-12 md:h-12 bg-amber-100 rounded-full flex items-center justify-center flex-shrink-0">
          <span className="material-symbols-outlined text-amber-600 text-lg md:text-xl">edit_document</span>
        </div>
        <div>
          <h3 className="text-amber-900 font-bold text-base md:text-lg">Ada {draftReports.length} Draft Rapor Perlu Direview</h3>
          <p className="text-amber-700 text-xs md:text-sm font-medium mt-1">
            AI telah selesai men-generate draf rapor blok. Silakan review dan publish agar bisa dikirim ke orang tua.
          </p>
        </div>
      </div>
      <Link
        href="/coach/reports"
        className="flex w-full shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-xl bg-amber-500 px-5 py-3 text-sm font-bold text-white shadow-sm transition-colors hover:bg-amber-600 @min-[32rem]:w-auto"
      >
        Review Sekarang <span aria-hidden="true" className="material-symbols-outlined text-sm">arrow_forward</span>
      </Link>
    </div>
  );
}
