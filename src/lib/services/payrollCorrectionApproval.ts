import 'server-only';
import { randomUUID } from 'node:crypto';
import { getPayrollConfig, getPayrollPeriod } from '@/lib/dao/payrollDao';
import { currentPeriod, PayrollError, reviewCorrection, wibDate, type PeriodDocument, type PeriodRecord, type CorrectionRequest } from '@/lib/payroll/model';
import { attendancePeriodView } from '@/lib/payroll/attendanceView';
import type { CorrectionResolution } from '@/lib/payroll/validation';
import { computePayroll, requireDraft } from './payroll';

function sameActivity(label: string, proposed: string) {
  const normalize = (value: string) => value.trim().toLowerCase().replace(/\s+/g, ' ');
  const existing = normalize(label), next = normalize(proposed);
  // Older manual rows append the reason to the activity name.
  return existing === next || existing.startsWith(next + ' — ');
}

// A session from another month carries its own reference to the decision.
export function requireUnlinkedLine(period: PeriodDocument, key: string) {
  if (period.corrections?.some(c => c.linked_activities?.some(link => link.period_id === period.id && link.key === key))
    || period.activities.some(a => a.correction_origin && key === `manual-activity:${a.id}`)) {
    throw new PayrollError('Baris ini terkait koreksi yang disetujui. Gunakan penyesuaian beralasan tanpa menghapus atau memindahkan baris.', 409);
  }
}

// Prepare all affected drafts before committing anything, including the coach's decision.
export async function prepareCorrectionApproval(source: PeriodRecord, id: string, resolution: CorrectionResolution,
  actor: string, reason: string, now: Date): Promise<PeriodRecord[]> {
  requireDraft(source);
  const origin = structuredClone(source);
  const request = origin.document.corrections?.find(r => r.id === id);
  if (!request) throw new PayrollError('Pengajuan tidak ditemukan.', 404);
  if (request.status === 'REJECTED' || request.linked_activities?.length) throw new PayrollError('Pengajuan sudah ditangani.', 409);
  const { people } = await getPayrollConfig();
  const coach = people.find(p => p.user_id === request.user_id && p.kind === 'COACH' && p.active);
  if (!coach) throw new PayrollError('Profil coach tidak aktif.');
  const records = new Map([[origin.id, origin]]);
  const links: NonNullable<CorrectionRequest['linked_activities']> = [];
  if ('sourceKey' in resolution) {
    const activity = attendancePeriodView(origin).activities.find(a => a.profile_id === coach.id && a.key === resolution.sourceKey);
    if (!activity) throw new PayrollError('Aktivitas tidak ada di rincian coach ini.', 409);
    links.push({ period_id: origin.id, key: activity.key, date: activity.date });
  } else {
    for (const day of resolution.dates) {
      if (day > wibDate(now) || day < '2020-01-01') throw new PayrollError('Pilih tanggal sesi yang sudah berlangsung.');
      const date = day + 'T00:00:00+07:00';
      const target = currentPeriod(new Date(date)).id;
      const record = records.get(target) ?? await getPayrollPeriod(target);
      if (!record) throw new PayrollError(`Buat periode ${target} terlebih dahulu. Belum ada perubahan yang disimpan.`);
      requireDraft(record);
      records.set(target, record);
      const activityId = randomUUID();
      record.document.activities.push({
        id: activityId, correction_origin: { period_id: source.id, id, at: request.at }, profile_id: coach.id, date, label: resolution.label, kind: resolution.kind,
        students: resolution.students, delivery: resolution.delivery, mode: resolution.mode,
      });
      links.push({ period_id: target, key: `manual-activity:${activityId}`, date });
    }
  }
  for (const record of records.values()) {
    const own = links.filter(link => link.period_id === record.id);
    if (!own.length) continue;
    record.document = await computePayroll(record.document, now, actor);
    const slip = record.document.slips.find(s => s.profile_id === coach.id && s.user_id === request.user_id);
    for (const link of own) {
      const line = slip?.lines.find(l => l.key === link.key);
      if (!line) throw new PayrollError(`Sesi belum bisa masuk rincian ${record.id}. Periksa kontrak, tarif dan tanggal.`);
      if ('dates' in resolution && slip?.lines.some(l => l.key !== line.key && l.date && wibDate(l.date) === wibDate(line.date)
        && l.kind === line.kind && sameActivity(l.label, resolution.label))) {
        throw new PayrollError(`Sesi ${resolution.label} pada ${wibDate(line.date)} sudah tercatat. Periksa aktivitas yang ada.`, 409);
      }
    }
  }
  // Old DONE requests were replies only. Preserve the original reply when linking them.
  if (request.status !== 'DONE') origin.document = reviewCorrection(origin.document, id, 'DONE', actor, reason, now);
  origin.document.corrections!.find(r => r.id === id)!.linked_activities = links;
  return [...records.values()];
}
