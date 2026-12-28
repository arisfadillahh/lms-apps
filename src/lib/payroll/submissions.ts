import type { ActivityRequest } from './activityRequests';
import type { CorrectionRequest, PeriodDocument, Slip } from './model';
import type { adminReimbursementList } from '../services/payrollReimbursements';
import { inPeriod, wibDate } from './model';
import { rupiah } from './presentation';

export type Reimbursement = Awaited<ReturnType<typeof adminReimbursementList>>['requests'][number];
type Correction = Omit<CorrectionRequest, 'reviewed_by'>;
export type Submission =
  | { type: 'correction'; request: Correction }
  | { type: 'activity'; request: ActivityRequest }
  | { type: 'reimbursement'; request: Reimbursement };

export function needsReview({ status }: { status: Submission['request']['status'] }) {
  return status === 'WAITING' || status === 'IN_PROGRESS' || status === 'PENDING';
}

export function submissionsByRecipient(period: PeriodDocument, activities: ActivityRequest[], reimbursements: Reimbursement[]) {
  const profiles = new Map(period.slips.flatMap(s => s.kind === 'COACH' && s.user_id ? [[s.user_id, s.profile_id] as const] : []));
  const result = new Map<string, Submission[]>();
  function append(profile: string | undefined, item: Submission) {
    if (!profile) return;
    const items = result.get(profile) ?? [];
    items.push(item);
    result.set(profile, items);
  }
  for (const request of period.corrections ?? []) append(profiles.get(request.user_id), { type: 'correction', request });
  // A cross-period approval leaves a local reference on each resulting manual session.
  const linked = new Map<string, Correction>();
  for (const activity of period.activities) {
    const origin = activity.correction_origin;
    if (!origin || origin.period_id === period.id) continue;
    const owner = period.slips.find(s => s.profile_id === activity.profile_id);
    if (!owner?.user_id) continue;
    const key = `${origin.period_id}:${origin.id}:${owner.user_id}`;
    let request = linked.get(key);
    if (!request) {
      request = { id: key, user_id: owner.user_id, at: origin.at, status: 'DONE', message: `Koreksi dari periode ${origin.period_id}`, linked_activities: [] };
      linked.set(key, request);
      append(owner.profile_id, { type: 'correction', request });
    }
    request.linked_activities!.push({ period_id: period.id, key: `manual-activity:${activity.id}`, date: activity.date });
  }
  for (const request of activities) {
    if (inPeriod(request.activity_at, period)) append(profiles.get(request.coach_id), { type: 'activity', request });
  }
  for (const request of reimbursements) {
    if (request.periodId === period.id) append(request.profileId, { type: 'reimbursement', request });
  }
  return result;
}

// Historical replies may have no linked sessions. Never infer payment from a status alone.
export function submissionImpact(item: Submission, period: PeriodDocument, slip: Slip) {
  if (item.type === 'correction') {
    const links = item.request.linked_activities;
    if (!links?.length) return item.request.status === 'DONE' ? 'Koreksi lama belum tertaut ke sesi. Periksa rincian agar tidak mencatat dua kali.'
      : item.request.status === 'REJECTED' ? 'Tidak ada sesi yang ditambahkan.' : 'Setujui untuk memasukkan sesi ke rincian.';
    return links.map(link => {
      const day = link.date ? wibDate(link.date) : 'Rekap';
      if (link.period_id !== period.id) return `${day} · Lihat periode ${link.period_id}`;
      const line = slip.lines.find(l => l.key === link.key);
      return `${day} · ${!period.calculated_at ? 'Perbarui rekap' : !line ? 'Sesi tidak ditemukan' : line.label + ' · ' + rupiah(line.amount)}`;
    }).join('\n');
  }
  const key = item.type === 'activity' ? `request:${item.request.id}` : `component:reimbursement:${item.request.id}`;
  const line = slip.lines.find(l => l.key === key);
  if (item.request.status === 'PENDING') return 'Belum masuk hitungan.';
  if (!period.calculated_at || (line && item.request.status === 'REJECTED')) return 'Perbarui rekap untuk memastikan hasilnya.';
  if (item.request.status === 'REJECTED') return 'Tidak masuk hitungan.';
  if (period.overrides[key]?.excluded) {
    return line?.amount ? `Nominal khusus tetap tercatat · ${rupiah(line.amount)}` : 'Dikecualikan dari hitungan.';
  }
  if (!line) return 'Belum ada di rincian penerima ini.';
  if (line.amount_pending) return 'Nominal belum ditentukan.';
  return line.amount === 0 ? 'Tercatat tanpa tambahan nominal.' : `Tercatat di rekap · ${rupiah(line.amount)}`;
}

export function activityDates(period: Pick<PeriodDocument, 'starts_at' | 'ends_at'>) {
  return { min: wibDate(period.starts_at), max: wibDate(new Date(Date.parse(period.ends_at) - 1)) };
}

// Only complete, unambiguous dates become editable suggestions. Never guess the pay period from the submission date.
export function suggestedDates(message: string) {
  const months = 'januari februari maret april mei juni juli agustus september oktober november desember'.split(' ');
  const dates = new Set<string>();
  for (const match of message.toLowerCase().matchAll(/\b(20\d\d-\d\d-\d\d)|(\d{1,2})\s+([a-z]+)\s+(20\d\d)\b/g)) {
    const iso = match[1] ?? `${match[4]}-${String(months.indexOf(match[3]) + 1).padStart(2, '0')}-${match[2].padStart(2, '0')}`;
    if (Number.isFinite(Date.parse(iso)) && wibDate(iso) === iso) dates.add(iso);
  }
  return [...dates].slice(0, 31);
}
