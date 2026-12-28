import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import PayrollRecapDelivery from '@/app/(admin)/admin/payroll/PayrollRecapDelivery';
import { createPeriod, type PayrollDelivery, type PayrollPerson } from '@/lib/payroll/model';

function person(id: string, kind: PayrollPerson['kind']): PayrollPerson {
  return { id, name: id, kind, active: true, user_id: null, job_title: kind, staff_phone: null };
}

function fixture(people: PayrollPerson[]) {
  const period = createPeriod(2026, 12);
  const clock = Date.parse(period.correction_deadline) + 1000;
  function record(id: string, kind: PayrollDelivery['kind'], status: PayrollDelivery['status'], manual = false) {
    period.deliveries[`${id}:period:${kind}${manual ? ':MANUAL' : ''}`] = {
      profile_id: id, kind, status, version: 1, at: period.correction_deadline, token: 'test',
    };
  }
  function render() {
    return renderToStaticMarkup(<PayrollRecapDelivery people={people} period={period} clock={clock} busy={false} send={() => {}} />);
  }
  return { period, record, render };
}

describe('status pengiriman payroll per jenis pesan', () => {
  it('counts staff links separately and never offers to resend ten delivered recaps and four delivered links', () => {
    const coaches = Array.from({ length: 10 }, (_, i) => person('coach-' + i, 'COACH'));
    const staff = Array.from({ length: 4 }, (_, i) => person('staff-' + i, 'STAFF'));
    const { record, render } = fixture([...coaches, ...staff]);
    coaches.forEach(p => record(p.id, 'RECAP', 'SENT'));
    staff.forEach(p => record(p.id, 'REIMBURSEMENT', 'SENT'));
    const html = render();
    expect(html).not.toMatch(/belum terkirim|Belum dikirim|<button/);
    expect(html).toContain('Rekap coach · 10 via WA');
    expect(html).toContain('Link reimbursement staf · 4 via WA');
    expect(html.match(/Terkirim WA/g)).toHaveLength(14);
  });

  it('does not interchange message types or include staff, inactive people or in-flight sends in the recap batch', () => {
    const { record, render } = fixture([
      person('coach', 'COACH'), person('staff', 'STAFF'), person('busy', 'COACH'),
      { ...person('inactive', 'COACH'), active: false },
    ]);
    record('coach', 'REIMBURSEMENT', 'SENT');
    record('staff', 'RECAP', 'SENT', true);
    record('staff', 'REIMBURSEMENT', 'NO_CONTACT');
    record('busy', 'RECAP', 'SENDING');
    record('busy', 'RECAP', 'FAILED', true);
    const html = render();
    expect(html).toContain('Kirim rekap ke 1 coach');
    expect(html).toContain('Nomor belum ada');
    expect(html).toContain('Sedang dikirim');
    expect(html).not.toMatch(/inactive|Terkirim WA/);
  });

  it('keeps a successful delivery after a failed attempt and counts manual links only once', () => {
    const { record, render } = fixture([person('A', 'STAFF'), person('B', 'STAFF'), person('C', 'COACH')]);
    record('A', 'REIMBURSEMENT', 'SENT');
    record('A', 'REIMBURSEMENT', 'FAILED', true);
    record('B', 'REIMBURSEMENT', 'LMS_ONLY', true);
    record('C', 'RECAP', 'LMS_ONLY', true);
    const html = render();
    expect(html).toContain('Link reimbursement staf · 1 via WA · 1 di LMS');
    expect(html).not.toMatch(/Gagal|<button/);
  });

  it('keeps the scoped extension action separate from an earlier successful staff link', () => {
    const { period, record, render } = fixture([person('A', 'STAFF')]);
    period.reimbursement_extension = { profile_id: 'A', expires_at: period.ends_at };
    record('A', 'REIMBURSEMENT', 'SENDING');
    expect(render()).toMatch(/<button[^>]* disabled=/);
    record('A', 'REIMBURSEMENT', 'SENT');
    expect(render()).toContain('Kirim link reimbursement');
    expect(render()).not.toMatch(/<button[^>]* disabled=/);
    record('A', 'REIMBURSEMENT', 'SENT', true);
    expect(render()).not.toContain('<button');
  });
});
