import { existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// Run on the LMS server against the loopback URL with the shared runtime env.
const [port, stateDir] = process.argv.slice(2);
if (!/^\d{1,5}$/.test(port ?? '') || !stateDir) {
  throw new Error('Usage: run-monthly-invoice-cron.mjs <LMS port> <shared directory>');
}
const month = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(new Date()).slice(0, 7);
const completionFile = join(stateDir, `monthly-invoices-${month}.json`);

if (!existsSync(completionFile)) {
  if (!process.env.CRON_SECRET) throw new Error('LMS CRON_SECRET is missing');
  const response = await fetch(`http://127.0.0.1:${port}/api/cron/monthly-invoices`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${process.env.CRON_SECRET}` },
    redirect: 'error',
    signal: AbortSignal.timeout(240_000),
  });
  if (!response.ok) throw new Error(`Monthly invoice run returned HTTP ${response.status}`);
  const result = await response.json();
  if (result.status !== 'not_due') {
    const runMonth = `${result.year}-${String(result.month).padStart(2, '0')}`;
    if (result.status !== 'completed' || runMonth !== month) throw new Error('Unexpected monthly invoice result');
    try {
      writeFileSync(completionFile, JSON.stringify(result) + '\n', { flag: 'wx', mode: 0o600 });
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
    }
    console.log(`Monthly invoices ${month}: ${result.generated} issued, ${result.skipped} skipped, ${result.linksPrepared} links prepared, ${result.reviewCount} need review`);
  }
}
