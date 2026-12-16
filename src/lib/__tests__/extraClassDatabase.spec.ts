import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';

const id = (key: number) => `00000000-0000-4000-8000-${String(key).padStart(12, '0')}`;
const db = new PGlite();
const [coach, secondCoach, coder, secondCoder, level, otherLevel, klass, session, absent, excused] =
  Array.from({ length: 10 }, (_, index) => id(index + 1));

beforeAll(async () => {
  await db.exec(`
    create role anon;
    create role authenticated;
    create role service_role bypassrls;
    create table users(id uuid primary key, full_name text, role text, is_active boolean);
    create table levels(id uuid primary key);
    create table classes(id uuid primary key, level_id uuid references levels, type text, archived_at timestamptz);
    create table sessions(id uuid primary key, class_id uuid references classes, status text, date_time timestamptz);
    create table enrollments(class_id uuid references classes, coder_id uuid references users,
      status text, enrolled_at timestamptz, ended_at timestamptz);
    create type attendance_status_enum as enum ('PRESENT', 'ABSENT');
    create table attendance(id uuid primary key, session_id uuid references sessions, coder_id uuid references users, status attendance_status_enum);
    create table notifications(id uuid primary key default gen_random_uuid(), user_id uuid references users,
      title text, message text, type text, category text, action_url text, dedupe_key text);
    create unique index notification_dedupe on notifications (user_id, dedupe_key) where dedupe_key is not null;
    grant select, update on attendance to service_role;
    grant select on users, levels, classes, sessions, enrollments to service_role;
    grant select, insert on notifications to service_role;
  `);
  await db.exec(readFileSync('supabase/migrations/20261210120000_extra_class.sql', 'utf8'));
  await db.exec(readFileSync('supabase/migrations/20261210150000_extra_class_open_to_all_classes.sql', 'utf8'));
  await db.exec(readFileSync('supabase/migrations/20261201120000_coach_push_preferences.sql', 'utf8'));
  await db.exec(readFileSync('supabase/migrations/20261216120000_extra_class_coach_notifications.sql', 'utf8'));
});

afterAll(() => db.close());

beforeEach(async () => {
  await db.exec(`
    truncate users, levels, classes, sessions, enrollments, attendance, notifications,
      extra_class_series, extra_class_slots, extra_class_bookings, extra_class_coach_push_queue;
    insert into users values ('${coach}', 'Coach A', 'COACH', true), ('${secondCoach}', 'Coach B', 'COACH', true),
      ('${coder}', 'Coder A', 'CODER', true), ('${secondCoder}', 'Coder B', 'CODER', true);
    insert into levels values ('${level}'), ('${otherLevel}');
    insert into classes values ('${klass}', '${level}', 'WEEKLY', null);
    insert into sessions values ('${session}', '${klass}', 'COMPLETED', now() - interval '7 days');
    insert into enrollments values ('${klass}', '${coder}', 'ACTIVE', now() - interval '14 days', null),
      ('${klass}', '${secondCoder}', 'ACTIVE', now() - interval '14 days', null);
    insert into attendance values ('${absent}', '${session}', '${coder}', 'ABSENT'),
      ('${excused}', '${session}', '${secondCoder}', 'ABSENT');
  `);
});

const localDay = "(now() at time zone 'Asia/Jakarta')::date";
async function publish(levelId: string | null = level, capacity = 1) {
  await db.query(`select extra_class_admin_series(null, ${localDay} + 1, '16:00', 60, $3, $1, $2, false)`, [coach, levelId, capacity]);
  return db.query<{ id: string; occurrence_date: string; wib_time: string; series_id: string }>(`
    select id, series_id, occurrence_date::text, (starts_at at time zone 'Asia/Jakarta')::time::text as wib_time
    from extra_class_slots where level_id is not distinct from $1 order by starts_at
  `, [levelId]).then(result => result.rows);
}

async function book(slot: string, student = coder, attendance = absent) {
  const { rows } = await db.query<{ id: string }>(
    "select extra_class_book($1, $2, $3, 'Animasi karakter', 'https://example.test/lesson') as id",
    [student, slot, attendance],
  );
  return rows[0].id;
}

async function notices() {
  return (await db.query<{ title: string }>(
    "select title from notifications where type = 'SYSTEM'",
  )).rows.map(row => row.title);
}

