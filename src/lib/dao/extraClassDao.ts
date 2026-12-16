import { getSupabaseAdmin } from '@/lib/supabaseServer';
import type { Database } from '@/types/supabase';

type Functions = Database['public']['Functions'];

type Response<T> = { data: T | null; error: { code: string; message: string } | null };

export class ExtraClassRuleError extends Error {}

export function extraData<T>({ data, error }: Response<T>): T | null {
  if (error?.code === 'P0001') throw new ExtraClassRuleError(error.message);
  if (error) throw new Error(error.message);
  return data;
}

export async function listExtraAvailability() {
  return extraData(await getSupabaseAdmin().rpc('extra_class_availability')) ?? [];
}

export async function getExtraAdminData() {
  const db = getSupabaseAdmin();
  const cutoff = new Date(Date.now() - 7 * 86400000).toISOString();
  const [series, slots, coaches] = await Promise.all([
    db.from('extra_class_series').select('*').is('ends_before', null).order('starts_on'),
    db.from('extra_class_slots').select('*').gte('starts_at', cutoff).order('starts_at'),
    db.from('users').select('id, full_name').eq('role', 'COACH').eq('is_active', true).order('full_name'),
  ]);
  return {
    series: extraData(series) ?? [], slots: extraData(slots) ?? [],
    coaches: extraData(coaches) ?? [],
  };
}

export async function listCoachExtraSlots(coachId: string) {
  const db = getSupabaseAdmin();
  const [future, recent] = await Promise.all([
    db.from('extra_class_slots').select('*').eq('coach_id', coachId).is('cancelled_at', null)
      .gte('starts_at', new Date().toISOString()).order('starts_at'),
    db.from('extra_class_slots').select('*').eq('coach_id', coachId).is('cancelled_at', null)
      .lt('starts_at', new Date().toISOString()).order('starts_at', { ascending: false }).limit(30),
  ]);
  return [...(extraData(future) ?? []), ...(extraData(recent) ?? [])];
}

export async function getCoachExtraRoster(slotId: string, coachId: string) {
  const db = getSupabaseAdmin();
  const [slot] = extraData(await db.from('extra_class_slots').select('*').eq('id', slotId).eq('coach_id', coachId).limit(1)) ?? [];
  if (!slot) return null;
  const roster = extraData(await db.from('extra_class_bookings')
    .select('id, lesson_title, slide_url, status, coder:users!extra_class_bookings_coder_id_fkey(full_name), origin:attendance(sessions(date_time, classes(name)))')
    .eq('slot_id', slotId).neq('status', 'CANCELLED').order('created_at')) ?? [];
  return { slot, roster };
}

export async function listCoderExtraBookings(coderId: string) {
  return extraData(await getSupabaseAdmin().from('extra_class_bookings')
    .select('id, attendance_id, lesson_title, status, slot:extra_class_slots!inner(id, starts_at, duration_minutes, cancelled_at)')
    .eq('coder_id', coderId).order('created_at', { ascending: false }).limit(200)) ?? [];
}

export async function listCoderExtraAbsences(coderId: string) {
  const db = getSupabaseAdmin();
  const [attendance, enrollments] = await Promise.all([
    db.from('attendance').select('id, status, sessions!inner(id, date_time, classes!inner(id, name, level_id, ekskul_lesson_plan_id, archived_at))')
      .eq('coder_id', coderId).neq('status', 'PRESENT').eq('sessions.status', 'COMPLETED')
      .is('sessions.classes.archived_at', null).order('sessions(date_time)', { ascending: false }),
    db.from('enrollments').select('class_id, status, enrolled_at, ended_at').eq('coder_id', coderId).eq('status', 'ACTIVE'),
  ]);
  // Older databases store Izin as ABSENT with a reason and lack the EXCUSED enum value.
  const missed = (extraData(attendance) ?? []).filter(row => row.status === 'ABSENT' || row.status === 'EXCUSED');
  return { attendance: missed, enrollments: extraData(enrollments) ?? [] };
}

export async function listCompletedExtraAttendance(attendanceIds: string[], { throwOnError = false } = {}) {
  const fulfilled = new Map<string, string>();
  if (attendanceIds.length === 0) return fulfilled;

  const db = getSupabaseAdmin();
  const batchSize = 100;
  try {
    for (let index = 0; index < attendanceIds.length; index += batchSize) {
      const rows = extraData(await db.from('extra_class_bookings')
        .select('attendance_id, slot:extra_class_slots!inner(starts_at), origin:attendance!inner(status)')
        .eq('status', 'PRESENT').in('attendance_id', attendanceIds.slice(index, index + batchSize))) ?? [];
      for (const row of rows) {
        if (row.origin.status === 'ABSENT' || row.origin.status === 'EXCUSED') {
          fulfilled.set(row.attendance_id, row.slot.starts_at);
        }
      }
    }
  } catch (error) {
    if (throwOnError) throw error;
    console.error('[Extra Class] Gagal memuat status XC', error);
  }
  return fulfilled;
}

export async function saveExtraSeries(args: Functions['extra_class_admin_series']['Args']) {
  extraData(await getSupabaseAdmin().rpc('extra_class_admin_series', args));
}

export async function saveExtraSlot(args: Functions['extra_class_admin_slot']['Args']) {
  extraData(await getSupabaseAdmin().rpc('extra_class_admin_slot', args));
}

export async function bookExtra(args: Functions['extra_class_book']['Args']) {
  return extraData(await getSupabaseAdmin().rpc('extra_class_book', args));
}

export async function cancelExtra(coderId: string, bookingId: string) {
  extraData(await getSupabaseAdmin().rpc('extra_class_cancel_booking', { p_coder: coderId, p_booking: bookingId }));
}

export async function markExtra(coachId: string, bookingId: string, present: boolean) {
  extraData(await getSupabaseAdmin().rpc('extra_class_mark', { p_coach: coachId, p_booking: bookingId, p_present: present }));
}

export async function runExtraTick() {
  extraData(await getSupabaseAdmin().rpc('extra_class_tick'));
}

export async function claimExtraClassCoachPush(bookingId?: string) {
  return extraData(await getSupabaseAdmin().rpc(
    'extra_class_claim_coach_push',
    bookingId ? { p_booking: bookingId } : {},
  )) ?? [];
}
