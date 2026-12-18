import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ generate: vi.fn(), enabled: vi.fn(), rpc: vi.fn() }));
vi.mock('@/lib/services/independentInvoiceGenerator', () => ({ generateIndependentInvoicesForMonth: mocks.generate }));
vi.mock('@/lib/services/invoiceCheckoutServer', () => ({ isInvoiceCheckoutEnabled: mocks.enabled }));
vi.mock('@/lib/supabaseServer', () => ({ getSupabaseAdmin: () => ({ rpc: mocks.rpc }) }));

import { POST } from '@/app/api/cron/monthly-invoices/route';
import { toCheckoutInvoice } from '@/lib/invoiceCheckout';
import type { Invoice } from '@/lib/types/invoice';

const request = (token = 'test-secret') => new Request('http://localhost/api/cron/monthly-invoices', {
  method: 'POST', headers: { Authorization: `Bearer ${token}` },
});

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubEnv('CRON_SECRET', 'test-secret');
  mocks.generate.mockReset().mockResolvedValue({ success: true, generated: 2, skipped: 1, errors: [] });
  mocks.enabled.mockReset().mockReturnValue(true);
  mocks.rpc.mockReset().mockResolvedValue({ data: { prepared: 2, review_count: 0 }, error: null });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe('monthly invoice scheduling in WIB', () => {
  it('refuses unauthorized requests and waits until the 15th WIB', async () => {
    vi.setSystemTime(new Date('2027-01-14T16:59:59Z'));
    expect((await POST(request('wrong'))).status).toBe(401);
    expect(await (await POST(request())).json()).toEqual({ status: 'not_due' });
    expect(mocks.generate).not.toHaveBeenCalled();
    vi.setSystemTime(new Date('2027-01-14T17:00:00Z'));
    expect(await (await POST(request())).json()).toMatchObject({ status: 'completed', year: 2027, month: 1, generated: 2 });
    expect(mocks.generate).toHaveBeenCalledExactlyOnceWith(1, 2027);
    expect(mocks.rpc).toHaveBeenCalledExactlyOnceWith('prepare_monthly_invoice_checkout_links', { p_year: 2027, p_month: 1 });
  });

  it('retries the same cycle after a partial failure', async () => {
    vi.setSystemTime(new Date('2027-01-16T01:00:00Z'));
    mocks.generate.mockResolvedValueOnce({ success: false, generated: 1, skipped: 0, errors: ['specific family'] });
    const failed = await POST(request());
    expect(failed.status).toBe(503);
    expect(await failed.json()).toEqual({ status: 'retry_required', year: 2027, month: 1, generated: 1, skipped: 0, reviewCount: 1, linksPrepared: 0 });
    expect(mocks.rpc).not.toHaveBeenCalled();
    expect((await POST(request())).status).toBe(200);
    expect(mocks.generate.mock.calls).toEqual([[1, 2027], [1, 2027]]);
  });

  it('retries the link preparation if the database operation temporarily fails', async () => {
    vi.setSystemTime(new Date('2027-01-15T01:00:00Z'));
    mocks.rpc.mockResolvedValueOnce({ data: null, error: { message: 'database unavailable' } });
    expect((await POST(request())).status).toBe(503);
    expect((await POST(request())).status).toBe(200);
    expect(mocks.rpc).toHaveBeenCalledTimes(2);
  });

  it('labels unpaid invoices overdue from the start of the 26th WIB and keeps paid invoices paid', () => {
    const invoice = { status: 'PENDING', period_month: 1, period_year: 2027, due_date: '2027-01-25' } as Invoice;
    vi.setSystemTime(new Date('2027-01-25T16:59:59Z'));
    expect(toCheckoutInvoice(invoice).status).toBe('PENDING');
    vi.setSystemTime(new Date('2027-01-25T17:00:00Z'));
    expect(toCheckoutInvoice(invoice).status).toBe('OVERDUE');
    expect(toCheckoutInvoice({ ...invoice, status: 'PAID' }).status).toBe('PAID');
  });
});
