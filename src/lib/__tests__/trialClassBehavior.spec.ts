import { describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

import {
  filterActionableTrialClassRows,
  getTrialScheduleState,
  type TrialClassSubmission,
} from '@/lib/dao/trialClassDao';
import {
  deleteTrialForAdmin,
  TrialDeletionError,
  type AdminTrialDeletionDependencies,
} from '@/lib/services/adminTrialDeletion';

const now = new Date('2026-08-14T10:00:00.000Z');

function trialRow(
  id: string,
  scheduledAt: string,
  assessmentStatus?: string,
) {
  return {
    id,
    status: 'SCHEDULED',
    scheduled_at: scheduledAt,
    trial_assessments: assessmentStatus ? { status: assessmentStatus } : null,
  } as unknown as TrialClassSubmission & {
    trial_assessments: { status: string } | null;
  };
}

describe('trial dashboard behavioral boundaries', () => {
  it('keeps unassessed trials visible through the seven-day grace period', () => {
    const cancelled = { ...trialRow('cancelled', '2026-08-14T10:15:00.000Z'), status: 'CANCELLED' as const };
    const rows = [
      trialRow('before-unassessed', '2026-08-14T09:59:59.999Z'),
      trialRow('before-draft', '2026-08-14T09:59:59.999Z', 'DRAFT'),
      trialRow('before-submitted', '2026-08-14T09:59:59.999Z', 'PENDING_ADMIN_REVIEW'),
      trialRow('at-boundary', '2026-08-14T10:00:00.000Z', 'DRAFT'),
      trialRow('after', '2026-08-14T10:00:00.001Z'),
      trialRow('submitted', '2026-08-14T10:30:00.000Z', 'PENDING_ADMIN_REVIEW'),
      cancelled,
    ];

    const result = filterActionableTrialClassRows(rows, now);

    expect(result.map((trial) => trial.id)).toEqual(['before-unassessed', 'before-draft', 'at-boundary', 'after']);
  });

  it('cancels both untouched trials and empty drafts at the seven-day boundary', () => {
    const active = trialRow('active', '2026-08-07T10:00:00.001Z');
    const expired = trialRow('expired', '2026-08-07T10:00:00.000Z');
    const expiredDraft = trialRow('expired-draft', '2026-08-06T10:00:00.000Z', 'DRAFT');
    const submitted = trialRow('submitted', '2026-08-06T10:00:00.000Z', 'PENDING_ADMIN_REVIEW');

    expect(filterActionableTrialClassRows([active, expired, expiredDraft, submitted], now).map(({ id }) => id)).toEqual(['active']);
    expect(getTrialScheduleState(expired, now)).toMatchObject({
      status: 'CANCELLED',
      status_reason: expect.stringContaining('7 hari'),
    });
    expect(getTrialScheduleState(expiredDraft, now).status).toBe('CANCELLED');
    expect(getTrialScheduleState(submitted, now).status).toBe('SCHEDULED');
  });

  it('uses a rescheduled date for the new assessment window and preserves manual reasons', () => {
    const old = { ...trialRow('old', '2026-08-03T10:00:00.000Z', 'DRAFT'), status: 'CANCELLED' as const, status_reason: 'Dibatalkan orang tua' };
    const reopened = { ...old, status: 'SCHEDULED' as const, scheduled_at: '2026-08-17T10:00:00.000Z', status_reason: null };

    expect(getTrialScheduleState(old, now)).toEqual({ status: 'CANCELLED', status_reason: 'Dibatalkan orang tua' });
    expect(getTrialScheduleState(reopened, now)).toEqual({ status: 'SCHEDULED', status_reason: null });
    expect(filterActionableTrialClassRows([old, reopened], now)).toEqual([expect.objectContaining({ status: 'SCHEDULED' })]);
  });

  it('does not treat a null or invalid schedule as actionable', () => {
    const rows = [
      trialRow('invalid', 'not-a-date'),
      { ...trialRow('null', '2026-08-14T10:00:00.000Z'), scheduled_at: null },
    ];

    expect(filterActionableTrialClassRows(rows, now)).toEqual([]);
  });
});

describe('admin trial deletion behavior', () => {
  function dependencies(overrides: Partial<AdminTrialDeletionDependencies> = {}) {
    const events: string[] = [];
    const deletedTrial = { id: 'trial-1', google_calendar_event_id: 'event-1' } as TrialClassSubmission;
    const base: AdminTrialDeletionDependencies = {
      getTrial: vi.fn(async () => ({ id: 'trial-1', google_calendar_event_id: 'event-1' })),
      getAssessment: vi.fn(async () => null),
      deleteCalendarEvent: vi.fn(async (eventId: string) => { events.push(`calendar:${eventId}`); }),
      deleteTrial: vi.fn(async (id: string) => { events.push(`database:${id}`); return deletedTrial; }),
    };

    return { dependencies: { ...base, ...overrides }, events, deletedTrial };
  }

  it('deletes Calendar before the database row when no assessment exists', async () => {
    const setup = dependencies();

    const result = await deleteTrialForAdmin('trial-1', setup.dependencies);

    expect(result).toBe(setup.deletedTrial);
    expect(setup.events).toEqual(['calendar:event-1', 'database:trial-1']);
  });

  it.each(['DRAFT', 'PENDING_ADMIN_REVIEW', 'CONVERTED'])(
    'protects a trial with a %s assessment from deletion',
    async (status) => {
      const setup = dependencies({ getAssessment: vi.fn(async () => ({ status })) });

      await expect(deleteTrialForAdmin('trial-1', setup.dependencies)).rejects.toMatchObject({
        name: 'TrialDeletionError',
        status: 409,
      });
      expect(setup.events).toEqual([]);
    },
  );

  it('does not delete the database row when Calendar cleanup fails', async () => {
    const setup = dependencies({
      deleteCalendarEvent: vi.fn(async () => { throw new Error('calendar unavailable'); }),
    });

    await expect(deleteTrialForAdmin('trial-1', setup.dependencies)).rejects.toMatchObject({
      name: 'TrialDeletionError',
      status: 502,
    });
    expect(setup.dependencies.deleteTrial).not.toHaveBeenCalled();
  });

  it('returns a not-found error without calling external services', async () => {
    const setup = dependencies({ getTrial: vi.fn(async () => null) });

    await expect(deleteTrialForAdmin('missing', setup.dependencies)).rejects.toBeInstanceOf(TrialDeletionError);
    expect(setup.dependencies.getAssessment).not.toHaveBeenCalled();
    expect(setup.dependencies.deleteCalendarEvent).not.toHaveBeenCalled();
    expect(setup.dependencies.deleteTrial).not.toHaveBeenCalled();
  });
});
