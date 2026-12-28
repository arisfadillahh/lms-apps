import { isActivityFeeCoveredBySalary, wibDate, type PayrollLine, type PeriodDocument, type Slip } from './model';
import { payrollSessionLabel, sessionDelivery } from './presentation';
import { hasReasonedAttendanceOverride } from './studentAttendanceState';

export const classKinds = { WEEKLY: 'Reguler', EKSKUL: 'Ekskul', TRIAL: 'Trial' } as const;
export type SessionScope = { kind: string; label: string } | 'pending' | null;
export type SessionFilters = { mode: string; children: string; useSummaryCount?: boolean; status: string; kind: string; delivery: string; query: string };
export const emptyFilters: SessionFilters = { mode: '', children: '', status: '', kind: '', delivery: '', query: '' };
export const needsReview = 'Perlu dicek';

export function isClassLine(line: PayrollLine): line is PayrollLine & { kind: keyof typeof classKinds } {
  return !line.summary && Object.hasOwn(classKinds, line.kind);
}

const dayFormat = new Intl.DateTimeFormat('id-ID', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'Asia/Jakarta' });
const longFormat = new Intl.DateTimeFormat('id-ID', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Asia/Jakarta' });

/** Render the stored slip as-is, including fees paid on a partial roster and historical decisions. */
export function classSessions(period: PeriodDocument, slip: Slip) {
  const meetings = new Map(slip.attendance_details?.map(m => [m.key, m]));
  const manual = new Map(period.activities.map(a => [`manual-activity:${a.id}`, a]));
  const corrected = new Set(period.corrections?.flatMap(c => c.linked_activities?.filter(link => link.period_id === period.id).map(link => link.key) ?? []));

  return slip.lines.filter(isClassLine).map(line => {
    const meeting = meetings.get(line.key);
    const override = period.overrides[line.key];
    const activity = manual.get(line.key);
    const cancelled = meeting?.cancelled || line.details.includes('Aktivitas dibatalkan');
    const pending = ['PARTIAL', 'PENDING'].includes(line.attendance_status ?? '') && !hasReasonedAttendanceOverride(override);
    const status = cancelled ? 'Dibatalkan' : pending ? needsReview
      : override?.excluded ? 'Dikecualikan'
      : line.override_reason || override || activity?.correction_origin || corrected.has(line.key) || line.teaching_confirmed !== undefined ? 'Dikoreksi'
      : line.attendance_status === 'ALL_ABSENT' ? 'Tidak hadir' : 'Normal';
    const delivery = sessionDelivery(line, meeting);
    const mode = line.mode ?? meeting?.mode;
    const students = line.students ?? meeting?.students;
    const salary = !!mode && line.amount === 0 && line.fee_eligible !== false && !cancelled && !pending
      && !override?.excluded && override?.amount === undefined && line.attendance_status !== 'ALL_ABSENT'
      && isActivityFeeCoveredBySalary(slip.kind, slip.contract, line.kind, mode);
    const date = Date.parse(line.date);
    const day = Number.isFinite(date) ? wibDate(line.date) : '';
    const shortDate = day ? dayFormat.format(date) : 'Tanpa tanggal';
    const longDate = day ? longFormat.format(date) : 'Tanpa tanggal';
    // Old manually entered labels append the admin's reason. Keep it on the individual session.
    const isManual = line.key.startsWith('manual-activity:');
    const name = isManual && !activity?.correction_origin ? line.label.split(' — ')[0] : line.label;
    const group = JSON.stringify([name, line.kind, mode, delivery]);
    const search = [name, day, shortDate, longDate, classKinds[line.kind], delivery].join(' ').toLowerCase();
    return { line, name, isManual, group, day, shortDate, longDate, search, status, mode, students, delivery, salary };
  }).sort((a,b) => a.day.localeCompare(b.day) || Date.parse(a.line.date) - Date.parse(b.line.date));
}
export type ClassSession = ReturnType<typeof classSessions>[number];

export function initialFilters(rows: ClassSession[], scope: SessionScope, slip: Slip): SessionFilters {
  if (!scope) return emptyFilters;
  if (scope === 'pending') return { ...emptyFilters, status: needsReview };
  const match = rows.find(r => r.line.kind === scope.kind && payrollSessionLabel(slip, r.line) === scope.label);
  // Match the exact summary category, including missing fields on historical slips.
  return { ...emptyFilters, kind: scope.kind, delivery: match?.delivery ?? 'unknown',
    children: scope.kind === 'TRIAL' ? '' : String(match?.line.students ?? 'unknown'), useSummaryCount: scope.kind !== 'TRIAL' };
}

export function filterSessions(rows: ClassSession[], filters: SessionFilters) {
  const { query, children, delivery, kind, mode, status } = filters;
  const text = query.trim().toLowerCase().replace(/\s+/g, ' ').replace(/^0(?=\d )/, '');
  const isDate = /^\d{1,2} [a-z]/.test(text);
  const matching = rows.filter(r => {
    const count = filters.useSummaryCount ? r.line.students : r.students;
    return (!delivery || (r.delivery ?? 'unknown') === delivery) && (!kind || r.line.kind === kind)
      && (!children || (children === '3+' ? (count ?? 0) >= 3 : String(count ?? 'unknown') === children))
      && (isDate ? r.search.includes(' ' + text) : r.search.includes(text));
  });
  const tabs = matching.filter(r => !status || r.status === status);
  const pending = matching.filter(r => r.status === needsReview && (!mode || r.mode === mode)).length;
  const visible = tabs.filter(r => !mode || mode === r.mode);
  return { tabs, pending, visible };
}

export function groupSessions(rows: ClassSession[], field: 'group' | 'day') {
  const result = new Map<string, ClassSession[]>();
  for (const row of rows) {
    const key = row[field];
    const existing = result.get(key);
    if (existing) existing.push(row);
    else result.set(key, [row]);
  }
  return result;
}

export function sessionFee(rows: ClassSession[]) {
  return rows.reduce((total, r) => total + r.line.amount, 0);
}
