'use server';

import { revalidatePath } from 'next/cache';
import { after } from 'next/server';
import { z } from 'zod';
import { getSessionOrThrow } from '@/lib/auth';
import { assertRole, AuthorizationError } from '@/lib/roles';
import { canAccessMenu } from '@/lib/permissions';
import {
  bookExtra, cancelExtra, markExtra, saveExtraSeries, saveExtraSlot, ExtraClassRuleError,
} from '@/lib/dao/extraClassDao';
import { listExtraMissedMaterials } from '@/lib/services/extraClass';
import { deliverExtraClassCoachPush } from '@/lib/services/extraClassCoachPush';

type ActionState = { error?: string; message?: string };
const uuid = z.string().uuid();
const date = z.iso.date();
const time = z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/);
const settings = z.object({
  coach: uuid,
  duration: z.coerce.number().int().min(15).max(240),
  capacity: z.coerce.number().int().min(1).max(100),
});

async function adminSession() {
  const { user } = await assertRole(await getSessionOrThrow(), 'ADMIN');
  if (!canAccessMenu(user.username, user.adminPermissions ?? null, 'extraClass')) throw new AuthorizationError();
  return user;
}

async function execute(paths: string[], success: string, operation: () => Promise<unknown>): Promise<ActionState> {
  try {
    await operation();
  } catch (error) {
    if (error instanceof ExtraClassRuleError) return { error: error.message };
    if (error instanceof z.ZodError) return { error: 'Periksa kembali isian dan pilihanmu.' };
    if (error instanceof AuthorizationError) return { error: 'Akses ditolak.' };
    console.error('[Extra Class]', error);
    return { error: 'Perubahan belum tersimpan. Muat ulang halaman lalu coba lagi.' };
  }
  for (const path of paths) revalidatePath(path, path.includes('[') ? 'page' : undefined);
  return { message: success };
}

function queueCoachPush(bookingId: string) {
  after(async () => {
    try {
      await deliverExtraClassCoachPush(bookingId);
    } catch (error) {
      console.error('[Extra Class] Could not dispatch Coach push', error);
    }
  });
}

export async function adminExtraSeries(_: ActionState, form: FormData) {
  const intent = form.get('intent');
  const stop = intent === 'stop';
  return execute(['/admin/extra-class', '/coach/extra-class', '/coder/extra-class'],
    stop ? 'Jadwal rutin dihentikan.' : 'Jadwal rutin tersimpan.', async () => {
      await adminSession();
      const raw = Object.fromEntries(form);
      const previous = raw.series ? uuid.parse(raw.series) : null;
      if (stop && !previous) throw new AuthorizationError();
      const startsOn = date.parse(raw.date);
      const spec = stop ? null : settings.extend({ time }).parse(raw);
      await saveExtraSeries({
        p_previous: previous, p_starts_on: startsOn, p_start_time: spec?.time ?? null,
        p_duration: spec?.duration ?? null, p_capacity: spec?.capacity ?? null,
        p_coach: spec?.coach ?? null, p_level: null, p_stop: stop,
      });
    });
}

export async function adminExtraSlot(_: ActionState, form: FormData) {
  const cancel = form.get('intent') === 'cancel';
  return execute(['/admin/extra-class', '/coach/extra-class', '/coder/extra-class'],
    cancel ? 'Tanggal Extra Class dibatalkan.' : 'Perubahan tanggal tersimpan.', async () => {
      await adminSession();
      const raw = Object.fromEntries(form);
      const slotId = uuid.parse(raw.slot);
      const spec = cancel ? null : settings.extend({ date, time }).parse(raw);
      await saveExtraSlot({
        p_slot: slotId, p_starts_at: spec ? `${spec.date}T${spec.time}:00+07:00` : null,
        p_duration: spec?.duration ?? null, p_capacity: spec?.capacity ?? null,
        p_coach: spec?.coach ?? null, p_cancel: cancel,
      });
    });
}

export async function coderExtraBook(_: ActionState, form: FormData) {
  return execute(['/coder/extra-class', '/coder/dashboard', '/coach/extra-class'], 'Booking Extra Class berhasil.', async () => {
    const { user } = await assertRole(await getSessionOrThrow(), 'CODER');
    const input = z.object({ attendance: uuid, slot: uuid, acknowledged: z.literal('on') }).parse(Object.fromEntries(form));
    const missed = (await listExtraMissedMaterials(user.id)).find(item => item.attendanceId === input.attendance);
    if (!missed?.lesson) throw new ExtraClassRuleError('Materi untuk pertemuan ini belum tersedia.');
    const bookingId = await bookExtra({
      p_coder: user.id, p_slot: input.slot, p_attendance: input.attendance,
      p_lesson_title: missed.lesson.title, p_slide_url: missed.lesson.slideUrl,
    });
    if (bookingId) queueCoachPush(bookingId);
  });
}

export async function coderExtraCancel(_: ActionState, form: FormData) {
  return execute(['/coder/extra-class', '/coder/dashboard', '/coach/extra-class'], 'Booking dibatalkan.', async () => {
    const { user } = await assertRole(await getSessionOrThrow(), 'CODER');
    const bookingId = uuid.parse(form.get('booking'));
    await cancelExtra(user.id, bookingId);
    queueCoachPush(bookingId);
  });
}

export async function coachExtraMark(_: ActionState, form: FormData) {
  return execute([
    '/coach/extra-class', '/coach/extra-class/[slotId]', '/coach/sessions/[sessionId]/attendance',
    '/coach/makeup', '/coach/dashboard', '/admin/classes/[id]', '/coder/extra-class', '/coder/dashboard', '/coder/makeup',
  ],
    'Presensi Extra Class tersimpan.', async () => {
      const { user } = await assertRole(await getSessionOrThrow(), 'COACH');
      const input = z.object({ booking: uuid, status: z.enum(['PRESENT', 'ABSENT']) }).parse(Object.fromEntries(form));
      await markExtra(user.id, input.booking, input.status === 'PRESENT');
    });
}
