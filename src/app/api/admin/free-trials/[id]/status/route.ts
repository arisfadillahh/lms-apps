import { NextResponse } from 'next/server';
import { z } from 'zod';

import { getSessionOrThrow } from '@/lib/auth';
import { getTrialAssessmentStatus, getTrialClassSubmission, getTrialScheduleState, setTrialClassTerminalStatus } from '@/lib/dao/trialClassDao';
import { assertRole } from '@/lib/roles';
import { deleteTrialCalendarEvent } from '@/lib/services/googleTrialCalendar';
import { createNotification } from '@/lib/dao/notificationsDao';
import { isTrialAssessmentSubmitted } from '@/lib/services/trialLifecycle';

export const runtime = 'nodejs';

const terminalStatusSchema = z.object({
  status: z.enum(['CANCELLED', 'FAILED']),
  reason: z.string().trim().min(5, 'Alasan minimal 5 karakter.').max(1000),
});

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const session = await getSessionOrThrow();
    await assertRole(session, 'ADMIN');

    const { id } = await context.params;
    const parsed = terminalStatusSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message || 'Status atau alasan tidak valid.' }, { status: 400 });
    }

    const trial = await getTrialClassSubmission(id);
    if (!trial) {
      return NextResponse.json({ error: 'Data trial tidak ditemukan.' }, { status: 404 });
    }
    const currentStatus = getTrialScheduleState(trial).status;
    const canStop = currentStatus === 'SCHEDULED'
      || (currentStatus === 'PENDING' && parsed.data.status === 'CANCELLED');
    if (!canStop || isTrialAssessmentSubmitted(getTrialAssessmentStatus(trial))) {
      return NextResponse.json({ error: 'Trial ini sudah ditutup atau sudah dinilai.' }, { status: 409 });
    }

    const updated = await setTrialClassTerminalStatus(trial, parsed.data.status, parsed.data.reason);
    if (!updated) {
      return NextResponse.json({ error: 'Jadwal trial sudah berubah. Muat ulang halaman.' }, { status: 409 });
    }

    if (trial.google_calendar_event_id) {
      await deleteTrialCalendarEvent(trial.google_calendar_event_id).catch((calendarError) => {
        console.error('[FreeTrial] Failed to delete Google Calendar event', calendarError);
      });
    }

    if (trial.coach_id) {
      try {
        await createNotification(
          trial.coach_id,
          parsed.data.status === 'CANCELLED' ? 'Trial dibatalkan' : 'Trial tidak dilanjutkan',
          `Trial ${trial.student_name} tidak lagi aktif. Alasan: ${parsed.data.reason}`,
          'TRIAL_STATUS',
          {
            actionUrl: '/coach/dashboard',
            category: 'TRIAL',
            priority: 'HIGH',
            dedupeKey: `trial-status-${id}-${parsed.data.status}-${trial.assigned_at}`,
            push: true,
            coachPushPreference: 'trial',
            pushTag: `trial-${id}`,
          },
        );
      } catch (notificationError) {
        console.error('[FreeTrial] Failed to notify Coach about terminal status', notificationError);
      }
    }
    return NextResponse.json({ ok: true, trial: updated });
  } catch (error) {
    console.error('[FreeTrial] Failed to update trial status', error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Gagal memperbarui status trial.' },
      { status: 500 },
    );
  }
}
