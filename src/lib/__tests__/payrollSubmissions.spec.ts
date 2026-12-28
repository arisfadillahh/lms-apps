import { describe, expect, it } from 'vitest';
import { createPeriod, reviewCorrection, type Slip } from '@/lib/payroll/model';
import { activityDates, needsReview, submissionImpact, submissionsByRecipient, type Reimbursement, type Submission } from '@/lib/payroll/submissions';
import type { ActivityRequest } from '@/lib/payroll/activityRequests';

const date = '2026-12-25T16:59:59Z';
const request: ActivityRequest = {
  id: 'event', coach_id: 'coach', label: 'Workshop', kind: 'EVENT', mode: 'MITRA', activity_at: date, notes: 'Online',
  status: 'APPROVED', revision: 1, review_reason: 'Sesuai', reviewed_by: 'admin', reviewed_at: date, created_at: date,
};
const receipt: Reimbursement = {
  id: 'receipt', periodId: '2026-12', profileId: 'staff', recipientName: 'Demo', amount: 12000, title: 'Biaya kelas',
  status: 'PENDING', submittedAt: date, reviewNote: null, revision: 0, evidenceUrl: '/private',
};
const slip: Slip = {
  profile_id: 'profile', user_id: 'coach', name: 'Demo', kind: 'COACH', job_title: 'Coach', contract: 'MITRA', total: 45000,
  lines: [{ key: 'request:event', label: 'Workshop', kind: 'EVENT', date, amount: 45000, quantity: 1, rate: 45000, details: '' }],
};
function draft() {
  const period = createPeriod(2026, 12);
  period.calculated_at = date;
  period.slips = [structuredClone(slip), { ...slip, kind: 'STAFF', profile_id: 'staff', user_id: null, lines: [], total: 0 }];
  period.corrections = [{ id: 'note', status: 'WAITING', user_id: 'coach', message: 'Kelas 19, 25 dan 26', at: date }];
  return period;
}

describe('pengajuan di rincian admin', () => {
  it('memisahkan pemilik bernama sama dan membatasi aktivitas serta reimbursement pada periode WIB', () => {
    const period = draft();
    expect(activityDates(period)).toEqual({ min: '2026-11-26', max: '2026-12-25' });
    const items = submissionsByRecipient(period, [request, { ...request, id: 'next', activity_at: '2026-12-25T17:00:00Z' },
      { ...request, coach_id: 'staff' }], [receipt, { ...receipt, periodId: '2027-01' }]);
    expect(items.get('profile')?.map(i => i.type)).toEqual(['correction', 'activity']);
    expect(items.get('staff')).toEqual([{ type: 'reimbursement', request: receipt }]);
    expect(items.get('profile')?.filter(i => needsReview(i.request))).toHaveLength(1);
  });
  it('mempertahankan riwayat selesai tanpa menambahkan sesi atau mengubah nominal', () => {
    const period = draft();
    const done = reviewCorrection(period, 'note', 'DONE', 'admin', 'Sudah diperiksa');
    const [item] = submissionsByRecipient(done, [], []).get('profile')!;
    expect(needsReview(item.request)).toBe(false);
    expect(submissionImpact(item, done, slip)).toMatch(/belum tertaut/);
    expect(done.slips).toEqual(period.slips);
    expect(done.activities).toHaveLength(0);
  });
  it('memeriksa kunci baris, status hitung, nominal khusus dan pengecualian sebelum menyatakan aktivitas tercatat', () => {
    const p = draft(), s = p.slips[0];
    const item: Submission = { type: 'activity', request };
    expect(submissionImpact(item, p, s)).toContain('45.000');
    expect(submissionImpact(item, p, p.slips[1])).toMatch(/Belum ada/);
    p.overrides['request:event'] = { excluded: true, amount: 45000, reason: 'Nominal khusus' };
    expect(submissionImpact(item, p, s)).toContain('45.000');
    s.lines[0].amount = 0;
    expect(submissionImpact(item, p, s)).toMatch(/Dikecualikan/);
    p.overrides = {};
    expect(submissionImpact(item, p, s)).toMatch(/tanpa tambahan/);
    p.calculated_at = null;
    expect(submissionImpact(item, p, s)).toMatch(/Perbarui/);
    expect(submissionImpact({ type: 'activity', request: { ...request, status: 'REJECTED' } }, p, s)).toMatch(/Perbarui/);
  });
  it('hanya menyatakan reimbursement masuk ketika ada komponen sesuai pada rincian', () => {
    const p = draft(), s = p.slips[1];
    expect(submissionImpact({ type: 'reimbursement', request: receipt }, p, s)).toMatch(/Belum masuk/);
    const item: Submission = { type: 'reimbursement', request: { ...receipt, status: 'APPROVED' } };
    expect(submissionImpact(item, p, s)).toMatch(/Belum ada/);
    s.lines.push({ ...slip.lines[0], key: 'component:reimbursement:receipt', amount: 12000 });
    expect(submissionImpact(item, p, s)).toContain('12.000');
  });
});