it('materializes weekly in WIB and rejects booking someone else’s absence', async () => {
  const slots = await publish();
  expect(slots).toHaveLength(8);
  expect(slots.every(slot => slot.wib_time === '16:00:00')).toBe(true);
  const previous = Date.parse(slots[0].occurrence_date);
  expect(Date.parse(slots[1].occurrence_date) - previous).toBe(7 * 86400000);
  await expect(book(slots[0].id, secondCoder, absent)).rejects.toThrow(/tidak memenuhi syarat/);
  await db.exec('set role authenticated');
  try {
    await expect(db.query('select * from extra_class_availability()')).rejects.toMatchObject({ code: '42501' });
    await expect(db.query('select * from extra_class_bookings')).rejects.toMatchObject({ code: '42501' });
  } finally {
    await db.exec('reset role');
  }
});

it.each([null, level])('accepts different Weekly levels and Ekskul in the same slot (stored level %s)', async (storedLevel) => {
  const [weeklyClass, ekskulClass, weeklySession, ekskulSession, ekskulCoder, ekskulAbsence] =
    Array.from({ length: 6 }, (_, index) => id(index + 11));
  await db.exec(`
    insert into users values ('${ekskulCoder}', 'Coder Ekskul', 'CODER', true);
    insert into classes values ('${weeklyClass}', '${otherLevel}', 'WEEKLY', null),
      ('${ekskulClass}', null, 'EKSKUL', null);
    insert into sessions values ('${weeklySession}', '${weeklyClass}', 'COMPLETED', now() - interval '7 days'),
      ('${ekskulSession}', '${ekskulClass}', 'COMPLETED', now() - interval '7 days');
    update enrollments set class_id = '${weeklyClass}' where coder_id = '${secondCoder}';
    update attendance set session_id = '${weeklySession}' where id = '${excused}';
    insert into enrollments values ('${ekskulClass}', '${ekskulCoder}', 'ACTIVE', now() - interval '14 days', null);
    insert into attendance values ('${ekskulAbsence}', '${ekskulSession}', '${ekskulCoder}', 'PRESENT');
  `);
  const [slot] = await publish(storedLevel, 3);
  await expect(book(slot.id, ekskulCoder, ekskulAbsence)).rejects.toThrow(/tidak memenuhi syarat/);
  await db.query("update attendance set status = 'ABSENT' where id = $1", [ekskulAbsence]);
  await book(slot.id);
  await book(slot.id, secondCoder, excused);
  await book(slot.id, ekskulCoder, ekskulAbsence);
  const seats = await db.query('select available::int from extra_class_availability() where id = $1', [slot.id]);
  expect(seats.rows).toEqual([{ available: 0 }]);
});

it('enforces quota, idempotency, one active booking and ownership of cancellation', async () => {
  const [first, second] = await publish();
  await db.exec('set role service_role');
  try {
    const booking = await book(first.id);
    expect(await book(first.id)).toBe(booking);
    await expect(book(first.id, secondCoder, excused)).rejects.toThrow(/kuota/i);
    await expect(book(second.id)).rejects.toThrow(/booking aktif/);
    await expect(db.query('select extra_class_cancel_booking($1, $2)', [secondCoder, booking])).rejects.toThrow(/tidak bisa dibatalkan/);
    await db.query('select extra_class_cancel_booking($1, $2)', [coder, booking]);
    expect(await book(first.id, secondCoder, excused)).not.toBe(booking);
  } finally {
    await db.exec('reset role');
  }
  expect(await notices()).toEqual(['Extra Class berhasil dipesan', 'Extra Class berhasil dipesan']);
});

it('alerts only the assigned Coach once for booking and once for cancellation', async () => {
  const [first] = await publish();
  await db.exec('set role service_role');
  try {
    const booking = await book(first.id);
    expect(await book(first.id)).toBe(booking);
    const claim = () => db.query('select user_id, title, action_url from extra_class_claim_coach_push($1)', [booking]);
    expect((await claim()).rows).toEqual([{
      user_id: coach, title: 'Peserta baru Extra Class', action_url: `/coach/extra-class/${first.id}`,
    }]);
    expect((await claim()).rows).toEqual([]);
    await db.query('select extra_class_cancel_booking($1, $2)', [coder, booking]);
    await db.query('select extra_class_cancel_booking($1, $2)', [coder, booking]);
    expect((await claim()).rows).toEqual([{
      user_id: coach, title: 'Peserta membatalkan Extra Class', action_url: `/coach/extra-class/${first.id}`,
    }]);
    expect((await claim()).rows).toEqual([]);
    expect((await db.query("select user_id, type from notifications where type <> 'SYSTEM' order by type")).rows).toEqual([
      { user_id: coach, type: 'EXTRA_CLASS_BOOKED' },
      { user_id: coach, type: 'EXTRA_CLASS_BOOKING_CANCELLED' },
    ]);
  } finally {
    await db.exec('reset role');
  }
  await db.exec('set role authenticated');
  try {
    await expect(db.query('select * from extra_class_claim_coach_push()')).rejects.toMatchObject({ code: '42501' });
  } finally {
    await db.exec('reset role');
  }
});

