import { afterEach, describe, expect, it, vi } from 'vitest';
vi.mock('server-only', () => ({}));
vi.mock('@/lib/supabaseServer', () => ({ getSupabaseAdmin: vi.fn() }));
import { holidayPromo, isPromoActive, matchesPromoAttribution, resolveHolidayPromo } from '@/lib/holidayPromo';

describe('Promo Event FTC', () => {
  it('uses the exact Jakarta calendar day', () => {
    expect(isPromoActive(new Date('2026-12-04T23:59:59+07:00'))).toBe(false);
    expect(isPromoActive(new Date('2026-12-05T00:00:00+07:00'))).toBe(true);
    expect(isPromoActive(new Date('2026-12-05T23:59:59+07:00'))).toBe(true);
    expect(isPromoActive(new Date('2026-12-06T00:00:00+07:00'))).toBe(false);
  });

  it('requires both normalized UTM values and one selection', () => {
    const now = new Date('2026-12-05T12:00:00+07:00');
    expect(matchesPromoAttribution({ utm_source: ' FTC ', utm_campaign: ' FTC_HOLIDAY ' })).toBe(true);
    for (const attribution of [undefined, { utm_source: 'other', utm_campaign: 'ftc_holiday' },
      { utm_source: 'ftc', utm_campaign: 'other' }, { utm_source: 123, utm_campaign: {} }]) {
      expect(resolveHolidayPromo({ attribution, selectionsCount: 1, now })).toBeNull();
    }
    expect(resolveHolidayPromo({ attribution: { utm_source: ' FTC ', utm_campaign: ' FTC_HOLIDAY ' }, selectionsCount: 1, now })).toBe(holidayPromo);
    expect(resolveHolidayPromo({ attribution: { utm_source: 'ftc', utm_campaign: 'ftc_holiday' }, selectionsCount: 3, now })).toBeNull();
  });
});

describe('registration catalogue promo status', () => {
  afterEach(() => vi.useRealTimers());
  it('publishes active status from server time and keeps cache disabled', async () => {
    const { GET } = await import('@/app/api/holiday-class/registration/route');
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-05T00:00:00+07:00'));
    const active = GET();
    expect((await active.json()).promo).toEqual({ code: 'ftc', label: 'Promo Event FTC', amount: 50000,
      utmSource: 'ftc', utmCampaign: 'ftc_holiday', maxSelections: 1, active: true });
    expect(active.headers.get('Cache-Control')).toBe('no-store');
    vi.setSystemTime(new Date('2026-12-06T00:00:00+07:00'));
    expect((await GET().json()).promo.active).toBe(false);
  });
});
