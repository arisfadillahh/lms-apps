import { describe, expect, it } from 'vitest';
import { createPeriod, type PayrollLine, type Slip } from '../payroll/model';
import { classSessions, emptyFilters, filterSessions, groupSessions, initialFilters, needsReview, sessionFee } from '../payroll/classSessions';
import { payrollSessionLabel } from '../payroll/presentation';

function line(key: string, extra: Partial<PayrollLine> = {}): PayrollLine {
  return { key, label: 'Coding', kind: 'WEEKLY', date: '2026-12-01T01:00:00Z', amount: 70000, rate: 70000,
    quantity: 1, mode: 'MITRA', students: 1, details: 'WEEKLY · ONLINE · 1 anak aktif', ...extra };
}
function slip(...lines: PayrollLine[]): Slip {
  return { profile_id: 'c1', user_id: 'u1', name: 'Coach Demo', kind: 'COACH', job_title: 'Coach',
    contract: 'FULLTIME', total: lines.reduce((sum, row) => sum + row.amount, 0), lines };
}

describe('coach payroll class detail', () => {
  it('separates modes, kinds and locations without counting summaries or non-class amounts', () => {
    const s = slip(line('full', { mode: 'FULLTIME', amount: 0 }), line('mitra'), line('two', { students: 2, amount: 80000 }),
      line('offline', { details: 'WEEKLY · OFFLINE · 1 anak aktif', amount: 95000 }),
      line('ekskul', { kind: 'EKSKUL' }), line('trial', { kind: 'TRIAL', amount: 0 }),
      ...['EVENT', 'TRANSPORT', 'ADJUSTMENT', 'SALARY', 'GOAL', 'ALLOWANCE'].map(kind => line(kind, { kind })),
      line('summary', { summary: true }));
    const original = structuredClone(s);
    const rows = classSessions(createPeriod(2026, 12), s);
    expect(rows).toHaveLength(6);
    expect(groupSessions(rows, 'group').size).toBe(5);
    expect(rows.filter(r => r.salary).map(r => r.line.key)).toEqual(['full', 'trial']);
    expect(sessionFee(rows)).toBe(315000);
    expect(s).toEqual(original);
  });

  it('combines filters, counts tabs per session and retains stored fees for partial attendance', () => {
    const p = createPeriod(2026, 12);
    p.overrides.partial = { mode: 'MITRA', reason: 'Pindah mode' };
    const rows = classSessions(p, slip(line('full', { mode: 'FULLTIME', amount: 0 }), line('regular'),
      line('partial', { amount: 90000, attendance_status: 'PARTIAL', fee_eligible: true }), line('other', { students: 2 })));
    const filters = { ...emptyFilters, mode: 'MITRA', children: '1', query: 'CODing', status: 'Normal' };
    const { visible, tabs, pending } = filterSessions(rows, filters);
    expect(tabs).toHaveLength(2);
    expect(pending).toBe(1);
    expect(visible.map(r => r.line.key)).toEqual(['regular']);
    expect(sessionFee(filterSessions(rows, { ...filters, status: needsReview }).visible)).toBe(90000);
    expect(sessionFee(rows)).toBe(230000);
  });

  it('distinguishes exceptions from normal or unresolved sessions and salary coverage', () => {
    const p = createPeriod(2026, 12);
    p.overrides.amount = { amount: 0, reason: 'Nominal disepakati' };
    p.overrides.excluded = { excluded: true, reason: 'Dikeluarkan admin' };
    const full = (key: string, extra: Partial<PayrollLine>) => line(key, { mode: 'FULLTIME', amount: 0, ...extra });
    const rows = classSessions(p, slip(full('pending', { attendance_status: 'PENDING' }),
      full('absent', { attendance_status: 'ALL_ABSENT' }), full('cancel', { details: 'Aktivitas dibatalkan', attendance_status: 'PENDING' }),
      full('amount', { attendance_status: 'PENDING' }), full('excluded', { attendance_status: 'PENDING' }),
      full('manual', { override_reason: 'Disepakati', amount: 85000 })));
    expect(rows.map(r => r.status)).toEqual([needsReview, 'Tidak hadir', 'Dibatalkan', 'Dikoreksi', 'Dikecualikan', 'Dikoreksi']);
    expect(rows.some(r => r.salary)).toBe(false);
    expect(sessionFee(rows)).toBe(85000);
  });

  it('sorts by Jakarta date and matches 1 Des separately from 11 and 21 Des', () => {
    const rows = classSessions(createPeriod(2026, 12), slip(line('21', { date: '2026-12-21T00:00:00Z' }),
      line('1', { date: '2026-11-30T17:15:00Z' }), line('11', { date: '2026-12-11T01:00:00Z' })));
    expect([...groupSessions(rows, 'day').keys()]).toEqual(['2026-12-01', '2026-12-11', '2026-12-21']);
    for (const query of ['1 Des', '01 des', '1 Desember', '2026-12-01']) {
      expect(filterSessions(rows, { ...emptyFilters, query }).visible.map(r => r.line.key)).toEqual(['1']);
    }
  });

  it('keeps the exact summary selection distinct from 3+ and unspecified delivery or count', () => {
    const s = slip(line('a', { students: 3 }), line('b', { students: 4 }),
      line('no-delivery', { details: '', students: 3, amount: 0 }), line('no-count', { students: undefined }));
    s.attendance_details = [{ key: 'no-count', date: s.lines[3].date, user_id: 'u1', label: 'Coding',
      kind: 'WEEKLY', delivery: 'ONLINE', students: 3, cancelled: false }];
    const rows = classSessions(createPeriod(2026, 12), s);
    for (const l of s.lines) {
      const filters = initialFilters(rows, { kind: l.kind, label: payrollSessionLabel(s, l) }, s);
      expect(filterSessions(rows, filters).visible.map(r => r.line.key)).toEqual([l.key]);
    }
    expect(filterSessions(rows, { ...emptyFilters, children: '3+', delivery: 'ONLINE' }).visible).toHaveLength(3);
  });

  it('preserves approved class names, isolates old manual notes and marks linked corrections', () => {
    const p = createPeriod(2026, 12);
    const date = '2026-12-01T00:00:00Z';
    p.activities = ['Pagi', 'Siang'].map(id => ({ id, label: 'Coding — ' + id, date, mode: 'MITRA', kind: 'WEEKLY',
      profile_id: 'c1', correction_origin: { period_id: p.id, id, at: date } }));
    p.corrections = [{ id: 'req', user_id: 'u1', message: 'Cek sesi', status: 'DONE', at: date,
      linked_activities: [{ period_id: p.id, key: 'existing', date }] }];
    const rows = classSessions(p, slip(...p.activities.map(a => line('manual-activity:' + a.id, { label: a.label })),
      line('existing'), line('manual-activity:old', { label: 'Coding — Alasan admin' })));
    expect(rows.map(r => r.name)).toEqual(['Coding — Pagi', 'Coding — Siang', 'Coding', 'Coding']);
    expect(rows.map(r => r.status)).toEqual(['Dikoreksi', 'Dikoreksi', 'Dikoreksi', 'Normal']);
  });
});
