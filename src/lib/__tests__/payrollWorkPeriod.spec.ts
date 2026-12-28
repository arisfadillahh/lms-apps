import { describe, expect, it } from 'vitest';
import { createPeriod, markTransferred, reverseTransfer, type PeriodDocument, type Slip } from '@/lib/payroll/model';
import { payrollWorkPeriod } from '@/lib/payroll/workPeriod';

const now = new Date('2026-12-25T17:00:00Z');
const slip = (id: string, total: number): Slip => ({
  profile_id: id, user_id: id, kind: 'COACH', name: id, job_title: 'Coach', contract: 'MITRA', lines: [], total,
});
function december() {
  const p = createPeriod(2026, 12);
  p.slips = [slip('one', 100), slip('two', 200), slip('zero', 0)];
  return p;
}
const choose = (...periods: PeriodDocument[]) => payrollWorkPeriod(periods.map(document => ({ id: document.id, revision: 1, document })), now);

describe('periode yang dibuka ketika admin masuk', () => {
  it('membuka draf terakhir yang jatuh tempo walau periode baru sudah dibuat', () => {
    const old = { ...december(), id: '2026-11' };
    const current = { ...december(), id: '2027-01' };
    expect(choose(old, current, december())).toBe('2026-12');
    expect(choose(current, december(), old)).toBe('2026-12');
  });
  it('menunggu semua penerima bernominal positif dan memperhitungkan pembatalan transfer', () => {
    const p = december();
    p.status = 'FINAL';
    const partial = markTransferred(p, ['one'], 'admin', 'bank', now);
    expect(choose(partial)).toBe('2026-12');
    const paid = markTransferred(partial, ['two'], 'admin', 'bank', now);
    expect(choose(paid)).toBe('2027-01');
    expect(choose(reverseTransfer(paid, paid.transfers[0].id, 'admin', 'Transfer dibatalkan', now))).toBe('2026-12');
    paid.slips[0].total += 1;
    expect(choose(paid)).toBe('2026-12');
  });
  it('melewati arsip impor, periode kosong dan periode mendatang', () => {
    const archive = { ...december(), id: '2026-10', legacy_imports: [{}] as PeriodDocument['legacy_imports'] };
    expect(choose(archive, createPeriod(2026, 12), { ...december(), id: '2027-02' })).toBe('2027-01');
    expect(choose()).toBe('2027-01');
  });
});
