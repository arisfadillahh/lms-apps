import { beforeEach, describe, expect, it, vi } from 'vitest';
import { calculatePeriod, createPeriod, DEFAULT_RATES, type PeriodRecord } from '@/lib/payroll/model';
import { payrollCommandSchema, type CorrectionResolution } from '@/lib/payroll/validation';
import { suggestedDates, submissionsByRecipient } from '@/lib/payroll/submissions';
import { prepareCorrectionApproval, requireUnlinkedLine } from '@/lib/services/payrollCorrectionApproval';

vi.mock('server-only', () => ({}));
const db = vi.hoisted(() => ({ getPayrollPeriod: vi.fn(), getPayrollConfig: vi.fn() }));
vi.mock('@/lib/dao/payrollDao', () => db);
vi.mock('@/lib/services/payrollNotifications', () => ({ attendanceAdmins: async () => [] }));
vi.mock('@/lib/supabaseServer', () => ({}));
vi.mock('@/lib/services/payroll', async importOriginal => ({
  ...await importOriginal<typeof import('@/lib/services/payroll')>(),
  computePayroll: (period: PeriodRecord['document'], now: Date) => calculatePeriod({ period, now, ...config, activities: [] }),
}));
const now = new Date('2026-12-28T08:00:00Z');
const id = '20000000-0000-4000-8000-000000000001';
const config = {
  people: [{ id: 'p', user_id: 'u', kind: 'COACH' as const, name: 'Coach', job_title: '', active: true, staff_phone: null }],
  terms: [{ profile_id: 'p', effective_from: '2020-01-01', contract: 'MITRA' as const, base_salary: 0 }],
  cards: [{ effective_from: '2020-01-01', rates: DEFAULT_RATES }],
};
const base = () => {
  const document = createPeriod(2026, 12);
  document.corrections = [{ id, user_id: 'u', at: now.toISOString(), status: 'WAITING', message: '19 Desember 2026, 25 Desember 2026, 26 Desember 2026' }];
  return { id: document.id, document, revision: 1 };
};
const resolution = { dates: ['2026-12-19', '2026-12-25', '2026-12-26'], label: 'Holiday — Minecraft', kind: 'WEEKLY', mode: 'MITRA', delivery: 'ONLINE', students: 1 } as const;
const approve = (source: PeriodRecord, input: CorrectionResolution) => prepareCorrectionApproval(source, id, input, 'admin', 'Sudah diverifikasi', now);
beforeEach(() => {
  db.getPayrollConfig.mockResolvedValue(config);
  db.getPayrollPeriod.mockResolvedValue({ id: '2027-01', revision: 2, document: createPeriod(2027, 1) });
});
describe('approval of a correction updates actual payroll lines', () => {
  it('accepts only two decisions and requires a resolution to approve', () => {
    const command = { action: 'reviewCorrection', id, periodId: '2026-12', revision: 1, reason: 'Sudah diperiksa' };
    for (const status of ['IN_PROGRESS', 'DONE']) expect(payrollCommandSchema.safeParse({ ...command, status }).success).toBe(false);
    expect(payrollCommandSchema.safeParse({ ...command, status: 'REJECTED' }).success).toBe(true);
    expect(payrollCommandSchema.safeParse({ ...command, status: 'DONE', resolution }).success).toBe(true);
    expect(payrollCommandSchema.safeParse({ ...command, status: 'DONE', resolution: { ...resolution, dates: ['2026-12-19','2026-12-19'] } }).success).toBe(false);
  });
  it('suggests complete dates and adds one payable line per date across the year boundary', async () => {
    const source = base();
    const dates = suggestedDates(source.document.corrections![0].message + ', 31 Februari 2026, 19 Desember 2026');
    expect(dates).toEqual(resolution.dates);
    const [dec, jan] = await approve(source, { ...resolution, dates });
    expect([dec, jan].map(r => r.document.slips[0].lines.length)).toEqual([2,1]);
    expect([dec, jan].map(r => r.document.slips[0].total)).toEqual([140000,70000]);
    expect(dec.document.corrections![0].linked_activities?.map(a => a.period_id)).toEqual(['2026-12','2026-12','2027-01']);
    expect(submissionsByRecipient(jan.document, [], []).get('p')?.[0].request).toMatchObject({ status: 'DONE', message: 'Koreksi dari periode 2026-12' });
    expect(source.document.corrections![0].status).toBe('WAITING');
    await expect(approve(dec, { ...resolution, dates })).rejects.toThrow(/ditangani/);
  });
  it('supports old replies and links existing own lines without duplication', async () => {
    const source = base();
    Object.assign(source.document.corrections![0], { status: 'DONE', response: 'Balasan lama' });
    const [dec] = await approve(source, { ...resolution, dates: ['2026-12-19'] });
    expect(dec.document.corrections![0].response).toBe('Balasan lama');
    dec.document.corrections = base().document.corrections;
    await expect(approve(dec, { ...resolution, dates: ['2026-12-19'], label: 'HOLIDAY  — Minecraft' })).rejects.toThrow(/sudah tercatat/);
    await expect(approve(dec, { sourceKey: 'other' })).rejects.toThrow(/coach ini/);
    const [linked] = await approve(dec, { sourceKey: dec.document.slips[0].lines[0].key });
    expect(linked.document.slips[0].total).toBe(dec.document.slips[0].total);
  });
  it('keeps the approved rows attached to their original recipient, even in another period', async () => {
    const [dec, jan] = await approve(base(), { ...resolution, dates: [...resolution.dates] });
    for (const { document } of [dec, jan]) {
      const line = document.slips[0].lines[0];
      expect(() => requireUnlinkedLine(document, line.key)).toThrow(/terkait koreksi/);
      expect(() => requireUnlinkedLine(document, 'manual-activity:other')).not.toThrow();
    }
    dec.document.corrections![0].linked_activities!.push({ period_id: dec.id, key: 'component:extra', date: '2026-12-26' });
    expect(() => requireUnlinkedLine(dec.document, 'component:extra')).toThrow(/terkait koreksi/);
  });
  it('never closes a request if another period is final or missing', async () => {
    const source = base();
    db.getPayrollPeriod.mockResolvedValueOnce({ document: { ...createPeriod(2027, 1), status: 'FINAL' } }).mockResolvedValueOnce(null);
    const input = { ...resolution, dates: [...resolution.dates] };
    await expect(approve(source, input)).rejects.toThrow(/final/);
    await expect(approve(source, input)).rejects.toThrow(/Buat periode/);
    expect(source.document).toEqual(base().document);
  });
});
