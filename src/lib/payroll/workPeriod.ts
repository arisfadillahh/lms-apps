import { usesLegacyPayrollArchive } from './legacyImport';
import { currentPeriod, isPaid, type PeriodRecord } from './model';

/** Only the dashboard defaults to unfinished payroll. Activity dates still use the WIB cutoff. */
export function payrollWorkPeriod(records: PeriodRecord[], now = new Date()) {
  const current = currentPeriod(now).id;
  let latest = '';
  for (const { document: period } of records) {
    if (period.id >= current || period.id <= latest || usesLegacyPayrollArchive(period)) continue;
    if (period.slips.some(s => s.total > 0 && !isPaid(period, s.profile_id))) latest = period.id;
  }
  return latest || current;
}