it('keeps opt-out settings valid and skips queued push for a Coach who lost the assignment', async () => {
  const [first] = await publish();
  const booking = await book(first.id);
  await db.query(`update users set coach_notification_preferences = '{"extraClass": false}' where id = $1`, [coach]);
  await expect(db.query(`update users set coach_notification_preferences = '{"extraClass": "false"}' where id = $1`, [coach]))
    .rejects.toMatchObject({ code: '23514' });
  await db.query("select extra_class_admin_slot($1, now() + interval '20 minutes', 30, 1, $2, false)", [first.id, secondCoach]);
  expect((await db.query('select * from extra_class_claim_coach_push($1)', [booking])).rows).toEqual([]);
});

it('records XC for the assigned Coach while keeping the original attendance and allowing corrections', async () => {
  const [first, second] = await publish();
  const booking = await book(first.id);
  const mark = (actor: string, present: boolean) => db.query('select extra_class_mark($1, $2, $3)', [actor, booking, present]);
  await expect(mark(coach, true)).rejects.toThrow(/setelah sesi dimulai/);
  await db.query("update extra_class_slots set starts_at = now() - interval '2 hours' where id = $1", [first.id]);
  await db.query('select extra_class_tick()');
  expect((await db.query('select status from extra_class_bookings')).rows).toEqual([{ status: 'UNRECORDED' }]);
  await expect(mark(secondCoach, true)).rejects.toThrow(/Coach yang bertugas/);
  await mark(coach, true);
  expect((await db.query('select status, marked_by from extra_class_bookings')).rows)
    .toEqual([{ status: 'PRESENT', marked_by: coach }]);
  expect((await db.query('select status from attendance where id = $1', [absent])).rows)
    .toEqual([{ status: 'ABSENT' }]);
  await expect(book(second.id)).rejects.toThrow(/booking aktif/);
  await mark(coach, false);
  await expect(book(second.id)).resolves.toEqual(expect.any(String));
});

it('notifies only once per reminder and releases future bookings affected by a recurring change', async () => {
  await db.exec("alter type attendance_status_enum add value 'EXCUSED'");
  await db.query("update attendance set status = 'EXCUSED' where id = $1", [excused]);
  const [first, second, third] = await publish();
  await book(first.id);
  await book(second.id, secondCoder, excused);
  await db.query("select extra_class_admin_slot($1, now() + interval '20 minutes', 30, 1, $2, false)", [first.id, coach]);
  await db.query('select extra_class_tick()');
  await db.query('select extra_class_tick()');
  await db.query("select extra_class_admin_series($1, $2, '18:00', 60, 1, $3, $4, false)", [
    second.series_id, second.occurrence_date, secondCoach, level,
  ]);
  expect(await notices()).toEqual([
    'Extra Class berhasil dipesan', 'Extra Class berhasil dipesan', 'Jadwal Extra Class diperbarui',
    'Extra Class segera dimulai', 'Extra Class dibatalkan',
  ]);
  expect((await db.query('select status from extra_class_bookings where slot_id = $1', [second.id])).rows)
    .toEqual([{ status: 'CANCELLED' }]);
  expect((await db.query('select cancelled_at is not null as cancelled from extra_class_slots where id = $1', [third.id])).rows)
    .toEqual([{ cancelled: true }]);
  const replacement = await db.query<{ id: string }>(
    'select id from extra_class_slots where occurrence_date = $1 and coach_id = $2', [second.occurrence_date, secondCoach],
  );
  await expect(book(replacement.rows[0].id, secondCoder, excused)).resolves.toEqual(expect.any(String));
});
