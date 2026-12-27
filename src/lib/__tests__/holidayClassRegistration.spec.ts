import { describe, expect, it, vi } from 'vitest';
import { createHolidayRegistration, holidayRegistrationSchema, prepareHolidayRegistration } from '@/lib/services/holidayClassRegistration';
import { getSupabaseAdmin } from '@/lib/supabaseServer';
import { getInvoiceById } from '@/lib/dao/invoicesDao';

vi.mock('server-only', () => ({}));
vi.mock('@/lib/dao/invoicesDao', () => ({ getInvoiceById: vi.fn() }));
vi.mock('@/lib/supabaseServer', () => ({ getSupabaseAdmin: vi.fn() }));

const now = new Date('2026-11-12T08:00:00+07:00');
const registration = {
  id: '361d9403-66be-4609-bdc1-707f5c57324a',
  parentName: 'Wali Demo',
  studentName: 'Anak Demo',
  phone: '081234567890',
  email: 'wali@example.test',
  schoolGrade: 9,
  selections: [{ program: 0, batch: 0 }],
  platform: 'own',
  consent: true,
};

const prepare = (override: Partial<typeof registration> = {}, date = now) =>
  prepareHolidayRegistration(holidayRegistrationSchema.parse({ ...registration, ...override }), date);

describe('Holiday Class checkout catalog', () => {
  it('returns the same invoice for a committed retry across midnight without accepting a changed order', async () => {
    const input = holidayRegistrationSchema.parse(registration);
    const invoice = { id: 'qa-invoice' } as NonNullable<Awaited<ReturnType<typeof getInvoiceById>>>;
    let previous: { invoice_id: string; request_hash: string } | null = null;
    const rpc = vi.fn(async (_name: string, args: { p_hash: string }) => {
      previous = { invoice_id: invoice.id, request_hash: args.p_hash };
      return { data: invoice.id, error: null };
    });
    const maybeSingle = async () => ({ data: previous, error: null });
    const db = { from: () => ({ select: () => ({ eq: () => ({ maybeSingle }) }) }), rpc };
    vi.mocked(getSupabaseAdmin).mockReturnValue(db as unknown as ReturnType<typeof getSupabaseAdmin>);
    vi.mocked(getInvoiceById).mockResolvedValue(invoice);
    const closed = new Date('2026-12-14T00:00:00+07:00');
    await expect(createHolidayRegistration(input, {}, now)).resolves.toEqual(invoice);
    await expect(createHolidayRegistration(input, {}, closed)).resolves.toEqual(invoice);
    await expect(createHolidayRegistration({ ...input, schoolGrade: 8 }, {}, closed)).rejects.toMatchObject({ status: 409 });
    expect(rpc).toHaveBeenCalledOnce();
  });

  it.each([
    [1, 'none', 350000, 300000],
    [4, 'none', 425000, 375000],
    [9, 'own', 500000, 450000],
  ] as const)('discounts one FTC class for grade %i', (schoolGrade, platform, normal, discounted) => {
    const quote = prepareHolidayRegistration(holidayRegistrationSchema.parse({ ...registration, schoolGrade, platform,
      attribution: { utm_source: ' FTC ', utm_campaign: ' FTC_HOLIDAY ' } }), new Date('2026-12-05T12:00:00+07:00'));
    expect(quote.total).toBe(discounted);
    expect(quote.items[0]).toEqual(expect.objectContaining({ basePrice: normal, discount: 50000, total: discounted }));
    expect(quote.items[0].description).toContain(`Promo Event FTC −Rp50.000 (harga normal Rp${normal.toLocaleString('id-ID')})`);
    expect(quote.promo).toBe('ftc');
  });

  it('keeps the Godot platform fee and excludes bundles', () => {
    const date = new Date('2026-12-05T12:00:00+07:00');
    const attribution = { utm_source: 'ftc', utm_campaign: 'ftc_holiday' };
    const godot = prepareHolidayRegistration(holidayRegistrationSchema.parse({ ...registration, platform: 'clevio', attribution }), date);
    expect(godot.total).toBe(650000);
    expect(godot.items.map(item => [item.basePrice, item.discount, item.total])).toEqual([[500000, 50000, 450000], [200000, 0, 200000]]);
    const bundle = prepareHolidayRegistration(holidayRegistrationSchema.parse({ ...registration, platform: 'clevio', attribution,
      selections: [{ program: 0, batch: 0 }, { program: 1, batch: 1 }, { program: 2, batch: 2 }] }), date);
    expect(bundle.total).toBe(1500000);
    expect(bundle.items.some(item => item.description.includes('Promo Event FTC'))).toBe(false);
    expect(bundle).not.toHaveProperty('promo');
  });
  it('accepts registrations without requesting an email address', () => {
    const withoutEmail: Partial<typeof registration> = { ...registration };
    delete withoutEmail.email;
    const parsed = holidayRegistrationSchema.parse(withoutEmail);
    const prepared = prepareHolidayRegistration(parsed, now);
    expect(prepared.email).toBe('');
    expect(prepared.total).toBe(500000);
    expect(holidayRegistrationSchema.parse({ ...registration, email: '' }).email).toBe('');
  });

  it('charges Rp500k for Godot with self-provided Open Code or Rp700k with Clevio access', () => {
    expect(prepare().total).toBe(500000);
    const withPlatform = prepare({ platform: 'clevio' });
    expect(withPlatform.total).toBe(700000);
    expect(withPlatform.items.map(item => item.total)).toEqual([500000, 200000]);
    expect(withPlatform.phone).toBe('6281234567890');
  });

  it('applies the platform fee once to the bundle and allocates exact invoice line totals', () => {
    const quote = prepare({
      selections: [{ program: 2, batch: 2 }, { program: 0, batch: 0 }, { program: 1, batch: 1 }],
      platform: 'clevio',
    });
    expect(quote.total).toBe(1500000);
    expect(quote.items.reduce((sum, item) => sum + item.total, 0)).toBe(quote.total);
    expect(quote.startDate).toBe('2026-12-14');
    expect(quote.endDate).toBe('2026-12-23');
  });

  it('requires three distinct programs for bundling and rejects overlapping 90-minute slots', () => {
    expect(() => prepare({ selections: [{ program: 0, batch: 0 }, { program: 0, batch: 1 }, { program: 2, batch: 2 }] }))
      .toThrow(/berbeda/);
    expect(() => prepare({ selections: [{ program: 0, batch: 0 }, { program: 1, batch: 0 }, { program: 2, batch: 2 }] }))
      .toThrow(/bentrok/);
  });

  it('requires Open Code only for Godot and closes registration after H−1 Jakarta time', () => {
    expect(() => prepare({ platform: 'none' })).toThrow(/Open Code/);
    expect(() => prepare({ selections: [{ program: 1, batch: 0 }] })).toThrow(/khusus/);
    expect(() => prepare({}, new Date('2026-12-13T23:59:59+07:00'))).not.toThrow();
    expect(() => prepare({}, new Date('2026-12-14T00:00:00+07:00'))).toThrow(/sudah ditutup/);
    expect(() => prepare({}, new Date('2026-12-14T09:01:00+07:00'))).toThrow(/sudah ditutup/);
  });
});
