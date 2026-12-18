import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { describe, beforeAll, afterAll, beforeEach, expect, it } from 'vitest';

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
let db: PGlite;
const boundaryFix = readFileSync('supabase/migrations/20261218100000_invoice_access_boundary.sql', 'utf8');
async function rows(sql: string, values: unknown[] = []) { return (await db.query(sql, values)).rows as Record<string, unknown>[]; }
async function link(ids = [id(10), id(11)]) { return String((await rows('select create_invoice_checkout_link($1::uuid[],$2::uuid) id', [ids, id(1)]))[0].id); }
async function reserve(order: string, linkId: string | null, ids: string[], base: number) {
  await db.query('select reserve_invoice_checkout($1,$2::uuid,$3::uuid[],$4,$5,$6)', [order, linkId, ids, 'qris', base, 2500]);
}
async function finish(order: string, outcome: string, total = 1002500) {
  return (await rows('select finish_invoice_checkout($1,$2,$3,$4::timestamptz) result', [order, outcome, total, '2026-10-21T10:00:00+07:00']))[0].result as { state: string; duplicate?: boolean };
}
describe('checkout PostgreSQL transactions (real migration, no production connection)', () => {
  beforeAll(async () => {
    db = await PGlite.create();
    await db.exec(`
      CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;
      CREATE TYPE invoice_status_enum AS ENUM ('PENDING','OVERDUE','PAID');
      CREATE TABLE users(id uuid PRIMARY KEY,role text,is_active boolean);
      CREATE TABLE enrollments(id uuid PRIMARY KEY,coder_id uuid,class_id uuid,status text);
      CREATE TABLE classes(id uuid PRIMARY KEY,lifecycle_status text,archived_at timestamptz);
      CREATE TABLE ccr_numbers(id uuid PRIMARY KEY);
      CREATE TABLE invoice_settings(id uuid PRIMARY KEY);
      CREATE TABLE payment_plans(id uuid PRIMARY KEY,duration_months integer);
      CREATE TABLE coder_payment_periods(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),coder_id uuid,class_id uuid,payment_plan_id uuid,pricing_id uuid,start_date date,end_date date,total_amount numeric,status text);
      CREATE TABLE invoices(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),invoice_number text UNIQUE,ccr_id uuid,parent_phone text,parent_name text,period_month integer,period_year integer,period_start_date date,period_end_date date,total_amount integer,status invoice_status_enum,invoice_type text,due_date date,paid_at timestamptz,paid_notes text,updated_at timestamptz);
      CREATE TABLE invoice_items(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),invoice_id uuid REFERENCES invoices(id),coder_id uuid,coder_name text,class_name text,level_name text,base_price integer,discount_amount integer,final_price integer,payment_period_id uuid);
    `);
    await db.exec(readFileSync('supabase/migrations/20261021100000_selected_invoice_checkout.sql', 'utf8'));
    await db.exec(readFileSync('supabase/migrations/20261025090000_legacy_invoice_checkout_boundary.sql', 'utf8'));
    await db.exec(boundaryFix);
  }, 30000);
  afterAll(async () => { await db?.close(); });
  beforeEach(async () => {
    await db.exec('TRUNCATE invoice_checkout_delivery_claims,invoice_billing_status_events,enrollments,classes,invoice_checkout_grants,invoice_checkout_claims,invoice_checkout_allocations,invoice_checkout_intents,invoice_checkout_links,invoice_items,invoices,coder_payment_periods,payment_plans,users,ccr_numbers CASCADE');
    await db.query('INSERT INTO users VALUES($1,\'ADMIN\',true);', [id(1)]);
    await db.query('INSERT INTO ccr_numbers VALUES($1)', [id(2)]);
    await db.query('INSERT INTO payment_plans VALUES($1,1)', [id(3)]);
    await db.query('INSERT INTO users VALUES($1,\'CODER\',true)', [id(4)]);
    await db.query('INSERT INTO classes VALUES($1,\'ACTIVE\',NULL)', [id(5)]);
    await db.query('INSERT INTO enrollments VALUES($1,$2,$3,\'ACTIVE\')', [id(30),id(4),id(5)]);
    await db.query('INSERT INTO coder_payment_periods VALUES($1,$2,$3,$4,$5,\'2026-08-26\',\'2026-09-25\',500000,\'EXPIRED\')', [id(6), id(4), id(5), id(3), id(7)]);
    for (const [n, month, start, end] of [[10,9,'2026-09-26','2026-10-25'],[11,10,'2026-10-26','2026-11-25']] as const) {
      await db.query('INSERT INTO invoices(id,invoice_number,ccr_id,parent_phone,parent_name,period_month,period_year,period_start_date,period_end_date,total_amount,status,invoice_type,due_date) VALUES($1,$2,$3,\'628123456789\',\'QA Parent\',$4,2026,$5,$6,500000,\'PENDING\',\'MONTHLY\',\'2026-10-25\')', [id(n), `QA-${n}`, id(2), month, start, end]);
      await db.query('INSERT INTO invoice_items(id,invoice_id,coder_id,coder_name,class_name,level_name,base_price,discount_amount,final_price,payment_period_id) VALUES($1,$2,$3,\'QA Coder\',\'QA Weekly\',\'QA Level\',500000,0,500000,$4)', [id(n+10),id(n),id(4),id(6)]);
    }
  });
  it('creates a link without changing invoice statuses, amounts or access', async () => {
    await link();
    expect(await rows('select status,total_amount from invoices order by period_month')).toEqual([{status:'PENDING',total_amount:500000},{status:'PENDING',total_amount:500000}]);
    expect((await rows('select count(*)::int n from coder_payment_periods'))[0].n).toBe(1);
  });
  it('prepares a draft link for all unpaid cycles with the same family and preserves old link scope', async () => {
    const oldLink = await link([id(10)]);
    await db.query('INSERT INTO ccr_numbers VALUES($1)', [id(8)]);
    await db.query(`INSERT INTO invoices(id,invoice_number,ccr_id,parent_phone,period_year,period_month,
      invoice_type,status,total_amount) VALUES($1,'OTHER-10',$2,'628123456789',2026,10,'MONTHLY','PENDING',500000)`, [id(12), id(8)]);
    expect(await rows('select prepare_monthly_invoice_checkout_links(2026,10) result')).toEqual([{ result: { prepared: 2, review_count: 0 } }]);
    expect(await rows('select prepare_monthly_invoice_checkout_links(2026,10) result')).toEqual([{ result: { prepared: 0, review_count: 0 } }]);
    expect(await rows('select invoice_ids from invoice_checkout_links where id=$1', [oldLink])).toEqual([{ invoice_ids: [id(10)] }]);
    expect(await rows('select invoice_ids, send_state from invoice_checkout_links where created_by is null order by ccr_id')).toEqual([
      { invoice_ids: [id(10), id(11)], send_state: 'DRAFT' },
      { invoice_ids: [id(12)], send_state: 'DRAFT' },
    ]);
    expect(await rows("select has_function_privilege('authenticated','prepare_monthly_invoice_checkout_links(integer,integer)','execute') allowed")).toEqual([{ allowed: false }]);
  });
  it('reserves both invoices before external work; rejects overlapping single/order requests', async () => {
    await reserve('LMSB-qa', await link(), [id(10),id(11)],1000000);
    await expect(reserve('LMSB-other',null,[id(10)],500000)).rejects.toThrow('CHECKOUT_ALREADY_RESERVED');
    await expect(db.query('UPDATE invoices SET status=\'PAID\' WHERE id=$1',[id(10)])).rejects.toThrow('CHECKOUT_ALREADY_RESERVED');
    await expect(db.query('DELETE FROM invoices WHERE id=$1',[id(10)])).rejects.toThrow('CHECKOUT_ALREADY_RESERVED');
    await expect(db.query('UPDATE invoice_items SET final_price=1 WHERE invoice_id=$1',[id(10)])).rejects.toThrow('CHECKOUT_ITEMS_FROZEN');
    expect((await rows('select count(*)::int n from invoice_checkout_intents'))[0].n).toBe(1);
  });
  it('rejects a stale total and rolls back the entire reservation', async () => {
    await expect(reserve('LMSB-qa',await link(),[id(10),id(11)],999999)).rejects.toThrow('CHECKOUT_AMOUNT_CHANGED');
    expect((await rows('select count(*)::int n from invoice_checkout_claims'))[0].n).toBe(0);
  });
  it('accepts a legacy three-month boundary without changing the issued invoice or prior access', async () => {
    await db.query('UPDATE payment_plans SET duration_months=3 WHERE id=$1', [id(3)]);
    await db.query("UPDATE coder_payment_periods SET start_date='2026-07-26',end_date='2026-10-25',status='ACTIVE' WHERE id=$1", [id(6)]);
    await db.query("UPDATE invoices SET period_start_date='2026-10-25',period_end_date='2027-01-24' WHERE id=$1", [id(10)]);
    const before = await rows('select * from invoices where id=$1', [id(10)]);
    const oldPeriod = await rows('select * from coder_payment_periods where id=$1', [id(6)]);
    const originalValidator = readFileSync('supabase/migrations/20261021100000_selected_invoice_checkout.sql', 'utf8')
      .match(/CREATE FUNCTION public\.validate_invoice_checkout_periods\([\s\S]*?END \$\$;/)![0];
    await db.exec(originalValidator.replace('CREATE FUNCTION', 'CREATE OR REPLACE FUNCTION'));
    await expect(reserve('LMSB-before-fix', null, [id(10)], 500000)).rejects.toThrow('CHECKOUT_PERIOD_OVERLAP');
    expect((await rows('select count(*)::int n from invoice_checkout_claims'))[0].n).toBe(0);
    await db.exec(boundaryFix);
    await reserve('LMSB-legacy', null, [id(10)], 500000);
    expect(await rows('select * from invoices where id=$1', [id(10)])).toEqual(before);
    expect(await rows('select * from coder_payment_periods where id=$1', [id(6)])).toEqual(oldPeriod);
    expect(await rows('select billing_start_date::text,billing_end_date::text,billing_duration_months from invoice_items where invoice_id=$1', [id(10)])).toEqual([
      {billing_start_date:'2026-10-26',billing_end_date:'2027-01-25',billing_duration_months:3},
    ]);
    expect((await finish('LMSB-legacy', 'PAID', 502500)).state).toBe('PAID');
    expect(await rows('select start_date::text,end_date::text from coder_payment_periods where id<>$1', [id(6)])).toEqual([
      {start_date:'2026-10-26',end_date:'2027-01-25'},
    ]);
    expect((await finish('LMSB-legacy', 'PAID', 502500)).duplicate).toBe(true);
    expect((await rows('select count(*)::int n from invoice_checkout_grants'))[0].n).toBe(1);
  });
  it('normalizes legacy and newer months together without overlapping grants', async () => {
    await db.query("UPDATE invoices SET period_start_date='2026-09-25',period_end_date='2026-10-24' WHERE id=$1", [id(10)]);
    await reserve('LMSB-legacy-mixed', await link(), [id(10),id(11)], 1000000);
    expect((await finish('LMSB-legacy-mixed', 'PAID')).state).toBe('PAID');
    expect(await rows('select start_date::text,end_date::text from coder_payment_periods where id<>$1 order by start_date', [id(6)])).toEqual([
      {start_date:'2026-09-26',end_date:'2026-10-25'},{start_date:'2026-10-26',end_date:'2026-11-25'},
    ]);
  });
  it('does not reinterpret explicit snapshots, missing dates or an unrelated overlap as legacy', async () => {
    await db.query("UPDATE invoices SET period_start_date='2026-09-25',period_end_date='2026-10-24' WHERE id=$1", [id(10)]);
    await db.query("UPDATE invoice_items SET billing_start_date='2026-09-25',billing_end_date='2026-10-24',billing_duration_months=1 WHERE invoice_id=$1", [id(10)]);
    await expect(reserve('LMSB-explicit', null, [id(10)], 500000)).rejects.toThrow('CHECKOUT_PERIOD_OVERLAP');
    await db.query('UPDATE invoice_items SET billing_start_date=NULL,billing_end_date=NULL,billing_duration_months=NULL WHERE invoice_id=$1', [id(10)]);
    await db.query('UPDATE invoices SET period_start_date=NULL,period_end_date=NULL WHERE id=$1', [id(10)]);
    await expect(reserve('LMSB-missing', null, [id(10)], 500000)).rejects.toThrow('CHECKOUT_PERIOD_REVIEW_REQUIRED');
    await db.query("UPDATE invoices SET period_start_date='2026-09-24',period_end_date='2026-10-23' WHERE id=$1", [id(10)]);
    await expect(reserve('LMSB-overlap', null, [id(10)], 500000)).rejects.toThrow('CHECKOUT_PERIOD_OVERLAP');
    expect((await rows('select count(*)::int n from invoice_checkout_claims'))[0].n).toBe(0);
  });
  it('still rejects an existing paid period or a duplicate reservation after legacy normalization', async () => {
    await db.query("UPDATE invoices SET period_start_date='2026-09-25',period_end_date='2026-10-24' WHERE id=$1", [id(10)]);
    await db.query("INSERT INTO coder_payment_periods(id,coder_id,class_id,payment_plan_id,start_date,end_date,status) VALUES($1,$2,$3,$4,'2026-09-26','2026-10-25','ACTIVE')", [id(50),id(4),id(5),id(3)]);
    await expect(reserve('LMSB-paid-overlap', null, [id(10)], 500000)).rejects.toThrow('CHECKOUT_PERIOD_OVERLAP');
    await db.query('DELETE FROM coder_payment_periods WHERE id=$1', [id(50)]);
    await reserve('LMSB-first', null, [id(10)], 500000);
    await expect(reserve('LMSB-second', null, [id(10)], 500000)).rejects.toThrow('CHECKOUT_ALREADY_RESERVED');
  });
  it.each([1, 3, 6, 12])('pays %i-month cycles in either order or together and clips only the old access boundary', async duration => {
    const next = new Date(Date.UTC(2026, 11 + duration, 26));
    const nextEnd = new Date(Date.UTC(2026, 11 + 2 * duration, 25));
    const date = (d: Date) => d.toISOString().slice(0, 10);
    const firstEnd = new Date(Date.UTC(2026, 11 + duration, 25));
    await db.query('UPDATE payment_plans SET duration_months=$1', [duration]);
    await db.query("UPDATE coder_payment_periods SET start_date='2025-12-27',end_date='2026-12-26'");
    await db.query("UPDATE invoices SET period_month=12,period_year=2026,period_start_date='2026-12-26',period_end_date=$1,due_date='2026-12-25' WHERE id=$2", [date(firstEnd), id(10)]);
    await db.query('UPDATE invoices SET period_month=$1,period_year=$2,period_start_date=$3,period_end_date=$4 WHERE id=$5', [
      next.getUTCMonth() + 1, next.getUTCFullYear(), date(next), date(nextEnd), id(11),
    ]);
    await db.query(`UPDATE invoice_items it SET
      billing_start_date=inv.period_start_date, billing_end_date=inv.period_end_date, billing_duration_months=$1
      FROM invoices inv WHERE inv.id=it.invoice_id`, [duration]);
    const originalDates = await rows('select billing_start_date::text, billing_end_date::text from invoice_items order by id');
    for (const payment of ['newest-first', 'oldest-first', 'combined']) {
      const checkoutLink = await link();
      if (payment === 'combined') {
        await reserve('LMSB-both', checkoutLink, [id(10), id(11)], 1000000);
        expect((await finish('LMSB-both', 'PAID')).state).toBe('PAID');
        expect((await finish('LMSB-both', 'PAID')).duplicate).toBe(true);
      } else {
        const [first, second] = payment === 'newest-first' ? [id(11), id(10)] : [id(10), id(11)];
        await reserve('LMSB-first', checkoutLink, [first], 500000);
        await reserve('LMSB-second', checkoutLink, [second], 500000);
        expect((await finish('LMSB-first', 'PAID', 502500)).state).toBe('PAID');
        expect(await rows('select id,status from invoices where id=$1', [second])).toEqual([{ id: second, status: 'PENDING' }]);
        expect((await finish('LMSB-second', 'PAID', 502500)).state).toBe('PAID');
      }
      expect(await rows('select start_date::text,end_date::text from coder_payment_periods order by start_date')).toEqual([
        { start_date: '2025-12-27', end_date: '2026-12-26' },
        { start_date: '2026-12-27', end_date: date(firstEnd) },
        { start_date: date(next), end_date: date(nextEnd) },
      ]);
      expect(await rows('select billing_start_date::text,billing_end_date::text from invoice_items order by id')).toEqual(originalDates);
      if (payment !== 'combined') {
        await db.exec('BEGIN; TRUNCATE invoice_checkout_grants,invoice_checkout_claims,invoice_checkout_allocations,invoice_checkout_intents,invoice_checkout_links CASCADE;');
        await db.query('DELETE FROM coder_payment_periods WHERE id<>$1', [id(6)]);
        await db.exec("UPDATE invoices SET status='PENDING', paid_at=NULL, paid_notes=NULL; COMMIT;");
      }
    }
  });
  it('still rejects a two-day overlap on a canonical explicit invoice', async () => {
    await db.query("UPDATE coder_payment_periods SET end_date='2026-09-27' WHERE id=$1", [id(6)]);
    await db.query("UPDATE invoice_items SET billing_start_date='2026-09-26',billing_end_date='2026-10-25',billing_duration_months=1 WHERE invoice_id=$1", [id(10)]);
    await expect(reserve('LMSB-two-day-overlap', null, [id(10)], 500000)).rejects.toThrow('CHECKOUT_PERIOD_OVERLAP');
  });
  it('reapplying the function-only migration does not change invoices, items, periods or privileges', async () => {
    const invoiceRows = await rows('select * from invoices order by id');
    const itemRows = await rows('select * from invoice_items order by id');
    const periodRows = await rows('select * from coder_payment_periods order by id');
    const privilegeSql = "select has_function_privilege('anon','validate_invoice_checkout_periods(uuid[])','execute') a,has_function_privilege('authenticated','validate_invoice_checkout_periods(uuid[])','execute') b,has_function_privilege('service_role','validate_invoice_checkout_periods(uuid[])','execute') c";
    const privileges = await rows(privilegeSql);
    await db.exec(boundaryFix);
    expect(await rows('select * from invoices order by id')).toEqual(invoiceRows);
    expect(await rows('select * from invoice_items order by id')).toEqual(itemRows);
    expect(await rows('select * from coder_payment_periods order by id')).toEqual(periodRows);
    expect(await rows(privilegeSql)).toEqual(privileges);
    expect(privileges).toEqual([{a:false,b:false,c:false}]);
  });
  it('pays only one selected month; the other stays unpaid', async () => {
    await reserve('LMSB-qa',await link(),[id(10)],500000);
    expect(await finish('LMSB-qa','PAID',502500)).toEqual({state:'PAID',duplicate:false});
    expect(await rows('select status from invoices order by period_month')).toEqual([{status:'PAID'},{status:'PENDING'}]);
    expect(await rows('select start_date::text,end_date::text from coder_payment_periods where id<>$1',[id(6)])).toEqual([{start_date:'2026-09-26',end_date:'2026-10-25'}]);
  });
  it('pays both atomically using each billed period, not the same old period twice', async () => {
    await reserve('LMSB-qa',await link(),[id(10),id(11)],1000000);
    expect((await finish('LMSB-qa','PAID')).state).toBe('PAID');
    expect(await rows('select start_date::text,end_date::text from coder_payment_periods where id<>$1 order by start_date',[id(6)])).toEqual([
      {start_date:'2026-09-26',end_date:'2026-10-25'},{start_date:'2026-10-26',end_date:'2026-11-25'},
    ]);
    expect(await finish('LMSB-qa','PAID')).toEqual({state:'PAID',duplicate:true});
    expect((await rows('select count(*)::int n from invoice_checkout_grants'))[0].n).toBe(2);
    expect((await rows('select count(*)::int n from invoice_checkout_claims'))[0].n).toBe(0);
  });
  it('keeps invoices and access unchanged when one billed period overlaps; retains claims for review', async () => {
    await reserve('LMSB-qa',await link(),[id(10),id(11)],1000000);
    // Simulate an independently posted paid period arriving after reservation.
    await db.query('INSERT INTO coder_payment_periods(id,coder_id,class_id,payment_plan_id,pricing_id,start_date,end_date,total_amount,status) VALUES($1,$2,$3,$4,$5,\'2026-10-26\',\'2026-11-25\',500000,\'ACTIVE\')',[id(50),id(4),id(5),id(3),id(7)]);
    expect((await finish('LMSB-qa','PAID')).state).toBe('REVIEW');
    expect(await rows('select status from invoices')).toEqual([{status:'PENDING'},{status:'PENDING'}]);
    expect((await rows('select count(*)::int n from coder_payment_periods'))[0].n).toBe(2);
    expect((await rows('select count(*)::int n from invoice_checkout_claims'))[0].n).toBe(2);
  });
  it('refuses overlapping billed periods before any charge can be issued',async()=>{
    await db.query('UPDATE invoices SET period_start_date=\'2026-09-26\',period_end_date=\'2026-10-25\' WHERE id=$1',[id(11)]);
    await expect(reserve('LMSB-qa',await link(),[id(10),id(11)],1000000)).rejects.toThrow('CHECKOUT_PERIOD_OVERLAP');
    expect((await rows('select count(*)::int n from invoice_checkout_intents'))[0].n).toBe(0);
  });
  it('claims a reminder once per family/day, including overlapping links and concurrent clicks',async()=>{
    const a=await link(),b=await link([id(10)]);
    const first=(await rows('select claim_invoice_checkout_message($1::uuid) claimed',[a]))[0].claimed;
    const again=(await rows('select claim_invoice_checkout_message($1::uuid) claimed',[b]))[0].claimed;
    expect(first).toBe(true);expect(again).toBe(false);
    expect((await rows('select count(*)::int n from invoice_checkout_delivery_claims'))[0].n).toBe(1);
  });
  it('only a provider-confirmed cancellation releases claims; a late settlement enters review', async () => {
    await reserve('LMSB-qa',await link(),[id(10),id(11)],1000000);
    expect((await finish('LMSB-qa','PENDING')).state).toBe('CREATING');
    expect((await rows('select count(*)::int n from invoice_checkout_claims'))[0].n).toBe(2);
    expect((await finish('LMSB-qa','CANCELLED')).state).toBe('CANCELLED');
    await reserve('LMSB-next',null,[id(10)],500000);
    expect((await finish('LMSB-qa','PAID')).state).toBe('REVIEW');
    expect((await rows('select count(*)::int n from invoice_checkout_grants'))[0].n).toBe(0);
  });
  it('rejects wrong gateway amount without changing status', async () => {
    await reserve('LMSB-qa',await link(),[id(10),id(11)],1000000);
    await expect(finish('LMSB-qa','PAID',1)).rejects.toThrow('CHECKOUT_GATEWAY_AMOUNT_MISMATCH');
    expect((await rows('select state from invoice_checkout_intents'))[0].state).toBe('CREATING');
  });
  it('rejects a mixed family, already-paid selection and an out-of-link invoice', async () => {
    await db.query('UPDATE invoices SET parent_phone=\'628999999999\' WHERE id=$1',[id(11)]);
    await expect(link()).rejects.toThrow('CHECKOUT_FAMILY_OR_STATUS_CHANGED');
    const one = await link([id(10)]);
    await expect(reserve('LMSB-qa',one,[id(11)],500000)).rejects.toThrow('CHECKOUT_OUTSIDE_LINK');
    await db.query('UPDATE invoices SET status=\'PAID\' WHERE id=$1',[id(10)]);
    await expect(link([id(10)])).rejects.toThrow('CHECKOUT_FAMILY_OR_STATUS_CHANGED');
  });
  it('does not permit public/authenticated roles to read financial state or execute payment RPCs', async () => {
    const privileges = await rows("select has_table_privilege('anon','invoice_checkout_links','select') a,has_table_privilege('authenticated','invoice_checkout_claims','select') b,has_function_privilege('anon','finish_invoice_checkout(text,text,integer,timestamptz)','execute') c");
    expect(privileges).toEqual([{a:false,b:false,c:false}]);
  });
  it('repeated monthly generation does not modify an issued invoice, extend access or duplicate items', async () => {
    const invoice = {ccr_id:id(2),invoice_number:'QA-10',period_month:9,period_year:2026,parent_phone:'628123456789',parent_name:'QA Parent',period_start_date:'2026-09-26',period_end_date:'2026-10-25',due_date:'2026-09-25'};
    const item = {coder_id:id(4),coder_name:'QA Coder',class_name:'QA Weekly',level_name:'QA Level',base_price:999999,discount_amount:0,final_price:999999,payment_period_id:id(6),billing_start_date:'2026-09-26',billing_end_date:'2026-10-25',billing_duration_months:1};
    await db.query('select upsert_invoice_billing_cycle($1::jsonb,$2::jsonb)',[JSON.stringify(invoice),JSON.stringify([item])]);
    expect((await rows('select total_amount from invoices where id=$1',[id(10)]))[0].total_amount).toBe(500000);
    expect((await rows('select count(*)::int n from invoice_items'))[0].n).toBe(2);
    expect((await rows('select count(*)::int n from coder_payment_periods'))[0].n).toBe(1);
  });
  it('creates a new month while old invoices remain unpaid, without granting access', async () => {
    const invoice = {ccr_id:id(2),invoice_number:'QA-12',period_month:11,period_year:2026,parent_phone:'628123456789',parent_name:'QA Parent',period_start_date:'2026-11-26',period_end_date:'2026-12-25',due_date:'2026-11-25'};
    const item = {coder_id:id(4),coder_name:'QA Coder',class_name:'QA Weekly',level_name:'QA Level',base_price:500000,discount_amount:0,final_price:500000,payment_period_id:id(6),billing_start_date:'2026-11-26',billing_end_date:'2026-12-25',billing_duration_months:1};
    const a=await rows('select upsert_invoice_billing_cycle($1::jsonb,$2::jsonb) result',[JSON.stringify(invoice),JSON.stringify([item])]);
    expect((a[0].result as {created:boolean}).created).toBe(true);
    expect((await rows('select count(*)::int n from invoices where status=\'PENDING\''))[0].n).toBe(3);
    expect((await rows('select count(*)::int n from coder_payment_periods'))[0].n).toBe(1);
    await db.query('update users set is_active=false where id=$1',[id(4)]);
    expect((await rows('select active from invoice_billing_status_events'))[0].active).toBe(false);
    invoice.invoice_number='QA-13';invoice.period_month=12;
    await expect(db.query('select upsert_invoice_billing_cycle($1::jsonb,$2::jsonb)',[JSON.stringify(invoice),JSON.stringify([item])])).rejects.toThrow('BILLING_STATUS_CHANGED');
    expect((await rows('select count(*)::int n from invoices'))[0].n).toBe(3);
  });
});
