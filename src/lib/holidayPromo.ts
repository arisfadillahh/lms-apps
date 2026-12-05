export const holidayPromo = {
  code: 'ftc',
  label: 'Promo Event FTC',
  amount: 50000,
  utmSource: 'ftc',
  utmCampaign: 'ftc_holiday',
  start: '2026-12-05T00:00:00+07:00',
  end: '2026-12-06T00:00:00+07:00',
  maxSelections: 1,
} as const;

type Attribution = { utm_source?: unknown; utm_campaign?: unknown } | null | undefined;
const normalized = (value: unknown) => typeof value === 'string' ? value.trim().toLowerCase() : '';

export function isPromoActive(now: Date) {
  return now.getTime() >= Date.parse(holidayPromo.start) && now.getTime() < Date.parse(holidayPromo.end);
}

export function matchesPromoAttribution(attribution: Attribution) {
  return normalized(attribution?.utm_source) === holidayPromo.utmSource
    && normalized(attribution?.utm_campaign) === holidayPromo.utmCampaign;
}

export function resolveHolidayPromo({ attribution, selectionsCount, now }: {
  attribution?: Attribution; selectionsCount: number; now: Date;
}) {
  return selectionsCount === holidayPromo.maxSelections && isPromoActive(now) && matchesPromoAttribution(attribution)
    ? holidayPromo : null;
}
