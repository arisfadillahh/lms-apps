import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { POST } from '@/app/api/holiday-class/registration/route';

const id = '00000000-0000-4000-8000-000000000091';
const invoice = { id: 'test-invoice', invoice_number: 'HC-2627-999991', total_amount: 425000, created_at: '2026-12-27T01:00:00Z' };
const mocks = vi.hoisted(() => ({ create: vi.fn(), queue: vi.fn(), send: vi.fn(), deliver: vi.fn(), lookup: vi.fn() }));

vi.mock('server-only', () => ({}));
vi.mock('next/server', async importOriginal => ({
  ...await importOriginal<typeof import('next/server')>(),
  after: (task: () => void) => task(),
}));
vi.mock('@/lib/rateLimit', () => ({ consumeRateLimit: async () => true }));
vi.mock('@/lib/supabaseServer', () => ({
  getSupabaseAdmin: () => ({ from: () => ({ select: () => ({ eq: () => ({ single: mocks.lookup }) }) }) }),
}));
vi.mock('@/lib/services/holidayClassRegistration', async importOriginal => ({
  ...await importOriginal<typeof import('@/lib/services/holidayClassRegistration')>(),
  createHolidayRegistration: mocks.create,
}));
vi.mock('@/lib/services/holidayClassPayment', () => ({ holidayInvoiceUrl: () => '/invoice/HC-2627-999991?t=test' }));
vi.mock('@/lib/services/holidayClassMessaging', () => ({ deliverHolidayWhatsApp: mocks.send }));
vi.mock('@/lib/services/holidayMetaConversions', () => ({
  queueHolidayConversion: mocks.queue, deliverHolidayConversions: mocks.deliver,
}));

function submit(overrides = {}) {
  return POST(new NextRequest('https://holiday.test/api/holiday-class/registration', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      id, parentName: 'Orang Tua QA', studentName: 'Anak QA', phone: '081234567890',
      schoolGrade: 6, selections: [{ program: 1, batch: 4 }], platform: 'none',
      consent: true, adMeasurement: true, ...overrides,
    }),
  }));
}

describe('Holiday registration conversions', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.create.mockResolvedValue(invoice);
    mocks.lookup.mockResolvedValue({ data: { id }, error: null });
    mocks.queue.mockResolvedValue(id);
    mocks.send.mockResolvedValue(undefined);
    mocks.deliver.mockResolvedValue(undefined);
  });

  it('returns the canonical event ID only after the registration is committed', async () => {
    const response = await submit();
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ eventId: id, reused: false });
    expect(mocks.queue).toHaveBeenCalledExactlyOnceWith(invoice.id, 'CompleteRegistration', 425000, invoice.created_at);
    expect(mocks.send).toHaveBeenCalledExactlyOnceWith(id);
  });

  it('does not treat an existing order as a new registration', async () => {
    const response = await submit({ id: '00000000-0000-4000-8000-000000000092' });
    expect(await response.json()).toMatchObject({ reused: true, eventId: null, invoiceNumber: invoice.invoice_number });
    expect(mocks.queue).not.toHaveBeenCalled();
    expect(mocks.deliver).not.toHaveBeenCalled();
  });

  it('honours analytics opt-out independently of registration consent', async () => {
    const response = await submit({ adMeasurement: false });
    expect(await response.json()).toMatchObject({ eventId: null, reused: false });
    expect(mocks.queue).not.toHaveBeenCalled();
    expect(mocks.send).toHaveBeenCalledOnce();
  });

  it('rejects missing consent before creating any registration or event', async () => {
    expect((await submit({ consent: false })).status).toBe(400);
    expect(mocks.create).not.toHaveBeenCalled();
    expect(mocks.queue).not.toHaveBeenCalled();
    expect(mocks.send).not.toHaveBeenCalled();
  });

  it('still delivers an existing invoice when the analytics queue is unavailable', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      mocks.queue.mockRejectedValueOnce(new Error('unavailable'));
      const response = await submit();
      expect(await response.json()).toMatchObject({ invoiceNumber: invoice.invoice_number, eventId: null });
      expect(mocks.send).toHaveBeenCalledOnce();
    } finally { warn.mockRestore(); }
  });
});
