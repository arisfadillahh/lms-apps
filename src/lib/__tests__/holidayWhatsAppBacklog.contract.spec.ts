import { describe, expect, it } from 'vitest';
import fs from 'fs';
import path from 'path';

const root = path.resolve(__dirname, '../../..');
const migrationsDir = path.join(root, 'supabase/migrations');

function latestClaimFunction() {
  const files = fs.readdirSync(migrationsDir).filter(file => file.endsWith('.sql')).sort();
  const defining = files.filter(file => /FUNCTION\s+public\.claim_holiday_class_whatsapp/i.test(fs.readFileSync(path.join(migrationsDir, file), 'utf8')));
  const source = fs.readFileSync(path.join(migrationsDir, defining[defining.length - 1]), 'utf8');
  const start = source.search(/FUNCTION\s+public\.claim_holiday_class_whatsapp/i);
  return source.slice(start, source.indexOf('$$;', start));
}

describe('Holiday WhatsApp backlog stays untouched', () => {
  it('never claims rows that were already sent or terminally failed', () => {
    const claim = latestClaimFunction();
    expect(claim).toMatch(/n\.sent_at IS NULL/i);
    expect(claim).toMatch(/n\.failed_at IS NULL/i);
  });

  it('delivery code never clears failed_at on rows outside its own claim', () => {
    const source = fs.readFileSync(path.join(root, 'src/lib/services/holidayClassMessaging.ts'), 'utf8');
    // Every outbox update is scoped to the claimed row id and its lease.
    const updates = source.split("from('holiday_class_whatsapp_outbox' as never)").slice(1);
    expect(updates.length).toBeGreaterThan(0);
    for (const update of updates) {
      const statement = update.slice(0, update.indexOf(';'));
      expect(statement).toMatch(/\.eq\('id', ?row\.id\)/);
      expect(statement).toMatch(/\.eq\('claimed_at', ?row\.claimed_at\)/);
    }
  });
});
